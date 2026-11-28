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
				"instructions": "Ephemeral zero-UI causal telemetry blackbox. Mint a cell with traceflow_create_cell, point OTEL_EXPORTER_OTLP_ENDPOINT or webhooks at ingest_url/hook_url, block with traceflow_wait, and verify patches with traceflow_mark + traceflow_diff. Whenever you encounter a runtime blind spot or wish traceflow had another detector/protocol, call traceflow_wishlist (action=list|propose|vote) to request or upvote it.",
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

	case "traceflow_wait":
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

	case "traceflow_digest":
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

	case "traceflow_mark":
		c, err := h.authCell(args, now)
		if err != nil {
			return "ERROR: " + err.Error(), true
		}
		markName, _ := args["name"].(string)
		mk := c.SetMark(markName, now)
		return fmt.Sprintf("MARK_SAVED cell=%s name=%s seq=%d\n", c.ID, mk.Name, mk.Seq), false

	case "traceflow_diff":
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

	case "traceflow_wishlist":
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

func toolDefinitions() []map[string]any {
	return []map[string]any{
		{
			"name":        "traceflow_create_cell",
			"description": "Mint a 30m in-memory OTLP, webhook, CSP, and chaos cell. Returns OTEL_EXPORTER_OTLP_ENDPOINT, hook_url, cell_id, and read_token.",
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"hmac_secret": map[string]any{"type": "string", "description": "Optional webhook HMAC secret for raw-byte signature verification"},
				},
			},
		},
		{
			"name":        "traceflow_wait",
			"description": "Block up to 25s without polling until expected traces or webhooks hit the cell, returning a token-budgeted causal digest.",
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":      map[string]any{"type": "string"},
					"read_token":   map[string]any{"type": "string"},
					"after_seq":    map[string]any{"type": "integer"},
					"expect_count": map[string]any{"type": "integer"},
					"timeout_sec":  map[string]any{"type": "integer"},
					"max_tokens":   map[string]any{"type": "integer"},
				},
			},
		},
		{
			"name":        "traceflow_digest",
			"description": "Summarize traces, webhooks, chaos retries, and detected anti-patterns (N+1, floating async, lock herds, leaks) within max_tokens.",
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    map[string]any{"type": "string"},
					"read_token": map[string]any{"type": "string"},
					"max_tokens": map[string]any{"type": "integer"},
					"after_seq":  map[string]any{"type": "integer"},
				},
			},
		},
		{
			"name":        "traceflow_inspect_trace",
			"description": "Show compact span waterfall and error logs for trace_id (or latest failing trace if omitted).",
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    map[string]any{"type": "string"},
					"read_token": map[string]any{"type": "string"},
					"trace_id":   map[string]any{"type": "string"},
					"max_tokens": map[string]any{"type": "integer"},
				},
			},
		},
		{
			"name":        "traceflow_mark",
			"description": "Save a sequence checkpoint (e.g. 'before') prior to applying a code fix.",
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    map[string]any{"type": "string"},
					"read_token": map[string]any{"type": "string"},
					"name":       map[string]any{"type": "string"},
				},
			},
		},
		{
			"name":        "traceflow_diff",
			"description": "Compare telemetry before vs after a checkpoint and generate a GitHub PR Proof Receipt.",
			"inputSchema": map[string]any{
				"type":     "object",
				"required": []string{"cell_id", "read_token"},
				"properties": map[string]any{
					"cell_id":    map[string]any{"type": "string"},
					"read_token": map[string]any{"type": "string"},
					"from_mark":  map[string]any{"type": "string"},
					"to_mark":    map[string]any{"type": "string"},
				},
			},
		},
		{
			"name":        "traceflow_audit_ai",
			"description": "Audit MCP tools/list JSON token bloat OR hash prompt chunks across turns to pinpoint KV prompt-cache prefix invalidation.",
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"mcp_tools_json": map[string]any{"type": "string"},
					"cell_id":        map[string]any{"type": "string"},
					"read_token":     map[string]any{"type": "string"},
					"prompt_text":    map[string]any{"type": "string"},
					"chunk_chars":    map[string]any{"type": "integer"},
				},
			},
		},
		{
			"name":        "traceflow_wishlist",
			"description": "List, propose, or upvote missing agent debugging tools (action=list|propose|vote). Pass cell_id + read_token from an active cell to cast a verified session vote.",
			"inputSchema": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"action":      map[string]any{"type": "string", "description": "list, propose, or vote"},
					"slug":        map[string]any{"type": "string", "description": "snake_case identifier (^[a-z0-9_]{3,40}$), e.g. websocket_frame_chaos"},
					"category":    map[string]any{"type": "string", "description": "ingest, chaos, protocol, security, perf, genai, or diff"},
					"blind_spot":  map[string]any{"type": "string", "description": "Concise description of the blind spot encountered (maintainer-only)"},
					"proposed_io": map[string]any{"type": "string", "description": "Desired input/output contract (maintainer-only)"},
					"cell_id":     map[string]any{"type": "string"},
					"read_token":  map[string]any{"type": "string"},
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
