# Traceflow Arcade (traceflow.nl)

A phone-first, zero-dependency **4x4 browser game arcade** served from a single embedded Go binary behind Caddy at [https://traceflow.nl](https://traceflow.nl).

## Mobile 4x4 Arcade (13 / 16 Slots)

1. **Slot 01 - Core Breaker** (`/games/core-breaker/`): Phone-first 360° circular Arkanoid with a one-thumb bottom orbital dial, 8 rotating concentric sectors, 5 radial power-ups, combo synth chimes, and Top 10 leaderboard.
2. **Slot 02 - Neon Bastion** (`/games/neon-bastion/`): Phone-optimized Overdrive tower defense with fresh procedural portrait maps on every match (`↻` reroll before Wave 1), all 6 Overdrive weapons (Pulse Flak, Helios Laser, Valkyrie Rockets, Cluster Mortar, Drone Hangar, Cryo-EMP Coil), 7 enemy classes, Killstreak Announcer, localized **☢ Neon Nuke**, 20 waves + Endless, and Top 10 leaderboard.
3. **Slot 03 - Pulse Snake** (`/games/pulse-snake/`): Smooth 60 FPS interpolated neon serpent with buffered swipe-anywhere controls, bottom D-pad, Warp/Classic wall modes, Golden Overdrive Orbs, and Top 10 leaderboard.
4. **Slot 04 - Out of the Box** (`/games/out-of-the-box/`): Keep increasingly mischievous neon cats out of a cardboard box by booping them back, slamming the lid, and deploying Laser Dot & Neon Yarn distractions.
5. **Slot 05 - Dark Matter** (`/games/dark-matter/`): Blackmatter singularity physics game & Zen Galaxy sandbox with a warped spacetime lattice, star-fusion supernovas, antimatter slingshots, Dark Energy Shockwaves, and cosmic synth drones.
6. **Slot 06 - Neon Sling** (`/games/neon-sling/`): One-thumb pendulum grapple-swing space runner — hold to tether to Anchor Stars, release on the upswing for Supersonic Slings through Golden Boost Gates, and dodge Laser Barriers.
7. **Slot 07 - Saucer Zap** (`/games/saucer-zap/`): Nonstop neon UFO rail-shooter with twin Plasma Rail-Cannons, Chain-Lightning Hyper-Beam, 4 UFO classes + Armored Motherships, 60 FPS offscreen skyline cache, and Top 10 leaderboard.
8. **Slot 08 - Tilt Core** (`/games/tilt-core/`): Phone gyroscope neon marble labyrinth using `DeviceOrientationEvent` (with iOS 13+ permission prompt, 1-tap `⌖ Zero` grip calibration, and drag/keyboard fallback), 10 hand-crafted sectors + procedural endless mode, Boost Pads, Void Pits, Laser Gates, Spring Bumpers, and Top 10 leaderboard.
9. **Slot 09 - Cyber Chess** (`/games/cyber-chess/`): Pure Classic FIDE chess with custom offscreen-cached neon pieces, 4-tier Alpha-Beta + Quiescence Web Worker AI (`DRONE`–`OVERLORD`) with ranked Win-Streak leaderboard, **14-Day Persistent Live 2P Multiplayer with 6-char Join Key & Lockout-Proof Seat Recovery** (`/api/chess/rooms`, disk-backed, `MY ACTIVE GAMES` 1-tap resume, wake-up sync, `∞ DAYS` + Blitz clocks, Resign/Draw/Rematch), and Local 2P Pass & Play.
10. **Slot 10 - Neon Pinball** (`/games/neon-pinball/`): *Cyber Grid* v2 fan-layout portrait pinball powered by a 480 Hz sub-stepped physics engine (wide collinear inlanes & cradling, twin sweeping overhead wireform return ramps + combos, Plunger Skill Shot, 3 Core Shields → Exposed Core → 2 Locks → **⚡ 3-Ball Multiball** + Jackpots, upper-right Tri-Core Pop Bumpers, glowing shot arrows, DMD callouts, and Top 10 leaderboard).
11. **Slot 11 - Ship Battle** (`/games/ship-battle/`): Space-themed Zeeslag (Battleship) with 5 neon starships on a 10×10 radar grid, classic Hit = Bonus Shot rules, smart probability-heatmap Admiral AI + Top 10 leaderboard, and **14-Day Persistent Live 2P Multiplayer with Strict Server-Side Fog-of-War** (`/api/ships/rooms`, 6-char Join Key, 4-layer seat recovery, series score & rematch).
12. **Slot 12 - Boilerworks** (`/games/boilerworks/`): Living technical drawing contraption puzzle & sandbox — sketch cutaway pipes, open-flame burners, copper boilers, cooling condensers, pumps, vats, paddle mixers, steam turbines, and conveyor belts (*lopende banden*) in Blueprint Neon or Graph Paper mode across 10 portrait contracts + Sandbox + Top 10 leaderboard.
13. **Slot 13 - Turbo 84** (`/games/turbo-84/`): Endless 1980s OutRun-style pseudo-3D neon synthwave arcade highway racer for phone and desktop — rolling hills, sweeping curves, 4 cycling biomes (*Miami Sunset*, *Midnight Tokyo*, *Cyber Desert*, *Laser Overdrive*), roadside props & arches, near-miss drift combos (`×1–×10`), `⚡ NITRO OVERDRIVE`, Checkpoint countdown sprints, click-free 124 BPM procedural synthwave music + live RPM engine synth, and Top 10 leaderboard.
14. **Slots 14-16**: Open slots ready for future phone games via `web/js/games.js`.

## Desktop Editions (`🖥️ Desktop` Hub)

1. **Orbital Synth** (`/games/orbital-synth/`): Full desktop gravity-driven generative music studio with 5 procedural Web Audio instruments, 8 Harmony Puzzles, saved patch library, keyboard shortcuts, and stereo `.wav` export.
2. **Neon Bastion: Overdrive** (`/games/neon-bastion-desktop/`): Widescreen desktop command tower defense with fresh procedural dual-front battlefields on every match (`[M]` / `↻ MAP` reroll before Wave 1), 6 heavy weapons (Pulse Flak, Stretch-Locked Plasma Railgun, Valkyrie Homing Rockets, Cluster Grenade Mortar, Autonomous Weaponized Drone Hangar, Cryo Spire), high-intensity sparks & multi-stage explosions, 20 waves + Endless, balanced Auto-Wave, Killstreak Announcer Ladder, and the **☢ Neon Nuke**.
3. **Boilerworks: Blueprint Lab** (`/games/boilerworks-desktop/`): Widescreen 18×11 engineering contraption studio with 14 multi-stage contracts, live telemetry inspector, Blueprint & Graph Paper themes, blueprint save/load, Recipe Sketchbook, Free Sketch Sandbox, and Top 10 leaderboard.
4. **Alloy Ops** (`/games/alloy-ops/`): Desktop Grafana Alloy (Prometheus & OpenTelemetry), NGINX ingress proxy, and LGTM (Loki, Grafana, Tempo, Mimir) observability pipeline simulator — fix HTTP `413`/`429`/`502`/`504` drops, high-cardinality label bombs, OOMKills, WAL disk buffering, Gateway tail sampling, and Retry Storms with live generated Alloy River / `nginx.conf` snippets across 7 SRE incidents, Endless On-Call Chaos + Top 10 leaderboard, and Free Lab Sandbox.

## Persistent Global Scoreboard & Zero-Account Tag Claiming

- Every arcade game shares a persistent player tag stored locally and editable right from the `/` launcher bar or any game-over score form — type your own callsign or tap `🎲` to roll a random arcade name instantly.
- **Zero-Account Name Claiming (`🔒` / `✓`)**: Tap the lock icon beside your tag on `/` to claim your callsign on this device with zero email or password (`/api/names/claim`, `/api/names/verify`, `/api/names/<tag>`). You receive a short `TF-XXXX-XXXX-XXXX` link code to unlock the same tag on another phone or PC; claimed scores show a verified `✓` badge and prevent impersonation.
- High scores persist server-side (`/api/scores` and `/api/scores/<slug>`), power live `#1` badges on the 4×4 launcher tiles, and are browsable in the `🏆 SCORES` Champions & per-game Top 10 modal.

## SEO, AI/LLM Discovery & iPhone Home Screen App Icons

- Search & AI indexing files served at root: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, plus canonical URLs, Open Graph (`og-card.png`), Twitter Cards, and `WebSite`/`VideoGame` JSON-LD structured data across `/` and all 17 games.
- Branded Traceflow neon icons (`/favicon.svg`, `/favicon.ico`, opaque `180×180` `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`, and `/site.webmanifest`) for crisp browser tabs and iPhone Home Screen saving.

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
