import { Module } from '@nestjs/common';
import { RouteAccessModule } from '../route-access/route-access.module';
import { CommercialRepository } from './commercial.repository';
import { CommercialChatService } from './commercial-chat.service';
@Module({
  imports: [RouteAccessModule],
  providers: [CommercialRepository, CommercialChatService],
  exports: [CommercialChatService],
})
export class CommercialModule {}
