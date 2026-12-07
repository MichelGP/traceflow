package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	maxChessRooms        = 512
	chessRoomIdleTTL     = 14 * 24 * time.Hour // Multi-day correspondence support (14 days idle!)
	maxChessBodyBytes    = 4 * 1024
	chessLongPollWait    = 8 * time.Second
	chessJoinKeyAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	chessJoinKeyLen      = 6
)

var (
	validChessCodeRe = regexp.MustCompile(`^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$`)
	validSquareRe    = regexp.MustCompile(`^[a-h][1-8]$`)

	errRoomNotFound  = errors.New("chess room not found or expired")
	errRoomCap       = errors.New("too many active chess rooms — try again soon")
	errSeatAuth      = errors.New("invalid player seat token")
	errSeatProtected = errors.New("that seat is locked by a claimed ✓ tag — link your tag on / first")
	errNotYourTurn   = errors.New("it is not your turn")
	errGameNotActive = errors.New("match is not currently in progress")
	errInvalidMove   = errors.New("invalid chess move payload")
)

type ChessSeat struct {
	Name     string  `json:"name"`
	Verified bool    `json:"verified,omitempty"`
	Score    float64 `json:"score"`
	token    string
	deviceID string
}

type persistedChessSeat struct {
	Name     string  `json:"name"`
	Verified bool    `json:"verified,omitempty"`
	Score    float64 `json:"score"`
	Token    string  `json:"token"`
	DeviceID string  `json:"deviceId,omitempty"`
}

type ChessNetMove struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Promo string `json:"promo,omitempty"`
	San   string `json:"san,omitempty"`
	Color string `json:"color"`
	Seq   int    `json:"seq"`
}

type ChessRoomSnapshot struct {
	Code              string         `json:"code"`
	Seq               int            `json:"seq"`
	Status            string         `json:"status"`
	Result            string         `json:"result,omitempty"`
	Reason            string         `json:"reason,omitempty"`
	TimeControl       string         `json:"timeControl"`
	BaseMs            int64          `json:"baseMs"`
	IncMs             int64          `json:"incMs"`
	White             *ChessSeat     `json:"white,omitempty"`
	Black             *ChessSeat     `json:"black,omitempty"`
	Turn              string         `json:"turn"`
	WhiteMs           int64          `json:"whiteMs"`
	BlackMs           int64          `json:"blackMs"`
	TurnStartedUnixMs int64          `json:"turnStartedUnixMs"`
	ServerNowMs       int64          `json:"serverNowMs"`
	UpdatedAt         string         `json:"updatedAt,omitempty"`
	Moves             []ChessNetMove `json:"moves"`
	DrawOfferBy       string         `json:"drawOfferBy,omitempty"`
	RematchBy         string         `json:"rematchBy,omitempty"`
	MyColor           string         `json:"myColor,omitempty"`
}

type persistedChessRoom struct {
	Code              string              `json:"code"`
	Seq               int                 `json:"seq"`
	Status            string              `json:"status"`
	Result            string              `json:"result,omitempty"`
	Reason            string              `json:"reason,omitempty"`
	TimeControl       string              `json:"timeControl"`
	BaseMs            int64               `json:"baseMs"`
	IncMs             int64               `json:"incMs"`
	White             *persistedChessSeat `json:"white,omitempty"`
	Black             *persistedChessSeat `json:"black,omitempty"`
	Turn              string              `json:"turn"`
	WhiteMs           int64               `json:"whiteMs"`
	BlackMs           int64               `json:"blackMs"`
	TurnStartedUnixMs int64               `json:"turnStartedUnixMs"`
	Moves             []ChessNetMove      `json:"moves"`
	DrawOfferBy       string              `json:"drawOfferBy,omitempty"`
	RematchBy         string              `json:"rematchBy,omitempty"`
	UpdatedAt         string              `json:"updatedAt"`
}

type chessRoom struct {
	code              string
	seq               int
	status            string
	result            string
	reason            string
	timeControl       string
	baseMs            int64
	incMs             int64
	white             *ChessSeat
	black             *ChessSeat
	turn              string
	whiteMs           int64
	blackMs           int64
	turnStartedUnixMs int64
	moves             []ChessNetMove
	drawOfferBy       string
	rematchBy         string
	updatedAt         time.Time
	notify            chan struct{}
}

