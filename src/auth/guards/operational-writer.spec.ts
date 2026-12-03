import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { SalesController } from '../../sales/sales.controller';
import { ClientsController } from '../../clients/clients.controller';
import { OperationalWriterGuard } from './operational-writer.guard';

describe('Permisos de escritura comercial', () => {
  const guard = new OperationalWriterGuard();
  const context = (roleId?: unknown) => ({
    switchToHttp: () => ({ getRequest: () => ({ user: { roleId } }) }),
  }) as ExecutionContext;
  it.each([1, 2])('permite el rol %s', roleId => {
    expect(guard.canActivate(context(roleId))).toBe(true);
  });
  it.each([3, 4, undefined, '1'])('deniega supervisor y roles no reconocidos: %s', roleId => {
    expect(() => guard.canActivate(context(roleId))).toThrow(ForbiddenException);
  });
  it.each([SalesController, ClientsController])('protege el controlador %s, ademas del JWT', controller => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, controller);
    expect(guards).toHaveLength(2);
    expect(guards[1]).toBe(OperationalWriterGuard);
  });
});
