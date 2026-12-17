// Hand-drawn inline SVG art (no external assets, so it works under Discord's CSP).
import spadeUrl from './assets/logo-spade.png?inline'; // inlined: never waits on a download

// The game logo: the user's spade-eye, rebuilt from its SVGator export without the watermark.
// Layers: white of the eye, pupil (clipped to the eye hole, looks left/right on a 3s loop), spade on top.
export const logo = (cls = '') => `
<div class="logo ${cls}" role="img" aria-label="Anubis Match">
  <div class="logo-sclera"></div>
  <div class="logo-pupil-clip"><div class="logo-pupil"></div></div>
  <div class="logo-spade" style="--m:url(${spadeUrl})"></div>
</div>`;

export const anubis = (cls = '') => `
<svg class="anubis ${cls}" viewBox="0 0 200 250" aria-hidden="true">
  <defs>
    <linearGradient id="gGold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#b9832c"/>
    </linearGradient>
    <linearGradient id="gHead" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2a2d3a"/><stop offset="1" stop-color="#07080d"/>
    </linearGradient>
  </defs>
  <!-- ears -->
  <path d="M58 8 L88 92 L44 100 Z" fill="url(#gHead)"/>
  <path d="M142 8 L156 100 L112 92 Z" fill="url(#gHead)"/>
  <path d="M60 30 L78 86 L54 90 Z" fill="url(#gGold)" opacity=".85"/>
  <path d="M140 30 L146 90 L122 86 Z" fill="url(#gGold)" opacity=".85"/>
  <!-- head + snout -->
  <path d="M42 98 Q100 74 158 98 L146 146 Q124 170 114 204 L86 204 Q76 170 54 146 Z" fill="url(#gHead)"/>
  <path d="M86 150 Q100 160 114 150 L112 200 L88 200 Z" fill="#000" opacity=".35"/>
  <!-- eyes with kohl -->
  <path d="M62 122 Q78 110 94 124 Q78 130 62 122 Z" fill="url(#gGold)"/>
  <path d="M138 122 Q122 110 106 124 Q122 130 138 122 Z" fill="url(#gGold)"/>
  <circle cx="81" cy="121" r="3.2" fill="#0a0a0a"/><circle cx="119" cy="121" r="3.2" fill="#0a0a0a"/>
  <path d="M60 123 L50 132" stroke="url(#gGold)" stroke-width="3" stroke-linecap="round"/>
  <path d="M140 123 L150 132" stroke="url(#gGold)" stroke-width="3" stroke-linecap="round"/>
  <ellipse cx="100" cy="201" rx="10" ry="5" fill="#000"/>
  <!-- broad collar -->
  <path d="M36 214 Q100 192 164 214 L172 236 Q100 214 28 236 Z" fill="url(#gGold)"/>
  <path d="M34 224 Q100 202 166 224" stroke="#1d3a8a" stroke-width="4" fill="none"/>
  <path d="M30 234 Q100 212 170 234" stroke="#2bb3a3" stroke-width="3" fill="none"/>
  <path d="M28 236 Q100 214 172 236 L176 248 Q100 228 24 248 Z" fill="#1d3a8a"/>
</svg>`;

export const scarab = (cls = '') => `
<svg class="scarab ${cls}" viewBox="0 0 40 40" aria-hidden="true">
  <ellipse cx="20" cy="24" rx="11" ry="12" fill="currentColor"/>
  <ellipse cx="20" cy="10" rx="6" ry="4.5" fill="currentColor"/>
  <path d="M20 13 L20 36" stroke="rgba(0,0,0,.35)" stroke-width="1.6"/>
  <path d="M9 20 L3 16 M9 26 L2 27 M10 32 L5 37 M31 20 L37 16 M31 26 L38 27 M30 32 L35 37" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  <path d="M15 7 L12 2 M25 7 L28 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
</svg>`;

