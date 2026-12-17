// Multiplayer Elo: every pair of opponents is treated as a mini chess game.
// Finishing above someone is a win, same score is a draw. Teammates (same .team) aren't opponents.
// K is shared across your opponents, so an 8-player match moves you about as much as a 1v1.
// skip(idA, idB) (optional): true = this pair doesn't trade Elo (e.g. played each other too often).
export function eloChanges(players, K = 40, skip = null) {
  // players: [{ id, elo, score, team? }]
  const out = {};
  for (const a of players) {
    const opponents = players.filter((b) => b !== a && !(a.team && a.team === b.team) && !skip?.(a.id, b.id));
    let delta = 0;
    for (const b of opponents) {
      const expected = 1 / (1 + 10 ** ((b.elo - a.elo) / 400));
      const actual = a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0;
      delta += actual - expected;
    }
    out[a.id] = Math.round((K * delta) / Math.max(1, opponents.length));
  }
  return out;
}
