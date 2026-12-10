package main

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
)

// TelemetryConfig configures zero-dependency OTLP/HTTP JSON export to Grafana LGTM.
type TelemetryConfig struct {
	Endpoint       string
	HeadersRaw     string
	ServiceName    string
	Version        string
	Environment    string
	FlushInterval  time.Duration
	PatchCountFn   func() int
	ScoreCountFn   func() int
	ScoresByGameFn func() map[string]int
}

// GameEventInput carries a bounded, low-cardinality gameplay analytics event.
type GameEventInput struct {
	Game       string
	Event      string
	Device     string
	Platform   string
	SessionID  string
	View       string
	Score      int
	Sector     int
	DurationMs int64
}

type httpMetricKey struct {
	route       string
	statusClass string
}

type gameEventKey struct {
	game     string
	event    string
	device   string
	platform string
}

type gameDeviceKey struct {
	game     string
	device   string
	platform string
}

type seenSessionKey struct {
	game string
	sid  string
}

type telemetrySpan struct {
	traceID    string
	spanID     string
	name       string
	startNano  int64
	endNano    int64
	game       string
	event      string
	device     string
	platform   string
	view       string
	score      int
	sector     int
	durationMs int64
}

type telemetryLog struct {
	timeNano int64
	body     string
	attrs    []otlpKV
}

// TelemetryExporter batches low-cardinality OTLP metrics, traces, and logs to /v1/{metrics,traces,logs}.
type TelemetryExporter struct {
	cfg       TelemetryConfig
	endpoint  string
	headers   map[string]string
	startNano int64
	client    *http.Client

	mu               sync.Mutex
	httpCounts       map[httpMetricKey]int64
	gameEvents       map[gameEventKey]int64
	playtimeSeconds  map[gameDeviceKey]int64
	runDurationSec   map[gameDeviceKey]int64
	uniqueSessions   map[gameDeviceKey]int64
	seenSessions     map[seenSessionKey]int64          // unix sec last seen, bounded
	activeByGame     map[string]map[string]int64       // game -> sid -> unix sec last seen
	highScoreByGame  map[string]int64
	highSectorByGame map[string]int64
	pendingSpans     []telemetrySpan
	pendingLogs      []telemetryLog

	stopCh chan struct{}
	wg     sync.WaitGroup
}

func NewTelemetryExporter(cfg TelemetryConfig) *TelemetryExporter {
	ep := strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/")
	if cfg.ServiceName == "" {
		cfg.ServiceName = "traceflow-arcade"
	}
	if cfg.Version == "" {
		cfg.Version = version
	}
	if cfg.Environment == "" {
		cfg.Environment = "production"
	}
	if cfg.FlushInterval <= 0 {
		cfg.FlushInterval = 15 * time.Second
	}

	e := &TelemetryExporter{
		cfg:              cfg,
		endpoint:         ep,
		headers:          parseOTLPHeaders(cfg.HeadersRaw),
		startNano:        time.Now().UTC().UnixNano(),
		client:           &http.Client{Timeout: 5 * time.Second},
		httpCounts:       make(map[httpMetricKey]int64),
		gameEvents:       make(map[gameEventKey]int64),
		playtimeSeconds:  make(map[gameDeviceKey]int64),
		runDurationSec:   make(map[gameDeviceKey]int64),
		uniqueSessions:   make(map[gameDeviceKey]int64),
		seenSessions:     make(map[seenSessionKey]int64),
		activeByGame:     make(map[string]map[string]int64),
		highScoreByGame:  make(map[string]int64),
		highSectorByGame: make(map[string]int64),
		stopCh:           make(chan struct{}),
	}

	if e.endpoint != "" {
		e.RecordLog("traceflow-arcade started", []otlpKV{
			strKV("event.name", "server.start"),
			strKV("service.version", cfg.Version),
		})
		e.wg.Add(1)
		go e.loop()
	}
	return e
}

func (e *TelemetryExporter) Enabled() bool {
	return e != nil && e.endpoint != ""
}

