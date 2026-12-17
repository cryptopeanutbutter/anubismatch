// Combo table, Dig Deeper replay, Elo pair limit, ranked gate, flood limit. Server must NOT have TOG_LB_GUESTS. Usage: node tests/endless-elo-flood.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// Dig Deeper replay, Elo pair limit, ranked gate, flood protection.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const port = process.argv[3];
const WebSocket = createRequire(`${root}/package.json`)('ws');
const { generateBoard, canPlaceAt, scanWords, comboMult, W, H } = await import(`${ROOTURL}/client/src/board.js`);
const { MovesGame, replay } = await import(`${ROOTURL}/client/src/moves.js`);
const list = fs.readFileSync(`${root}/client/public/words.txt`, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const dict = new Set(list);
let fails = 0;
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function bestMove(g) { let best = null; for (const t of g.tiles) { if (g.buried.has(t.id)) continue; const ox = t.x, oy = t.y;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if ((x === ox && y === oy) || !canPlaceAt(g.tiles, t, x, y)) continue; t.x = x; t.y = y;
    const v = scanWords(g.tiles.filter((s) => !g.buried.has(s.id)), dict).filter((w) => !g.found.has(w.text)).reduce((a, w) => a + w.text.length, 0);
    if (!best || v > best.v) best = { v, id: t.id, x, y }; } t.x = ox; t.y = oy; } return best; }

// ---- combo table ----
check(comboMult(2) === 1 && comboMult(3) === 1.5 && comboMult(5) === 2 && comboMult(20) === 3, 'combo table x1.5 / +0.25 / cap x3');

// ---- Dig Deeper engine ----
{
  const board = generateBoard('deep-test', dict, list);
  const g = new MovesGame(board, dict, { endless: true });
  let at = 500, words = 0, sunk = 0, risen = 0;
  for (let i = 0; i < 400; i++) {
    const mv = bestMove(g);
    if (!mv) break;
    const r = g.move(mv.id, mv.x, mv.y, 'me', null, at);
    if (!r.ok) break;
    words += r.ev.words.length; sunk += r.ev.sunk.length; risen += r.ev.risen.length;
    at += 900;
  }
  const res = g.result('me', { allStones: false });
  check(words > 20 && sunk > 0 && risen > 0 && g.depth > 2, `Dig Deeper run: ${words} words, layer ${g.depth}, ${sunk} sunk / ${risen} risen, total ${res.total}`);
  // a slow player: the sand runs out
  const slow = new MovesGame(board, dict, { endless: true });
  check(!slow.move(g.moves[0][0], g.moves[0][1], g.moves[0][2], 'me', null, 70000).ok, 'move after 70s with no words: sand ran out');
  const again = replay(generateBoard('deep-test', dict, list), dict, { endless: true }, g.moves);
  check(again && again.result('me', { allStones: false }).total === res.total && again.depth === g.depth, 'Dig Deeper replay is identical');
}

// ---- Elo pair limit: always on a throwaway file, never the real elo.json ----
{
  const os = await import('node:os');
  process.env.TOG_ELO_FILE = path.join(os.tmpdir(), `anubis-elo-unit-${process.pid}.json`);
  const { rateMatch } = await import(`${ROOTURL}/server/elo-store.js`);
  const deltas = [];
  for (let i = 0; i < 5; i++) deltas.push(rateMatch([{ id: 'dmain', name: 'main', score: 100 }, { id: 'dalt', name: 'alt', score: 0 }], 'solo'));
  check(deltas.slice(0, 3).every((d) => d.dmain > 0) && deltas.slice(3).every((d) => d.dmain === 0 && d.dalt === 0), `same pair trades Elo 3x per day, then 0 (${deltas.map((d) => d.dmain).join(', ')})`);
  const d3 = rateMatch([{ id: 'dmain', name: 'main', score: 100 }, { id: 'dalt', name: 'alt', score: 0 }, { id: 'dother', name: 'o', score: 200 }], 'solo');
  check(d3.dother > 0 && d3.dmain < 0 && d3.dalt < 0, `a third player still trades Elo with both (main ${d3.dmain}, alt ${d3.dalt}, other ${d3.dother})`);
}

// ---- server ----
function client(name) {
  const ws = new WebSocket(`ws://localhost:${port}/api/ws`);
  const c = { ws, name, room: null, waiters: [], scores: {}, closed: false };
  c.send = (t, d = {}) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t, ...d })); };
  c.wait = (pred, ms = 15000) => new Promise((res, rej) => { const w = { pred, res }; c.waiters.push(w); setTimeout(() => rej(new Error(`${name}: timeout`)), ms); });
  ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.t === 'room') c.room = m.room; if (m.t === 'welcome') c.id = m.id; if (m.t === 'scores') c.scores = m.scores;
    for (const w of [...c.waiters]) if (w.pred(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); } });
  ws.on('close', () => { c.closed = true; });
  return new Promise((r) => ws.on('open', () => { c.send('hello', { guestId: name, name }); r(c); }));
}
const G = await client('guesty');
await sleep(300);
G.send('queue', { mode: 'ffa' });
const err = await G.wait((m) => m.t === 'error', 3000).catch(() => null);
check(err && /Discord/.test(err.msg), `guest can't queue ranked: "${err?.msg}"`);

// Dig Deeper multiplayer: honest moves streamed, fake score ignored
const A = await client('digger');
await sleep(300);
A.send('create', {}); await A.wait((m) => m.t === 'room');
A.send('settings', { mode: 'endless' }); await A.wait((m) => m.t === 'room' && m.room.settings.mode === 'endless');
A.send('start');
const st = await A.wait((m) => m.t === 'room' && m.room.phase === 'playing');
const mm = st.room.match;
const { boardSeed } = await import(`${ROOTURL}/client/src/board.js`);
const g = new MovesGame(generateBoard(boardSeed(mm), dict, list), dict, { sand: mm.sand, endless: true });
const playStart = Date.now() + (mm.startAt - st.now);
await sleep(Math.max(0, playStart - Date.now()) + 100);
for (let i = 0; i < 12; i++) { const mv = bestMove(g); g.move(mv.id, mv.x, mv.y, 'me', null, Date.now() - playStart); await sleep(300); }
A.send('score', { round: 1, score: 999999 });
A.send('final', { round: 1, total: 999999, depth: 99, from: 0, moves: g.moves });
const end = await A.wait((m) => m.t === 'room' && m.room.phase === 'final', 20000);
const expect = g.result('me', { allStones: false }).total;
check(end.room.match.totals[A.id] === expect, `Dig Deeper multiplayer scored by replay (${end.room.match.totals[A.id]} vs ${expect}), fake 999999 ignored`);

// flood: 2000 messages at once closes the connection, the server stays up
const F = await client('flooder');
await sleep(300);
for (let i = 0; i < 2000; i++) F.send('list');
await sleep(800);
check(F.closed, 'flooding connection was closed');
const H2 = await client('after');
const ok = await H2.wait((m) => m.t === 'welcome', 3000).catch(() => null);
check(!!ok, 'server still answers new players');
console.log(fails ? `${fails} FAILURES` : 'MORE OK');
process.exit(fails ? 1 : 0);
