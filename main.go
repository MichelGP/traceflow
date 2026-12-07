package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed all:web
var embeddedWeb embed.FS

const (
	maxPatchBodyBytes = 256 * 1024 // 256 KiB per patch
	maxSavedPatches   = 120        // Bounded public patch store cap
)

var (
	version = "1.0.0"

	validIDRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	nonSlugRe   = regexp.MustCompile(`[^a-z0-9_-]+`)
	multiDashRe = regexp.MustCompile(`-+`)
)

// Patch represents a saved Orbital Synth contraption.
type Patch struct {
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	UpdatedAt string          `json:"updatedAt"`
	Data      json.RawMessage `json:"data"`
}

// PatchStore handles bounded, atomic local JSON persistence of patches.
type PatchStore struct {
	dir        string
	maxPatches int
	mu         sync.RWMutex
}

func NewPatchStore(dir string) (*PatchStore, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create patch dir: %w", err)
	}
	return &PatchStore{dir: dir, maxPatches: maxSavedPatches}, nil
}

func slugify(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	s = strings.ReplaceAll(s, " ", "-")
	s = nonSlugRe.ReplaceAllString(s, "-")
	s = multiDashRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-_")
	if len(s) > 48 {
		s = s[:48]
		s = strings.TrimRight(s, "-_")
	}
	if s == "" || !validIDRe.MatchString(s) {
		return fmt.Sprintf("patch-%d", time.Now().UnixMilli())
	}
	return s
}

func (s *PatchStore) filePath(id string) (string, error) {
	if !validIDRe.MatchString(id) {
		return "", errors.New("invalid patch id")
	}
	absDir, err := filepath.Abs(s.dir)
	if err != nil {
		return "", err
	}
	target := filepath.Join(absDir, id+".json")
	if filepath.Dir(target) != absDir {
		return "", errors.New("invalid patch path")
	}
	return target, nil
}

func (s *PatchStore) countLocked() (int, error) {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".json") {
			n++
		}
	}
	return n, nil
}

func (s *PatchStore) List() ([]Patch, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return nil, err
	}

	patches := make([]Patch, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(s.dir, entry.Name()))
		if err != nil {
			continue
		}
		var p Patch
		if err := json.Unmarshal(raw, &p); err != nil {
			continue
		}
		patches = append(patches, p)
	}

	sort.Slice(patches, func(i, j int) bool {
		if patches[i].UpdatedAt == patches[j].UpdatedAt {
			return patches[i].Name < patches[j].Name
		}
		return patches[i].UpdatedAt > patches[j].UpdatedAt
	})

	return patches, nil
}

func (s *PatchStore) Get(id string) (Patch, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	path, err := s.filePath(id)
	if err != nil {
		return Patch{}, err
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return Patch{}, err
	}
	var p Patch
	if err := json.Unmarshal(raw, &p); err != nil {
		return Patch{}, err
	}
	return p, nil
}

var errPatchCapReached = errors.New("patch library full; delete a patch or overwrite an existing one")

func (s *PatchStore) Save(p Patch) (Patch, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" {
		return Patch{}, false, errors.New("patch name is required")
	}
	if len(p.Name) > 80 {
		p.Name = p.Name[:80]
	}
	if len(p.Data) == 0 || !json.Valid(p.Data) {
		return Patch{}, false, errors.New("valid patch data JSON is required")
	}

	if p.ID == "" {
		p.ID = slugify(p.Name)
	} else if !validIDRe.MatchString(p.ID) {
		return Patch{}, false, errors.New("invalid patch id")
	}

	path, err := s.filePath(p.ID)
	if err != nil {
		return Patch{}, false, err
	}

	_, statErr := os.Stat(path)
	existed := statErr == nil

	if !existed {
		count, err := s.countLocked()
		if err != nil {
			return Patch{}, false, err
		}
		if count >= s.maxPatches {
			return Patch{}, false, errPatchCapReached
		}
	}

	p.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	encoded, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return Patch{}, false, err
	}

	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, encoded, 0o644); err != nil {
		return Patch{}, false, err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return Patch{}, false, err
	}

	return p, !existed, nil
}

