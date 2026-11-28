package digest

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"

	"traceflow.nl/internal/cell"
	"traceflow.nl/internal/chaos"
	"traceflow.nl/internal/model"
	"traceflow.nl/internal/scrubber"
)

// Options controls filtering and strict token budgeting for causal digests.
type Options struct {
	MaxTokens int
	AfterSeq  uint64
	UpToSeq   uint64
}

type Finding struct {
	Severity int // 1=CRITICAL, 2=HIGH, 3=MEDIUM
	Tag      string
	Summary  string
}

type traceStats struct {
	traceID      string
	rootName     string
	rootService  string
	durationMs   float64
	spanCount    int
	hasError     bool
	errorSummary string
	startNano    int64
}

// Build renders a token-budgeted causal summary and prioritized anomaly list for a cell snapshot.
func Build(snap cell.Snapshot, opts Options) string {
	text, _ := BuildWithFindings(snap, opts)
	return text
}

// BuildWithFindings renders the causal digest and also returns detected anomaly tags for self-telemetry.
func BuildWithFindings(snap cell.Snapshot, opts Options) (string, []string) {
	maxTokens := opts.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 350
	}
	if maxTokens < 80 {
		maxTokens = 80
	}
	if maxTokens > 4000 {
		maxTokens = 4000
	}
	maxChars := maxTokens * 4

	spans := filterSpans(snap.Spans, opts.AfterSeq, opts.UpToSeq)
	hooks := filterHooks(snap.Hooks, opts.AfterSeq, opts.UpToSeq)
	chaosHits := filterChaos(snap.Chaos, opts.AfterSeq, opts.UpToSeq)

	traces, byTrace := groupTraces(spans)
	coldMs, warmP50, warmP95, warmP99, errTraces := computeTracePercentiles(traces)

	var findings []Finding
	findings = append(findings, detectSecretLeaks(spans, hooks)...)
	findings = append(findings, detectFloatingAsync(byTrace)...)
	findings = append(findings, detectNPlusOne(byTrace)...)
	findings = append(findings, detectLockHerd(spans)...)
	findings = append(findings, detectSequentialWaterfall(byTrace)...)
	findings = append(findings, detectConnectionPoolLeak(snap)...)
	findings = append(findings, detectSQLAndOrphans(spans, byTrace)...)
	findings = append(findings, detectMetricCardinality(snap.Metrics)...)
	findings = append(findings, detectGenAIAndPromptCache(byTrace, snap.PromptRuns)...)
	findings = append(findings, detectWebhookAndCSP(hooks, snap.SchemaHistory, snap.IdempotencyCounts, snap.CSPViolations)...)
	findings = append(findings, detectRedirectAuthLeak(chaosHits)...)

	sort.SliceStable(findings, func(i, j int) bool {
		return findings[i].Severity < findings[j].Severity
	})

	tags := make([]string, 0, len(findings))
	for _, f := range findings {
		tags = append(tags, f.Tag)
	}

	var lines []string
	errRate := 0.0
	if len(traces) > 0 {
		errRate = float64(errTraces) * 100.0 / float64(len(traces))
	}
	header := fmt.Sprintf("CELL %s | seq=%d | traces=%d spans=%d hooks=%d | err=%.1f%% | warm_p50=%.1fms p95=%.1fms p99=%.1fms",
		snap.ID, snap.Seq, len(traces), len(spans), len(hooks), errRate, warmP50, warmP95, warmP99)
	if coldMs > 0 {
		header += fmt.Sprintf(" (cold_start=%.1fms isolated)", coldMs)
	}
	lines = append(lines, header)

	if len(spans) == 0 && len(hooks) == 0 && len(chaosHits) == 0 && len(snap.CSPViolations) == 0 && len(snap.PromptRuns) == 0 {
		lines = append(lines, "STATUS: EMPTY (0 events ingested yet; verify OTEL_EXPORTER_OTLP_ENDPOINT or Shutdown() flush)")
		lines = append(lines, "HINT: Missing a detector or protocol? Propose or upvote it via MCP traceflow_wishlist or POST /v1/wishlist")
		return truncateToBudget(lines, maxChars), nil
	}

	if len(findings) == 0 {
		lines = append(lines, "ANOMALIES: NONE (0 anti-patterns or contract errors detected)")
	} else {
		for _, f := range findings {
			lines = append(lines, fmt.Sprintf("[%s] %s", f.Tag, f.Summary))
		}
	}

	if hot := slowestSpanSummary(spans); hot != "" {
		lines = append(lines, "CRITICAL_PATH: "+hot)
	}

	for _, cl := range chaos.GradeBackoff(chaosHits) {
		lines = append(lines, "CHAOS: "+cl)
	}

	if len(hooks) > 0 {
		last := hooks[len(hooks)-1]
		lines = append(lines, fmt.Sprintf("LAST_HOOK: %s %s (%dB, hmac=%s) shape=%q",
			last.Method, last.Path, last.RawSize, emptyDash(last.HMACStatus), truncateStr(last.Preview, 120)))
	}

	if len(snap.Marks) > 0 {
		mks := make([]model.Mark, 0, len(snap.Marks))
		for _, m := range snap.Marks {
			mks = append(mks, m)
		}
		sort.Slice(mks, func(i, j int) bool { return mks[i].Seq < mks[j].Seq })
		var parts []string
		for _, m := range mks {
			parts = append(parts, fmt.Sprintf("%s@seq=%d", m.Name, m.Seq))
		}
		lines = append(lines, "MARKS: "+strings.Join(parts, ", "))
	}

	return truncateToBudget(lines, maxChars), tags
}

