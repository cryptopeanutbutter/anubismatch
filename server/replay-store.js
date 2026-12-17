// Saved replays + premium flags, in a real database (SQLite, built into Node: no install).
// One file: server/data/anubis.db. Moving to another machine = copy that file.
//
// A finished game is first held in memory for 15 minutes ("pending"). When a player presses
// "Save replay", the server writes ITS copy of the game to the database: clients never upload
// replays, so a saved replay is always a game that really happened.
//   replay_data:  one row per game (shared by every player who saved it)
//   replay_saves: one row per player per saved game (their name for it, when they saved it)
//   premium:      player ids with premium switched on by hand (see server/premium.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const FILE = process.env.TOG_DB_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'anubis.db');
fs.mkdirSync(path.dirname(FILE), { recursive: true });
const db = new DatabaseSync(FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS replay_data (
    rid TEXT PRIMARY KEY,
    created INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS replay_saves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL,
    rid TEXT NOT NULL,
    name TEXT NOT NULL,
    saved INTEGER NOT NULL,
    summary TEXT NOT NULL,
    UNIQUE(owner, rid)
  );
  CREATE INDEX IF NOT EXISTS replay_saves_owner ON replay_saves(owner, saved DESC);
  CREATE TABLE IF NOT EXISTS premium (
    id TEXT PRIMARY KEY,
    since INTEGER NOT NULL,
    note TEXT
  );
`);

export const FREE_SLOTS = Number(process.env.TOG_FREE_SLOTS) || 10; // (tests use a smaller number)
const PREMIUM_SLOTS = 2000; // "unlimited", with a sanity cap
const PENDING_MS = 15 * 60 * 1000;
const MAX_BYTES = 900_000; // one game's replay, as JSON

// The creator(s): Discord ids in .env (OWNER_IDS=123,456), always premium.
// Players signed in through Discord have the id "d<discord id>"; plain Discord ids are accepted everywhere here.
const pid = (id) => { const s = String(id).trim(); return /^\d+$/.test(s) ? `d${s}` : s; };
const owners = () => new Set((process.env.OWNER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).map(pid));
const qPremium = db.prepare('SELECT 1 FROM premium WHERE id = ?');
export const isOwner = (id) => owners().has(pid(id));
export const isPremium = (id) => isOwner(id) || !!qPremium.get(pid(id));
export const slotsFor = (id) => (isPremium(id) ? PREMIUM_SLOTS : FREE_SLOTS);
export function setPremium(id, on, note = '') {
  if (on) db.prepare('INSERT OR REPLACE INTO premium (id, since, note) VALUES (?, ?, ?)').run(pid(id), Date.now(), note);
  else db.prepare('DELETE FROM premium WHERE id = ?').run(pid(id));
}
export const listPremium = () => db.prepare('SELECT id, since, note FROM premium ORDER BY since').all();

// ---------- games waiting to (maybe) be saved ----------
const pending = new Map(); // rid -> { rec, at }
let ridN = 0;
export function offerReplay(rec) {
  const t = Date.now();
  for (const [k, v] of pending) if (t - v.at > PENDING_MS) pending.delete(k);
  const rid = `${t.toString(36)}${(ridN++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 8)}`;
  rec.rid = rid;
  rec.at = t;
  pending.set(rid, { rec, at: t });
  return rid;
}

const qCount = db.prepare('SELECT COUNT(*) AS n FROM replay_saves WHERE owner = ?');
const qHas = db.prepare('SELECT id FROM replay_saves WHERE owner = ? AND rid = ?');
const qData = db.prepare('SELECT data FROM replay_data WHERE rid = ?');

// One line for the list screen: what was played, who was in it, how this player did.
function summarize(rec, owner) {
  const ranked = [...rec.players].sort((a, b) => (rec.totals[b.id] || 0) - (rec.totals[a.id] || 0));
  const mine = rec.players.find((p) => p.id === owner);
  let place = ranked.findIndex((p) => p.id === owner) + 1;
  let won = null;
  if (rec.teamTotals && mine?.team) {
    const other = mine.team === 'A' ? 'B' : 'A';
    won = rec.teamTotals[mine.team] > rec.teamTotals[other] ? true : rec.teamTotals[mine.team] < rec.teamTotals[other] ? false : null;
    place = 0;
  }
  return {
    game: rec.game, kind: rec.kind, label: rec.label, at: rec.at, rounds: rec.rounds.length,
    players: ranked.slice(0, 8).map((p) => ({ name: p.name, avatar: p.avatar || null, score: rec.totals[p.id] || 0, bot: !!p.bot, team: p.team || null, me: p.id === owner })),
    score: rec.totals[owner] || 0, place: rec.players.length > 1 ? place : 0, of: rec.players.length, won,
    teamTotals: rec.teamTotals || null,
  };
}

export function saveReplay(owner, rid) {
  owner = String(owner);
  const had = qHas.get(owner, rid);
  if (had) return { ok: true, id: had.id, already: true, ...usage(owner) };
  const p = pending.get(rid);
  if (!p || Date.now() - p.at > PENDING_MS) return { ok: false, why: 'This game can no longer be saved (it ended more than 15 minutes ago).' };
  if (!p.rec.players.some((x) => x.id === owner)) return { ok: false, why: 'You were not in that game.' };
  const limit = slotsFor(owner);
  if (qCount.get(owner).n >= limit) return { ok: false, full: true, why: `Your replay slots are full (${limit}/${limit}). Delete one to save this.`, ...usage(owner) };
  const data = JSON.stringify(p.rec);
  if (data.length > MAX_BYTES) return { ok: false, why: 'That game is too long to save.' };
  db.prepare('INSERT OR IGNORE INTO replay_data (rid, created, data) VALUES (?, ?, ?)').run(rid, p.rec.at, data);
  const r = db.prepare('INSERT INTO replay_saves (owner, rid, name, saved, summary) VALUES (?, ?, ?, ?, ?)')
    .run(owner, rid, String(p.rec.label || 'Replay').slice(0, 40), Date.now(), JSON.stringify(summarize(p.rec, owner)));
  return { ok: true, id: Number(r.lastInsertRowid), ...usage(owner) };
}

export function usage(owner) {
  return { count: qCount.get(String(owner)).n, limit: isPremium(owner) ? null : FREE_SLOTS, premium: isPremium(owner) };
}

export function listReplays(owner) {
  const rows = db.prepare('SELECT id, rid, name, saved, summary FROM replay_saves WHERE owner = ? ORDER BY saved DESC LIMIT 200').all(String(owner));
  return rows.map((r) => ({ id: r.id, name: r.name, saved: r.saved, ...JSON.parse(r.summary) }));
}

export function getReplay(owner, id) {
  const row = db.prepare('SELECT rid, name FROM replay_saves WHERE owner = ? AND id = ?').get(String(owner), Number(id));
  if (!row) return null;
  const d = qData.get(row.rid);
  return d ? { id: Number(id), name: row.name, rec: JSON.parse(d.data) } : null;
}

export function renameReplay(owner, id, name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) return false;
  return db.prepare('UPDATE replay_saves SET name = ? WHERE owner = ? AND id = ?').run(clean, String(owner), Number(id)).changes > 0;
}

export function deleteReplay(owner, id) {
  const row = db.prepare('SELECT rid FROM replay_saves WHERE owner = ? AND id = ?').get(String(owner), Number(id));
  if (!row) return false;
  db.prepare('DELETE FROM replay_saves WHERE owner = ? AND id = ?').run(String(owner), Number(id));
  // nobody else kept this game? drop the moves too
  if (!db.prepare('SELECT 1 FROM replay_saves WHERE rid = ? LIMIT 1').get(row.rid)) db.prepare('DELETE FROM replay_data WHERE rid = ?').run(row.rid);
  return true;
}
