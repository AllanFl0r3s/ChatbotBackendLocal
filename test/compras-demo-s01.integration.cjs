// Comprueba la carga y repetición exclusivamente en el fixture SQL local marcado.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const sql = require('mssql');
const { MetricsService } = require('../dist/metrics/metrics.service');

test('cinco pulperías con rankings distintos; repetir no duplica ventas', {
  skip: !process.env.CI_SQL_PASSWORD,
}, async()=>{
  assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST==='127.0.0.1');
  const port=Number(process.env.CI_SQL_PORT||14330);
  assert.equal(port,14330,'La muestra solo se prueba en SQLEXPRESS local');
  const db=await new sql.ConnectionPool({server:'127.0.0.1',port,database:'DW_ISTMA_WEEK7_CI',
    user:process.env.CI_SQL_USER||'chatbot_week7_ci',password:process.env.CI_SQL_PASSWORD,
    options:{encrypt:false,trustServerCertificate:true}}).connect();
  try {
    const marker=await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'");
    assert.equal(marker.recordset[0]?.Owner,'Frontend-Chatbot semana-7');
    const migration=readFileSync('database/academic/016_compras_demo_S01.sql','utf8');
    await db.request().query(migration);
    const count=async()=>(await db.request().query('SELECT COUNT(*) AS Total FROM academico.Ventas')).recordset[0].Total;
    const first=await count();
    await db.request().query(migration);
    assert.equal(await count(),first,'La segunda ejecución conserva el número de ventas');
    const service=new MetricsService({resolve:async()=> 'S01'}, {query:async(statement,args)=>{
      const request=db.request();args.forEach((value,i)=>request.input(String(i),value));
      return (await request.query(statement)).recordset;
    }});
    const result=await service.ranking(1,{month:'2026-11',sort:'amount'});
    assert.equal(result.rows.length,5);
    const expected={'CLI-001':[3036,132],'CLI-002':[3841,224],'CLI-003':[6049,44],'CLI-004':[5471.7,336],'CLI-005':[1690.5,78]};
    for(const client of result.rows) {
      assert.deepEqual([client.amount,client.quantity],expected[client.code]);
      assert.equal(client.records,2);
    }
    assert.equal(result.totals.amount,20088.2);
    assert.equal(result.totals.quantity,814);
    assert.equal(result.rows[0].code,'CLI-003');
    const quantities=await service.ranking(1,{month:'2026-11',sort:'quantity'});
    assert.equal(quantities.rows[0].code,'CLI-004');
    assert.deepEqual(quantities.totals,result.totals);
  } finally { await db.close(); }
});
