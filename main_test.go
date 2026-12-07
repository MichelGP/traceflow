package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func setupEmbeddedServer(t *testing.T) (http.Handler, *PatchStore, *ScoreStore) {
	t.Helper()
	webFS, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		t.Fatalf("fs.Sub: %v", err)
	}
	root := t.TempDir()
	pStore, err := NewPatchStore(filepath.Join(root, "patches"))
	if err != nil {
		t.Fatalf("NewPatchStore: %v", err)
	}
	sStore, err := NewScoreStore(filepath.Join(root, "scores"))
	if err != nil {
		t.Fatalf("NewScoreStore: %v", err)
	}
	nStore, err := NewNameStore(filepath.Join(root, "names.json"))
	if err != nil {
		t.Fatalf("NewNameStore: %v", err)
	}
	tel := NewTelemetryExporter(TelemetryConfig{})
	return newServerWithStores(webFS, pStore, sStore, nStore, tel), pStore, sStore
}

func TestHealthAndEmbeddedArcadeAssets(t *testing.T) {
	h, _, _ := setupEmbeddedServer(t)

	for _, endpoint := range []string{"/healthz", "/api/health"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, endpoint, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200", endpoint, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), `"traceflow-arcade"`) {
			t.Fatalf("%s unexpected body: %s", endpoint, rec.Body.String())
		}
	}

	staticPaths := []struct {
		path string
		want string
	}{
		// 4x4 Arcade + Desktop launcher
		{"/", "TRACEFLOW ARCADE"},
		{"/plaza.css", ".desktop-grid"},
		{"/js/games.js", "saucer-zap"},
		{"/js/player.js", "randomPlayerName"},
		{"/js/ios-audio.js", "unlockIOSAudio"},
		{"/js/silence.wav", "WAVE"},
		{"/js/plaza.js", "drawOverdrivePreview"},
		{"/js/telemetry.js", "trackEvent"},
		// SEO, AI/LLM discovery, Favicon & iPhone Home Screen App Icons
		{"/robots.txt", "https://traceflow.nl/sitemap.xml"},
		{"/sitemap.xml", "https://traceflow.nl/games/cyber-chess/"},
		{"/llms.txt", "Traceflow Arcade"},
		{"/llms-full.txt", "Neon Pinball"},
		{"/site.webmanifest", "apple-touch-icon.png"},
		{"/favicon.svg", "<svg"},
		{"/favicon.ico", ""},
		{"/apple-touch-icon.png", "PNG"},
		{"/icon-192.png", "PNG"},
		{"/icon-512.png", "PNG"},
		{"/og-card.png", "PNG"},
		// Slot 01: Orbital Synth
		{"/games/orbital-synth/", "ORBITAL SYNTH"},
		{"/games/orbital-synth/styles.css", "100dvh"},
		{"/games/orbital-synth/js/app.js", "OrbitalApp"},
		{"/games/orbital-synth/js/audio.js", "SynthEngine"},
		{"/games/orbital-synth/js/tap-worklet.js", "orbital-tap-processor"},
		{"/games/orbital-synth/js/physics.js", "OrbitalWorld"},
		{"/games/orbital-synth/js/renderer.js", "OrbitalRenderer"},
		{"/games/orbital-synth/js/presets.js", "PRESETS"},
		{"/games/orbital-synth/js/puzzles.js", "PUZZLES"},
		{"/games/orbital-synth/js/storage.js", "PatchStorage"},
		// Slot 02: Core Breaker
		{"/games/core-breaker/", "CORE BREAKER"},
		{"/games/core-breaker/styles.css", ".thumb-pad"},
		{"/games/core-breaker/js/game.js", "CoreBreakerGame"},
		{"/games/core-breaker/js/levels.js", "SECTORS"},
		{"/games/core-breaker/js/audio.js", "ArcadeAudio"},
		// Slot 03: Neon Bastion
		{"/games/neon-bastion/", "NEON BASTION"},
		{"/games/neon-bastion/styles.css", ".build-dock"},
		{"/games/neon-bastion/js/game.js", "NeonBastionGame"},
		{"/games/neon-bastion/js/waves.js", "TOWER_DEFS"},
		{"/games/neon-bastion/js/audio.js", "BastionAudio"},
		// Slot 04: Pulse Snake
		{"/games/pulse-snake/", "PULSE SNAKE"},
		{"/games/pulse-snake/styles.css", ".dpad"},
		{"/games/pulse-snake/js/game.js", "PulseSnakeGame"},
		{"/games/pulse-snake/js/audio.js", "SnakeAudio"},
		// Slot 05: Out of the Box
		{"/games/out-of-the-box/", "OUT OF THE BOX"},
		{"/games/out-of-the-box/styles.css", ".toy-dock"},
		{"/games/out-of-the-box/js/game.js", "OutOfTheBoxGame"},
		{"/games/out-of-the-box/js/audio.js", "CatAudio"},
		// Slot 06: Dark Matter
		{"/games/dark-matter/", "DARK MATTER"},
		{"/games/dark-matter/styles.css", ".pulse-btn"},
		{"/games/dark-matter/js/game.js", "DarkMatterGame"},
		{"/games/dark-matter/js/audio.js", "DarkMatterAudio"},
		// Slot 06: Neon Sling
		{"/games/neon-sling/", "Neon Sling"},
		{"/games/neon-sling/styles.css", ".sling-shell"},
		{"/games/neon-sling/js/audio.js", "SlingAudio"},
		{"/games/neon-sling/js/game.js", "NeonSlingGame"},
		// Slot 07: Saucer Zap
		{"/games/saucer-zap/", "SAUCER ZAP"},
		{"/games/saucer-zap/styles.css", ".zap-shell"},
		{"/games/saucer-zap/js/audio.js", "SaucerAudio"},
		{"/games/saucer-zap/js/game.js", "SaucerZapGame"},
		// Slot 08: Tilt Core
		{"/games/tilt-core/", "TILT CORE"},
		{"/games/tilt-core/styles.css", ".tilt-shell"},
		{"/games/tilt-core/js/audio.js", "TiltAudio"},
		{"/games/tilt-core/js/levels.js", "LEVELS"},
		{"/games/tilt-core/js/game.js", "TiltCoreGame"},
		// Slot 09: Cyber Chess
		{"/games/cyber-chess/", "CYBER CHESS"},
		{"/games/cyber-chess/styles.css", ".chess-shell"},
		{"/games/cyber-chess/js/engine.js", "ChessEngine"},
		{"/games/cyber-chess/js/ai.js", "chooseBestMove"},
		{"/games/cyber-chess/js/ai-worker.js", "chooseBestMove"},
		{"/games/cyber-chess/js/pieces.js", "PieceSpriteCache"},
		{"/games/cyber-chess/js/audio.js", "ChessAudio"},
		{"/games/cyber-chess/js/net.js", "RoomPoller"},
		{"/games/cyber-chess/js/game.js", "CyberChessGame"},
		// Slot 10: Neon Pinball
		{"/games/neon-pinball/", "NEON PINBALL"},
		{"/games/neon-pinball/styles.css", ".pinball-shell"},
		{"/games/neon-pinball/js/table.js", "createCyberGridTable"},
		{"/games/neon-pinball/js/physics.js", "PinballPhysics"},
		{"/games/neon-pinball/js/audio.js", "PinballAudio"},
		{"/games/neon-pinball/js/game.js", "NeonPinballGame"},
		// Desktop Edition: Neon Bastion: Overdrive
		{"/games/neon-bastion-desktop/", "NEON BASTION: OVERDRIVE"},
		{"/games/neon-bastion-desktop/styles.css", ".nuke-btn"},
		{"/games/neon-bastion-desktop/js/audio.js", "OverdriveAudio"},
		{"/games/neon-bastion-desktop/js/waves.js", "STREAK_TIERS"},
		{"/games/neon-bastion-desktop/js/game.js", "NeonBastionOverdrive"},
	}

	for _, tc := range staticPaths {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d, want 200", tc.path, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), tc.want) {
			t.Fatalf("GET %s body missing %q", tc.path, tc.want)
		}
		if strings.HasSuffix(tc.path, ".js") {
			if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "javascript") {
				t.Fatalf("GET %s content-type = %q, want javascript", tc.path, ct)
			}
		}
		if tc.path == "/favicon.svg" {
			if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "image/svg+xml") {
				t.Fatalf("GET %s content-type = %q, want image/svg+xml", tc.path, ct)
			}
		}
		if tc.path == "/site.webmanifest" {
			if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "manifest+json") {
				t.Fatalf("GET %s content-type = %q, want manifest+json", tc.path, ct)
			}
		}
		if tc.path == "/sitemap.xml" {
			if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "xml") {
				t.Fatalf("GET %s content-type = %q, want xml", tc.path, ct)
			}
		}
	}
}

