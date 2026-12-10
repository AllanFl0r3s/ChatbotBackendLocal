import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  Header,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { MonitoringService } from './monitoring.service';

@Controller()
export class OperationsController {
  constructor(
    private readonly operations: MonitoringService,
    private readonly config: ConfigService,
  ) {}
  @Post('telemetry/errors')
  @HttpCode(204)
  async browser(@Req() req: any, @Body() body: unknown) {
    if (!this.operations.allow(String(req.ip))) return;
    const value =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    // No se reciben mensajes libres, URLs, contraseñas, usuarios ni trazas del navegador.
    if (Object.keys(value).some((key) => key !== 'route')) return;
    await this.operations.record('web', value.route);
  }
  @Get('operations/monitor')
  @Header('Cache-Control', 'no-store')
  async monitor(@Headers('x-monitor-key') key: string) {
    const expected = this.config.get<string>('MONITOR_KEY') || '';
    if (
      expected.length < 32 ||
      !key ||
      Buffer.byteLength(key) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(key), Buffer.from(expected))
    )
      throw new UnauthorizedException();
    return { status: 'ok', groups: await this.operations.recent() };
  }
}
