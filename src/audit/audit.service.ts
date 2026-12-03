import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { metricsPeriod } from '../metrics/metrics.service';
import { USER_ROUTES } from '../route-access/route-access.service';

export const AUDIT_ACTIONS = ['CLIENTE_CREADO', 'VENTA_REGISTRADA', 'COMPROBANTE_ADJUNTADO'];

@Injectable()
export class AuditService {
  constructor(@InjectDataSource('prodConnection') private readonly db: DataSource) {}

  /** Pagina eventos por ID; las fechas son las del registro real, no el reloj comercial del fixture. */
  async list(query: Record<string, unknown>) {
    if (Object.keys(query).some(key => !['month', 'action', 'route', 'before'].includes(key)))
      throw new BadRequestException('Filtros de auditoría no válidos.');
    const today = new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
    const period = metricsPeriod(query.month, today);
    const action = query.action ?? '', route = query.route ?? '', before = query.before ?? '';
    if (typeof action !== 'string' || action !== '' && !AUDIT_ACTIONS.includes(action)
      || typeof route !== 'string' || route !== '' && !USER_ROUTES.includes(route)
      || typeof before !== 'string' || before !== '' && (!/^[1-9]\d{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n))
      throw new BadRequestException('Filtros de auditoría no válidos.');
    try {
      const rows = await this.db.query(`SELECT TOP(51) id,createdAt,userId,route,action,record,detail
        FROM dbo.VWchatbot_AUDITORIA_COMERCIAL WHERE FechaUTC>=DATEADD(hour,6,CAST(@0 AS datetime2))
          AND FechaUTC<DATEADD(hour,6,DATEADD(day,1,CAST(@1 AS datetime2)))
          AND (@2='' OR action=@2) AND (@3='' OR route=@3)
          AND (@4 IS NULL OR CursorId<CAST(@4 AS bigint)) ORDER BY CursorId DESC`,
        [period.from, period.to, action, route, before || null]);
      return { month: period.from.slice(0, 7), rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
    } catch { throw new ServiceUnavailableException('No fue posible consultar la auditoría. Revisa la migración 022.'); }
  }
}
