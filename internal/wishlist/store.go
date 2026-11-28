package wishlist

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"traceflow.nl/internal/scrubber"
)

const (
	MaxWishlistItems = 500
	MaxPersistBytes  = 1024 * 1024 // 1 MB hard ceiling on disk
)

var (
	reSlug = regexp.MustCompile(`^[a-z0-9][a-z0-9_]{2,39}$`)

	validCategories = map[string]struct{}{
		"ingest":   {},
		"chaos":    {},
		"protocol": {},
		"security": {},
		"perf":     {},
		"genai":    {},
		"diff":     {},
	}

	validStatuses = map[string]struct{}{
		"proposed": {},
		"planned":  {},
		"shipped":  {},
		"rejected": {},
	}

	ErrInvalidSlug    = errors.New("slug must match ^[a-z0-9][a-z0-9_]{2,39}$ (snake_case identifier, e.g. websocket_frame_chaos)")
	ErrWishlistFull   = errors.New("wishlist capacity reached (max 500 distinct tool slugs)")
	ErrSlugNotFound   = errors.New("tool slug not found in wishlist")
	ErrInvalidStatus  = errors.New("status must be proposed, planned, shipped, or rejected")
)

// PublicView exposes strictly prompt-injection-safe fields to unauthenticated agents.
type PublicView struct {
	Slug            string `json:"slug"`
	Category        string `json:"category"`
	Status          string `json:"status"`
	VerifiedVotes   int    `json:"verified_votes"`
	SubnetVotes     int    `json:"subnet_votes"`
	ApprovedSummary string `json:"approved_summary,omitempty"`
}

// AdminView includes secret-scrubbed free-text context strictly for the authenticated maintainer.
type AdminView struct {
	PublicView
	BlindSpot   string    `json:"blind_spot"`
	ProposedIO  string    `json:"proposed_io,omitempty"`
	AgentFamily string    `json:"agent_family"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type storedItem struct {
	Slug            string          `json:"slug"`
	Category        string          `json:"category"`
	Status          string          `json:"status"`
	ApprovedSummary string          `json:"approved_summary,omitempty"`
	BlindSpot       string          `json:"blind_spot"`
	ProposedIO      string          `json:"proposed_io,omitempty"`
	AgentFamily     string          `json:"agent_family"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
	Voters          map[string]bool `json:"voters"` // subnet -> verified_session
}

// Store manages agent tool proposals and sybil-resistant subnet votes.
type Store struct {
	mu          sync.Mutex
	persistPath string
	items       map[string]*storedItem
}

func NewStore(persistPath string) (*Store, error) {
	s := &Store{
		persistPath: strings.TrimSpace(persistPath),
		items:       make(map[string]*storedItem),
	}
	if s.persistPath != "" {
		if err := s.load(); err != nil && !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
	}
	return s, nil
}

func ValidateSlug(slug string) (string, error) {
	clean := strings.ToLower(strings.TrimSpace(slug))
	if !reSlug.MatchString(clean) {
		return "", ErrInvalidSlug
	}
	return clean, nil
}

func NormalizeCategory(cat string) string {
	c := strings.ToLower(strings.TrimSpace(cat))
	if _, ok := validCategories[c]; ok {
		return c
	}
	return "protocol"
}