type ChessJoinInput struct {
	Name          string
	Verified      bool
	DeviceID      string
	ExistingToken string
	ReclaimColor  string // optional: "w", "b", or "spectator"
}

type ChessJoinResult struct {
	Room          ChessRoomSnapshot `json:"room"`
	Color         string            `json:"color,omitempty"`
	SeatToken     string            `json:"seatToken,omitempty"`
	NeedsSeatPick bool              `json:"needsSeatPick,omitempty"`
	Spectator     bool              `json:"spectator,omitempty"`
}

type ChessRoomStore struct {
	filePath string
	mu       sync.Mutex
	writeMu  sync.Mutex
	rooms    map[string]*chessRoom
}

func NewChessRoomStore(filePath string) (*ChessRoomStore, error) {
	if filePath != "" {
		if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
			return nil, fmt.Errorf("create chess room store dir: %w", err)
		}
	}
	s := &ChessRoomStore{
		filePath: filePath,
		rooms:    make(map[string]*chessRoom),
	}
	if filePath != "" {
		if err := s.loadFromDisk(); err != nil {
			return nil, fmt.Errorf("load chess rooms: %w", err)
		}
	}
	return s, nil
}

func (s *ChessRoomStore) loadFromDisk() error {
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	var saved map[string]persistedChessRoom
	if err := json.Unmarshal(raw, &saved); err != nil {
		return nil
	}
	now := time.Now().UTC()
	for code, pr := range saved {
		ts, err := time.Parse(time.RFC3339Nano, pr.UpdatedAt)
		if err != nil {
			ts = now
		}
		if now.Sub(ts) > chessRoomIdleTTL {
			continue
		}
		r := &chessRoom{
			code:              pr.Code,
			seq:               pr.Seq,
			status:            pr.Status,
			result:            pr.Result,
			reason:            pr.Reason,
			timeControl:       pr.TimeControl,
			baseMs:            pr.BaseMs,
			incMs:             pr.IncMs,
			turn:              pr.Turn,
			whiteMs:           pr.WhiteMs,
			blackMs:           pr.BlackMs,
			turnStartedUnixMs: pr.TurnStartedUnixMs,
			moves:             pr.Moves,
			drawOfferBy:       pr.DrawOfferBy,
			rematchBy:         pr.RematchBy,
			updatedAt:         ts,
			notify:            make(chan struct{}),
		}
		if r.moves == nil {
			r.moves = make([]ChessNetMove, 0, 32)
		}
		if pr.White != nil {
			r.white = &ChessSeat{
				Name: pr.White.Name, Verified: pr.White.Verified, Score: pr.White.Score,
				token: pr.White.Token, deviceID: pr.White.DeviceID,
			}
		}
		if pr.Black != nil {
			r.black = &ChessSeat{
				Name: pr.Black.Name, Verified: pr.Black.Verified, Score: pr.Black.Score,
				token: pr.Black.Token, deviceID: pr.Black.DeviceID,
			}
		}
		s.rooms[code] = r
	}
	return nil
}

func (s *ChessRoomStore) snapshotPersistedLocked() map[string]persistedChessRoom {
	out := make(map[string]persistedChessRoom, len(s.rooms))
	for code, r := range s.rooms {
		movesCopy := make([]ChessNetMove, len(r.moves))
		copy(movesCopy, r.moves)
		pr := persistedChessRoom{
			Code:              r.code,
			Seq:               r.seq,
			Status:            r.status,
			Result:            r.result,
			Reason:            r.reason,
			TimeControl:       r.timeControl,
			BaseMs:            r.baseMs,
			IncMs:             r.incMs,
			Turn:              r.turn,
			WhiteMs:           r.whiteMs,
			BlackMs:           r.blackMs,
			TurnStartedUnixMs: r.turnStartedUnixMs,
			Moves:             movesCopy,
			DrawOfferBy:       r.drawOfferBy,
			RematchBy:         r.rematchBy,
			UpdatedAt:         r.updatedAt.UTC().Format(time.RFC3339Nano),
		}
		if r.white != nil {
			pr.White = &persistedChessSeat{
				Name: r.white.Name, Verified: r.white.Verified, Score: r.white.Score,
				Token: r.white.token, DeviceID: r.white.deviceID,
			}
		}
		if r.black != nil {
			pr.Black = &persistedChessSeat{
				Name: r.black.Name, Verified: r.black.Verified, Score: r.black.Score,
				Token: r.black.token, DeviceID: r.black.deviceID,
			}
		}
		out[code] = pr
	}
	return out
}

