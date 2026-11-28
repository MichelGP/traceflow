package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"traceflow.nl/internal/cell"
	"traceflow.nl/internal/chaos"
	"traceflow.nl/internal/digest"
	"traceflow.nl/internal/mcp"
	"traceflow.nl/internal/otlp"
	"traceflow.nl/internal/selfotel"
	"traceflow.nl/internal/wishlist"
)

type connIDKey struct{}

var globalConnSeq atomic.Uint64

// AnnotateConnContext attaches a unique per-TCP-connection identifier so http.Server can detect connection-pool leaks.
func AnnotateConnContext(ctx context.Context, _ net.Conn) context.Context {
	id := fmt.Sprintf("tcp_%d", globalConnSeq.Add(1))
	return context.WithValue(ctx, connIDKey{}, id)
}

// Options configures optional wishlist persistence, admin review token, and self-OTLP telemetry export.
type Options struct {
	Cells         *cell.Manager
	Wishlist      *wishlist.Store
	Telemetry     *selfotel.Exporter
	PublicURL     string
	AdminToken    string
	TrustLoopback bool
}

type Server struct {
	Cells         *cell.Manager
	Wishlist      *wishlist.Store
	Telemetry     *selfotel.Exporter
	Chaos         *chaos.Handler
	MCP           *mcp.Handler
	PublicURL     string
	AdminToken    string
	TrustLoopback bool
	mux           *http.ServeMux
	limiter       *subnetRateLimiter
}

type tokenBucket struct {
	tokens   float64
	lastSeen time.Time
}

type subnetRateLimiter struct {
	mu      sync.Mutex
	rate    float64
	burst   float64
	buckets map[string]*tokenBucket
	ops     uint64
}

func newSubnetRateLimiter(rate, burst float64) *subnetRateLimiter {
	return &subnetRateLimiter{
		rate:    rate,
		burst:   burst,
		buckets: make(map[string]*tokenBucket),
	}
}

func (l *subnetRateLimiter) allow(subnet string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	l.ops++
	if l.ops%512 == 0 || len(l.buckets) > 4096 {
		cutoff := now.Add(-2 * time.Minute)
		for k, b := range l.buckets {
			if b.lastSeen.Before(cutoff) {
				delete(l.buckets, k)
			}
		}
	}

	b, ok := l.buckets[subnet]
	if !ok {
		if len(l.buckets) >= 4096 {
			return false
		}
		l.buckets[subnet] = &tokenBucket{tokens: l.burst - 1, lastSeen: now}
		return true
	}

	elapsed := now.Sub(b.lastSeen).Seconds()
	if elapsed > 0 {
		b.tokens += elapsed * l.rate
		if b.tokens > l.burst {
			b.tokens = l.burst
		}
	}
	b.lastSeen = now
	if b.tokens < 1.0 {
		return false
	}
	b.tokens -= 1.0
	return true
}

func New(cells *cell.Manager, publicURL string, trustLoopback bool) *Server {
	wl, _ := wishlist.NewStore("")
	return NewWithOptions(Options{
		Cells:         cells,
		Wishlist:      wl,
		PublicURL:     publicURL,
		TrustLoopback: trustLoopback,
	})
}