export const ankh = (cls = '') => `
<svg class="ankh ${cls}" viewBox="0 0 40 60" aria-hidden="true">
  <ellipse cx="20" cy="14" rx="9" ry="12" fill="none" stroke="currentColor" stroke-width="5"/>
  <path d="M4 28 H36 M20 26 V58" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>
</svg>`;

export const eye = (cls = '') => `
<svg class="eye ${cls}" viewBox="0 0 60 36" aria-hidden="true">
  <path d="M4 14 Q30 -4 56 14 Q30 26 4 14 Z" fill="none" stroke="currentColor" stroke-width="3"/>
  <circle cx="30" cy="13" r="6" fill="currentColor"/>
  <path d="M4 12 Q30 0 58 8" stroke="currentColor" stroke-width="3" fill="none"/>
  <path d="M24 20 L20 34 M32 20 Q44 26 48 34" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;

// Nemes headdress crown for the winner.
export const nemes = (cls = '') => `
<svg class="nemes ${cls}" viewBox="0 0 64 48" aria-hidden="true">
  <path d="M10 46 L14 16 Q32 0 50 16 L54 46 L44 46 L42 24 Q32 18 22 24 L20 46 Z" fill="#e0b04a"/>
  <path d="M15 22 Q32 8 49 22 M14 30 L21 30 M43 30 L50 30 M13 38 L21 38 M43 38 L51 38" stroke="#1d3a8a" stroke-width="3" fill="none"/>
  <path d="M30 4 Q32 -1 34 4 L33 12 L31 12 Z" fill="#2bb3a3"/>
</svg>`;

export const scale = (cls = '') => `
<svg class="scales ${cls}" viewBox="0 0 220 120" aria-hidden="true">
  <path d="M110 18 V112 M80 112 H140" stroke="#e0b04a" stroke-width="6" stroke-linecap="round"/>
  <g class="beam">
    <path d="M30 26 H190" stroke="#e0b04a" stroke-width="5" stroke-linecap="round"/>
    <path d="M30 26 L14 66 M30 26 L46 66 M190 26 L174 66 M190 26 L206 66" stroke="#b9832c" stroke-width="2"/>
    <path d="M8 66 Q30 82 52 66 Z" fill="#e0b04a"/>
    <path d="M168 66 Q190 82 212 66 Z" fill="#e0b04a"/>
    <path d="M24 60 Q30 36 36 60 Z" fill="#c0412f"/>
    <path d="M190 34 Q200 46 190 64 Q184 46 190 34 Z" fill="#f4ecd8"/>
  </g>
  <circle cx="110" cy="18" r="7" fill="#ffe08a"/>
</svg>`;

// Menu desert scenery, drawn in code so it stays crisp at any size.
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const pt = (p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

// One pyramid seen from a three-quarter angle: lit left face, shaded right face, stone courses
// that follow the perspective. Base corners nearly level (seen from the ground), apex over the base centre.
function pyramid(apex, left, front, right, id, dim = 1) {
  const courses = [];
  for (let t = 0.12; t < 0.97; t += 0.075) {
    courses.push(`<line x1="${lerp(apex, left, t).map((v) => v.toFixed(1)).join('" y1="')}" x2="${lerp(apex, front, t).map((v) => v.toFixed(1)).join('" y2="')}" stroke="rgba(70,46,18,${0.32 * dim})"/>`);
    courses.push(`<line x1="${lerp(apex, front, t).map((v) => v.toFixed(1)).join('" y1="')}" x2="${lerp(apex, right, t).map((v) => v.toFixed(1)).join('" y2="')}" stroke="rgba(20,12,4,${0.35 * dim})"/>`);
  }
  // a few block joints on the lit face, staggered course to course
  const joints = [];
  let k = 0;
  for (let t = 0.2; t < 0.95; t += 0.075, k++) {
    for (let u = (k % 2 ? 0.18 : 0.3); u < 0.95; u += 0.24) {
      const a = lerp(lerp(apex, left, t), lerp(apex, front, t), u);
      const b = lerp(lerp(apex, left, t + 0.075), lerp(apex, front, t + 0.075), u);
      joints.push(`<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="rgba(70,46,18,${0.18 * dim})"/>`);
    }
  }
  return `
  <polygon points="${[apex, left, front].map(pt).join(' ')}" fill="url(#lit-${id})"/>
  <polygon points="${[apex, front, right].map(pt).join(' ')}" fill="url(#shade-${id})"/>
  <g stroke-width=".8">${courses.join('')}${joints.join('')}</g>
  <line x1="${apex[0]}" y1="${apex[1]}" x2="${front[0]}" y2="${front[1]}" stroke="rgba(255,230,180,${0.35 * dim})" stroke-width="1"/>