// InspectTrace renders a compact span waterfall and attached error logs for one trace_id (or latest failing trace).
func InspectTrace(snap cell.Snapshot, traceID string, maxTokens int) string {
	if maxTokens <= 0 {
		maxTokens = 400
	}
	maxChars := maxTokens * 4

	traces, byTrace := groupTraces(snap.Spans)
	if traceID == "" {
		for i := len(traces) - 1; i >= 0; i-- {
			if traces[i].hasError {
				traceID = traces[i].traceID
				break
			}
		}
		if traceID == "" && len(traces) > 0 {
			traceID = traces[len(traces)-1].traceID
		}
	}
	list := byTrace[traceID]
	if len(list) == 0 {
		return fmt.Sprintf("TRACE %q not found in cell %s\n", traceID, snap.ID)
	}

	sort.Slice(list, func(i, j int) bool {
		return list[i].StartNano < list[j].StartNano
	})
	baseStart := list[0].StartNano
	var lines []string
	lines = append(lines, fmt.Sprintf("TRACE %s | spans=%d", traceID, len(list)))
	for _, sp := range list {
		offsetMs := float64(sp.StartNano-baseStart) / 1e6
		status := "OK"
		if sp.StatusCode == 2 {
			status = "ERR"
		}
		loc := sp.Attrs["code.filepath"]
		if ln := sp.Attrs["code.lineno"]; loc != "" && ln != "" {
			loc = loc + ":" + ln
		}
		extra := ""
		if loc != "" {
			extra += " @" + loc
		}
		if stmt := sp.Attrs["db.statement"]; stmt != "" {
			extra += " sql=" + truncateStr(stmt, 72)
		}
		lines = append(lines, fmt.Sprintf("  +%.1fms [%.1fms] %s/%s (%s)%s",
			offsetMs, sp.DurationMs, sp.Service, sp.Name, status, extra))
		for _, lg := range sp.ErrorLogs {
			lines = append(lines, "    log: "+truncateStr(lg, 120))
		}
	}
	return truncateToBudget(lines, maxChars)
}

// BuildDiff compares telemetry before vs after a named checkpoint and emits a deterministic PR Proof Receipt.
func BuildDiff(snap cell.Snapshot, fromMark, toMark string) string {
	text, _ := BuildDiffWithVerdict(snap, fromMark, toMark)
	return text
}

