import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MetricsService } from './metrics.service';

@UseGuards(AuthGuard('jwt'))
@Controller('metrics')
export class MetricsController {
  constructor(private readonly service: MetricsService) {}

  /** Usa el mismo JWT y la misma restricción por ruta que las métricas de clientes. */
  @Get('products')
  products(@Req() req: { user: { userId: number } }, @Query() query: Record<string, unknown>) {
    return this.service.products(Number(req.user.userId), query);
  }

  /** La identidad proviene del JWT; el cliente no decide qué usuario consulta. */
  @Get('purchases')
  ranking(
    @Req() req: { user: { userId: number } },
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.ranking(Number(req.user.userId), query);
  }
}
