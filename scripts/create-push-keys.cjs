// Generar una sola vez. El archivo privado queda fuera de Git y no se imprime.
const fs = require('node:fs'),
  path = require('node:path'),
  { createECDH } = require('node:crypto');
const folder = path.resolve(__dirname, '../.private-push'),
  file = path.join(folder, 'vapid-render.env');
if (fs.existsSync(file)) {
  console.log('Las claves ya existen. Se conservaron sin cambios.');
  process.exit(0);
}
const pair = createECDH('prime256v1');
pair.generateKeys();
fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(
  file,
  'PUSH_ENABLED=true\nVAPID_PUBLIC_KEY=' +
    pair.getPublicKey().toString('base64url') +
    '\nVAPID_PRIVATE_KEY=' +
    pair.getPrivateKey().toString('base64url') +
    '\nVAPID_SUBJECT=https://frontend-chatbot-alpha-six.vercel.app/privacidad\nFRONTEND_URL=https://frontend-chatbot-alpha-six.vercel.app\n',
  { flag: 'wx', mode: 0o600 },
);
console.log(
  'Claves creadas en .private-push/vapid-render.env. Copiar únicamente a Render Environment. No publicar el archivo ni pegarlo en el chat.',
);
