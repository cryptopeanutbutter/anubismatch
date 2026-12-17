// Anubis Connect engine: a 5x5 grid of letter stones. Trace through touching stones (sideways or
// diagonally) to spell a word; used stones crumble and new ones drop in.
// Like the Match engine, nothing here depends on the clock or on Math.random: a game is fully
// determined by its seed + the list of actions, so the server can replay it and score it itself.
// The same engine runs solo runs, Race (everyone on their own copy) and turn-based (one shared board).
import { VALUES, makeRng, BRUSHES_TO_DIG, UNEARTH_BONUS } from './board.js';

export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const MIN_WORD = 3;
export const MAX_ANKHS = 10;
export const START_ANKHS = 3;
export const LONG_WORD = 6;        // words this long or longer...
export const LONG_BONUS = 100;     // ...earn this on top
export const ROUND_CHOICES = [3, 5, 7];
export const SOLO_ROUNDS = 5;
// What ankhs buy.
export const POWERS = {
  storm: { cost: 1, name: 'Sandstorm', hint: 'Shuffle every stone' },
  transmute: { cost: 3, name: 'Transmute', hint: 'Change one stone to any letter' },
  horus: { cost: 4, name: 'Eye of Horus', hint: 'Reveal a random word' },
};

const BAG = 'AAAAAAAAABBCCDDDDEEEEEEEEEEEEFFGGGHHIIIIIIIIIJKLLLLMMNNNNNNOOOOOOOOPPQRRRRRRSSSSTTTTTTUUUUVVWWXYYZ';
const VOWELS = 'AAAEEEEIIIOOOU';
const CONS = [...BAG].filter((c) => !'AEIOU'.includes(c)).join('');
const isVowel = (c) => 'AEIOU'.includes(c);
// Shuffle with our own seeded numbers (never Array.sort with a random comparator: browsers and
// the server would order it differently).
function shuffled(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const ANKH_CHANCE = 0.28;
const REBURY_CHANCE = 0.5;

export const cellXY = (i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) });
export const touching = (a, b) => {
  if (a === b) return false;
  const p = cellXY(a), q = cellXY(b);
  return Math.abs(p.x - q.x) <= 1 && Math.abs(p.y - q.y) <= 1;
};
export const neighbours = (i) => { const out = []; for (let j = 0; j < CELLS; j++) if (touching(i, j)) out.push(j); return out; };
const NEIGH = Array.from({ length: CELLS }, (_, i) => neighbours(i));

// Every beginning of every word (up to 8 letters), so the word finder can stop early. Built once per dictionary.
const prefixCache = new WeakMap();
const MAX_FIND = 8;
function prefixesOf(dict) {
  let p = prefixCache.get(dict);
  if (!p) {
    p = new Set();
    for (const w of dict) { if (w.length < MIN_WORD || w.length > MAX_FIND) continue; for (let i = 1; i < w.length; i++) p.add(w.slice(0, i)); }
    prefixCache.set(dict, p);
  }
  return p;
}

// What a word is worth on these stones. stones: the cells of the path, in order.
export function wordScore(stones) {
  let base = 0, wordMult = 1;
  for (const s of stones) { base += (VALUES[s.ch] || 1) * (s.lm || 1); if (s.wm > 1) wordMult = Math.max(wordMult, s.wm); }
  return base * wordMult * 10 + (stones.length >= LONG_WORD ? LONG_BONUS : 0);
}

export class ConnectGame {
  /**
   * @param seed  the board
   * @param dict  Set of words
   * @param opts  { rounds, sand (0-4 buried stones), auto, fixed }
   *              fixed ("Set in stone"): used stones stay where they are, no new letters drop in,
   *              and each word can be carved only once per game.
   *              auto (default true): each word (or pass) ends the round, as in solo and Race.
   *              Turn-based sets auto:false and calls nextRound() itself once everyone has played.
   */
  constructor(seed, dict, opts = {}) {
    this.seed = String(seed);
    this.dict = dict;
    this.rounds = opts.rounds || SOLO_ROUNDS;
    this.sand = Math.max(0, Math.min(4, Math.round(Number(opts.sand)) || 0));
    this.auto = opts.auto !== false;
    this.fixed = !!opts.fixed;
    this.used = new Set(); // fixed boards: words already carved
    this.k = 0;        // stones made so far (stone #k is the same letter for everyone on this seed)
    this.storms = 0;
    this.hints = 0;
    this.round = 0;
    this.played = 0;   // words + passes
    this.scores = {};
    this.ankhs = {};
    this.words = [];   // { text, points, by, round, long, eye }
    this.log = [];     // every accepted action, for replays
    this.cells = [];
    for (let i = 0; i < CELLS; i++) this.cells.push(this.makeStone(this.cells));
    if (this.sand) {
      const order = shuffled(this.cells.map((_, i) => i), makeRng(`${this.seed}:csand`));
      for (const i of order.slice(0, this.sand)) this.bury(this.cells[i]);
    }
    this.nextRound();
  }

