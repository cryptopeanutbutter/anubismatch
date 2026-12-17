// Player avatars: body shape + colour + eyes + mouth + head/face/neck accessories, all inline SVG.
// viewBox is 0 0 120 130; the body sits roughly in x 20..100, y 28..108.

const INK = '#1d1a33';
const WHITE = '#f4ead2';

// ---------- body shapes ----------
// top: where hats sit; eyeY/dx: eye row and half-spacing; mouthY: mouth row; neck: bottom of body
export const SHAPES = {
  round: { name: 'Round', top: 24, eyeY: 62, dx: 16, mouthY: 83, neck: 106, d: 'M60 24a41 41 0 1 1 0 82a41 41 0 1 1 0-82z' },
};

export const COLORS = [
  '#e8c27a', '#f2b632', '#f08a3c', '#d0473a', '#ef7aa8', '#9b7be0',
  '#3c64c8', '#2bb3a3', '#7fd8a4', '#8aa04a', '#3a3a48', '#f1e9d6',
];

// ---------- eyes: (x, y, side) side = -1 left eye, 1 right eye ----------
const scl = (x, y, r = 11) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${WHITE}"/>`;
export const EYES = {
  dot:     (x, y) => scl(x, y) + `<ellipse cx="${x}" cy="${y + 0.5}" rx="7.2" ry="7.8" fill="${INK}"/>`,
  sparkle: (x, y) => scl(x, y) + `<circle cx="${x}" cy="${y + 1}" r="6" fill="${INK}"/><circle cx="${x + 2.5}" cy="${y - 2}" r="2.2" fill="#fff"/><circle cx="${x - 2.5}" cy="${y + 3}" r="1" fill="#fff"/>`,
  sleepy:  (x, y, s, c) => scl(x, y) + `<circle cx="${x}" cy="${y + 2}" r="5.5" fill="${INK}"/><path d="M${x - 10} ${y}a10 10 0 0 1 20 0z" fill="${c}"/><path d="M${x - 10} ${y}h20" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
  angry:   (x, y, s) => scl(x, y) + `<circle cx="${x}" cy="${y + 1}" r="5" fill="${INK}"/><path d="M${x + 11 * s} ${y - 13}L${x - 9 * s} ${y - 7}" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`,
  sad:     (x, y, s) => scl(x, y) + `<circle cx="${x}" cy="${y + 2}" r="5" fill="${INK}"/><path d="M${x - 10 * s} ${y - 14}L${x + 9 * s} ${y - 9}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  dizzy:   (x, y) => scl(x, y) + `<path d="M${x} ${y}m-1 0a1.5 1.5 0 1 1 3 0a3.5 3.5 0 1 1 -7 0a5.5 5.5 0 1 1 11 0" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  tiny:    (x, y) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${INK}"/>`,
  star:    (x, y) => scl(x, y) + `<path d="${star(x, y, 6.5, 2.8)}" fill="${INK}"/>`,
  happy:   (x, y) => `<path d="M${x - 7} ${y + 3}q7 -10 14 0" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`,
  lashes:  (x, y, s) => scl(x, y) + `<circle cx="${x}" cy="${y + 1}" r="5.5" fill="${INK}"/><path d="M${x - 6} ${y - 7}l-3 -5M${x} ${y - 9}v-5M${x + 6} ${y - 7}l3 -5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  tall:    (x, y) => `<ellipse cx="${x}" cy="${y}" rx="10" ry="7" fill="${WHITE}"/><ellipse cx="${x}" cy="${y}" rx="2.6" ry="6" fill="${INK}"/>`,
  hearts:  (x, y) => `<path d="M${x} ${y + 7}l-7 -7a4 4 0 0 1 7 -5a4 4 0 0 1 7 5z" fill="#e8455f"/>`,
  xx:      (x, y) => `<path d="M${x - 6} ${y - 6}l12 12M${x + 6} ${y - 6}l-12 12" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>`,
  shifty:  (x, y, s) => scl(x, y) + `<circle cx="${x + 4}" cy="${y + 2}" r="4.5" fill="${INK}"/><path d="M${x - 10} ${y - 3}h20" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`,
  stare:   (x, y) => scl(x, y, 11) + `<circle cx="${x}" cy="${y}" r="2.4" fill="${INK}"/>`,
  kohl:    (x, y, s) => `<path d="M${x - 10} ${y}q10 -10 20 0q-10 8 -20 0z" fill="${WHITE}"/><circle cx="${x}" cy="${y - 1}" r="4" fill="${INK}"/><path d="M${x - 10} ${y}q10 -10 20 0M${x + 10 * s} ${y}l${6 * s} 3" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
};
function star(cx, cy, R, r) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
}

// ---------- mouths: (x, y) ----------
const ln = (d, w = 3) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const MOUTHS = {
  smile:   (x, y) => ln(`M${x - 8} ${y - 2}q8 8 16 0`),
  grin:    (x, y) => `<rect x="${x - 10}" y="${y - 6}" width="20" height="11" rx="5.5" fill="${WHITE}" stroke="${INK}" stroke-width="2.4"/>` + ln(`M${x - 3.5} ${y - 6}v11M${x + 3.5} ${y - 6}v11`, 1.8),
  cat:     (x, y) => ln(`M${x - 9} ${y - 3}q4.5 7 9 0q4.5 7 9 0`, 2.8),
  frown:   (x, y) => ln(`M${x - 8} ${y + 3}q8 -8 16 0`),
  ooh:     (x, y) => `<ellipse cx="${x}" cy="${y}" rx="5" ry="6" fill="${INK}"/>`,
  wavy:    (x, y) => ln(`M${x - 11} ${y}q2.75 -4 5.5 0t5.5 0t5.5 0t5.5 0`, 2.6),
  dot:     (x, y) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${INK}"/>`,
  tongue:  (x, y) => `<path d="M${x - 3} ${y + 1}h8v5a4 4 0 0 1 -8 0z" fill="#ef6f8a" stroke="${INK}" stroke-width="2"/>` + ln(`M${x - 9} ${y - 2}q9 7 18 0`),
  chomp:   (x, y) => `<rect x="${x - 13}" y="${y - 7}" width="26" height="14" rx="5" fill="${WHITE}" stroke="${INK}" stroke-width="2.6"/>` + ln(`M${x - 13} ${y}h26M${x - 6.5} ${y - 7}v14M${x} ${y - 7}v14M${x + 6.5} ${y - 7}v14`, 1.8),
  smirk:   (x, y) => ln(`M${x - 8} ${y + 1}q10 2 15 -6`),
  kiss:    (x, y) => ln(`M${x - 3} ${y - 6}q7 3 0 6q7 3 0 6`, 2.6),
  flat:    (x, y) => ln(`M${x - 9} ${y}h18`) + ln(`M${x} ${y + 4}h3`, 2),
  laugh:   (x, y) => `<path d="M${x - 11} ${y - 4}h22a11 11 0 0 1 -22 0z" fill="${INK}"/><path d="M${x - 5} ${y + 4}a5 3 0 0 1 10 0a6 3 0 0 1 -10 0z" fill="#ef6f8a"/>`,
  fangs:   (x, y) => ln(`M${x - 10} ${y - 2}q10 7 20 0`) + `<path d="M${x - 6} ${y + 0.5}l2 5l2 -4zM${x + 6} ${y + 0.5}l-2 5l-2 -4z" fill="${WHITE}" stroke="${INK}" stroke-width="1.2"/>`,
  shock:   (x, y) => `<ellipse cx="${x}" cy="${y + 1}" rx="3.5" ry="7" fill="${INK}"/>`,
  buck:    (x, y) => `<rect x="${x - 4.5}" y="${y}" width="4.2" height="6" fill="${WHITE}" stroke="${INK}" stroke-width="1.4"/><rect x="${x + 0.3}" y="${y}" width="4.2" height="6" fill="${WHITE}" stroke="${INK}" stroke-width="1.4"/>` + ln(`M${x - 10} ${y - 1}q10 4 20 0`),
};

