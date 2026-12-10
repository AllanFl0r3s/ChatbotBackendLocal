// Prueba real JWT/HTTP/SQL, exclusivamente en las dos bases aisladas *_WEEK7_CI.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const sql = require('mssql');
const sharp = require('sharp');

test('comprobantes privados, contenido validado y auditoria atomica con SQL real', {
  skip: !process.env.CI_SQL_PASSWORD, timeout: 120000,
}, async () => {
  const port = Number(process.env.CI_SQL_PORT || 14330);
  assert.ok([14330, 14339].includes(port));
  assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1');
  const config = { server: '127.0.0.1', port, user: process.env.CI_SQL_USER || 'chatbot_week7_ci', password: process.env.CI_SQL_PASSWORD,
    options: { encrypt: false, trustServerCertificate: true } };
  const db = await new sql.ConnectionPool({ ...config, database: 'DW_ISTMA_WEEK7_CI' }).connect();
  const base = 'http://127.0.0.1:3031', requests = [], clientRequest = randomUUID(), record = 'fixture-' + randomUUID();
  const dbUser = 'week8_' + randomUUID().replaceAll('-', ''); // Nombre generado internamente; no procede de una peticion.
  let child, admin, seller, sellerId, madeUser = false, abortTrigger = false;
  const call = async (path, token, method = 'GET', body) => {
    const multipart = body instanceof FormData;
    const response = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(!multipart && body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000) });
    const data = response.status === 204 ? null : response.headers.get('content-type')?.includes('application/json')
      ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, data, headers: response.headers };
  };
  const form = (bytes, type = 'image/png', filename = 'comprobante.png') => {
    const body = new FormData(); body.append('file', new Blob([bytes], { type }), filename); return body;
  };
  const create = async token => {
    const requestId = randomUUID(); requests.push(requestId);
    const response = await call('/sales', token, 'POST', { clientCode: 'CLI-001', productCode: 'PT990000006', quantity: 2, unitPrice: '27.99', requestId });
    assert.equal(response.status, 201); return response.data;
  };
  try {
    assert.equal((await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'")).recordset[0]?.Owner, 'Frontend-Chatbot semana-7');
    for (const file of ['017_crear_clientes.sql', '019_registrar_ventas.sql', '022_comprobantes_auditoria.sql', '022_comprobantes_auditoria.sql'])
      await db.request().batch(readFileSync('database/academic/' + file, 'utf8'));
    const env = { ...process.env, NODE_ENV: 'test', PORT: '3031', JWT_SECRET: 'ci-only-jwt-secret-never-use-in-production-2026', JWT_EXPIRATION: '3600',
      OPENAI_ENABLED: 'false', OPENAI_API_KEY: 'not-used', VISITS_DATA_SOURCE: 'academic', VISITS_ROUTE_ACCESS: '{}', SWAGGER_ENABLED: 'false' };
    for (const prefix of ['DB', 'PROD_DB']) Object.assign(env, { [`${prefix}_HOST`]: '127.0.0.1', [`${prefix}_PORT`]: String(port),
      [`${prefix}_USER`]: config.user, [`${prefix}_PASSWORD`]: config.password, [`${prefix}_NAME`]: prefix === 'DB' ? 'CHATBOT_WEEK7_CI' : 'DW_ISTMA_WEEK7_CI',
      [`${prefix}_ENCRYPT`]: 'false', [`${prefix}_TRUST_SERVER_CERTIFICATE`]: 'true' });
    child = spawn(process.execPath, ['-e', "require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-11-30';require('./dist/main');"],
      { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let ready = false;
    for (let i = 0; i < 40; i++) {
      if (child.exitCode !== null) throw Error('El backend de prueba no inicio');
      try { if ((await fetch(base + '/health')).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(ready);
    const login = async identifier => {
      const response = await call('/auth/login', null, 'POST', { identifier, password: 'SoloPruebaCI-2026!' });
      assert.equal(response.status, 201); return response.data;
    };
    admin = (await login('ci.admin')).accessToken;
    const account = await login('ci.vendedor'); seller = account.accessToken; sellerId = account.user.id;
    const peer = (await login('ci.otro')).accessToken, supervisor = (await login('ci.supervisor')).accessToken;
    assert.equal((await call('/users/' + sellerId, admin, 'PATCH', { rutaCodigo: 'S01' })).status, 200);
    const sale = await create(seller), path = `/sales/${sale.id}/receipt`;
    const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#08496c' } }).png().toBuffer();
    const image = Buffer.concat([png, Buffer.from('<script>contenido-anexado</script>')]);
    assert.equal((await call('/sales/history?month=2026-11')).status, 401);
    assert.equal((await call('/sales/history?month=2026-11', supervisor)).status, 403);
    assert.equal((await call(path, null)).status, 401);
    assert.equal((await call(path, seller)).status, 404);
    assert.equal((await call(path, supervisor, 'POST', form(image))).status, 403);
    assert.equal((await call(path, peer, 'POST', form(image))).status, 404);
    assert.equal((await call(path, seller, 'POST', form(Buffer.from('<svg onload="alert(1)"/>')))).status, 400);
    assert.equal((await call(path, seller, 'POST', form(Buffer.from('89504e470d0a1a0a', 'hex')))).status, 400);
    assert.equal((await call(path, seller, 'POST', form(image, 'image/jpeg'))).status, 400);
    assert.equal((await call(path, seller, 'POST', form(Buffer.alloc(2097153)))).status, 413);
    const extra = form(image); extra.append('userId', '999');
    assert.equal((await call(path, seller, 'POST', extra)).status, 400);
    const two = form(image); two.append('file', new Blob([image], { type: 'image/png' }), 'otra.png');
    assert.equal((await call(path, seller, 'POST', two)).status, 400);
    const stored = await call(path, seller, 'POST', form(image)); assert.equal(stored.status, 201);
    const retries = await Promise.all([call(path, seller, 'POST', form(image)), call(path, seller, 'POST', form(image))]);
    retries.forEach(response => { assert.equal(response.status, 201); assert.equal(response.data.id, stored.data.id); });
    const otherImage = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#ed1745' } }).png().toBuffer();
    assert.equal((await call(path, seller, 'POST', form(otherImage))).status, 409);
    const download = await call(path, seller); assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'image/png');
    assert.equal(download.headers.get('cache-control'), 'no-store');
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
    assert.match(download.headers.get('content-disposition'), /^attachment; filename="comprobante-venta-\d+-[a-f0-9-]+\.png"$/i);
    assert.equal(download.data.includes(Buffer.from('contenido-anexado')), false);
    assert.equal((await call(path, peer)).status, 404);
    assert.equal((await call(path, admin)).status, 200);
    const history = await call('/sales/history?month=2026-11', seller);
    assert.equal(history.data.rows.find(row => row.id === sale.id).receiptId, stored.data.id);
    assert.equal((await call('/sales/history?month=2026-11&userId=999', seller)).status, 400);

    // Cambiar o quitar la ruta revoca el acceso aunque se conserve el JWT original.
    await call('/users/' + sellerId, admin, 'PATCH', { rutaCodigo: 'S02' });
    assert.equal((await call(path, seller)).status, 404);
    await call('/users/' + sellerId, admin, 'PATCH', { rutaCodigo: null });
    assert.equal((await call(path, seller)).status, 403);
    await call('/users/' + sellerId, admin, 'PATCH', { rutaCodigo: 'S01' });

    const client = await call('/clients', seller, 'POST', { nombre: 'Pulperia prueba ' + clientRequest.slice(0, 8), zona: 'Colonia de prueba', requestId: clientRequest });
    assert.equal(client.status, 201);
    const events = await db.request().input('sale', sql.NVarChar(64), String(sale.id)).query(`
      SELECT Accion,COUNT(*) AS total FROM academico.AuditoriaComercial
      WHERE Registro=@sale AND Accion IN(N'VENTA_REGISTRADA',N'COMPROBANTE_ADJUNTADO') GROUP BY Accion;`);
    assert.equal(events.recordset.find(row => row.Accion === 'VENTA_REGISTRADA').total, 1);
    assert.equal(events.recordset.find(row => row.Accion === 'COMPROBANTE_ADJUNTADO').total, 1);
    assert.equal((await db.request().input('request', sql.UniqueIdentifier, clientRequest).query(`SELECT COUNT(*) AS total
      FROM academico.AuditoriaComercial a JOIN academico.ClienteAlta c ON CONVERT(nvarchar(64),c.ClienteId)=a.Registro
      WHERE c.Solicitud=@request AND a.Accion=N'CLIENTE_CREADO'`)).recordset[0].total, 1);
    const month = new Date(Date.now() - 21600000).toISOString().slice(0, 7);
    assert.equal((await call('/audit?month=' + month)).status, 401);
    assert.equal((await call('/audit?month=' + month, seller)).status, 403);
    assert.equal((await call('/audit?month=' + month, supervisor)).status, 403);
    assert.equal((await call('/audit?month=' + month + '&before=1%3BDROP', admin)).status, 400);
    await db.request().input('record', sql.NVarChar(64), record).input('actor', sql.Int, sellerId).query(`
      DECLARE @i int=0; WHILE @i<52 BEGIN
        INSERT academico.AuditoriaComercial(UsuarioId,RutaId,Accion,Registro,Detalle)
        SELECT @actor,Id,N'VENTA_REGISTRADA',@record,N'Evento sintetico de paginacion.' FROM academico.Rutas WHERE Codigo=N'S01';
        SET @i+=1;
      END;`);
    const first = await call(`/audit?month=${month}&route=S01&action=VENTA_REGISTRADA`, admin);
    assert.equal(first.status, 200); assert.equal(first.data.rows.length, 50); assert.ok(first.data.next);
    const next = await call(`/audit?month=${month}&route=S01&action=VENTA_REGISTRADA&before=${first.data.next}`, admin);
    assert.equal(next.status, 200);
    assert.ok(next.data.rows.every(row => !first.data.rows.some(previous => previous.id === row.id)));

    // Comprueba tambien un archivo mayor de 8 KB, sin truncamientos al enviarlo a SQL.
    const largeSale = await create(seller);
    const largeImage = await sharp(randomBytes(128 * 128 * 3), { raw: { width: 128, height: 128, channels: 3 } }).png().toBuffer();
    const largeSaved = await call(`/sales/${largeSale.id}/receipt`, seller, 'POST', form(largeImage));
    assert.equal(largeSaved.status, 201); assert.ok(largeSaved.data.size > 8192);
    const largeDownload = await call(`/sales/${largeSale.id}/receipt`, seller);
    assert.equal(largeDownload.status, 200); assert.equal(largeDownload.data.length, largeSaved.data.size);
    assert.equal((await sharp(largeDownload.data).metadata()).width, 128);

    // Un usuario SQL limitado puede ejecutar el procedimiento, pero no editar la auditoria.
    const extraSale = await create(seller);
    await db.request().query(`CREATE USER [${dbUser}] WITHOUT LOGIN;
      GRANT EXECUTE ON OBJECT::academico.GuardarComprobante TO [${dbUser}];
      DENY INSERT,UPDATE,DELETE ON OBJECT::academico.AuditoriaComercial TO [${dbUser}];`); madeUser = true;
    await db.request().input('actor', sql.Int, sellerId).input('sale', sql.Int, extraSale.id)
      .input('id', sql.UniqueIdentifier, randomUUID()).input('image', sql.VarBinary(sql.MAX), png).query(`
      BEGIN TRY EXECUTE AS USER=N'${dbUser}';
        EXEC academico.GuardarComprobante @UsuarioId=@actor,@Ruta=N'S01',@Admin=0,@VentaId=@sale,@Id=@id,@Contenido=@image;
        REVERT;
      END TRY BEGIN CATCH REVERT; THROW; END CATCH;`);
    await assert.rejects(db.request().query(`BEGIN TRY EXECUTE AS USER=N'${dbUser}';
      UPDATE academico.AuditoriaComercial SET Detalle=N'no permitido'; REVERT;
      END TRY BEGIN CATCH REVERT; THROW; END CATCH;`));

    // Si la auditoria falla, tampoco se conserva una venta nueva ni su archivo.
    const receiptRollback = await create(seller);
    await db.request().batch(`CREATE TRIGGER academico.Week8TestAbortAudit ON academico.AuditoriaComercial AFTER INSERT AS
      THROW 54550,N'Fallo de auditoria simulado exclusivamente en fixture.',1;`); abortTrigger = true;
    const failed = randomUUID(); requests.push(failed);
    assert.equal((await call('/sales', seller, 'POST', { clientCode: 'CLI-001', productCode: 'PT990000006', quantity: 2, unitPrice: '27.99', requestId: failed })).status, 503);
    assert.equal((await db.request().input('request', sql.UniqueIdentifier, failed).query('SELECT COUNT(*) AS total FROM academico.VentaRegistro WHERE Solicitud=@request')).recordset[0].total, 0);
    assert.equal((await call(`/sales/${receiptRollback.id}/receipt`, seller, 'POST', form(png))).status, 503);
    assert.equal((await db.request().input('sale', sql.Int, receiptRollback.id)
      .query('SELECT COUNT(*) AS total FROM academico.ComprobantesVenta WHERE VentaId=@sale')).recordset[0].total, 0);
  } finally {
    try {
      if (abortTrigger) await db.request().batch('DROP TRIGGER academico.Week8TestAbortAudit;');
      if (admin && sellerId) await call('/users/' + sellerId, admin, 'PATCH', { rutaCodigo: 'S01' });
      if (child && child.exitCode === null) { const ended = once(child, 'exit'); child.kill(); await ended; }
      for (const requestId of requests) await db.request().input('request', sql.UniqueIdentifier, requestId).query(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        DECLARE @id int=(SELECT VentaId FROM academico.VentaRegistro WHERE Solicitud=@request);
        ${require('./helpers/restore-sale-inventory.cjs')}
        DELETE academico.ComprobantesVenta WHERE VentaId=@id;
        DELETE academico.AuditoriaComercial WHERE Registro=CONVERT(nvarchar(64),@id) AND Accion IN(N'VENTA_REGISTRADA',N'COMPROBANTE_ADJUNTADO');
        DELETE academico.VentaRegistro WHERE VentaId=@id; DELETE academico.Ventas WHERE Id=@id; COMMIT;`);
      await db.request().input('record', sql.NVarChar(64), record).input('request', sql.UniqueIdentifier, clientRequest).query(`
        SET XACT_ABORT ON; BEGIN TRANSACTION;
        DECLARE @client int=(SELECT ClienteId FROM academico.ClienteAlta WHERE Solicitud=@request);
        DELETE academico.AuditoriaComercial WHERE Registro=@record OR (Registro=CONVERT(nvarchar(64),@client) AND Accion=N'CLIENTE_CREADO');
        DELETE academico.ClienteAlta WHERE ClienteId=@client; DELETE academico.VendedorClientes WHERE ClienteId=@client;
        DELETE academico.ClienteRuta WHERE ClienteId=@client; DELETE academico.Clientes WHERE Id=@client; COMMIT;`);
      if (madeUser) await db.request().query(`DROP USER [${dbUser}];`);
    } finally { await db.close(); }
  }
});