func (s *ChessRoomStore) persistSnapshot(snap map[string]persistedChessRoom) {
	if s.filePath == "" {
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_ = atomicWriteJSON(s.filePath, snap)
}

func parseChessTimeControl(tc string) (label string, baseMs int64, incMs int64) {
	switch strings.TrimSpace(strings.ToLower(tc)) {
	case "3+2":
		return "3+2", 3 * 60 * 1000, 2 * 1000
	case "5+3":
		return "5+3", 5 * 60 * 1000, 3 * 1000
	case "10+0":
		return "10+0", 10 * 60 * 1000, 0
	default:
		return "unlimited", 0, 0
	}
}

func sanitizeDeviceID(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) > 48 {
		s = s[:48]
	}
	return s
}

func randomSeatToken() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func randomJoinCode() string {
	out := make([]byte, chessJoinKeyLen)
	maxIdx := big.NewInt(int64(len(chessJoinKeyAlphabet)))
	for i := range out {
		n, err := rand.Int(rand.Reader, maxIdx)
		if err != nil {
			out[i] = chessJoinKeyAlphabet[i%len(chessJoinKeyAlphabet)]
			continue
		}
		out[i] = chessJoinKeyAlphabet[n.Int64()]
	}
	return string(out)
}

func (s *ChessRoomStore) pruneLocked(now time.Time) {
	for code, r := range s.rooms {
		if now.Sub(r.updatedAt) > chessRoomIdleTTL {
			delete(s.rooms, code)
		}
	}
	// If still at capacity, evict the single oldest room (preferring finished rooms first)
	if len(s.rooms) >= maxChessRooms {
		var victim string
		var oldest time.Time
		for code, r := range s.rooms {
			if victim == "" || (r.status == "finished" && s.rooms[victim].status != "finished") || r.updatedAt.Before(oldest) {
				victim = code
				oldest = r.updatedAt
			}
		}
		if victim != "" {
			delete(s.rooms, victim)
		}
	}
}

func (r *chessRoom) bumpLocked(now time.Time) {
	r.seq++
	r.updatedAt = now
	close(r.notify)
	r.notify = make(chan struct{})
}

func (r *chessRoom) snapshotLocked(now time.Time, myColor string) ChessRoomSnapshot {
	nowMs := now.UnixMilli()
	var wCopy, bCopy *ChessSeat
	if r.white != nil {
		c := *r.white
		c.token = ""
		c.deviceID = ""
		wCopy = &c
	}
	if r.black != nil {
		c := *r.black
		c.token = ""
		c.deviceID = ""
		bCopy = &c
	}
	moves := make([]ChessNetMove, len(r.moves))
	copy(moves, r.moves)

	wMs := r.whiteMs
	bMs := r.blackMs
	if r.status == "playing" && r.baseMs > 0 && len(r.moves) >= 1 && r.turnStartedUnixMs > 0 {
		elapsed := nowMs - r.turnStartedUnixMs
		if elapsed > 0 {
			if r.turn == "w" {
				wMs -= elapsed
				if wMs < 0 {
					wMs = 0
				}
			} else {
				bMs -= elapsed
				if bMs < 0 {
					bMs = 0
				}
			}
		}
	}

	return ChessRoomSnapshot{
		Code:              r.code,
		Seq:               r.seq,
		Status:            r.status,
		Result:            r.result,
		Reason:            r.reason,
		TimeControl:       r.timeControl,
		BaseMs:            r.baseMs,
		IncMs:             r.incMs,
		White:             wCopy,
		Black:             bCopy,
		Turn:              r.turn,
		WhiteMs:           wMs,
		BlackMs:           bMs,
		TurnStartedUnixMs: r.turnStartedUnixMs,
		ServerNowMs:       nowMs,
		UpdatedAt:         r.updatedAt.UTC().Format(time.RFC3339),
		Moves:             moves,
		DrawOfferBy:       r.drawOfferBy,
		RematchBy:         r.rematchBy,
		MyColor:           myColor,
	}
}

