import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { MetricsService } from './metrics.service';

describe('Top de productos vendidos', () => {
  const access = { resolveReport: jest.fn() }, db = { query: jest.fn() };
  let service: MetricsService;
  beforeEach(() => {
    jest.resetAllMocks(); jest.useFakeTimers().setSystemTime(new Date('2026-11-30T18:00:00Z'));
    access.resolveReport.mockResolvedValue('S01'); db.query.mockResolvedValue([]);
    service = new MetricsService(access as any, db as any);
  });
  afterEach(() => jest.useRealTimers());

  it.each(['2026-12', '2026-13', "2026-11' OR 1=1", ['2026-11']])('rechaza el mes inválido %p', async month => {
    await expect(service.products(2, { month })).rejects.toBeInstanceOf(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('no lee datos si no hay permiso para la ruta', async () => {
    access.resolveReport.mockRejectedValue(new ForbiddenException());
    await expect(service.products(2, { route: 'S02' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.resolveReport).toHaveBeenCalledWith(2, 'S02'); expect(db.query).not.toHaveBeenCalled();
  });
  it('devuelve cantidad, monto y fecha y conserva totales de todos los productos', async () => {
    db.query.mockResolvedValue([{ code: 'PT990000001', name: 'Agua Quartz 600 ml', amount: '125.05',
      quantity: '12.500', records: 2, lastSale: '2026-11-29', totalAmount: '500.15',
      totalQuantity: '30.500', totalProducts: 12, totalRecords: 20 }]);
    const result = await service.products(2, { month: '2026-11' });
    expect(db.query.mock.calls[0][1]).toEqual(['S01', '2026-11-01', '2026-11-30', '2026-11-30']);
    expect(result.limit).toBe(10); expect(result.sort).toBe('quantity');
    expect(result.rows[0]).toEqual({ code: 'PT990000001', name: 'Agua Quartz 600 ml',
      amount: 125.05, quantity: 12.5, records: 2, lastSale: '2026-11-29' });
    expect(result.totals).toEqual({ amount: 500.15, quantity: 30.5, products: 12, records: 20 });
  });
  it('distingue un mes sin ventas de un fallo SQL', async () => {
    expect((await service.products(2, {})).rows).toEqual([]);
    db.query.mockRejectedValue(new Error('Error interno'));
    await expect(service.products(2, {})).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
