// Timed rounds scored by replay; a cheater sends fake scores. Server needs TOG_LB_GUESTS=1. Usage: node tests/timed-anticheat.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// Timed multiplayer round: honest player vs a cheater who sends fake scores; plus team-claim replay.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const port = process.argv[3];
const WebSocket = createRequire(`${root}/package.json`)('ws');
const { generateBoard, canPlaceAt, scanWords, boardSeed, W, H } = await import(`${ROOTURL}/client/src/board.js`);
const { MovesGame, replayGroup } = await import(`${ROOTURL}/client/src/moves.js`);
const list = fs.readFileSync(`${root}/client/public/words.txt`, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const dict = new Set(list);
let fails = 0;
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bestMove(g) {
  let best = null;
  for (const t of g.tiles) {
    if (g.buried.has(t.id)) continue;
    const ox = t.x, oy = t.y;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if ((x === ox && y === oy) || !canPlaceAt(g.tiles, t, x, y)) continue;
      t.x = x; t.y = y;
      const v = scanWords(g.tiles.filter((s) => !g.buried.has(s.id)), dict).filter((w) => !g.found.has(w.text)).reduce((a, w) => a + w.text.length, 0);
      if (!best || v > best.v) best = { v, id: t.id, x, y };
    }
    t.x = ox; t.y = oy;
  }
  return best;
}

// --- engine: teammates making the same word ---
{
  const board = generateBoard('claim-test', dict, list);
  const solo = new MovesGame(board, dict, { duration: 90 });
  const moves = [];
  for (let i = 0; i < 6; i++) { const m = bestMove(solo); solo.move(m.id, m.x, m.y, 'me', null, 1000 + i * 1000); moves.push([m.id, m.x, m.y, 1000 + i * 1000]); }
  const delayed = moves.map((m) => [m[0], m[1], m[2], m[3] + 300]); // teammate does the same thing 0.3s later
  const games = replayGroup(board, dict, { duration: 90 }, [{ id: 'p1', moves }, { id: 'p2', moves: delayed }]);
  const r1 = games.get('p1').result('p1'), r2 = games.get('p2').result('p2');
  check(r1.base > 0 && r2.words.length === 0, `teammate copying words scores nothing (p1 ${r1.base}, p2 ${r2.base} from unearthing only)`);
  const past = new MovesGame(board, dict, { duration: 90 });
  check(!past.move(moves[0][0], moves[0][1], moves[0][2], 'me', null, 95000).ok, 'move after the sand ran out rejected');
}

// --- live server ---
function client(name) {
  const ws = new WebSocket(`ws://localhost:${port}/api/ws`);
  const c = { ws, name, room: null, msgs: [], waiters: [], scores: {} };
  c.send = (t, d = {}) => ws.send(JSON.stringify({ t, ...d }));
  c.wait = (pred, ms = 15000) => new Promise((res, rej) => {
    const w = { pred, res }; c.waiters.push(w);
    setTimeout(() => rej(new Error(`${name}: timeout`)), ms);
  });
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t === 'room') c.room = m.room;
    if (m.t === 'welcome') c.id = m.id;
    if (m.t === 'scores') c.scores = m.scores;
    for (const w of [...c.waiters]) if (w.pred(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); }
  });
  return new Promise((r) => ws.on('open', () => { c.send('hello', { guestId: name, name }); r(c); }));
}
const A = await client('honest'); const B = await client('cheater');
await sleep(400);
A.send('create', {}); const r0 = await A.wait((m) => m.t === 'room');
B.send('join', { key: `code:${r0.room.code}` }); await B.wait((m) => m.t === 'room');
A.send('settings', { duration: 60 }); await sleep(200);
A.send('start');
const st = await A.wait((m) => m.t === 'room' && m.room.phase === 'playing');
const m = st.room.match;
const board = generateBoard(boardSeed(m), dict, list);
const g = new MovesGame(board, dict, { sand: m.sand, duration: m.duration });
const playStart = Date.now() + (m.startAt - st.now);
await sleep(Math.max(0, playStart - Date.now()) + 100);
// honest: 20 moves, one every ~400ms, streamed in batches like the game does
const log = [];
for (let i = 0; i < 20; i++) {
  const mv = bestMove(g);
  const at = Date.now() - playStart;
  g.move(mv.id, mv.x, mv.y, 'me', null, at);
  log.push(g.moves[g.moves.length - 1]);
  if (i % 5 === 4) A.send('mlog', { round: 1, from: log.length - 5, moves: log.slice(-5) });
  await sleep(400);
}
// cheater: fake live score + fake final with no moves
B.send('score', { round: 1, score: 999999 });
B.send('mlog', { round: 1, from: 0, moves: [[0, 0, 0, 100]] }); // the cheater "moves" a stone onto an illegal/unchecked spot
await sleep(600);
check((B.scores[B.id] || 0) < 1000, `fake live score ignored (shown: ${B.scores[B.id] || 0})`);
check(A.scores[A.id] === g.result('me', { allStones: false }).base, `live score computed by server (${A.scores[A.id]})`);
// duplicate/overlapping batch must not double count
A.send('mlog', { round: 1, from: 15, moves: log.slice(15) });
A.send('final', { round: 1, total: 5, from: 20, moves: [] });
B.send('final', { round: 1, total: 999999, words: [{ text: 'QUIZZIFY', points: 99999 }], from: 1, moves: [] });
const end = await A.wait((x) => x.t === 'room' && x.room.phase === 'between', 20000);
const expectA = g.result('me', { allStones: true }).total;
check(end.room.match.totals[A.id] === expectA, `honest total = replay (${end.room.match.totals[A.id]} vs ${expectA}), claimed 5 ignored`);
check(end.room.match.totals[B.id] < 1000, `cheater's 999999 ignored (got ${end.room.match.totals[B.id]})`);
check(!(end.room.match.last.tops[B.id] || []).some((w) => w.text === 'QUIZZIFY'), 'cheater\'s fake word not listed');
console.log(fails ? `${fails} FAILURES` : 'TIMED OK');
process.exit(fails ? 1 : 0);
