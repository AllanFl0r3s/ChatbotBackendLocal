// Prueba exclusivamente en el fixture CI local; las ventas de prueba se revierten.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const sql = require('mssql');
const { MetricsService } = require('../dist/metrics/metrics.service');

test('SQL: top 10, desempates, totales completos y exclusión de otra ruta y mes', {
  skip: !process.env.CI_SQL_PASSWORD, timeout: 60000,
}, async () => {
  const port = Number(process.env.CI_SQL_PORT || 14330);
  assert.ok([14330, 14339].includes(port));
  assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1');
  const db = await new sql.ConnectionPool({ server: '127.0.0.1', port, database: 'DW_ISTMA_WEEK7_CI',
    user: process.env.CI_SQL_USER || 'chatbot_week7_ci', password: process.env.CI_SQL_PASSWORD,
    options: { encrypt: false, trustServerCertificate: true } }).connect();
  let transaction;
  try {
    const marker = await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'");
    assert.equal(marker.recordset[0]?.Owner, 'Frontend-Chatbot semana-7');
    const migration = readFileSync('database/academic/018_metricas_productos.sql', 'utf8');
    await db.request().batch(migration); await db.request().batch(migration);
    transaction = new sql.Transaction(db); await transaction.begin();
    const service = new MetricsService({ resolveReport: async () => 'S01' }, { query: async (statement, args) => {
      const request = new sql.Request(transaction);
      args.forEach((value, index) => request.input(String(index), value));
      return (await request.query(statement)).recordset;
    } });
    const initial = await service.products(2, { month: '2026-11' });
    const prefix = 'TOP-' + randomUUID().slice(0, 8) + '-';
    const samples = Array.from({ length: 12 }, (_, index) => ({
      code: prefix + String(index).padStart(2, '0'), quantity: index < 3 ? 20000 : 20000 - index,
      price: index === 2 ? 2 : 1,
    }));
    for (const item of samples) await new sql.Request(transaction)
      .input('sku', item.code).input('quantity', item.quantity).input('price', item.price).query(`
      INSERT academico.Productos(CategoriaId,SKU,Nombre,PrecioBase,Activo)
      SELECT TOP(1) Id,@sku,@sku,1,1 FROM academico.Categorias;
      DECLARE @id int=CONVERT(int,SCOPE_IDENTITY());
      INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
      SELECT @id,v.Id,c.Id,'20261115',@quantity,@price,0,0,0
      FROM academico.Vendedores v CROSS JOIN academico.Clientes c WHERE v.Codigo='S01' AND c.Codigo='CLI-001';
      -- Ni otra ruta, ni otro mes, ni una bonificación gratuita deben alterar el top.
      INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
      SELECT @id,v.Id,c.Id,'20261115',900000,1,0,0,0
      FROM academico.Vendedores v CROSS JOIN academico.Clientes c WHERE v.Codigo='S02' AND c.Codigo='CLI-006';
      INSERT academico.Ventas(ProductoId,VendedorId,ClienteId,Fecha,Cantidad,PrecioUnitario,Impuesto,DescuentoNormal,DescuentoEspecial)
      SELECT @id,v.Id,c.Id,x.Fecha,900000,x.Precio,0,0,0 FROM academico.Vendedores v CROSS JOIN academico.Clientes c
      CROSS JOIN (VALUES(CONVERT(date,'20261015',112),1),(CONVERT(date,'20261116',112),0)) x(Fecha,Precio)
      WHERE v.Codigo='S01' AND c.Codigo='CLI-001';`);
    const result = await service.products(2, { month: '2026-11' });
    const sorted = [...samples].sort((a, b) => b.quantity - a.quantity || b.quantity * b.price - a.quantity * a.price || a.code.localeCompare(b.code));
    assert.equal(result.rows.length, 10);
    assert.deepEqual(result.rows.map(row => row.code), sorted.slice(0, 10).map(row => row.code));
    assert.equal(result.rows[0].lastSale, '2026-11-15');
    assert.equal(result.totals.products, initial.totals.products + 12);
    assert.equal(result.totals.quantity, initial.totals.quantity + samples.reduce((sum, item) => sum + item.quantity, 0));
    assert.equal(result.totals.amount, initial.totals.amount + samples.reduce((sum, item) => sum + item.quantity * item.price, 0));
    assert.equal(result.totals.records, initial.totals.records + 12);
    await transaction.rollback(); transaction = null;
  } finally { if (transaction) await transaction.rollback(); await db.close(); }
});
