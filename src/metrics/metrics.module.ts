import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Module({
  imports: [RouteAccessModule],
  controllers: [MetricsController],
  providers: [MetricsService],
})
export class MetricsModule {}
