# Anubis Match: setup and deployment

Start here. This file covers getting it running,
on your machine and on a VPS.

**Anubis Match** is an Egyptian word-tile game that runs as a **Discord Activity** and also works in
a normal browser. The client is Vite with plain JavaScript; the server is a single Node process
(Express + `ws`).

---

## 1. What changed since the first handover

**New modes**
- **Moves:** in Singleplayer there's no timer, just 60, 90 or 120 moves.
- **Turn-based PvP:** in Multiplayer, up to 4 players share one board and take turns. The server owns the board.

**Every score is computed by the server now.** Players' devices only send their moves and the
server replays them; nothing a device reports as a score is trusted. This covers:
- Classic
- Ranked
- Dig Deeper
- Moves
- turn-based
- the weekly leaderboards

**Anti-cheat and anti-abuse**
- Ranked needs a Discord login from an account at least 14 days old.
- The same two players trade Elo at most 3 times per 24h.
- Each connection has a message rate limit.

**Changes to existing behaviour**
- Combos were nerfed and are the same in every mode: the 3rd word in a chain is ×1.5, then +0.25 per word, capped at ×3.
- The rules pop-up at the start of rounds is gone. The menu and the in-round `?` still have the rules.
- The temporary `/api/debug` route is gone.
- The test Discord app was removed from `.env`.
- The name is "Anubis Match" everywhere.

**Tooling**
- `deploy/` holds a hardened VPS setup and a one-command deploy.
- `tests/` holds automated tests for the engine, anti-cheat, turn-based, Elo and rate limits.

---

## 2. Run it locally

You need **Node 22+** for development; Vite needs it.

```bash
npm ci
cp .env.example .env        # fill in the Discord client id + secret (see section 3)
npm run dev                 # Vite on :5173 with hot reload, plus the server on :3001
```

Open `http://localhost:5173`. It works without Discord as a guest; guests can't use Ranked or the
leaderboards.

**Shortcuts** (add to the URL):
- `?demo=solo|moves|endless|daily|multi|host|ranked|weekly|how|settings` jumps straight to a screen.
- `&nocd` skips the countdown.
- `&dur=10` sets the round length.

**Turn-based test:** open two browser tabs, create a lobby in one, join with its code in the other,
and set Game mode → Turn-based.

**Dev-only environment variables** (server):
- `TOG_TEST_DUR=10` forces short rounds.
- `TOG_LB_GUESTS=1` lets guests onto the leaderboards and into Ranked. Never set this in production.
- `TOG_ELO_FILE`, `TOG_WEEKLY_FILE` point at other data files.

**Tests**
```bash
bash tests/run-all.sh          # ~1 min, runs everything on throwaway data files
bash tests/run-all.sh --slow   # also the 70s turn-clock test
```

**Running it inside Discord while developing:** `discord.sh` builds, starts the server and opens a
Cloudflare quick tunnel. Put the printed `*.trycloudflare.com` host in the portal's URL Mappings
(section 3). The tunnel URL changes every restart.

---

## 3. Discord Developer Portal

1. Create an application at https://discord.com/developers/applications and enable **Activities**.
2. Copy the **Application ID** into `VITE_DISCORD_CLIENT_ID`, and copy **OAuth2 → Client Secret**
   into `DISCORD_CLIENT_SECRET`. The client id is baked into the build, so set `.env` before
   `npm run build`.
3. **Activities → URL Mappings:** PREFIX `/`, TARGET = your domain, host only
   (e.g. `play.example.com`).
4. **Before launch:** reset the client secret. The old one was pasted in chats during development.
   Delete the old duplicate/test app if it still exists.

The client and server use these Discord endpoints:
- `POST /api/token`: swaps the OAuth code for a token; the secret only lives on the server.
- `users/@me`: the server checks who each player really is.

---

## 4. Deploy to a VPS