// ---------- accessories ----------
// Each returns { back, front } svg strings. s = shape info, c = body colour.
export const HEAD = {
  none: { name: 'None' },
  tophat: { name: 'Top hat', front: (s) => `<rect x="44" y="${s.top - 28}" width="32" height="28" rx="2" fill="#222"/><rect x="44" y="${s.top - 9}" width="32" height="5" fill="#c0412f"/><rect x="34" y="${s.top - 3}" width="52" height="6" rx="3" fill="#222"/>` },
  wizard: { name: 'Wizard hat', front: (s) => `<path d="M60 ${s.top - 40}q-4 0 -6 6l-20 ${36}h52l-20 -36q-2 -6 -6 -6z" fill="#3c3a9a"/><path d="${star(52, s.top - 12, 4, 1.8)} ${star(66, s.top - 22, 3, 1.3)}" fill="#ffd66b"/><rect x="28" y="${s.top - 2}" width="64" height="7" rx="3.5" fill="#2c2a7a"/>` },
  catears: { name: 'Cat ears', back: (s, c) => `<path d="M30 ${s.top + 18}l4 -26l20 16z M90 ${s.top + 18}l-4 -26l-20 16z" fill="${c}" stroke="rgba(0,0,0,.25)" stroke-width="3" stroke-linejoin="round"/><path d="M35 ${s.top + 10}l2 -12l9 8z M85 ${s.top + 10}l-2 -12l-9 8z" fill="#ef9ab4"/>` },
  nemes: { name: 'Pharaoh', back: (s) => `<path d="M60 ${s.top - 8}c-30 0 -40 18 -42 40l-6 50h22l4 -40h44l4 40h22l-6 -50c-2 -22 -12 -40 -42 -40z" fill="#e0b04a"/><path d="M16 ${s.top + 46}h20M14 ${s.top + 60}h20M86 ${s.top + 46}h20M86 ${s.top + 60}h20M13 ${s.top + 74}h20M87 ${s.top + 74}h20" stroke="#1d3a8a" stroke-width="5"/>`, front: (s) => `<path d="M30 ${s.top + 12}q30 -16 60 0" stroke="#1d3a8a" stroke-width="7" fill="none"/><path d="M30 ${s.top + 12}q30 -16 60 0" stroke="#e0b04a" stroke-width="3" fill="none"/><path d="M57 ${s.top - 2}q3 -8 6 0l-1 8h-4z" fill="#2bb3a3"/>` },
  crown: { name: 'Crown', front: (s) => `<path d="M38 ${s.top + 4}l-2 -20l12 10l12 -16l12 16l12 -10l-2 20z" fill="#f2c33a" stroke="#9a6a22" stroke-width="2" stroke-linejoin="round"/><circle cx="60" cy="${s.top - 4}" r="3" fill="#d0473a"/><circle cx="46" cy="${s.top - 1}" r="2" fill="#2bb3a3"/><circle cx="74" cy="${s.top - 1}" r="2" fill="#2bb3a3"/>` },
  jackal: { name: 'Jackal ears', back: (s) => `<path d="M34 ${s.top + 16}l2 -40l20 34z M86 ${s.top + 16}l-2 -40l-20 34z" fill="#15161d"/><path d="M38 ${s.top + 8}l1.5 -24l10 20z M82 ${s.top + 8}l-1.5 -24l-10 20z" fill="#e0b04a"/>` },
  halo: { name: 'Halo', front: (s) => `<ellipse cx="60" cy="${s.top - 10}" rx="20" ry="5" fill="none" stroke="#ffe08a" stroke-width="4"/>` },
  party: { name: 'Party hat', front: (s) => `<path d="M60 ${s.top - 30}l-14 32h28z" fill="#ef7aa8"/><path d="M53 ${s.top - 14}l10 4M50 ${s.top - 6}l16 5" stroke="#fff" stroke-width="3"/><circle cx="60" cy="${s.top - 31}" r="4" fill="#ffd66b"/>` },
  flower: { name: 'Lotus', front: (s) => `<g transform="translate(80 ${s.top + 4})"><path d="M0 0c-6 -6 -6 -14 0 -18c6 4 6 12 0 18zM0 0c-9 -2 -14 -8 -12 -14c7 0 11 7 12 14zM0 0c9 -2 14 -8 12 -14c-7 0 -11 7 -12 14z" fill="#f4a3c4" stroke="#c4527f" stroke-width="1.4"/></g>` },
};
export const FACE = {
  none: { name: 'None' },
  glasses: { name: 'Glasses', hidesEyes: true, front: (s) => `<g stroke="${INK}" stroke-width="2.6"><circle cx="${60 - s.dx}" cy="${s.eyeY}" r="11" fill="#cfe6f2"/><circle cx="${60 + s.dx}" cy="${s.eyeY}" r="11" fill="#cfe6f2"/><path d="M${60 - s.dx + 11} ${s.eyeY}h${2 * s.dx - 22}M${60 - s.dx - 11} ${s.eyeY - 2}l-7 -3M${60 + s.dx + 11} ${s.eyeY - 2}l7 -3" fill="none"/></g><path d="M${60 - s.dx - 6} ${s.eyeY - 2}l5 -5M${60 + s.dx - 6} ${s.eyeY - 2}l5 -5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>` },
  shades: { name: 'Shades', hidesEyes: true, front: (s) => `<path d="M${60 - s.dx - 13} ${s.eyeY - 7}h${2 * s.dx + 26}v4q-2 10 -12 10q-9 0 -10 -9h-4q-1 9 -10 9q-10 0 -12 -10z" fill="#111"/><path d="M${60 - s.dx - 8} ${s.eyeY - 4}l5 0" stroke="#fff" stroke-width="2" opacity=".6"/>` },
  nose: { name: 'Big nose', front: (s) => `<ellipse cx="60" cy="${(s.eyeY + s.mouthY) / 2 + 1}" rx="13" ry="11" fill="#f08a8a" stroke="rgba(0,0,0,.3)" stroke-width="2"/><ellipse cx="55" cy="${(s.eyeY + s.mouthY) / 2 - 3}" rx="4" ry="2.6" fill="#fff" opacity=".5"/>` },
  lips: { name: 'Big lips', hidesMouth: true, front: (s) => `<path d="M46 ${s.mouthY}q7 -9 14 -4q7 -5 14 4q-7 11 -14 9q-7 2 -14 -9z" fill="#e2405f" stroke="#8c1f36" stroke-width="2"/><path d="M47 ${s.mouthY}h26" stroke="#8c1f36" stroke-width="1.8"/>` },
  cyclops: { name: 'Cyclops eye', hidesEyes: true, front: (s) => `<circle cx="60" cy="${s.eyeY}" r="15" fill="${WHITE}" stroke="rgba(0,0,0,.25)" stroke-width="2"/><circle cx="60" cy="${s.eyeY + 1}" r="8" fill="#2bb3a3"/><circle cx="60" cy="${s.eyeY + 1}" r="4.5" fill="${INK}"/><circle cx="63" cy="${s.eyeY - 3}" r="2.4" fill="#fff"/>` },
  monocle: { name: 'Monocle', front: (s) => `<circle cx="${60 + s.dx}" cy="${s.eyeY}" r="11" fill="rgba(255,255,255,.15)" stroke="#e0b04a" stroke-width="2.6"/><path d="M${60 + s.dx + 9} ${s.eyeY + 6}q6 18 -2 30" stroke="#e0b04a" stroke-width="1.6" fill="none"/>` },
  stache: { name: 'Mustache', front: (s) => `<path d="M60 ${s.mouthY - 6}q-8 -6 -16 0q-6 5 -11 0q4 9 13 7q8 -1 14 -5q6 4 14 5q9 2 13 -7q-5 5 -11 0q-8 -6 -16 0z" fill="#3a2510"/>` },
  blush: { name: 'Blush', front: (s) => `<ellipse cx="${60 - s.dx - 6}" cy="${s.eyeY + 12}" rx="6" ry="3.5" fill="#ff7aa0" opacity=".55"/><ellipse cx="${60 + s.dx + 6}" cy="${s.eyeY + 12}" rx="6" ry="3.5" fill="#ff7aa0" opacity=".55"/>` },
  patch: { name: 'Eyepatch', front: (s) => `<path d="M30 ${s.eyeY - 16}L90 ${s.eyeY - 2}" stroke="#111" stroke-width="2.4"/><ellipse cx="${60 - s.dx}" cy="${s.eyeY}" rx="11" ry="10" fill="#111"/>` },
};
export const NECK = {
  none: { name: 'None' },
  snake: { name: 'Snake', front: (s) => `
    <path d="M24 ${s.neck - 8}q36 22 72 0" stroke="#2f8a3a" stroke-width="11" fill="none" stroke-linecap="round"/>
    <path d="M24 ${s.neck - 8}q36 22 72 0" stroke="#7fd36a" stroke-width="11" fill="none" stroke-linecap="round" stroke-dasharray="3 9"/>
    <ellipse cx="100" cy="${s.neck - 13}" rx="9" ry="7" fill="#2f8a3a"/>
    <circle cx="102" cy="${s.neck - 16}" r="2.4" fill="#ffe08a"/><circle cx="102.5" cy="${s.neck - 16}" r="1" fill="${INK}"/>
    <path d="M108 ${s.neck - 12}h7l3 -3M115 ${s.neck - 12}l3 3" stroke="#e2405f" stroke-width="2" fill="none" stroke-linecap="round"/>` },
  neckbeard: { name: 'Neck beard', front: (s) => `<path d="M30 ${s.mouthY - 4}q-2 16 10 24q10 6 20 6q10 0 20 -6q12 -8 10 -24q-4 10 -12 12q4 -6 0 -10q-8 10 -18 10q-10 0 -18 -10q-4 4 0 10q-8 -2 -12 -12z" fill="#5a3a1c"/><path d="M38 ${s.mouthY + 10}l-2 4M46 ${s.mouthY + 14}l-1 5M56 ${s.mouthY + 16}v5M64 ${s.mouthY + 16}v5M74 ${s.mouthY + 14}l1 5M82 ${s.mouthY + 10}l2 4" stroke="#5a3a1c" stroke-width="2.2" stroke-linecap="round"/><path d="M42 ${s.mouthY + 8}l1 2M52 ${s.mouthY + 12}l1 2M68 ${s.mouthY + 12}l-1 2M78 ${s.mouthY + 8}l-1 2" stroke="#7a5430" stroke-width="1.6" stroke-linecap="round"/>` },
  tie: { name: 'Tie', front: (s) => `<path d="M55 ${s.neck - 10}h10l-2 6h-6z" fill="#7a1f16"/><path d="M57 ${s.neck - 4}h6l5 22l-8 8l-8 -8z" fill="#c0412f" stroke="#7a1f16" stroke-width="1.6" stroke-linejoin="round"/><path d="M58 ${s.neck + 3}l8 5M57 ${s.neck + 11}l10 6" stroke="#e0b04a" stroke-width="2"/>` },
  chain: { name: 'Golden chain', front: (s) => {
    let links = '';
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, x = 28 + 64 * t, y = s.neck - 12 + 18 * Math.sin(Math.PI * t);
      links += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="3.6" ry="2.4" transform="rotate(${(Math.cos(Math.PI * t) * -40).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="none" stroke="${i % 2 ? '#b9832c' : '#ffd66b'}" stroke-width="2"/>`;
    }
    return `${links}<g transform="translate(60 ${s.neck + 9})"><ellipse cx="0" cy="-3" rx="4" ry="5" fill="none" stroke="#ffd66b" stroke-width="2.4"/><path d="M-6 2h12M0 0v12" stroke="#ffd66b" stroke-width="3" stroke-linecap="round"/></g>`;
  } },
  bowtie: { name: 'Bow tie', front: (s) => `<path d="M60 ${s.neck - 4}l-12 -7v14zM60 ${s.neck - 4}l12 -7v14z" fill="#d0473a" stroke="#7a1f16" stroke-width="1.6" stroke-linejoin="round"/><circle cx="60" cy="${s.neck - 4}" r="3" fill="#7a1f16"/>` },
  scarf: { name: 'Scarf', front: (s) => `<path d="M24 ${s.neck - 10}q36 18 72 0v9q-36 18 -72 0z" fill="#3c64c8"/><path d="M76 ${s.neck - 2}l4 22h10l-4 -24z" fill="#3c64c8"/><path d="M30 ${s.neck - 6}h6M44 ${s.neck - 1}h6M58 ${s.neck + 1}h6M72 ${s.neck - 1}h6M81 ${s.neck + 12}h6" stroke="#fff" stroke-width="2.6"/>` },
};

