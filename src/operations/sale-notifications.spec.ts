import {
  SaleNotificationsService,
  SALE_NOTIFICATION_TEXT,
} from './sale-notifications.service';
describe('Avisos de ventas con cola duradera', () => {
  const config = { get: jest.fn() },
    db = { query: jest.fn() },
    users = { findOne: jest.fn() };
  let service: SaleNotificationsService;
  beforeEach(() => {
    jest.resetAllMocks();
    service = new SaleNotificationsService(
      config as any,
      db as any,
      users as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());
  const enabled = () =>
    config.get.mockImplementation(
      (key: string) =>
        ({
          NOTIFICATIONS_ENABLED: 'true',
          BREVO_API_KEY: 'solo-prueba-no-real',
          NOTIFICATION_FROM_EMAIL: 'avisos@pruebas.hn',
          FRONTEND_URL: 'https://frontend-chatbot-alpha-six.vercel.app',
        })[key],
    );
  it('no reclama trabajos ni envía si está desactivado', async () => {
    await service.runOnce();
    expect(db.query).not.toHaveBeenCalled();
  });
  it('una configuración incompleta no consume reintentos', async () => {
    config.get.mockImplementation((k) =>
      k === 'NOTIFICATIONS_ENABLED' ? 'true' : undefined,
    );
    await service.runOnce();
    expect(db.query).not.toHaveBeenCalled();
  });
  it('envía al destinatario activo usando Brevo e idempotencia, sin datos de clientes', async () => {
    enabled();
    db.query
      .mockResolvedValueOnce([
        {
          id: 'b8e97a31-d1aa-47e6-b8f5-3bb9e3e2d65e',
          saleId: 10,
          userId: 2,
          month: '2026-12',
        },
      ])
      .mockResolvedValue([]);
    users.findOne.mockResolvedValue({
      estado: true,
      role: { estado: true },
      roleId: 2,
      email: 'vendedor@pruebas.hn',
    });
    const provider = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true } as Response);
    await service.runOnce();
    expect(provider).toHaveBeenCalledTimes(1);
    const [url, options] = provider.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    const body = JSON.parse(options?.body as string);
    expect(body.textContent).toContain(SALE_NOTIFICATION_TEXT);
    expect(body.textContent).toContain('month=2026-12&sale=10');
    expect(body.headers.idempotencyKey).toBe(
      'b8e97a31-d1aa-47e6-b8f5-3bb9e3e2d65e',
    );
    expect(db.query.mock.calls[1][1].slice(-2)).toEqual([
      'ENVIADA',
      'ACCEPTED',
    ]);
  });
  it('un fallo del proveedor conserva el aviso pendiente', async () => {
    enabled();
    db.query
      .mockResolvedValueOnce([
        {
          id: 'b8e97a31-d1aa-47e6-b8f5-3bb9e3e2d65e',
          saleId: 10,
          userId: 2,
          month: '2026-12',
        },
      ])
      .mockResolvedValue([]);
    users.findOne.mockResolvedValue({
      estado: true,
      role: { estado: true },
      roleId: 2,
      email: 'vendedor@pruebas.hn',
    });
    jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('Proveedor no disponible'));
    await service.runOnce();
    expect(db.query.mock.calls[1][1].slice(-2)).toEqual([
      'PENDIENTE',
      'PROVIDER_RETRY',
    ]);
  });
  it('no intenta enviar a cuentas ficticias o desactivadas', async () => {
    enabled();
    db.query
      .mockResolvedValueOnce([
        { id: 'b8e97a31-d1aa-47e6-b8f5-3bb9e3e2d65e', saleId: 10, userId: 2 },
      ])
      .mockResolvedValue([]);
    users.findOne.mockResolvedValue({
      estado: true,
      role: { estado: true },
      roleId: 2,
      email: 'ci@example.invalid',
    });
    const provider = jest.spyOn(global, 'fetch');
    await service.runOnce();
    expect(provider).not.toHaveBeenCalled();
    expect(db.query.mock.calls[1][1].slice(-2)).toEqual([
      'OMITIDA',
      'RECIPIENT_UNAVAILABLE',
    ]);
  });
});
