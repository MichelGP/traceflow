package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"math/big"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	maxChessRooms         = 256
	chessRoomIdleTTL      = 30 * time.Minute
	maxChessBodyBytes     = 4 * 1024
	chessLongPollWait     = 8 * time.Second
	chessJoinKeyAlphabet  = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	chessJoinKeyLen       = 6
)

var (
	validChessCodeRe = regexp.MustCompile(`^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$`)
	validSquareRe    = regexp.MustCompile(`^[a-h][1-8]$`)

	errRoomNotFound  = errors.New("chess room not found or expired")
	errRoomFull      = errors.New("chess room already has two players")
	errRoomCap       = errors.New("too many active chess rooms — try again soon")
	errSeatAuth      = errors.New("invalid player seat token")
	errNotYourTurn   = errors.New("it is not your turn")
	errGameNotActive = errors.New("match is not currently in progress")
	errInvalidMove   = errors.New("invalid chess move payload")
)

type ChessSeat struct {
	Name     string  `json:"name"`
	Verified bool    `json:"verified,omitempty"`
	Score    float64 `json:"score"`
	token    string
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
	Moves             []ChessNetMove `json:"moves"`
	DrawOfferBy       string         `json:"drawOfferBy,omitempty"`
	RematchBy         string         `json:"rematchBy,omitempty"`
	MyColor           string         `json:"myColor,omitempty"`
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

type ChessRoomStore struct {
	mu    sync.Mutex
	rooms map[string]*chessRoom
}

func NewChessRoomStore() *ChessRoomStore {
	return &ChessRoomStore{
		rooms: make(map[string]*chessRoom),
	}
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
		wCopy = &c
	}
	if r.black != nil {
		c := *r.black
		c.token = ""
		bCopy = &c
	}
	moves := make([]ChessNetMove, len(r.moves))
	copy(moves, r.moves)

	// Project live clocks without mutating state during read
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

func (s *ChessRoomStore) Create(playerName string, verified bool, side, timeControl string) (ChessRoomSnapshot, string, string, error) {
	name := sanitizeTag(playerName)
	if name == "" {
		name = "Player"
	}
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
	defer s.mu.Unlock()

	s.pruneLocked(now)
	if len(s.rooms) >= maxChessRooms {
		return ChessRoomSnapshot{}, "", "", errRoomCap
	}

	var code string
	for tries := 0; tries < 20; tries++ {
		c := randomJoinCode()
		if _, exists := s.rooms[c]; !exists {
			code = c
			break
		}
	}
	if code == "" {
		return ChessRoomSnapshot{}, "", "", errRoomCap
	}

	tok := randomSeatToken()
	seat := &ChessSeat{Name: name, Verified: verified, token: tok}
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
	return room.snapshotLocked(now, chosenSide), chosenSide, tok, nil
}

func (s *ChessRoomStore) Join(code, playerName string, verified bool, existingToken string) (ChessRoomSnapshot, string, string, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessRoomSnapshot{}, "", "", errRoomNotFound
	}
	name := sanitizeTag(playerName)
	if name == "" {
		name = "Challenger"
	}

	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()

	s.pruneLocked(now)
	room, ok := s.rooms[code]
	if !ok {
		return ChessRoomSnapshot{}, "", "", errRoomNotFound
	}

	// Reconnect if caller already holds a valid seat token for this room
	if seatColor := room.seatForTokenLocked(existingToken); seatColor != "" {
		return room.snapshotLocked(now, seatColor), seatColor, existingToken, nil
	}

	if room.white != nil && room.black != nil {
		return ChessRoomSnapshot{}, "", "", errRoomFull
	}

	tok := randomSeatToken()
	seat := &ChessSeat{Name: name, Verified: verified, token: tok}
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
	return room.snapshotLocked(now, assigned), assigned, tok, nil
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
	defer s.mu.Unlock()

	room, ok := s.rooms[code]
	if !ok {
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	color := room.seatForTokenLocked(in.SeatToken)
	if color == "" {
		return ChessRoomSnapshot{}, errSeatAuth
	}
	if room.status != "playing" {
		return ChessRoomSnapshot{}, errGameNotActive
	}
	if room.turn != color {
		return ChessRoomSnapshot{}, errNotYourTurn
	}

	// Update server-synced blitz clocks (clocks start ticking after move 1)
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
					return room.snapshotLocked(now, color), nil
				}
				room.whiteMs += room.incMs
			} else {
				room.blackMs -= elapsed
				if room.blackMs <= 0 {
					room.blackMs = 0
					room.finishLocked("white", "timeout")
					room.bumpLocked(now)
					return room.snapshotLocked(now, color), nil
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
	// Moving implicitly declines any open draw offer from opponent
	if room.drawOfferBy != "" && room.drawOfferBy != color {
		room.drawOfferBy = ""
	}
	if color == "w" {
		room.turn = "b"
	} else {
		room.turn = "w"
	}

	// Apply deterministic FIDE game-over state reported by player's engine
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
	return room.snapshotLocked(now, color), nil
}

func (s *ChessRoomStore) Action(code, seatToken, action string) (ChessRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ChessRoomSnapshot{}, errRoomNotFound
	}

	now := time.Now().UTC()
	nowMs := now.UnixMilli()

	s.mu.Lock()
	defer s.mu.Unlock()

	room, ok := s.rooms[code]
	if !ok {
		return ChessRoomSnapshot{}, errRoomNotFound
	}
	color := room.seatForTokenLocked(seatToken)
	if color == "" {
		return ChessRoomSnapshot{}, errSeatAuth
	}

	switch strings.ToLower(strings.TrimSpace(action)) {
	case "resign":
		if room.status != "playing" {
			return room.snapshotLocked(now, color), nil
		}
		if color == "w" {
			room.finishLocked("black", "resign")
		} else {
			room.finishLocked("white", "resign")
		}
		room.bumpLocked(now)

	case "offer_draw":
		if room.status != "playing" {
			return ChessRoomSnapshot{}, errGameNotActive
		}
		if room.drawOfferBy != "" && room.drawOfferBy != color {
			room.finishLocked("draw", "draw_agreed")
		} else {
			room.drawOfferBy = color
		}
		room.bumpLocked(now)

	case "accept_draw":
		if room.status != "playing" {
			return ChessRoomSnapshot{}, errGameNotActive
		}
		if room.drawOfferBy != "" && room.drawOfferBy != color {
			room.finishLocked("draw", "draw_agreed")
			room.bumpLocked(now)
		}

	case "flag":
		if room.status == "playing" && room.baseMs > 0 && len(room.moves) >= 1 && room.turnStartedUnixMs > 0 {
			elapsed := nowMs - room.turnStartedUnixMs
			if room.turn == "w" && room.whiteMs-elapsed <= 0 {
				room.whiteMs = 0
				room.finishLocked("black", "timeout")
				room.bumpLocked(now)
			} else if room.turn == "b" && room.blackMs-elapsed <= 0 {
				room.blackMs = 0
				room.finishLocked("white", "timeout")
				room.bumpLocked(now)
			}
		}

	case "rematch":
		if room.status != "finished" || room.white == nil || room.black == nil {
			return room.snapshotLocked(now, color), nil
		}
		if room.rematchBy != "" && room.rematchBy != color {
			// Both players agreed! Swap colors & start a fresh game!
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

	default:
		return ChessRoomSnapshot{}, errors.New("unknown room action")
	}

	return room.snapshotLocked(now, room.seatForTokenLocked(seatToken)), nil
}