// BuildDiffWithVerdict returns both the formatted diff receipt and the raw verdict label for self-telemetry.
func BuildDiffWithVerdict(snap cell.Snapshot, fromMark, toMark string) (string, string) {
	mkFrom, okFrom := snap.Marks[fromMark]
	if !okFrom {
		if fromMark == "" && len(snap.Marks) > 0 {
			// Pick earliest mark automatically.
			for _, m := range snap.Marks {
				if !okFrom || m.Seq < mkFrom.Seq {
					mkFrom = m
					okFrom = true
				}
			}
		}
		if !okFrom {
			return fmt.Sprintf("DIFF_ERROR: mark %q not found in cell %s (call POST /v1/cells/%s/marks first)\n", fromMark, snap.ID, snap.ID), ""
		}
	}

	var baseSpans, candSpans []model.SpanRecord
	var labelA, labelB string
	if toMark != "" {
		mkTo, okTo := snap.Marks[toMark]
		if !okTo {
			return fmt.Sprintf("DIFF_ERROR: mark %q not found in cell %s\n", toMark, snap.ID), ""
		}
		baseSpans = filterSpans(snap.Spans, 0, mkFrom.Seq)
		candSpans = filterSpans(snap.Spans, mkFrom.Seq, mkTo.Seq)
		labelA = "0.." + mkFrom.Name
		labelB = mkFrom.Name + ".." + mkTo.Name
	} else {
		baseSpans = filterSpans(snap.Spans, 0, mkFrom.Seq)
		candSpans = filterSpans(snap.Spans, mkFrom.Seq, snap.Seq)
		labelA = "before(" + mkFrom.Name + ")"
		labelB = "after(" + mkFrom.Name + ")"
	}

	trA, _ := groupTraces(baseSpans)
	trB, _ := groupTraces(candSpans)
	if len(trA) == 0 || len(trB) == 0 {
		return fmt.Sprintf("DIFF_INCOMPLETE: %s has %d traces, %s has %d traces (need >=1 trace in both windows)\n",
			labelA, len(trA), labelB, len(trB)), ""
	}

	_, p50A, _, p99A, errA := computeTracePercentiles(trA)
	_, p50B, _, p99B, errB := computeTracePercentiles(trB)
	errRateA := float64(errA) * 100.0 / float64(len(trA))
	errRateB := float64(errB) * 100.0 / float64(len(trB))
	spansPerReqA := float64(len(baseSpans)) / float64(len(trA))
	spansPerReqB := float64(len(candSpans)) / float64(len(trB))

	verdict := "UNCHANGED"
	if errRateB > errRateA+0.5 || (p99A > 0 && p99B > p99A*1.20 && p99B-p99A > 5) || spansPerReqB > spansPerReqA*1.25 {
		verdict = "REGRESSED"
	} else if errRateB < errRateA-0.5 || (p99A > 0 && p99B < p99A*0.85) || spansPerReqB < spansPerReqA*0.80 {
		verdict = "IMPROVED"
	}

	p99Pct := pctDelta(p99A, p99B)
	sampleNote := ""
	if len(trA) < 5 || len(trB) < 5 {
		sampleNote = " (low sample count <5; run more requests for tight p99 confidence)"
	}

	var b strings.Builder
	fmt.Fprintf(&b, "VERDICT=%s%s\n", verdict, sampleNote)
	fmt.Fprintf(&b, "  window:     %s (n=%d) -> %s (n=%d)\n", labelA, len(trA), labelB, len(trB))
	fmt.Fprintf(&b, "  warm_p50:   %.1fms -> %.1fms (%s)\n", p50A, p50B, pctDelta(p50A, p50B))
	fmt.Fprintf(&b, "  warm_p99:   %.1fms -> %.1fms (%s)\n", p99A, p99B, p99Pct)
	fmt.Fprintf(&b, "  spans/req:  %.1f -> %.1f\n", spansPerReqA, spansPerReqB)
	fmt.Fprintf(&b, "  error_rate: %.1f%% -> %.1f%%\n", errRateA, errRateB)
	b.WriteString("\n--- traceflow.nl/proof (ephemeral causal diff) ---\n")
	fmt.Fprintf(&b, "Verdict: %s | warm p99: %.1fms -> %.1fms (%s) | spans/req: %.1f -> %.1f | errors: %.1f%% -> %.1f%%\n",
		verdict, p99A, p99B, p99Pct, spansPerReqA, spansPerReqB, errRateA, errRateB)
	b.WriteString("Verify with any coding agent: https://traceflow.nl/llms.txt\n")
	return b.String(), verdict
}

