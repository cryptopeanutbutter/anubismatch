// One round of play: renders the board, handles dragging, scores words, runs the sand timer.
import { MIN_MOVE_GAP_MS } from './moves.js';
import { W, H, VALUES, tileSize, scanWords, wordPoints, canPlaceAt, scarabSchedule, comboMult, COMBO_WINDOW, buildGrid, pickBuried, BRUSHES_TO_DIG, UNEARTH_BONUS, ENDLESS, makeLayerTile, placeNewTile, countVowels, makeRng } from './board.js';
import { scarab } from './art.js';
import { sfx, buzz } from './sound.js';
import { openRules } from './rules.js';

export class Round {
  /**
   * @param {HTMLElement} root  container for the whole round screen
   * @param {object} board      from generateBoard()
   * @param {Set} dict
   * @param {object} opts { duration, label, liveSlot:boolean, onScore(score), onEnd(result) }
   */
  constructor(root, board, dict, opts) {
    this.root = root;
    this.tiles = board.tiles.map((t) => ({ ...t }));
    this.board = board;
    this.dict = dict;
    this.opts = opts;
    this.found = new Map(); // text -> {text, points, gold, len}
    this.usedTiles = new Set();
    this.score = 0;
    this.running = false;
    // Sand-covered stones: id -> brushes still needed (opts.sand defaults on)
    // opts.sand: number of buried stones (default 2, 0 = off; true/false accepted for old callers)
    const sandCount = opts.sand === false ? 0 : opts.sand === true || opts.sand == null ? 2 : Math.max(0, Math.min(4, Number(opts.sand) || 0));
    this.buried = new Map(sandCount ? pickBuried(board.seed, this.tiles, sandCount).map((id) => [id, BRUSHES_TO_DIG]) : []);
    // Dig Deeper (endless survival): sand drains, words refill it, carved stones sink, new ones rise.
    this.endless = !!opts.endless;
    if (this.endless) {
      this.depth = 1;
      this.carved = 0;
      this.stoneK = 0;
      this.maxMs = ENDLESS.maxSecs * 1000;
      this.leftMs = ENDLESS.startSecs * 1000;
    }
    this.scarabs = opts.scarab === false ? [] : scarabSchedule(board.seed, this.tiles.filter((t) => !this.buried.has(t.id)), this.endless ? 900 : opts.duration);
    this.claimed = new Set(); // words teammates already carved (team modes)
    this.goldId = null;
    this.chain = 0;
    this.lastWordAt = -1e9;
    this.moveLog = [];   // [tileId, x, y, ms since start]: the server replays this to score the round
    this.moveAt = null;
    this.render();
    this.layout();
    this.onResize = () => this.layout();
    window.addEventListener('resize', this.onResize);
    this.evaluate(true);
    requestAnimationFrame(() => requestAnimationFrame(() => this.el.board.classList.add('anim')));
  }

