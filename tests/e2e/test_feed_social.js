// Feed: centro de notificações, perfil com publicações, guardar e partilhar
// publicações, #hashtags e pesquisa. Servidor próprio.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 3104;
const B = `http://localhost:${PORT}`;
const req = (method, url, token, body) => fetch(B + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { 'x-auth-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }));

(async () => {
  const root = path.join(__dirname, '..', '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-'));
  for (const f of ['server.js', 'package.json', 'index.html', 'manifest.json', 'sw.js']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  for (const d of ['js', 'css']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
  const env = { ...process.env, PORT: String(PORT), MONGO_URI: '' };
  delete env.RESEND_API_KEY; delete env.EMAIL_USER;
  let srv;
  const start = async () => { srv = spawn(process.execPath, ['server.js'], { cwd: dir, env, stdio: 'ignore' }); for (let i = 0; i < 60; i++) { try { await fetch(B + '/'); return; } catch { await new Promise(r => setTimeout(r, 300)); } } };
  const stop = () => new Promise((r) => { srv.on('exit', r); srv.kill('SIGTERM'); });
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  try {
    await start();
    const ts = String(Date.now()).slice(-7);
    const mk = (n, i) => req('POST', '/api/register', null, { name: n, username: n.toLowerCase() + ts, phone: `+3519${i}${ts}`, country: 'PT', email: `${n.toLowerCase()}${ts}@example.com`, password: 'Zq8!vRt2mLp' }).then(r => r.data);
    const ana = await mk('Ana', 1), rui = await mk('Rui', 2), eva = await mk('Eva', 3);
    const open = async (acc) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const p = await ctx.newPage();
      p.on('pageerror', e => console.log('PAGE EXCEPTION:', e.message));
      p.on('dialog', d => d.accept());
      await p.goto(B);
      await p.evaluate(([t, u]) => { localStorage.setItem('authToken', t); localStorage.setItem('authUser', JSON.stringify(u)); localStorage.setItem('tourDone:' + u.phone, '1'); }, [acc.token, acc.user]);
      await p.reload(); await p.waitForSelector('#mainApp', { state: 'visible', timeout: 8000 });
      return p;
    };
    const pa = await open(ana);
    await pa.evaluate((ph) => startChatWithFoundUser(ph), rui.user.phone);
    await pa.waitForTimeout(1000);
    await pa.evaluate(() => openChat(APP.chats.find(c => c.name === 'Rui').id));
    await pa.fill('#messageInput', 'olá'); await pa.press('#messageInput', 'Enter');
    await pa.waitForTimeout(500);

    // A Ana publica com #hashtags e uma menção ao Rui.
    const post = (await req('POST', '/api/feed', ana.token, { text: `Fim de semana em #Lisboa com @rui${ts} 🌞 #praia` })).data.post;
    await req('POST', '/api/feed', ana.token, { text: 'Bom dia #Lisboa' });
    await req('POST', '/api/feed', ana.token, { text: 'Jantar no Porto', mediaUrl: 'https://res.cloudinary.com/demo/image/upload/x.jpg', mediaType: 'image' });

    // ---------- Notificações ----------
    const pr = await open(rui);
    await pr.waitForFunction(() => document.getElementById('notifBadge').style.display === 'block', { timeout: 8000 }).catch(() => {});
    console.log('O Rui tem uma notificação por não ler (foi mencionado):', (await pr.textContent('#notifBadge')) === '1');
    await req('POST', `/api/feed/${post.id}/react`, rui.token, { emoji: '🔥' });
    await req('POST', `/api/feed/${post.id}/comments`, rui.token, { text: 'Que inveja!' });
    const na = await req('GET', '/api/notifications', ana.token);
    console.log('A Ana recebe notificações da reação e do comentário:', na.data.unread === 2 && na.data.notifications[0].type === 'feed_comment' && na.data.notifications[1].text.includes('reagiu 🔥'));
    await req('POST', `/api/feed/${post.id}/react`, rui.token, { emoji: '❤️' });
    console.log('Reagir outra vez não duplica a notificação (fica a última):', (await req('GET', '/api/notifications', ana.token)).data.notifications.filter(n => n.type === 'feed_reaction').length === 1);
    console.log('A Eva (não é contacto) não pode reagir nem gerar notificações:', (await req('POST', `/api/feed/${post.id}/react`, eva.token, { emoji: '❤️' })).status === 404);
    await pa.waitForFunction(() => document.getElementById('notifBadge').style.display === 'block', { timeout: 8000 }).catch(() => {});
    await pa.click('#notifBtn');
    await pa.waitForSelector('#notifList .notif-item', { timeout: 5000 }).catch(() => {});
    const items = await pa.$$eval('#notifList .notif-item', els => els.map(e => e.textContent.replace(/\s+/g, ' ')));
    console.log('O sino mostra as notificações (comentário e reação) e limpa o contador:', items.length === 2 && items.some(t => t.includes('comentou')) && items.some(t => t.includes('reagiu')) && (await pa.evaluate(() => document.getElementById('notifBadge').style.display)) === 'none');
    await pa.click('#notifList .notif-item:has-text("comentou")');
    await pa.waitForSelector('#modalFeedComments.active', { timeout: 5000 }).catch(() => {});
    // Os comentários chegam do servidor depois de o ecrã abrir (mais devagar quando o CI está carregado).
    await pa.waitForFunction(() => document.getElementById('feedCommentsList').textContent.includes('Que inveja!'), { timeout: 8000 }).catch(() => {});
    console.log('Tocar numa notificação de comentário abre os comentários:', (await pa.textContent('#feedCommentsList')).includes('Que inveja!'));
    await pa.evaluate(() => closeModal('modalFeedComments'));

    // ---------- Hashtags e pesquisa ----------
    await pa.waitForSelector('#feedList .feed-card');
    const tagCount = await pa.$$eval('#feedList .feed-hashtag', els => els.map(e => e.textContent));
    console.log('As #hashtags aparecem clicáveis no texto:', tagCount.includes('#Lisboa') && tagCount.includes('#praia'));
    await pa.click('#feedList .feed-hashtag:has-text("#Lisboa")');
    await pa.waitForFunction(() => document.getElementById('feedModeBar').style.display === 'flex' && document.querySelectorAll('#feedList .feed-card').length === 2, { timeout: 5000 }).catch(() => {});
    console.log('Tocar em #Lisboa mostra só as 2 publicações com essa hashtag:', (await pa.$$('#feedList .feed-card')).length === 2 && (await pa.textContent('#feedModeLabel')).includes('#lisboa'));
    await pa.fill('#feedSearchInput', 'porto'); await pa.press('#feedSearchInput', 'Enter');
    await pa.waitForFunction(() => document.querySelectorAll('#feedList .feed-card').length === 1, { timeout: 5000 }).catch(() => {});
    console.log('Pesquisar "porto" encontra a publicação certa:', (await pa.textContent('#feedList .feed-card .feed-text')).includes('Jantar no Porto'));
    const tags = (await req('GET', '/api/feed/hashtags', ana.token)).data.hashtags;
    console.log('Sugestões de hashtags mais usadas:', tags[0]?.tag === '#lisboa' && tags[0]?.count === 2);
    await pa.click('#feedModeBar button');
    await pa.waitForFunction(() => document.querySelectorAll('#feedList .feed-card').length === 3, { timeout: 5000 }).catch(() => {});
    console.log('"Ver tudo" volta ao feed completo:', (await pa.$$('#feedList .feed-card')).length === 3);
    const mention = await pa.$eval(`#post_${post.id} .feed-mention`, e => e.textContent).catch(() => '');
    console.log('As @menções aparecem destacadas:', mention === `@rui${ts}`);

    // ---------- Guardar ----------
    await pa.click(`#post_${post.id} .feed-save-btn`);
    await pa.waitForFunction((id) => document.querySelector(`#post_${id} .feed-save-btn`)?.classList.contains('saved'), post.id, { timeout: 5000 }).catch(() => {});
    console.log('Guardar marca a publicação como guardada:', await pa.$eval(`#post_${post.id} .feed-save-btn`, e => e.classList.contains('saved')));
    await pa.click('.feed-saved-btn');
    await pa.waitForFunction(() => document.getElementById('feedModeLabel').textContent.includes('guardadas'), { timeout: 5000 }).catch(() => {});
    await pa.waitForTimeout(500);
    const savedTexts = await pa.$$eval('#feedList .feed-card .feed-text', els => els.map(e => e.textContent));
    console.log('"Guardados" mostra só a publicação guardada:', savedTexts.length === 1 && savedTexts[0].includes('Fim de semana'));

    // ---------- Partilhar ----------
    await pa.click('#feedList .feed-share-btn');
    await pa.waitForSelector('#modalSharePost.active');
    await pa.click('#sharePostChats .share-post-chat:has-text("Rui")');
    await pa.waitForTimeout(500);
    const prefilled = await pa.inputValue('#messageInput');
    console.log('Partilhar abre a conversa com a publicação pronta a enviar:', !(await pa.isVisible('#feedScreen')) && prefilled.startsWith('📰 Publicação de Ana') && prefilled.includes('Fim de semana'));

    // ---------- Perfil ----------
    await pr.evaluate(() => openFeedScreen());
    await pr.waitForSelector('#feedList .feed-card', { timeout: 5000 });
    await pr.click('#feedList .feed-card .feed-author b');
    await pr.waitForSelector('#userProfileGrid .up-tile', { timeout: 5000 }).catch(() => {});
    console.log('Tocar no nome abre o perfil com as 3 publicações em grelha:', (await pr.textContent('#userProfileHeader')).includes('Ana') && (await pr.textContent('#userProfileHeader')).includes('3 publicações') && (await pr.$$('#userProfileGrid .up-tile')).length === 3);
    await pr.click('#userProfileGrid .up-tile:first-child'); // "Jantar no Porto" (o Rui ainda não reagiu)
    await pr.waitForSelector('#modalPostDetail.active');
    await pr.click('#postDetailBody .feed-like');
    await pr.waitForFunction(() => document.querySelector('#postDetailBody .feed-like')?.classList.contains('reacted'), { timeout: 5000 }).catch(() => {});
    console.log('No perfil, abrir uma publicação deixa gostar dela:', await pr.$eval('#postDetailBody .feed-like', e => e.classList.contains('reacted')));
    console.log('A Eva não consegue ver o perfil da Ana (404):', (await req('GET', `/api/profile/${encodeURIComponent(ana.user.phone)}`, eva.token)).status === 404);

    // Persistência (notificações e guardados).
    await new Promise(r => setTimeout(r, 2500));
    await stop(); await start();
    const savedAfter = (await req('GET', '/api/feed/saved', ana.token)).data.posts || [];
    const notifAfter = (await req('GET', '/api/notifications', ana.token)).data.notifications || [];
    console.log('Guardados e notificações continuam depois de reiniciar:', savedAfter.length === 1 && notifAfter.length >= 2);
  } finally {
    await browser.close(); srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
