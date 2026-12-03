import express from 'express';
import request from 'supertest';
import { securityHeaders } from './security-headers';

describe('Cabeceras de seguridad HTTP', () => {
  it.each([200, 401, 403])('protege tambien la respuesta %s', async status => {
    const app = express();
    app.use(securityHeaders(true));
    app.get('/', (_req, res) => res.status(status).end());
    const response = await request(app).get('/');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['strict-transport-security']).toBe('max-age=31536000');
  });
  it('no fuerza HSTS en el desarrollo HTTP local', async () => {
    const app = express();
    app.use(securityHeaders(false));
    app.get('/', (_req, res) => res.end());
    expect((await request(app).get('/')).headers['strict-transport-security']).toBeUndefined();
  });
});