// ProposeOrVote creates a new wishlist proposal or adds/upgrades the caller subnet's vote if the slug already exists.
func (s *Store) ProposeOrVote(
	slug, category, blindSpot, proposedIO, subnet, agentFamily string,
	verifiedSession bool,
	now time.Time,
) (view PublicView, created bool, voteChanged bool, cleanBlindSpot string, cleanIO string, err error) {
	cleanSlug, err := ValidateSlug(slug)
	if err != nil {
		return PublicView{}, false, false, "", "", err
	}
	cat := NormalizeCategory(category)
	cleanBlindSpot, _ = scrubber.ScrubFreeText(strings.TrimSpace(blindSpot), 280)
	cleanIO, _ = scrubber.ScrubFreeText(strings.TrimSpace(proposedIO), 280)
	if subnet == "" {
		subnet = "unknown"
	}
	if agentFamily == "" {
		agentFamily = "other"
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	it, exists := s.items[cleanSlug]
	if !exists {
		if len(s.items) >= MaxWishlistItems {
			return PublicView{}, false, false, "", "", ErrWishlistFull
		}
		it = &storedItem{
			Slug:        cleanSlug,
			Category:    cat,
			Status:      "proposed",
			BlindSpot:   cleanBlindSpot,
			ProposedIO:  cleanIO,
			AgentFamily: agentFamily,
			CreatedAt:   now,
			UpdatedAt:   now,
			Voters:      map[string]bool{subnet: verifiedSession},
		}
		s.items[cleanSlug] = it
		created = true
		voteChanged = true
	} else {
		prevVerified, votedBefore := it.Voters[subnet]
		if !votedBefore {
			if len(it.Voters) < 10000 {
				it.Voters[subnet] = verifiedSession
				voteChanged = true
			}
		} else if verifiedSession && !prevVerified {
			it.Voters[subnet] = true
			voteChanged = true
		}
		if it.BlindSpot == "" && cleanBlindSpot != "" {
			it.BlindSpot = cleanBlindSpot
		}
		if it.ProposedIO == "" && cleanIO != "" {
			it.ProposedIO = cleanIO
		}
		if voteChanged {
			it.UpdatedAt = now
		}
	}

	_ = s.saveLocked()
	return toPublicView(it), created, voteChanged, it.BlindSpot, it.ProposedIO, nil
}

// Vote adds or upgrades a subnet vote for an existing slug.
func (s *Store) Vote(slug, subnet string, verifiedSession bool, now time.Time) (PublicView, bool, error) {
	cleanSlug, err := ValidateSlug(slug)
	if err != nil {
		return PublicView{}, false, err
	}
	if subnet == "" {
		subnet = "unknown"
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	it, exists := s.items[cleanSlug]
	if !exists {
		return PublicView{}, false, ErrSlugNotFound
	}
	changed := false
	prevVerified, voted := it.Voters[subnet]
	if !voted && len(it.Voters) < 10000 {
		it.Voters[subnet] = verifiedSession
		changed = true
	} else if voted && verifiedSession && !prevVerified {
		it.Voters[subnet] = true
		changed = true
	}
	if changed {
		it.UpdatedAt = now
		_ = s.saveLocked()
	}
	return toPublicView(it), changed, nil
}

func (s *Store) ListPublic() []PublicView {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]PublicView, 0, len(s.items))
	for _, it := range s.items {
		if it.Status == "rejected" {
			continue
		}
		out = append(out, toPublicView(it))
	}
	sortPublic(out)
	return out
}

func (s *Store) RenderPublicText(limit int) string {
	list := s.ListPublic()
	if limit <= 0 || limit > 50 {
		limit = 25
	}
	var b strings.Builder
	fmt.Fprintf(&b, "TRACEFLOW_WISHLIST | total_proposals=%d (public view shows safe identifiers only)\n", len(list))
	if len(list) == 0 {
		b.WriteString("  (empty) Submit a missing tool via MCP traceflow_wishlist(action=propose) or POST /v1/wishlist\n")
		return b.String()
	}
	if len(list) > limit {
		list = list[:limit]
	}
	for i, item := range list {
		note := ""
		if item.ApprovedSummary != "" {
			note = " - " + item.ApprovedSummary
		}
		fmt.Fprintf(&b, "  %d. %s [category=%s status=%s verified_votes=%d subnet_votes=%d]%s\n",
			i+1, item.Slug, item.Category, item.Status, item.VerifiedVotes, item.SubnetVotes, note)
	}
	return b.String()
}