`;
}
const pyrDefs = (id, lit, shade) => `
  <linearGradient id="lit-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lit[0]}"/><stop offset="1" stop-color="${lit[1]}"/></linearGradient>
  <linearGradient id="shade-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade[0]}"/><stop offset="1" stop-color="${shade[1]}"/></linearGradient>
  <linearGradient id="drift-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a88a5e" stop-opacity="0"/><stop offset=".45" stop-color="#a88a5e" stop-opacity=".95"/><stop offset="1" stop-color="#a88a5e"/></linearGradient>
  <filter id="soft-${id}" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>`;

export const pyramids = () => `
<svg class="scene pyramids" viewBox="0 0 260 120" aria-hidden="true">
  <defs>${pyrDefs('a', ['#cdb084', '#a3825a'], ['#5b452b', '#3e2f1d'])}${pyrDefs('b', ['#b99d74', '#8f7250'], ['#4d3b25', '#33271a'])}</defs>
  <g opacity=".85">${pyramid([212, 56], [168, 97], [224, 101], [256, 95], 'b', 0.8)}</g>
  ${pyramid([102, 24], [4, 112], [122, 118], [200, 108], 'a')}
</svg>`;

// A date palm: a tapering, slightly curved trunk with crosshatched leaf-base scars, a crown of
// feathery fronds (each frond is many thin tapered leaflets that droop toward the tip) and date clusters.
const qb = (a, c, b, t) => [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
const qd = (a, c, b, t) => [2 * (1 - t) * (c[0] - a[0]) + 2 * t * (b[0] - c[0]), 2 * (1 - t) * (c[1] - a[1]) + 2 * t * (b[1] - c[1])];
function palm(base, top, lean, s, cols) {
  const ctrl = [base[0] + lean, (base[1] + top[1]) / 2 + 4];
  // trunk as a filled, tapering shape
  const L = [], R = [], scars = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const p = qb(base, ctrl, top, t); const d = qd(base, ctrl, top, t);
    const m = Math.hypot(d[0], d[1]) || 1; const n = [-d[1] / m, d[0] / m];
    const w = (4.6 - 2.2 * t) * s;
    L.push([p[0] + n[0] * w, p[1] + n[1] * w]); R.unshift([p[0] - n[0] * w, p[1] - n[1] * w]);
    if (i > 0 && i < 16) {
      const a = [p[0] + n[0] * w * 0.9, p[1] + n[1] * w * 0.9], b = [p[0] - n[0] * w * 0.9, p[1] - n[1] * w * 0.9];
      const mid = [p[0] + (d[0] / m) * 2.2 * s, p[1] + (d[1] / m) * 2.2 * s];
      scars.push(`M${pt(a)} L${pt(mid)} L${pt(b)}`);
    }
  }
  const trunk = `<path d="M${[...L, ...R].map(pt).join(' L')}Z" fill="url(#trunk)"/>
    <path d="${scars.join(' ')}" stroke="rgba(25,14,4,.55)" stroke-width="${0.7 * s}" fill="none"/>`;
  // fronds: back ones darker and drawn first, front ones lighter on top
  const frond = (deg, len, col) => {
    const ang = (deg * Math.PI) / 180;
    const tip = [top[0] + Math.cos(ang) * len, top[1] + Math.sin(ang) * len * 0.5 + len * 0.5];
    const mid = [top[0] + Math.cos(ang) * len * 0.55, top[1] + Math.sin(ang) * len * 0.5 - len * 0.12];
    const leaves = [];
    for (let t = 0.08; t < 0.97; t += 0.045) {
      const p = qb(top, mid, tip, t); const d = qd(top, mid, tip, t);
      const m = Math.hypot(d[0], d[1]) || 1; const u = [d[0] / m, d[1] / m]; const n = [-u[1], u[0]];
      const ll = (0.35 + Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.65) * 10 * s; // longest mid-frond
      for (const side of [1, -1]) {
        const e = [p[0] + n[0] * ll * side * 0.8 + u[0] * ll * 0.55, p[1] + n[1] * ll * side * 0.8 + u[1] * ll * 0.55 + ll * 0.45];
        const p2 = [p[0] + u[0] * 1.6 * s, p[1] + u[1] * 1.6 * s];
        leaves.push(`M${pt(p)} L${pt(e)} L${pt(p2)}Z`);
      }
    }
    return `<path d="${leaves.join(' ')}" fill="${col}"/><path d="M${pt(top)} Q${pt(mid)} ${pt(tip)}" stroke="${col}" stroke-width="${1.3 * s}" fill="none" stroke-linecap="round"/>`;
  };
  const back = [-150, -118, -62, -30].map((d, i) => frond(d, (26 + (i % 2) * 5) * s, cols[0])).join('');
  const front = [-178, -150, -92, -8, 22].map((d, i) => frond(d, (30 + (i % 3) * 4) * s, i % 2 ? cols[1] : cols[2])).join('');
  const dates = `<g fill="#6a3416">${[[-3, 4], [0, 5.5], [3, 4.2], [-1.5, 7], [1.8, 7.4]].map(([x, y]) => `<circle cx="${(top[0] + x * s).toFixed(1)}" cy="${(top[1] + y * s).toFixed(1)}" r="${(1.5 * s).toFixed(1)}"/>`).join('')}</g>`;
  return `<g>${back}${trunk}${dates}${front}</g>`;
}
// low desert shrubs: overlapping leafy blobs, darker underneath
const shrub = (x, y, r) => `<g>
  <ellipse cx="${x}" cy="${y}" rx="${r * 1.5}" ry="${r * 0.6}" fill="#22301a"/>
  <circle cx="${x - r * 0.7}" cy="${y - r * 0.35}" r="${r * 0.7}" fill="#2f4421"/>
  <circle cx="${x + r * 0.6}" cy="${y - r * 0.3}" r="${r * 0.75}" fill="#344b24"/>
  <circle cx="${x}" cy="${y - r * 0.7}" r="${r * 0.75}" fill="#3d5629"/>
  <circle cx="${x + r * 0.2}" cy="${y - r * 0.95}" r="${r * 0.35}" fill="#4a6531" opacity=".8"/></g>`;
const reeds = (x, y, n, h) => Array.from({ length: n }, (_, i) => {
  const bx = x + i * 2.2; const tx = bx + (i % 2 ? 2.5 : -2) + (i - n / 2) * 0.9;
  const th = h * (0.65 + ((i * 37) % 10) / 25);
  return `<path d="M${bx.toFixed(1)} ${y} Q${(bx + (tx - bx) * 0.2).toFixed(1)} ${(y - th * 0.6).toFixed(1)} ${tx.toFixed(1)} ${(y - th).toFixed(1)}" stroke="${i % 3 ? '#3c5220' : '#55702e'}" stroke-width="1" fill="none" stroke-linecap="round"/>`;
}).join('');

export const oasis = () => {
  const cols = ['#24361a', '#3a5623', '#4b6a2c'];
  const palms = palm([70, 112], [56, 26], -16, 1.1, cols) + palm([132, 110], [146, 44], 16, 0.85, cols) + palm([104, 114], [100, 70], -4, 0.55, cols);
  return `
