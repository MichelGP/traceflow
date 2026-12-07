package main

import (
	"bytes"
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
	return newServerWithStores(webFS, pStore, sStore), pStore, sStore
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
		// 4x4 Arcade launcher
		{"/", "TRACEFLOW ARCADE"},
		{"/plaza.css", ".arcade-grid"},
		{"/js/games.js", "core-breaker"},
		{"/js/plaza.js", "drawBreakerPreview"},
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
