// Moves mode engine: no clock, just a budget of moves. Because nothing depends on time, a game is
// fully determined by its seed + the list of moves, so the server can replay it and compute the
// real score itself. The same engine runs the shared board of turn-based PvP, where several
// players ("by") take moves on one board and each word scores once for whoever made it.
import {
  canPlaceAt, scanWords, wordPoints, comboMult, pickBuried, BRUSHES_TO_DIG, UNEARTH_BONUS,
  buildGrid, makeRng, makeLayerTile, placeNewTile, countVowels, scarabSchedule, COMBO_WINDOW, ENDLESS,
} from './board.js';

// Timed rounds (Classic / Ranked) are replayed on the server from [tileId, x, y, ms] moves.
// Moves closer together than this are spaced out to it, so a script can't chain impossibly fast.
export const MIN_MOVE_GAP_MS = 250;
const LATE_SLACK_MS = 1000; // a move may land this long after the sand runs out (network/frame lag)
const ENDLESS_SLACK_MS = 1500; // Dig Deeper: the screen drains sand in frame-sized steps, the engine exactly

export const MOVE_COUNTS = [60, 90, 120];
export const SCARAB_EVERY = 10; // the scarab visits once every 10 moves...
export const SCARAB_LEN = 3;    // ...and stays for the last 3 of them
const SCARAB_FROM = SCARAB_EVERY - SCARAB_LEN + 1; // position in the cycle where it lands (8)

export class MovesGame {
  /**
   * @param board  from generateBoard()
   * @param dict   Set of words
   * @param opts   { sand, combos, scarab, fresh, limit, duration?, tiles?, buried? }
   *               tiles/buried let a UI share its own arrays with the engine.
   *               duration (seconds) = timed mode: combos are words within 2.5s of each other
   *               and the scarab follows the same timetable as a timed round.
   *               endless = Dig Deeper: timed, plus draining sand, layers, sinking stones.
   */
  constructor(board, dict, opts = {}) {
    this.seed = board.seed;
    this.dict = dict;
    this.tiles = opts.tiles || board.tiles.map((t) => ({ ...t }));
    const sand = opts.sand == null ? 2 : Math.max(0, Math.min(4, Math.round(Number(opts.sand)) || 0));
    this.buried = opts.buried || new Map(sand ? pickBuried(board.seed, this.tiles, sand).map((id) => [id, BRUSHES_TO_DIG]) : []);
    this.combos = opts.combos !== false;
    this.scarab = opts.scarab !== false;
    this.fresh = !!opts.fresh;           // scored stones sink and new ones rise (Dig Deeper style)
    this.limit = opts.limit || Infinity; // total moves (solo); PvP ends by turns instead
    this.found = new Map();              // text -> rec
    this.scores = {};                    // by -> points
    this.chain = {};                     // by -> current combo chain
    this.bestChain = {};
    this.usedTiles = new Set();
    this.moves = [];                     // [[tileId, x, y], ...]
    this.turnOf = {};                    // by -> turn number of their last move (PvP)
    this.stoneK = 0;
    this.endless = !!opts.endless;
    this.timed = !!opts.duration || this.endless;
    if (this.timed) {
      this.duration = this.endless ? Infinity : opts.duration;
      this.lastWordAt = {};
      this.lastAt = -Infinity;
      this.schedule = this.scarab ? scarabSchedule(board.seed, this.tiles.filter((t) => !this.buried.has(t.id)), this.endless ? 900 : opts.duration) : [];
    }
    if (this.endless) {
      this.depth = 1;
      this.carved = 0;
      this.maxMs = ENDLESS.maxSecs * 1000;
      this.leftMs = ENDLESS.startSecs * 1000;
      this.drainedTo = 0; // time up to which sand has been drained
      this.dead = false;
    }
    this.claimed = null; // (text, by, at) => true if a teammate already carved this word
  }

  get moveNo() { return this.moves.length; }
  get left() { return Math.max(0, this.limit - this.moves.length); }
  get over() { return this.moves.length >= this.limit; }

