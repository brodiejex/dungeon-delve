// Dungeon Delve — game rules (a D&D take on the card game Golf).
// This file knows nothing about screens or buttons. It only holds the game
// state and the rules for changing it, so the same code runs for local play
// and on the host's device during online play.

(function (root) {
  'use strict';

  // Lower is better: each number is a monster, and bigger monsters cost more.
  const MONSTERS = {
    1: { name: 'Giant Rat', icon: '🐀' },
    2: { name: 'Kobold', icon: '🦎' },
    3: { name: 'Goblin', icon: '👺' },
    4: { name: 'Skeleton', icon: '💀' },
    5: { name: 'Zombie', icon: '🧟' },
    6: { name: 'Gnoll', icon: '🐺' },
    7: { name: 'Orc', icon: '👹' },
    8: { name: 'Giant Spider', icon: '🕷️' },
    9: { name: 'Troll', icon: '🧌' },
    10: { name: 'Wraith', icon: '👻' },
    11: { name: 'Beholder', icon: '👁️' },
    12: { name: 'Dragon', icon: '🐉' },
  };
  const PEEKS = { 6: 2, 9: 3, 12: 3 }; // cards each player flips before the floor starts
  // 6 cards: 2 rows of 3. 9 cards: 3 rows of 3. 12 cards: 3 rows of 4.
  const colsOf = (size) => (size === 12 ? 4 : 3);

  // ---------- Deck ----------

  // 150 cards: ten of each monster (1–12), fifteen potions (0), ten blessings (−1), five Natural 20s (−2).
  function buildDeck() {
    const deck = [];
    for (let value = 1; value <= 12; value++) {
      for (let i = 1; i <= 10; i++) deck.push({ id: `n${value}-${i}`, type: 'number', value });
    }
    for (let i = 1; i <= 15; i++) deck.push({ id: `potion-${i}`, type: 'potion', value: 0 });
    for (let i = 1; i <= 10; i++) deck.push({ id: `bless-${i}`, type: 'bless', value: -1 });
    for (let i = 1; i <= 5; i++) deck.push({ id: `nat20-${i}`, type: 'nat20', value: -2 });
    return deck;
  }

  function shuffle(cards, random = Math.random) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- Card helpers ----------

  function cardName(card) {
    if (card.type === 'potion') return 'Healing Potion';
    if (card.type === 'bless') return 'Blessing';
    if (card.type === 'nat20') return 'Natural 20';
    return MONSTERS[card.value].name;
  }

  function cardLabel(card) {
    return `${cardName(card)} (${card.value < 0 ? '−' + -card.value : card.value})`;
  }

  // ---------- Dungeon layout and scoring ----------

  // Cards are stored row by row; position i is column i % colsOf(size).
  function columnsOf(size) {
    const cols = colsOf(size);
    const rows = size / cols;
    return Array.from({ length: cols }, (_, c) => Array.from({ length: rows }, (_, r) => r * cols + c));
  }

  // A column of the same monster is slain and scores 0. Blessings and Natural 20s are the
  // exception: they are already negative, so a column of them keeps its points.
  function isMatch(cards) {
    return cards.every((c) => c && c.value === cards[0].value) && cards[0].value > 0;
  }

  // Score a dungeon where every card is known. Returns { total, matched: [column numbers] }.
  function scoreDungeon(cards) {
    let total = 0;
    const matched = [];
    columnsOf(cards.length).forEach((col, c) => {
      const colCards = col.map((i) => cards[i]);
      if (isMatch(colCards)) matched.push(c);
      else total += colCards.reduce((sum, card) => sum + card.value, 0);
    });
    return { total, matched };
  }

  // Points from face-up cards (open rooms) only (what everyone can see right now).
  // Works on a full dungeon or on a publicView dungeon.
  function showingScore(dungeon) {
    let total = 0;
    const matched = [];
    columnsOf(dungeon.length).forEach((col, c) => {
      const cells = col.map((i) => dungeon[i]);
      if (cells.every((cell) => cell.up) && isMatch(cells.map((cell) => cell.card))) matched.push(c);
      else cells.forEach((cell) => { if (cell.up) total += cell.card.value; });
    });
    return { total, matched };
  }

  const faceDown = (dungeon) => dungeon.map((cell, i) => (cell.up ? -1 : i)).filter((i) => i >= 0);

  // ---------- Game flow ----------

  function createGame({ players, dungeonSize = 6, floors = 9, riskyFinish = false, random = Math.random }) {
    const n = players.length;
    if (n < 2 || n > 8) throw new Error('Dungeon Delve needs 2 to 8 players.');
    if (!PEEKS[dungeonSize]) throw new Error('Dungeons have 6, 9 or 12 cards.');
    const state = {
      players: players.map((p, i) => ({ id: i, name: p.name, isBot: !!p.isBot, score: 0 })),
      options: { dungeonSize, floors, riskyFinish },
      floor: 0,
      history: [],
      random,
    };
    startFloor(state);
    return state;
  }

  function startFloor(state) {
    const n = state.players.length;
    const size = state.options.dungeonSize;
    state.floor += 1;
    state.deck = shuffle(buildDeck(), state.random);
    state.dungeons = state.players.map(() => state.deck.splice(0, size).map((card) => ({ card, up: false })));
    state.discard = [state.deck.pop()];
    state.peeksLeft = state.players.map(() => PEEKS[size]);
    state.starter = (state.floor - 1) % n;
    state.turn = state.starter;
    state.drawn = null;      // { card, from: 'deck' | 'discard' }
    state.mustFlip = false;  // after discarding a deck card, flip one of yours
    state.outPlayer = null;  // first player with every card face up
    state.finalTurnsLeft = null;
    state.lastMove = null;   // { player, index, text } for the screen
    state.phase = 'peek';
  }

  function drawFromDeck(state) {
    if (!state.deck.length) {
      // Out of cards: shuffle the discard pile (except its top card) into a new deck.
      const top = state.discard.pop();
      state.deck = shuffle(state.discard, state.random);
      state.discard = [top];
    }
    return state.deck.pop();
  }

  // Every move goes through here: act(state, player, { type, index }).
  // Types: peek, draw, takeDiscard, swap, discard, flip.
  function act(state, player, action) {
    const dungeon = state.dungeons[player];
    const name = state.players[player].name;
    const type = action && action.type;
    const cell = (i) => {
      if (!Number.isInteger(i) || !dungeon[i]) throw new Error('Pick one of the cards in your dungeon.');
      return dungeon[i];
    };

    if (type === 'peek') {
      if (state.phase !== 'peek') throw new Error('The floor has already started.');
      if (state.peeksLeft[player] <= 0) throw new Error('You have opened all your starting doors.');
      const c = cell(action.index);
      if (c.up) throw new Error('That door is already open.');
      c.up = true;
      state.peeksLeft[player] -= 1;
      if (state.peeksLeft.every((left) => left === 0)) state.phase = 'playing';
      return;
    }

    if (state.phase !== 'playing') throw new Error('Not time to play.');
    if (player !== state.turn) throw new Error(`It's ${state.players[state.turn].name}'s turn.`);

    switch (type) {
      case 'draw':
      case 'takeDiscard': {
        if (state.drawn || state.mustFlip) throw new Error('You already have a card to use.');
        if (type === 'draw') state.drawn = { card: drawFromDeck(state), from: 'deck' };
        else {
          if (!state.discard.length) throw new Error('The discard pile is empty.');
          state.drawn = { card: state.discard.pop(), from: 'discard' };
        }
        return;
      }
      case 'swap': {
        if (!state.drawn) throw new Error('Draw a card first.');
        const c = cell(action.index);
        const old = c.card;
        const wasUp = c.up;
        dungeon[action.index] = { card: state.drawn.card, up: true };
        state.discard.push(old);
        state.lastMove = { player, index: action.index,
          text: `${name} placed a ${cardLabel(state.drawn.card)}${state.drawn.from === 'discard' ? ' from the discard pile' : ''} and threw away ${wasUp ? 'a' : 'a hidden'} ${cardLabel(old)}.` };
        state.drawn = null;
        return endTurn(state, player);
      }
      case 'discard': {
        if (!state.drawn) throw new Error('Draw a card first.');
        if (state.drawn.from === 'discard') throw new Error('A card taken from the discard pile must go into your dungeon.');
        state.discard.push(state.drawn.card);
        state.drawn = null;
        if (faceDown(dungeon).length) {
          state.mustFlip = true;
          return;
        }
        state.lastMove = { player, index: null, text: `${name} discarded a ${cardLabel(state.discard[state.discard.length - 1])}.` };
        return endTurn(state, player);
      }
      case 'flip': {
        if (!state.mustFlip) throw new Error('You can only open a door after discarding a card from the deck.');
        const c = cell(action.index);
        if (c.up) throw new Error('Pick a closed door to open.');
        c.up = true;
        state.mustFlip = false;
        state.lastMove = { player, index: action.index,
          text: `${name} discarded a ${cardLabel(state.discard[state.discard.length - 1])} and opened a door: a ${cardLabel(c.card)}!` };
        return endTurn(state, player);
      }
    }
    throw new Error('Unknown move.');
  }

  function endTurn(state, player) {
    const n = state.players.length;
    if (state.outPlayer === null && faceDown(state.dungeons[player]).length === 0) {
      state.outPlayer = player;
      state.finalTurnsLeft = n - 1;
      state.lastMove.text += ` ${state.players[player].name} has opened every door: everyone else gets one last turn!`;
    } else if (state.outPlayer !== null) {
      state.finalTurnsLeft -= 1;
    }
    if (state.outPlayer !== null && state.finalTurnsLeft === 0) return scoreFloor(state);
    state.turn = (state.turn + 1) % n;
  }

  function scoreFloor(state) {
    state.dungeons.forEach((g) => g.forEach((cell) => { cell.up = true; }));
    const results = state.dungeons.map((g) => scoreDungeon(g.map((cell) => cell.card)));
    const out = state.outPlayer;
    const lowest = Math.min(...results.map((r) => r.total));
    const rows = state.players.map((p, i) => {
      let points = results[i].total;
      // Risky finish: going out without the strictly lowest score doubles your points.
      const doubled = state.options.riskyFinish && i === out && points > 0 &&
        results.some((r, j) => j !== i && r.total <= points);
      if (doubled) points *= 2;
      p.score += points;
      return { points, matched: results[i].matched, wentOut: i === out, doubled, lowest: results[i].total === lowest, total: p.score };
    });
    state.history.push({ floor: state.floor, rows });
    state.lastMove = null;
    state.phase = state.floor >= state.options.floors ? 'gameOver' : 'floorEnd';
  }

  function nextFloor(state) {
    if (state.phase !== 'floorEnd') throw new Error('The floor is not over yet.');
    startFloor(state);
  }

  // What any device is allowed to see: face-down cards and the deck stay secret.
  function publicView(state) {
    return {
      players: state.players.map((p) => ({ ...p })),
      options: { ...state.options },
      floor: state.floor,
      phase: state.phase,
      turn: state.turn,
      starter: state.starter,
      dungeons: state.dungeons.map((g) => g.map((cell) => (cell.up ? { up: true, card: cell.card } : { up: false }))),
      peeksLeft: state.peeksLeft.slice(),
      deckCount: state.deck.length,
      discardTop: state.discard.length ? state.discard[state.discard.length - 1] : null,
      drawn: state.drawn ? { ...state.drawn } : null,
      mustFlip: state.mustFlip,
      outPlayer: state.outPlayer,
      finalTurnsLeft: state.finalTurnsLeft,
      lastMove: state.lastMove,
      history: state.history,
    };
  }

  const GG = {
    MONSTERS, PEEKS, colsOf, buildDeck, shuffle, cardName, cardLabel,
    columnsOf, isMatch, scoreDungeon, showingScore, faceDown,
    createGame, act, nextFloor, publicView,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GG;
  else root.GG = GG;
})(typeof window !== 'undefined' ? window : globalThis);
