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
	"strconv"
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
	maxScoreBodyBytes     = 4 * 1024 // 4 KiB per score submission
	maxScoresPerGame      = 10       // Top 10 leaderboard per game
	maxScoreGames         = 32       // Room for Mobile 4x4 + Desktop editions
	maxTelemetryBodyBytes = 2 * 1024 // 2 KiB per gameplay beacon
)

var (
	version = "2.0.0"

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

// ScoreEntry represents a leaderboard entry for an arcade game.
type ScoreEntry struct {
	Name      string `json:"name"`
	Score     int    `json:"score"`
	Sector    int    `json:"sector,omitempty"`
	Verified  bool   `json:"verified,omitempty"`
	CreatedAt string `json:"createdAt"`
}

// TelemetryBeacon represents a bounded anonymous gameplay event from the browser.
type TelemetryBeacon struct {
	Game       string `json:"game"`
	Event      string `json:"event"`
	Device     string `json:"device"`
	Platform   string `json:"platform,omitempty"`
	SessionID  string `json:"sessionId,omitempty"`
	View       string `json:"view,omitempty"`
	Score      int    `json:"score"`
	Sector     int    `json:"sector"`
	DurationMs int64  `json:"durationMs"`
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

// ScoreStore handles bounded top-10 JSON leaderboards per game slug with in-memory read cache.
type ScoreStore struct {
	dir      string
	maxGames int
	mu       sync.RWMutex
	writeMu  sync.Mutex
	boards   map[string][]ScoreEntry
}

func NewScoreStore(dir string) (*ScoreStore, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create score dir: %w", err)
	}
	s := &ScoreStore{
		dir:      dir,
		maxGames: maxScoreGames,
		boards:   make(map[string][]ScoreEntry),
	}
	if err := s.loadFromDisk(); err != nil {
		return nil, fmt.Errorf("load score dir: %w", err)
	}
	return s, nil
}

func (s *ScoreStore) loadFromDisk() error {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		slug := strings.TrimSuffix(entry.Name(), ".json")
		if !validIDRe.MatchString(slug) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(s.dir, entry.Name()))
		if err != nil {
			continue
		}
		var list []ScoreEntry
		if json.Unmarshal(raw, &list) == nil {
			s.boards[slug] = list
		}
	}
	return nil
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

func safeJSONPath(dir, id string) (string, error) {
	if !validIDRe.MatchString(id) {
		return "", errors.New("invalid id")
	}
	absDir, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	target := filepath.Join(absDir, id+".json")
	if filepath.Dir(target) != absDir {
		return "", errors.New("invalid path")
	}
	return target, nil
}

func atomicWriteJSON(path string, v any) error {
	encoded, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, encoded, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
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

	path, err := safeJSONPath(s.dir, id)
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

	path, err := safeJSONPath(s.dir, p.ID)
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
	if err := atomicWriteJSON(path, p); err != nil {
		return Patch{}, false, err
	}

	return p, !existed, nil
}

func (s *PatchStore) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := safeJSONPath(s.dir, id)
	if err != nil {
		return err
	}
	return os.Remove(path)
}

func cloneScores(src []ScoreEntry) []ScoreEntry {
	if len(src) == 0 {
		return []ScoreEntry{}
	}
	out := make([]ScoreEntry, len(src))
	copy(out, src)
	return out
}

func (s *ScoreStore) List(game string) ([]ScoreEntry, error) {
	if _, err := safeJSONPath(s.dir, game); err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneScores(s.boards[game]), nil
}

func sanitizeTag(in string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(in) {
		if r >= 32 && r != 127 {
			b.WriteRune(r)
		}
		if b.Len() >= 20 {
			break
		}
	}
	return strings.TrimSpace(b.String())
}

