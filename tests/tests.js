// Rules checks. Open tests/tests.html in a browser to run them.

(function () {
  'use strict';
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${msg || 'Expected'} ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }
  function throws(fn, msg) {
    try { fn(); } catch (e) { return; }
    throw new Error(msg || 'Expected an error');
  }

  // Short ways to make cards for tests.
  const c = (value) => ({ id: `t${value}-${Math.random()}`, type: value === 0 ? 'potion' : value === -1 ? 'bless' : value === -2 ? 'nat20' : 'number', value });
  const dungeon = (...values) => values.map(c);
  const twoPlayers = (extra = {}) => GG.createGame({ players: [{ name: 'A' }, { name: 'B' }], ...extra });
  const peekAll = (g) => g.players.forEach((_, p) => { while (g.peeksLeft[p] > 0) GG.act(g, p, { type: 'peek', index: GG.faceDown(g.dungeons[p])[0] }); });

  test('Deck has 150 cards with unique ids', () => {
    const deck = GG.buildDeck();
    eq(deck.length, 150);
    eq(new Set(deck.map((x) => x.id)).size, 150);
    const count = (v) => deck.filter((x) => x.value === v).length;
    eq([count(-2), count(-1), count(0), count(1), count(12)], [5, 10, 15, 10, 10]);
  });

  test('Columns of a 6-card dungeon', () => eq(GG.columnsOf(6), [[0, 3], [1, 4], [2, 5]]));
  test('Columns of a 9-card dungeon', () => eq(GG.columnsOf(9), [[0, 3, 6], [1, 4, 7], [2, 5, 8]]));
  test('Columns of a 12-card dungeon', () => eq(GG.columnsOf(12), [[0, 4, 8], [1, 5, 9], [2, 6, 10], [3, 7, 11]]));
  test('12-card dungeon slays a column of three', () => {
    eq(GG.scoreDungeon(dungeon(7, 1, 1, 1, 7, 2, 2, 2, 7, 3, 3, 3)).total, 18);
  });

  test('Score is the total of the cards', () => eq(GG.scoreDungeon(dungeon(1, 2, 3, 4, 5, 6)).total, 21));
  test('Matching column scores 0', () => {
    const r = GG.scoreDungeon(dungeon(12, 2, 3, 12, 5, 6));
    eq(r.total, 16);
    eq(r.matched, [0]);
  });
  test('Natural 20 pair keeps its −2 each', () => eq(GG.scoreDungeon(dungeon(-2, 1, 1, -2, 1, 1)).total, -4));
  test('Blessing pair keeps its −1 each', () => eq(GG.scoreDungeon(dungeon(-1, 1, 1, -1, 1, 1)).total, -2));
  test('9-card dungeon needs all three to match', () => {
    eq(GG.scoreDungeon(dungeon(7, 1, 1, 7, 1, 1, 3, 1, 1)).total, 17);
    eq(GG.scoreDungeon(dungeon(7, 1, 1, 7, 1, 1, 7, 1, 1)).total, 0);
  });

  test('Every player flips 2 cards, then play begins', () => {
    const g = twoPlayers();
    eq(g.phase, 'peek');
    peekAll(g);
    eq(g.phase, 'playing');
    eq(g.dungeons[0].filter((x) => x.up).length, 2);
  });

  test('Card taken from the discard must be swapped in', () => {
    const g = twoPlayers();
    peekAll(g);
    GG.act(g, 0, { type: 'takeDiscard' });
    throws(() => GG.act(g, 0, { type: 'discard' }));
  });

  test('Discarding a deck card means flipping one of yours', () => {
    const g = twoPlayers();
    peekAll(g);
    GG.act(g, 0, { type: 'draw' });
    GG.act(g, 0, { type: 'discard' });
    eq(g.mustFlip, true);
    eq(g.turn, 0);
    GG.act(g, 0, { type: 'flip', index: GG.faceDown(g.dungeons[0])[0] });
    eq(g.turn, 1);
  });

  test('Swapping puts the old card on the discard pile', () => {
    const g = twoPlayers();
    peekAll(g);
    const old = g.dungeons[0][5].card;
    GG.act(g, 0, { type: 'draw' });
    const drawn = g.drawn.card;
    GG.act(g, 0, { type: 'swap', index: 5 });
    eq(g.discard[g.discard.length - 1].id, old.id);
    eq(g.dungeons[0][5], { card: drawn, up: true });
  });

  test("Can't play out of turn", () => {
    const g = twoPlayers();
    peekAll(g);
    throws(() => GG.act(g, 1, { type: 'draw' }));
  });

  test('Finishing a dungeon gives everyone else one last turn', () => {
    const g = GG.createGame({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
    peekAll(g);
    // Player A: flip everything except one card, then finish with a swap.
    g.dungeons[0].forEach((cell, i) => { if (i > 0) cell.up = true; });
    GG.act(g, 0, { type: 'draw' });
    GG.act(g, 0, { type: 'swap', index: 0 });
    eq(g.outPlayer, 0);
    eq(g.phase, 'playing');
    for (const p of [1, 2]) {
      GG.act(g, p, { type: 'draw' });
      GG.act(g, p, { type: 'swap', index: 0 });
    }
    eq(g.phase, 'floorEnd');
    eq(g.history.length, 1);
    eq(g.dungeons.every((gd) => gd.every((cell) => cell.up)), true);
  });

  test('Risky finish doubles the finisher who is not lowest', () => {
    const g = twoPlayers({ riskyFinish: true });
    peekAll(g);
    g.dungeons[0] = dungeon(10, 10, 10, 9, 9, 9).map((card) => ({ card, up: true }));
    g.dungeons[0][0].up = false;
    g.dungeons[1] = dungeon(1, 1, 1, 2, 2, 2).map((card) => ({ card, up: false }));
    GG.act(g, 0, { type: 'takeDiscard' });
    GG.act(g, 0, { type: 'swap', index: 0 });
    GG.act(g, 1, { type: 'draw' });
    g.drawn.card = c(1);
    GG.act(g, 1, { type: 'swap', index: 0 });
    const row = g.history[0].rows[0];
    eq(row.doubled, true);
    eq(row.points % 2, 0);
  });

  test('Public view hides face-down cards and the deck', () => {
    const g = twoPlayers();
    const v = GG.publicView(g);
    eq(v.dungeons[0][0], { up: false });
    eq('deck' in v, false);
    eq(v.deckCount, g.deck.length);
    eq(JSON.stringify(v).includes(g.dungeons[0][0].card.id), false);
  });

  test('Empty deck reshuffles the discard pile', () => {
    const g = twoPlayers();
    peekAll(g);
    g.discard.push(...g.deck.splice(0));
    const top = g.discard[g.discard.length - 1];
    GG.act(g, 0, { type: 'draw' });
    eq(g.discard.length, 1);
    eq(g.discard[0].id, top.id);
    eq(g.deck.length > 0, true);
  });

  test('Computer adventurers finish whole games (100 games, 2–8 players)', () => {
    for (let k = 0; k < 100; k++) {
      const n = 2 + (k % 7);
      const players = Array.from({ length: n }, (_, i) => ({ name: `Bot ${i}`, isBot: true }));
      const g = GG.createGame({ players, dungeonSize: [6, 9, 12][k % 3], floors: 2, riskyFinish: k % 4 === 0 });
      let steps = 0;
      while (g.phase !== 'gameOver') {
        if (++steps > 20000) throw new Error(`Game ${k} never ended`);
        if (g.phase === 'floorEnd') { GG.nextFloor(g); continue; }
        const p = g.phase === 'peek' ? g.peeksLeft.findIndex((x) => x > 0) : g.turn;
        GG.act(g, p, Bots.nextAction(GG.publicView(g), p));
      }
      eq(g.history.length, 2);
    }
  });

  test('Teaching hints always have something to say', () => {
    const g = twoPlayers();
    eq(typeof Bots.hint(GG.publicView(g), 0), 'string');
    peekAll(g);
    eq(typeof Bots.hint(GG.publicView(g), 0), 'string');
    GG.act(g, 0, { type: 'draw' });
    eq(typeof Bots.hint(GG.publicView(g), 0), 'string');
  });

  const passed = results.filter((r) => r.ok).length;
  document.getElementById('results').innerHTML =
    `<h2 class="${passed === results.length ? 'ok' : 'bad'}">${passed} / ${results.length} passed</h2>` +
    results.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ` — ${r.error}`}</div>`).join('');
})();
