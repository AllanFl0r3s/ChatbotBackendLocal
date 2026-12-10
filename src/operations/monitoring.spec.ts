import { MonitoringService, operationRoute } from './monitoring.service';
describe('Monitoreo sin información sensible', () => {
  it('solo almacena un grupo conocido, nunca el contenido de una URL', async () => {
    const db = { query: jest.fn().mockResolvedValue([]) },
      service = new MonitoringService(db as any);
    await service.record('web', '/reset-password?token=secreto');
    expect(db.query.mock.calls[0][1]).toEqual(['web', 'other']);
    expect(operationRoute('sales')).toBe('sales');
  });
  it('limita los reportes por origen para proteger el servicio', () => {
    const service = new MonitoringService({} as any);
    for (let n = 0; n < 20; n++) expect(service.allow('prueba')).toBe(true);
    expect(service.allow('prueba')).toBe(false);
  });
});