func (s *ScoreStore) Add(game string, entry ScoreEntry) ([]ScoreEntry, error) {
	path, err := safeJSONPath(s.dir, game)
	if err != nil {
		return nil, err
	}

	entry.Name = sanitizeTag(entry.Name)
	if entry.Name == "" {
		return nil, errors.New("player name is required")
	}
	if entry.Score <= 0 || entry.Score > 10_000_000 {
		return nil, errors.New("score out of valid range")
	}
	if entry.Sector < 0 || entry.Sector > 9999 {
		return nil, errors.New("sector out of valid range")
	}
	entry.CreatedAt = time.Now().UTC().Format(time.RFC3339Nano)

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	s.mu.Lock()
	if _, exists := s.boards[game]; !exists && len(s.boards) >= s.maxGames {
		s.mu.Unlock()
		return nil, errors.New("leaderboard game limit reached")
	}

	list := append(cloneScores(s.boards[game]), entry)
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].Score == list[j].Score {
			return list[i].CreatedAt < list[j].CreatedAt
		}
		return list[i].Score > list[j].Score
	})
	if len(list) > maxScoresPerGame {
		list = list[:maxScoresPerGame]
	}

	prev := s.boards[game]
	s.boards[game] = list
	snapshot := cloneScores(list)
	s.mu.Unlock()

	if err := atomicWriteJSON(path, snapshot); err != nil {
		// Keep in-memory state consistent if disk persistence fails.
		s.mu.Lock()
		if len(prev) == 0 {
			delete(s.boards, game)
		} else {
			s.boards[game] = prev
		}
		s.mu.Unlock()
		return nil, fmt.Errorf("persist score: %w", err)
	}
	return snapshot, nil
}

func (s *ScoreStore) ListAll() (map[string][]ScoreEntry, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	boards := make(map[string][]ScoreEntry, len(s.boards))
	for slug, list := range s.boards {
		boards[slug] = cloneScores(list)
	}
	return boards, nil
}

func (s *ScoreStore) TotalEntries() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	total := 0
	for _, list := range s.boards {
		total += len(list)
	}
	return total
}

func (s *ScoreStore) CountsByGame() map[string]int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]int, len(s.boards))
	for slug, list := range s.boards {
		out[slug] = len(list)
	}
	return out
}

func (s *PatchStore) TotalPatches() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	n, _ := s.countLocked()
	return n
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (sr *statusRecorder) WriteHeader(code int) {
	sr.status = code
	sr.ResponseWriter.WriteHeader(code)
}

func NewServer(webFS fs.FS, patchDir, scoreDir string, tel *TelemetryExporter) (http.Handler, error) {
	patchStore, err := NewPatchStore(patchDir)
	if err != nil {
		return nil, err
	}
	scoreStore, err := NewScoreStore(scoreDir)
	if err != nil {
		return nil, err
	}
	nameStore, err := NewNameStore(filepath.Join(filepath.Dir(patchDir), "names.json"))
	if err != nil {
		return nil, err
	}
	return newServerWithStores(webFS, patchStore, scoreStore, nameStore, tel), nil
}

