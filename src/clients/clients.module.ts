import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';

@Module({ imports: [RouteAccessModule], controllers: [ClientsController], providers: [ClientsService] })
export class ClientsModule {}
