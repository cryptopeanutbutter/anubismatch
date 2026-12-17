// Room relay: keeps every player in a room on the same boards, clock and scores.
// Rooms: "call:<discord instanceId>" (everyone in the same voice call / DM call) or "code:ABCD" lobbies.
// The server is the referee for timing + totals; each client plays its own copy of the seeded board.
import { WebSocketServer } from 'ws';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateBoard, boardSeed } from '../client/src/board.js';
import { getElo, getGames, rateMatch } from './elo-store.js';
import { addElo, addSolo, getBoard, dailyStart, dailyStartedAt, addDaily, dayKey } from './leaderboard.js';
import { syncProfile, setProfile } from './profile-store.js';
import { offerReplay, saveReplay, listReplays, getReplay, renameReplay, deleteReplay, usage, isPremium, isOwner } from './replay-store.js';
import { replay as replayMoves, replayGroup, MovesGame, MOVE_COUNTS } from '../client/src/moves.js';
import { replayConnect, SOLO_ROUNDS } from '../client/src/connect.js';
import {
  isTurns, initTurns, startTurns, turnsState, handleTurnMsg, turnsPlayerGone, stopTurns, turnsStartError,
  applyTurnSettings, defaultTurnSettings,
} from './turns.js';
import {
  isConnect, initConnect, startConnect, connectState, handleConnectMsg, connectPlayerGone, stopConnect, connectStartError,
  applyConnectSettings, defaultConnectSettings, connectLogs, CONNECT_MAX_PLAYERS,
} from './connect-mp.js';

// Same dictionary + board generator as the game, so bots spell real words on the real board.
const here = path.dirname(fileURLToPath(import.meta.url));
const DICT_LIST = fs.readFileSync(path.join(here, '..', 'client', 'public', 'words.txt'), 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const DICT = new Set(DICT_LIST);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), '[room]', ...a);

const MAX_PLAYERS = 8;
const ROUNDS = 3;
const COUNTDOWN_MS = 5000;      // 5s "get ready" between start and play
const GRACE_MS = 4000;          // wait this long after the sand runs out for late final scores
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DURATIONS = [60, 90, 120];
const MODES = ['ffa', 'team-same', 'team-split', 'endless', 'endless-team', 'turns', 'turns-team']; // + Dig Deeper, turn-based
const isTeamMode = (mode) => mode === 'team-same' || mode === 'team-split' || mode === 'endless-team' || mode === 'turns-team';
const isEndless = (mode) => mode === 'endless' || mode === 'endless-team';
const ENDLESS_CAP_MS = 25 * 60 * 1000; // safety net: an endless round can't outlive 25 minutes
const sandCount = (v) => (v === false ? 0 : v === true || v == null ? 2 : Math.max(0, Math.min(4, Math.round(Number(v)) || 0)));
const RANKED_LOBBY_MS = 8000;   // ranked rooms start themselves
const RANKED_BREAK_MS = 12000;  // and move on between rounds without a host

const TEST_DUR = Number(process.env.TOG_TEST_DUR) || 0; // dev only: force short rounds

const BOT_NAMES = ['Nefertari', 'Imhotep', 'Khufu', 'Hatshepsut', 'Ramses', 'Tiye', 'Seti', 'Ahmose', 'Merit', 'Kiya', 'Djoser', 'Ankhes'];
const BOT_LOOK = {
  color: ['#e8c27a', '#f2b632', '#f08a3c', '#d0473a', '#ef7aa8', '#9b7be0', '#3c64c8', '#2bb3a3', '#7fd8a4', '#8aa04a', '#3a3a48', '#f1e9d6'],
  eyes: ['dot', 'sparkle', 'sleepy', 'angry', 'happy', 'lashes', 'tall', 'shifty', 'stare', 'kohl'],
  mouth: ['smile', 'grin', 'cat', 'smirk', 'tongue', 'laugh', 'fangs', 'buck'],
  head: ['none', 'none', 'tophat', 'wizard', 'catears', 'nemes', 'crown', 'jackal', 'party'],
};
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

const rooms = new Map();        // key -> room
const userCache = new Map();    // access token -> { id, name } (avoid re-asking Discord)

const now = () => Date.now();
const clampStr = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify({ ...msg, now: now() }));
}

async function discordUser(token) {
  if (!token || typeof token !== 'string') return null;
  if (userCache.has(token)) return userCache.get(token);
  try {
    const r = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = await r.json();
    const info = { id: `d${u.id}`, name: u.global_name || u.username || 'Player' };
    userCache.set(token, info);
    return info;
  } catch { return null; }
}

function newCode() {
  for (;;) {
    const c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    if (!rooms.has(`code:${c}`)) return c;
  }
}

function publicState(room) {
  const m = room.match;
  return {
    key: room.key,
    code: room.code || null,
    call: room.key.startsWith('call:'),
    ranked: !!room.ranked,
    autoAt: room.autoAt || null,
    hostId: room.hostId,
    phase: room.phase,
    settings: room.settings,
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, elo: p.elo, elo2: p.elo2, team: p.team || null,
      online: !!p.ws || !!p.bot, bot: !!p.bot, out: !!p.out, spectating: !!p.spectating, sitOut: !!p.sitOut, late: !!p.late,
    })),
    match: m && {
      seed: m.seed, mode: m.mode, split: !!m.split, sand: m.sand, combos: m.combos !== false, scarab: m.scarab !== false, round: m.round, rounds: m.rounds || ROUNDS, startAt: m.startAt, duration: m.duration,
      teamTotals: m.teamTotals || null, rated: !!m.rated, ladder: m.ladder || (isTeamMode(m.mode) ? 'team' : 'solo'),
      deadline: m.turns || (m.cn && m.cn.cfg.style === 'turns') ? null : m.endless ? m.startAt + ENDLESS_CAP_MS : m.startAt + m.duration * 1000 + GRACE_MS,
      tb: m.turns ? turnsState(m) : null,
      cn: m.cn ? connectState(m) : null,
      paused: !!m.paused, totals: m.totals, last: m.history[m.history.length - 1] || null,
      bestWords: m.bestWords,
      rid: m.rid || null, // set when the match is over: the id to send with "Save replay"
      eloChanges: m.eloChanges || null,
    },
  };
}

function broadcast(room) {
  const state = publicState(room);
  for (const p of room.players.values()) if (p.ws) send(p.ws, { t: 'room', room: state });
}

// A short "X joined / left" notice for everyone else in the room.
function notice(room, exceptId, msg) {
  for (const p of room.players.values()) if (p.ws && p.id !== exceptId) send(p.ws, { t: 'toast', msg });
}

function scheduleScores(room) {
  if (room.scoreTimer) return;
  room.scoreTimer = setTimeout(() => {
    room.scoreTimer = null;
    const msg = { t: 'scores', round: room.match?.round, scores: room.live };
    for (const p of room.players.values()) if (p.ws) send(p.ws, msg);
  }, 400);
}

function pickHost(room) {
  if (room.ranked) { room.hostId = null; return; } // ranked rooms are run by the server
  if (room.players.has(room.hostId) && room.players.get(room.hostId).ws) return;
  const next = [...room.players.values()].find((p) => p.ws);
  room.hostId = next ? next.id : null;
}

