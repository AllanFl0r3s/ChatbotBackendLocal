import { DashboardService } from './dashboard.service';
describe('Panel administrativo y exportación', () => {
  it('conserva el filtro autorizado, el monto y el embudo del mismo reporte', async () => {
    const metrics = {
      ranking: jest
        .fn()
        .mockResolvedValue({
          route: 'S01',
          month: '2026-11',
          from: '2026-11-01',
          to: '2026-11-27',
          source: 'Datos ficticios',
          totals: { amount: 500, quantity: 20 },
        }),
    };
    const db = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          { clients: 5, buyers: 3, withReceipt: 1, sales: 4 },
        ])
        .mockResolvedValueOnce([]),
    };
    const service = new DashboardService(
      metrics as any,
      db as any,
      { enabled: () => false } as any,
      { recent: async () => [] } as any,
    );
    const report = await service.summary(1, { month: '2026-11', route: 'S01' });
    expect(metrics.ranking).toHaveBeenCalledWith(1, {
      month: '2026-11',
      route: 'S01',
    });
    expect(report.keyMetric.amount).toBe(500);
    expect(report.funnel.map((s) => s.count)).toEqual([5, 3, 1]);
    expect(report.notifications.enabled).toBe(false);
  });
});
