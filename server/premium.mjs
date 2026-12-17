// Switch premium on or off for a player by hand (there is no payment system yet).
//   node server/premium.mjs add <discord id> [note]
//   node server/premium.mjs remove <discord id>
//   node server/premium.mjs list
// The creator(s) in .env (OWNER_IDS) are always premium and don't need to be added.
// The change applies the next time that player opens the game.
import 'dotenv/config';
import { setPremium, listPremium, isOwner } from './replay-store.js';

const [cmd, id, ...note] = process.argv.slice(2);
if (cmd === 'add' && id) { setPremium(id, true, note.join(' ')); console.log(`premium ON for ${id}`); }
else if (cmd === 'remove' && id) { setPremium(id, false); console.log(`premium OFF for ${id}${isOwner(id) ? ' (still premium: listed in OWNER_IDS)' : ''}`); }
else if (cmd === 'list') {
  const rows = listPremium();
  console.log(`OWNER_IDS: ${process.env.OWNER_IDS || '(none)'}`);
  for (const r of rows) console.log(`${r.id}  since ${new Date(r.since).toISOString().slice(0, 10)}  ${r.note || ''}`);
  if (!rows.length) console.log('(nobody else has premium)');
} else console.log('usage: node server/premium.mjs add|remove <discord id> [note]   |   node server/premium.mjs list');
