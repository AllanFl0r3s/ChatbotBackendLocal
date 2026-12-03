import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/** Solo administrador y vendedor pueden dar de alta clientes o registrar ventas. */
@Injectable()
export class OperationalWriterGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const roleId = context.switchToHttp().getRequest().user?.roleId;
    if (roleId !== 1 && roleId !== 2) {
      throw new ForbiddenException('Tu rol permite consultar reportes, pero no registrar clientes ni ventas.');
    }
    return true;
  }
}
