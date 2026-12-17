// Anubis Connect engine (no server needed). Usage: node tests/connect.mjs .
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const root = path.resolve(process.argv[2] || '.');
const { ConnectGame, replayConnect, wordScore, touching, CELLS, MAX_ANKHS, START_ANKHS, POWERS } = await import(`${pathToFileURL(root).href}/client/src/connect.js`);
const list = fs.readFileSync(`${root}/client/public/words.txt`, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const dict = new Set(list);
let fails = 0;
const check = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };

// boards always have plenty of words, and are the same for the same seed
let minWords = 1e9, sumBest = 0, t0 = Date.now();
for (let n = 0; n < 40; n++) {
  const g = new ConnectGame(`t${n}`, dict, { sand: n % 5 });
  const w = g.findWords();
  minWords = Math.min(minWords, w.length); sumBest += w[0]?.points || 0;
  if (n === 0) check(JSON.stringify(g.cells) === JSON.stringify(new ConnectGame('t0', dict, { sand: 0 }).cells), 'same seed, same board');
  if (g.cells.filter((s) => s.buried).length !== n % 5) check(false, `seed t${n}: wrong number of buried stones`);
}
check(minWords >= 15, `every board has words to find (fewest: ${minWords}, average best word ${Math.round(sumBest / 40)} pts, ${Date.now() - t0}ms for 40 boards)`);

// a full solo run, greedy: 5 rounds, then over
const g = new ConnectGame('run1', dict, { rounds: 5, sand: 2 });
check(g.cells.filter((s) => s.wm === 2).length === 1 && g.cells.filter((s) => s.lm === 2).length === 1 && !g.cells.some((s) => s.lm === 3), 'round 1: one Eye of Ra, one Gold, no Lapis yet');
check(g.act(['w', [0, 0, 1]]).ok === false && g.act(['w', [0, 2, 4]]).ok === false && g.act(['w', [0]]).ok === false, 'repeats, jumps and short traces are refused');
const buriedCell = g.cells.findIndex((s) => s.buried);
check(g.act(['w', [buriedCell, ...g.findWords()[0].path]]).ok === false, 'a buried stone can\'t be used');
let unearthed = 0, expect = 0;
for (let r = 1; r <= 5; r++) {
  const best = g.findWords()[0];
  const before = g.scores.me || 0;
  const res = g.act(['w', best.path]);
  expect += best.points + res.ev.bonus;
  unearthed += res.ev.unearthed.length;
  if (!res.ok || g.scores.me - before !== best.points + res.ev.bonus) check(false, `round ${r}: score mismatch`);
  if (r === 1) check(g.round === 2 && g.cells.filter((s) => s.lm === 3).length === 1, 'round 2 adds a Lapis stone');
}
check(g.over && g.result().total === expect && g.result().words.length === 5, `5 words, then the game is over (total ${g.result().total})`);
check(g.act(['w', [0, 1, 2]]).ok === false, 'no moves after the end');
check(g.cells.every((s) => s && /^[A-Z]$/.test(s.ch)) && g.cells.length === CELLS, 'the board is always full');
const again = replayConnect('run1', dict, { rounds: 5, sand: 2 }, g.log);
check(again && again.result().total === g.result().total && JSON.stringify(again.cells) === JSON.stringify(g.cells), 'replaying the actions gives the same game');
check(replayConnect('run1', dict, { rounds: 5, sand: 2 }, [...g.log, ['w', g.log[0][1]]]) === null, 'a sixth word is refused');

// powers and ankhs
const p = new ConnectGame('pow', dict, { rounds: 5 });
check(p.ankhsOf('me') === START_ANKHS, `start with ${START_ANKHS} ankhs`);
check(p.act(['h']).ok === false, 'Eye of Horus refused without 4 ankhs');
const lettersBefore = p.cells.map((s) => s.ch).sort().join('');
check(p.act(['s']).ok && p.ankhsOf('me') === START_ANKHS - 1 && p.cells.map((s) => s.ch).sort().join('') === lettersBefore && p.round === 1, 'Sandstorm: 1 ankh, same stones in new places, round unchanged');
const cell = p.cells.findIndex((s) => s.ch !== 'Q');
check(p.act(['t', cell, 'Q']).ok === false, 'Transmute refused without 3 ankhs');
p.ankhs.me = 9;
check(p.act(['t', cell, 'Q']).ok && p.cells[cell].ch === 'Q' && p.ankhsOf('me') === 6, 'Transmute: 3 ankhs, the letter changes');
check(p.act(['t', cell, 'q']).ok === false && p.act(['t', 99, 'A']).ok === false, 'bad Transmute input refused');
const hint = p.findHint(0);
check(p.act(['h']).ok && p.ankhsOf('me') === 2 && hint && dict.has(hint.text) && p.read(hint.path) === hint.text, `Eye of Horus: 4 ankhs, shows a real word on the board (${hint?.text})`);
check(JSON.stringify(p.findHint(0)) === JSON.stringify(hint), 'the same hint on every device');
p.ankhs.me = 9;
const withAnkhs = p.findWords().find((w) => w.path.filter((i) => p.cells[i].ankh).length >= 2);
if (withAnkhs) { p.act(['w', withAnkhs.path]); check(p.ankhsOf('me') === MAX_ANKHS, `ankhs stop at ${MAX_ANKHS}`); }
check(p.act(['p']).ok && p.played === (withAnkhs ? 2 : 1), 'pass uses up a round');

