#!/usr/bin/env bash
# Runs every test against throwaway data files (never server/data). Usage:
#   bash tests/run-all.sh          (~1 minute)
#   bash tests/run-all.sh --slow   (also the 70s turn-clock test)
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"
export TOG_ELO_FILE="$TMP/elo.json" TOG_WEEKLY_FILE="$TMP/weekly.json" TOG_DB_FILE="$TMP/anubis.db" TOG_PROFILE_FILE="$TMP/profiles.json"
PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null || true' EXIT
serve() { # serve <port> [guests]
  if [ "${2:-}" = guests ]; then TOG_LB_GUESTS=1 PORT="$1" node server/server.js >"$TMP/server-$1.log" 2>&1 &
  else PORT="$1" node server/server.js >"$TMP/server-$1.log" 2>&1 & fi
  PIDS+=($!); sleep 2
}
echo "== engine";               node tests/engine.mjs .
echo "== connect engine";       node tests/connect.mjs . | tail -1
serve 3901 guests
echo "== turn-based + moves";   node tests/turns-and-moves.mjs . 3901
echo "== timed anti-cheat";     node tests/timed-anticheat.mjs . 3901
serve 3902
echo "== dig deeper/elo/flood"; node tests/endless-elo-flood.mjs . 3902
if [ "${1:-}" = --slow ]; then serve 3903; echo "== turn clock"; node tests/turn-clock.mjs . 3903; fi
TOG_FREE_SLOTS=2 serve 3904 guests
echo "== replays";              node tests/replays.mjs . 3904
serve 3905 guests
echo "== connect multiplayer";  node tests/connect-mp.mjs . 3905 | tail -1
echo; echo "ALL TESTS PASSED"
