import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import sharp from 'sharp';

export const RECEIPT_MAX_BYTES = 2 * 1024 * 1024;
export interface ReceiptUpload { buffer: Buffer; size: number; mimetype: string; originalname: string; }

/** Decodifica y vuelve a crear la imagen: no conserva metadatos ni contenido anexado. */
export async function receiptImage(file?: ReceiptUpload): Promise<Buffer> {
  if (!file?.buffer?.length) throw new BadRequestException('Selecciona una imagen PNG o JPG.');
  if (file.size > RECEIPT_MAX_BYTES || file.buffer.length > RECEIPT_MAX_BYTES)
    throw new PayloadTooLargeException('El comprobante no puede superar 2 MB.');
  const png = file.buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  const jpeg = file.buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  const valid = png && file.mimetype === 'image/png' && /\.png$/i.test(file.originalname)
    || jpeg && file.mimetype === 'image/jpeg' && /\.jpe?g$/i.test(file.originalname);
  if (!valid) throw new BadRequestException('El contenido debe corresponder a una imagen PNG o JPG.');
  let output: Buffer;
  try {
    const image = sharp(file.buffer, { limitInputPixels: 4096 * 4096, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width > 4096 || metadata.height > 4096
      || !['png', 'jpeg'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1)
      throw new Error('Dimensiones o formato no admitidos');
    output = await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb').png().timeout({ seconds: 5 }).toBuffer();
  } catch { throw new BadRequestException('La imagen no es válida. Usa PNG o JPG de hasta 4096 × 4096 píxeles.'); }
  if (output.length > RECEIPT_MAX_BYTES)
    throw new PayloadTooLargeException('La imagen procesada supera 2 MB. Reduce sus dimensiones.');
  return output;
}
