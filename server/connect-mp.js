// Anubis Connect multiplayer. The server owns every board here: clients send each action as they
// make it, the server checks it with the same ConnectGame engine the clients run, and scores come
// only from the server's copy. Two styles:
//   race   everyone gets the same starting board and the same new stones, on their own copy, at
//          the same time. Each player has the same number of words; highest total wins.
//   turns  one shared board; players take turns, one word each per round. Everyone sees the same
//          action log and replays it, so every screen shows the same board.
import { ConnectGame, ROUND_CHOICES, CELLS } from '../client/src/connect.js';

export const CONNECT_MAX_PLAYERS = 6;
export const CN_STYLES = ['race', 'turns'];
export const CN_CLOCKS = [0, 30, 60, 90];   // race: seconds per word (the whole race = words x this); turns: turn clock
const RACE_NO_CLOCK_SECS = 600;             // a race with the clock off still ends after 10 minutes
const RACE_GRACE_MS = 1500;
const OFFLINE_GRACE_MS = 15000;             // a disconnected player keeps their turn this long
const AFK_STRIKES = 2;                      // turn-clock timeouts in a row before a player is marked away
const TRACE_MIN_MS = 40;                    // live-trace relay rate limit per player

let ctx = null; // { broadcast, send, log, now, DICT, finished(room) }
export function initConnect(c) { ctx = c; }

export const isConnect = (room) => room.settings.game === 'connect';
export const defaultConnectSettings = () => ({ game: 'match', cstyle: 'race', crounds: 5, cclock: 60, cfixed: false });
export function applyConnectSettings(settings, msg) {
  if (msg.game === 'match' || msg.game === 'connect') settings.game = msg.game;
  if (CN_STYLES.includes(msg.cstyle)) settings.cstyle = msg.cstyle;
  if (ROUND_CHOICES.includes(msg.crounds)) settings.crounds = msg.crounds;
  if (CN_CLOCKS.includes(msg.cclock)) settings.cclock = msg.cclock;
  if (typeof msg.cfixed === 'boolean') settings.cfixed = msg.cfixed;
}

