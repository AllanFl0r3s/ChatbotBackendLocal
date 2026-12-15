const {test}=require('node:test');
const assert=require('node:assert/strict');
require('reflect-metadata');
const {DataSource}=require('typeorm');
const {CommercialRepository}=require('../dist/commercial/commercial.repository');
test('32 consultas comerciales con SQL real, saldos, aprobación, agenda y lector sin escritura',
  {skip:!process.env.CI_SQL_PASSWORD,timeout:60000},async()=>{
  const port=Number(process.env.CI_SQL_PORT||14330);
  assert.ok([14330,14339].includes(port));
  assert.ok(!process.env.CI_SQL_HOST||process.env.CI_SQL_HOST==='127.0.0.1');
  const db=new DataSource({type:'mssql',host:'127.0.0.1',port,username:process.env.CI_SQL_USER||'chatbot_week7_ci',
    password:process.env.CI_SQL_PASSWORD,database:'DW_ISTMA_WEEK7_CI',options:{encrypt:false,trustServerCertificate:true},synchronize:false});
  await db.initialize();
  try {
    const marker=await db.query("SELECT CONVERT(nvarchar(80),value) AS value FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'");
    assert.equal(marker[0]?.value,'Frontend-Chatbot semana-7');
    await db.query("IF USER_ID(N'ci_commercial_reader') IS NULL CREATE USER ci_commercial_reader WITHOUT LOGIN;");
    for(const object of ['academico.Clientes','academico.ClienteRuta','academico.Rutas','academico.CarteraDocumentos','academico.AgendaVisitas',
      'academico.ResultadosVisita','academico.ReglasDescuento','academico.Cotizaciones','academico.CotizacionDetalle','academico.Cobros',
      'academico.CobroAplicaciones','academico.Vendedores','academico.ChatProductos','dbo.VWchatbot_HISTORIAL_COMPRAS'])
      await db.query(`GRANT SELECT ON OBJECT::${object} TO ci_commercial_reader;`);
    await db.query('DENY INSERT, UPDATE, DELETE ON SCHEMA::academico TO ci_commercial_reader;');
    const reader={query:(text,params)=>db.query("EXECUTE AS USER=N'ci_commercial_reader'; BEGIN TRY; "+text+"; REVERT; END TRY BEGIN CATCH REVERT; THROW; END CATCH;",params)};
    const repo=new CommercialRepository(reader);
    const today='2026-12-14';
    const clients=await repo.clients('S01','',today,0);
    assert.equal(clients.length,5);
    assert.equal((await repo.clients('S01','CLI-006',today,0)).length,0);
    const seededClient=(await db.query("SELECT c.Codigo FROM academico.CarteraDocumentos d JOIN academico.Clientes c ON c.Id=d.ClienteId WHERE d.Numero=N'F12-S01-01'"))[0].Codigo;
    const run=(module,action,extra={})=>repo.results({active:true,module,route:'S01',action,page:0,
      client:{code:seededClient},from:today,to:'2026-12-29',days:30,
      document:module==='wallet'?'F12-S01-01':module==='quotes'?'CT12-S01-01':'RC12-S01-01',...extra},today);
    for(const [module,max] of [['wallet',8],['visits',8],['quotes',11],['collections',5]])
      for(let action=1;action<=max;action++) {
        try {await run(module,action);} catch(error) {console.error({module,action});throw error;}
      }
    const debt=await run('wallet',5);
    assert.equal(Number(debt[0].Saldo),400);assert.equal(debt[0]['Días de atraso'],2);
    assert.ok((await run('wallet',3)).some(r=>r.Factura==='F12-S01-02'));
    assert.ok((await run('wallet',6)).every(r=>Number(r.Vencido)>0));
    const q=await run('quotes',9);
    assert.equal(Number(q[0]['Total sin descuento']),600);
    assert.equal(Number(q[0]['Ahorro solicitado']),30);
    assert.equal(Number(q[0]['Total proyectado']),570);
    assert.equal(q[0]['Total aprobado'],null);
    const approved=await run('quotes',10,{document:'CT12-S01-02'});
    assert.equal(Number(approved[0]['Total aprobado']),582);
    assert.ok((await run('quotes',11)).every(r=>r.Compatibilidad==='No acumulable con promociones'));
    const visit=await run('visits',8,{to:today});
    assert.equal(visit[0].Programadas,1);assert.equal(visit[0].Visitadas,1);assert.equal(visit[0].Pendientes,0);
    assert.equal((await run('visits',5,{to:today})).length,1);
    const pending=await run('visits',3,{route:'S02',to:today});assert.equal(pending.length,1);
    const receipt=await run('collections',3), applications=await run('collections',4);
    assert.equal(Number(receipt[0].Monto),150);assert.equal(applications.length,2);
    assert.equal(applications.reduce((sum,r)=>sum+Number(r['Monto aplicado']),0),150);
    for(const [module,document] of [['wallet','F12-S02-01'],['quotes','CT12-S02-01'],['collections','RC12-S02-01']])
      assert.equal((await run(module,module==='wallet'?5:3,{document})).length,0);
    const canWrite=await reader.query("SELECT HAS_PERMS_BY_NAME(N'academico.Cobros',N'OBJECT',N'UPDATE') AS allowed",[]);
    assert.equal(canWrite[0].allowed,0);
    await assert.rejects(reader.query("UPDATE academico.Cobros SET Monto=Monto WHERE Numero=N'RC12-S01-01'",[]));
    await assert.rejects(db.query("INSERT academico.ResultadosVisita(RutaId,ClienteId,FechaHora) SELECT TOP(1) RutaId,ClienteId,SYSUTCDATETIME() FROM academico.AgendaVisitas"),
      error=>Number(error.driverError?.number??error.number)===547);
  } finally {await db.destroy();}
});
