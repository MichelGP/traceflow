package main

import (
	"context"
	"crypto/subtle"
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
	maxShipRooms      = 512
	shipRoomIdleTTL   = 14 * 24 * time.Hour // 14-day multi-day persistence!
	maxShipBodyBytes  = 8 * 1024
	shipLongPollWait  = 8 * time.Second
	shipGridSize      = 10
)

var (
	shipFleetSpec = map[string]int{
		"dreadnought": 5,
		"cruiser":     4,
		"destroyer":   3,
		"corvette":    3,
		"scout":       2,
	}

	errShipRoomNotFound  = errors.New("ship battle room not found or expired")
	errShipRoomCap       = errors.New("too many active ship battle rooms — try again soon")
	errShipSeatAuth      = errors.New("invalid player seat token")
	errShipSeatProtected = errors.New("that seat is locked by a claimed ✓ tag — link your tag on / first")
	errShipInvalidFleet  = errors.New("invalid 5-ship fleet layout (must fit 10x10 without overlap)")
	errShipAlreadyPlaced = errors.New("fleet is already locked in for this round")
	errShipNotPlaying    = errors.New("battle is not currently active")
	errShipNotYourTurn   = errors.New("waiting for opponent's salvo")
	errShipInvalidShot   = errors.New("shot coordinates out of 10x10 sector")
	errShipDuplicateShot = errors.New("that sector was already fired upon")
)

