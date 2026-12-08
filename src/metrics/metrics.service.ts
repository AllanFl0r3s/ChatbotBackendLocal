import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { RouteAccessService } from '../route-access/route-access.service';
import { todayInHonduras } from '../suggestions/suggestions.core';

type MetricsRow = {
  code: string;
  name: string;
  amount: number;
  quantity: number;
  records: number;
  lastPurchase: string;
  totalAmount: number;
  totalQuantity: number;
  totalClients: number;
  totalRecords: number;
  zone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
};

type ProductRow = Omit<MetricsRow, 'lastPurchase' | 'totalClients'> & {
  lastSale: string;
  totalProducts: number;
};

/** Valida el período y limita las consultas del mes actual al día de Honduras. */
export function metricsPeriod(month: unknown, today: string) {
  if (
    typeof month !== 'string' ||
    !/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month) ||
    month > today.slice(0, 7)
  )
    throw new BadRequestException('Elige un mes válido, sin fechas futuras.');
  const from = `${month}-01`;
  const end = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  )
    .toISOString()
    .slice(0, 10);
  return { from, to: end < today ? end : today };
}

@Injectable()
export class MetricsService {
  constructor(
    private readonly access: RouteAccessService,
    @InjectDataSource('prodConnection') private readonly db: DataSource,
  ) {}

  /** Autoriza cada petición; agrupa y calcula importes con decimales SQL. */
  async ranking(userId: number, query: Record<string, unknown>) {
    const sort = query.sort ?? 'amount';
    if (!['amount', 'quantity'].includes(String(sort)))
      throw new BadRequestException('Ordena por monto o cantidad.');
    const { today, period, route } = await this.context(userId, query);
    const order =
      sort === 'quantity'
        ? 'quantity DESC,amount DESC,code'
        : 'amount DESC,quantity DESC,code';
    let rows: MetricsRow[];
    try {
      rows = await this.db.query(
        `WITH Ranking AS (
        SELECT v.ClientCode AS code,MAX(v.ClientName) AS name,
          SUM(v.Amount) AS amount,SUM(v.Quantity) AS quantity,COUNT(*) AS records,
          CONVERT(varchar(10),MAX(v.PurchaseDate),23) AS lastPurchase
        FROM dbo.VWchatbot_METRICAS_COMPRAS v
        WHERE v.PurchaseDate BETWEEN CAST(@1 AS date) AND CAST(@2 AS date)
          AND EXISTS(SELECT 1 FROM dbo.VWchatbot_CLIENTES_RUTA cr
            WHERE cr.ClientCode=v.ClientCode AND (cr.Route=@0 OR (@0='ALL' AND cr.Route IN ('S01','S02','S03','S04','S05','S06','S07','S08','S09','S10')))
            AND cr.Since<=CAST(@3 AS date) AND (cr.Until IS NULL OR cr.Until>=CAST(@3 AS date)))
        GROUP BY v.ClientCode
      ) SELECT TOP(50) Ranking.*,SUM(amount) OVER() AS totalAmount,SUM(quantity) OVER() AS totalQuantity,
        COUNT(*) OVER() AS totalClients,SUM(records) OVER() AS totalRecords
        ,a.Zona AS zone,a.Latitud AS latitude,a.Longitud AS longitude,a.PrecisionMetros AS accuracy
        FROM Ranking LEFT JOIN academico.Clientes c ON c.Codigo=Ranking.code
        LEFT JOIN academico.ClienteAlta a ON a.ClienteId=c.Id ORDER BY ${order}`,
        [route, period.from, period.to, today],
      );
    } catch {
      throw new ServiceUnavailableException(
        'No fue posible consultar las métricas. Revisa la conexión y la migración 015.',
      );
    }
    const total = rows[0];
    return {
      route,
      month: period.from.slice(0, 7),
      ...period,
      updatedAt: new Date().toISOString(),
      sort,
      source: 'Datos ficticios de demostración',
      limit: 50,
      totals: {
        amount: Number(total?.totalAmount ?? 0),
        quantity: Number(total?.totalQuantity ?? 0),
        clients: Number(total?.totalClients ?? 0),
        records: Number(total?.totalRecords ?? 0),
      },
      rows: rows.map((row) => ({
        code: row.code,
        name: row.name,
        amount: Number(row.amount),
        quantity: Number(row.quantity),
        records: Number(row.records),
        lastPurchase: row.lastPurchase,
        zone: row.zone ?? null,
        location: row.latitude == null || row.longitude == null ? null : {
          latitude: Number(row.latitude), longitude: Number(row.longitude),
          ...(row.accuracy != null ? { accuracy: Number(row.accuracy) } : {}),
        },
      })),
    };
  }

  /** Ordena los diez productos con más unidades vendidas a clientes de la ruta vigente. */
  async products(userId: number, query: Record<string, unknown>) {
    const { today, period, route } = await this.context(userId, query);
    let rows: ProductRow[];
    try {
      rows = await this.db.query(`WITH Ranking AS (
        SELECT v.ProductCode AS code,MAX(v.ProductName) AS name,
          SUM(v.Quantity) AS quantity,SUM(v.Amount) AS amount,COUNT(*) AS records,
          CONVERT(varchar(10),MAX(v.SaleDate),23) AS lastSale
        FROM dbo.VWchatbot_METRICAS_PRODUCTOS v
        WHERE v.SaleDate BETWEEN CAST(@1 AS date) AND CAST(@2 AS date)
          AND EXISTS(SELECT 1 FROM dbo.VWchatbot_CLIENTES_RUTA cr
            WHERE cr.ClientCode=v.ClientCode AND (cr.Route=@0 OR (@0='ALL' AND cr.Route IN ('S01','S02','S03','S04','S05','S06','S07','S08','S09','S10')))
            AND cr.Since<=CAST(@3 AS date) AND (cr.Until IS NULL OR cr.Until>=CAST(@3 AS date)))
        GROUP BY v.ProductCode
      ) SELECT TOP(10) *,SUM(amount) OVER() AS totalAmount,SUM(quantity) OVER() AS totalQuantity,
        COUNT(*) OVER() AS totalProducts,SUM(records) OVER() AS totalRecords
        FROM Ranking ORDER BY quantity DESC,amount DESC,code`,
      [route, period.from, period.to, today]);
    } catch {
      throw new ServiceUnavailableException('No fue posible consultar los productos. Revisa la conexión y la migración 018.');
    }
    const total = rows[0];
    return {
      route, month: period.from.slice(0, 7), ...period, sort: 'quantity' as const,
      updatedAt: new Date().toISOString(), source: 'Datos ficticios de demostración', limit: 10,
      totals: { amount: Number(total?.totalAmount ?? 0), quantity: Number(total?.totalQuantity ?? 0),
        products: Number(total?.totalProducts ?? 0), records: Number(total?.totalRecords ?? 0) },
      rows: rows.map(row => ({ code: row.code, name: row.name, quantity: Number(row.quantity),
        amount: Number(row.amount), records: Number(row.records), lastSale: row.lastSale })),
    };
  }

  /** Comparte filtros y autorización sin confiar en la ruta guardada en el navegador. */
  private async context(userId: number, query: Record<string, unknown>) {
    const today = todayInHonduras();
    const period = metricsPeriod(query.month ?? today.slice(0, 7), today);
    if (query.route !== undefined && typeof query.route !== 'string') throw new BadRequestException('Ruta inválida.');
    const route = await this.access.resolveReport(userId, query.route as string | undefined);
    return { today, period, route };
  }
}