export const DEFAULT_AVATAR = { shape: 'round', color: '#e8c27a', eyes: 'dot', mouth: 'smile', head: 'none', face: 'none', neck: 'none' };

export function sanitize(a = {}) {
  const ok = (v, set, d) => (v in set ? v : d);
  return {
    shape: 'round',
    color: COLORS.includes(a.color) ? a.color : COLORS[0],
    eyes: ok(a.eyes, EYES, 'dot'),
    mouth: ok(a.mouth, MOUTHS, 'smile'),
    head: ok(a.head, HEAD, 'none'),
    face: ok(a.face, FACE, 'none'),
    neck: ok(a.neck, NECK, 'none'),
  };
}

export function randomAvatar(rand = Math.random) {
  const k = (o) => { const keys = Object.keys(o); return keys[Math.floor(rand() * keys.length)]; };
  return {
    shape: 'round', color: COLORS[Math.floor(rand() * COLORS.length)], eyes: k(EYES), mouth: k(MOUTHS),
    head: rand() < 0.6 ? k(HEAD) : 'none', face: rand() < 0.4 ? k(FACE) : 'none', neck: rand() < 0.35 ? k(NECK) : 'none',
  };
}

// Full avatar SVG. `only` lets the customiser show a single part (e.g. just eyes on a plain face).
export function avatarSvg(input, cls = '') {
  const a = sanitize(input || DEFAULT_AVATAR);
  const s = SHAPES[a.shape];
  const head = HEAD[a.head], face = FACE[a.face], neck = NECK[a.neck];
  const eye = EYES[a.eyes], mouth = MOUTHS[a.mouth];
  const eyes = face.hidesEyes ? '' : eye(60 - s.dx, s.eyeY, -1, a.color) + eye(60 + s.dx, s.eyeY, 1, a.color);
  const mouthSvg = face.hidesMouth ? '' : mouth(60, s.mouthY);
  return `<svg class="avatar ${cls}" viewBox="0 -14 120 140" aria-hidden="true">
    ${head.back ? head.back(s, a.color) : ''}
    <ellipse cx="60" cy="${s.neck + 4}" rx="28" ry="5" fill="rgba(0,0,0,.22)"/>
    <path d="${s.d}" fill="${a.color}"/>
    <g clip-path="url(#avClip)">${FACETS}</g>
    <path d="${s.d}" fill="url(#avShade)"/>
    <path d="${s.d}" fill="url(#avShine)"/>
    <path d="${s.d}" fill="url(#avRim)"/>
    <path d="${s.d}" fill="none" stroke="rgba(0,0,0,.22)" stroke-width="1.5"/>
    ${eyes}${mouthSvg}
    ${neck.front ? neck.front(s, a.color) : ''}
    ${face.front ? face.front(s, a.color) : ''}
    ${head.front ? head.front(s, a.color) : ''}
  </svg>`;
}