  render() {
    const { label, liveSlot } = this.opts;
    this.root.innerHTML = `
      <section class="screen round">
        <header class="hud">
          <button class="icon-btn quit" aria-label="Leave round">✕</button>
          <div class="hud-mid">
            <div class="hud-label">${label || ''}</div>
            <div class="sand"><div class="sand-fill"></div><span class="sand-num"></span></div>
          </div>
          <div class="hud-score"><small>Score</small><b>0</b></div>
        </header>
        ${liveSlot ? '<div class="live"></div>' : ''}
        <div class="status-row">${this.endless ? '<div class="depth-chip"></div>' : ''}<div class="combo"></div><div class="scarab-alert"></div><button class="spec-btn help-btn" aria-label="How to play" title="How to play">?</button>${this.opts.allowSpectate ? '<button class="spec-btn" data-spec title="Spectate the rest of this tomb">👁<span class="lbl"> Spectate</span></button>' : ''}</div>
        <div class="board-wrap">
          <div class="board">
            <div class="cells"></div>
            <div class="ghost"></div>
            <div class="countdown"></div>
            <div class="spectating"><b>SPECTATING</b><small>Your score is frozen for this tomb. You jump back in next round.</small></div>
          </div>
        </div>
        <div class="feed"><span class="feed-empty">Drag the stones to spell words across or down</span></div>
      </section>`;
    this.el = {
      board: this.root.querySelector('.board'),
      cells: this.root.querySelector('.cells'),
      ghost: this.root.querySelector('.ghost'),
      countdown: this.root.querySelector('.countdown'),
      sandFill: this.root.querySelector('.sand-fill'),
      sandNum: this.root.querySelector('.sand-num'),
      score: this.root.querySelector('.hud-score b'),
      feed: this.root.querySelector('.feed'),
      live: this.root.querySelector('.live'),
      combo: this.root.querySelector('.combo'),
      scarabAlert: this.root.querySelector('.scarab-alert'),
      wrap: this.root.querySelector('.board-wrap'),
    };
    this.root.querySelector('.quit').onclick = () => {
      sfx.click();
      this.destroy();
      this.opts.onQuit?.();
    };
    this.root.querySelector('.help-btn').onclick = () => {
      sfx.click();
      const canPause = !this.opts.liveSlot && this.running; // solo pauses; multiplayer shares one clock
      if (canPause) this.pause();
      openRules({ onClose: () => { if (canPause) this.resume(); } });
    };
    const specBtn = this.root.querySelector('[data-spec]');
    if (specBtn) specBtn.onclick = () => { sfx.click(); this.spectate(); };
    this.el.cells.innerHTML = Array.from({ length: W * H }, () => '<i></i>').join('');
    this.tileEls = new Map();
    for (const t of this.tiles) this.makeTileEl(t);
    this.el.sandNum.textContent = this.endless ? ENDLESS.startSecs : this.opts.duration;
    this.drawDepth();
  }

  makeTileEl(t) {
    {
      const d = document.createElement('div');
      d.className = `tile dir-${t.dir}${t.bonus ? ' hard' : ''}${this.buried.has(t.id) ? ' buried' : ''}`;
      d.innerHTML =
        scarab('tile-scarab') +
        [...t.letters].map((ch) => `<span class="glyph"><b>${ch}</b><sub>${VALUES[ch]}</sub></span>`).join('') +
        (t.bonus ? `<em class="bonus">+${t.bonus}</em>` : '') +
        (this.buried.has(t.id) ? '<i class="sand-cover"></i>' : '');
      this.el.board.appendChild(d);
      this.tileEls.set(t, d);
      this.attachDrag(t, d);
      return d;
    }
  }

  drawDepth() {
    const el = this.root.querySelector('.depth-chip');
    if (!el) return;
    el.innerHTML = `<b>Layer ${this.depth}</b><span>×${ENDLESS.multFor(this.depth).toFixed(1)}</span>`;
  }

  layout() {
    const wrap = this.el.wrap.getBoundingClientRect();
    const cs = Math.floor(Math.min(wrap.width / W, wrap.height / H, 72));
    this.cs = Math.max(cs, 24);
    this.el.board.style.setProperty('--cs', `${this.cs}px`);
    this.el.board.style.width = `${this.cs * W}px`;
    this.el.board.style.height = `${this.cs * H}px`;
    for (const t of this.tiles) this.place(t);
  }

  place(t, px, py) {
    const d = this.tileEls.get(t);
    if (!d) return; // stone already sank (Dig Deeper)
    const { w, h } = tileSize(t);
    d.style.width = `${w * this.cs}px`;
    d.style.height = `${h * this.cs}px`;
    const x = px ?? t.x * this.cs;
    const y = py ?? t.y * this.cs;
    d.style.transform = `translate(${x}px, ${y}px)`;
  }

