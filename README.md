# Lanternbound — Five Depths of the Cartographer's Maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/aangerk/maze-game-20261212/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/aangerk/maze-game-20261212/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

An original desktop-browser maze game: a cartographer with a lantern descends
through five seeded depths — The Ember Threshold, The Sunken Stair, The Mirror
Vaults, The Howling Deep, and The Cartographer's Heart. Your lantern lights a
few corridors at a time and the map on the side panel fills in as you walk.
Colored keys open the doors that genuinely block the way out, gem shards build
the score, spike plates guard the side corridors, and warden wisps patrol the
dark — sighting you down a corridor, they chase. Every depth is timed and
counted: finish under par and spare hearts bank a bonus. Lose all three hearts
or let the clock run out and the lantern goes dark.

See the bounty: https://make.fun/bounty/best-maze-game-20261212-1200

## Play

Open `game/index.html` in a desktop browser (or `node serve.ts` and open
http://localhost:8080). No network request, no build step.

- **Move:** WASD, arrows, or HJKL — hold to keep walking. Click or tap any
  cell to walk there; swipe on touch screens.
- **E — Echo:** a lantern-pulse that flares the light and points one step
  toward the current goal (costs score, brief cooldown).
- **P** pause · **R** restart the depth (or a new run from the end screens) ·
  **M** sound on/off · **.** wait a beat.
- **Seed:** `?seed=N` fixes the run: the same seed always builds the same five
  depths, the same keys, doors, traps and warden patrols.

## How a depth plays

1. **Chart:** walk to light the corridors — the side-panel map fills cell by
   cell and never forgets.
2. **Key & door:** each depth's bronze/silver/gold doors shut the only way to
   the portal; their keys wait in reachable territory. The HUD names the
   current objective.
3. **Route tools:** lantern oil flares the light wide for a few seconds; the
   Echo (E) points the way when the maze turns against you; click-to-walk
   replans around spike plates.
4. **Hazards:** spike plates cost a heart the first time you step on them
   (they guard gems, never the solution route); warden wisps chase within
   sight down a corridor — break line of sight around a corner, or take the
   catch and its brief immunity.
5. **Clock & score:** gems, keys, doors, hearts, time-under-par and remaining
   hearts all pay. Wrong turns cost time, and time is score.

## Layout

- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to `/output`
  and writes `dossier.json` with the kit's library.
- `game/index.html` — the page; `game/src/` holds the game, one job per file:
  - `config.js` — the five depths, palette, tuning, score values.
  - `random.js` — the seeded RNG (mulberry32) everything runs off.
  - `maze.js` — seeded generation: backtracker labyrinth, braided loops,
    key doors proven to block (and the depth proven solvable) by a full
    state-space search, then gems, traps, oil, hearts and warden spawns.
  - `world.js` — the rules: movement, keys/doors, pickups, traps, warden
    patrol and chase, the Echo, timer, win/lose, pathfinding, and the
    autopilot the screenshot scenes and self-tests steer by.
  - `render.js` — drawing only: lamplit maze and fog, tokens, HUD, the
    filling minimap, title/pause/clear/end screens, particles.
  - `audio.js` — WebAudio synth sounds, generated in code (no audio files).
  - `input.js` — keyboard, mouse click-to-walk, touch swipe/tap.
  - `shots.js` — the screenshot scenes (`?shot=cover|title|play|end`), played
    forward by the real rules under the autopilot.
  - `main.js` — boot and the one loop; `?shot=…&seed=N&level=L` stages a scene.
- `screenshots/` — four real renders of the game's own code: a deep run with
  the Echo up (cover), the title, an early depth, and the victory screen.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
- `serve.ts` — a tiny static server for local play.

## Art & sound

All art is drawn in code on canvas — the cartographer, lantern glow, wisps,
portal rings, keys and doors — and every sound is synthesized with WebAudio.
No external images, fonts, or audio files; the game says so on its title screen.

## Determinism

The same seed always builds the same run: generation, warden patrols and the
autopilot all run off seeded streams. Verified locally: the autopilot wins
full runs on 5 of 7 tested seeds (7, 2, 11, 42, 99), two runs of seed 7
produce identical score and move counts, and `main.ts` writes a byte-identical
`dossier.json` on back-to-back runs (see STATUS.md).

## License

MIT — see `LICENSE`. Copyright (c) 2026 aangerk.
