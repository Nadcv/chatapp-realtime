// /api/status e aviso no ecrã de entrada quando o servidor não tem MongoDB
// (as contas apagam-se ao reiniciar), e leitura das chaves do Cloudinary:
// CLOUDINARY_URL funciona, valores de exemplo (<your_api_key>) dão um aviso claro.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const root = path.join(__dirname, '..', '..');
const dirs = [];
// Cada servidor corre numa cópia própria (para não mexer nos ficheiros de dados de outros testes).
function copyApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'status-'));
  for (const f of ['server.js', 'package.json', 'index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  for (const d of ['js', 'css']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  dirs.push(dir);
  return dir;
}
function start(port, extraEnv) {
  const env = { ...process.env, PORT: String(port), MONGO_URI: '', ...extraEnv };
  if (extraEnv.MONGO_URI === undefined && 'MONGO_URI' in extraEnv) delete env.MONGO_URI;
  for (const k of ['CLOUDINARY_URL', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) if (!(k in extraEnv)) delete env[k];
  return spawn(process.execPath, ['server.js'], { cwd: copyApp(), env, stdio: 'ignore' });
}
async function waitUp(base) { for (let i = 0; i < 60; i++) { try { await fetch(base + '/api/status'); return; } catch { await new Promise(r => setTimeout(r, 300)); } } }
async function signWith(base) {
  const ts = String(Date.now()).slice(-7);
  const acc = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zé', username: 'ze' + ts, phone: '+35191' + ts, country: 'PT', email: `ze${ts}@example.com`, password: 'Zq8!vRt2mLp' }) }).then(r => r.json());
  return fetch(base + '/api/upload/sign', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-auth-token': acc.token }, body: '{}' }).then(r => r.json());
}

(async () => {
  const A = 3107, Bp = 3108, C = 3109;
  const s3 = start(C, { MONGO_URI: undefined, MONGODB_URI: ' "mongodb+srv://nadio:<db_password>@cluster0.example.mongodb.net/?retryWrites=true" ' });
  const s1 = start(A, { CLOUDINARY_CLOUD_NAME: 'wphhyogh', CLOUDINARY_API_KEY: 'CLOUDINARY_URL=cloudinary://<your_api_key>:<your_api_secret>@wphhyogh', CLOUDINARY_API_SECRET: '<your_api_secret>' });
  const s2 = start(Bp, { CLOUDINARY_URL: 'cloudinary://123456789:segredoXYZ@democloud' });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  try {
    await waitUp(`http://localhost:${A}`); await waitUp(`http://localhost:${Bp}`);
    const st = await fetch(`http://localhost:${A}/api/status`).then(r => r.json());
    console.log('/api/status diz que os dados não ficam guardados e porquê:', st.persistent === false && st.database === 'ficheiros' && /MONGO_URI/.test(st.reason));
    console.log('/api/status deteta as chaves de exemplo do Cloudinary:', st.uploads === 'chaves de exemplo');
    const sig1 = await signWith(`http://localhost:${A}`);
    console.log('Com chaves de exemplo não tenta enviar e explica o problema:', sig1.configured === false && /texto de exemplo/.test(sig1.error || ''));
    const sig2 = await signWith(`http://localhost:${Bp}`);
    console.log('Só com CLOUDINARY_URL o envio de fotos funciona:', sig2.configured === true && sig2.apiKey === '123456789' && sig2.uploadUrl.includes('/democloud/') && !JSON.stringify(sig2).includes('segredoXYZ'));
    await waitUp(`http://localhost:${C}`);
    const st3 = await fetch(`http://localhost:${C}/api/status`).then(r => r.json());
    console.log('Lê também MONGODB_URI e explica o texto de exemplo <db_password> (sem mostrar o endereço):', st3.persistent === false && st3.databaseVariable === 'MONGODB_URI' && st3.reason.includes('<password>') && !JSON.stringify(st3).includes('cluster0'));
    const page = await browser.newPage();
    await page.goto(`http://localhost:${A}`);
    await page.waitForSelector('#serverStatusNote', { state: 'visible', timeout: 8000 }).catch(() => {});
    const note = await page.textContent('#serverStatusNote');
    console.log('O ecrã de entrada avisa que as contas se apagam ao reiniciar:', note.includes('sem base de dados') && note.includes('MONGO_URI'));
  } finally {
    await browser.close(); s1.kill(); s2.kill(); s3.kill();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
