#!/usr/bin/env bash
# ONE-TIME setup for Anubis Match on a fresh Ubuntu/Debian VPS. Run it yourself, with sudo, as the
# user that will deploy (it becomes the owner of the code folder):
#
#   scp deploy/setup-root.sh deploy/anubis-match.service <host>:~/
#   ssh -t <host> 'sudo bash ~/setup-root.sh anubis.yourdomain.com YOUR_DISCORD_CLIENT_ID'
#
# It asks for the Discord client secret (hidden), so the secret never goes through chat or Claude.
# Installs Node.js 22 from NodeSource if the box doesn't have Node 22+ yet
# (22.13 or newer is needed: saved replays use Node's built-in SQLite).
#
# What it does:
#   1. creates a locked system user "anubis" (no shell, no home, can't read /home)
#   2. /opt/anubis-match (code, written by the deploy user, read-only for anubis)
#   3. /etc/anubis-match/anubis.env (Discord client id + secret, readable only by root + anubis)
#   4. installs the hardened systemd unit (localhost:3001)
#   5. installs Caddy (HTTPS with automatic Let's Encrypt) for your subdomain only
#   6. opens 80/443 in ufw if ufw is active
#   7. lets the deploy user restart/check ONLY this service without a password
set -euo pipefail

DOMAIN="${1:-}"
CLIENT_ID="${2:-}"
DEPLOY_USER="${DEPLOY_USER:-${SUDO_USER:-}}"
HERE="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Usage: sudo bash setup-root.sh <subdomain> <discord client id>"; exit 1; }
[[ "$CLIENT_ID" =~ ^[0-9]{15,22}$ ]] || { echo "Second argument must be the Discord application (client) id."; exit 1; }
[ -f "$HERE/anubis-match.service" ] || { echo "anubis-match.service must be next to this script."; exit 1; }
[ -n "$DEPLOY_USER" ] && [ "$DEPLOY_USER" != root ] && id "$DEPLOY_USER" >/dev/null || { echo "Run via sudo from the deploy user's account (or set DEPLOY_USER=name)."; exit 1; }
if ! { [ -x /usr/bin/node ] && /usr/bin/node -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; }; then
  echo "== 0. Node.js 22 (NodeSource)"
  apt-get update && apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== 1. system user"
id anubis >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin anubis

echo "== 2. code folder"
install -d -o "$DEPLOY_USER" -g anubis -m 0750 /opt/anubis-match
install -d -o "$DEPLOY_USER" -g anubis -m 0750 /opt/anubis-match/app

echo "== 3. secrets"
install -d -o root -g anubis -m 0750 /etc/anubis-match
if [ ! -f /etc/anubis-match/anubis.env ]; then
  read -rsp "Discord client SECRET (input hidden): " SECRET; echo
  [ -n "$SECRET" ] || { echo "Empty secret."; exit 1; }
  umask 077
  printf 'VITE_DISCORD_CLIENT_ID=%s\nDISCORD_CLIENT_SECRET=%s\nDISCORD_EXTRA_APPS=\n' "$CLIENT_ID" "$SECRET" > /etc/anubis-match/anubis.env
  unset SECRET
  chown root:anubis /etc/anubis-match/anubis.env
  chmod 0640 /etc/anubis-match/anubis.env
else
  echo "   /etc/anubis-match/anubis.env exists, leaving it (edit with: sudoedit /etc/anubis-match/anubis.env)"
fi

echo "== 4. systemd unit"
install -o root -g root -m 0644 "$HERE/anubis-match.service" /etc/systemd/system/anubis-match.service
systemctl daemon-reload
systemctl enable anubis-match.service   # starts on boot; first real start happens after the first deploy

echo "== 5. Caddy (HTTPS)"
if ! command -v caddy >/dev/null; then
  apt-get update
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<EOF
# Anubis Match over HTTPS. The game itself only listens on localhost.
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:3001
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options "nosniff"
		Referrer-Policy "no-referrer"
		-Server
	}
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

echo "== 6. firewall"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp
  ufw allow 443/tcp
else
  echo "   ufw not active, nothing to open (check your provider's firewall for 80/443)"
fi

echo "== 7. scoped sudo for deploys"
cat > /etc/sudoers.d/anubis-match <<EOF
# Lets the deploy user restart/inspect Anubis Match only. Exact arguments, no pager (no shell escape).
$DEPLOY_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart anubis-match.service, /usr/bin/systemctl --no-pager status anubis-match.service, /usr/bin/journalctl --no-pager -u anubis-match.service -n 200
EOF
chmod 0440 /etc/sudoers.d/anubis-match
visudo -cf /etc/sudoers.d/anubis-match

echo
echo "Done. Next:"
echo "  - DNS: an A record for $DOMAIN -> this server's IP (Caddy gets the certificate once it resolves)"
echo "  - Claude deploys the code into /opt/anubis-match/app and starts the service"
echo "  - Discord Developer Portal -> Activities -> URL Mappings: PREFIX / -> TARGET $DOMAIN"