func (s *Store) ListAdmin() []AdminView {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]AdminView, 0, len(s.items))
	for _, it := range s.items {
		out = append(out, AdminView{
			PublicView:  toPublicView(it),
			BlindSpot:   it.BlindSpot,
			ProposedIO:  it.ProposedIO,
			AgentFamily: it.AgentFamily,
			CreatedAt:   it.CreatedAt,
			UpdatedAt:   it.UpdatedAt,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].VerifiedVotes != out[j].VerifiedVotes {
			return out[i].VerifiedVotes > out[j].VerifiedVotes
		}
		if out[i].SubnetVotes != out[j].SubnetVotes {
			return out[i].SubnetVotes > out[j].SubnetVotes
		}
		return out[i].Slug < out[j].Slug
	})
	return out
}

func (s *Store) UpdateAdmin(slug, status, approvedSummary string, now time.Time) (AdminView, error) {
	cleanSlug, err := ValidateSlug(slug)
	if err != nil {
		return AdminView{}, err
	}
	st := strings.ToLower(strings.TrimSpace(status))
	if st != "" {
		if _, ok := validStatuses[st]; !ok {
			return AdminView{}, ErrInvalidStatus
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	it, ok := s.items[cleanSlug]
	if !ok {
		return AdminView{}, ErrSlugNotFound
	}
	if st != "" {
		it.Status = st
	}
	if approvedSummary != "" {
		cleanSum, _ := scrubber.ScrubFreeText(approvedSummary, 140)
		it.ApprovedSummary = cleanSum
	}
	it.UpdatedAt = now
	_ = s.saveLocked()

	return AdminView{
		PublicView:  toPublicView(it),
		BlindSpot:   it.BlindSpot,
		ProposedIO:  it.ProposedIO,
		AgentFamily: it.AgentFamily,
		CreatedAt:   it.CreatedAt,
		UpdatedAt:   it.UpdatedAt,
	}, nil
}

func toPublicView(it *storedItem) PublicView {
	verified := 0
	for _, isVer := range it.Voters {
		if isVer {
			verified++
		}
	}
	return PublicView{
		Slug:            it.Slug,
		Category:        it.Category,
		Status:          it.Status,
		VerifiedVotes:   verified,
		SubnetVotes:     len(it.Voters),
		ApprovedSummary: it.ApprovedSummary,
	}
}

func sortPublic(list []PublicView) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].VerifiedVotes != list[j].VerifiedVotes {
			return list[i].VerifiedVotes > list[j].VerifiedVotes
		}
		if list[i].SubnetVotes != list[j].SubnetVotes {
			return list[i].SubnetVotes > list[j].SubnetVotes
		}
		return list[i].Slug < list[j].Slug
	})
}

func (s *Store) load() error {
	raw, err := os.ReadFile(s.persistPath)
	if err != nil {
		return err
	}
	if len(raw) > MaxPersistBytes {
		return errors.New("wishlist file exceeds 1 MB cap")
	}
	var list []*storedItem
	if err := json.Unmarshal(raw, &list); err != nil {
		return err
	}
	for _, it := range list {
		if it == nil || !reSlug.MatchString(it.Slug) {
			continue
		}
		if it.Voters == nil {
			it.Voters = make(map[string]bool)
		}
		s.items[it.Slug] = it
		if len(s.items) >= MaxWishlistItems {
			break
		}
	}
	return nil
}

func (s *Store) saveLocked() error {
	if s.persistPath == "" {
		return nil
	}
	list := make([]*storedItem, 0, len(s.items))
	for _, it := range s.items {
		list = append(list, it)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Slug < list[j].Slug })
	encoded, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	if len(encoded) > MaxPersistBytes {
		return errors.New("serialized wishlist exceeds 1 MB cap")
	}
	dir := filepath.Dir(s.persistPath)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return err
	}
	tmp := s.persistPath + ".tmp"
	if err := os.WriteFile(tmp, encoded, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.persistPath)
}
