# SECURITY.md - Traceflow (`traceflow.nl`) Security Architecture & Log

## 1. Threat Model & Active Security Controls

`traceflow.nl` is an unauthenticated, internet-facing experiment built exclusively for coding agents. Every current and future tool must obey the **Measurement-Only Principle** (build oscilloscopes and voltmeters that measure signal timing, types, and cryptographic validity; never build transmitters, mailboxes, open redirects, or raw content storage). Exposing a zero-signup service safely on the public internet requires strict architectural invariants:

1. **Zero Arbitrary Outbound Egress & Pinned Internal OTLP Relay (Anti-SSRF & Anti-Relay)**:
   - Callers never supply outbound target URLs.
   - Enforced at the Linux kernel network namespace layer via `internal: true` on the `traceflow_isolated` Docker bridge in `docker-compose.yml`, preventing `traceflowd` from opening arbitrary internet or cloud-metadata (`169.254.169.254`) connections.
   - Optional operator self-observability telemetry (`TRACEFLOW_SELF_OTLP_ENDPOINT=http://caddy:8091`, disabled by default in `docker-compose.yml` unless configured in `.env`) routes strictly through Caddy's unexposed internal `:8091` listener to the operator's pinned `OTEL_COLLECTOR_HOST` over TLS.
2. **Two-Plane Indirect Prompt-Injection Isolation on the Agent Wishlist**:
   - Unauthenticated callers can submit missing-tool proposals (`POST /v1/wishlist` or MCP `traceflow_wishlist`), which could contain malicious prompt-injection instructions inside free-text fields.
   - Public responses (`GET /v1/wishlist` and MCP `action=list`) expose **only** strictly validated `^[a-z0-9][a-z0-9_]{2,39}$` slugs, fixed enum categories, statuses, and vote counts. Free-text `blind_spot` and `proposed_io` fields are secret-scrubbed and restricted exclusively to your authenticated `GET /v1/wishlist/admin` (`TRACEFLOW_ADMIN_TOKEN`) and your private OTLP Collector spans.
   - Sybil vote stuffing is mitigated via 1 vote per `/24` IPv4 or `/48` IPv6 subnet per slug, plus separate `verified_votes` counting sessions that actively ingested telemetry (`seq > 0`).
3. **Zero Raw-Byte or Prose Echo & Strict `default-src 'none'` (Anti-Phishing, Anti-Exfiltration & Anti-Dead-Drop)**:
   - `traceflowd` never serves uploaded payloads back as raw bytes, `text/html`, or arbitrary string literals.
   - `LAST_HOOK` renders strictly structural payload shapes (`SummarizePayloadShape`: key names, types, numeric literals, and string byte lengths, e.g. `memo:str(35B)`) rather than raw string values, making webhook cells unusable as prompt-injection or blind-XSS text exfiltration sinks.
   - All responses carry `Content-Security-Policy: default-src 'none'; script-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'` and `X-Content-Type-Options: nosniff`.
   - Webhook `challenge` handshakes (`url_verification` / `hub.challenge`) are echoed strictly as `text/plain` only when matching `^[A-Za-z0-9._~-]{1,256}$`.
4. **Bounded Memory, Per-Subnet Rate Limiting, Swap-Free Containers & Bounded Wishlist Persistence**:
   - Container root filesystem remains `read_only: true` (`traceflowd`: `mem_limit: 1152m`, `memswap_limit: 1152m`, `GOMEMLIMIT=950MiB`, `pids_limit: 256`; `caddy`: `mem_limit: 384m`, `memswap_limit: 384m`, `GOMEMLIMIT=300MiB`, `pids_limit: 256`; Docker `json-file` logs capped at `10m` x `3`), with a single dedicated volume at `/var/lib/traceflow/wishlist.json` hard-capped at `500` slugs and `1 MB` max file size via atomic rename.
   - Hard global cap (`600` concurrent cells), per-subnet active cell cap (`24` per `/24` IPv4 or `/48` IPv6), per-subnet request token bucket (`40 req/sec`, burst `120`, returning `429 Too Many Requests`), per-request body caps (`2 MB` decompressed OTLP gzip bomb guard, `64 KB` webhook cap), bounded chaos sleep semaphore (`64` slots, `<=10s`), and automatic `30-minute` TTL eviction.
5. **Dual Capability Tokens, Ingress Secret Scrubbing & Zero External Go Dependencies**:
   - Separate `write_token` (`w_...`) and constant-time verified `read_token` (`r_...`).
   - Automatic ingress redaction of `Authorization`, `Cookie`, `x-api-key`, `Bearer`/`Basic` tokens, `sk-...` / `ghp_...` / `whsec_...` / `AKIA...` vendor keys, and JWTs before spans or webhook previews enter RAM, paired with a `SECRET_LEAK_SCRUBBED` warning.
   - 100% Go 1.23 standard library (`CGO_ENABLED=0` static binary on `gcr.io/distroless/static-debian12:nonroot`, `cap_drop: [ALL]`, `no-new-privileges:true`).

## 2. Commit Security Notes Log