func newServerWithStores(webFS fs.FS, store *PatchStore, scores *ScoreStore, names *NameStore, tel *TelemetryExporter) http.Handler {
	_ = mime.AddExtensionType(".js", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")
	_ = mime.AddExtensionType(".svg", "image/svg+xml")
	_ = mime.AddExtensionType(".ico", "image/x-icon")
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json; charset=utf-8")
	_ = mime.AddExtensionType(".xml", "application/xml; charset=utf-8")
	_ = mime.AddExtensionType(".txt", "text/plain; charset=utf-8")

	mux := http.NewServeMux()
	baseDataDir := ""
	if store != nil && store.dir != "" {
		baseDataDir = filepath.Dir(store.dir)
	}
	chessFile := ""
	shipFile := ""
	if baseDataDir != "" {
		chessFile = filepath.Join(baseDataDir, "chess-rooms.json")
		shipFile = filepath.Join(baseDataDir, "ship-rooms.json")
	}
	chessRooms, err := NewChessRoomStore(chessFile)
	if err != nil {
		log.Printf("chess rooms init warning: %v (falling back to memory)", err)
		chessRooms, _ = NewChessRoomStore("")
	}
	shipRooms, err := NewShipRoomStore(shipFile)
	if err != nil {
		log.Printf("ship rooms init warning: %v (falling back to memory)", err)
		shipRooms, _ = NewShipRoomStore("")
	}

	healthHandler := func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{
			"status":  "ok",
			"app":     "traceflow-arcade",
			"version": version,
		})
	}
	mux.HandleFunc("/healthz", healthHandler)
	mux.HandleFunc("/api/health", healthHandler)

	// Orbital Synth patch persistence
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
			tel.RecordGameEvent(GameEventInput{
				Game:     "orbital-synth",
				Event:    "patch_saved",
				Device:   "desktop",
				Platform: "desktop",
			})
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

	// Aggregate persistent arcade scoreboard (GET /api/scores)
	mux.HandleFunc("/api/scores", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		boards, err := scores.ListAll()
		if err != nil {
			writeError(w, http.StatusInternalServerError, "failed to load scoreboard")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"boards": boards})
	})

	// Zero-account name claiming API (/api/names/claim, /api/names/verify, /api/names/{name})
	mux.HandleFunc("/api/names/claim", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxNameBodyBytes+1))
		if err != nil || len(raw) > maxNameBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid claim payload")
			return
		}
		var req struct {
			Name  string `json:"name"`
			Token string `json:"token"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON payload")
			return
		}
		canonical, token, created, err := names.Claim(req.Name, req.Token)
		if err != nil {
			code := http.StatusBadRequest
			if errors.Is(err, errNameClaimed) {
				code = http.StatusConflict
			} else if errors.Is(err, errNameCapReached) {
				code = http.StatusInsufficientStorage
			}
			writeError(w, code, err.Error())
			return
		}
		status := http.StatusOK
		if created {
			status = http.StatusCreated
		}
		writeJSON(w, status, map[string]any{"name": canonical, "token": token, "verified": true})
	})

	mux.HandleFunc("/api/names/verify", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxNameBodyBytes+1))
		if err != nil || len(raw) > maxNameBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid verify payload")
			return
		}
		var req struct {
			Name  string `json:"name"`
			Token string `json:"token"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON payload")
			return
		}
		canonical, err := names.Verify(req.Name, req.Token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"name": canonical, "verified": true})
	})

	mux.HandleFunc("/api/names/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		rawName := strings.TrimPrefix(r.URL.Path, "/api/names/")
		canonical, claimed := names.Status(rawName)
		if canonical == "" {
			writeError(w, http.StatusBadRequest, "invalid player tag")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"name": canonical, "claimed": claimed})
	})

	// Shared arcade high-score leaderboards (/api/scores/{game})
	mux.HandleFunc("/api/scores/", func(w http.ResponseWriter, r *http.Request) {
		game := strings.TrimPrefix(r.URL.Path, "/api/scores/")
		if game == "" || strings.Contains(game, "/") || !validIDRe.MatchString(game) {
			writeError(w, http.StatusBadRequest, "invalid game slug")
			return
		}

		switch r.Method {
		case http.MethodGet:
			list, err := scores.List(game)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "failed to load scores")
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"game": game, "scores": list})

		case http.MethodPost:
			limited := io.LimitReader(r.Body, maxScoreBodyBytes+1)
			raw, err := io.ReadAll(limited)
			if err != nil {
				writeError(w, http.StatusBadRequest, "failed to read body")
				return
			}
			if len(raw) > maxScoreBodyBytes {
				writeError(w, http.StatusRequestEntityTooLarge, "score payload too large")
				return
			}

			var req struct {
				ScoreEntry
				ClaimToken string `json:"claimToken"`
				Device     string `json:"device"`
				Platform   string `json:"platform"`
				SessionID  string `json:"sessionId"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			canonicalName, verified, err := names.CheckScoreAuth(req.Name, req.ClaimToken)
			if err != nil {
				writeError(w, http.StatusForbidden, err.Error())
				return
			}
			req.ScoreEntry.Name = canonicalName
			req.ScoreEntry.Verified = verified
			updated, err := scores.Add(game, req.ScoreEntry)
			if err != nil {
				writeError(w, http.StatusBadRequest, err.Error())
				return
			}
			tel.RecordGameEvent(GameEventInput{
				Game:      game,
				Event:     "score_saved",
				Device:    req.Device,
				Platform:  req.Platform,
				SessionID: req.SessionID,
				Score:     req.Score,
				Sector:    req.Sector,
			})
			writeJSON(w, http.StatusCreated, map[string]any{"game": game, "scores": updated})

		default:
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		}
	})

	// Live multiplayer Cyber Chess rooms (/api/chess/rooms, /api/chess/rooms/{code}[/join|/move|/action])
	mux.HandleFunc("/api/chess/rooms", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxChessBodyBytes+1))
		if err != nil || len(raw) > maxChessBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid room payload")
			return
		}
		var req struct {
			Name        string `json:"name"`
			ClaimToken  string `json:"claimToken"`
			DeviceID    string `json:"deviceId"`
			Side        string `json:"side"`
			TimeControl string `json:"timeControl"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON payload")
			return
		}
		displayName := sanitizeTag(req.Name)
		verified := false
		if names != nil && displayName != "" {
			if canonical, isVer, err := names.CheckScoreAuth(displayName, req.ClaimToken); err == nil {
				displayName = canonical
				verified = isVer
			}
		}
		snap, side, seatTok, err := chessRooms.Create(displayName, verified, req.DeviceID, req.Side, req.TimeControl)
		if err != nil {
			if errors.Is(err, errRoomCap) {
				writeError(w, http.StatusServiceUnavailable, err.Error())
				return
			}
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"room":      snap,
			"color":     side,
			"seatToken": seatTok,
		})
	})

	mux.HandleFunc("/api/chess/rooms/", func(w http.ResponseWriter, r *http.Request) {
		rest := strings.TrimPrefix(r.URL.Path, "/api/chess/rooms/")
		parts := strings.Split(strings.Trim(rest, "/"), "/")
		if len(parts) < 1 || len(parts) > 2 {
			writeError(w, http.StatusNotFound, "invalid chess room path")
			return
		}
		code := strings.ToUpper(strings.TrimSpace(parts[0]))
		if !validChessCodeRe.MatchString(code) {
			writeError(w, http.StatusBadRequest, "invalid 6-character join key")
			return
		}
		sub := ""
		if len(parts) == 2 {
			sub = parts[1]
		}

		// GET /api/chess/rooms/{code}?since=<seq>
		if sub == "" {
			if r.Method != http.MethodGet {
				writeError(w, http.StatusMethodNotAllowed, "method not allowed")
				return
			}
			since := 0
			if rawSince := r.URL.Query().Get("since"); rawSince != "" {
				if n, err := strconv.Atoi(rawSince); err == nil && n > 0 {
					since = n
				}
			}
			seatTok := strings.TrimSpace(r.Header.Get("X-Seat-Token"))
			snap, err := chessRooms.WaitState(r.Context(), code, since, seatTok)
			if err != nil {
				if errors.Is(err, errRoomNotFound) {
					writeError(w, http.StatusNotFound, err.Error())
					return
				}
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return
				}
				writeError(w, http.StatusInternalServerError, "failed to fetch room state")
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})
			return
		}

		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxChessBodyBytes+1))
		if err != nil || len(raw) > maxChessBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		switch sub {
		case "join":
			var req struct {
				Name         string `json:"name"`
				ClaimToken   string `json:"claimToken"`
				DeviceID     string `json:"deviceId"`
				SeatToken    string `json:"seatToken"`
				ReclaimColor string `json:"reclaimColor"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			displayName := sanitizeTag(req.Name)
			verified := false
			if names != nil && displayName != "" {
				if canonical, isVer, err := names.CheckScoreAuth(displayName, req.ClaimToken); err == nil {
					displayName = canonical
					verified = isVer
				}
			}
			res, err := chessRooms.Join(code, ChessJoinInput{
				Name:          displayName,
				Verified:      verified,
				DeviceID:      req.DeviceID,
				ExistingToken: req.SeatToken,
				ReclaimColor:  req.ReclaimColor,
			})
			if err != nil {
				switch {
				case errors.Is(err, errRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errSeatProtected):
					writeError(w, http.StatusForbidden, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, res)

		case "move":
			var req ChessMoveInput
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			snap, err := chessRooms.SubmitMove(code, req)
			if err != nil {
				switch {
				case errors.Is(err, errRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errSeatAuth):
					writeError(w, http.StatusForbidden, err.Error())
				case errors.Is(err, errNotYourTurn), errors.Is(err, errGameNotActive):
					writeError(w, http.StatusConflict, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})

		case "action":
			var req struct {
				SeatToken string `json:"seatToken"`
				Action    string `json:"action"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			snap, err := chessRooms.Action(code, req.SeatToken, req.Action)
			if err != nil {
				switch {
				case errors.Is(err, errRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errSeatAuth):
					writeError(w, http.StatusForbidden, err.Error())
				case errors.Is(err, errGameNotActive):
					writeError(w, http.StatusConflict, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})

		default:
			writeError(w, http.StatusNotFound, "unknown chess room endpoint")
		}
	})

	// Multi-day Ship Battle (Space Zeeslag) fog-of-war rooms (/api/ships/rooms, /api/ships/rooms/{code}[/join|/place|/fire|/action])
	mux.HandleFunc("/api/ships/rooms", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxShipBodyBytes+1))
		if err != nil || len(raw) > maxShipBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid room payload")
			return
		}
		var req struct {
			Name       string `json:"name"`
			ClaimToken string `json:"claimToken"`
			DeviceID   string `json:"deviceId"`
		}
		if err := json.Unmarshal(raw, &req); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON payload")
			return
		}
		displayName := sanitizeTag(req.Name)
		verified := false
		if names != nil && displayName != "" {
			if canonical, isVer, err := names.CheckScoreAuth(displayName, req.ClaimToken); err == nil {
				displayName = canonical
				verified = isVer
			}
		}
		snap, role, seatTok, err := shipRooms.Create(displayName, verified, req.DeviceID)
		if err != nil {
			if errors.Is(err, errShipRoomCap) {
				writeError(w, http.StatusServiceUnavailable, err.Error())
				return
			}
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"room":      snap,
			"role":      role,
			"seatToken": seatTok,
		})
	})

	mux.HandleFunc("/api/ships/rooms/", func(w http.ResponseWriter, r *http.Request) {
		rest := strings.TrimPrefix(r.URL.Path, "/api/ships/rooms/")
		parts := strings.Split(strings.Trim(rest, "/"), "/")
		if len(parts) < 1 || len(parts) > 2 {
			writeError(w, http.StatusNotFound, "invalid ship room path")
			return
		}
		code := strings.ToUpper(strings.TrimSpace(parts[0]))
		if !validChessCodeRe.MatchString(code) {
			writeError(w, http.StatusBadRequest, "invalid 6-character join key")
			return
		}
		sub := ""
		if len(parts) == 2 {
			sub = parts[1]
		}

		if sub == "" {
			if r.Method != http.MethodGet {
				writeError(w, http.StatusMethodNotAllowed, "method not allowed")
				return
			}
			since := 0
			if rawSince := r.URL.Query().Get("since"); rawSince != "" {
				if n, err := strconv.Atoi(rawSince); err == nil && n > 0 {
					since = n
				}
			}
			seatTok := strings.TrimSpace(r.Header.Get("X-Seat-Token"))
			snap, err := shipRooms.WaitState(r.Context(), code, since, seatTok)
			if err != nil {
				if errors.Is(err, errShipRoomNotFound) {
					writeError(w, http.StatusNotFound, err.Error())
					return
				}
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return
				}
				writeError(w, http.StatusInternalServerError, "failed to fetch room state")
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})
			return
		}

		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxShipBodyBytes+1))
		if err != nil || len(raw) > maxShipBodyBytes {
			writeError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		switch sub {
		case "join":
			var req struct {
				Name        string `json:"name"`
				ClaimToken  string `json:"claimToken"`
				DeviceID    string `json:"deviceId"`
				SeatToken   string `json:"seatToken"`
				ReclaimRole string `json:"reclaimRole"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			displayName := sanitizeTag(req.Name)
			verified := false
			if names != nil && displayName != "" {
				if canonical, isVer, err := names.CheckScoreAuth(displayName, req.ClaimToken); err == nil {
					displayName = canonical
					verified = isVer
				}
			}
			res, err := shipRooms.Join(code, ShipJoinInput{
				Name:          displayName,
				Verified:      verified,
				DeviceID:      req.DeviceID,
				ExistingToken: req.SeatToken,
				ReclaimRole:   req.ReclaimRole,
			})
			if err != nil {
				switch {
				case errors.Is(err, errShipRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errShipSeatProtected):
					writeError(w, http.StatusForbidden, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, res)

		case "place":
			var req struct {
				SeatToken string          `json:"seatToken"`
				Fleet     []ShipPlacement `json:"fleet"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			snap, err := shipRooms.PlaceFleet(code, req.SeatToken, req.Fleet)
			if err != nil {
				switch {
				case errors.Is(err, errShipRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errShipSeatAuth):
					writeError(w, http.StatusForbidden, err.Error())
				case errors.Is(err, errShipAlreadyPlaced):
					writeError(w, http.StatusConflict, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})

		case "fire":
			var req struct {
				SeatToken string `json:"seatToken"`
				X         int    `json:"x"`
				Y         int    `json:"y"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			snap, shot, err := shipRooms.Fire(code, req.SeatToken, req.X, req.Y)
			if err != nil {
				switch {
				case errors.Is(err, errShipRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errShipSeatAuth):
					writeError(w, http.StatusForbidden, err.Error())
				case errors.Is(err, errShipNotPlaying), errors.Is(err, errShipNotYourTurn), errors.Is(err, errShipDuplicateShot):
					writeError(w, http.StatusConflict, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"room": snap, "shot": shot})

		case "action":
			var req struct {
				SeatToken string `json:"seatToken"`
				Action    string `json:"action"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeError(w, http.StatusBadRequest, "invalid JSON payload")
				return
			}
			snap, err := shipRooms.Action(code, req.SeatToken, req.Action)
			if err != nil {
				switch {
				case errors.Is(err, errShipRoomNotFound):
					writeError(w, http.StatusNotFound, err.Error())
				case errors.Is(err, errShipSeatAuth):
					writeError(w, http.StatusForbidden, err.Error())
				default:
					writeError(w, http.StatusBadRequest, err.Error())
				}
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"room": snap})

		default:
			writeError(w, http.StatusNotFound, "unknown ship room endpoint")
		}
	})

	// Browser gameplay telemetry beacon (/api/telemetry)
	mux.HandleFunc("/api/telemetry", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		limited := io.LimitReader(r.Body, maxTelemetryBodyBytes+1)
		raw, err := io.ReadAll(limited)
		if err != nil {
			writeError(w, http.StatusBadRequest, "failed to read body")
			return
		}
		if len(raw) > maxTelemetryBodyBytes {
			writeError(w, http.StatusRequestEntityTooLarge, "telemetry payload too large")
			return
		}
		var b TelemetryBeacon
		if err := json.Unmarshal(raw, &b); err != nil {
			writeError(w, http.StatusBadRequest, "invalid JSON payload")
			return
		}
		if classifyEventKind(b.Event) == "" {
			writeError(w, http.StatusBadRequest, "invalid telemetry event")
			return
		}
		tel.RecordGameEvent(GameEventInput{
			Game:       b.Game,
			Event:      b.Event,
			Device:     b.Device,
			Platform:   b.Platform,
			SessionID:  b.SessionID,
			View:       b.View,
			Score:      b.Score,
			Sector:     b.Sector,
			DurationMs: b.DurationMs,
		})
		w.WriteHeader(http.StatusNoContent)
	})

	fileServer := http.FileServer(http.FS(webFS))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/games" || r.URL.Path == "/games/" {
			http.Redirect(w, r, "/", http.StatusMovedPermanently)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		fileServer.ServeHTTP(w, r)
	}))

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sr := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		mux.ServeHTTP(sr, r)
		tel.RecordHTTPRequest(r.URL.Path, sr.status)
	})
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

