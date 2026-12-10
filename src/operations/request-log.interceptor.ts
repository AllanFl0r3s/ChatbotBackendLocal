import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { randomUUID } from 'node:crypto';
import { MonitoringService, operationRoute } from './monitoring.service';

@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HttpOperation');
  constructor(private readonly operations: MonitoringService) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest(),
      res = context.switchToHttp().getResponse();
    const requestId = randomUUID(),
      start = performance.now(),
      route = operationRoute(
        String(req.route?.path || '')
          .split('/')
          .filter(Boolean)[0],
      );
    res.setHeader('X-Request-ID', requestId);
    const log = (status: number) =>
      this.logger.log({
        event: 'http',
        requestId,
        method: req.method,
        route,
        status,
        milliseconds: Math.round(performance.now() - start),
        ...(req.user?.userId ? { userId: req.user.userId } : {}),
      });
    return next.handle().pipe(
      tap({
        next: () => log(res.statusCode),
        error: (error) => {
          const status = error?.getStatus?.() || 500;
          log(status);
          if (status >= 500) void this.operations.record('api', route);
        },
      }),
    );
  }
}