<svg class="scene oasis" viewBox="0 0 220 140" aria-hidden="true">
  <defs>
    <linearGradient id="trunk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a2914"/><stop offset=".4" stop-color="#806240"/><stop offset=".7" stop-color="#6a4e2e"/><stop offset="1" stop-color="#2e2010"/></linearGradient>
    <linearGradient id="pool" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f2a33"/><stop offset=".55" stop-color="#1c4a50"/><stop offset="1" stop-color="#2b6461"/></linearGradient>
    <radialGradient id="wet" cx=".5" cy=".5" r=".5"><stop offset=".72" stop-color="#4a3820" stop-opacity=".85"/><stop offset="1" stop-color="#4a3820" stop-opacity="0"/></radialGradient>
    <clipPath id="poolclip"><path d="M30 120 C40 109 80 107 112 108 C150 109 186 111 192 119 C186 128 150 131 110 131 C70 131 36 129 30 120Z"/></clipPath>
    <filter id="blur1"><feGaussianBlur stdDeviation="1"/></filter>
  </defs>
  <ellipse cx="111" cy="120" rx="96" ry="19" fill="url(#wet)"/>
  <path d="M30 120 C40 109 80 107 112 108 C150 109 186 111 192 119 C186 128 150 131 110 131 C70 131 36 129 30 120Z" fill="url(#pool)"/>
  <g clip-path="url(#poolclip)">
    <g opacity=".3" filter="url(#blur1)"><g transform="translate(0 222) scale(1 -1)">${palms}</g></g>
    <path d="M44 117 Q80 114 116 116 M70 123 Q110 120 160 123 M120 127 Q150 125 176 127" stroke="rgba(200,230,225,.28)" stroke-width=".9" fill="none"/>
  </g>
  <path d="M30 120 C40 109 80 107 112 108 C150 109 186 111 192 119" stroke="rgba(30,20,8,.45)" stroke-width="1.2" fill="none"/>
  ${shrub(28, 116, 7)}${shrub(196, 115, 6)}
  ${palms}
  ${reeds(40, 118, 6, 12)}${reeds(170, 117, 5, 11)}${reeds(88, 112, 4, 8)}
  ${shrub(150, 112, 4.5)}
