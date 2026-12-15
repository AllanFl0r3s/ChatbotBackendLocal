import { addDays, normalize } from '../suggestions/suggestions.core';
import { readHistoryPeriod } from '../suggestions/purchase-history.core';
import type { SuggestionContext } from '../suggestions/suggestions.core';

export type CommercialModuleName =
  'wallet' | 'visits' | 'quotes' | 'collections';
export type CommercialContext = SuggestionContext & {
  module: CommercialModuleName;
  document?: string;
  product?: string;
  percentage?: string;
  quantity?: number;
  waiting?: 'client' | 'period' | 'document' | 'days';
};
export const COMMERCIAL_MENUS = {
  wallet: `Cartera y vencimientos. ¿Qué deseas consultar?
1) Saldo de un cliente.
2) Facturas vencidas de un cliente.
3) Facturas próximas a vencer de un cliente.
4) Clientes de mi ruta con facturas vencidas.
5) Días de atraso de una factura.
6) Clientes con mayor saldo vencido.
7) Total pendiente de cobro en mi ruta.
8) Facturas próximas a vencer en mi ruta.
9) Volver al menú principal.`,
  visits: `Ruta y visitas. ¿Qué deseas consultar?
1) Clientes programados.
2) Clientes visitados.
3) Clientes pendientes de visita.
4) Última visita de un cliente.
5) Clientes visitados sin venta.
6) Clientes sin visita en un plazo determinado.
7) Motivo registrado de no venta.
8) Resumen de cumplimiento de visitas.
9) Volver al menú principal.`,
  quotes: `Cotizaciones. ¿Qué deseas consultar?
1) Mis cotizaciones pendientes.
2) Cotizaciones de un cliente.
3) Detalle de una cotización.
4) Cotizaciones pendientes de aprobación.
5) Cotizaciones sin convertir en pedido.
6) Productos candidatos a descuento adicional.
7) Cantidad necesaria para optar a descuento adicional.
8) Productos de una cotización que cumplen condiciones.
9) Ahorro estimado con el descuento solicitado.
10) Total proyectado y aprobado de una cotización.
11) Compatibilidad entre descuentos y promociones.
12) Volver al menú principal.`,
  collections: `Cobros realizados. ¿Qué deseas consultar?
1) Total cobrado en un período.
2) Pagos realizados por un cliente.
3) Detalle de un recibo.
4) Facturas asociadas a un recibo.
5) Cobros por vendedor.
6) Volver al menú principal.`,
} as const;

export function commercialEntry(
  text: string,
): CommercialModuleName | undefined {
  const t = normalize(text);
  if (/^(7|opcion 7|cartera(?: y vencimientos)?)$/.test(t)) return 'wallet';
  if (/^(8|opcion 8|ruta y visitas)$/.test(t)) return 'visits';
  if (
    /^(11|opcion 11|cotizaciones)$/.test(t) ||
    /cotizaci|descuento adicional|descuento solicitado|cuanto ahorraria/.test(t)
  )
    return 'quotes';
  if (
    /^(12|opcion 12|cobros(?: realizados)?)$/.test(t) ||
    /\bcobre\b|\bcobro\b.*vendedor|pagos?.*cliente|recibo/.test(t)
  )
    return 'collections';
  if (/visit[ae]|clientes.*programados|motivo.*no vender/.test(t))
    return 'visits';
  if (/factura|saldo.*vencid|pendiente de cobro|cuanto debe/.test(t))
    return 'wallet';
  return undefined;
}

