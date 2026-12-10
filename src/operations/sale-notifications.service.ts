import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { User } from '../users/user.entity';

export const SALE_NOTIFICATION_SUBJECT = 'Venta registrada en Istmania';
export const SALE_NOTIFICATION_TEXT =
  'Tu venta quedó guardada correctamente en Istmania.';

@Injectable()
export class SaleNotificationsService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private readonly logger = new Logger(SaleNotificationsService.name);
  constructor(
    private readonly config: ConfigService,
    @InjectDataSource('prodConnection') private readonly db: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}
  enabled() {
    return this.config.get('NOTIFICATIONS_ENABLED') === 'true';
  }
  onModuleInit() {
    if (this.enabled()) {
      this.timer = setInterval(() => void this.runOnce(), 60000);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  async runOnce() {
    if (!this.enabled() || this.busy) return;
    // Sin configuración no se reclaman trabajos ni se consumen sus reintentos.
    const key = this.config.get<string>('BREVO_API_KEY'),
      sender =
        this.config.get<string>('NOTIFICATION_FROM_EMAIL') ||
        this.config.get<string>('RECOVERY_FROM_EMAIL');
    const origin = this.config.get<string>('FRONTEND_URL');
    try {
      const url = new URL(origin || '');
      if (
        !key ||
        !sender ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender) ||
        url.protocol !== 'https:' ||
        url.origin !== origin
      )
        throw Error();
    } catch {
      this.logger.warn({
        event: 'notification.configuration',
        code: 'CONFIGURATION',
      });
      return;
    }
    this.busy = true;
    try {
      const lease = randomUUID();
      const jobs = await this.db.query(
        'EXEC academico.TomarNotificacionesVenta @Lease=@0',
        [lease],
      );
      for (const job of jobs) {
        let state = 'PENDIENTE',
          code = 'PROVIDER_RETRY';
        try {
          const user = await this.users.findOne({
            where: { id: Number(job.userId) },
            relations: ['role'],
          });
          const email = user?.email?.trim();
          if (
            !user?.estado ||
            !user.role?.estado ||
            ![1, 2].includes(user.roleId) ||
            !email ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            /@(?:.*\.)?(example\.(com|org|net)|invalid|test)$/i.test(email)
          ) {
            state = 'OMITIDA';
            code = 'RECIPIENT_UNAVAILABLE';
          } else {
            const response = await fetch(
              'https://api.brevo.com/v3/smtp/email',
              {
                method: 'POST',
                signal: AbortSignal.timeout(10000),
                headers: {
                  'api-key': key!,
                  'Content-Type': 'application/json',
                  accept: 'application/json',
                },
                body: JSON.stringify({
                  sender: { email: sender, name: 'Istmania' },
                  to: [{ email }],
                  subject: SALE_NOTIFICATION_SUBJECT,
                  headers: { idempotencyKey: job.id },
                  textContent: `${SALE_NOTIFICATION_TEXT}\nVenta #${job.saleId}\n${origin}/sales/receipts?month=${job.month}&sale=${job.saleId}\nDemostración académica: datos ficticios.`,
                }),
              },
            );
            if (response.ok) {
              state = 'ENVIADA';
              code = 'ACCEPTED';
            }
          }
        } catch {
          /* Se conserva la venta; la cola vuelve a intentar en 15 minutos. */
        }
        await this.db.query(
          'EXEC academico.FinalizarNotificacionVenta @Id=@0,@Lease=@1,@Estado=@2,@Codigo=@3',
          [job.id, lease, state, code],
        );
        this.logger.log({
          event: 'notification.result',
          code,
          saleId: job.saleId,
        });
      }
    } catch {
      this.logger.error({ event: 'notification.worker', code: 'WORKER_RETRY' });
    } finally {
      this.busy = false;
    }
  }
}
