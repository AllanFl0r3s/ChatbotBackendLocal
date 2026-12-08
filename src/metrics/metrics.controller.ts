import { Controller, Get, Header, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MetricsService } from './metrics.service';
import { MetricsPdfService } from './metrics-pdf.service';

@UseGuards(AuthGuard('jwt'))
@Controller('metrics')
export class MetricsController {
  constructor(private readonly service: MetricsService, private readonly pdf: MetricsPdfService) {}

  /** El PDF es privado y se descarga usando el mismo JWT del vendedor. */
  @Get('sales.pdf')
  @Header('Cache-Control', 'no-store')
  async download(@Req() req: { user: { userId: number } }, @Query() query: Record<string, unknown>) {
    const file = await this.pdf.download(Number(req.user.userId), query);
    return new StreamableFile(file.buffer, { type: 'application/pdf',
      disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }

  /** Usa el mismo JWT y la misma restricción por ruta que las métricas de clientes. */
  @Get('products')
  products(@Req() req: { user: { userId: number } }, @Query() query: Record<string, unknown>) {
    return this.service.products(Number(req.user.userId), query);
  }

  /** La identidad proviene del JWT; el cliente no decide qué usuario consulta. */
  @Get('purchases')
  @Header('Cache-Control', 'no-store')
  ranking(
    @Req() req: { user: { userId: number } },
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.ranking(Number(req.user.userId), query);
  }
}
