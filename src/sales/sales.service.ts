import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RouteAccessService } from '../route-access/route-access.service';
import { todayInHonduras } from '../suggestions/suggestions.core';

export interface SaleInput { clientCode: string; productCode: string; quantity: number; unitPrice: string; requestId: string; }

/** Convierte el precio a centavos enteros antes de construir el decimal para SQL. */
export function saleInput(raw: unknown): SaleInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Revisa los datos de la venta.');
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).some(key => !['clientCode', 'productCode', 'quantity', 'unitPrice', 'requestId'].includes(key)))
    throw new BadRequestException('La ruta, el vendedor y la fecha los determina el servidor.');
  const code = (key: string, max: number) => {
    const value = typeof data[key] === 'string' ? data[key].trim() : '';
    if (!value || value.length > max || !/^[a-z0-9_-]+$/i.test(value)) throw new BadRequestException('Selecciona una pulpería y un producto válidos.');
    return value;
  };
  if (typeof data.quantity !== 'number' || !Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 100000)
    throw new BadRequestException('Ingresa entre 1 y 100000 unidades enteras.');
  const price = typeof data.unitPrice === 'string' || typeof data.unitPrice === 'number' ? String(data.unitPrice).trim() : '';
  if (!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(price)) throw new BadRequestException('El precio debe ser positivo y tener hasta dos decimales.');
  const [whole, decimals = ''] = price.split('.');
  const cents = BigInt(whole) * 100n + BigInt(decimals.padEnd(2, '0'));
  if (cents < 1n) throw new BadRequestException('El precio debe ser mayor que cero.');
  if (typeof data.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.requestId))
    throw new BadRequestException('La solicitud no es válida. Recarga la página.');
  return { clientCode: code('clientCode', 20), productCode: code('productCode', 50), quantity: data.quantity,
    unitPrice: `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`, requestId: data.requestId };
}

@Injectable()
export class SalesService {
  constructor(private readonly access: RouteAccessService,
    @InjectDataSource('prodConnection') private readonly db: DataSource) {}

  /** Solo ofrece los clientes vigentes de la ruta autorizada y productos activos del catálogo. */
  async options(userId: number) {
    const route = await this.access.resolve(userId), today = todayInHonduras();
    try {
      const warehouses = await this.db.query('SELECT WarehouseCode AS code,WarehouseName AS name FROM dbo.VWchatbot_VENTA_BODEGA');
      if (warehouses.length !== 1) throw new Error('Bodega de ventas no disponible');
      const [clients, products] = await Promise.all([
        this.db.query(`SELECT DISTINCT ClientCode AS code,ClientName AS name FROM dbo.VWchatbot_CLIENTES_RUTA
          WHERE Route=@0 AND Since<=CAST(@1 AS date) AND (Until IS NULL OR Until>=CAST(@1 AS date)) ORDER BY name,code`, [route, today]),
        this.db.query(`SELECT ProductCode AS code,ProductName AS name,CONVERT(varchar(30),UnitPrice) AS unitPrice,
          Available AS available,Minimum AS minimum FROM dbo.VWchatbot_VENTA_INVENTARIO ORDER BY name,code`),
      ]);
      if (new Set(products.map((product: {code: string}) => product.code)).size !== products.length) throw new Error('Códigos ambiguos');
      return { route, date: today, warehouse: warehouses[0], clients,
        products: products.map(product => ({ ...product, available: product.available == null ? null : Number(product.available),
          minimum: product.minimum == null ? null : Number(product.minimum) })) };
    } catch { throw new ServiceUnavailableException('No fue posible cargar pulperías, productos e inventario. Revisa la migración 024.'); }
  }

  /** Guarda una sola venta; la solicitud única evita duplicarla al reintentar un fallo de red. */
  async create(userId: number, raw: unknown) {
    const input = saleInput(raw), route = await this.access.resolve(userId);
    try {
      const rows = await this.db.query(`EXEC academico.RegistrarVenta @UsuarioId=@0,@Ruta=@1,@Cliente=@2,
        @Producto=@3,@Cantidad=@4,@Precio=@5,@Fecha=@6,@Solicitud=@7`,
      [userId, route, input.clientCode, input.productCode, input.quantity, input.unitPrice, todayInHonduras(), input.requestId]);
      if (!rows[0]) throw new Error('Sin confirmación');
      return rows[0];
    } catch (error) {
      const number = Number(error?.driverError?.number ?? error?.number);
      if (number === 53210) throw new ForbiddenException('La pulpería ya no está disponible en tu ruta. Recarga los datos.');
      if (number === 53211) throw new ConflictException('El producto ya no está activo. Recarga el catálogo.');
      if (number === 53212) throw new ConflictException('Esta solicitud ya se usó con otros datos. Recarga la página.');
      if (number === 53410) throw new ConflictException({statusCode: 409, code: 'INSUFFICIENT_STOCK', message: 'Inventario insuficiente. Recarga las existencias y ajusta las unidades.'});
      if (number === 53411) throw new ConflictException({statusCode: 409, code: 'INVENTORY_UNAVAILABLE', message: 'El producto no tiene inventario disponible en la bodega de ventas.'});
      throw new ServiceUnavailableException('No se pudo confirmar la venta. Reintenta con los mismos datos para evitar duplicados.');
    }
  }
}
