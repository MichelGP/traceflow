package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	maxClaimedNames   = 5000
	nameExpiryDays    = 90
	maxNameBodyBytes  = 2 * 1024
)

var (
	errNameClaimed     = errors.New("that tag is already claimed by another player")
	errNameInvalid     = errors.New("valid player tag (2-14 chars) is required")
	errNameCapReached  = errors.New("claimed name directory is full")
	errNameInvalidCode = errors.New("invalid link code for this tag")
)

// NameClaim stores a zero-account claimed player tag protected by a hashed device/link secret.
type NameClaim struct {
	Name       string `json:"name"`
	TokenHash  string `json:"tokenHash"`
	ClaimedAt  string `json:"claimedAt"`
	LastSeenAt string `json:"lastSeenAt"`
}

// NameStore caches claimed tags in memory and persists atomically to names.json.
type NameStore struct {
	filePath string
	maxNames int
	mu       sync.RWMutex
	writeMu  sync.Mutex
	claims   map[string]NameClaim // lowercase key -> claim
}

func NewNameStore(filePath string) (*NameStore, error) {
	if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
		return nil, fmt.Errorf("create name store dir: %w", err)
	}
	ns := &NameStore{
		filePath: filePath,
		maxNames: maxClaimedNames,
		claims:   make(map[string]NameClaim),
	}
	if err := ns.loadFromDisk(); err != nil {
		return nil, fmt.Errorf("load name store: %w", err)
	}
	return ns, nil
}

func (n *NameStore) loadFromDisk() error {
	raw, err := os.ReadFile(n.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	var m map[string]NameClaim
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	if m != nil {
		n.claims = m
	}
	return nil
}

func normalizeClaimTag(in string) (display string, key string, ok bool) {
	clean := sanitizeTag(in)
	if len([]rune(clean)) < 2 {
		return "", "", false
	}
	if len([]rune(clean)) > 14 {
		clean = string([]rune(clean)[:14])
	}
	return clean, strings.ToLower(clean), true
}

func normalizeLinkToken(tok string) string {
	return strings.ToUpper(strings.TrimSpace(tok))
}

func hashLinkToken(tok string) string {
	sum := sha256.Sum256([]byte(normalizeLinkToken(tok)))
	return hex.EncodeToString(sum[:])
}

func generateLinkCode() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	h := strings.ToUpper(hex.EncodeToString(b)) // 12 hex chars (48 bits)
	return fmt.Sprintf("TF-%s-%s-%s", h[0:4], h[4:8], h[8:12])
}

func isClaimExpired(c NameClaim, now time.Time) bool {
	ts := c.LastSeenAt
	if ts == "" {
		ts = c.ClaimedAt
	}
	parsed, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		return false
	}
	return now.Sub(parsed) > time.Duration(nameExpiryDays)*24*time.Hour
}

func tokenMatches(hashHex, rawToken string) bool {
	if hashHex == "" || len(normalizeLinkToken(rawToken)) < 8 {
		return false
	}
	cand := hashLinkToken(rawToken)
	return subtle.ConstantTimeCompare([]byte(hashHex), []byte(cand)) == 1
}

// Status returns whether a tag is currently claimed (and its canonical display spelling).
func (n *NameStore) Status(rawName string) (canonical string, claimed bool) {
	display, key, ok := normalizeClaimTag(rawName)
	if !ok {
		return "", false
	}
	n.mu.RLock()
	c, exists := n.claims[key]
	n.mu.RUnlock()
	if !exists || isClaimExpired(c, time.Now().UTC()) {
		return display, false
	}
	return c.Name, true
}

// Claim locks an unclaimed (or expired) tag with a zero-account secret link code.
// Returns canonical name, link code, created bool, and error.
func (n *NameStore) Claim(rawName, clientToken string) (string, string, bool, error) {
	display, key, ok := normalizeClaimTag(rawName)
	if !ok {
		return "", "", false, errNameInvalid
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339Nano)

	n.writeMu.Lock()
	defer n.writeMu.Unlock()

	n.mu.Lock()
	existing, exists := n.claims[key]
	if exists && !isClaimExpired(existing, now) {
		if tokenMatches(existing.TokenHash, clientToken) {
			existing.LastSeenAt = nowStr
			n.claims[key] = existing
			snap := n.snapshotLocked()
			n.mu.Unlock()
			_ = atomicWriteJSON(n.filePath, snap)
			return existing.Name, normalizeLinkToken(clientToken), false, nil
		}
		n.mu.Unlock()
		return "", "", false, errNameClaimed
	}

	if !exists && len(n.claims) >= n.maxNames {
		// Evict any expired claims before enforcing cap.
		for k, c := range n.claims {
			if isClaimExpired(c, now) {
				delete(n.claims, k)
			}
		}
		if len(n.claims) >= n.maxNames {
			n.mu.Unlock()
			return "", "", false, errNameCapReached
		}
	}

	tok := normalizeLinkToken(clientToken)
	if len(tok) < 12 || len(tok) > 40 {
		tok = generateLinkCode()
	}

	claim := NameClaim{
		Name:       display,
		TokenHash:  hashLinkToken(tok),
		ClaimedAt:  nowStr,
		LastSeenAt: nowStr,
	}
	prev, hadPrev := n.claims[key]
	n.claims[key] = claim
	snap := n.snapshotLocked()
	n.mu.Unlock()

	if err := atomicWriteJSON(n.filePath, snap); err != nil {
		n.mu.Lock()
		if hadPrev {
			n.claims[key] = prev
		} else {
			delete(n.claims, key)
		}
		n.mu.Unlock()
		return "", "", false, fmt.Errorf("persist name claim: %w", err)
	}
	return display, tok, true, nil
}

// Verify checks a device link code against an already-claimed tag (used to link a 2nd device).
func (n *NameStore) Verify(rawName, rawToken string) (string, error) {
	_, key, ok := normalizeClaimTag(rawName)
	if !ok {
		return "", errNameInvalid
	}
	now := time.Now().UTC()

	n.mu.RLock()
	c, exists := n.claims[key]
	n.mu.RUnlock()
	if !exists || isClaimExpired(c, now) {
		return "", errors.New("that tag is not claimed yet")
	}
	if !tokenMatches(c.TokenHash, rawToken) {
		return "", errNameInvalidCode
	}
	return c.Name, nil
}

// CheckScoreAuth verifies whether a score submission is permitted under rawName.
// Unclaimed tags pass with verified=false; claimed tags require a matching token and pass with verified=true.
func (n *NameStore) CheckScoreAuth(rawName, rawToken string) (canonical string, verified bool, err error) {
	if n == nil {
		return sanitizeTag(rawName), false, nil
	}
	display, key, ok := normalizeClaimTag(rawName)
	if !ok {
		return sanitizeTag(rawName), false, nil
	}
	now := time.Now().UTC()
	n.mu.RLock()
	c, exists := n.claims[key]
	n.mu.RUnlock()
	if !exists || isClaimExpired(c, now) {
		return display, false, nil
	}
	if !tokenMatches(c.TokenHash, rawToken) {
		return "", false, errNameClaimed
	}
	// Refresh LastSeenAt lazily in memory (persisted on next claim).
	n.mu.Lock()
	if cur, ok := n.claims[key]; ok {
		cur.LastSeenAt = now.Format(time.RFC3339Nano)
		n.claims[key] = cur
	}
	n.mu.Unlock()
	return c.Name, true, nil
}

func (n *NameStore) snapshotLocked() map[string]NameClaim {
	out := make(map[string]NameClaim, len(n.claims))
	for k, v := range n.claims {
		out[k] = v
	}
	return out
}