func TestPatchCRUDAndConcurrency(t *testing.T) {
	h, _, _ := setupEmbeddedServer(t)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/patches", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d", rec.Code)
	}

	body := `{"name":"Solar Jam 1","data":{"bpm":118,"elements":[{"type":"well","x":400,"y":300}]}}`
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(body)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			payload := fmt.Sprintf(`{"name":"Parallel %d","data":{"bpm":%d}}`, n, 100+n)
			r := httptest.NewRecorder()
			h.ServeHTTP(r, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(payload)))
			if r.Code != http.StatusCreated && r.Code != http.StatusOK {
				t.Errorf("concurrent post %d status = %d", n, r.Code)
			}
			lr := httptest.NewRecorder()
			h.ServeHTTP(lr, httptest.NewRequest(http.MethodGet, "/api/patches", nil))
			if lr.Code != http.StatusOK {
				t.Errorf("concurrent list status = %d", lr.Code)
			}
		}(i)
	}
	wg.Wait()

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/patches/solar-jam-1", nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want 204", rec.Code)
	}
}

func TestPatchValidationCapAndTraversalProtection(t *testing.T) {
	h, store, _ := setupEmbeddedServer(t)
	store.maxPatches = 2

	for _, p := range []string{"/api/patches/..%2Fetc%2Fpasswd", "/api/patches/bad.id", "/api/patches/UPPER"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code == http.StatusOK {
			t.Fatalf("path %q must not succeed", p)
		}
	}

	huge := bytes.Repeat([]byte("a"), maxPatchBodyBytes+100)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", bytes.NewReader(huge)))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized status = %d, want 413", rec.Code)
	}

	for i := 1; i <= 2; i++ {
		r := httptest.NewRecorder()
		h.ServeHTTP(r, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(fmt.Sprintf(`{"name":"Cap %d","data":{}}`, i))))
		if r.Code != http.StatusCreated {
			t.Fatalf("cap fill %d status = %d", i, r.Code)
		}
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(`{"name":"Cap 3","data":{}}`)))
	if rec.Code != http.StatusInsufficientStorage {
		t.Fatalf("cap overflow status = %d, want 507", rec.Code)
	}
}

