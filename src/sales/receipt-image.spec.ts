import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import sharp from 'sharp';
import { receiptImage, RECEIPT_MAX_BYTES, ReceiptUpload } from './receipt-image';

describe('Contenido de comprobantes', () => {
  const image = () => sharp({ create: { width: 8, height: 8, channels: 3, background: '#08496c' } });
  const file = (buffer: Buffer, mimetype = 'image/png', originalname = 'comprobante.png'): ReceiptUpload =>
    ({ buffer, size: buffer.length, mimetype, originalname });
  it('recrea PNG sin conservar HTML anexado ni el nombre original', async () => {
    const payload = Buffer.from('<script>alert("prueba")</script>');
    const output = await receiptImage(file(Buffer.concat([await image().png().toBuffer(), payload])));
    expect(output.includes(payload)).toBe(false);
    expect((await sharp(output).metadata()).format).toBe('png');
  });
  it('acepta JPEG real y lo normaliza a PNG', async () => {
    const output = await receiptImage(file(await image().jpeg().toBuffer(), 'image/jpeg', 'comprobante.jpg'));
    expect(output.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });
  it.each(['image/svg+xml', 'application/pdf', 'text/html'])('rechaza tipo %s aunque tenga extension PNG', async mime => {
    await expect(receiptImage(file(await image().png().toBuffer(), mime))).rejects.toThrow(BadRequestException);
  });
  it('rechaza SVG renombrado a PNG', async () => {
    await expect(receiptImage(file(Buffer.from('<svg onload="alert(1)"/>')))).rejects.toThrow(BadRequestException);
  });
  it('rechaza imagen truncada y firma JPEG falsa', async () => {
    for (const bytes of ['89504e470d0a1a0a', 'ffd8ff'])
      await expect(receiptImage(file(Buffer.from(bytes, 'hex'), bytes.startsWith('ff') ? 'image/jpeg' : 'image/png', bytes.startsWith('ff') ? 'x.jpg' : 'x.png'))).rejects.toThrow(BadRequestException);
  });
  it('rechaza bytes y dimensiones por encima del limite', async () => {
    await expect(receiptImage(file(Buffer.alloc(RECEIPT_MAX_BYTES + 1)))).rejects.toThrow(PayloadTooLargeException);
    await expect(receiptImage(file(await sharp({ create: { width: 4097, height: 1, channels: 3, background: 'white' } }).png().toBuffer()))).rejects.toThrow(BadRequestException);
  });
  it('exige archivo y extension coherente', async () => {
    await expect(receiptImage()).rejects.toThrow(BadRequestException);
    await expect(receiptImage(file(await image().png().toBuffer(), 'image/png', 'archivo.html'))).rejects.toThrow(BadRequestException);
  });
});
