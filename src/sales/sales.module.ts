import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({ imports: [RouteAccessModule], controllers: [SalesController], providers: [SalesService] })
export class SalesModule {}