func (e *TelemetryExporter) Close() {
	if !e.Enabled() {
		return
	}
	close(e.stopCh)
	e.wg.Wait()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = e.FlushNow(ctx)
}

func (e *TelemetryExporter) loop() {
	defer e.wg.Done()
	initTimer := time.NewTimer(3 * time.Second)
	defer initTimer.Stop()
	ticker := time.NewTicker(e.cfg.FlushInterval)
	defer ticker.Stop()

	for {
		select {
		case <-e.stopCh:
			return
		case <-initTimer.C:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			_ = e.FlushNow(ctx)
			cancel()
		case <-ticker.C:
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			_ = e.FlushNow(ctx)
			cancel()
		}
	}
}

func classifyRoute(path string) string {
	switch {
	case path == "/" || path == "/index.html":
		return "home"
	case strings.HasPrefix(path, "/games/orbital-synth"):
		return "game:orbital-synth"
	case strings.HasPrefix(path, "/games/core-breaker"):
		return "game:core-breaker"
	case strings.HasPrefix(path, "/games/neon-bastion-desktop"):
		return "game:neon-bastion-desktop"
	case strings.HasPrefix(path, "/games/neon-bastion"):
		return "game:neon-bastion"
	case strings.HasPrefix(path, "/games/pulse-snake"):
		return "game:pulse-snake"
	case strings.HasPrefix(path, "/games/out-of-the-box"):
		return "game:out-of-the-box"
	case strings.HasPrefix(path, "/games/dark-matter"):
		return "game:dark-matter"
	case strings.HasPrefix(path, "/games/neon-sling"):
		return "game:neon-sling"
	case strings.HasPrefix(path, "/games/saucer-zap"):
		return "game:saucer-zap"
	case strings.HasPrefix(path, "/games/tilt-core"):
		return "game:tilt-core"
	case strings.HasPrefix(path, "/games/cyber-chess"):
		return "game:cyber-chess"
	case strings.HasPrefix(path, "/games/neon-pinball"):
		return "game:neon-pinball"
	case strings.HasPrefix(path, "/games/ship-battle"):
		return "game:ship-battle"
	case strings.HasPrefix(path, "/games/boilerworks-desktop"):
		return "game:boilerworks-desktop"
	case strings.HasPrefix(path, "/games/boilerworks"):
		return "game:boilerworks"
	case strings.HasPrefix(path, "/games/turbo-84"):
		return "game:turbo-84"
	case strings.HasPrefix(path, "/games/alloy-ops"):
		return "game:alloy-ops"
	case strings.HasPrefix(path, "/games/zabbix-ops"):
		return "game:zabbix-ops"
	case strings.HasPrefix(path, "/api/patches"):
		return "api:patches"
	case strings.HasPrefix(path, "/api/scores"):
		return "api:scores"
	case strings.HasPrefix(path, "/api/names"):
		return "api:names"
	case strings.HasPrefix(path, "/api/chess"):
		return "api:chess"
	case strings.HasPrefix(path, "/api/ships"):
		return "api:ships"
	case path == "/api/telemetry":
		return "api:telemetry"
	case path == "/healthz" || path == "/api/health":
		return "health"
	case strings.HasPrefix(path, "/js/") || strings.HasSuffix(path, ".css"):
		return "static"
	default:
		return "other"
	}
}

func classifyGameSlug(slug string) string {
	switch strings.TrimSpace(slug) {
	case "arcade", "orbital-synth", "core-breaker", "neon-bastion", "neon-bastion-desktop", "pulse-snake", "out-of-the-box", "dark-matter", "neon-sling", "saucer-zap", "tilt-core", "cyber-chess", "neon-pinball", "ship-battle", "boilerworks", "boilerworks-desktop", "turbo-84", "alloy-ops", "zabbix-ops":
		return strings.TrimSpace(slug)
	default:
		return "other"
	}
}

