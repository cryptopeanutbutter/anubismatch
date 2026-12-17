// Replay viewer: plays a saved game back on the real board.
// A replay is the board seed(s) + the list of moves; the same engine that scored the game
// (MovesGame) is fed those moves again, and MovesRound draws what happens.
//   timed games (Classic, Daily, Ranked, Dig Deeper…): each move has its own time
//   move games (Moves mode, turn-based): moves are spaced evenly
import { MovesRound } from './moves-round.js';
import { MovesGame } from './moves.js';
import { generateBoard, BRUSHES_TO_DIG, ENDLESS } from './board.js';
import { scarab } from './art.js';
import { sfx } from './sound.js';

const STEP_MS = 900; // untimed games: one move every 0.9s at 1× speed
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// The board for a replay. Nobody can drag; moves come from the recording.
class ReplayRound extends MovesRound {
  constructor(root, board, dict, o) {
    super(root, board, dict, {
      sand: o.engine.sand, combos: o.engine.combos, scarab: o.engine.scarab, fresh: o.engine.fresh, endless: !!o.engine.endless,
      moves: 0, turns: true, myKey: o.watch, nameOf: o.nameOf, label: o.label, movesInfo: o.movesInfo, canMove: () => false, onQuit: o.onQuit,
    });
    this.o = o;
    this.srcBoard = board;
    this.clock = 0;
    this.root.querySelector('.round').classList.add('replay');
    this.root.querySelector('.feed-empty').textContent = 'Words show up here as they are carved';
    this.reset();
  }

  // Back to the first frame: a brand-new engine on a fresh copy of the board.
  reset() {
    this.sim = new MovesGame(this.srcBoard, this.dict, { ...this.o.engine });
    if (this.o.claimed) this.sim.claimed = this.o.claimed;
    this.tiles = this.sim.tiles;
    this.buried = this.sim.buried;
    this.goldId = null;
    this.chain = 0;
    this.redrawAll();
    this.syncDepth();
  }

  redrawAll() {
    this.el.board.querySelectorAll('.tile, .pop').forEach((d) => d.remove());
    this.tileEls.clear();
    super.redrawAll();
    for (const [t, d] of this.tileEls) d.classList.toggle('brushed', this.buried.has(t.id) && this.buried.get(t.id) < BRUSHES_TO_DIG);
    this.chain = this.sim.chain[this.me] || 0;
    this.showCombo();
  }

  // One recorded move. quiet = no animation or sound (used when jumping around the timeline).
  play(e, quiet) {
    if (this.o.claimed) this.o.claimed.now = e.seq; // team games: where this move sits in the merged order
    const r = this.sim.move(e.m[0], e.m[1], e.m[2], e.by, e.turn ?? null, e.at ?? null);
    if (!r.ok) return;
    this.tiles = this.sim.tiles;
    if (quiet) return;
    this.showMove(r.ev);
    this.syncDepth();
  }

  syncDepth() {
    if (!this.sim.endless) return;
    this.depth = this.sim.depth;
    this.drawDepth();
  }

  // Timed games: the scarab follows the clock, not the move count.
  drawScarab() {
    if (!this.sim) return;
    if (!this.sim.timed) return super.drawScarab();
    const active = this.sim.scarab ? this.sim.scarabFor(this.clock) : null;
    if (active !== this.goldId) { this.goldId = active; if (active != null && !this.quiet) sfx.scarab(); }
    for (const [t, d] of this.tileEls) { d.classList.toggle('gold', t.id === active); d.classList.remove('stir'); }
    const a = this.el.scarabAlert;
    if (active != null) { a.className = 'scarab-alert show'; a.innerHTML = `${scarab('inline')} Scarab ×2`; } else a.className = 'scarab-alert';
  }
}

// Who carved each word first inside a team (team words count once), in the order the game scored them, so one
// teammate's board can be replayed on its own and still show "teammate has it" at the right moments.
function teamFirsts(board, dict, engine, mates) {
  const games = new Map();
  const first = new Map(); // word -> { id, seq }
  const seqOf = new Map(); // "player:moveIndex" -> its place in the merged order
  const events = [];
  for (const p of mates) {
    const g = new MovesGame(board, dict, { ...engine });
    g.claimed = (text, by) => { const f = first.get(text); return !!f && f.id !== by; };
    games.set(p.id, g);
    p.moves.forEach((m, i) => events.push({ id: p.id, m, i }));
  }
  events.sort((a, b) => a.m[3] - b.m[3] || a.i - b.i);
  events.forEach((e, seq) => {
    seqOf.set(`${e.id}:${e.i}`, seq);
    const g = games.get(e.id);
    const before = g.found.size;
    if (!g.move(e.m[0], e.m[1], e.m[2], e.id, null, e.m[3]).ok || g.found.size === before) return;
    for (const [text, rec] of g.found) if (!rec.claimed && !first.has(text)) first.set(text, { id: e.id, seq });
  });
  return { first, seqOf };
}