// AnalyzeMCPToolsSchema audits an MCP tools/list JSON payload for context-window token bloat.
func AnalyzeMCPToolsSchema(raw []byte) (string, error) {
	var wrapper struct {
		Tools []map[string]any `json:"tools"`
	}
	var tools []map[string]any
	if err := json.Unmarshal(raw, &wrapper); err == nil && len(wrapper.Tools) > 0 {
		tools = wrapper.Tools
	} else if err2 := json.Unmarshal(raw, &tools); err2 != nil {
		return "", fmt.Errorf("expected {\"tools\":[...]} or [...] JSON array")
	}

	type toolCost struct {
		name   string
		tokens int
		warn   string
	}
	var list []toolCost
	totalTokens := 0
	for _, t := range tools {
		name, _ := t["name"].(string)
		if name == "" {
			name = "unnamed_tool"
		}
		desc, _ := t["description"].(string)
		encoded, _ := json.Marshal(t)
		toks := (len(encoded) + 3) / 4
		totalTokens += toks
		var warns []string
		if toks > 380 {
			warns = append(warns, "bloated_schema>380_tok")
		}
		if strings.TrimSpace(desc) == "" {
			warns = append(warns, "missing_description")
		}
		s := string(encoded)
		if strings.Count(s, `"anyOf"`)+strings.Count(s, `"oneOf"`) >= 3 {
			warns = append(warns, "heavy_union_nesting")
		}
		list = append(list, toolCost{name: name, tokens: toks, warn: strings.Join(warns, ",")})
	}
	sort.Slice(list, func(i, j int) bool { return list[i].tokens > list[j].tokens })

	var lines []string
	lines = append(lines, fmt.Sprintf("MCP_SCHEMA_AUDIT | tools=%d | est_context_cost=~%d tokens/turn", len(list), totalTokens))
	if totalTokens > 4000 {
		lines = append(lines, "WARNING: tool definitions exceed 4,000 tokens on every turn; split rarely used tools or trim JSON descriptions")
	}
	limit := len(list)
	if limit > 12 {
		limit = 12
	}
	for i := 0; i < limit; i++ {
		tc := list[i]
		w := ""
		if tc.warn != "" {
			w = " [" + tc.warn + "]"
		}
		lines = append(lines, fmt.Sprintf("  - %s: ~%d tok%s", tc.name, tc.tokens, w))
	}
	return strings.Join(lines, "\n") + "\n", nil
}

// --- Anomaly Detectors ---

func detectSecretLeaks(spans []model.SpanRecord, hooks []model.HookEvent) []Finding {
	seen := make(map[string]int)
	for _, sp := range spans {
		for _, lk := range sp.SecretLeaks {
			seen[lk]++
		}
	}
	for _, hk := range hooks {
		for _, lk := range hk.SecretLeaks {
			seen[lk]++
		}
	}
	if len(seen) == 0 {
		return nil
	}
	keys := make([]string, 0, len(seen))
	for k := range seen {
		keys = append(keys, fmt.Sprintf("%s(x%d)", k, seen[k]))
	}
	sort.Strings(keys)
	return []Finding{{
		Severity: 1,
		Tag:      "SECRET_LEAK_SCRUBBED",
		Summary:  "Credentials detected on wire and scrubbed in RAM: " + strings.Join(keys, ", "),
	}}
}

func detectFloatingAsync(byTrace map[string][]model.SpanRecord) []Finding {
	count := 0
	var example string
	for tid, list := range byTrace {
		var root *model.SpanRecord
		for i := range list {
			if list[i].ParentSpanID == "" {
				if root == nil || list[i].StartNano < root.StartNano {
					root = &list[i]
				}
			}
		}
		if root == nil || root.EndNano <= 0 {
			continue
		}
		// Flag child spans finishing > 2ms after root response completed.
		for _, sp := range list {
			if sp.SpanID != root.SpanID && sp.EndNano > root.EndNano+2_000_000 {
				overhangMs := float64(sp.EndNano-root.EndNano) / 1e6
				count++
				if example == "" {
					example = fmt.Sprintf("%s/%s finished +%.1fms AFTER root %s returned (trace=%s)",
						sp.Service, sp.Name, overhangMs, root.Name, shortID(tid))
				}
			}
		}
	}
	if count == 0 {
		return nil
	}
	return []Finding{{
		Severity: 1,
		Tag:      "FLOATING_ASYNC_AFTER_RESPONSE",
		Summary:  fmt.Sprintf("%d child span(s) outlived root HTTP response (risks freeze/drop on serverless): %s", count, example),
	}}
}

func detectNPlusOne(byTrace map[string][]model.SpanRecord) []Finding {
	var bestCount int
	var bestMsg string
	for tid, list := range byTrace {
		type key struct {
			parent string
			sig    string
		}
		counts := make(map[key]int)
		durSum := make(map[key]float64)
		for _, sp := range list {
			if sp.ParentSpanID == "" {
				continue
			}
			sig := scrubber.NormalizeSignature(sp.Name, sp.Attrs["db.statement"], sp.Attrs["http.url"])
			k := key{parent: sp.ParentSpanID, sig: sig}
			counts[k]++
			durSum[k] += sp.DurationMs
		}
		for k, n := range counts {
			if n >= 5 && n > bestCount {
				bestCount = n
				bestMsg = fmt.Sprintf("x%d repeated %q under same parent (sum=%.1fms, trace=%s)",
					n, truncateStr(k.sig, 68), durSum[k], shortID(tid))
			}
		}
	}
	if bestCount == 0 {
		return nil
	}
	return []Finding{{
		Severity: 1,
		Tag:      "N+1_STORM",
		Summary:  bestMsg,
	}}
}