// sand: words next to a buried stone dig it out, with a bonus and an ankh
let dug = false;
for (let n = 0; n < 30 && !dug; n++) {
  const s = new ConnectGame(`sand${n}`, dict, { rounds: 7, sand: 4 });
  for (let r = 0; r < 7 && !s.over; r++) {
    const near = (w) => w.path.some((i) => s.cells.some((c, j) => c.buried && touching(i, j)));
    const w = s.findWords().find(near) || s.findWords()[0];
    const a0 = s.ankhsOf('me'), sc0 = s.scores.me || 0;
    const res = s.act(['w', w.path]);
    if (res.ev.unearthed.length) {
      dug = true;
      const fromStones = w.path.length; // upper bound on ankhs from the word itself
      check(s.scores.me - sc0 === w.points + 40 * res.ev.unearthed.length && s.ankhsOf('me') > a0 - 0 && res.ev.ankhs >= res.ev.unearthed.length && fromStones > 0, `unearthing pays +40 and an ankh (${w.text}, +${res.ev.bonus})`);
      check(s.cells.filter((c) => c.buried).length <= 4, 'never more buried stones than the setting');
      break;
    }
  }
}
check(dug, 'buried stones can be dug out');

// turn-based style: several players on one board, rounds advance only when told
const t = new ConnectGame('tb', dict, { rounds: 3, auto: false });
for (const who of ['a', 'b']) t.act(['w', t.findWords()[0].path], who);
check(t.round === 1 && t.scores.a > 0 && t.scores.b > 0, 'shared board: both players score in round 1');
t.nextRound(); t.nextRound(); t.nextRound();
check(t.over, 'the game ends after the last round');
// "Set in stone": the board never changes and a word can be carved once
const f = new ConnectGame('fix', dict, { rounds: 5, fixed: true });
const letters0 = f.cells.map((s) => s.ch).join('');
const w0 = f.findWords()[0];
check(f.act(['w', w0.path]).ok && f.cells.map((s) => s.ch).join('') === letters0, 'Set in stone: the letters stay after a word');
check(f.act(['w', w0.path]).ok === false && !f.findWords().some((w) => w.text === w0.text), 'Set in stone: the same word can\'t be carved twice');
check(w0.path.every((i) => !f.cells[i].ankh), 'Set in stone: an ankh is collected once');
while (!f.over) f.act(['w', f.findWords()[0].path]);
const f2 = replayConnect('fix', dict, { rounds: 5, fixed: true }, f.log);
check(f2 && f2.result().total === f.result().total && f.result().words.length === 5, `Set in stone: replays the same (${f.result().total})`);
check(replayConnect('fix', dict, { rounds: 5 }, f.log)?.result().total !== f.result().total, 'a Set in stone run does not pass as a normal run');
const tn = new ConnectGame('tbn', dict, { rounds: 2, auto: false });
check(tn.act(['n'], 'a').ok && tn.round === 2 && !new ConnectGame('x', dict).act(['n']).ok, 'round markers only work on shared boards');

check(wordScore([{ ch: 'Q', lm: 3 }, { ch: 'I', wm: 2 }, { ch: 'Z' }]) === (27 + 1 + 9) * 2 * 10, 'Lapis triples a letter, the Eye of Ra doubles the word');
check(POWERS.storm.cost === 1 && POWERS.transmute.cost === 3 && POWERS.horus.cost === 4, 'power costs 1 / 3 / 4');

console.log(fails ? `${fails} FAILURES` : 'CONNECT OK');
process.exit(fails ? 1 : 0);
