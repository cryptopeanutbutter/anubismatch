#!/usr/bin/env bash
# Build here, ship to the VPS, restart. Runs as the deploy user (no root needed after setup-root.sh).
#   bash deploy/deploy.sh <ssh-host-alias>
# Ships: built client (dist/), server/, the shared game code the server imports, the word list,
# package files. Never ships .env or server/data (live data lives in /var/lib/anubis-match).
set -euo pipefail
cd "$(dirname "$0")/.."
HOSTALIAS="${1:?usage: bash deploy/deploy.sh <ssh-host-alias>}"

[ -f .env ] || { echo "Missing .env (the client id is baked into the build)"; exit 1; }
npm run build

tar czf - \
  --exclude='server/data' \
  dist server client/src client/public/words.txt package.json package-lock.json \
  | ssh "$HOSTALIAS" 'set -e
      cd /opt/anubis-match
      rm -rf app.new && mkdir -m 0750 app.new
      tar xzf - -C app.new
      cd app.new && npm ci --omit=dev --no-audit --no-fund --loglevel=error && cd ..
      chmod -R g+rX,o-rwx app.new
      rm -rf app.prev
      [ -d app ] && mv app app.prev
      mv app.new app
      sudo /usr/bin/systemctl restart anubis-match.service
      sleep 2
      sudo /usr/bin/systemctl --no-pager status anubis-match.service | head -5
      curl -fsS http://127.0.0.1:3001/api/health && echo'
echo "Deployed. Roll back with: ssh $HOSTALIAS 'cd /opt/anubis-match && mv app app.bad && mv app.prev app && sudo /usr/bin/systemctl restart anubis-match.service'"