function beginRound(room) {
  const m = room.match;
  room.phase = 'playing';
  m.paused = false;
  m.startAt = now() + COUNTDOWN_MS;
  m.duration = m.endless ? 0 : TEST_DUR || room.settings.duration;
  room.live = {};
  room.finals = {};
  room.teamWords = { A: new Map(), B: new Map() };
  room.boards = {};
  room.roundGames = {};
  room.mlogs = {};      // player id -> [[tileId, x, y, ms], ...] this round (timed modes)
  room.liveGames = {};  // player id -> engine fed as moves arrive, for honest live scores
  room.liveFirst = { A: new Map(), B: new Map(), solo: new Map() };
  clearTimeout(room.autoTimer); room.autoAt = null;
  for (const p of room.players.values()) {
    p.spectating = !!(p.sitOut || p.late || (!p.ws && !p.bot));
    p.out = false;
    p.sitOut = false;
    p.late = false;
    m.totals[p.id] ??= 0;
  }
  clearTimeout(room.roundTimer);
  room.roundTimer = setTimeout(() => { log(room.key, `round ${m.round} deadline hit, finishing without`, [...room.players.values()].filter((p) => p.ws && !(p.id in room.finals)).map((p) => p.name)); finishRound(room); }, m.endless ? ENDLESS_CAP_MS : COUNTDOWN_MS + m.duration * 1000 + GRACE_MS);
  log(room.key, `round ${m.round} start`, [...room.players.values()].map((p) => `${p.name}${p.bot ? '(bot)' : ''}${p.spectating ? '(spec)' : ''}${p.ws || p.bot ? '' : '(offline)'}`).join(', '));
  startBots(room);
  broadcast(room);
}

// Bots play the real board: every second they may "find" a word that truly fits these stones.
function startBots(room) {
  clearInterval(room.botTimer);
  const bots = [...room.players.values()].filter((p) => p.bot);
  if (!bots.length) return;
  const m = room.match;
  const boards = {};
  const wordsFor = (team) => {
    const key = boardSeed(m, team || 'A');
    if (!boards[key]) {
      const byLen = {};
      for (const w of generateBoard(key, DICT, DICT_LIST).possible) if (w.text.length <= 6) (byLen[w.text.length] ||= []).push(w);
      boards[key] = byLen;
    }
    return boards[key];
  };
  const pickWord = (bot, used) => {
    const byLen = wordsFor(bot.team);
    const r = Math.random();
    const len = r < 0.5 ? 3 : r < 0.8 ? 4 : r < 0.95 ? 5 : 6; // mostly short words, like a person
    const list = (byLen[len] || []).filter((w) => !used.has(w.text));
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  };
  for (const b of bots) {
    b.found = [];
    b.carved = 0;
    b.out = false;
    b.endsAt = m.endless ? m.startAt + (TEST_DUR ? TEST_DUR * (1 + Math.random()) : 60 + b.skill * 150 + Math.random() * 40) * 1000 : null; // how long this bot survives
  }
  const endAt = m.endless ? m.startAt + ENDLESS_CAP_MS : m.startAt + m.duration * 1000;
  room.botTimer = setInterval(() => {
    const t = now();
    if (room.phase !== 'playing' || t > endAt) {
      clearInterval(room.botTimer);
      if (room.phase === 'playing') {
        for (const b of bots) {
          if (!room.players.has(b.id)) continue;
          room.finals[b.id] = { total: room.live[b.id] || 0, words: b.found, top: [...b.found].sort((x, y) => y.points - x.points).slice(0, 3) };
        }
        maybeFinish(room);
      }
      return;
    }
    if (t < m.startAt) return;
    let changed = false;
    if (m.endless) { // bots whose sand ran out report in
      for (const b of bots) {
        if (b.out || t < b.endsAt || !room.players.has(b.id)) continue;
        b.out = true;
        room.players.get(b.id).out = true;
        room.finals[b.id] = { total: room.live[b.id] || 0, words: b.found, top: [...b.found].sort((x, y) => y.points - x.points).slice(0, 3) };
        broadcast(room);
      }
      if (bots.every((b) => b.out || !room.players.has(b.id))) { clearInterval(room.botTimer); maybeFinish(room); return; }
    }
    for (const b of bots) {
      if (b.out || !room.players.has(b.id) || Math.random() > 0.3 * b.skill) continue;
      const teamTaken = b.team && isTeamMode(m.mode) ? room.teamWords[b.team] : null;
      const w = pickWord(b, new Set([...b.found.map((f) => f.text), ...(teamTaken ? teamTaken.keys() : [])]));
      if (!w) continue;
      const layerMult = m.endless ? 1 + 0.2 * Math.floor(b.carved / 5) : 1;
      b.carved += 1;
      b.found.push({ text: w.text, points: Math.round((w.points * layerMult) / 10) * 10 });
      if (teamTaken) { teamTaken.set(w.text, b.id); shareTeamWord(room, b, w.text, w.points); }
      room.live[b.id] = (room.live[b.id] || 0) + b.found[b.found.length - 1].points;
      changed = true;
    }
    if (changed) scheduleScores(room);
  }, 1000);
}

function shareTeamWord(room, from, text, points) {
  for (const p of room.players.values()) {
    if (p.ws && p.id !== from.id && p.team === from.team) send(p.ws, { t: 'teamword', round: room.match.round, by: from.id, name: from.name, text, points });
  }
}

function assignTeams(room) {
  const ps = [...room.players.values()];
  if (!isTeamMode(room.settings.mode)) { ps.forEach((p) => { p.team = null; }); return; }
  const count = { A: 0, B: 0 };
  ps.forEach((p) => { if (p.team === 'A' || p.team === 'B') count[p.team]++; });
  for (const p of ps) {
    if (p.team === 'A' || p.team === 'B') continue;
    p.team = count.A <= count.B ? 'A' : 'B';
    count[p.team]++;
  }
}

function maybeFinish(room) {
  if (room.phase !== 'playing' || room.match?.turns || room.match?.cn) return;
  const waiting = [...room.players.values()].filter((p) => (p.ws || p.bot) && !(p.id in room.finals));
  if (waiting.length === 0) finishRound(room);
}

