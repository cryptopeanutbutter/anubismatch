// Turn clock + away detection (takes ~70s). Usage: node tests/turn-clock.mjs . <port>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
﻿import { createRequire } from 'node:module';
const root = path.resolve(process.argv[2] || '.');
const ROOTURL = pathToFileURL(root).href;
const WebSocket = createRequire(`${root}/package.json`)('ws');
const ws = new WebSocket(`ws://localhost:${process.argv[3]}/api/ws`);
const send = (t, d = {}) => ws.send(JSON.stringify({ t, ...d }));
let room = null; const t0 = Date.now();
ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.t === 'room') room = m.room; });
ws.on('open', async () => {
  send('hello', { guestId: 'solo', name: 'solo' });
  await new Promise((r) => setTimeout(r, 300));
  send('create', {}); await new Promise((r) => setTimeout(r, 300));
  send('settings', { mode: 'turns', clock: 30, turnsEach: 4 }); await new Promise((r) => setTimeout(r, 300));
  send('start');
  const iv = setInterval(() => {
    const tb = room?.match?.tb;
    if (room?.phase === 'final') {
      clearInterval(iv);
      console.log(`final after ${Math.round((Date.now() - t0) / 1000)}s, afk=${JSON.stringify(tb.afk)}, turnNo=${tb.turnNo}/${tb.totalTurns}`);
      console.log(tb.afk.length === 1 && Date.now() - t0 > 60000 && Date.now() - t0 < 75000 ? 'CLOCK OK' : 'CLOCK FAIL');
      process.exit(0);
    }
  }, 500);
  setTimeout(() => { console.log('CLOCK FAIL (timeout)', JSON.stringify(room?.match?.tb)); process.exit(1); }, 90000);
});

