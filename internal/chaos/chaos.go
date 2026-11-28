package chaos

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"traceflow.nl/internal/cell"
	"traceflow.nl/internal/model"
)

const (
	MaxDelayMs       = 10000
	MaxConcurrentHold = 64
)

// Handler serves programmable fault injection for retries, timeouts, SSE stalls, and redirect auth-stripping tests.
type Handler struct {
	holdSem chan struct{}
}

func NewHandler() *Handler {
	return &Handler{
		holdSem: make(chan struct{}, MaxConcurrentHold),
	}
}

func (h *Handler) ServeChaos(w http.ResponseWriter, r *http.Request, c *cell.Cell, key, connID string) {
	now := time.Now().UTC()
	q := r.URL.Query()
	mode := strings.ToLower(q.Get("mode"))
	authPresent := r.Header.Get("Authorization") != "" || r.Header.Get("X-Api-Key") != ""

	// Cross-hop redirect auth-header leak check.
	if mode == "redirect_auth_check" {
		hop, _ := strconv.Atoi(q.Get("hop"))
		attempt, delta := c.NextChaosAttempt(key, now)
		if hop == 0 {
			c.RecordChaosAttempt(model.ChaosAttempt{
				At:                now,
				Key:               key + ":hop1",
				Attempt:           attempt,
				DeltaPrevMs:       delta,
				StatusReturned:    http.StatusFound,
				AuthHeaderPresent: authPresent,
				ConnID:            connID,
			}, r.Proto)
			target := fmt.Sprintf("/in/%s/chaos/%s?mode=redirect_auth_check&hop=1", c.WriteToken, key)
			w.Header().Set("Location", target)
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusFound)
			_, _ = w.Write([]byte("302 redirect hop 1\n"))
			return
		}
		c.RecordChaosAttempt(model.ChaosAttempt{
			At:                now,
			Key:               key + ":hop2",
			Attempt:           attempt,
			DeltaPrevMs:       delta,
			StatusReturned:    http.StatusOK,
			AuthHeaderPresent: authPresent,
			ConnID:            connID,
		}, r.Proto)
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		if authPresent {
			_, _ = w.Write([]byte("REDIRECT_AUTH_CHECK: auth_header_forwarded=true\n"))
		} else {
			_, _ = w.Write([]byte("REDIRECT_AUTH_CHECK: auth_header_stripped=true\n"))
		}
		return
	}

	delayMs := clampInt(parseIntDefault(q.Get("delay_ms"), 0), 0, MaxDelayMs)
	if delayMs > 0 {
		if !h.sleepBounded(r, time.Duration(delayMs)*time.Millisecond) {
			return
		}
	}

	// Deterministic SSE stream / mid-chunk stall / reconnect tester.
	if mode == "sse" {
		h.serveSSEChaos(w, r, c, key, connID, delayMs, authPresent)
		return
	}

	seqCodes := parseStatusSeq(q.Get("seq"))
	attempt, delta := c.NextChaosAttempt(key, now)
	status := seqCodes[len(seqCodes)-1]
	if attempt-1 < len(seqCodes) {
		status = seqCodes[attempt-1]
	}

	if retryAfter := q.Get("retry_after"); retryAfter != "" && (status == 429 || status == 503) {
		if ra, err := strconv.Atoi(retryAfter); err == nil && ra >= 0 && ra <= 120 {
			w.Header().Set("Retry-After", strconv.Itoa(ra))
		}
	}

	c.RecordChaosAttempt(model.ChaosAttempt{
		At:                now,
		Key:               key,
		Attempt:           attempt,
		DeltaPrevMs:       delta,
		StatusReturned:    status,
		DelayMs:           delayMs,
		AuthHeaderPresent: authPresent,
		ConnID:            connID,
	}, r.Proto)

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"ok":%t,"key":%q,"attempt":%d,"status":%d,"delta_prev_ms":%.1f}`+"\n",
		status >= 200 && status < 300, key, attempt, status, delta)
}

func (h *Handler) serveSSEChaos(w http.ResponseWriter, r *http.Request, c *cell.Cell, key, connID string, delayMs int, authPresent bool) {
	q := r.URL.Query()
	chunks := clampInt(parseIntDefault(q.Get("chunks"), 4), 1, 20)
	stallAt := clampInt(parseIntDefault(q.Get("stall_at"), 0), 0, 20)
	stallMs := clampInt(parseIntDefault(q.Get("stall_ms"), 0), 0, MaxDelayMs)
	dropStream := q.Get("drop") == "1" || strings.EqualFold(q.Get("drop"), "true")
	lastEventID := strings.TrimSpace(r.Header.Get("Last-Event-ID"))

	now := time.Now().UTC()
	attempt, delta := c.NextChaosAttempt(key, now)
	c.RecordChaosAttempt(model.ChaosAttempt{
		At:                now,
		Key:               key,
		Attempt:           attempt,
		DeltaPrevMs:       delta,
		StatusReturned:    http.StatusOK,
		DelayMs:           delayMs,
		LastEventID:       lastEventID,
		AuthHeaderPresent: authPresent,
		ConnID:            connID,
	}, r.Proto)

	startIdx := 1
	if lastEventID != "" {
		if parsed, err := strconv.Atoi(lastEventID); err == nil && parsed >= 1 && parsed < chunks {
			startIdx = parsed + 1
		}
	}

	flusher, ok := w.(http.Flusher)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)

	for i := startIdx; i <= chunks; i++ {
		if stallAt > 0 && i == stallAt && lastEventID == "" {
			if stallMs > 0 && !h.sleepBounded(r, time.Duration(stallMs)*time.Millisecond) {
				return
			}
			if dropStream {
				// Abruptly terminate stream before [DONE] so client reconnect logic is exercised.
				return
			}
		}
		_, _ = fmt.Fprintf(w, "id: %d\ndata: {\"chunk\":%d,\"resumed\":%t}\n\n", i, i, lastEventID != "")
		if ok {
			flusher.Flush()
		}
	}
	_, _ = w.Write([]byte("data: [DONE]\n\n"))
	if ok {
		flusher.Flush()
	}
}

func (h *Handler) sleepBounded(r *http.Request, d time.Duration) bool {
	select {
	case h.holdSem <- struct{}{}:
		defer func() { <-h.holdSem }()
	default:
		// If all hold slots are busy, skip artificial delay rather than stalling the server.
		return true
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-r.Context().Done():
		return false
	case <-timer.C:
		return true
	}
}

func parseStatusSeq(raw string) []int {
	if strings.TrimSpace(raw) == "" {
		return []int{503, 503, 200}
	}
	parts := strings.Split(raw, ",")
	var out []int
	for _, p := range parts {
		if code, err := strconv.Atoi(strings.TrimSpace(p)); err == nil && code >= 100 && code <= 599 {
			out = append(out, code)
		}
		if len(out) >= 16 {
			break
		}
	}
	if len(out) == 0 {
		return []int{503, 200}
	}
	return out
}

// GradeBackoff evaluates retry spacing per chaos key so agents verify real exponential backoff vs tight-loop bugs.
func GradeBackoff(attempts []model.ChaosAttempt) []string {
	byKey := make(map[string][]model.ChaosAttempt)
	var keys []string
	for _, a := range attempts {
		if _, exists := byKey[a.Key]; !exists {
			keys = append(keys, a.Key)
		}
		byKey[a.Key] = append(byKey[a.Key], a)
	}

	var lines []string
	for _, k := range keys {
		list := byKey[k]
		if len(list) == 1 {
			a := list[0]
			extra := ""
			if a.LastEventID != "" {
				extra = fmt.Sprintf(" last_event_id=%s", a.LastEventID)
			}
			lines = append(lines, fmt.Sprintf("chaos[%s]: 1 hit -> HTTP %d%s", k, a.StatusReturned, extra))
			continue
		}

		var deltas []float64
		var codes []string
		resumed := ""
		for i, a := range list {
			codes = append(codes, strconv.Itoa(a.StatusReturned))
			if i > 0 {
				deltas = append(deltas, a.DeltaPrevMs)
			}
			if a.LastEventID != "" {
				resumed = a.LastEventID
			}
		}

		grade := classifyDeltas(deltas)
		deltaStrs := make([]string, len(deltas))
		for i, d := range deltas {
			deltaStrs[i] = fmt.Sprintf("+%.0fms", d)
		}
		suffix := ""
		if resumed != "" {
			suffix = fmt.Sprintf(" | SSE_RESUMED(Last-Event-ID=%s)", resumed)
		}
		lines = append(lines, fmt.Sprintf("chaos[%s]: %d hits [%s] deltas=[%s] -> %s%s",
			k, len(list), strings.Join(codes, "->"), strings.Join(deltaStrs, ", "), grade, suffix))
	}
	return lines
}

func classifyDeltas(deltas []float64) string {
	for _, d := range deltas {
		if d < 35 {
			return "TIGHT_RETRY_STORM_BUG (<35ms without backoff)"
		}
	}
	if len(deltas) >= 2 {
		growing := true
		for i := 1; i < len(deltas); i++ {
			if deltas[i] < deltas[i-1]*1.4 {
				growing = false
				break
			}
		}
		if growing {
			return "EXPONENTIAL_BACKOFF_VERIFIED"
		}
	}
	return "FIXED_OR_CUSTOM_BACKOFF"
}

func parseIntDefault(s string, def int) int {
	if n, err := strconv.Atoi(strings.TrimSpace(s)); err == nil {
		return n
	}
	return def
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}
