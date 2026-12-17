// Turn-based PvP on ONE shared board. Unlike the other modes (each player plays a private copy and
// reports a score), the server owns this board: it checks every move, scores it with the same
// MovesGame engine the clients run, and broadcasts the move log. Clients replay the log, so every
// screen shows the same board and nobody can fake a score.
import { generateBoard, boardSeed } from '../client/src/board.js';
import { MovesGame } from '../client/src/moves.js';

export const isTurns = (mode) => mode === 'turns' || mode === 'turns-team';
export const TURN_MAX_PLAYERS = 4;
export const PER_TURN = [2, 3, 4, 5]; // 1 move a turn rarely makes a word
export const TURNS_EACH = [4, 6, 8, 10];
export const CLOCKS = [0, 30, 60];
const OFFLINE_GRACE_MS = 15000; // a disconnected player keeps their turn this long
const AFK_STRIKES = 2;          // turn-clock timeouts in a row before a player is marked away
const DRAG_MIN_MS = 30;         // live-drag relay rate limit per player

let ctx = null; // { broadcast, send, log, now, DICT, DICT_LIST }
export function initTurns(c) { ctx = c; }

export const defaultTurnSettings = () => ({ perTurn: 3, turnsEach: 8, clock: 60, fresh: false });

export function applyTurnSettings(settings, msg) {
  if (PER_TURN.includes(msg.perTurn)) settings.perTurn = msg.perTurn;
  if (TURNS_EACH.includes(msg.turnsEach)) settings.turnsEach = msg.turnsEach;
  if (CLOCKS.includes(msg.clock)) settings.clock = msg.clock;
  if (typeof msg.fresh === 'boolean') settings.fresh = msg.fresh;
}

