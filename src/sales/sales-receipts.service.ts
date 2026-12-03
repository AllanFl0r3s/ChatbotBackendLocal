import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { metricsPeriod } from '../metrics/metrics.service';
import { RouteAccessService } from '../route-access/route-access.service';
import { todayInHonduras } from '../suggestions/suggestions.core';
import { receiptImage, ReceiptUpload } from './receipt-image';

export interface SaleActor { userId: number; roleId: number; }

@Injectable()
export class SalesReceiptsService {
  private processing = 0;
  constructor(private readonly access: RouteAccessService,
    @InjectDataSource('prodConnection') private readonly db: DataSource) {}

  /** Lista hasta 50 ventas web del mes; excluye ventas ajenas y rutas sin asignacion. */
  async history(actor: SaleActor, query: Record<string, unknown>) {
    if (Object.keys(query).some(key => key !== 'month')) throw new BadRequestException('Solo se permite filtrar por mes.');
    const period = metricsPeriod(query.month, todayInHonduras());
    const route = await this.route(actor);
    const rows = await this.query(`EXEC academico.ConsultarVentasRegistradas @UsuarioId=@0,@Ruta=@1,@Admin=@2,@Desde=@3,@Hasta=@4`,
      [actor.userId, route, actor.roleId === 1, period.from, period.to]);
    return { route, month: period.from.slice(0, 7), limit: 50, rows };
  }

  /** Verifica propiedad antes de decodificar y vuelve a verificarla al guardar en SQL. */
  async upload(actor: SaleActor, saleId: number, file?: ReceiptUpload) {
    const route = await this.route(actor);
    await this.read(actor, route, saleId, false);
    if (this.processing >= 2) throw new HttpException('Hay imágenes en proceso. Intenta nuevamente en unos segundos.', 429);
    this.processing++;
    let content: Buffer;
    try { content = await receiptImage(file); } finally { this.processing--; }
    const rows = await this.query(`EXEC academico.GuardarComprobante @UsuarioId=@0,@Ruta=@1,@Admin=@2,@VentaId=@3,@Id=@4,@Contenido=@5`,
      [actor.userId, route, actor.roleId === 1, saleId, randomUUID(), content]);
    if (!rows[0]?.id) throw new ServiceUnavailableException('No se pudo confirmar el comprobante.');
    const row = rows[0];
    return { id: row.id, saleId: row.saleId, size: Number(row.size), uploadedAt: row.uploadedAt };
  }

  /** Devuelve los bytes solo despues de comprobar JWT, rol, propiedad y ruta actual. */
  async download(actor: SaleActor, saleId: number) {
    const row = await this.read(actor, await this.route(actor), saleId, true);
    if (!row?.id || !Buffer.isBuffer(row.content)) throw new NotFoundException('Esta venta no tiene comprobante.');
    return { buffer: row.content as Buffer, filename: `comprobante-venta-${saleId}-${row.id}.png` };
  }

  private async route(actor: SaleActor) {
    if (![1, 2].includes(actor.roleId)) throw new ForbiddenException('Tu rol no permite gestionar comprobantes.');
    return this.access.resolve(actor.userId);
  }

  private async read(actor: SaleActor, route: string, saleId: number, content: boolean) {
    if (!Number.isSafeInteger(saleId) || saleId < 1 || saleId > 2147483647) throw new BadRequestException('Venta no válida.');
    const rows = await this.query(`EXEC academico.ConsultarComprobante @UsuarioId=@0,@Ruta=@1,@Admin=@2,@VentaId=@3,@IncluirContenido=@4`,
      [actor.userId, route, actor.roleId === 1, saleId, content]);
    if (!rows[0]) throw new NotFoundException('Venta no disponible.');
    return rows[0];
  }

  /** Traduce errores SQL conocidos sin exponer consultas, credenciales ni contenido. */
  private async query(sql: string, params: unknown[]) {
    try { return await this.db.query(sql, params); }
    catch (error) {
      const number = Number(error?.driverError?.number ?? error?.number);
      if (number === 53510) throw new NotFoundException('Venta no disponible.');
      if (number === 53511) throw new ConflictException('La venta ya tiene otro comprobante. No se reemplazó.');
      throw new ServiceUnavailableException('No fue posible consultar o guardar el comprobante. Revisa la migración 022.');
    }
  }
}
