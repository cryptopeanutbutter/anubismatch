// Server-side Elo with two ladders: 'solo' (Ranked Free-for-all) and 'team' (Ranked 2v2).
// One record per player (Discord id, or guest id when testing outside Discord), saved to
// server/data/elo.json so it survives restarts. Only ranked queues ever change these.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eloChanges } from '../client/src/elo.js';

const FILE = process.env.TOG_ELO_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'elo.json');
const START = 1000;
// Anti-boosting: the same two players trade Elo at most PAIR_LIMIT times per PAIR_WINDOW_MS.
// Stops farming Elo off your own second account (or a friend who keeps losing on purpose).
const PAIR_LIMIT = 3;
const PAIR_WINDOW_MS = 24 * 60 * 60 * 1000;
const PAIRS = '__pairs'; // stored in the same file: { "idA|idB": [timestamps] }
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db, null, 1));
    fs.renameSync(`${FILE}.tmp`, FILE);
  }, 300);
}

// Old records only had { elo, games } = the solo ladder; 2v2 starts fresh.
const key = (ladder) => (ladder === 'team' ? ['elo2', 'games2'] : ['elo', 'games']);
export const getElo = (id, ladder = 'solo') => db[id]?.[key(ladder)[0]] ?? START;
export const getGames = (id, ladder = 'solo') => db[id]?.[key(ladder)[1]] ?? 0;

// players: [{ id, name, score, team? }] (real people only). Returns { id: delta }.
export function rateMatch(players, ladder = 'solo') {
  if (players.length < 2) return {};
  if (players[0].team && players.every((p) => p.team === players[0].team)) return {}; // no opponents
  const [eloK, gamesK] = key(ladder);
  const now = Date.now();
  const pairs = (db[PAIRS] ||= {});
  const pk = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const k of Object.keys(pairs)) { pairs[k] = pairs[k].filter((t) => now - t < PAIR_WINDOW_MS); if (!pairs[k].length) delete pairs[k]; }
  const tooOften = (a, b) => (pairs[pk(a, b)]?.length || 0) >= PAIR_LIMIT;
  const deltas = eloChanges(players.map((p) => ({ id: p.id, elo: getElo(p.id, ladder), score: p.score, team: p.team })), 40, tooOften);
  // count this match for every opposing pair that did trade Elo
  for (const a of players) for (const b of players) {
    if (a.id >= b.id || (a.team && a.team === b.team) || tooOften(a.id, b.id)) continue;
    (pairs[pk(a.id, b.id)] ||= []).push(now);
  }
  for (const p of players) {
    const rec = db[p.id] || {};
    rec[eloK] = Math.max(100, (rec[eloK] ?? START) + deltas[p.id]);
    rec[gamesK] = (rec[gamesK] ?? 0) + 1;
    rec.name = p.name;
    db[p.id] = rec;
  }
  save();
  return deltas;
}
