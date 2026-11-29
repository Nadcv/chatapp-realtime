// Histórias no topo do feed, Reels, áudios traduzidos PT⇄ES e legendas
// traduzidas nas chamadas. Servidor próprio + Gemini falso (3029) + tradutor
// falso (3033). O reconhecimento de fala é simulado no browser.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3103, TR = 3033;
const B = `http://localhost:${PORT}`;
const waitHttp = async (u) => { for (let i = 0; i < 60; i++) { try { await fetch(u); return; } catch { await new Promise(r => setTimeout(r, 300)); } } };

(async () => {
  const root = path.join(__dirname, '..', '..');
  const gem = spawn(process.execPath, [path.join(root, 'tests', 'mocks', 'mock_gemini_server.js')], { stdio: 'ignore' });
  // Tradutor falso no formato do translate_a/single.
  const tr = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const q = u.searchParams.get('q') || '', tl = u.searchParams.get('tl');
    const dict = { 'Hola, ¿qué tal?|pt': 'Olá, tudo bem?' };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify([[[dict[q + '|' + tl] || q, q]], null, 'es']));
  }).listen(TR);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  for (const f of ['server.js', 'package.json', 'index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  for (const d of ['js', 'css']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  const env = { ...process.env, PORT: String(PORT), MONGO_URI: '', GEMINI_API_KEY: 'mock', GEMINI_API_BASE: 'http://localhost:3029', TRANSLATE_API_BASE: `http://localhost:${TR}` };
  delete env.RESEND_API_KEY; delete env.EMAIL_USER;
  const srv = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: 'ignore' });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    await waitHttp('http://localhost:3029/last'); await waitHttp(B + '/');
    const ts = String(Date.now()).slice(-7);
    const mk = (n, i) => fetch(B + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, username: n.toLowerCase() + ts, phone: `+3519${i}${ts}`, country: 'PT', email: `${n.toLowerCase()}${ts}@example.com`, password: 'Zq8!vRt2mLp' }) }).then(r => r.json());
    const nad = await mk('Nadiel', 1), ana = await mk('Ana', 2);
    const open = async (acc, uiLang) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['camera', 'microphone'] });
      await ctx.addInitScript((lang) => {
        localStorage.setItem('uiLang', lang);
        window.__spoken = [];
        Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { cancel() {}, speak(u) { window.__spoken.push({ text: u.text, lang: u.lang }); } } });
        Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, writable: true, value: function (t) { this.text = t; } });
        // Reconhecimento de fala simulado: o teste "fala" com window.__say(texto, final).
        const FakeRec = function () { window.__rec = this; this.start = () => { window.__recStarted = this.lang; }; this.stop = () => {}; };
        Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: FakeRec });
        Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, writable: true, value: FakeRec });
        window.__say = (text, isFinal) => { const r = [{ transcript: text }]; r.isFinal = isFinal; window.__rec.onresult({ results: [r] }); };
      }, uiLang);
      const p = await ctx.newPage();
      p.on('pageerror', e => console.log('PAGE EXCEPTION:', e.message));
      p.on('dialog', d => d.type() === 'prompt' ? d.accept(uiLang) : d.accept());
      await p.goto(B);
      await p.evaluate(([t, u]) => { localStorage.setItem('authToken', t); localStorage.setItem('authUser', JSON.stringify(u)); localStorage.setItem('tourDone:' + u.phone, '1'); }, [acc.token, acc.user]);
      await p.reload(); await p.waitForSelector('#mainApp', { state: 'visible', timeout: 8000 });
      return p;
    };
    const pn = await open(nad, 'pt'), pa = await open(ana, 'es');
    await pn.evaluate((ph) => startChatWithFoundUser(ph), ana.user.phone);
    await pn.waitForTimeout(1200);
    await pn.evaluate(() => openChat(APP.chats.find(c => c.name === 'Ana').id));
    await pn.fill('#messageInput', 'Olá Ana!'); await pn.press('#messageInput', 'Enter');
    await pn.waitForTimeout(800);

    // ---------- Histórias ----------
    await pa.evaluate(() => socket.emit('post_status', { text: '¡Hola desde Madrid!' }));
    await pn.waitForTimeout(800);
    await pn.evaluate(() => openFeedScreen());
    await pn.waitForFunction(() => document.querySelectorAll('#feedStories .story').length >= 2, { timeout: 5000 }).catch(() => {});
    const stories = await pn.$$eval('#feedStories .story', els => els.map(e => ({ name: e.textContent.trim(), active: !!e.querySelector('.story-ring.active') })));
    console.log('Histórias no topo do feed: "A minha história" e a da Ana com anel colorido:', stories[0]?.name.includes('A minha história') && stories.some(s => s.name.includes('Ana') && s.active));
    await pn.click('#feedStories .story:nth-child(2)');
    await pn.waitForTimeout(400);
    console.log('Tocar numa história abre o visualizador com o texto:', (await pn.textContent('#statusViewerText').catch(() => '')).includes('¡Hola desde Madrid!'));
    await pn.evaluate(() => { document.querySelectorAll('.modal-overlay.active').forEach(m => m.classList.remove('active')); if (typeof closeStatusViewer === 'function') closeStatusViewer(); });

    // ---------- Reels ----------
    const post = (t, b) => fetch(B + '/api/feed', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-auth-token': t }, body: JSON.stringify(b) }).then(r => r.json());
    await post(ana.token, { text: 'Vídeo 1', mediaUrl: 'https://res.cloudinary.com/demo/video/upload/a.mp4', mediaType: 'video' });
    await post(ana.token, { text: 'Só texto' });
    await post(ana.token, { text: 'Vídeo 2', mediaUrl: 'https://res.cloudinary.com/demo/video/upload/b.mp4', mediaType: 'video' });
    await pn.click('.feed-reels-btn');
    await pn.waitForSelector('#reelsList .reel', { timeout: 5000 }).catch(() => {});
    const reels = await pn.$$eval('#reelsList .reel', els => els.map(e => e.querySelector('.reel-info').textContent));
    console.log('Reels mostra só os vídeos, em ecrã inteiro, o mais recente primeiro:', reels.length === 2 && reels[0].includes('Vídeo 2') && await pn.isVisible('#reelsScreen'));
    const snap = await pn.$eval('#reelsList', el => getComputedStyle(el).scrollSnapType);
    console.log('Desliza de vídeo em vídeo (scroll-snap vertical):', snap.includes('y') && snap.includes('mandatory'));
    await pn.click('#reelsList .reel:first-child .reel-like');
    await pn.waitForFunction(() => document.querySelector('#reelsList .reel .reel-like')?.classList.contains('reacted'), { timeout: 5000 }).catch(() => {});
    console.log('Gostar de um reel marca o gosto e conta 1:', (await pn.textContent('#reelsList .reel:first-child .reel-like span')) === '1');
    await pn.click('#reelsSoundBtn');
    console.log('Botão de som liga/desliga o som:', (await pn.textContent('#reelsSoundBtn')) === '🔇');
    await pn.click('.reels-close');
    console.log('Fechar volta ao feed:', !(await pn.isVisible('#reelsScreen')));
    await pn.evaluate(() => closeFeedScreen());

    // ---------- Áudio traduzido ----------
    await pa.waitForFunction(() => APP.chats.some(c => c.name === 'Nadiel'), { timeout: 8000 }).catch(() => {});
    await pa.evaluate(() => {
      const chat = APP.chats.find(c => c.name === 'Nadiel'); openChat(chat.id);
      APP.messages[chat.id] = APP.messages[chat.id] || [];
      APP.messages[chat.id].push({ id: 'voz_pt_1', sender: 'Nadiel', text: '', time: '10:00', type: 'received', fileData: 'data:audio/webm;base64,GkXfo0AgQoaBAUL3gQFC8oEEQvOBCEKCQAR3ZWJtQoeBAkKFgQIYU4BnQI0VSalmQCgq17FAAw9CQE2AQAZ3aGFtbXlXQUAGd2hhbW15', fileType: 'audio/webm' });
      renderMessages();
    });
    await pa.waitForSelector('.translate-audio-btn');
    await pa.click('.translate-audio-btn');
    await pa.waitForSelector('.msg-audio-translation', { timeout: 8000 }).catch(() => {});
    const trText = await pa.textContent('.msg-audio-translation').catch(() => '');
    console.log('A Ana (interface em espanhol) recebe o áudio português traduzido para espanhol:', trText.includes('Hola, llego en diez minutos.') && trText.includes('PT → ES'));
    console.log('Mostra também o que foi dito no original:', (await pa.textContent('.msg-transcript').catch(() => '')).includes('Olá, chego daqui a dez minutos.'));
    await pa.click('.msg-audio-translation button');
    const spoken = await pa.evaluate(() => window.__spoken.pop());
    console.log('"🔊 Ouvir" lê a tradução com voz espanhola:', spoken?.text === 'Hola, llego en diez minutos.' && spoken?.lang === 'es-ES');

    // ---------- Legendas na chamada ----------
    await pn.evaluate(() => openChat(APP.chats.find(c => c.name === 'Ana').id));
    await pn.evaluate(() => startCall('video'));
    await pa.waitForSelector('#modalIncomingCall.active', { timeout: 10000 }).catch(() => {});
    await pa.evaluate(() => acceptIncomingCall());
    await pn.waitForTimeout(2500);
    await pn.click('#captionBtn'); // Nadiel liga as legendas (fala português) e pede as da Ana
    console.log('Ao ligar as legendas, o reconhecimento usa a língua escolhida (português):', (await pn.evaluate(() => window.__recStarted)) === 'pt-PT');
    await pa.waitForSelector('#captionRequestBar', { timeout: 5000 }).catch(() => {});
    console.log('A Ana vê o pedido de legendas (o microfone não liga sem ela aceitar):', await pa.isVisible('#captionRequestBar') && !(await pa.evaluate(() => window.__recStarted)));
    await pa.click('#captionRequestBar .caption-accept');
    console.log('Ao aceitar, o telemóvel da Ana reconhece em espanhol:', (await pa.evaluate(() => window.__recStarted)) === 'es-ES');
    await pa.evaluate(() => window.__say('Hola, ¿qué', false));
    await pn.waitForFunction(() => document.getElementById('captionOverlay').textContent.includes('Hola, ¿qué'), { timeout: 5000 }).catch(() => {});
    console.log('O Nadiel vê o texto enquanto a Ana fala:', (await pn.textContent('#captionOverlay')).includes('Ana: Hola, ¿qué'));
    await pa.evaluate(() => window.__say('Hola, ¿qué tal?', true));
    await pn.waitForFunction(() => document.getElementById('captionOverlay').textContent.includes('Olá, tudo bem?'), { timeout: 5000 }).catch(() => {});
    console.log('A frase final chega traduzida para português:', (await pn.textContent('#captionOverlay')) === 'Ana: Olá, tudo bem?');
    await pn.evaluate(() => window.__say('Estou bem, obrigado', true));
    await pa.waitForFunction(() => document.getElementById('captionOverlay').textContent.includes('Estou bem'), { timeout: 5000 }).catch(() => {});
    console.log('E a Ana vê as legendas do Nadiel (traduzidas para espanhol, aqui o tradutor falso devolve o original):', (await pa.textContent('#captionOverlay')).includes('Nadiel: Estou bem, obrigado'));
    await pn.evaluate(() => endCall());
    await pn.waitForTimeout(500);
    console.log('Terminar a chamada desliga as legendas:', (await pn.evaluate(() => window.__captionsState.active)) === false);
  } finally {
    await browser.close(); srv.kill(); gem.kill(); tr.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
