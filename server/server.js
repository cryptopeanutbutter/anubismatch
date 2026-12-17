// Serves the built game and does the Discord OAuth token exchange (the client secret must stay here).
// relay.js adds the WebSocket room relay on /api/ws so call rooms / lobbies play live together.
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay.js';

const CLIENT_ID = process.env.VITE_DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
// Optional extra Discord apps (e.g. a second test app): DISCORD_EXTRA_APPS=id:secret,id:secret
const SECRETS = new Map([[CLIENT_ID, CLIENT_SECRET]]);
for (const pair of (process.env.DISCORD_EXTRA_APPS || '').split(',')) {
  const [id, secret] = pair.split(':').map((x) => x?.trim());
  if (id && secret) SECRETS.set(id, secret);
}

const app = express();
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ ok: true, discord: Boolean(CLIENT_ID && CLIENT_SECRET) }));

app.post('/api/token', async (req, res) => {
  const code = req.body?.code;
  const appId = typeof req.body?.client_id === 'string' ? req.body.client_id : CLIENT_ID;
  const secret = SECRETS.get(appId);
  if (!secret) {
    console.warn('[token] no secret for app', appId, '- add it to .env (DISCORD_EXTRA_APPS=id:secret)');
    return res.status(400).json({ error: `server has no secret for app ${appId}` });
  }
  if (typeof code !== 'string' || !code) return res.status(400).json({ error: 'missing code' });
  try {
    const r = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: appId, client_secret: secret, grant_type: 'authorization_code', code }),
    });
    const data = await r.json();
    if (!r.ok || !data.access_token) {
      console.warn('[token] discord said', r.status, data.error || '');
      return res.status(400).json({ error: `discord rejected the code (${data.error || r.status})` });
    }
    res.json({ access_token: data.access_token });
  } catch (e) {
    console.error('[token]', e);
    res.status(502).json({ error: 'could not reach discord' });
  }
});

app.use(express.static(dist));
const port = Number(process.env.PORT) || 3001;
const host = process.env.HOST || undefined; // production: HOST=127.0.0.1 so only the HTTPS proxy can reach it
const server = app.listen(port, host, () => {
  console.log(`Anubis Match on http://${host || 'localhost'}:${port}`);
  if (!CLIENT_ID || !CLIENT_SECRET) console.log('  (no Discord credentials yet: fill .env to enable login inside Discord)');
});
attachRelay(server);
