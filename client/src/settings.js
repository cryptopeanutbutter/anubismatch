// Settings + best score, kept in localStorage (wrapped: storage can be blocked inside iframes).
const KEY = 'tog.settings.v1';
const BEST = 'tog.best.v1';

const defaults = { sound: true, volume: 0.8, duration: 90, moves: 90, vibrate: true, contrast: false, motion: true, theme: 'dark', combos: true, scarab: true };

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}
function write(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

export const settings = { ...defaults, ...read(KEY, {}) };
export function saveSettings() { write(KEY, settings); applySettings(); }
export function applySettings() {
  document.body.classList.toggle('contrast', !!settings.contrast);
  document.body.classList.toggle('no-motion', !settings.motion);
  settings.theme = 'dark'; // single look now (light/pink removed)
  document.documentElement.dataset.theme = 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = { dark: '#000000', light: '#efe3c8', pink: '#ffd9e8' }[settings.theme] || '#000000';
}

export function getBest() { return read(BEST, 0); }
export function setBest(v) { write(BEST, v); }
