// Weekly leaderboards. Everything resets Monday 00:00 UTC; the past week is simply left behind.
// Boards:
//   ffa    - Elo gained this week in Ranked Free-for-all (from the server's own rating)
//   team   - Elo gained this week in Ranked 2v2
//   solo   - best Classic singleplayer score this week (reported by the player's game)
//   endless- best Dig Deeper score this week (reported by the player's game), with depth
//   moves60/90/120 - best Moves run this week (replayed and scored by the server)
// Saved to server/data/weekly.json so restarts keep the week.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = process.env.TOG_WEEKLY_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'weekly.json');
export const BOARDS = ['ffa', 'team', 'solo', 'endless', 'moves60', 'moves90', 'moves120', 'connect', 'connectf'];
const SHOW = 25;

// Start of the current week (Monday 00:00 UTC), as ms.
export function weekStart(now = Date.now()) {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}
const WEEK_MS = 7 * 86400000;

let db = { week: weekStart(), boards: {} };
try {
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (saved && saved.week === weekStart()) db = saved;
} catch { /* fresh week */ }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db));
    fs.renameSync(`${FILE}.tmp`, FILE);
  }, 500);
}

function board(name) {
  const w = weekStart();
  if (db.week !== w) db = { week: w, boards: {}, daily: db.daily }; // a new week began: wipe (daily has its own day)
  return (db.boards[name] ||= {});
}

// ---------- Daily Challenge: one board per UTC day, first official attempt only ----------
export const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function dailyDb() {
  const d = dayKey();
  if (!db.daily || db.daily.day !== d) db.daily = { day: d, rows: {}, starts: {} };
  return db.daily;
}
// The player opened today's official Daily. Returns false if they already had their one shot.
export function dailyStart(player) {
  const dd = dailyDb();
  if (dd.starts[player.id] || dd.rows[player.id]) return false;
  dd.starts[player.id] = Date.now();
  save();
  return true;
}
export const dailyStartedAt = (id) => dailyDb().starts[id] || 0;
export function addDaily(player, score) {
  const dd = dailyDb();
  if (dd.rows[player.id]) return false; // first attempt only
  dd.rows[player.id] = { name: player.name, value: score, games: 1 };
  save();
  return true;
}

// Ranked results: add each player's Elo change for the week.
export function addElo(ladder, players, deltas) {
  const b = board(ladder === 'team' ? 'team' : 'ffa');
  for (const p of players) {
    if (!(p.id in deltas)) continue;
    const r = (b[p.id] ||= { name: p.name, value: 0, games: 0 });
    r.name = p.name;
    r.value += deltas[p.id];
    r.games += 1;
  }
  save();
}

// Singleplayer results: keep each player's best of the week.
export function addSolo(kind, player, score, extra = {}) {
  const b = board(BOARDS.includes(kind) && kind !== 'ffa' && kind !== 'team' ? kind : 'solo');
  const r = (b[player.id] ||= { name: player.name, value: 0, games: 0 });
  r.name = player.name;
  r.games += 1;
  if (score > r.value) { r.value = score; Object.assign(r, extra); }
  save();
  return r.value;
}

// Top rows plus where the asking player stands.
export function getBoard(name, meId) {
  const isDaily = name === 'daily';
  const b = isDaily ? dailyDb().rows : board(BOARDS.includes(name) ? name : 'ffa');
  const rows = Object.entries(b)
    .filter(([, r]) => r.games > 0)
    .sort((x, y) => y[1].value - x[1].value || y[1].games - x[1].games)
    .map(([id, r], i) => ({ rank: i + 1, id, name: r.name, value: Math.round(r.value), games: r.games, depth: r.depth }));
  return {
    board: name,
    ...(isDaily ? { day: dailyDb().day } : {}),
    week: db.week,
    resetsAt: isDaily ? Date.parse(`${dailyDb().day}T00:00:00Z`) + 86400000 : db.week + WEEK_MS,
    total: rows.length,
    rows: rows.slice(0, SHOW),
    me: rows.find((r) => r.id === meId) || null,
  };
}