</svg>`;
};

// ---------- Menu dunes ----------
// Five rows of dunes from the horizon (far, dark, hazy) to the foreground (big, lit, rippled).
// Each dune has a long gentle windward slope up to a sharp crest and a short steep slip face in
// shadow, like real barchan/transverse dunes. Seeded, so the landscape is the same every visit.
function duneRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Rows: y and amp are fractions of the sand area's height; span is the typical dune width in px.
const DUNE_ROWS = [
  { y: 0.05, amp: 0.035, span: 160, c: ['#5a472f', '#3f3120'], rip: 0, ridge: 0.2 },
  { y: 0.15, amp: 0.06, span: 240, c: ['#745d3d', '#56432b'], rip: 0, ridge: 0.26 },
  { y: 0.3, amp: 0.09, span: 360, c: ['#927452', '#6a5437'], rip: 0.06, ridge: 0.32 },
  { y: 0.5, amp: 0.12, span: 520, c: ['#ab8a5d', '#806645'], rip: 0.08, ridge: 0.38 },
  { y: 0.74, amp: 0.15, span: 760, c: ['#c2a170', '#977b53'], rip: 0.1, ridge: 0.45 },
];
// W x H: the real pixel size of the sand area, so dunes keep natural proportions on any screen.
export function dunes(W = 1000, H = 600) {
  const r = duneRng(11);
  const f = (v) => v.toFixed(1);
  let defs = '', body = '';
  DUNE_ROWS.forEach((row, i) => {
    const y0 = row.y * H, amp = Math.max(10, row.amp * H);
    const span = Math.max(row.span * Math.min(1.4, Math.max(0.6, W / 1000)), 90);
    const troughY = () => y0 + amp * (0.08 + r() * 0.12);
    let x = -span * (0.3 + r() * 0.5);
    let ty = troughY();
    let d = `M${f(x)} ${f(ty)}`;
    const faces = [], ridges = [];
    while (x < W + span * 0.2) {
      const w = span * (0.75 + r() * 0.5);
      const px = x + w * (0.58 + r() * 0.12), py = y0 - amp * (0.55 + r() * 0.45);
      const nx = x + w, ny = troughY();
      d += ` C${f(x + (px - x) * 0.5)} ${f(ty)} ${f(px - (px - x) * 0.2)} ${f(py + (ty - py) * 0.05)} ${f(px)} ${f(py)}`;
      const down = `C${f(px + (nx - px) * 0.15)} ${f(py + (ny - py) * 0.45)} ${f(nx - (nx - px) * 0.3)} ${f(ny)} ${f(nx)} ${f(ny)}`;
      d += ` ${down}`;
      // the crest line runs from the peak down toward the viewer; right of it is the slip face in shadow
      const foot = [px + w * (0.1 + r() * 0.12), py + amp * (1.15 + r() * 0.35)];
      const rc = [px + (foot[0] - px) * 0.15, py + (foot[1] - py) * 0.55];
      const ridge = `M${f(px)} ${f(py)} Q${f(rc[0])} ${f(rc[1])} ${f(foot[0])} ${f(foot[1])}`;
      faces.push(`M${f(px)} ${f(py)} ${down} Q${f(nx + w * 0.05)} ${f(foot[1])} ${f(foot[0])} ${f(foot[1])} Q${f(rc[0])} ${f(rc[1])} ${f(px)} ${f(py)}Z`);
      ridges.push(ridge);
      x = nx; ty = ny;
    }
    d += ` L${f(W + span)} ${H} L${f(-span)} ${H}Z`;
    defs += `<linearGradient id="dn${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(y0 - amp)}" x2="0" y2="${f(Math.min(H, y0 + amp * 3))}"><stop offset="0" stop-color="${row.c[0]}"/><stop offset="1" stop-color="${row.c[1]}"/></linearGradient>
      <clipPath id="dc${i}"><path d="${d}"/></clipPath>`;
    // ripples: copies of this row's own outline, shifted down, so they follow the dune's shape
    let rip = '';
    if (row.rip) {
      const gap = 4 + i * 1.6;
      const uses = [];
      for (let k = 1; y0 + k * gap < H; k++) {
        const o = (row.rip * (0.6 + 0.4 * Math.sin(k * 1.7))).toFixed(3);
        uses.push(`<use href="#do${i}" transform="translate(${f(Math.sin(k * 0.9) * 14)} ${f(k * gap * (1 + k * 0.012))})" stroke="rgba(48,30,12,${o})"/>`);
      }
      rip = `<g clip-path="url(#dc${i})" fill="none" stroke-width=".8">${uses.join('')}</g>`;
      defs += `<path id="do${i}" d="${d.split(' L')[0]}"/>`;
    }
    body += `
      <path d="${d}" fill="url(#dn${i})"/>
      ${rip}
      <g clip-path="url(#dc${i})">
        <path d="${faces.join(' ')}" fill="url(#dsh${i})"/>
        <path d="${ridges.join(' ')}" stroke="rgba(255,226,166,${row.ridge})" stroke-width="${1 + i * 0.25}" fill="none"/>
      </g>
      <path d="${d.split(' L')[0]}" stroke="rgba(255,226,166,${row.ridge * 0.6})" stroke-width="1" fill="none"/>`;
    defs += `<linearGradient id="dsh${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(y0 - amp)}" x2="0" y2="${f(y0 + amp * 1.5)}"><stop offset="0" stop-color="#1a0f05" stop-opacity=".48"/><stop offset=".55" stop-color="#1a0f05" stop-opacity=".22"/><stop offset="1" stop-color="#1a0f05" stop-opacity="0"/></linearGradient>`;
  });
  return `<svg class="dunes" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
}