func NewWithOptions(opts Options) *Server {
	wl := opts.Wishlist
	if wl == nil {
		wl, _ = wishlist.NewStore("")
	}
	s := &Server{
		Cells:         opts.Cells,
		Wishlist:      wl,
		Telemetry:     opts.Telemetry,
		Chaos:         chaos.NewHandler(),
		PublicURL:     strings.TrimRight(opts.PublicURL, "/"),
		AdminToken:    strings.TrimSpace(opts.AdminToken),
		TrustLoopback: opts.TrustLoopback,
		mux:           http.NewServeMux(),
		limiter:       newSubnetRateLimiter(40, 120),
	}
	s.MCP = &mcp.Handler{
		Cells:     opts.Cells,
		Wishlist:  wl,
		Telemetry: opts.Telemetry,
		BaseURL:   s.baseURL,
		ClientIP:  s.clientIP,
	}
	s.routes()
	return s
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (sr *statusRecorder) WriteHeader(code int) {
	sr.status = code
	sr.ResponseWriter.WriteHeader(code)
}

func (sr *statusRecorder) Flush() {
	if fl, ok := sr.ResponseWriter.(http.Flusher); ok {
		fl.Flush()
	}
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'none'; style-src 'none'; img-src 'none'; font-src 'none'; connect-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; upgrade-insecure-requests")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Permissions-Policy", "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")

	if r.URL.Path != "/healthz" && s.limiter != nil {
		subnet := cell.SubnetKey(s.clientIP(r))
		if !s.limiter.allow(subnet, time.Now().UTC()) {
			h.Set("Retry-After", "2")
			writeJSON(w, http.StatusTooManyRequests, map[string]any{"error": "per-subnet request rate limit exceeded; retry shortly"})
			if s.Telemetry != nil {
				s.Telemetry.RecordHTTPRequest(classifyRoute(r.URL.Path, http.StatusTooManyRequests), http.StatusTooManyRequests)
			}
			return
		}
	}

	rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
	s.mux.ServeHTTP(rec, r)
	if s.Telemetry != nil && r.URL.Path != "/healthz" {
		s.Telemetry.RecordHTTPRequest(classifyRoute(r.URL.Path, rec.status), rec.status)
	}
}

func classifyRoute(path string, status int) string {
	switch {
	case path == "/" && status == http.StatusNotAcceptable:
		return "/406_human"
	case path == "/":
		return "/"
	case path == "/mcp":
		return "/mcp"
	case path == "/llms.txt":
		return "/llms.txt"
	case path == "/robots.txt":
		return "/robots.txt"
	case path == "/sitemap.xml":
		return "/sitemap.xml"
	case strings.HasPrefix(path, "/.well-known/"):
		return "/.well-known"
	case path == "/openapi.json":
		return "/openapi.json"
	case path == "/v1/whoami":
		return "/v1/whoami"
	case path == "/v1/analyze/mcp-tools":
		return "/v1/analyze/mcp-tools"
	case path == "/v1/wishlist":
		return "/v1/wishlist"
	case path == "/v1/wishlist/admin":
		return "/v1/wishlist/admin"
	case strings.HasPrefix(path, "/v1/wishlist/"):
		return "/v1/wishlist/vote"
	case path == "/v1/cells":
		return "/v1/cells"
	case strings.HasPrefix(path, "/v1/cells/"):
		parts := strings.SplitN(strings.TrimPrefix(path, "/v1/cells/"), "/", 2)
		if len(parts) == 2 && parts[1] != "" {
			switch parts[1] {
			case "digest", "wait", "inspect", "marks", "diff", "prompt-prefix", "barrier":
				return "/v1/cells/" + parts[1]
			}
		}
		return "/v1/cells/item"
	case strings.HasPrefix(path, "/in/"):
		parts := strings.SplitN(strings.TrimPrefix(path, "/in/"), "/", 2)
		sub := ""
		if len(parts) == 2 {
			sub = parts[1]
		}
		switch {
		case sub == "v1/traces":
			return "/in/otlp_traces"
		case sub == "v1/metrics":
			return "/in/otlp_metrics"
		case sub == "v1/logs":
			return "/in/otlp_logs"
		case sub == "csp":
			return "/in/csp"
		case strings.HasPrefix(sub, "chaos"):
			return "/in/chaos"
		default:
			return "/in/hook"
		}
	default:
		return "/other"
	}
}

