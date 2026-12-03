import { Controller, Get, Header, Param, ParseIntPipe, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { OperationalWriterGuard } from '../auth/guards/operational-writer.guard';
import { ReceiptRateGuard } from './receipt-rate.guard';
import { RECEIPT_MAX_BYTES } from './receipt-image';
import type { ReceiptUpload } from './receipt-image';
import { SaleActor, SalesReceiptsService } from './sales-receipts.service';

@UseGuards(AuthGuard('jwt'), OperationalWriterGuard)
@Controller('sales')
export class SalesReceiptsController {
  constructor(private readonly receipts: SalesReceiptsService) {}

  @Get('history')
  @Header('Cache-Control', 'no-store')
  history(@Req() req: { user: SaleActor }, @Query() query: Record<string, unknown>) {
    return this.receipts.history(req.user, query);
  }

  /** Un archivo en memoria; no admite campos para cambiar ruta, usuario ni nombre de destino. */
  @Post(':saleId/receipt')
  @Header('Cache-Control', 'no-store')
  @UseGuards(ReceiptRateGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: RECEIPT_MAX_BYTES, files: 1, fields: 0, parts: 2 } }))
  upload(@Req() req: { user: SaleActor }, @Param('saleId', ParseIntPipe) saleId: number,
    @UploadedFile() file?: ReceiptUpload) {
    return this.receipts.upload(req.user, saleId, file);
  }

  @Get(':saleId/receipt')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@Req() req: { user: SaleActor }, @Param('saleId', ParseIntPipe) saleId: number) {
    const file = await this.receipts.download(req.user, saleId);
    return new StreamableFile(file.buffer, { type: 'image/png', disposition: `attachment; filename="${file.filename}"`, length: file.buffer.length });
  }
}
