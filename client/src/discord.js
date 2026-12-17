// Discord Activity glue: SDK handshake, login, and the live list of people in this activity instance.
// Everyone in the same voice call who opens the game shares one instanceId = one "call room".
export const inDiscord = new URLSearchParams(location.search).has('frame_id');

export const discord = {
  sdk: null,
  status: inDiscord ? 'connecting' : 'off', // off | connecting | ready | error
  error: '',
  step: '',
  user: null, // { id, username, global_name, avatar }
  token: null,
  instanceId: null,
  participants: [], // [{ id, username, global_name, avatar }]
};

// Inside Discord every request goes through Discord's proxy; /.proxy/ maps to our URL Mapping for "/".
export const apiUrl = (path) => (inDiscord ? `/.proxy${path}` : path);

const listeners = new Set();
export function onDiscordChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((fn) => { try { fn(discord); } catch (e) { console.error(e); } });

export const discordName = (u) => u?.global_name || u?.username || 'Player';

// Each login step gets a time limit so a stuck step shows up as a clear error instead of hanging.
function step(name, promise, ms = 20000) {
  discord.step = name;
  emit();
  let timer;
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => {
      const why = discord.closed ? ` (Discord closed it: ${discord.closed.code} ${discord.closed.message || ''})`
        : ` (${discord.msgCount} msg: ${discord.msgLog.join(' | ') || 'none'})`;
      rej(new Error(`${name} timed out${why}`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer)); // stop the timer once the step settles
}

// Watch raw messages from Discord: the SDK swallows CLOSE replies, which carry the real reason.
discord.msgCount = 0;
discord.closed = null;
discord.msgLog = [];
if (inDiscord) {
  window.addEventListener('message', (e) => {
    discord.msgCount += 1;
    if (Array.isArray(e.data) && e.data[0] === 3 && e.source) discord.hello = { source: e.source, origin: e.origin };
    if (discord.msgLog.length < 3) {
      let body = '';
      try { body = JSON.stringify(e.data).slice(0, 140); } catch { body = String(e.data).slice(0, 140); }
      discord.msgLog.push(`from ${e.origin || 'unknown'}: ${body}`);
    }
    if (Array.isArray(e.data) && e.data[0] === 2) discord.closed = e.data[1] || { code: '?' }; // opcode 2 = CLOSE
  });
}

export async function initDiscord() {
  if (!inDiscord) return discord;
  // Discord serves the activity from <application id>.discordsays.com, so the real app id is in
  // the address. Prefer it over the build setting: a mismatch makes Discord ignore the handshake.
  const fromHost = location.hostname.match(/^(\d{15,22})\.discordsays\.com$/)?.[1];
  const clientId = fromHost || import.meta.env.VITE_DISCORD_CLIENT_ID;
  discord.clientId = clientId;
  try {
    if (!clientId) throw new Error('VITE_DISCORD_CLIENT_ID missing from .env');
    const { DiscordSDK } = await import('@discord/embedded-app-sdk');
    const sdk = new DiscordSDK(clientId);
    discord.sdk = sdk;
    // Discord's newer launcher ("discord_shim") announces itself with a HELLO (opcode 3) once it is
    // listening. The SDK fires its handshake immediately and ignores HELLO, so if the handshake went
    // out before the launcher was ready it is lost and READY never comes. Re-send it on HELLO, and
    // keep retrying every 2s until Discord answers.
    // Reply to the exact window that said HELLO (with the new launcher that can differ from
    // window.parent / document.referrer, which is where the SDK sends its handshake by default).
    const aim = () => {
      if (!discord.hello) return;
      sdk.source = discord.hello.source;
      sdk.sourceOrigin = discord.hello.origin;
    };
    const onHello = (e) => { if (Array.isArray(e.data) && e.data[0] === 3 && !sdk.isReady) { aim(); sdk.handshake(); } };
    window.addEventListener('message', onHello);
    if (discord.hello) { aim(); sdk.handshake(); } // HELLO arrived before the SDK loaded
    const retry = setInterval(() => {
      if (sdk.isReady) { clearInterval(retry); window.removeEventListener('message', onHello); return; }
      sdk.handshake();
    }, 2000);
    await step('handshake', sdk.ready()); // tells Discord we loaded; without this the activity spins forever
    discord.instanceId = sdk.instanceId;

    // Login: Discord gives us a one-time code, our server swaps it for a token (needs the client secret).
    const { code } = await step('authorize', sdk.commands.authorize({
      client_id: clientId,
      response_type: 'code',
      state: '',
      prompt: 'none',
      scope: ['identify', 'guilds'],
    }), 60000);
    const res = await step('token', fetch(apiUrl('/api/token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, client_id: clientId }),
    }));
    if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
    const { access_token } = await res.json();
    const auth = await step('authenticate', sdk.commands.authenticate({ access_token }));
    if (!auth) throw new Error('authenticate failed');
    discord.user = auth.user;
    discord.token = access_token;

    const { participants } = await step('participants', sdk.commands.getInstanceConnectedParticipants());
    discord.participants = participants;
    sdk.subscribe('ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE', (e) => {
      discord.participants = e.participants;
      emit();
    });
    discord.status = 'ready';
  } catch (e) {
    console.error('[discord]', e);
    discord.status = 'error';
    discord.error = String(e?.message || e);
  }
  emit();
  return discord;
}
