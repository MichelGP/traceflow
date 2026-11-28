package cell

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"

	"traceflow.nl/internal/model"
)

const (
	DefaultCellTTL     = 30 * time.Minute
	MaxGlobalCells     = 600
	MaxCellsPerSubnet  = 24
	MaxSpansPerCell    = 4096
	MaxHooksPerCell    = 512
	MaxChaosPerCell    = 512
	MaxMetricNames     = 128
	MaxCombosPerMetric = 64
	MaxCSPGroups       = 64
)

var (
	ErrCapacityReached = errors.New("global cell capacity reached; try again shortly")
	ErrSubnetRateLimit = errors.New("per-subnet cell creation limit reached")
	ErrCellNotFound    = errors.New("cell not found or expired")
	ErrUnauthorized    = errors.New("invalid read_token for cell")
)

// MetricSummary aggregates distinct attribute combinations and latest value for one metric name.
type MetricSummary struct {
	Name          string
	DistinctCombo int
	Combos        map[string]float64
	SampleAttrs   string
	LatestValue   float64
}

// Snapshot is an immutable point-in-time copy of cell state used by the digest and diff engines.
type Snapshot struct {
	ID                  string
	CreatedAt           time.Time
	ExpiresAt           time.Time
	Seq                 uint64
	Spans               []model.SpanRecord
	Hooks               []model.HookEvent
	Chaos               []model.ChaosAttempt
	CSPViolations       []model.CSPViolation
	Metrics             []MetricSummary
	SchemaHistory       map[string]map[string]int
	IdempotencyCounts   map[string]int
	PromptRuns          []model.PromptPrefixRun
	Marks               map[string]model.Mark
	TotalIngestRequests int
	UniqueConnections   int
	HTTP1Requests       int
	HTTP2Requests       int
}

type barrierGroup struct {
	parties   int
	arrived   int
	firstAt   time.Time
	releaseAt time.Time
	done      chan struct{}
}

// Cell holds bounded in-memory telemetry for a single ephemeral debugging session.
type Cell struct {
	mu         sync.Mutex
	ID         string
	WriteToken string
	ReadToken  string
	HMACSecret string
	SubnetKey  string
	CreatedAt  time.Time
	ExpiresAt  time.Time

	seq               uint64
	spans             []model.SpanRecord
	hooks             []model.HookEvent
	chaos             []model.ChaosAttempt
	chaosLastByKey    map[string]time.Time
	chaosCountByKey   map[string]int
	csp               map[string]*model.CSPViolation
	metrics           map[string]*MetricSummary
	schemaHistory     map[string]map[string]int
	idempotencyCounts map[string]int
	promptRuns        []model.PromptPrefixRun
	marks             map[string]model.Mark

	totalIngestReqs int
	uniqueConns     map[string]struct{}
	http1Reqs       int
	http2Reqs       int

	waitCh   chan struct{}
	barriers map[string]*barrierGroup
}

// Manager coordinates active ephemeral cells, subnet quotas, and TTL expiration.
type Manager struct {
	mu           sync.RWMutex
	cells        map[string]*Cell
	byWrite      map[string]*Cell
	subnetActive map[string]int
	ttl          time.Duration
	stopCh       chan struct{}
}

func NewManager(ttl time.Duration) *Manager {
	if ttl <= 0 {
		ttl = DefaultCellTTL
	}
	m := &Manager{
		cells:        make(map[string]*Cell),
		byWrite:      make(map[string]*Cell),
		subnetActive: make(map[string]int),
		ttl:          ttl,
		stopCh:       make(chan struct{}),
	}
	go m.reapLoop()
	return m
}

func (m *Manager) Close() {
	close(m.stopCh)
}

func (m *Manager) reapLoop() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-m.stopCh:
			return
		case now := <-ticker.C:
			m.EvictExpired(now)
		}
	}
}

