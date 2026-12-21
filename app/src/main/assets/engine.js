(function (root) {
  const SUITS = ['♠', '♣', '♦', '♥'];
  const RANKS = ['6', '7', '8', '9', 'J', 'Q', 'K', '10', 'A'];
  const POINTS = { J: 2, Q: 3, K: 4, '10': 10, A: 11 };
  const DEFAULTS = { bura: true, moscow: true, molodka: true, ends: true, multi: true, limit: 12 };
  const NAMES = { bura: 'Бура', moscow: 'Москва', molodka: 'Молодка', ends: 'Четыре конца' };

  const rank = c => RANKS.indexOf(c.r);
  const beats = (a, b, t) => a.s === b.s ? rank(a) > rank(b) : a.s === t;
  const points = cards => cards.reduce((n, c) => n + (POINTS[c.r] || 0), 0);

  // can every card of `best` be covered by a distinct card of `cards`?
  function beatsAll(cards, best, t) {
    if (!best.length) return true;
    const [first, ...rest] = best;
    return cards.some((c, i) => beats(c, first, t) && beatsAll(cards.filter((_, j) => j !== i), rest, t));
  }

  function combo(hand, t, o) {
    if (hand.length !== 4) return null;
    const one = hand.every(c => c.s === hand[0].s);
    if (o.bura && one && hand[0].s === t) return 'bura';
    if (o.moscow && hand.filter(c => c.r === 'A').length >= 3 && hand.some(c => c.r === 'A' && c.s === t)) return 'moscow';
    if (o.molodka && one && hand[0].s !== t) return 'molodka';
    if (o.ends && hand.every(c => c.r === 'A' || c.r === '10')) return 'ends';
    return null;
  }

  function create(n, opts) {
    const g = { n, opts: Object.assign({}, DEFAULTS, opts), penalty: Array(n).fill(0), starter: 0, over: false };
    deal(g);
    return g;
  }

  function deal(g) {
    const d = [];
    for (const s of SUITS) for (const r of RANKS) d.push({ s, r });
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [d[i], d[j]] = [d[j], d[i]];
    }
    Object.assign(g, {
      deck: d, trumpCard: d[0], trump: d[0].s, hands: [...Array(g.n)].map(() => []),
      taken: [...Array(g.n)].map(() => []), table: [], leader: g.starter, turn: g.starter,
      phase: 'play', result: null, message: ''
    });
    draw(g, g.starter);
    startTrick(g);
  }

  function draw(g, from) {
    let moved = true;
    while (g.deck.length && moved) {
      moved = false;
      for (let k = 0; k < g.n; k++) {
        const h = g.hands[(from + k) % g.n];
        if (h.length < 4 && g.deck.length) { h.push(g.deck.pop()); moved = true; }
      }
    }
  }

  function startTrick(g) {
    g.combo = null;
    const order = ['bura', 'moscow', 'molodka', 'ends'];
    let found = null;
    for (let p = 0; p < g.n; p++) {
      const type = combo(g.hands[p], g.trump, g.opts);
      if (!type) continue;
      const key = order.indexOf(type) * -10000 + points(g.hands[p]) * 100 + g.hands[p].reduce((a, c) => a + rank(c), 0);
      if (!found || key > found.key) found = { p, type, key };
    }
    if (!found) return;
    g.combo = { player: found.p, type: found.type };
    g.leader = g.turn = found.p;
    g.message = NAMES[found.type] + '!';
    if (found.type === 'bura') finish(g, found.p);
  }

  // returns error text, or null if the move is legal
  function check(g, p, idx) {
    if (g.phase !== 'play' || g.turn !== p) return 'Сейчас не ваш ход';
    const h = g.hands[p];
    if (!Array.isArray(idx) || !idx.length || new Set(idx).size !== idx.length || !idx.every(i => Number.isInteger(i) && h[i]))
      return 'Выберите карты';
    if (!g.table.length) {
      if (g.combo && g.combo.player === p && idx.length === 4) return null;
      if (idx.length > 1 && !g.opts.multi) return 'Ходить можно только одной картой';
      if (!idx.every(i => h[i].s === h[idx[0]].s)) return 'Ходить можно картами одной масти';
      return null;
    }
    const need = g.table[0].cards.length;
    return idx.length === need ? null : 'Нужно положить карт: ' + need;
  }

  function play(g, p, idx) {
    const err = check(g, p, idx);
    if (err) return err;
    const cards = idx.map(i => g.hands[p][i]);
    g.hands[p] = g.hands[p].filter((_, i) => !idx.includes(i));
    const best = g.table.filter(e => e.winning).pop();
    const winning = !best || beatsAll(cards, best.cards, g.trump);
    g.table.push({ player: p, cards, winning });
    g.message = '';
    if (g.table.length < g.n) g.turn = (p + 1) % g.n;
    else { g.phase = 'collect'; g.turn = -1; }
    return null;
  }

  // called after a short pause so players can see the full trick
  function collect(g) {
    if (g.phase !== 'collect') return;
    const win = g.table.filter(e => e.winning).pop().player;
    for (const e of g.table) g.taken[win].push(...e.cards);
    g.table = [];
    g.phase = 'play';
    g.leader = g.turn = win;
    draw(g, win);
    if (g.hands.every(h => !h.length)) finish(g, null);
    else startTrick(g);
  }

  function finish(g, forced) {
    const score = g.taken.map(points);
    const max = Math.max(...score);
    const top = score.map((s, i) => [s, i]).filter(x => x[0] === max).map(x => x[1]);
    const winner = forced !== null ? forced : top.length === 1 ? top[0] : -1;
    const add = score.map((s, i) => winner < 0 || i === winner ? 0 : !g.taken[i].length ? 6 : s < 31 ? 4 : 2);
    add.forEach((a, i) => g.penalty[i] += a);
    g.over = g.penalty.some(x => x >= g.opts.limit);
    g.starter = winner < 0 ? g.starter : winner;
    g.result = { winner, score, add };
    g.phase = 'end';
    g.turn = -1;
  }

  function next(g) {
    if (g.phase !== 'end') return;
    if (g.over) { g.penalty.fill(0); g.over = false; }
    deal(g);
  }

  // what player p is allowed to see
  function view(g, p) {
    const top = g.table.filter(e => e.winning).pop();
    return {
      me: p, n: g.n, opts: g.opts, trumpCard: g.trumpCard, trump: g.trump, deck: g.deck.length,
      hand: g.hands[p], counts: g.hands.map(h => h.length), turn: g.turn, phase: g.phase,
      message: g.message, combo: g.combo, penalty: g.penalty, over: g.over, result: g.result,
      myPoints: points(g.taken[p]),
      table: g.table.map(e => ({
        player: e.player, top: e === top,
        cards: e.winning || e.player === p ? e.cards : e.cards.map(() => null)
      }))
    };
  }

  // the bot sees only its own view
  function botMove(v) {
    const h = v.hand, t = v.trump;
    const cost = c => (POINTS[c.r] || 0) * 3 + rank(c) + (c.s === t ? 20 : 0);
    const subsets = [];
    for (let m = 1; m < 1 << h.length; m++) subsets.push(h.map((_, i) => i).filter(i => m >> i & 1));
    const sum = s => s.reduce((a, i) => a + cost(h[i]), 0);
    if (!v.table.length) {
      if (v.combo && v.combo.player === v.me) return [0, 1, 2, 3];
      const ok = subsets.filter(s => s.every(i => h[i].s === h[s[0]].s) && (v.opts.multi || s.length === 1));
      return ok.sort((a, b) => sum(a) / a.length / a.length - sum(b) / b.length / b.length)[0];
    }
    const best = v.table.find(e => e.top).cards;
    const same = subsets.filter(s => s.length === v.table[0].cards.length).sort((a, b) => sum(a) - sum(b));
    const pot = v.table.reduce((a, e) => a + points(e.cards.filter(Boolean)), 0);
    const win = same.find(s => beatsAll(s.map(i => h[i]), best, t));
    return win && (pot >= 4 || sum(win) <= sum(same[0]) + 12) ? win : same[0];
  }

  const api = { DEFAULTS, NAMES, create, play, check, collect, next, view, botMove, combo, beatsAll, points };
  if (typeof module !== 'undefined') module.exports = api; else root.Burkozel = api;
})(this);