export function commercialAction(
  module: CommercialModuleName,
  text: string,
): number | undefined {
  const t = normalize(text);
  if (/^\d{1,2}$/.test(t)) {
    const n = Number(t),
      max = module === 'quotes' ? 11 : module === 'collections' ? 5 : 8;
    return n >= 1 && n <= max ? n : undefined;
  }
  const patterns: Record<CommercialModuleName, RegExp[]> = {
    wallet: [
      /cuanto debe|saldo.*cliente/,
      /facturas? vencidas?.*cliente/,
      /facturas?.*cliente.*(?:proxima|vencer)|proximas.*cliente/,
      /clientes.*facturas? vencidas/,
      /atraso.*factura|factura.*atraso/,
      /mayor saldo/,
      /pendiente de cobro|cuanto.*pendiente/,
      /facturas?.*(?:vencen|vencer|semana)|proximos vencimientos/,
    ],
    visits: [
      /programados/,
      /clientes visite|clientes visitados/,
      /faltan visitar|pendientes.*visita/,
      /ultima visita/,
      /sin.*venta/,
      /sin visita|dias sin visita/,
      /motivo.*no.*venta|motivo.*no vender/,
      /cumplimiento|cuantos clientes.*visite/,
    ],
    quotes: [
      /cotizaciones pendientes/,
      /cotizaciones.*cliente/,
      /detalle.*cotizacion/,
      /pendientes.*aprobacion/,
      /convertid|convertir|sin.*pedido/,
      /productos.*descuento adicional/,
      /cantidad.*(?:descuento|comprar)/,
      /productos.*cotizacion.*condicion/,
      /ahorr|ahorro/,
      /total.*cotizacion|cotizacion.*total/,
      /combin|compatib/,
    ],
    collections: [
      /cuanto cobre|total cobrado/,
      /pagos?.*cliente/,
      /(?:muestra|detalle).*recibo/,
      /facturas.*recibo|aplico.*recibo/,
      /cada vendedor|cobros por vendedor|cuanto cobro/,
    ],
  };
  // Las consultas más específicas prevalecen sobre "pendientes" o "productos".
  if (module === 'quotes') {
    if (/pendientes.*aprobacion/.test(t)) return 4;
    if (/productos.*cotizacion/.test(t)) return 8;
  }
  if (module === 'visits' && /cuantos|cumplimiento/.test(t)) return 8;
  if (module === 'visits' && /sin.*venta/.test(t)) return 5;
  if (module === 'wallet' && /mayor saldo/.test(t)) return 6;
  const i = patterns[module].findIndex((p) => p.test(t));
  return i < 0 ? undefined : i + 1;
}

export function commercialPeriod(
  text: string,
  today: string,
  future = false,
  schedule = false,
) {
  const t = normalize(text);
  if (schedule && /\bmanana\b/.test(t))
    return { period: { from: addDays(today, 1), to: addDays(today, 1) } };
  if (schedule && /\b\d+[/-]\d+[/-]\d+\b/.test(t))
    return readHistoryPeriod(text, addDays(today, 3660));
  if (/esta semana/.test(t)) {
    const day = new Date(`${today}T12:00:00Z`).getUTCDay();
    const monday = addDays(today, -((day + 6) % 7));
    return {
      period: {
        from: future ? today : monday,
        to: future || schedule ? addDays(monday, 6) : today,
      },
    };
  }
  if (future) {
    const days = /\b(7|15)\s*dias\b|^(7|15)$/.exec(t);
    if (days)
      return {
        period: { from: today, to: addDays(today, Number(days[1] ?? days[2])) },
      };
    const dates = t.match(/\b\d{4}-\d{2}-\d{2}\b/g);
    if (dates?.length === 1) {
      const date = dates[0],
        parsed = new Date(`${date}T12:00:00Z`);
      if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date ||
        date < today ||
        date > addDays(today, 3660)
      )
        return { error: 'Usa una fecha válida desde hoy y hasta diez años.' };
      return { period: { from: today, to: date } };
    }
  }
  return readHistoryPeriod(text, today);
}

export function documentNumber(text: string): string | undefined {
  const number = text
    .match(
      /\b(?:factura|cotizaci[oó]n|recibo)\s+(?:n[uú]mero\s+|#\s*)?([a-z0-9][a-z0-9_-]{0,39})\b/i,
    )?.[1]
    ?.toUpperCase();
  return number && /\d/.test(number) ? number : undefined;
}

export function requiredClient(module: CommercialModuleName, action: number) {
  return module === 'wallet'
    ? [1, 2, 3].includes(action)
    : module === 'visits'
      ? [4, 7].includes(action)
      : module === 'quotes'
        ? [2, 6, 7].includes(action)
        : action === 2;
}
export function requiredDocument(module: CommercialModuleName, action: number) {
  return module === 'wallet'
    ? action === 5
    : module === 'quotes'
      ? [3, 8, 9, 10, 11].includes(action)
      : module === 'collections'
        ? [3, 4].includes(action)
        : false;
}
export function requiredPeriod(module: CommercialModuleName, action: number) {
  return module === 'wallet'
    ? [3, 8].includes(action)
    : module === 'visits'
      ? [1, 2, 3, 5, 8].includes(action)
      : module === 'quotes'
        ? [6, 7].includes(action)
        : module === 'collections'
          ? [1, 2, 5].includes(action)
          : false;
}
