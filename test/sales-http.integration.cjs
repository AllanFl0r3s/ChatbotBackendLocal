// Venta -> SQL -> métricas -> PDF. Solo fixtures CI locales; elimina sus propias ventas al terminar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const sql = require('mssql');

test('registrar 220 Energy cambia el top y el PDF sin duplicar la venta', {
  skip: !process.env.CI_SQL_PASSWORD, timeout: 90000,
}, async () => {
  const port = Number(process.env.CI_SQL_PORT || 14330);
  assert.ok([14330,14339].includes(port));
  assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST==='127.0.0.1');
  const config={server:'127.0.0.1',port,user:process.env.CI_SQL_USER||'chatbot_week7_ci',password:process.env.CI_SQL_PASSWORD,
    options:{encrypt:false,trustServerCertificate:true}};
  const db=await new sql.ConnectionPool({...config,database:'DW_ISTMA_WEEK7_CI'}).connect();
  const waterId=randomUUID(),energyId=randomUUID();
  let child,admin,userId;
  const base='http://127.0.0.1:3026';
  const call=async(path,token,method='GET',body)=>{
    const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
    return {status:r.status,data:r.status===204?null:await r.json()};
  };
  try {
    assert.equal((await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'")).recordset[0]?.Owner,'Frontend-Chatbot semana-7');
    for(const file of ['015_metricas_compras.sql','018_metricas_productos.sql','019_registrar_ventas.sql'])
      await db.request().batch(readFileSync('database/academic/'+file,'utf8'));
    await db.request().batch(readFileSync('database/academic/019_registrar_ventas.sql','utf8'));
    const env={...process.env,NODE_ENV:'test',PORT:'3026',JWT_SECRET:'ci-only-jwt-secret-never-use-in-production-2026',JWT_EXPIRATION:'3600',
      OPENAI_ENABLED:'false',OPENAI_API_KEY:'not-used',VISITS_DATA_SOURCE:'academic',VISITS_ROUTE_ACCESS:'{}',SWAGGER_ENABLED:'false'};
    for(const prefix of ['DB','PROD_DB'])Object.assign(env,{[`${prefix}_HOST`]:'127.0.0.1',[`${prefix}_PORT`]:String(port),
      [`${prefix}_USER`]:config.user,[`${prefix}_PASSWORD`]:config.password,[`${prefix}_NAME`]:prefix==='DB'?'CHATBOT_WEEK7_CI':'DW_ISTMA_WEEK7_CI',
      [`${prefix}_ENCRYPT`]:'false',[`${prefix}_TRUST_SERVER_CERTIFICATE`]:'true'});
    // Un reloj de negocio fijo permite verificar el mismo mes sin cambiar el reloj del JWT.
    child=spawn(process.execPath,['-e',"require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-11-30';require('./dist/main');"],
      {env,stdio:['ignore','ignore','pipe'],windowsHide:true});
    let ready=false;
    for(let i=0;i<40;i++){if(child.exitCode!==null)throw Error('El backend de prueba no inició');
      try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}
      await new Promise(resolve=>setTimeout(resolve,500));}
    assert.ok(ready);
    const login=async identifier=>{const r=await call('/auth/login',null,'POST',{identifier,password:'SoloPruebaCI-2026!'});assert.equal(r.status,201);return r.data.accessToken;};
    admin=await login('ci.admin');const user=await login('ci.vendedor');
    userId=(await call('/users',admin)).data.find(account=>account.usuario==='ci.vendedor').id;
    assert.equal((await call('/users/'+userId,admin,'PATCH',{rutaCodigo:'S01'})).status,200);
    assert.equal((await call('/sales/options')).status,401);
    const options=await call('/sales/options',user);assert.equal(options.status,200);assert.equal(options.data.route,'S01');
    assert.ok(options.data.clients.some(c=>c.code==='CLI-001'));
    assert.ok(options.data.clients.every(c=>!['CLI-006','CLI-007','CLI-008','CLI-009','CLI-010'].includes(c.code)));
    assert.ok(options.data.products.some(p=>p.code==='PT990000006'&&Number(p.unitPrice)>0));
    const input={clientCode:'CLI-001',productCode:'PT990000001',quantity:10000,unitPrice:'0.10',requestId:waterId};
    assert.equal((await call('/sales',null,'POST',input)).status,401);
    assert.equal((await call('/sales',user,'POST',{...input,route:'S02'})).status,400);
    assert.equal((await call('/sales',user,'POST',{...input,clientCode:'CLI-006'})).status,403);
    assert.equal((await call('/sales',user,'POST',{...input,quantity:1.5})).status,400);
    assert.equal((await call('/sales',user,'POST',{...input,unitPrice:'0'})).status,400);
    assert.equal((await call('/sales',user,'POST',{...input,productCode:'INVALID'})).status,409);
    const water=await call('/sales',user,'POST',input);assert.equal(water.status,201);assert.equal(water.data.total,'1000.00');
    const before=await call('/metrics/products?month=2026-11',user);assert.equal(before.data.rows[0].code,'PT990000001');
    const quantity=before.data.rows[0].quantity+1;
    assert.ok(quantity<=100000);
    const energy={...input,productCode:'PT990000006',quantity,unitPrice:'27.99',requestId:energyId};
    const results=await Promise.all([call('/sales',user,'POST',energy),call('/sales',user,'POST',energy)]);
    results.forEach(r=>assert.equal(r.status,201));assert.equal(results[0].data.id,results[1].data.id);
    const saved=results[0].data;
    assert.equal(saved.total,`${Math.floor(quantity*2799/100)}.${String(quantity*2799%100).padStart(2,'0')}`);
    assert.equal(saved.route,'S01');assert.equal(saved.date,'2026-11-30');
    assert.equal((await call('/sales',user,'POST',{...energy,quantity:quantity+1})).status,409);
    const after=await call('/metrics/products?month=2026-11',user);
    assert.equal(after.data.rows[0].code,'PT990000006');
    const previous=before.data.rows.find(row=>row.code==='PT990000006')?.quantity||0;
    assert.equal(after.data.rows[0].quantity,previous+quantity);
    assert.equal(after.data.totals.records,before.data.totals.records+1);
    const stored=await db.request().input('request',sql.UniqueIdentifier,energyId).query(`
      SELECT s.Id,CONVERT(varchar(30),s.PrecioUnitario) AS Price,s.Cantidad,a.UsuarioId FROM academico.VentaRegistro a
      JOIN academico.Ventas s ON s.Id=a.VentaId WHERE a.Solicitud=@request`);
    assert.equal(stored.recordset.length,1);assert.equal(stored.recordset[0].Id,saved.id);
    assert.equal(stored.recordset[0].Price,'27.99');assert.equal(stored.recordset[0].UsuarioId,userId);
    const pdf=await fetch(base+'/metrics/sales.pdf?month=2026-11&view=products',{headers:{Authorization:`Bearer ${user}`}});
    assert.equal(pdf.status,200);const buffer=Buffer.from(await pdf.arrayBuffer());assert.equal(buffer.subarray(0,5).toString(),'%PDF-');
    if(process.env.SALES_SAMPLE_DIR){mkdirSync(process.env.SALES_SAMPLE_DIR,{recursive:true});writeFileSync(join(process.env.SALES_SAMPLE_DIR,'venta-energy-top.pdf'),buffer);
      writeFileSync(join(process.env.SALES_SAMPLE_DIR,'venta-energy-top.json'),JSON.stringify({sale:saved,before:before.data,after:after.data},null,2));}
    await call('/users/'+userId,admin,'PATCH',{rutaCodigo:null});
    assert.equal((await call('/sales/options',user)).status,403);assert.equal((await call('/sales',user,'POST',energy)).status,403);
  } finally {
    try{if(admin&&userId)await call('/users/'+userId,admin,'PATCH',{rutaCodigo:'S01'});}
    finally{
      if(child&&child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}
      for(const requestId of [waterId,energyId])await db.request().input('request',sql.UniqueIdentifier,requestId).query(`
        IF OBJECT_ID(N'academico.VentaRegistro',N'U') IS NOT NULL BEGIN
         SET XACT_ABORT ON; BEGIN TRANSACTION;
         DECLARE @id int=(SELECT VentaId FROM academico.VentaRegistro WHERE Solicitud=@request);
         ${require('./helpers/restore-sale-inventory.cjs')}
         DELETE FROM academico.VentaRegistro WHERE VentaId=@id; DELETE FROM academico.Ventas WHERE Id=@id; COMMIT;
        END;`);
      await db.close();
    }
  }
});
