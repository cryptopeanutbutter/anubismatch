# Anubis Match

An Egyptian-themed word-tile game built as a Discord Activity. It also runs in a normal browser.

Everyone in a round gets the same board, plays their own copy, and the highest score wins.

- **Anubis Match:** drag letter stones to form words. Timed, limited-moves, turn-based and endless (Dig Deeper) modes.
- **Anubis Connect:** trace words through touching stones on a 5×5 grid, solo or against others.
- Private and public lobbies, 2v2, ranked play, weekly leaderboards, a daily board and saved replays.
- Scores are worked out by the server, which replays each player's moves.

## Running it

Needs Node 22.13 or newer.

    npm ci
    cp .env.example .env    # fill in the Discord ids (SETUP.md section 3)
    npm run dev             # http://localhost:5173
    bash tests/run-all.sh   # all tests, on throwaway data

[SETUP.md](SETUP.md) covers the Discord portal, hosting on a server, and how scoring and anti-cheat work.

## Layout

| Folder | What |
|---|---|
| `client/` | The game (Vite and plain JavaScript) |
| `server/` | Rooms, matches, rankings and replays (Node, Express, WebSockets, SQLite) |
| `deploy/` | Server setup and deploy scripts |
| `tests/` | Engine, multiplayer, replay and anti-cheat tests |

`client/src/assets/desert.webp` is a plain placeholder, not the backdrop used in the live game.

Click sounds are trimmed from pop sounds by floraphonic.

## Legal pages

- `privacy.html`: [privacy policy](https://cryptopeanutbutter.github.io/anubismatch/privacy.html)
- `terms.html`: [terms of service](https://cryptopeanutbutter.github.io/anubismatch/terms.html)

These two files are served by GitHub Pages and linked from the game's Discord application. Keep them at the top level of this repository, and don't rename it, or those links will break.
