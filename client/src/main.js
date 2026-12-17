import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/900.css';
import './style.css';
import { generateBoard, VALUES, makeRng, boardSeed, ENDLESS } from './board.js';
import { Round } from './game.js';
import { MovesRound } from './moves-round.js';
import { MOVE_COUNTS } from './moves.js';
import { playReplay } from './replay.js';
import { ConnectRound } from './connect-round.js';
import { playConnectReplay } from './connect-replay.js';
import { SOLO_ROUNDS, POWERS, MAX_ANKHS, START_ANKHS, LONG_WORD, LONG_BONUS } from './connect.js';
import { logo, ankh, eye, scarab, nemes, scale } from './art.js';
import desertUrl from './assets/desert.webp';
import { settings, saveSettings, applySettings, getBest, setBest } from './settings.js';
import { sfx } from './sound.js';
import { openRules } from './rules.js';
import { initDiscord, inDiscord, discord, onDiscordChange, discordName } from './discord.js';
import { net, onNet, connect, reconnect, send, joinRoom, leaveRoom, toLocal, serverNow, lastRoom, forgetRoom } from './net.js';
import { profile, saveProfile, displayName, tierOf, todayKey, dailyStreak } from './profile.js';
import {
  avatarSvg, avatarDefs, randomAvatar, COLORS, EYES, MOUTHS, HEAD, FACE, NECK,
} from './avatar.js';

const app = document.getElementById('app');
document.body.insertAdjacentHTML('afterbegin', avatarDefs());
let dict = null;
let dictList = null;

applySettings();
initDiscord();
onDiscordChange(() => {
  if (discord.status !== 'connecting') connect(); // relay login uses the Discord token
  // connected early as a guest? switch to the real Discord identity once login is done
  if (discord.token && net.status === 'online' && !net.me?.verified && !net.room) reconnect();
  refreshMenuInfo();
});
if (!inDiscord) connect();
else setTimeout(() => connect(), 4000); // don't wait forever on Discord login to reach the lobby server
// 2v2 party invites can arrive on any screen.
let pendingInvite = null;
function showInvite(inv) {
  if (ctl.round) { pendingInvite = inv; toast(`${inv.from} invited you to a 2v2 party. Open Ranked 2v2 after this round.`); return; }
  const el = document.createElement('div');
  el.className = 'modal-back';
  el.innerHTML = `<div class="modal"><h2>2v2 invite</h2><p class="muted"><b>${esc(inv.from)}</b> wants you as their teammate in Ranked 2v2.</p>
    <div class="btn-row"><button class="slab small" data-acc>Join party</button><button class="slab small ghost-btn" data-dec>Not now</button></div></div>`;
  document.body.appendChild(el);
  decorateButtons(el);
  el.querySelector('[data-acc]').onclick = () => { sfx.click(); el.remove(); pendingInvite = null; send('party_join', { code: inv.code }); partyScreen(); };
  el.querySelector('[data-dec]').onclick = () => { sfx.click(); el.remove(); };
}
onNet((type, msg) => {
  if (type === 'party_invite') showInvite(msg);
  if (type === 'toast') toast(msg.msg);
  // your party leader started (or cancelled) the 2v2 search while you were on another screen
  if (type === 'queue' && msg.mode === 'team' && !app.querySelector('.queue') && !ctl.round && !net.room) queueScreen('team', true);
});
onNet((type) => { if (type === 'status') refreshMenuInfo(); if (type === 'status' && app.querySelector('.multi')) multiMenu(); if (type === 'lobbies' && app.querySelector('.multi .lobby-list')) refreshLobbyList(); });
// Browsers only allow audio after the first tap/click; load the click samples then.
window.addEventListener('pointerdown', () => sfx.unlock(), { once: true, capture: true });

const MAX_PLAYERS = 8;
const ROUNDS = 3;
const TEST_DUR = Number(new URLSearchParams(location.search).get('dur')) || 0; // ?dur= for testing
const DAILY_SECS = TEST_DUR || 90;
const DAILY_EPOCH = Date.UTC(2026, 10, 19); // Daily #1

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString();
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
function show(html, key) {
  // Same screen updating (e.g. the room lobby when a setting changes or someone joins)? Swap the
  // contents in place: no entrance animation, no jump back to the top, nothing flashes.
  const cur = app.firstElementChild;
  if (key && cur?.dataset.key === key) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const next = tmp.firstElementChild;
    const top = cur.scrollTop;
    cur.className = `${next.className} same`;
    cur.innerHTML = next.innerHTML;
    cur.scrollTop = top;
    decorateButtons(app);
    return;
  }
  document.documentElement.style.removeProperty('--tip-y'); // menu sets this again after drawing
  app.innerHTML = html;
  if (key && app.firstElementChild) app.firstElementChild.dataset.key = key;
  // Screens are swapped inside one box that never leaves the page. If anything scrolled that box
  // (or the page) on a long screen, the next screen would open already scrolled, e.g. the menu
  // stuck at the bottom with the logo out of sight. Start every screen at the top.
  window.scrollTo(0, 0);
  for (const el of [document.scrollingElement, document.body, app]) if (el) { el.scrollTop = 0; el.scrollLeft = 0; }
  app.firstElementChild?.classList.add('enter');
  decorateButtons(app);
}
// Wrap pill buttons for the hover marquee: the label repeats and scrolls sideways.
const canHover = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
function decorateButtons(root) {
  root.querySelectorAll('.slab:not([data-deco])').forEach((b) => {
    b.dataset.deco = '1';
    if (canHover) b.addEventListener('pointerenter', () => { if (!b.disabled) sfx.hover(); });
    const label = (b.firstChild?.nodeName === 'SPAN' ? b.firstChild.textContent : b.textContent).trim().replace(/\s+/g, ' ');
    b.style.setProperty('--spacing', `${Math.max(5, label.length * 0.75 + 2)}em`);
    b.innerHTML = `<span class="text">${b.innerHTML}</span><span class="marquee" aria-hidden="true">${esc(label)}</span>`;
  });
}
function on(sel, fn, root = app) {
  root.querySelectorAll(sel).forEach((el) => el.addEventListener('click', (e) => { sfx.unlock(); sfx.click(); fn(e, el); }));
}
async function loadDict() {
  if (dict) return;
  const res = await fetch(`${import.meta.env.BASE_URL}words.txt`);
  dictList = (await res.text()).split('\n').map((w) => w.trim()).filter(Boolean);
  dict = new Set(dictList);
}
const newSeed = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const myName = () => (discord.user ? discordName(discord.user) : displayName());
const me = () => ({ id: 'me', name: myName(), avatar: profile.avatar, elo: profile.elo });
const av = (p, cls = '') => `<span class="av ${cls}">${avatarSvg(p.avatar)}</span>`;
function loading(msg = 'Opening the tomb…') {
  show(`<section class="screen loading">${ankh('spin')}<p>${msg}</p></section>`);
}

// ---------- menu ----------
const profileChipInner = () => `${av(me())}<span class="pc-text"><b>${esc(myName())}</b><small><em>${fmt(profile.elo)}</em> Elo<i>·</i>${tierOf(profile.elo)}</small></span>`;
const dcStatusText = () => ({
  connecting: `Connecting to Discord… (${discord.step || 'starting'})`,
  ready: `Connected · ${discord.participants.length} in this call`,
  error: `Discord login failed at ${esc(discord.step)}: ${esc(discord.error)}`,
}[discord.status] || '');

