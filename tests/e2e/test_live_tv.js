// Canais de TV (categorias, favoritos, @nome resolvido pelo servidor, canais
// externos, canal acrescentado pelo admin) e diretos dos utilizadores (vídeo
// WebRTC real entre browsers, chat, corações, contadores, só contactos, fim).
// Servidor próprio + YouTube falso (porta 3034).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3105, YT = 3034;
const B = `http://localhost:${PORT}`;

(async () => {
  const yt = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    if (req.url.startsWith('/@CanalTeste/live')) return res.end('<html><link rel="canonical" href="https://www.youtube.com/watch?v=abcdefghijk"><script>var x={"isLiveNow":true}</script></html>');
    if (req.url.startsWith('/@Desligado/live')) return res.end('<html><link rel="canonical" href="https://www.youtube.com/@Desligado"></html>'); // não está em direto
    if (req.url.startsWith('/@Bloqueado/live')) return res.end('<html>Sign in to confirm you are not a bot<script>{"externalId":"UCbbbbbbbbbbbbbbbbbbbbbb"}</script></html>'); // YouTube bloqueia o servidor
    res.statusCode = 404; res.end('not found');
  }).listen(YT);
  const root = path.join(__dirname, '..', '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'livetv-'));
  for (const f of ['server.js', 'package.json', 'index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  for (const d of ['js', 'css']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  const env = { ...process.env, PORT: String(PORT), MONGO_URI: '', YOUTUBE_BASE: `http://localhost:${YT}` };
  delete env.RESEND_API_KEY; delete env.EMAIL_USER; delete env.ADMIN_PHONE;
  const srv = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: 'ignore' });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
    const ts = String(Date.now()).slice(-7);
    const mk = (n, i) => fetch(B + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, username: n.toLowerCase() + ts, phone: `+3519${i}${ts}`, country: 'PT', email: `${n.toLowerCase()}${ts}@example.com`, password: 'Zq8!vRt2mLp' }) }).then(r => r.json());
    const ana = await mk('Ana', 1), rui = await mk('Rui', 2), eva = await mk('Eva', 3); // a Ana é a 1ª conta → administradora
    const open = async (acc) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['camera', 'microphone'] });
      const p = await ctx.newPage();
      p.on('pageerror', e => console.log('PAGE EXCEPTION:', e.message));
      await p.goto(B);
      await p.evaluate(([t, u]) => { localStorage.setItem('authToken', t); localStorage.setItem('authUser', JSON.stringify(u)); localStorage.setItem('tourDone:' + u.phone, '1'); }, [acc.token, acc.user]);
      await p.reload(); await p.waitForSelector('#mainApp', { state: 'visible', timeout: 8000 });
      return p;
    };
    const pa = await open(ana);

    // ---------- TV ----------
    await pa.evaluate(() => openTvScreen());
    await pa.waitForTimeout(400);
    const cats = await pa.$$eval('#tvCats .tv-cat', els => els.map(e => e.textContent));
    console.log('TV tem categorias (Notícias, Portugal, Espanha, Brasil/PALOP, Desporto, Música…):', ['Notícias', 'Portugal', 'Espanha', 'Brasil/PALOP', 'Desporto', 'Música'].every(c => cats.some(x => x.includes(c))));
    await pa.click('#tvCats .tv-cat:has-text("Portugal")');
    const ptTabs = await pa.textContent('#tvTabs');
    console.log('Categoria Portugal mostra os canais da RTP:', ptTabs.includes('RTP1') && ptTabs.includes('RTP3') && !ptTabs.includes('Sky News'));
    await pa.click('#tvTabs button:has-text("RTP1")');
    console.log('Canal com player oficial externo mostra "Abrir o direto" com o link oficial:', (await pa.getAttribute('#tvInfo a.tv-open', 'href')) === 'https://www.rtp.pt/play/direto/rtp1' && (await pa.getAttribute('#tvFrame', 'src')) === 'about:blank');
    await pa.click('#tvCats .tv-cat:has-text("Notícias")');
    await pa.click('#tvTabs button:has-text("Sky News")');
    console.log('Canal do YouTube abre o leitor de diretos do próprio YouTube (sem depender do servidor):', (await pa.getAttribute('#tvFrame', 'src')).includes('youtube.com/embed/live_stream?channel=UCoMdktPbSTixAyNGwb-UYkQ') && !(await pa.isVisible('#tvInfo a.tv-open')));
    console.log('Fica um link "Ver no YouTube" para canais que não abrem dentro da app:', await pa.isVisible('#tvYtLink') && (await pa.getAttribute('#tvYtLink', 'href')).includes('/channel/UCoMdktPbSTixAyNGwb-UYkQ/live'));
    await pa.evaluate(() => window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.youtube.com', data: JSON.stringify({ event: 'onError', info: 150 }) })));
    console.log('Se o YouTube não deixar ver o canal na app, aparece logo "Ver no YouTube":', (await pa.getAttribute('#tvInfo a.tv-open', 'href') || '').includes('/channel/UCoMdktPbSTixAyNGwb-UYkQ/live') && (await pa.getAttribute('#tvFrame', 'src')) === 'about:blank');
    await pa.evaluate(() => window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', data: JSON.stringify({ event: 'onError' }) })));
    await pa.click('#tvFavBtn');
    await pa.click('#tvCats .tv-cat:has-text("Favoritos")');
    console.log('⭐ Favoritos guarda o canal:', (await pa.textContent('#tvTabs')).includes('Sky News') && (await pa.$$('#tvTabs button')).length === 1);
    // Canais acrescentados só com @nome: o servidor procura o direto.
    const addCh = (name, link) => fetch(B + '/api/admin/tv/channels', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-auth-token': ana.token }, body: JSON.stringify({ name, link, cat: 'other', flag: '📺' }) }).then(r => r.json());
    await addCh('Canal Desligado', 'https://www.youtube.com/@Desligado');
    await addCh('Canal Bloqueado', 'https://www.youtube.com/@Bloqueado');
    await pa.evaluate(() => { closeTvScreen(); openTvScreen(); });
    await pa.waitForTimeout(500);
    await pa.click('#tvCats .tv-cat:has-text("Todos")');
    await pa.click('#tvTabs button:has-text("Canal Desligado")');
    await pa.waitForFunction(() => document.getElementById('tvInfo').textContent.includes('não está em direto'), { timeout: 5000 }).catch(() => {});
    console.log('Canal que não está em direto mostra aviso (sem erro):', (await pa.textContent('#tvInfo')).includes('não está em direto agora'));
    await pa.click('#tvTabs button:has-text("Canal Bloqueado")');
    await pa.waitForFunction(() => document.getElementById('tvFrame').src.includes('live_stream'), { timeout: 5000 }).catch(() => {});
    console.log('Se o YouTube bloquear o servidor, usa o leitor de diretos do YouTube com o ID do canal:', (await pa.getAttribute('#tvFrame', 'src')).includes('live_stream?channel=UCbbbbbbbbbbbbbbbbbbbbbb'));
    await pa.fill('#tvSearch', 'lofi'); await pa.click('#tvCats .tv-cat:has-text("Todos")');
    console.log('Pesquisa de canais:', (await pa.$$('#tvTabs button')).length === 1 && (await pa.textContent('#tvTabs')).includes('Lofi Girl'));
    await pa.fill('#tvSearch', '');
    // Admin acrescenta um canal.
    pa.on('dialog', async (d) => {
      const m = d.message();
      if (m.startsWith('Nome do canal')) return d.accept('Canal Teste');
      if (m.startsWith('Link OFICIAL')) return d.accept('https://www.youtube.com/@CanalTeste');
      if (m.startsWith('Categoria')) return d.accept('news');
      if (m.startsWith('Emoji')) return d.accept('🧪');
      if (m.startsWith('Título do direto')) return d.accept('Passeio por Lisboa');
      return d.accept();
    });
    console.log('O botão "➕ Canal" aparece ao administrador:', await pa.isVisible('#tvAdminAdd'));
    await pa.click('#tvAdminAdd');
    await pa.waitForFunction(() => document.getElementById('tvTabs').textContent.includes('Canal Teste'), { timeout: 5000 }).catch(() => {});
    await pa.click('#tvTabs button:has-text("Canal Teste")');
    await pa.waitForFunction(() => document.getElementById('tvFrame').src.includes('/embed/abcdefghijk'), { timeout: 5000 }).catch(() => {});
    console.log('Canal por @nome: o servidor encontra o direto atual e a app mostra-o:', (await pa.getAttribute('#tvFrame', 'src')).includes('youtube.com/embed/abcdefghijk'));
    const list = await fetch(B + '/api/tv/channels').then(r => r.json());
    console.log('O canal acrescentado fica guardado (com o @nome do YouTube):', list.channels.some(c => c.handle === '@CanalTeste' && c.cat === 'news'));
    const notAdmin = await fetch(B + '/api/admin/tv/channels', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-auth-token': rui.token }, body: JSON.stringify({ name: 'x', link: 'https://www.youtube.com/@x' }) });
    console.log('Quem não é administrador não pode acrescentar canais (403):', notAdmin.status === 403);
    await pa.evaluate(() => closeTvScreen());

    // ---------- Diretos ----------
    await pa.evaluate((ph) => startChatWithFoundUser(ph), rui.user.phone);
    await pa.waitForTimeout(1000);
    const pr = await open(rui);
    const pe = await open(eva);
    await pr.evaluate(() => openFeedScreen());
    await pa.evaluate(() => startLive());
    await pa.waitForFunction(() => window.__liveState.role === 'host', { timeout: 10000 }).catch(() => {});
    console.log('A Ana começa um direto com a câmara:', (await pa.evaluate(() => window.__liveState.role)) === 'host' && await pa.isVisible('#liveScreen'));
    await pr.waitForSelector('#feedLives .live-chip', { timeout: 8000 }).catch(() => {});
    console.log('O Rui (contacto) vê o direto no feed e recebe notificação:', (await pr.textContent('#feedLives')).includes('Ana') && (await (await fetch(B + '/api/notifications', { headers: { 'x-auth-token': rui.token } })).json()).notifications.some(n => n.type === 'live'));
    const liveId = await pa.evaluate(() => window.__liveState.live.id);
    const evaTry = await pe.evaluate((id) => new Promise(r => socket.emit('live_join', { liveId: id }, r)), liveId);
    console.log('A Eva (não é contacto) não pode entrar:', !!evaTry.error && evaTry.error.includes('contactos'));
    await pr.click('#feedLives .live-chip');
    await pr.waitForFunction(() => { const v = document.getElementById('liveVideo'); return v.srcObject && v.srcObject.getVideoTracks().length && v.readyState >= 2; }, { timeout: 20000 }).catch(() => {});
    const playing = await pr.evaluate(() => { const v = document.getElementById('liveVideo'); return { tracks: v.srcObject ? v.srcObject.getTracks().map(t => t.kind).sort().join(',') : '', ready: v.readyState, w: v.videoWidth }; });
    console.log('O Rui recebe o vídeo e o áudio do direto (WebRTC):', playing.tracks === 'audio,video' && playing.ready >= 2 && playing.w > 0);
    await pa.waitForFunction(() => document.getElementById('liveViewers').textContent.includes('1'), { timeout: 5000 }).catch(() => {});
    console.log('A Ana vê 1 pessoa a ver:', (await pa.textContent('#liveViewers')) === '👁 1');
    await pr.fill('#liveChatInput', 'Que vista incrível!'); await pr.press('#liveChatInput', 'Enter');
    await pr.click('.live-heart-btn');
    await pa.waitForFunction(() => document.getElementById('liveChat').textContent.includes('Que vista'), { timeout: 5000 }).catch(() => {});
    console.log('Chat e corações chegam a quem transmite:', (await pa.textContent('#liveChat')).includes('Rui Que vista incrível!') && (await pa.$$('#liveHearts .live-heart')).length >= 1);
    pa.removeAllListeners('dialog'); pa.on('dialog', d => d.accept());
    await pa.click('.live-close');
    await pr.waitForFunction(() => document.getElementById('liveStatus').textContent.includes('terminou'), { timeout: 5000 }).catch(() => {});
    console.log('Quando a Ana termina, o Rui é avisado e o direto sai da lista:', (await pr.textContent('#liveStatus')).includes('O direto terminou') && (await pa.evaluate(() => window.__liveState.stream === null)));
  } finally {
    await browser.close(); srv.kill(); yt.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
