import { Injectable } from '@nestjs/common';
import { RouteAccessService } from '../route-access/route-access.service';
import { CommercialRepository } from './commercial.repository';
import {
  normalize,
  todayInHonduras,
  addDays,
} from '../suggestions/suggestions.core';
import { suggestedClientTerm } from '../suggestions/client-lookup.service';
import { inactiveDays } from '../suggestions/purchase-history.core';
import {
  COMMERCIAL_MENUS,
  CommercialContext,
  commercialAction,
  commercialEntry,
  commercialPeriod,
  documentNumber,
  requiredClient,
  requiredDocument,
  requiredPeriod,
} from './commercial.core';

@Injectable()
export class CommercialChatService {
  constructor(
    private readonly access: RouteAccessService,
    private readonly repo: CommercialRepository,
  ) {}
  async handle(userId: number, text: string, previous?: CommercialContext) {
    const t = normalize(text),
      entry = commercialEntry(text);
    if (!previous?.active && !entry) return null;
    const module = previous?.module ?? entry!;
    const exitNumber =
      module === 'quotes' ? '12' : module === 'collections' ? '6' : '9';
    if (
      /^(menu|menu principal|volver al menu principal|salir)$/.test(t) ||
      (previous?.active && !previous.waiting && t === exitNumber)
    )
      return { reply: '', context: null, exit: true };
    const requested = t.match(/\bruta\s*:?\s*(s\d{2}|all)\b/i)?.[1];
    let route: string;
    try {
      route = await this.access.resolveReport(
        userId,
        requested ?? previous?.route,
      );
    } catch (error) {
      return { reply: (error as Error).message, context: null };
    }
    if (previous?.route && route !== previous.route)
      return {
        reply:
          'La ruta cambió. Vuelve al menú principal e inicia otra consulta.',
        context: null,
      };
    const today = todayInHonduras(),
      menu = COMMERCIAL_MENUS[module];
    let ctx: CommercialContext = previous?.active
      ? { ...previous }
      : { active: true, module, route };
    if (!previous?.active && /^(?:7|8|11|12|opcion (?:7|8|11|12))$/.test(t))
      return { reply: menu, context: ctx };
    if (t === 'atras')
      return ctx.action
        ? {
            reply: menu,
            context: { active: true, module, route } as CommercialContext,
          }
        : { reply: '', context: null, exit: true };
    const next = /^(mas|siguientes)$/.test(t);
    const embedded = suggestedClientTerm(text)
      ?.split(/\s*,?\s+seg[uú]n\b/i)[0]
      .trim();
    if (
      !ctx.waiting &&
      !next &&
      (ctx.action === undefined || ctx.page !== undefined || embedded)
    ) {
      const action = commercialAction(module, text);
      ctx = {
        active: true,
        module,
        route,
        action,
        client: embedded ? undefined : ctx.client,
      };
    }
    if (!ctx.action) return { reply: menu, context: ctx };
    const action = ctx.action;
    if (requiredPeriod(module, action) && !ctx.from) {
      const found = commercialPeriod(
        text,
        today,
        module === 'wallet' && [3, 8].includes(action),
        module === 'visits' && [1, 3].includes(action),
      );
      if (found.period) {
        Object.assign(ctx, found.period);
        if (ctx.waiting === 'period') delete ctx.waiting;
      }
    }
    if (requiredDocument(module, action) && !ctx.document) {
      ctx.document = documentNumber(text);
      if (
        !ctx.document &&
        ctx.waiting === 'document' &&
        /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(t)
      )
        ctx.document = text.trim().toUpperCase();
      if (!ctx.document) {
        ctx.waiting = 'document';
        return {
          reply: `Escribe el número de ${module === 'wallet' ? 'factura' : module === 'quotes' ? 'cotización' : 'recibo'}.`,
          context: ctx,
        };
      }
      delete ctx.waiting;
    }
    if (requiredClient(module, action)) {
      if (ctx.client) {
        const current = await this.repo.clients(
          route,
          ctx.client.code,
          today,
          0,
        );
        if (!current.some((c: any) => c.code === ctx.client!.code))
          return {
            reply:
              'El cliente ya no pertenece a tu ruta. Vuelve al menú principal.',
            context: null,
          };
      } else {
        const choices = ctx.choices;
        const selected =
          choices && !next
            ? /^[1-5]$/.test(t)
              ? choices[Number(t) - 1]
              : choices.find((c) => normalize(c.code) === t)
            : undefined;
        if (selected) {
          ctx.client = selected;
          delete ctx.choices;
          delete ctx.waiting;
        } else {
          let term =
            embedded ??
            (ctx.waiting === 'client' && !next && !choices
              ? text.trim()
              : undefined);
          if (next && ctx.search) {
            term = ctx.search;
            ctx.choicePage = (ctx.choicePage ?? 0) + 1;
          } else if (term) ctx.choicePage = 0;
          if (!term) {
            ctx.waiting = 'client';
            const examples = choices
              ? []
              : await this.repo.clients(route, '', today, 0);
            return {
              reply: choices
                ? 'Selecciona un número de la lista, su código exacto o escribe “más”.'
                : (examples.length
                    ? examples
                        .map((c: any) => `${c.code} — ${c.name}`)
                        .join('\n') + '\n\n'
                    : '') + 'Escribe el código o nombre del cliente.',
              context: ctx,
            };
          }
          const rows = await this.repo.clients(
            route,
            term,
            today,
            ctx.choicePage ?? 0,
          );
          const exact = rows.find(
            (c: any) => normalize(c.code) === normalize(term),
          );
          if (exact || (rows.length === 1 && Number(rows[0].total) === 1)) {
            ctx.client = exact ?? rows[0];
            delete ctx.choices;
            delete ctx.waiting;
          } else {
            ctx.waiting = 'client';
            ctx.choices = rows;
            ctx.search = term;
            return {
              reply: rows.length
                ? rows
                    .map(
                      (c: any, i: number) => `${i + 1}) ${c.name} · ${c.code}`,
                    )
                    .join('\n') +
                  '\nSelecciona un cliente. Escribe “más” para otras coincidencias.'
                : 'No encontré ese cliente en tu ruta. Revisa el nombre o código.',
              context: ctx,
            };
          }
        }
      }
    }
    if (module === 'visits' && action === 6 && !ctx.days) {
      ctx.days =
        ctx.waiting === 'days' || !/^\d{1,2}$/.test(t)
          ? inactiveDays(text)
          : undefined;
      if (!ctx.days) {
        ctx.waiting = 'days';
        return {
          reply: '¿Cuántos días sin visita? Escribe entre 1 y 3650.',
          context: ctx,
        };
      }
      delete ctx.waiting;
    }
    if (requiredPeriod(module, action) && !ctx.from) {
      const future = module === 'wallet' && [3, 8].includes(action);
      const result = commercialPeriod(
        text,
        today,
        future,
        module === 'visits' && [1, 3].includes(action),
      );
      if (!result.period) {
        ctx.waiting = 'period';
        return {
          reply:
            result.error ??
            (future
              ? 'Indica 7 días, 15 días, esta semana o una fecha límite AAAA-MM-DD.'
              : 'Indica hoy, ayer, esta semana, este mes, mes pasado o un rango de fechas.'),
          context: ctx,
        };
      }
      Object.assign(ctx, result.period);
      delete ctx.waiting;
    }
    if (
      ctx.module === 'quotes' &&
      [6, 7, 8, 11].includes(action) &&
      !ctx.from
    ) {
      const result = commercialPeriod(text, today);
      if (result.error || (ctx.waiting === 'period' && !result.period)) {
        ctx.waiting = 'period';
        return {
          reply:
            result.error ??
            'Indica un período válido para las compras del cliente.',
          context: ctx,
        };
      }
      Object.assign(
        ctx,
        result.period ?? { from: addDays(today, -180), to: today },
      );
      delete ctx.waiting;
    }
    ctx.page = next && previous?.page !== undefined ? previous.page + 1 : 0;
    const rows = await this.repo.results(ctx, today);
    const total = Number(rows[0]?._total ?? 0);
    const format = (key: string, value: any) => {
      if (value === null || value === undefined)
        return /aprobado/i.test(key)
          ? 'Pendiente de aprobación'
          : 'Sin registro';
      if (key === 'Actualización del registro' && typeof value === 'string')
        value = new Date(value);
      if (value instanceof Date)
        return (
          new Intl.DateTimeFormat('es-HN', {
            timeZone: 'America/Tegucigalpa',
            dateStyle: 'short',
            timeStyle: 'short',
          }).format(value) + ' (Honduras)'
        );
      if (
        /^(Monto|Pagado|Saldo|Vencido|Precio|Ahorro solicitado|Total sin descuento|Total proyectado|Total aprobado|Total cobrado|Monto aplicado|Saldo actual de factura|Saldo pendiente|Saldo vencido|Vence de hoy a 7 días)$/.test(
          key,
        )
      )
        return (
          'L ' +
          Number(value).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        );
      return String(value);
    };
    const body = rows
      .map((row: any) =>
        Object.entries(row)
          .filter(([key]) => !key.startsWith('_'))
          .map(([key, value]) => `${key}: ${format(key, value)}`)
          .join('\n'),
      )
      .join('\n\n');
    const when = ctx.from ? `\nPeríodo: ${ctx.from} al ${ctx.to}.` : '';
    const pageInfo = rows.length
      ? `\nMostrando ${ctx.page * 5 + 1} a ${ctx.page * 5 + rows.length} de ${total}.`
      : '';
    const more =
      (ctx.page + 1) * 5 < total
        ? '\nEscribe “más” o “siguientes” para continuar.'
        : '';
    const notes =
      module === 'quotes'
        ? '\nDescuentos y reglas ficticios. Un monto proyectado no es aprobación ni reserva de inventario.'
        : module === 'visits'
          ? '\nSolo se cuentan visitas confirmadas de ResultadosVisita; los registros antiguos sin resultado no acreditan cumplimiento.'
          : '';
    return {
      reply:
        (body ||
          (ctx.page
            ? 'No hay más resultados.'
            : 'No existen registros que coincidan con la consulta.')) +
        when +
        pageInfo +
        more +
        notes +
        `\n\nRuta ${route} · Consultado: ${today}. Datos ficticios. La hora de consulta no es la de sincronización; pueden faltar documentos pendientes de sincronizar. Escribe “atrás” para volver.`,
      context: ctx,
    };
  }
}
