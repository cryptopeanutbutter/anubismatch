// Connection to the room relay (server/relay.js). Keeps the latest room state + live scores,
// auto-reconnects, and rejoins the room you were in.
import { inDiscord, discord } from './discord.js';
import { profile, saveProfile } from './profile.js';

export const net = {
  status: 'off',       // off | connecting | online
  me: null,            // { id, name }
  room: null,          // latest room state from the server
  scores: {},          // live scores this round { playerId: score }
  lobbies: [],
  offset: 0,           // serverTime - localTime
  error: '',
  attempts: 0,
  party: null,         // { code, leaderId, members, queued } when in a 2v2 party
};

let ws = null;
let wantRoom = null;   // key to rejoin after a reconnect
let retry = 0;
let started = false;
const subs = new Set();
export const onNet = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = (type, msg) => subs.forEach((fn) => { try { fn(type, msg); } catch (e) { console.error(e); } });

const guestId = (() => {
  try {
    let g = localStorage.getItem('tog.guest');
    if (!g) { g = Math.random().toString(36).slice(2, 12); localStorage.setItem('tog.guest', g); }
    return g;
  } catch { return Math.random().toString(36).slice(2, 12); }
})();

function url() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}${inDiscord ? '/.proxy' : ''}/api/ws`;
}

export const serverNow = () => Date.now() + net.offset;
export const toLocal = (serverMs) => serverMs - net.offset;

export function send(t, data = {}) {
  if (ws && ws.readyState === 1) { ws.send(JSON.stringify({ t, ...data })); return true; }
  return false;
}

export function connect() {
  if (started && ws && ws.readyState <= 1) return;
  started = true;
  net.status = 'connecting';
  net.attempts += 1;
  emit('status');
  try { ws = new WebSocket(url()); } catch (e) { net.error = String(e?.message || e); return scheduleRetry(); }
  ws.onopen = () => {
    retry = 0;
    send('hello', { token: discord.token, guestId, name: profile.name || '', avatar: profile.avatar, avatarAt: profile.avatarAt || 0, instanceId: discord.instanceId || null });
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (Number.isFinite(msg.now)) {
      const off = msg.now - Date.now();
      // keep the smallest-latency estimate, but follow real clock drift slowly
      net.offset = net.status === 'online' ? (Math.abs(off - net.offset) > 2000 ? off : net.offset * 0.8 + off * 0.2) : off;
    }
    switch (msg.t) {
      case 'welcome':
        net.me = { id: msg.id, name: msg.name, verified: msg.verified, premium: !!msg.premium, owner: !!msg.owner, canSave: !!msg.canSave };
        if (Number.isFinite(msg.elo)) profile.elo = msg.elo; // server ratings win
        if (Number.isFinite(msg.elo2)) profile.elo2 = msg.elo2;
        // the server keeps your look too: take its copy if it's newer (e.g. Discord wiped storage)
        if (msg.avatar && typeof msg.avatar === 'object' && (msg.avatarAt || 0) > (profile.avatarAt || 0)) {
          profile.avatar = { ...profile.avatar, ...msg.avatar };
          profile.avatarAt = msg.avatarAt;
        }
        saveProfile();
        net.status = 'online';
        emit('status');
        if (wantRoom) send('join', { key: wantRoom });
        break;
      case 'pong': break;
      case 'room':
        rememberRoom(msg.room.key);
        if (msg.room.match?.round !== net.room?.match?.round || msg.room.phase === 'lobby') net.scores = {};
        net.room = msg.room;
        wantRoom = msg.room.key;
        {
          const mine = msg.room.players.find((p) => p.id === net.me?.id);
          if (mine && Number.isFinite(mine.elo)) profile.elo = mine.elo;
          if (mine && Number.isFinite(mine.elo2)) profile.elo2 = mine.elo2;
          if (mine) saveProfile();
        }
        emit('room', msg.room);
        break;
      case 'scores':
        net.scores = msg.scores || {};
        emit('scores', msg);
        break;
      case 'party':
        net.party = msg.party;
        emit('party', msg.party);
        break;
      case 'party_invite':
        emit('party_invite', msg);
        break;
      case 'toast':
        emit('toast', msg);
        break;
      case 'teamword':
        emit('teamword', msg);
        break;
      case 'queue':
        emit('queue', msg);
        break;
      case 'lobbies':
        net.lobbies = msg.lobbies;
        emit('lobbies', msg.lobbies);
        break;
      case 'left':
        net.room = null; wantRoom = null; rememberRoom(null);
        emit('room', null);
        break;
      case 'kicked':
        net.room = null; wantRoom = null; rememberRoom(null);
        emit('kicked', msg);
        break;
      case 'error':
        net.error = msg.msg;
        emit('error', msg);
        break;
      default:
        emit(msg.t, msg); // e.g. 'lb' (weekly leaderboard)
    }
  };
  ws.onclose = (e) => { net.status = 'connecting'; net.error = `closed (${e.code})`; emit('status'); scheduleRetry(); };
  ws.onerror = () => {};
}

// Reconnect (e.g. to re-identify with the Discord token once login finishes).
export function reconnect() {
  if (ws) { ws.onclose = null; try { ws.close(); } catch { /* ignore */ } }
  ws = null;
  connect();
}

let retryTimer = null;
function scheduleRetry() {
  retry = Math.min(retry + 1, 5);
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, 500 * 2 ** retry);
}

// Minimised on a phone / Discord in the background: the socket often dies without telling us,
// and timers sleep. When the game comes back, check the line right away and rejoin the room.
let pongWait = null;
function checkLine() {
  if (!started) return;
  if (!ws || ws.readyState > 1) { retry = 0; clearTimeout(retryTimer); connect(); return; }
  if (ws.readyState !== 1 || pongWait) return;
  const sock = ws;
  const before = Date.now();
  const onMsg = () => { clearTimeout(pongWait); pongWait = null; sock.removeEventListener('message', onMsg); };
  sock.addEventListener('message', onMsg);
  send('ping');
  pongWait = setTimeout(() => { // no answer: the line is dead, start a fresh one
    pongWait = null;
    sock.removeEventListener('message', onMsg);
    if (ws === sock && Date.now() - before >= 3500) { retry = 0; reconnect(); }
  }, 4000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkLine(); });
window.addEventListener('pageshow', checkLine);
window.addEventListener('online', checkLine);
window.addEventListener('focus', checkLine);

// The room you're in, remembered for a while so reopening the game (Discord can reload it after
// it was minimised) puts you straight back in.
const LAST_ROOM = 'tog.lastRoom';
const REJOIN_MS = 20 * 60 * 1000;
function rememberRoom(key) {
  try {
    if (key) localStorage.setItem(LAST_ROOM, JSON.stringify({ key, at: Date.now() }));
    else localStorage.removeItem(LAST_ROOM);
  } catch { /* ignore */ }
}
export function lastRoom() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_ROOM));
    return v && typeof v.key === 'string' && Date.now() - v.at < REJOIN_MS ? v.key : null;
  } catch { return null; }
}
export const forgetRoom = () => rememberRoom(null);

export function joinRoom(key) { wantRoom = key; return send('join', { key }); }
export function leaveRoom() { wantRoom = null; net.room = null; rememberRoom(null); send('leave'); }
