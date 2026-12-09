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

- **2026-12-09 - Support `?view=mobile` Deep Link & Author SEO Cross-Links (`web/js/plaza.js`, `web/index.html`)**:
  - Added strict allowlisted `?view=mobile` / `?view=desktop` query-parameter parsing in `web/js/plaza.js` (ignoring any other values; no DOM injection) and added `rel="noopener"` author/ecosystem links plus `Person` JSON-LD `author` metadata in `web/index.html`.
