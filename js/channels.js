// ==================== CANAIS PÚBLICOS ====================
// Como os Canais do WhatsApp: quem cria um canal publica; quem segue recebe as
// publicações (e uma notificação) e pode reagir. Servidor: /api/channels*
// (server.js, secção "CANAIS PÚBLICOS").
(function () {
    const CH = { current: null, reactions: ['👍', '❤️', '😂', '😮', '😢', '🙏'], photo: null };
    window.__channelsState = CH; // para os testes
    const $ = (id) => document.getElementById(id);
    const auth = (json) => Object.assign({ 'x-auth-token': APP.token || '' }, json ? { 'Content-Type': 'application/json' } : {});
    async function api(url, opts = {}) {
        const res = await fetch(url, opts);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Não foi possível ligar ao servidor.');
        return data;
    }
    function card(c) {
        const meta = `${c.followers} ${c.followers === 1 ? 'seguidor' : 'seguidores'}${c.mine ? ' · o teu canal' : ` · de ${escapeHtml(c.owner.name)}`}`;
        return `<button class="ch-card" data-channel="${c.id}" onclick="openChannel('${c.id}')"><span class="ch-emoji">${escapeHtml(c.emoji)}</span>
            <span class="ch-info"><b>${escapeHtml(c.name)}</b><small>${meta}</small>${c.description ? `<small class="ch-desc">${escapeHtml(c.description)}</small>` : ''}</span></button>`;
    }
    function section(title, list, empty) {
        return `<h4 class="ch-section">${title}</h4>` + (list.length ? list.map(card).join('') : `<p class="ch-empty">${empty}</p>`);
    }

    // ---------- lista ----------
    window.openChannelsScreen = function () {
        $('channelsScreen').classList.add('active');
        showLobby();
    };
    window.closeChannelsScreen = function () { $('channelsScreen').classList.remove('active'); CH.current = null; };
    function showLobby() {
        CH.current = null;
        $('channelsTitle').textContent = '📣 Canais';
        $('channelsBack').style.display = 'none';
        $('channelView').style.display = 'none';
        $('channelsLobby').style.display = 'block';
        loadLobby();
    }
    window.channelsBack = showLobby;
    async function loadLobby() {
        const box = $('channelsLists');
        box.innerHTML = '<p class="ch-empty">A carregar…</p>';
        try {
            const q = $('channelsSearch').value.trim();
            const d = await api('/api/channels' + (q ? '?q=' + encodeURIComponent(q) : ''), { headers: auth() });
            box.innerHTML = (d.mine.length ? section('Os meus canais', d.mine, '') : '')
                + section('A seguir', d.following, 'Ainda não segues nenhum canal.')
                + section(q ? 'Resultados' : 'Descobrir', d.discover, q ? 'Nenhum canal encontrado.' : 'Ainda não há outros canais. Cria o primeiro!');
        } catch (e) { box.innerHTML = `<p class="ch-empty">⚠️ ${escapeHtml(e.message)}</p>`; }
    }
    window.searchChannels = loadLobby;
    window.createChannel = async function () {
        const name = prompt('Nome do canal (ex.: Notícias de Guimarães):'); if (!name) return;
        const description = prompt('Descrição curta (opcional):', '') || '';
        const emoji = prompt('Emoji do canal:', '📣') || '📣';
        try {
            const d = await api('/api/channels', { method: 'POST', headers: auth(true), body: JSON.stringify({ name, description, emoji }) });
            openChannel(d.channel.id);
        } catch (e) { alert('⚠️ ' + e.message); }
    };

    // ---------- um canal ----------
    function postHtml(p) {
        const counts = CH.reactions.map(e => `<button class="ch-react${p.myReaction === e ? ' mine' : ''}" onclick="reactChannelPost('${p.id}','${e}')">${e}${p.reactions[e] ? ` <small>${p.reactions[e]}</small>` : ''}</button>`).join('');
        const media = p.media ? (p.media.type === 'video' ? `<video src="${escapeHtml(p.media.url)}" controls playsinline preload="metadata"></video>` : `<img src="${escapeHtml(p.media.url)}" alt="" loading="lazy">`) : '';
        const del = CH.current && CH.current.mine ? `<button class="ch-del" onclick="deleteChannelPost('${p.id}')" aria-label="Apagar">🗑️</button>` : '';
        return `<div class="ch-post" id="chpost-${p.id}">${del}${media}${p.text ? `<div class="ch-text">${escapeHtml(p.text).replace(/\n/g, '<br>')}</div>` : ''}
            <small class="ch-time">${escapeHtml(timeAgo(p.createdAt))}</small><div class="ch-reacts">${counts}</div></div>`;
    }
    function renderHead() {
        const c = CH.current;
        $('channelsTitle').textContent = `${c.emoji} ${c.name}`;
        $('chHead').innerHTML = `<div class="ch-head-emoji">${escapeHtml(c.emoji)}</div><b>${escapeHtml(c.name)}</b>
            <small>${c.followers} ${c.followers === 1 ? 'seguidor' : 'seguidores'} · de ${escapeHtml(c.owner.name)}</small>
            ${c.description ? `<p>${escapeHtml(c.description)}</p>` : ''}
            ${c.mine ? `<button class="btn-small" onclick="deleteChannel()">🗑️ Apagar canal</button>` : `<button class="btn-small ch-follow${c.following ? ' on' : ''}" id="chFollowBtn" onclick="toggleFollowChannel()">${c.following ? '✓ A seguir' : '➕ Seguir'}</button>`}`;
        $('chComposer').style.display = c.mine ? 'block' : 'none';
    }
    window.openChannel = async function (id) {
        $('channelsScreen').classList.add('active');
        $('channelsLobby').style.display = 'none';
        $('channelView').style.display = 'block';
        $('channelsBack').style.display = '';
        $('chPosts').innerHTML = '<p class="ch-empty">A carregar…</p>';
        try {
            const d = await api('/api/channels/' + encodeURIComponent(id), { headers: auth() });
            CH.current = d.channel;
            renderHead();
            $('chPosts').innerHTML = d.posts.length ? d.posts.map(postHtml).join('') : `<p class="ch-empty">${d.channel.mine ? 'Ainda não publicaste nada. Escreve a primeira mensagem para os teus seguidores!' : 'Este canal ainda não publicou nada.'}</p>`;
        } catch (e) { $('chPosts').innerHTML = `<p class="ch-empty">⚠️ ${escapeHtml(e.message)}</p>`; }
    };
    window.toggleFollowChannel = async function () {
        const c = CH.current; if (!c) return;
        try {
            const d = await api(`/api/channels/${c.id}/follow`, { method: c.following ? 'DELETE' : 'POST', headers: auth() });
            CH.current = d.channel; renderHead();
        } catch (e) { alert('⚠️ ' + e.message); }
    };
    window.reactChannelPost = async function (postId, emoji) {
        const c = CH.current; if (!c) return;
        try {
            const d = await api(`/api/channels/${c.id}/posts/${postId}/react`, { method: 'POST', headers: auth(true), body: JSON.stringify({ emoji }) });
            const el = $('chpost-' + postId); if (el) el.outerHTML = postHtml(d.post);
        } catch (e) { alert('⚠️ ' + e.message); }
    };
    window.deleteChannelPost = async function (postId) {
        const c = CH.current; if (!c || !confirm('Apagar esta publicação do canal?')) return;
        try { await api(`/api/channels/${c.id}/posts/${postId}`, { method: 'DELETE', headers: auth() }); const el = $('chpost-' + postId); if (el) el.remove(); }
        catch (e) { alert('⚠️ ' + e.message); }
    };
    window.deleteChannel = async function () {
        const c = CH.current; if (!c || !confirm(`Apagar o canal "${c.name}" e todas as publicações?`)) return;
        try { await api(`/api/channels/${c.id}`, { method: 'DELETE', headers: auth() }); showLobby(); }
        catch (e) { alert('⚠️ ' + e.message); }
    };
    window.pickChannelPhoto = function (input) {
        const f = input.files && input.files[0]; input.value = '';
        if (!f) return;
        if (!f.type.startsWith('image/')) { $('chStatus').textContent = '⚠️ Escolhe uma foto.'; return; }
        if (f.size > 10 * 1024 * 1024) { $('chStatus').textContent = '⚠️ Foto demasiado grande (máx. 10 MB).'; return; }
        CH.photo = f;
        $('chStatus').textContent = '📷 Foto pronta a enviar';
    };
    window.sendChannelPost = async function () {
        const c = CH.current; if (!c) return;
        const text = $('chText').value.trim();
        if (!text && !CH.photo) { $('chStatus').textContent = 'Escreve alguma coisa ou junta uma foto.'; return; }
        const btn = $('chSendBtn'); btn.disabled = true;
        try {
            let mediaUrl = null;
            if (CH.photo) {
                $('chStatus').textContent = 'A enviar a foto… 0%';
                mediaUrl = await window.nadioUploadToCloudinary(CH.photo, (pct) => { $('chStatus').textContent = `A enviar a foto… ${pct}%`; });
            }
            const d = await api(`/api/channels/${c.id}/posts`, { method: 'POST', headers: auth(true), body: JSON.stringify({ text, mediaUrl, mediaType: mediaUrl ? 'image' : null }) });
            $('chText').value = ''; CH.photo = null; $('chStatus').textContent = '';
            const list = $('chPosts');
            if (list.querySelector('.ch-empty')) list.innerHTML = '';
            list.insertAdjacentHTML('afterbegin', postHtml(d.post));
        } catch (e) { $('chStatus').textContent = '⚠️ ' + e.message; }
        btn.disabled = false;
    };
    // Publicação nova num canal que se está a ver: aparece logo no topo.
    socket.on('channel_post', (d) => {
        if (!CH.current || CH.current.id !== d.channelId || !$('channelsScreen').classList.contains('active')) return;
        const list = $('chPosts');
        if (list.querySelector('.ch-empty')) list.innerHTML = '';
        if (!$('chpost-' + d.post.id)) list.insertAdjacentHTML('afterbegin', postHtml(d.post));
    });
})();
