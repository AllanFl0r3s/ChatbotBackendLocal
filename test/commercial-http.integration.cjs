const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
const sql=require('mssql');

test('menú de 12 opciones con HTTP, JWT, tres roles y revocación de ruta',
{skip:!process.env.CI_SQL_PASSWORD,timeout:60000},async()=>{
  const port=Number(process.env.CI_SQL_PORT||14330);
  assert.ok([14330,14339].includes(port));assert.ok(!process.env.CI_SQL_HOST||process.env.CI_SQL_HOST==='127.0.0.1');
  const config={server:'127.0.0.1',port,user:process.env.CI_SQL_USER||'chatbot_week7_ci',password:process.env.CI_SQL_PASSWORD,
    options:{encrypt:false,trustServerCertificate:true}};
  const db=await new sql.ConnectionPool({...config,database:'DW_ISTMA_WEEK7_CI'}).connect();
  let child;const tokens=[];
  const base='http://127.0.0.1:3036';
  async function call(path,token,body,method=body?'POST':'GET') {
    return fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  }
  async function chat(token,message) {
    const response=await call('/chat/message',token,{message});assert.equal(response.status,201);
    return (await response.json()).reply;
  }
  try {
    const marker=await db.request().query("SELECT CONVERT(nvarchar(80),value) AS value FROM sys.extended_properties WHERE class=0 AND name=N'Week7CIOwner'");
    assert.equal(marker.recordset[0]?.value,'Frontend-Chatbot semana-7');
    const env={...process.env,NODE_ENV:'test',PORT:'3036',JWT_SECRET:randomUUID()+randomUUID(),JWT_EXPIRATION:'3600',
      OPENAI_ENABLED:'false',OPENAI_API_KEY:'not-used-in-ci',PUSH_ENABLED:'false',NOTIFICATIONS_ENABLED:'false',
      BREVO_API_KEY:'',RECOVERY_FROM_EMAIL:'',VAPID_PUBLIC_KEY:'',VAPID_PRIVATE_KEY:'',MONITOR_KEY:'',
      VISITS_DATA_SOURCE:'academic',VISITS_ROUTE_ACCESS:'{}',SWAGGER_ENABLED:'false'};
    for(const prefix of ['DB','PROD_DB']) Object.assign(env,{
      [`${prefix}_HOST`]:'127.0.0.1',[`${prefix}_PORT`]:String(port),[`${prefix}_USER`]:config.user,[`${prefix}_PASSWORD`]:config.password,
      [`${prefix}_NAME`]:prefix==='DB'?'CHATBOT_WEEK7_CI':'DW_ISTMA_WEEK7_CI',[`${prefix}_ENCRYPT`]:'false',[`${prefix}_TRUST_SERVER_CERTIFICATE`]:'true'});
    child=spawn(process.execPath,['-e',"require('./dist/suggestions/suggestions.core').todayInHonduras=()=> '2026-12-14';require('./dist/main');"],
      {env,stdio:['ignore','ignore','pipe'],windowsHide:true});
    let errors='';child.stderr.on('data',data=>{errors=(errors+data.toString()).slice(-2000);});
    let ready=false;
    for(let i=0;i<75;i++) {
      if(child.exitCode!==null) throw Error('Backend de pruebas detenido: '+errors);
      try {if((await call('/health')).ok){ready=true;break;}}catch{}
      await new Promise(r=>setTimeout(r,250));
    }
    assert.equal(ready,true);
    const login=async identifier=>{
      const response=await call('/auth/login',null,{identifier,password:'SoloPruebaCI-2026!'});assert.equal(response.status,201);
      const data=await response.json();tokens.push(data.accessToken);return data;
    };
    const seller=await login('ci.vendedor'),supervisor=await login('ci.supervisor'),admin=await login('ci.admin');
    assert.equal((await call('/chat/message',null,{message:'11'})).status,401);
    const menu=await chat(seller.accessToken,'menu');
    for(let n=1;n<=12;n++) assert.ok(menu.includes(n+')'));
    for(const user of [seller,supervisor]) {
      await chat(user.accessToken,'menu');
      assert.match(await chat(user.accessToken,'11'),/Cotizaciones/);
      assert.match(await chat(user.accessToken,'detalle de cotización CT12-S01-01'),/Cotizacion: CT12-S01-01/);
      await chat(user.accessToken,'menu');
      assert.match(await chat(user.accessToken,'¿Cuánto cobré hoy?'),/Total cobrado: L 150.00/);
      await chat(user.accessToken,'menu');
      assert.match(await chat(user.accessToken,'detalle de recibo RC12-S02-01'),/No existen registros/);
      await chat(user.accessToken,'menu');
      assert.match(await chat(user.accessToken,'cotizaciones ruta S02'),/No tienes permiso/);
    }
    await chat(admin.accessToken,'menu');
    const all=await chat(admin.accessToken,'¿Cuánto cobró cada vendedor esta semana?');
    assert.match(all,/Ruta ALL/);assert.match(all,/Vendedor: S01/);assert.match(all,/más/);
    assert.match(await chat(admin.accessToken,'más'),/Vendedor: S06/);
    await chat(seller.accessToken,'menu');await chat(seller.accessToken,'7');
    const accounts=await (await call('/users',admin.accessToken)).json();
    const id=accounts.find(u=>u.usuario==='ci.vendedor').id;
    try {
      assert.equal((await call('/users/'+id,admin.accessToken,{rutaCodigo:'S02'},'PATCH')).status,200);
      assert.match(await chat(seller.accessToken,'7'),/No tienes permiso/);
    } finally {assert.equal((await call('/users/'+id,admin.accessToken,{rutaCodigo:'S01'},'PATCH')).status,200);}
  } finally {
    for(const token of tokens) try{await call('/auth/logout',token,undefined,'POST');}catch{}
    if(child && child.exitCode===null){child.kill();await once(child,'exit');}
    await db.close();
  }
});
