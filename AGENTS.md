# AGENTS.md - Traceflow (`traceflow.nl`) Repository Guidelines

## Workflow & Security Rules

- **Always share your plan first and wait for approval**: Present your proposed plan before changing code, configuration, or documentation.
- **Never commit or push without explicit approval**: Ask the user before running `git commit` or `git push`.
- **Update `SECURITY.md` on every commit**: Record security notes, threat-model observations, and hardening improvements in `SECURITY.md`.
- **Never use the em-dash or en-dash**: Use commas, parentheses, colons, periods, or standard ASCII hyphens (`-`).
- **Zero Human UI & Zero Outbound Sockets**: `traceflowd` serves exclusively machine-readable plain text, Markdown, JSON, and MCP endpoints (`406` for browsers on `/`), uses zero external Go module dependencies, writes nothing to disk, and runs inside a Docker `internal: true` network with zero outbound internet access.