// Returns an error message, or null if the room can start a Connect game.
export function connectStartError(room) {
  const ps = [...room.players.values()];
  if (ps.some((p) => p.bot)) return 'Bots can\'t play Anubis Connect yet. Remove them first.';
  if (ps.filter((p) => p.ws).length > CONNECT_MAX_PLAYERS) return `Anubis Connect is for up to ${CONNECT_MAX_PLAYERS} players.`;
  return null;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function startConnect(room, m, countdownMs) {
  const st = room.settings;
  const cfg = { style: st.cstyle === 'turns' ? 'turns' : 'race', rounds: st.crounds ?? 5, clock: st.cclock ?? 60, sand: m.sand, fixed: !!st.cfixed };
  const ids = [...room.players.values()].filter((p) => p.ws && !p.bot).map((p) => p.id);
  const seed = `${m.seed}:cn`;
  const opts = { rounds: cfg.rounds, sand: cfg.sand, fixed: cfg.fixed };
  m.connect = true;
  m.rounds = 1;
  m.split = false;
  m.endless = false;
  m.startAt = ctx.now() + countdownMs;
  m.cn = { cfg, seed, ids, done: {}, played: {}, scores: Object.fromEntries(ids.map((id) => [id, 0])), tb: null };
  clearTimeout(room.cnTimer);
  if (cfg.style === 'race') {
    m.duration = cfg.clock ? cfg.rounds * cfg.clock : RACE_NO_CLOCK_SECS;
    room.cnGames = Object.fromEntries(ids.map((id) => [id, new ConnectGame(seed, ctx.DICT, opts)]));
    room.cnGame = null;
    room.cnTimer = setTimeout(() => finishConnect(room), countdownMs + m.duration * 1000 + RACE_GRACE_MS);
  } else {
    m.duration = 0;
    room.cnGames = null;
    room.cnGame = new ConnectGame(seed, ctx.DICT, { ...opts, auto: false });
    const order = shuffle(ids.slice());
    m.cn.tb = { order, turnNo: 0, totalTurns: order.length * cfg.rounds, active: null, turnEndsAt: null, log: [], afk: [], strikes: {} };
    room.cnTimer = setTimeout(() => beginTurn(room), countdownMs);
  }
  room.phase = 'playing';
  for (const p of room.players.values()) { p.spectating = !ids.includes(p.id); p.out = false; p.late = false; p.sitOut = false; m.totals[p.id] ??= 0; }
  ctx.log(room.key, `connect ${cfg.style} start`, ids.map((id) => room.players.get(id)?.name).join(', '), JSON.stringify(cfg));
  ctx.broadcast(room);
}

// What clients see (the engines stay on the server).
export function connectState(m) {
  const cn = m.cn;
  return { style: cn.cfg.style, rounds: cn.cfg.rounds, clock: cn.cfg.clock, sand: cn.cfg.sand, fixed: cn.cfg.fixed, seed: cn.seed, ids: cn.ids, done: cn.done, played: cn.played, scores: cn.scores, tb: cn.tb ? { ...cn.tb, strikes: undefined } : null };
}

// ----- turn-based -----
// A round ends once everyone in the order has had a turn: tell every client's engine too.
function stepTurn(room) {
  const tb = room.match.cn.tb;
  tb.turnNo += 1;
  tb.active = null;
  if (tb.turnNo % tb.order.length === 0 && !room.cnGame.over) { room.cnGame.act(['n'], 'server'); tb.log.push([['n'], null]); }
}
function beginTurn(room) {
  const m = room.match;
  if (!m?.cn?.tb || room.phase !== 'playing') return;
  const tb = m.cn.tb;
  clearTimeout(room.cnTimer);
  for (;;) {
    if (tb.turnNo >= tb.totalTurns) return finishConnect(room);
    const id = tb.order[tb.turnNo % tb.order.length];
    const p = room.players.get(id);
    if (p && p.ws && !tb.afk.includes(id)) {
      tb.active = id;
      tb.turnEndsAt = m.cn.cfg.clock ? ctx.now() + m.cn.cfg.clock * 1000 : null;
      if (m.cn.cfg.clock) room.cnTimer = setTimeout(() => turnTimeout(room, tb.turnNo), m.cn.cfg.clock * 1000);
      return ctx.broadcast(room);
    }
    stepTurn(room); // away or gone: their turn is skipped
  }
}
function endTurn(room) {
  clearTimeout(room.cnTimer);
  stepTurn(room);
  beginTurn(room);
}
function turnTimeout(room, turnNo) {
  const tb = room.match?.cn?.tb;
  if (!tb || tb.turnNo !== turnNo || room.phase !== 'playing') return;
  const id = tb.active;
  tb.strikes[id] = (tb.strikes[id] || 0) + 1;
  if (tb.strikes[id] >= AFK_STRIKES && !tb.afk.includes(id)) { tb.afk.push(id); ctx.log(room.key, 'connect: marked away', room.players.get(id)?.name); }
  endTurn(room);
}

// ----- the end (both styles) -----
function finishConnect(room) {
  const m = room.match;
  if (!m?.cn || room.phase !== 'playing') return;
  clearTimeout(room.cnTimer);
  const scores = {}, tops = {};
  const gameOf = (id) => room.cnGame || room.cnGames?.[id];
  for (const p of room.players.values()) {
    const g = gameOf(p.id);
    scores[p.id] = g?.scores[p.id] || 0;
    m.totals[p.id] = scores[p.id];
    const words = (g?.words || []).filter((w) => w.by === p.id).sort((a, b) => b.points - a.points);
    if (words.length) tops[p.id] = words.slice(0, 3).map((w) => ({ text: w.text, points: w.points }));
  }
  m.cn.scores = { ...m.cn.scores, ...Object.fromEntries(m.cn.ids.map((id) => [id, scores[id] || 0])) };
  m.bestWords = tops;
  m.history.push({ round: 1, scores, teamScores: null, tops, spectated: {} });
  m.eloChanges = {};
  if (m.cn.tb) m.cn.tb.active = null;
  room.phase = 'final';
  for (const p of room.players.values()) p.spectating = false;
  ctx.log(room.key, `connect ${m.cn.cfg.style} done`, JSON.stringify(scores));
  ctx.finished?.(room);
  ctx.broadcast(room);
}

// The actions of a finished game, for replays: race = per player, turns = one shared list.
export function connectLogs(room) {
  if (room.cnGame) return { shared: room.match.cn.tb.log.map(([a, by]) => [a, by]) };
  return { logs: Object.fromEntries(Object.entries(room.cnGames || {}).filter(([, g]) => g.log.length).map(([id, g]) => [id, g.log.slice()])) };
}

const cleanAction = (a) => {
  if (!Array.isArray(a) || typeof a[0] !== 'string') return null;
  if (a[0] === 'w') return Array.isArray(a[1]) && a[1].length <= CELLS && a[1].every(Number.isInteger) ? ['w', a[1].slice()] : null;
  if (a[0] === 't') return ['t', a[1], a[2]];
  if (a[0] === 'p' || a[0] === 's' || a[0] === 'h') return [a[0]];
  return null; // players can't send round markers
};

// Messages from players during a Connect game. Returns true if handled.
export function handleConnectMsg(room, me, ws, msg, isHost) {
  const m = room?.match;
  if (!m?.cn || !me) return false;
  if (msg.t === 'csync') { // rejoined mid-race: here is everything you did so far
    const g = room.cnGames?.[me.id];
    if (g) ctx.send(ws, { t: 'csync', log: g.log });
    return true;
  }
  if (room.phase !== 'playing') return false;
  const cn = m.cn, tb = cn.tb;
  switch (msg.t) {
    case 'cact': {
      const reject = (why, n) => ctx.send(ws, { t: 'cact_rej', why, n });
      const a = cleanAction(msg.a);
      if (!a) return reject('Bad action.'), true;
      if (ctx.now() < m.startAt) return reject('Wait for the start.'), true;
      if (!tb) { // race: your own board
        const g = room.cnGames[me.id];
        if (!g || cn.done[me.id]) return reject('You have finished.'), true;
        const r = g.act(a, me.id);
        if (!r.ok) return reject(r.why, g.log.length), true;
        cn.scores[me.id] = g.scores[me.id] || 0;
        cn.played[me.id] = g.played;
        if (g.over) { cn.done[me.id] = true; ctx.log(room.key, `${me.name} finished the race (${cn.scores[me.id]})`); }
        if (a[0] === 'w' || a[0] === 'p') { if (raceOver(room)) finishConnect(room); else ctx.broadcast(room); }
        return true;
      }
      if (tb.active !== me.id) return reject('It\'s not your turn.'), true;
      if (msg.n !== tb.log.length) return reject('The board changed. Try again.'), true;
      const r = room.cnGame.act(a, me.id);
      if (!r.ok) return reject(r.why), true;
      tb.log.push([a, me.id]);
      tb.strikes[me.id] = 0;
      cn.scores[me.id] = room.cnGame.scores[me.id] || 0;
      if (a[0] === 'w' || a[0] === 'p') { cn.played[me.id] = (cn.played[me.id] || 0) + 1; endTurn(room); } else ctx.broadcast(room);
      return true;
    }
    case 'cskip':
      if (tb && isHost && tb.active && tb.active !== me.id) endTurn(room);
      return true;
    case 'cback':
      if (!tb) return true;
      tb.afk = tb.afk.filter((id) => id !== me.id);
      tb.strikes[me.id] = 0;
      ctx.broadcast(room);
      return true;
    case 'ctrace': { // the word the active player is tracing, relayed to everyone else
      if (!tb || tb.active !== me.id) return true;
      const t = ctx.now();
      const path = Array.isArray(msg.path) ? msg.path.slice(0, CELLS).filter((i) => Number.isInteger(i) && i >= 0 && i < CELLS) : [];
      if (t - (ws.lastTrace || 0) < TRACE_MIN_MS && path.length) return true;
      ws.lastTrace = t;
      for (const p of room.players.values()) if (p.ws && p.ws !== ws) ctx.send(p.ws, { t: 'ctrace', by: me.id, path });
      return true;
    }
    default:
      return false;
  }
}

// A race ends early once everyone still connected has used all their words.
function raceOver(room) {
  const cn = room.match.cn;
  const still = cn.ids.filter((id) => room.players.get(id)?.ws && !cn.done[id]);
  return still.length === 0;
}

// A player dropped out (or was removed).
export function connectPlayerGone(room, id) {
  const m = room.match;
  if (!m?.cn || room.phase !== 'playing') return;
  const tb = m.cn.tb;
  if (!tb) { if (raceOver(room) && m.cn.ids.some((x) => m.cn.done[x])) finishConnect(room); return; }
  if (tb.active !== id) return;
  const turnNo = tb.turnNo;
  clearTimeout(room.cnTimer);
  if (!room.players.get(id)) return endTurn(room);
  room.cnTimer = setTimeout(() => { // give them a moment to come back
    if (tb.turnNo !== turnNo || room.phase !== 'playing') return;
    if (room.players.get(id)?.ws) {
      if (m.cn.cfg.clock) { tb.turnEndsAt = ctx.now() + m.cn.cfg.clock * 1000; room.cnTimer = setTimeout(() => turnTimeout(room, turnNo), m.cn.cfg.clock * 1000); ctx.broadcast(room); }
      return;
    }
    endTurn(room);
  }, OFFLINE_GRACE_MS);
}

export function stopConnect(room) { clearTimeout(room.cnTimer); room.cnGames = null; room.cnGame = null; }