// Login / connection updates arrive several times in the first seconds. Redrawing the whole
// menu each time replayed its entrance animation, which flickered on Android, so only patch
// the bits that changed.
function refreshMenuInfo() {
  const menuEl = app.querySelector('.menu');
  if (!menuEl) return;
  const chip = menuEl.querySelector('.profile-chip');
  const chipHtml = profileChipInner();
  if (chip && chip.dataset.html !== chipHtml) { chip.innerHTML = chipHtml; chip.dataset.html = chipHtml; }
  const st = menuEl.querySelector('.dc-status');
  if (st) {
    const text = dcStatusText();
    if (st.innerHTML !== text) st.innerHTML = text;
    st.className = `dc-status ${discord.status}`;
  }
}
// The menu's painting and logo are built once and moved back in every time the menu opens, so
// coming back to the menu shows it already drawn (no images decoding, nothing popping in).
let menuDesert = null, menuLogo = null, menuShown = false;
function menu() {
  const best = getBest();
  const doneToday = profile.daily[todayKey()];
  show(`
    <section class="screen menu">
      <div class="desert-slot"></div>
      <button class="help-chip" data-go="how" aria-label="How to play">How to play<span>?</span></button>
      <button class="help-chip replay-chip" data-go="replays" aria-label="Saved replays">Replays<span>▶</span></button>
      <button class="profile-chip" data-go="customize">${profileChipInner()}</button>
      <div class="menu-art"></div>
      <nav class="menu-btns">
        <button class="slab" data-go="solo"><span>Singleplayer</span><small>Race the sands alone</small></button>
        <button class="slab" data-go="multi"><span>Multiplayer</span><small>Your call, a lobby code, or bots</small></button>
        <button class="slab daily" data-go="daily"><span>Daily Challenge</span><small>${doneToday != null ? `Done today · ${fmt(doneToday)}` : `Tomb #${dailyNumber()} · one shot`}</small></button>
        <button class="slab" data-go="weekly"><span>Leaderboards</span><small>Daily · weekly · resets ${resetsIn()}</small></button>
        <button class="slab" data-go="settings"><span>Settings</span><small>Customize · audio · visual</small></button>
      </nav>
      ${best ? `<div class="best">Best solo: <b>${fmt(best)}</b></div>` : ''}
      ${inDiscord ? `<div class="dc-status ${discord.status}">${dcStatusText()}</div>` : ''}
    </section>`);
  const menuEl = app.querySelector('.menu');
  if (!menuDesert) {
    const t = document.createElement('div');
    t.innerHTML = `<div class="desert" aria-hidden="true"><div class="land"><img class="land-img" src="${desertUrl}" alt="" draggable="false" decoding="sync"><div class="land-fill"></div></div><div class="glow"></div></div>`;
    menuDesert = t.firstElementChild;
    t.innerHTML = logo();
    menuLogo = t.firstElementChild;
  }
  menuEl.querySelector('.desert-slot').replaceWith(menuDesert);
  menuEl.querySelector('.menu-art').appendChild(menuLogo);
  if (menuShown) menuEl.classList.remove('enter'); // only the very first menu fades in
  menuShown = true;
  placeMenuArt(); // position everything before the first paint
  fitMenuGlow();
  on('[data-go="solo"]', () => soloPick());
  on('[data-go="multi"]', () => multiMenu());
  on('[data-go="daily"]', () => daily());
  on('[data-go="weekly"]', () => leaderboards());
  on('[data-go="settings"]', () => settingsScreen('customize'));
  on('[data-go="customize"]', () => settingsScreen('customize'));
  on('[data-go="how"]', () => openRules({ onMore: howTo }));
  on('[data-go="replays"]', () => replaysScreen());
}

// Faint twinkling stars in the black (replaces the old side torch glows). Built once.
(function makeStars() {
  const host = document.querySelector('.stars');
  if (!host) return;
  const rand = makeRng('stars');
  let html = '';
  for (let i = 0; i < 70; i++) {
    const size = rand() < 0.85 ? 1 : 2;
    html += `<i style="left:${(rand() * 100).toFixed(2)}%;top:${(rand() * 62).toFixed(2)}%;width:${size}px;height:${size}px;--o:${(0.25 + rand() * 0.55).toFixed(2)};animation-duration:${(2.5 + rand() * 4).toFixed(1)}s;animation-delay:-${(rand() * 6).toFixed(1)}s"></i>`;
  }
  host.innerHTML = html;
})();

// The menu glow rises from the bottom of the screen and fades to black exactly at the spade's tip.
// The tip sits ~8% down the logo image, so measure where that lands on this screen.
function fitMenuGlow() { requestAnimationFrame(placeMenuArt); }
function placeMenuArt() {
  {
    const menuEl = app.querySelector('.menu');
    const logoEl = menuEl?.querySelector('.logo');
    if (!menuEl || !logoEl) return;
    const l = logoEl.getBoundingClientRect();
    const tip = l.top + l.height * 0.079; // spade tip, in window coordinates
    menuEl.style.setProperty('--glow-h', `${Math.max(100, window.innerHeight - tip)}px`);
    document.documentElement.style.setProperty('--tip-y', `${Math.round(tip)}px`); // stars stop where the glow starts
    // Desert painting: its sand horizon (~48.5% down the image) sits at the spade's tip, so the
    // pyramids rise into the night sky and the spade stands on the dunes between them and the oasis.
    // Phones show a wider crop (pyramid left, palms right); below the painting the sand continues.
    const img = menuEl.querySelector('.land-img');
    if (img) {
      const W = window.innerWidth, Hs = window.innerHeight, AR = 1961 / 802;
      const k = W < 700 ? 1.5 : 1.2; // ≥1.14 so the off-centre crop still covers the right edge
      const horizon = tip + l.height * 0.3; // sand line a little below the spade's tip, so it stands in the dunes
      const iw = W * k, ih = iw / AR, top = horizon - ih * 0.485; // painting's sand line is ~48.5% down
      // centre the open dunes between the third pyramid and the oasis (x≈1100 of 1961) on the spade,
      // so the pyramids stand to its left and the oasis to its right instead of hiding behind it
      Object.assign(img.style, { width: `${iw}px`, height: `${ih}px`, left: `${W / 2 - iw * (1100 / 1961)}px`, top: `${top}px` });
      menuEl.querySelector('.land-fill').style.top = `${top + ih * 0.8}px`;
    }
    // golden glow: centred on the buttons, reaching up behind the spade and fading out around
    // the eye, so the spade is backlit and the eye looks out from the edge of the light
    const btns = menuEl.querySelector('.menu-btns')?.getBoundingClientRect();
    if (btns) {
      const stem = l.top + l.height * 0.38;
      const cy = btns.top + btns.height / 2;
      menuEl.style.setProperty('--btn-y', `${Math.round(cy)}px`);
      menuEl.style.setProperty('--btn-ry', `${Math.max(80, Math.round(cy - stem))}px`);
      // halo right behind the spade's body (below the eye), so its edges glow
      menuEl.style.setProperty('--halo-y', `${Math.round(l.top + l.height * 0.7)}px`);
      menuEl.style.setProperty('--halo-rx', `${Math.round(l.width * 0.75)}px`);
      menuEl.style.setProperty('--halo-ry', `${Math.round(l.height * 0.45)}px`);
    }
  }
}
window.addEventListener('resize', fitMenuGlow);

// ---------- weekly leaderboards ----------
// Time left until Monday 00:00 UTC, when every weekly board starts over.
function resetsIn(at) {
  if (!at) {
    const d = new Date();
    at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 7);
  }
  const m = Math.max(0, Math.floor((at - Date.now()) / 60000));
  const days = Math.floor(m / 1440);
  return days ? `in ${days}d ${Math.floor((m % 1440) / 60)}h` : `in ${Math.floor(m / 60)}h ${m % 60}m`;
}
const LB_TABS = [
  { id: 'daily', label: 'Daily', unit: 'Score' },
  { id: 'ffa', label: 'Ranked FFA', unit: 'Elo gained', signed: true },
  { id: 'team', label: 'Ranked 2v2', unit: 'Elo gained', signed: true },
  { id: 'solo', label: 'Classic', unit: 'Best score' },
  { id: 'endless', label: 'Dig Deeper', unit: 'Best score' },
  { id: 'connect', label: 'Connect', unit: 'Best score' },
  { id: 'moves', label: 'Moves', unit: 'Best score' },
];
let lbTab = 'ffa';
let lbMoves = 90; // which Moves board (60/90/120)
let lbConnect = 'connect'; // which Connect board (fresh stones / set in stone)
function leaderboards() {
  show(`
    <section class="screen panel weekly">
      <h2>Leaderboards</h2>
      <div class="lb-reset">Resets ${resetsIn()}</div>
      <div class="seg lb-tabs">${LB_TABS.map((t) => `<button data-lb="${t.id}" class="${t.id === lbTab ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      <div class="seg lb-sub"${lbTab === 'moves' ? '' : ' hidden'}>${MOVE_COUNTS.map((n) => `<button data-lbm="${n}" class="${n === lbMoves ? 'on' : ''}">${n} moves</button>`).join('')}</div>
      <div class="seg lb-sub lb-sub2"${lbTab === 'connect' ? '' : ' hidden'}>${[['connect', 'Fresh stones'], ['connectf', 'Set in stone']].map(([k, l]) => `<button data-lbc="${k}" class="${k === lbConnect ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="lb-body"><p class="muted">Opening the scrolls…</p></div>
      <div class="note lb-note"></div>
      <button class="slab small ghost-btn" data-menu>Back</button>
    </section>`);
  const boardName = () => (lbTab === 'moves' ? `moves${lbMoves}` : lbTab === 'connect' ? lbConnect : lbTab);
  const ask = () => {
    app.querySelectorAll('[data-lb]').forEach((b) => b.classList.toggle('on', b.dataset.lb === lbTab));
    app.querySelectorAll('[data-lbm]').forEach((b) => b.classList.toggle('on', Number(b.dataset.lbm) === lbMoves));
    app.querySelector('.lb-sub').hidden = lbTab !== 'moves';
    app.querySelector('.lb-sub2').hidden = lbTab !== 'connect';
    app.querySelectorAll('[data-lbc]').forEach((b) => b.classList.toggle('on', b.dataset.lbc === lbConnect));
    const tab = LB_TABS.find((t) => t.id === lbTab);
    const guests = inDiscord ? '' : ' Only players signed in through Discord are listed.';
    app.querySelector('.lb-note').textContent = tab.signed
      ? 'Elo won or lost in ranked queues this week. Private rooms and call rooms do not count.'
      : lbTab === 'daily'
        ? `Today's Daily #${dailyNumber()}. Only each player's first attempt counts, and the server replays every move. Resets at midnight UTC.${guests}`
      : lbTab === 'moves'
        ? `Your best ${lbMoves}-move run this week. The server replays every move, so these scores are checked.${guests}`
      : lbTab === 'connect'
        ? `Your best Anubis Connect ${lbConnect === 'connectf' ? 'Set in stone ' : ''}run this week (${SOLO_ROUNDS} rounds). The server replays every word, so these scores are checked.${guests}`
        : `Your best ${tab.label} run this week.${guests}`;
    if (!send('lb', { board: boardName() })) app.querySelector('.lb-body').innerHTML = '<p class="muted">Not connected to the server yet. Try again in a moment.</p>';
  };
  const off = onNet((type, msg) => {
    const body = app.querySelector('.weekly .lb-body');
    if (!body) return off();
    if (type === 'status' && net.status === 'online') ask();
    if (type !== 'lb' || msg.board !== boardName()) return;
    const tab = LB_TABS.find((t) => t.id === lbTab);
    const val = (v) => (tab.signed && v > 0 ? `+${fmt(v)}` : fmt(v));
    const row = (r, mine) => `<li class="${mine ? 'me' : ''} ${r.rank <= 3 ? `top${r.rank}` : ''}">
        <span class="rk">${r.rank}</span><span class="nm">${esc(r.name)}</span>
        <small>${lbTab === 'daily' ? '' : `${r.depth ? `layer ${r.depth} · ` : ''}${r.games} ${r.games === 1 ? 'game' : 'games'}`}</small><b>${val(r.value)}</b></li>`;
    const meIn = msg.me && msg.rows.some((r) => r.id === msg.me.id);
    body.innerHTML = msg.rows.length
      ? `<div class="lb-head"><span>Player</span><span>${tab.unit}</span></div>
         <ol class="lb-list">${msg.rows.map((r) => row(r, msg.me && r.id === msg.me.id)).join('')}</ol>
         ${msg.me && !meIn ? `<ol class="lb-list mine">${row(msg.me, true)}</ol>` : ''}`
      : `<p class="muted">No one has made the board yet ${lbTab === 'daily' ? 'today' : 'this week'}. Be the first.</p>`;
    const reset = app.querySelector('.lb-reset');
    if (reset) reset.textContent = `Resets ${resetsIn(msg.resetsAt)}`;
  });
  on('[data-lb]', (_e, b) => { lbTab = b.dataset.lb; ask(); });
  on('[data-lbm]', (_e, b) => { lbMoves = Number(b.dataset.lbm); ask(); });
  on('[data-lbc]', (_e, b) => { lbConnect = b.dataset.lbc; ask(); });
  on('[data-menu]', () => { off(); menu(); });
  ask();
}

// ---------- how to play ----------
function howTo() {
  const vals = Object.entries(VALUES)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    .map(([l, v]) => `<span class="mini">${l}<sub>${v}</sub></span>`).join('');
  show(`
    <section class="screen panel how">
      <h2>How to play</h2>
      <ol>
        <li>Drag the stones around the tomb floor. Some hold <b>one glyph</b>, some <b>two side by side</b>, some <b>two stacked</b>.</li>
        <li>Spell words of <b>3+ letters</b> reading <b>left→right</b> or <b>top→bottom</b>. Each word counts once.</li>
        <li>Every letter has a value. <b>Hard letters pay more</b>, and long words multiply it all.</li>
        <li><b>Combos:</b> words made within <b>2.5s</b> of each other chain. The 3rd word in a chain scores <b>×1.5</b>, then ×1.75, ×2… up to ×3.</li>
        <li><span class="gold-txt">${scarab('inline')} Golden scarab</span> lands on a stone for a few seconds at a time. Words through it score <b>×2</b>. In multiplayer it lands on the same stone for everyone at the same moment.</li>
        <li>Stones marked <b>+2</b> are awkward pairs and add a bonus.</li>
        <li><b>Sand-covered stones</b> are buried: you can't move them or spell with them. Every word you make touching one brushes sand off; two brushes dig it out for <b>+40</b> and it becomes a normal stone. Hosts can switch sand off.</li>
        <li>End bonuses: <b>longest word</b> (5+ letters) and <b>every stone used</b>.</li>
        <li><b>Moves mode</b> (Singleplayer): no timer, just 60, 90 or 120 moves. Every drag is one move. Combos chain on back-to-back moves that each make a word, and the scarab lands for 3 moves out of every 10.</li>
        <li><b>Turn-based</b> (Multiplayer): up to 4 players share one board and take turns. Any word your move creates scores for you, and each word scores only once per game.</li>
      </ol>
      <div class="vals">${vals}</div>
      <p class="mult">Length multiplier: 3 → ×1 · 4 → ×1.5 · 5 → ×2 · 6 → ×2.5 · 7 → ×3 · 8 → ×3.5 · 9 → ×4</p>
      <div class="btn-row">
        <button class="slab small ghost-btn" data-how-connect>Anubis Connect rules</button>
        <button class="slab small" data-back>Back</button>
      </div>
    </section>`);
  on('[data-how-connect]', () => howConnect(() => howTo()));
  on('[data-back]', () => menu());
}

// ---------- settings: Customize | Audio | Visual ----------
let custCat = 'color';
function settingsScreen(tab) {
  show(`
    <section class="screen panel settings">
      <h2>Settings</h2>
      <div class="tabs" role="tablist">
        ${['customize', 'audio', 'visual'].map((t) => `<button role="tab" data-tab="${t}" class="${t === tab ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}
      </div>
      <div class="tab-body"></div>
      <button class="slab small" data-back>Back</button>
    </section>`);
  on('[data-tab]', (_e, b) => settingsScreen(b.dataset.tab));
  on('[data-back]', () => menu());
  const body = app.querySelector('.tab-body');
  ({ customize: customizeTab, audio: audioTab, visual: visualTab })[tab](body);
}

const toggleRow = (key, label, hint) => `
  <label class="row"><span>${label}<small>${hint}</small></span>
    <input type="checkbox" data-k="${key}" ${settings[key] ? 'checked' : ''}><i class="sw"></i></label>`;
function bindToggles(body) {
  body.querySelectorAll('input[data-k]').forEach((inp) =>
    inp.addEventListener('change', () => { settings[inp.dataset.k] = inp.checked; saveSettings(); sfx.click(); }));
}

function audioTab(body) {
  body.innerHTML = `
    ${toggleRow('sound', 'Sound effects', 'Chimes, gongs and ticks')}
    <label class="row slider"><span>Volume<small>${Math.round(settings.volume * 100)}%</small></span>
      <input type="range" min="0" max="1" step="0.05" value="${settings.volume}" data-vol></label>
    ${toggleRow('vibrate', 'Vibration', 'Phones only')}`;
  bindToggles(body);
  const vol = body.querySelector('[data-vol]');
  vol.addEventListener('input', () => { settings.volume = Number(vol.value); body.querySelector('.slider small').textContent = `${Math.round(settings.volume * 100)}%`; });
  vol.addEventListener('change', () => { saveSettings(); sfx.word(4); });
}

function visualTab(body) {
  body.innerHTML = `
    ${toggleRow('contrast', 'High-contrast stones', 'Bolder letters')}
    ${toggleRow('motion', 'Animations', 'Torch flicker, pops and shakes')}
    ${toggleRow('combos', 'Combos', 'Quick words in a row multiply points (singleplayer)')}
    ${toggleRow('scarab', 'Golden scarab', 'A stone that scores double for a few seconds (singleplayer)')}`;
  bindToggles(body);
}

const CATS = [
  { id: 'color', name: 'Colour' },
  { id: 'eyes', name: 'Eyes', set: EYES },
  { id: 'mouth', name: 'Mouth', set: MOUTHS },
  { id: 'head', name: 'Head', set: HEAD },
  { id: 'face', name: 'Face', set: FACE },
  { id: 'neck', name: 'Neck', set: NECK },
];

// Small "part card" art, like a sticker sheet: just the eyes or mouth on a skin swatch.
function partSvg(cat, key) {
  const c = profile.avatar.color;
  if (cat === 'eyes') {
    return `<svg viewBox="26 44 68 36"><rect x="26" y="44" width="68" height="36" fill="${c}"/>${EYES[key](46, 62, -1, c)}${EYES[key](74, 62, 1, c)}</svg>`;
  }
  if (cat === 'mouth') {
    return `<svg viewBox="38 68 44 28"><rect x="38" y="68" width="44" height="28" fill="${c}"/>${MOUTHS[key](60, 82)}</svg>`;
  }
  const base = { ...profile.avatar };
  base[cat] = key;
  return avatarSvg(base);
}

function customizeTab(body) {
  const cat = CATS.find((c) => c.id === custCat);
  const options = cat.id === 'color'
    ? COLORS.map((c) => `<button class="opt swatch${profile.avatar.color === c ? ' on' : ''}" data-opt="${c}" style="--c:${c}" aria-label="colour ${c}"></button>`).join('')
    : Object.keys(cat.set).map((k) => {
      const label = cat.set[k].name || k;
      const art = k === 'none' ? '<span class="none">None</span>' : partSvg(cat.id, k);
      return `<button class="opt part-${cat.id}${profile.avatar[cat.id] === k ? ' on' : ''}" data-opt="${k}" title="${esc(label)}">${art}</button>`;
    }).join('');
  body.innerHTML = `
    <div class="cust">
      <div class="cust-top">
        <div class="cust-preview">${avatarSvg(profile.avatar)}</div>
        <div class="cust-side">
          <label class="name-field"><small>Name</small><input maxlength="16" placeholder="You" value="${esc(profile.name)}" data-name></label>
          <small class="muted-s">In Discord your Discord name is used.</small>
          <div class="elo-card"><small>Solo</small><b>${fmt(profile.elo)}</b><small>${tierOf(profile.elo)}</small></div>
          <div class="elo-card"><small>2v2</small><b>${fmt(profile.elo2)}</b><small>${tierOf(profile.elo2)}</small></div>
          <button class="mini-btn" data-random>🎲 Randomize</button>
        </div>
      </div>
      <div class="cats">${CATS.map((c) => `<button data-cat="${c.id}" class="${c.id === custCat ? 'on' : ''}">${c.name}</button>`).join('')}</div>
      <div class="opts">${options}</div>
    </div>`;
  const name = body.querySelector('[data-name]');
  let nameT = null;
  name.addEventListener('input', () => {
    profile.name = name.value.slice(0, 16); profile.avatarAt = Date.now(); saveProfile();
    clearTimeout(nameT); nameT = setTimeout(() => send('profile', { avatar: profile.avatar, name: profile.name }), 600);
  });
  on('[data-cat]', (_e, b) => { custCat = b.dataset.cat; customizeTab(body); }, body);
  const keep = () => { profile.avatarAt = Date.now(); saveProfile(); send('profile', { avatar: profile.avatar, name: profile.name }); customizeTab(body); };
  on('[data-opt]', (_e, b) => { profile.avatar[custCat] = b.dataset.opt; keep(); }, body);
  on('[data-random]', () => { profile.avatar = randomAvatar(); keep(); }, body);
}

// ---------- shared result bits ----------
function wordList(words, max = 40) {
  if (!words.length) return '<p class="muted">No words carved this time.</p>';
  return `<div class="words">${words.slice(0, max).map((w) =>
    `<span class="chip${w.gold ? ' gold' : ''}">${esc(w.text)}${w.mult > 1 ? `<i>×${w.mult}</i>` : ''}<b>${fmt(w.points)}</b></span>`).join('')}</div>`;
}
function anubisWords(board, foundSet, n = 8) {
  return `<div class="words">${board.possible.slice(0, n).map((p) =>
    `<span class="chip ${foundSet.has(p.text) ? 'got' : 'ghosted'}">${esc(p.text)}<b>${fmt(p.points)}</b></span>`).join('')}</div>`;
}
function breakdown(res, extraRows = '') {
  return `<div class="breakdown">
    <div><span>Words (${res.words.length})</span><b>${fmt(res.base)}</b></div>
    ${res.bonuses.map((b) => `<div><span>${esc(b.name)}</span><b>+${fmt(b.points)}</b></div>`).join('')}
    ${res.bestChain >= 3 ? `<div class="dim"><span>Best combo</span><b>${res.bestChain} chain</b></div>` : ''}
    ${extraRows}
  </div>`;
}

// ---------- singleplayer ----------
function soloPick() {
  const bestEndless = getStore('tog.bestEndless', 0);
  const bestMoves = getStore('tog.bestMoves', {})[settings.moves] || 0;
  const bestConnect = getStore('tog.bestConnect', 0);
  const bestFixed = getStore('tog.bestConnectFixed', 0);
  const connect = settings.game === 'connect';
  show(`
    <section class="screen panel solo-pick">
      <h2>Singleplayer</h2>
      <div class="seg game-pick"><button data-game="match" class="${connect ? '' : 'on'}">Anubis Match</button><button data-game="connect" class="${connect ? 'on' : ''}">Anubis Connect</button></div>
      ${connect ? `
      <div class="mode-pick">
        <button class="slab" data-connect><span>Connect run</span><small>Fresh stones · ${SOLO_ROUNDS} rounds, one word each${bestConnect ? ` · best ${fmt(bestConnect)}` : ''}</small></button>
        <button class="slab" data-connect-fixed><span>Set in stone</span><small>The board never changes · each word once${bestFixed ? ` · best ${fmt(bestFixed)}` : ''}</small></button>
      </div>
      <div class="note">Trace through touching stones, sideways or diagonally, to spell a word. Used stones crumble and new ones drop in. Collect ankhs and spend them on a Sandstorm, a Transmute or the Eye of Horus.</div>
      <button class="slab small ghost-btn" data-how-connect>How Connect works</button>` : `
      <div class="mode-pick">
        <button class="slab" data-classic><span>Classic</span><small>${settings.duration}s of sand · best score ${fmt(getBest())}</small></button>
        <button class="slab" data-endless><span>Dig Deeper</span><small>Endless survival · words refill the sand${bestEndless ? ` · best ${fmt(bestEndless)}` : ''}</small></button>
        <button class="slab" data-moves><span>Moves</span><small>No timer · ${settings.moves} moves${bestMoves ? ` · best ${fmt(bestMoves)}` : ''}</small></button>
      </div>
      <div class="row-len"><small>Moves</small><div class="seg">${MOVE_COUNTS.map((n) => `<button data-mv="${n}" class="${settings.moves === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="note">Dig Deeper: you start with ${ENDLESS.startSecs}s of sand and every word adds time back (up to ${ENDLESS.maxSecs}s). Carved words sink and new stones rise. Every ${ENDLESS.wordsPerLayer} words you reach a deeper layer: rarer letters, a bigger multiplier, faster sand.</div>`}
      <button class="slab small ghost-btn" data-back>Back</button>
    </section>`, 'solo-pick');
  on('[data-game]', (_e, b) => { settings.game = b.dataset.game; saveSettings(); soloPick(); });
  on('[data-connect]', () => connectSolo());
  on('[data-connect-fixed]', () => connectSolo(true));
  on('[data-how-connect]', () => howConnect(() => soloPick()));
  on('[data-classic]', () => solo());
  on('[data-endless]', () => endlessSolo());
  on('[data-moves]', () => movesSolo());
  on('[data-mv]', (_e, b) => { settings.moves = Number(b.dataset.mv); saveSettings(); soloPick(); });
  on('[data-back]', () => menu());
}

// ---------- singleplayer: Anubis Connect ----------
async function connectSolo(fixed = false) {
  loading('Raising the stones…');
  const [, serverSeed] = await Promise.all([loadDict(), askSeed()]);
  const seed = serverSeed || newSeed();
  new ConnectRound(app, dict, {
    seed, rounds: SOLO_ROUNDS, sand: 2, fixed, label: fixed ? 'Connect · Set in stone' : 'Anubis Connect',
    onQuit: () => soloPick(),
    onEnd: (res) => connectResults(res, { seed, official: !!serverSeed, fixed }),
  });
}
function connectResults(res, run) {
  soloReplay.rid = null;
  if (run.official) send('solo_result', { kind: 'connect', seed: run.seed, fixed: !!run.fixed, actions: res.actions }); // replayed + scored by the server
  const bestKey = run.fixed ? 'tog.bestConnectFixed' : 'tog.bestConnect';
  const prev = getStore(bestKey, 0);
  const isBest = res.total > prev;
  if (isBest) setStore(bestKey, res.total);
  show(`
    <section class="screen panel results">
      <div class="judge">${logo('small')}</div>
      <h2>${isBest ? 'A new record in the tomb' : 'The stones are still'}</h2>
      <div class="big-score">${fmt(res.total)}</div>
      <div class="breakdown">
        <div><span>Words (${res.words.length} of ${res.rounds})</span><b>${fmt(res.total)}</b></div>
        ${res.longest >= LONG_WORD ? `<div class="dim"><span>Longest word</span><b>${res.longest} letters</b></div>` : ''}
        <div class="dim"><span>Ankhs left</span><b>${res.ankhsLeft}</b></div>
        <div class="dim"><span>Best</span><b>${fmt(Math.max(prev, res.total))}</b></div>
      </div>
      ${run.official ? '' : '<p class="muted">Played offline, so this run is not on the weekly leaderboard.</p>'}
      <h3>Your words</h3>
      ${wordList(res.words)}
      <div class="btn-row">
        <button class="slab small" data-again>Play again</button>
        ${run.official ? saveReplayBtn() : ''}
        <button class="slab small ghost-btn" data-clb>Leaderboard</button>
        <button class="slab small ghost-btn" data-menu>Menu</button>
      </div>
    </section>`);
  if (isBest) sfx.fanfare();
  bindSaveReplay();
  on('[data-again]', () => connectSolo(!!run.fixed));
  on('[data-clb]', () => { lbTab = 'connect'; lbConnect = run.fixed ? 'connectf' : 'connect'; leaderboards(); });
  on('[data-menu]', () => menu());
}
function howConnect(back = () => menu()) {
  show(`
    <section class="screen panel how">
      <h2>Anubis Connect</h2>
      <ol>
        <li><b>Trace a word</b> through stones that touch: sideways, up and down, or diagonally. Drag through them, or tap them one by one and tap the last stone again to carve the word.</li>
        <li>Words need <b>3+ letters</b>, and a stone can be used <b>once per word</b>. Used stones crumble and new ones drop in.</li>
        <li>Each letter is worth its number. Words of <b>${LONG_WORD}+ letters</b> earn <b>+${LONG_BONUS}</b>.</li>
        <li><b class="cn-t-gold">Gold</b> stones count their letter <b>twice</b>, <b class="cn-t-lapis">Lapis</b> stones <b>three times</b>, and a word through the <b class="cn-t-eye">Eye of Ra</b> scores <b>double</b>. These change every round.</li>
        <li><b>Ankhs:</b> some stones carry one. Use the stone and the ankh is yours. You start with ${START_ANKHS} and can hold ${MAX_ANKHS}.</li>
        <li>Spend ankhs on powers: <b>${POWERS.storm.name}</b> (${POWERS.storm.cost}) shuffles every stone, <b>${POWERS.transmute.name}</b> (${POWERS.transmute.cost}) changes one stone to any letter, and the <b>${POWERS.horus.name}</b> (${POWERS.horus.cost}) reveals a random word on the board.</li>
        <li><b>Sand-covered stones</b> can't be used. Every word that passes next to one (diagonals count) brushes sand off; two brushes dig it out for <b>+40</b> and an ankh.</li>
        <li>A solo run is <b>${SOLO_ROUNDS} rounds</b>, one word per round. Make each one count.</li>
        <li><b>Set in stone:</b> a mode where the board never changes. No new letters drop in, so each word can be carved only once, and an ankh can be collected only once.</li>
        <li><b>Multiplayer:</b> in a <b>Race</b> everyone plays their own copy of the same board at the same time. In <b>Turn-based</b> up to ${CN_MAX} players share one board and take turns, one word each per round.</li>
      </ol>
      <button class="slab small" data-back>Back</button>
    </section>`);
  on('[data-back]', () => back());
}
function getStore(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function setStore(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

async function endlessSolo() {
  loading('Opening the deep tomb…');
  const [, serverSeed] = await Promise.all([loadDict(), askSeed()]);
  const seed = serverSeed || newSeed();
  const board = generateBoard(seed, dict, dictList);
  const run = { seed, official: !!serverSeed, combos: settings.combos !== false, scarab: settings.scarab !== false };
  const round = new Round(app, board, dict, {
    endless: true,
    duration: ENDLESS.maxSecs,
    combos: run.combos,
    scarab: run.scarab,
    label: 'Dig Deeper',
    onQuit: () => menu(),
    onEnd: (res) => endlessResults(res, { ...run, moves: round.moveLog }),
  });
  round.start();
}

const mmss = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
function endlessResults(res, run) {
  soloReplay.rid = null;
  if (run?.seed) send('solo_result', { kind: 'endless', seed: run.seed, combos: run.combos, scarab: run.scarab, moves: run.moves });
  const prev = getStore('tog.bestEndless', 0);
  const isBest = res.total > prev;
  if (isBest) setStore('tog.bestEndless', res.total);
  show(`
    <section class="screen panel results">
      <div class="judge">${logo('small')}</div>
      <h2>${isBest ? 'Deepest dig yet' : 'The sand ran out'}</h2>
      <div class="big-score">${fmt(res.total)}</div>
      <div class="breakdown">
        <div><span>Survived</span><b>${mmss(res.survived || 0)}</b></div>
        <div><span>Deepest layer</span><b>${res.depth}</b></div>
        <div><span>Words carved</span><b>${res.carved}</b></div>
        ${res.bonuses.map((b) => `<div><span>${esc(b.name)}</span><b>+${fmt(b.points)}</b></div>`).join('')}
        ${res.bestChain >= 3 ? `<div class="dim"><span>Best combo</span><b>${res.bestChain} chain</b></div>` : ''}
        <div class="dim"><span>Best</span><b>${fmt(Math.max(prev, res.total))}</b></div>
      </div>
      <h3>Your words</h3>
      ${wordList(res.words)}
      <div class="btn-row">
        <button class="slab small" data-again>Dig again</button>
        ${saveReplayBtn()}
        <button class="slab small ghost-btn" data-menu>Menu</button>
      </div>
    </section>`);
  if (isBest) sfx.fanfare();
  bindSaveReplay();
  on('[data-again]', () => endlessSolo());
  on('[data-menu]', () => menu());
}
// ---------- singleplayer: moves (no timer) ----------
// Leaderboard runs need a board the server picked (so nobody can shop for an easy seed). The
// server replays the moves at the end and scores the run itself.
function askSeed() {
  if (net.status !== 'online') return Promise.resolve(null);
  return new Promise((resolve) => {
    let timer = null;
    const off = onNet((type, msg) => { if (type === 'moves_seed') { off(); clearTimeout(timer); resolve(msg.seed); } });
    timer = setTimeout(() => { off(); resolve(null); }, 2500);
    if (!send('moves_seed')) { off(); clearTimeout(timer); resolve(null); }
  });
}
async function movesSolo() {
  loading();
  const count = MOVE_COUNTS.includes(settings.moves) ? settings.moves : 90;
  const [, serverSeed] = await Promise.all([loadDict(), askSeed()]);
  const seed = serverSeed || newSeed();
  const board = generateBoard(seed, dict, dictList);
  const combos = settings.combos !== false;
  const scarabOn = settings.scarab !== false;
  new MovesRound(app, board, dict, {
    moves: count, combos, scarab: scarabOn,
    label: `Moves · ${count}`,
    onQuit: () => menu(),
    onEnd: (res) => movesResults(board, res, { count, seed, official: !!serverSeed, combos, scarab: scarabOn }),
  }).start();
}
function movesResults(board, res, run) {
  soloReplay.rid = null;
  send('solo_result', { kind: 'moves', seed: run.seed, count: run.count, combos: run.combos, scarab: run.scarab, moves: res.moves });
  const bests = getStore('tog.bestMoves', {});
  const prev = bests[run.count] || 0;
  const isBest = res.total > prev;
  if (isBest) { bests[run.count] = res.total; setStore('tog.bestMoves', bests); }
  show(`
    <section class="screen panel results">
      <div class="judge">${logo('small')}</div>
      <h2>${isBest ? 'A new record in the tomb' : 'Out of moves'}</h2>
      <div class="big-score">${fmt(res.total)}</div>
      ${breakdown(res, `<div class="dim"><span>Best (${run.count} moves)</span><b>${fmt(Math.max(prev, res.total))}</b></div>`)}
      ${run.official ? '' : '<p class="muted">Played offline, so this run is not on the weekly leaderboard.</p>'}
      <h3>Your words</h3>
      ${wordList(res.words)}
      <h3>Best words <small>best possible on this board</small></h3>
      ${anubisWords(board, new Set(res.words.map((w) => w.text)))}
      <div class="row-len"><small>Moves</small><div class="seg">${MOVE_COUNTS.map((n) => `<button data-mv="${n}" class="${settings.moves === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="btn-row">
        <button class="slab small" data-again>Play again</button>
        ${saveReplayBtn()}
        <button class="slab small ghost-btn" data-menu>Menu</button>
      </div>
    </section>`);
  if (isBest) sfx.fanfare();
  bindSaveReplay();
  on('[data-mv]', (_e, b) => { settings.moves = Number(b.dataset.mv); saveSettings(); app.querySelectorAll('[data-mv]').forEach((x) => x.classList.toggle('on', x === b)); });
  on('[data-again]', () => movesSolo());
  on('[data-menu]', () => menu());
}

async function solo() {
  loading();
  const [, serverSeed] = await Promise.all([loadDict(), askSeed()]);
  const seed = serverSeed || newSeed();
  const board = generateBoard(seed, dict, dictList);
  const run = { seed, official: !!serverSeed, duration: settings.duration, combos: settings.combos !== false, scarab: settings.scarab !== false };
  const round = new Round(app, board, dict, {
    duration: run.duration,
    combos: run.combos,
    scarab: run.scarab,
    label: 'Singleplayer',
    onQuit: () => menu(),
    onEnd: (res) => soloResults(board, res, { ...run, moves: round.moveLog }),
  });
  round.start();
}

function soloResults(board, res, run) {
  // the server replays the moves to score the run for the weekly board
  soloReplay.rid = null;
  if (run?.seed) send('solo_result', { kind: 'solo', seed: run.seed, duration: run.duration, combos: run.combos, scarab: run.scarab, moves: run.moves });
  const prev = getBest();
  const isBest = res.total > prev;
  if (isBest) setBest(res.total);
  show(`
    <section class="screen panel results">
      <div class="judge">${logo('small')}</div>
      <h2>${isBest ? 'A new record in the tomb' : 'The sands have run out'}</h2>
      <div class="big-score">${fmt(res.total)}</div>
      ${breakdown(res, `<div class="dim"><span>Best</span><b>${fmt(Math.max(prev, res.total))}</b></div>`)}
      <h3>Your words</h3>
      ${wordList(res.words)}
      <h3>Best words <small>best possible on this board</small></h3>
      ${anubisWords(board, new Set(res.words.map((w) => w.text)))}
      <div class="row-len"><small>Round length</small><div class="seg">${[60, 90, 120].map((d) => `<button data-d="${d}" class="${settings.duration === d ? 'on' : ''}">${d}s</button>`).join('')}</div></div>
      <div class="btn-row">
        <button class="slab small" data-again>Play again</button>
        ${saveReplayBtn()}
        <button class="slab small ghost-btn" data-menu>Menu</button>
      </div>
    </section>`);
  if (isBest) sfx.fanfare();
  bindSaveReplay();
  bindLength();
  on('[data-again]', () => solo());
  on('[data-menu]', () => menu());
}
function bindLength() {
  on('[data-d]', (_e, b) => {
    settings.duration = Number(b.dataset.d);
    saveSettings();
    app.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('on', x === b));
  });
}

// ---------- daily challenge ----------
function dailyNumber() { return Math.floor((Date.parse(todayKey()) - DAILY_EPOCH) / 86400000) + 1; }
function untilTomorrow() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const m = Math.floor((next - now) / 60000);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

async function daily(practice = false) {
  const key = todayKey();
  if (!practice && profile.daily[key] != null) return dailyResults(null, null, true);
  loading('Unsealing today’s tomb…');
  await loadDict();
  const board = generateBoard(`daily:${key}`, dict, dictList);
  if (!practice) send('daily_start'); // the server only counts your first attempt of the day
  const round = new Round(app, board, dict, {
    duration: DAILY_SECS,
    label: practice ? `Daily #${dailyNumber()} · practice` : `Daily #${dailyNumber()}`,
    onQuit: () => menu(),
    onEnd: (res) => {
      soloReplay.rid = null;
      if (!practice && profile.daily[key] == null) {
        profile.daily[key] = res.total; saveProfile();
        send('solo_result', { kind: 'daily', moves: round.moveLog }); // replayed + scored by the server
      } else send('solo_result', { kind: 'daily', practice: true, moves: round.moveLog }); // only so it can be saved as a replay
      dailyResults(board, res, false, practice);
    },
  });
  round.start();
}

function dailyResults(board, res, already, practice = false) {
  const key = todayKey();
  const official = profile.daily[key];
  show(`
    <section class="screen panel results">
      <div class="judge">${logo('small')}</div>
      <h2>Daily Tomb #${dailyNumber()}</h2>
      ${res ? `<div class="big-score">${fmt(res.total)}</div>${practice ? '<p class="muted">Practice run · your official score stays</p>' : ''}` : ''}
      <div class="breakdown">
        <div><span>Today's official score</span><b>${official != null ? fmt(official) : '—'}</b></div>
        <div><span>Daily streak</span><b>${dailyStreak()} 🔥</b></div>
        <div class="dim"><span>Next tomb in</span><b>${untilTomorrow()}</b></div>
      </div>
      ${res ? `<h3>Your words</h3>${wordList(res.words)}<h3>Best words</h3>${anubisWords(board, new Set(res.words.map((w) => w.text)))}` : ''}
      <div class="note">Everyone gets this same board today. Your first attempt is the one on the leaderboard.</div>
      <div class="btn-row">
        <button class="slab small" data-dlb>Today's leaderboard</button>
        ${already || res ? '<button class="slab small ghost-btn" data-practice>Practice run</button>' : ''}
        ${res ? saveReplayBtn() : ''}
        <button class="slab small" data-menu>Menu</button>
      </div>
    </section>`);
  bindSaveReplay();
  on('[data-practice]', () => daily(true));
  on('[data-dlb]', () => { lbTab = 'daily'; leaderboards(); });
  on('[data-menu]', () => menu());
}

// ---------- replays ----------
// "Save replay" appears on every results screen. The server keeps its own copy of each finished
// game for 15 minutes and hands out an id for it (rid); saving just says "keep that one".
const soloReplay = { rid: null };   // the solo run that just ended (set when the server has replayed it)
const savedRids = new Set();
const canSaveReplays = () => net.status === 'online' && !!net.me?.canSave;
// rid: the game to save. Solo screens leave it out and get it from the server a moment later.
function saveReplayBtn(rid = null) {
  if (!canSaveReplays()) return '';
  const id = rid ?? soloReplay.rid ?? '';
  const done = id && savedRids.has(id);
  return `<button class="slab small ghost-btn save-replay" data-save-replay="${esc(id)}" ${rid == null ? 'data-solo' : ''} ${done || !id ? 'disabled' : ''}>${done ? 'Replay saved ✓' : 'Save replay'}</button>`;
}
function bindSaveReplay() {
  on('[data-save-replay]', (_e, b) => {
    const rid = b.dataset.saveReplay;
    if (!rid || savedRids.has(rid)) return;
    b.disabled = true;
    if (!send('replay_save', { rid })) { b.disabled = false; toast('Not connected. Try again in a moment.'); }
  });
}
function setBtnLabel(b, text) { const t = b.querySelector('.text'); if (t) t.textContent = text; else b.textContent = text; const m = b.querySelector('.marquee'); if (m) m.textContent = text; }
let replayList = null; // what the Saved Replays screen shows
onNet((type, msg) => {
  if (type === 'replay_ready') {
    soloReplay.rid = msg.rid;
    app.querySelectorAll('[data-save-replay][data-solo]').forEach((b) => { b.dataset.saveReplay = msg.rid; b.disabled = false; });
  } else if (type === 'replay_saved') {
    if (msg.ok) {
      savedRids.add(msg.rid);
      app.querySelectorAll('[data-save-replay]').forEach((b) => { if (b.dataset.saveReplay === msg.rid) { b.disabled = true; setBtnLabel(b, 'Replay saved ✓'); } });
      toast(msg.already ? 'Already in your saved replays.' : `Replay saved${msg.limit ? ` (${msg.count}/${msg.limit})` : ''}. Find it under Replays on the menu.`);
    } else {
      app.querySelectorAll('[data-save-replay]').forEach((b) => { if (b.dataset.saveReplay === msg.rid) b.disabled = false; });
      toast(msg.why || 'Could not save that replay.');
    }
  } else if (type === 'replays') {
    replayList = msg;
    if (app.querySelector('.replays')) drawReplays();
  } else if (type === 'replay') {
    if (!app.querySelector('.replays')) return;
    if (!msg.rec) { toast('That replay could not be opened.'); return replaysScreen(); }
    watchReplay(msg.rec);
  }
});

function replaysScreen() {
  replayList = null;
  show(`
    <section class="screen panel replays">
      <h2>Saved replays</h2>
      <div class="rp-usage muted"></div>
      <div class="rp-list"><p class="muted">Opening the archive…</p></div>
      <button class="slab small ghost-btn" data-back>Back</button>
    </section>`);
  on('[data-back]', () => menu());
  if (net.status !== 'online') app.querySelector('.rp-list').innerHTML = '<p class="muted">You\'re offline. Replays are kept on the server, so they show up once you\'re connected.</p>';
  else if (!net.me?.canSave) app.querySelector('.rp-list').innerHTML = '<p class="muted">Replays are saved to your Discord account. Open the game inside Discord to save and watch them.</p>';
  else send('replay_list');
}
const whenText = (ms) => {
  const d = new Date(ms);
  const days = Math.floor((Date.now() - ms) / 86400000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return days < 1 && d.getDate() === new Date().getDate() ? `Today ${time}` : days < 7 ? `${d.toLocaleDateString([], { weekday: 'short' })} ${time}` : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
function replayOutcome(r) {
  if (r.won === true) return '<b class="rp-out win">Won</b>';
  if (r.won === false) return '<b class="rp-out loss">Lost</b>';
  if (r.teamTotals) return '<b class="rp-out">Tie</b>';
  if (r.place) return `<b class="rp-out ${r.place === 1 ? 'win' : ''}">${ordinal(r.place)} of ${r.of}</b>`;
  return '';
}
function drawReplays() {
  const box = app.querySelector('.rp-list');
  if (!box || !replayList) return;
  const { items, count, limit, premium } = replayList;
  app.querySelector('.rp-usage').innerHTML = premium
    ? `<b class="rp-prem">${net.me?.owner ? 'Creator' : 'Premium'}</b> · ${count} saved · unlimited slots`
    : `${count} / ${limit} slots used${count >= limit ? ' · delete one to save another' : ''}`;
  if (!items.length) { box.innerHTML = '<p class="muted">Nothing saved yet. Finish any game and press <b>Save replay</b> on the results screen.</p>'; return; }
  box.innerHTML = items.map((r) => `
    <article class="rp-card" data-id="${r.id}">
      <div class="rp-head">
        <b class="rp-name">${esc(r.name)}</b>
        <button class="rp-ico" data-rename aria-label="Rename" title="Rename">✎</button>
        <button class="rp-ico" data-del aria-label="Delete" title="Delete">🗑</button>
      </div>
      <div class="rp-meta">${r.name === r.label ? '' : `<span>${esc(r.label || '')}</span>`}<span>${whenText(r.at)}</span>${replayOutcome(r)}</div>
      <div class="rp-players">${r.players.map((p) => `<span class="rp-p${p.me ? ' me' : ''}">${av(p)}<i>${esc(p.name)}</i><b>${fmt(p.score)}</b></span>`).join('')}</div>
      <button class="slab small rp-watch-btn" data-watch>Watch</button>
    </article>`).join('');
  decorateButtons(box);
  const idOf = (el) => Number(el.closest('.rp-card').dataset.id);
  on('[data-watch]', (_e, b) => { b.disabled = true; loading('Unrolling the scroll…'); app.firstElementChild.classList.add('replays'); send('replay_get', { id: idOf(b) }); }, box);
  on('[data-del]', (_e, b) => {
    if (b.dataset.sure) return send('replay_delete', { id: idOf(b) });
    b.dataset.sure = '1'; b.textContent = 'Delete?'; b.classList.add('sure');
    setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '🗑'; b.classList.remove('sure'); } }, 3000);
  }, box);
  on('[data-rename]', (_e, b) => {
    const card = b.closest('.rp-card');
    const nameEl = card.querySelector('.rp-name');
    if (card.querySelector('input')) return;
    const inp = document.createElement('input');
    inp.className = 'rp-rename'; inp.maxLength = 40; inp.value = nameEl.textContent;
    nameEl.replaceWith(inp);
    inp.focus(); inp.select();
    let sent = false;
    const done = (save) => { if (sent) return; sent = true; const v = inp.value.trim(); if (save && v && v !== nameEl.textContent) send('replay_rename', { id: idOf(b), name: v }); else inp.replaceWith(nameEl); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); };
    inp.onblur = () => done(true);
  }, box);
}
async function watchReplay(rec) {
  await loadDict();
  const o = { myId: net.me?.id, onExit: () => replaysScreen() };
  if (rec.game === 'connect') playConnectReplay(app, rec, dict, o);
  else playReplay(app, rec, dict, dictList, o);
}

// ---------- multiplayer ----------
let lobbyFilter = 'all';
let lobbyPoll = null;
const TEAM = { A: { name: 'Team Sun', icon: '☀', cls: 'sun' }, B: { name: 'Team Moon', icon: '☾', cls: 'moon' } };
const isTeam = (mode) => mode === 'team-same' || mode === 'team-split' || mode === 'endless-team' || mode === 'turns-team';
const isEndless = (mode) => mode === 'endless' || mode === 'endless-team';
const isTurns = (mode) => mode === 'turns' || mode === 'turns-team';
const TURN_MAX = 4;
const CN_MAX = 6;
const isConnectSt = (st) => st?.game === 'connect';
const roomCap = (st) => (isConnectSt(st) ? CN_MAX : isTurns(st.mode) ? TURN_MAX : MAX_PLAYERS);
// The host picks independent things; the server still gets one mode name + a split flag.
const modeParts = (st) => ({
  team: isTeam(st.mode), kind: isTurns(st.mode) ? 'turns' : isEndless(st.mode) ? 'endless' : 'classic',
  split: st.mode === 'team-split' || (isTeam(st.mode) && !isTurns(st.mode) && !!st.split),
});
const composeMode = ({ team, kind, split }) => ({
  mode: kind === 'turns' ? (team ? 'turns-team' : 'turns') : kind === 'endless' ? (team ? 'endless-team' : 'endless') : team ? (split ? 'team-split' : 'team-same') : 'ffa',
  split: !!(team && split && kind === 'classic'),
});
const modeLabel = (st) => {
  if (isConnectSt(st)) return `Anubis Connect · ${st.cstyle === 'turns' ? 'Turn-based' : 'Race'}${st.cfixed ? ' · Set in stone' : ''}`;
  const p = modeParts(st);
  return `${p.team ? (st.ranked ? '2v2' : 'Teams') : 'Free-for-all'} · ${{ classic: 'Classic', endless: 'Dig Deeper', turns: 'Turn-based' }[p.kind]}${p.team && p.split ? ' · split boards' : ''}`;
};
const secsUntil = (serverMs) => Math.max(0, Math.ceil((toLocal(serverMs) - Date.now()) / 1000));

// Live "in Ns" labels: any element with data-until="<server ms>" counts down by itself.
setInterval(() => {
  app.querySelectorAll('[data-until]').forEach((el) => { el.textContent = `${secsUntil(Number(el.dataset.until))}s`; });
}, 250);

// ---------- multiplayer hub: real lobbies through the relay ----------
function lobbyItems() {
  if (lobbyFilter === 'friends') return '<li class="empty">Friends filter needs Discord to approve the friends-list permission. For now, share your lobby code.</li>';
  if (!net.lobbies.length) return `<li class="empty">${net.status === 'online' ? 'No public lobbies right now. Create one!' : 'Waiting for connection…'}</li>`;
  return net.lobbies.map((l) => `
    <li>
      <span class="avs">${l.players.slice(0, 4).map((p) => av(p)).join('')}</span>
      <span class="info"><b>${esc(l.name)}</b><small>${l.players.length}/${roomCap(l)} · ${modeLabel(l)}${isTurns(l.mode) || isConnectSt(l) ? '' : ` · ${l.duration}s`}${l.phase !== 'lobby' ? ' · in a match' : ''}</small></span>
      <button class="join" data-lobby="${l.code}" ${l.players.length >= roomCap(l) ? 'disabled' : ''}>Join</button>
    </li>`).join('');
}
function refreshLobbyList() {
  const ul = app.querySelector('.multi .lobby-list');
  if (!ul) return;
  ul.innerHTML = lobbyItems();
  on('[data-lobby]', (_e, b) => enterRoom(`code:${b.dataset.lobby}`), ul);
}
function multiMenu() {
  stopRoom();
  if (net.status === 'online') send('list');
  const online = net.status === 'online';
  show(`
    <section class="screen panel multi">
      <h2>Multiplayer</h2>
      <div class="net-pill ${online ? 'on' : ''}">${online ? `Online as <b>${esc(net.me?.name || myName())}</b>` : `Connecting to the lobby server… (try ${net.attempts}${net.error ? `, ${esc(net.error)}` : ''}${inDiscord ? `, Discord login: ${discord.status}` : ''})`}</div>
      <div class="ranked-box">
        <div class="rb-head"><b>Ranked</b><small>Only ranked matches change Elo</small></div>
        <div class="mp-actions">
          <button class="slab" data-queue="ffa" ${online ? '' : 'disabled'}><span>Ranked FFA</span><small>Solo · ${fmt(profile.elo)} · ${tierOf(profile.elo)}</small></button>
          <button class="slab" data-party ${online ? '' : 'disabled'}><span>Ranked 2v2</span><small>${net.party?.members.length > 1 ? 'In a duo · ' : ''}${fmt(profile.elo2)} · ${tierOf(profile.elo2)}</small></button>
        </div>
      </div>
      <div class="mp-actions">
        <button class="slab" data-create ${online ? '' : 'disabled'}>Create lobby</button>
        <button class="slab" data-call ${online ? '' : 'disabled'}>Voice call room</button>
      </div>
      <div class="join-row">
        <input class="code-input" maxlength="4" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false" data-code>
        <button class="slab small" data-join ${online ? '' : 'disabled'}>Join</button>
      </div>
      <p class="join-err"></p>
      <div class="list-head"><h3>Open lobbies</h3>
        <div class="seg">${['all', 'friends'].map((f) => `<button data-filter="${f}" class="${lobbyFilter === f ? 'on' : ''}">${f === 'all' ? 'All' : 'Friends'}</button>`).join('')}</div>
      </div>
      <ul class="lobby-list">${lobbyItems()}</ul>
      <button class="slab small ghost-btn" data-menu>Back</button>
    </section>`);
  const code = app.querySelector('[data-code]');
  const err = app.querySelector('.join-err');
  code.addEventListener('input', () => {
    code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    err.textContent = '';
  });
  const tryJoin = () => {
    if (code.value.length !== 4) { err.textContent = 'Codes are 4 letters'; return; }
    enterRoom(`code:${code.value}`);
  };
  code.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryJoin(); });
  on('[data-join]', tryJoin);
  on('[data-filter]', (_e, b) => { lobbyFilter = b.dataset.filter; multiMenu(); });
  on('[data-lobby]', (_e, b) => enterRoom(`code:${b.dataset.lobby}`));
  on('[data-queue]', (_e, b) => queueScreen(b.dataset.queue));
  on('[data-party]', () => partyScreen());
  on('[data-create]', () => { clearInterval(lobbyPoll); createPick(); });
  on('[data-call]', () => enterRoom(`call:${inDiscord && discord.instanceId ? discord.instanceId : 'local-test'}`));
  on('[data-menu]', () => { clearInterval(lobbyPoll); menu(); });
  // keep the list fresh while this screen is open
  clearInterval(lobbyPoll);
  lobbyPoll = setInterval(() => {
    if (!app.querySelector('.multi')) return clearInterval(lobbyPoll);
    send('list');
  }, 4000);
}

// ---------- ranked queue ----------
function queueScreen(mode, alreadyQueued = false) {
  clearInterval(lobbyPoll);
  stopRoom();
  leaveRoom();
  const need = mode === 'team' ? 4 : 2;
  const since = Date.now();
  show(`
    <section class="screen panel lobby queue">
      <h2>Ranked ${mode === 'team' ? '2v2' : 'Free-for-all'}</h2>
      <div class="queue-spin">${logo()}</div>
      <p class="muted">${mode === 'team' && net.party?.members.length > 1 ? `Searching as a duo with <b>${esc(net.party.members.find((m) => m.id !== net.me?.id)?.name || 'your friend')}</b>…` : `Finding tomb raiders near <b>${fmt(mode === 'team' ? profile.elo2 : profile.elo)}</b> Elo…`}</p>
      <div class="queue-count"><b class="qn">${mode === 'team' && net.party?.members.length > 1 ? 2 : 1}</b> / ${need} needed · <span class="qt">0:00</span></div>
      <div class="note">${mode === 'team'
        ? 'Duos face other duos first; after 30s a duo can face two solo players. Solo players are teamed up by Elo.'
        : 'Matches start with 2–8 players. More players = longer wait, bigger Elo swings.'} Bots never play ranked.</div>
      <button class="slab small ghost-btn" data-cancel>Cancel</button>
    </section>`);
  attachRoomHandler((type, msg) => {
    if (type === 'queue' && msg.mode) {
      const n = app.querySelector('.qn');
      if (n) n.textContent = msg.waiting;
    }
    if (type === 'queue' && !msg.mode && !msg.matched && mode === 'team' && app.querySelector('.queue')) partyScreen(); // leader cancelled
  });
  const tick = setInterval(() => {
    const t = app.querySelector('.qt');
    if (!t) return clearInterval(tick);
    const s = Math.floor((Date.now() - since) / 1000);
    t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }, 500);
  loadDict().then(() => { if (!alreadyQueued) send('queue', { mode }); });
  on('[data-cancel]', () => { send('unqueue'); stopRoom(); mode === 'team' ? partyScreen() : multiMenu(); });
}

// ---------- 2v2 party: bring a friend, or queue alone for a random teammate ----------
function partyScreen() {
  clearInterval(lobbyPoll);
  stopRoom();
  const draw = () => {
    if (!app.querySelector('.party-screen')) return;
    const party = net.party;
    const members = party?.members || [{ id: net.me?.id, name: net.me?.name || myName(), avatar: profile.avatar, elo2: profile.elo2 }];
    const leader = !party || party.leaderId === net.me?.id;
    const full = members.length >= 2;
    const inCall = (discord.participants || []).filter((u) => `d${u.id}` !== net.me?.id && !members.some((m) => m.id === `d${u.id}`));
    app.querySelector('.party-body').innerHTML = `
      <ul class="players">
        ${members.map((m) => `<li>${av(m)}<span>${esc(m.name)}${m.id === net.me?.id && m.name !== 'You' ? ' <i class="you">(you)</i>' : ''}</span><em>${fmt(m.elo2 || 1000)} · 2v2</em></li>`).join('')}
        ${full ? '' : '<li class="empty"><span class="av"></span><span>Teammate slot: invite a friend or queue solo</span></li>'}
      </ul>
      ${full ? '' : `
        <div class="invite-box">
          <h4>Invite a friend</h4>
          ${inDiscord ? '<button class="slab small" data-dinvite>Send a Discord invite</button>' : ''}
          ${inCall.length ? `<div class="in-call"><small>In this call</small>${inCall.map((u) => `<button class="mini-btn" data-invite="d${u.id}">${esc(discordName(u))} · Invite</button>`).join('')}</div>` : ''}
          <div class="code-share">${party ? `<small>Party code</small><b>${party.code}</b>` : '<button class="mini-btn" data-mkcode>Get a party code</button>'}</div>
          <div class="join-row"><input class="code-input" maxlength="4" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false" data-pcode><button class="slab small" data-pjoin>Join</button></div>
          <p class="join-err"></p>
        </div>`}
      <div class="btn-row">
        ${leader
          ? `<button class="slab small" data-go2>${full ? 'Find a match as a duo' : 'Queue solo (random teammate)'}</button>`
          : `<span class="wait">${esc(members[0].name)} (party leader) starts the search.</span>`}
        ${party ? '<button class="slab small ghost-btn" data-pleave>Leave party</button>' : ''}
      </div>`;
    decorateButtons(app);
    const code = app.querySelector('[data-pcode]');
    code?.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
    on('[data-pjoin]', () => { if (code.value.length === 4) send('party_join', { code: code.value }); });
    on('[data-mkcode]', () => send('party_create'));
    on('[data-invite]', (_e, b) => send('party_invite', { userId: b.dataset.invite }));
    on('[data-dinvite]', async () => {
      send('party_create'); // so the friend who opens the invite is offered this party
      try { await discord.sdk?.commands.openInviteDialog(); } catch (e) { toast(`Couldn't open Discord's invite: ${e.message || e}`); }
    });
    on('[data-go2]', () => queueScreen('team'));
    on('[data-pleave]', () => send('party_leave'));
  };
  show(`
    <section class="screen panel lobby party-screen">
      <h2>Ranked 2v2</h2>
      <p class="muted">Bring a friend as your teammate, or queue solo to be paired with someone near your 2v2 Elo.</p>
      <div class="party-body"></div>
      <button class="slab small ghost-btn" data-back>Back</button>
    </section>`);
  if (pendingInvite && !net.party) setTimeout(() => pendingInvite && showInvite(pendingInvite), 300);
  attachRoomHandler((type, msg) => {
    if (type === 'party') draw();
    if (type === 'queue' && msg.mode === 'team' && !app.querySelector('.queue')) queueScreen('team', true); // leader started the search
    if (type === 'error') { const e = app.querySelector('.join-err'); if (e) e.textContent = msg.msg; }
  });
  draw();
  on('[data-back]', () => { stopRoom(); multiMenu(); });
}

// ---------- live room controller ----------
// One screen per room phase. The server decides the phase; this just draws it.
let rejoining = false;
const ctl = { unsub: null, roundKey: null, round: null, board: null, myResult: null, waiting: false, queueMode: null };

function stopRoom() {
  ctl.unsub?.();
  ctl.unsub = null;
  ctl.round?.destroy();
  ctl.round = null;
  ctl.roundKey = null;
  ctl.waiting = false;
  clearInterval(ctl.cnTick);
}

function attachRoomHandler(extra) {
  ctl.unsub?.();
  ctl.unsub = onNet((type, msg) => {
    extra?.(type, msg);
    if (type === 'error') {
      if (!net.room && rejoining) { rejoining = false; forgetRoom(); stopRoom(); menu(); toast('That game has ended.'); return; }
      if (!net.room) { stopRoom(); multiMenu(); setTimeout(() => { const e = app.querySelector('.join-err'); if (e) e.textContent = msg.msg; }, 0); }
      else toast(msg.msg);
      return;
    }
    if (type === 'kicked') { stopRoom(); multiMenu(); const e = app.querySelector('.join-err'); if (e) e.textContent = msg.msg; return; }
    if (type === 'scores') return drawLiveScores();
    if (type === 'tdrag') { ctl.round?.showRemoteDrag?.(msg.tileId, msg.x, msg.y, msg.end); return; }
    if (type === 'tmove_rej') { ctl.round?.rejectMove?.(); toast(msg.why); return; }
    if (type === 'ctrace') { if (msg.by !== net.me?.id) ctl.round?.showRemotePath?.(msg.path); return; }
    if (type === 'csync') { if (ctl.round?.restore && !ctl.round.opts.sendAct && Array.isArray(msg.log) && msg.log.length !== ctl.round.game.log.length) ctl.round.restore(msg.log); return; }
    if (type === 'cact_rej') { // shared board: put it back; race: our board and the server's disagree, take the server's
      if (ctl.round?.opts?.sendAct) ctl.round.rejectAct(msg.why); else { toast(msg.why); send('csync'); }
      return;
    }
    if (type === 'mlog_sync') { ctl.resyncMoves?.(msg.round, msg.have); return; }
    if (type === 'teamword') {
      if (ctl.round && net.room?.match?.round === msg.round) ctl.round.addTeamWord(msg.text, msg.points, msg.name);
      return;
    }
    if (type === 'room' && msg) { rejoining = false; renderRoom(msg, net.me?.id); }
  });
}

function toast(text) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// Creating a lobby starts with one choice: which game the room plays.
const miniGrid = (letters) => `<span class="gc-grid">${[...letters].map((c) => `<i>${c}</i>`).join('')}</span>`;
function createPick() {
  show(`
    <section class="screen panel create-pick">
      <h2>Create a lobby</h2>
      <p class="muted">Which game is this room playing? As host you can switch between matches.</p>
      <div class="game-cards">
        <button class="game-card" data-g="match">${logo('small')}<b>Anubis Match</b><small>Drag stones around the board to build words across and down. Timed rounds, Dig Deeper or turn-based.</small></button>
        <button class="game-card" data-g="connect">${miniGrid('ANUBISWORD')}<b>Anubis Connect</b><small>Trace words through touching stones. Collect ankhs and spend them on powers. Race or turn-based.</small></button>
      </div>
      <button class="slab small ghost-btn" data-back>Back</button>
    </section>`);
  on('[data-g]', (_e, b) => enterRoom(null, { create: true, game: b.dataset.g }));
  on('[data-back]', () => multiMenu());
}

function enterRoom(key, { create = false, game = 'match' } = {}) {
  clearInterval(lobbyPoll);
  stopRoom();
  loading(create ? 'Building your tomb…' : 'Entering the tomb…');
  attachRoomHandler();
  loadDict().then(() => {
    if (create) send('create', { public: true, duration: settings.duration, game });
    else joinRoom(key);
    if (net.room && net.room.key === key) renderRoom(net.room, net.me?.id);
  });
}

function leave() {
  leaveRoom();
  stopRoom();
  multiMenu();
}

const roomPlayers = (room) => room.players;

function renderRoom(room, myId) {
  if (!dict) return; // dictionary still loading; enterRoom re-renders after
  const isHost = !room.ranked && room.hostId === myId;
  if (room.phase === 'lobby') return roomLobby(room, isHost, myId);
  if (room.phase === 'playing') return roomPlaying(room, myId);
  if (room.phase === 'between') return roomBetween(room, isHost, myId);
  if (room.phase === 'final') return roomFinal(room, isHost, myId);
}

const roomTitle = (room, host) => (room.ranked ? `Ranked ${isTeam(room.settings.mode) ? '2v2' : 'match'}` : room.call ? 'Voice call room' : `${esc(host?.name || 'Someone')}'s tomb`);

const sandCount = (v) => (v === false ? 0 : v === true || v == null ? 2 : Number(v));

function playerRow(p, room, isHost, myId) {
  const tag = room.ranked ? `<em>${fmt((isTeam(room.settings.mode) ? p.elo2 : p.elo) || 1000)} Elo</em>`
    : p.id === room.hostId ? '<em>Host</em>' : p.bot ? '<em class="bot">Bot</em>' : p.online ? '<em class="ready">Ready</em>' : '<em class="spec">Away</em>';
  const move = isHost && isTeam(room.settings.mode) && p.id !== myId
    ? `<button class="kick" data-move="${esc(p.id)}" data-to="${p.team === 'A' ? 'B' : 'A'}" aria-label="Move to other team">⇄</button>` : '';
  const kick = isHost && p.id !== myId ? `<button class="kick" data-kick="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button>` : '';
  return `<li>${av(p)}<span>${esc(p.name)}${p.id === myId ? ' <i class="you">(you)</i>' : ''}</span>${tag}${move}${kick}</li>`;
}

function roomLobby(room, isHost, myId) {
  ctl.round?.destroy(); ctl.round = null; ctl.roundKey = null;
  const players = roomPlayers(room);
  const host = players.find((p) => p.id === room.hostId);
  const cn = isConnectSt(room.settings);
  const team = isTeam(room.settings.mode) && !cn;
  const me = players.find((p) => p.id === myId);
  const slots = (n) => Array.from({ length: Math.max(0, n) }, () => '<li class="empty"><span class="av"></span><span>Open slot</span></li>').join('');
  const list = team
    ? `<div class="teams">${['A', 'B'].map((t) => {
      const ps = players.filter((p) => p.team === t);
      return `<div class="team-col ${TEAM[t].cls}">
          <h4>${TEAM[t].icon} ${TEAM[t].name} <small>${ps.length}</small></h4>
          <ul class="players">${ps.map((p) => playerRow(p, room, isHost, myId)).join('') || '<li class="empty"><span>Nobody yet</span></li>'}</ul>
          ${!room.ranked && me && me.team !== t ? `<button class="mini-btn" data-myteam="${t}">Join ${TEAM[t].name}</button>` : ''}
        </div>`;
    }).join('')}</div>`
    : `<ul class="players">${players.map((p) => playerRow(p, room, isHost, myId)).join('')}${room.ranked ? '' : slots(roomCap(room.settings) - players.length)}</ul>`;
  const turns = isTurns(room.settings.mode) && !cn;
  const st = room.settings;
  const gameRow = `<div class="row-len"><small>Game</small><div class="seg game-seg"><button data-game="match" class="${cn ? '' : 'on'}">Anubis Match</button><button data-game="connect" class="${cn ? 'on' : ''}">Anubis Connect</button></div></div>`;
  show(`
    <section class="screen panel lobby">
      <h2>${roomTitle(room, host)}</h2>
      ${room.ranked ? `<p class="muted">${modeLabel(room.settings)} · rated · starts in <b data-until="${room.autoAt}">${secsUntil(room.autoAt)}s</b></p>`
        : room.call ? '<p class="muted">Everyone in this call who opens the game lands here automatically.</p>'
        : `<div class="code-badge"><small>Code</small><b>${room.code}</b></div><p class="muted">Friends type this code under Multiplayer → Join.</p>`}
      <div class="count">${players.length}/${roomCap(room.settings)} · ${modeLabel(room.settings)}${team ? ` · ${players.filter((p) => p.team === 'A').length}v${players.filter((p) => p.team === 'B').length}` : ''}${room.ranked ? '' : ' · Casual (no Elo)'}</div>
      ${turns ? `<p class="muted">${st.perTurn} ${st.perTurn === 1 ? 'move' : 'moves'} a turn · ${st.turnsEach} turns each · ${st.clock ? `${st.clock}s turn clock` : 'no turn clock'}${st.fresh ? ' · fresh stones' : ''}</p>` : ''}
      ${cn ? `<p class="muted">${connectSummary(st)}</p>` : ''}
      ${!room.ranked && !cn && (room.settings.combos === false || room.settings.scarab === false) ? `<p class="muted">${[room.settings.combos === false && 'Combos off', room.settings.scarab === false && 'Golden scarab off'].filter(Boolean).join(' · ')}</p>` : ''}
      ${list}
      ${isHost && cn ? connectHostPanel(room, players, gameRow) : isHost ? `
        <div class="host-panel">
          ${room.ranked ? '' : gameRow}
          ${(() => {
            const mp = modeParts(room.settings);
            return `
          <div class="row-len"><small>Players</small><div class="seg"><button data-mp-team="0" class="${mp.team ? '' : 'on'}">Free-for-all</button><button data-mp-team="1" class="${mp.team ? 'on' : ''}">Teams</button></div></div>
          <div class="row-len"><small>Game mode</small><div class="seg">${[['classic', 'Classic'], ['endless', 'Dig Deeper'], ['turns', 'Turn-based']].map(([k, l]) => `<button data-mp-kind="${k}" class="${mp.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          ${mp.team && mp.kind === 'classic' ? `<div class="row-len"><small>Boards</small><div class="seg"><button data-mp-split="0" class="${mp.split ? '' : 'on'}">Same board</button><button data-mp-split="1" class="${mp.split ? 'on' : ''}">Split boards</button></div></div>` : ''}`;
          })()}
          ${room.call ? '' : `<div class="row-len"><small>Lobby</small><div class="seg"><button data-pub="1" class="${room.settings.public ? 'on' : ''}">Public</button><button data-pub="0" class="${room.settings.public ? '' : 'on'}">Code only</button></div></div>`}
          ${isEndless(room.settings.mode) ? '<div class="note">Dig Deeper is one long survival round: the highest score when everyone\'s sand has run out wins.</div>' : ''}
          ${turns ? `<div class="note">Turn-based: up to ${TURN_MAX} players share ONE board and take turns. Any word your move creates scores for you, and each word scores only once per game.</div>
          <div class="row-len"><small>Moves per turn</small><div class="seg">${[2, 3, 4, 5].map((n) => `<button data-tset="perTurn" data-v="${n}" class="${st.perTurn === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="row-len"><small>Turns each</small><div class="seg">${[4, 6, 8, 10].map((n) => `<button data-tset="turnsEach" data-v="${n}" class="${st.turnsEach === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>
          <div class="row-len"><small>Turn clock</small><div class="seg">${[0, 30, 60].map((n) => `<button data-tset="clock" data-v="${n}" class="${st.clock === n ? 'on' : ''}">${n ? `${n}s` : 'Off'}</button>`).join('')}</div></div>
          <div class="row-len"><small>Fresh stones</small><div class="seg"><button data-tfresh="0" class="${st.fresh ? '' : 'on'}">Off</button><button data-tfresh="1" class="${st.fresh ? 'on' : ''}">On</button></div></div>` : ''}
          <div class="row-len"${isEndless(room.settings.mode) || turns ? ' style="display:none"' : ''}><small>Round length</small><div class="seg">${[60, 90, 120].map((d) => `<button data-dur="${d}" class="${room.settings.duration === d ? 'on' : ''}">${d}s</button>`).join('')}</div></div>
          <div class="row-len"><small>Combos</small><div class="seg"><button data-opt="combos" data-v="1" class="${room.settings.combos !== false ? 'on' : ''}">On</button><button data-opt="combos" data-v="0" class="${room.settings.combos === false ? 'on' : ''}">Off</button></div></div>
          <div class="row-len"><small>Golden scarab</small><div class="seg"><button data-opt="scarab" data-v="1" class="${room.settings.scarab !== false ? 'on' : ''}">On</button><button data-opt="scarab" data-v="0" class="${room.settings.scarab === false ? 'on' : ''}">Off</button></div></div>
          <div class="row-len"><small>Buried stones</small><div class="seg">${[0, 1, 2, 3, 4].map((n) => `<button data-sand="${n}" class="${sandCount(room.settings.sand) === n ? 'on' : ''}">${n === 0 ? 'Off' : n}</button>`).join('')}</div></div>
          ${players.length < MAX_PLAYERS && !turns ? '<button class="mini-btn" data-addbot>🤖 Add bot</button>' : ''}
        </div>
        <div class="btn-row">
          <button class="slab small" data-start>${players.length < 2 ? 'Start solo test' : 'Start match'}</button>
          <button class="slab small ghost-btn" data-leave>Leave</button>
        </div>`
      : `${room.ranked ? '' : `${roomSettingsView(room)}<p class="muted">Waiting for <b>${esc(host?.name || 'the host')}</b> to start</p>`}
        <div class="btn-row"><button class="slab small ghost-btn" data-leave>Leave</button></div>`}
    </section>`, `lobby:${room.key}`);
  const setPart = (part, val) => send('settings', composeMode({ ...modeParts(room.settings), [part]: val }));
  on('[data-game]', (_e, b) => send('settings', { game: b.dataset.game }));
  on('[data-cset]', (_e, b) => send('settings', { [b.dataset.cset]: b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : /^\d+$/.test(b.dataset.v) ? Number(b.dataset.v) : b.dataset.v }));
  on('[data-mp-team]', (_e, b) => setPart('team', b.dataset.mpTeam === '1'));
  on('[data-mp-kind]', (_e, b) => setPart('kind', b.dataset.mpKind));
  on('[data-tset]', (_e, b) => send('settings', { [b.dataset.tset]: Number(b.dataset.v) }));
  on('[data-tfresh]', (_e, b) => send('settings', { fresh: b.dataset.tfresh === '1' }));
  on('[data-mp-split]', (_e, b) => setPart('split', b.dataset.mpSplit === '1'));
  on('[data-pub]', (_e, b) => send('settings', { public: b.dataset.pub === '1' }));
  on('[data-dur]', (_e, b) => send('settings', { duration: Number(b.dataset.dur) }));
  on('[data-sand]', (_e, b) => send('settings', { sand: Number(b.dataset.sand) }));
  on('[data-opt]', (_e, b) => send('settings', { [b.dataset.opt]: b.dataset.v === '1' }));
  on('[data-start]', () => send('start'));
  on('[data-how-connect]', () => howConnect(() => { if (net.room) renderRoom(net.room, net.me?.id); else multiMenu(); }));
  on('[data-addbot]', () => send('addbot'));
  on('[data-kick]', (_e, b) => send('kick', { id: b.dataset.kick }));
  on('[data-move]', (_e, b) => send('team', { id: b.dataset.move, team: b.dataset.to }));
  on('[data-myteam]', (_e, b) => send('team', { team: b.dataset.myteam }));
  on('[data-leave]', leave);
}

// ----- Anubis Connect: lobby settings -----
const connectSummary = (st) => `${st.crounds} ${st.cstyle === 'turns' ? 'rounds' : 'words each'} · ${st.cclock ? `${st.cclock}s ${st.cstyle === 'turns' ? 'turn clock' : 'per word'}` : 'no clock'} · ${st.cfixed ? 'board set in stone' : 'fresh stones'}`;
function connectHostPanel(room, players, gameRow) {
  const st = room.settings;
  const seg = (key, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button data-cset="${key}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const tb = st.cstyle === 'turns';
  return `
        <div class="host-panel">
          ${gameRow}
          <div class="row-len"><small>Game mode</small>${seg('cstyle', [['race', 'Race'], ['turns', 'Turn-based']], tb ? 'turns' : 'race')}</div>
          <div class="row-len"><small>Board</small>${seg('cfixed', [[false, 'Fresh stones'], [true, 'Set in stone']], !!st.cfixed)}</div>
          <div class="note">${tb
            ? `Turn-based: up to ${CN_MAX} players share ONE board and take turns, one word each per round. Everyone watches the word being traced.`
            : 'Race: everyone gets the same board and the same new stones, but plays their own copy at the same time. Same number of words each; highest total wins.'}
            ${st.cfixed ? ' <b>Set in stone:</b> the letters never change and each word can be carved only once.' : ' <b>Fresh stones:</b> used stones crumble and new ones drop in.'}</div>
          <div class="row-len"><small>${tb ? 'Rounds' : 'Words each'}</small>${seg('crounds', [[3, '3'], [5, '5'], [7, '7']], st.crounds)}</div>
          <div class="row-len"><small>${tb ? 'Turn clock' : 'Time per word'}</small>${seg('cclock', [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s']], st.cclock)}</div>
          <div class="row-len"><small>Buried stones</small><div class="seg">${[0, 1, 2, 3, 4].map((n) => `<button data-sand="${n}" class="${sandCount(st.sand) === n ? 'on' : ''}">${n === 0 ? 'Off' : n}</button>`).join('')}</div></div>
          ${room.call ? '' : `<div class="row-len"><small>Lobby</small><div class="seg"><button data-pub="1" class="${st.public ? 'on' : ''}">Public</button><button data-pub="0" class="${st.public ? '' : 'on'}">Code only</button></div></div>`}
        </div>
        <div class="btn-row">
          <button class="slab small" data-start>${players.length < 2 ? 'Start solo test' : 'Start match'}</button>
          <button class="slab small ghost-btn" data-how-connect>Rules</button>
          <button class="slab small ghost-btn" data-leave>Leave</button>
        </div>`;
}

// What the host has picked, for everyone else waiting in the lobby (read-only).
function roomSettingsView(room) {
  const st = room.settings;
  if (isConnectSt(st)) {
    const r = (label, value) => `<div class="sv-row"><small>${label}</small><b>${value}</b></div>`;
    const tb = st.cstyle === 'turns';
    return `<div class="room-settings">
    <h4>Room settings <small>set by the host</small></h4>
    ${r('Game', 'Anubis Connect')}
    ${r('Game mode', tb ? 'Turn-based' : 'Race')}
    ${r('Board', st.cfixed ? 'Set in stone' : 'Fresh stones')}
    ${r(tb ? 'Rounds' : 'Words each', st.crounds)}
    ${r(tb ? 'Turn clock' : 'Time per word', st.cclock ? `${st.cclock}s` : 'Off')}
    ${r('Buried stones', sandCount(st.sand) || 'Off')}
  </div>`;
  }
  const mp = modeParts(st);
  const turns = isTurns(st.mode);
  const row = (label, value) => `<div class="sv-row"><small>${label}</small><b>${value}</b></div>`;
  return `<div class="room-settings">
    <h4>Room settings <small>set by the host</small></h4>
    ${row('Game', 'Anubis Match')}
    ${row('Players', mp.team ? 'Teams' : 'Free-for-all')}
    ${row('Game mode', { classic: 'Classic', endless: 'Dig Deeper', turns: 'Turn-based' }[mp.kind])}
    ${mp.team && mp.kind === 'classic' ? row('Boards', mp.split ? 'Split boards' : 'Same board') : ''}
    ${turns ? row('Moves per turn', st.perTurn) + row('Turns each', st.turnsEach) + row('Turn clock', st.clock ? `${st.clock}s` : 'Off') + row('Fresh stones', st.fresh ? 'On' : 'Off') : ''}
    ${!turns && !isEndless(st.mode) ? row('Round length', `${st.duration}s`) : ''}
    ${row('Combos', st.combos === false ? 'Off' : 'On')}
    ${row('Golden scarab', st.scarab === false ? 'Off' : 'On')}
    ${row('Buried stones', sandCount(st.sand) || 'Off')}
  </div>`;
}

function liveScoresNow() {
  const scores = { ...net.scores };
  if (ctl.round && net.me) scores[net.me.id] = Math.max(scores[net.me.id] || 0, ctl.round.score);
  return scores;
}

function drawLiveScores() {
  const el = app.querySelector('.live');
  const room = net.room;
  if (!el || !room) return;
  const scores = liveScoresNow();
  const sorted = [...room.players].sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0));
  const chip = (p, i) => `<span class="live-p${p.id === net.me?.id ? ' me' : ''}${p.spectating || p.out ? ' spec' : ''}${p.team ? ` t-${TEAM[p.team].cls}` : ''}">${i === 0 && scores[p.id] > 0 && !p.team ? nemes('tiny') : ''}${av(p)}<b>${fmt(scores[p.id] || 0)}</b></span>`;
  if (room.match && isTeam(room.match.mode)) {
    const sum = (t) => room.players.filter((p) => p.team === t).reduce((a, p) => a + (scores[p.id] || 0), 0);
    el.innerHTML = `<div class="team-bar"><span class="sun">☀ ${fmt(sum('A'))}</span><i>vs</i><span class="moon">☾ ${fmt(sum('B'))}</span></div>${sorted.map(chip).join('')}`;
  } else {
    el.innerHTML = sorted.map(chip).join('');
  }
}

function roomPlaying(room, myId) {
  const m = room.match;
  if (m.cn) return connectPlaying(room, myId);
  if (m.tb) return turnsPlaying(room, myId);
  const key = `${m.seed}:${m.round}`;
  const mine = room.players.find((p) => p.id === myId);
  if (ctl.roundKey === key) {
    // same round still going: just refresh the scoreboard (someone spectated, joined, left…)
    if (ctl.waiting) drawWaiting(room);
    else drawLiveScores();
    return;
  }
  ctl.round?.destroy();
  ctl.roundKey = key;
  ctl.waiting = false;
  ctl.myResult = null;
  ctl.board = generateBoard(boardSeed(m, mine?.team), dict, dictList);
  const sendScore = () => {}; // scores come from the server's replay of our moves
  // Timed rounds: moves go to the server in small batches; it replays them for the real score.
  const moveLog = [];
  let movesSent = 0;
  const flushMoves = () => {
    if (movesSent >= moveLog.length) return;
    if (send('mlog', { round: m.round, from: movesSent, moves: moveLog.slice(movesSent, movesSent + 200) })) movesSent = Math.min(moveLog.length, movesSent + 200);
  };
  const flushTimer = setInterval(() => { if (ctl.roundKey !== key) return clearInterval(flushTimer); flushMoves(); }, 700);
  let finalMsg = null;
  ctl.resyncMoves = (round, have) => {
    if (round !== m.round) return;
    movesSent = Math.min(have, moveLog.length);
    while (moveLog.length - movesSent > 200) { const before = movesSent; flushMoves(); if (movesSent === before) return; } // stay under the message size limit
    if (finalMsg) send('final', { ...finalMsg, from: movesSent, moves: moveLog.slice(movesSent) });
    else flushMoves();
  };
  const team = isTeam(m.mode);
  const where = room.ranked ? 'Ranked' : room.call ? 'Call room' : `Lobby ${room.code}`;
  const round = new Round(app, ctl.board, dict, {
    duration: m.duration || ENDLESS.maxSecs,
    sand: sandCount(m.sand),
    combos: m.combos !== false,
    scarab: m.scarab !== false,
    endless: isEndless(m.mode),
    label: `${team && mine?.team ? `${TEAM[mine.team].icon} ${TEAM[mine.team].name}` : where} · ${isEndless(m.mode) ? 'Dig Deeper' : `Tomb ${m.round}/${m.rounds}`}`,
    liveSlot: true,
    allowSpectate: !room.ranked,
    onSpectate: () => send('spectate'),
    onScore: (sc) => { sendScore(sc); drawLiveScores(); },
    onMove: (entry) => { moveLog.push(entry); },
    onWord: (rec) => { if (team) send('word', { round: m.round, text: rec.text, points: rec.points }); },
    onQuit: leave,
    onFinish: (res) => {
      ctl.myResult = res;
      finalMsg = {
        round: m.round, total: res.total,
        top: res.words.slice(0, 3).map((w) => ({ text: w.text, points: w.points })),
        words: res.words.filter((w) => w.points > 0).map((w) => ({ text: w.text, points: w.points })),
        depth: res.depth || null, survived: res.survived || null,
      };
      send('final', { ...finalMsg, from: movesSent, moves: moveLog.slice(movesSent) });
    },
    onEnd: () => {
      ctl.round = null;
      ctl.waiting = true;
      if (net.room?.phase === 'playing' && net.room.match.round === m.round) drawWaiting(net.room);
      else if (net.room) renderRoom(net.room, net.me?.id);
    },
  });
  ctl.round = round;
  ctl.lastRound = round;
  if (mine?.spectating) round.spectate();
  round.start(toLocal(m.startAt));
  drawLiveScores();
}

// ---------- turn-based PvP: one shared board, the server owns it ----------
function turnsPlaying(room, myId) {
  const m = room.match;
  const key = `${m.seed}:turns`;
  if (ctl.roundKey !== key || !ctl.round) {
    ctl.round?.destroy();
    ctl.roundKey = key;
    ctl.waiting = false;
    ctl.myResult = null;
    ctl.board = generateBoard(boardSeed(m), dict, dictList);
    const nameOf = (id) => net.room?.players.find((p) => p.id === id)?.name || 'Someone';
    const tbNow = () => net.room?.match?.tb;
    let lastDrag = 0;
    const where = room.call ? 'Call room' : `Lobby ${room.code}`;
    ctl.round = new MovesRound(app, ctl.board, dict, {
      turns: true,
      myKey: myId,
      sand: sandCount(m.sand),
      combos: m.combos !== false,
      scarab: m.scarab !== false,
      fresh: !!m.tb.cfg.fresh,
      label: `${where} · Turn-based`,
      liveSlot: true,
      nameOf,
      canMove: () => { const tb = tbNow(); return !!tb && tb.active === net.me?.id && tb.movesLeft > 0 && serverNow() >= tb.startAt; },
      sendMove: (tileId, x, y, n) => send('tmove', { tileId, x, y, n }),
      onDrag: (tileId, x, y, end) => {
        const t = Date.now();
        if (!end && t - lastDrag < 40) return;
        lastDrag = t;
        if (tbNow()?.active === net.me?.id) send('tdrag', { tileId, x, y, end });
      },
      movesInfo: () => {
        const tb = tbNow();
        if (!tb?.active) return { left: 0, of: 1, text: '…' };
        const mine = tb.active === net.me?.id;
        return { left: tb.movesLeft, of: tb.cfg.perTurn, text: mine ? `Your turn · ${tb.movesLeft} left` : `${nameOf(tb.active)} · ${tb.movesLeft} left` };
      },
      onQuit: leave,
    });
    ctl.round.start(toLocal(m.startAt));
  }
  // Catch up on the move log: animate a few, replay a backlog silently (e.g. joining mid-game).
  const r = ctl.round;
  const log = m.tb.log;
  if (log.length < r.sim.moveNo) { ctl.roundKey = null; return turnsPlaying(room, myId); } // out of sync: rebuild
  const backlog = log.length - r.sim.moveNo;
  for (let i = r.sim.moveNo; i < log.length; i++) {
    const [tileId, x, y, by, turn] = log[i];
    if (backlog > 3) r.sim.move(tileId, x, y, by, turn);
    else r.applyMoveTurn(tileId, x, y, by, turn);
  }
  if (backlog > 3) r.redrawAll();
  r.drawMoves();
  drawTurnBar(room, myId);
}

function drawTurnBar(room, myId) {
  const el = app.querySelector('.live');
  const tb = room.match?.tb;
  if (!el || !tb) return;
  const players = room.players;
  const scores = tb.scores || {};
  const isHost = room.hostId === myId;
  const name = (id) => esc(players.find((p) => p.id === id)?.name || 'Someone');
  const chips = tb.order.map((id) => {
    const p = players.find((x) => x.id === id);
    if (!p) return '';
    const afk = tb.afk.includes(id);
    return `<span class="live-p${id === myId ? ' me' : ''}${id === tb.active ? ' active' : ''}${afk || !p.online ? ' spec' : ''}${p.team ? ` t-${TEAM[p.team].cls}` : ''}">${av(p)}<b>${fmt(scores[id] || 0)}</b>${afk ? '<small>away</small>' : ''}</span>`;
  }).join('');
  let teamBar = '';
  if (isTeam(room.match.mode)) {
    const sum = (t) => players.filter((p) => p.team === t).reduce((a, p) => a + (scores[p.id] || 0), 0);
    teamBar = `<div class="team-bar"><span class="sun">☀ ${fmt(sum('A'))}</span><i>vs</i><span class="moon">☾ ${fmt(sum('B'))}</span></div>`;
  }
  const turnOf = `Turn ${Math.min(tb.turnNo + 1, tb.totalTurns)} of ${tb.totalTurns}`;
  const clock = tb.turnEndsAt ? ` · <b data-until="${tb.turnEndsAt}">${secsUntil(tb.turnEndsAt)}s</b>` : '';
  let status;
  if (tb.afk.includes(myId)) status = `<span>You were skipped for being away.</span><button class="mini-btn" data-tback>I'm back</button>`;
  else if (!tb.active) status = `<span>${serverNow() < tb.startAt ? 'Get ready…' : '…'}</span>`;
  else if (tb.active === myId) status = `<span class="your-turn">Your turn · ${tb.movesLeft} ${tb.movesLeft === 1 ? 'move' : 'moves'} left${clock}</span><button class="mini-btn" data-tend>End turn</button>`;
  else status = `<span><b>${name(tb.active)}</b> is moving · ${tb.movesLeft} left${clock}</span>${isHost && !tb.cfg.clock ? '<button class="mini-btn" data-tskip>Skip turn</button>' : ''}`;
  el.innerHTML = `${teamBar}<div class="turn-chips">${chips}</div><div class="turn-status"><small>${turnOf}</small>${status}</div>`;
  on('[data-tend]', () => send('tend'), el);
  on('[data-tskip]', () => send('tskip'), el);
  on('[data-tback]', () => send('tback'), el);
}

// ---------- Anubis Connect multiplayer: the server owns every board ----------
function connectPlaying(room, myId) {
  const m = room.match, cn = m.cn;
  const key = `${m.seed}:cn`;
  const race = cn.style === 'race';
  const playing = cn.ids.includes(myId);
  if (ctl.roundKey !== key || (!ctl.round && !ctl.waiting)) {
    ctl.round?.destroy();
    clearInterval(ctl.cnTick);
    ctl.roundKey = key;
    ctl.waiting = false;
    ctl.myResult = null;
    ctl.board = null;
    if (race && !playing) { ctl.round = null; ctl.waiting = true; return connectWaiting(room); } // joined late: watch the scores
    const nameOf = (id) => net.room?.players.find((p) => p.id === id)?.name || 'Someone';
    const cnNow = () => net.room?.match?.cn;
    const started = () => serverNow() >= m.startAt;
    const where = room.call ? 'Call room' : `Lobby ${room.code}`;
    let lastTrace = 0, r = null;
    r = new ConnectRound(app, dict, {
      seed: cn.seed, rounds: cn.rounds, sand: cn.sand, fixed: cn.fixed, auto: race, me: myId, nameOf, liveSlot: true,
      label: `${where} · Connect ${race ? 'Race' : 'Turn-based'}`,
      canAct: () => { const c = cnNow(); if (!c || !playing || !started() || net.room?.phase !== 'playing') return false; return race ? !c.done[myId] : c.tb.active === myId; },
      ...(race
        ? { onAct: (_ev, a) => send('cact', { a }) } // our own board: play at once, tell the server
        : {
          sendAct: (a) => send('cact', { a, n: cnNow()?.tb.log.length }), // shared board: the server decides
          onTrace: (path) => {
            const t = Date.now();
            if (path.length && t - lastTrace < 60) return;
            lastTrace = t;
            if (cnNow()?.tb.active === myId) send('ctrace', { path });
          },
        }),
      roundInfo: () => {
        const g = r?.game;
        if (!g) return null;
        if (!race) return { left: Math.max(0, g.rounds - g.round + 1), of: g.rounds, text: g.over ? 'Done' : `Round ${g.round} of ${g.rounds}` };
        const total = m.duration * 1000;
        const left = Math.max(0, Math.min(total, toLocal(m.startAt) + total - Date.now()));
        return { left, of: total, text: g.over ? 'Done' : `Word ${Math.min(g.played + 1, g.rounds)} of ${g.rounds} · ${mmss(Math.ceil(left / 1000))}` };
      },
      onQuit: leave,
      onEnd: (res) => {
        ctl.myResult = res;
        ctl.round = null;
        ctl.waiting = true;
        if (net.room?.phase === 'playing') connectWaiting(net.room);
        else if (net.room) renderRoom(net.room, net.me?.id);
      },
    });
    ctl.round = r;
    r.countdown(toLocal(m.startAt));
    ctl.cnTick = setInterval(() => { if (ctl.round !== r) return clearInterval(ctl.cnTick); r.drawHud(); }, 500);
    if (race) send('csync'); // came back mid-race? the server sends what we already played
  }
  if (ctl.waiting) return connectWaiting(room);
  const r = ctl.round;
  if (cn.tb) { // shared board: catch up on what everyone did
    const log = cn.tb.log, have = r.game.log.length;
    if (log.length < have) { ctl.roundKey = null; return connectPlaying(room, myId); } // out of sync: rebuild
    const backlog = log.length - have;
    for (let i = have; i < log.length; i++) {
      const [a, by] = log[i];
      if (backlog > 3) r.game.act(a, by || 'server'); else r.applyAct(a, by || 'server');
    }
    if (backlog > 3) { r.pending = false; r.redrawAll(); }
    if (cn.tb.active === myId) r.showRemotePath([]);
  }
  r.drawHud();
  drawConnectBar(room, myId);
}

function drawConnectBar(room, myId) {
  const el = app.querySelector('.live');
  const cn = room.match?.cn;
  if (!el || !cn) return;
  const players = room.players;
  const name = (id) => esc(players.find((p) => p.id === id)?.name || 'Someone');
  const scores = cn.scores || {};
  const chip = (id, extra = '') => {
    const p = players.find((x) => x.id === id);
    if (!p) return '';
    const afk = cn.tb?.afk.includes(id);
    return `<span class="live-p${id === myId ? ' me' : ''}${cn.tb && id === cn.tb.active ? ' active' : ''}${afk || !p.online ? ' spec' : ''}">${av(p)}<b>${fmt(scores[id] || 0)}</b>${afk ? '<small>away</small>' : extra}</span>`;
  };
  if (!cn.tb) {
    const sorted = [...cn.ids].sort((a, b) => (scores[b] || 0) - (scores[a] || 0));
    el.innerHTML = `<div class="turn-chips">${sorted.map((id) => chip(id, `<small>${cn.done[id] ? '✓' : `${cn.played[id] || 0}/${cn.rounds}`}</small>`)).join('')}</div>`;
    return;
  }
  const tb = cn.tb;
  const isHost = room.hostId === myId;
  const turnOf = `Turn ${Math.min(tb.turnNo + 1, tb.totalTurns)} of ${tb.totalTurns}`;
  const clock = tb.turnEndsAt ? ` · <b data-until="${tb.turnEndsAt}">${secsUntil(tb.turnEndsAt)}s</b>` : '';
  let status;
  if (tb.afk.includes(myId)) status = '<span>You were skipped for being away.</span><button class="mini-btn" data-cback>I\'m back</button>';
  else if (!tb.active) status = `<span>${serverNow() < room.match.startAt ? 'Get ready…' : '…'}</span>`;
  else if (tb.active === myId) status = `<span class="your-turn">Your turn: carve one word${clock}</span>`;
  else status = `<span><b>${name(tb.active)}</b> is choosing a word${clock}</span>${isHost && !cn.clock ? '<button class="mini-btn" data-cskip>Skip turn</button>' : ''}`;
  el.innerHTML = `<div class="turn-chips">${tb.order.map((id) => chip(id)).join('')}</div><div class="turn-status"><small>${turnOf}</small>${status}</div>`;
  on('[data-cskip]', () => send('cskip'), el);
  on('[data-cback]', () => send('cback'), el);
}

// You have used all your words in a race (or joined one late): watch the others finish.
function connectWaiting(room) {
  const m = room.match;
  const res = ctl.myResult;
  show(`
    <section class="screen panel results">
      <h2>${res ? 'Your words are carved' : 'Race in progress'}</h2>
      ${res ? `<p class="muted">You carved <b>${res.words.length}</b> ${res.words.length === 1 ? 'word' : 'words'} for <b>${fmt(res.total)}</b></p>${wordList(res.words)}` : '<p class="muted">You joined after the start, so you\'re watching this one.</p>'}
      <div class="live"></div>
      <p class="muted">Waiting for the others… results in at most <b data-until="${m.deadline}">${secsUntil(m.deadline)}s</b></p>
      <div class="btn-row"><button class="slab small ghost-btn" data-leave>Leave</button></div>
    </section>`, `cnwait:${m.seed}`);
  drawConnectBar(room, net.me?.id);
  on('[data-leave]', leave);
}

function drawWaiting(room) {
  show(`
    <section class="screen panel results">
      <h2>Tomb sealed</h2>
      <p class="muted">You carved <b>${ctl.myResult?.words.filter((w) => w.points > 0).length || 0}</b> words for <b>${fmt(ctl.myResult?.total || 0)}</b></p>
      <div class="live"></div>
      ${isEndless(room.match.mode)
        ? `<p class="muted">Your sand ran out${ctl.myResult ? ` at layer <b>${ctl.myResult.depth}</b> after ${mmss(ctl.myResult.survived || 0)}` : ''}. Watching the others dig…</p>`
        : `<p class="muted">Waiting for everyone's sand… results in <b data-until="${room.match.deadline}">${secsUntil(room.match.deadline)}s</b></p>`}
      <div class="btn-row"><button class="slab small ghost-btn" data-leave>Leave</button></div>
    </section>`);
  drawLiveScores();
  on('[data-leave]', leave);
}

// Team scoreboard banner: round score and running total per team.
function teamBanner(m, roundScores) {
  const t = m.teamTotals || { A: 0, B: 0 };
  const lead = t.A === t.B ? null : t.A > t.B ? 'A' : 'B';
  return `<div class="team-banner">${['A', 'B'].map((k) => `
    <div class="tb ${TEAM[k].cls}${lead === k ? ' lead' : ''}">
      <small>${TEAM[k].icon} ${TEAM[k].name}</small><b>${fmt(t[k])}</b>${roundScores ? `<i>+${fmt(roundScores[k] || 0)} this tomb</i>` : ''}
    </div>`).join('<span class="vs">vs</span>')}</div>`;
}

// Standings split into the two teams (team modes) or one list (free-for-all).
function roomStandings(room, extra, opts) {
  const m = room.match;
  const players = roomPlayers(room);
  if (!isTeam(m.mode)) return standings(players, m.totals, extra, 0, opts);
  return ['A', 'B'].sort((a, b) => (m.teamTotals?.[b] || 0) - (m.teamTotals?.[a] || 0)).map((t) => `
    <h4 class="team-h ${TEAM[t].cls}">${TEAM[t].icon} ${TEAM[t].name}</h4>
    ${standings(players.filter((p) => p.team === t), m.totals, extra, 0, opts)}`).join('');
}

function roomBetween(room, isHost, myId) {
  ctl.round?.destroy(); ctl.round = null;
  ctl.waiting = false;
  const m = room.match;
  const players = roomPlayers(room);
  const host = players.find((p) => p.id === room.hostId);
  const last = m.last || { scores: {}, spectated: {} };
  const meP = players.find((p) => p.id === myId);
  const res = ctl.myResult || ctl.lastRound?.result;
  const control = room.ranked
    ? `<span class="wait">Ranked: tomb ${m.round + 1} starts in <b data-until="${room.autoAt}">${secsUntil(room.autoAt)}s</b></span>`
    : isHost
      ? `${m.paused ? '<span class="paused-tag">⏸ Paused · everyone is waiting</span>' : '<span class="wait">The next tomb starts only when you press start. Take your time.</span>'}
        <div class="btn-row">
          <button class="slab small" data-next ${m.paused ? 'disabled' : ''}>Start tomb ${m.round + 1}</button>
        </div>`
      : `<span class="wait">${m.paused ? `⏸ ${esc(host?.name || 'The host')} paused the game` : `Waiting for ${esc(host?.name || 'the host')} to start tomb ${m.round + 1}…`}</span>`;
  show(`
    <section class="screen panel results">
      <h2>Tomb ${m.round} sealed</h2>
      ${isTeam(m.mode) ? teamBanner(m, last.teamScores) : ''}
      ${res ? `<p class="muted">${last.spectated?.[myId] ? 'You spectated part of this tomb. ' : ''}You carved <b>${res.words.filter((w) => w.points > 0).length}</b> words for <b>${fmt(res.total)}</b></p>` : ''}
      ${roomStandings(room, last.scores, { spec: last.spectated?.[myId], words: last.tops || {} })}
      <div class="between-bar">
        ${control}
        ${room.ranked ? '' : `<button class="mini-btn${meP?.sitOut ? ' on' : ''}" data-sit>👁 ${meP?.sitOut ? 'Sitting out next tomb' : 'Spectate next tomb'}</button>`}
      </div>
      ${ctl.board && res ? `<h3>Best words</h3>${anubisWords(ctl.board, new Set(res.words.map((w) => w.text)), 6)}` : ''}
      <div class="btn-row"><button class="slab small ghost-btn" data-leave>Leave</button></div>
    </section>`, `between:${room.key}:${room.match?.round}`);
  on('[data-next]', () => send('next'));
  on('[data-sit]', () => send('sitout', { on: !meP?.sitOut }));
  on('[data-leave]', leave);
}

// Your own score in the tomb that just ended (the final screen replaces that round's results page).
function lastTombLine(room, myId) {
  const m = room.match;
  const res = ctl.myResult || ctl.lastRound?.result;
  const pts = m.last?.scores?.[myId];
  if (m.rounds > 1 && pts != null) {
    const words = res ? res.words.filter((w) => w.points > 0).length : null;
    return `<p class="muted">Tomb ${m.round}: you carved ${words != null ? `<b>${words}</b> words for ` : ''}<b>${fmt(pts)}</b></p>`;
  }
  return '';
}

function eloLine(m, myId, players) {
  const d = m.eloChanges?.[myId];
  if (d == null) {
    const real = players.filter((p) => !p.bot).length;
    const why = !m.rated ? 'Casual match: private rooms never change Elo.' : real < 2 ? 'Elo only changes in matches with 2+ real players.' : 'Your Elo didn\'t change (you didn\'t play a round).';
    return `<div class="elo-change"><small>${why}</small></div>`;
  }
  const team = m.ladder === 'team';
  const after = team ? profile.elo2 : profile.elo;
  return `<div class="elo-change ${d >= 0 ? 'up' : 'down'}">${team ? '2v2' : 'Solo'} Elo ${fmt(after - d)} → <b>${fmt(after)}</b> <span>${d >= 0 ? '+' : ''}${d}</span><small>${tierOf(after)}</small></div>`;
}

function roomFinal(room, isHost, myId) {
  ctl.round?.destroy(); ctl.round = null;
  ctl.waiting = false;
  const m = room.match;
  const players = roomPlayers(room);
  const totals = m.totals;
  const host = players.find((p) => p.id === room.hostId);
  const me = players.find((p) => p.id === myId);
  let top = '';
  let won = false;
  if (isTeam(m.mode)) {
    const t = m.teamTotals || { A: 0, B: 0 };
    const win = t.A === t.B ? null : t.A > t.B ? 'A' : 'B';
    won = win && me?.team === win;
    top = `
      <div class="team-win ${win ? TEAM[win].cls : ''}">
        ${win ? `${nemes('crown')}<b>${TEAM[win].icon} ${TEAM[win].name} wins!</b>` : '<b>It\'s a tie!</b>'}
        <div class="tw-avs">${players.filter((p) => p.team === win).map((p) => av(p, 'big')).join('')}</div>
      </div>
      ${teamBanner(m, null)}`;
  } else {
    const sorted = [...players].sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0));
    won = sorted[0]?.id === myId;
    top = `<div class="podium">${[sorted[1], sorted[0], sorted[2]].map((p, i) => p && `
      <div class="pod pod-${[2, 1, 3][i]}">
        ${[2, 1, 3][i] === 1 ? nemes('crown') : ''}${av(p, 'big')}
        <b class="nm">${esc(p.name)}</b><span class="pts">${fmt(totals[p.id] || 0)}</span>
        <div class="step">${ordinal([2, 1, 3][i])}</div>
      </div>`).join('')}</div>
      <p class="muted">You finished <b>${ordinal(sorted.findIndex((p) => p.id === myId) + 1)}</b> of ${players.length}</p>`;
  }
  const buttons = room.ranked
    ? `<button class="slab small" data-requeue>Queue again</button>`
    : isHost ? '<button class="slab small" data-rematch>Rematch</button><button class="slab small ghost-btn" data-lobby>Back to lobby</button>'
      : `<span class="wait">Waiting for ${esc(host?.name || 'the host')}…</span>`;
  show(`
    <section class="screen panel final">
      <div class="weigh">${logo('small')}${scale('tilt')}</div>
      <h2>The Weighing of Hearts</h2>
      ${top}
      ${eloLine(m, myId, players)}
      ${lastTombLine(room, myId)}
      <h3>Each player's best words</h3>
      ${roomStandings(room, m.rounds > 1 ? (m.last?.scores || {}) : {}, { words: m.bestWords || {}, elo: m.eloChanges || {} })}
      ${m.rounds > 1 ? '<p class="muted small-note">+ = points from the last tomb</p>' : ''}
      ${ctl.board ? `<h3>Best words on the last board</h3>${anubisWords(ctl.board, new Set((ctl.myResult || ctl.lastRound?.result)?.words?.map((w) => w.text) || []), 6)}` : ''}
      <div class="btn-row">
        ${buttons}
        ${saveReplayBtn(m.rid || '')}
        <button class="slab small ghost-btn" data-leave>Leave</button>
      </div>
    </section>`, `final:${room.key}:${room.match?.seed}`);
  if (won) sfx.fanfare(); else sfx.gong();
  on('[data-rematch]', () => send('start'));
  on('[data-lobby]', () => send('lobby'));
  on('[data-requeue]', () => (isTeam(m.mode) ? partyScreen() : queueScreen('ffa')));
  on('[data-leave]', leave);
  bindSaveReplay();
}

function standings(players, totals, extra = {}, from = 0, opts = {}) {
  const sorted = [...players].sort((a, b) => (totals[b.id] || 0) - (totals[a.id] || 0)).slice(from);
  const isMe = (p) => p.id === 'me' || p.id === net.me?.id;
  return `<ol class="standings">${sorted.map((p, i) => {
    const words = opts.words?.[p.id] || [];
    return `
    <li class="${isMe(p) ? 'me' : ''}" style="--i:${sorted.length - i}">
      <div class="st-row">
        <span class="pos">${ordinal(from + i + 1)}</span>${av(p)}<span class="nm">${esc(p.name)}</span>
        ${extra[p.id] != null ? `<small>+${fmt(extra[p.id])}</small>` : ''}${opts.elo && p.id in opts.elo ? `<small class="elo-d ${opts.elo[p.id] >= 0 ? 'up' : 'down'}">${opts.elo[p.id] >= 0 ? '+' : ''}${opts.elo[p.id]} Elo</small>` : ''}${isMe(p) && opts.spec ? '<small class="sat">👁</small>' : ''}<b>${fmt(totals[p.id] || 0)}</b>
      </div>
      ${opts.words ? `<div class="tw">${words.length ? words.map((w) => `<span>${esc(w.text)}<i>${fmt(w.points)}</i></span>`).join('') : '<em>no words</em>'}</div>` : ''}
    </li>`;
  }).join('')}</ol>`;
}

// ?demo=solo|multi|call|ranked|daily|how|settings jumps straight to a screen (handy for testing)
const qs = new URLSearchParams(location.search);
if (qs.get('dur')) settings.duration = Number(qs.get('dur'));
const demo = qs.get('demo');
({
  solo, connect: () => connectSolo(), connectf: () => connectSolo(true), createpick: () => createPick(), howconnect: () => howConnect(), moves: () => movesSolo(), endless: () => endlessSolo(), pick: () => soloPick(), rules: () => { menu(); openRules({ onMore: howTo }); }, rq: () => queueScreen(qs.get('mode') || 'ffa'), party: () => { partyScreen(); const c = qs.get('pcode'); if (c) { const t = setInterval(() => { if (net.status === 'online') { clearInterval(t); send('party_join', { code: c }); } }, 200); } }, multi: multiMenu, host: () => enterRoom(null, { create: true }), call: () => enterRoom('call:local-test'),  daily: () => daily(true), how: howTo,
  replays: () => { const t = setInterval(() => { if (net.status === 'online') { clearInterval(t); replaysScreen(); } }, 200); },
  settings: () => settingsScreen(qs.get('tab') || 'customize'), weekly: () => { lbTab = qs.get('tab') || lbTab; leaderboards(); },
}[demo] || menu)();
loadDict(); // warm the dictionary while the player reads the menu
// Discord reloaded the game (e.g. it was minimised on a phone) while you were in a room? Go back in.
if (!demo && lastRoom()) {
  const key = lastRoom();
  const t = setInterval(() => {
    if (net.status !== 'online') return;
    clearInterval(t);
    if (net.room || !app.querySelector('.menu')) return; // already somewhere else
    rejoining = true;
    enterRoom(key);
  }, 250);
  setTimeout(() => clearInterval(t), 15000);
}
