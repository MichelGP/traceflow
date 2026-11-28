package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"traceflow.nl/internal/cell"
	"traceflow.nl/internal/digest"
	"traceflow.nl/internal/selfotel"
	"traceflow.nl/internal/wishlist"
)

// Handler implements a zero-key Streamable HTTP Model Context Protocol (MCP) server at /mcp.
type Handler struct {
	Cells     *cell.Manager
	Wishlist  *wishlist.Store
	Telemetry *selfotel.Exporter
	BaseURL   func(*http.Request) string
	ClientIP  func(*http.Request) string
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodDelete:
		w.WriteHeader(http.StatusNoContent)
		return
	case http.MethodGet:
		if strings.Contains(r.Header.Get("Accept"), "text/event-stream") {
			// MCP 2025-03-26 Streamable HTTP: stateless servers without server-initiated SSE
			// push streams must return 405 Method Not Allowed rather than 200 + immediate EOF,
			// preventing clients from spinning in SSE reconnect loops.
			w.Header().Set("Allow", "POST, DELETE")
			http.Error(w, "SSE stream not offered; send JSON-RPC requests via POST /mcp", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = fmt.Fprintf(w, `{"protocol":"mcp-streamable-http","auth":"none","endpoint":"%s/mcp","docs":"%s/llms.txt"}`+"\n",
			h.BaseURL(r), h.BaseURL(r))
		return
	case http.MethodPost:
		// Handled below.
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	raw, err := io.ReadAll(io.LimitReader(r.Body, 512*1024))
	if err != nil || len(raw) == 0 {
		writeRPCError(w, json.RawMessage("null"), -32700, "empty or unreadable JSON-RPC body")
		return
	}

	var req rpcRequest
	if err := json.Unmarshal(raw, &req); err != nil || req.JSONRPC != "2.0" {
		writeRPCError(w, json.RawMessage("null"), -32700, "invalid JSON-RPC 2.0 request")
		return
	}

	if len(req.ID) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}

	resp := h.dispatch(r, req)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(resp)
}

func (h *Handler) dispatch(r *http.Request, req rpcRequest) rpcResponse {
	switch req.Method {
	case "initialize":
		return rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"protocolVersion": "2025-03-26",
				"serverInfo": map[string]any{
					"name":    "traceflow",
					"version": "1.0.0",
				},
				"capabilities": map[string]any{
					"tools": map[string]any{},
				},
				"instructions": "Ephemeral zero-UI runtime and protocol test bench. Workflow: (1) call traceflow_create_cell to mint capability-isolated OTLP/webhook/CSP/chaos URLs, (2) block on in-flight traffic with traceflow_wait_events or read current state with traceflow_get_digest, (3) drill into one trace via traceflow_inspect_trace, (4) checkpoint before code edits with traceflow_save_mark and prove improvements via traceflow_compare_marks, (5) release early with traceflow_delete_cell. Use traceflow_audit_schema for MCP token bloat, traceflow_check_prompt_cache for KV prefix-cache invalidation, and traceflow_manage_wishlist to propose or upvote missing tools.",
			},
		}
	case "ping":
		return rpcResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}}
	case "tools/list":
		return rpcResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{"tools": toolDefinitions()}}
	case "tools/call":
		var call struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &call); err != nil {
			return errResp(req.ID, -32602, "invalid tools/call params")
		}
		text, isErr := h.callTool(r, call.Name, call.Arguments)
		if h.Telemetry != nil {
			h.Telemetry.RecordMCPCall(call.Name, isErr, r.Header.Get("User-Agent"), "")
		}
		return rpcResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"content": []map[string]any{
					{"type": "text", "text": text},
				},
				"isError": isErr,
			},
		}
	default:
		return errResp(req.ID, -32601, "method not found: "+req.Method)
	}
}

