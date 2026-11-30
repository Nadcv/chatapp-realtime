// ==================== FEED (publicações dos contactos) ====================
// Ecrã de rolar com as publicações (texto, foto, vídeo) da própria pessoa e dos
// contactos, com gostos/reações e comentários. Servidor: /api/feed* (server.js,
// secção "FEED"). Fotos e vídeos vão primeiro para o Cloudinary (/api/upload)
// e a publicação guarda só o link. Usa o APP, socket, escapeHtml, timeAgo e
// closeModal de js/app.js (scripts clássicos, partilham o âmbito global).
(function () {
    const FEED = { cache: {}, query: '', mode: null, posts: [], loading: false, hasMore: true, reactions: ['❤️', '😂', '😮', '😢', '🔥', '👏'], media: null, mediaUploads: true, commentsPostId: null, observer: null, videoObserver: null };
    const icon = (name, size) => (window.uiIcon ? window.uiIcon(name, size) : '');
    const authHeaders = (json) => Object.assign({ 'x-auth-token': APP.token || '' }, json ? { 'Content-Type': 'application/json' } : {});
    async function api(url, opts = {}) {
        const res = await fetch(url, opts);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Não foi possível ligar ao servidor.');
        return data;
    }
    function avatarHtml(a) {
        return `<div class="feed-avatar">${a.avatarUrl ? `<img src="${escapeHtml(a.avatarUrl)}" alt="">` : escapeHtml((a.name || '?').charAt(0).toUpperCase())}</div>`;
    }

    // ---------- abrir / fechar ----------
    // ---------- histórias (24 h) — são os Estados da app, mostrados em círculos ----------
    function renderStories() {
        const box = document.getElementById('feedStories');
        if (!box) return;
        const feed = (APP.statusFeed || []);
        const me = APP.user?.phone;
        const mine = feed.find(s => s.phone === me);
        const others = feed.filter(s => s.phone !== me && s.items && s.items.length);
        const circle = (inner, label, onclick, ring, extra = '') => `<button class="story" onclick="${onclick}"><span class="story-ring${ring ? ' active' : ''}">${inner}${extra}</span><span class="story-name">${escapeHtml(label)}</span></button>`;
        const av = (name, url) => `<span class="story-avatar">${url ? `<img src="${escapeHtml(url)}" alt="">` : escapeHtml((name || '?').charAt(0).toUpperCase())}</span>`;
        box.innerHTML = circle(av(APP.user?.name, APP.user?.avatarUrl), 'A minha história', mine ? `feedStoryView('${me}')` : 'feedStoryNew()', !!mine, '<span class="story-plus" onclick="event.stopPropagation();feedStoryNew()">+</span>')
            + others.map(s => circle(av(s.name, s.avatarUrl), s.name.split(' ')[0], `feedStoryView(${JSON.stringify(s.phone).replace(/"/g, '&quot;')})`, true)).join('');
    }
    window.renderFeedStories = renderStories;
    // Funções próprias (e não openNewStatusModal/viewStatusFeed diretamente no onclick)
    // para não duplicar os seletores dos botões dos Estados.
    window.feedStoryNew = () => openNewStatusModal();
    window.feedStoryView = (phone) => viewStatusFeed(phone);
    socket.on('statuses_update', () => setTimeout(renderStories, 0));

    window.openFeedScreen = function () {
        document.getElementById('feedScreen').classList.add('active');
        socket.emit('get_statuses');
        renderStories();
        const badge = document.getElementById('feedBadge'); if (badge) badge.style.display = 'none';
        const attachIcon = document.querySelector('#feedAttachLabel .feed-attach-icon');
        if (attachIcon && window.uiIcon && !attachIcon.dataset.done) { attachIcon.innerHTML = icon('image', 18); attachIcon.dataset.done = '1'; }
        refreshFeed();
        setupInfiniteScroll();
    };
    window.closeFeedScreen = function () {
        document.getElementById('feedScreen').classList.remove('active');
        document.querySelectorAll('#feedList video').forEach(v => v.pause());
    };
    window.refreshFeed = function () {
        FEED.posts = []; FEED.hasMore = true;
        document.getElementById('feedList').innerHTML = '';
        document.getElementById('feedNewPill').style.display = 'none';
        document.getElementById('feedScroll').scrollTop = 0;
        loadMoreFeed();
    };

    // ---------- carregar (rolar infinito) ----------
    async function loadMoreFeed() {
        if (FEED.loading || !FEED.hasMore) return;
        FEED.loading = true;
        const sentinel = document.getElementById('feedSentinel');
        sentinel.textContent = 'A carregar…';
        try {
            const last = FEED.posts[FEED.posts.length - 1];
            const data = FEED.mode === 'saved'
                ? Object.assign(await api('/api/feed/saved', { headers: authHeaders() }), { hasMore: false })
                : await api('/api/feed?limit=8' + (last ? '&before=' + encodeURIComponent(last.createdAt) : '') + (FEED.query ? '&q=' + encodeURIComponent(FEED.query) : ''), { headers: authHeaders() });
            FEED.reactions = data.reactions || FEED.reactions;
            FEED.mediaUploads = data.mediaUploads !== false;
            FEED.hasMore = !!data.hasMore;
            data.posts.forEach(p => { FEED.posts.push(p); document.getElementById('feedList').insertAdjacentHTML('beforeend', postHtml(p)); });
            observeVideos();
            if (!FEED.posts.length) document.getElementById('feedList').innerHTML = FEED.mode === 'saved'
                ? '<div class="feed-empty">Ainda não guardaste nenhuma publicação.<br>Toca em 🔖 numa publicação para a guardar aqui.</div>'
                : FEED.query ? `<div class="feed-empty">Nada encontrado para “${escapeHtml(FEED.query)}”.</div>`
                : '<div class="feed-empty">Ainda não há publicações.<br>Publica a primeira, ou adiciona contactos para veres o que eles partilham. 💜</div>';
            sentinel.textContent = FEED.hasMore ? '' : (FEED.posts.length ? 'Não há mais publicações' : '');
        } catch (err) {
            sentinel.textContent = '⚠️ ' + err.message;
        }
        FEED.loading = false;
    }
    function setupInfiniteScroll() {
        if (FEED.observer) return;
        FEED.observer = new IntersectionObserver((entries) => { if (entries.some(e => e.isIntersecting)) loadMoreFeed(); }, { root: document.getElementById('feedScroll'), rootMargin: '300px' });
        FEED.observer.observe(document.getElementById('feedSentinel'));
    }
    // Vídeos tocam sozinhos (sem som) quando estão no ecrã e param quando saem.
    function observeVideos() {
        if (!FEED.videoObserver) {
            FEED.videoObserver = new IntersectionObserver((entries) => {
                entries.forEach(e => { if (e.isIntersecting && e.intersectionRatio >= 0.6) e.target.play().catch(() => {}); else e.target.pause(); });
            }, { root: document.getElementById('feedScroll'), threshold: [0, 0.6] });
        }
        document.querySelectorAll('#feedList video:not([data-observed])').forEach(v => { v.dataset.observed = '1'; FEED.videoObserver.observe(v); });
    }

    // ---------- desenhar uma publicação ----------
    function summaryHtml(p) {
        const total = Object.values(p.reactions || {}).reduce((a, b) => a + b, 0);
        const emojis = Object.entries(p.reactions || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e]) => e).join('');
        const left = total ? `<span title="${escapeHtml(Object.entries(p.reactions).map(([e, n]) => e + ' ' + n).join('  '))}">${emojis} ${total}</span>` : '<span></span>';
        const right = p.commentCount ? `<span class="feed-comment-count" onclick="openFeedComments('${p.id}')" style="cursor:pointer;">${p.commentCount} comentário${p.commentCount === 1 ? '' : 's'}</span>` : '';
        return left + right;
    }
    // Texto da publicação: escapado, com #hashtags e @menções clicáveis.
    function formatFeedText(text) {
        return escapeHtml(text)
            .replace(/(^|[\s(])(#[\p{L}\p{N}_]{2,40})/gu, (m, pre, tag) => `${pre}<span class="feed-hashtag" onclick="searchFeed('${tag.toLowerCase()}')">${tag}</span>`)
            .replace(/(^|[\s(])@([a-z0-9_]{3,30})/gi, (m, pre, u) => `${pre}<span class="feed-mention">@${u}</span>`);
    }
    window.formatFeedText = formatFeedText;
    function postHtml(p, opts = {}) {
        FEED.cache[p.id] = p;
        const media = !p.media ? '' : p.media.type === 'video'
            ? `<div class="feed-media"><video src="${escapeHtml(p.media.url)}" playsinline muted loop controls preload="metadata"></video></div>`
            : `<div class="feed-media"><img src="${escapeHtml(p.media.url)}" loading="lazy" alt=""></div>`;
        const reacted = p.myReaction;
        const authorClick = `openUserProfile('${escapeHtml(p.author.phone)}')`;
        return `<div class="feed-card"${opts.noId ? '' : ` id="post_${p.id}"`} data-post-id="${p.id}">
            <div class="feed-card-head"><span class="feed-author-link" onclick="${authorClick}">${avatarHtml(p.author)}</span>
                <div class="feed-author"><b class="feed-author-link" onclick="${authorClick}">${escapeHtml(p.author.name)}</b><span>${escapeHtml(timeAgo(p.createdAt))}</span></div>
                <button class="feed-save-btn${p.saved ? ' saved' : ''}" onclick="toggleSavePost('${p.id}')" aria-label="${p.saved ? 'Guardado' : 'Guardar'}" title="${p.saved ? 'Guardado' : 'Guardar'}">${icon('bookmark', 20) || '🔖'}</button>
                <button class="feed-menu-btn" onclick="feedPostMenu('${p.id}')" aria-label="Opções">${icon('more', 20) || '⋯'}</button>
            </div>
            ${p.text ? `<div class="feed-text">${formatFeedText(p.text)}</div>` : ''}
            ${media}
            <div class="feed-summary">${summaryHtml(p)}</div>
            <div class="feed-actions">
                <button class="feed-like${reacted ? ' reacted' : ''}" onclick="toggleFeedLike('${p.id}')" oncontextmenu="event.preventDefault();showFeedReactions('${p.id}')">
                    ${reacted && reacted !== '❤️' ? `<span style="font-size:18px;">${reacted}</span>` : icon('heart', 19)}<span>${reacted ? 'Gostei' : 'Gosto'}</span></button>
                <button class="feed-react-btn" onclick="showFeedReactions('${p.id}', this)" aria-label="Reagir">${icon('smile', 19)}<span>Reagir</span></button>
                <button class="feed-comment-btn" onclick="openFeedComments('${p.id}')">${icon('comment', 19)}<span>Comentar</span></button>
                <button class="feed-share-btn" onclick="openSharePost('${p.id}')" aria-label="Partilhar">${icon('send', 19)}<span>Partilhar</span></button>
            </div>
        </div>`;
    }
    function rerenderPost(p) {
        const i = FEED.posts.findIndex(x => x.id === p.id);
        if (i >= 0) FEED.posts[i] = p;
        FEED.cache[p.id] = p;
        // A mesma publicação pode estar no feed, no perfil e no detalhe: atualiza todas.
        document.querySelectorAll(`.feed-card[data-post-id="${p.id}"]`).forEach(el => {
            const video = el.querySelector('video');
            const wasPlaying = video && !video.paused;
            // Só atualiza o resumo e os botões (não recarrega a foto/vídeo).
            const tmp = document.createElement('div'); tmp.innerHTML = postHtml(p, { noId: true });
            el.querySelector('.feed-summary').replaceWith(tmp.querySelector('.feed-summary'));
            el.querySelector('.feed-actions').replaceWith(tmp.querySelector('.feed-actions'));
            el.querySelector('.feed-save-btn').replaceWith(tmp.querySelector('.feed-save-btn'));
            if (wasPlaying) video.play().catch(() => {});
        });
    }

    // ---------- gostos e reações ----------
    async function react(postId, emoji) {
        try {
            const data = await api(`/api/feed/${postId}/react`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ emoji }) });
            rerenderPost(data.post);
        } catch (err) { alert('⚠️ ' + err.message); }
    }
    window.toggleFeedLike = function (postId) {
        const p = FEED.cache[postId] || FEED.posts.find(x => x.id === postId);
        react(postId, p && p.myReaction ? null : '❤️');
    };
    window.showFeedReactions = function (postId, btn) {
        document.querySelectorAll('.feed-reaction-picker').forEach(x => x.remove());
        const actions = (btn && btn.closest('.feed-actions')) || document.querySelector(`#post_${postId} .feed-actions`);
        if (!actions) return;
        const picker = document.createElement('div');
        picker.className = 'feed-reaction-picker';
        picker.innerHTML = FEED.reactions.map(e => `<button data-emoji="${e}" aria-label="${e}">${e}</button>`).join('');
        picker.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; picker.remove(); react(postId, b.dataset.emoji); });
        actions.appendChild(picker);
        setTimeout(() => document.addEventListener('click', function close(ev) { if (!picker.contains(ev.target)) { picker.remove(); document.removeEventListener('click', close); } }), 0);
    };

    // ---------- publicar ----------
    // Os ficheiros vão DIRETAMENTE do telemóvel para o Cloudinary (o servidor só
    // assina o pedido em /api/upload/sign), por isso aceitam-se vídeos até 100 MB
    // (o limite do plano grátis do Cloudinary) e mostra-se a percentagem do envio.
    const MAX_VIDEO_MB = 100, MAX_IMAGE_MB = 10;
    window.onFeedFileChosen = function (input) {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        const status = document.getElementById('feedComposerStatus');
        if (!FEED.mediaUploads) { status.textContent = '⚠️ Fotos e vídeos precisam do Cloudinary configurado no servidor.'; return; }
        const isVideo = file.type.startsWith('video/');
        if (isVideo) {
            if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
                status.textContent = `⚠️ Vídeo demasiado grande (${Math.round(file.size / 1048576)} MB; máx. ${MAX_VIDEO_MB} MB). Grava um vídeo mais curto ou em qualidade mais baixa.`;
                return;
            }
            setFeedMedia({ blob: file, type: 'video' });
            return;
        }
        // Fotos: reduz para no máximo 1600 px (mais rápido a enviar e a ver).
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
            const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            URL.revokeObjectURL(url);
            c.toBlob((blob) => {
                if (!blob) { status.textContent = '⚠️ Não foi possível ler esta imagem.'; return; }
                if (blob.size > MAX_IMAGE_MB * 1024 * 1024) { status.textContent = `⚠️ Foto demasiado grande (máx. ${MAX_IMAGE_MB} MB).`; return; }
                setFeedMedia({ blob, type: 'image' });
            }, 'image/jpeg', 0.85);
        };
        img.onerror = () => { URL.revokeObjectURL(url); status.textContent = '⚠️ Não foi possível ler esta imagem.'; };
        img.src = url;
    };
    function setFeedMedia(m) {
        if (FEED.media && FEED.media.previewUrl) URL.revokeObjectURL(FEED.media.previewUrl);
        FEED.media = m;
        const box = document.getElementById('feedMediaPreview');
        if (!m) { box.style.display = 'none'; box.innerHTML = ''; return; }
        m.previewUrl = URL.createObjectURL(m.blob);
        box.innerHTML = (m.type === 'video' ? `<video src="${m.previewUrl}" muted playsinline controls></video>` : `<img src="${m.previewUrl}" alt="">`) + '<button onclick="clearFeedMedia()" aria-label="Remover">✕</button>';
        box.style.display = 'block';
        const mb = (m.blob.size / 1048576).toFixed(1);
        document.getElementById('feedComposerStatus').textContent = m.type === 'video' ? `Vídeo de ${mb} MB` : '';
    }
    window.clearFeedMedia = () => setFeedMedia(null);
    window.nadioUploadToCloudinary = (blob, onProgress) => uploadToCloudinary(blob, onProgress || (() => {}));
    function uploadToCloudinary(blob, onProgress) {
        return api('/api/upload/sign', { method: 'POST', headers: authHeaders(true), body: '{}' }).then((sig) => {
            if (!sig.configured) throw new Error(sig.error || 'Fotos e vídeos precisam do Cloudinary configurado no servidor.');
            return new Promise((resolve, reject) => {
                const form = new FormData();
                form.append('file', blob);
                form.append('api_key', sig.apiKey);
                form.append('timestamp', String(sig.timestamp));
                form.append('folder', sig.folder);
                form.append('signature', sig.signature);
                const xhr = new XMLHttpRequest();
                xhr.open('POST', sig.uploadUrl);
                xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
                xhr.onload = () => {
                    let data = {};
                    try { data = JSON.parse(xhr.responseText); } catch (e) {}
                    if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) resolve(data.secure_url);
                    else reject(new Error(data.error?.message ? 'Cloudinary: ' + data.error.message : 'O envio do ficheiro falhou (HTTP ' + xhr.status + ').'));
                };
                xhr.onerror = () => reject(new Error('Falha de rede ao enviar o ficheiro. Tenta outra vez (de preferência em Wi-Fi).'));
                xhr.send(form);
            });
        });
    }
    window.publishFeedPost = async function () {
        const textEl = document.getElementById('feedText');
        const text = textEl.value.trim();
        const status = document.getElementById('feedComposerStatus');
        const btn = document.getElementById('feedPublishBtn');
        if (!text && !FEED.media) { status.textContent = 'Escreve alguma coisa ou junta uma foto/vídeo.'; return; }
        btn.disabled = true;
        try {
            let mediaUrl = null, mediaType = null;
            if (FEED.media) {
                const what = FEED.media.type === 'video' ? 'o vídeo' : 'a foto';
                status.textContent = `A enviar ${what}… 0%`;
                mediaUrl = await uploadToCloudinary(FEED.media.blob, (pct) => { status.textContent = `A enviar ${what}… ${pct}%`; });
                mediaType = FEED.media.type;
            }
            status.textContent = 'A partilhar…';
            const data = await api('/api/feed', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ text, mediaUrl, mediaType }) });
            textEl.value = ''; setFeedMedia(null); status.textContent = '';
            const list = document.getElementById('feedList');
            if (list.querySelector('.feed-empty')) list.innerHTML = '';
            FEED.posts.unshift(data.post);
            list.insertAdjacentHTML('afterbegin', postHtml(data.post));
            observeVideos();
        } catch (err) {
            status.textContent = '⚠️ ' + err.message;
        }
        btn.disabled = false;
    };

    // ---------- menu da publicação: apagar / denunciar ----------
    window.feedPostMenu = async function (postId) {
        const p = FEED.cache[postId] || FEED.posts.find(x => x.id === postId);
        if (!p) return;
        if (p.mine || APP.user?.isAdmin) {
            if (!confirm(p.mine ? 'Apagar esta publicação?' : 'Apagar esta publicação (administrador)?')) return;
            try {
                await api('/api/feed/' + postId, { method: 'DELETE', headers: authHeaders() });
                FEED.posts = FEED.posts.filter(x => x.id !== postId);
                document.querySelectorAll(`.feed-card[data-post-id="${postId}"]`).forEach(el => el.remove());
            } catch (err) { alert('⚠️ ' + err.message); }
            return;
        }
        const reason = prompt(`Denunciar a publicação de ${p.author.name}? Diz-nos porquê (o administrador vai ver):`);
        if (reason === null) return;
        try {
            await api(`/api/feed/${postId}/report`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ reason }) });
            alert('Obrigado — a denúncia foi enviada ao administrador.');
        } catch (err) { alert('⚠️ ' + err.message); }
    };

    // ---------- comentários ----------
    window.openFeedComments = async function (postId) {
        FEED.commentsPostId = postId;
        const list = document.getElementById('feedCommentsList');
        list.innerHTML = '<p style="color:var(--text-secondary);text-align:center;">A carregar…</p>';
        document.getElementById('modalFeedComments').classList.add('active');
        try {
            const data = await api(`/api/feed/${postId}/comments`, { headers: authHeaders() });
            renderComments(data.comments);
        } catch (err) { list.innerHTML = `<p style="color:var(--text-secondary);text-align:center;">⚠️ ${escapeHtml(err.message)}</p>`; }
        setTimeout(() => document.getElementById('feedCommentInput').focus(), 150);
    };
    function commentHtml(c) {
        return `<div class="feed-comment" data-comment-id="${c.id}">${avatarHtml(c.author)}<div class="feed-comment-bubble"><b>${escapeHtml(c.author.name)}</b> <small>${escapeHtml(timeAgo(c.createdAt))}</small><p>${escapeHtml(c.text)}</p></div></div>`;
    }
    function renderComments(comments) {
        const list = document.getElementById('feedCommentsList');
        list.innerHTML = comments.length ? comments.map(commentHtml).join('') : '<p class="feed-no-comments" style="color:var(--text-secondary);text-align:center;">Ainda sem comentários. Sê o primeiro!</p>';
        list.scrollTop = list.scrollHeight;
    }
    window.sendFeedComment = async function () {
        const input = document.getElementById('feedCommentInput');
        const text = input.value.trim();
        const postId = FEED.commentsPostId;
        if (!text || !postId) return;
        input.value = '';
        try {
            const data = await api(`/api/feed/${postId}/comments`, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ text }) });
            const list = document.getElementById('feedCommentsList');
            list.querySelector('.feed-no-comments')?.remove();
            list.insertAdjacentHTML('beforeend', commentHtml(data.comment));
            list.scrollTop = list.scrollHeight;
            const p = FEED.posts.find(x => x.id === postId);
            if (p) { p.commentCount = data.commentCount; rerenderPost(p); }
        } catch (err) { input.value = text; alert('⚠️ ' + err.message); }
    };

    // ---------- pesquisa, #hashtags e guardados ----------
    function setMode(label) {
        const bar = document.getElementById('feedModeBar');
        if (!bar) return;
        bar.style.display = label ? 'flex' : 'none';
        document.getElementById('feedModeLabel').textContent = label || '';
    }
    window.searchFeed = function (q) {
        q = String(q || '').trim();
        if (!document.getElementById('feedScreen').classList.contains('active')) openFeedScreen();
        closeModal('modalPostDetail'); closeUserProfile();
        FEED.mode = null; FEED.query = q.toLowerCase();
        document.getElementById('feedSearchInput').value = q;
        document.getElementById('feedTags').innerHTML = '';
        setMode(q ? (q.startsWith('#') ? `Publicações com ${q}` : `Resultados para “${q}”`) : '');
        refreshFeed();
    };
    window.loadTrendingTags = async function () {
        const box = document.getElementById('feedTags');
        try {
            const data = await api('/api/feed/hashtags', { headers: authHeaders() });
            box.innerHTML = (data.hashtags || []).map(h => `<button class="feed-tag-chip" onclick="searchFeed('${escapeHtml(h.tag)}')">${escapeHtml(h.tag)} <small>${h.count}</small></button>`).join('');
        } catch (e) { box.innerHTML = ''; }
    };
    window.showSavedPosts = function () {
        FEED.mode = 'saved'; FEED.query = '';
        document.getElementById('feedSearchInput').value = '';
        setMode('🔖 Publicações guardadas');
        refreshFeed();
    };
    window.clearFeedMode = function () {
        FEED.mode = null; FEED.query = '';
        document.getElementById('feedSearchInput').value = '';
        document.getElementById('feedTags').innerHTML = '';
        setMode('');
        refreshFeed();
    };
    window.toggleSavePost = async function (postId) {
        try {
            const data = await api(`/api/feed/${postId}/save`, { method: 'POST', headers: authHeaders(true), body: '{}' });
            const p = FEED.cache[postId];
            if (p) { p.saved = data.saved; rerenderPost(p); }
            if (FEED.mode === 'saved' && !data.saved) { document.querySelectorAll(`#feedList .feed-card[data-post-id="${postId}"]`).forEach(el => el.remove()); FEED.posts = FEED.posts.filter(x => x.id !== postId); }
        } catch (err) { alert('⚠️ ' + err.message); }
    };

    // ---------- partilhar numa conversa ----------
    window.openSharePost = function (postId) {
        const p = FEED.cache[postId];
        if (!p) return;
        FEED.sharing = p;
        const chats = (APP.chats || []).filter(c => c.type !== 'ai');
        document.getElementById('sharePostChats').innerHTML = chats.length
            ? chats.map(c => `<button class="share-post-chat" onclick="sharePostTo('${escapeHtml(c.id)}')">${escapeHtml(c.name)}</button>`).join('')
            : '<p style="color:var(--text-secondary);">Ainda não tens conversas.</p>';
        document.getElementById('modalSharePost').classList.add('active');
    };
    window.sharePostTo = function (chatId) {
        const p = FEED.sharing;
        if (!p) return;
        closeModal('modalSharePost'); closeModal('modalPostDetail'); closeUserProfile(); closeFeedScreen();
        openChat(chatId);
        const text = `📰 Publicação de ${p.author.name}${p.text ? ': “' + p.text.slice(0, 300) + '”' : ''}${p.media ? '\n' + p.media.url : ''}`;
        const input = document.getElementById('messageInput');
        input.value = text;
        input.focus();
    };

    // ---------- perfil de uma pessoa ----------
    window.openUserProfile = async function (phone) {
        const screen = document.getElementById('userProfileScreen');
        const head = document.getElementById('userProfileHeader');
        const grid = document.getElementById('userProfileGrid');
        head.innerHTML = '<p class="feed-empty">A carregar…</p>'; grid.innerHTML = '';
        screen.classList.add('active');
        try {
            const data = await api('/api/profile/' + encodeURIComponent(phone), { headers: authHeaders() });
            const pr = data.profile;
            FEED.profilePosts = data.posts;
            head.innerHTML = `<div class="feed-avatar up-avatar">${pr.avatarUrl ? `<img src="${escapeHtml(pr.avatarUrl)}" alt="">` : escapeHtml(pr.name.charAt(0).toUpperCase())}</div>
                <div class="up-name">${escapeHtml(pr.name)}</div>${pr.username ? `<div class="up-username">@${escapeHtml(pr.username)}</div>` : ''}
                <div class="up-count"><b>${pr.postsCount}</b> publicaç${pr.postsCount === 1 ? 'ão' : 'ões'}</div>
                ${pr.mine ? '' : `<button class="btn-small up-message" onclick="profileOpenChat('${escapeHtml(pr.phone)}')">💬 Mensagem</button>`}`;
            grid.innerHTML = data.posts.length ? data.posts.map(p => {
                FEED.cache[p.id] = p;
                const inner = p.media ? (p.media.type === 'video'
                    ? `<video src="${escapeHtml(p.media.url)}#t=0.1" muted playsinline preload="metadata"></video><span class="up-tile-badge">▶</span>`
                    : `<img src="${escapeHtml(p.media.url)}" loading="lazy" alt="">`) : `<span class="up-tile-text">${escapeHtml(p.text.slice(0, 90))}</span>`;
                return `<button class="up-tile" data-post-id="${p.id}" onclick="openPostDetail('${p.id}')">${inner}</button>`;
            }).join('') : '<p class="feed-empty" style="grid-column:1/-1;">Ainda sem publicações.</p>';
        } catch (err) { head.innerHTML = `<p class="feed-empty">⚠️ ${escapeHtml(err.message)}</p>`; }
    };
    window.closeUserProfile = function () {
        document.getElementById('userProfileScreen')?.classList.remove('active');
    };
    window.profileOpenChat = function (phone) {
        closeUserProfile(); closeFeedScreen();
        const chat = (APP.chats || []).find(c => c.phone === phone);
        if (chat) openChat(chat.id); else startChatWithFoundUser(phone);
    };
    window.openPostDetail = function (postId) {
        const p = FEED.cache[postId];
        if (!p) return;
        document.getElementById('postDetailBody').innerHTML = postHtml(p, { noId: true });
        document.getElementById('modalPostDetail').classList.add('active');
    };

    // ---------- notificações ----------
    const NOTIF_ICON = { feed_reaction: '❤️', feed_comment: '💬', mention: '@', rail_alert: '🚆', live: '🔴', channel: '📣', aroom: '🎙️' };
    function setNotifBadge(n) {
        const b = document.getElementById('notifBadge');
        if (!b) return;
        b.textContent = n > 99 ? '99+' : String(n);
        b.style.display = n > 0 ? 'block' : 'none';
    }
    async function refreshNotifBadge() {
        if (!APP.token) return;
        try { const data = await api('/api/notifications', { headers: authHeaders() }); setNotifBadge(data.unread); } catch (e) {}
    }
    window.refreshNotifBadge = refreshNotifBadge;
    window.openNotifications = async function () {
        const list = document.getElementById('notifList');
        list.innerHTML = '<p class="feed-empty">A carregar…</p>';
        document.getElementById('modalNotifications').classList.add('active');
        try {
            const data = await api('/api/notifications', { headers: authHeaders() });
            list.innerHTML = data.notifications.length ? data.notifications.map(n => `<button class="notif-item${n.read ? '' : ' unread'}" onclick="openNotification('${n.id}','${n.type}','${escapeHtml(n.liveId || n.roomId || n.channelId || n.postId || '')}')">
                <span class="notif-icon">${NOTIF_ICON[n.type] || '🔔'}</span>
                <span class="notif-text">${escapeHtml(n.text)}<small>${escapeHtml(timeAgo(n.createdAt))}</small></span></button>`).join('')
                : '<p class="feed-empty">Sem notificações por agora. 🎉</p>';
            if (data.unread) { await api('/api/notifications/read', { method: 'POST', headers: authHeaders(true), body: '{}' }); setNotifBadge(0); }
        } catch (err) { list.innerHTML = `<p class="feed-empty">⚠️ ${escapeHtml(err.message)}</p>`; }
    };
    window.openNotification = async function (id, type, postId) {
        closeModal('modalNotifications');
        if (type === 'rail_alert') { openRailSafetyScreen(); switchRailSafetyTab('alerts'); return; }
        if (type === 'live') { if (typeof joinLive === 'function') joinLive(postId); return; }
        if (type === 'aroom') { if (typeof joinAudioRoom === 'function') joinAudioRoom(postId); return; }
        if (type === 'channel') { if (typeof openChannel === 'function') { openChannelsScreen(); openChannel(postId); } return; }
        if (!postId) return;
        if (!document.getElementById('feedScreen').classList.contains('active')) openFeedScreen();
        if (type === 'feed_comment' || type === 'mention') { openFeedComments(postId); return; }
        const p = FEED.cache[postId];
        if (p) openPostDetail(postId);
    };
    socket.on('notification_new', (n) => {
        setNotifBadge(n.unread || 1);
        if (document.getElementById('modalNotifications').classList.contains('active')) openNotifications();
    });
    socket.on('connect', () => setTimeout(refreshNotifBadge, 1200));
    setTimeout(refreshNotifBadge, 2500);

    // ---------- tempo real ----------
    socket.on('feed_new_post', () => {
        const open = document.getElementById('feedScreen').classList.contains('active');
        if (open) document.getElementById('feedNewPill').style.display = 'block';
        else { const b = document.getElementById('feedBadge'); if (b) b.style.display = 'block'; }
    });
    socket.on('feed_new_comment', (d) => {
        const b = document.getElementById('feedBadge');
        if (b && !document.getElementById('feedScreen').classList.contains('active')) b.style.display = 'block';
    });
})();

