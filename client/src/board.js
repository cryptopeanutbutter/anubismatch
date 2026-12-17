// Board generation, word scanning, scoring and the "Anubis's words" solver.
// Everything is driven by a seed so every player in a room can build the identical board.

export const W = 8;
export const H = 9;

// Letter values: common letters are cheap, awkward ones pay off.
export const VALUES = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 3, I: 1, J: 7, K: 4, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 9, R: 1, S: 1, T: 1, U: 1, V: 5, W: 4, X: 6, Y: 3, Z: 9,
};

// Length multiplier by word length.
export const LEN_MULT = [0, 0, 0, 1, 1.5, 2, 2.5, 3, 3.5, 4];

const COMMON_PAIRS = [
  'TH', 'ER', 'IN', 'AN', 'RE', 'ON', 'EN', 'AT', 'ES', 'ED', 'ST', 'OR', 'TE', 'AR',
  'AL', 'IT', 'IS', 'LE', 'NE', 'RA', 'RO', 'LI', 'NT', 'SE', 'DE', 'ME', 'CO', 'MA',
  'HE', 'EA', 'OU', 'IO', 'TO', 'NO', 'LA', 'RI', 'SA', 'TA', 'DI', 'PE', 'SH', 'CH',
];
const HARD_PAIRS = ['QU', 'ZE', 'ZA', 'XE', 'EX', 'OX', 'AX', 'JA', 'JO', 'KE', 'KI', 'VE', 'WA', 'WO', 'YE'];
const VOWELS = 'AAAEEEEIIIOOOU';
const CONSONANTS = 'BBCCDDDFGGHHLLLLMMNNNNPPRRRRRSSSSSTTTTTWY';
const HARD_SINGLES = 'KVWYXZJ';

export const PAIR_BONUS = 2; // flat bonus for using an awkward two-letter tile

