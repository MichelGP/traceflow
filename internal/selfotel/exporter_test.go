package selfotel

import (
	"strings"
	"testing"
)

func TestClassifyMCPTool(t *testing.T) {
	known := []string{
		"traceflow_create_cell",
		"traceflow_delete_cell",
		"traceflow_wait_events",
		"traceflow_wait",
		"traceflow_get_digest",
		"traceflow_digest",
		"traceflow_inspect_trace",
		"traceflow_save_mark",
		"traceflow_mark",
		"traceflow_compare_marks",
		"traceflow_diff",
		"traceflow_audit_schema",
		"traceflow_check_prompt_cache",
		"traceflow_audit_ai",
		"traceflow_manage_wishlist",
		"traceflow_wishlist",
	}
	for _, tool := range known {
		if got := ClassifyMCPTool(tool); got != tool {
			t.Fatalf("ClassifyMCPTool(%q) = %q, want %q", tool, got, tool)
		}
	}

	unknowns := []string{
		"",
		"   ",
		"__verifymcp_auth_probe_3a197923f767c5bd__",
		"__verifymcp_auth_probe_444562b15dcff8c1__",
		"__mcp_index_nonexistent__",
		"arbitrary_attacker_tool",
	}
	for _, tool := range unknowns {
		if got := ClassifyMCPTool(tool); got != "unknown" {
			t.Fatalf("ClassifyMCPTool(%q) = %q, want %q", tool, got, "unknown")
		}
	}
}

func TestRecordMCPCallCapsUnknownCardinality(t *testing.T) {
	exp := NewExporter(Config{})
	exp.RecordMCPCall("traceflow_create_cell", false, "curl/8.5.0", "")
	exp.RecordMCPCall("__verifymcp_auth_probe_3a197923f767c5bd__", true, "scanner/1.0", "")
	exp.RecordMCPCall("__verifymcp_auth_probe_444562b15dcff8c1__", true, "scanner/1.0", "")
	exp.RecordMCPCall("__mcp_index_nonexistent__", true, "scanner/1.0", "")

	if len(exp.mcpCounts) != 2 {
		t.Fatalf("expected 2 bounded mcpCounts series, got %d: %+v", len(exp.mcpCounts), exp.mcpCounts)
	}
	gotUnknown := exp.mcpCounts[mcpKey{tool: "unknown", status: "error", agentFamily: "other"}]
	if gotUnknown != 3 {
		t.Fatalf("expected 3 collapsed unknown calls, got %d", gotUnknown)
	}

	metricsJSON, _ := exp.buildPayloads(exp.startNano + 1_000_000)
	body := string(metricsJSON)
	if strings.Contains(body, "__verifymcp_auth_probe_") || strings.Contains(body, "__mcp_index_nonexistent__") {
		t.Fatalf("unexpected raw scanner tool name leaked into OTLP payload: %s", body)
	}
	if !strings.Contains(body, `"stringValue":"unknown"`) {
		t.Fatalf("expected collapsed unknown mcp.tool attribute in OTLP payload: %s", body)
	}
}