func (s *PatchStore) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := s.filePath(id)
	if err != nil {
		return err
	}
	return os.Remove(path)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func NewServer(webFS fs.FS, dataDir string) (http.Handler, error) {
	store, err := NewPatchStore(dataDir)
	if err != nil {
		return nil, err
	}
	return newServerWithStore(webFS, store), nil
}

func newServerWithStore(webFS fs.FS, store *PatchStore) http.Handler {
	_ = mime.AddExtensionType(".js", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")

	mux := http.NewServeMux()

	healthHandler := func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{
			"status":  "ok",
			"app":     "orbital-synth",
			"version": version,
		})
	}
	mux.HandleFunc("/healthz", healthHandler)
	mux.HandleFunc("/api/health", healthHandler)

	mux.HandleFunc("/api/patches", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			patches, err := store.List()
			if err != nil {
				writeError(w, http.StatusInternalServerError, "failed to list patches")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"patches": patches})

		case http.MethodPost:
			limited := io.LimitReader(r.Body, maxPatchBodyBytes+1)
			raw, err := io.ReadAll(limited)
			if err != nil {
				writeError(w, http.StatusBadRequest, "failed to read body")
				return
			}
			if len(raw) > maxPatchBodyBytes {
				writeError(w, http.StatusRequestEntityTooLarge, "patch payload too large")
				return
			}

			var req Patch
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			saved, created, err := store.Save(req)
			if err != nil {
				if errors.Is(err, errPatchCapReached) {
					writeError(w, http.StatusInsufficientStorage, err.Error())
					return
				}
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			status := http.StatusOK
			if created {
				status = http.StatusCreated
			}
			writeJSON(w, status, saved)

		default:
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		}
	})

	mux.HandleFunc("/api/patches/", func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/api/patches/")
		if id == "" || strings.Contains(id, "/") || !validIDRe.MatchString(id) {
			writeError(w, http.StatusBadRequest, "invalid patch id")
			return
		}

		switch r.Method {
		case http.MethodGet:
			p, err := store.Get(id)
			if err != nil {
				if errors.Is(err, os.ErrNotExist) {
					writeError(w, http.StatusNotFound, "patch not found")
					return
				}
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			writeJSON(w, http.StatusOK, p)

		case http.MethodDelete:
			if err := store.Delete(id); err != nil {
				if errors.Is(err, os.ErrNotExist) {
					writeError(w, http.StatusNotFound, "patch not found")
					return
				}
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			w.WriteHeader(http.StatusNoContent)

		default:
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		}
	})

	fileServer := http.FileServer(http.FS(webFS))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		fileServer.ServeHTTP(w, r)
	}))

	return mux
}

func defaultAddr() string {
	if v := strings.TrimSpace(os.Getenv("TRACEFLOW_LISTEN")); v != "" {
		return v
	}
	if v := strings.TrimSpace(os.Getenv("PORT")); v != "" {
		if strings.HasPrefix(v, ":") {
			return v
		}
		return ":" + v
	}
	return ":8090"
}

func defaultDataDir() string {
	if v := strings.TrimSpace(os.Getenv("PATCHES_DIR")); v != "" {
		return v
	}
	if info, err := os.Stat("/var/lib/traceflow"); err == nil && info.IsDir() {
		return "/var/lib/traceflow/patches"
	}
	return filepath.Join("data", "patches")
}

func main() {
	addr := flag.String("addr", defaultAddr(), "HTTP listen address")
	webDir := flag.String("web", "", "optional filesystem override for static web directory")
	dataDir := flag.String("data", defaultDataDir(), "path to saved patches directory")
	flag.Parse()

	var webFS fs.FS
	if *webDir != "" {
		webFS = os.DirFS(*webDir)
	} else {
		sub, err := fs.Sub(embeddedWeb, "web")
		if err != nil {
			log.Fatalf("embedded web fs: %v", err)
		}
		webFS = sub
	}

	handler, err := NewServer(webFS, *dataDir)
	if err != nil {
		log.Fatalf("init server: %v", err)
	}

	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("Orbital Synth v%s listening on %s (patches: %s)", version, *addr, *dataDir)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