  attachDrag(t, d) {
    d.addEventListener('pointerdown', (e) => {
      if (!this.running || this.dragging || this.spectating || this.pausedAt != null || !this.canDrag(t)) return;
      e.preventDefault();
      if (this.buried.has(t.id)) { // stuck in the sand until dug out
        sfx.bad();
        d.classList.remove('nudge'); void d.offsetWidth; d.classList.add('nudge');
        return;
      }
      sfx.unlock();
      sfx.pick();
      this.dragging = t;
      const sx = e.clientX, sy = e.clientY;
      const ox = t.x * this.cs, oy = t.y * this.cs;
      const { w, h } = tileSize(t);
      let target = null;
      try { d.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      d.classList.add('dragging');
      const ghost = this.el.ghost;
      ghost.style.width = `${w * this.cs}px`;
      ghost.style.height = `${h * this.cs}px`;

      const move = (ev) => {
        const x = ox + ev.clientX - sx;
        const y = oy + ev.clientY - sy;
        this.place(t, x, y);
        this.dragMoved(t, x / this.cs, y / this.cs);
        const nx = Math.round(x / this.cs);
        const ny = Math.round(y / this.cs);
        const ok = canPlaceAt(this.tiles, t, nx, ny);
        target = ok ? { x: nx, y: ny } : null;
        const inBounds = nx >= 0 && ny >= 0 && nx + w <= W && ny + h <= H;
        ghost.className = `ghost show ${ok ? 'ok' : 'no'}`;
        ghost.style.display = inBounds ? '' : 'none';
        ghost.style.transform = `translate(${nx * this.cs}px, ${ny * this.cs}px)`;
      };
      const end = (cancel) => {
        d.removeEventListener('pointermove', move);
        d.removeEventListener('pointerup', up);
        d.removeEventListener('pointercancel', cancelH);
        d.classList.remove('dragging');
        ghost.className = 'ghost';
        this.dragging = null;
        this.commitDrop(t, target, cancel);
        this.dragEnded(t);
      };
      const up = () => end(false);
      const cancelH = () => end(true);
      d.addEventListener('pointermove', move);
      d.addEventListener('pointerup', up);
      d.addEventListener('pointercancel', cancelH);
      this.cancelDrag = cancelH;
    });
  }

  // Hooks that moves mode / turn-based PvP override.
  canDrag() { return true; }
  dragMoved() {}
  dragEnded() {}
  commitDrop(t, target, cancel) {
    if (!cancel && this.running && target && (target.x !== t.x || target.y !== t.y)) {
      t.x = target.x;
      t.y = target.y;
      sfx.drop();
      buzz(8);
      this.place(t);
      // One timestamp per move, used for combos and the scarab here AND sent for the server's
      // replay, so both sides score it the same. Spaced like the server does it.
      const last = this.moveLog.length ? this.moveLog[this.moveLog.length - 1][3] : -Infinity;
      this.moveAt = Math.max(Math.round(performance.now() - this.t0), last + MIN_MOVE_GAP_MS);
      const entry = [t.id, t.x, t.y, this.moveAt];
      this.moveLog.push(entry);
      this.opts.onMove?.(entry);
      this.updateScarab(this.moveAt / 1000);
      this.evaluate();
    } else {
      if (!cancel && !target) sfx.bad();
      this.place(t);
    }
  }

  evaluate(initial = false) {
    // buried stones are solid blocks: they neither spell nor join words
    const words = scanWords(this.tiles.filter((t) => !this.buried.has(t.id)), this.dict);
    const validTiles = new Set();
    const fresh = [];
    for (const w of words) {
      w.tiles.forEach((t) => validTiles.add(t));
      if (!initial && !this.found.has(w.text) && this.claimed.has(w.text)) {
        // a teammate already carved this word: no points, but it still counts as found
        const rec = { text: w.text, points: 0, claimed: true, len: w.text.length };
        this.found.set(w.text, rec);
        fresh.push({ w, rec });
        continue;
      }
      if (!initial && !this.found.has(w.text)) {
        const gold = this.goldId != null && w.tiles.some((t) => t.id === this.goldId);
        const now = this.moveAt ?? (performance.now() - this.t0);
        this.chain = now - this.lastWordAt <= COMBO_WINDOW ? this.chain + 1 : 1;
        this.lastWordAt = now;
        this.bestChain = Math.max(this.bestChain || 0, this.chain);
        const mult = this.opts.combos === false ? 1 : comboMult(this.chain);
        const layerMult = this.endless ? ENDLESS.multFor(this.depth) : 1;
        const points = Math.round((wordPoints(w.text, w.tiles, gold) * mult * layerMult) / 10) * 10;
        const rec = { text: w.text, points, gold, mult, len: w.text.length };
        if (this.endless) {
          rec.secs = ENDLESS.timeFor(w.text.length, w.text);
          this.leftMs = Math.min(this.maxMs, this.leftMs + rec.secs * 1000);
          this.carved += 1;
          const depth = 1 + Math.floor(this.carved / ENDLESS.wordsPerLayer);
          if (depth > this.depth) { this.depth = depth; this.drawDepth(); this.layerUp = true; }
        }
        this.found.set(w.text, rec);
        w.tiles.forEach((t) => this.usedTiles.add(t.id));
        this.score += points;
        fresh.push({ w, rec });
      }
    }
    for (const [t, d] of this.tileEls) d.classList.toggle('valid', validTiles.has(t));
    for (const { w, rec } of fresh) {
      for (const t of w.tiles) {
        const d = this.tileEls.get(t);
        d.classList.remove('flash');
        void d.offsetWidth;
        d.classList.add('flash');
      }
      this.popup(w, rec);
      if (rec.claimed) { sfx.bad(); continue; }
      this.addFeed(rec);
      this.opts.onWord?.(rec);
      sfx.word(rec.len, rec.gold);
      if (rec.mult > 1) sfx.combo(rec.mult);
      buzz(rec.len >= 5 ? [20, 40, 30] : 15);
    }
    if (!initial && fresh.some(({ rec }) => !rec.claimed)) this.brushSand(fresh.filter(({ rec }) => !rec.claimed).map(({ w }) => w));
    if (this.endless && !initial) {
      const scored = fresh.filter(({ rec }) => !rec.claimed);
      if (scored.length) this.sinkWords(scored.map(({ w }) => w));
      if (this.layerUp) { this.layerUp = false; this.layerBanner(); }
    }
    if (fresh.length) {
      this.showCombo();
      this.el.score.textContent = this.score.toLocaleString();
      this.el.score.classList.remove('bump');
      void this.el.score.offsetWidth;
      this.el.score.classList.add('bump');
      this.opts.onScore?.(this.score);
    }
  }

  popup(w, rec) {
    const xs = w.cells.map((c) => c.x), ys = w.cells.map((c) => c.y);
    const cx = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * this.cs;
    const cy = ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * this.cs;
    const p = document.createElement('div');
    p.className = `pop${rec.gold ? ' gold' : ''}`;
    if (rec.claimed) {
      p.classList.add('claimed');
      p.innerHTML = `<b>+0</b><small>${rec.text} · TEAMMATE HAS IT</small>`;
      p.style.left = `${cx}px`; p.style.top = `${cy}px`;
      this.el.board.appendChild(p);
      setTimeout(() => p.remove(), 1300);
      return;
    }
    const tags = [rec.text];
    if (rec.mult > 1) tags.push(`COMBO ×${rec.mult}`);
    if (rec.secs) tags.push(`+${rec.secs}s`);
    if (rec.gold) tags.push('SCARAB ×2');
    p.innerHTML = `<b>+${rec.points}</b><small>${tags.join(' · ')}</small>`;
    p.style.left = `${cx}px`;
    p.style.top = `${cy}px`;
    this.el.board.appendChild(p);
    setTimeout(() => p.remove(), 1300);
  }

  showCombo() {
    const c = this.el.combo;
    if (this.chain < 2 || this.opts.combos === false) { c.className = 'combo'; c.innerHTML = ''; return; }
    const next = comboMult(this.chain + 1);
    const m = comboMult(this.chain);
    c.innerHTML = `<b>${this.chain} chain</b><span>${m > 1 ? `×${m}` : `next ×${next}`}</span><i></i>`;
    c.className = 'combo show';
    c.style.setProperty('--win', `${COMBO_WINDOW}ms`);
    const bar = c.querySelector('i');
    bar.addEventListener('animationend', () => { if (performance.now() - this.t0 - this.lastWordAt >= COMBO_WINDOW - 50) c.className = 'combo'; });
  }

  // Golden scarab: lands on a seeded stone at seeded times (same for every player).
  updateScarab(elapsed) {
    const ev = this.scarabs.find((e) => elapsed >= e.start - 1.5 && elapsed < e.end);
    let target = ev?.tileId;
    if (ev && this.endless && !this.tiles.some((t) => t.id === target)) { // its stone already sank
      const open = this.tiles.filter((t) => !this.buried.has(t.id));
      target = open.length ? open[ev.tileId % open.length].id : null;
    }
    const active = ev && elapsed >= ev.start ? target : null;
    const warn = ev && elapsed < ev.start ? target : null;
    if (active !== this.goldId) {
      this.goldId = active;
      if (active != null) { sfx.scarab(); }
    }
    for (const [t, d] of this.tileEls) {
      d.classList.toggle('gold', t.id === active);
      d.classList.toggle('stir', t.id === warn);
    }
    const a = this.el.scarabAlert;
    if (active != null) {
      a.className = 'scarab-alert show';
      a.innerHTML = `${scarab('inline')} Scarab ×2 · ${Math.ceil(ev.end - elapsed)}s`;
    } else if (warn != null) {
      a.className = 'scarab-alert show soon';
      a.innerHTML = `${scarab('inline')} The scarab stirs…`;
    } else a.className = 'scarab-alert';
  }

  // Dig Deeper: carved words sink; the same number of new stones rise from the current layer.
  sinkWords(words) {
    const sinking = new Set();
    for (const w of words) for (const t of w.tiles) sinking.add(t);
    if (!sinking.size) return;
    if (this.dragging && sinking.has(this.dragging)) this.cancelDrag?.();
    this.tiles = this.tiles.filter((t) => !sinking.has(t));
    for (const t of sinking) {
      this.buried.delete(t.id);
      const d = this.tileEls.get(t);
      this.tileEls.delete(t);
      d?.classList.add('sink');
      setTimeout(() => d?.remove(), 450);
    }
    const risen = [];
    for (let i = 0; i < sinking.size; i++) {
      const k = this.stoneK++;
      const t = makeLayerTile(this.board.seed, k, this.depth, countVowels(this.tiles) < 4);
      if (!placeNewTile(this.tiles, t, this.board.seed, k, this.dict)) continue;
      this.tiles.push(t);
      if (this.depth >= 2 && this.buried.size < 3 && makeRng(`${this.board.seed}:bury${k}`)() < 0.15) this.buried.set(t.id, BRUSHES_TO_DIG); // never more than 3 buried at once
      const d = this.makeTileEl(t);
      d.style.visibility = 'hidden'; // shown with the rise animation once the old stones are gone
      this.place(t);
      risen.push(d);
    }
    setTimeout(() => {
      if (this.dead) return;
      for (const d of risen) { d.style.visibility = ''; d.classList.add('rise'); }
    }, 320);
  }

  layerBanner() {
    const b = document.createElement('div');
    b.className = 'layer-banner';
    b.innerHTML = `<b>Layer ${this.depth}</b><small>Rarer stones · ×${ENDLESS.multFor(this.depth).toFixed(1)} points · sand drains faster</small>`;
    this.el.board.appendChild(b);
    sfx.fanfare();
    setTimeout(() => b.remove(), 1800);
  }

  // Each new word brushes sand off buried stones touching it (up/down/left/right), once per word.
  brushSand(words) {
    if (!this.buried.size) return;
    const grid = buildGrid(this.tiles);
    const revealed = [];
    for (const w of words) {
      const touched = new Set();
      for (const c of w.cells) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const g = grid[c.y + dy]?.[c.x + dx];
          if (g && this.buried.has(g.tile.id)) touched.add(g.tile);
        }
      }
      for (const t of touched) {
        const left = this.buried.get(t.id) - 1;
        const d = this.tileEls.get(t);
        if (left > 0) {
          this.buried.set(t.id, left);
          d.classList.add('brushed');
          d.classList.remove('dust'); void d.offsetWidth; d.classList.add('dust');
          sfx.drop();
        } else {
          this.buried.delete(t.id);
          revealed.push(t);
        }
      }
    }
    for (const t of revealed) {
      const d = this.tileEls.get(t);
      d.classList.remove('buried', 'brushed');
      d.classList.add('unearth');
      d.querySelector('.sand-cover')?.remove();
      this.score += UNEARTH_BONUS;
      this.unearthed = (this.unearthed || 0) + 1;
      const p = document.createElement('div');
      p.className = 'pop gold';
      const { w: tw, h: th } = { w: t.dir === 'h' ? 2 : 1, h: t.dir === 'v' ? 2 : 1 };
      p.style.left = `${(t.x + tw / 2) * this.cs}px`;
      p.style.top = `${(t.y + th / 2) * this.cs}px`;
      p.innerHTML = `<b>+${UNEARTH_BONUS}</b><small>UNEARTHED</small>`;
      this.el.board.appendChild(p);
      setTimeout(() => p.remove(), 1300);
      sfx.scarab();
      buzz([15, 30, 15]);
    }
    if (revealed.length) {
      this.el.score.textContent = this.score.toLocaleString();
      this.opts.onScore?.(this.score);
      setTimeout(() => this.evaluate(), 0); // a freed stone may already complete a word where it lies
    }
  }

  // A teammate found a word: show it and stop it scoring for us.
  addTeamWord(text, points, name) {
    if (this.claimed.has(text)) return;
    this.claimed.add(text);
    this.el.feed.querySelector('.feed-empty')?.remove();
    const c = document.createElement('span');
    c.className = 'chip team';
    c.innerHTML = `${text}<b>${points}</b><i>${name}</i>`;
    this.el.feed.prepend(c);
  }

  addFeed(rec) {
    this.el.feed.querySelector('.feed-empty')?.remove();
    const c = document.createElement('span');
    c.className = `chip${rec.gold ? ' gold' : ''}`;
    c.innerHTML = `${rec.text}<b>${rec.points}</b>`;
    this.el.feed.prepend(c);
  }

  spectate() {
    if (this.spectating) return;
    this.spectating = true;
    this.cancelDrag?.();
    this.root.querySelector('.spectating').classList.add('show');
    this.root.querySelector('[data-spec]')?.remove();
    this.opts.onSpectate?.();
  }

  // 3-2-1 then go
  // 5-second "get ready" with the rules, then go. startAt (Date.now() ms) lets multiplayer rounds
  // begin at the same instant for everyone.
  async start(startAt = null) {
    const cd = this.el.countdown;
    const skip = startAt == null && new URLSearchParams(location.search).has('nocd');
    const playAt = startAt ?? Date.now() + (skip ? 0 : 5000);
    if (playAt - Date.now() > 300) {
      cd.innerHTML = '<div class="cd-card"><small>Get ready</small><div class="cd-num"></div></div>';
      cd.classList.add('show');
      const num = cd.querySelector('.cd-num');
      let shown = null;
      while (Date.now() < playAt) {
        const n = Math.ceil((playAt - Date.now()) / 1000);
        if (n !== shown) {
          shown = n;
          num.textContent = n;
          num.classList.remove('beat'); void num.offsetWidth; num.classList.add('beat');
          sfx.tick();
        }
        await new Promise((r) => setTimeout(r, 40));
        if (this.dead) return;
      }
      cd.innerHTML = '<div class="cd-go">DIG!</div>';
      sfx.gong();
      setTimeout(() => cd.classList.remove('show'), 600);
    }
    if (this.dead) return;
    this.running = true;
    this.lastTick = performance.now();
    this.t0 = performance.now() - Math.max(0, Date.now() - playAt); // joining late = less sand left
    this.lastSec = null;
    // Two clocks drive the round: animation frames (smooth) and a plain timer, because browsers
    // stop animation frames when Discord is minimised or the phone app is in the background.
    const loop = () => { if (this.dead) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    this.iv = setInterval(() => this.tick(), 250);
  }

  tick() {
    if (this.dead || this.finished || this.pausedAt != null) return;
    if (this.endless) return this.tickEndless();
    const dur = this.opts.duration * 1000;
    const left = Math.max(0, dur - (performance.now() - this.t0));
    const sec = Math.ceil(left / 1000);
    this.el.sandFill.style.transform = `scaleX(${left / dur})`;
    this.updateScarab((dur - left) / 1000);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      this.el.sandNum.textContent = sec;
      this.root.querySelector('.sand')?.classList.toggle('low', sec <= 10);
      if (sec <= 5 && sec > 0 && !document.hidden) sfx.tick();
      this.opts.onSecond?.(sec, this.opts.duration - sec);
    }
    if (left <= 0) this.finish();
  }

  tickEndless() {
    const nowP = performance.now();
    const dt = nowP - (this.lastTick ?? nowP);
    this.lastTick = nowP;
    this.leftMs -= dt * ENDLESS.drainFor(this.depth);
    this.survivedMs = (this.survivedMs || 0) + dt;
    const left = Math.max(0, this.leftMs);
    this.el.sandFill.style.transform = `scaleX(${left / this.maxMs})`;
    this.updateScarab(this.survivedMs / 1000);
    const sec = Math.ceil(left / 1000);
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      this.el.sandNum.textContent = sec;
      this.root.querySelector('.sand')?.classList.toggle('low', sec <= 10);
      if (sec <= 5 && sec > 0 && !document.hidden) sfx.tick();
      this.opts.onSecond?.(sec, Math.floor(this.survivedMs / 1000));
    }
    if (left <= 0) this.finish();
  }

  pause() {
    if (this.pausedAt != null || !this.running) return;
    this.pausedAt = performance.now();
    this.cancelDrag?.();
    this.root.querySelector('.round')?.classList.add('paused');
  }

  resume() {
    if (this.pausedAt == null) return;
    this.t0 += performance.now() - this.pausedAt;
    this.lastTick = performance.now(); // endless clock: don't count the paused time
    this.pausedAt = null;
    this.root.querySelector('.round')?.classList.remove('paused');
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    clearInterval(this.iv);
    this.running = false;
    this.cancelDrag?.();
    sfx.gong();
    buzz([40, 60, 40]);
    const words = [...this.found.values()].sort((a, b) => b.points - a.points);
    const longest = words.reduce((m, w) => Math.max(m, w.len), 0);
    const bonuses = [];
    if (longest >= 5) bonuses.push({ name: `Longest word (${longest} letters)`, points: longest * 25 });
    if (!this.endless && this.usedTiles.size === this.tiles.length && !this.spectating) bonuses.push({ name: 'Every stone used', points: 300 });
    const total = this.score + bonuses.reduce((s, b) => s + b.points, 0);
    const bestChain = this.bestChain || 0;
    const result = { base: this.score, bonuses, total, words, longest, bestChain, spectated: !!this.spectating };
    if (this.endless) Object.assign(result, { endless: true, depth: this.depth, carved: this.carved, survived: Math.round((this.survivedMs || 0) / 1000) });
    this.root.querySelector('.round').classList.add('over');
    this.opts.onFinish?.(result); // multiplayer reports the score right away, not after the animation
    this.endTimer = setTimeout(() => {
      if (this.dead) return; // the screen already moved on (e.g. the server ended the round)
      this.destroy();
      this.opts.onEnd?.(result);
    }, 1400);
    this.result = result;
  }

  destroy() {
    this.dead = true;
    this.running = false;
    this.closeRules?.();
    cancelAnimationFrame(this.raf);
    clearInterval(this.iv);
    clearTimeout(this.endTimer);
    window.removeEventListener('resize', this.onResize);
  }
}
