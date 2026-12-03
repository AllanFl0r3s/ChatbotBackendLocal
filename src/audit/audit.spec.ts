import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '../auth/guards/admin.guard';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

describe('Consulta de auditoria', () => {
  let db: { query: jest.Mock }, service: AuditService;
  beforeEach(() => { db = { query: jest.fn() }; service = new AuditService(db as any); });
  it.each([{ userId: 1 }, { before: '0' }, { before: '9223372036854775808' }, { route: 'S99' }, { action: 'BORRAR' }])('rechaza filtro no permitido %s', async filter => {
    await expect(service.list({ month: '2026-01', ...filter })).rejects.toThrow(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
  it('pagina sin devolver el evento numero 51 ni interpolar filtros', async () => {
    db.query.mockResolvedValue(Array.from({ length: 51 }, (_, i) => ({ id: String(100 - i) })));
    const result = await service.list({ month: '2026-01', action: 'VENTA_REGISTRADA', route: 'S01', before: '999' });
    expect(result.rows).toHaveLength(50); expect(result.next).toBe('51');
    expect(db.query.mock.calls[0][1]).toEqual(['2026-01-01', '2026-01-31', 'VENTA_REGISTRADA', 'S01', '999']);
  });
  it('el controlador comprueba sesion y administrador', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AuditController);
    expect(guards).toHaveLength(2); expect(guards[1]).toBe(AdminGuard);
  });
});
