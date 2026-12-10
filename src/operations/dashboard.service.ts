import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MetricsService } from '../metrics/metrics.service';
import { todayInHonduras } from '../suggestions/suggestions.core';
import { SaleNotificationsService } from './sale-notifications.service';
import { MonitoringService } from './monitoring.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly metrics: MetricsService,
    @InjectDataSource('prodConnection') private readonly db: DataSource,
    private readonly notifications: SaleNotificationsService,
    private readonly operations: MonitoringService,
  ) {}
  async summary(userId: number, query: Record<string, unknown>) {
    const report = await this.metrics.ranking(userId, {
      month: query.month,
      route: query.route,
    });
    const params = [report.route, report.from, report.to, todayInHonduras()];
    try {
      const [rows, notifications, errors] = await Promise.all([
        this.db.query(
          `SELECT COUNT(DISTINCT ClientCode) AS clients,
          COUNT(DISTINCT CASE WHEN VentaId IS NOT NULL AND SaleDate BETWEEN CAST(@1 AS date) AND CAST(@2 AS date) THEN ClientCode END) AS buyers,
          COUNT(DISTINCT CASE WHEN VentaId IS NOT NULL AND ReceiptId IS NOT NULL AND SaleDate BETWEEN CAST(@1 AS date) AND CAST(@2 AS date) THEN ClientCode END) AS withReceipt,
          COUNT(DISTINCT CASE WHEN SaleDate BETWEEN CAST(@1 AS date) AND CAST(@2 AS date) THEN VentaId END) AS sales
          FROM dbo.VWchatbot_PANEL_EMBUDO WHERE (Route=@0 OR @0='ALL') AND Since<=CAST(@3 AS date) AND (Until IS NULL OR Until>=CAST(@3 AS date))`,
          params,
        ),
        this.db.query(
          `SELECT Estado AS state,COUNT(*) AS count FROM dbo.VWchatbot_NOTIFICACIONES_RESUMEN
          WHERE (Route=@0 OR @0='ALL') AND CONVERT(date,DATEADD(hour,-6,CreadoEn)) BETWEEN CAST(@1 AS date) AND CAST(@2 AS date) GROUP BY Estado`,
          params.slice(0, 3),
        ),
        this.operations.recent(),
      ]);
      const counts = rows[0];
      return {
        month: report.month,
        route: report.route,
        from: report.from,
        to: report.to,
        updatedAt: new Date().toISOString(),
        source: report.source,
        keyMetric: { label: 'Monto vendido', amount: report.totals.amount },
        sales: Number(counts?.sales || 0),
        quantity: report.totals.quantity,
        funnel: [
          { label: 'Pulperías asignadas', count: Number(counts?.clients || 0) },
          {
            label: 'Con venta web del mes',
            count: Number(counts?.buyers || 0),
          },
          { label: 'Con comprobante', count: Number(counts?.withReceipt || 0) },
        ],
        notifications: {
          enabled: this.notifications.enabled(),
          states: notifications,
        },
        errors,
      };
    } catch {
      throw new ServiceUnavailableException(
        'No fue posible consultar el panel. Intenta de nuevo.',
      );
    }
  }
  async csv(userId: number, query: Record<string, unknown>) {
    const report = await this.summary(userId, query);
    const rows = [
      ['Indicador', 'Valor'],
      ['Mes', report.month],
      ['Ruta', report.route],
      ['Monto vendido (HNL)', report.keyMetric.amount],
      ['Ventas web', report.sales],
      ['Unidades registradas', report.quantity],
      ...report.funnel.map((row) => [row.label, row.count]),
    ];
    return (
      '\uFEFF' +
      rows
        .map((row) =>
          row
            .map((cell) => '"' + String(cell).replaceAll('"', '""') + '"')
            .join(';'),
        )
        .join('\r\n')
    );
  }
}
