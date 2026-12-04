import PDFDocument from 'pdfkit';
import { join } from 'node:path';
import type { MetricsService } from './metrics.service';

export type SalesReport = Awaited<ReturnType<MetricsService['ranking']>> | Awaited<ReturnType<MetricsService['products']>>;
const BLUE = '#08496c', INK = '#172f42', MUTED = '#526a7b';
const money = (value: number) => `L ${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const quantity = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 });
const date = (value: string) => value.split('-').reverse().join('/');
// Helvetica conserva los acentos españoles; sustituye caracteres que no puede representar.
const text = (value: string) => value.normalize('NFC').replace(/[\u2010-\u2015]/g, '-').replace(/[^\x20-\x7e\xa0-\xff\u20ac]/g, '?');

/** Dibuja un resumen paginado sin depender del navegador ni de imágenes externas. */
export function renderSalesPdf(seller: { nombre: string; usuario?: string | null; roleId?: number }, report: SalesReport, territory: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true,
      info: { Title: `Reporte de ventas ${territory} ${report.month}`, Author: 'Istmania', Subject: 'Demostración académica' } });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk)); doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    try {
      const products = 'products' in report.totals;
      const width = doc.page.width - 72;
      const logo = join(__dirname, 'assets', 'istmania-logo.png');
      const header = () => {
        doc.rect(0, 0, doc.page.width, 88).fill(BLUE);
        doc.rect(0, 85, doc.page.width, 3).fill('#ed1745');
        doc.roundedRect(36, 20, 160, 48, 8).fill('white');
        // La ventana muestra la marca completa y oculta el margen blanco del archivo original.
        doc.save().rect(42, 25, 148, 38).clip().image(logo, 40, 0, { width: 150 }).restore();
        doc.fillColor('white').font('Helvetica-Bold').fontSize(20).text('Reporte de ventas', 218, 28, { width: 340 });
        doc.font('Helvetica').fontSize(10).text(products ? 'Productos más vendidos' : 'Ventas por pulpería', 218, 55, { width: 340 });
      };
      header();
      doc.fillColor(MUTED).fontSize(9).text(seller.roleId === 1 ? 'ADMINISTRADOR' : 'VENDEDOR', 36, 110);
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(text(seller.nombre), 36, 124, { width });
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`Usuario: ${text(seller.usuario || '-')}  |  Ruta: ${text(territory)}`, 36, doc.y + 6, { width });
      doc.text(`Período: ${date(report.from)} al ${date(report.to)}`, 36, doc.y + 5, { width });
      const generated = new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', dateStyle: 'short', timeStyle: 'short' }).format(new Date(report.updatedAt));
      doc.text(`Generado: ${text(generated)} (Honduras)`, 36, doc.y + 5, { width });
      let y = doc.y + 18;
      const count = 'products' in report.totals ? report.totals.products : report.totals.clients;
      const cards = [['Monto vendido', money(report.totals.amount)], ['Cantidad registrada', quantity(report.totals.quantity)],
        [products ? 'Productos con ventas' : 'Pulperías con compras', quantity(count)]];
      cards.forEach(([label, value], index) => {
        const cardWidth = (width - 20) / 3, x = 36 + index * (cardWidth + 10);
        doc.roundedRect(x, y, cardWidth, 62, 6).fill('#edf4f9');
        doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(label, x + 10, y + 10, { width: cardWidth - 20 });
        let fontSize = 16;
        doc.font('Helvetica-Bold').fontSize(fontSize);
        while (doc.widthOfString(value) > cardWidth - 20 && fontSize > 9) doc.fontSize(--fontSize);
        doc.fillColor(BLUE).text(value, x + 10, y + 29, { width: cardWidth - 20, lineBreak: false });
      });
      y += 83;
      const sectionTitle = products ? `Top ${report.limit} de productos por cantidad` : `Hasta ${report.limit} pulperías por ${report.sort === 'quantity' ? 'cantidad' : 'monto'}`;
      doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(sectionTitle, 36, y, { width });
      y = doc.y + 10;
      const columns = [22, 74, width - 22 - 74 - 58 - 93 - 72, 58, 93, 72];
      const labels = ['#', 'Código', products ? 'Producto' : 'Pulpería', 'Cantidad', 'Monto vendido', products ? 'Última venta' : 'Última compra'];
      const tableHeader = () => {
        doc.rect(36, y, width, 27).fill(BLUE);
        let x = 36;
        labels.forEach((label, index) => {
          doc.font('Helvetica-Bold').fontSize(8).fillColor('white').text(label, x + 5, y + 9, { width: columns[index] - 10, lineBreak: false });
          x += columns[index];
        });
        y += 27;
      };
      tableHeader();
      report.rows.forEach((row, index) => {
        const last = 'lastSale' in row ? row.lastSale : row.lastPurchase;
        const values = [String(index + 1), row.code, row.name, quantity(row.quantity), money(row.amount), date(last)];
        doc.font('Helvetica').fontSize(8);
        const rowHeight = Math.max(30, ...values.map((value, col) => doc.heightOfString(text(value), { width: columns[col] - 10 }) + 16));
        if (y + rowHeight > doc.page.height - 90) { doc.addPage(); header(); y = 108; tableHeader(); }
        doc.rect(36, y, width, rowHeight).fill(index % 2 ? '#f3f7fa' : 'white');
        let x = 36;
        values.forEach((value, col) => {
          doc.font('Helvetica').fontSize(8).fillColor(INK).text(text(value), x + 5, y + 8,
            { width: columns[col] - 10, align: col === 3 || col === 4 ? 'right' : 'left' });
          x += columns[col];
        });
        y += rowHeight;
      });
      if (!report.rows.length) { doc.font('Helvetica').fontSize(10).fillColor(MUTED).text('No hay ventas registradas para esta ruta en el período seleccionado.', 46, y + 18, { width: width - 20 }); y += 55; }
      const notes = `Registros de venta: ${report.totals.records}. El resumen incluye todas las coincidencias; la tabla muestra hasta ${report.limit}.\nLas cantidades son unidades del historial, no cajas ni litros. Las fechas corresponden al mes consultado.\nVentas a clientes actualmente asignados a la ruta. Datos ficticios de demostración, sin validez comercial.`;
      doc.font('Helvetica').fontSize(8);
      if (y + 16 + doc.heightOfString(notes, { width, lineGap: 4 }) > doc.page.height - 76) { doc.addPage(); header(); y = 108; }
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(notes, 36, y + 16, { width, lineGap: 4 });
      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index++) {
        doc.switchToPage(index);
        doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`Istmania  |  ${report.month}  |  ${text(territory)}`, 36, doc.page.height - 54, { lineBreak: false });
        doc.text(`Página ${index + 1} de ${pages.count}`, doc.page.width - 150, doc.page.height - 54, { width: 114, align: 'right', lineBreak: false });
      }
      doc.end();
    } catch (error) { doc.destroy(); reject(error); }
  });
}
