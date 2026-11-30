package selfotel

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"traceflow.nl/internal/wishlist"
)

// Config defines operator-pinned OTLP self-telemetry export settings.
type Config struct {
	Endpoint      string
	HeadersRaw    string
	ServiceName   string
	Version       string
	Environment   string
	FlushInterval time.Duration
	ActiveCellsFn func() int
	WishlistFn    func() []wishlist.PublicView
}

type httpKey struct {
	route       string
	statusClass string
}

type mcpKey struct {
	tool        string
	status      string
	agentFamily string
}

type wishlistSpan struct {
	traceID       string
	spanID        string
	name          string
	startNano     int64
	endNano       int64
	slug          string
	category      string
	agentFamily   string
	blindSpot     string
	proposedIO    string
	verified      bool
	verifiedVotes int
	subnetVotes   int
}

// Exporter batches low-cardinality usage metrics and wishlist events to the operator's OTLP Collector.
type Exporter struct {
	cfg       Config
	endpoint  string
	headers   map[string]string
	startNano int64
	client    *http.Client

	mu            sync.Mutex
	httpCounts    map[httpKey]int64
	mcpCounts     map[mcpKey]int64
	cellsCreated  int64
	anomalyCounts map[string]int64
	diffVerdicts  map[string]int64
	pendingSpans  []wishlistSpan

	stopCh chan struct{}
	wg     sync.WaitGroup
}

func NewExporter(cfg Config) *Exporter {
	ep := strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/")
	if cfg.ServiceName == "" {
		cfg.ServiceName = "traceflowd"
	}
	if cfg.Version == "" {
		cfg.Version = "1.0.0"
	}
	if cfg.Environment == "" {
		cfg.Environment = "production"
	}
	if cfg.FlushInterval <= 0 {
		cfg.FlushInterval = 15 * time.Second
	}

	e := &Exporter{
		cfg:           cfg,
		endpoint:      ep,
		headers:       parseHeaders(cfg.HeadersRaw),
		startNano:     time.Now().UTC().UnixNano(),
		client:        &http.Client{Timeout: 5 * time.Second},
		httpCounts:    make(map[httpKey]int64),
		mcpCounts:     make(map[mcpKey]int64),
		anomalyCounts: make(map[string]int64),
		diffVerdicts:  make(map[string]int64),
		stopCh:        make(chan struct{}),
	}

	if e.endpoint != "" {
		e.wg.Add(1)
		go e.loop()
	}
	return e
}

func (e *Exporter) Enabled() bool {
	return e != nil && e.endpoint != ""
}

func (e *Exporter) Close() {
	if e == nil || e.endpoint == "" {
		return
	}
	close(e.stopCh)
	e.wg.Wait()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = e.FlushNow(ctx)
}

func (e *Exporter) loop() {
	defer e.wg.Done()
	ticker := time.NewTicker(e.cfg.FlushInterval)
	defer ticker.Stop()
	for {
		select {
		case <-e.stopCh:
			return
		case <-ticker.C:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			_ = e.FlushNow(ctx)
			cancel()
		}
	}
}

// ClassifyAgentFamily maps free-form User-Agent or MCP client names into a strict 8-value enum.
func ClassifyAgentFamily(userAgent, clientName string) string {
	combined := strings.ToLower(userAgent + " " + clientName)
	switch {
	case strings.Contains(combined, "antigravity") || strings.Contains(combined, "gemini"):
		return "antigravity"
	case strings.Contains(combined, "claude") || strings.Contains(combined, "anthropic"):
		return "claude"
	case strings.Contains(combined, "cursor"):
		return "cursor"
	case strings.Contains(combined, "windsurf") || strings.Contains(combined, "codeium"):
		return "windsurf"
	case strings.Contains(combined, "codex") || strings.Contains(combined, "openai") || strings.Contains(combined, "chatgpt"):
		return "openai"
	case strings.Contains(combined, "curl/"):
		return "curl"
	case strings.Contains(combined, "go-http-client") || strings.Contains(combined, "python") || strings.Contains(combined, "undici") || strings.Contains(combined, "node"):
		return "sdk"
	default:
		return "other"
	}
}

