// Solo usa los dos fixtures CI locales marcados. Limpia las altas al terminar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const sql = require('mssql');

test('alta real: HTTP, JWT, SQL, aislamiento por ruta, concurrencia y reintentos', {
  skip: !process.env.CI_SQL_PASSWORD, timeout: 90000,
}, async () => {
  const port = Number(process.env.CI_SQL_PORT || 14330);
  assert.ok([14330, 14339].includes(port));
  assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1');
  const config = { server: '127.0.0.1', port, user: process.env.CI_SQL_USER || 'chatbot_week7_ci',
    password: process.env.CI_SQL_PASSWORD, options: { encrypt: false, trustServerCertificate: true } };
  const db = await new sql.ConnectionPool({ ...config, database: 'DW_ISTMA_WEEK7_CI' }).connect();
  const requests = Array.from({ length: 4 }, () => randomUUID());
  let child, admin, userId;
  const call = async (path, token, method = 'GET', body) => {
    const r = await fetch('http://127.0.0.1:3025' + path, { method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
    return { status: r.status, data: r.status === 204 ? null : await r.json() };
  };
  const input = (index) => ({ nombre: `Pulpería CI ${requests[index]}`, zona: 'Colonia Prueba', requestId: requests[index] });
  try {
    const marker = await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'");
    assert.equal(marker.recordset[0]?.Owner, 'Frontend-Chatbot semana-7');
    const migration = readFileSync('database/academic/017_crear_clientes.sql', 'utf8');
    await db.request().batch(migration);
    await db.request().batch(migration);
    const env = { ...process.env, NODE_ENV: 'test', PORT: '3025',
      JWT_SECRET: 'ci-only-jwt-secret-never-use-in-production-2026', JWT_EXPIRATION: '3600',
      OPENAI_ENABLED: 'false', OPENAI_API_KEY: 'not-used', VISITS_DATA_SOURCE: 'academic',
      VISITS_ROUTE_ACCESS: '{}', SWAGGER_ENABLED: 'false' };
    for (const prefix of ['DB', 'PROD_DB']) Object.assign(env, {
      [`${prefix}_HOST`]: '127.0.0.1', [`${prefix}_PORT`]: String(port),
      [`${prefix}_USER`]: config.user, [`${prefix}_PASSWORD`]: config.password,
      [`${prefix}_NAME`]: prefix === 'DB' ? 'CHATBOT_WEEK7_CI' : 'DW_ISTMA_WEEK7_CI',
      [`${prefix}_ENCRYPT`]: 'false', [`${prefix}_TRUST_SERVER_CERTIFICATE`]: 'true',
    });
    child = spawn(process.execPath, ['dist/main.js'], { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      if (child.exitCode !== null) throw Error('El backend de prueba no inició');
      try { if ((await fetch('http://127.0.0.1:3025/health')).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(ready);
    const login = async identifier => {
      const result = await call('/auth/login', null, 'POST', { identifier, password: 'SoloPruebaCI-2026!' });
      assert.equal(result.status, 201); return result.data.accessToken;
    };
    admin = await login('ci.admin');
    const token = await login('ci.vendedor');
    userId = (await call('/users', admin)).data.find(account => account.usuario === 'ci.vendedor').id;
    assert.equal((await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: 'S01' })).status, 200);
    assert.equal((await call('/clients', null, 'POST', input(0))).status, 401);
    assert.equal((await call('/clients/context', token)).data.route, 'S01');
    assert.equal((await call('/clients', token, 'POST', { ...input(0), route: 'S02' })).status, 400);
    const first = await call('/clients', token, 'POST', input(0));
    assert.equal(first.status, 201); assert.match(first.data.code, /^CLI-\d{3,}$/);
    assert.equal(first.data.route, 'S01'); assert.equal(first.data.municipality, 'San Pedro Sula');
    const retry = await call('/clients', token, 'POST', input(0));
    assert.equal(retry.status, 201); assert.equal(retry.data.code, first.data.code);
    assert.equal((await call('/clients', token, 'POST', { ...input(0), requestId: randomUUID() })).status, 409);
    assert.equal((await call('/clients', token, 'POST', { ...input(0), zona: 'Otro Lugar' })).status, 409);
    const parallel = await Promise.all([1, 2].map(i => call('/clients', token, 'POST', input(i))));
    parallel.forEach(result => assert.equal(result.status, 201));
    assert.equal(new Set([first, ...parallel].map(result => result.data.code)).size, 3);
    const stored = await db.request().input('request', sql.UniqueIdentifier, requests[0]).query(`
      SELECT c.Codigo,a.Zona,r.Codigo AS Ruta,v.Codigo AS Vendedor FROM academico.ClienteAlta a
      JOIN academico.Clientes c ON c.Id=a.ClienteId JOIN academico.ClienteRuta cr ON cr.ClienteId=c.Id
      JOIN academico.Rutas r ON r.Id=cr.RutaId JOIN academico.VendedorClientes vc ON vc.ClienteId=c.Id
      JOIN academico.Vendedores v ON v.Id=vc.VendedorId WHERE a.Solicitud=@request`);
    assert.equal(stored.recordset.length, 1);
    assert.deepEqual(stored.recordset[0], { Codigo: first.data.code, Zona: 'Colonia Prueba', Ruta: 'S01', Vendedor: 'S01' });
    assert.equal((await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: 'S02' })).status, 200);
    assert.equal((await call('/clients/context', token)).data.route, 'S02');
    assert.equal((await call('/clients', token, 'POST', input(0))).status, 409);
    const secondRoute = await call('/clients', token, 'POST', input(3));
    assert.equal(secondRoute.status, 201); assert.equal(secondRoute.data.route, 'S02');
    assert.equal((await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: null })).status, 200);
    assert.equal((await call('/clients', token, 'POST', input(3))).status, 403);
    assert.equal((await call('/clients/context', token)).status, 403);
  } finally {
    if (admin && userId) await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: 'S01' });
    if (child && child.exitCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
    // Borra exclusivamente las filas identificadas por las cuatro solicitudes de esta prueba.
    for (const requestId of requests) await db.request().input('request', sql.UniqueIdentifier, requestId).query(`
      SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @id int=(SELECT ClienteId FROM academico.ClienteAlta WHERE Solicitud=@request);
      DELETE FROM academico.ClienteAlta WHERE ClienteId=@id;
      DELETE FROM academico.VendedorClientes WHERE ClienteId=@id;
      DELETE FROM academico.ClienteRuta WHERE ClienteId=@id;
      DELETE FROM academico.Clientes WHERE Id=@id;
      COMMIT;`);
    await db.close();
  }
});