func (r *chessRoom) seatForTokenLocked(tok string) string {
	if tok == "" {
		return ""
	}
	if r.white != nil && r.white.token != "" && subtle.ConstantTimeCompare([]byte(r.white.token), []byte(tok)) == 1 {
		return "w"
	}
	if r.black != nil && r.black.token != "" && subtle.ConstantTimeCompare([]byte(r.black.token), []byte(tok)) == 1 {
		return "b"
	}
	return ""
}

func (r *chessRoom) seatForDeviceLocked(dev string) string {
	if dev == "" {
		return ""
	}
	if r.white != nil && r.white.deviceID != "" && subtle.ConstantTimeCompare([]byte(r.white.deviceID), []byte(dev)) == 1 {
		return "w"
	}
	if r.black != nil && r.black.deviceID != "" && subtle.ConstantTimeCompare([]byte(r.black.deviceID), []byte(dev)) == 1 {
		return "b"
	}
	return ""
}

func (r *chessRoom) seatForVerifiedNameLocked(name string) string {
	if name == "" {
		return ""
	}
	low := strings.ToLower(name)
	if r.white != nil && strings.ToLower(r.white.Name) == low {
		return "w"
	}
	if r.black != nil && strings.ToLower(r.black.Name) == low {
		return "b"
	}
	return ""
}

func (r *chessRoom) seatByColorLocked(color string) *ChessSeat {
	if color == "w" {
		return r.white
	}
	if color == "b" {
		return r.black
	}
	return nil
}

func (r *chessRoom) finishLocked(result, reason string) {
	if r.status == "finished" {
		return
	}
	r.status = "finished"
	r.result = result
	r.reason = reason
	r.drawOfferBy = ""
	r.turnStartedUnixMs = 0
	switch result {
	case "white":
		if r.white != nil {
			r.white.Score += 1
		}
	case "black":
		if r.black != nil {
			r.black.Score += 1
		}
	case "draw":
		if r.white != nil {
			r.white.Score += 0.5
		}
		if r.black != nil {
			r.black.Score += 0.5
		}
	}
}

func (s *ChessRoomStore) Create(playerName string, verified bool, deviceID, side, timeControl string) (ChessRoomSnapshot, string, string, error) {
	name := sanitizeTag(playerName)
	if name == "" {
		name = "Player"
	}
	dev := sanitizeDeviceID(deviceID)
	tcLabel, baseMs, incMs := parseChessTimeControl(timeControl)
	chosenSide := strings.ToLower(strings.TrimSpace(side))
	if chosenSide != "w" && chosenSide != "b" {
		b := make([]byte, 1)
		_, _ = rand.Read(b)
		if b[0]%2 == 0 {
			chosenSide = "w"
		} else {
			chosenSide = "b"
		}
	}

	now := time.Now().UTC()
	s.mu.Lock()
	s.pruneLocked(now)
	if len(s.rooms) >= maxChessRooms {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, "", "", errRoomCap
	}

	var code string
	for tries := 0; tries < 24; tries++ {
		c := randomJoinCode()
		if _, exists := s.rooms[c]; !exists {
			code = c
			break
		}
	}
	if code == "" {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, "", "", errRoomCap
	}

	tok := randomSeatToken()
	seat := &ChessSeat{Name: name, Verified: verified, token: tok, deviceID: dev}
	room := &chessRoom{
		code:        code,
		seq:         1,
		status:      "waiting",
		timeControl: tcLabel,
		baseMs:      baseMs,
		incMs:       incMs,
		turn:        "w",
		whiteMs:     baseMs,
		blackMs:     baseMs,
		moves:       make([]ChessNetMove, 0, 64),
		updatedAt:   now,
		notify:      make(chan struct{}),
	}
	if chosenSide == "w" {
		room.white = seat
	} else {
		room.black = seat
	}
	s.rooms[code] = room
	snap := room.snapshotLocked(now, chosenSide)
	diskSnap := s.snapshotPersistedLocked()
	s.mu.Unlock()

	s.persistSnapshot(diskSnap)
	return snap, chosenSide, tok, nil
}