func TestScoresLeaderboardAndValidation(t *testing.T) {
	h, _, _ := setupEmbeddedServer(t)

	// Empty leaderboard initially
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/scores/core-breaker", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("get scores status = %d", rec.Code)
	}

	// Submit 12 scores concurrently and confirm top 10 sorted descending
	var wg sync.WaitGroup
	for i := 1; i <= 12; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			body := fmt.Sprintf(`{"name":"Pilot%d","score":%d,"sector":%d}`, n, n*1000, (n%8)+1)
			r := httptest.NewRecorder()
			h.ServeHTTP(r, httptest.NewRequest(http.MethodPost, "/api/scores/core-breaker", strings.NewReader(body)))
			if r.Code != http.StatusCreated {
				t.Errorf("post score %d status = %d", n, r.Code)
			}
		}(i)
	}
	wg.Wait()

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/scores/core-breaker", nil))
	var resp struct {
		Scores []ScoreEntry `json:"scores"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Scores) != maxScoresPerGame {
		t.Fatalf("expected %d top scores, got %d", maxScoresPerGame, len(resp.Scores))
	}
	if resp.Scores[0].Score != 12000 || resp.Scores[9].Score != 3000 {
		t.Fatalf("unexpected score order: top=%d bottom=%d", resp.Scores[0].Score, resp.Scores[9].Score)
	}

	// Global scoreboard endpoint aggregates all game boards
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/scores", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("get all scores status = %d", rec.Code)
	}
	var allResp struct {
		Boards map[string][]ScoreEntry `json:"boards"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &allResp); err != nil {
		t.Fatal(err)
	}
	if got := len(allResp.Boards["core-breaker"]); got != maxScoresPerGame {
		t.Fatalf("global board core-breaker len = %d, want %d", got, maxScoresPerGame)
	}

	// Invalid slug / bad score / missing name rejected
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/scores/..%2Fbad", strings.NewReader(`{"name":"A","score":100}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("traversal score slug status = %d, want 400", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/scores/core-breaker", strings.NewReader(`{"name":"A","score":-5}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("negative score status = %d, want 400", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/scores/core-breaker", strings.NewReader(`{"name":"   ","score":500}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("blank name status = %d, want 400", rec.Code)
	}
}