func (m *Manager) EvictExpired(now time.Time) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	evicted := 0
	for id, c := range m.cells {
		if now.After(c.ExpiresAt) {
			m.removeLocked(id, c)
			evicted++
		}
	}
	return evicted
}

func (m *Manager) removeLocked(id string, c *Cell) {
	delete(m.cells, id)
	delete(m.byWrite, c.WriteToken)
	if m.subnetActive[c.SubnetKey] > 1 {
		m.subnetActive[c.SubnetKey]--
	} else {
		delete(m.subnetActive, c.SubnetKey)
	}
}

func SubnetKey(remoteIP string) string {
	host := strings.TrimSpace(remoteIP)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return "unknown"
	}
	if v4 := ip.To4(); v4 != nil {
		return fmt.Sprintf("%d.%d.%d.0/24", v4[0], v4[1], v4[2])
	}
	v6 := ip.To16()
	if v6 == nil {
		return "unknown"
	}
	masked := ip.Mask(net.CIDRMask(48, 128))
	return masked.String() + "/48"
}

func randHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// Create mints a new ephemeral cell with distinct write and read capability tokens.
func (m *Manager) Create(remoteIP, hmacSecret string, now time.Time) (*Cell, error) {
	m.EvictExpired(now)

	subnet := SubnetKey(remoteIP)
	m.mu.Lock()
	defer m.mu.Unlock()

	if len(m.cells) >= MaxGlobalCells {
		return nil, ErrCapacityReached
	}
	if m.subnetActive[subnet] >= MaxCellsPerSubnet {
		return nil, ErrSubnetRateLimit
	}

	c := &Cell{
		ID:                "c_" + randHex(6),
		WriteToken:        "w_" + randHex(12),
		ReadToken:         "r_" + randHex(12),
		HMACSecret:        hmacSecret,
		SubnetKey:         subnet,
		CreatedAt:         now,
		ExpiresAt:         now.Add(m.ttl),
		chaosLastByKey:    make(map[string]time.Time),
		chaosCountByKey:   make(map[string]int),
		csp:               make(map[string]*model.CSPViolation),
		metrics:           make(map[string]*MetricSummary),
		schemaHistory:     make(map[string]map[string]int),
		idempotencyCounts: make(map[string]int),
		marks:             make(map[string]model.Mark),
		uniqueConns:       make(map[string]struct{}),
		waitCh:            make(chan struct{}),
		barriers:          make(map[string]*barrierGroup),
	}

	m.cells[c.ID] = c
	m.byWrite[c.WriteToken] = c
	m.subnetActive[subnet]++
	return c, nil
}

func (m *Manager) GetByWriteToken(writeToken string, now time.Time) (*Cell, error) {
	m.mu.RLock()
	c, ok := m.byWrite[writeToken]
	m.mu.RUnlock()
	if !ok || now.After(c.ExpiresAt) {
		return nil, ErrCellNotFound
	}
	return c, nil
}

func (m *Manager) GetAuthorized(cellID, readToken string, now time.Time) (*Cell, error) {
	m.mu.RLock()
	c, ok := m.cells[cellID]
	m.mu.RUnlock()
	if !ok || now.After(c.ExpiresAt) {
		return nil, ErrCellNotFound
	}
	if subtle.ConstantTimeCompare([]byte(c.ReadToken), []byte(readToken)) != 1 {
		return nil, ErrUnauthorized
	}
	return c, nil
}

func (m *Manager) DeleteAuthorized(cellID, readToken string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	c, ok := m.cells[cellID]
	if !ok {
		return ErrCellNotFound
	}
	if subtle.ConstantTimeCompare([]byte(c.ReadToken), []byte(readToken)) != 1 {
		return ErrUnauthorized
	}
	m.removeLocked(cellID, c)
	return nil
}

func (m *Manager) ActiveCount() int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return len(m.cells)
}

// --- Cell Mutations & Synchronization ---

func (c *Cell) bumpSeqLocked() uint64 {
	c.seq++
	close(c.waitCh)
	c.waitCh = make(chan struct{})
	return c.seq
}

