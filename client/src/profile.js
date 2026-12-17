// The player's local profile: name, avatar, Elo, daily challenge history.
import { DEFAULT_AVATAR, sanitize } from './avatar.js';

const KEY = 'tog.profile.v1';
function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
const saved = read();
export const profile = {
  name: typeof saved.name === 'string' ? saved.name.slice(0, 16) : '',
  avatar: sanitize(saved.avatar || DEFAULT_AVATAR),
  avatarAt: Number.isFinite(saved.avatarAt) ? saved.avatarAt : 0, // when the look was last changed (server sync)
  elo: Number.isFinite(saved.elo) ? saved.elo : 1000, // solo ladder (Ranked FFA)
  elo2: Number.isFinite(saved.elo2) ? saved.elo2 : 1000, // 2v2 ladder
  ranked: saved.ranked || 0,
  daily: saved.daily || {}, // { 'YYYY-MM-DD': score }
};
export function saveProfile() {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* ignore */ }
}
export const displayName = () => profile.name.trim() || 'You';

// Rank titles come from Elo (only ranked public lobbies move it).
export const TIERS = [
  { min: 1700, name: 'Pharaoh' },
  { min: 1500, name: 'Vizier' },
  { min: 1300, name: 'High Priest' },
  { min: 1100, name: 'Scribe' },
  { min: 0, name: 'Peasant' },
];
export const tierOf = (elo) => TIERS.find((t) => elo >= t.min).name;

export const todayKey = () => new Date().toISOString().slice(0, 10); // UTC day, same worldwide
export function dailyStreak() {
  let n = 0;
  const d = new Date();
  for (;;) {
    const k = d.toISOString().slice(0, 10);
    if (profile.daily[k] == null) { if (n === 0 && k === todayKey()) { d.setUTCDate(d.getUTCDate() - 1); continue; } break; }
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}