func TestTelemetryEndpointAndOTLPFlush(t *testing.T) {
	var mu sync.Mutex
	gotPaths := map[string]int{}
	var metricsPayload string
	collector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var buf bytes.Buffer
		_, _ = buf.ReadFrom(r.Body)
		mu.Lock()
		gotPaths[r.URL.Path]++
		if r.URL.Path == "/v1/metrics" {
			metricsPayload = buf.String()
		}
		mu.Unlock()
		w.WriteHeader(http.StatusOK)
	}))
	defer collector.Close()

	webFS, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	pStore, _ := NewPatchStore(filepath.Join(root, "patches"))
	sStore, _ := NewScoreStore(filepath.Join(root, "scores"))
	nStore, _ := NewNameStore(filepath.Join(root, "names.json"))
	_, _ = sStore.Add("saucer-zap", ScoreEntry{Name: "Ace", Score: 4200, Sector: 3})
	tel := NewTelemetryExporter(TelemetryConfig{
		Endpoint:       collector.URL,
		ServiceName:    "traceflow-arcade",
		Version:        "test",
		Environment:    "test",
		FlushInterval:  60 * 1e9,
		PatchCountFn:   pStore.TotalPatches,
		ScoreCountFn:   sStore.TotalEntries,
		ScoresByGameFn: sStore.CountsByGame,
	})
	defer tel.Close()
	h := newServerWithStores(webFS, pStore, sStore, nStore, tel)

	// Valid gameplay popularity beacons: visit, start, heartbeat, gameover
	for _, body := range []string{
		`{"game":"saucer-zap","event":"visit","device":"mobile","platform":"ios","sessionId":"sess-abc1"}`,
		`{"game":"saucer-zap","event":"start","device":"mobile","platform":"ios","sessionId":"sess-abc1"}`,
		`{"game":"saucer-zap","event":"heartbeat","device":"mobile","platform":"ios","sessionId":"sess-abc1","durationMs":30000}`,
		`{"game":"saucer-zap","event":"gameover","device":"mobile","platform":"ios","sessionId":"sess-abc1","score":4200,"sector":3,"durationMs":42000}`,
	} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(body)))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("telemetry beacon status = %d, want 204 (body=%s)", rec.Code, body)
		}
	}

	// Invalid event rejected
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(`{"game":"dark-matter","event":"bogus"}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid telemetry event status = %d, want 400", rec.Code)
	}

	if err := tel.FlushNow(context.Background()); err != nil {
		t.Fatalf("FlushNow: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, p := range []string{"/v1/metrics", "/v1/traces", "/v1/logs"} {
		if gotPaths[p] < 1 {
			t.Fatalf("expected OTLP POST to %s, got map=%v", p, gotPaths)
		}
	}
	for _, wantMetric := range []string{
		"arcade.game.events",
		"arcade.game.playtime_seconds",
		"arcade.game.run_duration_seconds",
		"arcade.game.sessions",
		"arcade.game.active_players",
		"arcade.game.high_score",
		"arcade.storage.scores_by_game",
	} {
		if !strings.Contains(metricsPayload, wantMetric) {
			t.Fatalf("OTLP metrics payload missing %q", wantMetric)
		}
	}
}

func TestNameClaimingAndScoreVerification(t *testing.T) {
	h, _, _ := setupEmbeddedServer(t)

	// 1. Check unclaimed tag status
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/names/StyleX", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status check = %d, want 200", rec.Code)
	}
	var statusResp struct {
		Name    string `json:"name"`
		Claimed bool   `json:"claimed"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &statusResp); err != nil {
		t.Fatal(err)
	}
	if statusResp.Claimed {
		t.Fatalf("expected StyleX unclaimed initially")
	}

	// 2. Claim tag (zero-account 1-tap)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/names/claim", strings.NewReader(`{"name":"StyleX"}`)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("claim status = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
	var claimResp struct {
		Name  string `json:"name"`
		Token string `json:"token"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &claimResp); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(claimResp.Token, "TF-") || len(claimResp.Token) != 17 {
		t.Fatalf("unexpected token format: %q", claimResp.Token)
	}

	// 3. Duplicate claim (different case, no token) rejected with 409
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/names/claim", strings.NewReader(`{"name":"stylex"}`)))
	if rec.Code != http.StatusConflict {
		t.Fatalf("duplicate claim status = %d, want 409", rec.Code)
	}

	// 4. Verify link code (valid -> 200, invalid -> 401)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/names/verify", strings.NewReader(fmt.Sprintf(`{"name":"stylex","token":%q}`, claimResp.Token))))
	if rec.Code != http.StatusOK {
		t.Fatalf("verify valid status = %d, want 200 (body=%s)", rec.Code, rec.Body.String())
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/names/verify", strings.NewReader(`{"name":"StyleX","token":"TF-0000-0000-0000"}`)))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("verify invalid status = %d, want 401", rec.Code)
	}

	// 5. Score submission under claimed tag without token rejected with 403
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/scores/tilt-core", strings.NewReader(`{"name":"stylex","score":1500,"sector":3}`)))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("impersonated score status = %d, want 403", rec.Code)
	}

	// 6. Score submission with valid token succeeds (201) and marks entry verified:true
	validScoreBody := fmt.Sprintf(`{"name":"stylex","score":2850,"sector":5,"claimToken":%q}`, claimResp.Token)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/scores/tilt-core", strings.NewReader(validScoreBody)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("verified score status = %d, want 201 (body=%s)", rec.Code, rec.Body.String())
	}
	var scoreResp struct {
		Scores []ScoreEntry `json:"scores"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &scoreResp); err != nil {
		t.Fatal(err)
	}
	if len(scoreResp.Scores) != 1 || !scoreResp.Scores[0].Verified || scoreResp.Scores[0].Name != "StyleX" {
		t.Fatalf("expected verified canonical StyleX score, got %+v", scoreResp.Scores)
	}
}