/**
 * Show a replay full-screen in `root`.
 * @param rec   the saved game (see server/relay.js: offerReplay)
 * @param o     { myId, name, onExit() }
 */
export function playReplay(root, rec, dict, dictList, o = {}) {
  const boards = new Map();
  const boardFor = (seed) => { if (!boards.has(seed)) boards.set(seed, generateBoard(seed, dict, dictList)); return boards.get(seed); };
  const nameOf = (id) => rec.players.find((p) => p.id === id)?.name || 'Player';
  const watchable = (r) => (r.shared ? rec.players.map((p) => p.id) : rec.players.filter((p) => r.logs[p.id]?.length).map((p) => p.id));

  const st = { ri: 0, watch: null, t: 0, idx: 0, playing: true, speed: 1, events: [], endT: 0, timed: false, round: null, raf: 0, last: 0, dead: false, done: false };
  // start on the first round the viewer played in (or anyone, if they sat out)
  st.ri = Math.max(0, rec.rounds.findIndex((r) => watchable(r).includes(o.myId)));
  if (!watchable(rec.rounds[st.ri]).length) st.ri = rec.rounds.findIndex((r) => watchable(r).length);
  if (st.ri < 0) { o.onExit?.(); return null; }

  // ----- the control bar (kept across rounds / players) -----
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
  const el = {
    play: bar.querySelector('[data-rp="play"]'), scrub: bar.querySelector('.rp-scrub'), time: bar.querySelector('.rp-time'),
    speed: bar.querySelector('[data-rp="speed"]'), picks: bar.querySelector('.rp-picks'),
  };

  function drawPicks() {
    const r = rec.rounds[st.ri];
    const ids = watchable(r);
    const rounds = rec.rounds.length > 1
      ? `<div class="seg rp-rounds">${rec.rounds.map((x, i) => `<button data-ri="${i}" class="${i === st.ri ? 'on' : ''}" ${watchable(x).length ? '' : 'disabled'}>Tomb ${x.n}</button>`).join('')}</div>` : '';
    const who = ids.length > 1
      ? `<label class="rp-watch"><small>${r.shared ? 'Score of' : 'Watching'}</small><select>${ids.map((id) => `<option value="${esc(id)}" ${id === st.watch ? 'selected' : ''}>${esc(nameOf(id))}${id === o.myId ? ' (you)' : ''}</option>`).join('')}</select></label>` : '';
    el.picks.innerHTML = `${rounds}${who}<button class="rp-exit" data-rp="exit">Close replay</button>`;
    el.picks.querySelectorAll('[data-ri]').forEach((b) => { b.onclick = () => { sfx.click(); load(Number(b.dataset.ri), st.watch); }; });
    const sel = el.picks.querySelector('select');
    if (sel) sel.onchange = () => load(st.ri, sel.value);
    el.picks.querySelector('[data-rp="exit"]').onclick = () => { sfx.click(); exit(); };
  }

  // ----- load one round, seen through one player -----
  function load(ri, watch) {
    const r = rec.rounds[ri];
    const ids = watchable(r);
    if (!ids.length) return;
    st.ri = ri;
    st.watch = ids.includes(watch) ? watch : ids.includes(o.myId) ? o.myId : ids[0];
    st.round?.destroy();
    const engine = { ...rec.opts };
    if (r.duration) engine.duration = r.duration;
    let seed, claimed = null;
    if (r.shared) {
      seed = r.shared;
      st.timed = false;
      st.events = r.log.map((m, i) => ({ m, by: m[3], turn: m[4], vt: (i + 1) * STEP_MS }));
    } else {
      seed = r.boards[st.watch];
      const moves = r.logs[st.watch];
      st.timed = !!(engine.duration || engine.endless);
      let lastVt = -1e9; // on screen, moves are at least 250ms apart, like the engine spaces them
      st.events = moves.map((m, i) => ({ m, by: st.watch, at: st.timed ? m[3] : null, vt: st.timed ? (lastVt = Math.max(Math.round(m[3]), lastVt + 250)) : (i + 1) * STEP_MS }));
      if (rec.teams && st.timed) { // teammates on the same board share word claims
        const team = rec.players.find((p) => p.id === st.watch)?.team;
        const mates = rec.players.filter((p) => p.team === team && r.boards[p.id] === seed && r.logs[p.id]?.length).map((p) => ({ id: p.id, moves: r.logs[p.id] }));
        if (mates.length > 1) {
          const { first, seqOf } = teamFirsts(boardFor(seed), dict, engine, mates);
          st.events.forEach((e, i) => { e.seq = seqOf.get(`${st.watch}:${i}`); });
          claimed = (text, by) => { const f = first.get(text); return !!f && f.id !== by && f.seq < claimed.now; };
        }
      }
    }
    const lastVt = st.events.length ? st.events[st.events.length - 1].vt : 0;
    if (!st.timed) st.endT = lastVt + STEP_MS;
    else if (engine.endless) { // runs until the sand is gone after the last move
      const g = new MovesGame(boardFor(seed), dict, { ...engine });
      if (claimed) g.claimed = claimed;
      for (const e of st.events) { if (claimed) claimed.now = e.seq; g.move(e.m[0], e.m[1], e.m[2], e.by, null, e.at); }
      st.endT = Math.round(g.drainedTo + Math.max(0, g.leftMs) / ENDLESS.drainFor(g.depth));
    } else st.endT = engine.duration * 1000;
    const total = st.events.length;
    st.round = new ReplayRound(root, boardFor(seed), dict, {
      engine, watch: st.watch, nameOf, claimed, onQuit: exit,
      label: `${esc(rec.label || 'Replay')}${rec.rounds.length > 1 ? ` · Tomb ${r.n}` : ''}`,
      movesInfo: () => {
        const sim = st.round?.sim;
        if (!sim) return { left: 0, of: 1, text: '' };
        if (!st.timed) return { left: total - st.idx, of: total || 1, text: `Move ${st.idx} / ${total}` };
        if (sim.endless) { const left = Math.max(0, sim.sandAt(Math.max(st.t, sim.drainedTo))); return { left, of: sim.maxMs, text: `${Math.ceil(left / 1000)}` }; }
        const left = Math.max(0, st.endT - st.t);
        return { left, of: st.endT, text: `${Math.ceil(left / 1000)}` };
      },
    });
    root.querySelector('.round').appendChild(bar);
    const hud = root.querySelector('.hud-score small');
    if (hud) hud.textContent = rec.players.length > 1 ? nameOf(st.watch) : 'Score';
    st.round.layout();
    st.t = 0; st.idx = 0; st.done = false;
    drawPicks();
    setPlaying(true);
    draw();
  }

  // ----- the clock -----
  function seek(t) {
    t = Math.max(0, Math.min(st.endT, t));
    const r = st.round;
    if (t < st.t) { r.reset(); st.idx = 0; }
    while (st.idx < st.events.length && st.events[st.idx].vt <= t) r.play(st.events[st.idx++], true);
    st.t = t;
    r.clock = t;
    r.quiet = true; r.redrawAll(); r.syncDepth(); r.quiet = false;
    st.done = t >= st.endT;
    draw();
  }
  function advance(dt) {
    const r = st.round;
    st.t = Math.min(st.endT, st.t + dt * st.speed);
    let n = 0;
    while (st.idx < st.events.length && st.events[st.idx].vt <= st.t) { r.play(st.events[st.idx++], n++ > 6); } // a burst (tab was hidden): don't animate it all
    if (n > 7) { r.quiet = true; r.redrawAll(); r.syncDepth(); r.quiet = false; }
    r.clock = st.t;
    if (st.t >= st.endT && !st.done) { st.done = true; setPlaying(false); sfx.gong(); }
    draw();
  }
  function draw() {
    const r = st.round;
    if (!r) return;
    r.drawMoves();
    if (st.timed) r.drawScarab();
    el.scrub.value = String(st.endT ? Math.round((st.t / st.endT) * 1000) : 0);
    const round = rec.rounds[st.ri];
    el.time.textContent = st.done ? `Final ${(round.scores[st.watch] || 0).toLocaleString()}`
      : st.timed ? `${mmss(st.t)} / ${mmss(st.endT)}` : `${st.idx} / ${st.events.length}`;
    el.time.classList.toggle('done', st.done);
  }
  function setPlaying(on) {
    st.playing = on;
    el.play.textContent = on ? '⏸' : '▶';
    st.last = performance.now();
  }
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

  // ----- controls -----
  let scrubbing = false;
  el.play.onclick = () => { sfx.unlock(); sfx.click(); if (st.done) seek(0); setPlaying(!st.playing || st.done); };
  bar.querySelector('[data-rp="restart"]').onclick = () => { sfx.click(); seek(0); setPlaying(true); };
  el.speed.onclick = () => { sfx.click(); st.speed = st.speed === 1 ? 2 : st.speed === 2 ? 4 : st.speed === 4 ? 0.5 : 1; el.speed.textContent = `${st.speed === 0.5 ? '½' : st.speed}×`; };
  el.scrub.oninput = () => { scrubbing = true; seek((Number(el.scrub.value) / 1000) * st.endT); };
  el.scrub.onchange = () => { scrubbing = false; st.last = performance.now(); };

  load(st.ri, o.myId);
  st.last = performance.now();
  st.raf = requestAnimationFrame(frame);
  return { exit, state: st };
}