func (e *Exporter) RecordHTTPRequest(route string, statusCode int) {
	if e == nil {
		return
	}
	sc := fmt.Sprintf("%dxx", statusCode/100)
	e.mu.Lock()
	e.httpCounts[httpKey{route: route, statusClass: sc}]++
	e.mu.Unlock()
}

// ClassifyMCPTool bounds the mcp.tool metric label to known canonical and legacy
// tool names, collapsing arbitrary scanner probes (such as randomized verify/index
// probes) into "unknown" to prevent unbounded memory and time-series growth.
func ClassifyMCPTool(tool string) string {
	switch strings.TrimSpace(tool) {
	case "traceflow_create_cell",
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
		"traceflow_wishlist":
		return strings.TrimSpace(tool)
	default:
		return "unknown"
	}
}

func (e *Exporter) RecordMCPCall(tool string, isErr bool, userAgent, clientName string) {
	if e == nil {
		return
	}
	status := "ok"
	if isErr {
		status = "error"
	}
	fam := ClassifyAgentFamily(userAgent, clientName)
	e.mu.Lock()
	e.mcpCounts[mcpKey{tool: ClassifyMCPTool(tool), status: status, agentFamily: fam}]++
	e.mu.Unlock()
}

func (e *Exporter) RecordCellCreated() {
	if e == nil {
		return
	}
	e.mu.Lock()
	e.cellsCreated++
	e.mu.Unlock()
}

func (e *Exporter) RecordAnomalies(tags []string) {
	if e == nil || len(tags) == 0 {
		return
	}
	e.mu.Lock()
	for _, t := range tags {
		if t != "" && len(e.anomalyCounts) < 64 {
			e.anomalyCounts[t]++
		}
	}
	e.mu.Unlock()
}

func (e *Exporter) RecordDiffVerdict(verdict string) {
	if e == nil || verdict == "" {
		return
	}
	e.mu.Lock()
	if len(e.diffVerdicts) < 8 {
		e.diffVerdicts[verdict]++
	}
	e.mu.Unlock()
}

func (e *Exporter) RecordWishlistEvent(
	action, slug, category, agentFamily, blindSpot, proposedIO string,
	verified bool,
	verifiedVotes, subnetVotes int,
) {
	if e == nil || e.endpoint == "" {
		return
	}
	now := time.Now().UTC().UnixNano()
	sp := wishlistSpan{
		traceID:       randHex(16),
		spanID:        randHex(8),
		name:          "traceflow.wishlist." + action,
		startNano:     now - 1_000_000,
		endNano:       now,
		slug:          slug,
		category:      category,
		agentFamily:   agentFamily,
		blindSpot:     blindSpot,
		proposedIO:    proposedIO,
		verified:      verified,
		verifiedVotes: verifiedVotes,
		subnetVotes:   subnetVotes,
	}
	e.mu.Lock()
	if len(e.pendingSpans) < 256 {
		e.pendingSpans = append(e.pendingSpans, sp)
	}
	e.mu.Unlock()
}

