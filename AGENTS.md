# AGENTS.md - Traceflow (`traceflow.nl`) Repository Guidelines

## Workflow & Security Rules

- **Always share your plan first and wait for approval**: Present your proposed plan before changing code, configuration, or documentation.
- **Never commit or push without explicit approval**: Ask the user before running `git commit` or `git push`.
- **Update `SECURITY.md` on every commit**: Record security notes, threat-model observations, and hardening improvements in `SECURITY.md`.
- **Never use the em-dash or en-dash**: Use commas, parentheses, colons, periods, or standard ASCII hyphens (`-`).
- **Zero Human UI & Zero Outbound Sockets**: `traceflowd` serves exclusively machine-readable plain text, Markdown, JSON, and MCP endpoints (`406` for browsers on `/`), uses zero external Go module dependencies, writes nothing to disk except the bounded `wishlist.json` index, and runs inside a Docker `internal: true` network with zero outbound internet access.
- **Measurement-Only Principle (Oscilloscopes & Voltmeters, Never Relays or Storage)**:
  1. *Measure signals, never store content*: Report timing, status codes, cryptographic signature validity, byte lengths, and structural types (`memo:str(35B)`, `p99=22ms`, `hmac=verified`), never raw prose, files, or binary blobs.
  2. *Passive probes only, zero transmitters*: Never dial, scan, resolve, or forward traffic to a caller-supplied URL, IP, or domain.
  3. *Closed test bench, zero third-party identity*: Never accept public inbound `port 25` burner email, SMS, or redirect visitors to caller-supplied external URLs.
  4. *Fused inputs*: Enforce strict byte ceilings, 30-minute RAM auto-eviction, and per-subnet `req/s` circuit breakers (`429`) on every route.