  // Which stone the scarab sits on for move number n (1-based), or null. Worked out from the board
  // as it stands when asked, the same way on every device and on the server.
  scarabFor(n) {
    if (!this.scarab) return null;
    if (this.timed) {
      const s = n / 1000;
      const ev = this.schedule.find((e) => s >= e.start && s < e.end);
      if (!ev) return null;
      if (this.endless && !this.tiles.some((t) => t.id === ev.tileId)) { // its stone already sank
        const open = this.tiles.filter((t) => !this.buried.has(t.id));
        return open.length ? open[ev.tileId % open.length].id : null;
      }
      return ev.tileId;
    }
    if (((n - 1) % SCARAB_EVERY) + 1 < SCARAB_FROM) return null;
    return this.scarabStone(Math.ceil(n / SCARAB_EVERY));
  }
  scarabStone(cycle) {
    const ids = this.tiles.map((t) => t.id).sort((a, b) => a - b);
    if (!ids.length) return null;
    const start = Math.floor(makeRng(`${this.seed}:mscarab${cycle}`)() * ids.length);
    for (let k = 0; k < ids.length; k++) {
      const id = ids[(start + k) % ids.length];
      if (!this.buried.has(id)) return id;
    }
    return null;
  }
  // For the HUD: what the scarab is doing on the next move.
  scarabStatus() {
    const n = this.moves.length + 1;
    const pos = ((n - 1) % SCARAB_EVERY) + 1;
    if (!this.scarab) return null;
    if (pos >= SCARAB_FROM) return { state: 'active', tileId: this.scarabFor(n), movesLeft: SCARAB_EVERY - pos + 1 };
    if (pos === SCARAB_FROM - 1) return { state: 'soon', tileId: this.scarabStone(Math.ceil(n / SCARAB_EVERY)) };
    return null;
  }