// Returns an error message, or null if the room can start a turn-based game.
export function turnsStartError(room) {
  const ps = [...room.players.values()];
  if (ps.some((p) => p.bot)) return 'Bots can\'t play turn-based yet. Remove them first.';
  const real = ps.filter((p) => p.ws);
  if (real.length > TURN_MAX_PLAYERS) return `Turn-based is for up to ${TURN_MAX_PLAYERS} players.`;
  if (room.settings.mode === 'turns-team') {
    const a = real.filter((p) => p.team === 'A').length, b = real.filter((p) => p.team === 'B').length;
    if (!a || !b) return 'Both teams need at least one player.';
    if (a > 2 || b > 2) return 'Turn-based 2v2 is at most two players per team.';
  }
  return null;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Turn order: FFA is shuffled; 2v2 alternates teams (A1, B1, A2, B2), random team first.
function makeOrder(room) {
  const real = [...room.players.values()].filter((p) => p.ws && !p.bot);
  if (room.settings.mode !== 'turns-team') return shuffle(real.map((p) => p.id));
  const teams = shuffle(['A', 'B']).map((t) => shuffle(real.filter((p) => p.team === t).map((p) => p.id)));
  const order = [];
  for (let i = 0; i < Math.max(teams[0].length, teams[1].length); i++) for (const t of teams) if (t[i]) order.push(t[i]);
  return order;
}

export function startTurns(room, m, countdownMs) {
  const st = room.settings;
  const cfg = { perTurn: st.perTurn ?? 3, turnsEach: st.turnsEach ?? 8, clock: st.clock ?? 60, fresh: !!st.fresh };
  const board = generateBoard(boardSeed(m), ctx.DICT, ctx.DICT_LIST);
  m.turns = true;
  m.duration = 0;
  m.startAt = ctx.now() + countdownMs;
  m.game = new MovesGame(board, ctx.DICT, { sand: m.sand, combos: m.combos, scarab: m.scarab, fresh: cfg.fresh });
  m.tb = {
    cfg, order: makeOrder(room), turnNo: 0, totalTurns: 0, active: null, movesLeft: 0, turnEndsAt: null,
    log: [], afk: [], strikes: {}, startAt: m.startAt,
  };
  m.tb.totalTurns = m.tb.order.length * cfg.turnsEach;
  room.phase = 'playing';
  for (const p of room.players.values()) { p.spectating = !m.tb.order.includes(p.id); p.out = false; p.late = false; p.sitOut = false; m.totals[p.id] ??= 0; }
  ctx.log(room.key, 'turn-based start', m.tb.order.map((id) => room.players.get(id)?.name).join(' → '), JSON.stringify(cfg));
  clearTimeout(room.turnTimer);
  room.turnTimer = setTimeout(() => beginTurn(room), countdownMs);
  ctx.broadcast(room);
}

// What clients see (the engine itself stays on the server).
export function turnsState(m) {
  const tb = m.tb;
  return { ...tb, strikes: undefined, scores: m.game.scores };
}

function beginTurn(room) {
  const m = room.match;
  if (!m?.turns || room.phase !== 'playing') return;
  const tb = m.tb;
  clearTimeout(room.turnTimer);
  for (;;) {
    if (tb.turnNo >= tb.totalTurns) return finishTurns(room);
    const id = tb.order[tb.turnNo % tb.order.length];
    const p = room.players.get(id);
    if (p && p.ws && !tb.afk.includes(id)) {
      tb.active = id;
      tb.movesLeft = tb.cfg.perTurn;
      tb.turnEndsAt = tb.cfg.clock ? ctx.now() + tb.cfg.clock * 1000 : null;
      if (tb.cfg.clock) room.turnTimer = setTimeout(() => timeout(room, tb.turnNo), tb.cfg.clock * 1000);
      return ctx.broadcast(room);
    }
    tb.turnNo += 1; // away or gone: their turn is skipped
  }
}

function endTurn(room) {
  const tb = room.match.tb;
  clearTimeout(room.turnTimer);
  tb.turnNo += 1;
  tb.active = null;
  beginTurn(room);
}

function timeout(room, turnNo) {
  const tb = room.match?.tb;
  if (!tb || tb.turnNo !== turnNo || room.phase !== 'playing') return;
  const id = tb.active;
  tb.strikes[id] = (tb.strikes[id] || 0) + 1;
  if (tb.strikes[id] >= AFK_STRIKES && !tb.afk.includes(id)) {
    tb.afk.push(id);
    ctx.log(room.key, 'turn-based: marked away', room.players.get(id)?.name);
  }
  endTurn(room);
}

function finishTurns(room) {
  const m = room.match;
  clearTimeout(room.turnTimer);
  const scores = {};
  for (const p of room.players.values()) {
    scores[p.id] = m.game.scores[p.id] || 0;
    m.totals[p.id] = scores[p.id];
  }
  let teamScores = null;
  if (room.settings.mode === 'turns-team') {
    teamScores = { A: 0, B: 0 };
    for (const p of room.players.values()) if (p.team === 'A' || p.team === 'B') teamScores[p.team] += scores[p.id];
    m.teamTotals = { ...teamScores };
  }
  const tops = {};
  for (const rec of m.game.found.values()) (tops[rec.by] ||= []).push({ text: rec.text, points: rec.points });
  for (const id of Object.keys(tops)) tops[id] = tops[id].sort((a, b) => b.points - a.points).slice(0, 3);
  m.bestWords = tops;
  m.history.push({ round: 1, scores, teamScores, tops, spectated: {} });
  m.eloChanges = {};
  m.tb.active = null;
  room.phase = 'final';
  for (const p of room.players.values()) p.spectating = false;
  ctx.log(room.key, 'turn-based done', JSON.stringify(scores), teamScores ? JSON.stringify(teamScores) : '');
  ctx.finished?.(room); // lets the relay offer a replay of this game
  ctx.broadcast(room);
}

// Messages from players during a turn-based game. Returns true if handled.
export function handleTurnMsg(room, me, ws, msg, isHost) {
  const m = room?.match;
  if (!m?.turns || room.phase !== 'playing' || !me) return false;
  const tb = m.tb;
  switch (msg.t) {
    case 'tmove': {
      const reject = (why) => ctx.send(ws, { t: 'tmove_rej', why });
      if (tb.active !== me.id) return reject('It\'s not your turn.'), true;
      if (ctx.now() < m.startAt || tb.movesLeft <= 0) return reject('Wait for your turn.'), true;
      if (msg.n !== tb.log.length) return reject('The board changed. Try again.'), true;
      const r = m.game.move(msg.tileId, msg.x, msg.y, me.id, tb.turnNo);
      if (!r.ok) return reject(r.why), true;
      tb.log.push([msg.tileId, msg.x, msg.y, me.id, tb.turnNo]);
      tb.strikes[me.id] = 0;
      tb.movesLeft -= 1;
      if (tb.movesLeft <= 0) endTurn(room);
      else ctx.broadcast(room);
      return true;
    }
    case 'tend':
      if (tb.active === me.id) endTurn(room);
      return true;
    case 'tskip':
      if (isHost && tb.active && tb.active !== me.id) endTurn(room);
      return true;
    case 'tback':
      tb.afk = tb.afk.filter((id) => id !== me.id);
      tb.strikes[me.id] = 0;
      ctx.broadcast(room);
      return true;
    case 'tdrag': { // live drag preview, relayed to everyone else
      if (tb.active !== me.id) return true;
      const t = ctx.now();
      if (t - (ws.lastDrag || 0) < DRAG_MIN_MS && !msg.end) return true;
      ws.lastDrag = t;
      const num = (v) => (Number.isFinite(v) ? Math.max(-2, Math.min(12, v)) : 0);
      const out = { t: 'tdrag', by: me.id, tileId: Math.round(Number(msg.tileId)) || 0, x: num(msg.x), y: num(msg.y), end: !!msg.end };
      for (const p of room.players.values()) if (p.ws && p.ws !== ws) ctx.send(p.ws, out);
      return true;
    }
    default:
      return false;
  }
}

// A player dropped out (or was removed). If it was their turn, give them a moment to come back.
export function turnsPlayerGone(room, id) {
  const tb = room.match?.tb;
  if (!room.match?.turns || room.phase !== 'playing' || tb.active !== id) return;
  const turnNo = tb.turnNo;
  clearTimeout(room.turnTimer);
  const p = room.players.get(id);
  if (!p) return endTurn(room);
  room.turnTimer = setTimeout(() => {
    if (tb.turnNo !== turnNo || room.phase !== 'playing') return;
    if (room.players.get(id)?.ws) { // back in time: restart their clock
      if (tb.cfg.clock) { tb.turnEndsAt = ctx.now() + tb.cfg.clock * 1000; room.turnTimer = setTimeout(() => timeout(room, turnNo), tb.cfg.clock * 1000); ctx.broadcast(room); }
      return;
    }
    endTurn(room);
  }, OFFLINE_GRACE_MS);
}

export function stopTurns(room) { clearTimeout(room.turnTimer); }
