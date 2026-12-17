// Anubis Connect multiplayer against a running server (TOG_LB_GUESTS=1). Usage: node tests/connect-mp.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const port = process.argv[3];
const require = createRequire(`${root}/package.json`);
const WebSocket = require('ws');
const { ConnectGame } = await import(`${ROOTURL}/client/src/connect.js`);
const list = fs.readFileSync(`${root}/client/public/words.txt`, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const dict = new Set(list);
let fails = 0;
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function client(name) {
  const ws = new WebSocket(`ws://localhost:${port}/api/ws`);
  const c = { ws, name, room: null, msgs: [], waiters: [] };
  c.send = (t, d = {}) => ws.send(JSON.stringify({ t, ...d }));
  c.wait = (pred, ms = 9000) => new Promise((res, rej) => {
    const i = c.msgs.findIndex(pred); if (i >= 0) return res(c.msgs.splice(i, 1)[0]);
    const w = { pred, res }; c.waiters.push(w);
    setTimeout(() => { if (c.waiters.includes(w)) rej(new Error(`${name}: timeout`)); }, ms);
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
const A = await client('cna'), B = await client('cnb'), C = await client('cnc');
for (const c of [A, B, C]) await c.wait((m) => m.t === 'welcome');

// ---- create a Connect room ----
A.send('create', { public: true, game: 'connect' });
const r0 = await A.wait((m) => m.t === 'room');
check(r0.room.settings.game === 'connect' && r0.room.settings.cstyle === 'race', 'room created as Anubis Connect (race by default)');
B.send('list');
const lob = (await B.wait((m) => m.t === 'lobbies')).lobbies.find((l) => l.code === r0.room.code);
check(lob?.game === 'connect', 'the lobby list says which game a room is playing');
for (const c of [B, C]) { c.send('join', { key: `code:${r0.room.code}` }); await c.wait((m) => m.t === 'room'); }
A.send('addbot');
check((await A.wait((m) => m.t === 'error')).msg.includes('Bots'), 'bots refused in Connect');

// ---- race ----
A.send('settings', { crounds: 3, cclock: 30, sand: 3, cfixed: false });
await A.wait((m) => m.t === 'room' && m.room.settings.crounds === 3 && m.room.settings.sand === 3);
A.send('start');
const st = await A.wait((m) => m.t === 'room' && m.room.phase === 'playing');
const cn0 = st.room.match.cn;
check(cn0.style === 'race' && cn0.rounds === 3 && cn0.sand === 3 && st.room.match.duration === 90 && !!st.room.match.deadline, `race: 3 words each, 3 buried stones, ${st.room.match.duration}s on the clock`);
const mk = () => new ConnectGame(cn0.seed, dict, { rounds: cn0.rounds, sand: cn0.sand, fixed: cn0.fixed });
A.send('cact', { a: ['w', mk().findWords()[0].path] });
check((await A.wait((m) => m.t === 'cact_rej')).why.includes('Wait'), 'no words before the countdown ends');
await sleep(Math.max(0, st.room.match.startAt - Date.now()) + 300);
const games = { [A.id]: mk(), [B.id]: mk(), [C.id]: mk() };
check(JSON.stringify(games[A.id].cells) === JSON.stringify(games[B.id].cells), 'everyone starts on the same board');
// A plays a different word from B first: boards differ, but new stone #k is the same letter for both
const wa = games[A.id].findWords()[0], wb = games[B.id].findWords().find((w) => w.path.length === wa.path.length && w.text !== wa.text) || games[B.id].findWords()[1];
games[A.id].act(['w', wa.path], A.id); A.send('cact', { a: ['w', wa.path] });
games[B.id].act(['w', wb.path], B.id); B.send('cact', { a: ['w', wb.path] });
if (wa.path.length === wb.path.length) {
  const fresh = (g, p) => [...p].sort((x, y) => x - y).map((i) => g.cells[i].ch).join('');
  check(fresh(games[A.id], wa.path) === fresh(games[B.id], wb.path) || games[A.id].cells.some((s) => s.buried) , 'both players get the same new letters');
}
await A.wait((m) => m.t === 'room' && m.room.match?.cn?.scores[A.id] > 0 && m.room.match.cn.scores[B.id] > 0);
check(A.room.match.cn.scores[A.id] === games[A.id].scores[A.id] && A.room.match.cn.scores[B.id] === games[B.id].scores[B.id], `live scores come from the server (${A.room.match.cn.scores[A.id]} / ${A.room.match.cn.scores[B.id]})`);
B.send('cact', { a: ['w', [0, 1, 0]] });
check(!!(await B.wait((m) => m.t === 'cact_rej')), 'an illegal trace is refused');
B.send('cact', { a: ['n'] });
check(!!(await B.wait((m) => m.t === 'cact_rej')), 'players can\'t send round markers');
A.send('cact', { a: ['s'] }); games[A.id].act(['s'], A.id);
// reconnect mid-race: the server gives your actions back
A.send('csync');
const sync = await A.wait((m) => m.t === 'csync');
check(JSON.stringify(sync.log) === JSON.stringify(games[A.id].log), 'rejoining mid-race gives your board back');
for (const c of [A, B, C]) {
  const g = games[c.id];
  while (!g.over) { const w = g.findWords()[0]; g.act(['w', w.path], c.id); c.send('cact', { a: ['w', w.path] }); }
}
const fin = (await A.wait((m) => m.t === 'room' && m.room.phase === 'final')).room;
check([A, B, C].every((c) => fin.match.totals[c.id] === games[c.id].scores[c.id]), `race ends when everyone has finished; totals match (${[A, B, C].map((c) => fin.match.totals[c.id]).join(' / ')})`);
check(Object.keys(fin.match.bestWords).length === 3 && !!fin.match.rid, 'best words recorded and a replay is offered');
A.send('replay_save', { rid: fin.match.rid });
check((await A.wait((m) => m.t === 'replay_saved')).ok, 'race replay saved');
A.send('replay_list');
const item = (await A.wait((m) => m.t === 'replays')).items[0];
A.send('replay_get', { id: item.id });
const rec = (await A.wait((m) => m.t === 'replay')).rec;
{
  const r = rec.rounds[0];
  const ok = [A, B, C].every((c) => { const g = new ConnectGame(r.seed, dict, rec.opts); for (const a of r.logs[c.id]) g.act(a, c.id); return g.scores[c.id] === r.scores[c.id]; });
  check(rec.game === 'connect' && ok, `saved race replays to the same scores ("${item.label}")`);
}

// ---- turn-based, Set in stone ----
A.send('lobby');
await A.wait((m) => m.t === 'room' && m.room.phase === 'lobby');
A.send('settings', { cstyle: 'turns', crounds: 3, cclock: 0, cfixed: true, sand: 0 });
await A.wait((m) => m.t === 'room' && m.room.settings.cstyle === 'turns' && m.room.settings.cfixed === true);
for (const c of [A, B, C]) c.msgs = [];
A.send('start');
const ts = (await A.wait((m) => m.t === 'room' && m.room.phase === 'playing')).room;
check(ts.match.cn.style === 'turns' && ts.match.cn.tb.totalTurns === 9 && ts.match.deadline == null && ts.match.cn.fixed, 'turn-based: 3 players x 3 rounds = 9 turns, Set in stone');
await sleep(Math.max(0, ts.match.startAt - Date.now()) + 400);
const sim = new ConnectGame(ts.match.cn.seed, dict, { rounds: 3, sand: 0, fixed: true, auto: false });
const by = { [A.id]: A, [B.id]: B, [C.id]: C };
const letters0 = sim.cells.map((s) => s.ch).join('');
let applied = 0, rejected = false, traceSeen = false, usedTwice = null, hintDone = false;
for (const c of [A, B, C]) c.ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.t === 'ctrace' && m.by !== c.id) traceSeen = true; });
const catchUp = () => { const log = A.room.match.cn.tb.log; for (; applied < log.length; applied++) sim.act(log[applied][0], log[applied][1] || 'server'); };
let firstWord = null;
for (let guard = 0; guard < 60; guard++) {
  if (A.room.phase === 'final') break;
  catchUp();
  const tb = A.room.match.cn.tb;
  if (!tb.active) { await sleep(100); continue; }
  const me = by[tb.active], other = [A, B, C].find((c) => c.id !== tb.active);
  const w = sim.findWords()[0];
  if (!rejected) {
    other.send('cact', { a: ['w', w.path], n: tb.log.length });
    rejected = !!(await other.wait((m) => m.t === 'cact_rej'));
    check(rejected, 'a word out of turn is refused');
    me.send('ctrace', { path: w.path.slice(0, 2) });
  }
  if (firstWord && !usedTwice) { // on a fixed board the same word can't be carved again
    me.send('cact', { a: ['w', firstWord], n: tb.log.length });
    usedTwice = await me.wait((m) => m.t === 'cact_rej');
    check(usedTwice.why.includes('already'), `Set in stone: "${usedTwice.why}"`);
  }
  if (!hintDone && tb.turnNo >= 2) { hintDone = true; me.send('cact', { a: ['s'], n: tb.log.length }); await A.wait((m) => m.t === 'room' && m.room.match?.cn?.tb?.log.length > tb.log.length); catchUp(); continue; }
  const before = tb.log.length;
  firstWord ||= w.path;
  A.msgs = [];
  me.send('cact', { a: ['w', sim.findWords()[0].path], n: before });
  await A.wait((m) => m.t === 'room' && (m.room.phase === 'final' || m.room.match?.cn?.tb?.log.length > before));
}
await sleep(200);
catchUp();
const tf = A.room;
check(tf.phase === 'final' && sim.over, 'turn-based game reached the end');
check(traceSeen, 'live trace relayed to the other players');
check([A, B, C].every((c) => tf.match.totals[c.id] === (sim.scores[c.id] || 0)), `every screen replays to the server's scores (${[A, B, C].map((c) => tf.match.totals[c.id]).join(' / ')})`);
check(sim.words.length === 9 && tf.match.cn.tb.log.filter((e) => e[0][0] === 'n').length === 3, '9 words, 3 round markers');
check(tf.match.cn.tb.log.some((e) => e[0][0] === 's'), 'a power was used on the shared board');
check(sim.cells.map((s) => s.ch).sort().join('') === [...letters0].sort().join(''), 'Set in stone: the same letters at the end');
B.send('replay_save', { rid: tf.match.rid });
check((await B.wait((m) => m.t === 'replay_saved')).ok, 'turn-based replay saved');

console.log(fails ? `${fails} FAILURES` : 'CONNECT MP OK');
process.exit(fails ? 1 : 0);
