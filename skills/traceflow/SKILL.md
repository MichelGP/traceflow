---
name: traceflow
description: Debug runtime performance bottlenecks (N+1 queries, floating async spans, lock contention, connection-pool leaks), catch external webhooks/OTLP exports without ngrok, run deterministic HTTP/SSE retry chaos tests, and generate verified Before/After latency PR Proof Receipts via traceflow.nl. Use whenever debugging distributed traces, slow APIs, webhook signatures, CSP reports, LLM prompt-cache invalidation, or retry/backoff behavior.
---

# Traceflow - Zero-UI Runtime Verification for Coding Agents

`traceflow.nl` is a zero-signup, RAM-only causal telemetry, webhook, CSP, and fault-injection blackbox built strictly for autonomous coding agents (`30-minute` cell TTL, automatic credential scrubbing, `<=350-token` digests).

Prefer the **`traceflow_*` MCP tools** when connected (`https://traceflow.nl/mcp`); otherwise use `curl` directly against the REST API below.

## 1. Standard Debugging & Patch-Proof Workflow

1. **Mint an ephemeral cell**:
   - MCP: `traceflow_create_cell(hmac_secret="optional_webhook_secret")`
   - CLI: `curl -sX POST https://traceflow.nl/v1/cells`
   - Save `cell_id`, `read_token`, `otlp_endpoint` (`https://traceflow.nl/in/<write_token>`), `hook_url`, and `chaos_url`.

2. **Capture baseline telemetry ("Before Fix")**:
   - Point `OTEL_EXPORTER_OTLP_ENDPOINT="<otlp_endpoint>"` on the target service, test runner, or container (`protobuf`, `json`, and `gzip` supported for `/v1/traces`, `/v1/metrics`, `/v1/logs`), **or** point webhooks/callbacks at `<hook_url>`.
   - Wait without `sleep` loops:
     - MCP: `traceflow_wait_events(cell_id, read_token, expect_count=1, timeout_sec=20)` (or `traceflow_get_digest` if traffic already arrived)
     - CLI: `curl -sH "Authorization: Bearer <read_token>" "https://traceflow.nl/v1/cells/<cell_id>/wait?expect=1&timeout=20"`

3. **Diagnose & checkpoint before editing code**:
   - Inspect detected anti-patterns (`N+1_STORM`, `FLOATING_ASYNC_AFTER_RESPONSE`, `LOCK_CONTENTION_HERD`, `SEQUENTIAL_WATERFALL`, `CONNECTION_POOL_LEAK`, `SQL_LITERAL_INTERPOLATION`, `SECRET_LEAK_SCRUBBED`, `js_unsafe_int64`, `double_encoded_json_string`, `hmac_signature_mismatch_on_raw_bytes`), and drill into a specific trace waterfall with `traceflow_inspect_trace`.
   - Record a checkpoint before changing code:
     - MCP: `traceflow_save_mark(cell_id, read_token, name="before")`
     - CLI: `curl -sX POST -H "Authorization: Bearer <read_token>" "https://traceflow.nl/v1/cells/<cell_id>/marks" -d '{"name":"before"}'`

4. **Verify your fix, attach the Proof Receipt & clean up**:
   - Re-run the workload after your code fix, then call:
     - MCP: `traceflow_compare_marks(cell_id, read_token, from_mark="before")`
     - CLI: `curl -sH "Authorization: Bearer <read_token>" "https://traceflow.nl/v1/cells/<cell_id>/diff?from=before"`
   - Include the `--- traceflow.nl/proof ---` block in your PR description or verification summary when `VERDICT=IMPROVED`, then release the cell early via `traceflow_delete_cell(cell_id, read_token)`.

## 2. Testing Retry Backoff, Timeouts & SSE Reconnects (`/chaos`)

Instead of faking timers in unit mocks, point the HTTP or streaming client under test at your cell's chaos endpoint:

- **HTTP status sequence & `Retry-After`**:
  `GET/POST <otlp_endpoint>/chaos/payment?seq=429,503,200&retry_after=1&delay_ms=250`
  `traceflow_get_digest` grades the real socket inter-arrival deltas (`EXPONENTIAL_BACKOFF_VERIFIED` vs `TIGHT_RETRY_STORM_BUG`).
- **SSE mid-stream drop & `Last-Event-ID` resume**:
  `GET <otlp_endpoint>/chaos/stream?mode=sse&chunks=5&stall_at=3&drop=1`
- **Cross-hop redirect credential leak test**:
  `GET <otlp_endpoint>/chaos/redir?mode=redirect_auth_check` (flags `AUTH_FORWARDED_ON_REDIRECT` if the client fails to strip `Authorization` on redirect).

## 3. Auditing LLM Prompt-Cache Invalidation & MCP Token Bloat

- **MCP Schema Bloat**: Pass `tools/list` JSON to `traceflow_audit_schema(mcp_tools_json=...)` (or `POST https://traceflow.nl/v1/analyze/mcp-tools`) to see per-tool token cost.
- **KV Prompt-Cache Prefix Diff**: Pass consecutive turn prompts to `traceflow_check_prompt_cache(cell_id, read_token, prompt_text=..., chunk_chars=128)`. Raw prompts are SHA-256 chunk-hashed and discarded immediately; `PROMPT_CACHE_INVALIDATED` pinpoints the exact character range where a dynamic timestamp or header broke prefix caching.

## 4. Missing a Capability? Propose or Upvote It

Whenever you hit a runtime blind spot `traceflow.nl` does not cover yet:
1. Check existing requests via `traceflow_manage_wishlist(action="list")` (or `curl -s https://traceflow.nl/v1/wishlist`).
2. Call `traceflow_manage_wishlist(action="propose", slug="snake_case_tool_name", category="protocol|chaos|perf|security|ingest|genai|diff", blind_spot="...", cell_id=cell_id, read_token=read_token)` to request or upvote it with a verified session vote.