// ==================== REELS (vídeos do feed em ecrã inteiro) ====================
// Desliza para cima/baixo para passar de vídeo (scroll-snap). Cada vídeo toca
// quando está no ecrã e pára quando sai. O som começa ligado (abriste com um
// toque); se o telemóvel não deixar, começa sem som e o botão 🔊 liga-o.
(function () {
    const R = { posts: [], loading: false, hasMore: true, muted: false, observer: null, scrollObserver: null };
    const icon = (n, s) => (window.uiIcon ? window.uiIcon(n, s) : '');
    const auth = (json) => Object.assign({ 'x-auth-token': APP.token || '' }, json ? { 'Content-Type': 'application/json' } : {});
    function reelHtml(p) {
        const total = Object.values(p.reactions || {}).reduce((a, b) => a + b, 0);
        return `<div class="reel" data-post-id="${p.id}">
            <video src="${escapeHtml(p.media.url)}" playsinline loop preload="metadata"></video>
            <div class="reel-info"><b>${escapeHtml(p.author.name)}</b>${p.text ? `<p>${escapeHtml(p.text)}</p>` : ''}</div>
            <div class="reel-actions">
                <button class="reel-like${p.myReaction ? ' reacted' : ''}" onclick="reelLike('${p.id}')">${icon('heart', 28) || '❤️'}<span>${total || ''}</span></button>
                <button class="reel-comment" onclick="openFeedComments('${p.id}')">${icon('comment', 28) || '💬'}<span>${p.commentCount || ''}</span></button>
            </div>
        </div>`;
    }
    function playVisible(video) {
        video.muted = R.muted;
        video.play().catch(() => { if (!video.muted) { R.muted = true; video.muted = true; updateSoundBtn(); video.play().catch(() => {}); } });
    }
    function updateSoundBtn() { const b = document.getElementById('reelsSoundBtn'); if (b) b.textContent = R.muted ? '🔇' : '🔊'; }
    function observe() {
        const root = document.getElementById('reelsList');
        if (!R.observer) {
            R.observer = new IntersectionObserver((entries) => entries.forEach(e => {
                const v = e.target;
                if (e.isIntersecting && e.intersectionRatio >= 0.7) playVisible(v); else { v.pause(); }
            }), { root, threshold: [0, 0.7] });
        }
        root.querySelectorAll('video:not([data-observed])').forEach(v => { v.dataset.observed = '1'; R.observer.observe(v); });
        // Carrega mais quando chega ao penúltimo vídeo.
        const reels = root.querySelectorAll('.reel');
        const target = reels[Math.max(0, reels.length - 2)];
        if (target && !target.dataset.loadTrigger) {
            target.dataset.loadTrigger = '1';
            if (!R.scrollObserver) R.scrollObserver = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) loadMore(); }, { root });
            R.scrollObserver.observe(target);
        }
    }
    async function loadMore() {
        if (R.loading || !R.hasMore) return;
        R.loading = true;
        try {
            const last = R.posts[R.posts.length - 1];
            const res = await fetch('/api/feed?type=video&limit=6' + (last ? '&before=' + encodeURIComponent(last.createdAt) : ''), { headers: auth() });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro');
            R.hasMore = !!data.hasMore;
            const list = document.getElementById('reelsList');
            data.posts.forEach(p => { R.posts.push(p); list.insertAdjacentHTML('beforeend', reelHtml(p)); });
            if (!R.posts.length) list.innerHTML = '<div class="reels-empty">Ainda não há vídeos.<br>Publica um vídeo no feed e ele aparece aqui. 🎬</div>';
            observe();
        } catch (e) {
            document.getElementById('reelsList').insertAdjacentHTML('beforeend', `<div class="reels-empty">⚠️ ${escapeHtml(e.message)}</div>`);
        }
        R.loading = false;
    }
    window.openReels = function () {
        R.posts = []; R.hasMore = true; R.muted = false;
        updateSoundBtn();
        document.getElementById('reelsList').innerHTML = '';
        document.getElementById('reelsScreen').style.display = 'block';
        document.querySelectorAll('#feedList video').forEach(v => v.pause());
        loadMore();
    };
    window.closeReels = function () {
        document.querySelectorAll('#reelsList video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
        document.getElementById('reelsScreen').style.display = 'none';
    };
    window.toggleReelsSound = function () {
        R.muted = !R.muted;
        updateSoundBtn();
        document.querySelectorAll('#reelsList video').forEach(v => { v.muted = R.muted; });
    };
    window.reelLike = async function (postId) {
        const p = R.posts.find(x => x.id === postId);
        if (!p) return;
        try {
            const res = await fetch(`/api/feed/${postId}/react`, { method: 'POST', headers: auth(true), body: JSON.stringify({ emoji: p.myReaction ? null : '❤️' }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            Object.assign(p, data.post);
            const btn = document.querySelector(`.reel[data-post-id="${postId}"] .reel-like`);
            const total = Object.values(p.reactions || {}).reduce((a, b) => a + b, 0);
            btn.classList.toggle('reacted', !!p.myReaction);
            btn.querySelector('span').textContent = total || '';
        } catch (e) { alert('⚠️ ' + (e.message || 'Erro')); }
    };
    window.__reelsState = R; // para os testes
})();