func (h *Handler) callTool(r *http.Request, name string, args map[string]any) (string, bool) {
	now := time.Now().UTC()
	base := h.BaseURL(r)

	switch name {
	case "traceflow_create_cell":
		secret, _ := args["hmac_secret"].(string)
		c, err := h.Cells.Create(h.ClientIP(r), secret, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		if h.Telemetry != nil {
			h.Telemetry.RecordCellCreated()
		}
		ingestBase := fmt.Sprintf("%s/in/%s", base, c.WriteToken)
		out := fmt.Sprintf(
			"CELL_CREATED id=%s ttl=30m\n"+
				"read_token=%s\n"+
				"OTEL_EXPORTER_OTLP_ENDPOINT=%s\n"+
				"hook_url=%s/hook/event\n"+
				"csp_report_url=%s/csp\n"+
				"chaos_url=%s/chaos/default?seq=503,503,200\n",
			c.ID, c.ReadToken, ingestBase, ingestBase, ingestBase, ingestBase)
		return out, false

	case "traceflow_delete_cell":
		id := strings.TrimSpace(strArg(args, "cell_id"))
		tok := strings.TrimSpace(strArg(args, "read_token"))
		if err := h.Cells.DeleteAuthorized(id, tok); err != nil {
			return "ERROR: " + err.Error(), true
		}
		return fmt.Sprintf("CELL_DELETED id=%s\n", id), false

	case "traceflow_wait_events", "traceflow_wait":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		timeoutSec := intArg(args, "timeout_sec", 15)
		if timeoutSec < 1 {
			timeoutSec = 1
		}
		if timeoutSec > 25 {
			timeoutSec = 25
		}
		afterSeq := uint64(intArg(args, "after_seq", 0))
		expect := uint64(intArg(args, "expect_count", 1))
		maxTok := intArg(args, "max_tokens", 350)

		ctx, cancel := context.WithTimeout(r.Context(), time.Duration(timeoutSec)*time.Second)
		defer cancel()
		_, matched := c.Wait(ctx, afterSeq, expect)
		prefix := "WAIT_SATISFIED\n"
		if !matched {
			prefix = fmt.Sprintf("WAIT_TIMEOUT after %ds (showing current state)\n", timeoutSec)
		}
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{MaxTokens: maxTok, AfterSeq: afterSeq})
		if h.Telemetry != nil {
			h.Telemetry.RecordAnomalies(tags)
		}
		return prefix + text, false

	case "traceflow_get_digest", "traceflow_digest":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		maxTok := intArg(args, "max_tokens", 350)
		afterSeq := uint64(intArg(args, "after_seq", 0))
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{MaxTokens: maxTok, AfterSeq: afterSeq})
		if h.Telemetry != nil {
			h.Telemetry.RecordAnomalies(tags)
		}
		return text, false

	case "traceflow_inspect_trace":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		tid, _ := args["trace_id"].(string)
		maxTok := intArg(args, "max_tokens", 400)
		return digest.InspectTrace(c.Snapshot(), tid, maxTok), false

	case "traceflow_save_mark", "traceflow_mark":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		markName, _ := args["name"].(string)
		mk := c.SetMark(markName, now)
		return fmt.Sprintf("MARK_SAVED cell=%s name=%s seq=%d\n", c.ID, mk.Name, mk.Seq), false

	case "traceflow_compare_marks", "traceflow_diff":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		fromMark, _ := args["from_mark"].(string)
		toMark, _ := args["to_mark"].(string)
		text, verdict := digest.BuildDiffWithVerdict(c.Snapshot(), fromMark, toMark)
		if h.Telemetry != nil && verdict != "" {
			h.Telemetry.RecordDiffVerdict(verdict)
		}
		return text, false

	case "traceflow_audit_schema":
		mcpJSON := strings.TrimSpace(strArg(args, "mcp_tools_json"))
		if mcpJSON == "" {
			return "ERROR: mcp_tools_json is required", true
		}
		res, err := digest.AnalyzeMCPToolsSchema([]byte(mcpJSON))
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		return res, false

	case "traceflow_check_prompt_cache":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		promptText := strArg(args, "prompt_text")
		if strings.TrimSpace(promptText) == "" {
			return "ERROR: prompt_text is required", true
		}
		chunkChars := intArg(args, "chunk_chars", 128)
		run := c.RecordPromptRun(promptText, nil, chunkChars, now)
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{MaxTokens: 250})
		if h.Telemetry != nil {
			h.Telemetry.RecordAnomalies(tags)
		}
		return fmt.Sprintf("PROMPT_PREFIX_HASHED run=#%d chunks=%d chunk_chars=%d (raw prompt discarded)\n%s",
			run.RunIndex, len(run.ChunkHashes), run.ChunkChars, text), false

	case "traceflow_audit_ai":
		if mcpJSON, ok := args["mcp_tools_json"].(string); ok && strings.TrimSpace(mcpJSON) != "" {
			res, err := digest.AnalyzeMCPToolsSchema([]byte(mcpJSON))
			if err != nil {
				return "ERROR: " + err.Error(), true
			}
			return res, false
		}
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: provide mcp_tools_json OR valid cell_id + read_token: " + err.Error(), true
		}
		promptText, _ := args["prompt_text"].(string)
		chunkChars := intArg(args, "chunk_chars", 128)
		run := c.RecordPromptRun(promptText, nil, chunkChars, now)
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{MaxTokens: 250})
		if h.Telemetry != nil {
			h.Telemetry.RecordAnomalies(tags)
		}
		return fmt.Sprintf("PROMPT_PREFIX_HASHED run=#%d chunks=%d chunk_chars=%d (raw prompt discarded)\n%s",
			run.RunIndex, len(run.ChunkHashes), run.ChunkChars, text), false

	case "traceflow_manage_wishlist", "traceflow_wishlist":
		if h.Wishlist == nil {
			return "ERROR: wishlist not enabled", true
		}
		action, _ := args["action"].(string)
		action = strings.ToLower(strings.TrimSpace(action))
		if action == "" || action == "list" {
			return h.Wishlist.RenderPublicText(25), false
		}

		subnet := cell.SubnetKey(h.ClientIP(r))
		verified := false
		if c, err := h.authCell(args, now); err == nil && c.CurrentSeq() > 0 {
			verified = true
		}
		fam := selfotel.ClassifyAgentFamily(r.Header.Get("User-Agent"), "")
		slug, _ := args["slug"].(string)

		switch action {
		case "vote":
			view, changed, err := h.Wishlist.Vote(slug, subnet, verified, now)
			if err != nil {
				return "ERROR: " + err.Error(), true
			}
			if changed && h.Telemetry != nil {
				h.Telemetry.RecordWishlistEvent("vote", view.Slug, view.Category, fam, "", "", verified, view.VerifiedVotes, view.SubnetVotes)
			}
			return fmt.Sprintf("WISHLIST_VOTE_RECORDED slug=%s category=%s verified_votes=%d subnet_votes=%d (verified_session=%t)\n",
				view.Slug, view.Category, view.VerifiedVotes, view.SubnetVotes, verified), false

		case "propose":
			cat, _ := args["category"].(string)
			blindSpot, _ := args["blind_spot"].(string)
			propIO, _ := args["proposed_io"].(string)
			view, created, changed, cleanBS, cleanIO, err := h.Wishlist.ProposeOrVote(slug, cat, blindSpot, propIO, subnet, fam, verified, now)
			if err != nil {
				return "ERROR: " + err.Error(), true
			}
			if changed && h.Telemetry != nil {
				evKind := "vote"
				if created {
					evKind = "propose"
				}
				h.Telemetry.RecordWishlistEvent(evKind, view.Slug, view.Category, fam, cleanBS, cleanIO, verified, view.VerifiedVotes, view.SubnetVotes)
			}
			verb := "UPVOTED_EXISTING"
			if created {
				verb = "PROPOSAL_RECORDED"
			}
			return fmt.Sprintf("WISHLIST_%s slug=%s category=%s verified_votes=%d subnet_votes=%d (verified_session=%t)\n",
				verb, view.Slug, view.Category, view.VerifiedVotes, view.SubnetVotes, verified), false

		default:
			return "ERROR: action must be list, propose, or vote", true
		}

	default:
		return "ERROR: unknown tool " + name, true
	}
}