Use a **dedicated** box. It must not hold anything sensitive (wallets, other services' secrets),
because this is a public web service.

**Size:** the server idles at about 70MB of RAM. 1 vCPU and 1–2 GB RAM on Ubuntu 24.04 is plenty;
my estimate is several hundred games at once.

### What the setup gives you
```
Discord ──HTTPS──> Caddy :443 (Let's Encrypt) ──> 127.0.0.1:3001  node server/server.js
                                                   user "anubis", systemd-hardened
code:    /opt/anubis-match/app      (owned by the deploy user, read-only for anubis)
secrets: /etc/anubis-match/anubis.env   (root:anubis 0640)
data:    /var/lib/anubis-match/     (elo.json, weekly.json: BACK THIS UP)
```

### Step 1: the box
- Create a non-root user with sudo and SSH key login.
- On your machine, add a host alias to `~/.ssh/config`, e.g. `Host anubis`.
- Point a DNS **A record** for your subdomain (e.g. `play.example.com`) at the VPS IP.

### Step 2: one-time root setup (run it yourself; it asks for your sudo password)
```bash
scp deploy/setup-root.sh deploy/anubis-match.service anubis:~/
ssh -t anubis 'sudo bash ~/setup-root.sh play.example.com <DISCORD_APPLICATION_ID>'
```
The script asks for the **client secret** with hidden input, so the secret never goes through
chat logs. It then:
- installs Node 22 if it's missing
- creates the locked `anubis` user and the folders above
- installs the systemd unit
- installs **Caddy** with automatic HTTPS
- opens 80/443 in ufw if ufw is active
- adds a narrow sudo rule so the deploy user can only restart, or check the status of, this one service (no pager, so no shell escape)

If your provider has its own firewall (Hetzner, AWS security groups and so on), open 80 and 443
there too.

### Step 3: deploy (from your machine, every time you update)
```bash
bash deploy/deploy.sh anubis
```
This:
1. builds the client locally (with your local `.env` client id)
2. uploads `dist/`, `server/`, `client/src/`, the word list and package files; it never uploads
   `.env` or `server/data/`
3. runs `npm ci --omit=dev` on the box
4. swaps the new version in and keeps the previous one as `app.prev`
5. restarts the service and checks `/api/health`

**Rollback:**
```bash
ssh anubis 'cd /opt/anubis-match && mv app app.bad && mv app.prev app && sudo /usr/bin/systemctl restart anubis-match.service'
```

### Step 4: point Discord at it
Set URL Mappings → `/` → `play.example.com`. Then check
`https://play.example.com/api/health`, which should return `{"ok":true,"discord":true}`.

### Operating it
- **Logs:** `ssh anubis 'sudo /usr/bin/journalctl --no-pager -u anubis-match.service -n 200'`
- **Status:** `ssh anubis 'sudo /usr/bin/systemctl --no-pager status anubis-match.service'`
- **Changing the secret:** `sudoedit /etc/anubis-match/anubis.env`, then restart the service.
- **Backups:** copy `/var/lib/anubis-match/` regularly (daily cron + off-box). It's two small
  JSON files.
- **Weekly boards** reset Monday 00:00 UTC. Ship scoring changes, like the combo values, on a Monday
  so no week mixes rules.

### Service limits and hardening (deploy/anubis-match.service)
- **Memory:** `MemoryMax=1G`.
- **Filesystem:** `ProtectSystem=strict` with only `/var/lib/anubis-match` writable, and
  `ProtectHome=yes`.
- **Privileges:** `NoNewPrivileges` and no capabilities.
- **System calls:** filtered.
- **Network:** listens on 127.0.0.1 only.
- `MemoryDenyWriteExecute` is deliberately left off, because Node's JIT needs it.

---

## 5. How scoring and anti-cheat work (for whoever touches the game code)

The engine in `client/src/moves.js` is a deterministic simulation that the clients and the server
both run. It has four modes:

| Mode | How a game is decided |
|---|---|
| Moves (`limit`) | seed + move list `[tileId, x, y]` |
| Timed (`duration`) | seed + `[tileId, x, y, ms]`; combos within 2.5s, scarab timetable |
| Dig Deeper (`endless`) | timed + draining sand, layers, sinking/rising stones |
| Turn-based | the server owns the board; clients replay the broadcast move log |

**What the client sends**
- Timed rounds: clients stream moves in batches (`mlog`). The final message (`final`) only says
  "I'm done", plus any remaining moves.
- Solo runs: the client asks for a server seed (`moves_seed`) and sends the full move list
  (`solo_result`), which the server replays.

**What the server does**
- Live scores during the round come from the server's own replay.
- In 2v2, teammates are replayed together in time order, so a word only counts for whoever made it first.

**Limits**
- Moves are spaced at least 250ms apart.
- A move can't be dated more than 5s before it reaches the server.
- Seeds are single-use and expire after 3h.

**If you change scoring:** change it in the engine *and* in `client/src/game.js` (the timed round
screen keeps its own copy of the scoring for display). Then run `bash tests/run-all.sh`. If the
two drift apart, the score on screen won't match the final score.

**Known limits** (no replay system can stop these):
- Solver bots playing legal moves at human speed.
- Alt accounts older than 14 days, which are capped at 3 rated games a day against each other.
- Small timestamp nudges within the 5s window.

The server keeps every round's move logs in memory until the round ends; a review tool for
top scores would be the natural next step.

---

## 6. Launch checklist

- [ ] Reset the Discord client secret and enter it in `setup-root.sh` (or `sudoedit` the env file).
- [ ] Delete the old test Discord app.
- [ ] Confirm the licence of the desert backdrop (`client/src/assets/desert.webp`).
- [ ] Play-test in a real browser and inside Discord on desktop and mobile. Check especially:
  - [ ] the on-screen score equals the final score in Classic, Ranked, Dig Deeper and Moves
  - [ ] the new stones' rise animation in Dig Deeper
  - [ ] turn-based on phones (drag preview, End turn, I'm back)
- [ ] Decide whether Daily stays timed or becomes moves-only. It has no leaderboard yet.
- [ ] Set up the `/var/lib/anubis-match` backup.
- [ ] Start with empty data. The `server/data/*.json` in development were test games and are
      not included in this package.
- [ ] Later: premium cosmetics (needs Discord monetization approval), bots for turn-based, a review tool for top scores.
