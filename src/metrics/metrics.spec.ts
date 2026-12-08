import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MetricsService, metricsPeriod } from './metrics.service';

describe('Métricas de compras por ruta', () => {
  const access = { resolveReport: jest.fn() },
    db = { query: jest.fn() };
  let service: MetricsService;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T18:00:00Z'));
    access.resolveReport.mockResolvedValue('S01');
    db.query.mockResolvedValue([]);
    service = new MetricsService(access as any, db as any);
  });
  afterEach(() => jest.useRealTimers());

  it('calcula febrero bisiesto y limita el mes actual al día de Honduras', () => {
    expect(metricsPeriod('2024-02', '2026-11-30')).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
    expect(metricsPeriod('2026-11', '2026-11-15').to).toBe('2026-11-15');
  });
  it.each(['2026-13', '2026-12', "2026-11' OR 1=1", ['2026-11'], '1999-01'])(
    'rechaza el mes inválido %s sin consultar datos',
    async (month) => {
      await expect(service.ranking(2, { month })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(db.query).not.toHaveBeenCalled();
    },
  );
  it('no consulta compras cuando la ruta está revocada o se pide otra ruta', async () => {
    access.resolveReport.mockRejectedValue(new ForbiddenException('Sin permiso'));
    await expect(service.ranking(2, { route: 'S02' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(access.resolveReport).toHaveBeenCalledWith(2, 'S02');
    expect(db.query).not.toHaveBeenCalled();
  });
  it('rechaza órdenes no admitidos en lugar de interpolarlos en SQL', async () => {
    await expect(
      service.ranking(2, { sort: 'amount; DELETE' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it.each(['amount', 'quantity'])(
    'devuelve ambas medidas al ordenar por %s',
    async (sort) => {
      db.query.mockResolvedValue([
        {
          code: 'CLI-001',
          name: 'Pulpería Uno',
          amount: 120.05,
          quantity: 3.5,
          records: 2,
          lastPurchase: '2026-11-29',
          totalAmount: 120.05,
          totalQuantity: 3.5,
          totalClients: 1,
          totalRecords: 2,
        },
      ]);
      const result = await service.ranking(2, { month: '2026-11', sort });
      expect(db.query.mock.calls[0][1]).toEqual([
        'S01',
        '2026-11-01',
        '2026-11-30',
        '2026-11-30',
      ]);
      expect(result.rows[0]).toEqual({
        code: 'CLI-001',
        name: 'Pulpería Uno',
        amount: 120.05,
        quantity: 3.5,
        records: 2,
        lastPurchase: '2026-11-29',
        zone: null,
        location: null,
      });
      expect(result.totals).toEqual({
        amount: 120.05,
        quantity: 3.5,
        clients: 1,
        records: 2,
      });
    },
  );
  it('distingue un mes sin compras de una falla de conexión', async () => {
    expect((await service.ranking(2, {})).totals.amount).toBe(0);
    db.query.mockRejectedValue(new Error('SQL caído'));
    await expect(service.ranking(2, {})).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
  it('incluye el punto y la colonia de los clientes del reporte autorizado', async () => {
    db.query.mockResolvedValue([{code: 'CLI-051', name: 'Prueba', amount: 10, quantity: 1, records: 1,
      zone: 'Colonia de prueba', latitude: '15.500000', longitude: '-88.030000', accuracy: '12.50'}]);
    const report = await service.ranking(2, {});
    expect(report.rows[0].zone).toBe('Colonia de prueba');
    expect(report.rows[0].location).toEqual({latitude: 15.5, longitude: -88.03, accuracy: 12.5});
  });
});