func classifyEventKind(ev string) string {
	switch strings.TrimSpace(ev) {
	case "visit", "launch", "start", "heartbeat", "leave", "gameover", "victory", "score_saved", "patch_saved":
		return strings.TrimSpace(ev)
	default:
		return ""
	}
}

func classifyDevice(dev string) string {
	if strings.TrimSpace(dev) == "mobile" {
		return "mobile"
	}
	return "desktop"
}

func classifyPlatform(plat, dev string) string {
	switch strings.TrimSpace(strings.ToLower(plat)) {
	case "ios":
		return "ios"
	case "android":
		return "android"
	case "desktop":
		return "desktop"
	default:
		if dev == "mobile" {
			return "mobile_other"
		}
		return "desktop"
	}
}

func classifyView(v string) string {
	switch strings.TrimSpace(strings.ToLower(v)) {
	case "desktop":
		return "desktop"
	case "mobile":
		return "mobile"
	default:
		return ""
	}
}

func sanitizeSessionID(sid string) string {
	s := strings.TrimSpace(sid)
	if len(s) == 0 {
		return ""
	}
	if len(s) > 40 {
		s = s[:40]
	}
	return s
}

func (e *TelemetryExporter) RecordHTTPRequest(path string, statusCode int) {
	if e == nil {
		return
	}
	key := httpMetricKey{
		route:       classifyRoute(path),
		statusClass: fmt.Sprintf("%dxx", statusCode/100),
	}
	e.mu.Lock()
	e.httpCounts[key]++
	e.mu.Unlock()
}

func (e *TelemetryExporter) RecordGameEvent(in GameEventInput) {
	if e == nil {
		return
	}
	ev := classifyEventKind(in.Event)
	if ev == "" {
		return
	}
	g := classifyGameSlug(in.Game)
	d := classifyDevice(in.Device)
	p := classifyPlatform(in.Platform, d)
	v := classifyView(in.View)
	sid := sanitizeSessionID(in.SessionID)

	nowTime := time.Now().UTC()
	now := nowTime.UnixNano()
	nowSec := nowTime.Unix()

	durMs := in.DurationMs
	if durMs < 0 {
		durMs = 0
	}
	if durMs > int64(2*time.Hour/time.Millisecond) {
		durMs = int64(2 * time.Hour / time.Millisecond)
	}

	e.mu.Lock()
	e.gameEvents[gameEventKey{game: g, event: ev, device: d, platform: p}]++

	gdKey := gameDeviceKey{game: g, device: d, platform: p}

	// Track wall-clock active playtime from periodic heartbeats + tab leave beacons.
	if (ev == "heartbeat" || ev == "leave") && durMs > 0 {
		sec := (durMs + 500) / 1000
		if sec > 180 {
			sec = 180
		}
		if sec > 0 {
			e.playtimeSeconds[gdKey] += sec
		}
	}

	// Track completed run durations separately from wall-clock playtime.
	if (ev == "gameover" || ev == "victory") && durMs > 0 {
		sec := (durMs + 500) / 1000
		if sec > 0 {
			e.runDurationSec[gdKey] += sec
		}
	}

	// Track unique sessions & live active players per game (rolling 5-min window, bounded memory).
	if sid != "" {
		sk := seenSessionKey{game: g, sid: sid}
		if _, seen := e.seenSessions[sk]; !seen {
			if len(e.seenSessions) >= 10000 {
				// Evict oldest sessions older than 24h to keep memory strictly bounded.
				cutoff := nowSec - 86400
				for k, ts := range e.seenSessions {
					if ts < cutoff {
						delete(e.seenSessions, k)
					}
				}
			}
			e.seenSessions[sk] = nowSec
			e.uniqueSessions[gdKey]++
		} else {
			e.seenSessions[sk] = nowSec
		}

		if ev == "leave" {
			if m := e.activeByGame[g]; m != nil {
				delete(m, sid)
			}
		} else {
			m := e.activeByGame[g]
			if m == nil {
				m = make(map[string]int64)
				e.activeByGame[g] = m
			}
			if len(m) < 4000 {
				m[sid] = nowSec
			}
		}
	}

	if in.Score > 0 && int64(in.Score) > e.highScoreByGame[g] {
		e.highScoreByGame[g] = int64(in.Score)
	}
	if in.Sector > 0 && int64(in.Sector) > e.highSectorByGame[g] {
		e.highSectorByGame[g] = int64(in.Sector)
	}

	// Emit traces & structured logs for meaningful lifecycle events (skip noisy heartbeats).
	if e.endpoint != "" && ev != "heartbeat" {
		if len(e.pendingSpans) < 256 {
			durNano := durMs * int64(time.Millisecond)
			if durNano < int64(time.Millisecond) {
				durNano = int64(time.Millisecond)
			}
			e.pendingSpans = append(e.pendingSpans, telemetrySpan{
				traceID:    randHex(16),
				spanID:     randHex(8),
				name:       "arcade." + g + "." + ev,
				startNano:  now - durNano,
				endNano:    now,
				game:       g,
				event:      ev,
				device:     d,
				platform:   p,
				view:       v,
				score:      in.Score,
				sector:     in.Sector,
				durationMs: durMs,
			})
		}
		if len(e.pendingLogs) < 256 {
			attrs := []otlpKV{
				strKV("game.id", g),
				strKV("game.event", ev),
				strKV("game.device", d),
				strKV("game.platform", p),
				intKV("game.score", int64(in.Score)),
				intKV("game.sector", int64(in.Sector)),
				intKV("game.duration_ms", durMs),
			}
			if v != "" {
				attrs = append(attrs, strKV("arcade.view", v))
			}
			e.pendingLogs = append(e.pendingLogs, telemetryLog{
				timeNano: now,
				body:     fmt.Sprintf("arcade event game=%s event=%s device=%s platform=%s score=%d sector=%d duration_ms=%d", g, ev, d, p, in.Score, in.Sector, durMs),
				attrs:    attrs,
			})
		}
	}
	e.mu.Unlock()
}

