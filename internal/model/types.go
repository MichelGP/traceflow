package model

import "time"

// SpanRecord stores a scrubbed, normalized OpenTelemetry span inside an ephemeral cell ring buffer.
type SpanRecord struct {
	Seq          uint64            `json:"seq"`
	TraceID      string            `json:"trace_id"`
	SpanID       string            `json:"span_id"`
	ParentSpanID string            `json:"parent_span_id,omitempty"`
	Service      string            `json:"service"`
	Name         string            `json:"name"`
	Kind         int               `json:"kind"`
	StartNano    int64             `json:"start_nano"`
	EndNano      int64             `json:"end_nano"`
	DurationMs   float64           `json:"duration_ms"`
	StatusCode   int               `json:"status_code"` // 0=Unset, 1=OK, 2=Error
	StatusMsg    string            `json:"status_msg,omitempty"`
	Attrs        map[string]string `json:"attrs,omitempty"`
	ErrorLogs    []string          `json:"error_logs,omitempty"`
	SecretLeaks  []string          `json:"secret_leaks,omitempty"`
	SQLLiteral   bool              `json:"sql_literal,omitempty"`
	IngestedAt   time.Time         `json:"ingested_at"`
	ConnID       string            `json:"conn_id,omitempty"`
}

// MetricObservation tracks metric cardinality and latest numeric values without retaining high-volume series.
type MetricObservation struct {
	Name          string  `json:"name"`
	AttrComboHash string  `json:"attr_combo_hash"`
	SampleAttrs   string  `json:"sample_attrs,omitempty"`
	Value         float64 `json:"value"`
	UnixNano      int64   `json:"unix_nano"`
}

// LogObservation links OTLP log records to spans by trace_id and span_id.
type LogObservation struct {
	TraceID     string   `json:"trace_id"`
	SpanID      string   `json:"span_id"`
	Severity    string   `json:"severity"`
	Body        string   `json:"body"`
	SecretLeaks []string `json:"secret_leaks,omitempty"`
}

// FieldProfile tracks inferred JSON field types and nullability across webhook payloads.
type FieldProfile struct {
	Types map[string]int `json:"types"`
}

// HookEvent stores metadata and derived contract hygiene for an inbound webhook or beacon.
// Raw request bytes are never echoed back to prevent dead-drop or phishing abuse.
type HookEvent struct {
	Seq            uint64            `json:"seq"`
	ReceivedAt     time.Time         `json:"received_at"`
	Method         string            `json:"method"`
	Path           string            `json:"path"`
	ContentType    string            `json:"content_type"`
	RawSize        int               `json:"raw_size"`
	Compressed     bool              `json:"compressed"`
	AcceptEncoding string            `json:"accept_encoding,omitempty"`
	Headers        map[string]string `json:"headers,omitempty"`
	ConnID         string            `json:"conn_id,omitempty"`
	TLSVersion     string            `json:"tls_version,omitempty"`
	ALPN           string            `json:"alpn,omitempty"`
	HMACStatus     string            `json:"hmac_status,omitempty"`
	IdempotencyKey string            `json:"idempotency_key,omitempty"`
	ClockSkewMs    *int64            `json:"clock_skew_ms,omitempty"`
	FieldTypes     map[string]string `json:"field_types,omitempty"`
	Warnings       []string          `json:"warnings,omitempty"`
	SecretLeaks    []string          `json:"secret_leaks,omitempty"`
	Preview        string            `json:"preview,omitempty"`
}

// CSPViolation groups browser Content-Security-Policy violation reports by directive and blocked target.
type CSPViolation struct {
	EffectiveDirective string `json:"effective_directive"`
	BlockedURI         string `json:"blocked_uri"`
	DocumentURI        string `json:"document_uri"`
	Disposition        string `json:"disposition"`
	Count              int    `json:"count"`
}

// ChaosAttempt records each client hit against a programmable fault-injection endpoint.
type ChaosAttempt struct {
	Seq               uint64    `json:"seq"`
	At                time.Time `json:"at"`
	Key               string    `json:"key"`
	Attempt           int       `json:"attempt"`
	DeltaPrevMs       float64   `json:"delta_prev_ms"`
	StatusReturned    int       `json:"status_returned"`
	DelayMs           int       `json:"delay_ms"`
	LastEventID       string    `json:"last_event_id,omitempty"`
	AuthHeaderPresent bool      `json:"auth_header_present"`
	ConnID            string    `json:"conn_id,omitempty"`
}

// PromptPrefixRun stores privacy-safe SHA-256 chunk hashes of an LLM prompt to pinpoint cache invalidation offsets.
type PromptPrefixRun struct {
	RunIndex    int       `json:"run_index"`
	At          time.Time `json:"at"`
	ChunkChars  int       `json:"chunk_chars"`
	TotalChars  int       `json:"total_chars"`
	ChunkHashes []string  `json:"chunk_hashes"`
}

// Mark records a named sequence checkpoint inside a cell for deterministic before/after diffs.
type Mark struct {
	Name string    `json:"name"`
	Seq  uint64    `json:"seq"`
	At   time.Time `json:"at"`
}