function finishRound(room) {
  if (room.phase !== 'playing') return;
  clearTimeout(room.roundTimer);
  clearInterval(room.botTimer);
  const m = room.match;
  scoreByReplay(room);
  const scores = {};
  for (const p of room.players.values()) {
    const f = room.finals[p.id];
    scores[p.id] = Math.max(0, Math.round(f?.total ?? room.live[p.id] ?? 0));
    m.totals[p.id] = (m.totals[p.id] || 0) + scores[p.id];
  }
  const tops = {};
  m.bestWords ||= {};
  for (const [id, f] of Object.entries(room.finals)) {
    tops[id] = f.top || [];
    const seen = new Map((m.bestWords[id] || []).map((w) => [w.text, w]));
    for (const w of tops[id]) if (!seen.has(w.text) || seen.get(w.text).points < w.points) seen.set(w.text, w);
    m.bestWords[id] = [...seen.values()].sort((a, b) => b.points - a.points).slice(0, 3);
  }
  // Teams: add members up, but a word both teammates found only counts once (best copy kept).
  let teamScores = null;
  if (isTeamMode(m.mode)) {
    teamScores = { A: 0, B: 0 };
    for (const team of ['A', 'B']) {
      const members = [...room.players.values()].filter((p) => p.team === team);
      const best = new Map();
      let dupes = 0;
      for (const p of members) {
        teamScores[team] += scores[p.id] || 0;
        for (const w of room.finals[p.id]?.words || []) {
          if (best.has(w.text)) { dupes += Math.min(best.get(w.text), w.points); best.set(w.text, Math.max(best.get(w.text), w.points)); }
          else best.set(w.text, w.points);
        }
      }
      teamScores[team] = Math.max(0, teamScores[team] - dupes);
    }
    m.teamTotals ||= { A: 0, B: 0 };
    m.teamTotals.A += teamScores.A;
    m.teamTotals.B += teamScores.B;
  }
  m.history.push({ round: m.round, scores, teamScores, tops, spectated: Object.fromEntries([...room.players.values()].map((p) => [p.id, !!p.spectating])) });
  keepRound(room, scores, teamScores);
  room.phase = m.round >= (m.rounds || ROUNDS) ? 'final' : 'between';
  if (room.phase === 'final') {
    // Elo: real people who played at least one round, ranked by match total. Bots never count.
    const team = isTeamMode(m.mode);
    const rated = [...room.players.values()]
      .filter((p) => !p.bot && m.history.some((h) => h.scores[p.id] > 0 || (h.spectated && h.spectated[p.id] === false)))
      .map((p) => ({ id: p.id, name: p.name, team: team ? p.team : undefined, score: team ? m.teamTotals[p.team] || 0 : m.totals[p.id] || 0 }));
    const ladder = team ? 'team' : 'solo';
    m.ladder = ladder;
    m.eloChanges = m.rated ? rateMatch(rated, ladder) : {};
    if (m.rated) addElo(ladder, rated, m.eloChanges);
    for (const p of room.players.values()) {
      if (p.id in m.eloChanges) {
        p.elo = getElo(p.id, 'solo');
        p.elo2 = getElo(p.id, 'team');
        if (p.ws?.player) { p.ws.player.elo = p.elo; p.ws.player.elo2 = p.elo2; }
      }
    }
    log(room.key, 'elo', JSON.stringify(m.eloChanges));
    offerMatchReplay(room);
  }
  log(room.key, `round ${m.round} done -> ${room.phase}`, JSON.stringify(scores), teamScores ? JSON.stringify(teamScores) : '');
  for (const p of room.players.values()) p.spectating = false;
  if (room.ranked && room.phase === 'between') autoAfter(room, RANKED_BREAK_MS, () => { m.round += 1; beginRound(room); });
  broadcast(room);
}

// Ranked rooms have no host: the server starts the match and the next rounds itself.
function autoAfter(room, ms, fn) {
  clearTimeout(room.autoTimer);
  room.autoAt = now() + ms;
  room.autoTimer = setTimeout(() => { room.autoAt = null; fn(); }, ms);
}

function startMatch(room) {
  stopConnect(room);
  assignTeams(room);
  room.match = {
    seed: `${room.key}:${now().toString(36)}`, mode: room.settings.mode, rated: !!room.ranked, // private rooms never touch Elo
    sand: room.ranked ? 2 : sandCount(room.settings.sand), // number of buried stones (ranked: always 2)
    combos: room.ranked || room.settings.combos !== false, // host can switch these off; ranked always has them
    scarab: room.ranked || room.settings.scarab !== false,
    endless: isEndless(room.settings.mode), rounds: isEndless(room.settings.mode) ? 1 : ROUNDS,
    split: isTeamMode(room.settings.mode) && (room.settings.mode === 'team-split' || !!room.settings.split),
    round: 1, totals: {}, history: [], bestWords: {}, eloChanges: null, teamTotals: isTeamMode(room.settings.mode) ? { A: 0, B: 0 } : null,
  };
  if (isConnect(room)) { room.match.mode = 'ffa'; room.match.teamTotals = null; return startConnect(room, room.match, COUNTDOWN_MS); }
  if (isTurns(room.settings.mode)) { room.match.rounds = 1; room.match.split = false; return startTurns(room, room.match, COUNTDOWN_MS); }
  beginRound(room);
}

function leaveRoom(ws) {
  const room = ws.room;
  if (!room) return;
  ws.room = null;
  const p = room.players.get(ws.player?.id);
  const gone = !!(p && p.ws === ws);
  if (gone) {
    if (room.phase === 'lobby') room.players.delete(p.id);
    else p.ws = null; // keep their score in an ongoing match
  }
  if (![...room.players.values()].some((x) => x.ws)) {
    stopTurns(room);
    stopConnect(room);
    clearTimeout(room.roundTimer);
    clearTimeout(room.scoreTimer);
    clearInterval(room.botTimer);
    clearTimeout(room.autoTimer);
    rooms.delete(room.key);
    return;
  }
  pickHost(room);
  if (gone) notice(room, p.id, room.phase === 'lobby' ? `${p.name} left` : `${p.name} left the game (they can rejoin)`);
  if (p) { turnsPlayerGone(room, p.id); connectPlayerGone(room, p.id); }
  maybeFinish(room);
  broadcast(room);
}

function joinRoom(ws, room) {
  if (ws.room && ws.room !== room) leaveRoom(ws);
  const me = ws.player;
  const existing = room.players.get(me.id);
  if (!existing && [...room.players.values()].filter((p) => p.ws || p.bot).length >= MAX_PLAYERS) {
    return send(ws, { t: 'error', msg: 'That tomb is full (8 players).' });
  }
  if (existing?.ws && existing.ws !== ws) { existing.ws.room = null; send(existing.ws, { t: 'kicked', msg: 'Opened in another window.' }); }
  const returning = existing && !existing.ws && !existing.bot;
  const p = existing || { id: me.id };
  Object.assign(p, { name: me.name, avatar: me.avatar, elo: me.elo, elo2: me.elo2, ws });
  if (!existing && room.phase !== 'lobby') p.late = true; // watch until the next round
  if (!existing && room.phase === 'playing') p.spectating = true;
  room.players.set(p.id, p);
  ws.room = room;
  if (isTeamMode(room.settings.mode) && !p.team) assignTeams(room);
  if (!room.ranked) pickHost(room);
  if (!existing) notice(room, p.id, `${p.name} joined`);
  else if (returning) notice(room, p.id, `${p.name} is back`);
  broadcast(room);
  if (room.phase === 'playing') send(ws, { t: 'scores', round: room.match.round, scores: room.live });
}

function makeRoom(key, extra = {}) {
  const room = {
    key, players: new Map(), hostId: null, phase: 'lobby',
    settings: { duration: 90, public: false, mode: 'ffa', sand: 2, combos: true, scarab: true, ...defaultTurnSettings(), ...defaultConnectSettings() }, match: null, live: {}, finals: {}, ...extra,
  };
  rooms.set(key, room);
  return room;
}

