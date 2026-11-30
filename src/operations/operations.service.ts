import { Injectable } from '@nestjs/common';
import { RouteAccessService } from '../route-access/route-access.service';
import { OperationsRepository } from './operations.repository';
import {
  normalize,
  shortDate,
  todayInHonduras,
} from '../suggestions/suggestions.core';

export type OperationsContext = {
  active: true;
  module: 'wallet' | 'route';
  route: string;
  action?: number;
  date?: string;
  client?: string;
  page?: number;
  days?: 7 | 15;
  search?: string;
  searchPage?: number;
};
type OperationResult = {
  reply: string;
  context: OperationsContext | null;
  exit?: boolean;
};
const WALLET_MENU =
  'Cartera y vencimientos\n1) Resumen de saldos de mi ruta\n2) Documentos vencidos\n3) Documentos por código o nombre del cliente\n4) Próximos vencimientos (7 o 15 días)\n5) Volver al menú principal';
const ROUTE_MENU =
  'Ruta y visitas\n1) Clientes de mi ruta\n2) Clientes con registros de visita por fecha\n3) Clientes sin registros de visita por fecha\n4) Datos de mi ruta\n5) Volver al menú principal';
/** Valida fechas de visitas existentes usando el día de Honduras como límite. */
export const validVisitDate = (value: string, today: string): boolean => {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < '1900-01-01' ||
    value > today
  )
    return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};