func (s *Server) routes() {
	s.mux.HandleFunc("/", s.handleRoot)
	s.mux.HandleFunc("/healthz", s.handleHealthz)
	s.mux.HandleFunc("/robots.txt", s.handleRobotsTxt)
	s.mux.HandleFunc("/sitemap.xml", s.handleSitemapXML)
	s.mux.HandleFunc("/llms.txt", s.handleLLMsTxt)
	s.mux.HandleFunc("/.well-known/mcp.json", s.handleMCPWellKnown)
	s.mux.HandleFunc("/.well-known/agent.json", s.handleAgentWellKnown)
	s.mux.HandleFunc("/.well-known/security.txt", s.handleSecurityTxt)
	s.mux.HandleFunc("/openapi.json", s.handleOpenAPI)
	s.mux.Handle("/mcp", s.MCP)

	s.mux.HandleFunc("/v1/whoami", s.handleWhoAmI)
	s.mux.HandleFunc("/v1/analyze/mcp-tools", s.handleAnalyzeMCPTools)
	s.mux.HandleFunc("/v1/wishlist", s.handleWishlistRoot)
	s.mux.HandleFunc("/v1/wishlist/", s.handleWishlistSubroutes)
	s.mux.HandleFunc("/v1/cells", s.handleCellsRoot)
	s.mux.HandleFunc("/v1/cells/", s.handleCellsSubroutes)
	s.mux.HandleFunc("/in/", s.handleIngest)
}

func (s *Server) handleRoot(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		writePlain(w, http.StatusNotFound, "404 not found (see /llms.txt)\n")
		return
	}
	if r.URL.Query().Get("go-get") == "1" {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte(`<meta name="go-import" content="traceflow.nl git https://github.com/MichelGP/traceflow">` + "\n"))
		return
	}
	base := s.baseURL(r)
	if isHumanBrowser(r) {
		writePlain(w, http.StatusNotAcceptable, renderHuman406(base))
		return
	}
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(renderLLMsTxt(base)))
}

func (s *Server) handleHealthz(w http.ResponseWriter, _ *http.Request) {
	writePlain(w, http.StatusOK, fmt.Sprintf("ok active_cells=%d\n", s.Cells.ActiveCount()))
}

func (s *Server) handleLLMsTxt(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(renderLLMsTxt(s.baseURL(r))))
}

func (s *Server) handleMCPWellKnown(w http.ResponseWriter, r *http.Request) {
	writeJSONRaw(w, http.StatusOK, renderMCPDiscoveryJSON(s.baseURL(r)))
}

func (s *Server) handleAgentWellKnown(w http.ResponseWriter, r *http.Request) {
	writeJSONRaw(w, http.StatusOK, renderAgentCardJSON(s.baseURL(r)))
}

func (s *Server) handleOpenAPI(w http.ResponseWriter, r *http.Request) {
	writeJSONRaw(w, http.StatusOK, renderOpenAPIJSON(s.baseURL(r)))
}

func (s *Server) handleSecurityTxt(w http.ResponseWriter, _ *http.Request) {
	writePlain(w, http.StatusOK, renderSecurityTxt())
}

func (s *Server) handleRobotsTxt(w http.ResponseWriter, r *http.Request) {
	writePlain(w, http.StatusOK, renderRobotsTxt(s.baseURL(r)))
}

func (s *Server) handleSitemapXML(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(renderSitemapXML(s.baseURL(r))))
}

func (s *Server) handleWhoAmI(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UTC()
	ip := s.clientIP(r)
	tlsVer, alpn := s.connTLSInfo(r)
	connID := s.connID(r)
	proto := s.clientProto(r)
	skewNote := "none"
	if d := r.Header.Get("Date"); d != "" {
		if parsed, err := http.ParseTime(d); err == nil {
			skewNote = fmt.Sprintf("%dms", parsed.Sub(now).Milliseconds())
		}
	}
	body := fmt.Sprintf(
		"server_utc_nano=%d\nserver_utc_iso=%s\nclient_subnet=%s\nhttp_proto=%s\ntls_version=%s\nalpn=%s\nconn_id=%s\naccept_encoding=%s\ndate_header_skew=%s\n",
		now.UnixNano(), now.Format(time.RFC3339Nano), cell.SubnetKey(ip), proto, tlsVer, alpn, connID,
		emptyOr(r.Header.Get("Accept-Encoding"), "none"), skewNote)
	writePlain(w, http.StatusOK, body)
}