async function handle(ws, raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg.t !== 'string') return;

  if (msg.t === 'hello') {
    const verified = await discordUser(msg.token);
    ws.player = {
      id: verified?.id || `g${clampStr(msg.guestId, 24).replace(/[^a-z0-9]/gi, '') || Math.random().toString(36).slice(2, 10)}`,
      name: verified?.name || clampStr(msg.name, 16) || 'Guest',
      avatar: msg.avatar && typeof msg.avatar === 'object' ? msg.avatar : null,
      verified: !!verified,
    };
    // the server keeps everyone's look, so it survives Discord wiping the game's storage
    const prof = syncProfile(ws.player.id, ws.player.avatar, Number(msg.avatarAt) || 0, verified ? null : ws.player.name);
    if (prof?.avatar) ws.player.avatar = prof.avatar;
    if (!verified && prof?.name && !clampStr(msg.name, 16)) ws.player.name = prof.name;
    ws.player.elo = getElo(ws.player.id, 'solo'); // the server's record is the real rating
    ws.player.elo2 = getElo(ws.player.id, 'team');
    ws.instanceId = clampStr(msg.instanceId, 80) || null;
    online.set(ws.player.id, ws);
    log('hello', ws.player.name, ws.player.id, verified ? '(discord)' : '(guest)');
    send(ws, { t: 'welcome', id: ws.player.id, name: ws.player.name, verified: !!verified, avatar: ws.player.avatar, avatarAt: prof?.at || 0, elo: ws.player.elo, elo2: ws.player.elo2, games: getGames(ws.player.id, 'solo'), games2: getGames(ws.player.id, 'team'),
      premium: isPremium(ws.player.id), owner: isOwner(ws.player.id), canSave: !!verified || !!process.env.TOG_LB_GUESTS });
    // Arrived through a Discord invite into someone's activity? Offer their open party.
    if (ws.instanceId) {
      for (const party of parties.values()) {
        if (party.instanceId === ws.instanceId && party.members.length < 2 && !party.members.includes(ws)) {
          send(ws, { t: 'party_invite', code: party.code, from: party.members[0].player.name });
          break;
        }
      }
    }
    return;
  }
  if (!ws.player) return send(ws, { t: 'error', msg: 'Say hello first.' });
  const room = ws.room;
  const isHost = room && room.hostId === ws.player.id;
  const me = room?.players.get(ws.player.id);
  if (msg.t[0] === 't' && handleTurnMsg(room, me, ws, msg, isHost)) return;
  if (msg.t[0] === 'c' && handleConnectMsg(room, me, ws, msg, isHost)) return;

  switch (msg.t) {
    case 'lb': // weekly leaderboard request
      send(ws, { t: 'lb', ...getBoard(clampStr(msg.board, 10), ws.player.id) });
      break;
    case 'moves_seed': { // a board for a run that can go on the leaderboard
      if (now() - (ws.lastSeed || 0) < 1500) return send(ws, { t: 'moves_seed', seed: null });
      ws.lastSeed = now();
      const seed = `m:${now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;
      const mine = (issuedSeeds.get(ws.player.id) || []).filter((x) => now() - x.at < SEED_TTL_MS).slice(-4);
      mine.push({ seed, at: now() });
      issuedSeeds.set(ws.player.id, mine);
      send(ws, { t: 'moves_seed', seed });
      break;
    }
    case 'daily_start': // opening today's official Daily: only the first start of the day can score
      if (!ws.player.verified && !process.env.TOG_LB_GUESTS) { send(ws, { t: 'daily_start', ok: false, guest: true }); break; }
      send(ws, { t: 'daily_start', ok: dailyStart(ws.player) });
      break;
    case 'solo_result': // a finished singleplayer run: replayed by the server for the weekly boards
      if (now() - (ws.lastVerify || 0) < 2000) break; // replays cost CPU: one per 2s per player
      ws.lastVerify = now();
      soloRun(ws, msg);
      break;
    case 'replay_save': case 'replay_list': case 'replay_get': case 'replay_rename': case 'replay_delete':
      replayMsg(ws, msg);
      break;
    case 'profile': { // avatar/name changed while connected
      const saved = setProfile(ws.player.id, msg.avatar, ws.player.verified ? undefined : clampStr(msg.name, 16) || undefined);
      if (saved) ws.player.avatar = saved.avatar;
      if (me) { me.avatar = ws.player.avatar; broadcast(room); }
      break;
    }
    case 'ping': send(ws, { t: 'pong' }); break; // the game checks its connection after being minimised
    case 'join': {
      const key = clampStr(msg.key, 80);
      if (key.startsWith('call:') && key.length > 5) {
        joinRoom(ws, rooms.get(key) || makeRoom(key));
      } else if (key.startsWith('code:')) {
        const r = rooms.get(key.toUpperCase().replace('CODE:', 'code:'));
        if (!r) return send(ws, { t: 'error', msg: `No tomb found with code ${key.slice(5).toUpperCase()}` });
        joinRoom(ws, r);
      }
      break;
    }
    case 'create': {
      const code = newCode();
      const r = makeRoom(`code:${code}`, { code });
      r.settings.public = !!msg.public;
      applyConnectSettings(r.settings, msg); // Anubis Match or Anubis Connect, picked when creating
      if (DURATIONS.includes(msg.duration)) r.settings.duration = msg.duration;
      joinRoom(ws, r);
      break;
    }
    case 'list': {
      const lobbies = [...rooms.values()]
        .filter((r) => r.code && r.settings.public && [...r.players.values()].some((p) => p.ws))
        .slice(0, 30)
        .map((r) => {
          const host = r.players.get(r.hostId);
          return {
            code: r.code, name: `${host?.name || 'Someone'}'s tomb`, phase: r.phase, duration: r.settings.duration, mode: r.settings.mode, split: !!r.settings.split, game: r.settings.game || 'match', cstyle: r.settings.cstyle,
            players: [...r.players.values()].filter((p) => p.ws).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar })),
          };
        });
      send(ws, { t: 'lobbies', lobbies });
      break;
    }
    case 'leave': leaveRoom(ws); send(ws, { t: 'left' }); break;
    case 'settings':
      if (!isHost || room.phase === 'playing') break;
      applyTurnSettings(room.settings, msg);
      if (room.phase !== 'between') applyConnectSettings(room.settings, msg);
      if (DURATIONS.includes(msg.duration)) room.settings.duration = msg.duration;
      if (typeof msg.public === 'boolean') room.settings.public = msg.public;
      if (typeof msg.sand === 'boolean' || Number.isFinite(msg.sand)) room.settings.sand = sandCount(msg.sand);
      if (MODES.includes(msg.mode) && room.phase !== 'between') { room.settings.mode = msg.mode; assignTeams(room); }
      if (typeof msg.split === 'boolean') room.settings.split = msg.split; // 2v2: one board per team
      if (typeof msg.combos === 'boolean') room.settings.combos = msg.combos;
      if (typeof msg.scarab === 'boolean') room.settings.scarab = msg.scarab;
      broadcast(room);
      break;
    case 'start':
      if (!isHost || !['lobby', 'final'].includes(room.phase)) break;
      if (isConnect(room)) {
        const why = connectStartError(room);
        if (why) return send(ws, { t: 'error', msg: why });
        startMatch(room);
        break;
      }
      if (isTeamMode(room.settings.mode)) {
        assignTeams(room);
        const ps = [...room.players.values()];
        if (!ps.some((p) => p.team === 'A') || !ps.some((p) => p.team === 'B')) return send(ws, { t: 'error', msg: 'Both teams need at least one player.' });
      }
      if (isTurns(room.settings.mode)) {
        const why = turnsStartError(room);
        if (why) return send(ws, { t: 'error', msg: why });
      }
      startMatch(room);
      break;
    case 'team': { // switch your own team, or the host moves someone (lobby only)
      if (!room || room.phase !== 'lobby' || !isTeamMode(room.settings.mode) || !['A', 'B'].includes(msg.team)) break;
      const target = typeof msg.id === 'string' && isHost ? room.players.get(msg.id) : me;
      if (!target) break;
      target.team = msg.team;
      broadcast(room);
      break;
    }
    case 'word': // team modes: tell teammates which word you just carved so they don't repeat it
      if (!me || room.phase !== 'playing' || msg.round !== room.match.round || !isTeamMode(room.match.mode) || !me.team) break;
      if (typeof msg.text !== 'string') break;
      {
        const text = clampStr(msg.text, 12).toUpperCase();
        if (!room.teamWords[me.team].has(text)) { room.teamWords[me.team].set(text, me.id); shareTeamWord(room, me, text, Math.max(0, Math.round(Number(msg.points) || 0))); }
      }
      break;
    case 'queue': queueUp(ws, msg.mode === 'team' ? 'team' : 'ffa'); break;
    case 'unqueue': unqueueParty(ws); break;
    case 'party_create': partyCreate(ws); break;
    case 'party_join': partyJoin(ws, clampStr(msg.code, 8).toUpperCase()); break;
    case 'party_leave': partyLeave(ws); break;
    case 'party_invite': { // invite someone who is online (e.g. in your voice call)
      const party = ws.party || partyCreate(ws);
      const target = online.get(clampStr(msg.userId, 40));
      if (!target || target.readyState !== 1) return send(ws, { t: 'error', msg: 'They need to open Anubis Match first, then invite again.' });
      if (party.members.length >= 2) return send(ws, { t: 'error', msg: 'Your party is full.' });
      send(target, { t: 'party_invite', code: party.code, from: ws.player.name });
      send(ws, { t: 'toast', msg: `Invite sent to ${target.player.name}` });
      break;
    }
    case 'next':
      if (!isHost || room.phase !== 'between' || room.match.paused) break;
      room.match.round += 1;
      beginRound(room);
      break;
    case 'pause':
      if (!isHost || room.phase !== 'between') break;
      room.match.paused = !!msg.paused;
      broadcast(room);
      break;
    case 'lobby':
      if (!isHost || room.phase !== 'final') break;
      stopTurns(room);
      stopConnect(room);
      room.phase = 'lobby';
      room.match = null;
      for (const [id, p] of room.players) if (!p.ws && !p.bot) room.players.delete(id);
      broadcast(room);
      break;
    case 'addbot': {
      if (!isHost || room.phase === 'playing' || room.ranked) break;
      if (isTurns(room.settings.mode)) return send(ws, { t: 'error', msg: 'Bots can\'t play turn-based yet.' });
      if (isConnect(room)) return send(ws, { t: 'error', msg: 'Bots can\'t play Anubis Connect yet.' });
      const count = [...room.players.values()].filter((p) => p.ws || p.bot).length;
      if (count >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'Room is full (8).' });
      const used = new Set([...room.players.values()].map((p) => p.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || `Mummy ${count}`;
      const id = `b${Math.random().toString(36).slice(2, 9)}`;
      room.players.set(id, {
        id, name, bot: true, ws: null, elo: 1000, skill: 0.6 + Math.random() * 0.6,
        avatar: { shape: 'round', color: pickOne(BOT_LOOK.color), eyes: pickOne(BOT_LOOK.eyes), mouth: pickOne(BOT_LOOK.mouth), head: pickOne(BOT_LOOK.head), face: 'none', neck: 'none' },
        late: room.phase !== 'lobby',
      });
      if (isTeamMode(room.settings.mode)) assignTeams(room);
      if (room.match) room.match.totals[id] ??= 0;
      broadcast(room);
      break;
    }
    case 'kick': {
      if (!isHost || typeof msg.id !== 'string' || msg.id === ws.player.id) break;
      const target = room.players.get(msg.id);
      if (!target) break;
      room.players.delete(target.id);
      if (room.match) delete room.match.totals[target.id];
      if (target.ws) { target.ws.room = null; send(target.ws, { t: 'kicked', msg: 'The host removed you from the tomb.' }); }
      turnsPlayerGone(room, target.id);
      connectPlayerGone(room, target.id);
      maybeFinish(room);
      broadcast(room);
      break;
    }
    case 'sitout':
      if (!me || room.phase !== 'between') break;
      me.sitOut = !!msg.on;
      broadcast(room);
      break;
    case 'spectate':
      if (!me || room.phase !== 'playing') break;
      me.spectating = true;
      broadcast(room);
      break;
    case 'mlog': // a batch of moves; every round is scored from these, never from a claimed score
      if (!me || room.phase !== 'playing' || msg.round !== room.match.round) break;
      addMoves(room, me, ws, msg);
      break;
    case 'final':
      if (!me || room.phase !== 'playing' || msg.round !== room.match.round) break;
      // the server works the score out itself from the moves (scoreByReplay in finishRound)
      if (!addMoves(room, me, ws, msg)) break; // missing moves: the client resends after mlog_sync
      room.finals[me.id] = { total: 0, words: [], top: [], pending: true };
      log(room.key, `${me.name} finished round ${msg.round} (${room.mlogs[me.id]?.length || 0} moves)`);
      if (room.match.endless) { me.out = true; broadcast(room); }
      scheduleScores(room);
      maybeFinish(room);
      break;
    default:
  }
}

