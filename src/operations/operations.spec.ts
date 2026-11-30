import {
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OperationsService, validVisitDate } from './operations.service';

describe('Cartera y rutas de Cortés', () => {
  const resolve = jest.fn();
  const repo = {
    territory: jest.fn(),
    summary: jest.fn(),
    clients: jest.fn(),
    wallet: jest.fn(),
    findClients: jest.fn(),
  };
  let service: OperationsService;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date('2026-11-27T18:00:00Z'));
    resolve.mockResolvedValue('S01');
    repo.territory.mockResolvedValue({
      Municipio: 'San Pedro Sula',
      Departamento: 'Cortés',
      Zona: 'NORTE',
    });
    repo.clients.mockResolvedValue([]);
    repo.wallet.mockResolvedValue([]);
    repo.findClients.mockResolvedValue([]);
    service = new OperationsService({ resolve } as any, repo as any);
  });
  afterEach(() => jest.useRealTimers());
  it('no consulta datos si la cuenta no tiene ruta', async () => {
    resolve.mockRejectedValueOnce(new ForbiddenException('No tienes permiso'));
    expect((await service.handle(1, '7'))?.reply).toContain(
      'No tienes permiso',
    );
    expect(repo.territory).not.toHaveBeenCalled();
    expect(repo.wallet).not.toHaveBeenCalled();
  });
  it('consulta el resumen de la ruta autorizada con la fecha de Honduras', async () => {
    const entry = await service.handle(1, '7');
    repo.summary.mockResolvedValue({
      Documentos: 2,
      Saldo: 1300,
      Vencido: 800,
      Proximos: 500,
    });
    const result = await service.handle(1, '1', entry!.context!);
    expect(result?.reply).toContain('L 1,300.00');
    expect(result?.reply).toContain('L 800.00');
    expect(repo.summary).toHaveBeenCalledWith('S01', '2026-11-27');
  });
  it.each(['2026-02-30', '2026-11-28', 'ayer', '27/11/2026'])(
    'rechaza fecha no admitida %s antes de consultar visitas',
    async (date) => {
      const entry = await service.handle(1, '8');
      const prompt = await service.handle(1, '2', entry!.context!);
      expect(
        (await service.handle(1, date, prompt!.context!))?.reply,
      ).toContain('fecha no es válida');
      expect(repo.clients).not.toHaveBeenCalled();
    },
  );
  it('muestra dos registros para un cliente sin afirmar que fue una visita completada', async () => {
    const entry = await service.handle(1, '8');
    const prompt = await service.handle(1, '2', entry!.context!);
    repo.clients.mockResolvedValue([
      {
        Codigo: 'CORT-S01-01',
        Nombre: 'Comercio ficticio',
        Registros: 2,
        Total: 1,
      },
    ]);
    const result = await service.handle(1, '2026-11-27', prompt!.context!);
    expect(result?.reply).toContain('Mostrando 1 a 1 de 1');
    expect(result?.reply).toContain('Registros de visita: 2');
    expect(result?.reply).toContain('no acredita venta ni visita completada');
  });
  it('volver y atrás conservan el significado de los submenús', async () => {
    const entry = await service.handle(1, '8');
    const prompt = await service.handle(1, '3', entry!.context!);
    const menu = await service.handle(1, 'atrás', prompt!.context!);
    expect(menu?.reply).toContain('1) Clientes');
    expect((await service.handle(1, 'atrás', menu!.context!))?.exit).toBe(true);
    expect((await service.handle(1, '5', entry!.context!))?.exit).toBe(true);
  });
  it('una falla de datos se conserva como indisponibilidad y no como cartera vacía', async () => {
    const entry = await service.handle(1, '7');
    repo.summary.mockRejectedValueOnce(
      new ServiceUnavailableException('No fue posible consultar'),
    );
    await expect(
      service.handle(1, '1', entry!.context!),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('no conserva acceso si cambia la ruta durante una conversación', async () => {
    const entry = await service.handle(1, '7');
    resolve.mockRejectedValueOnce(new ForbiddenException('No tienes permiso'));
    expect((await service.handle(1, '1', entry!.context!))?.context).toBeNull();
    expect(repo.summary).not.toHaveBeenCalled();
  });
  it('valida un día real y no permite fechas futuras', () => {
    expect(validVisitDate('2026-11-27', '2026-11-27')).toBe(true);
    expect(validVisitDate('2026-12-01', '2026-11-27')).toBe(false);
  });
  it('pedir más antes de indicar la fecha no salta la primera página', async () => {
    const entry = await service.handle(1, '8');
    const prompt = await service.handle(1, '2', entry!.context!);
    const pending = await service.handle(1, 'más', prompt!.context!);
    expect(pending?.reply).toContain('Primero escribe la fecha');
    repo.clients.mockResolvedValue([]);
    await service.handle(1, '2026-11-27', pending!.context!);
    expect(repo.clients).toHaveBeenCalledWith(
      'S01',
      '2026-11-27',
      0,
      'visited',
    );
  });
  it('la ayuda de cartera utiliza nombres y códigos de la base para la ruta autorizada', async () => {
    const entry = await service.handle(1, '7');
    repo.clients.mockResolvedValue([
      { Codigo: 'CLI-001', Nombre: 'Pulpería La Bendición' },
    ]);
    const prompt = await service.handle(1, '3', entry!.context!);
    expect(prompt?.reply).toContain('CLI-001 — Pulpería La Bendición');
    expect(prompt?.reply).not.toContain('CORT-S');
    expect(repo.clients).toHaveBeenCalledWith('S01', '2026-11-27', 0, 'all');
  });

  // Cada consulta atraviesa el mismo estado conversacional que usa el chat.
  async function walletAction(action: string) {
    const entry = await service.handle(1, '7');
    return (await service.handle(1, action, entry!.context!))!.context!;
  }

  it('busca por nombre y consulta documentos únicamente con el código encontrado', async () => {
    const ctx = await walletAction('3');
    repo.findClients.mockResolvedValue([
      { Codigo: 'CLI-001', Nombre: 'Pulpería La Bendición', Total: 1 },
    ]);
    repo.wallet.mockResolvedValue([
      {
        Numero: 'FAC-1',
        Codigo: 'CLI-001',
        Nombre: 'Pulpería La Bendición',
        Saldo: 800.04,
        Vencimiento: '2026-11-20',
        Vencido: 1,
        DiasAtraso: 7,
        Total: 1,
      },
    ]);
    const result = await service.handle(1, 'pulperia la bendicion', ctx);
    expect(repo.findClients).toHaveBeenCalledWith(
      'S01',
      '2026-11-27',
      'pulperia la bendicion',
      0,
    );
    expect(repo.wallet).toHaveBeenCalledWith(
      'S01',
      '2026-11-27',
      0,
      3,
      'CLI-001',
      7,
    );
    expect(result?.reply).toContain('Días de atraso: 7');
    expect(result?.reply).toContain('L 800.04');
  });

  it('varias coincidencias requieren un código y paginar no revela sus saldos', async () => {
    const ctx = await walletAction('3');
    repo.findClients.mockResolvedValue([
      { Codigo: 'CLI-001', Nombre: 'Pulpería Uno', Total: 6 },
    ]);
    const first = await service.handle(1, 'pulperia', ctx);
    expect(first?.reply).toContain('Escribe el código del cliente');
    expect(first?.reply).toContain('más');
    expect(repo.wallet).not.toHaveBeenCalled();
    repo.findClients.mockResolvedValue([
      { Codigo: 'CLI-006', Nombre: 'Pulpería Seis', Total: 6 },
    ]);
    const second = await service.handle(1, 'más', first!.context!);
    expect(repo.findClients).toHaveBeenLastCalledWith(
      'S01',
      '2026-11-27',
      'pulperia',
      1,
    );
    expect(second?.reply).toContain('CLI-006');
    expect(repo.wallet).not.toHaveBeenCalled();
    const selected = await service.handle(1, 'CLI-006', second!.context!);
    expect(selected?.context?.client).toBe('CLI-006');
    expect(repo.wallet).toHaveBeenLastCalledWith(
      'S01',
      '2026-11-27',
      0,
      3,
      'CLI-006',
      7,
    );
  });

  it('una búsqueda sin coincidencias permite volver a buscar sin consultar documentos', async () => {
    const ctx = await walletAction('3');
    const missing = await service.handle(1, 'cliente ajeno', ctx);
    expect(missing?.reply).toContain('clientes autorizados');
    expect(repo.wallet).not.toHaveBeenCalled();
    repo.findClients.mockResolvedValue([
      { Codigo: 'CLI-001', Nombre: 'Pulpería Uno', Total: 1 },
    ]);
    await service.handle(1, 'CLI-001', missing!.context!);
    expect(repo.wallet).toHaveBeenCalled();
  });

  it.each(['7', '15 días'])(
    'consulta el plazo %s y lo conserva al paginar',
    async (input) => {
      const ctx = await walletAction('4');
      expect(repo.wallet).not.toHaveBeenCalled();
      const result = await service.handle(1, input, ctx);
      const days = input === '7' ? 7 : 15;
      expect(repo.wallet).toHaveBeenLastCalledWith(
        'S01',
        '2026-11-27',
        0,
        4,
        undefined,
        days,
      );
      await service.handle(1, 'más', result!.context!);
      expect(repo.wallet).toHaveBeenLastCalledWith(
        'S01',
        '2026-11-27',
        1,
        4,
        undefined,
        days,
      );
    },
  );

  it.each(['30', '-7', 'mañana', 'más'])(
    'rechaza plazo %s sin ejecutar la consulta',
    async (input) => {
      const ctx = await walletAction('4');
      expect((await service.handle(1, input, ctx))?.reply).toContain('7 o 15');
      expect(repo.wallet).not.toHaveBeenCalled();
    },
  );

  it('volver limpia la búsqueda y el plazo; una revocación impide buscar nombres', async () => {
    const ctx = await walletAction('4');
    const selected = await service.handle(1, '15', ctx);
    const menu = await service.handle(1, 'atrás', selected!.context!);
    expect(menu?.context?.days).toBeUndefined();
    const client = await service.handle(1, '3', menu!.context!);
    resolve.mockRejectedValueOnce(new ForbiddenException('No tienes permiso'));
    expect(
      (await service.handle(1, 'Pulpería', client!.context!))?.context,
    ).toBeNull();
    expect(repo.findClients).not.toHaveBeenCalled();
  });
});