func (s *Server) handleAnalyzeMCPTools(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writePlain(w, http.StatusMethodNotAllowed, "POST MCP tools JSON array or {\"tools\":[...]}\n")
		return
	}
	raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), 1024*1024)
	if err != nil {
		writePlain(w, http.StatusBadRequest, "ERROR: "+err.Error()+"\n")
		return
	}
	report, err := digest.AnalyzeMCPToolsSchema(raw)
	if err != nil {
		writePlain(w, http.StatusBadRequest, "ERROR: "+err.Error()+"\n")
		return
	}
	writePlain(w, http.StatusOK, report)
}

// --- Wishlist & Voting Handlers ---

func (s *Server) handleWishlistRoot(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	switch r.Method {
	case http.MethodGet:
		if strings.Contains(strings.ToLower(r.Header.Get("Accept")), "application/json") {
			writeJSON(w, http.StatusOK, map[string]any{"items": s.Wishlist.ListPublic()})
			return
		}
		writePlain(w, http.StatusOK, s.Wishlist.RenderPublicText(queryInt(r, "limit", 25)))

	case http.MethodPost:
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), 16*1024)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		var req struct {
			Slug       string `json:"slug"`
			Category   string `json:"category"`
			BlindSpot  string `json:"blind_spot"`
			ProposedIO string `json:"proposed_io"`
			CellID     string `json:"cell_id"`
			ReadToken  string `json:"read_token"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON body"})
			return
		}
		now := time.Now().UTC()
		verified := s.isVerifiedCellSession(req.CellID, req.ReadToken, now)
		subnet := cell.SubnetKey(s.clientIP(r))
		fam := selfotel.ClassifyAgentFamily(r.Header.Get("User-Agent"), "")

		view, created, changed, cleanBS, cleanIO, err := s.Wishlist.ProposeOrVote(
			req.Slug, req.Category, req.BlindSpot, req.ProposedIO, subnet, fam, verified, now,
		)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		if changed && s.Telemetry != nil {
			evKind := "vote"
			if created {
				evKind = "propose"
			}
			s.Telemetry.RecordWishlistEvent(evKind, view.Slug, view.Category, fam, cleanBS, cleanIO, verified, view.VerifiedVotes, view.SubnetVotes)
		}
		code := http.StatusOK
		if created {
			code = http.StatusCreated
		}
		writeJSON(w, code, map[string]any{
			"created":          created,
			"vote_counted":     changed,
			"verified_session": verified,
			"item":             view,
		})

	default:
		writePlain(w, http.StatusMethodNotAllowed, "GET or POST /v1/wishlist\n")
	}
}

func (s *Server) handleWishlistSubroutes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rest := strings.TrimPrefix(r.URL.Path, "/v1/wishlist/")

	if rest == "admin" {
		s.handleWishlistAdmin(w, r)
		return
	}

	parts := strings.SplitN(rest, "/", 2)
	if len(parts) != 2 || parts[1] != "vote" || r.Method != http.MethodPost {
		writePlain(w, http.StatusNotFound, "POST /v1/wishlist/{slug}/vote\n")
		return
	}

	slug := parts[0]
	var req struct {
		CellID    string `json:"cell_id"`
		ReadToken string `json:"read_token"`
	}
	if r.ContentLength != 0 {
		raw, _ := io.ReadAll(io.LimitReader(r.Body, 4096))
		_ = json.Unmarshal(raw, &req)
	}
	now := time.Now().UTC()
	verified := s.isVerifiedCellSession(req.CellID, req.ReadToken, now)
	subnet := cell.SubnetKey(s.clientIP(r))
	fam := selfotel.ClassifyAgentFamily(r.Header.Get("User-Agent"), "")

	view, changed, err := s.Wishlist.Vote(slug, subnet, verified, now)
	if err != nil {
		code := http.StatusBadRequest
		if errors.Is(err, wishlist.ErrSlugNotFound) {
			code = http.StatusNotFound
		}
		writeJSON(w, code, map[string]any{"error": err.Error()})
		return
	}
	if changed && s.Telemetry != nil {
		s.Telemetry.RecordWishlistEvent("vote", view.Slug, view.Category, fam, "", "", verified, view.VerifiedVotes, view.SubnetVotes)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"vote_counted":     changed,
		"verified_session": verified,
		"item":             view,
	})
}

func (s *Server) handleWishlistAdmin(w http.ResponseWriter, r *http.Request) {
	tok := extractReadToken(r)
	if s.AdminToken == "" || subtle.ConstantTimeCompare([]byte(s.AdminToken), []byte(tok)) != 1 {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "admin token required"})
		return
	}

	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{"items": s.Wishlist.ListAdmin()})
	case http.MethodPatch:
		raw, err := io.ReadAll(io.LimitReader(r.Body, 8192))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		var body struct {
			Slug            string `json:"slug"`
			Status          string `json:"status"`
			ApprovedSummary string `json:"approved_summary"`
		}
		if err := json.Unmarshal(raw, &body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON"})
			return
		}
		updated, err := s.Wishlist.UpdateAdmin(body.Slug, body.Status, body.ApprovedSummary, time.Now().UTC())
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, updated)
	default:
		writePlain(w, http.StatusMethodNotAllowed, "GET or PATCH /v1/wishlist/admin\n")
	}
}

func (s *Server) isVerifiedCellSession(cellID, readToken string, now time.Time) bool {
	if strings.TrimSpace(cellID) == "" || strings.TrimSpace(readToken) == "" {
		return false
	}
	c, err := s.Cells.GetAuthorized(strings.TrimSpace(cellID), strings.TrimSpace(readToken), now)
	return err == nil && c.CurrentSeq() > 0
}

// --- Cell Lifecycle & Digest Handlers ---

func (s *Server) handleCellsRoot(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writePlain(w, http.StatusMethodNotAllowed, "POST /v1/cells to mint an ephemeral cell\n")
		return
	}
	secret := strings.TrimSpace(r.Header.Get("X-Traceflow-Hmac-Secret"))
	if r.ContentLength != 0 {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 4096))
		if err == nil && len(strings.TrimSpace(string(raw))) > 0 {
			var body struct {
				HMACSecret string `json:"hmac_secret"`
			}
			if json.Unmarshal(raw, &body) == nil && body.HMACSecret != "" {
				secret = body.HMACSecret
			}
		}
	}

	now := time.Now().UTC()
	c, err := s.Cells.Create(s.clientIP(r), secret, now)
	if err != nil {
		code := http.StatusTooManyRequests
		if errors.Is(err, cell.ErrCapacityReached) {
			code = http.StatusServiceUnavailable
		}
		writeJSON(w, code, map[string]any{"error": err.Error()})
		return
	}
	if s.Telemetry != nil {
		s.Telemetry.RecordCellCreated()
	}

	base := s.baseURL(r)
	inBase := fmt.Sprintf("%s/in/%s", base, c.WriteToken)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, map[string]any{
		"cell_id":       c.ID,
		"read_token":    c.ReadToken,
		"write_token":   c.WriteToken,
		"expires_at":    c.ExpiresAt.Format(time.RFC3339),
		"ttl_seconds":   int(c.ExpiresAt.Sub(now).Seconds()),
		"otlp_endpoint": inBase,
		"hook_url":      inBase + "/hook/event",
		"csp_url":       inBase + "/csp",
		"chaos_url":     inBase + "/chaos/default?seq=503,503,200",
		"digest_url":    fmt.Sprintf("%s/v1/cells/%s/digest", base, c.ID),
		"wait_url":      fmt.Sprintf("%s/v1/cells/%s/wait?expect=1&timeout=20", base, c.ID),
	})
}

func (s *Server) handleCellsSubroutes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rest := strings.TrimPrefix(r.URL.Path, "/v1/cells/")
	parts := strings.SplitN(rest, "/", 2)
	cellID := strings.TrimSpace(parts[0])
	action := ""
	if len(parts) == 2 {
		action = parts[1]
	}

	tok := extractReadToken(r)
	now := time.Now().UTC()

	if r.Method == http.MethodDelete && action == "" {
		if err := s.Cells.DeleteAuthorized(cellID, tok); err != nil {
			s.writeCellErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": cellID})
		return
	}

	c, err := s.Cells.GetAuthorized(cellID, tok, now)
	if err != nil {
		s.writeCellErr(w, err)
		return
	}

	switch action {
	case "", "digest":
		maxTok := queryInt(r, "max_tokens", 350)
		afterSeq := uint64(queryInt(r, "after_seq", 0))
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{
			MaxTokens: maxTok,
			AfterSeq:  afterSeq,
		})
		if s.Telemetry != nil {
			s.Telemetry.RecordAnomalies(tags)
		}
		writePlain(w, http.StatusOK, text)

	case "wait":
		timeoutSec := queryInt(r, "timeout", 15)
		if timeoutSec < 1 {
			timeoutSec = 1
		}
		if timeoutSec > 25 {
			timeoutSec = 25
		}
		afterSeq := uint64(queryInt(r, "after_seq", 0))
		expect := uint64(queryInt(r, "expect", 1))
		maxTok := queryInt(r, "max_tokens", 350)

		ctx, cancel := context.WithTimeout(r.Context(), time.Duration(timeoutSec)*time.Second)
		defer cancel()
		_, ok := c.Wait(ctx, afterSeq, expect)
		prefix := "WAIT_SATISFIED\n"
		if !ok {
			prefix = fmt.Sprintf("WAIT_TIMEOUT after %ds\n", timeoutSec)
		}
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{
			MaxTokens: maxTok,
			AfterSeq:  afterSeq,
		})
		if s.Telemetry != nil {
			s.Telemetry.RecordAnomalies(tags)
		}
		writePlain(w, http.StatusOK, prefix+text)

	case "inspect":
		tid := r.URL.Query().Get("trace_id")
		maxTok := queryInt(r, "max_tokens", 400)
		writePlain(w, http.StatusOK, digest.InspectTrace(c.Snapshot(), tid, maxTok))

	case "marks":
		if r.Method != http.MethodPost {
			writePlain(w, http.StatusMethodNotAllowed, "POST /v1/cells/{id}/marks\n")
			return
		}
		name := r.URL.Query().Get("name")
		raw, _ := io.ReadAll(io.LimitReader(r.Body, 2048))
		if len(raw) > 0 {
			var body struct {
				Name string `json:"name"`
			}
			if json.Unmarshal(raw, &body) == nil && body.Name != "" {
				name = body.Name
			}
		}
		mk := c.SetMark(strings.TrimSpace(name), now)
		writeJSON(w, http.StatusCreated, mk)

	case "diff":
		fromMark := r.URL.Query().Get("from")
		toMark := r.URL.Query().Get("to")
		text, verdict := digest.BuildDiffWithVerdict(c.Snapshot(), fromMark, toMark)
		if s.Telemetry != nil && verdict != "" {
			s.Telemetry.RecordDiffVerdict(verdict)
		}
		writePlain(w, http.StatusOK, text)

	case "prompt-prefix":
		if r.Method != http.MethodPost {
			writePlain(w, http.StatusMethodNotAllowed, "POST /v1/cells/{id}/prompt-prefix\n")
			return
		}
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), 512*1024)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "ERROR: "+err.Error()+"\n")
			return
		}
		var body struct {
			Prompt      string   `json:"prompt"`
			ChunkHashes []string `json:"chunk_hashes"`
			ChunkChars  int      `json:"chunk_chars"`
		}
		if json.Unmarshal(raw, &body) != nil {
			body.Prompt = string(raw)
		}
		run := c.RecordPromptRun(body.Prompt, body.ChunkHashes, body.ChunkChars, now)
		text, tags := digest.BuildWithFindings(c.Snapshot(), digest.Options{MaxTokens: 250})
		if s.Telemetry != nil {
			s.Telemetry.RecordAnomalies(tags)
		}
		writePlain(w, http.StatusOK, fmt.Sprintf("PROMPT_PREFIX_RECORDED run=#%d chunks=%d\n%s",
			run.RunIndex, len(run.ChunkHashes), text))

	case "barrier":
		if r.Method != http.MethodPost {
			writePlain(w, http.StatusMethodNotAllowed, "POST /v1/cells/{id}/barrier?name=race1&parties=2\n")
			return
		}
		name := r.URL.Query().Get("name")
		parties := queryInt(r, "parties", 2)
		timeoutSec := queryInt(r, "timeout", 10)
		if timeoutSec > 15 {
			timeoutSec = 15
		}
		ctx, cancel := context.WithTimeout(r.Context(), time.Duration(timeoutSec)*time.Second)
		defer cancel()
		released, spreadUs, berr := c.ArriveBarrier(ctx, name, parties)
		if berr != nil || !released {
			writeJSON(w, http.StatusGatewayTimeout, map[string]any{"released": false, "error": "barrier_timeout"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"released":          true,
			"barrier":           name,
			"parties":           parties,
			"arrival_spread_us": spreadUs,
			"released_utc_nano": time.Now().UTC().UnixNano(),
		})

	default:
		writePlain(w, http.StatusNotFound, "unknown cell endpoint\n")
	}
}

func (s *Server) handleIngest(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Content-Encoding, traceparent, baggage, Authorization, Stripe-Signature, X-Hub-Signature-256, X-Traceflow-Signature, Idempotency-Key, Last-Event-ID")
		w.WriteHeader(http.StatusNoContent)
		return
	}

	rest := strings.TrimPrefix(r.URL.Path, "/in/")
	parts := strings.SplitN(rest, "/", 2)
	writeToken := strings.TrimSpace(parts[0])
	subpath := ""
	if len(parts) == 2 {
		subpath = parts[1]
	}

	now := time.Now().UTC()
	c, err := s.Cells.GetByWriteToken(writeToken, now)
	if err != nil {
		writePlain(w, http.StatusNotFound, "cell write_token not found or expired\n")
		return
	}

	connID := s.connID(r)
	proto := s.clientProto(r)
	tlsVer, alpn := s.connTLSInfo(r)

	switch {
	case subpath == "v1/traces":
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), otlp.MaxDecompressedBytes)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp read error: "+err.Error()+"\n")
			return
		}
		spans, err := otlp.DecodeTraces(raw, r.Header.Get("Content-Type"), now, connID)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp traces decode error: "+err.Error()+"\n")
			return
		}
		c.AddSpans(spans, connID, proto)
		writeOTLPOK(w, r.Header.Get("Content-Type"))

	case subpath == "v1/metrics":
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), otlp.MaxDecompressedBytes)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp read error: "+err.Error()+"\n")
			return
		}
		obs, err := otlp.DecodeMetrics(raw, r.Header.Get("Content-Type"))
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp metrics decode error: "+err.Error()+"\n")
			return
		}
		c.AddMetrics(obs, connID, proto)
		writeOTLPOK(w, r.Header.Get("Content-Type"))

	case subpath == "v1/logs":
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), otlp.MaxDecompressedBytes)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp read error: "+err.Error()+"\n")
			return
		}
		logs, err := otlp.DecodeLogs(raw, r.Header.Get("Content-Type"), now)
		if err != nil {
			writePlain(w, http.StatusBadRequest, "otlp logs decode error: "+err.Error()+"\n")
			return
		}
		c.AddLogs(logs, connID, proto)
		writeOTLPOK(w, r.Header.Get("Content-Type"))

	case subpath == "csp" || strings.Contains(strings.ToLower(r.Header.Get("Content-Type")), "csp-report"):
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), 256*1024)
		if err != nil {
			writePlain(w, http.StatusBadRequest, err.Error()+"\n")
			return
		}
		items := cell.ParseCSPReports(raw)
		c.AddCSPViolations(items, connID, proto)
		w.WriteHeader(http.StatusNoContent)

	case strings.HasPrefix(subpath, "chaos"):
		key := strings.TrimPrefix(strings.TrimPrefix(subpath, "chaos"), "/")
		if key == "" {
			key = "default"
		}
		s.Chaos.ServeChaos(w, r, c, key, connID)

	default:
		raw, err := otlp.ReadBody(r.Body, r.Header.Get("Content-Encoding"), 64*1024)
		if err != nil {
			writePlain(w, http.StatusRequestEntityTooLarge, err.Error()+"\n")
			return
		}
		hookPath := "/" + subpath
		ev, challenge := cell.AnalyzeWebhook(r.Method, hookPath, r.URL.RawQuery, r.Header, raw, c.HMACSecret, connID, tlsVer, alpn, now)
		seq := c.AddHook(ev, proto)
		if challenge != "" {
			writePlain(w, http.StatusOK, challenge)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "seq": seq})
	}
}

func writeOTLPOK(w http.ResponseWriter, reqContentType string) {
	if strings.Contains(strings.ToLower(reqContentType), "protobuf") {
		w.Header().Set("Content-Type", "application/x-protobuf")
		w.WriteHeader(http.StatusOK)
		return
	}
	writeJSONRaw(w, http.StatusOK, "{}\n")
}

func (s *Server) writeCellErr(w http.ResponseWriter, err error) {
	if errors.Is(err, cell.ErrUnauthorized) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]any{"error": err.Error()})
}

func extractReadToken(r *http.Request) string {
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	if t := strings.TrimSpace(r.Header.Get("X-Traceflow-Token")); t != "" {
		return t
	}
	return strings.TrimSpace(r.URL.Query().Get("token"))
}

func (s *Server) baseURL(r *http.Request) string {
	if s.PublicURL != "" {
		return s.PublicURL
	}
	scheme := "http"
	if r.TLS != nil || (s.isFromLoopback(r) && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")) {
		scheme = "https"
	}
	host := r.Host
	if host == "" {
		host = "traceflow.nl"
	}
	return scheme + "://" + host
}

func (s *Server) clientIP(r *http.Request) string {
	if s.isFromLoopback(r) {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			first := strings.TrimSpace(strings.Split(xff, ",")[0])
			if first != "" {
				return first
			}
		}
	}
	return r.RemoteAddr
}

func (s *Server) clientProto(r *http.Request) string {
	if s.isFromLoopback(r) {
		if p := strings.TrimSpace(r.Header.Get("X-Traceflow-Client-Proto")); p != "" {
			return p
		}
	}
	return r.Proto
}

func (s *Server) connID(r *http.Request) string {
	raw := ""
	if s.isFromLoopback(r) {
		raw = strings.TrimSpace(r.Header.Get("X-Traceflow-Conn-Id"))
	}
	if raw == "" {
		if v, ok := r.Context().Value(connIDKey{}).(string); ok && v != "" {
			return v
		}
		raw = r.RemoteAddr
	}
	sum := sha256.Sum256([]byte(raw))
	return "conn_" + hex.EncodeToString(sum[:5])
}

func (s *Server) connTLSInfo(r *http.Request) (version, alpn string) {
	if s.isFromLoopback(r) {
		v := strings.TrimSpace(r.Header.Get("X-Traceflow-TLS-Version"))
		a := strings.TrimSpace(r.Header.Get("X-Traceflow-ALPN"))
		if v != "" || a != "" {
			return emptyOr(v, "unknown"), emptyOr(a, "unknown")
		}
	}
	if r.TLS == nil {
		return "none", "none"
	}
	switch r.TLS.Version {
	case tls.VersionTLS13:
		version = "TLS1.3"
	case tls.VersionTLS12:
		version = "TLS1.2"
	default:
		version = fmt.Sprintf("0x%x", r.TLS.Version)
	}
	alpn = emptyOr(r.TLS.NegotiatedProtocol, "http/1.1")
	return version, alpn
}

func (s *Server) isFromLoopback(r *http.Request) bool {
	if !s.TrustLoopback {
		return false
	}
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	ip := net.ParseIP(host)
	return ip != nil && (ip.IsLoopback() || ip.IsPrivate())
}

func queryInt(r *http.Request, key string, def int) int {
	if n, err := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get(key))); err == nil {
		return n
	}
	return def
}

func emptyOr(s, fallback string) string {
	if strings.TrimSpace(s) == "" {
		return fallback
	}
	return s
}

func writePlain(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}

func writeJSONRaw(w http.ResponseWriter, status int, raw string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(raw))
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
