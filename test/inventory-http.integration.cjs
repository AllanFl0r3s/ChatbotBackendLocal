// Pruebas de inventario solo en las dos bases CI locales marcadas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const sql = require('mssql');

test('inventario central atómico: concurrencia, reintentos, agotado, permisos y rollback', {skip: !process.env.CI_SQL_PASSWORD, timeout: 90000}, async () => {
  const port = Number(process.env.CI_SQL_PORT || 14330);
  assert.ok([14330,14339].includes(port)); assert.ok(!process.env.CI_SQL_HOST || process.env.CI_SQL_HOST === '127.0.0.1');
  const config = {server:'127.0.0.1',port,user:process.env.CI_SQL_USER || 'chatbot_week7_ci',password:process.env.CI_SQL_PASSWORD,options:{encrypt:false,trustServerCertificate:true}};
  const db = await new sql.ConnectionPool({...config,database:'DW_ISTMA_WEEK7_CI'}).connect();
  const base = 'http://127.0.0.1:3029', requests = [], tempUser = 'inventory_ci_' + randomUUID().replaceAll('-', '');
  let child, admin, sellerId, originalRoute, original, owned = false, abortAudit = false, madeUser = false;
  const call = async (path, token, method = 'GET', body) => {
    const response = await fetch(base + path, {method,headers:{'Content-Type':'application/json',...(token ? {Authorization:`Bearer ${token}`} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),signal:AbortSignal.timeout(20000)});
    return {status:response.status,data:response.status === 204 ? null : await response.json()};
  };
  const stock = async () => (await db.request().input('id',sql.Int,original.Id).query('SELECT Cantidad FROM academico.Existencias WHERE Id=@id')).recordset[0].Cantidad;
  try {
    assert.equal((await db.request().query("SELECT CONVERT(nvarchar(80),value) AS Owner FROM sys.extended_properties WHERE class=0 AND name='Week7CIOwner'")).recordset[0]?.Owner,'Frontend-Chatbot semana-7'); owned = true;
    await db.request().batch(readFileSync('database/academic/024_ventas_inventario.sql','utf8'));
    original = (await db.request().query(`SELECT e.* FROM academico.Existencias e
      JOIN dbo.VWchatbot_VENTA_PRODUCTOS p ON p.ProductId=e.ProductoId
      JOIN academico.Bodegas b ON b.Id=e.BodegaId WHERE p.ProductCode='PT990000006' AND b.Codigo='DEMO-CENTRAL'`)).recordset[0];
    assert.ok(original);
    await db.request().input('id',sql.Int,original.Id).query('UPDATE academico.Existencias SET Cantidad=5,Minimo=10 WHERE Id=@id');
    const env = {...process.env,NODE_ENV:'test',PORT:'3029',JWT_SECRET:'ci-only-jwt-secret-never-use-in-production-2026',JWT_EXPIRATION:'3600',OPENAI_ENABLED:'false',OPENAI_API_KEY:'not-used',VISITS_DATA_SOURCE:'academic',VISITS_ROUTE_ACCESS:'{}',SWAGGER_ENABLED:'false'};
    for (const prefix of ['DB','PROD_DB']) Object.assign(env,{[`${prefix}_HOST`]:'127.0.0.1',[`${prefix}_PORT`]:String(port),[`${prefix}_USER`]:config.user,[`${prefix}_PASSWORD`]:config.password,
      [`${prefix}_NAME`]:prefix === 'DB' ? 'CHATBOT_WEEK7_CI' : 'DW_ISTMA_WEEK7_CI',[`${prefix}_ENCRYPT`]:'false',[`${prefix}_TRUST_SERVER_CERTIFICATE`]:'true'});
    child=spawn(process.execPath,['-e',"require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-11-27';require('./dist/main');"],{env,stdio:['ignore','ignore','pipe'],windowsHide:true});
    let ready=false;
    for(let i=0;i<40;i++){if(child.exitCode!==null)throw Error('El backend de prueba no inició');try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{} await new Promise(resolve=>setTimeout(resolve,500));}
    assert.ok(ready);
    const login=async identifier=>{const result=await call('/auth/login',null,'POST',{identifier,password:'SoloPruebaCI-2026!'});assert.equal(result.status,201);return result.data;};
    admin=(await login('ci.admin')).accessToken;
    const seller=await login('ci.vendedor'); sellerId=seller.user.id;
    originalRoute=(await call('/users/'+sellerId,admin)).data.rutaCodigo;
    await call('/users/'+sellerId,admin,'PATCH',{rutaCodigo:'S01'});
    const token=seller.accessToken;
    const options=await call('/sales/options',token); assert.equal(options.status,200); assert.equal(options.data.warehouse.code,'DEMO-CENTRAL');
    assert.equal(options.data.products.find(p=>p.code==='PT990000006').available,5);
    const draft={clientCode:'CLI-001',productCode:'PT990000006',quantity:3,unitPrice:'27.99'};
    const send=async (changes={})=>{const requestId=randomUUID();requests.push(requestId);return call('/sales',token,'POST',{...draft,...changes,requestId});};
    assert.equal((await call('/sales',token,'POST',{...draft,warehouse:'DEMO-RUTA',requestId:randomUUID()})).status,400);
    const pair=[randomUUID(),randomUUID()];requests.push(...pair);
    const results=await Promise.all(pair.map(requestId=>call('/sales',token,'POST',{...draft,requestId})));
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409]); assert.equal(await stock(),2);
    const winner=results.findIndex(r=>r.status===201), sale=results[winner].data;
    assert.equal(results[1-winner].data.code,'INSUFFICIENT_STOCK');
    assert.equal(sale.stockBefore,5); assert.equal(sale.stockRemaining,2); assert.equal(sale.stockMinimum,10);
    assert.equal(sale.stockWarehouse,'DEMO-CENTRAL');
    assert.equal((await send({quantity:2})).status,201); assert.equal(await stock(),0);
    const retry=await call('/sales',token,'POST',{...draft,requestId:pair[winner]});
    assert.equal(retry.status,201); assert.equal(retry.data.id,sale.id); assert.equal(await stock(),0);
    assert.equal((await send({quantity:1})).data.code,'INSUFFICIENT_STOCK');
    await db.request().batch(readFileSync('database/academic/024_ventas_inventario.sql','utf8')); assert.equal(await stock(),0);
    assert.equal((await db.request().input('id',sql.Int,original.Id).query('SELECT COUNT(*) AS n FROM academico.VentaInventario WHERE ExistenciaId=@id')).recordset[0].n,2);
    // Un fallo después del descuento debe deshacer también existencias y movimiento.
    await db.request().input('id',sql.Int,original.Id).query('UPDATE academico.Existencias SET Cantidad=2 WHERE Id=@id');
    await db.request().batch("CREATE TRIGGER academico.InventoryTestAbortAudit ON academico.AuditoriaComercial AFTER INSERT AS THROW 54600,N'Fallo de auditoría de prueba',1;"); abortAudit=true;
    assert.equal((await send({quantity:1})).status,503); assert.equal(await stock(),2);
    await db.request().query('DROP TRIGGER academico.InventoryTestAbortAudit'); abortAudit=false;
    const displayed=(await db.request().query("SELECT StockTotal FROM dbo.VW_STOCK_S4_PRODUCTO_CENTRO WHERE CodigoS4='PT990000006' AND Centro='DEMO-CENTRAL'")).recordset[0];
    assert.equal(displayed.StockTotal,2);
    // La cuenta SQL de la aplicación puede leer las vistas, sin UPDATE libre.
    assert.match(tempUser,/^[a-z0-9_]+$/);
    await db.request().batch(`CREATE USER [${tempUser}] WITHOUT LOGIN; GRANT SELECT ON OBJECT::dbo.VWchatbot_VENTA_INVENTARIO TO [${tempUser}];`); madeUser=true;
    await db.request().batch(`BEGIN TRY EXECUTE AS USER=N'${tempUser}'; SELECT TOP(1) * FROM dbo.VWchatbot_VENTA_INVENTARIO; REVERT; END TRY BEGIN CATCH REVERT; THROW; END CATCH;`);
    await assert.rejects(db.request().batch(`BEGIN TRY EXECUTE AS USER=N'${tempUser}'; UPDATE academico.Existencias SET Cantidad=Cantidad; REVERT; END TRY BEGIN CATCH REVERT; THROW; END CATCH;`));
    await assert.rejects(db.request().input('id',sql.Int,original.Id).query('UPDATE academico.Existencias SET Cantidad=-1 WHERE Id=@id'));
    await call('/users/'+sellerId,admin,'PATCH',{rutaCodigo:null});
    assert.equal((await call('/sales',token,'POST',{...draft,requestId:randomUUID()})).status,403); assert.equal(await stock(),2);
  } finally {
    if(child&&child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}
    try {
      if(owned){
        if(abortAudit)await db.request().query('DROP TRIGGER academico.InventoryTestAbortAudit');
        for(const requestId of requests)await db.request().input('request',sql.UniqueIdentifier,requestId).query(`SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @id int=(SELECT VentaId FROM academico.VentaRegistro WHERE Solicitud=@request);
          ${require('./helpers/restore-sale-inventory.cjs')}
          DELETE academico.AuditoriaComercial WHERE Registro=CONVERT(nvarchar(64),@id) AND Accion=N'VENTA_REGISTRADA';
          DELETE academico.VentaRegistro WHERE VentaId=@id; DELETE academico.Ventas WHERE Id=@id; COMMIT;`);
        if(original)await db.request().input('id',sql.Int,original.Id).input('quantity',sql.Decimal(18,3),original.Cantidad).input('minimum',sql.Decimal(18,3),original.Minimo).query('UPDATE academico.Existencias SET Cantidad=@quantity,Minimo=@minimum WHERE Id=@id');
        if(madeUser)await db.request().query(`DROP USER [${tempUser}]`);
      }
    } finally {
      await db.close();
      if(sellerId){const auth=await new sql.ConnectionPool({...config,database:'CHATBOT_WEEK7_CI'}).connect();try{await auth.request().input('id',sql.Int,sellerId).input('route',sql.NVarChar(20),originalRoute??null).query('UPDATE dbo.TBL_USUARIOS SET RutaCodigo=@route WHERE Id_Usuario=@id');}finally{await auth.close();}}
    }
  }
});
