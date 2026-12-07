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

func setupEmbeddedServer(t *testing.T) (http.Handler, *PatchStore) {
	t.Helper()
	webFS, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		t.Fatalf("fs.Sub: %v", err)
	}
	store, err := NewPatchStore(filepath.Join(t.TempDir(), "patches"))
	if err != nil {
		t.Fatalf("NewPatchStore: %v", err)
	}
	return newServerWithStore(webFS, store), store
}

func TestHealthAndEmbeddedStaticAssets(t *testing.T) {
	h, _ := setupEmbeddedServer(t)

	for _, endpoint := range []string{"/healthz", "/api/health"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, endpoint, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200", endpoint, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), `"orbital-synth"`) {
			t.Fatalf("%s unexpected body: %s", endpoint, rec.Body.String())
		}
	}

	staticPaths := []struct {
		path string
		want string
	}{
		{"/", "Orbital Synth"},
		{"/styles.css", "--bg-deep"},
		{"/js/app.js", "OrbitalApp"},
		{"/js/audio.js", "SynthEngine"},
		{"/js/tap-worklet.js", "orbital-tap-processor"},
		{"/js/physics.js", "OrbitalWorld"},
		{"/js/renderer.js", "OrbitalRenderer"},
		{"/js/presets.js", "PRESETS"},
		{"/js/puzzles.js", "PUZZLES"},
		{"/js/storage.js", "PatchStorage"},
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
	h, _ := setupEmbeddedServer(t)

	// Empty list initially.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/patches", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d", rec.Code)
	}
	var listResp struct {
		Patches []Patch `json:"patches"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &listResp); err != nil {
		t.Fatal(err)
	}
	if len(listResp.Patches) != 0 {
		t.Fatalf("expected 0 patches, got %d", len(listResp.Patches))
	}

	// Create patch.
	body := `{"name":"Solar Jam 1","data":{"bpm":118,"elements":[{"type":"well","x":400,"y":300}]}}`
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(body)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("create status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var created Patch
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.ID != "solar-jam-1" {
		t.Fatalf("created ID = %q, want solar-jam-1", created.ID)
	}

	// Update existing patch returns 200.
	updateBody := `{"id":"solar-jam-1","name":"Solar Jam 1 Rev2","data":{"bpm":124,"elements":[]}}`
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(updateBody)))
	if rec.Code != http.StatusOK {
		t.Fatalf("update status = %d, want 200", rec.Code)
	}

	// Concurrent reads and writes under -race.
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

	// Delete patch.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/api/patches/solar-jam-1", nil))
	if rec.Code != http.StatusNoContent {
		t.Fatalf("delete status = %d, want 204", rec.Code)
	}

	// Deleted patch returns 404.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/patches/solar-jam-1", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("get deleted status = %d, want 404", rec.Code)
	}
}

func TestPatchValidationCapAndTraversalProtection(t *testing.T) {
	h, store := setupEmbeddedServer(t)
	store.maxPatches = 2

	badPaths := []string{
		"/api/patches/..%2Fetc%2Fpasswd",
		"/api/patches/../secret",
		"/api/patches/bad.id",
		"/api/patches/UPPERCASE",
		"/api/patches/a/b",
	}
	for _, p := range badPaths {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code == http.StatusOK {
			t.Fatalf("path %q must not succeed", p)
		}
	}

	// Missing name.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(`{"name":"  ","data":{}}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("empty name status = %d, want 400", rec.Code)
	}

	// Traversal ID in body.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(`{"id":"../oops","name":"Bad","data":{}}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("traversal id status = %d, want 400", rec.Code)
	}

	// Oversized payload.
	huge := bytes.Repeat([]byte("a"), maxPatchBodyBytes+100)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", bytes.NewReader(huge)))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized status = %d, want 413", rec.Code)
	}

	// Bounded patch cap enforcement.
	for i := 1; i <= 2; i++ {
		r := httptest.NewRecorder()
		h.ServeHTTP(r, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(fmt.Sprintf(`{"name":"Cap %d","data":{}}`, i))))
		if r.Code != http.StatusCreated {
			t.Fatalf("cap fill %d status = %d, want 201", i, r.Code)
		}
	}
	// Third new patch is rejected with 507.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(`{"name":"Cap 3","data":{}}`)))
	if rec.Code != http.StatusInsufficientStorage {
		t.Fatalf("cap overflow status = %d, want 507", rec.Code)
	}
	// Updating an existing patch still works at cap.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/patches", strings.NewReader(`{"id":"cap-1","name":"Cap 1 Updated","data":{"bpm":130}}`)))
	if rec.Code != http.StatusOK {
		t.Fatalf("cap overwrite status = %d, want 200", rec.Code)
	}
}
