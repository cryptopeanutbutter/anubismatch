// Saved replays against a running server (TOG_LB_GUESTS=1 TOG_FREE_SLOTS=2). Usage: node tests/replays.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
    const i = c.msgs.findIndex(pred); if (i >= 0) return res(c.msgs.splice(i, 1)[0]);
    const w = { pred, res }; c.waiters.push(w);
    setTimeout(() => rej(new Error(`${name}: timeout`)), ms);
  });
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    if (m.t === 'room') c.room = m.room;
    if (m.t === 'welcome') c.id = m.id;
    const w = c.waiters.find((x) => x.pred(m));
    if (w) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); } else c.msgs.push(m);
  });
  return new Promise((r) => ws.on('open', () => { c.send('hello', { guestId: name, name }); r(c); }));
}

const A = await client('rpalice');
const B = await client('rpbob');
const wa = await A.wait((m) => m.t === 'welcome'); await B.wait((m) => m.t === 'welcome');
check(wa.canSave === true && wa.premium === false, 'welcome says replays can be saved, not premium');

// ---- a solo Moves run becomes a replay ----
async function soloRun(c, n = 8) {
  c.send('moves_seed');
  const { seed } = await c.wait((m) => m.t === 'moves_seed' && m.seed);
  const g = new MovesGame(generateBoard(seed, dict, list), dict, { limit: 60 });
  for (let i = 0; i < n; i++) { const m = bestMove(g); g.move(m.id, m.x, m.y); }
  c.send('solo_result', { kind: 'moves', seed, count: 60, combos: true, scarab: true, moves: g.moves });
  const ready = await c.wait((m) => m.t === 'replay_ready');
  return { seed, g, rid: ready.rid };
}
const run1 = await soloRun(A);
check(!!run1.rid, 'server offered a replay of the solo run');
B.send('replay_save', { rid: run1.rid });
check((await B.wait((m) => m.t === 'replay_saved')).ok === false, 'someone who was not in the game cannot save it');
A.send('replay_save', { rid: run1.rid });
const s1 = await A.wait((m) => m.t === 'replay_saved');
check(s1.ok && s1.count === 1 && s1.limit === 2, `saved (${s1.count}/${s1.limit})`);
A.send('replay_save', { rid: run1.rid });
const s1b = await A.wait((m) => m.t === 'replay_saved');
check(s1b.ok && s1b.already && s1b.count === 1, 'saving the same game twice keeps one copy');
A.send('replay_list');
const l1 = await A.wait((m) => m.t === 'replays');
check(l1.items.length === 1 && l1.items[0].score === run1.g.result('me').total && l1.items[0].label === 'Moves · 60', `list shows it: "${l1.items[0]?.label}", ${l1.items[0]?.score} pts`);
A.send('replay_get', { id: l1.items[0].id });
const got = await A.wait((m) => m.t === 'replay');
{
  const r = got.rec.rounds[0];
  const g = new MovesGame(generateBoard(r.boards[A.id], dict, list), dict, got.rec.opts);
  for (const m of r.logs[A.id]) g.move(m[0], m[1], m[2], A.id);
  check(g.result(A.id).total === r.scores[A.id] && r.scores[A.id] === run1.g.result('me').total, `replaying the saved moves gives the same score (${r.scores[A.id]})`);
}
B.send('replay_get', { id: l1.items[0].id });
check((await B.wait((m) => m.t === 'replay')).rec === null, 'another player cannot open my replay');
A.send('replay_rename', { id: l1.items[0].id, name: '  My   best run  ' });
check((await A.wait((m) => m.t === 'replays')).items[0].name === 'My best run', 'rename');

// ---- slots (the test server allows 2 for free players) ----
await sleep(2100);
const run2 = await soloRun(A);
A.send('replay_save', { rid: run2.rid });
check((await A.wait((m) => m.t === 'replay_saved')).count === 2, 'second replay saved (2/2)');
await sleep(2100);
const run3 = await soloRun(A);
A.send('replay_save', { rid: run3.rid });
const full = await A.wait((m) => m.t === 'replay_saved');
check(!full.ok && full.full, `third refused: "${full.why}"`);
A.send('replay_delete', { id: l1.items[0].id });
check((await A.wait((m) => m.t === 'replays')).items.length === 1, 'delete frees a slot');
A.send('replay_save', { rid: run3.rid });
check((await A.wait((m) => m.t === 'replay_saved')).ok, 'then the third one saves');