  get over() { return this.round > this.rounds; }
  ankhsOf(by) { return this.ankhs[by] ?? START_ANKHS; }

  // Stone #k: its letter and whether it carries an ankh come from its own seeded stream.
  // The only thing that depends on the board is the vowel balance (never too few, never too many).
  makeStone(board) {
    const k = this.k++;
    const rand = makeRng(`${this.seed}:c${k}`);
    const open = board.filter((s) => s && !s.buried);
    const vowels = open.filter((s) => isVowel(s.ch)).length;
    const pool = open.length >= 8 && vowels < open.length * 0.28 ? VOWELS : open.length >= 8 && vowels > open.length * 0.52 ? CONS : BAG;
    const ch = pool[Math.floor(rand() * pool.length)];
    return { id: k, ch, lm: 1, wm: 1, ankh: rand() < ANKH_CHANCE, buried: 0 };
  }
  bury(s) { s.buried = BRUSHES_TO_DIG; s.lm = 1; s.wm = 1; s.ankh = false; }

  // A new round: last round's unused bonus squares fade, new ones are placed.
  // Gold = double letter, Lapis = triple letter (from round 2), Eye of Ra = double word.
  nextRound() {
    this.round += 1;
    for (const s of this.cells) { s.lm = 1; s.wm = 1; }
    if (this.over) return;
    const open = shuffled(this.cells.map((s, i) => i).filter((i) => !this.cells[i].buried), makeRng(`${this.seed}:cbonus${this.round}`));
    if (open[0] != null) this.cells[open[0]].wm = 2;
    if (open[1] != null) this.cells[open[1]].lm = 2;
    if (open[2] != null && this.round >= 2) this.cells[open[2]].lm = 3;
  }

  // Is this a legal trace? Returns the word, or null.
  read(path) {
    if (!Array.isArray(path) || path.length < MIN_WORD || path.length > CELLS) return null;
    const seen = new Set();
    let text = '';
    for (let n = 0; n < path.length; n++) {
      const i = path[n];
      if (!Number.isInteger(i) || i < 0 || i >= CELLS || seen.has(i) || this.cells[i].buried) return null;
      if (n && !touching(path[n - 1], i)) return null;
      seen.add(i);
      text += this.cells[i].ch;
    }
    return text;
  }

  // Do one action. Returns { ok:false, why } or { ok:true, ev }.
  //   ['w', [cells…]]   spell a word
  //   ['p']             pass (no word this round)
  //   ['s']             Sandstorm
  //   ['t', cell, 'X']  Transmute
  //   ['h']             Eye of Horus (the word it shows comes from findHint(); it changes nothing else)
  act(a, by = 'me') {
    if (this.over) return { ok: false, why: 'The game is over.' };
    if (!Array.isArray(a)) return { ok: false, why: 'Bad action.' };
    this.scores[by] ??= 0;
    this.ankhs[by] ??= START_ANKHS;
    let r;
    if (a[0] === 'w') r = this.word(a[1], by);
    else if (a[0] === 'p') r = { ok: true, ev: { type: 'pass', by, round: this.round } };
    else if (a[0] === 'n' && !this.auto) { this.nextRound(); this.log.push(['n']); return { ok: true, ev: { type: 'round', round: this.round } }; } // shared boards: the server says when a round ends
    else if (a[0] === 's') r = this.spend(by, 'storm', () => this.storm());
    else if (a[0] === 't') r = this.transmute(by, a[1], a[2]);
    else if (a[0] === 'h') r = this.spend(by, 'horus', () => ({ type: 'horus', n: this.hints++ }));
    else return { ok: false, why: 'Bad action.' };
    if (!r.ok) return r;
    r.ev.by = by;
    this.log.push(a[0] === 'w' ? ['w', a[1].slice()] : a.slice(0, 3));
    if (a[0] === 'w' || a[0] === 'p') {
      this.played += 1;
      if (this.auto) this.nextRound();
    }
    return r;
  }

  spend(by, power, fn) {
    const cost = POWERS[power].cost;
    if (this.ankhs[by] < cost) return { ok: false, why: `${POWERS[power].name} costs ${cost} ankh${cost === 1 ? '' : 's'}.` };
    const ev = fn();
    if (!ev) return { ok: false, why: 'That can\'t be done right now.' };
    this.ankhs[by] -= cost;
    return { ok: true, ev: { ...ev, cost } };
  }

