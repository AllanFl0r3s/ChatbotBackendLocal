import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { MetricsPdfService } from './metrics-pdf.service';
import { renderSalesPdf } from './sales-pdf';

// La generación binaria se prueba con SQL/HTTP real; aquí se aísla la autorización.
jest.mock('./sales-pdf', () => ({ renderSalesPdf: jest.fn() }));

describe('PDF privado de ventas', () => {
  const metrics = { ranking: jest.fn(), products: jest.fn() }, access = { resolve: jest.fn() }, users = { findOne: jest.fn() };
  const report = { route: 'S01', month: '2026-11', from: '2026-11-01', to: '2026-11-30',
    updatedAt: '2026-11-30T20:00:00Z', sort: 'amount', limit: 50, rows: [],
    totals: { amount: 0, quantity: 0, clients: 0, records: 0 } };
  let service: MetricsPdfService;
  beforeEach(() => {
    jest.resetAllMocks(); metrics.ranking.mockResolvedValue(report);
    users.findOne.mockResolvedValue({ id: 2, nombre: 'Vendedor José Núñez', usuario: 'vendedor.prueba', estado: true });
    access.resolve.mockResolvedValue('S01');
    jest.mocked(renderSalesPdf).mockResolvedValue(Buffer.from('%PDF-1.7 prueba'));
    service = new MetricsPdfService(metrics as any, access as any, users as any);
  });
  it('genera un PDF válido incluso sin ventas, con la identidad consultada en el servidor', async () => {
    const file = await service.download(2, { month: '2026-11' });
    expect(file.buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.filename).toBe('ventas-S01-2026-11-pulperias.pdf');
    expect(users.findOne.mock.calls[0][0].where).toEqual({ id: 2 });
    expect(renderSalesPdf).toHaveBeenCalledWith(expect.objectContaining({nombre:'Vendedor José Núñez'}), report, 'S01');
    expect(access.resolve).toHaveBeenCalledWith(2, 'S01');
  });
  it.each([{ userId: 1 }, { route: 'S02' }, { nombre: 'Otra persona' }, { view: 'all' }, { sort: 'invalid' }])(
    'rechaza identidades y filtros inyectados %p', async query => {
      await expect(service.download(2, query)).rejects.toBeInstanceOf(BadRequestException);
      expect(metrics.ranking).not.toHaveBeenCalled(); expect(metrics.products).not.toHaveBeenCalled();
    });
  it('rechaza una cuenta desactivada y una reasignación antes de entregar el documento', async () => {
    users.findOne.mockResolvedValue({ estado: false });
    await expect(service.download(2, {})).rejects.toBeInstanceOf(ForbiddenException);
    users.findOne.mockResolvedValue({ estado: true }); access.resolve.mockRejectedValue(new ForbiddenException());
    await expect(service.download(2, {})).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('exporta productos solo desde la consulta autorizada y distingue errores de SQL', async () => {
    metrics.products.mockResolvedValue({ ...report, limit: 10, sort: 'quantity', totals: { amount: 0, quantity: 0, products: 0, records: 0 } });
    expect((await service.download(2, { view: 'products', month: '2026-11' })).filename).toContain('productos.pdf');
    expect(metrics.products).toHaveBeenCalledWith(2, { month: '2026-11' });
    expect(metrics.ranking).not.toHaveBeenCalled();
    metrics.products.mockRejectedValue(new ServiceUnavailableException('SQL'));
    await expect(service.download(2, { view: 'products' })).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