// ---------- timed rounds: scored from the players' moves, not from what their game claims ----------
const MAX_ROUND_MOVES = 1500;
const MAX_ENDLESS_MOVES = 6000; // Dig Deeper runs can last up to 25 minutes
// A move can't be dated more than this long before it reaches us. Stops "think for 40s, then send
// the moves backdated into a tight combo chain / onto the scarab". Normal batches arrive in <1s.
const MAX_BACKDATE_MS = 5000;
const roomBoard = (room, seed) => ((room.boards ||= {})[seed] ||= generateBoard(seed, DICT, DICT_LIST));
const timedOpts = (m) => ({ sand: m.sand, combos: m.combos !== false, scarab: m.scarab !== false, ...(m.endless ? { endless: true } : { duration: m.duration }) });
const claimGroup = (room, p) => (isTeamMode(room.match.mode) && p.team ? p.team : 'solo');

function addMoves(room, me, ws, msg) {
  const log = (room.mlogs[me.id] ||= []);
  if (!Array.isArray(msg.moves) || !Number.isInteger(msg.from) || msg.from < 0) return false;
  // a gap means a batch went missing: ask for everything from where we are
  if (msg.from > log.length) { send(ws, { t: 'mlog_sync', round: room.match.round, have: log.length }); return false; }
  const fresh = msg.moves.slice(log.length - msg.from); // skip any overlap we already have
  const m = room.match;
  let game = room.liveGames[me.id];
  if (!game) {
    game = room.liveGames[me.id] = new MovesGame(roomBoard(room, boardSeed(m, me.team)), DICT, timedOpts(m));
    const group = claimGroup(room, me);
    const first = room.liveFirst[group];
    game.claimed = (text, by) => group !== 'solo' && first.has(text) && first.get(text) !== by;
  }
  const arrived = now() - m.startAt;
  for (const raw of fresh.slice(0, (m.endless ? MAX_ENDLESS_MOVES : MAX_ROUND_MOVES) - log.length)) {
    if (!Array.isArray(raw) || raw.length !== 4 || !raw.every(Number.isFinite)) break;
    const mv = [raw[0], raw[1], raw[2], Math.max(raw[3], arrived - MAX_BACKDATE_MS)];
    log.push(mv);
    const before = game.found.size;
    if (game.move(mv[0], mv[1], mv[2], me.id, null, mv[3]).ok && game.found.size > before) {
      const first = room.liveFirst[claimGroup(room, me)];
      for (const [text, rec] of game.found) if (!rec.claimed && !first.has(text)) first.set(text, me.id);
    }
  }
  room.live[me.id] = game.result(me.id, { allStones: false }).base;
  scheduleScores(room);
  return true;
}

