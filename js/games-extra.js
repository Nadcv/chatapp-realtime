// ==================== 4 EM LINHA E QUIZ (jogos dentro da conversa) ====================
// Juntam-se aos jogos que já existiam (Galo, Damas, UNO, Xadrez, Forca). O jogo
// é criado pelo servidor ('start_chat_game') e cada jogada é validada lá
// ('chat_game_move'); a mensagem atualiza-se com 'game_updated' (js/app.js).
(function () {
    function currentChat() { return APP.chats.find(c => c.id === APP.currentChatId); }
    function start(type) {
        const chat = currentChat();
        if (!chat || (chat.type !== 'user' && chat.type !== 'group')) return;
        closeModal('modalGameChooser');
        if (chat.type === 'group') { openOpponentPickerModal(type); return; }
        socket.emit('start_chat_game', { chatId: APP.currentChatId, type, players: [APP.user.phone, chat.phone] });
    }
    window.startConnect4 = () => start('connect4');
    window.startQuiz = () => start('quiz');

    // ---------- 4 em Linha ----------
    window.renderConnect4 = function (msg) {
        const g = msg.game;
        const me = APP.user.phone;
        const myMark = g.players[0] === me ? 'X' : (g.players[1] === me ? 'O' : null);
        const disc = (m) => (m === 'X' ? '🔴' : '🟡');
        const who = (mark) => nameForPhone(mark === 'X' ? g.players[0] : g.players[1]);
        let status;
        if (g.winner === 'draw') status = '🤝 Empate!';
        else if (g.winner) status = g.winner === myMark ? '🎉 Ganhaste!' : `😅 ${escapeHtml(who(g.winner))} ganhou!`;
        else if (!myMark) status = `Vez de ${escapeHtml(who(g.turn))} (só a ver)`;
        else status = (g.turn === myMark ? 'A tua vez — toca numa coluna' : `Vez de ${escapeHtml(who(g.turn))}`) + ` (és ${disc(myMark)})`;
        const canPlay = !g.winner && myMark && g.turn === myMark;
        let cells = '';
        for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
            const v = g.board[r * 7 + c];
            const full = !!g.board[c];
            cells += `<div class="c4-cell${g.last === r * 7 + c ? ' last' : ''}" data-col="${c}" ${canPlay && !full ? `onclick="connect4Drop('${msg.id}',${c})"` : ''} style="cursor:${canPlay && !full ? 'pointer' : 'default'}">${v ? disc(v) : ''}</div>`;
        }
        return `<div class="c4-game"><div style="font-size:12px;margin-bottom:6px;">🔴 4 em Linha — ${status}</div><div class="c4-board">${cells}</div></div>`;
    };
    window.connect4Drop = function (messageId, col) {
        if (APP.currentChatId) socket.emit('chat_game_move', { chatId: APP.currentChatId, messageId, col });
    };

    // ---------- Quiz ----------
    window.renderQuiz = function (msg) {
        const g = msg.game;
        const me = APP.user.phone;
        const playing = g.players.includes(me);
        const total = g.questions.length;
        const names = g.players.map(p => nameForPhone(p));
        if (g.winner) {
            const myIdx = g.players.indexOf(me);
            const winnerText = g.winner === 'draw' ? '🤝 Empate!' : ((g.winner === 'X' ? 0 : 1) === myIdx ? '🎉 Ganhaste!' : `🏆 ${escapeHtml(names[g.winner === 'X' ? 0 : 1])} ganhou!`);
            const rows = g.questions.map((q, i) => {
                const marks = g.players.map(p => (g.answers[p][i] === g.correct[i] ? '✅' : '❌')).join(' ');
                return `<div class="quiz-review"><b>${i + 1}.</b> ${escapeHtml(q.q)}<br><small>✔ ${escapeHtml(q.o[g.correct[i]])} · ${marks}</small></div>`;
            }).join('');
            return `<div class="quiz-game"><div class="quiz-head">🧠 Quiz — ${winnerText}</div>
                <div class="quiz-score">${escapeHtml(names[0])}: <b>${g.scores[g.players[0]]}</b>/${total} · ${escapeHtml(names[1])}: <b>${g.scores[g.players[1]]}</b>/${total}</div>${rows}</div>`;
        }
        const progress = g.players.map((p, i) => `${escapeHtml(names[i])}: ${g.progress[p]}/${total}`).join(' · ');
        if (!playing) return `<div class="quiz-game"><div class="quiz-head">🧠 Quiz (só a ver)</div><div class="quiz-score">${progress}</div></div>`;
        const done = g.progress[me];
        if (done >= total) return `<div class="quiz-game"><div class="quiz-head">🧠 Quiz — respondeste a tudo!</div><div class="quiz-score">${progress}</div><small>À espera do adversário para ver os resultados…</small></div>`;
        const q = g.questions[done];
        return `<div class="quiz-game"><div class="quiz-head">🧠 Quiz — pergunta ${done + 1} de ${total}</div>
            <div class="quiz-q">${escapeHtml(q.q)}</div>
            <div class="quiz-options">${q.o.map((o, i) => `<button class="quiz-opt" onclick="quizAnswer('${msg.id}',${i})">${escapeHtml(o)}</button>`).join('')}</div>
            <div class="quiz-score">${progress}</div></div>`;
    };
    window.quizAnswer = function (messageId, choice) {
        if (!APP.currentChatId) return;
        document.querySelectorAll('.quiz-opt').forEach(b => { b.disabled = true; });
        socket.emit('chat_game_move', { chatId: APP.currentChatId, messageId, choice });
    };
})();