// ---------- seeded RNG ----------
export function makeRng(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (const ch of String(seed)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];

// ---------- tiles ----------
export function tileSize(t) {
  return { w: t.dir === 'h' ? 2 : 1, h: t.dir === 'v' ? 2 : 1 };
}
export function tileCells(t, x = t.x, y = t.y) {
  if (t.dir === 'h') return [{ x, y }, { x: x + 1, y }];
  if (t.dir === 'v') return [{ x, y }, { x, y: y + 1 }];
  return [{ x, y }];
}

function makeTiles(rand) {
  const tiles = [];
  let id = 0;
  const pairs = [];
  const usedPairs = new Set();
  const hardCount = 1;
  while (pairs.length < hardCount) {
    const p = pick(rand, HARD_PAIRS);
    if (!usedPairs.has(p)) { usedPairs.add(p); pairs.push({ letters: p, hard: true }); }
  }
  while (pairs.length < 6) {
    const p = pick(rand, COMMON_PAIRS);
    if (!usedPairs.has(p)) { usedPairs.add(p); pairs.push({ letters: p, hard: false }); }
  }
  // shuffle so hard pairs land in either orientation
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  pairs.forEach((p, i) => {
    tiles.push({ id: id++, letters: p.letters, dir: i < 3 ? 'h' : 'v', bonus: p.hard ? PAIR_BONUS : 0 });
  });

  const singles = [];
  for (let i = 0; i < 3; i++) singles.push(pick(rand, VOWELS));
  if (rand() < 0.5) singles.push(pick(rand, HARD_SINGLES));
  while (singles.length < 6) singles.push(pick(rand, CONSONANTS));
  singles.forEach((l) => tiles.push({ id: id++, letters: l, dir: 's', bonus: 0 }));
  return tiles;
}

// ---------- grid scanning ----------
export function buildGrid(tiles) {
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  for (const t of tiles) {
    tileCells(t).forEach((c, i) => {
      grid[c.y][c.x] = { ch: t.letters[i] ?? t.letters[0], tile: t };
    });
  }
  return grid;
}

// Returns every maximal row/column run (3+ letters) that spells a dictionary word.
export function scanWords(tiles, dict) {
  const grid = buildGrid(tiles);
  const words = [];
  const flush = (run, dir) => {
    if (run.length < 3) return;
    const text = run.map((r) => r.ch).join('');
    if (!dict.has(text)) return;
    words.push({
      text,
      dir,
      cells: run.map((r) => ({ x: r.x, y: r.y, ch: r.ch })),
      tiles: [...new Set(run.map((r) => r.tile))],
    });
  };
  for (let y = 0; y < H; y++) {
    let run = [];
    for (let x = 0; x <= W; x++) {
      const g = x < W ? grid[y][x] : null;
      if (g) run.push({ ...g, x, y });
      else { flush(run, 'h'); run = []; }
    }
  }
  for (let x = 0; x < W; x++) {
    let run = [];
    for (let y = 0; y <= H; y++) {
      const g = y < H ? grid[y][x] : null;
      if (g) run.push({ ...g, x, y });
      else { flush(run, 'v'); run = []; }
    }
  }
  return words;
}

export function wordPoints(letters, tiles, gold = false) {
  let sum = 0;
  for (const ch of letters) sum += VALUES[ch] || 0;
  for (const t of tiles) sum += t.bonus || 0;
  return Math.round(sum * (LEN_MULT[letters.length] || 4) * (gold ? 2 : 1)) * 10;
}

// ---------- solver: best words that could be built from this tile set ----------
// A horizontal word can use: single tiles, horizontal pairs (both letters, in order),
// and vertical pairs (one of their letters). Vertical words are the mirror image.
export function solve(tiles, dictList) {
  const avail = {};
  for (const t of tiles) for (const ch of t.letters) avail[ch] = (avail[ch] || 0) + 1;
  const results = [];
  const used = new Array(tiles.length).fill(false);

  for (const word of dictList) {
    if (word.length > H) continue;
    // quick multiset reject
    let ok = true;
    const need = {};
    for (const ch of word) {
      need[ch] = (need[ch] || 0) + 1;
      if (need[ch] > (avail[ch] || 0)) { ok = false; break; }
    }
    if (!ok) continue;

    let best = null;
    for (const orient of ['h', 'v']) {
      if (orient === 'h' && word.length > W) continue;
      const cross = orient === 'h' ? 'v' : 'h';
      const chosen = [];
      const rec = (i) => {
        if (i === word.length) {
          const pts = wordPoints(word, chosen);
          if (!best || pts > best.points) best = { text: word, points: pts, dir: orient };
          return;
        }
        for (let k = 0; k < tiles.length; k++) {
          if (used[k]) continue;
          const t = tiles[k];
          let step = 0;
          if (t.dir === 's') { if (t.letters === word[i]) step = 1; }
          else if (t.dir === orient) { if (word.startsWith(t.letters, i)) step = 2; }
          else if (t.dir === cross) { if (t.letters.includes(word[i])) step = 1; }
          if (!step) continue;
          used[k] = true; chosen.push(t);
          rec(i + step);
          used[k] = false; chosen.pop();
        }
      };
      rec(0);
    }
    if (best) results.push(best);
  }
  results.sort((a, b) => b.points - a.points || b.text.length - a.text.length);
  return results;
}

// ---------- placement ----------
function canPlaceAt(tiles, t, x, y) {
  const { w, h } = tileSize(t);
  if (x < 0 || y < 0 || x + w > W || y + h > H) return false;
  const mine = tileCells(t, x, y);
  for (const o of tiles) {
    if (o === t || o.x == null) continue;
    for (const c of tileCells(o)) if (mine.some((m) => m.x === c.x && m.y === c.y)) return false;
  }
  return true;
}
export { canPlaceAt };

function scatter(tiles, rand, dict) {
  for (let attempt = 0; attempt < 300; attempt++) {
    tiles.forEach((t) => { t.x = null; t.y = null; });
    let failed = false;
    // place big tiles first
    const order = [...tiles].sort((a, b) => (b.dir !== 's') - (a.dir !== 's'));
    for (const t of order) {
      let placed = false;
      for (let i = 0; i < 200 && !placed; i++) {
        const x = Math.floor(rand() * W);
        const y = Math.floor(rand() * H);
        if (canPlaceAt(tiles, t, x, y)) { t.x = x; t.y = y; placed = true; }
      }
      if (!placed) { failed = true; break; }
    }
    if (!failed && scanWords(tiles, dict).length === 0) return true;
  }
  return false;
}

// Build a playable board for a seed. Rejects letter sets with too few good words.
export function generateBoard(seed, dict, dictList) {
  const rand = makeRng(seed);
  let bestTry = null;
  for (let tries = 0; tries < 12; tries++) {
    const tiles = makeTiles(rand);
    const possible = solve(tiles, dictList);
    const long = possible.filter((p) => p.text.length >= 5).length;
    const quality = possible.length + long * 3;
    if (!bestTry || quality > bestTry.quality) bestTry = { tiles, possible, quality };
    if (possible.length >= 45 && long >= 6) break;
  }
  scatter(bestTry.tiles, rand, dict);
  return { seed, tiles: bestTry.tiles, possible: bestTry.possible };
}

// The golden scarab lands on a tile for a few seconds at a time. The schedule comes from the
// seed, so every player in a room sees it on the same stone at the same moment.
export const SCARAB_SECS = 8;
export function scarabSchedule(seed, tiles, duration) {
  const rand = makeRng(`${seed}:scarab`);
  const n = Math.max(2, Math.round(duration / 30));
  const startAt = 6, endAt = duration - 4;
  const seg = (endAt - startAt) / n;
  const events = [];
  let last = -1;
  for (let i = 0; i < n; i++) {
    const start = startAt + i * seg + rand() * Math.max(0, seg - SCARAB_SECS - 2);
    let id;
    do { id = tiles[Math.floor(rand() * tiles.length)].id; } while (id === last && tiles.length > 1);
    last = id;
    events.push({ start, end: start + SCARAB_SECS, tileId: id });
  }
  return events;
}

// Combo multiplier for the Nth word in a chain (words within COMBO_WINDOW ms of each other).
export const COMBO_WINDOW = 2500;
export function comboMult(chain) {
  // 3rd word ×1.5, then +0.25 a word, capped at ×3 (was ×2, +0.5, cap ×5: chaining was the whole game)
  if (chain < 3) return 1;
  return Math.min(3, 1.5 + (chain - 3) * 0.25);
}

// Which board a player gets in a match: split-board team games give each team its own board.
export const boardSeed = (m, team) => (m.split || m.mode === 'team-split' ? `${m.seed}:r${m.round}:${team || 'A'}` : `${m.seed}:r${m.round}`);

// Sand-covered stones: a couple of stones start buried (letters hidden, can't move or spell with
// them) until words are carved next to them. Seeded, so every player in a room buries the same
// stones. Valuable stones (rare letters, awkward pairs) are the likeliest to be buried.
export const BURY_COUNT = 2;
export const BRUSHES_TO_DIG = 2;
export const UNEARTH_BONUS = 40;
export function pickBuried(seed, tiles, n = BURY_COUNT) {
  const rand = makeRng(`${seed}:sand`);
  const worth = (t) => [...t.letters].reduce((a, ch) => a + (VALUES[ch] || 0), 0) + (t.bonus || 0);
  const ranked = tiles.map((t) => ({ t, w: worth(t) + rand() * 3 })).sort((a, b) => b.w - a.w);
  const pool = ranked.slice(0, Math.min(5, ranked.length));
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0].t.id);
  return out;
}