// Replay every player's moves (teams together, so a word only counts for whoever carved it
// first) and put the real results in room.finals. Bots keep their server-made results.
function scoreByReplay(room) {
  const m = room.match;
  const people = [...room.players.values()].filter((p) => !p.bot);
  const groups = new Map();
  for (const p of people) {
    const key = `${boardSeed(m, p.team)}|${claimGroup(room, p) === 'solo' ? p.id : p.team}`;
    if (!groups.has(key)) groups.set(key, { seed: boardSeed(m, p.team), players: [] });
    groups.get(key).players.push(p);
  }
  for (const { seed, players } of groups.values()) {
    const games = replayGroup(roomBoard(room, seed), DICT, timedOpts(m), players.map((p) => ({ id: p.id, moves: room.mlogs?.[p.id] || [] })));
    for (const p of players) {
      if (!room.mlogs?.[p.id]?.length && !(p.id in room.finals)) continue; // never played this round
      const r = games.get(p.id).result(p.id, { allStones: !p.spectating });
      const words = r.words.filter((w) => w.points > 0).map((w) => ({ text: w.text, points: w.points }));
      room.finals[p.id] = { total: r.total, words, top: words.slice(0, 3) };
      room.live[p.id] = r.total;
      (room.roundGames ||= {})[p.id] = games.get(p.id); // kept for the replay (its moves are the legal ones)
    }
  }
}

// ---------- Singleplayer runs: the server replays them, so the score can't be faked ----------
// Every finished solo run comes here. If it replays cleanly it can be saved as a replay; if it was
// also played on a board the server handed out (or is today's first Daily), it goes on a leaderboard.
const issuedSeeds = new Map(); // player id -> [{ seed, at }]
const SEED_TTL_MS = 3 * 60 * 60 * 1000;
const DAILY_SECS = 90;
// Anubis Connect solo run: 5 rounds, 2 buried stones, on a board the server handed out.
// msg.fixed = the "Set in stone" variant (its own leaderboard).
export const CONNECT_SOLO = { rounds: SOLO_ROUNDS, sand: 2 };
function connectRun(ws, msg) {
  const who = ws.player;
  const mine = issuedSeeds.get(who.id) || [];
  const i = mine.findIndex((x) => x.seed === msg.seed && now() - x.at < SEED_TTL_MS);
  if (i < 0) return log('weekly', 'connect run on a board the server did not hand out from', who.name);
  mine.splice(i, 1); // each board counts once
  const fixed = !!msg.fixed;
  const opts = { ...CONNECT_SOLO, fixed };
  const g = replayConnect(msg.seed, DICT, opts, msg.actions, who.id);
  if (!g || !g.over) return log('weekly', 'connect run failed replay from', who.name);
  const total = g.result(who.id).total;
  if (total > 0) addSolo(fixed ? 'connectf' : 'connect', who, total);
  log('weekly', fixed ? 'connectf' : 'connect', who.name, total, '(replayed)');
  send(ws, { t: 'connect_scored', total });
  if (total > 0) {
    const rid = offerReplay({
      v: 1, game: 'connect', kind: 'connect-solo', label: fixed ? 'Connect · Set in stone' : 'Connect run', solo: true,
      players: [{ id: who.id, name: who.name, avatar: who.avatar || null }],
      opts, rounds: [{ n: 1, seed: msg.seed, logs: { [who.id]: g.log }, scores: { [who.id]: total } }],
      totals: { [who.id]: total }, teamTotals: null,
    });
    send(ws, { t: 'replay_ready', rid });
  }
}

function soloRun(ws, msg) {
  if (!ws.player.verified && !process.env.TOG_LB_GUESTS) return;
  if (msg.kind === 'connect') return connectRun(ws, msg);
  if (!Array.isArray(msg.moves)) return;
  const who = ws.player;
  let seed, opts, max, label, kind, score = null;
  if (msg.kind === 'daily') {
    // Daily Challenge: everyone's board is `daily:<UTC day>`, 90s, standard rules. Only the run
    // that follows the player's first start of the day, finished in time, counts.
    const started = dailyStartedAt(who.id);
    const official = !msg.practice && !!started && now() - started <= (DAILY_SECS + 120) * 1000;
    if (!msg.practice && !official) log('daily', 'late or unstarted run from', who.name);
    seed = `daily:${dayKey(official ? started : now())}`;
    opts = { combos: true, scarab: true, duration: DAILY_SECS };
    max = MAX_ROUND_MOVES;
    kind = 'daily';
    label = official ? 'Daily Challenge' : 'Daily practice';
    if (official) score = (res) => {
      if (res.total > 0 && addDaily(who, res.total)) log('daily', who.name, res.total, '(replayed)');
      send(ws, { t: 'daily_scored', total: res.total });
    };
  } else {
    const endless = msg.kind === 'endless';
    const timed = msg.kind === 'solo';
    const count = Number(msg.count);
    if (!endless && (timed ? !DURATIONS.includes(msg.duration) : !MOVE_COUNTS.includes(count))) return;
    max = endless ? MAX_ENDLESS_MOVES : timed ? MAX_ROUND_MOVES : count;
    seed = clampStr(msg.seed, 64);
    if (!seed) return;
    const mine = issuedSeeds.get(who.id) || [];
    const i = mine.findIndex((x) => x.seed === msg.seed && now() - x.at < SEED_TTL_MS);
    if (i < 0) log('weekly', 'run on a board the server did not hand out (replay only) from', who.name);
    else mine.splice(i, 1); // each board counts once
    opts = { combos: msg.combos !== false, scarab: msg.scarab !== false, ...(endless ? { endless: true } : timed ? { duration: msg.duration } : { limit: count }) };
    kind = endless ? 'endless' : timed ? 'solo' : `moves${count}`;
    label = endless ? 'Dig Deeper' : timed ? `Classic · ${msg.duration}s` : `Moves · ${count}`;
    if (i >= 0) score = (res) => {
      if (res.total <= 0) return;
      addSolo(kind, who, res.total, endless ? { depth: res.depth } : {});
      log('weekly', kind, who.name, res.total, '(replayed)');
    };
  }
  if (msg.moves.length > max) return;
  const g = replayMoves(generateBoard(seed, DICT, DICT_LIST), DICT, opts, msg.moves);
  if (!g) return log('weekly', 'run failed replay from', who.name);
  const res = g.result('me', { allStones: !opts.endless });
  score?.(res);
  if (res.total > 0 && g.moves.length) {
    const rid = offerReplay({
      v: 1, game: 'match', kind, label, solo: true,
      players: [{ id: who.id, name: who.name, avatar: who.avatar || null }],
      opts: { sand: 2, ...opts },
      rounds: [{ n: 1, boards: { [who.id]: seed }, logs: { [who.id]: g.moves }, scores: { [who.id]: res.total } }],
      totals: { [who.id]: res.total }, teamTotals: null,
    });
    send(ws, { t: 'replay_ready', rid });
  }
}

