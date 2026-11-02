// Computer adventurers: simple, readable strategies.
// They only look at the public view (no peeking at face-down cards), and they
// are not perfect, which keeps them beatable.

(function (root) {
  'use strict';
  const GG = root.GG || (typeof require !== 'undefined' ? require('./rules.js') : null);

  const UNKNOWN = 5.5; // roughly the average card in the deck

  // Guess a dungeon's final score, counting face-down cards as average.
  function estimate(dungeon) {
    let total = 0;
    const rows = dungeon.length / GG.colsOf(dungeon.length);
    for (const col of GG.columnsOf(dungeon.length)) {
      const cells = col.map((i) => dungeon[i]);
      const up = cells.filter((c) => c.up).map((c) => c.card.value);
      if (up.length === rows && GG.isMatch(cells.map((c) => c.card))) continue;
      total += up.reduce((a, b) => a + b, 0) + (rows - up.length) * UNKNOWN;
      // Partly built matches in tall dungeons are worth something too.
      if (rows > 2) {
        const counts = {};
        up.forEach((v) => { if (v > 0) counts[v] = (counts[v] || 0) + 1; });
        for (const [v, k] of Object.entries(counts)) if (k >= 2) total -= v * 0.4 * (k - 1);
      }
    }
    return total;
  }

  // Best place to put `card`, as { index, gain } where gain is points saved.
  function bestSwap(view, player, card) {
    const dungeon = view.dungeons[player];
    const before = estimate(dungeon);
    const others = view.dungeons.filter((_, i) => i !== player).map(estimate);
    let best = null;
    dungeon.forEach((cell, index) => {
      const after = dungeon.slice();
      after[index] = { up: true, card };
      let gain = before - estimate(after);
      // Don't finish the dungeon while someone else looks to be winning the floor.
      if (view.outPlayer === null && GG.faceDown(after).length === 0 && estimate(after) > Math.min(...others)) gain -= 6;
      if (!best || gain > best.gain) best = { index, gain };
    });
    return best;
  }

  function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  // Flip a face-down card, preferring one in a column with a face-up card to build on.
  function chooseFlip(dungeon) {
    const down = GG.faceDown(dungeon);
    const cols = GG.columnsOf(dungeon.length);
    const useful = down.filter((i) => cols.find((c) => c.includes(i)).some((j) => dungeon[j].up));
    return pickRandom(useful.length ? useful : down);
  }

  // One step of a computer adventurer's turn, based on what is showing right now.
  function nextAction(view, player) {
    const dungeon = view.dungeons[player];
    if (view.phase === 'peek') {
      // Flip cards in different columns where possible.
      const down = GG.faceDown(dungeon);
      const cols = GG.colsOf(dungeon.length);
      const usedCols = new Set(dungeon.map((c, i) => (c.up ? i % cols : -1)));
      const fresh = down.filter((i) => !usedCols.has(i % cols));
      return { type: 'peek', index: pickRandom(fresh.length ? fresh : down) };
    }
    if (view.mustFlip) return { type: 'flip', index: chooseFlip(dungeon) };
    if (!view.drawn) {
      const top = view.discardTop;
      if (top && bestSwap(view, player, top).gain >= 2.5) return { type: 'takeDiscard' };
      return { type: 'draw' };
    }
    const best = bestSwap(view, player, view.drawn.card);
    if (view.drawn.from === 'discard' || best.gain > 1) return { type: 'swap', index: best.index };
    // Flipping our last card would finish the dungeon; a so-so swap may be safer.
    if (GG.faceDown(dungeon).length === 1 && view.outPlayer === null && best.gain > -2) return { type: 'swap', index: best.index };
    return { type: 'discard' };
  }

  // Plain-language advice for teaching mode.
  function hint(view, player) {
    const dungeon = view.dungeons[player];
    const spot = (i) => {
      const cols = GG.colsOf(dungeon.length);
      const rows = dungeon.length / cols;
      const r = Math.floor(i / cols);
      const rowName = rows === 2 ? ['top', 'bottom'][r] : ['top', 'middle', 'bottom'][r];
      const colNames = cols === 4 ? ['far-left', 'middle-left', 'middle-right', 'far-right'] : ['left', 'middle', 'right'];
      return `${rowName} ${colNames[i % cols]}`;
    };
    const matches = (card, index) => {
      const after = dungeon.slice();
      after[index] = { up: true, card };
      const col = GG.columnsOf(dungeon.length).find((c) => c.includes(index));
      return col.every((i) => after[i].up) && GG.isMatch(col.map((i) => after[i].card));
    };

    if (view.phase === 'peek') return 'Open doors in different columns so you know where matching monsters might go.';
    if (view.mustFlip) return 'Open any door. Doors next to a known monster help you plan matches.';
    if (!view.drawn) {
      const top = view.discardTop;
      if (!top) return 'Draw from the deck.';
      const best = bestSwap(view, player, top);
      if (matches(top, best.index)) return `Take the ${GG.cardLabel(top)}: it slays a whole column in your ${spot(best.index)} spot, which then scores 0!`;
      if (best.gain >= 2.5) return `Take the ${GG.cardLabel(top)} from the discard pile and put it in your ${spot(best.index)} spot.`;
      return `The ${GG.cardLabel(top)} won't help much. Try your luck with the deck.`;
    }
    const best = bestSwap(view, player, view.drawn.card);
    if (matches(view.drawn.card, best.index)) return `Put it in your ${spot(best.index)} spot to slay that whole column: it scores 0!`;
    if (view.drawn.from === 'discard' || best.gain > 1) return `Swap it into your ${spot(best.index)} spot (saves about ${Math.max(1, Math.round(best.gain))} points).`;
    return 'Not a great card. Discard it and open one of your doors.';
  }

  const Bots = { nextAction, hint, estimate };
  if (typeof module !== 'undefined' && module.exports) module.exports = Bots;
  else root.Bots = Bots;
})(typeof window !== 'undefined' ? window : globalThis);
