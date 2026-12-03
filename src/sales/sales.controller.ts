import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SalesService } from './sales.service';
import { OperationalWriterGuard } from '../auth/guards/operational-writer.guard';

@UseGuards(AuthGuard('jwt'), OperationalWriterGuard)
@Controller('sales')
export class SalesController {
  constructor(private readonly service: SalesService) {}
  /** La identidad proviene del JWT; la ruta nunca se selecciona desde el formulario. */
  @Get('options')
  options(@Req() req: { user: { userId: number } }) { return this.service.options(Number(req.user.userId)); }
  /** Registra el precio y las unidades validados por el servidor. */
  @Post()
  create(@Req() req: { user: { userId: number } }, @Body() body: unknown) {
    return this.service.create(Number(req.user.userId), body);
  }
}