// ---------- replays of multiplayer matches ----------
const recPlayers = (room) => [...room.players.values()].map((p) => ({ id: p.id, name: p.name, avatar: p.avatar || null, team: p.team || null, ...(p.bot ? { bot: true } : {}) }));
const matchLabel = (room, m) => (room.ranked ? (isTeamMode(m.mode) ? 'Ranked · Teams' : 'Ranked') : m.turns ? (isTeamMode(m.mode) ? 'Turn-based · Teams' : 'Turn-based') : m.endless ? (isTeamMode(m.mode) ? 'Dig Deeper · Teams' : 'Dig Deeper · Multiplayer') : isTeamMode(m.mode) ? 'Teams' : 'Multiplayer');

// After each timed round: keep everyone's (legal) moves and which board they were on.
function keepRound(room, scores, teamScores) {
  const m = room.match;
  const boards = {}, logs = {};
  for (const p of room.players.values()) {
    const g = room.roundGames?.[p.id];
    if (p.bot || !g || !g.moves.length) continue;
    boards[p.id] = boardSeed(m, p.team);
    // the moves exactly as they were scored (a replay re-runs them the same way, so it shows the
    // same words, the same "teammate got it first", and the same score)
    logs[p.id] = room.mlogs[p.id].slice();
  }
  (m.rep ||= []).push({ n: m.round, boards, logs, scores: { ...scores }, teamScores: teamScores ? { ...teamScores } : null, ...(m.endless ? {} : { duration: m.duration }) });
}

function offerMatchReplay(room) {
  const m = room.match;
  if (!m.rep?.some((r) => Object.keys(r.logs).length)) return; // nobody real played
  const team = isTeamMode(m.mode);
  m.rid = offerReplay({
    v: 1, game: 'match', kind: m.endless ? 'multi-endless' : 'multi', label: matchLabel(room, m), teams: team,
    players: recPlayers(room),
    opts: timedOpts(m),
    rounds: m.rep,
    totals: { ...m.totals }, teamTotals: team && m.teamTotals ? { ...m.teamTotals } : null,
  });
}

// Turn-based: one shared board, one list of moves [tileId, x, y, player id, turn number].
function offerTurnsReplay(room) {
  const m = room.match;
  if (!m.tb.log.length) return;
  const team = isTeamMode(m.mode);
  const scores = { ...m.totals };
  m.rid = offerReplay({
    v: 1, game: 'match', kind: 'turns', label: matchLabel(room, m), teams: team,
    players: recPlayers(room).filter((p) => m.tb.order.includes(p.id)),
    opts: { sand: m.sand, combos: m.combos !== false, scarab: m.scarab !== false, fresh: !!m.tb.cfg.fresh },
    rounds: [{ n: 1, shared: boardSeed(m), log: m.tb.log.slice(), scores, teamScores: m.teamTotals ? { ...m.teamTotals } : null }],
    totals: scores, teamTotals: team && m.teamTotals ? { ...m.teamTotals } : null,
  });
}

// Anubis Connect: race = everyone's own list of actions, turn-based = one shared list.
function offerConnectReplay(room) {
  const m = room.match;
  const { logs, shared } = connectLogs(room);
  if (shared ? !shared.length : !Object.keys(logs).length) return;
  const cfg = m.cn.cfg;
  const scores = { ...m.totals };
  m.rid = offerReplay({
    v: 1, game: 'connect', kind: `connect-${cfg.style}`, label: `Connect · ${cfg.style === 'turns' ? 'Turn-based' : 'Race'}${cfg.fixed ? ' · Set in stone' : ''}`,
    players: recPlayers(room).filter((p) => m.cn.ids.includes(p.id)),
    opts: { rounds: cfg.rounds, sand: cfg.sand, fixed: cfg.fixed },
    rounds: [{ n: 1, seed: m.cn.seed, ...(shared ? { shared: true, log: shared } : { logs }), scores }],
    totals: scores, teamTotals: null,
  });
}

// "Save replay" and the Saved Replays screen.
function replayMsg(ws, msg) {
  const id = ws.player.id;
  if (!ws.player.verified && !process.env.TOG_LB_GUESTS) return send(ws, { t: 'replay_saved', ok: false, why: 'Log in with Discord to save replays.' });
  switch (msg.t) {
    case 'replay_save': send(ws, { t: 'replay_saved', rid: clampStr(msg.rid, 40), ...saveReplay(id, clampStr(msg.rid, 40)) }); break;
    case 'replay_list': send(ws, { t: 'replays', items: listReplays(id), ...usage(id) }); break;
    case 'replay_get': { const r = getReplay(id, msg.id); send(ws, r ? { t: 'replay', ...r } : { t: 'replay', id: msg.id, rec: null }); break; }
    case 'replay_rename': renameReplay(id, msg.id, msg.name); send(ws, { t: 'replays', items: listReplays(id), ...usage(id) }); break;
    case 'replay_delete': deleteReplay(id, msg.id); send(ws, { t: 'replays', items: listReplays(id), ...usage(id) }); break;
    default:
  }
}

initTurns({ broadcast, send, log, now, DICT, DICT_LIST, finished: offerTurnsReplay });
initConnect({ broadcast, send, log, now, DICT, finished: offerConnectReplay });

// ---------- parties (queue a 2v2 with a friend) ----------
const online = new Map();   // player id -> ws
const parties = new Map();  // code -> { code, members: [ws], instanceId, queued }
function partyState(party) {
  return {
    code: party.code, leaderId: party.members[0]?.player.id, queued: !!party.queued,
    members: party.members.map((w) => ({ id: w.player.id, name: w.player.name, avatar: w.player.avatar, elo2: w.player.elo2 })),
  };
}
function partyBroadcast(party) { for (const w of party.members) send(w, { t: 'party', party: partyState(party) }); }
function newPartyCode() {
  for (;;) {
    const c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    if (!parties.has(c) && !rooms.has(`code:${c}`)) return c;
  }
}
function partyCreate(ws) {
  if (ws.party) { partyBroadcast(ws.party); return ws.party; }
  const party = { code: newPartyCode(), members: [ws], instanceId: ws.instanceId, queued: false };
  parties.set(party.code, party);
  ws.party = party;
  partyBroadcast(party);
  return party;
}
function partyJoin(ws, code) {
  const party = parties.get(code);
  if (!party) return send(ws, { t: 'error', msg: `No party with code ${code}` });
  if (party.members.includes(ws)) return partyBroadcast(party);
  if (party.members.length >= 2) return send(ws, { t: 'error', msg: 'That party is already full.' });
  if (ws.party) partyLeave(ws);
  unqueueParty(party.members[0]); // party changed: leader re-queues as a duo
  unqueue(ws);
  party.members.push(ws);
  ws.party = party;
  partyBroadcast(party);
}
function partyLeave(ws) {
  const party = ws.party;
  if (!party) return send(ws, { t: 'party', party: null });
  unqueueParty(ws);
  party.members = party.members.filter((w) => w !== ws);
  ws.party = null;
  send(ws, { t: 'party', party: null });
  if (!party.members.length) parties.delete(party.code);
  else partyBroadcast(party);
}

