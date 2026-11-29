// ==================== SALAS DE ÁUDIO EM DIRETO ====================
// Conversa só de voz em grupo: algumas pessoas falam (até 6), as outras ouvem e
// podem levantar a mão ✋; quem criou a sala dá ou tira a palavra (toca na
// pessoa). Cada pessoa que fala envia o microfone por WebRTC diretamente a cada
// pessoa da sala (servidores TURN da app: getIceServers em js/app.js); o
// servidor só passa a sinalização (eventos aroom_* em server.js).
(function () {
    const A = { room: null, state: null, role: null, stream: null, muted: false, hand: false, out: new Map(), inn: new Map(), rooms: [] };
    window.__aroomState = A; // para os testes
    const $ = (id) => document.getElementById(id);

    // ---------- ecrã ----------
    window.openAudioRooms = function () {
        $('aroomScreen').classList.add('active');
        if (!A.room) showLobby();
    };
    window.closeAudioRooms = function () {
        if (A.room && !confirm(A.role && A.state && A.state.hostSocketId === socket.id ? 'Sair termina a sala para toda a gente. Continuar?' : 'Sair da sala?')) return;
        if (A.room) leaveRoom();
        $('aroomScreen').classList.remove('active');
    };
    function showLobby() {
        $('aroomLobby').style.display = 'block';
        $('aroomRoom').style.display = 'none';
        refreshRooms();
    }
    function renderRooms() {
        const box = $('aroomList');
        if (!box) return;
        box.innerHTML = A.rooms.length ? A.rooms.map(r => `<button class="aroom-card" onclick="joinAudioRoom('${r.id}')"><b>🎙️ ${escapeHtml(r.title)}</b>
            <small>${escapeHtml(r.host.name)} · ${r.count} ${r.count === 1 ? 'pessoa' : 'pessoas'}${r.speakers.length ? ' · a falar: ' + escapeHtml(r.speakers.slice(0, 3).join(', ')) : ''}</small></button>`).join('')
            : '<p class="ch-empty">Nenhuma sala aberta pelos teus contactos agora. Abre uma!</p>';
    }
    function refreshRooms() { socket.emit('aroom_list', {}, (res) => { A.rooms = (res && res.rooms) || []; renderRooms(); }); }
    socket.on('aroom_started', (info) => { if (!A.rooms.some(r => r.id === info.id)) A.rooms.unshift(info); renderRooms(); });
    socket.on('aroom_ended', (d) => {
        A.rooms = A.rooms.filter(r => r.id !== d.roomId); renderRooms();
        if (A.room === d.roomId) { cleanup(); setStatus('A sala terminou. 👋'); setTimeout(() => { setStatus(''); showLobby(); }, 2000); }
    });
    function setStatus(t) { const el = $('aroomStatus'); if (el) { el.textContent = t; el.style.display = t ? 'block' : 'none'; } }

    function renderRoom() {
        const s = A.state; if (!s) return;
        const me = socket.id;
        const isHost = s.hostSocketId === me;
        $('aroomTitle').textContent = s.title;
        $('aroomHost').textContent = 'Sala de ' + s.host.name;
        const person = (m) => `<button class="aroom-person${m.role === 'speaker' ? ' speaker' : ''}${m.socketId === me ? ' me' : ''}" data-sid="${m.socketId}" onclick="aroomPersonTap('${m.socketId}')">
            <span class="aroom-avatar">${m.avatarUrl ? `<img src="${escapeHtml(m.avatarUrl)}" alt="">` : escapeHtml((m.name || '?').charAt(0).toUpperCase())}${m.hand ? '<span class="aroom-hand">✋</span>' : ''}</span>
            <span class="aroom-name">${m.host ? '👑 ' : ''}${escapeHtml(m.socketId === me ? 'Tu' : m.name)}</span>
            ${m.role === 'speaker' ? `<span class="aroom-mic">${m.muted ? '🔇' : '🎙️'}</span>` : ''}</button>`;
        const speakers = s.members.filter(m => m.role === 'speaker');
        const listeners = s.members.filter(m => m.role !== 'speaker');
        $('aroomSpeakers').innerHTML = speakers.map(person).join('');
        $('aroomListeners').innerHTML = listeners.length ? listeners.map(person).join('') : '<p class="ch-empty">Ainda ninguém a ouvir.</p>';
        $('aroomListenersTitle').textContent = `A ouvir (${listeners.length})`;
        $('aroomMicBtn').style.display = A.role === 'speaker' ? '' : 'none';
        $('aroomMicBtn').textContent = A.muted ? '🔇 Microfone desligado' : '🎙️ Microfone ligado';
        $('aroomHandBtn').style.display = A.role === 'speaker' ? 'none' : '';
        $('aroomHandBtn').textContent = A.hand ? '✋ Baixar a mão' : '✋ Pedir para falar';
        $('aroomStepDownBtn').style.display = A.role === 'speaker' && !isHost ? '' : 'none';
        $('aroomLeaveBtn').textContent = isHost ? '⏹ Terminar sala' : '🚪 Sair';
        $('aroomHint').style.display = isHost ? '' : 'none';
    }
    socket.on('aroom_state', (s) => {
        if (!A.room || s.id !== A.room) return;
        A.state = s;
        const mine = s.members.find(m => m.socketId === socket.id);
        if (mine) { A.hand = mine.hand; }
        renderRoom();
    });
    socket.on('aroom_hand_raised', (d) => { if (A.room === d.roomId) { setStatus(`✋ ${d.name} quer falar — toca na pessoa para lhe dar a palavra.`); setTimeout(() => setStatus(''), 5000); } });

    // ---------- entrar / criar / sair ----------
    async function getMic() { return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
    function enterRoom(state, role) {
        A.room = state.id; A.state = state; A.role = role; A.hand = false;
        $('aroomScreen').classList.add('active');
        $('aroomLobby').style.display = 'none';
        $('aroomRoom').style.display = 'flex';
        setStatus('');
        renderRoom();
    }
    window.createAudioRoom = async function () {
        if (A.room) return;
        const title = prompt('Tema da sala (os teus contactos recebem um aviso):', 'Conversa com ' + (APP.user?.name || ''));
        if (title === null) return;
        try { A.stream = await getMic(); }
        catch (e) { alert('Não foi possível usar o microfone: ' + e.message); return; }
        A.muted = false;
        socket.emit('aroom_create', { title }, (res) => {
            if (!res || res.error) { alert('⚠️ ' + ((res && res.error) || 'Não foi possível abrir a sala.')); stopMic(); return; }
            enterRoom(res.state, 'speaker');
        });
    };
    window.joinAudioRoom = function (roomId) {
        if (A.room === roomId) { openAudioRooms(); return; }
        if (A.room) leaveRoom();
        socket.emit('aroom_join', { roomId }, (res) => {
            if (!res || res.error) { alert('⚠️ ' + ((res && res.error) || 'Não foi possível entrar na sala.')); return; }
            enterRoom(res.state, 'listener');
        });
    };
    function stopMic() { if (A.stream) A.stream.getTracks().forEach(t => t.stop()); A.stream = null; }
    function closePc(pc) { try { pc && pc.close(); } catch (e) {} }
    function cleanup() {
        A.out.forEach(closePc); A.out.clear();
        A.inn.forEach((pc, sid) => { closePc(pc); removeAudio(sid); }); A.inn.clear();
        stopMic();
        A.room = null; A.state = null; A.role = null; A.hand = false;
    }
    function leaveRoom() {
        if (!A.room) return;
        const isHost = A.state && A.state.hostSocketId === socket.id;
        socket.emit(isHost ? 'aroom_end' : 'aroom_leave', { roomId: A.room });
        cleanup();
    }
    window.aroomLeave = function () {
        const isHost = A.state && A.state.hostSocketId === socket.id;
        if (isHost && !confirm('Terminar a sala para toda a gente?')) return;
        leaveRoom(); showLobby();
    };

    // ---------- controlos ----------
    window.aroomToggleMic = function () {
        if (A.role !== 'speaker' || !A.stream) return;
        A.muted = !A.muted;
        A.stream.getAudioTracks().forEach(t => { t.enabled = !A.muted; });
        socket.emit('aroom_mute', { roomId: A.room, muted: A.muted });
        renderRoom();
    };
    window.aroomToggleHand = function () {
        if (!A.room || A.role === 'speaker') return;
        A.hand = !A.hand;
        socket.emit('aroom_hand', { roomId: A.room, up: A.hand });
        renderRoom();
    };
    window.aroomStepDown = function () { if (A.room) socket.emit('aroom_set_role', { roomId: A.room, socketId: socket.id, role: 'listener' }); };
    window.aroomPersonTap = function (sid) {
        const s = A.state; if (!s || s.hostSocketId !== socket.id || sid === socket.id) return;
        const m = s.members.find(x => x.socketId === sid); if (!m) return;
        const role = m.role === 'speaker' ? 'listener' : 'speaker';
        if (!confirm(role === 'speaker' ? `Dar a palavra a ${m.name}?` : `Tirar a palavra a ${m.name}?`)) return;
        socket.emit('aroom_set_role', { roomId: A.room, socketId: sid, role }, (res) => { if (res && res.error) alert('⚠️ ' + res.error); });
    };
    socket.on('aroom_role', async (d) => {
        if (d.roomId !== A.room) return;
        if (d.role === 'speaker') {
            try { A.stream = await getMic(); }
            catch (e) { alert('Não foi possível usar o microfone: ' + e.message); socket.emit('aroom_set_role', { roomId: A.room, socketId: socket.id, role: 'listener' }); return; }
            A.role = 'speaker'; A.muted = false; A.hand = false;
            setStatus('🎙️ Agora podes falar!'); setTimeout(() => setStatus(''), 3000);
            d.peers.forEach(offerTo);
        } else {
            A.role = 'listener';
            A.out.forEach(closePc); A.out.clear();
            stopMic();
        }
        renderRoom();
    });

    // ---------- áudio (WebRTC) ----------
    // Cada ligação vai num só sentido: de quem fala (A.out) para quem ouve (A.inn).
    async function offerTo(peer) {
        if (A.role !== 'speaker' || !A.stream || !A.room) return;
        closePc(A.out.get(peer));
        const roomId = A.room;
        const pc = new RTCPeerConnection(await getIceServers());
        A.out.set(peer, pc);
        A.stream.getAudioTracks().forEach(t => pc.addTrack(t, A.stream));
        pc.onicecandidate = (e) => { if (e.candidate) socket.emit('aroom_signal', { roomId, to: peer, data: { dir: 'toListener', candidate: e.candidate } }); };
        const offer = await pc.createOffer({ offerToReceiveAudio: false });
        await pc.setLocalDescription(offer);
        socket.emit('aroom_signal', { roomId, to: peer, data: { dir: 'toListener', sdp: pc.localDescription } });
    }
    socket.on('aroom_connect', (d) => { if (d.roomId === A.room) offerTo(d.peer); });
    function removeAudio(sid) { const el = document.getElementById('aroomAudio_' + sid); if (el) { el.srcObject = null; el.remove(); } }
    socket.on('aroom_signal', async (d) => {
        if (d.roomId !== A.room) return;
        const data = d.data || {};
        if (data.dir === 'toListener') {
            if (data.sdp && data.sdp.type === 'offer') {
                closePc(A.inn.get(d.from));
                const roomId = A.room;
                const pc = new RTCPeerConnection(await getIceServers());
                A.inn.set(d.from, pc);
                pc.ontrack = (e) => {
                    let el = document.getElementById('aroomAudio_' + d.from);
                    if (!el) { el = document.createElement('audio'); el.id = 'aroomAudio_' + d.from; el.autoplay = true; el.setAttribute('playsinline', ''); $('aroomAudios').appendChild(el); }
                    el.srcObject = e.streams[0] || new MediaStream([e.track]);
                    el.play().catch(() => setStatus('Toca no ecrã para ouvir 🔊'));
                };
                pc.onicecandidate = (e) => { if (e.candidate) socket.emit('aroom_signal', { roomId, to: d.from, data: { dir: 'toSpeaker', candidate: e.candidate } }); };
                await pc.setRemoteDescription(data.sdp);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                socket.emit('aroom_signal', { roomId, to: d.from, data: { dir: 'toSpeaker', sdp: pc.localDescription } });
            } else if (data.candidate && A.inn.get(d.from)) A.inn.get(d.from).addIceCandidate(data.candidate).catch(() => {});
        } else if (data.dir === 'toSpeaker') {
            const pc = A.out.get(d.from); if (!pc) return;
            if (data.sdp && data.sdp.type === 'answer') await pc.setRemoteDescription(data.sdp).catch(() => {});
            else if (data.candidate) pc.addIceCandidate(data.candidate).catch(() => {});
        }
    });
    socket.on('aroom_speaker_stopped', (d) => {
        if (d.roomId !== A.room || d.socketId === socket.id) return;
        closePc(A.inn.get(d.socketId)); A.inn.delete(d.socketId); removeAudio(d.socketId);
    });
    socket.on('aroom_member_left', (d) => {
        if (d.roomId !== A.room) return;
        closePc(A.out.get(d.socketId)); A.out.delete(d.socketId);
        closePc(A.inn.get(d.socketId)); A.inn.delete(d.socketId); removeAudio(d.socketId);
    });
    document.addEventListener('click', () => { document.querySelectorAll('#aroomAudios audio').forEach(a => { if (a.paused) a.play().catch(() => {}); }); });
})();