type ShipPlacement struct {
	ID   string `json:"id"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
	Dir  string `json:"dir"` // "h" or "v"
	Len  int    `json:"len"`
	Hits int    `json:"hits,omitempty"`
	Sunk bool   `json:"sunk,omitempty"`
}

type ShipShot struct {
	X      int    `json:"x"`
	Y      int    `json:"y"`
	Hit    bool   `json:"hit"`
	SunkID string `json:"sunkId,omitempty"`
	Seq    int    `json:"seq"`
}

type ShipSeatPublic struct {
	Name       string `json:"name"`
	Verified   bool   `json:"verified,omitempty"`
	Score      int    `json:"score"`
	Ready      bool   `json:"ready"`
	ShipsLeft  int    `json:"shipsLeft"`
	ShotsFired int    `json:"shotsFired"`
	Hits       int    `json:"hits"`
}

type shipSeat struct {
	Name       string          `json:"name"`
	Verified   bool            `json:"verified,omitempty"`
	Score      int             `json:"score"`
	Token      string          `json:"token"`
	DeviceID   string          `json:"deviceId,omitempty"`
	Ready      bool            `json:"ready"`
	Fleet      []ShipPlacement `json:"fleet,omitempty"`
	ShotsFired []ShipShot      `json:"shotsFired,omitempty"` // shots fired BY this player at opponent
}

type ShipRoomSnapshot struct {
	Code        string          `json:"code"`
	Seq         int             `json:"seq"`
	Status      string          `json:"status"` // "waiting" | "placing" | "playing" | "finished"
	Winner      string          `json:"winner,omitempty"`
	Reason      string          `json:"reason,omitempty"`
	Turn        string          `json:"turn"` // "p1" | "p2"
	P1          *ShipSeatPublic `json:"p1,omitempty"`
	P2          *ShipSeatPublic `json:"p2,omitempty"`
	MyRole      string          `json:"myRole,omitempty"` // "p1" | "p2" | "" (spectator)
	MyFleet     []ShipPlacement `json:"myFleet,omitempty"`
	EnemySunk   []ShipPlacement `json:"enemySunk,omitempty"` // strict fog-of-war: ONLY sunk enemy ships (or all on finished!)
	MyShots     []ShipShot      `json:"myShots,omitempty"`
	EnemyShots  []ShipShot      `json:"enemyShots,omitempty"`
	RematchBy   string          `json:"rematchBy,omitempty"`
	UpdatedAt   string          `json:"updatedAt,omitempty"`
	LastEvent   string          `json:"lastEvent,omitempty"`
}

type persistedShipRoom struct {
	Code       string    `json:"code"`
	Seq        int       `json:"seq"`
	Status     string    `json:"status"`
	Winner     string    `json:"winner,omitempty"`
	Reason     string    `json:"reason,omitempty"`
	Turn       string    `json:"turn"`
	FirstTurn  string    `json:"firstTurn"`
	P1         *shipSeat `json:"p1,omitempty"`
	P2         *shipSeat `json:"p2,omitempty"`
	RematchBy  string    `json:"rematchBy,omitempty"`
	LastEvent  string    `json:"lastEvent,omitempty"`
	UpdatedAt  string    `json:"updatedAt"`
}

type shipRoom struct {
	code      string
	seq       int
	status    string
	winner    string
	reason    string
	turn      string
	firstTurn string
	p1        *shipSeat
	p2        *shipSeat
	rematchBy string
	lastEvent string
	updatedAt time.Time
	notify    chan struct{}
}

type ShipJoinInput struct {
	Name          string
	Verified      bool
	DeviceID      string
	ExistingToken string
	ReclaimRole   string // optional: "p1", "p2", or "spectator"
}

type ShipJoinResult struct {
	Room          ShipRoomSnapshot `json:"room"`
	Role          string           `json:"role,omitempty"`
	SeatToken     string           `json:"seatToken,omitempty"`
	NeedsSeatPick bool             `json:"needsSeatPick,omitempty"`
	Spectator     bool             `json:"spectator,omitempty"`
}

type ShipRoomStore struct {
	filePath string
	mu       sync.Mutex
	writeMu  sync.Mutex
	rooms    map[string]*shipRoom
}

func NewShipRoomStore(filePath string) (*ShipRoomStore, error) {
	if filePath != "" {
		if err := os.MkdirAll(filepath.Dir(filePath), 0o755); err != nil {
			return nil, fmt.Errorf("create ship room dir: %w", err)
		}
	}
	s := &ShipRoomStore{
		filePath: filePath,
		rooms:    make(map[string]*shipRoom),
	}
	if filePath != "" {
		if err := s.loadFromDisk(); err != nil {
			return nil, fmt.Errorf("load ship rooms: %w", err)
		}
	}
	return s, nil
}

func (s *ShipRoomStore) loadFromDisk() error {
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	var saved map[string]persistedShipRoom
	if err := json.Unmarshal(raw, &saved); err != nil {
		return nil
	}
	now := time.Now().UTC()
	for code, pr := range saved {
		ts, err := time.Parse(time.RFC3339Nano, pr.UpdatedAt)
		if err != nil {
			ts = now
		}
		if now.Sub(ts) > shipRoomIdleTTL {
			continue
		}
		r := &shipRoom{
			code:      pr.Code,
			seq:       pr.Seq,
			status:    pr.Status,
			winner:    pr.Winner,
			reason:    pr.Reason,
			turn:      pr.Turn,
			firstTurn: pr.FirstTurn,
			p1:        pr.P1,
			p2:        pr.P2,
			rematchBy: pr.RematchBy,
			lastEvent: pr.LastEvent,
			updatedAt: ts,
			notify:    make(chan struct{}),
		}
		if r.firstTurn == "" {
			r.firstTurn = "p1"
		}
		s.rooms[code] = r
	}
	return nil
}

func cloneSeat(src *shipSeat) *shipSeat {
	if src == nil {
		return nil
	}
	c := *src
	if len(src.Fleet) > 0 {
		c.Fleet = make([]ShipPlacement, len(src.Fleet))
		copy(c.Fleet, src.Fleet)
	}
	if len(src.ShotsFired) > 0 {
		c.ShotsFired = make([]ShipShot, len(src.ShotsFired))
		copy(c.ShotsFired, src.ShotsFired)
	}
	return &c
}

func (s *ShipRoomStore) snapshotPersistedLocked() map[string]persistedShipRoom {
	out := make(map[string]persistedShipRoom, len(s.rooms))
	for code, r := range s.rooms {
		out[code] = persistedShipRoom{
			Code:      r.code,
			Seq:       r.seq,
			Status:    r.status,
			Winner:    r.winner,
			Reason:    r.reason,
			Turn:      r.turn,
			FirstTurn: r.firstTurn,
			P1:        cloneSeat(r.p1),
			P2:        cloneSeat(r.p2),
			RematchBy: r.rematchBy,
			LastEvent: r.lastEvent,
			UpdatedAt: r.updatedAt.UTC().Format(time.RFC3339Nano),
		}
	}
	return out
}

func (s *ShipRoomStore) persistSnapshot(snap map[string]persistedShipRoom) {
	if s.filePath == "" {
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_ = atomicWriteJSON(s.filePath, snap)
}

func (s *ShipRoomStore) pruneLocked(now time.Time) {
	for code, r := range s.rooms {
		if now.Sub(r.updatedAt) > shipRoomIdleTTL {
			delete(s.rooms, code)
		}
	}
	if len(s.rooms) >= maxShipRooms {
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

func (r *shipRoom) bumpLocked(now time.Time) {
	r.seq++
	r.updatedAt = now
	close(r.notify)
	r.notify = make(chan struct{})
}

func seatPublicInfo(st *shipSeat) *ShipSeatPublic {
	if st == nil {
		return nil
	}
	left := 0
	if st.Ready {
		for _, sh := range st.Fleet {
			if !sh.Sunk {
				left++
			}
		}
	} else {
		left = len(shipFleetSpec)
	}
	hits := 0
	for _, shot := range st.ShotsFired {
		if shot.Hit {
			hits++
		}
	}
	return &ShipSeatPublic{
		Name:       st.Name,
		Verified:   st.Verified,
		Score:      st.Score,
		Ready:      st.Ready,
		ShipsLeft:  left,
		ShotsFired: len(st.ShotsFired),
		Hits:       hits,
	}
}

func (r *shipRoom) roleForTokenLocked(tok string) string {
	if tok == "" {
		return ""
	}
	if r.p1 != nil && r.p1.Token != "" && subtle.ConstantTimeCompare([]byte(r.p1.Token), []byte(tok)) == 1 {
		return "p1"
	}
	if r.p2 != nil && r.p2.Token != "" && subtle.ConstantTimeCompare([]byte(r.p2.Token), []byte(tok)) == 1 {
		return "p2"
	}
	return ""
}

func (r *shipRoom) roleForDeviceLocked(dev string) string {
	if dev == "" {
		return ""
	}
	if r.p1 != nil && r.p1.DeviceID != "" && subtle.ConstantTimeCompare([]byte(r.p1.DeviceID), []byte(dev)) == 1 {
		return "p1"
	}
	if r.p2 != nil && r.p2.DeviceID != "" && subtle.ConstantTimeCompare([]byte(r.p2.DeviceID), []byte(dev)) == 1 {
		return "p2"
	}
	return ""
}

func (r *shipRoom) roleForVerifiedNameLocked(name string) string {
	if name == "" {
		return ""
	}
	low := strings.ToLower(name)
	if r.p1 != nil && strings.ToLower(r.p1.Name) == low {
		return "p1"
	}
	if r.p2 != nil && strings.ToLower(r.p2.Name) == low {
		return "p2"
	}
	return ""
}

func (r *shipRoom) seatByRoleLocked(role string) *shipSeat {
	if role == "p1" {
		return r.p1
	}
	if role == "p2" {
		return r.p2
	}
	return nil
}

// snapshotLocked enforces strict server-side fog-of-war: un-sunk enemy ship positions are NEVER leaked!
func (r *shipRoom) snapshotLocked(viewerRole string) ShipRoomSnapshot {
	snap := ShipRoomSnapshot{
		Code:      r.code,
		Seq:       r.seq,
		Status:    r.status,
		Winner:    r.winner,
		Reason:    r.reason,
		Turn:      r.turn,
		P1:        seatPublicInfo(r.p1),
		P2:        seatPublicInfo(r.p2),
		MyRole:    viewerRole,
		RematchBy: r.rematchBy,
		UpdatedAt: r.updatedAt.UTC().Format(time.RFC3339),
		LastEvent: r.lastEvent,
	}

	var mine, enemy *shipSeat
	if viewerRole == "p1" {
		mine, enemy = r.p1, r.p2
	} else if viewerRole == "p2" {
		mine, enemy = r.p2, r.p1
	} else {
		// Spectator sees p1's shots as MyShots and p2's shots as EnemyShots, with fog-of-war until finished!
		mine, enemy = r.p1, r.p2
	}

	if mine != nil {
		if viewerRole != "" || r.status == "finished" {
			snap.MyFleet = make([]ShipPlacement, len(mine.Fleet))
			copy(snap.MyFleet, mine.Fleet)
		}
		snap.MyShots = make([]ShipShot, len(mine.ShotsFired))
		copy(snap.MyShots, mine.ShotsFired)
	}
	if enemy != nil {
		for _, sh := range enemy.Fleet {
			if sh.Sunk || r.status == "finished" {
				snap.EnemySunk = append(snap.EnemySunk, sh)
			}
		}
		snap.EnemyShots = make([]ShipShot, len(enemy.ShotsFired))
		copy(snap.EnemyShots, enemy.ShotsFired)
	}
	return snap
}

func validateFleetLayout(raw []ShipPlacement) ([]ShipPlacement, error) {
	if len(raw) != len(shipFleetSpec) {
		return nil, errShipInvalidFleet
	}
	seenID := make(map[string]bool, len(shipFleetSpec))
	var grid [shipGridSize][shipGridSize]bool
	out := make([]ShipPlacement, 0, len(raw))

	for _, item := range raw {
		id := strings.ToLower(strings.TrimSpace(item.ID))
		wantLen, ok := shipFleetSpec[id]
		if !ok || seenID[id] {
			return nil, errShipInvalidFleet
		}
		seenID[id] = true
		dir := strings.ToLower(strings.TrimSpace(item.Dir))
		if dir != "h" && dir != "v" {
			return nil, errShipInvalidFleet
		}
		for k := 0; k < wantLen; k++ {
			cx, cy := item.X, item.Y
			if dir == "h" {
				cx += k
			} else {
				cy += k
			}
			if cx < 0 || cx >= shipGridSize || cy < 0 || cy >= shipGridSize {
				return nil, errShipInvalidFleet
			}
			if grid[cy][cx] {
				return nil, errShipInvalidFleet
			}
			grid[cy][cx] = true
		}
		out = append(out, ShipPlacement{
			ID:  id,
			X:   item.X,
			Y:   item.Y,
			Dir: dir,
			Len: wantLen,
		})
	}
	return out, nil
}

func shipContains(sh ShipPlacement, x, y int) bool {
	if sh.Dir == "h" {
		return y == sh.Y && x >= sh.X && x < sh.X+sh.Len
	}
	return x == sh.X && y >= sh.Y && y < sh.Y+sh.Len
}

func (s *ShipRoomStore) Create(playerName string, verified bool, deviceID string) (ShipRoomSnapshot, string, string, error) {
	name := sanitizeTag(playerName)
	if name == "" {
		name = "Commander"
	}
	dev := sanitizeDeviceID(deviceID)
	now := time.Now().UTC()

	s.mu.Lock()
	s.pruneLocked(now)
	if len(s.rooms) >= maxShipRooms {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, "", "", errShipRoomCap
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
		return ShipRoomSnapshot{}, "", "", errShipRoomCap
	}

	tok := randomSeatToken()
	room := &shipRoom{
		code:      code,
		seq:       1,
		status:    "waiting",
		turn:      "p1",
		firstTurn: "p1",
		p1:        &shipSeat{Name: name, Verified: verified, Token: tok, DeviceID: dev},
		updatedAt: now,
		notify:    make(chan struct{}),
	}
	s.rooms[code] = room
	snap := room.snapshotLocked("p1")
	diskSnap := s.snapshotPersistedLocked()
	s.mu.Unlock()

	s.persistSnapshot(diskSnap)
	return snap, "p1", tok, nil
}

func (s *ShipRoomStore) Join(code string, in ShipJoinInput) (ShipJoinResult, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ShipJoinResult{}, errShipRoomNotFound
	}
	name := sanitizeTag(in.Name)
	if name == "" {
		name = "Admiral"
	}
	dev := sanitizeDeviceID(in.DeviceID)
	reclaim := strings.ToLower(strings.TrimSpace(in.ReclaimRole))

	now := time.Now().UTC()
	s.mu.Lock()
	s.pruneLocked(now)
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ShipJoinResult{}, errShipRoomNotFound
	}

	if reclaim == "spectator" {
		snap := room.snapshotLocked("")
		s.mu.Unlock()
		return ShipJoinResult{Room: snap, Spectator: true}, nil
	}

	// Layer 1: Exact seatToken match
	if role := room.roleForTokenLocked(in.ExistingToken); role != "" {
		st := room.seatByRoleLocked(role)
		if dev != "" && st != nil && st.DeviceID != dev {
			st.DeviceID = dev
			diskSnap := s.snapshotPersistedLocked()
			snap := room.snapshotLocked(role)
			s.mu.Unlock()
			s.persistSnapshot(diskSnap)
			return ShipJoinResult{Room: snap, Role: role, SeatToken: st.Token}, nil
		}
		snap := room.snapshotLocked(role)
		tok := st.Token
		s.mu.Unlock()
		return ShipJoinResult{Room: snap, Role: role, SeatToken: tok}, nil
	}

	// Layer 2: Persistent deviceId match
	if role := room.roleForDeviceLocked(dev); role != "" {
		st := room.seatByRoleLocked(role)
		snap := room.snapshotLocked(role)
		tok := st.Token
		s.mu.Unlock()
		return ShipJoinResult{Room: snap, Role: role, SeatToken: tok}, nil
	}

	// Layer 3: Verified claimed tag match across devices
	if in.Verified {
		if role := room.roleForVerifiedNameLocked(name); role != "" {
			st := room.seatByRoleLocked(role)
			st.Verified = true
			if dev != "" {
				st.DeviceID = dev
			}
			room.updatedAt = now
			snap := room.snapshotLocked(role)
			tok := st.Token
			diskSnap := s.snapshotPersistedLocked()
			s.mu.Unlock()
			s.persistSnapshot(diskSnap)
			return ShipJoinResult{Room: snap, Role: role, SeatToken: tok}, nil
		}
	}

	// Open seat available
	if room.p2 == nil {
		tok := randomSeatToken()
		room.p2 = &shipSeat{Name: name, Verified: in.Verified, Token: tok, DeviceID: dev}
		room.status = "placing"
		room.lastEvent = name + " joined — deploy fleets!"
		room.bumpLocked(now)
		snap := room.snapshotLocked("p2")
		diskSnap := s.snapshotPersistedLocked()
		s.mu.Unlock()
		s.persistSnapshot(diskSnap)
		return ShipJoinResult{Room: snap, Role: "p2", SeatToken: tok}, nil
	}

	// Layer 4: Room full -> reclaim unclaimed seat or show graceful seat picker (zero dead-end 409!)
	if reclaim == "p1" || reclaim == "p2" {
		st := room.seatByRoleLocked(reclaim)
		if st.Verified {
			s.mu.Unlock()
			return ShipJoinResult{}, errShipSeatProtected
		}
		st.Token = randomSeatToken()
		if dev != "" {
			st.DeviceID = dev
		}
		room.updatedAt = now
		snap := room.snapshotLocked(reclaim)
		tok := st.Token
		diskSnap := s.snapshotPersistedLocked()
		s.mu.Unlock()
		s.persistSnapshot(diskSnap)
		return ShipJoinResult{Room: snap, Role: reclaim, SeatToken: tok}, nil
	}

	snap := room.snapshotLocked("")
	s.mu.Unlock()
	return ShipJoinResult{Room: snap, NeedsSeatPick: true}, nil
}

func (s *ShipRoomStore) WaitState(ctx context.Context, code string, sinceSeq int, seatToken string) (ShipRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}

	s.mu.Lock()
	now := time.Now().UTC()
	s.pruneLocked(now)
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	if sinceSeq <= 0 || room.seq > sinceSeq {
		snap := room.snapshotLocked(room.roleForTokenLocked(seatToken))
		s.mu.Unlock()
		return snap, nil
	}
	ch := room.notify
	s.mu.Unlock()

	timer := time.NewTimer(shipLongPollWait)
	defer timer.Stop()

	select {
	case <-ch:
	case <-timer.C:
	case <-ctx.Done():
		return ShipRoomSnapshot{}, ctx.Err()
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	room, ok = s.rooms[code]
	if !ok {
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	return room.snapshotLocked(room.roleForTokenLocked(seatToken)), nil
}

func (s *ShipRoomStore) PlaceFleet(code, seatToken string, fleet []ShipPlacement) (ShipRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	valid, err := validateFleetLayout(fleet)
	if err != nil {
		return ShipRoomSnapshot{}, err
	}

	now := time.Now().UTC()
	s.mu.Lock()
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	role := room.roleForTokenLocked(seatToken)
	if role == "" {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipSeatAuth
	}
	if room.status != "waiting" && room.status != "placing" {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipAlreadyPlaced
	}
	st := room.seatByRoleLocked(role)
	st.Fleet = valid
	st.Ready = true
	st.ShotsFired = nil

	if room.p1 != nil && room.p2 != nil && room.p1.Ready && room.p2.Ready {
		room.status = "playing"
		room.turn = room.firstTurn
		room.lastEvent = "Both fleets deployed — battle stations!"
	} else {
		room.lastEvent = st.Name + " locked in fleet!"
	}
	room.bumpLocked(now)
	snap := room.snapshotLocked(role)
	diskSnap := s.snapshotPersistedLocked()
	s.mu.Unlock()

	s.persistSnapshot(diskSnap)
	return snap, nil
}

func (s *ShipRoomStore) Fire(code, seatToken string, x, y int) (ShipRoomSnapshot, ShipShot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ShipRoomSnapshot{}, ShipShot{}, errShipRoomNotFound
	}
	if x < 0 || x >= shipGridSize || y < 0 || y >= shipGridSize {
		return ShipRoomSnapshot{}, ShipShot{}, errShipInvalidShot
	}

	now := time.Now().UTC()
	s.mu.Lock()
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, ShipShot{}, errShipRoomNotFound
	}
	role := room.roleForTokenLocked(seatToken)
	if role == "" {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, ShipShot{}, errShipSeatAuth
	}
	if room.status != "playing" {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, ShipShot{}, errShipNotPlaying
	}
	if room.turn != role {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, ShipShot{}, errShipNotYourTurn
	}

	shooter := room.seatByRoleLocked(role)
	oppRole := "p2"
	if role == "p2" {
		oppRole = "p1"
	}
	target := room.seatByRoleLocked(oppRole)

	for _, prev := range shooter.ShotsFired {
		if prev.X == x && prev.Y == y {
			s.mu.Unlock()
			return ShipRoomSnapshot{}, ShipShot{}, errShipDuplicateShot
		}
	}

	shot := ShipShot{X: x, Y: y, Seq: len(shooter.ShotsFired) + 1}
	allSunk := true
	for i := range target.Fleet {
		if shipContains(target.Fleet[i], x, y) {
			shot.Hit = true
			target.Fleet[i].Hits++
			if target.Fleet[i].Hits >= target.Fleet[i].Len {
				target.Fleet[i].Sunk = true
				shot.SunkID = target.Fleet[i].ID
			}
		}
		if !target.Fleet[i].Sunk {
			allSunk = false
		}
	}
	shooter.ShotsFired = append(shooter.ShotsFired, shot)

	if allSunk {
		room.status = "finished"
		room.winner = role
		room.reason = "fleet_destroyed"
		shooter.Score++
		room.lastEvent = shooter.Name + " annihilated the enemy fleet!"
	} else if shot.SunkID != "" {
		// Classic Zeeslag: Hit = Bonus Shot (keep turn!)
		room.lastEvent = fmt.Sprintf("%s sunk %s! Bonus shot!", shooter.Name, strings.ToUpper(shot.SunkID))
	} else if shot.Hit {
		room.lastEvent = shooter.Name + " scored a direct hit! Bonus shot!"
	} else {
		room.turn = oppRole
		room.lastEvent = shooter.Name + " missed — " + target.Name + "'s turn"
	}

	room.bumpLocked(now)
	snap := room.snapshotLocked(role)
	diskSnap := s.snapshotPersistedLocked()
	s.mu.Unlock()

	s.persistSnapshot(diskSnap)
	return snap, shot, nil
}

func (s *ShipRoomStore) Action(code, seatToken, action string) (ShipRoomSnapshot, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if !validChessCodeRe.MatchString(code) {
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	now := time.Now().UTC()

	s.mu.Lock()
	room, ok := s.rooms[code]
	if !ok {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipRoomNotFound
	}
	role := room.roleForTokenLocked(seatToken)
	if role == "" {
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errShipSeatAuth
	}

	changed := false
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "resign":
		if room.status == "playing" && room.p1 != nil && room.p2 != nil {
			winRole := "p2"
			if role == "p2" {
				winRole = "p1"
			}
			room.status = "finished"
			room.winner = winRole
			room.reason = "resign"
			room.seatByRoleLocked(winRole).Score++
			room.lastEvent = room.seatByRoleLocked(role).Name + " surrendered"
			room.bumpLocked(now)
			changed = true
		}

	case "rematch":
		if room.status == "finished" && room.p1 != nil && room.p2 != nil {
			if room.rematchBy != "" && room.rematchBy != role {
				// Reset round, swap who shoots first, keep persistent Join Key & series score!
				if room.firstTurn == "p1" {
					room.firstTurn = "p2"
				} else {
					room.firstTurn = "p1"
				}
				room.status = "placing"
				room.winner = ""
				room.reason = ""
				room.turn = room.firstTurn
				room.rematchBy = ""
				room.p1.Ready = false
				room.p1.Fleet = nil
				room.p1.ShotsFired = nil
				room.p2.Ready = false
				room.p2.Fleet = nil
				room.p2.ShotsFired = nil
				room.lastEvent = "Rematch started — deploy your fleets!"
			} else {
				room.rematchBy = role
			}
			room.bumpLocked(now)
			changed = true
		}

	default:
		s.mu.Unlock()
		return ShipRoomSnapshot{}, errors.New("unknown ship room action")
	}

	snap := room.snapshotLocked(role)
	var diskSnap map[string]persistedShipRoom
	if changed {
		diskSnap = s.snapshotPersistedLocked()
	}
	s.mu.Unlock()

	if changed {
		s.persistSnapshot(diskSnap)
	}
	return snap, nil
}
