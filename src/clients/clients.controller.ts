import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ClientsService } from './clients.service';
import { OperationalWriterGuard } from '../auth/guards/operational-writer.guard';

@UseGuards(AuthGuard('jwt'), OperationalWriterGuard)
@Controller('clients')
export class ClientsController {
  constructor(private readonly service: ClientsService) {}

  /** Devuelve el territorio de la cuenta autenticada. */
  @Get('context')
  context(@Req() req: { user: { userId: number } }) {
    return this.service.context(Number(req.user.userId));
  }

  /** El JWT identifica al creador; el cuerpo admite ubicación opcional, nunca ruta ni identidad. */
  @Post()
  create(@Req() req: { user: { userId: number } }, @Body() body: unknown) {
    return this.service.create(Number(req.user.userId), body);
  }
}
