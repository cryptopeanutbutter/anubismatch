// Player looks (avatar + guest name), kept on the server per player id so they survive
// Discord clearing the game's local storage, a new device, or reopening the activity.
// Saved to server/data/profiles.json. The newest change wins (client sends when it last edited).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = process.env.TOG_PROFILE_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'profiles.json');
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch { db = {}; }

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db));
    fs.renameSync(`${FILE}.tmp`, FILE);
  }, 500);
}

// Keep only small, plain avatar fields (strings), so nobody can store junk.
function cleanAvatar(a) {
  if (!a || typeof a !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(a).slice(0, 12)) {
    if (typeof v === 'string' && k.length <= 12 && v.length <= 24) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

export const getProfile = (id) => db[id] || null;

// Returns the profile to use: the stored one, unless the client's copy is newer.
export function syncProfile(id, avatar, at, name) {
  const cur = db[id];
  const a = cleanAvatar(avatar);
  const t = Number.isFinite(at) ? Math.min(at, Date.now()) : 0;
  if (a && (!cur || t > (cur.at || 0))) {
    db[id] = { avatar: a, at: t || Date.now(), ...(typeof name === 'string' && name ? { name: name.slice(0, 16) } : {}) };
    save();
  }
  return db[id] || null;
}

export function setProfile(id, avatar, name) {
  const a = cleanAvatar(avatar) || db[id]?.avatar;
  if (!a) return null;
  db[id] = { ...(db[id] || {}), avatar: a, at: Date.now(), ...(typeof name === 'string' ? { name: name.slice(0, 16) } : {}) };
  save();
  return db[id];
}
