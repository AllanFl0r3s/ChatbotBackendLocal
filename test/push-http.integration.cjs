const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  { spawn } = require('node:child_process'),
  { once } = require('node:events'),
  { randomUUID, createECDH, randomBytes } = require('node:crypto'),
  sql = require('mssql');
test(
  'push HTTP y SQL: permisos, prueba, venta única y cierre de sesión; proveedor simulado',
  { skip: !process.env.CI_SQL_PASSWORD, timeout: 90000 },
  async () => {
    const port = Number(process.env.CI_SQL_PORT || 14330);
    assert.ok([14330, 14339].includes(port));
    assert.ok(
      !process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1',
    );
    const config = {
      server: '127.0.0.1',
      port,
      user: process.env.CI_SQL_USER || 'chatbot_week7_ci',
      password: process.env.CI_SQL_PASSWORD,
      options: { encrypt: false, trustServerCertificate: true },
    };
    const db = await new sql.ConnectionPool({
        ...config,
        database: 'DW_ISTMA_WEEK7_CI',
      }).connect(),
      base = 'http://127.0.0.1:3034',
      requestId = randomUUID(),
      endpoint = 'https://fcm.googleapis.com/fcm/send/ci-' + randomUUID();
    let child, deviceId;
    const pair = createECDH('prime256v1');
    pair.generateKeys();
    const sub = {
      endpoint,
      keys: {
        p256dh: pair.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    const call = async (path, token, body, method = 'POST') =>
      fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
      });
    const waitState = async (id, state) => {
      for (let i = 0; i < 60; i++) {
        const row = (
          await db
            .request()
            .input('id', sql.UniqueIdentifier, id)
            .query('SELECT Estado FROM academico.PushAvisos WHERE Id=@id')
        ).recordset[0];
        if (row?.Estado === state) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.fail('No llegó el estado push ' + state);
    };
    try {
      assert.equal(
        (
          await db
            .request()
            .query(
              "SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'",
            )
        ).recordset[0]?.Owner,
        'Frontend-Chatbot semana-7',
      );
      const env = {
        ...process.env,
        NODE_ENV: 'test',
        PORT: '3034',
        JWT_SECRET: 'ci-only-jwt-secret-never-use-in-production-2026',
        JWT_EXPIRATION: '3600',
        OPENAI_ENABLED: 'false',
        OPENAI_API_KEY: 'not-used',
        VISITS_DATA_SOURCE: 'academic',
        VISITS_ROUTE_ACCESS: '{}',
        SWAGGER_ENABLED: 'false',
        NOTIFICATIONS_ENABLED: 'false',
        PUSH_ENABLED: 'true',
        VAPID_PUBLIC_KEY: pair.getPublicKey().toString('base64url'),
        VAPID_PRIVATE_KEY: pair.getPrivateKey().toString('base64url'),
        VAPID_SUBJECT:
          'https://frontend-chatbot-alpha-six.vercel.app/privacidad',
        FRONTEND_URL: 'https://frontend-chatbot-alpha-six.vercel.app',
      };
      for (const prefix of ['DB', 'PROD_DB'])
        Object.assign(env, {
          [`${prefix}_HOST`]: '127.0.0.1',
          [`${prefix}_PORT`]: String(port),
          [`${prefix}_USER`]: config.user,
          [`${prefix}_PASSWORD`]: config.password,
          [`${prefix}_NAME`]:
            prefix === 'DB' ? 'CHATBOT_WEEK7_CI' : 'DW_ISTMA_WEEK7_CI',
          [`${prefix}_ENCRYPT`]: 'false',
          [`${prefix}_TRUST_SERVER_CERTIFICATE`]: 'true',
        });
      const boot =
        "require('./dist/push/push-transport').PushTransport.prototype.send=async()=>({statusCode:201});require('./dist/push/push.service').PushService.prototype.onModuleInit=function(){this.timer=setInterval(()=>void this.runOnce(),200);this.timer.unref();};require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-11-27';require('./dist/main');";
      child = spawn(process.execPath, ['-e', boot], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let output = '';
      child.stdout.on('data', (v) => (output += v.toString()));
      child.stderr.on('data', (v) => (output += v.toString()));
      let ready = false;
      for (let i = 0; i < 100; i++) {
        if (child.exitCode !== null) throw Error('Backend detenido');
        try {
          if ((await call('/health', null, null, 'GET')).ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!ready) throw Error('Backend no inició: ' + output.slice(-7000));
      const login = async (name) => {
        const r = await call('/auth/login', null, {
          identifier: name,
          password: 'SoloPruebaCI-2026!',
        });
        assert.equal(r.status, 201);
        return r.json();
      };
      const seller = await login('ci.vendedor'),
        supervisor = await login('ci.supervisor'),
        other = await login('ci.otro');
      const token = seller.accessToken;
      assert.equal((await call('/push/config', null, null, 'GET')).status, 401);
      assert.equal(
        (await call('/push/config', supervisor.accessToken, null, 'GET'))
          .status,
        403,
      );
      const configResponse = await call('/push/config', token, null, 'GET');
      const publicConfig = await configResponse.json();
      assert.equal(publicConfig.enabled, true);
      assert.ok(
        !JSON.stringify(publicConfig).includes(
          pair.getPrivateKey().toString('base64url'),
        ),
      );
      assert.equal(
        (await call('/push/subscriptions', token, { ...sub, userId: 99 }))
          .status,
        400,
      );
      assert.equal(
        (
          await call('/push/subscriptions', token, {
            ...sub,
            endpoint: 'https://127.0.0.1/private',
          })
        ).status,
        400,
      );
      assert.equal((await call('/push/subscriptions', token, sub)).status, 201);
      deviceId = (
        await db
          .request()
          .input('endpoint', sql.VarChar(2048), endpoint)
          .query(
            'SELECT Id FROM academico.PushDispositivos WHERE Endpoint=@endpoint',
          )
      ).recordset[0].Id;
      assert.equal(
        (await (await call('/push/status', token, { endpoint })).json()).active,
        true,
      );
      assert.equal(
        (
          await (
            await call('/push/status', other.accessToken, { endpoint })
          ).json()
        ).active,
        false,
      );
      assert.equal(
        (await call('/push/test', other.accessToken, { endpoint })).status,
        409,
      );
      assert.equal((await call('/push/test', token, { endpoint })).status, 201);
      const probe = (
        await db
          .request()
          .input('id', sql.UniqueIdentifier, deviceId)
          .query(
            "SELECT TOP(1) Id FROM academico.PushAvisos WHERE DispositivoId=@id AND Tipo='PRUEBA' ORDER BY CreadoEn DESC",
          )
      ).recordset[0];
      await waitState(probe.Id, 'ENVIADA');
      const draft = {
        clientCode: 'CLI-001',
        productCode: 'PT990000006',
        quantity: 1,
        unitPrice: '28.00',
        requestId,
      };
      const sold = await call('/sales', token, draft);
      assert.equal(sold.status, 201);
      const sale = await sold.json();
      assert.equal(
        (await (await call('/sales', token, draft)).json()).id,
        sale.id,
      );
      const jobs = (
        await db
          .request()
          .input('sale', sql.Int, sale.id)
          .input('device', sql.UniqueIdentifier, deviceId)
          .query(
            'SELECT Id FROM academico.PushAvisos WHERE VentaId=@sale AND DispositivoId=@device',
          )
      ).recordset;
      assert.equal(jobs.length, 1);
      await waitState(jobs[0].Id, 'ENVIADA');
      assert.equal((await call('/auth/logout', token, {})).status, 204);
      const actor = JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString(),
      );
      await db
        .request()
        .input('Usuario', sql.Int, seller.user.id)
        .input('Sesion', sql.UniqueIdentifier, actor.sid)
        .input('Endpoint', sql.VarChar(2048), endpoint)
        .execute('academico.ProbarPush');
      const after = (
        await db
          .request()
          .input('id', sql.UniqueIdentifier, deviceId)
          .query(
            "SELECT TOP(1) Id FROM academico.PushAvisos WHERE DispositivoId=@id AND Tipo='PRUEBA' ORDER BY CreadoEn DESC",
          )
      ).recordset[0];
      await waitState(after.Id, 'OMITIDA');
      assert.equal((await call('/push/test', token, { endpoint })).status, 401);
      assert.equal(
        (
          await db
            .request()
            .input('id', sql.UniqueIdentifier, deviceId)
            .query('SELECT Activo FROM academico.PushDispositivos WHERE Id=@id')
        ).recordset[0].Activo,
        false,
      );
    } finally {
      if (child && child.exitCode === null) {
        const ended = once(child, 'exit');
        child.kill();
        await ended;
      }
      try {
        if (deviceId)
          await db
            .request()
            .input('id', sql.UniqueIdentifier, deviceId)
            .query(
              'DELETE academico.PushAvisos WHERE DispositivoId=@id;DELETE academico.PushDispositivos WHERE Id=@id',
            );
        await db
          .request()
          .input('request', sql.UniqueIdentifier, requestId)
          .query(
            `SET XACT_ABORT ON;BEGIN TRANSACTION;DECLARE @id int=(SELECT VentaId FROM academico.VentaRegistro WHERE Solicitud=@request);${require('./helpers/restore-sale-inventory.cjs')}DELETE academico.AuditoriaComercial WHERE Registro=CONVERT(nvarchar(64),@id) AND Accion=N'VENTA_REGISTRADA';DELETE academico.VentaRegistro WHERE VentaId=@id;DELETE academico.Ventas WHERE Id=@id;COMMIT;`,
          );
      } finally {
        await db.close();
      }
    }
  },
);