// ---------- ranked matchmaking ----------
// FFA: solo players. 2v2: "units" = a solo player or a duo (party of 2).
// 2v2 pairing: duo vs duo first; four solos make two balanced teams; after 30s a waiting duo
// may face two solos who have also waited 30s, so nobody waits forever.
const queues = { ffa: [], team: [] }; // entries: { members: [ws], since }
const DUO_FALLBACK_MS = Number(process.env.TOG_DUO_FALLBACK_MS) || 30000;
function unqueue(ws) {
  for (const q of Object.values(queues)) { const i = q.findIndex((e) => e.members.includes(ws)); if (i >= 0) q.splice(i, 1); }
  ws.queued = null;
}
function unqueueParty(ws) {
  const members = ws.party ? ws.party.members : [ws];
  for (const w of members) { unqueue(w); send(w, { t: 'queue', mode: null }); }
  if (ws.party) { ws.party.queued = false; partyBroadcast(ws.party); }
}
function queueStatus() {
  for (const [mode, q] of Object.entries(queues)) {
    const solos = q.filter((e) => e.members.length === 1).length;
    const duos = q.filter((e) => e.members.length === 2).length;
    const players = q.reduce((n, e) => n + e.members.length, 0);
    for (const e of q) for (const w of e.members) send(w, { t: 'queue', mode, waiting: players, solos, duos, need: mode === 'team' ? 4 : 2, since: e.since, duo: e.members.length === 2 });
  }
}
// Ranked is for real Discord accounts that aren't brand new (cheap throwaway alts farm Elo).
const MIN_ACCOUNT_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const discordAccountAge = (id) => { // Discord ids encode when the account was made
  try { return Date.now() - (Number(BigInt(id.slice(1)) >> 22n) + 1420070400000); } catch { return 0; }
};
function rankedBlock(ws) {
  if (process.env.TOG_LB_GUESTS) return null; // dev testing with guests
  if (!ws.player.verified) return 'Ranked needs you to be signed in through Discord.';
  if (discordAccountAge(ws.player.id) < MIN_ACCOUNT_AGE_MS) return 'Ranked unlocks once your Discord account is 14 days old. Casual lobbies are open to everyone.';
  return null;
}

function queueUp(ws, mode) {
  const party = ws.party;
  const block = rankedBlock(ws) || (party?.members || []).map(rankedBlock).find(Boolean);
  if (block) return send(ws, { t: 'error', msg: block });
  if (mode === 'ffa' && party && party.members.length > 1) return send(ws, { t: 'error', msg: 'Ranked Free-for-all is solo only. Leave your party first.' });
  if (party && party.members.length > 1 && party.members[0] !== ws) return send(ws, { t: 'error', msg: 'Only the party leader can start the search.' });
  const members = mode === 'team' && party ? party.members : [ws];
  for (const w of members) { unqueue(w); if (w.room) leaveRoom(w); w.queued = mode; }
  queues[mode].push({ members, since: now() });
  if (party) { party.queued = mode === 'team'; partyBroadcast(party); }
  queueStatus();
}
const avgElo2 = (e) => e.members.reduce((n, w) => n + w.player.elo2, 0) / e.members.length;

function startRankedRoom(mode, teams) {
  // teams: for ffa -> { A: [ws...] }, for team -> { A: [ws, ws], B: [ws, ws] }
  const key = `rank:${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const room = makeRoom(key, { ranked: true });
  room.settings = { duration: 90, public: false, mode: mode === 'team' ? 'team-same' : 'ffa', sand: 2 };
  const all = [];
  for (const [team, members] of Object.entries(teams)) {
    for (const w of members) {
      w.queued = null;
      joinRoom(w, room);
      if (mode === 'team') room.players.get(w.player.id).team = team;
      send(w, { t: 'queue', mode: null, matched: true });
      all.push(w);
    }
  }
  for (const w of all) if (w.party) { w.party.queued = false; partyBroadcast(w.party); }
  log(key, `ranked ${mode} match`, Object.entries(teams).map(([t, ms]) => `${mode === 'team' ? `${t}: ` : ''}${ms.map((w) => `${w.player.name}(${mode === 'team' ? w.player.elo2 : w.player.elo})`).join(' + ')}`).join(' vs '));
  autoAfter(room, RANKED_LOBBY_MS, () => startMatch(room));
  broadcast(room);
}

function take(q, entries) { for (const e of entries) q.splice(q.indexOf(e), 1); }

function matchmake() {
  const t = now();
  const alive = (e) => e.members.every((w) => w.readyState === 1);
  // FFA
  queues.ffa = queues.ffa.filter(alive);
  const ffa = queues.ffa;
  if (ffa.length >= 2 && (ffa.length >= 4 || t - ffa[0].since > 10000)) {
    const group = ffa.slice(0, MAX_PLAYERS);
    take(ffa, group);
    startRankedRoom('ffa', { A: group.flatMap((e) => e.members) });
  }
  // 2v2
  queues.team = queues.team.filter(alive);
  const q = queues.team;
  for (;;) {
    const duos = q.filter((e) => e.members.length === 2).sort((a, b) => a.since - b.since);
    const solos = q.filter((e) => e.members.length === 1).sort((a, b) => a.since - b.since);
    if (duos.length >= 2) { // duo vs duo (closest ratings)
      const [d1] = duos;
      const d2 = duos.slice(1).sort((a, b) => Math.abs(avgElo2(a) - avgElo2(d1)) - Math.abs(avgElo2(b) - avgElo2(d1)))[0];
      take(q, [d1, d2]);
      startRankedRoom('team', { A: d1.members, B: d2.members });
      continue;
    }
    if (solos.length >= 4) { // four solos: best + worst vs the middle two
      const group = solos.slice(0, 4);
      take(q, group);
      const byElo = group.map((e) => e.members[0]).sort((a, b) => b.player.elo2 - a.player.elo2);
      startRankedRoom('team', { A: [byElo[0], byElo[3]], B: [byElo[1], byElo[2]] });
      continue;
    }
    const patientDuo = duos.find((d) => t - d.since >= DUO_FALLBACK_MS);
    const patientSolos = solos.filter((e) => t - e.since >= DUO_FALLBACK_MS);
    if (patientDuo && patientSolos.length >= 2) { // fallback: duo vs two solos
      const pair = patientSolos.slice(0, 2);
      take(q, [patientDuo, ...pair]);
      startRankedRoom('team', { A: patientDuo.members, B: pair.map((e) => e.members[0]) });
      continue;
    }
    break;
  }
  queueStatus();
}
setInterval(matchmake, 1000);

export function attachRelay(server) {
  const wss = new WebSocketServer({ server, path: '/api/ws', maxPayload: 160 * 1024 });
  wss.on('connection', (ws, req) => {
    log('ws connect', req.headers['user-agent']?.slice(0, 40) || '', req.url);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    // Rate limit: a steady 40 messages/s per connection with bursts to 120 (live drags send ~25/s).
    // Over the limit, messages are dropped; a connection that keeps flooding is closed.
    ws.tokens = 120;
    ws.tokenAt = now();
    ws.flood = 0;
    ws.on('message', (d) => {
      const t = now();
      ws.tokens = Math.min(120, ws.tokens + ((t - ws.tokenAt) / 1000) * 40);
      ws.tokenAt = t;
      if (ws.tokens < 1) {
        if (++ws.flood > 400) { log('closing flooding connection', ws.player?.name || ''); ws.terminate(); }
        return;
      }
      ws.tokens -= 1;
      ws.flood = Math.max(0, ws.flood - 1);
      handle(ws, d.toString()).catch((e) => console.error('[relay]', e));
    });
    ws.on('close', () => {
      unqueueParty(ws);
      if (ws.party) partyLeave(ws);
      if (ws.player && online.get(ws.player.id) === ws) online.delete(ws.player.id);
      leaveRoom(ws);
    });
    send(ws, { t: 'hi' });
  });
  // drop dead connections (phone locked, wifi gone) so hosts get handed over
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15000);
  console.log('  room relay on /api/ws');
}
