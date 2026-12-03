import type { RequestHandler } from 'express';

/** Aplica las cabeceras tambien a errores y respuestas sin sesion. */
export function securityHeaders(production: boolean): RequestHandler {
  return (_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (production) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  };
}