  word(path, by) {
    const text = this.read(path);
    if (!text) return { ok: false, why: 'Stones must touch, and each can be used once.' };
    if (!this.dict.has(text)) return { ok: false, why: `${text} is not a word.` };
    if (this.fixed && this.used.has(text)) return { ok: false, why: `${text} was already carved.` };
    this.used.add(text);
    const stones = path.map((i) => this.cells[i]);
    const points = wordScore(stones);
    const eye = stones.some((s) => s.wm > 1);
    const gained = Math.min(stones.filter((s) => s.ankh).length, MAX_ANKHS - this.ankhs[by]);
    const ev = { type: 'word', text, points, path: path.slice(), eye, long: text.length >= LONG_WORD, round: this.round, ankhs: gained, brushed: [], unearthed: [], fresh: [], bonus: 0 };
    this.scores[by] += points;
    this.ankhs[by] += gained;
    // sand: every buried stone touching the word is brushed once
    const near = new Set();
    for (const i of path) for (const j of NEIGH[i]) if (this.cells[j].buried) near.add(j);
    for (const j of near) {
      const s = this.cells[j];
      s.buried -= 1;
      if (s.buried > 0) { ev.brushed.push(j); continue; }
      ev.unearthed.push(j);
      ev.bonus += UNEARTH_BONUS;
      this.scores[by] += UNEARTH_BONUS;
      if (this.ankhs[by] < MAX_ANKHS) { this.ankhs[by] += 1; ev.ankhs += 1; }
    }
    this.words.push({ text, points: points + ev.bonus, by, round: this.round, long: ev.long, eye });
    if (this.fixed) { // the board is set in stone: only the ankhs are used up
      for (const s of stones) s.ankh = false;
      return { ok: true, ev };
    }
    // used stones crumble; new ones drop into the same squares
    for (const i of path) this.cells[i] = null;
    for (const i of [...path].sort((p, q) => p - q)) {
      const s = this.makeStone(this.cells);
      this.cells[i] = s;
      // keep the chosen number of buried stones on the board
      if (this.sand && this.cells.filter((c) => c && c.buried).length < this.sand && makeRng(`${this.seed}:cbury${s.id}`)() < REBURY_CHANCE) this.bury(s);
      ev.fresh.push(i);
    }
    return { ok: true, ev };
  }

  // Sandstorm: every open stone changes place (buried ones stay put). Bonuses travel with their stones.
  storm() {
    const spots = this.cells.map((s, i) => i).filter((i) => !this.cells[i].buried);
    const stones = shuffled(spots.map((i) => this.cells[i]), makeRng(`${this.seed}:cstorm${this.storms++}`));
    spots.forEach((i, n) => { this.cells[i] = stones[n]; });
    return { type: 'storm' };
  }

  transmute(by, i, ch) {
    if (!Number.isInteger(i) || i < 0 || i >= CELLS || typeof ch !== 'string' || !/^[A-Z]$/.test(ch)) return { ok: false, why: 'Pick a stone and a letter.' };
    const s = this.cells[i];
    if (s.buried) return { ok: false, why: 'That stone is buried.' };
    if (s.ch === ch) return { ok: false, why: 'It is already that letter.' };
    return this.spend(by, 'transmute', () => { const from = s.ch; s.ch = ch; return { type: 'transmute', cell: i, from, ch }; });
  }

  // Every word that can be traced right now (3 to 8 letters): [{ text, path, points }], best first.
  findWords() {
    const prefixes = prefixesOf(this.dict);
    const best = new Map();
    const path = [];
    const used = new Array(CELLS).fill(false);
    const walk = (i, text) => {
      const s = this.cells[i];
      text += s.ch;
      path.push(i); used[i] = true;
      if (text.length >= MIN_WORD && this.dict.has(text) && !(this.fixed && this.used.has(text))) {
        const points = wordScore(path.map((c) => this.cells[c]));
        const cur = best.get(text);
        if (!cur || cur.points < points) best.set(text, { text, path: path.slice(), points });
      }
      if (text.length < MAX_FIND && prefixes.has(text)) for (const j of NEIGH[i]) if (!used[j] && !this.cells[j].buried) walk(j, text);
      path.pop(); used[i] = false;
    };
    for (let i = 0; i < CELLS; i++) if (!this.cells[i].buried) walk(i, '');
    return [...best.values()].sort((a, b) => b.points - a.points || (a.text < b.text ? -1 : 1));
  }

  // The word the Eye of Horus shows for hint number n: a random one, the same on every device.
  findHint(n) {
    const all = this.findWords().sort((a, b) => (a.text < b.text ? -1 : 1));
    if (!all.length) return null;
    return all[Math.floor(makeRng(`${this.seed}:chint${n}:${this.k}`)() * all.length)];
  }

  // End-of-game summary for one player.
  result(by = 'me') {
    const words = this.words.filter((w) => w.by === by);
    return {
      connect: true, total: this.scores[by] || 0, base: this.scores[by] || 0, bonuses: [],
      words: [...words].sort((a, b) => b.points - a.points), longest: words.reduce((m, w) => Math.max(m, w.text.length), 0),
      rounds: this.rounds, ankhsLeft: this.ankhsOf(by),
    };
  }
}

// Replay a finished run from its actions. Returns the game, or null if any action was not legal.
export function replayConnect(seed, dict, opts, actions, by = 'me') {
  if (!Array.isArray(actions) || actions.length > 400) return null;
  const g = new ConnectGame(seed, dict, opts);
  for (const a of actions) if (!g.act(a, by).ok) return null;
  return g;
}