// ---- a timed multiplayer match: both players can save, each can watch the other's board ----
A.send('create', { public: false });
const r0 = await A.wait((m) => m.t === 'room');
B.send('join', { key: `code:${r0.room.code}` });
await B.wait((m) => m.t === 'room');
A.send('start');
for (let round = 1; round <= 3; round++) {
  await A.wait((m) => m.t === 'room' && m.room.phase === 'playing' && m.room.match.round === round, 15000);
  const m = A.room.match;
  await sleep(Math.max(0, m.startAt - Date.now()) + 200);
  for (const c of [A, B]) {
    const g = new MovesGame(generateBoard(boardSeed(m), dict, list), dict, { sand: m.sand, combos: true, scarab: true, duration: m.duration });
    const moves = [];
    for (let i = 0; i < 4; i++) { const mv = bestMove(g); const at = 300 + i * 400; g.move(mv.id, mv.x, mv.y, c.id, null, at); moves.push([mv.id, mv.x, mv.y, at]); }
    c.send('mlog', { round, from: 0, moves });
    c.send('final', { round, from: moves.length, moves: [] });
  }
  await A.wait((x) => x.t === 'room' && (x.room.phase === 'between' || x.room.phase === 'final') && x.room.match.round === round, 15000);
  if (round < 3) A.send('next');
}
const fin = A.room;
check(fin.phase === 'final' && !!fin.match.rid, 'final screen carries a replay id');
B.send('replay_save', { rid: fin.match.rid });
const sb = await B.wait((m) => m.t === 'replay_saved');
check(sb.ok, 'the other player saves the match');
B.send('replay_list');
const lb = await B.wait((m) => m.t === 'replays');
const item = lb.items[0];
check(item.rounds === 3 && item.players.length === 2 && item.of === 2 && item.place >= 1, `match card: ${item.rounds} tombs, ${item.players.map((p) => `${p.name} ${p.score}`).join(' / ')}, placed ${item.place}`);
B.send('replay_get', { id: item.id });
const mrec = (await B.wait((m) => m.t === 'replay')).rec;
let same = mrec.rounds.length === 3;
for (const r of mrec.rounds) for (const id of [A.id, B.id]) {
  const g = new MovesGame(generateBoard(r.boards[id], dict, list), dict, { ...mrec.opts, duration: r.duration });
  for (const m of r.logs[id]) g.move(m[0], m[1], m[2], id, null, m[3]);
  if (g.result(id).total !== r.scores[id]) same = false;
}
check(same, 'every round of both players replays to the recorded score');

// ---- Anubis Connect solo run: scored by the server from the actions ----
{
  const { ConnectGame } = await import(`${ROOTURL}/client/src/connect.js`);
  await sleep(2100);
  A.send('moves_seed');
  const { seed } = await A.wait((m) => m.t === 'moves_seed' && m.seed);
  const g = new ConnectGame(seed, dict, { rounds: 5, sand: 2 });
  g.act(['s']);
  while (!g.over) g.act(['w', g.findWords()[0].path]);
  A.send('solo_result', { kind: 'connect', seed, actions: g.log });
  const sc = await A.wait((m) => m.t === 'connect_scored');
  check(sc.total === g.result().total && sc.total > 0, `Connect run replayed by the server: ${sc.total} == ${g.result().total}`);
  A.send('lb', { board: 'connect' });
  const lbc = await A.wait((m) => m.t === 'lb' && m.board === 'connect');
  check(lbc.rows[0]?.value === sc.total, 'and it is on the Connect leaderboard');
  await sleep(2100);
  A.send('moves_seed');
  const s2 = (await A.wait((m) => m.t === 'moves_seed' && m.seed)).seed;
  A.send('solo_result', { kind: 'connect', seed: s2, actions: g.log }); // another board's actions won't be legal words here
  await sleep(400);
  A.send('lb', { board: 'connect' });
  const lbd = await A.wait((m) => m.t === 'lb' && m.board === 'connect');
  check(lbd.rows.length === 1 && lbd.rows[0].games === 1, 'a made-up Connect run is ignored');
}

console.log(fails ? `${fails} FAILURES` : 'REPLAYS OK');
process.exit(fails ? 1 : 0);