func defaultPatchDir() string {
	if v := strings.TrimSpace(os.Getenv("PATCHES_DIR")); v != "" {
		return v
	}
	if info, err := os.Stat("/var/lib/traceflow"); err == nil && info.IsDir() {
		return "/var/lib/traceflow/patches"
	}
	return filepath.Join("data", "patches")
}

func defaultScoreDir(patchDir string) string {
	if v := strings.TrimSpace(os.Getenv("SCORES_DIR")); v != "" {
		return v
	}
	return filepath.Join(filepath.Dir(patchDir), "scores")
}

func main() {
	addr := flag.String("addr", defaultAddr(), "HTTP listen address")
	webDir := flag.String("web", "", "optional filesystem override for static web directory")
	dataDir := flag.String("data", defaultPatchDir(), "path to saved patches directory")
	scoreDir := flag.String("scores", "", "optional path to leaderboard scores directory")
	flag.Parse()

	sDir := *scoreDir
	if sDir == "" {
		sDir = defaultScoreDir(*dataDir)
	}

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

	patchStore, err := NewPatchStore(*dataDir)
	if err != nil {
		log.Fatalf("init patch store: %v", err)
	}
	scoreStore, err := NewScoreStore(sDir)
	if err != nil {
		log.Fatalf("init score store: %v", err)
	}
	nameStore, err := NewNameStore(filepath.Join(filepath.Dir(*dataDir), "names.json"))
	if err != nil {
		log.Fatalf("init name store: %v", err)
	}

	flushInterval := 15 * time.Second
	if raw := strings.TrimSpace(os.Getenv("TRACEFLOW_SELF_OTLP_INTERVAL")); raw != "" {
		if parsed, err := time.ParseDuration(raw); err == nil && parsed >= 3*time.Second {
			flushInterval = parsed
		}
	}
	tel := NewTelemetryExporter(TelemetryConfig{
		Endpoint:         os.Getenv("TRACEFLOW_SELF_OTLP_ENDPOINT"),
		HeadersRaw:       os.Getenv("TRACEFLOW_SELF_OTLP_HEADERS"),
		ServiceName:      "traceflow-arcade",
		Version:          version,
		Environment:      os.Getenv("TRACEFLOW_ENV"),
		FlushInterval:    flushInterval,
		PatchCountFn:     patchStore.TotalPatches,
		ScoreCountFn:     scoreStore.TotalEntries,
		ScoresByGameFn:   scoreStore.CountsByGame,
	})
	defer tel.Close()

	handler := newServerWithStores(webFS, patchStore, scoreStore, nameStore, tel)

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
		log.Printf("Traceflow Arcade v%s listening on %s (patches: %s, scores: %s, otlp: %v)", version, *addr, *dataDir, sDir, tel.Enabled())
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
