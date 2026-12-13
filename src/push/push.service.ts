import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  ServiceUnavailableException,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { createECDH, createHash, randomUUID } from 'node:crypto';
import { User } from '../users/user.entity';
import { AuthSessionsService } from '../auth/auth-sessions.service';
import { pushEndpoint, pushSubscription } from './push-input';
import { PushTransport } from './push-transport';
export type PushActor = {
  userId: number;
  sessionId: string;
  expiresAt: number;
};
const fingerprint = (hash: string) =>
  createHash('sha256').update(hash).digest('hex');
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private limits = new Map<string, { count: number; until: number }>();
  private readonly logger = new Logger(PushService.name);
  constructor(
    private readonly config: ConfigService,
    @InjectDataSource('prodConnection') private readonly db: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly sessions: AuthSessionsService,
    private readonly transport: PushTransport,
  ) {}
  private settings() {
    try {
      if (this.config.get('PUSH_ENABLED') !== 'true') return null;
      const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY') || '',
        privateKey = this.config.get<string>('VAPID_PRIVATE_KEY') || '',
        subject = this.config.get<string>('VAPID_SUBJECT') || '',
        origin = this.config.get<string>('FRONTEND_URL') || '';
      const url = new URL(origin);
      if (
        url.protocol !== 'https:' ||
        url.origin !== origin ||
        (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject) &&
          subject !== origin + '/privacidad')
      )
        return null;
      const pair = createECDH('prime256v1');
      pair.setPrivateKey(Buffer.from(privateKey, 'base64url'));
      if (pair.getPublicKey().toString('base64url') !== publicKey) return null;
      return { origin, vapid: { subject, publicKey, privateKey } };
    } catch {
      return null;
    }
  }
  configuration() {
    const s = this.settings();
    return { enabled: !!s, publicKey: s?.vapid.publicKey || null };
  }
  onModuleInit() {
    if (this.settings()) {
      this.timer = setInterval(() => void this.runOnce(), 30000);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private enabled() {
    if (!this.settings())
      throw new ServiceUnavailableException(
        'Los avisos del celular todavía no están configurados.',
      );
  }
  async subscribe(actor: PushActor, raw: unknown) {
    this.enabled();
    const subscription = pushSubscription(raw);
    const user = await this.users.findOne({ where: { id: actor.userId } });
    if (!user?.passwordHash) throw new UnauthorizedException();
    try {
      await this.db.query(
        'EXEC academico.GuardarDispositivoPush @Usuario=@0,@Sesion=@1,@Expira=@2,@Credencial=@3,@Endpoint=@4,@P256dh=@5,@Auth=@6',
        [
          actor.userId,
          actor.sessionId,
          actor.expiresAt,
          fingerprint(user.passwordHash),
          subscription.endpoint,
          subscription.keys.p256dh,
          subscription.keys.auth,
        ],
      );
      return { active: true };
    } catch (e) {
      const n = Number(e?.driverError?.number ?? e?.number);
      if (n === 53701 || n === 53702)
        throw new ConflictException(
          n === 53702
            ? 'Desactiva los avisos de otro dispositivo antes de agregar uno más.'
            : 'La suscripción cambió. Desactiva los avisos y vuelve a activarlos.',
        );
      throw new ServiceUnavailableException(
        'No fue posible activar los avisos. Revisa la migración 026.',
      );
    }
  }
  private endpointBody(raw: unknown) {
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      Object.keys(raw).some((k) => k !== 'endpoint')
    )
      throw new BadRequestException('Dispositivo no válido.');
    return pushEndpoint((raw as any).endpoint);
  }
  async status(actor: PushActor, raw: unknown) {
    const endpoint = this.endpointBody(raw);
    try {
      const rows = await this.db.query(
        'EXEC academico.EstadoPush @Usuario=@0,@Sesion=@1,@Endpoint=@2',
        [actor.userId, actor.sessionId, endpoint],
      );
      return { active: !!rows[0]?.active };
    } catch {
      throw new ServiceUnavailableException(
        'No fue posible comprobar los avisos.',
      );
    }
  }
  async disable(actor: PushActor, raw: unknown) {
    await this.db.query(
      'EXEC academico.DesactivarDispositivoPush @Usuario=@0,@Endpoint=@1',
      [actor.userId, this.endpointBody(raw)],
    );
    return { active: false };
  }
  async test(actor: PushActor, raw: unknown) {
    this.enabled();
    const endpoint = this.endpointBody(raw),
      now = Date.now(),
      key = String(actor.userId);
    let slot = this.limits.get(key);
    if (!slot || slot.until < now) {
      if (this.limits.size > 2000) this.limits.clear();
      slot = { count: 0, until: now + 900000 };
      this.limits.set(key, slot);
    }
    if (++slot.count > 3)
      throw new HttpException(
        'Espera unos minutos antes de volver a probar.',
        429,
      );
    try {
      await this.db.query(
        'EXEC academico.ProbarPush @Usuario=@0,@Sesion=@1,@Endpoint=@2',
        [actor.userId, actor.sessionId, endpoint],
      );
      return { queued: true };
    } catch {
      throw new ConflictException(
        'Activa primero los avisos en este dispositivo.',
      );
    }
  }
  async runOnce() {
    const settings = this.settings();
    if (!settings || this.busy) return;
    this.busy = true;
    try {
      const lease = randomUUID(),
        jobs = await this.db.query('EXEC academico.TomarPush @Lease=@0', [
          lease,
        ]);
      for (const job of jobs) {
        let state = 'PENDIENTE',
          code = 'PROVIDER_RETRY',
          invalid = false;
        try {
          const user = await this.users.findOne({
            where: { id: Number(job.userId) },
            relations: ['role'],
          });
          if (
            !job.active ||
            Number(job.deviceUserId) !== Number(job.userId) ||
            !user?.estado ||
            !user.role?.estado ||
            ![1, 2].includes(user.roleId) ||
            !user.passwordHash ||
            fingerprint(user.passwordHash) !== job.credential
          )
            throw new UnauthorizedException();
          await this.sessions.assertActive(
            user.id,
            job.sessionId,
            Number(job.expiresAt),
          );
          const endpoint = pushEndpoint(job.endpoint);
          pushSubscription({
            endpoint,
            keys: { p256dh: job.p256dh, auth: job.auth },
          });
          const test = job.kind === 'PRUEBA',
            url =
              settings.origin +
              (test
                ? '/sales/new'
                : `/sales/receipts?month=${job.month}&sale=${job.saleId}`);
          const payload = JSON.stringify({
            notification: {
              title: test
                ? 'Avisos activados · Istmania'
                : 'Venta registrada · Istmania',
              body: test
                ? 'Este celular ya puede recibir los avisos de tus ventas.'
                : `Tu venta #${job.saleId} quedó guardada correctamente.`,
              icon: settings.origin + '/icons/icon-192.png',
              tag: test ? 'istmania-prueba' : `istmania-venta-${job.saleId}`,
              renotify: false,
              data: {
                onActionClick: { default: { operation: 'openWindow', url } },
              },
            },
          });
          await this.transport.send(
            { endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
            payload,
            settings.vapid,
          );
          state = 'ENVIADA';
          code = 'ACCEPTED';
        } catch (e) {
          if (e instanceof UnauthorizedException) {
            state = 'OMITIDA';
            code = 'SESSION_UNAVAILABLE';
            invalid = true;
          } else if (
            e instanceof BadRequestException ||
            [404, 410].includes(Number(e?.statusCode))
          ) {
            state = 'OMITIDA';
            code = 'SUBSCRIPTION_EXPIRED';
            invalid = true;
          }
        }
        await this.db.query(
          'EXEC academico.FinalizarPush @Id=@0,@Lease=@1,@Estado=@2,@Codigo=@3,@Invalido=@4',
          [job.id, lease, state, code, invalid],
        );
        this.logger.log({ event: 'push.result', code });
      }
    } catch {
      this.logger.error({ event: 'push.worker', code: 'PUSH_RETRY' });
    } finally {
      this.busy = false;
    }
  }
}
