// Ejecutar tras compilar: node --test test/wallet-sql.integration.cjs
// Requiere el fixture aislado de semana 7 y CI_SQL_USER / CI_SQL_PASSWORD.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sql = require('mssql');
const {
  OperationsRepository,
} = require('../dist/operations/operations.repository');

test(
  'búsqueda, límites de vencimiento y atraso con SQL real',
  {
    skip: !process.env.CI_SQL_PASSWORD,
  },
  async () => {
    const server = process.env.CI_SQL_HOST || '127.0.0.1';
    const port = Number(process.env.CI_SQL_PORT || 14330);
    assert.equal(server, '127.0.0.1', 'Solo se admite SQL local de pruebas');
    assert.ok([14330, 14339].includes(port));
    const pool = await new sql.ConnectionPool({
      server,
      port,
      database: 'DW_ISTMA_WEEK7_CI',
      user: process.env.CI_SQL_USER || 'chatbot_week7_ci',
      password: process.env.CI_SQL_PASSWORD,
      options: { encrypt: false, trustServerCertificate: true },
    }).connect();
    const transaction = new sql.Transaction(pool);
    let started = false;
    try {
      const marker = await pool
        .request()
        .query(
          "SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'",
        );
      assert.equal(marker.recordset[0]?.Owner, 'Frontend-Chatbot semana-7');
      await transaction.begin();
      started = true;
      // Todas las modificaciones se revierten, incluso cuando falla una comprobación.
      const db = {
        query: async (statement, args) => {
          const request = new sql.Request(transaction);
          args.forEach((value, index) => request.input(String(index), value));
          return (await request.query(statement)).recordset;
        },
      };
      const repo = new OperationsRepository(db);
      const today = '2026-11-27';
      const exact = await repo.findClients('S01', today, 'CLI-001');
      assert.equal(exact[0]?.Codigo, 'CLI-001');
      // Elimina tildes solo en el texto de búsqueda; SQL debe encontrar el nombre original.
      const name = exact[0].Nombre.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const named = await repo.findClients('S01', today, name);
      assert.ok(
        named.some(
          (row) => row.Codigo === 'CLI-001',
        ),
      );
      assert.deepEqual(await repo.findClients('S02', today, 'CLI-001'), []);
      assert.deepEqual(await repo.findClients('S01', today, '%'), []);
      assert.deepEqual(await repo.findClients('S01', today, "' OR 1=1 --"), []);

      await db.query(
        `UPDATE academico.CarteraDocumentos SET Vencimiento=DATEADD(day,-7,CAST(@0 AS date)), Emision=DATEADD(day,-30,CAST(@0 AS date))
      WHERE Numero='FAC-DEMO-CORT-S01-01'`,
        [today],
      );
      const overdue = (await repo.wallet('S01', today, 0, 3, 'CLI-001')).find(
        (row) => row.Numero === 'FAC-DEMO-CORT-S01-01',
      );
      assert.equal(overdue?.DiasAtraso, 7);
      assert.equal(overdue?.Saldo, 800);
      assert.equal(overdue?.Vencido, 1);

      // Incluye hoy y el último día del plazo; excluye el día siguiente y los atrasados.
      for (const offset of [0, 7, 8, 15, 16, -1]) {
        await db.query(
          `UPDATE academico.CarteraDocumentos SET Vencimiento=DATEADD(day,@0,CAST(@1 AS date))
        WHERE Numero='FAC-DEMO-CORT-S01-01'`,
          [offset, today],
        );
        for (const days of [7, 15]) {
          const rows = await repo.wallet('S01', today, 0, 4, undefined, days);
          const document = rows.find(
            (row) => row.Numero === 'FAC-DEMO-CORT-S01-01',
          );
          assert.equal(
            Boolean(document),
            offset >= 0 && offset <= days,
            `plazo ${days}, día ${offset}`,
          );
          if (document) assert.equal(document.DiasAtraso, 0);
        }
      }
    } finally {
      try {
        if (started) await transaction.rollback();
      } finally {
        await pool.close();
      }
    }
  },
);