func detectLockHerd(spans []model.SpanRecord) []Finding {
	// Look for >=4 spans from distinct traces stalling >50ms and completing within the same 5ms bucket.
	buckets := make(map[int64]map[string]float64)
	var sampleName string
	for _, sp := range spans {
		if sp.DurationMs < 50 || sp.EndNano <= 0 {
			continue
		}
		bucket := sp.EndNano / 5_000_000 // 5ms buckets
		if buckets[bucket] == nil {
			buckets[bucket] = make(map[string]float64)
		}
		buckets[bucket][sp.TraceID] = sp.DurationMs
		if sampleName == "" {
			sampleName = sp.Name
		}
	}
	maxHerd := 0
	for _, traces := range buckets {
		if len(traces) >= 4 && len(traces) > maxHerd {
			maxHerd = len(traces)
		}
	}
	if maxHerd < 4 {
		return nil
	}
	return []Finding{{
		Severity: 2,
		Tag:      "LOCK_CONTENTION_HERD",
		Summary:  fmt.Sprintf("%d concurrent traces stalled >50ms and released within the exact same 5ms window (check mutex/DB row lock around %q)", maxHerd, sampleName),
	}}
}

func detectSequentialWaterfall(byTrace map[string][]model.SpanRecord) []Finding {
	for tid, list := range byTrace {
		byParent := make(map[string][]model.SpanRecord)
		var rootDur float64
		for _, sp := range list {
			if sp.ParentSpanID == "" && sp.DurationMs > rootDur {
				rootDur = sp.DurationMs
			}
			if sp.ParentSpanID != "" {
				byParent[sp.ParentSpanID] = append(byParent[sp.ParentSpanID], sp)
			}
		}
		for _, kids := range byParent {
			if len(kids) < 2 || len(kids) >= 5 { // >=5 identical is handled by N+1
				continue
			}
			sort.Slice(kids, func(i, j int) bool { return kids[i].StartNano < kids[j].StartNano })
			sequential := true
			var sumMs float64
			var names []string
			for i, k := range kids {
				sumMs += k.DurationMs
				names = append(names, k.Name)
				if i > 0 && k.StartNano < kids[i-1].EndNano {
					sequential = false
					break
				}
			}
			if sequential && sumMs >= 20 && (rootDur == 0 || sumMs >= rootDur*0.4) {
				return []Finding{{
					Severity: 2,
					Tag:      "SEQUENTIAL_WATERFALL",
					Summary:  fmt.Sprintf("%d sibling spans (%s) ran strictly back-to-back (%.1fms total, trace=%s); parallelize if independent", len(kids), strings.Join(names, " -> "), sumMs, shortID(tid)),
				}}
			}
		}
	}
	return nil
}

func detectConnectionPoolLeak(snap cell.Snapshot) []Finding {
	if snap.TotalIngestRequests < 6 || snap.UniqueConnections < 5 {
		return nil
	}
	ratio := float64(snap.UniqueConnections) / float64(snap.TotalIngestRequests)
	if ratio < 0.75 {
		return nil
	}
	return []Finding{{
		Severity: 2,
		Tag:      "CONNECTION_POOL_LEAK",
		Summary:  fmt.Sprintf("%d distinct TCP/TLS connections opened across %d requests (h2=%d, h1=%d); reuse a shared keep-alive HTTP client", snap.UniqueConnections, snap.TotalIngestRequests, snap.HTTP2Requests, snap.HTTP1Requests),
	}}
}

