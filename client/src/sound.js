// Sound effects: three short click samples for UI/tiles, synthesized chimes for scoring.
import { settings } from './settings.js';

let ctx = null;
function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', vol: v0 = 0.15, delay = 0, slide = 0 } = {}) {
  if (!settings.sound || settings.volume <= 0) return;
  const vol = v0 * settings.volume;
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// ---------- click samples (public/sfx, trimmed from the user's floraphonic pops) ----------
const SAMPLES = { pop: 'sfx/pop.mp3', place: 'sfx/place.mp3', click: 'sfx/click.mp3' };
const buffers = {};
let loading = false;
function loadSamples() {
  const a = ac();
  if (!a || loading) return;
  loading = true;
  for (const [name, path] of Object.entries(SAMPLES)) {
    fetch(`${import.meta.env.BASE_URL}${path}`)
      .then((r) => r.arrayBuffer())
      .then((b) => new Promise((res, rej) => a.decodeAudioData(b, res, rej)))
      .then((buf) => { buffers[name] = buf; })
      .catch(() => { /* fall back to synth */ });
  }
}
const lastPlayed = {};
// vol is relative (1 = full sample loudness); minGap stops machine-gun repeats.
function sample(name, { vol = 0.5, rate = 1, minGap = 40 } = {}) {
  if (!settings.sound || settings.volume <= 0) return true;
  if (!ctx || ctx.state !== 'running') return false; // audio not unlocked by a tap/click yet
  const a = ctx;
  const buf = buffers[name];
  if (!a || !buf) return false;
  const now = performance.now();
  if (now - (lastPlayed[name] || 0) < minGap) return true;
  lastPlayed[name] = now;
  const src = a.createBufferSource();
  const g = a.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.value = vol * settings.volume;
  src.connect(g).connect(a.destination);
  src.start();
  return true;
}

// Phrygian-dominant-ish scale for that desert flavour.
const SCALE = [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 554.37, 587.33, 622.25, 739.99];

export const sfx = {
  unlock: () => { ac(); loadSamples(); },
  // grab a stone: soft single pop, slight random pitch so repeats don't sound robotic
  pick: () => sample('pop', { vol: 0.35, rate: 0.95 + Math.random() * 0.1 }) || tone(520, 0.05, { type: 'triangle', vol: 0.06 }),
  // set a stone down
  drop: () => sample('place', { vol: 0.45, rate: 0.95 + Math.random() * 0.1 }) || tone(180, 0.08, { type: 'triangle', vol: 0.12, slide: 0.6 }),
  // can't place there: the drop sound, lower and quieter
  bad: () => sample('place', { vol: 0.25, rate: 0.7 }) || tone(140, 0.12, { type: 'square', vol: 0.05, slide: 0.8 }),
  // hovering a button (mouse only): barely-there tick
  hover: () => sample('pop', { vol: 0.12, rate: 1.25, minGap: 90 }),
  word: (len, gold) => {
    const n = Math.min(len, 9);
    for (let i = 0; i < n - 1; i++) tone(SCALE[i], 0.18, { type: 'triangle', vol: 0.1, delay: i * 0.045 });
    if (gold) tone(1174.7, 0.5, { type: 'sine', vol: 0.08, delay: n * 0.045 });
  },
  tick: () => tone(880, 0.04, { type: 'square', vol: 0.04 }),
  gong: () => {
    tone(98, 1.6, { type: 'sine', vol: 0.25, slide: 0.97 });
    tone(196.5, 1.2, { type: 'sine', vol: 0.08 });
    tone(293, 0.9, { type: 'triangle', vol: 0.04 });
  },
  combo: (m) => tone(440 * m, 0.12, { type: 'square', vol: 0.05, slide: 1.5 }),
  scarab: () => [0, 4, 7].forEach((s, i) => tone(SCALE[s] * 2, 0.25, { type: 'sine', vol: 0.07, delay: i * 0.07 })),
  click: () => sample('click', { vol: 0.4 }) || tone(660, 0.04, { type: 'triangle', vol: 0.07 }),
  fanfare: () => [0, 2, 4, 7, 9].forEach((s, i) => tone(SCALE[s], 0.35, { type: 'triangle', vol: 0.1, delay: i * 0.12 })),
};

export function buzz(ms) {
  if (settings.vibrate && navigator.vibrate) {
    try { navigator.vibrate(ms); } catch { /* not allowed in this frame */ }
  }
}
