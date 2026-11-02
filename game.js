// Dungeon Delve — screens for playing on one device or in an online room.
// The rules live in rules.js, the computer players in bots.js and the
// networking in online.js; this file only draws the game and reacts to clicks.
//
// Every screen is drawn from a "view" (GG.publicView), never the full game,
// so local, host and guest devices all show exactly the same things.

(function () {
  'use strict';

  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');
  const BOT_DELAY = 800;

  // Put image paths here when card art is ready, e.g. dragon: 'art/dragon.png'.
  // Keys: '1' to '12', potion, bless, nat20, back.
  const CARD_ART = {};

  const BOT_NAMES = ['Grimbold', 'Elowen', 'Thrak', 'Seraphine', 'Pip', 'Morwen', 'Bramble'];

  let mode = null;    // 'local', 'host' or 'guest'
  let game = null;    // the full rules state (local and host only)
  let view = null;    // what this device may see
  let mySeat = null;  // online: which player this device is
  let focus = null;   // local: whose dungeon is shown large
  let room = null;    // online connection from Net
  let lobby = null;   // online: { code, seats }
  let ui = { tab: null, message: '' };
  let botTimer = null;

  // ---------- Small helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = (i) => esc(view.players[i].name);
  const humans = () => view.players.map((p, i) => (p.isBot ? -1 : i)).filter((i) => i >= 0);
  const fmt = (v) => (v < 0 ? '−' + -v : String(v));
  const isHttp = () => location.protocol.startsWith('http');

  function load(key, fallback, storage = localStorage) {
    try {
      const v = JSON.parse(storage.getItem('dungeondelve.' + key));
      return v === null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function save(key, value, storage = localStorage) {
    try { storage.setItem('dungeondelve.' + key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
  }

  // Identifies this browser tab to the host, so a refreshed tab gets its seat back.
  const clientId = load('clientId', null, sessionStorage) || Math.random().toString(36).slice(2, 12);
  save('clientId', clientId, sessionStorage);

  let seats = load('seats', null) || [{ name: 'Player 1', isBot: false }, { name: 'Grimbold', isBot: true }];
  let options = Object.assign({ dungeonSize: 6, floors: 9, riskyFinish: false }, load('options', {}));
  let teaching = load('teaching', true);
  let onlineName = load('name', '');
  let joinCode = (new URLSearchParams(location.search).get('room') || load('lastRoom', '', sessionStorage) || '').toUpperCase();

  function cardHtml(card, { extraClass = '', attrs = '' } = {}) {
    const key = card.type === 'number' ? String(card.value) : card.type;
    const art = CARD_ART[key] ? `<img class="art-img" src="${esc(CARD_ART[key])}" alt="">` : '';
    const icon = card.type === 'potion' ? '🧪' : card.type === 'bless' ? '✨' : card.type === 'nat20' ? '🎲' : GG.MONSTERS[card.value].icon;
    const band = card.value <= 0 ? 'great' : card.value <= 4 ? 'low' : card.value <= 8 ? 'mid' : 'high';
    return `<div class="card face v-${band} t-${card.type} ${extraClass}" ${attrs} title="${esc(GG.cardLabel(card))}">
      ${art}
      <span class="val tl">${fmt(card.value)}</span>
      <div class="icon">${icon}</div>
      <div class="title">${esc(GG.cardName(card))}</div>
      <span class="val br">${fmt(card.value)}</span>
    </div>`;
  }

  function backHtml({ extraClass = '', attrs = '' } = {}) {
    const art = CARD_ART.back ? `<img class="art-img" src="${esc(CARD_ART.back)}" alt="">` : '';
    return `<div class="card back ${extraClass}" ${attrs}>${art}<div class="icon">🚪</div></div>`;
  }

  function showOverlay(html) {
    overlay.innerHTML = `<div class="panel">${html}</div>`;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  }

  function optionsHtml(editable) {
    if (!editable) {
      return `<p class="small">${options.dungeonSize}-card dungeons · ${options.floors} floor${options.floors === 1 ? '' : 's'}${options.riskyFinish ? ' · Risky finish' : ''}</p>`;
    }
    const sel = (v, cur) => (v === cur ? 'selected' : '');
    return `
      <div class="options">
        <label>Dungeon
          <select data-opt="dungeonSize">
            <option value="6" ${sel(6, options.dungeonSize)}>6 cards (2 rows)</option>
            <option value="9" ${sel(9, options.dungeonSize)}>9 cards (3 rows)</option>
            <option value="12" ${sel(12, options.dungeonSize)}>12 cards (3 rows of 4)</option>
          </select>
        </label>
        <label>Floors
          <select data-opt="floors">
            ${[1, 3, 6, 9].map((h) => `<option value="${h}" ${sel(h, options.floors)}>${h}</option>`).join('')}
          </select>
        </label>
        <label class="check"><input type="checkbox" data-opt="riskyFinish" ${options.riskyFinish ? 'checked' : ''}>
          Risky finish (opening every door first without the lowest score doubles your points)</label>
      </div>`;
  }

  // ---------- Setup screen ----------

  function renderSetup(error = '') {
    resetGame();
    const tab = ui.tab || (joinCode ? 'online' : 'local');
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo">🐉 Dungeon Delve</h1>
        <p class="tagline">Explore a dungeon of hidden rooms and face the weakest monsters. Line up a column of the same monster to slay it!</p>
        <div class="tabs">
          <button class="tab ${tab === 'local' ? 'on' : ''}" data-do="tab" data-tab="local">📱 This device</button>
          <button class="tab ${tab === 'online' ? 'on' : ''}" data-do="tab" data-tab="online">🌐 Online room</button>
        </div>
        ${tab === 'local' ? localSetupHtml() : onlineSetupHtml()}
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="link" data-do="rules">How to play</button>
        <a class="home-link" href="https://brodiegames.netlify.app/">🌙 Back to Game Night</a>
      </div>`;
  }

  function localSetupHtml() {
    return `
      <p class="small">Pass one device around. Add computer adventurers to fill the party.</p>
      <div class="seats">
        ${seats.map((s, i) => `
          <div class="seat">
            <input data-name="${i}" value="${esc(s.name)}" maxlength="16" aria-label="Player ${i + 1} name">
            <button class="toggle ${s.isBot ? 'bot' : 'human'}" data-do="toggleSeat" data-i="${i}">${s.isBot ? '🤖 Computer' : '🙂 Person'}</button>
            <button class="icon-btn" data-do="removeSeat" data-i="${i}" ${seats.length <= 2 ? 'disabled' : ''} aria-label="Remove">✕</button>
          </div>`).join('')}
      </div>
      <div class="row">
        <button class="secondary" data-do="addSeat" data-bot="0" ${seats.length >= 8 ? 'disabled' : ''}>+ Person</button>
        <button class="secondary" data-do="addSeat" data-bot="1" ${seats.length >= 8 ? 'disabled' : ''}>+ Computer</button>
      </div>
      ${optionsHtml(true)}
      <label class="check"><input type="checkbox" data-teaching ${teaching ? 'checked' : ''}> Teaching mode (hints and explanations)</label>
      <button class="primary big" data-do="startLocal">Enter the dungeon!</button>`;
  }

  function onlineSetupHtml() {
    if (!Net.available()) {
      return '<p class="error">Online play needs an internet connection. Connect and reload the page.</p>';
    }
    return `
      <p class="small">Everyone plays on their own phone or computer.</p>
      <div class="field">
        <label for="online-name">Your name</label>
        <input id="online-name" data-online-name value="${esc(onlineName)}" maxlength="16" placeholder="Your name">
      </div>
      <button class="primary big" data-do="createRoom">Create a room</button>
      <div class="divider"><span>or join a friend's room</span></div>
      <div class="join-row">
        <input data-join-code value="${esc(joinCode)}" maxlength="4" placeholder="CODE" aria-label="Room code" autocapitalize="characters">
        <button class="primary" data-do="joinRoom">Join</button>
      </div>`;
  }

  function startLocal() {
    seats.forEach((s, i) => { s.name = s.name.trim() || (s.isBot ? 'Bot' : `Player ${i + 1}`); });
    if (!seats.some((s) => !s.isBot)) return renderSetup('At least one person needs to play.');
    save('seats', seats);
    resetGame();
    mode = 'local';
    game = GG.createGame({ players: seats, ...options });
    refresh();
  }

  // ---------- Online rooms ----------

  function cleanName(name) {
    return (name || '').trim().slice(0, 16) || 'Adventurer';
  }

  function uniqueName(name) {
    const used = new Set(lobby.seats.map((s) => s.name));
    if (!used.has(name)) return name;
    for (let k = 2; ; k++) if (!used.has(`${name} ${k}`)) return `${name} ${k}`;
  }

  function connecting(text) {
    showOverlay(`<div class="pass"><div class="pass-icon spin">🌀</div><h2>${esc(text)}</h2>
      <button class="link" data-do="menu">Cancel</button></div>`);
  }

  function createRoom() {
    onlineName = cleanName(onlineName);
    save('name', onlineName);
    connecting('Opening a room…');
    Net.host({
      onConnect() { /* wait for the guest to say hello */ },
      onMessage: hostReceive,
      onDisconnect: hostLostGuest,
      onError(text) { ui.message = text; },
    }).then((r) => {
      if (mode !== null || !overlay.querySelector('.spin')) return r.close(); // cancelled while opening
      room = r;
      mode = 'host';
      mySeat = 0;
      lobby = { code: r.code, seats: [{ name: onlineName, kind: 'host', connected: true }] };
      renderLobby();
    }).catch((e) => renderSetup(e.message));
  }

  function joinRoom(code) {
    code = (code || '').trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return renderSetup('Room codes are 4 letters.');
    onlineName = cleanName(onlineName);
    save('name', onlineName);
    joinCode = code;
    connecting(`Joining room ${code}…`);
    Net.join(code, { onMessage: guestReceive, onClose: guestLostHost }).then((r) => {
      if (mode !== null || !overlay.querySelector('.spin')) return r.close(); // cancelled while joining
      room = r;
      mode = 'guest';
      lobby = { code, seats: [] };
      save('lastRoom', code, sessionStorage);
      room.send({ t: 'hello', name: onlineName, clientId });
    }).catch((e) => renderSetup(e.message));
  }

  // --- Host side ---

  function hostReceive(conn, msg) {
    if (!msg || mode !== 'host') return;
    if (msg.t === 'hello') return hostHello(conn, msg);
    if (msg.t === 'act' && game) {
      const seat = lobby.seats.findIndex((s) => s.conn === conn);
      if (seat < 0 || game.players[seat].isBot) return;
      try { GG.act(game, seat, msg.action); } catch (e) { return room.send(conn, { t: 'actError', text: e.message }); }
      refresh();
    }
  }

  function hostHello(conn, msg) {
    let seat = lobby.seats.findIndex((s) => s.kind === 'guest' && s.clientId === msg.clientId);
    if (seat >= 0) {
      // A returning player: give them their seat (and their cards) back.
      Object.assign(lobby.seats[seat], { conn, connected: true });
      if (game && lobby.seats[seat].takenOver) {
        game.players[seat].isBot = false;
        lobby.seats[seat].takenOver = false;
      }
    } else {
      const reject = (text) => { room.send(conn, { t: 'error', text }); setTimeout(() => conn.close(), 500); };
      if (game) return reject('That game has already started. Ask the host to open a new room.');
      if (lobby.seats.length >= 8) return reject('This room is full (8 players).');
      lobby.seats.push({ name: uniqueName(cleanName(msg.name)), kind: 'guest', clientId: msg.clientId, conn, connected: true });
    }
    broadcast();
  }

  function hostLostGuest(conn) {
    if (mode !== 'host') return;
    const seat = lobby.seats.findIndex((s) => s.conn === conn);
    if (seat < 0) return;
    Object.assign(lobby.seats[seat], { conn: null, connected: false });
    if (!game) lobby.seats.splice(seat, 1);
    broadcast();
  }

  // Send everyone what they need to see, then redraw this screen.
  function broadcast() {
    if (game) return refresh();
    const pub = { code: lobby.code, seats: lobby.seats.map((s) => ({ name: s.name, kind: s.kind, connected: s.connected })), options };
    lobby.seats.forEach((s, i) => { if (s.conn) room.send(s.conn, { t: 'lobby', lobby: pub, you: i }); });
    renderLobby();
  }

  function startOnline() {
    if (lobby.seats.length < 2) return;
    game = GG.createGame({ players: lobby.seats.map((s) => ({ name: s.name, isBot: s.kind === 'bot' || !!s.takenOver })), ...options });
    refresh();
  }

  // --- Guest side ---

  function guestReceive(msg) {
    if (!msg || mode !== 'guest') return;
    switch (msg.t) {
      case 'lobby':
        lobby = msg.lobby;
        options = msg.lobby.options;
        mySeat = msg.you;
        view = null;
        return renderLobby();
      case 'state':
        view = msg.view;
        mySeat = msg.you;
        return render();
      case 'actError':
        ui.message = msg.text;
        return render();
      case 'error':
        return renderSetup(msg.text);
      case 'closed':
        return renderSetup('The host closed the room.');
    }
  }

  function guestLostHost() {
    if (mode !== 'guest' || !room) return;
    room = null;
    showOverlay(`<div class="pass"><div class="pass-icon">📴</div><h2>Lost connection to the host</h2>
      <p>If the host is still playing, you can jump back in.</p>
      <div class="row"><button class="primary big" data-do="reconnect">Reconnect</button>
      <button class="secondary big" data-do="menu">Main menu</button></div></div>`);
  }

  // --- Lobby screen (host and guests) ---

  function renderLobby() {
    hideOverlay();
    const host = mode === 'host';
    const icon = (s) => (s.kind === 'bot' ? '🤖' : s.kind === 'host' ? '👑' : '🌐');
    const link = `${location.origin}${location.pathname}?room=${lobby.code}`;
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">🐉 Dungeon Delve</h1>
        <div class="room-code-label">Room code</div>
        <div class="room-code">${esc(lobby.code)}</div>
        <p class="small">${host
          ? 'Friends open Dungeon Delve, choose <b>🌐 Online room</b>, and enter this code.'
          : 'You\'re in! Waiting for the host to open the dungeon…'}</p>
        ${host && isHttp() ? `<button class="secondary" data-do="copyLink" data-link="${esc(link)}">📋 Copy invite link</button>` : ''}
        <div class="seats">
          ${lobby.seats.map((s, i) => `
            <div class="seat lobby-seat">
              <span class="seat-name">${icon(s)} ${esc(s.name)}${i === mySeat ? ' <span class="you">(you)</span>' : ''}</span>
              ${host && s.kind === 'bot' ? `<button class="icon-btn" data-do="removeBot" data-i="${i}" aria-label="Remove">✕</button>` : ''}
            </div>`).join('')}
        </div>
        ${host ? `<div class="row"><button class="secondary" data-do="addBot" ${lobby.seats.length >= 8 ? 'disabled' : ''}>+ Computer</button></div>` : ''}
        ${optionsHtml(host)}
        <label class="check"><input type="checkbox" data-teaching ${teaching ? 'checked' : ''}> Teaching mode on this device</label>
        ${host ? `<button class="primary big" data-do="startOnline" ${lobby.seats.length < 2 ? 'disabled' : ''}>Enter the dungeon!</button>
          ${lobby.seats.length < 2 ? '<p class="small">You need at least 2 players: wait for friends or add a computer.</p>' : ''}` : ''}
        <button class="link" data-do="leave">Leave room</button>
      </div>`;
  }

  // ---------- Main loop ----------

  function resetGame() {
    clearTimeout(botTimer);
    if (room) {
      try { room.close(); } catch (e) { /* already closed */ }
    }
    hideOverlay();
    mode = null;
    game = null;
    view = null;
    room = null;
    lobby = null;
    mySeat = null;
    focus = null;
    ui.message = '';
    ui.rulesOpen = false;
  }

  // After any change to the game: rebuild the view, tell guests, redraw, let bots move.
  function refresh() {
    view = GG.publicView(game);
    if (mode === 'host') {
      view.connected = lobby.seats.map((s) => s.kind !== 'guest' || s.connected);
      view.room = lobby.code;
      lobby.seats.forEach((s, i) => { if (s.conn) room.send(s.conn, { t: 'state', view, you: i }); });
    }
    render();
    runBots();
  }

  // A move made on this device.
  function act(action) {
    ui.message = '';
    if (mode === 'guest') return room && room.send({ t: 'act', action });
    try { GG.act(game, focusSeat(), action); } catch (e) {
      ui.message = e.message;
      return render();
    }
    refresh();
  }

  function runBots() {
    clearTimeout(botTimer);
    if (!game || mode === 'guest') return;
    if (game.phase === 'peek') {
      let moved = false;
      game.players.forEach((p, i) => {
        while (p.isBot && game.phase === 'peek' && game.peeksLeft[i] > 0) { botStep(i); moved = true; }
      });
      if (moved) refresh();
      return;
    }
    if (game.phase === 'playing' && game.players[game.turn].isBot) {
      botTimer = setTimeout(() => { botStep(game.turn); refresh(); }, BOT_DELAY);
    }
  }

  function botStep(i) {
    try {
      GG.act(game, i, Bots.nextAction(GG.publicView(game), i));
    } catch (e) {
      // Should never happen, but never let a confused bot freeze the game.
      console.error('Bot move failed', e);
      const down = GG.faceDown(game.dungeons[i]);
      const tries = [{ type: 'peek', index: down[0] }, { type: 'draw' }, { type: 'flip', index: down[0] }, { type: 'swap', index: 0 }];
      for (const a of tries) {
        try { GG.act(game, i, a); return; } catch (err) { /* try the next one */ }
      }
    }
  }

  // Whose dungeon this device shows large, and who clicks control.
  function focusSeat() {
    if (mode !== 'local') return mySeat;
    const people = humans();
    if (view.phase === 'peek') {
      const next = people.find((i) => view.peeksLeft[i] > 0);
      if (next !== undefined) focus = next;
    } else if (view.phase === 'playing' && !view.players[view.turn].isBot) {
      focus = view.turn;
    }
    if (focus === null || !people.includes(focus)) focus = people[0];
    return focus;
  }

  function canControl(seat) {
    return seat !== null && view.players[seat] && !view.players[seat].isBot;
  }

  // ---------- The table ----------

  function render() {
    if (!ui.rulesOpen) hideOverlay();
    if (!view) return;
    const me = focusSeat();
    const control = canControl(me);
    const myTurn = control && view.phase === 'playing' && view.turn === me;
    const peeking = control && view.phase === 'peek' && view.peeksLeft[me] > 0;
    const someoneElse = mode === 'local' && humans().length > 1 ? `${nameOf(me)}, ` : '';
    const connected = view.connected || view.players.map(() => true);
    const over = view.phase === 'floorEnd' || view.phase === 'gameOver';

    let status;
    if (view.phase === 'peek') {
      status = peeking
        ? `${someoneElse}open ${view.peeksLeft[me]} of your doors to start the floor.`
        : 'Waiting for everyone to open their first doors…';
    } else if (view.phase === 'playing') {
      if (!myTurn) status = `${nameOf(view.turn)}'s turn…`;
      else if (view.mustFlip) status = `${someoneElse}open one of your doors.`;
      else if (view.drawn) status = view.drawn.from === 'discard' ? `${someoneElse}tap a card in your dungeon to swap it.` : `${someoneElse}tap a dungeon card to swap, or discard it.`;
      else status = `${someoneElse}your turn! Draw from the deck or take the discard.`;
    } else {
      status = view.phase === 'gameOver' ? '🏆 The delve is over!' : `🗝️ Floor ${view.floor} cleared!`;
    }
    status = status.charAt(0).toUpperCase() + status.slice(1);
    if (!control && !over && mode !== 'local') status = '🤖 A computer is playing for you while you were away.';
    const lastTurns = view.phase === 'playing' && view.outPlayer !== null
      ? `<div class="last-turns">🏁 Last turns! ${nameOf(view.outPlayer)} opened every door.</div>` : '';

    const canDraw = myTurn && !view.drawn && !view.mustFlip;
    const canDiscardDrawn = myTurn && view.drawn && view.drawn.from === 'deck';

    const others = view.players.map((_, i) => i).filter((i) => i !== me);
    const miniHtml = (i) => {
      const p = view.players[i];
      const showing = GG.showingScore(view.dungeons[i]).total;
      const away = !connected[i];
      return `
        <div class="mini ${view.phase === 'playing' && view.turn === i ? 'active' : ''}">
          <div class="mini-head">
            <b>${p.isBot ? '🤖 ' : ''}${nameOf(i)}</b>
            ${i === view.starter ? '<span title="Went first this floor">🕯️</span>' : ''}
            ${i === view.outPlayer ? '<span title="Opened every door">🏁</span>' : ''}
            ${away ? '<span title="Disconnected">📴</span>' : ''}
          </div>
          ${dungeonHtml(i)}
          <div class="mini-stats"><span title="Points showing this floor">⚔️ ${showing}</span><span title="Total score">⭐ ${p.score}</span></div>
          ${mode === 'host' && away && !p.isBot ? `<button class="tiny" data-do="takeover" data-i="${i}">🤖 Let a computer play</button>` : ''}
        </div>`;
    };

    let cellsClickable = [];
    if (peeking || (myTurn && view.mustFlip)) cellsClickable = GG.faceDown(view.dungeons[me]);
    else if (myTurn && view.drawn) cellsClickable = view.dungeons[me].map((_, i) => i);

    const me_showing = GG.showingScore(view.dungeons[me]).total;
    const hint = teaching && (myTurn || peeking) ? `<p class="hint">💡 ${esc(Bots.hint(view, me))}</p>` : '';

    app.innerHTML = `
      <div class="table">
        <header class="topbar">
          <div><b>🐉 Dungeon Delve</b> · Floor ${view.floor} of ${view.options.floors}${mode !== 'local' ? ` · Room <b>${esc(view.room || lobby.code)}</b>` : ''}</div>
          <div class="top-actions">
            <button class="link" data-do="rules">Rules</button>
            <button class="link" data-do="teach">${teaching ? 'Teaching: on' : 'Teaching: off'}</button>
            <button class="link" data-do="quit">${mode === 'local' ? 'Quit' : 'Leave'}</button>
          </div>
        </header>
        <div class="opponents">${others.map(miniHtml).join('')}</div>
        <div class="status">${status}${lastTurns}</div>
        ${view.lastMove && !over ? `<div class="last-move">${esc(view.lastMove.text)}</div>` : ''}
        ${over ? resultHtml() : `
        <div class="piles">
          <div class="pile">
            <div class="pile-label">Deck · ${view.deckCount}</div>
            ${backHtml({ extraClass: canDraw ? 'clickable' : '', attrs: canDraw ? 'data-do="draw" role="button" tabindex="0" aria-label="Draw from the deck"' : '' })}
          </div>
          <div class="pile">
            <div class="pile-label">Discard</div>
            ${view.discardTop
              ? cardHtml(view.discardTop, { extraClass: canDraw || canDiscardDrawn ? 'clickable' : '',
                attrs: canDraw ? 'data-do="takeDiscard" role="button" tabindex="0"' : canDiscardDrawn ? 'data-do="discardDrawn" role="button" tabindex="0"' : '' })
              : '<div class="card empty"></div>'}
          </div>
          ${view.drawn ? `
          <div class="pile drawn">
            <div class="pile-label">${view.turn === me ? 'Your card' : `${nameOf(view.turn)}'s card`}</div>
            ${cardHtml(view.drawn.card, { extraClass: 'in-hand' })}
            ${canDiscardDrawn ? '<button class="secondary small-btn" data-do="discardDrawn">Discard it</button>' : ''}
          </div>` : ''}
        </div>`}
        ${hint}
        ${ui.message ? `<div class="message">${esc(ui.message)}</div>` : ''}
        <div class="mine ${myTurn || peeking ? 'active' : ''}">
          <div class="dungeon-label">${mode === 'local' && humans().length > 1 ? `${nameOf(me)}'s dungeon` : 'Your dungeon'}
            · ⚔️ ${me_showing} showing · ⭐ ${view.players[me].score} total</div>
          ${dungeonHtml(me, { big: true, clickable: cellsClickable })}
        </div>
      </div>`;
  }

  function dungeonHtml(i, { big = false, clickable = [] } = {}) {
    const dungeon = view.dungeons[i];
    const matchedCols = GG.showingScore(dungeon).matched;
    const last = view.lastMove && view.lastMove.player === i ? view.lastMove.index : null;
    const cols = GG.colsOf(dungeon.length);
    return `<div class="dungeon ${big ? 'big' : 'small'}" style="grid-template-columns: repeat(${cols}, auto)">
      ${dungeon.map((cell, idx) => {
        const cls = [
          matchedCols.includes(idx % cols) ? 'matched' : '',
          idx === last ? 'just' : '',
          clickable.includes(idx) ? 'clickable' : '',
        ].join(' ');
        const attrs = clickable.includes(idx) ? `data-do="cell" data-i="${idx}" role="button" tabindex="0"` : '';
        return cell.up ? cardHtml(cell.card, { extraClass: cls, attrs }) : backHtml({ extraClass: cls, attrs });
      }).join('')}
    </div>`;
  }

  // ---------- End of a floor and of the game ----------

  function resultHtml() {
    const last = view.history[view.history.length - 1];
    const leader = mode !== 'guest';
    const done = view.phase === 'gameOver';
    const ranked = view.players.map((p, i) => ({ ...p, i })).sort((a, b) => a.score - b.score);
    const best = ranked[0].score;
    const winners = ranked.filter((p) => p.score === best);
    const notes = (r) => [
      r.wentOut ? '🏁 opened every door first' : '',
      r.matched.length ? `⚔️ slew ${r.matched.length} column${r.matched.length > 1 ? 's' : ''}` : '',
      r.doubled ? '⚠️ doubled' : '',
    ].filter(Boolean).join(' · ');
    return `
      <div class="result-box">
        ${done ? `<h2 class="crown">🏆 ${winners.map((p) => esc(p.name)).join(' & ')} ${winners.length > 1 ? 'share' : 'claims'} victory!</h2>` : ''}
        <table class="scores">
          <thead><tr><th>Adventurer</th><th>Floor ${last.floor}</th><th>Total</th><th></th></tr></thead>
          <tbody>
            ${(done ? ranked.map((p) => p.i) : view.players.map((_, i) => i)).map((i) => {
              const r = last.rows[i];
              return `<tr class="${r.lowest ? 'best' : ''}">
                <td>${nameOf(i)}</td><td class="pts">${r.points}</td><td><b>${r.total}</b></td><td class="notes">${notes(r)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
        ${teaching ? `<p class="small">💡 Your floor score is the total of your cards. A column of the same monster is slain and scores 0 (but Blessings and Natural 20s keep their minus points).${view.options.riskyFinish ? ' Risky finish: whoever opens every door first must have the lowest score, or their points double.' : ''} Lowest total after ${view.options.floors} floor${view.options.floors > 1 ? 's' : ''} wins.</p>` : ''}
        ${leader
          ? (done
            ? `<div class="row"><button class="primary big" data-do="playAgain">Play again</button>
               <button class="secondary big" data-do="${mode === 'host' ? 'toLobby' : 'menu'}">${mode === 'host' ? 'Back to lobby' : 'New setup'}</button></div>`
            : `<button class="primary big" data-do="nextFloor">Descend to floor ${view.floor + 1}</button>`)
          : '<p class="small">Waiting for the host to continue…</p>'}
      </div>`;
  }

  // ---------- Rules ----------

  function showRules() {
    clearTimeout(botTimer); // pause computer players while reading
    ui.rulesOpen = true;
    showOverlay(`
      <h2>How to play Dungeon Delve</h2>
      <div class="rules">
        <p><b>Goal:</b> face the <b>least danger</b>. Lowest score after all the floors (rounds) wins.</p>
        <p><b>Your dungeon:</b> each floor you get 6 face-down cards in 2 rows of 3 (or 9 in 3 rows of 3, or 12 in 3 rows of 4).
          Each one is a closed 🚪 door. Nobody knows what's behind it, not even you. To start, open 2 doors (3 in a 9- or 12-card dungeon).</p>
        <p><b>On your turn</b>, either:</p>
        <ul>
          <li>take the top card of the <b>discard pile</b> and swap it with any card in your dungeon, or</li>
          <li>draw from the <b>deck</b>, then swap it into your dungeon <i>or</i> discard it and open one of your doors.</li>
        </ul>
        <p>The card you swap out goes face up on the discard pile.</p>
        <p><b>Clearing a floor:</b> once someone has opened every door, everyone else gets one last turn.
          Then all doors are opened and scored.</p>
        <p><b>Monsters</b> are worth their danger, 1 to 12:
          🐀1 Giant Rat · 🦎2 Kobold · 👺3 Goblin · 💀4 Skeleton · 🧟5 Zombie · 🐺6 Gnoll ·
          👹7 Orc · 🕷️8 Giant Spider · 🧌9 Troll · 👻10 Wraith · 👁️11 Beholder · 🐉12 Dragon.
          A 🧪 <b>Healing Potion</b> is worth 0, a ✨ <b>Blessing</b> is worth −1 and a 🎲 <b>Natural 20</b> is worth −2.</p>
        <p><b>The deck</b> has 150 cards: ten of each monster, fifteen Healing Potions, ten Blessings and five Natural 20s.</p>
        <p><b>Slaying monsters:</b> a column of the same monster is slain and scores <b>0</b>.
          (Blessings and Natural 20s are the exception: they keep their minus points.)</p>
        <p><b>Risky finish</b> (optional): if the player who opens every door first doesn't have the lowest score that floor, their points double.</p>
      </div>
      <button class="primary" data-do="closeRules">Close</button>`);
  }

  // ---------- Clicks and typing ----------

  const actions = {
    tab(el) { ui.tab = el.dataset.tab; renderSetup(); },
    toggleSeat(el) { const s = seats[+el.dataset.i]; s.isBot = !s.isBot; renderSetup(); },
    removeSeat(el) { seats.splice(+el.dataset.i, 1); renderSetup(); },
    addSeat(el) {
      const bot = el.dataset.bot === '1';
      const used = new Set(seats.map((s) => s.name));
      seats.push({ name: bot ? (BOT_NAMES.find((n) => !used.has(n)) || 'Bot') : `Player ${seats.length + 1}`, isBot: bot });
      renderSetup();
    },
    startLocal,
    createRoom,
    joinRoom() { joinRoom(joinCode); },
    reconnect() { const code = lobby && lobby.code; resetGame(); joinRoom(code); },
    menu() { renderSetup(); },
    leave() { if (mode !== 'host' || confirm('Close the room for everyone?')) renderSetup(); },
    copyLink(el) {
      const done = () => { el.textContent = '✅ Link copied'; };
      if (navigator.clipboard) navigator.clipboard.writeText(el.dataset.link).then(done, () => prompt('Copy this link:', el.dataset.link));
      else prompt('Copy this link:', el.dataset.link);
    },
    addBot() {
      const used = new Set(lobby.seats.map((s) => s.name));
      lobby.seats.push({ name: BOT_NAMES.find((n) => !used.has(n)) || 'Bot', kind: 'bot', connected: true });
      broadcast();
    },
    removeBot(el) { lobby.seats.splice(+el.dataset.i, 1); broadcast(); },
    startOnline,
    toLobby() {
      game = null;
      view = null;
      lobby.seats = lobby.seats.filter((s) => s.kind !== 'guest' || s.connected);
      lobby.seats.forEach((s) => { s.takenOver = false; });
      broadcast();
    },
    takeover(el) {
      const i = +el.dataset.i;
      game.players[i].isBot = true;
      lobby.seats[i].takenOver = true;
      refresh();
    },

    rules: showRules,
    closeRules() {
      ui.rulesOpen = false;
      if (view) { render(); runBots(); } else hideOverlay();
    },
    teach() { teaching = !teaching; save('teaching', teaching); render(); },
    quit() {
      const question = mode === 'local' ? 'Quit this game?' : mode === 'host' ? 'Leave and close the room for everyone?' : 'Leave this room?';
      if (confirm(question)) renderSetup();
    },

    draw() { act({ type: 'draw' }); },
    takeDiscard() { act({ type: 'takeDiscard' }); },
    discardDrawn() { act({ type: 'discard' }); },
    cell(el) {
      const index = +el.dataset.i;
      if (view.phase === 'peek') return act({ type: 'peek', index });
      act({ type: view.mustFlip ? 'flip' : 'swap', index });
    },
    nextFloor() { GG.nextFloor(game); refresh(); },
    playAgain() { if (mode === 'host') startOnline(); else startLocal(); },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (el && !el.disabled && actions[el.dataset.do]) actions[el.dataset.do](el);
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target.closest && e.target.closest('[data-do][role="button"]');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); }
    if (e.key === 'Enter' && e.target.matches('[data-join-code]')) joinRoom(joinCode);
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.name !== undefined) seats[+t.dataset.name].name = t.value;
    if (t.matches('[data-online-name]')) onlineName = t.value;
    if (t.matches('[data-join-code]')) {
      t.value = t.value.toUpperCase().replace(/[^A-Z]/g, '');
      joinCode = t.value;
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-teaching]')) { teaching = t.checked; save('teaching', teaching); }
    if (t.dataset.opt) {
      options[t.dataset.opt] = t.type === 'checkbox' ? t.checked : +t.value;
      save('options', options);
      if (mode === 'host' && !game) broadcast();
    }
  });

  renderSetup();
})();
