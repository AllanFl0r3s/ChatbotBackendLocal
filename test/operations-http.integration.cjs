const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const sql = require('mssql');

test(
  'panel, permisos, cola transaccional y monitor con SQL CI real',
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
    }).connect();
    const requestId = randomUUID(),
      monitorKey = randomUUID() + randomUUID(),
      base = 'http://127.0.0.1:3031';
    let child,
      owned = false;
    const call = async (path, token, method = 'GET', body, extra = {}) =>
      fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...extra,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20000),
      });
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
      owned = true;
      const env = {
        ...process.env,
        NODE_ENV: 'test',
        PORT: '3031',
        JWT_SECRET: 'ci-only-jwt-secret-never-use-in-production-2026',
        JWT_EXPIRATION: '3600',
        OPENAI_ENABLED: 'false',
        OPENAI_API_KEY: 'not-used',
        VISITS_DATA_SOURCE: 'academic',
        VISITS_ROUTE_ACCESS: '{}',
        SWAGGER_ENABLED: 'false',
        NOTIFICATIONS_ENABLED: 'false',
        MONITOR_KEY: monitorKey,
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
      child = spawn(
        process.execPath,
        [
          '-e',
          "require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-11-27';require('./dist/main');",
        ],
        { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
      );
      for (let i = 0; i < 50; i++) {
        if (child.exitCode !== null) throw Error('Backend CI detenido');
        try {
          if ((await call('/health')).ok) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 400));
      }
      const login = async (identifier) => {
        const r = await call('/auth/login', null, 'POST', {
          identifier,
          password: 'SoloPruebaCI-2026!',
        });
        assert.equal(r.status, 201);
        return r.json();
      };
      const admin = await login('ci.admin'),
        seller = await login('ci.vendedor'),
        supervisor = await login('ci.supervisor');
      assert.equal(
        (await call('/dashboard/summary?month=2026-11&route=ALL')).status,
        401,
      );
      for (const user of [seller, supervisor])
        assert.equal(
          (
            await call(
              '/dashboard/summary?month=2026-11&route=ALL',
              user.accessToken,
            )
          ).status,
          403,
        );
      const draft = {
        clientCode: 'CLI-001',
        productCode: 'PT990000006',
        quantity: 1,
        unitPrice: '28.00',
        requestId,
      };
      const sold = await call('/sales', seller.accessToken, 'POST', draft);
      assert.equal(sold.status, 201);
      const sale = await sold.json();
      const duplicate = await call('/sales', seller.accessToken, 'POST', draft);
      assert.equal((await duplicate.json()).id, sale.id);
      const job = (
        await db
          .request()
          .input('sale', sql.Int, sale.id)
          .query(
            'SELECT * FROM academico.NotificacionesVenta WHERE VentaId=@sale',
          )
      ).recordset;
      assert.equal(job.length, 1);
      assert.equal(job[0].Estado, 'PENDIENTE');
      assert.equal(job[0].Mes, '2026-11');
      const response = await call(
        '/dashboard/summary?month=2026-11&route=ALL',
        admin.accessToken,
      );
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control'), /no-store/);
      const report = await response.json();
      assert.equal(report.route, 'ALL');
      assert.ok(report.sales >= 1);
      assert.ok(report.funnel[0].count >= report.funnel[1].count);
      assert.ok(report.funnel[1].count >= report.funnel[2].count);
      const csv = await call(
        '/dashboard/report.csv?month=2026-11&route=S01',
        admin.accessToken,
      );
      assert.equal(csv.status, 200);
      assert.match(await csv.text(), /Monto vendido \(HNL\)/);
      assert.equal((await call('/operations/monitor')).status, 401);
      assert.equal(
        (await call('/telemetry/errors', null, 'POST', { route: 'dashboard' }))
          .status,
        204,
      );
      const monitor = await call('/operations/monitor', null, 'GET', null, {
        'x-monitor-key': monitorKey,
      });
      assert.equal(monitor.status, 200);
      assert.ok(
        (await monitor.json()).groups.some((r) => r.route === 'dashboard'),
      );
      // La clave del monitor no otorga permisos comerciales.
      assert.equal(
        (
          await call('/dashboard/summary', null, 'GET', null, {
            'x-monitor-key': monitorKey,
          })
        ).status,
        401,
      );
      // Solo puede finalizar un trabajo quien tiene su arrendamiento.
      const lease = randomUUID();
      await db
        .request()
        .input('lease', sql.UniqueIdentifier, lease)
        .execute('academico.TomarNotificacionesVenta');
      const current = (
        await db
          .request()
          .input('id', sql.UniqueIdentifier, job[0].Id)
          .query(
            'SELECT Estado,LeaseToken FROM academico.NotificacionesVenta WHERE Id=@id',
          )
      ).recordset[0];
      assert.equal(current.Estado, 'PROCESANDO');
      await assert.rejects(
        db
          .request()
          .input('Id', sql.UniqueIdentifier, job[0].Id)
          .input('Lease', sql.UniqueIdentifier, randomUUID())
          .input('Estado', 'ENVIADA')
          .input('Codigo', 'ACCEPTED')
          .execute('academico.FinalizarNotificacionVenta'),
      );
      await db
        .request()
        .input('Id', sql.UniqueIdentifier, job[0].Id)
        .input('Lease', sql.UniqueIdentifier, current.LeaseToken)
        .input('Estado', 'PENDIENTE')
        .input('Codigo', 'PROVIDER_RETRY')
        .execute('academico.FinalizarNotificacionVenta');
      assert.equal(
        (
          await db
            .request()
            .input('id', sql.UniqueIdentifier, job[0].Id)
            .query(
              'SELECT Estado FROM academico.NotificacionesVenta WHERE Id=@id',
            )
        ).recordset[0].Estado,
        'PENDIENTE',
      );
    } finally {
      if (child && child.exitCode === null) {
        const ended = once(child, 'exit');
        child.kill();
        await ended;
      }
      if (owned)
        await db
          .request()
          .input('request', sql.UniqueIdentifier, requestId)
          .query(
            `SET XACT_ABORT ON;BEGIN TRANSACTION;DECLARE @id int=(SELECT VentaId FROM academico.VentaRegistro WHERE Solicitud=@request);${require('./helpers/restore-sale-inventory.cjs')} DELETE academico.AuditoriaComercial WHERE Registro=CONVERT(nvarchar(64),@id) AND Accion=N'VENTA_REGISTRADA';DELETE academico.VentaRegistro WHERE VentaId=@id;DELETE academico.Ventas WHERE Id=@id;COMMIT;`,
          );
      await db.close();
    }
  },
);