func detectSQLAndOrphans(spans []model.SpanRecord, byTrace map[string][]model.SpanRecord) []Finding {
	var out []Finding
	sqlCount := 0
	var sqlSample string
	errCount := 0
	var errSample string

	for _, sp := range spans {
		if sp.SQLLiteral {
			sqlCount++
			if sqlSample == "" {
				sqlSample = sp.Name
			}
		}
		if sp.StatusCode == 2 {
			errCount++
			if errSample == "" {
				msg := sp.StatusMsg
				if msg == "" && len(sp.ErrorLogs) > 0 {
					msg = sp.ErrorLogs[0]
				}
				errSample = fmt.Sprintf("%s/%s (%s, trace=%s)", sp.Service, sp.Name, truncateStr(msg, 60), shortID(sp.TraceID))
			}
		}
	}
	if sqlCount > 0 {
		out = append(out, Finding{
			Severity: 1,
			Tag:      "SQL_LITERAL_INTERPOLATION",
			Summary:  fmt.Sprintf("%d span(s) carry unparameterized SQL literals in db.statement (e.g. %s); use $1/? placeholders", sqlCount, sqlSample),
		})
	}
	if errCount > 0 {
		out = append(out, Finding{
			Severity: 1,
			Tag:      "SPAN_ERRORS",
			Summary:  fmt.Sprintf("%d error span(s), sample: %s", errCount, errSample),
		})
	}

	// Broken traceparent: parentSpanID set, yet no span with that SpanID exists in the trace.
	missingParents := 0
	for _, list := range byTrace {
		known := make(map[string]struct{}, len(list))
		for _, sp := range list {
			known[sp.SpanID] = struct{}{}
		}
		for _, sp := range list {
			if sp.ParentSpanID != "" {
				if _, ok := known[sp.ParentSpanID]; !ok {
					missingParents++
				}
			}
		}
	}
	if missingParents > 0 {
		out = append(out, Finding{
			Severity: 3,
			Tag:      "BROKEN_TRACE_CONTEXT",
			Summary:  fmt.Sprintf("%d span(s) reference a missing parent_span_id (check W3C traceparent propagation or partial exporter flush)", missingParents),
		})
	}
	return out
}

func detectMetricCardinality(metrics []cell.MetricSummary) []Finding {
	var out []Finding
	for _, m := range metrics {
		if m.DistinctCombo >= 25 {
			out = append(out, Finding{
				Severity: 2,
				Tag:      "METRIC_CARDINALITY_EXPLOSION",
				Summary:  fmt.Sprintf("metric %q spawned %d distinct label sets (sample: %s); strip unbounded IDs from labels", m.Name, m.DistinctCombo, m.SampleAttrs),
			})
		}
	}
	return out
}

func detectGenAIAndPromptCache(byTrace map[string][]model.SpanRecord, runs []model.PromptPrefixRun) []Finding {
	var out []Finding
	for tid, list := range byTrace {
		toolCalls := make(map[string]int)
		for _, sp := range list {
			tool := sp.Attrs["gen_ai.tool.name"]
			if tool == "" && strings.HasPrefix(sp.Name, "tool.") {
				tool = sp.Name
			}
			if tool != "" {
				key := tool + "|" + sp.Attrs["gen_ai.tool.call.arguments"]
				toolCalls[key]++
				if toolCalls[key] == 3 {
					out = append(out, Finding{
						Severity: 1,
						Tag:      "GENAI_RUNAWAY_TOOL_LOOP",
						Summary:  fmt.Sprintf("tool %q invoked >=3 times with identical arguments in trace=%s", tool, shortID(tid)),
					})
				}
			}
		}
	}

	if len(runs) >= 2 {
		prev := runs[len(runs)-2]
		curr := runs[len(runs)-1]
		minLen := len(prev.ChunkHashes)
		if len(curr.ChunkHashes) < minLen {
			minLen = len(curr.ChunkHashes)
		}
		diverged := -1
		for i := 0; i < minLen; i++ {
			if prev.ChunkHashes[i] != curr.ChunkHashes[i] {
				diverged = i
				break
			}
		}
		// Flag when prefix diverges in the first 75% of the prompt (breaking KV prefix cache).
		if diverged >= 0 && minLen > 1 && diverged < (minLen*3)/4 {
			charStart := diverged * curr.ChunkChars
			charEnd := charStart + curr.ChunkChars
			out = append(out, Finding{
				Severity: 2,
				Tag:      "PROMPT_CACHE_INVALIDATED",
				Summary:  fmt.Sprintf("prompt run #%d diverged from #%d at chunk %d (chars %d..%d of %d), invalidating downstream KV prefix cache", curr.RunIndex, prev.RunIndex, diverged, charStart, charEnd, curr.TotalChars),
			})
		}
	}
	return out
}

