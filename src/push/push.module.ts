import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { AuthModule } from '../auth/auth.module';
import { PushService } from './push.service';
import { PushController } from './push.controller';
import { PushTransport } from './push-transport';
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([User])],
  controllers: [PushController],
  providers: [PushService, PushTransport],
})
export class PushModule {}
