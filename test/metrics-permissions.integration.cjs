const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const sql = require('mssql');
test(
  'métricas con usuario SQL de permisos mínimos: reproduce el fallo y verifica la vista corregida',
  { skip: !process.env.CI_SQL_PASSWORD, timeout: 30000 },
  async () => {
    const port = Number(process.env.CI_SQL_PORT || 14330);
    assert.ok([14330, 14339].includes(port));
    assert.ok(
      !process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1',
    );
    const db = await new sql.ConnectionPool({
      server: '127.0.0.1',
      port,
      user: process.env.CI_SQL_USER || 'chatbot_week7_ci',
      password: process.env.CI_SQL_PASSWORD,
      database: 'DW_ISTMA_WEEK7_CI',
      options: { encrypt: false, trustServerCertificate: true },
    }).connect();
    const user = 'metrics_ci_' + randomUUID().replaceAll('-', '');
    let created = false;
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
      await db
        .request()
        .batch(
          `CREATE USER [${user}] WITHOUT LOGIN;GRANT SELECT ON OBJECT::dbo.VWchatbot_METRICAS_COMPRAS TO [${user}];GRANT SELECT ON OBJECT::dbo.VWchatbot_CLIENTES_RUTA TO [${user}];`,
        );
      created = true;
      const old =
        'SELECT TOP(1) v.ClientCode,a.Zona FROM dbo.VWchatbot_METRICAS_COMPRAS v LEFT JOIN academico.Clientes c ON c.Codigo=v.ClientCode LEFT JOIN academico.ClienteAlta a ON a.ClienteId=c.Id';
      const run = async (query) => {
        const r = db
          .request()
          .input('p0', sql.NVarChar(20), 'S08')
          .input('p1', sql.Date, '2026-11-01')
          .input('p2', sql.Date, '2026-11-30')
          .input('p3', sql.Date, '2026-11-27');
        return r.batch(
          `BEGIN TRY EXECUTE AS USER=N'${user}';${query.replace(/@(\d)/g, '@p$1')};REVERT;END TRY BEGIN CATCH REVERT;THROW;END CATCH;`,
        );
      };
      await assert.rejects(
        run(old),
        (e) => e.number === 229 || e.originalError?.info?.number === 229,
      );
      let actual = '';
      const { MetricsService } = require('../dist/metrics/metrics.service');
      const service = new MetricsService(
        { resolveReport: async () => 'S08' },
        {
          query: async (q) => {
            actual = q;
            return [];
          },
        },
      );
      await service.ranking(2, { month: '2026-11' });
      const rows = (await run(actual)).recordset;
      assert.ok(rows.some((r) => r.code === 'CLI-038'));
      assert.ok(!rows.some((r) => r.code === 'CLI-001'));
      assert.ok('latitude' in rows[0]);
      await assert.rejects(
        db
          .request()
          .batch(
            `BEGIN TRY EXECUTE AS USER=N'${user}';UPDATE academico.ClienteAlta SET Zona=Zona;REVERT;END TRY BEGIN CATCH REVERT;THROW;END CATCH;`,
          ),
      );
    } finally {
      if (created) await db.request().query(`DROP USER [${user}]`);
      await db.close();
    }
  },
);