func detectWebhookAndCSP(
	hooks []model.HookEvent,
	schemaHistory map[string]map[string]int,
	idem map[string]int,
	csp []model.CSPViolation,
) []Finding {
	var out []Finding
	warnSet := make(map[string]int)
	for _, h := range hooks {
		for _, w := range h.Warnings {
			warnSet[w]++
		}
	}
	if len(warnSet) > 0 {
		keys := make([]string, 0, len(warnSet))
		for k, c := range warnSet {
			keys = append(keys, fmt.Sprintf("%s(x%d)", k, c))
		}
		sort.Strings(keys)
		out = append(out, Finding{
			Severity: 2,
			Tag:      "WEBHOOK_HYGIENE",
			Summary:  strings.Join(keys, ", "),
		})
	}

	var drifted []string
	for field, types := range schemaHistory {
		if len(types) > 1 {
			var parts []string
			for t, c := range types {
				parts = append(parts, fmt.Sprintf("%s:%d", t, c))
			}
			sort.Strings(parts)
			drifted = append(drifted, fmt.Sprintf("%s[%s]", field, strings.Join(parts, "|")))
		}
	}
	if len(drifted) > 0 {
		sort.Strings(drifted)
		out = append(out, Finding{
			Severity: 2,
			Tag:      "JSON_SCHEMA_DRIFT",
			Summary:  "Inconsistent field types across webhook hits: " + strings.Join(drifted, ", "),
		})
	}

	for k, c := range idem {
		if c > 1 {
			out = append(out, Finding{
				Severity: 2,
				Tag:      "DUPLICATE_IDEMPOTENCY_KEY",
				Summary:  fmt.Sprintf("Idempotency-Key %q reused %d times", truncateStr(k, 32), c),
			})
			break
		}
	}

	if len(csp) > 0 {
		sort.Slice(csp, func(i, j int) bool { return csp[i].Count > csp[j].Count })
		top := csp[0]
		out = append(out, Finding{
			Severity: 2,
			Tag:      "CSP_VIOLATIONS",
			Summary:  fmt.Sprintf("%d CSP group(s), top: directive=%q blocked=%q (x%d)", len(csp), top.EffectiveDirective, top.BlockedURI, top.Count),
		})
	}
	return out
}

func detectRedirectAuthLeak(chaosHits []model.ChaosAttempt) []Finding {
	for _, c := range chaosHits {
		if strings.HasSuffix(c.Key, ":hop2") && c.AuthHeaderPresent {
			return []Finding{{
				Severity: 1,
				Tag:      "AUTH_FORWARDED_ON_REDIRECT",
				Summary:  fmt.Sprintf("HTTP client forwarded credentials onto redirect hop (%s)", c.Key),
			}}
		}
	}
	return nil
}

// --- Helpers ---

func filterSpans(in []model.SpanRecord, after, upTo uint64) []model.SpanRecord {
	if after == 0 && upTo == 0 {
		return in
	}
	var out []model.SpanRecord
	for _, s := range in {
		if s.Seq <= after {
			continue
		}
		if upTo > 0 && s.Seq > upTo {
			continue
		}
		out = append(out, s)
	}
	return out
}

func filterHooks(in []model.HookEvent, after, upTo uint64) []model.HookEvent {
	if after == 0 && upTo == 0 {
		return in
	}
	var out []model.HookEvent
	for _, h := range in {
		if h.Seq <= after {
			continue
		}
		if upTo > 0 && h.Seq > upTo {
			continue
		}
		out = append(out, h)
	}
	return out
}

func filterChaos(in []model.ChaosAttempt, after, upTo uint64) []model.ChaosAttempt {
	if after == 0 && upTo == 0 {
		return in
	}
	var out []model.ChaosAttempt
	for _, c := range in {
		if c.Seq <= after {
			continue
		}
		if upTo > 0 && c.Seq > upTo {
			continue
		}
		out = append(out, c)
	}
	return out
}

