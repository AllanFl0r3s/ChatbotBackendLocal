import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { randomBytes, createHash, createECDH } from 'node:crypto';
const generateVAPIDKeys = () => {
  const e = createECDH('prime256v1');
  e.generateKeys();
  return {
    publicKey: e.getPublicKey().toString('base64url'),
    privateKey: e.getPrivateKey().toString('base64url'),
  };
};
import { pushEndpoint, pushSubscription } from './push-input';
import { PushService } from './push.service';
describe('avisos privados del celular', () => {
  const pair = generateVAPIDKeys(),
    origin = 'https://frontend-chatbot-alpha-six.vercel.app';
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/token-ci',
    keys: {
      p256dh: pair.publicKey,
      auth: randomBytes(16).toString('base64url'),
    },
  };
  it('rechaza destinos privados, credenciales en URL y proveedores ajenos', () => {
    for (const endpoint of [
      'http://127.0.0.1/x',
      'https://localhost/x',
      'https://fcm.googleapis.com.evil.test/x',
      'https://user:secret@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
    ])
      expect(() => pushEndpoint(endpoint)).toThrow(BadRequestException);
  });
  it('valida las claves del navegador y rechaza identidades del cuerpo', () => {
    expect(pushSubscription(sub)).toEqual(sub);
    expect(() => pushSubscription({ ...sub, userId: 99 })).toThrow();
    expect(() =>
      pushSubscription({
        ...sub,
        keys: { auth: 'abc', p256dh: pair.publicKey },
      }),
    ).toThrow();
  });
  function setup() {
    const vars = {
      PUSH_ENABLED: 'true',
      VAPID_PUBLIC_KEY: pair.publicKey,
      VAPID_PRIVATE_KEY: pair.privateKey,
      VAPID_SUBJECT: origin + '/privacidad',
      FRONTEND_URL: origin,
    };
    const job = {
      id: 'j1',
      kind: 'VENTA',
      saleId: 10,
      month: '2026-12',
      userId: 2,
      deviceUserId: 2,
      active: true,
      sessionId: 's1',
      expiresAt: 9999999999,
      credential: createHash('sha256').update('synthetic-hash').digest('hex'),
      ...sub,
      auth: sub.keys.auth,
      p256dh: sub.keys.p256dh,
    };
    const db = {
        query: jest.fn(async (q: string) =>
          q.includes('TomarPush') ? [job] : [],
        ),
      },
      users = {
        findOne: jest.fn(async () => ({
          id: 2,
          roleId: 2,
          estado: true,
          role: { estado: true },
          passwordHash: 'synthetic-hash',
        })),
      },
      sessions = { assertActive: jest.fn(async () => {}) },
      transport = { send: jest.fn(async () => ({ statusCode: 201 })) };
    const service = new PushService(
      { get: (key: string) => vars[key] } as any,
      db as any,
      users as any,
      sessions as any,
      transport as any,
    );
    return { vars, job, db, users, sessions, transport, service };
  }
  it('envía un aviso de venta sin datos del cliente y termina la reserva', async () => {
    const x = setup();
    await x.service.runOnce();
    expect(x.transport.send).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(x.transport.send.mock.calls[0][1]);
    expect(payload.notification.title).toBe('Venta registrada · Istmania');
    expect(payload.notification.data.onActionClick.default.url).toBe(
      origin + '/sales/receipts?month=2026-12&sale=10',
    );
    expect(JSON.stringify(payload)).not.toContain('synthetic-hash');
    expect(x.db.query.mock.calls[1][1]).toEqual([
      'j1',
      expect.any(String),
      'ENVIADA',
      'ACCEPTED',
      false,
    ]);
  });
  it('conserva el trabajo pendiente si falla el proveedor', async () => {
    const x = setup();
    x.transport.send.mockRejectedValue(new Error('network') as never);
    await x.service.runOnce();
    expect(x.db.query.mock.calls[1][1][2]).toBe('PENDIENTE');
  });
  it('desactiva la suscripción cuando el proveedor responde 410', async () => {
    const x = setup();
    x.transport.send.mockRejectedValue({ statusCode: 410 } as never);
    await x.service.runOnce();
    expect(x.db.query.mock.calls[1][1]).toEqual([
      'j1',
      expect.any(String),
      'OMITIDA',
      'SUBSCRIPTION_EXPIRED',
      true,
    ]);
  });
  it('no envía si la sesión ya cerró', async () => {
    const x = setup();
    x.sessions.assertActive.mockRejectedValue(
      new UnauthorizedException() as never,
    );
    await x.service.runOnce();
    expect(x.transport.send).not.toHaveBeenCalled();
    expect(x.db.query.mock.calls[1][1][2]).toBe('OMITIDA');
  });
  it('no entrega trabajos a un dispositivo transferido a otra cuenta', async () => {
    const x = setup();
    x.job.deviceUserId = 9;
    await x.service.runOnce();
    expect(x.transport.send).not.toHaveBeenCalled();
  });
  it('sin claves o con par inválido no reclama trabajos', async () => {
    const x = setup();
    x.vars.VAPID_PRIVATE_KEY = 'invalid';
    await x.service.runOnce();
    expect(x.db.query).not.toHaveBeenCalled();
    expect(x.service.configuration()).toEqual({
      enabled: false,
      publicKey: null,
    });
  });
});
