// One game of Anubis Connect on screen. The ConnectGame engine decides everything; this class
// draws the board, lets you trace a word (drag through stones, or tap them one by one), and
// shows what each action did.
//   Solo:   actions apply at once.
//   Online: opts.sendAct(action) sends it to the server instead (shared-board games); the server
//           echoes accepted actions back and main.js calls applyAct().
import { ConnectGame, SIZE, CELLS, MIN_WORD, POWERS, MAX_ANKHS, cellXY, touching, wordScore } from './connect.js';
import { VALUES, BRUSHES_TO_DIG, UNEARTH_BONUS } from './board.js';
import { ankh, eye } from './art.js';
import { sfx, buzz } from './sound.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const POWER_ICON = { storm: '🌪', transmute: '⚗', horus: '' };

export class ConnectRound {
  /**
   * @param root  container for the whole screen
   * @param dict  Set of words
   * @param opts  { seed, rounds, sand, label, me, auto, onQuit(), onEnd(result), onAct(ev),
   *                canAct(), sendAct(action), nameOf(id), roundInfo() }
   */
  constructor(root, dict, opts) {
    this.root = root;
    this.dict = dict;
    this.opts = opts;
    this.me = opts.me || 'me';
    this.game = new ConnectGame(opts.seed, dict, { rounds: opts.rounds, sand: opts.sand, auto: opts.auto, fixed: opts.fixed });
    this.path = [];
    this.tapMode = false;
    this.els = new Map(); // stone id -> element
    this.hint = null;
    this.mode = null;     // 'transmute' while picking a stone
    this.render();
    this.layout();
    this.onResize = () => this.layout();
    window.addEventListener('resize', this.onResize);
    // the space for the board also changes when the score bar or the feed fills in: follow it
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => { if (!this.dead) this.layout(); }); this.ro.observe(this.el.wrap); }
    this.drawBoard(true);
    this.drawHud();
    requestAnimationFrame(() => requestAnimationFrame(() => this.el.board.classList.add('anim')));
  }

  render() {
    this.root.innerHTML = `
      <section class="screen round connect">
        <header class="hud">
          <button class="icon-btn quit" aria-label="Leave game">✕</button>
          <div class="hud-mid">
            <div class="hud-label">${this.opts.label || 'Anubis Connect'}</div>
            <div class="sand"><div class="sand-fill"></div><span class="sand-num"></span></div>
          </div>
          <div class="hud-score"><small>Score</small><b>0</b></div>
        </header>
        ${this.opts.liveSlot ? '<div class="live"></div>' : ''}
        <div class="cn-trace"><b class="cn-word"></b><span class="cn-pts"></span><span class="cn-acts"><button class="cn-go" hidden>Carve it ✓</button><button class="cn-clear" hidden aria-label="Clear">✕</button></span></div>
        <div class="board-wrap">
          <div class="board cn-board">
            <div class="cn-cells">${Array.from({ length: CELLS }, () => '<i></i>').join('')}</div>
            <svg class="cn-line" aria-hidden="true"><polyline points="" /></svg>
            <svg class="cn-line cn-remote" aria-hidden="true"><polyline points="" /></svg>
            <div class="countdown"></div>
          </div>
        </div>
        <div class="cn-powers">
          <div class="cn-ankhs" title="Ankhs: collect them from stones that carry one, spend them on powers">${ankh('cn-ankh-ico')}<b>0</b><small>/ ${MAX_ANKHS}</small></div>
          ${Object.entries(POWERS).map(([k, p]) => `<button class="cn-power" data-power="${k}" title="${esc(p.hint)}"><span class="ico">${k === 'horus' ? eye('cn-eye-ico') : POWER_ICON[k]}</span><span class="nm">${p.name}</span><span class="cost">${ankh('cn-cost-ico')}${p.cost}</span></button>`).join('')}
        </div>
        <div class="cn-foot"><div class="feed"><span class="feed-empty">Drag through touching stones to spell a word, or tap them one by one</span></div><button class="cn-pass" data-pass>Pass</button></div>
        <div class="cn-letters" hidden><div class="cn-letters-box"><p>Change this stone to…</p><div class="cn-az">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `<button data-ch="${c}">${c}<sub>${VALUES[c]}</sub></button>`).join('')}</div><button class="cn-letters-x">Cancel</button></div></div>
      </section>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      board: q('.cn-board'), wrap: q('.board-wrap'), line: q('.cn-line polyline'), svg: q('.cn-line'), remote: q('.cn-remote polyline'), remoteSvg: q('.cn-remote'), countdown: q('.countdown'),
      word: q('.cn-word'), pts: q('.cn-pts'), go: q('.cn-go'), clear: q('.cn-clear'), trace: q('.cn-trace'),
      score: q('.hud-score b'), sandFill: q('.sand-fill'), sandNum: q('.sand-num'),
      ankhs: q('.cn-ankhs b'), feed: q('.feed'), letters: q('.cn-letters'), pass: q('[data-pass]'), live: q('.live'),
    };
    q('.quit').onclick = () => { sfx.click(); this.destroy(); this.opts.onQuit?.(); };
    this.el.go.onclick = () => { sfx.unlock(); this.submit(); };
    this.el.clear.onclick = () => { sfx.click(); this.clearPath(); };
    this.root.querySelectorAll('[data-power]').forEach((b) => { b.onclick = () => { sfx.unlock(); this.usePower(b.dataset.power); }; });
    this.el.pass.onclick = () => {
      if (!this.canAct()) return;
      if (!this.el.pass.dataset.sure) { // two taps, so a slip doesn't throw a round away
        sfx.click();
        this.el.pass.dataset.sure = '1'; this.el.pass.textContent = 'Pass this round?'; this.el.pass.classList.add('sure');
        this.passTimer = setTimeout(() => this.resetPass(), 3000);
        return;
      }
      this.resetPass();
      this.act(['p']);
    };
    this.el.letters.querySelector('.cn-letters-x').onclick = () => { sfx.click(); this.setMode(null); };
    this.el.letters.querySelectorAll('[data-ch]').forEach((b) => { b.onclick = () => { const i = this.pickCell; this.setMode(null); this.act(['t', i, b.dataset.ch]); }; });
    this.attachInput();
  }
  resetPass() { clearTimeout(this.passTimer); const b = this.el.pass; delete b.dataset.sure; b.textContent = 'Pass'; b.classList.remove('sure'); }

  layout() {
    const wrap = this.el.wrap.getBoundingClientRect();
    // a little smaller than the space there is, so the board never touches the power buttons
    const cs = Math.max(28, Math.floor(Math.min((wrap.width - 8) / SIZE, (wrap.height - 12) / SIZE, 92)));
    if (cs === this.cs) return;
    this.cs = cs;
    const b = this.el.board;
    b.style.setProperty('--cs', `${this.cs}px`);
    b.style.width = `${this.cs * SIZE}px`;
    b.style.height = `${this.cs * SIZE}px`;
    this.el.svg.setAttribute('viewBox', `0 0 ${this.cs * SIZE} ${this.cs * SIZE}`);
    this.el.remoteSvg.setAttribute('viewBox', `0 0 ${this.cs * SIZE} ${this.cs * SIZE}`);
    for (let i = 0; i < CELLS; i++) this.place(i);
    this.drawPath();
  }
  place(i) {
    const s = this.game.cells[i];
    const d = s && this.els.get(s.id);
    if (!d) return;
    const { x, y } = cellXY(i);
    d.style.width = `${this.cs}px`;
    d.style.height = `${this.cs}px`;
    d.style.transform = `translate(${x * this.cs}px, ${y * this.cs}px)`;
  }

  // ----- drawing -----
  // Make the screen match the engine: new stones drop in, moved stones slide, gone stones crumble.
  drawBoard(first = false) {
    const live = new Set();
    this.game.cells.forEach((s, i) => {
      live.add(s.id);
      let d = this.els.get(s.id);
      if (!d) {
        d = document.createElement('div');
        this.els.set(s.id, d);
        this.el.board.appendChild(d);
        d.innerHTML = '<span class="glyph"><b></b><sub></sub></span><em class="cn-badge"></em><span class="cn-ankh"></span>';
        d.className = 'tile cn-tile dir-s';
        if (!first) { d.classList.add('cn-drop'); setTimeout(() => d.classList.remove('cn-drop'), 450); }
      }
      d.dataset.cell = i;
      const letter = d.querySelector('.glyph b');
      if (letter.textContent && letter.textContent !== s.ch) { d.classList.remove('cn-flip'); void d.offsetWidth; d.classList.add('cn-flip'); }
      letter.textContent = s.ch;
      d.querySelector('.glyph sub').textContent = VALUES[s.ch];
      const was = d.classList.contains('buried');
      d.classList.toggle('buried', s.buried > 0);
      d.classList.toggle('brushed', s.buried > 0 && s.buried < BRUSHES_TO_DIG);
      if (s.buried && !d.querySelector('.sand-cover')) d.insertAdjacentHTML('beforeend', '<i class="sand-cover"></i>');
      if (!s.buried) d.querySelector('.sand-cover')?.remove();
      if (was && !s.buried) { d.classList.add('unearth'); setTimeout(() => d.classList.remove('unearth'), 700); }
      d.classList.toggle('cn-gold', s.lm === 2);
      d.classList.toggle('cn-lapis', s.lm === 3);
      d.classList.toggle('cn-eye', s.wm > 1);
      d.classList.toggle('cn-has-ankh', !!s.ankh && !s.buried);
      const badge = d.querySelector('.cn-badge');
      badge.innerHTML = s.wm > 1 ? `${eye('cn-badge-eye')}×2` : s.lm === 3 ? '3×' : s.lm === 2 ? '2×' : '';
      const a = d.querySelector('.cn-ankh');
      if (s.ankh && !s.buried) { if (!a.firstChild) a.innerHTML = ankh(); } else a.innerHTML = '';
      this.place(i);
    });
    for (const [id, d] of [...this.els]) {
      if (live.has(id)) continue;
      this.els.delete(id);
      d.classList.add('cn-crumble');
      setTimeout(() => d.remove(), 380);
    }
    this.drawHint();
  }

  drawHud() {
    const g = this.game;
    const info = this.opts.roundInfo?.() || { left: Math.max(0, g.rounds - g.round + 1), of: g.rounds, text: g.over ? 'Done' : `Round ${g.round} of ${g.rounds}` };
    this.el.sandFill.style.transform = `scaleX(${info.of ? info.left / info.of : 0})`;
    this.el.sandNum.textContent = info.text;
    const score = g.scores[this.me] || 0;
    if (score !== this.shownScore) {
      this.shownScore = score;
      this.el.score.textContent = score.toLocaleString();
      this.el.score.classList.remove('bump'); void this.el.score.offsetWidth; this.el.score.classList.add('bump');
      this.opts.onScore?.(score);
    }
    const have = g.ankhsOf(this.me);
    this.el.ankhs.textContent = have;
    const can = this.canAct();
    this.root.querySelectorAll('[data-power]').forEach((b) => {
      b.disabled = !can || have < POWERS[b.dataset.power].cost;
      b.classList.toggle('on', this.mode === b.dataset.power);
    });
    this.el.pass.hidden = !can;
    this.root.querySelector('.connect').classList.toggle('waiting', !can && !g.over);
  }

  drawPath() {
    const pts = this.path.map((i) => { const { x, y } = cellXY(i); return `${(x + 0.5) * this.cs},${(y + 0.5) * this.cs}`; }).join(' ');
    this.el.line.setAttribute('points', pts);
    const inPath = new Set(this.path);
    this.game.cells.forEach((s, i) => { const d = this.els.get(s.id); if (d) { d.classList.toggle('valid', inPath.has(i)); d.classList.toggle('cn-last', i === this.path[this.path.length - 1]); } });
    const text = this.path.map((i) => this.game.cells[i].ch).join('');
    const ok = text.length >= MIN_WORD && this.dict.has(text);
    this.el.word.textContent = text;
    this.el.trace.classList.toggle('ok', ok);
    this.el.trace.classList.toggle('has', !!text);
    this.el.pts.textContent = ok ? `+${wordScore(this.path.map((i) => this.game.cells[i]))}` : '';
    this.el.svg.classList.toggle('ok', ok);
    if (this.lastTrace !== pts) { this.lastTrace = pts; this.opts.onTrace?.(this.path); }
    this.el.go.hidden = !(this.tapMode && ok);
    this.el.clear.hidden = !(this.tapMode && text);
  }
  // The word another player is tracing right now (shared-board games).
  showRemotePath(path) {
    const ok = Array.isArray(path) ? path.filter((i) => Number.isInteger(i) && i >= 0 && i < CELLS) : [];
    this.el.remote.setAttribute('points', ok.map((i) => { const { x, y } = cellXY(i); return `${(x + 0.5) * this.cs},${(y + 0.5) * this.cs}`; }).join(' '));
    const cells = new Set(ok);
    this.game.cells.forEach((s, i) => this.els.get(s.id)?.classList.toggle('cn-theirs', cells.has(i)));
    if (!this.path.length && !this.el.trace.classList.contains('msg')) { this.el.word.textContent = ok.map((i) => this.game.cells[i].ch).join(''); this.el.trace.className = `cn-trace${ok.length ? ' has theirs' : ''}`; }
  }
  // "Get ready" before a multiplayer game starts (startAt: local clock, ms).
  async countdown(startAt) {
    const cd = this.el.countdown;
    if (startAt - Date.now() < 300) return;
    cd.innerHTML = '<div class="cd-card"><small>Get ready</small><div class="cd-num"></div></div>';
    cd.classList.add('show');
    const num = cd.querySelector('.cd-num');
    let shown = null;
    while (Date.now() < startAt) {
      const n = Math.ceil((startAt - Date.now()) / 1000);
      if (n !== shown) { shown = n; num.textContent = n; num.classList.remove('beat'); void num.offsetWidth; num.classList.add('beat'); sfx.tick(); }
      await new Promise((r) => setTimeout(r, 40));
      if (this.dead) return;
    }
    cd.innerHTML = '<div class="cd-go">CARVE!</div>';
    sfx.gong();
    setTimeout(() => cd.classList.remove('show'), 600);
    this.drawHud();
  }
  drawHint() {
    const cells = new Set(this.hint?.path || []);
    this.game.cells.forEach((s, i) => this.els.get(s.id)?.classList.toggle('cn-hint', cells.has(i)));
  }
  say(text, cls = '', ms = 2200) { // a short line in the word bar (why a word was refused, what a power did)
    clearTimeout(this.sayTimer);
    this.el.word.textContent = text;
    this.el.pts.textContent = '';
    this.el.trace.className = `cn-trace has msg ${cls}`;
    this.sayTimer = setTimeout(() => { if (!this.path.length) { this.el.trace.className = 'cn-trace'; this.el.word.textContent = ''; } }, ms);
  }

  // ----- input: drag through stones, or tap them one by one -----
  canAct() { return !this.game.over && !this.pending && !this.dead && (this.opts.canAct ? this.opts.canAct() : true); }
  cellAt(e, strict) {
    const r = this.el.board.getBoundingClientRect();
    const x = (e.clientX - r.left) / this.cs, y = (e.clientY - r.top) / this.cs;
    const cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= SIZE || cy >= SIZE) return -1;
    // while dragging, only the middle of a stone counts, so sliding diagonally doesn't clip the neighbours
    if (strict && Math.hypot(x - cx - 0.5, y - cy - 0.5) > 0.4) return -1;
    return cy * SIZE + cx;
  }
  attachInput() {
    const b = this.el.board;
    b.addEventListener('pointerdown', (e) => {
      if (this.dead) return;
      e.preventDefault();
      sfx.unlock();
      const i = this.cellAt(e, false);
      if (i < 0) return;
      if (this.mode === 'transmute') return this.pickForTransmute(i);
      if (!this.canAct()) return;
      const s = this.game.cells[i];
      if (s.buried) { sfx.bad(); const d = this.els.get(s.id); d.classList.remove('nudge'); void d.offsetWidth; d.classList.add('nudge'); return; }
      clearTimeout(this.sayTimer);
      const last = this.path[this.path.length - 1];
      this.down = { moved: false, startLen: this.path.length };
      if (this.tapMode && this.path.length) {
        if (i === last && this.path.length >= MIN_WORD) { this.down = null; return this.submit(); }
        if (i === this.path[this.path.length - 2] || i === last) { this.path.pop(); sfx.pick(); }
        else if (!this.path.includes(i) && touching(last, i)) { this.path.push(i); sfx.pick(); buzz(5); }
        else { this.path = [i]; this.tapMode = false; sfx.pick(); }
      } else { this.path = [i]; this.tapMode = false; sfx.pick(); buzz(5); }
      try { b.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.drawPath();
    });
    b.addEventListener('pointermove', (e) => {
      if (!this.down || !this.path.length) return;
      const i = this.cellAt(e, true);
      if (i < 0) return;
      const last = this.path[this.path.length - 1];
      if (i === last) return;
      if (i === this.path[this.path.length - 2]) { this.path.pop(); this.down.moved = true; sfx.pick(); }
      else if (!this.path.includes(i) && touching(last, i) && !this.game.cells[i].buried) { this.path.push(i); this.down.moved = true; sfx.pick(); buzz(5); }
      else return;
      this.drawPath();
    });
    const up = (cancel) => {
      const d = this.down;
      this.down = null;
      if (!d) return;
      if (cancel) return this.clearPath();
      if (d.moved) { // a drag: letting go carves the word
        this.tapMode = false;
        if (this.path.length >= 2) this.submit(); else this.clearPath();
      } else { this.tapMode = this.path.length > 0; this.drawPath(); } // a tap: keep building
    };
    b.addEventListener('pointerup', () => up(false));
    b.addEventListener('pointercancel', () => up(true));
  }
  clearPath() { this.path = []; this.tapMode = false; this.drawPath(); }

  submit() {
    const path = this.path.slice();
    const text = path.map((i) => this.game.cells[i].ch).join('');
    if (text.length < MIN_WORD || !this.dict.has(text)) {
      sfx.bad();
      this.el.board.classList.remove('cn-shake'); void this.el.board.offsetWidth; this.el.board.classList.add('cn-shake');
      this.clearPath();
      this.say(text.length < MIN_WORD ? 'Words need 3 letters or more' : `${text} is not a word`, 'bad');
      return;
    }
    this.clearPath();
    this.act(['w', path]);
  }

  // ----- powers -----
  usePower(k) {
    if (!this.canAct()) return;
    if (k === 'transmute') { sfx.click(); return this.setMode(this.mode === 'transmute' ? null : 'transmute'); }
    this.setMode(null);
    this.act([k === 'storm' ? 's' : 'h']);
  }
  setMode(mode) {
    this.mode = mode;
    this.pickCell = null;
    this.el.letters.hidden = true;
    this.root.querySelector('.connect').classList.toggle('picking', mode === 'transmute');
    if (mode === 'transmute') { this.clearPath(); this.say('Tap the stone you want to change'); }
    this.drawHud();
  }
  pickForTransmute(i) {
    if (this.game.cells[i].buried) return sfx.bad();
    sfx.pick();
    this.pickCell = i;
    this.game.cells.forEach((s, j) => this.els.get(s.id)?.classList.toggle('cn-last', j === i));
    this.el.letters.querySelectorAll('[data-ch]').forEach((b) => { b.disabled = b.dataset.ch === this.game.cells[i].ch; });
    this.el.letters.hidden = false;
  }

  // ----- doing an action -----
  act(a) {
    if (!this.canAct()) return;
    if (this.opts.sendAct) { this.pending = true; this.drawHud(); this.opts.sendAct(a); return; }
    this.applyAct(a, this.me);
  }
  // The server said no (shared-board games).
  rejectAct(why) { this.pending = false; sfx.bad(); if (why) this.say(why, 'bad'); this.drawHud(); }

  // Apply an action that is known to be allowed (ours, or one the server sent for any player).
  applyAct(a, by) {
    const hintN = a[0] === 'h' ? this.game.hints : null;
    const r = this.game.act(a, by);
    if (a[0] !== 'h') this.showRemotePath([]);
    if (by === this.me) this.pending = false;
    if (!r.ok) { if (by === this.me) { sfx.bad(); this.say(r.why, 'bad'); } this.drawHud(); return false; }
    const ev = r.ev;
    const mine = by === this.me;
    if (ev.type === 'word') this.showWord(ev, mine);
    else if (ev.type === 'storm') { this.hint = null; sfx.scarab(); this.el.board.classList.remove('cn-storm'); void this.el.board.offsetWidth; this.el.board.classList.add('cn-storm'); this.drawBoard(); if (!mine) this.say(`${this.opts.nameOf?.(by) || 'They'} called a Sandstorm`); }
    else if (ev.type === 'transmute') { this.hint = null; sfx.scarab(); this.drawBoard(); if (!mine) this.say(`${this.opts.nameOf?.(by) || 'They'} changed ${ev.from} to ${ev.ch}`); }
    else if (ev.type === 'horus') {
      if (mine) { // only the player who paid sees the word
        this.hint = this.game.findHint(hintN);
        sfx.scarab();
        this.drawHint();
        this.say(this.hint ? `The Eye of Horus sees ${this.hint.text}` : 'The Eye of Horus sees nothing here', 'horus', 9000);
      }
    } else if (ev.type === 'pass') { this.say(mine ? 'Round passed' : `${this.opts.nameOf?.(by) || 'They'} passed`); }
    else if (ev.type === 'round') { this.hint = null; this.drawBoard(); } // new bonus stones
    this.drawHud();
    this.opts.onAct?.(ev, a);
    if (this.game.over && this.game.auto && !this.opts.replay) setTimeout(() => this.finish(), 1100);
    return true;
  }

  showWord(ev, mine) {
    this.hint = null;
    // the stones that were used are still on screen: flash them, then let the board catch up
    const used = ev.path.map((i) => [...this.els.values()].find((d) => Number(d.dataset.cell) === i && !d.classList.contains('cn-crumble'))).filter(Boolean);
    for (const d of used) { d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash'); }
    const mid = ev.path.reduce((m, i) => { const { x, y } = cellXY(i); return { x: m.x + x + 0.5, y: m.y + y + 0.5 }; }, { x: 0, y: 0 });
    this.pop((mid.x / ev.path.length) * this.cs, (mid.y / ev.path.length) * this.cs, `+${ev.points}`, ev.text + (ev.long ? ' · long word' : '') + (ev.eye ? ' · ×2' : ''), ev.eye || ev.long);
    for (const j of ev.unearthed) { const { x, y } = cellXY(j); this.pop((x + 0.5) * this.cs, (y + 0.5) * this.cs, `+${UNEARTH_BONUS}`, 'UNEARTHED', true); }
    for (const j of ev.brushed) { const d = this.els.get(this.game.cells[j].id); if (d) { d.classList.remove('dust'); void d.offsetWidth; d.classList.add('dust'); } }
    sfx.word(ev.text.length, ev.eye);
    if (ev.unearthed.length) sfx.scarab();
    if (mine) buzz(ev.text.length >= 5 ? [20, 40, 30] : 15);
    if (ev.ankhs && mine) { const a = this.root.querySelector('.cn-ankhs'); a.classList.remove('gain'); void a.offsetWidth; a.classList.add('gain'); }
    this.addFeed(ev, mine ? null : this.opts.nameOf?.(ev.by));
    setTimeout(() => { if (!this.dead) this.drawBoard(); }, 260);
  }
  pop(x, y, big, small, gold) {
    const p = document.createElement('div');
    p.className = `pop${gold ? ' gold' : ''}`;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.innerHTML = `<b>${esc(big)}</b><small>${esc(small)}</small>`;
    this.el.board.appendChild(p);
    setTimeout(() => p.remove(), 1300);
  }
  addFeed(ev, who = null) {
    this.el.feed.querySelector('.feed-empty')?.remove();
    const c = document.createElement('span');
    c.className = `chip${ev.eye ? ' gold' : ''}${who ? ' team' : ''}`;
    c.innerHTML = `${esc(ev.text)}<b>${ev.points + ev.bonus}</b>${who ? `<i>${esc(who)}</i>` : ''}`;
    this.el.feed.prepend(c);
  }

  // Rebuild everything from the engine (after catching up on a game already in progress).
  redrawAll() {
    for (const d of this.els.values()) d.remove();
    this.els.clear();
    this.el.board.querySelectorAll('.pop, .cn-tile').forEach((d) => d.remove());
    this.path = []; this.hint = null;
    this.drawBoard(true);
    this.drawPath();
    this.el.feed.innerHTML = this.game.words.length ? '' : '<span class="feed-empty">Words show up here</span>';
    for (const w of this.game.words) this.addFeed({ text: w.text, points: w.points, bonus: 0, eye: w.eye }, w.by === this.me ? null : this.opts.nameOf?.(w.by));
    this.drawHud();
  }

  // Rebuild this player's own board from the server's list of their actions (rejoining a race).
  restore(log) {
    const g = new ConnectGame(this.opts.seed, this.dict, { rounds: this.opts.rounds, sand: this.opts.sand, auto: this.opts.auto, fixed: this.opts.fixed });
    for (const a of log) if (!g.act(a, this.me).ok) break;
    this.game = g;
    this.pending = false;
    this.redrawAll();
    if (g.over && g.auto) this.finish();
  }

  finish() {
    if (this.finished || this.dead) return;
    this.finished = true;
    sfx.gong();
    buzz([40, 60, 40]);
    const result = { ...this.game.result(this.me), actions: this.game.log.slice() };
    this.result = result;
    this.root.querySelector('.connect')?.classList.add('over');
    this.opts.onFinish?.(result);
    this.endTimer = setTimeout(() => { if (this.dead) return; this.destroy(); this.opts.onEnd?.(result); }, 900);
  }

  destroy() {
    this.dead = true;
    clearTimeout(this.endTimer); clearTimeout(this.sayTimer); clearTimeout(this.passTimer);
    window.removeEventListener('resize', this.onResize);
    this.ro?.disconnect();
  }
}
