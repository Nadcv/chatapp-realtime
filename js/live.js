// ==================== DIRETOS DOS UTILIZADORES ====================
// Quem faz o direto transmite a câmara para os seus contactos. Cada pessoa que
// vê recebe o vídeo por uma ligação WebRTC direta com quem transmite (o servidor
// só passa a sinalização — eventos live_* em server.js — mais o chat e os
// corações). Usa os servidores TURN da app (getIceServers em js/app.js), para
// funcionar também em dados móveis. Máximo de 15 pessoas a ver ao mesmo tempo.
(function () {
    const LIVE = { role: null, live: null, stream: null, pcs: new Map(), pc: null, facing: 'user', micOn: true, lives: [] };
    window.__liveState = LIVE; // para os testes
    const $ = (id) => document.getElementById(id);

    // ---------- lista de diretos no feed ----------
    function renderLiveList() {
        const box = $('feedLives');
        if (!box) return;
        box.innerHTML = LIVE.lives.map(l => `<button class="live-chip" onclick="joinLive('${l.id}')"><span class="live-dot"></span>${escapeHtml(l.host.name)} <small>👁 ${l.viewers}</small></button>`).join('');
    }
    function refreshLiveList() {
        socket.emit('live_list', {}, (res) => { LIVE.lives = (res && res.lives) || []; renderLiveList(); });
    }
    window.refreshLiveList = refreshLiveList;
    socket.on('live_started', (info) => {
        if (!LIVE.lives.some(l => l.id === info.id)) LIVE.lives.unshift(info);
        renderLiveList();
    });
    socket.on('live_ended', (d) => {
        LIVE.lives = LIVE.lives.filter(l => l.id !== d.liveId);
        renderLiveList();
        if (LIVE.role === 'viewer' && LIVE.live && LIVE.live.id === d.liveId) {
            setStatus('O direto terminou. 👋');
            closePeer(LIVE.pc); LIVE.pc = null;
            setTimeout(closeLiveScreen, 2500);
        }
    });
    socket.on('connect', () => setTimeout(refreshLiveList, 1500));
    if (typeof window.openFeedScreen === 'function') {
        const orig = window.openFeedScreen;
        window.openFeedScreen = function () { const r = orig.apply(this, arguments); refreshLiveList(); return r; };
    }

    // ---------- ecrã do direto ----------
    function openLiveScreen(title, role) {
        $('liveTitle').textContent = title;
        $('liveChat').innerHTML = '';
        $('liveViewers').textContent = '👁 0';
        $('liveScreen').style.display = 'block';
        $('liveFlipBtn').style.display = role === 'host' ? '' : 'none';
        $('liveMicBtn').style.display = role === 'host' ? '' : 'none';
        setStatus('');
    }
    function closeLiveScreen() {
        $('liveScreen').style.display = 'none';
        const v = $('liveVideo'); v.srcObject = null;
        LIVE.role = null; LIVE.live = null;
    }
    function setStatus(text) { const el = $('liveStatus'); el.textContent = text; el.style.display = text ? 'block' : 'none'; }
    function addChat(name, text, host) {
        const box = $('liveChat');
        const div = document.createElement('div');
        div.className = 'live-chat-msg' + (host ? ' host' : '');
        div.innerHTML = `<b>${escapeHtml(name)}</b> ${escapeHtml(text)}`;
        box.appendChild(div);
        while (box.children.length > 30) box.firstChild.remove();
        box.scrollTop = box.scrollHeight;
    }
    function floatHeart() {
        const h = document.createElement('span');
        h.className = 'live-heart';
        h.textContent = ['❤️', '💜', '💖', '🧡'][Math.floor(Math.random() * 4)];
        h.style.left = (10 + Math.random() * 40) + 'px';
        $('liveHearts').appendChild(h);
        setTimeout(() => h.remove(), 2200);
    }
    function closePeer(pc) { try { pc && pc.close(); } catch (e) {} }

    // ---------- quem transmite ----------
    async function getCamera() {
        return navigator.mediaDevices.getUserMedia({ video: { facingMode: LIVE.facing, width: { ideal: 720 }, height: { ideal: 1280 } }, audio: true });
    }
    window.startLive = async function () {
        if (LIVE.role) return;
        const title = prompt('Título do direto (os teus contactos recebem um aviso):', 'Direto de ' + (APP.user?.name || ''));
        if (title === null) return;
        try { LIVE.stream = await getCamera(); }
        catch (e) { alert('Não foi possível usar a câmara/microfone: ' + e.message); return; }
        socket.emit('live_start', { title }, (res) => {
            if (!res || res.error) { alert('⚠️ ' + ((res && res.error) || 'Não foi possível começar o direto.')); stopStream(); return; }
            LIVE.role = 'host'; LIVE.live = res.live; LIVE.micOn = true;
            openLiveScreen(res.live.title, 'host');
            const v = $('liveVideo'); v.muted = true; v.srcObject = LIVE.stream; v.play().catch(() => {});
            setStatus('Estás em direto! À espera de quem queira ver…');
            setTimeout(() => setStatus(''), 4000);
        });
    };
    function stopStream() { if (LIVE.stream) LIVE.stream.getTracks().forEach(t => t.stop()); LIVE.stream = null; }
    socket.on('live_viewer_joined', async (d) => {
        if (LIVE.role !== 'host' || !LIVE.live || d.liveId !== LIVE.live.id) return;
        const pc = new RTCPeerConnection(await getIceServers());
        LIVE.pcs.set(d.viewerSocketId, pc);
        LIVE.stream.getTracks().forEach(t => pc.addTrack(t, LIVE.stream));
        pc.onicecandidate = (e) => { if (e.candidate) socket.emit('live_signal', { liveId: LIVE.live.id, to: d.viewerSocketId, data: { candidate: e.candidate } }); };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('live_signal', { liveId: LIVE.live.id, to: d.viewerSocketId, data: { sdp: pc.localDescription } });
        addChat('🟢', `${d.name} entrou`, false);
    });
    socket.on('live_viewer_left', (d) => {
        const pc = LIVE.pcs.get(d.viewerSocketId);
        closePeer(pc); LIVE.pcs.delete(d.viewerSocketId);
    });
    window.flipLiveCamera = async function () {
        if (LIVE.role !== 'host') return;
        LIVE.facing = LIVE.facing === 'user' ? 'environment' : 'user';
        try {
            const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: LIVE.facing }, audio: false });
            const newTrack = s.getVideoTracks()[0];
            const old = LIVE.stream.getVideoTracks()[0];
            LIVE.stream.removeTrack(old); old.stop(); LIVE.stream.addTrack(newTrack);
            LIVE.pcs.forEach(pc => pc.getSenders().filter(x => x.track && x.track.kind === 'video').forEach(x => x.replaceTrack(newTrack)));
            $('liveVideo').srcObject = LIVE.stream;
        } catch (e) { alert('Não foi possível trocar de câmara.'); }
    };
    window.toggleLiveMic = function () {
        LIVE.micOn = !LIVE.micOn;
        (LIVE.stream?.getAudioTracks() || []).forEach(t => { t.enabled = LIVE.micOn; });
        $('liveMicBtn').textContent = LIVE.micOn ? '🎙️' : '🔇';
    };

    // ---------- quem vê ----------
    window.joinLive = function (liveId) {
        if (LIVE.role === 'host') return alert('Estás a fazer um direto.');
        if (LIVE.role === 'viewer') leaveLive();
        socket.emit('live_join', { liveId }, (res) => {
            if (!res || res.error) { alert('⚠️ ' + ((res && res.error) || 'Não foi possível entrar no direto.')); return; }
            LIVE.role = 'viewer'; LIVE.live = res.live;
            openLiveScreen(`${res.live.host.name} · ${res.live.title}`, 'viewer');
            setStatus('A ligar ao direto…');
        });
    };
    function leaveLive() {
        if (LIVE.role !== 'viewer' || !LIVE.live) return;
        socket.emit('live_leave', { liveId: LIVE.live.id });
        closePeer(LIVE.pc); LIVE.pc = null;
    }
    socket.on('live_signal', async (d) => {
        if (!LIVE.live || d.liveId !== LIVE.live.id) return;
        if (LIVE.role === 'viewer') {
            if (d.data.sdp && d.data.sdp.type === 'offer') {
                closePeer(LIVE.pc);
                const pc = LIVE.pc = new RTCPeerConnection(await getIceServers());
                pc.ontrack = (e) => {
                    const v = $('liveVideo');
                    if (v.srcObject !== e.streams[0]) { v.srcObject = e.streams[0]; v.muted = false; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); setStatus('Toca no ecrã para ligar o som 🔊'); }); }
                    setStatus('');
                };
                pc.onicecandidate = (e) => { if (e.candidate) socket.emit('live_signal', { liveId: LIVE.live.id, to: d.from, data: { candidate: e.candidate } }); };
                await pc.setRemoteDescription(d.data.sdp);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                socket.emit('live_signal', { liveId: LIVE.live.id, to: d.from, data: { sdp: pc.localDescription } });
            } else if (d.data.candidate && LIVE.pc) {
                LIVE.pc.addIceCandidate(d.data.candidate).catch(() => {});
            }
        } else if (LIVE.role === 'host') {
            const pc = LIVE.pcs.get(d.from);
            if (!pc) return;
            if (d.data.sdp && d.data.sdp.type === 'answer') await pc.setRemoteDescription(d.data.sdp);
            else if (d.data.candidate) pc.addIceCandidate(d.data.candidate).catch(() => {});
        }
    });
    document.addEventListener('click', (e) => {
        const v = $('liveVideo');
        if (LIVE.role === 'viewer' && v && v.muted && e.target === v) { v.muted = false; v.play().catch(() => {}); setStatus(''); }
    });

    // ---------- chat, corações, contadores ----------
    window.sendLiveChat = function () {
        const input = $('liveChatInput');
        const text = input.value.trim();
        if (!text || !LIVE.live) return;
        socket.emit('live_chat', { liveId: LIVE.live.id, text });
        input.value = '';
    };
    window.sendLiveHeart = function () { if (LIVE.live) socket.emit('live_heart', { liveId: LIVE.live.id }); };
    socket.on('live_chat', (d) => { if (LIVE.live && d.liveId === LIVE.live.id) addChat(d.name, d.text, d.host); });
    socket.on('live_heart', (d) => { if (LIVE.live && d.liveId === LIVE.live.id) floatHeart(); });
    socket.on('live_stats', (d) => { if (LIVE.live && d.liveId === LIVE.live.id) $('liveViewers').textContent = '👁 ' + d.viewers; });

    // ---------- sair / terminar ----------
    window.leaveOrEndLive = function () {
        if (LIVE.role === 'host') {
            if (!confirm('Terminar o direto?')) return;
            socket.emit('live_end', { liveId: LIVE.live.id });
            LIVE.pcs.forEach(closePeer); LIVE.pcs.clear();
            stopStream();
        } else leaveLive();
        closeLiveScreen();
    };
})();