func (c *Cell) recordConnLocked(connID, proto string) {
	c.totalIngestReqs++
	if connID != "" && len(c.uniqueConns) < 4096 {
		c.uniqueConns[connID] = struct{}{}
	}
	if strings.HasPrefix(strings.ToLower(proto), "http/2") || proto == "h2" {
		c.http2Reqs++
	} else {
		c.http1Reqs++
	}
}

func (c *Cell) AddSpans(spans []model.SpanRecord, connID, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(connID, proto)
	seq := c.bumpSeqLocked()
	for i := range spans {
		spans[i].Seq = seq
		if len(c.spans) >= MaxSpansPerCell {
			copy(c.spans, c.spans[1:])
			c.spans[len(c.spans)-1] = spans[i]
		} else {
			c.spans = append(c.spans, spans[i])
		}
	}
	return seq
}

func (c *Cell) AddMetrics(obs []model.MetricObservation, connID, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(connID, proto)
	seq := c.bumpSeqLocked()
	for _, o := range obs {
		if o.Name == "" {
			continue
		}
		ms, exists := c.metrics[o.Name]
		if !exists {
			if len(c.metrics) >= MaxMetricNames {
				continue
			}
			ms = &MetricSummary{
				Name:   o.Name,
				Combos: make(map[string]float64),
			}
			c.metrics[o.Name] = ms
		}
		if _, seen := ms.Combos[o.AttrComboHash]; !seen {
			if len(ms.Combos) < MaxCombosPerMetric {
				ms.Combos[o.AttrComboHash] = o.Value
			}
			ms.DistinctCombo++
		} else {
			ms.Combos[o.AttrComboHash] = o.Value
		}
		if ms.SampleAttrs == "" && o.SampleAttrs != "" {
			ms.SampleAttrs = o.SampleAttrs
		}
		ms.LatestValue = o.Value
	}
	return seq
}

func (c *Cell) AddLogs(logs []model.LogObservation, connID, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(connID, proto)
	seq := c.bumpSeqLocked()
	// Attach matching logs directly onto spans in the ring buffer.
	for _, lg := range logs {
		for i := len(c.spans) - 1; i >= 0; i-- {
			if lg.TraceID != "" && c.spans[i].TraceID == lg.TraceID && (lg.SpanID == "" || c.spans[i].SpanID == lg.SpanID) {
				line := lg.Body
				if lg.Severity != "" {
					line = "[" + lg.Severity + "] " + line
				}
				if len(c.spans[i].ErrorLogs) < 8 {
					c.spans[i].ErrorLogs = append(c.spans[i].ErrorLogs, line)
				}
				c.spans[i].SecretLeaks = dedupeStrings(append(c.spans[i].SecretLeaks, lg.SecretLeaks...))
				break
			}
		}
	}
	return seq
}

func (c *Cell) AddHook(ev model.HookEvent, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(ev.ConnID, proto)
	seq := c.bumpSeqLocked()
	ev.Seq = seq

	if ev.IdempotencyKey != "" && len(c.idempotencyCounts) < 512 {
		c.idempotencyCounts[ev.IdempotencyKey]++
	}
	for field, typ := range ev.FieldTypes {
		// Normalize array(max_len=N) to array for type-drift tracking.
		baseType := typ
		if strings.HasPrefix(baseType, "array(") {
			baseType = "array"
		}
		if _, ok := c.schemaHistory[field]; !ok && len(c.schemaHistory) < 128 {
			c.schemaHistory[field] = make(map[string]int)
		}
		if m, ok := c.schemaHistory[field]; ok {
			m[baseType]++
		}
	}

	if len(c.hooks) >= MaxHooksPerCell {
		copy(c.hooks, c.hooks[1:])
		c.hooks[len(c.hooks)-1] = ev
	} else {
		c.hooks = append(c.hooks, ev)
	}
	return seq
}

