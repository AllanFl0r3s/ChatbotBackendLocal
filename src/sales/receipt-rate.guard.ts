import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';

/** Limita intentos autenticados por cuenta y por proceso, antes de recibir el archivo. */
@Injectable()
export class ReceiptRateGuard implements CanActivate {
  private readonly attempts = new Map<number, { count: number; expires: number }>();
  canActivate(context: ExecutionContext): boolean {
    const userId = context.switchToHttp().getRequest().user?.userId;
    const now = Date.now();
    for (const [id, entry] of this.attempts) if (entry.expires <= now) this.attempts.delete(id);
    const entry = this.attempts.get(userId) ?? { count: 0, expires: now + 60000 };
    if (!Number.isSafeInteger(userId) || entry.count >= 20 || (!this.attempts.has(userId) && this.attempts.size >= 10000))
      throw new HttpException('Espera un minuto antes de adjuntar más comprobantes.', 429);
    entry.count++; this.attempts.set(userId, entry);
    return true;
  }
}
