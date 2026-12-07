# Traceflow Arcade (traceflow.nl)

A phone-first, zero-dependency **4x4 browser game arcade** served from a single embedded Go binary behind Caddy at [https://traceflow.nl](https://traceflow.nl).

## Live Games (2 / 16 Slots)

1. **Slot 01 - Orbital Synth** (`/games/orbital-synth/`): Gravity-driven generative music sandbox & 8 Harmony Puzzles with procedural Web Audio synthesis, mobile thumb tool dock, slide-over controls drawer, and `.wav` export.
2. **Slot 02 - Core Breaker** (`/games/core-breaker/`): Phone-first 360° circular Arkanoid with a one-thumb bottom orbital dial, 8 rotating concentric sectors (including a central gravity-well crossover sector), 5 radial power-ups, combo synth chimes, and a shared Top 10 leaderboard.
3. **Slots 03-16**: Open slots ready for future games via `web/js/games.js`.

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
