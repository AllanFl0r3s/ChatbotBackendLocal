import { BadRequestException } from '@nestjs/common';
export function pushEndpoint(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 2048)
    throw new BadRequestException('Dispositivo no válido.');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException('Dispositivo no válido.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== '443') ||
    ![
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      'web.push.apple.com',
    ].includes(url.hostname) ||
    url.pathname.length < 2
  )
    throw new BadRequestException(
      'Proveedor de avisos no permitido. Usa Chrome, Firefox o Safari.',
    );
  return url.href;
}
export function pushSubscription(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new BadRequestException('Suscripción no válida.');
  const value = raw as any;
  if (
    Object.keys(value).some(
      (k) => !['endpoint', 'expirationTime', 'keys'].includes(k),
    ) ||
    !value.keys ||
    typeof value.keys !== 'object' ||
    Object.keys(value.keys).some((k) => !['p256dh', 'auth'].includes(k))
  )
    throw new BadRequestException('Suscripción no válida.');
  const key = (name: string, length: number) => {
    const v = value.keys[name];
    if (
      typeof v !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(v) ||
      v.length > 100 ||
      Buffer.from(v, 'base64url').length !== length
    )
      throw new BadRequestException('Claves del dispositivo no válidas.');
    return v;
  };
  const p256dh = key('p256dh', 65);
  if (Buffer.from(p256dh, 'base64url')[0] !== 4)
    throw new BadRequestException('Clave pública no válida.');
  return {
    endpoint: pushEndpoint(value.endpoint),
    keys: { p256dh, auth: key('auth', 16) },
  };
}
