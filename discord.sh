#!/usr/bin/env bash
# Build the game, run the server, and open a Cloudflare quick tunnel so Discord can load it.
# Paste the printed https://....trycloudflare.com host into the Developer Portal:
#   Activities -> URL Mappings -> PREFIX "/"  TARGET "<that host, without https://>"
set -e
cd "$(dirname "$0")"
[ -f .env ] || { echo "Missing .env (copy .env.example and fill in the Client ID + Secret)"; exit 1; }
command -v cloudflared >/dev/null || { echo "cloudflared not installed: sudo pacman -S cloudflared"; exit 1; }
npm run build
PORT=${PORT:-3001}
PORT=$PORT node server/server.js &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
echo
echo ">>> Watch for the trycloudflare.com URL below, then put it in URL Mappings (target = host only)."
echo
cloudflared tunnel --no-autoupdate --url "http://localhost:$PORT"