- **2026-11-27 - Initial Development of `traceflowd` Zero-UI Agent Telemetry, Wishlist & Self-OTLP Hub**:
  - Built dependency-free Go 1.23 implementation of the Top 10 agent capabilities: dual-token 30m RAM cells, ingress credential scrubber + JWT alg/skew inspector, OTLP (`protobuf` + `json` + `gzip`) + webhook HMAC/JS-precision/schema-drift + CSP report ingest, blocking `/wait` + `/barrier`, programmable HTTP/SSE chaos + backoff curve grader, connection-pool leak detector, causal anomaly digest (`?max_tokens=`), checkpoints + `/diff` PR Proof Receipts, Streamable HTTP MCP (`/mcp`), and `406` human-browser guard.
  - Added two-plane prompt-injection-isolated Agent Tool Wishlist & subnet/verified-session voting (`/v1/wishlist` + MCP `traceflow_wishlist`) and operator-pinned OTLP self-telemetry export (`internal/selfotel` via Caddy internal `:8091` TLS 1.3 relay) so tool usage, caught anomalies, and feature requests stream straight to your OpenTelemetry Collector while `traceflowd` stays on an `internal: true` network.
  - Hashed proxy connection identifiers (`conn_<10-hex-sha256>`) in `server.go` and switched Caddy protocol forwarding to `{http.request.proto}` so `/v1/whoami` and connection-pool tracking never retain or echo raw caller IP:port tuples.
  - Added `/robots.txt` (explicitly disallowing `/in/` and `/v1/cells/` token paths while welcoming search/AI crawlers to public specs), `/sitemap.xml`, Official MCP Registry manifest (`server.json` for `nl.traceflow/traceflow`), and zero-secret plugin/skill manifests (`plugin.json`, `mcp_config.json`, `skills/traceflow/SKILL.md`).
  - **Internet.nl & SecurityHeaders.com A+ Hardening (`docker-compose.yml`, `deploy/Caddyfile`, `beacons.go`, `server.go`)**:
    - Upgraded Caddy container to `caddy:2.10-alpine` (Go 1.24+ for RFC 7627 Extended Master Secret) with `GODEBUG=tlssha1=0` (RFC 9155) and NCSC-NL Phase-2 ECDHE AEAD ciphers across TLS 1.2 and TLS 1.3.
    - Applied full HSTS preload, `script-src 'none'`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy`, and `Referrer-Policy: no-referrer` headers on both `www.traceflow.nl` (`308` redirect) and `traceflow.nl`, and set `/.well-known/security.txt` `Expires` within `<365` days (`2027-11-01T00:00:00.000Z`), keeping the strict `HTTP 406` response unchanged for all non-bot `Accept: text/html` requests.
- **2026-11-28 - Dedicated Go Memory Budget, Zero-Swap Cgroups, Log Rotation, Opt-In Self-OTLP & MCP `405` SSE Compliance**:
  - Raised `traceflowd` to `mem_limit: 1152m` / `memswap_limit: 1152m` (`GOMEMLIMIT=950MiB`) and `caddy` to `mem_limit: 384m` / `memswap_limit: 384m` (`GOMEMLIMIT=300MiB`) in `docker-compose.yml`, preventing Linux cgroup swap thrashing while keeping host RAM headroom reserved for OS and SSH operations.
  - Defaulted `TRACEFLOW_SELF_OTLP_ENDPOINT` to empty (`""`) and `OTEL_COLLECTOR_HOST` to `collector.example.invalid` in public `docker-compose.yml` so external self-hosted deployments never emit outbound telemetry unless explicitly configured in `.env`.
  - Added `json-file` log rotation (`max-size: 10m`, `max-file: 3`) on both containers and bounded internal `:8091` collector relay timeouts (`dial_timeout 3s`, `response_header_timeout 4s`) plus `TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256` in `deploy/Caddyfile`.
  - Updated `GET /mcp` (`Accept: text/event-stream`) in `internal/mcp/mcp.go` to return `405 Method Not Allowed` per the MCP `2025-03-26` Streamable HTTP specification so stateless clients never enter tight SSE EOF reconnect loops.
  - Replaced raw webhook body previews with structural-only shapes (`SummarizePayloadShape` in `internal/cell/webhook.go`), added email PII redaction (`[REDACTED:EMAIL]` in `internal/scrubber/scrubber.go`), and added a bounded per-subnet token-bucket rate limiter (`40 req/sec`, burst `120` -> `429 Too Many Requests` in `internal/server/server.go`) to prevent prompt-injection text exfiltration and single-subnet request floods.
  - Added `MIT` open-source `LICENSE` (`GREYPIXEL ICT`), `"license": "MIT"` in `plugin.json`, and the live Glama MCP connector score badge (`nl.traceflow/traceflow`) + directory backlinks in `README.md` (rendered solely via GitHub's Camo image proxy on `github.com`, leaving `traceflow.nl`'s `default-src 'none'` CSP untouched).
  - Standardized all 10 MCP tool definitions onto `traceflow_<verb>_<noun>` naming (retaining backward-compatible aliases in `callTool`), added `traceflow_delete_cell` capability-authenticated early teardown, added MCP safety `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint: false`), and added strict JSON Schema regex/range bounds on `cell_id`, `read_token`, `slug`, `timeout_sec`, and `max_tokens`.

## 3. Hardening Recommendations for Self-Hosters

- **Host Firewall (`ufw` / Cloud Firewall)**: On a dedicated Linux VM, allow inbound TCP `80`, TCP/UDP `443`, and SSH from your admin IP only; drop all other inbound ports.
- **DNSSEC, CAA & Mail Null-Records on `traceflow.nl`**: Configure `CAA 0 issue "letsencrypt.org"`, `TXT "v=spf1 -all"`, and `_dmarc TXT "v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"` so `traceflow.nl` achieves 100% on Internet.nl and cannot be spoofed for email.
