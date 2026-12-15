import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CommercialChatService } from './commercial-chat.service';
import {
  commercialAction,
  commercialEntry,
  commercialPeriod,
  documentNumber,
  requiredClient,
  requiredDocument,
  requiredPeriod,
} from './commercial.core';

describe('Las doce opciones: cartera, visitas, cotizaciones y cobros', () => {
  const access = { resolveReport: jest.fn() },
    repo = { clients: jest.fn(), results: jest.fn() };
  let service: CommercialChatService;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-12-14T18:00:00Z'));
    access.resolveReport.mockResolvedValue('S01');
    repo.clients.mockResolvedValue([
      { code: 'CLI-001', name: 'Pulpería ficticia', total: 1 },
    ]);
    repo.results.mockResolvedValue([{ Saldo: 400, _total: 1, _rn: 1 }]);
    service = new CommercialChatService(access as any, repo as any);
  });
  afterEach(() => jest.useRealTimers());
  it.each(['7', '8', '11', '12'])(
    'la entrada %s abre su menú sin ejecutar una consulta incompleta',
    async (entry) => {
      const r = await service.handle(2, entry);
      expect(r?.context?.action).toBeUndefined();
      expect(repo.results).not.toHaveBeenCalled();
      expect(r?.reply).toContain('Volver al menú principal');
    },
  );
  const modules = [
    ['7', 'wallet', 8],
    ['8', 'visits', 8],
    ['11', 'quotes', 11],
    ['12', 'collections', 5],
  ] as const;
  for (const [entry, module, max] of modules) {
    for (let action = 1; action <= max; action++)
      it(`${module} consulta ${action}: solo pide los datos que faltan`, async () => {
        let r = await service.handle(2, entry);
        r = await service.handle(2, String(action), r!.context!);
        for (let i = 0; r?.context?.waiting && i < 5; i++) {
          const answer = {
            client: 'CLI-001',
            period: 'hoy',
            document: 'TEST-001',
            days: '30',
          }[r.context.waiting];
          r = await service.handle(2, answer, r.context);
        }
        expect(repo.results).toHaveBeenCalledTimes(1);
        const ctx = repo.results.mock.calls[0][0];
        expect(ctx).toMatchObject({ module, action, route: 'S01', page: 0 });
        if (requiredClient(module, action))
          expect(ctx.client.code).toBe('CLI-001');
        if (requiredDocument(module, action))
          expect(ctx.document).toBe('TEST-001');
        if (requiredPeriod(module, action)) expect(ctx.from).toBe('2026-12-14');
        expect(r?.reply).toContain('Consultado: 2026-12-14');
      });
  }
  it('una pregunta completa responde directamente con cliente, plazo y ruta autorizados', async () => {
    const r = await service.handle(
      2,
      '¿Qué facturas del cliente CLI-001 están próximas a vencer en 15 días?',
    );
    expect(repo.results).toHaveBeenCalledWith(
      expect.objectContaining({
        module: 'wallet',
        action: 3,
        client: expect.objectContaining({ code: 'CLI-001' }),
        from: '2026-12-14',
        to: '2026-12-29',
      }),
      '2026-12-14',
    );
    expect(r?.context?.waiting).toBeUndefined();
  });
  it('rechaza otra ruta antes de leer datos y comprueba el permiso en cada mensaje', async () => {
    const r = await service.handle(2, '7');
    access.resolveReport.mockRejectedValueOnce(
      new ForbiddenException('No tienes permiso para esa ruta'),
    );
    expect((await service.handle(2, '7', r!.context!))?.reply).toContain(
      'No tienes permiso',
    );
    expect(repo.results).not.toHaveBeenCalled();
  });
  it('no reutiliza un cliente si fue retirado de la ruta', async () => {
    repo.clients.mockResolvedValueOnce([]);
    const r = await service.handle(2, 'más', {
      active: true,
      module: 'wallet',
      route: 'S01',
      action: 1,
      client: { code: 'CLI-001', name: 'Ficticio', total: 1 },
      page: 0,
    });
    expect(r?.reply).toContain('ya no pertenece');
    expect(repo.results).not.toHaveBeenCalled();
  });
  it('una coincidencia ambigua exige seleccionar un cliente y conserva el período', async () => {
    repo.clients.mockResolvedValue([
      { code: 'CLI-001', name: 'Rosa', total: 2 },
      { code: 'CLI-002', name: 'Rosa 2', total: 2 },
    ]);
    let r = await service.handle(
      2,
      '¿Qué pagos realizó el cliente Rosa este mes?',
    );
    expect(r?.context?.waiting).toBe('client');
    expect(repo.results).not.toHaveBeenCalled();
    r = await service.handle(2, '2', r!.context!);
    expect(repo.results).toHaveBeenCalledWith(
      expect.objectContaining({
        client: expect.objectContaining({ code: 'CLI-002' }),
        from: '2026-12-01',
      }),
      '2026-12-14',
    );
  });
  it('un número de factura igual a la salida del submenú no abandona una búsqueda pendiente', async () => {
    const r = await service.handle(2, '9', {
      active: true,
      module: 'wallet',
      route: 'S01',
      action: 5,
      waiting: 'document',
    });
    expect(r?.exit).not.toBe(true);
    expect(repo.results.mock.calls[0][0].document).toBe('9');
  });
  it('el número 6 de visitas pide los días, no lo interpreta como seis días', async () => {
    const entry = await service.handle(2, '8');
    const r = await service.handle(2, '6', entry!.context!);
    expect(r?.context?.waiting).toBe('days');
    expect(repo.results).not.toHaveBeenCalled();
  });
  it('un fallo SQL se conserva como indisponibilidad, no como ausencia de registros', async () => {
    repo.results.mockRejectedValueOnce(
      new ServiceUnavailableException('No fue posible consultar'),
    );
    const e = await service.handle(2, '12');
    await expect(
      service.handle(2, '¿Cuánto cobré hoy?', e!.context!),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('pagina con más sin perder cliente, documento ni ruta', async () => {
    repo.results.mockResolvedValue([{ Factura: 'F12-01', _total: 12, _rn: 6 }]);
    const r = await service.handle(2, 'siguientes', {
      active: true,
      module: 'wallet',
      route: 'S01',
      action: 2,
      client: { code: 'CLI-001', name: 'Cliente', total: 1 },
      page: 0,
    });
    expect(repo.results.mock.calls[0][0].page).toBe(1);
    expect(r?.reply).toContain('Mostrando 6 a 6 de 12');
  });
  it.each([
    ['¿Qué clientes visité sin realizar una venta?', 'visits', 5],
    ['¿Qué clientes de mi ruta tienen mayor saldo vencido?', 'wallet', 6],
    ['¿Qué cotizaciones están pendientes de aprobación?', 'quotes', 4],
    ['¿Qué productos de esta cotización cumplen las condiciones?', 'quotes', 8],
    [
      '¿Cuánto ahorraría el cliente si se aprueba el descuento solicitado?',
      'quotes',
      9,
    ],
    ['¿Cuánto cobró cada vendedor esta semana?', 'collections', 5],
    ['¿Qué motivo se registró para no vender al cliente CLI-001?', 'visits', 7],
  ] as const)(
    'identifica la consulta específica: %s',
    (text, module, action) => {
      expect(commercialEntry(text)).toBe(module);
      expect(commercialAction(module, text)).toBe(action);
    },
  );
  it('valida calendarios, plazo, semana lunes-domingo y números de documento', () => {
    expect(commercialPeriod('esta semana', '2026-12-14', true).period).toEqual({
      from: '2026-12-14',
      to: '2026-12-20',
    });
    expect(
      commercialPeriod('2027-02-30', '2026-12-14', true).error,
    ).toBeDefined();
    expect(documentNumber('detalle de cotización CT12-S01-01')).toBe(
      'CT12-S01-01',
    );
    expect(documentNumber('esta cotización con descuento')).toBeUndefined();
  });
  it('la agenda permite mañana y fechas futuras sin confundirlas con vencimientos', () => {
    expect(
      commercialPeriod('mañana', '2026-12-14', false, true).period,
    ).toEqual({ from: '2026-12-15', to: '2026-12-15' });
    expect(
      commercialPeriod('21/12/2026', '2026-12-14', false, true).period,
    ).toEqual({ from: '2026-12-21', to: '2026-12-21' });
    expect(commercialPeriod('21/12/2026', '2026-12-14').error).toBeDefined();
  });
  it('el análisis de descuentos pide período y rechaza un calendario imposible', async () => {
    let r = await service.handle(2, '11');
    r = await service.handle(2, '6', r!.context!);
    r = await service.handle(2, 'CLI-001', r!.context!);
    expect(r?.context?.waiting).toBe('period');
    r = await service.handle(2, '30/2/2026', r!.context!);
    expect(r?.reply).toContain('no existe');
    expect(repo.results).not.toHaveBeenCalled();
  });
});