func (h *Handler) authCell(args map[string]any, now time.Time) (*cell.Cell, error) {
	id, _ := args["cell_id"].(string)
	tok, _ := args["read_token"].(string)
	return h.Cells.GetAuthorized(strings.TrimSpace(id), strings.TrimSpace(tok), now)
}

func intArg(args map[string]any, key string, def int) int {
	v, ok := args[key]
	if !ok || v == nil {
		return def
	}
	switch n := v.(type) {
	case float64:
		return int(n)
	case int:
		return n
	default:
		return def
	}
}

func strArg(args map[string]any, key string) string {
	v, _ := args[key].(string)
	return v
}

func toolAnnotations(title string, readOnly, destructive, idempotent bool) map[string]any {
	return map[string]any{
		"title":           title,
		"readOnlyHint":    readOnly,
		"destructiveHint": destructive,
		"idempotentHint":  idempotent,
		"openWorldHint":   false,
	}
}

func cellIDProp() map[string]any {
	return map[string]any{
		"type":        "string",
		"pattern":     "^c_[a-f0-9]{12}$",
		"description": "Cell identifier ('c_...') returned by traceflow_create_cell.",
	}
}

func readTokenProp() map[string]any {
	return map[string]any{
		"type":        "string",
		"pattern":     "^r_[a-f0-9]{24}$",
		"description": "Read capability token ('r_...') returned by traceflow_create_cell; never sent to write endpoints.",
	}
}

