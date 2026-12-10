import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { MetricsModule } from '../metrics/metrics.module';
import { MonitoringService } from './monitoring.service';
import { SaleNotificationsService } from './sale-notifications.service';
import { OperationsController } from './operations.controller';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { RequestLogInterceptor } from './request-log.interceptor';

@Global()
@Module({
  imports: [MetricsModule, TypeOrmModule.forFeature([User])],
  controllers: [OperationsController, DashboardController],
  providers: [
    MonitoringService,
    SaleNotificationsService,
    DashboardService,
    { provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor },
  ],
  exports: [MonitoringService],
})
export class OperationsModule {}
