const {test}=require('node:test'),assert=require('node:assert/strict'),{createECDH,randomBytes}=require('node:crypto');
test('Web Push real genera cifrado y firma VAPID sin enviar tráfico',async()=>{
 const provider=await import('web-push');const recipient=createECDH('prime256v1');recipient.generateKeys();const sender=provider.generateVAPIDKeys();
 const payload=JSON.stringify({notification:{title:'Venta registrada · Istmania',body:'Venta de prueba'}});
 const request=provider.generateRequestDetails({endpoint:'https://fcm.googleapis.com/fcm/send/ci-local',keys:{p256dh:recipient.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}},payload,{TTL:120,vapidDetails:{subject:'https://frontend-chatbot-alpha-six.vercel.app/privacidad',...sender}});
 const headers=Object.fromEntries(Object.entries(request.headers).map(([k,v])=>[k.toLowerCase(),v]));assert.equal(headers['content-encoding'],'aes128gcm');assert.match(headers.authorization,/^vapid /);assert.ok(Buffer.isBuffer(request.body));assert.ok(!request.body.includes(Buffer.from('Venta de prueba')));assert.ok(!JSON.stringify(request).includes(sender.privateKey));
});
