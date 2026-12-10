# Security Notes - Traceflow Arcade (traceflow.nl)

## Architecture & Hardening

- **Zero External Dependencies**: Both the Go server (stdlib + `//go:embed all:web`) and every game frontend (vanilla ES modules + Canvas 2D + Web Audio API) use zero third-party packages or external CDNs.
- **Container Isolation**: `traceflowd` runs as `nonroot:nonroot` on `gcr.io/distroless/static-debian12:nonroot` with `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, strict memory/PID limits, and an `internal: true` Docker bridge (`traceflow_isolated`) preventing all outbound internet egress.
- **Strict Browser CSP**: Caddy serves all arcade pages and games with `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; upgrade-insecure-requests`, HSTS preload, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and TLS 1.2/1.3 modern ciphers.
- **Bounded Persistence & Telemetry (`/api/patches`, `/api/scores/{game}`, `/api/telemetry`)**:
  - Patch IDs and game slugs are validated against `^[a-z0-9][a-z0-9_-]{0,63}$` with absolute-directory containment checks to prevent path traversal.
  - Patches are capped at 256 KiB per payload and 120 files total (`507` on overflow).
  - Leaderboards are capped at 4 KiB per submission, sanitized 1-20 char player tags, bounded integer scores (`1..10,000,000`), top 10 entries per game, and 16 game files maximum.
  - Telemetry beacons (`/api/telemetry`) are capped at 2 KiB, carry zero cookies or PII, collapse unknown routes/slugs into strict low-cardinality enums, and relay exclusively over Caddy's internal `:8091` TLS bridge to `https://smoke.greypixel.nl` while `traceflowd` stays inside the `internal: true` no-egress Docker network.
  - All disk writes use temp-file + atomic rename under mutexes.
- **Privacy-Preserving Access Logs**: Caddy masks client IPv4 (`/24`) and IPv6 (`/48`) addresses and strips credential headers before logging.

## Commit Security Notes

- **2026-12-10 - Refine `Zabbix Ops` Internal Queue & Poller Physics (`web/games/zabbix-ops/js/*`)**:
  - Aligned `Zabbix Queue` (`Administration -> Queue`) strictly with overdue scheduled items not delivered by Active Agents, Pollers, or WAN-isolated Proxies (separating it cleanly from internal Preprocessing Queue and History Cache buffers, excluding Dependent/Trapper items, isolating down Active Agents from `StartPollers`, and correcting Passive Proxy trapper load). Zero new external surface or DOM injection risk.

- **2026-12-10 - Add `Zabbix Ops` (Zabbix 7.0 LTS & 8.0 LTS Architecture Simulator, `web/games/zabbix-ops/*`)**:
  - Added a standalone desktop Zabbix 7.0 LTS & 8.0 LTS discrete-time simulator (`scenarios.js`, `sim.js`, `configgen.js`, `configparser.js`, `renderer.js`, `audio.js`, `game.js`, `index.html`, `styles.css`), registered `zabbix-ops` in the low-cardinality telemetry allowlist (`telemetry.go`), launcher (`web/js/games.js`, `web/js/plaza.js`), SEO files, and Go embedded asset tests (`main_test.go`).
  - `configparser.js` parses pasted `zabbix_server.conf`, `zabbix_proxy.conf`, and `postgresql.conf` snippets 100% browser-locally using bounded regexes with zero network requests, zero `eval`, and strict `.textContent` / HTML-escaped rendering across all config, wire, and lint panels under `script-src 'self'`.
  - Allowlisted `?mode=lab` query parameter parsing ignores all unknown values and performs zero DOM injection.

- **2026-12-09 - Upgrade `OTel & Alloy Ops` to Complete 4-Signal OpenTelemetry & Grafana Alloy Simulator (`web/games/alloy-ops/*`)**:
  - Upgraded the client-side vanilla ES-module simulator (`sim.js`, `scenarios.js`, `configgen.js`, `configparser.js`, `renderer.js`, `game.js`, `index.html`, `styles.css`) to 12 guided SRE incidents + Endless On-Call + Live OTel Simulation Lab, adding live 4-signal influx/cardinality sliders, Collector `Profiles (P)` pipeline toggle, real-world per-pod MiB/GiB `memory_limiter` (`limit_mib`) modeling & displays, Explicit vs Exponential histograms, OTLP/gRPC HTTP/2 L4 pinning physics, `memory_limiter` ordering, `spanmetrics`/`servicegraph` connectors, OTTL PII redaction, swappable pipeline topologies (5-Tier, 2-Tier OTel Ref, Gateway-Only, Direct Agent), Grafana Alloy v1.9+ Multi-Signal WAL (`loki.write` WAL + `otelcol.storage.file`), optional NGINX `$host` -> `X-Scope-OrgID` mapping with strict `403` guard, multi-standard config export (`OTel v0.120+`, `OTel v0.100`, `Alloy v1.9+`, `Alloy v1.2`), live OTLP Wire JSON viewer, and strict allowlisted `?mode=lab` query parameter parsing.
  - Added pure browser-local `configparser.js` so operators can paste OTel YAML, Grafana Alloy `.alloy`, or `nginx.conf` snippets for live simulation and compatibility linting with zero network calls, zero `eval`/dynamic code execution, and strict `.textContent` / HTML-escaped rendering across all config, wire, and lint panels under `script-src 'self'`.

- **2026-12-09 - Support `?view=mobile` Deep Link & Author SEO Cross-Links (`web/js/plaza.js`, `web/index.html`)**:
  - Added strict allowlisted `?view=mobile` / `?view=desktop` query-parameter parsing in `web/js/plaza.js` (ignoring any other values; no DOM injection) and added `rel="noopener"` author/ecosystem links plus `Person` JSON-LD `author` metadata in `web/index.html`.
