// Turn-based PvP + Moves leaderboard against a running server (TOG_LB_GUESTS=1). Usage: node tests/turns-and-moves.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
﻿// End-to-end: two guest clients play a turn-based game against a running server, plus a solo Moves run.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const port = process.argv[3];
const require = createRequire(`${root}/package.json`);
const WebSocket = require('ws');
const { generateBoard, canPlaceAt, scanWords, boardSeed, W, H } = await import(`${ROOTURL}/client/src/board.js`);
const { MovesGame } = await import(`${ROOTURL}/client/src/moves.js`);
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

function client(name) {
  const ws = new WebSocket(`ws://localhost:${port}/api/ws`);
  const c = { ws, name, room: null, msgs: [], waiters: [] };
  c.send = (t, d = {}) => ws.send(JSON.stringify({ t, ...d }));
  c.wait = (pred, ms = 8000) => new Promise((res, rej) => {
    const hit = c.msgs.find(pred); if (hit) return res(hit);
    const w = { pred, res }; c.waiters.push(w);
    setTimeout(() => rej(new Error(`${name}: timeout`)), ms);
  });
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t === 'room') c.room = m.room;
    if (m.t === 'welcome') c.id = m.id;
    c.msgs.push(m);
    for (const w of [...c.waiters]) if (w.pred(m)) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); }
  });
  return new Promise((r) => ws.on('open', () => { c.send('hello', { guestId: name, name }); r(c); }));
}

const A = await client('alice');
const B = await client('bob');
await A.wait((m) => m.t === 'welcome'); await B.wait((m) => m.t === 'welcome');

// ---- turn-based ----
A.send('create', { public: false });
const r0 = await A.wait((m) => m.t === 'room');
B.send('join', { key: `code:${r0.room.code}` });
await B.wait((m) => m.t === 'room');
A.send('settings', { mode: 'turns', perTurn: 2, turnsEach: 4, clock: 0, fresh: true });
await A.wait((m) => m.t === 'room' && m.room.settings.mode === 'turns' && m.room.settings.fresh);
A.send('addbot');
check(!!(await A.wait((m) => m.t === 'error')).msg.includes('Bots'), 'bots refused in turn-based');
A.send('start');
const st = await A.wait((m) => m.t === 'room' && m.room.phase === 'playing');
const tb0 = st.room.match.tb;
check(tb0.order.length === 2 && tb0.totalTurns === 8, `order ${tb0.order.length} players, ${tb0.totalTurns} turns`);
await sleep(5300); // countdown

const board = generateBoard(boardSeed(st.room.match), dict, list);
const sim = new MovesGame(board, dict, { sand: st.room.match.sand, combos: true, scarab: true, fresh: true });
const by = { [A.id]: A, [B.id]: B };
let rejectedOk = false, dragSeen = false;
for (const c of [A, B]) c.ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.t === 'tdrag' && m.by !== c.id) dragSeen = true; });

for (let guard = 0; guard < 40; guard++) {
  const room = A.room;
  if (room.phase === 'final') break;
  const tb = room.match.tb;
  for (let i = sim.moveNo; i < tb.log.length; i++) { const [id, x, y, who, turn] = tb.log[i]; sim.move(id, x, y, who, turn); }
  if (!tb.active) { await sleep(100); continue; }
  const me = by[tb.active], other = tb.active === A.id ? B : A;
  const mv = bestMove(sim);
  if (!rejectedOk) { // the wrong player tries to move
    other.send('tmove', { tileId: mv.id, x: mv.x, y: mv.y, n: tb.log.length });
    rejectedOk = !!(await other.wait((m) => m.t === 'tmove_rej', 3000).catch(() => null));
    check(rejectedOk, 'move out of turn rejected');
    me.send('tmove', { tileId: mv.id, x: mv.x, y: mv.y, n: tb.log.length + 5 });
    check(!!(await me.wait((m) => m.t === 'tmove_rej' && m.why.includes('changed'), 3000).catch(() => null)), 'stale move number rejected');
    me.send('tdrag', { tileId: mv.id, x: 2.5, y: 3.1 });
  }
  const before = tb.log.length;
  A.msgs = [];
  me.send('tmove', { tileId: mv.id, x: mv.x, y: mv.y, n: before });
  await A.wait((m) => m.t === 'room' && (m.room.phase === 'final' || (m.room.match?.tb?.log.length ?? 0) > before));
}
await sleep(200);
check(dragSeen, 'live drag relayed to the other player');
const fin = A.room;
check(fin.phase === 'final', 'game reached the final screen');
for (let i = sim.moveNo; i < fin.match.tb.log.length; i++) { const [id, x, y, who, turn] = fin.match.tb.log[i]; sim.move(id, x, y, who, turn); }
check(fin.match.tb.log.length === 16, `16 moves played (${fin.match.tb.log.length})`);
check(fin.match.totals[A.id] === (sim.scores[A.id] || 0) && fin.match.totals[B.id] === (sim.scores[B.id] || 0),
  `client replay matches server scores (A ${fin.match.totals[A.id]}, B ${fin.match.totals[B.id]})`);
check(Object.keys(fin.match.bestWords).length > 0, 'best words per player recorded');

// ---- solo moves leaderboard ----
A.send('moves_seed');
const { seed } = await A.wait((m) => m.t === 'moves_seed');
const g = new MovesGame(generateBoard(seed, dict, list), dict, { limit: 60 });
while (!g.over) { const m = bestMove(g); g.move(m.id, m.x, m.y); }
const total = g.result('me').total;
A.send('solo_result', { kind: 'moves', seed, count: 60, combos: true, scarab: true, moves: g.moves });
await sleep(300);
A.send('lb', { board: 'moves60' });
const lb = await A.wait((m) => m.t === 'lb' && m.board === 'moves60');
check(lb.rows[0]?.value === total, `server replayed solo run: ${lb.rows[0]?.value} == ${total}`);
A.send('solo_result', { kind: 'moves', seed, count: 60, combos: true, scarab: true, moves: g.moves }); // reuse
const fake = g.moves.slice(); fake[0] = [fake[0][0], 50, 50];
B.send('moves_seed'); const s2 = (await B.wait((m) => m.t === 'moves_seed')).seed;
B.send('solo_result', { kind: 'moves', seed: s2, count: 60, combos: true, scarab: true, moves: fake });
await sleep(300);
A.msgs = A.msgs.filter((m) => m.t !== 'lb');
A.send('lb', { board: 'moves60' });
const lb2 = await A.wait((m) => m.t === 'lb' && m.board === 'moves60');
check(lb2.rows.length === 1 && lb2.rows[0].games === 1, 'reused seed and tampered run both ignored');

console.log(fails ? `${fails} FAILURES` : 'SERVER OK');
process.exit(fails ? 1 : 0);

