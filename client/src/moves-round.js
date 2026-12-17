// A round played on moves instead of a clock. Used by Solo "Moves" and by turn-based PvP.
// The MovesGame engine decides everything; this class only draws what it reports.
//   Solo:  opts.moves = 60|90|120. Moves apply instantly.
//   PvP:   opts.turns = true, opts.sendMove(tileId, x, y, n) sends a move to the server, which
//          echoes accepted moves back to everyone; main.js then calls applyMove().
import { Round } from './game.js';
import { MovesGame } from './moves.js';
import { scanWords, comboMult, BRUSHES_TO_DIG, UNEARTH_BONUS, tileSize } from './board.js';
import { scarab } from './art.js';
import { sfx, buzz } from './sound.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class MovesRound extends Round {
  constructor(root, board, dict, opts) {
    super(root, board, dict, { ...opts, scarab: false, duration: opts.moves || 0 }); // no timed scarab
    this.me = opts.myKey || 'me';
    this.sim = new MovesGame(board, dict, {
      tiles: this.tiles, buried: this.buried, combos: opts.combos, scarab: opts.scarab, fresh: opts.fresh, limit: opts.moves || Infinity,
    });
    this.root.querySelector('.round').classList.add('moves-mode');
    this.root.querySelector('.feed-empty').textContent = opts.turns ? 'Words carved on this board show up here' : 'Every drag is one move. Spell words across or down';
    this.drawMoves();
    this.drawScarab();
  }

  // ----- input -----
  canDrag() {
    if (this.pending || !this.sim || this.sim.over) return false;
    return this.opts.canMove ? this.opts.canMove() : true;
  }
  dragMoved(t, fx, fy) { this.opts.onDrag?.(t.id, fx, fy, false); }
  dragEnded(t) { if (!this.pending) this.opts.onDrag?.(t.id, t.x, t.y, true); }

  commitDrop(t, target, cancel) {
    const moved = !cancel && this.running && target && (target.x !== t.x || target.y !== t.y);
    if (!moved) { if (!cancel && !target) sfx.bad(); this.place(t); return; }
    sfx.drop();
    buzz(8);
    if (this.opts.sendMove) { // PvP: the server decides; hold the stone where it was dropped
      this.pending = { tileId: t.id };
      this.place(t, target.x * this.cs, target.y * this.cs);
      this.opts.sendMove(t.id, target.x, target.y, this.sim.moveNo);
      return;
    }
    this.applyMove(t.id, target.x, target.y, this.me);
  }

  // Server said no (turn ended, someone else moved first…): put the stone back.
  rejectMove() {
    this.pending = null;
    for (const t of this.tiles) this.place(t);
    sfx.bad();
  }

  // Another player's live drag (PvP spectating).
  showRemoteDrag(tileId, fx, fy, end) {
    const t = this.sim.tiles.find((s) => s.id === tileId);
    const d = t && this.tileEls.get(t);
    if (!d) return;
    d.classList.toggle('remote', !end);
    if (end) this.place(t);
    else this.place(t, fx * this.cs, fy * this.cs);
  }

  // ----- applying a move -----
  applyMoveTurn(tileId, x, y, by, turn) { return this.applyMove(tileId, x, y, by, turn); }
  applyMove(tileId, x, y, by, turn = null) {
    const r = this.sim.move(tileId, x, y, by, turn);
    this.pending = null;
    if (!r.ok) { for (const t of this.tiles) this.place(t); return false; }
    this.tiles = this.sim.tiles;
    this.showMove(r.ev);
    if (!this.opts.turns && this.sim.over) setTimeout(() => this.finish(), 700); // let the last pops show
    return true;
  }

  showMove(ev) {
    const byId = new Map(this.sim.tiles.map((t) => [t.id, t]));
    for (const [t, d] of this.tileEls) { d.classList.remove('remote'); if (byId.has(t.id)) this.place(t); }
    const mine = ev.by === this.me;
    for (const w of ev.words) {
      for (const id of w.tileIds) {
        const d = this.elFor(id);
        if (!d) continue;
        d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash');
      }
      this.popup(w, w.rec);
      this.addFeed(w.rec, mine ? null : this.opts.nameOf?.(ev.by));
      if (mine) this.opts.onWord?.(w.rec);
      sfx.word(w.rec.len, w.rec.gold);
      if (w.rec.mult > 1) sfx.combo(w.rec.mult);
    }
    if (ev.words.length && mine) buzz(ev.words.some((w) => w.rec.len >= 5) ? [20, 40, 30] : 15);
    for (const id of ev.brushed) {
      const d = this.elFor(id);
      if (!d) continue;
      d.classList.add('brushed');
      d.classList.remove('dust'); void d.offsetWidth; d.classList.add('dust');
      sfx.drop();
    }
    for (const id of ev.unearthed) {
      const t = byId.get(id);
      const d = this.elFor(id);
      if (!t || !d) continue;
      d.classList.remove('buried', 'brushed');
      d.classList.add('unearth');
      d.querySelector('.sand-cover')?.remove();
      const { w: tw, h: th } = tileSize(t);
      const p = document.createElement('div');
      p.className = 'pop gold';
      p.style.left = `${(t.x + tw / 2) * this.cs}px`;
      p.style.top = `${(t.y + th / 2) * this.cs}px`;
      p.innerHTML = `<b>+${UNEARTH_BONUS}</b><small>UNEARTHED</small>`;
      this.el.board.appendChild(p);
      setTimeout(() => p.remove(), 1300);
      sfx.scarab();
    }
    if (ev.sunk.length) this.syncStones();
    this.markValid();
    const score = this.sim.scores[this.me] || 0;
    if (score !== this.score) {
      this.score = score;
      this.el.score.textContent = score.toLocaleString();
      this.el.score.classList.remove('bump'); void this.el.score.offsetWidth; this.el.score.classList.add('bump');
      this.opts.onScore?.(score);
    }
    this.chain = this.sim.chain[this.me] || 0;
    this.showCombo();
    this.drawMoves();
    this.drawScarab();
  }

  elFor(id) {
    for (const [t, d] of this.tileEls) if (t.id === id) return d;
    return null;
  }

  // Fresh stones: sink the ones the engine removed, raise the ones it added.
  syncStones() {
    const live = new Set(this.sim.tiles);
    for (const [t, d] of [...this.tileEls]) {
      if (live.has(t)) continue;
      this.tileEls.delete(t);
      d.classList.add('sink');
      setTimeout(() => d.remove(), 450);
    }
    setTimeout(() => {
      if (this.dead) return;
      for (const t of this.sim.tiles) {
        if (this.tileEls.has(t)) continue;
        const d = this.makeTileEl(t);
        this.place(t);
        d.classList.add('rise');
      }
      this.markValid();
      this.drawScarab();
    }, 320);
  }

  // Rebuild every stone from the engine (used after catching up on a game already in progress).
  redrawAll() {
    for (const d of this.tileEls.values()) d.remove();
    this.tileEls.clear();
    this.tiles = this.sim.tiles;
    for (const t of this.tiles) this.makeTileEl(t);
    for (const t of this.tiles) {
      const d = this.tileEls.get(t);
      d.classList.toggle('brushed', this.buried.has(t.id) && this.buried.get(t.id) < BRUSHES_TO_DIG);
      this.place(t);
    }
    this.el.feed.innerHTML = '';
    const found = [...this.sim.found.values()];
    if (!found.length) this.el.feed.innerHTML = '<span class="feed-empty">Words carved on this board show up here</span>';
    for (const rec of found) this.addFeed(rec, rec.by === this.me ? null : this.opts.nameOf?.(rec.by));
    this.score = this.sim.scores[this.me] || 0;
    this.el.score.textContent = this.score.toLocaleString();
    this.markValid();
    this.drawMoves();
    this.drawScarab();
  }

  markValid() {
    const valid = new Set();
    for (const w of scanWords(this.sim.tiles.filter((t) => !this.buried.has(t.id)), this.dict)) w.tiles.forEach((t) => valid.add(t));
    for (const [t, d] of this.tileEls) d.classList.toggle('valid', valid.has(t));
  }

  addFeed(rec, who = null) {
    this.el.feed.querySelector('.feed-empty')?.remove();
    const c = document.createElement('span');
    c.className = `chip${rec.gold ? ' gold' : ''}${who ? ' team' : ''}`;
    c.innerHTML = `${esc(rec.text)}<b>${rec.points}</b>${who ? `<i>${esc(who)}</i>` : ''}`;
    this.el.feed.prepend(c);
  }

  // ----- HUD -----
  drawMoves() {
    if (!this.sim) return;
    const info = this.opts.movesInfo ? this.opts.movesInfo() : { left: this.sim.left, of: this.sim.limit };
    this.el.sandFill.style.transform = `scaleX(${info.of ? info.left / info.of : 0})`;
    this.el.sandNum.textContent = info.text ?? `${info.left} moves`;
    this.root.querySelector('.sand')?.classList.toggle('low', !this.opts.turns && info.left <= 10);
  }

  showCombo() {
    const c = this.el.combo;
    if (this.chain < 2 || this.opts.combos === false) { c.className = 'combo'; c.innerHTML = ''; return; }
    const m = comboMult(this.chain);
    c.innerHTML = `<b>${this.chain} chain</b><span>${m > 1 ? `×${m}` : `next ×${comboMult(this.chain + 1)}`}</span>`;
    c.className = 'combo show moves';
  }

  drawScarab() {
    if (!this.sim) return;
    const s = this.sim.scarabStatus();
    const active = s?.state === 'active' ? s.tileId : null;
    const warn = s?.state === 'soon' ? s.tileId : null;
    if (active !== this.goldId) { this.goldId = active; if (active != null) sfx.scarab(); }
    for (const [t, d] of this.tileEls) {
      d.classList.toggle('gold', t.id === active);
      d.classList.toggle('stir', t.id === warn);
    }
    const a = this.el.scarabAlert;
    if (active != null) {
      a.className = 'scarab-alert show';
      a.innerHTML = `${scarab('inline')} Scarab ×2 · ${s.movesLeft} ${s.movesLeft === 1 ? 'move' : 'moves'}`;
    } else if (warn != null) {
      a.className = 'scarab-alert show soon';
      a.innerHTML = `${scarab('inline')} The scarab stirs…`;
    } else a.className = 'scarab-alert';
  }

  // No clock in moves mode.
  tick() {}
  updateScarab() {}

  finish() {
    if (this.finished) return;
    this.finished = true;
    clearInterval(this.iv);
    this.running = false;
    this.cancelDrag?.();
    sfx.gong();
    buzz([40, 60, 40]);
    const result = { ...this.sim.result(this.me, { allStones: !this.opts.turns }), moves: this.sim.moves.slice() };
    this.result = result;
    this.root.querySelector('.round').classList.add('over');
    this.opts.onFinish?.(result);
    this.endTimer = setTimeout(() => {
      if (this.dead) return;
      this.destroy();
      this.opts.onEnd?.(result);
    }, 1400);
  }
}