func (c *Cell) AddCSPViolations(items []model.CSPViolation, connID, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(connID, proto)
	seq := c.bumpSeqLocked()
	for _, v := range items {
		key := v.EffectiveDirective + "|" + v.BlockedURI + "|" + v.Disposition
		if existing, ok := c.csp[key]; ok {
			existing.Count += v.Count
		} else if len(c.csp) < MaxCSPGroups {
			cp := v
			c.csp[key] = &cp
		}
	}
	return seq
}

func (c *Cell) NextChaosAttempt(key string, now time.Time) (attempt int, deltaPrevMs float64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.chaosCountByKey[key]++
	attempt = c.chaosCountByKey[key]
	if prev, ok := c.chaosLastByKey[key]; ok {
		deltaPrevMs = float64(now.Sub(prev).Microseconds()) / 1000.0
	}
	c.chaosLastByKey[key] = now
	return attempt, deltaPrevMs
}

func (c *Cell) RecordChaosAttempt(att model.ChaosAttempt, proto string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.recordConnLocked(att.ConnID, proto)
	seq := c.bumpSeqLocked()
	att.Seq = seq
	if len(c.chaos) >= MaxChaosPerCell {
		copy(c.chaos, c.chaos[1:])
		c.chaos[len(c.chaos)-1] = att
	} else {
		c.chaos = append(c.chaos, att)
	}
	return seq
}

func (c *Cell) RecordPromptRun(rawPrompt string, preHashed []string, chunkChars int, now time.Time) model.PromptPrefixRun {
	if chunkChars < 16 {
		chunkChars = 128
	}
	var hashes []string
	totalChars := 0
	if len(preHashed) > 0 {
		if len(preHashed) > 512 {
			preHashed = preHashed[:512]
		}
		hashes = append(hashes, preHashed...)
		totalChars = len(hashes) * chunkChars
	} else {
		runes := []rune(rawPrompt)
		totalChars = len(runes)
		for i := 0; i < len(runes) && len(hashes) < 512; i += chunkChars {
			end := i + chunkChars
			if end > len(runes) {
				end = len(runes)
			}
			sum := sha256.Sum256([]byte(string(runes[i:end])))
			hashes = append(hashes, hex.EncodeToString(sum[:6]))
		}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	c.bumpSeqLocked()
	run := model.PromptPrefixRun{
		RunIndex:    len(c.promptRuns) + 1,
		At:          now,
		ChunkChars:  chunkChars,
		TotalChars:  totalChars,
		ChunkHashes: hashes,
	}
	if len(c.promptRuns) >= 32 {
		copy(c.promptRuns, c.promptRuns[1:])
		c.promptRuns[len(c.promptRuns)-1] = run
	} else {
		c.promptRuns = append(c.promptRuns, run)
	}
	return run
}

func (c *Cell) SetMark(name string, now time.Time) model.Mark {
	c.mu.Lock()
	defer c.mu.Unlock()
	if name == "" {
		name = fmt.Sprintf("m_%d", len(c.marks)+1)
	}
	mk := model.Mark{
		Name: name,
		Seq:  c.seq,
		At:   now,
	}
	if len(c.marks) < 64 {
		c.marks[name] = mk
	}
	return mk
}

// Wait blocks until c.seq >= targetSeq or ctx expires, with zero polling.
func (c *Cell) Wait(ctx context.Context, afterSeq uint64, expectCount uint64) (uint64, bool) {
	if expectCount == 0 {
		expectCount = 1
	}
	c.mu.Lock()
	base := afterSeq
	if base == 0 && c.seq > 0 {
		// If caller did not specify after_seq and cell already has items, only block if after_seq was explicitly passed;
		// when after_seq == 0 and cell is empty, wait from 0.
	}
	target := base + expectCount
	for {
		if c.seq >= target {
			cur := c.seq
			c.mu.Unlock()
			return cur, true
		}
		ch := c.waitCh
		c.mu.Unlock()

		select {
		case <-ctx.Done():
			c.mu.Lock()
			cur := c.seq
			c.mu.Unlock()
			return cur, false
		case <-ch:
			c.mu.Lock()
		}
	}
}

func (c *Cell) CurrentSeq() uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.seq
}

