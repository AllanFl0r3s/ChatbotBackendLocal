import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export const OPERATION_ROUTES = [
  'auth',
  'chat',
  'sales',
  'clients',
  'metrics',
  'users',
  'audit',
  'dashboard',
  'other',
];
export function operationRoute(value: unknown) {
  return typeof value === 'string' && OPERATION_ROUTES.includes(value)
    ? value
    : 'other';
}
@Injectable()
export class MonitoringService {
  private readonly logger = new Logger(MonitoringService.name);
  private buckets = new Map<string, { count: number; until: number }>();
  constructor(
    @InjectDataSource('prodConnection') private readonly db: DataSource,
  ) {}
  allow(key: string) {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.until < now) {
      if (this.buckets.size > 5000) this.buckets.clear();
      bucket = { count: 0, until: now + 60000 };
      this.buckets.set(key, bucket);
    }
    return ++bucket.count <= 20;
  }
  async record(source: 'web' | 'api', route: unknown) {
    try {
      await this.db.query(
        'EXEC academico.RegistrarErrorOperacion @Origen=@0,@Ruta=@1',
        [source, operationRoute(route)],
      );
    } catch {
      this.logger.error({ event: 'monitor.storage', code: 'MONITOR_STORAGE' });
    }
  }
  async recent() {
    try {
      return await this.db
        .query(`SELECT Origen AS source,Ruta AS route,Cantidad AS count,
      CONVERT(varchar(33),UltimoUTC,126)+'Z' AS lastSeen FROM dbo.VWchatbot_ERRORES_OPERACION
      WHERE UltimoUTC>=DATEADD(minute,-15,SYSUTCDATETIME()) ORDER BY Cantidad DESC`);
    } catch {
      throw new ServiceUnavailableException(
        'No fue posible consultar el estado de operación.',
      );
    }
  }
}
