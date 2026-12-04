import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { RouteAccessService } from '../route-access/route-access.service';
import { MetricsService } from './metrics.service';
import { renderSalesPdf } from './sales-pdf';

@Injectable()
export class MetricsPdfService {
  constructor(private readonly metrics: MetricsService, private readonly access: RouteAccessService,
    @InjectRepository(User) private readonly users: Repository<User>) {}

  /** Genera el reporte desde SQL y la identidad autenticada; no recibe nombres ni datos del navegador. */
  async download(userId: number, query: Record<string, unknown>) {
    if (Object.keys(query).some(key => !['month', 'view', 'sort', 'route'].includes(key)))
      throw new BadRequestException('La identidad y la ruta del reporte las determina la sesión.');
    const view = query.view ?? 'clients';
    if (view !== 'clients' && view !== 'products') throw new BadRequestException('Selecciona un reporte válido.');
    if (query.sort !== undefined && query.sort !== 'amount' && query.sort !== 'quantity') throw new BadRequestException('Orden inválido.');
    const report = view === 'products' ? await this.metrics.products(userId, { month: query.month, route: query.route })
      : await this.metrics.ranking(userId, { month: query.month, sort: query.sort, route: query.route });
    let user: User | null;
    try { user = await this.users.findOne({ where: { id: userId }, select: { id: true, nombre: true, usuario: true, estado: true, roleId: true } }); }
    catch { throw new ServiceUnavailableException('No fue posible verificar el vendedor del reporte.'); }
    if (!user?.estado) throw new ForbiddenException('La cuenta no está disponible.');
    // Una reasignación mientras se consulta revoca la exportación antes de entregar el archivo.
    await this.access.resolveReport(userId, report.route);
    try {
      const buffer = await renderSalesPdf(user, report, report.route === 'ALL' ? 'Todas las rutas' : report.route);
      return { buffer, filename: `ventas-${report.route}-${report.month}-${view === 'products' ? 'productos' : 'pulperias'}.pdf` };
    } catch { throw new ServiceUnavailableException('No fue posible generar el PDF. Intenta de nuevo.'); }
  }
}
