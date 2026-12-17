// Engine: moves-mode determinism, replay, tampering. Usage: node tests/engine.mjs .
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// Engine test: greedy player makes word-forming moves; replay must give identical results.
import fs from 'node:fs';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const { generateBoard, canPlaceAt, scanWords, W, H } = await import(`${ROOTURL}/client/src/board.js`);
const { MovesGame, replay } = await import(`${ROOTURL}/client/src/moves.js`);
const list = fs.readFileSync(`${root}/client/public/words.txt`, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean);
const dict = new Set(list);

// best single move: the one that creates the most new (unfound) word letters
export function bestMove(g) {
  let best = null;
  for (const t of g.tiles) {
    if (g.buried.has(t.id)) continue;
    const ox = t.x, oy = t.y;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if ((x === ox && y === oy) || !canPlaceAt(g.tiles, t, x, y)) continue;
      t.x = x; t.y = y;
      const v = scanWords(g.tiles.filter((s) => !g.buried.has(s.id)), dict).filter((w) => !g.found.has(w.text)).reduce((a, w) => a + w.text.length, 0);
      if (!best || v > best.v) best = { v, id: t.id, x, y };
    }
    t.x = ox; t.y = oy;
  }
  return best;
}

let fails = 0;
const check = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
for (const fresh of [false, true]) {
  const board = generateBoard(`test-${fresh}`, dict, list);
  const g = new MovesGame(board, dict, { limit: 60, fresh });
  let words = 0;
  while (!g.over) {
    const m = bestMove(g);
    const r = g.move(m.id, m.x, m.y);
    check(r.ok, `move rejected ${r.why}`);
    words += r.ev.words.length;
  }
  const res = g.result('me');
  const again = replay(generateBoard(`test-${fresh}`, dict, list), dict, { limit: 60, fresh }, g.moves);
  check(again && again.result('me').total === res.total, 'replay total differs');
  console.log(`fresh=${fresh}: ${words} words, total ${res.total}, best chain ${res.bestChain}, scarab words ${res.words.filter((w) => w.gold).length}, unearthed bonus in base`);
  // tampering: an illegal move must fail replay
  const bad = g.moves.slice(); bad[5] = [bad[5][0], 99, 99];
  check(replay(generateBoard(`test-${fresh}`, dict, list), dict, { limit: 60, fresh }, bad) === null, 'tampered replay accepted');
  check(replay(generateBoard(`test-${fresh}`, dict, list), dict, { limit: 60, fresh }, [...g.moves, g.moves[0]]) === null, 'over-limit replay accepted');
}
console.log(fails ? `${fails} FAILURES` : 'ENGINE OK');
