# Traceflow Arcade (traceflow.nl)

A phone-first, zero-dependency **4x4 browser game arcade** served from a single embedded Go binary behind Caddy at [https://traceflow.nl](https://traceflow.nl).

## Live Games (6 / 16 Slots)

1. **Slot 01 - Orbital Synth** (`/games/orbital-synth/`): Gravity-driven generative music sandbox & 8 Harmony Puzzles with procedural Web Audio synthesis, mobile thumb tool dock, slide-over controls drawer, and `.wav` export.
2. **Slot 02 - Core Breaker** (`/games/core-breaker/`): Phone-first 360° circular Arkanoid with a one-thumb bottom orbital dial, 8 rotating concentric sectors (including a central gravity-well crossover sector), 5 radial power-ups, combo synth chimes, and a shared Top 10 leaderboard.
3. **Slot 03 - Neon Bastion** (`/games/neon-bastion/`): Phone-first tactical tower defense with 4 upgradeable synth turrets (Pulse, Frost, Nova, Prism), 15 waves + Endless mode, and Top 10 leaderboard.
4. **Slot 04 - Pulse Snake** (`/games/pulse-snake/`): Smooth 60 FPS interpolated neon serpent with buffered swipe-anywhere controls, bottom D-pad, Warp/Classic wall modes, timed Golden Overdrive Orbs, and Top 10 leaderboard.
5. **Slot 05 - Out of the Box** (`/games/out-of-the-box/`): Keep increasingly mischievous little neon cats out of an irresistible cardboard box by booping them back, slamming the lid, and deploying Laser Dot & Neon Yarn distractions!
6. **Slot 06 - Dark Matter** (`/games/dark-matter/`): Blackmatter singularity physics game & Zen Galaxy sandbox with a real-time warped spacetime lattice, star-fusion supernovas, antimatter annihilation slingshots, Dark Energy Shockwaves, and cosmic synth drones.
7. **Slots 07-16**: Open slots ready for future games via `web/js/games.js`.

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