func (e *TelemetryExporter) RecordLog(msg string, attrs []otlpKV) {
	if e == nil || e.endpoint == "" {
		return
	}
	e.mu.Lock()
	if len(e.pendingLogs) < 256 {
		e.pendingLogs = append(e.pendingLogs, telemetryLog{
			timeNano: time.Now().UTC().UnixNano(),
			body:     msg,
			attrs:    attrs,
		})
	}
	e.mu.Unlock()
}

// FlushNow pushes OTLP JSON metrics, traces, and logs to the configured Grafana LGTM endpoint.
func (e *TelemetryExporter) FlushNow(ctx context.Context) error {
	if !e.Enabled() {
		return nil
	}
	nowTime := time.Now().UTC()
	metricsJSON, tracesJSON, logsJSON := e.buildPayloads(nowTime.UnixNano(), nowTime.Unix())

	var firstErr error
	if len(metricsJSON) > 0 {
		if err := e.postJSON(ctx, e.endpoint+"/v1/metrics", metricsJSON); err != nil {
			firstErr = err
		}
	}
	if len(tracesJSON) > 0 {
		if err := e.postJSON(ctx, e.endpoint+"/v1/traces", tracesJSON); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	if len(logsJSON) > 0 {
		if err := e.postJSON(ctx, e.endpoint+"/v1/logs", logsJSON); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	if firstErr != nil {
		log.Printf("telemetry export warning: %v", firstErr)
	}
	return firstErr
}

func (e *TelemetryExporter) buildPayloads(nowNano, nowSec int64) (metricsJSON, tracesJSON, logsJSON []byte) {
	e.mu.Lock()
	httpSnap := make(map[httpMetricKey]int64, len(e.httpCounts))
	for k, v := range e.httpCounts {
		httpSnap[k] = v
	}
	evSnap := make(map[gameEventKey]int64, len(e.gameEvents))
	for k, v := range e.gameEvents {
		evSnap[k] = v
	}
	playSnap := make(map[gameDeviceKey]int64, len(e.playtimeSeconds))
	for k, v := range e.playtimeSeconds {
		playSnap[k] = v
	}
	runDurSnap := make(map[gameDeviceKey]int64, len(e.runDurationSec))
	for k, v := range e.runDurationSec {
		runDurSnap[k] = v
	}
	sessSnap := make(map[gameDeviceKey]int64, len(e.uniqueSessions))
	for k, v := range e.uniqueSessions {
		sessSnap[k] = v
	}

	// Prune inactive sessions (>5 min idle) and snapshot active players per game.
	activeCutoff := nowSec - 300
	activeSnap := make(map[string]int64, len(e.activeByGame))
	for g, m := range e.activeByGame {
		for sid, ts := range m {
			if ts < activeCutoff {
				delete(m, sid)
			}
		}
		activeSnap[g] = int64(len(m))
	}

	hiScoreSnap := make(map[string]int64, len(e.highScoreByGame))
	for k, v := range e.highScoreByGame {
		hiScoreSnap[k] = v
	}
	hiSectorSnap := make(map[string]int64, len(e.highSectorByGame))
	for k, v := range e.highSectorByGame {
		hiSectorSnap[k] = v
	}

	spans := e.pendingSpans
	e.pendingSpans = nil
	logs := e.pendingLogs
	e.pendingLogs = nil
	e.mu.Unlock()

	patchCount := 0
	if e.cfg.PatchCountFn != nil {
		patchCount = e.cfg.PatchCountFn()
	}
	scoreCount := 0
	if e.cfg.ScoreCountFn != nil {
		scoreCount = e.cfg.ScoreCountFn()
	}
	var scoresByGame map[string]int
	if e.cfg.ScoresByGameFn != nil {
		scoresByGame = e.cfg.ScoresByGameFn()
	}

	resAttrs := []otlpKV{
		strKV("service.name", e.cfg.ServiceName),
		strKV("service.namespace", "traceflow"),
		strKV("service.version", e.cfg.Version),
		strKV("deployment.environment", e.cfg.Environment),
	}

	var metrics []any
	metrics = append(metrics,
		gaugeInt("arcade.storage.patches", nowNano, int64(patchCount), nil),
		gaugeInt("arcade.storage.scores", nowNano, int64(scoreCount), nil),
	)

	if len(scoresByGame) > 0 {
		var dps []any
		for g, cnt := range scoresByGame {
			dps = append(dps, dpGaugeInt(nowNano, int64(cnt), []otlpKV{strKV("game", classifyGameSlug(g))}))
		}
		metrics = append(metrics, gaugeMulti("arcade.storage.scores_by_game", dps))
	}

	if len(httpSnap) > 0 {
		var dps []any
		for k, v := range httpSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("route", k.route),
				strKV("status_class", k.statusClass),
			}))
		}
		metrics = append(metrics, sumMulti("arcade.http.requests", dps))
	}

	if len(evSnap) > 0 {
		var dps []any
		for k, v := range evSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("game", k.game),
				strKV("event", k.event),
				strKV("device", k.device),
				strKV("platform", k.platform),
			}))
		}
		metrics = append(metrics, sumMulti("arcade.game.events", dps))
	}

	if len(playSnap) > 0 {
		var dps []any
		for k, v := range playSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("game", k.game),
				strKV("device", k.device),
				strKV("platform", k.platform),
			}))
		}
		metrics = append(metrics, sumMulti("arcade.game.playtime_seconds", dps))
	}

	if len(runDurSnap) > 0 {
		var dps []any
		for k, v := range runDurSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("game", k.game),
				strKV("device", k.device),
				strKV("platform", k.platform),
			}))
		}
		metrics = append(metrics, sumMulti("arcade.game.run_duration_seconds", dps))
	}

	if len(sessSnap) > 0 {
		var dps []any
		for k, v := range sessSnap {
			dps = append(dps, dpInt(e.startNano, nowNano, v, []otlpKV{
				strKV("game", k.game),
				strKV("device", k.device),
				strKV("platform", k.platform),
			}))
		}
		metrics = append(metrics, sumMulti("arcade.game.sessions", dps))
	}

	if len(activeSnap) > 0 {
		var dps []any
		for g, cnt := range activeSnap {
			dps = append(dps, dpGaugeInt(nowNano, cnt, []otlpKV{strKV("game", g)}))
		}
		metrics = append(metrics, gaugeMulti("arcade.game.active_players", dps))
	}

	if len(hiScoreSnap) > 0 {
		var dps []any
		for g, sc := range hiScoreSnap {
			dps = append(dps, dpGaugeInt(nowNano, sc, []otlpKV{strKV("game", g)}))
		}
		metrics = append(metrics, gaugeMulti("arcade.game.high_score", dps))
	}

	if len(hiSectorSnap) > 0 {
		var dps []any
		for g, sec := range hiSectorSnap {
			dps = append(dps, dpGaugeInt(nowNano, sec, []otlpKV{strKV("game", g)}))
		}
		metrics = append(metrics, gaugeMulti("arcade.game.high_sector", dps))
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
				strKV("game.id", sp.game),
				strKV("game.event", sp.event),
				strKV("game.device", sp.device),
				strKV("game.platform", sp.platform),
				intKV("game.score", int64(sp.score)),
				intKV("game.sector", int64(sp.sector)),
				intKV("game.duration_ms", sp.durationMs),
			}
			if sp.view != "" {
				attrs = append(attrs, strKV("arcade.view", sp.view))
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

	if len(logs) > 0 {
		var recs []any
		for _, lr := range logs {
			recs = append(recs, map[string]any{
				"timeUnixNano":   strconv.FormatInt(lr.timeNano, 10),
				"severityNumber": 9, // INFO
				"severityText":   "INFO",
				"body":           map[string]any{"stringValue": lr.body},
				"attributes":     lr.attrs,
			})
		}
		lDoc := map[string]any{
			"resourceLogs": []any{
				map[string]any{
					"resource":  map[string]any{"attributes": resAttrs},
					"scopeLogs": []any{map[string]any{"logRecords": recs}},
				},
			},
		}
		logsJSON, _ = json.Marshal(lDoc)
	}

	return metricsJSON, tracesJSON, logsJSON
}

