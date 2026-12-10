import {
  Controller,
  Get,
  Header,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AdminGuard } from '../auth/guards/admin.guard';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(AuthGuard('jwt'), AdminGuard)
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}
  @Get('summary')
  @Header('Cache-Control', 'no-store')
  summary(@Req() req: any, @Query() query: Record<string, unknown>) {
    return this.dashboard.summary(Number(req.user.userId), query);
  }
  @Get('report.csv')
  @Header('Cache-Control', 'no-store')
  async csv(@Req() req: any, @Query() query: Record<string, unknown>) {
    return new StreamableFile(
      Buffer.from(
        await this.dashboard.csv(Number(req.user.userId), query),
        'utf8',
      ),
      {
        type: 'text/csv; charset=utf-8',
        disposition: 'attachment; filename="reporte-istmania.csv"',
      },
    );
  }
}
