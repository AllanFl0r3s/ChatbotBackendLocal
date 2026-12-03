import { BadRequestException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { SalesReceiptsService } from './sales-receipts.service';
import { ReceiptRateGuard } from './receipt-rate.guard';

describe('Propiedad de comprobantes', () => {
  const actor = { userId: 15, roleId: 2 };
  let access: { resolve: jest.Mock }, db: { query: jest.Mock }, service: SalesReceiptsService;
  beforeEach(() => {
    access = { resolve: jest.fn().mockResolvedValue('S01') }; db = { query: jest.fn() };
    service = new SalesReceiptsService(access as any, db as any);
  });
  it('no decodifica ni guarda archivos de una venta ajena', async () => {
    db.query.mockRejectedValue({ number: 53510 });
    await expect(service.upload(actor, 8)).rejects.toThrow(NotFoundException);
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query.mock.calls[0][1]).toEqual([15, 'S01', false, 8, false]);
  });
  it('un supervisor no consulta historial ni descarga archivos', async () => {
    await expect(service.history({ ...actor, roleId: 3 }, { month: '2026-01' })).rejects.toThrow(ForbiddenException);
    await expect(service.download({ ...actor, roleId: 3 }, 8)).rejects.toThrow(ForbiddenException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('no acepta usuario ni ruta enviados como filtros', async () => {
    await expect(service.history(actor, { month: '2026-01', userId: 99 })).rejects.toThrow(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('descarga unicamente los bytes devueltos por la consulta autorizada', async () => {
    const content = Buffer.from('imagen de prueba');
    db.query.mockResolvedValue([{ id: 'id-generado', content }]);
    expect(await service.download(actor, 8)).toEqual({ buffer: content, filename: 'comprobante-venta-8-id-generado.png' });
    expect(db.query.mock.calls[0][1]).toEqual([15, 'S01', false, 8, true]);
  });
  it('reconsulta la ruta actual y no conserva una autorizacion antigua', async () => {
    access.resolve.mockRejectedValue(new ForbiddenException());
    await expect(service.download(actor, 8)).rejects.toThrow(ForbiddenException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('limita los intentos por cuenta durante un minuto', () => {
    const guard = new ReceiptRateGuard();
    const context = (id: number) => ({ switchToHttp: () => ({ getRequest: () => ({ user: { userId: id } }) }) }) as ExecutionContext;
    for (let i = 0; i < 20; i++) expect(guard.canActivate(context(15))).toBe(true);
    expect(() => guard.canActivate(context(15))).toThrow();
    expect(guard.canActivate(context(16))).toBe(true);
  });
});