func (e *TelemetryExporter) postJSON(ctx context.Context, url string, body []byte) error {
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
		return fmt.Errorf("otlp %s returned HTTP %d", url, resp.StatusCode)
	}
	return nil
}

// --- OTLP JSON Helpers ---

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

func dpGaugeInt(nowNano, val int64, attrs []otlpKV) map[string]any {
	dp := map[string]any{
		"timeUnixNano": strconv.FormatInt(nowNano, 10),
		"asInt":        strconv.FormatInt(val, 10),
	}
	if len(attrs) > 0 {
		dp["attributes"] = attrs
	}
	return dp
}

func dpInt(startNano, nowNano, val int64, attrs []otlpKV) map[string]any {
	dp := map[string]any{
		"startTimeUnixNano": strconv.FormatInt(startNano, 10),
		"timeUnixNano":      strconv.FormatInt(nowNano, 10),
		"asInt":             strconv.FormatInt(val, 10),
	}
	if len(attrs) > 0 {
		dp["attributes"] = attrs
	}
	return dp
}

func gaugeInt(name string, nowNano, val int64, attrs []otlpKV) map[string]any {
	return map[string]any{
		"name":  name,
		"gauge": map[string]any{"dataPoints": []any{dpGaugeInt(nowNano, val, attrs)}},
	}
}

func gaugeMulti(name string, dps []any) map[string]any {
	return map[string]any{
		"name":  name,
		"gauge": map[string]any{"dataPoints": dps},
	}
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

func parseOTLPHeaders(raw string) map[string]string {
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
