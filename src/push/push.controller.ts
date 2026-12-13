import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { OperationalWriterGuard } from '../auth/guards/operational-writer.guard';
import { PushService } from './push.service';
import type { PushActor } from './push.service';
@UseGuards(AuthGuard('jwt'), OperationalWriterGuard)
@Controller('push')
export class PushController {
  constructor(private readonly service: PushService) {}
  @Get('config') @Header('Cache-Control', 'no-store') config() {
    return this.service.configuration();
  }
  @Post('subscriptions') subscribe(
    @Req() r: { user: PushActor },
    @Body() b: unknown,
  ) {
    return this.service.subscribe(r.user, b);
  }
  @Post('status') @Header('Cache-Control', 'no-store') status(
    @Req() r: { user: PushActor },
    @Body() b: unknown,
  ) {
    return this.service.status(r.user, b);
  }
  @Delete('subscriptions') disable(
    @Req() r: { user: PushActor },
    @Body() b: unknown,
  ) {
    return this.service.disable(r.user, b);
  }
  @Post('test') test(@Req() r: { user: PushActor }, @Body() b: unknown) {
    return this.service.test(r.user, b);
  }
}