// ArriveBarrier synchronizes N concurrent callers and releases them simultaneously.
func (c *Cell) ArriveBarrier(ctx context.Context, name string, parties int) (released bool, spreadUs int64, err error) {
	if parties < 2 {
		parties = 2
	}
	if parties > 16 {
		parties = 16
	}
	if name == "" {
		name = "default"
	}

	now := time.Now().UTC()
	c.mu.Lock()
	bg, exists := c.barriers[name]
	if !exists || bg.arrived >= bg.parties {
		bg = &barrierGroup{
			parties: parties,
			firstAt: now,
			done:    make(chan struct{}),
		}
		c.barriers[name] = bg
	}
	bg.arrived++
	if bg.arrived >= bg.parties {
		bg.releaseAt = now
		spread := bg.releaseAt.Sub(bg.firstAt).Microseconds()
		close(bg.done)
		delete(c.barriers, name)
		c.mu.Unlock()
		return true, spread, nil
	}
	done := bg.done
	c.mu.Unlock()

	select {
	case <-done:
		c.mu.Lock()
		spread := bg.releaseAt.Sub(bg.firstAt).Microseconds()
		c.mu.Unlock()
		return true, spread, nil
	case <-ctx.Done():
		return false, 0, ctx.Err()
	}
}

func (c *Cell) Snapshot() Snapshot {
	c.mu.Lock()
	defer c.mu.Unlock()

	spans := make([]model.SpanRecord, len(c.spans))
	copy(spans, c.spans)

	hooks := make([]model.HookEvent, len(c.hooks))
	copy(hooks, c.hooks)

	chaos := make([]model.ChaosAttempt, len(c.chaos))
	copy(chaos, c.chaos)

	csp := make([]model.CSPViolation, 0, len(c.csp))
	for _, v := range c.csp {
		csp = append(csp, *v)
	}

	metrics := make([]MetricSummary, 0, len(c.metrics))
	for _, m := range c.metrics {
		cp := MetricSummary{
			Name:          m.Name,
			DistinctCombo: m.DistinctCombo,
			SampleAttrs:   m.SampleAttrs,
			LatestValue:   m.LatestValue,
			Combos:        make(map[string]float64, len(m.Combos)),
		}
		for k, v := range m.Combos {
			cp.Combos[k] = v
		}
		metrics = append(metrics, cp)
	}

	schema := make(map[string]map[string]int, len(c.schemaHistory))
	for f, tm := range c.schemaHistory {
		cp := make(map[string]int, len(tm))
		for k, v := range tm {
			cp[k] = v
		}
		schema[f] = cp
	}

	idem := make(map[string]int, len(c.idempotencyCounts))
	for k, v := range c.idempotencyCounts {
		idem[k] = v
	}

	prompts := make([]model.PromptPrefixRun, len(c.promptRuns))
	copy(prompts, c.promptRuns)

	marks := make(map[string]model.Mark, len(c.marks))
	for k, v := range c.marks {
		marks[k] = v
	}

	return Snapshot{
		ID:                  c.ID,
		CreatedAt:           c.CreatedAt,
		ExpiresAt:           c.ExpiresAt,
		Seq:                 c.seq,
		Spans:               spans,
		Hooks:               hooks,
		Chaos:               chaos,
		CSPViolations:       csp,
		Metrics:             metrics,
		SchemaHistory:       schema,
		IdempotencyCounts:   idem,
		PromptRuns:          prompts,
		Marks:               marks,
		TotalIngestRequests: c.totalIngestReqs,
		UniqueConnections:   len(c.uniqueConns),
		HTTP1Requests:       c.http1Reqs,
		HTTP2Requests:       c.http2Reqs,
	}
}