const money = (value: unknown) =>
  `L ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

@Injectable()
export class OperationsService {
  constructor(
    private readonly access: RouteAccessService,
    private readonly repo: OperationsRepository,
  ) {}
  /** Resuelve la ruta en cada mensaje para respetar reasignaciones y revocaciones. */
  async handle(
    userId: number,
    text: string,
    previous?: OperationsContext,
  ): Promise<OperationResult | null> {
    const t = normalize(text);
    const entry = /^(7|opcion 7|cartera(?: y vencimientos)?)$/.test(t)
      ? 'wallet'
      : /^(8|opcion 8|ruta y visitas)$/.test(t)
        ? 'route'
        : undefined;
    if (!previous?.active && !entry) return null;
    if (
      /^(menu|menu principal|volver al menu principal|salir)$/.test(t) ||
      (previous?.active && t === '5')
    )
      return { reply: '', context: null, exit: true };
    let route: string;
    try {
      route = await this.access.resolve(userId, previous?.route);
    } catch (error) {
      return { reply: (error as Error).message, context: null };
    }
    const module = previous?.module ?? entry!;
    const ctx: OperationsContext = previous
      ? { ...previous }
      : { active: true, module, route };
    const menu = module === 'wallet' ? WALLET_MENU : ROUTE_MENU;
    const today = todayInHonduras();
    const territory = await this.repo.territory(route);
    if (!territory)
      return {
        reply:
          'Tu ruta todavía no tiene un sector de Cortés configurado. Solicita la revisión del administrador.',
        context: null,
      };
    const heading = `Ruta ${route} · ${territory.Municipio}, ${territory.Departamento} · Zona ${territory.Zona}`;
    const footer = `\n\nDatos ficticios de demostración · Consulta: ${shortDate(today)}.\nEscribe “atrás” para volver.`;
    if (!previous || t === 'atras') {
      if (previous && !previous.action && t === 'atras')
        return { reply: '', context: null, exit: true };
      return {
        reply: `${heading}\n\n${menu}${footer}`,
        context: { active: true, module, route },
      };
    }
    const next = /^(mas|siguientes)$/.test(t);
    const waitingClient =
      module === 'wallet' && ctx.action === 3 && !ctx.client;
    const waitingDays = module === 'wallet' && ctx.action === 4 && !ctx.days;
    const waitingDate =
      module === 'route' && [2, 3].includes(ctx.action ?? 0) && !ctx.date;
    const waiting = waitingClient || waitingDays || waitingDate;
    if (next && waitingDate)
      return {
        reply: 'Primero escribe la fecha como AAAA-MM-DD o “hoy”.',
        context: ctx,
      };
    if (!next && !waiting) {
      if (!/^[1-4]$/.test(t))
        return {
          reply: `Elige una opción del 1 al 5.\n\n${menu}${footer}`,
          context: ctx,
        };
      ctx.action = Number(t);
      ctx.page = 0;
      delete ctx.date;
      delete ctx.client;
      delete ctx.days;
      delete ctx.search;
      delete ctx.searchPage;
    } else if (next && !waiting) {
      if (
        !ctx.action ||
        (module === 'wallet' && ctx.action === 1) ||
        (module === 'route' && ctx.action === 4)
      )
        return {
          reply: `Elige una consulta antes de pedir más resultados.\n\n${menu}`,
          context: ctx,
        };
      ctx.page = (ctx.page ?? 0) + 1;
    }
    if (module === 'wallet' && ctx.action === 3 && !ctx.client) {
      const prompt = waitingClient
        ? await this.selectClient(ctx, text, today, next)
        : await this.clientPrompt(ctx, today);
      if (prompt) return prompt;
    }
    if (module === 'wallet' && ctx.action === 4 && !ctx.days) {
      const days = waitingDays ? this.parseDays(t) : undefined;
      if (!days)
        return {
          reply:
            '¿Qué plazo deseas consultar? Escribe 7 o 15 días. Se incluyen los vencimientos de hoy.',
          context: ctx,
        };
      ctx.days = days;
    }
    if (module === 'route' && [2, 3].includes(ctx.action ?? 0) && !ctx.date) {
      if (/^[1-4]$/.test(t))
        return {
          reply:
            'Escribe la fecha como AAAA-MM-DD, por ejemplo 2026-11-27. También puedes escribir “hoy”.',
          context: ctx,
        };
      const date = t === 'hoy' ? today : text.trim();
      if (!validVisitDate(date, today))
        return {
          reply:
            'La fecha no es válida o es futura. Usa AAAA-MM-DD o escribe “hoy”.',
          context: ctx,
        };
      ctx.date = date;
    }
    if (module === 'wallet' && ctx.action === 1) {
      const totals = await this.repo.summary(route, today);
      return {
        reply: `${heading}\n\nDocumentos con saldo: ${totals.Documentos}\nSaldo pendiente: ${money(totals.Saldo)}\nSaldo vencido: ${money(totals.Vencido)}\nVence de hoy a 7 días: ${money(totals.Proximos)}\n\n${menu}${footer}`,
        context: ctx,
      };
    }
    if (module === 'route' && ctx.action === 4)
      return {
        reply: `${heading}\nSector de demostración en Cortés. La asignación de cuentas se administra en Usuarios.\n\n${menu}${footer}`,
        context: ctx,
      };
    const rows =
      module === 'wallet'
        ? await this.repo.wallet(
            route,
            today,
            ctx.page ?? 0,
            ctx.action!,
            ctx.client,
            ctx.days ?? 7,
          )
        : await this.repo.clients(
            route,
            ctx.date ?? today,
            ctx.page ?? 0,
            ctx.action === 2
              ? 'visited'
              : ctx.action === 3
                ? 'unvisited'
                : 'all',
          );
    if (!rows.length)
      return {
        reply: `${heading}\n\n${ctx.page ? 'No hay más resultados.' : module === 'wallet' ? 'No hay documentos con saldo que coincidan para los clientes autorizados de tu ruta.' : 'No hay clientes que coincidan con esta consulta.'}${footer}`,
        context: ctx,
      };
    const list = rows
      .map((r: any) =>
        module === 'wallet'
          ? `${r.Numero} · ${r.Codigo} — ${r.Nombre}\nSaldo: ${money(r.Saldo)} · Vence: ${shortDate(r.Vencimiento)} · ${r.Vencido ? 'Vencido' : 'No vencido'}\nDías de atraso: ${r.DiasAtraso}`
          : `${r.Codigo} — ${r.Nombre}${ctx.date ? `\nRegistros de visita: ${r.Registros}` : ''}`,
      )
      .join('\n\n');
    const total = Number(rows[0].Total),
      start = (ctx.page ?? 0) * 5 + 1;
    return {
      reply:
        `${heading}${ctx.days ? `\nVencimientos de hoy a ${ctx.days} días (inclusive).` : ''}${ctx.date ? `\nFecha de visita en Honduras: ${shortDate(ctx.date)}` : ''}\n\nMostrando ${start} a ${start + rows.length - 1} de ${total}\n\n${list}` +
        (start + rows.length <= total
          ? '\nEscribe “más” para continuar.'
          : '') +
        (module === 'route' && ctx.date
          ? '\nUn registro no acredita venta ni visita completada.'
          : '') +
        footer,
      context: ctx,
    };
  }

  /** Ofrece ejemplos reales de la ruta sin asumir que el usuario conoce sus códigos. */
  private async clientPrompt(
    ctx: OperationsContext,
    today: string,
  ): Promise<OperationResult> {
    const clients = await this.repo.clients(ctx.route, today, 0, 'all');
    const examples = this.clientList(clients);
    return {
      reply:
        (examples ? `Clientes de tu ruta:\n${examples}\n\n` : '') +
        'Escribe el código o nombre del cliente. Solo se consultan clientes de tu ruta.',
      context: ctx,
    };
  }

  /** Una coincidencia abre sus documentos; varias requieren elegir un código y admiten paginación. */
  private async selectClient(
    ctx: OperationsContext,
    text: string,
    today: string,
    next: boolean,
  ): Promise<OperationResult | null> {
    const search = next ? ctx.search : text.trim();
    if (!search || search.length < 2 || search.length > 100)
      return {
        reply:
          'Escribe el código o nombre del cliente (entre 2 y 100 caracteres).',
        context: ctx,
      };
    const page = next ? (ctx.searchPage ?? 0) + 1 : 0;
    const matches = await this.repo.findClients(ctx.route, today, search, page);
    if (!matches.length)
      return {
        reply: next
          ? 'No hay más coincidencias. Escribe el código de un cliente o busca otro nombre.'
          : 'No hay documentos con saldo que coincidan para los clientes autorizados de tu ruta. Revisa el código o nombre e intenta otra búsqueda.',
        context: ctx,
      };
    const exact = matches.find(
      (client: { Codigo: string }) =>
        normalize(client.Codigo) === normalize(search),
    );
    if (!next && (exact || Number(matches[0].Total) === 1)) {
      ctx.client = (exact ?? matches[0]).Codigo;
      delete ctx.search;
      delete ctx.searchPage;
      return null;
    }
    ctx.search = search;
    ctx.searchPage = page;
    const more =
      (page + 1) * 5 < Number(matches[0].Total)
        ? '\nEscribe “más” para ver otras coincidencias.'
        : '';
    return {
      reply: `Coincidencias en tu ruta:\n${this.clientList(matches)}\n\nEscribe el código del cliente que deseas consultar.${more}`,
      context: ctx,
    };
  }

  /** Acepta solo los dos plazos comerciales acordados. */
  private parseDays(text: string): 7 | 15 | undefined {
    const match = /^(7|15)(?: dias)?$/.exec(text);
    return match ? (Number(match[1]) as 7 | 15) : undefined;
  }

  /** Mantiene el mismo formato en ejemplos y resultados de búsqueda. */
  private clientList(clients: { Codigo: string; Nombre: string }[]): string {
    return clients
      .map((client) => `${client.Codigo} — ${client.Nombre}`)
      .join('\n');
  }
}