func TestChessMultiplayerRoomsLifecycle(t *testing.T) {
	h, _, _ := setupEmbeddedServer(t)

	// 1. Host creates a live room as White with 5+3 clock
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms", strings.NewReader(`{"name":"StyleX","side":"w","timeControl":"5+3"}`)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create room status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var created struct {
		Room      ChessRoomSnapshot `json:"room"`
		Color     string            `json:"color"`
		SeatToken string            `json:"seatToken"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if len(created.Room.Code) != 6 || created.Color != "w" || created.SeatToken == "" {
		t.Fatalf("unexpected room create resp: %+v", created)
	}
	code := created.Room.Code

	// 2. Guest joins using 6-char Join Key
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/join", strings.NewReader(`{"name":"Rival"}`)))
	if rec.Code != http.StatusOK {
		t.Fatalf("join room status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var joined struct {
		Room      ChessRoomSnapshot `json:"room"`
		Color     string            `json:"color"`
		SeatToken string            `json:"seatToken"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &joined); err != nil {
		t.Fatal(err)
	}
	if joined.Color != "b" || joined.Room.Status != "playing" {
		t.Fatalf("expected guest=b playing, got %+v", joined)
	}

	// 3. Third player rejected with 409
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/join", strings.NewReader(`{"name":"Spectator"}`)))
	if rec.Code != http.StatusConflict {
		t.Fatalf("3rd player join status = %d, want 409", rec.Code)
	}

	// 4. Guest starts long-poll waiting for seq > joined.Room.Seq, while White plays e2->e4
	pollDone := make(chan ChessRoomSnapshot, 1)
	go func() {
		req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/chess/rooms/%s?since=%d", code, joined.Room.Seq), nil)
		req.Header.Set("X-Seat-Token", joined.SeatToken)
		r := httptest.NewRecorder()
		h.ServeHTTP(r, req)
		var out struct {
			Room ChessRoomSnapshot `json:"room"`
		}
		_ = json.Unmarshal(r.Body.Bytes(), &out)
		pollDone <- out.Room
	}()

	// Wrong turn (Black trying to move first) -> 409
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/move",
		strings.NewReader(fmt.Sprintf(`{"seatToken":%q,"from":"e7","to":"e5","san":"e5"}`, joined.SeatToken))))
	if rec.Code != http.StatusConflict {
		t.Fatalf("out-of-turn move status = %d, want 409", rec.Code)
	}

	// Invalid seat token -> 403
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/move",
		strings.NewReader(`{"seatToken":"bogus","from":"e2","to":"e4","san":"e4"}`)))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("bad seat token move status = %d, want 403", rec.Code)
	}

	// White plays e2->e4 -> wakes up Guest's long-poll immediately!
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/move",
		strings.NewReader(fmt.Sprintf(`{"seatToken":%q,"from":"e2","to":"e4","san":"e4"}`, created.SeatToken))))
	if rec.Code != http.StatusOK {
		t.Fatalf("white move status = %d, body = %s", rec.Code, rec.Body.String())
	}

	polled := <-pollDone
	if len(polled.Moves) != 1 || polled.Moves[0].From != "e2" || polled.Moves[0].To != "e4" || polled.MyColor != "b" {
		t.Fatalf("unexpected long-poll snapshot: %+v", polled)
	}

	// 5. White resigns -> Black gets 1.0 point, then both players accept Rematch -> colors swap!
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/action",
		strings.NewReader(fmt.Sprintf(`{"seatToken":%q,"action":"resign"}`, created.SeatToken))))
	if rec.Code != http.StatusOK {
		t.Fatalf("resign status = %d", rec.Code)
	}
	for _, tok := range []string{created.SeatToken, joined.SeatToken} {
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/chess/rooms/"+code+"/action",
			strings.NewReader(fmt.Sprintf(`{"seatToken":%q,"action":"rematch"}`, tok))))
		if rec.Code != http.StatusOK {
			t.Fatalf("rematch status = %d", rec.Code)
		}
	}
	var rematchOut struct {
		Room ChessRoomSnapshot `json:"room"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &rematchOut); err != nil {
		t.Fatal(err)
	}
	if rematchOut.Room.Status != "playing" || len(rematchOut.Room.Moves) != 0 || rematchOut.Room.MyColor != "w" || rematchOut.Room.White.Score != 1 {
		t.Fatalf("expected swapped rematch with score preserved, got %+v", rematchOut.Room)
	}
}