// FlushNow pushes cumulative OTLP metrics and any queued wishlist proposal spans to the configured collector.
func (e *Exporter) FlushNow(ctx context.Context) error {
	if !e.Enabled() {
		return nil
	}
	nowNano := time.Now().UTC().UnixNano()

	metricsPayload, spansPayload := e.buildPayloads(nowNano)
	var firstErr error
	if len(metricsPayload) > 0 {
		if err := e.postJSON(ctx, e.endpoint+"/v1/metrics", metricsPayload); err != nil {
			firstErr = err
		}
	}
	if len(spansPayload) > 0 {
		if err := e.postJSON(ctx, e.endpoint+"/v1/traces", spansPayload); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	if firstErr != nil {
		log.Printf("selfotel export warning: %v", firstErr)
	}
	return firstErr
}

func (e *Exporter) buildPayloads(nowNano int64) (metricsJSON []byte, tracesJSON []byte) {
	e.mu.Lock()
	httpSnap := make(map[httpKey]int64, len(e.httpCounts))
	for k, v := range e.httpCounts {
		httpSnap[k] = v
	}
	mcpSnap := make(map[mcpKey]int64, len(e.mcpCounts))
	for k, v := range e.mcpCounts {
		mcpSnap[k] = v
	}
	cellsCreated := e.cellsCreated
	anomSnap := make(map[string]int64, len(e.anomalyCounts))
	for k, v := range e.anomalyCounts {
		anomSnap[k] = v
	}
	diffSnap := make(map[string]int64, len(e.diffVerdicts))
	for k, v := range e.diffVerdicts {
		diffSnap[k] = v
	}
	spans := e.pendingSpans
	e.pendingSpans = nil
	e.mu.Unlock()

	activeCells := 0
	if e.cfg.ActiveCellsFn != nil {
		activeCells = e.cfg.ActiveCellsFn()
	}
	var wishItems []wishlist.PublicView
	if e.cfg.WishlistFn != nil {
		wishItems = e.cfg.WishlistFn()
		if len(wishItems) > 50 {
			wishItems = wishItems[:50]
		}
	}

	resAttrs := []otlpKV{
		strKV("service.name", e.cfg.ServiceName),
		strKV("service.namespace", "traceflow"),
		strKV("service.version", e.cfg.Version),
		strKV("deployment.environment", e.cfg.Environment),
	}

	var metrics []any
	metrics = append(metrics, gaugeInt("traceflow.cells.active", nowNano, int64(activeCells), nil))
	metrics = append(metrics, sumInt("traceflow.cells.created", e.startNano, nowNano, cellsCreated, nil))

	if len(httpSnap) > 0 {
		var dps []any
		for k, v := range httpSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("route", k.route),
				strKV("status_class", k.statusClass),
			}))
		}
		metrics = append(metrics, sumMulti("traceflow.http.requests", dps))
	}

	if len(mcpSnap) > 0 {
		var dps []any
		for k, v := range mcpSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("mcp.tool", k.tool),
				strKV("status", k.status),
				strKV("agent.family", k.agentFamily),
			}))
		}
		metrics = append(metrics, sumMulti("traceflow.mcp.calls", dps))
	}

	if len(anomSnap) > 0 {
		var dps []any
		for tag, v := range anomSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{strKV("anomaly.tag", tag)}))
		}
		metrics = append(metrics, sumMulti("traceflow.anomalies.detected", dps))
	}

	if len(diffSnap) > 0 {
		var dps []any
		for verdict, v := range diffSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{strKV("verdict", verdict)}))
		}
		metrics = append(metrics, sumMulti("traceflow.diff.verdicts", dps))
	}

	if len(wishItems) > 0 {
		var dps []any
		for _, wi := range wishItems {
			dps = append(dps, dpGaugeInt(nowNano, int64(wi.SubnetVotes), []otlpKV{
				strKV("slug", wi.Slug),
				strKV("category", wi.Category),
				strKV("status", wi.Status),
				strKV("kind", "subnet_total"),
			}))
			dps = append(dps, dpGaugeInt(nowNano, int64(wi.VerifiedVotes), []otlpKV{
				strKV("slug", wi.Slug),
				strKV("category", wi.Category),
				strKV("status", wi.Status),
				strKV("kind", "verified_sessions"),
			}))
		}
		metrics = append(metrics, map[string]any{
			"name":  "traceflow.wishlist.votes",
			"gauge": map[string]any{"dataPoints": dps},
		})
	}

	mDoc := map[string]any{
		"resourceMetrics": []any{
			map[string]any{
				"resource":     map[string]any{"attributes": resAttrs},
				"scopeMetrics": []any{map[string]any{"metrics": metrics}},
			},
		},
	}
	metricsJSON, _ = json.Marshal(mDoc)

	if len(spans) > 0 {
		var otlpSpans []any
		for _, sp := range spans {
			attrs := []otlpKV{
				strKV("wishlist.slug", sp.slug),
				strKV("wishlist.category", sp.category),
				strKV("agent.family", sp.agentFamily),
				boolKV("wishlist.verified_session", sp.verified),
				intKV("wishlist.verified_votes", int64(sp.verifiedVotes)),
				intKV("wishlist.subnet_votes", int64(sp.subnetVotes)),
			}
			if sp.blindSpot != "" {
				attrs = append(attrs, strKV("wishlist.blind_spot", sp.blindSpot))
			}
			if sp.proposedIO != "" {
				attrs = append(attrs, strKV("wishlist.proposed_io", sp.proposedIO))
			}
			otlpSpans = append(otlpSpans, map[string]any{
				"traceId":           sp.traceID,
				"spanId":            sp.spanID,
				"name":              sp.name,
				"kind":              1,
				"startTimeUnixNano": strconv.FormatInt(sp.startNano, 10),
				"endTimeUnixNano":   strconv.FormatInt(sp.endNano, 10),
				"attributes":        attrs,
			})
		}
		tDoc := map[string]any{
			"resourceSpans": []any{
				map[string]any{
					"resource":   map[string]any{"attributes": resAttrs},
					"scopeSpans": []any{map[string]any{"spans": otlpSpans}},
				},
			},
		}
		tracesJSON, _ = json.Marshal(tDoc)
	}
	return metricsJSON, tracesJSON
}

