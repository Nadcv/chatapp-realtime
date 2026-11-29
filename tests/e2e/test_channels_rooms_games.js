// Canais públicos (criar, seguir, publicar, notificação em tempo real, reagir,
// só o dono publica), salas de áudio (áudio WebRTC real entre browsers, mão
// levantada, dar a palavra, silenciar, só contactos, terminar) e os jogos novos
// na conversa (4 em Linha e Quiz, validados no servidor). Servidor próprio.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3106;
const B = `http://localhost:${PORT}`;

(async () => {
  const root = path.join(__dirname, '..', '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chrooms-'));
  for (const f of ['server.js', 'package.json', 'index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  for (const d of ['js', 'css']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  const env = { ...process.env, PORT: String(PORT), MONGO_URI: '' };
  delete env.RESEND_API_KEY; delete env.EMAIL_USER; delete env.ADMIN_PHONE;
  const srv = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: 'ignore' });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); break; } catch { await new Promise(r => setTimeout(r, 300)); } }
    const ts = String(Date.now()).slice(-7);
    const mk = (n, i) => fetch(B + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n, username: n.toLowerCase() + ts, phone: `+3519${i}${ts}`, country: 'PT', email: `${n.toLowerCase()}${ts}@example.com`, password: 'Zq8!vRt2mLp' }) }).then(r => r.json());
    const ana = await mk('Ana', 1), rui = await mk('Rui', 2), eva = await mk('Eva', 3);
    const open = async (acc) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['microphone', 'camera'] });
      const p = await ctx.newPage();
      p.on('pageerror', e => console.log('PAGE EXCEPTION:', e.message));
      p.dialogAnswers = [];
      p.on('dialog', d => { const a = p.dialogAnswers.shift(); if (process.env.DEBUG_DIALOG) console.log('DIALOG:', d.type(), d.message().slice(0, 80), '->', a); return a === false ? d.dismiss() : (typeof a === 'string' ? d.accept(a) : d.accept()); });
      await p.goto(B);
      await p.evaluate(([t, u]) => { localStorage.setItem('authToken', t); localStorage.setItem('authUser', JSON.stringify(u)); localStorage.setItem('tourDone:' + u.phone, '1'); }, [acc.token, acc.user]);
      await p.reload(); await p.waitForSelector('#mainApp', { state: 'visible', timeout: 8000 });
      return p;
    };
    const pa = await open(ana), pr = await open(rui), pe = await open(eva);
    const notifs = (acc) => fetch(B + '/api/notifications', { headers: { 'x-auth-token': acc.token } }).then(r => r.json()).then(d => d.notifications);

    // ---------- Canais ----------
    await pa.evaluate(() => openChannelsScreen());
    pa.dialogAnswers = ['Notícias da Ana', 'O que se passa no bairro', '📰'];
    await pa.click('#channelCreateBtn');
    await pa.waitForFunction(() => window.__channelsState.current && window.__channelsState.current.mine, { timeout: 5000 }).catch(() => {});
    console.log('A Ana cria um canal e fica a ver o canal com a caixa para publicar:', (await pa.textContent('#channelsTitle')).includes('Notícias da Ana') && await pa.isVisible('#chComposer'));
    await pe.evaluate(() => openChannelsScreen());
    await pe.waitForSelector('#channelsLists .ch-card', { timeout: 5000 }).catch(() => {});
    console.log('A Eva (não é contacto) encontra o canal em "Descobrir":', (await pe.textContent('#channelsLists')).includes('Notícias da Ana'));
    await pe.click('#channelsLists .ch-card:has-text("Notícias da Ana")');
    await pe.waitForSelector('#chFollowBtn', { timeout: 5000 });
    await pe.click('#chFollowBtn');
    await pe.waitForFunction(() => document.getElementById('chFollowBtn').textContent.includes('A seguir'), { timeout: 5000 }).catch(() => {});
    console.log('A Eva segue o canal (1 seguidor) e não tem caixa para publicar:', (await pe.textContent('#chHead')).includes('1 seguidor') && !(await pe.isVisible('#chComposer')));
    await pa.fill('#chText', 'Amanhã há feira na praça! 🎉');
    await pa.click('#chSendBtn');
    await pe.waitForFunction(() => document.getElementById('chPosts').textContent.includes('feira na praça'), { timeout: 5000 }).catch(() => {});
    console.log('A publicação chega à Eva em tempo real:', (await pe.textContent('#chPosts')).includes('Amanhã há feira na praça!'));
    console.log('A Eva recebe uma notificação do canal:', (await notifs(eva)).some(n => n.type === 'channel' && n.text.includes('feira')));
    await pe.click('.ch-post .ch-react:has-text("👍")');
    await pe.waitForFunction(() => document.querySelector('.ch-post .ch-react.mine')?.textContent.includes('1'), { timeout: 5000 }).catch(() => {});
    console.log('A Eva reage com 👍 (contador 1):', (await pe.textContent('.ch-post .ch-react.mine')).trim() === '👍 1');
    const chId = await pa.evaluate(() => window.__channelsState.current.id);
    const evaPost = await fetch(`${B}/api/channels/${chId}/posts`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-auth-token': eva.token }, body: JSON.stringify({ text: 'spam' }) });
    console.log('Só quem criou o canal pode publicar (403 para a Eva):', evaPost.status === 403);
    await pe.click('#chFollowBtn');
    await pe.waitForFunction(() => document.getElementById('chFollowBtn').textContent.includes('Seguir') && !document.getElementById('chFollowBtn').textContent.includes('A seguir'), { timeout: 5000 }).catch(() => {});
    console.log('Deixar de seguir funciona:', (await pe.textContent('#chHead')).includes('0 seguidores'));
    await pa.waitForTimeout(600);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'channels.json'), 'utf-8'));
    console.log('Os canais ficam guardados (channels.json, também vai para o MongoDB):', saved.length === 1 && saved[0].name === 'Notícias da Ana');
    await pa.evaluate(() => closeChannelsScreen()); await pe.evaluate(() => closeChannelsScreen());

    // A Ana e o Rui ficam contactos (conversa aberta dos dois lados).
    await pa.evaluate((ph) => startChatWithFoundUser(ph), rui.user.phone);
    await pa.waitForFunction(() => APP.currentChatId && APP.currentChatId.startsWith('dm_'), { timeout: 8000 });
    await pr.evaluate((ph) => startChatWithFoundUser(ph), ana.user.phone);
    await pr.waitForFunction(() => APP.currentChatId && APP.currentChatId.startsWith('dm_'), { timeout: 8000 });
    await pa.waitForTimeout(500);

    // ---------- Jogos: 4 em Linha ----------
    await pa.click('#gamesBtn');
    await pa.click('#gameChooserConnect4Btn');
    await pr.waitForFunction(() => (APP.messages[APP.currentChatId] || []).some(m => m.game && m.game.type === 'connect4'), { timeout: 8000 }).catch(() => {});
    await pa.waitForSelector('.c4-board', { timeout: 8000 }).catch(() => {}); await pr.waitForSelector('.c4-board', { timeout: 8000 }).catch(() => {});
    console.log('4 em Linha aparece nas duas conversas:', await pa.isVisible('.c4-board') && await pr.isVisible('.c4-board'));
    const c4 = async (p, col) => { await p.click(`.c4-board .c4-cell[data-col="${col}"] >> nth=0`); await p.waitForTimeout(250); };
    await c4(pa, 0);
    const before = await pr.evaluate(() => APP.messages[APP.currentChatId].find(m => m.game?.type === 'connect4').game.board.filter(Boolean).length);
    await pa.evaluate(() => { const m = APP.messages[APP.currentChatId].find(x => x.game?.type === 'connect4'); socket.emit('chat_game_move', { chatId: APP.currentChatId, messageId: m.id, col: 3 }); });
    await pa.waitForTimeout(300);
    const after = await pr.evaluate(() => APP.messages[APP.currentChatId].find(m => m.game?.type === 'connect4').game.board.filter(Boolean).length);
    console.log('Não dá para jogar duas vezes seguidas (o servidor valida a vez):', before === 1 && after === 1);
    await c4(pr, 1); await c4(pa, 0); await c4(pr, 1); await c4(pa, 0); await c4(pr, 1); await c4(pa, 0);
    await pr.waitForFunction(() => document.querySelector('.c4-game').textContent.includes('ganhou'), { timeout: 5000 }).catch(() => {});
    const bottomLeft = await pa.evaluate(() => APP.messages[APP.currentChatId].find(m => m.game?.type === 'connect4').game.board[35]);
    console.log('As peças caem para baixo e 4 em coluna ganha:', bottomLeft === 'X' && (await pa.textContent('.c4-game')).includes('Ganhaste') && (await pr.textContent('.c4-game')).includes('Ana ganhou'));

    // ---------- Jogos: Quiz ----------
    await pa.click('#gamesBtn');
    await pa.click('#gameChooserQuizBtn');
    await pr.waitForSelector('.quiz-opt', { timeout: 8000 }).catch(() => {});
    const hidden = await pr.evaluate(() => { const g = APP.messages[APP.currentChatId].find(m => m.game?.type === 'quiz').game; return g.correct === undefined && g.answers === undefined && g.questions.length === 5; });
    console.log('Quiz: 5 perguntas e as respostas certas não chegam ao telemóvel antes do fim:', hidden);
    for (let i = 0; i < 5; i++) { await pa.click('.quiz-opt >> nth=0'); await pa.waitForTimeout(250); }
    console.log('Quem acaba primeiro fica à espera do adversário:', (await pa.textContent('.quiz-game')).includes('À espera do adversário'));
    for (let i = 0; i < 5; i++) { await pr.click('.quiz-opt >> nth=1'); await pr.waitForTimeout(250); }
    await pa.waitForFunction(() => document.querySelector('.quiz-game .quiz-review'), { timeout: 5000 }).catch(() => {});
    const res = await pa.evaluate(() => { const g = APP.messages[APP.currentChatId].find(m => m.game?.type === 'quiz').game; return { scores: g.scores, correct: g.correct, winner: g.winner }; });
    console.log('No fim mostra a pontuação, as respostas certas e quem ganhou:', !!res.winner && Array.isArray(res.correct) && (await pa.$$('.quiz-review')).length === 5 && (await pa.textContent('.quiz-score')).includes('/5'));
    await pa.evaluate(() => socket.emit('send_message', { id: 'forjado1', chatId: APP.currentChatId, sender: 'Ana', senderPhone: APP.user.phone, text: '', time: '00:00', game: { type: 'quiz', players: [APP.user.phone, 'x'], questions: [999], answers: {}, winner: null } }));
    await pr.waitForTimeout(500);
    const forged = await pr.evaluate(() => (APP.messages[APP.currentChatId] || []).find(m => m.id === 'forjado1'));
    console.log('Não dá para criar um jogo falso pela mensagem normal:', !forged || !forged.game);

    // ---------- Salas de áudio ----------
    await pr.evaluate(() => openAudioRooms());
    pa.dialogAnswers = ['Conversa de domingo'];
    await pa.evaluate(() => createAudioRoom());
    await pa.waitForFunction(() => window.__aroomState.room && window.__aroomState.role === 'speaker', { timeout: 8000 }).catch(() => {});
    console.log('A Ana abre uma sala de áudio e fica a falar:', await pa.isVisible('#aroomRoom') && (await pa.textContent('#aroomSpeakers')).includes('Tu'));
    await pr.waitForSelector('#aroomList .aroom-card', { timeout: 8000 }).catch(() => {});
    console.log('O Rui (contacto) vê a sala e recebe notificação:', (await pr.textContent('#aroomList')).includes('Conversa de domingo') && (await notifs(rui)).some(n => n.type === 'aroom'));
    const roomId = await pa.evaluate(() => window.__aroomState.room);
    const evaTry = await pe.evaluate((id) => new Promise(r => socket.emit('aroom_join', { roomId: id }, r)), roomId);
    console.log('A Eva (não é contacto) não pode entrar:', !!evaTry.error && evaTry.error.includes('contactos'));
    await pr.click('#aroomList .aroom-card');
    const hearing = async (p) => p.waitForFunction(() => { const a = document.querySelector('#aroomAudios audio'); const pcs = [...window.__aroomState.inn.values()]; return a && a.srcObject && a.srcObject.getAudioTracks().length > 0 && pcs.some(pc => pc.connectionState === 'connected'); }, { timeout: 20000 }).then(() => true).catch(() => false);
    console.log('O Rui ouve a Ana (áudio WebRTC ligado):', await hearing(pr));
    await pa.waitForFunction(() => document.getElementById('aroomListeners').textContent.includes('Rui'), { timeout: 5000 }).catch(() => {});
    console.log('A Ana vê o Rui a ouvir:', (await pa.textContent('#aroomListenersTitle')) === 'A ouvir (1)');
    await pr.click('#aroomHandBtn');
    await pa.waitForFunction(() => document.querySelector('#aroomListeners .aroom-hand'), { timeout: 5000 }).catch(() => {});
    console.log('O Rui levanta a mão e a Ana vê ✋:', !!(await pa.$('#aroomListeners .aroom-hand')));
    pa.dialogAnswers = [true];
    await pa.click('#aroomListeners .aroom-person');
    await pr.waitForFunction(() => window.__aroomState.role === 'speaker', { timeout: 8000 }).catch(() => {});
    console.log('A Ana dá a palavra ao Rui:', (await pa.textContent('#aroomSpeakers')).includes('Rui') && await pr.isVisible('#aroomMicBtn'));
    console.log('A Ana ouve o Rui:', await hearing(pa));
    await pr.click('#aroomMicBtn');
    await pa.waitForFunction(() => [...document.querySelectorAll('#aroomSpeakers .aroom-person')].some(e => e.textContent.includes('Rui') && e.textContent.includes('🔇')), { timeout: 5000 }).catch(() => {});
    console.log('O Rui desliga o microfone e a Ana vê 🔇:', (await pa.$$eval('#aroomSpeakers .aroom-person', els => els.some(e => e.textContent.includes('Rui') && e.textContent.includes('🔇')))));
    pa.dialogAnswers = [true];
    await pa.click('#aroomLeaveBtn');
    await pr.waitForFunction(() => document.getElementById('aroomStatus').textContent.includes('terminou'), { timeout: 5000 }).catch(() => {});
    console.log('A Ana termina a sala e o Rui é avisado (microfone desligado):', (await pr.textContent('#aroomStatus')).includes('A sala terminou') && (await pr.evaluate(() => window.__aroomState.stream === null)));
  } finally {
    await browser.close(); srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
