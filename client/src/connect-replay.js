// Replay viewer for Anubis Connect. Same idea as replay.js: the saved actions are fed back into
// the real engine and drawn by the real game screen, one action at a time.
//   race / solo: each player has their own list of actions (pick who to watch)
//   turn-based:  one shared list for the whole table
import { ConnectRound } from './connect-round.js';
import { sfx } from './sound.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STEP_MS = { w: 2600, p: 1400, s: 1500, t: 1500, h: 1800, n: 500 }; // time each kind of action gets at 1x

export function playConnectReplay(root, rec, dict, o = {}) {
  const round0 = rec.rounds[0];
  const shared = !!round0.shared;
  const nameOf = (id) => rec.players.find((p) => p.id === id)?.name || 'Player';
  const watchable = shared ? rec.players.map((p) => p.id) : rec.players.filter((p) => round0.logs[p.id]?.length).map((p) => p.id);
  if (!watchable.length) { o.onExit?.(); return null; }
  const st = { watch: null, idx: 0, t: 0, playing: true, speed: 1, events: [], endT: 0, round: null, raf: 0, last: 0, dead: false, done: false, tracing: -1 };

  const bar = document.createElement('div');
  bar.className = 'rp-bar';
  bar.innerHTML = `
    <div class="rp-row">
      <button class="rp-btn" data-rp="restart" aria-label="Back to the start" title="Back to the start">⏮</button>
      <button class="rp-btn main" data-rp="play" aria-label="Play or pause">⏸</button>
      <input class="rp-scrub" type="range" min="0" max="1000" value="0" aria-label="Position in the replay">
      <span class="rp-time"></span>
      <button class="rp-btn speed" data-rp="speed" aria-label="Playback speed" title="Playback speed">1×</button>
    </div>
    <div class="rp-row rp-picks"></div>`;
  const el = { play: bar.querySelector('[data-rp="play"]'), scrub: bar.querySelector('.rp-scrub'), time: bar.querySelector('.rp-time'), speed: bar.querySelector('[data-rp="speed"]'), picks: bar.querySelector('.rp-picks') };

  function drawPicks() {
    const who = watchable.length > 1
      ? `<label class="rp-watch"><small>${shared ? 'Score of' : 'Watching'}</small><select>${watchable.map((id) => `<option value="${esc(id)}" ${id === st.watch ? 'selected' : ''}>${esc(nameOf(id))}${id === o.myId ? ' (you)' : ''}</option>`).join('')}</select></label>` : '';
    el.picks.innerHTML = `${who}<button class="rp-exit" data-rp="exit">Close replay</button>`;
    const sel = el.picks.querySelector('select');
    if (sel) sel.onchange = () => load(sel.value);
    el.picks.querySelector('[data-rp="exit"]').onclick = () => { sfx.click(); exit(); };
  }

  function load(watch) {
    st.watch = watchable.includes(watch) ? watch : watchable.includes(o.myId) ? o.myId : watchable[0];
    st.round?.destroy();
    const list = shared ? round0.log.map(([a, by]) => ({ a, by: by || 'server' })) : round0.logs[st.watch].map((a) => ({ a, by: st.watch }));
    let t = 600;
    st.events = list.map((e) => { const at = t; t += STEP_MS[e.a[0]] || 1500; return { ...e, at }; });
    st.endT = t + 400;
    build();
    st.t = 0; st.idx = 0; st.done = false; st.tracing = -1;
    drawPicks();
    setPlaying(true);
    draw();
  }
  function build() {
    st.round?.destroy();
    st.round = new ConnectRound(root, dict, {
      seed: round0.seed, rounds: rec.opts.rounds, sand: rec.opts.sand, fixed: rec.opts.fixed, auto: !shared, me: st.watch, nameOf,
      label: esc(rec.label || 'Replay'), canAct: () => false, onQuit: exit, replay: true,
    });
    const sec = root.querySelector('.round');
    sec.classList.add('replay');
    sec.appendChild(bar);
    const hud = root.querySelector('.hud-score small');
    if (hud && rec.players.length > 1) hud.textContent = nameOf(st.watch);
    st.round.layout();
  }

  // Move the clock. Words are traced letter by letter just before they land.
  function seek(t) {
    t = Math.max(0, Math.min(st.endT, t));
    if (t < st.t) { build(); st.idx = 0; }
    const r = st.round;
    while (st.idx < st.events.length && st.events[st.idx].at <= t) { const e = st.events[st.idx++]; r.game.act(e.a, e.by); }
    st.t = t; st.tracing = -1;
    r.showRemotePath([]);
    r.redrawAll();
    st.done = t >= st.endT;
    draw();
  }
  function advance(dt) {
    const r = st.round;
    st.t = Math.min(st.endT, st.t + dt * st.speed);
    while (st.idx < st.events.length && st.events[st.idx].at <= st.t) { const e = st.events[st.idx++]; st.tracing = -1; r.showRemotePath([]); r.applyAct(e.a, e.by); }
    // the next word, if it is close: show the trace growing towards it
    const next = st.events[st.idx];
    if (next && next.a[0] === 'w') {
      const lead = 1100, into = st.t - (next.at - lead);
      const n = into <= 0 ? 0 : Math.min(next.a[1].length, 1 + Math.floor((into / (lead - 250)) * next.a[1].length));
      if (n !== st.tracing) { st.tracing = n; r.showRemotePath(next.a[1].slice(0, n)); if (n) sfx.pick(); }
    }
    if (st.t >= st.endT && !st.done) { st.done = true; setPlaying(false); sfx.gong(); }
    draw();
  }
  function draw() {
    el.scrub.value = String(st.endT ? Math.round((st.t / st.endT) * 1000) : 0);
    const words = st.events.filter((e) => e.a[0] === 'w' || e.a[0] === 'p');
    const done = st.events.slice(0, st.idx).filter((e) => e.a[0] === 'w' || e.a[0] === 'p').length;
    el.time.textContent = st.done ? `Final ${(round0.scores[st.watch] || 0).toLocaleString()}` : `Word ${Math.min(done + 1, words.length)} / ${words.length}`;
    el.time.classList.toggle('done', st.done);
  }
  function setPlaying(on) { st.playing = on; el.play.textContent = on ? '⏸' : '▶'; st.last = performance.now(); }
  let scrubbing = false;
  function frame(now) {
    if (st.dead) return;
    const dt = Math.min(now - st.last, 1000);
    st.last = now;
    if (st.playing && !scrubbing) advance(dt);
    st.raf = requestAnimationFrame(frame);
  }
  function exit() {
    if (st.dead) return;
    st.dead = true;
    cancelAnimationFrame(st.raf);
    st.round?.destroy();
    o.onExit?.();
  }
  el.play.onclick = () => { sfx.unlock(); sfx.click(); if (st.done) seek(0); setPlaying(!st.playing || st.done); };
  bar.querySelector('[data-rp="restart"]').onclick = () => { sfx.click(); seek(0); setPlaying(true); };
  el.speed.onclick = () => { sfx.click(); st.speed = st.speed === 1 ? 2 : st.speed === 2 ? 4 : st.speed === 4 ? 0.5 : 1; el.speed.textContent = `${st.speed === 0.5 ? '½' : st.speed}×`; };
  el.scrub.oninput = () => { scrubbing = true; seek((Number(el.scrub.value) / 1000) * st.endT); };
  el.scrub.onchange = () => { scrubbing = false; st.last = performance.now(); };

  load(o.myId);
  st.last = performance.now();
  st.raf = requestAnimationFrame(frame);
  return { exit, state: st };
}