func (e *Exporter) postJSON(ctx context.Context, url string, body []byte) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	for k, v := range e.headers {
		req.Header.Set(k, v)
	}
	resp, err := e.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("collector %s returned HTTP %d", url, resp.StatusCode)
	}
	return nil
}

// --- OTLP JSON Wire Helpers ---

type otlpKV struct {
	Key   string         `json:"key"`
	Value map[string]any `json:"value"`
}

func strKV(k, v string) otlpKV {
	return otlpKV{Key: k, Value: map[string]any{"stringValue": v}}
}

func intKV(k string, v int64) otlpKV {
	return otlpKV{Key: k, Value: map[string]any{"intValue": strconv.FormatInt(v, 10)}}
}

func boolKV(k string, v bool) otlpKV {
	return otlpKV{Key: k, Value: map[string]any{"boolValue": v}}
}

func dpGaugeInt(nowNano, val int64, attrs []otlpKV) map[string]any {
	return map[string]any{
		"timeUnixNano": strconv.FormatInt(nowNano, 10),
		"asInt":        strconv.FormatInt(val, 10),
		"attributes":   attrs,
	}
}

func dpInt(startNano, nowNano, val int64, attrs []otlpKV) map[string]any {
	return map[string]any{
		"startTimeUnixNano": strconv.FormatInt(startNano, 10),
		"timeUnixNano":      strconv.FormatInt(nowNano, 10),
		"asInt":             strconv.FormatInt(val, 10),
		"attributes":        attrs,
	}
}

func gaugeInt(name string, nowNano, val int64, attrs []otlpKV) map[string]any {
	return map[string]any{
		"name":  name,
		"gauge": map[string]any{"dataPoints": []any{dpGaugeInt(nowNano, val, attrs)}},
	}
}

func sumInt(name string, startNano, nowNano, val int64, attrs []otlpKV) map[string]any {
	return sumMulti(name, []any{dpInt(startNano, nowNano, val, attrs)})
}

func sumMulti(name string, dps []any) map[string]any {
	return map[string]any{
		"name": name,
		"sum": map[string]any{
			"aggregationTemporality": 2, // CUMULATIVE
			"isMonotonic":            true,
			"dataPoints":             dps,
		},
	}
}

func parseHeaders(raw string) map[string]string {
	out := make(map[string]string)
	for _, pair := range strings.Split(raw, ",") {
		kv := strings.SplitN(strings.TrimSpace(pair), "=", 2)
		if len(kv) == 2 && strings.TrimSpace(kv[0]) != "" {
			out[strings.TrimSpace(kv[0])] = strings.TrimSpace(kv[1])
		}
	}
	return out
}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
