// Ejecutar después de compilar; usa únicamente las bases aisladas de semana 7.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { once } = require('node:events');
const sql = require('mssql');

test(
  'métricas atraviesan HTTP, JWT, autorización y SQL real',
  {
    skip: !process.env.CI_SQL_PASSWORD,
    timeout: 90000,
  },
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
    let child, admin, userId, adminId, originalAdminRoute;
    const base = 'http://127.0.0.1:3024';
    const call = async (path, token, method = 'GET', body) => {
      const r = await fetch(base + path, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'Content-Type': 'application/json',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
      });
      return {
        status: r.status,
        data: r.status === 204 ? null : await r.json(),
      };
    };
    try {
      const marker = await db
        .request()
        .query(
          "SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'",
        );
      assert.equal(marker.recordset[0]?.Owner, 'Frontend-Chatbot semana-7');
      await db
        .request()
        .query(
          readFileSync('database/academic/015_metricas_compras.sql', 'utf8'),
        );
      await db.request().batch(readFileSync('database/academic/018_metricas_productos.sql', 'utf8'));
      const env = {
        ...process.env,
        NODE_ENV: 'test',
        PORT: '3024',
        JWT_SECRET: 'ci-only-jwt-secret-never-use-in-production-2026',
        JWT_EXPIRATION: '3600',
        OPENAI_ENABLED: 'false',
        OPENAI_API_KEY: 'not-used',
        VISITS_DATA_SOURCE: 'academic',
        VISITS_ROUTE_ACCESS: '{}',
        SWAGGER_ENABLED: 'false',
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
      child = spawn(process.execPath, ['dist/main.js'], {
        env,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      let ready = false;
      for (let attempt = 0; attempt < 40; attempt++) {
        if (child.exitCode !== null)
          throw Error('El backend de prueba terminó antes de iniciar');
        try {
          const response = await fetch(base + '/health', {
            signal: AbortSignal.timeout(1000),
          });
          if (response.ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      assert.ok(ready, 'El backend debe iniciar en el puerto de prueba');
      const login = async (identifier) => {
        const result = await call('/auth/login', null, 'POST', {
          identifier,
          password: 'SoloPruebaCI-2026!',
        });
        assert.equal(result.status, 201);
        return result.data.accessToken;
      };
      admin = await login('ci.admin');
      const user = await login('ci.vendedor');
      const accounts = await call('/users', admin);
      userId = accounts.data.find(
        (account) => account.usuario === 'ci.vendedor',
      ).id;
      const adminAccount = accounts.data.find(account => account.usuario === 'ci.admin');
      adminId = adminAccount.id; originalAdminRoute = adminAccount.rutaCodigo;
      assert.equal((await call('/users/' + adminId, admin, 'PATCH', { rutaCodigo: null })).status, 200);
      assert.equal(
        (await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: 'S08' }))
          .status,
        200,
      );
      assert.equal(
        (await call('/metrics/purchases?month=2026-11')).status,
        401,
      );
      assert.equal(
        (await call('/metrics/purchases?month=2026-11&route=S02', user)).status,
        403,
      );
      assert.equal(
        (await call('/metrics/purchases?month=2026-13', user)).status,
        400,
      );
      assert.equal(
        (await call('/metrics/purchases?month=2099-01', user)).status,
        400,
      );
      const result = await call('/metrics/purchases?month=2026-11', user);
      assert.equal(result.status, 200);
      assert.equal(result.data.route, 'S08');
      assert.ok(result.data.rows.length > 0);
      const expected = await db.request()
        .query(`SELECT s.Cantidad,s.PrecioUnitario,s.Impuesto,s.DescuentoNormal,s.DescuentoEspecial,c.Codigo,
        CONVERT(varchar(10),s.Fecha,23) AS Fecha
      FROM academico.Ventas s JOIN academico.Clientes c ON c.Id=s.ClienteId
      WHERE c.Activo=1 AND s.Cantidad>0 AND s.PrecioUnitario>0 AND s.Fecha BETWEEN '20261101' AND '20261130'
      AND EXISTS(SELECT 1 FROM dbo.VWchatbot_CLIENTES_RUTA cr WHERE cr.ClientCode=c.Codigo AND cr.Route='S08'
      AND cr.Since<=CONVERT(date,GETUTCDATE()) AND (cr.Until IS NULL OR cr.Until>=CONVERT(date,GETUTCDATE())))`);
      const cents = expected.recordset.reduce(
        (sum, row) =>
          sum +
          Math.round(
            (row.Cantidad * row.PrecioUnitario +
              row.Impuesto -
              row.DescuentoNormal -
              row.DescuentoEspecial) *
              100,
          ),
        0,
      );
      assert.equal(result.data.totals.amount, cents / 100);
      assert.equal(
        result.data.totals.quantity,
        expected.recordset.reduce((sum, row) => sum + row.Cantidad, 0),
      );
      assert.equal(result.data.totals.records, expected.recordset.length);
      assert.equal((await call('/metrics/sales.pdf?month=2026-11')).status, 401);
      assert.equal((await call('/metrics/sales.pdf?month=2026-11&userId=1', user)).status, 400);
      assert.equal((await call('/metrics/sales.pdf?month=2099-01', user)).status, 400);
      for (const view of ['clients', 'products']) {
        const pdf = await fetch(base + '/metrics/sales.pdf?month=2026-11&view=' + view,
          { headers: { Authorization: `Bearer ${user}` } });
        assert.equal(pdf.status, 200);
        assert.match(pdf.headers.get('content-type'), /application\/pdf/);
        assert.equal(pdf.headers.get('cache-control'), 'no-store');
        assert.match(pdf.headers.get('content-disposition'), /attachment; filename="ventas-S08-2026-11-/);
        const buffer = Buffer.from(await pdf.arrayBuffer());
        assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
        if (process.env.PDF_SAMPLE_DIR) {
          const fs = require('node:fs'), path = require('node:path');
          fs.mkdirSync(process.env.PDF_SAMPLE_DIR, { recursive: true });
          fs.writeFileSync(path.join(process.env.PDF_SAMPLE_DIR, `ventas-S08-${view}.pdf`), buffer);
        }
      }
      assert.equal((await call('/metrics/products?month=2026-11')).status, 401);
      assert.equal((await call('/metrics/products?month=2026-11&route=S01', user)).status, 403);
      assert.equal((await call('/metrics/products?month=2099-01', user)).status, 400);
      const products = await call('/metrics/products?month=2026-11', user);
      assert.equal(products.status, 200);
      assert.equal(products.data.route, 'S08');
      assert.equal(products.data.limit, 10);
      assert.ok(products.data.rows.length > 0);
      assert.equal(products.data.totals.amount, result.data.totals.amount);
      assert.equal(products.data.totals.quantity, result.data.totals.quantity);
      assert.equal(products.data.totals.records, result.data.totals.records);
      // Administracion consulta sin ruta propia; vendedor/supervisor no heredan ese permiso.
      const global = await call('/metrics/purchases?month=2026-11', admin);
      assert.equal(global.status, 200); assert.equal(global.data.route, 'ALL');
      const globalExpected = (await db.request().query(`SELECT COUNT(*) AS records,SUM(v.Amount) AS amount,SUM(v.Quantity) AS quantity
        FROM dbo.VWchatbot_METRICAS_COMPRAS v WHERE v.PurchaseDate BETWEEN '20261101' AND '20261130'
        AND EXISTS(SELECT 1 FROM dbo.VWchatbot_CLIENTES_RUTA cr WHERE cr.ClientCode=v.ClientCode
          AND cr.Route IN ('S01','S02','S03','S04','S05','S06','S07','S08','S09','S10')
          AND cr.Since<=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))
          AND (cr.Until IS NULL OR cr.Until>=CONVERT(date,DATEADD(hour,-6,SYSUTCDATETIME()))))`)).recordset[0];
      assert.equal(global.data.totals.amount, Number(globalExpected.amount));
      assert.equal(global.data.totals.quantity, Number(globalExpected.quantity));
      assert.equal(global.data.totals.records, globalExpected.records);
      assert.ok(global.data.totals.records > result.data.totals.records);
      const selectedAdmin = await call('/metrics/purchases?month=2026-11&route=S08', admin);
      assert.equal(selectedAdmin.status, 200); assert.deepEqual(selectedAdmin.data.totals, result.data.totals);
      const globalProducts = await call('/metrics/products?month=2026-11&route=ALL', admin);
      assert.equal(globalProducts.status, 200); assert.equal(globalProducts.data.route, 'ALL');
      assert.equal(globalProducts.data.totals.amount, global.data.totals.amount);
      const supervisor = await login('ci.supervisor');
      for (const token of [user, supervisor]) for (const path of ['purchases','products','sales.pdf']) {
        assert.equal((await call('/metrics/' + path + '?month=2026-11&route=ALL', token)).status, 403);
      }
      assert.equal((await call('/metrics/products?month=2026-11&route=S99', admin)).status, 403);
      for (const view of ['clients', 'products']) {
        const pdf = await fetch(base + '/metrics/sales.pdf?month=2026-11&route=ALL&view=' + view,
          {headers:{Authorization:`Bearer ${admin}`}});
        assert.equal(pdf.status, 200); assert.match(pdf.headers.get('content-disposition'), /ventas-ALL-/);
        const buffer = Buffer.from(await pdf.arrayBuffer()); assert.equal(buffer.subarray(0,5).toString(), '%PDF-');
        if (process.env.PDF_SAMPLE_DIR) {
          const fs=require('node:fs'),path=require('node:path'); fs.mkdirSync(process.env.PDF_SAMPLE_DIR,{recursive:true});
          fs.writeFileSync(path.join(process.env.PDF_SAMPLE_DIR, 'admin-ALL-' + view + '.pdf'), buffer);
        }
      }
      await call('/auth/logout', supervisor, 'POST', {});
      for (const [index, product] of products.data.rows.entries()) {
        assert.match(product.lastSale, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(index === 0 || products.data.rows[index - 1].quantity >= product.quantity);
      }
      assert.equal((await call('/metrics/products?month=2000-01', user)).data.rows.length, 0);
      // La fecha corresponde a la última venta válida del cliente dentro del mes consultado.
      for (const client of result.data.rows) {
        const dates = expected.recordset.filter(row => row.Codigo === client.code).map(row => row.Fecha).sort();
        assert.equal(client.lastPurchase, dates.at(-1));
        assert.match(client.lastPurchase, /^\d{4}-\d{2}-\d{2}$/);
      }
      for (const sort of ['amount', 'quantity']) {
        const sorted = await call(
          '/metrics/purchases?month=2026-11&sort=' + sort,
          user,
        );
        assert.equal(sorted.status, 200);
        assert.ok(
          sorted.data.rows.every(
            (row, i, rows) => i === 0 || rows[i - 1][sort] >= row[sort],
          ),
        );
        assert.deepEqual(sorted.data.totals, result.data.totals);
      }
      assert.equal(
        (await call('/metrics/purchases?month=2000-01', user)).data.rows.length,
        0,
      );
      await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: null });
      assert.equal((await call('/metrics/sales.pdf?month=2026-11', user)).status, 403);
      assert.equal((await call('/metrics/products?month=2026-11', user)).status, 403);
      assert.equal(
        (await call('/metrics/purchases?month=2026-11', user)).status,
        403,
      );
      await call('/auth/logout', user, 'POST', {});
    } finally {
      try {
        if (admin && userId)
          await call('/users/' + userId, admin, 'PATCH', { rutaCodigo: 'S01' });
        if (admin && adminId)
          await call('/users/' + adminId, admin, 'PATCH', { rutaCodigo: originalAdminRoute ?? null });
      } finally {
        if (admin)
          await call('/auth/logout', admin, 'POST', {}).catch(() => {});
        if (child && child.exitCode === null) {
          child.kill();
          await once(child, 'exit');
        }
        await db.close();
      }
    }
  },
);