// Low-poly facets: faint light/dark planes that make the ball read as a 3D model.
const FACETS = [
  ['36 32 60 24 64 44 42 50', '#fff', 0.09], ['60 24 86 34 76 52 64 44', '#fff', 0.06],
  ['24 52 42 50 38 74 20 68', '#fff', 0.05], ['42 50 64 44 62 66 38 74', '#fff', 0.03],
  ['86 34 100 58 84 68 76 52', '#000', 0.05], ['64 44 76 52 84 68 62 66', '#000', 0.03],
  ['38 74 62 66 58 90 30 92', '#000', 0.05], ['62 66 84 68 80 94 58 90', '#000', 0.08],
  ['84 68 100 58 98 84 80 94', '#000', 0.10], ['30 92 58 90 60 108 36 104', '#000', 0.08],
  ['58 90 80 94 82 104 60 108', '#000', 0.11],
].map(([pts, c, o]) => `<polygon points="${pts}" fill="${c}" opacity="${o}"/>`).join('');

// shared gradient used by every avatar (inject once)
export function avatarDefs() {
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="avShine" cx=".34" cy=".26" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".55" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="avShade" cx=".42" cy=".36" r=".72"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset=".8" stop-color="#000" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient>
    <radialGradient id="avRim" cx=".3" cy=".25" r=".85"><stop offset=".86" stop-color="#fff" stop-opacity="0"/><stop offset=".95" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <clipPath id="avClip" clipPathUnits="userSpaceOnUse"><circle cx="60" cy="65" r="41"/></clipPath>
  </defs></svg>`;
}
