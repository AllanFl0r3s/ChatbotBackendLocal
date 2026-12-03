import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { SalesReceiptsController } from './sales-receipts.controller';
import { SalesReceiptsService } from './sales-receipts.service';
import { ReceiptRateGuard } from './receipt-rate.guard';

@Module({ imports: [RouteAccessModule], controllers: [SalesController, SalesReceiptsController],
  providers: [SalesService, SalesReceiptsService, ReceiptRateGuard] })
export class SalesModule {}