// ---------- Dig Deeper (endless survival) ----------
// When a word sinks, new stones rise from deeper layers. Stone #k of a run is drawn from its own
// seeded stream, so every player in a room gets the same sequence of new stones.
export const ENDLESS = {
  startSecs: 60, maxSecs: 90, wordsPerLayer: 5,
  // seconds of sand a word refills: by length, plus up to +6s for valuable letters
  // (every letter point above 1 adds a third of a second: QUIZ +5s, JAZZ +6s, CAT +0s)
  timeFor: (len, text = '') => (len <= 3 ? 3 : len === 4 ? 5 : len === 5 ? 7 : len === 6 ? 9 : 12)
    + Math.min(6, Math.round([...text].reduce((n, c) => n + Math.max(0, (VALUES[c] || 1) - 1), 0) / 3)),
  multFor: (depth) => 1 + 0.2 * (depth - 1),
  drainFor: (depth) => 1 + 0.08 * (depth - 1),
};
const VOWEL_SET = 'AEIOU';
export function makeLayerTile(seed, k, depth, needVowel) {
  const rand = makeRng(`${seed}:stone${k}`);
  const rare = Math.min(0.35, 0.06 + 0.04 * (depth - 1));
  if (needVowel) return { id: 1000 + k, letters: pick(rand, 'AEIOUAEIOE'), dir: 's', bonus: 0 };
  if (rand() < 0.38) {
    const hard = rand() < rare;
    const p = pick(rand, hard ? HARD_PAIRS : COMMON_PAIRS);
    return { id: 1000 + k, letters: p, dir: rand() < 0.5 ? 'h' : 'v', bonus: hard ? PAIR_BONUS : 0 };
  }
  const r = rand();
  const letter = r < rare ? pick(rand, HARD_SINGLES) : r < 0.42 ? pick(rand, VOWELS) : pick(rand, CONSONANTS);
  return { id: 1000 + k, letters: letter, dir: 's', bonus: 0 };
}
export const countVowels = (tiles) => tiles.reduce((n, t) => n + [...t.letters].filter((c) => VOWEL_SET.includes(c)).length, 0);
// Find a free spot for a new stone that doesn't instantly spell a word (falls back to any free spot).
export function placeNewTile(tiles, t, seed, k, dict) {
  const rand = makeRng(`${seed}:spot${k}`);
  let fallback = null;
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(rand() * W), y = Math.floor(rand() * H);
    if (!canPlaceAt(tiles, t, x, y)) continue;
    t.x = x; t.y = y;
    if (!fallback) fallback = { x, y };
    if (scanWords([...tiles, t], dict).length === 0) return true;
  }
  if (fallback) { t.x = fallback.x; t.y = fallback.y; return true; }
  return false;
}
