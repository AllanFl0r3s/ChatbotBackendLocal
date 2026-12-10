import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { MetricsPdfService } from './metrics-pdf.service';

@Module({
  imports: [RouteAccessModule, TypeOrmModule.forFeature([User])],
  controllers: [MetricsController],
  providers: [MetricsService, MetricsPdfService],
  exports: [MetricsService],
})
export class MetricsModule {}
