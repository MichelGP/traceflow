# Orbital Synth (traceflow.nl)

A zero-dependency, gravity-driven **generative music sandbox & physics puzzle game** served from a single embedded Go binary behind Caddy at [https://traceflow.nl](https://traceflow.nl).

Launch tempo-synced glowing orbs, curve them around gravity wells and repulsors, draw vibrating pitch-mapped musical bars, link wormhole portals, fork beams through prism splitters, and bounce across cosmic drum bumpers - or solve all **8 Harmony Puzzles**.

## Run Locally

```bash
go run .
```

Open `http://localhost:8090` (click anywhere or press `Space` to enable Web Audio).

Flags & environment variables:
- `-addr` / `TRACEFLOW_LISTEN` (default `:8090`)
- `-data` / `PATCHES_DIR` (default `/var/lib/traceflow/patches` if present, else `data/patches`)
- `-web` (optional local filesystem override; defaults to embedded `web/` assets)

Run tests:

```bash
go vet ./...
go test -race -count=1 -v ./...
```

## Features

- **Procedural Web Audio Synthesizer**: 5 voices (Glass Marimba, Analog Synth, Pluck Harp, Sub Bass, Cosmic Drums), 6 musical scales across 12 root keys, stereo panning, tempo-synced ping-pong delay, algorithmic hall reverb, master compressor, live spectrum floor, and stereo `.wav` export via a CSP-safe static AudioWorklet (`/js/tap-worklet.js`).
- **120 Hz Orbital Physics & HiDPI Canvas**: Live dotted trajectory prediction, vibrating plucked strings, orbital comet trails, linked portal pairs (`A-D`), prism splitters, and drum shockwaves.
- **Sandbox & Harmony Puzzles**: 5 starter presets + server-backed patch library (`/api/patches`) + 8 budgeted routing puzzles.

## Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml`, which vets, race-tests, builds the distroless Go image (`ghcr.io/michelgp/traceflow:latest`), syncs `docker-compose.yml` and `deploy/Caddyfile` to `/srv/traceflow/`, and updates the running stack on `traceflow.nl`.
