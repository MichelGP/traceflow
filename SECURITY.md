# Security Notes - Orbital Synth (traceflow.nl)

## Architecture & Hardening

- **Zero External Dependencies**: Both the Go server (stdlib + `//go:embed all:web`) and the browser frontend (vanilla ES modules + Canvas 2D + Web Audio API) use zero third-party packages or external CDNs.
- **Container Isolation**: `traceflowd` runs as `nonroot:nonroot` on `gcr.io/distroless/static-debian12:nonroot` with a read-only root filesystem (`read_only: true`), `cap_drop: [ALL]`, `no-new-privileges:true`, strict memory/PID limits, and an `internal: true` Docker bridge (`traceflow_isolated`) preventing all outbound internet egress.
- **Strict Browser CSP**: Caddy serves Orbital Synth with `default-src 'self'; script-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; upgrade-insecure-requests`, HSTS preload, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and TLS 1.2/1.3 modern ciphers. The WAV recorder runs from a static same-origin worklet (`/js/tap-worklet.js`) rather than `blob:` scripts.
- **Bounded Patch Persistence (`/api/patches`)**:
  - Patch IDs are strictly validated against `^[a-z0-9][a-z0-9_-]{0,63}$` with absolute-directory containment checks to prevent path traversal.
  - Request bodies are bounded to 256 KiB (`http.StatusRequestEntityTooLarge` on overflow) and total stored patches are capped at 120 files (`http.StatusInsufficientStorage` on overflow) to prevent disk exhaustion on `/var/lib/traceflow/patches`.
  - Writes use temp-file + atomic rename under a `sync.RWMutex`.
- **Privacy-Preserving Access Logs**: Caddy masks client IPv4 (`/24`) and IPv6 (`/48`) addresses and strips credential headers before logging.
