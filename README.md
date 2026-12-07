# Traceflow Arcade (traceflow.nl)

A phone-first, zero-dependency **4x4 browser game arcade** served from a single embedded Go binary behind Caddy at [https://traceflow.nl](https://traceflow.nl).

## Mobile 4x4 Arcade (7 / 16 Slots)

1. **Slot 01 - Core Breaker** (`/games/core-breaker/`): Phone-first 360° circular Arkanoid with a one-thumb bottom orbital dial, 8 rotating concentric sectors, 5 radial power-ups, combo synth chimes, and Top 10 leaderboard.
2. **Slot 02 - Neon Bastion** (`/games/neon-bastion/`): Phone-first tactical tower defense with 4 upgradeable synth turrets (Pulse, Frost, Nova, Prism), balanced Auto-Wave mode with momentum & wave-clear bonuses, 15 waves + Endless, and Top 10 leaderboard.
3. **Slot 03 - Pulse Snake** (`/games/pulse-snake/`): Smooth 60 FPS interpolated neon serpent with buffered swipe-anywhere controls, bottom D-pad, Warp/Classic wall modes, Golden Overdrive Orbs, and Top 10 leaderboard.
4. **Slot 04 - Out of the Box** (`/games/out-of-the-box/`): Keep increasingly mischievous neon cats out of a cardboard box by booping them back, slamming the lid, and deploying Laser Dot & Neon Yarn distractions.
5. **Slot 05 - Dark Matter** (`/games/dark-matter/`): Blackmatter singularity physics game & Zen Galaxy sandbox with a warped spacetime lattice, star-fusion supernovas, antimatter slingshots, Dark Energy Shockwaves, and cosmic synth drones.
6. **Slot 06 - Neon Sling** (`/games/neon-sling/`): One-thumb pendulum grapple-swing space runner — hold to tether to Anchor Stars, release on the upswing for Supersonic Slings through Golden Boost Gates, and dodge Laser Barriers.
7. **Slot 07 - Saucer Zap** (`/games/saucer-zap/`): Retro-neon laser gun Duck Hunt with flying saucers — twin bottom laser cannons, 4 UFO classes (Scouts, Zig-Zag Abductors, 2-HP Armored Cruisers, Golden Warp UFOs), 10-saucer round quota console, and Cyber-Hound mascot.
8. **Slots 08-16**: Open slots ready for future phone games via `web/js/games.js`.

## Desktop Editions (`🖥️ Desktop` Hub)

1. **Orbital Synth** (`/games/orbital-synth/`): Full desktop gravity-driven generative music studio with 5 procedural Web Audio instruments, 8 Harmony Puzzles, saved patch library, keyboard shortcuts, and stereo `.wav` export.
2. **Neon Bastion: Overdrive** (`/games/neon-bastion-desktop/`): Widescreen desktop command tower defense with 6 heavy weapons (Pulse Flak, Helios Laser, Valkyrie Homing Rockets, Cluster Grenade Mortar, Autonomous Weaponized Drone Hangar, Cryo-EMP Coil), 20 waves + Endless, balanced Auto-Wave, Killstreak Announcer Ladder, and the **☢ Neon Nuke**.

## Persistent Global Scoreboard & Fast Player Tag

- Every arcade game shares a persistent player tag stored locally and editable right from the `/` launcher bar or any game-over score form — type your own callsign or tap `🎲` to roll a random arcade name instantly.
- High scores persist server-side (`/api/scores` and `/api/scores/<slug>`), power live `#1` badges on the 4×4 launcher tiles, and are browsable in the `🏆 SCORES` Champions & per-game Top 10 modal.

## Grafana LGTM Telemetry

`traceflowd` exports zero-dependency OTLP/HTTP JSON metrics (`/v1/metrics`), traces (`/v1/traces`), and logs (`/v1/logs`) every 15s via Caddy's internal-only `:8091` TLS relay to `https://smoke.greypixel.nl` (`service.name=traceflow-arcade`, `service.namespace=traceflow`).

## Run Locally

```bash
go run .
```

Open `http://localhost:8090` (desktop or phone on LAN).

Run tests:

```bash
go vet ./...
go test -race -count=1 -v ./...
```

## Adding a New Game

1. Create a self-contained folder under `web/games/<slug>/` with an `index.html` and a `←` link back to `/`.
2. Add an entry in `web/js/games.js` claiming an open slot (`3`..`16`).
3. Optional leaderboard storage is ready automatically at `GET`/`POST /api/scores/<slug>`.