func groupTraces(spans []model.SpanRecord) ([]traceStats, map[string][]model.SpanRecord) {
	byTrace := make(map[string][]model.SpanRecord)
	var order []string
	for _, sp := range spans {
		tid := sp.TraceID
		if tid == "" {
			tid = fmt.Sprintf("anon_%d", sp.Seq)
		}
		if _, exists := byTrace[tid]; !exists {
			order = append(order, tid)
		}
		byTrace[tid] = append(byTrace[tid], sp)
	}

	traces := make([]traceStats, 0, len(order))
	for _, tid := range order {
		list := byTrace[tid]
		var minStart, maxEnd int64
		var rootName, rootSvc, errMsg string
		hasErr := false
		for i, sp := range list {
			if i == 0 || (sp.StartNano > 0 && sp.StartNano < minStart) {
				minStart = sp.StartNano
			}
			if sp.EndNano > maxEnd {
				maxEnd = sp.EndNano
			}
			if sp.ParentSpanID == "" && rootName == "" {
				rootName = sp.Name
				rootSvc = sp.Service
			}
			if sp.StatusCode == 2 {
				hasErr = true
				if errMsg == "" {
					errMsg = sp.StatusMsg
				}
			}
		}
		dur := 0.0
		if maxEnd > minStart && minStart > 0 {
			dur = float64(maxEnd-minStart) / 1e6
		} else if len(list) > 0 {
			dur = list[0].DurationMs
		}
		traces = append(traces, traceStats{
			traceID:      tid,
			rootName:     rootName,
			rootService:  rootSvc,
			durationMs:   dur,
			spanCount:    len(list),
			hasError:     hasErr,
			errorSummary: errMsg,
			startNano:    minStart,
		})
	}
	sort.Slice(traces, func(i, j int) bool { return traces[i].startNano < traces[j].startNano })
	return traces, byTrace
}

func computeTracePercentiles(traces []traceStats) (coldMs, p50, p95, p99 float64, errCount int) {
	if len(traces) == 0 {
		return 0, 0, 0, 0, 0
	}
	for _, t := range traces {
		if t.hasError {
			errCount++
		}
	}
	durs := make([]float64, len(traces))
	for i, t := range traces {
		durs[i] = t.durationMs
	}
	if len(durs) >= 5 {
		warm := make([]float64, len(durs)-1)
		copy(warm, durs[1:])
		sort.Float64s(warm)
		med := percentileSorted(warm, 0.50)
		if durs[0] > med*2.0 && durs[0]-med > 20 {
			coldMs = durs[0]
			return coldMs, med, percentileSorted(warm, 0.95), percentileSorted(warm, 0.99), errCount
		}
	}
	sorted := make([]float64, len(durs))
	copy(sorted, durs)
	sort.Float64s(sorted)
	return 0, percentileSorted(sorted, 0.50), percentileSorted(sorted, 0.95), percentileSorted(sorted, 0.99), errCount
}

func percentileSorted(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	idx := int(math.Ceil(q*float64(len(sorted)))) - 1
	if idx < 0 {
		idx = 0
	}
	if idx >= len(sorted) {
		idx = len(sorted) - 1
	}
	return sorted[idx]
}

func slowestSpanSummary(spans []model.SpanRecord) string {
	if len(spans) == 0 {
		return ""
	}
	best := spans[0]
	for _, sp := range spans[1:] {
		if sp.DurationMs > best.DurationMs {
			best = sp
		}
	}
	loc := best.Attrs["code.filepath"]
	if ln := best.Attrs["code.lineno"]; loc != "" && ln != "" {
		loc += ":" + ln
	}
	if loc != "" {
		return fmt.Sprintf("%s/%s %.1fms (@%s, trace=%s)", best.Service, best.Name, best.DurationMs, loc, shortID(best.TraceID))
	}
	return fmt.Sprintf("%s/%s %.1fms (trace=%s)", best.Service, best.Name, best.DurationMs, shortID(best.TraceID))
}

func truncateToBudget(lines []string, maxChars int) string {
	var b strings.Builder
	for i, ln := range lines {
		needed := len(ln) + 1
		if b.Len()+needed > maxChars {
			rem := len(lines) - i
			tail := fmt.Sprintf("...[%d lower-priority line(s) omitted to fit max_tokens]\n", rem)
			if b.Len()+len(tail) <= maxChars {
				b.WriteString(tail)
			}
			break
		}
		b.WriteString(ln)
		b.WriteByte('\n')
	}
	return b.String()
}

func pctDelta(before, after float64) string {
	if before <= 0.0001 {
		return "n/a"
	}
	d := ((after - before) / before) * 100.0
	if d >= 0 {
		return fmt.Sprintf("+%.1f%%", d)
	}
	return fmt.Sprintf("%.1f%%", d)
}

func shortID(id string) string {
	if len(id) <= 8 {
		return id
	}
	return id[:8]
}

func truncateStr(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}

func emptyDash(s string) string {
	if s == "" {
		return "none"
	}
	return s
}