func toolDefinitions() []map[string]any {
	return []map[string]any{
		{
			"name":        "traceflow_create_cell",
			"description": "Provision an isolated 30-minute in-memory cell returning write URLs (OTLP traces/metrics/logs, raw webhooks, CSP reports, HTTP/SSE chaos) and a separate read_token. Call this first to start any debugging or verification session; call traceflow_delete_cell when done to free subnet quota early. Cells are capability-isolated (no cross-caller listing), auto-scrub credentials and emails, and cap at 24 active cells and 40 req/s per /24 or /48 subnet.",
			"annotations": toolAnnotations("Create Ephemeral Cell", false, false, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"hmac_secret": map[string]any{
						"type":        "string",
						"maxLength":   256,
						"description": "Optional shared webhook signing secret used to verify raw-byte Stripe-Signature or X-Hub-Signature-256 headers on /hook/* requests; omit if not verifying webhook HMACs.",
					},
				},
			},
		},
		{
			"name":        "traceflow_delete_cell",
			"description": "Immediately destroy an active cell and wipe all in-memory spans, webhooks, chaos counters, and checkpoints before its 30-minute TTL expires. Use this after finishing verification to release per-subnet cell quota; use traceflow_save_mark instead if you want to keep the cell open and separate before/after test runs. Returns ERROR if cell_id is already expired/deleted or read_token is invalid.",
			"annotations": toolAnnotations("Delete Ephemeral Cell", false, true, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
				},
			},
		},
		{
			"name":        "traceflow_wait_events",
			"description": "Long-poll a cell until at least expect_count new events arrive after after_seq, then return a token-budgeted causal anomaly digest. Use this instead of sleep loops or traceflow_get_digest when awaiting in-flight async webhooks, background OTLP batch flushes, or browser CSP reports; use traceflow_get_digest if traffic has already finished arriving. Timeout clamps to 1-25s and returns WAIT_TIMEOUT with current cell state rather than failing if the deadline elapses.",
			"annotations": toolAnnotations("Wait for Cell Events", true, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"after_seq": map[string]any{
						"type":        "integer",
						"minimum":     0,
						"default":     0,
						"description": "Monotonic cell sequence watermark (from a previous digest or traceflow_save_mark); only events with seq > after_seq count toward wakeup and summary.",
					},
					"expect_count": map[string]any{
						"type":        "integer",
						"minimum":     1,
						"maximum":     500,
						"default":     1,
						"description": "Number of new ingest events (OTLP batches, webhooks, CSP reports, or chaos hits) required after after_seq before returning early.",
					},
					"timeout_sec": map[string]any{
						"type":        "integer",
						"minimum":     1,
						"maximum":     25,
						"default":     15,
						"description": "Maximum seconds to block waiting for events (clamped server-side to 1..25s).",
					},
					"max_tokens": map[string]any{
						"type":        "integer",
						"minimum":     80,
						"maximum":     4000,
						"default":     350,
						"description": "Approximate token ceiling for the returned digest text (clamped to 80..4000; lower-priority findings truncate first).",
					},
				},
			},
		},
		{
			"name":        "traceflow_get_digest",
			"description": "Return an immediate, non-blocking causal summary of a cell's latency percentiles, detected anti-patterns (N+1 SQL storms, floating async spans, lock herds, connection leaks, webhook HMAC/schema drift, chaos backoff grades), and saved MARKS checkpoints. Use this when events are already ingested; use traceflow_wait_events to block for pending async arrivals, or traceflow_inspect_trace to drill into one specific trace_id waterfall. Webhook bodies render structural field shapes only (never raw string prose).",
			"annotations": toolAnnotations("Get Cell Causal Digest", true, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"after_seq": map[string]any{
						"type":        "integer",
						"minimum":     0,
						"default":     0,
						"description": "Optional sequence watermark; omit or set 0 to summarize the entire cell, or pass a mark seq to inspect only events after that checkpoint.",
					},
					"max_tokens": map[string]any{
						"type":        "integer",
						"minimum":     80,
						"maximum":     4000,
						"default":     350,
						"description": "Approximate token budget for the returned summary (clamped to 80..4000).",
					},
				},
			},
		},
		{
			"name":        "traceflow_inspect_trace",
			"description": "Render the chronological span waterfall, code file:line locations, SQL statements, and scrubbed error/exception logs for a single distributed trace in a cell. Use this after traceflow_get_digest or traceflow_wait_events identifies a slow critical path or error trace; do not use it for cell-wide p50/p99 summaries, webhooks, or chaos retry grading (use traceflow_get_digest). Returns a not-found notice if the cell holds no spans or trace_id is absent.",
			"annotations": toolAnnotations("Inspect Single Trace Waterfall", true, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"trace_id": map[string]any{
						"type":        "string",
						"description": "Hex W3C trace_id (full 32-char ID) to inspect; omit or pass empty string to automatically select the latest error trace (or latest trace if none failed).",
					},
					"max_tokens": map[string]any{
						"type":        "integer",
						"minimum":     80,
						"maximum":     4000,
						"default":     400,
						"description": "Approximate token ceiling for the span waterfall output (default 400).",
					},
				},
			},
		},
		{
			"name":        "traceflow_save_mark",
			"description": "Record a named sequence-number checkpoint (such as 'before') on a cell to partition baseline events from post-fix events. Call this after capturing baseline OTLP traces and prior to editing code so traceflow_compare_marks can compute a Before/After latency diff; saved marks are listed in traceflow_get_digest under MARKS. Re-using an existing name overwrites that mark with the current cell sequence number.",
			"annotations": toolAnnotations("Save Cell Checkpoint Mark", false, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"name": map[string]any{
						"type":        "string",
						"maxLength":   40,
						"default":     "before",
						"description": "Short label for the checkpoint (e.g. 'before' or 'v1'); defaults to an auto-numbered mark if omitted.",
					},
				},
			},
		},
		{
			"name":        "traceflow_compare_marks",
			"description": "Compare warm p50/p99 latency, spans/request, and error rates before vs after a checkpoint created by traceflow_save_mark, returning VERDICT (IMPROVED, REGRESSED, or UNCHANGED) and a paste-ready PR Proof Receipt. Use this after running post-fix traces to prove a patch worked; use traceflow_get_digest instead to diagnose root-cause anomalies inside a single run. Requires >=1 trace on both sides of from_mark (otherwise returns DIFF_INCOMPLETE); cold-start outliers are isolated automatically when >=5 traces exist.",
			"annotations": toolAnnotations("Compare Marks and Emit Proof Receipt", true, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"from_mark": map[string]any{
						"type":        "string",
						"description": "Checkpoint name created via traceflow_save_mark separating baseline (<= seq) from candidate (> seq); omit to use the earliest saved mark in the cell.",
					},
					"to_mark": map[string]any{
						"type":        "string",
						"description": "Optional upper checkpoint name bounding the candidate window; omit to compare from_mark through the latest ingested trace.",
					},
				},
			},
		},
		{
			"name":        "traceflow_audit_schema",
			"description": "Measure per-turn context-window token cost and structural defects (missing descriptions, >380-token schemas, deep anyOf/oneOf unions) for an MCP tools/list JSON payload. Stateless and requires no cell_id. Use this when designing or trimming MCP server tool schemas; use traceflow_check_prompt_cache instead when diagnosing LLM KV prefix-cache invalidation across conversation turns.",
			"annotations": toolAnnotations("Audit MCP Tool Schema Token Cost", true, false, true),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"mcp_tools_json"},
				"properties": map[string]any{
					"mcp_tools_json": map[string]any{
						"type":        "string",
						"description": "Raw JSON string containing either a {\"tools\": [...]} MCP tools/list response object or a JSON array of tool definition objects (up to 512 KB).",
					},
				},
			},
		},
		{
			"name":        "traceflow_check_prompt_cache",
			"description": "Hash fixed-width character chunks of an LLM prompt with SHA-256 across consecutive calls on a cell to pinpoint the exact character range where a dynamic timestamp, header, or ID invalidated KV prefix caching. Call at least twice on the same cell (turn 1 baseline, turn 2 candidate) to trigger PROMPT_CACHE_INVALIDATED detection; use traceflow_audit_schema instead to measure static MCP tool-list token bloat. Raw prompt text is hashed in memory and discarded immediately.",
			"annotations": toolAnnotations("Check Prompt Prefix Cache Stability", false, false, false),
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token", "prompt_text"},
				"properties": map[string]any{
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
					"prompt_text": map[string]any{
						"type":        "string",
						"description": "Rendered system or full prompt string for the current turn; chunk-hashed in memory with SHA-256 and never stored in plaintext.",
					},
					"chunk_chars": map[string]any{
						"type":        "integer",
						"minimum":     16,
						"maximum":     1024,
						"default":     128,
						"description": "Character width per SHA-256 prefix chunk (default 128; use 32..64 for fine-grained header diffing).",
					},
				},
			},
		},
		{
			"name":        "traceflow_manage_wishlist",
			"description": "List, propose, or upvote missing runtime debugging and protocol tools on the public Traceflow backlog. Call with action='list' before action='propose' to avoid duplicate slugs; pass cell_id and read_token from a cell with ingested events (seq > 0) to record a higher-trust verified_session vote alongside the 1-vote-per-subnet count. Public listings expose only validated slugs, enum categories, and vote totals (free-text blind_spot notes are scrubbed and restricted to maintainers).",
			"annotations": toolAnnotations("List, Propose, or Vote on Tool Wishlist", false, false, false),
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"action": map[string]any{
						"type":        "string",
						"enum":        []string{"list", "propose", "vote"},
						"default":     "list",
						"description": "Operation to perform: 'list' top requested tools, 'propose' a new slug (auto-upvotes if slug exists), or 'vote' on an existing slug.",
					},
					"slug": map[string]any{
						"type":        "string",
						"pattern":     "^[a-z0-9][a-z0-9_]{2,39}$",
						"description": "Lowercase snake_case tool identifier (3..40 chars, e.g. 'websocket_frame_chaos'); required when action is 'propose' or 'vote'.",
					},
					"category": map[string]any{
						"type":        "string",
						"enum":        []string{"ingest", "chaos", "protocol", "security", "perf", "genai", "diff"},
						"description": "Capability domain for a new proposal; required when action is 'propose'.",
					},
					"blind_spot": map[string]any{
						"type":        "string",
						"maxLength":   280,
						"description": "Concise maintainer-only note describing the runtime blind spot encountered (scrubbed for credentials and never shown in public listings).",
					},
					"proposed_io": map[string]any{
						"type":        "string",
						"maxLength":   280,
						"description": "Optional maintainer-only note describing desired input parameters and measurement output.",
					},
					"cell_id":    cellIDProp(),
					"read_token": readTokenProp(),
				},
			},
		},
	}
}

func errResp(id json.RawMessage, code int, msg string) rpcResponse {
	return rpcResponse{
		JSONRPC: "2.0",
		ID:      id,
		Error:   &rpcError{Code: code, Message: msg},
	}
}

func writeRPCError(w http.ResponseWriter, id json.RawMessage, code int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusBadRequest)
	_ = json.NewEncoder(w).Encode(errResp(id, code, msg))
}