// Join implements 4-layer automatic seat recovery so players are NEVER locked out by
// "room already has two players" after closing Safari, locking their phone, or switching devices.
func (s *ChessRoomStore) Join(code string, in ChessJoinInput) (ChessJoinResult, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessJoinResult{}, errRoomNotFound
	}
	name := sanitizeTag(in.Name)
	if name == "" {
		name = "Challenger"
	}
	dev := sanitizeDeviceID(in.DeviceID)
	reclaim := strings.ToLower(strings.TrimSpace(in.ReclaimColor))

	now := time.Now().UTC()
	s.mu.Lock()
	s.pruneLocked(now)
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ChessJoinResult{}, errRoomNotFound
	}

	if reclaim == "spectator" {
		snap := room.snapshotLocked(now, "")
		s.mu.Unlock()
		return ChessJoinResult{Room: snap, Spectator: true}, nil
	}

	// Layer 1: Exact seatToken match (from localStorage)
	if seatColor := room.seatForTokenLocked(in.ExistingToken); seatColor != "" {
		seat := room.seatByColorLocked(seatColor)
		if dev != "" && seat != nil && seat.deviceID != dev {
			seat.deviceID = dev
			diskSnap := s.snapshotPersistedLocked()
			snap := room.snapshotLocked(now, seatColor)
			s.mu.Unlock()
			s.persistSnapshot(diskSnap)
			return ChessJoinResult{Room: snap, Color: seatColor, SeatToken: seat.token}, nil
		}
		snap := room.snapshotLocked(now, seatColor)
		tok := seat.token
		s.mu.Unlock()
		return ChessJoinResult{Room: snap, Color: seatColor, SeatToken: tok}, nil
	}

	// Layer 2: Persistent deviceId match (survives lost room entry or fresh tab)
	if seatColor := room.seatForDeviceLocked(dev); seatColor != "" {
		seat := room.seatByColorLocked(seatColor)
		snap := room.snapshotLocked(now, seatColor)
		tok := seat.token
		s.mu.Unlock()
		return ChessJoinResult{Room: snap, Color: seatColor, SeatToken: tok}, nil
	}

	// Layer 3: Verified claimed tag match (seamless phone <-> laptop handoff!)
	if in.Verified {
		if seatColor := room.seatForVerifiedNameLocked(name); seatColor != "" {
			seat := room.seatByColorLocked(seatColor)
			seat.Verified = true
			if dev != "" {
				seat.deviceID = dev
			}
			room.updatedAt = now
			snap := room.snapshotLocked(now, seatColor)
			tok := seat.token
			diskSnap := s.snapshotPersistedLocked()
			s.mu.Unlock()
			s.persistSnapshot(diskSnap)
			return ChessJoinResult{Room: snap, Color: seatColor, SeatToken: tok}, nil
		}
	}

	// Open seat available -> join cleanly as opponent!
	if room.white == nil || room.black == nil {
		tok := randomSeatToken()
		seat := &ChessSeat{Name: name, Verified: in.Verified, token: tok, deviceID: dev}
		var assigned string
		if room.white == nil {
			room.white = seat
			assigned = "w"
		} else {
			room.black = seat
			assigned = "b"
		}
		room.status = "playing"
		room.bumpLocked(now)
		snap := room.snapshotLocked(now, assigned)
		diskSnap := s.snapshotPersistedLocked()
		s.mu.Unlock()
		s.persistSnapshot(diskSnap)
		return ChessJoinResult{Room: snap, Color: assigned, SeatToken: tok}, nil
	}

	// Layer 4: Room already has 2 players -> allow reclaiming an unclaimed seat (or prompt seat picker!)
	if reclaim == "w" || reclaim == "b" {
		seat := room.seatByColorLocked(reclaim)
		if seat.Verified {
			// Protected seat! Only verified owner (handled in Layer 3) may reclaim it.
			s.mu.Unlock()
			return ChessJoinResult{}, errSeatProtected
		}
		// Unclaimed seat -> seamlessly issue fresh seatToken & bind new device!
		seat.token = randomSeatToken()
		if dev != "" {
			seat.deviceID = dev
		}
		room.updatedAt = now
		snap := room.snapshotLocked(now, reclaim)
		tok := seat.token
		diskSnap := s.snapshotPersistedLocked()
		s.mu.Unlock()
		s.persistSnapshot(diskSnap)
		return ChessJoinResult{Room: snap, Color: reclaim, SeatToken: tok}, nil
	}

	// Neither matched nor explicitly picked -> return graceful seat-picker prompt (NO 409 wall!)
	snap := room.snapshotLocked(now, "")
	s.mu.Unlock()
	return ChessJoinResult{Room: snap, NeedsSeatPick: true}, nil
}