  // Try a move. Returns { ok:false, why } or { ok:true, ev } where ev lists what happened.
  // turn (PvP): the turn number this move belongs to; a new turn starts a new combo chain.
  // at (timed mode): milliseconds since the round started.
  move(tileId, x, y, by = 'me', turn = null, at = null) {
    if (this.over) return { ok: false, why: 'No moves left.' };
    if (this.timed) {
      if (!Number.isFinite(at) || at < 0) return { ok: false, why: 'Bad time.' };
      at = Math.max(Math.round(at), this.lastAt + MIN_MOVE_GAP_MS);
      if (at > this.duration * 1000 + LATE_SLACK_MS) return { ok: false, why: 'Time is up.' };
      if (this.endless && (this.dead || this.sandAt(at) < -ENDLESS_SLACK_MS)) { this.dead = true; return { ok: false, why: 'The sand ran out.' }; }
    }
    const t = this.tiles.find((s) => s.id === tileId);
    if (!t) return { ok: false, why: 'That stone is gone.' };
    if (this.endless) this.drain(at);
    if (this.buried.has(t.id)) return { ok: false, why: 'That stone is buried.' };
    if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, why: 'Bad position.' };
    if (t.x === x && t.y === y) return { ok: false, why: 'The stone did not move.' };
    if (!canPlaceAt(this.tiles, t, x, y)) return { ok: false, why: 'That spot is taken.' };
    const n = this.moves.length + 1;
    const gold = this.scarabFor(this.timed ? at : n);
    t.x = x;
    t.y = y;
    this.moves.push(this.timed ? [tileId, x, y, at] : [tileId, x, y]);
    if (this.timed) this.lastAt = at;
    this.scores[by] ??= 0;
    if (turn != null && this.turnOf[by] !== turn) { this.chain[by] = 0; this.turnOf[by] = turn; }
    const ev = { n, by, gold, at, words: [], brushed: [], unearthed: [], sunk: [], risen: [] };
    // moves mode: a move with no word breaks the combo; timed: only the 2.5s window does
    if (!this.score(by, gold, ev) && !this.timed) this.chain[by] = 0;
    if (this.fresh && ev.words.length) this.sink(ev);
    return { ok: true, ev };
  }

  score(by, gold, ev) {
    let any = false;
    for (let guard = 0; guard < 20; guard++) {
      const words = scanWords(this.tiles.filter((t) => !this.buried.has(t.id)), this.dict);
      const fresh = [];
      for (const w of words) {
        if (this.found.has(w.text)) continue;
        if (this.claimed?.(w.text, by, ev.at)) { // teammate has it: found, but no points, no combo
          this.found.set(w.text, { text: w.text, points: 0, claimed: true, len: w.text.length, by });
          continue;
        }
        const isGold = gold != null && w.tiles.some((t) => t.id === gold);
        let chain = (this.chain[by] || 0) + 1;
        if (this.timed) {
          if (ev.at - (this.lastWordAt[by] ?? -1e9) > COMBO_WINDOW) chain = 1;
          this.lastWordAt[by] = ev.at;
        }
        this.chain[by] = chain;
        this.bestChain[by] = Math.max(this.bestChain[by] || 0, chain);
        const mult = this.combos ? comboMult(chain) : 1;
        const layerMult = this.endless ? ENDLESS.multFor(this.depth) : 1;
        const points = Math.round((wordPoints(w.text, w.tiles, isGold) * mult * layerMult) / 10) * 10;
        const rec = { text: w.text, points, gold: isGold, mult, len: w.text.length, by };
        if (this.endless) {
          rec.secs = ENDLESS.timeFor(w.text.length, w.text);
          this.leftMs = Math.min(this.maxMs, this.leftMs + rec.secs * 1000);
          this.carved += 1;
          this.depth = Math.max(this.depth, 1 + Math.floor(this.carved / ENDLESS.wordsPerLayer));
        }
        this.found.set(w.text, rec);
        this.scores[by] += points;
        w.tiles.forEach((t) => this.usedTiles.add(t.id));
        ev.words.push({ rec, cells: w.cells, tileIds: w.tiles.map((t) => t.id) });
        fresh.push(w);
      }
      if (!fresh.length) break;
      any = true;
      const freed = this.brush(fresh, by, ev);
      if (this.endless) this.sinkEndless(fresh, ev); // Dig Deeper: carved words sink straight away
      if (!freed) break; // a freed stone may complete a word where it lies
    }
    return any;
  }

  // Each new word brushes sand off buried stones touching it; two brushes dig a stone out.
  brush(words, by, ev) {
    if (!this.buried.size) return false;
    const grid = buildGrid(this.tiles);
    let freed = false;
    for (const w of words) {
      const touched = new Set();
      for (const c of w.cells) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const g = grid[c.y + dy]?.[c.x + dx];
          if (g && this.buried.has(g.tile.id)) touched.add(g.tile.id);
        }
      }
      for (const id of touched) {
        const left = this.buried.get(id) - 1;
        if (left > 0) { this.buried.set(id, left); ev.brushed.push(id); }
        else {
          this.buried.delete(id);
          this.scores[by] += UNEARTH_BONUS;
          ev.unearthed.push(id);
          freed = true;
        }
      }
    }
    return freed;
  }

  // Fresh stones: the stones of scored words sink and the same number of new ones rise.
  sink(ev) {
    const gone = new Set(ev.words.flatMap((w) => w.tileIds));
    this.tiles.splice(0, this.tiles.length, ...this.tiles.filter((t) => !gone.has(t.id)));
    for (const id of gone) { this.buried.delete(id); ev.sunk.push(id); }
    for (let i = 0; i < gone.size; i++) {
      const k = this.stoneK++;
      const t = makeLayerTile(this.seed, k, 1, countVowels(this.tiles) < 4);
      if (!placeNewTile(this.tiles, t, this.seed, k, this.dict)) continue;
      this.tiles.push(t);
      ev.risen.push(t.id);
    }
  }

  // Dig Deeper sand: drains with time (faster on deeper layers), words refill it.
  sandAt(at) { return this.leftMs - (at - this.drainedTo) * ENDLESS.drainFor(this.depth); }
  drain(at) { this.leftMs = this.sandAt(at); this.drainedTo = at; }

  // Dig Deeper: carved stones sink; the same number rise from the current layer, sometimes buried.
  sinkEndless(words, ev) {
    const gone = new Set(words.flatMap((w) => w.tiles.map((t) => t.id)));
    this.tiles.splice(0, this.tiles.length, ...this.tiles.filter((t) => !gone.has(t.id)));
    for (const id of gone) { this.buried.delete(id); ev.sunk.push(id); }
    for (let i = 0; i < gone.size; i++) {
      const k = this.stoneK++;
      const t = makeLayerTile(this.seed, k, this.depth, countVowels(this.tiles) < 4);
      if (!placeNewTile(this.tiles, t, this.seed, k, this.dict)) continue;
      this.tiles.push(t);
      if (this.depth >= 2 && this.buried.size < 3 && makeRng(`${this.seed}:bury${k}`)() < 0.15) this.buried.set(t.id, BRUSHES_TO_DIG);
      ev.risen.push(t.id);
    }
  }

  // End-of-game summary for one player. allStones: the solo "every stone used" bonus.
  result(by = 'me', { allStones = true } = {}) {
    const all = [...this.found.values()].filter((r) => r.by === by);
    const words = all.filter((r) => !r.claimed).sort((a, b) => b.points - a.points);
    const longest = all.reduce((m, w) => Math.max(m, w.len), 0);
    const bonuses = [];
    if (longest >= 5) bonuses.push({ name: `Longest word (${longest} letters)`, points: longest * 25 });
    if (allStones && this.usedTiles.size === this.tiles.length) bonuses.push({ name: 'Every stone used', points: 300 });
    const base = this.scores[by] || 0;
    const out = { base, bonuses, total: base + bonuses.reduce((s, b) => s + b.points, 0), words, longest, bestChain: this.bestChain[by] || 0, movesUsed: this.moves.length };
    if (this.endless) Object.assign(out, { endless: true, depth: this.depth, carved: this.carved });
    return out;
  }
}