// WaitState returns immediately if room.seq > sinceSeq, or waits up to chessLongPollWait for an update.
func (s *ChessRoomStore) WaitState(ctx context.Context, code string, sinceSeq int, seatToken string) (ChessRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessRoomSnapshot{}, errRoomNotFound
	}

	s.mu.Lock()
	now := time.Now().UTC()
	s.pruneLocked(now)
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	if sinceSeq <= 0 || room.seq > sinceSeq {
		snap := room.snapshotLocked(now, room.seatForTokenLocked(seatToken))
		s.mu.Unlock()
		return snap, nil
	}
	ch := room.notify
	s.mu.Unlock()

	timer := time.NewTimer(chessLongPollWait)
	defer timer.Stop()

	select {
	case <-ch:
	case <-timer.C:
	case <-ctx.Done():
		return ChessRoomSnapshot{}, ctx.Err()
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	room, ok = s.rooms[code]
	if !ok {
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	return room.snapshotLocked(time.Now().UTC(), room.seatForTokenLocked(seatToken)), nil
}

type ChessMoveInput struct {
	SeatToken string `json:"seatToken"`
	From      string `json:"from"`
	To        string `json:"to"`
	Promo     string `json:"promo,omitempty"`
	San       string `json:"san,omitempty"`
	Result    string `json:"result,omitempty"`
	Reason    string `json:"reason,omitempty"`
}

func (s *ChessRoomStore) SubmitMove(code string, in ChessMoveInput) (ChessRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	from := strings.ToLower(strings.TrimSpace(in.From))
	to := strings.ToLower(strings.TrimSpace(in.To))
	promo := strings.ToLower(strings.TrimSpace(in.Promo))
	if !validSquareRe.MatchString(from) || !validSquareRe.MatchString(to) || from == to {
		return ChessRoomSnapshot{}, errInvalidMove
	}
	if promo != "" && promo != "q" && promo != "r" && promo != "b" && promo != "n" {
		return ChessRoomSnapshot{}, errInvalidMove
	}
	san := strings.TrimSpace(in.San)
	if len(san) > 12 {
		san = san[:12]
	}

	now := time.Now().UTC()
	nowMs := now.UnixMilli()

	s.mu.Lock()
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	color := room.seatForTokenLocked(in.SeatToken)
	if color == "" {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errSeatAuth
	}
	if room.status != "playing" {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errGameNotActive
	}
	if room.turn != color {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errNotYourTurn
	}

	// Update server-synced blitz clocks (unlimited rooms never time out across days!)
	if room.baseMs > 0 {
		if len(room.moves) >= 1 && room.turnStartedUnixMs > 0 {
			elapsed := nowMs - room.turnStartedUnixMs
			if elapsed < 0 {
				elapsed = 0
			}
			if color == "w" {
				room.whiteMs -= elapsed
				if room.whiteMs <= 0 {
					room.whiteMs = 0
					room.finishLocked("black", "timeout")
					room.bumpLocked(now)
					snap := room.snapshotLocked(now, color)
					diskSnap := s.snapshotPersistedLocked()
					s.mu.Unlock()
					s.persistSnapshot(diskSnap)
					return snap, nil
				}
				room.whiteMs += room.incMs
			} else {
				room.blackMs -= elapsed
				if room.blackMs <= 0 {
					room.blackMs = 0
					room.finishLocked("white", "timeout")
					room.bumpLocked(now)
					snap := room.snapshotLocked(now, color)
					diskSnap := s.snapshotPersistedLocked()
					s.mu.Unlock()
					s.persistSnapshot(diskSnap)
					return snap, nil
				}
				room.blackMs += room.incMs
			}
		}
		room.turnStartedUnixMs = nowMs
	}

	room.moves = append(room.moves, ChessNetMove{
		From:  from,
		To:    to,
		Promo: promo,
		San:   san,
		Color: color,
		Seq:   len(room.moves) + 1,
	})
	if room.drawOfferBy != "" && room.drawOfferBy != color {
		room.drawOfferBy = ""
	}
	if color == "w" {
		room.turn = "b"
	} else {
		room.turn = "w"
	}

	switch strings.ToLower(strings.TrimSpace(in.Result)) {
	case "white", "black", "draw":
		reason := strings.ToLower(strings.TrimSpace(in.Reason))
		switch reason {
		case "checkmate", "stalemate", "fifty_move", "threefold", "insufficient":
		default:
			reason = "checkmate"
		}
		room.finishLocked(strings.ToLower(strings.TrimSpace(in.Result)), reason)
	}

	room.bumpLocked(now)
	snap := room.snapshotLocked(now, color)
	diskSnap := s.snapshotPersistedLocked()
	s.mu.Unlock()

	s.persistSnapshot(diskSnap)
	return snap, nil
}

func (s *ChessRoomStore) Action(code, seatToken, action string) (ChessRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessRoomSnapshot{}, errRoomNotFound
	}

	now := time.Now().UTC()
	nowMs := now.UnixMilli()

	s.mu.Lock()
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	color := room.seatForTokenLocked(seatToken)
	if color == "" {
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errSeatAuth
	}

	changed := false
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "resign":
		if room.status == "playing" {
			if color == "w" {
				room.finishLocked("black", "resign")
			} else {
				room.finishLocked("white", "resign")
			}
			room.bumpLocked(now)
			changed = true
		}

	case "offer_draw":
		if room.status != "playing" {
			s.mu.Unlock()
			return ChessRoomSnapshot{}, errGameNotActive
		}
		if room.drawOfferBy != "" && room.drawOfferBy != color {
			room.finishLocked("draw", "draw_agreed")
		} else {
			room.drawOfferBy = color
		}
		room.bumpLocked(now)
		changed = true

	case "accept_draw":
		if room.status != "playing" {
			s.mu.Unlock()
			return ChessRoomSnapshot{}, errGameNotActive
		}
		if room.drawOfferBy != "" && room.drawOfferBy != color {
			room.finishLocked("draw", "draw_agreed")
			room.bumpLocked(now)
			changed = true
		}

	case "flag":
		if room.status == "playing" && room.baseMs > 0 && len(room.moves) >= 1 && room.turnStartedUnixMs > 0 {
			elapsed := nowMs - room.turnStartedUnixMs
			if room.turn == "w" && room.whiteMs-elapsed <= 0 {
				room.whiteMs = 0
				room.finishLocked("black", "timeout")
				room.bumpLocked(now)
				changed = true
			} else if room.turn == "b" && room.blackMs-elapsed <= 0 {
				room.blackMs = 0
				room.finishLocked("white", "timeout")
				room.bumpLocked(now)
				changed = true
			}
		}

	case "rematch":
		if room.status == "finished" && room.white != nil && room.black != nil {
			if room.rematchBy != "" && room.rematchBy != color {
				room.white, room.black = room.black, room.white
				room.status = "playing"
				room.result = ""
				room.reason = ""
				room.turn = "w"
				room.whiteMs = room.baseMs
				room.blackMs = room.baseMs
				room.turnStartedUnixMs = 0
				room.moves = room.moves[:0]
				room.drawOfferBy = ""
				room.rematchBy = ""
			} else {
				room.rematchBy = color
			}
			room.bumpLocked(now)
			changed = true
		}

	default:
		s.mu.Unlock()
		return ChessRoomSnapshot{}, errors.New("unknown room action")
	}

	snap := room.snapshotLocked(now, room.seatForTokenLocked(seatToken))
	var diskSnap map[string]persistedChessRoom
	if changed {
		diskSnap = s.snapshotPersistedLocked()
	}
	s.mu.Unlock()

	if changed {
		s.persistSnapshot(diskSnap)
	}
	return snap, nil
}