// Replay a finished solo run. Returns the game, or null if any move was not legal.
export function replay(board, dict, opts, moves) {
  const g = new MovesGame(board, dict, opts);
  const timed = !!(opts.duration || opts.endless);
  for (const m of moves) {
    if (!Array.isArray(m) || m.length !== (timed ? 4 : 3)) return null;
    const r = g.move(m[0], m[1], m[2], 'me', null, m[3]);
    if (r.ok) continue;
    if (!timed) return null; // moves mode: every move must be legal
    if (r.why === 'Time is up.' || r.why === 'The sand ran out.') break; // frame-timing edge at the very end
    // anything else illegal in a timed run just doesn't count
  }
  return g;
}

// Replay one timed multiplayer round for a group sharing word claims (a 2v2 team), or a single
// player. players: [{ id, moves }]. Moves are merged in time order, so whoever carved a word
// first keeps it and the teammate gets the "teammate has it" 0, like on their screens.
// Illegal moves are skipped (the rest of that player's moves still count).
export function replayGroup(board, dict, opts, players) {
  const games = new Map();
  const firstBy = new Map(); // word -> { id, at }
  const events = [];
  for (const p of players) {
    const g = new MovesGame(board, dict, opts);
    g.claimed = (text, by) => { const f = firstBy.get(text); return !!f && f.id !== by; };
    games.set(p.id, g);
    (p.moves || []).forEach((m, i) => { if (Array.isArray(m) && m.length === 4) events.push({ id: p.id, m, i }); });
  }
  events.sort((a, b) => a.m[3] - b.m[3] || a.i - b.i);
  for (const e of events) {
    const g = games.get(e.id);
    const before = g.found.size;
    if (!g.move(e.m[0], e.m[1], e.m[2], e.id, null, e.m[3]).ok) continue;
    if (g.found.size === before) continue;
    for (const [text, rec] of g.found) if (!rec.claimed && !firstBy.has(text)) firstBy.set(text, { id: e.id, at: e.m[3] });
  }
  return games;
}
