package otlp

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"traceflow.nl/internal/model"
	"traceflow.nl/internal/scrubber"
)

const MaxDecompressedBytes = 2 * 1024 * 1024 // 2 MB per OTLP batch

// ReadBody reads and optionally gunzips an HTTP body within a strict byte ceiling.
func ReadBody(r io.Reader, contentEncoding string, maxBytes int64) ([]byte, error) {
	if maxBytes <= 0 || maxBytes > MaxDecompressedBytes {
		maxBytes = MaxDecompressedBytes
	}
	raw, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(raw)) > maxBytes {
		return nil, fmt.Errorf("payload exceeds %d bytes", maxBytes)
	}
	if strings.EqualFold(strings.TrimSpace(contentEncoding), "gzip") {
		gr, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return nil, fmt.Errorf("invalid gzip stream: %w", err)
		}
		defer gr.Close()
		out, err := io.ReadAll(io.LimitReader(gr, MaxDecompressedBytes+1))
		if err != nil {
			return nil, fmt.Errorf("gzip read failed: %w", err)
		}
		if len(out) > MaxDecompressedBytes {
			return nil, fmt.Errorf("decompressed payload exceeds %d bytes", MaxDecompressedBytes)
		}
		return out, nil
	}
	return raw, nil
}

func isProtobuf(contentType string, payload []byte) bool {
	ct := strings.ToLower(contentType)
	if strings.Contains(ct, "protobuf") || strings.Contains(ct, "x-protobuf") {
		return true
	}
	if strings.Contains(ct, "json") {
		return false
	}
	trimmed := bytes.TrimSpace(payload)
	return len(trimmed) > 0 && trimmed[0] != '{' && trimmed[0] != '['
}

// DecodeTraces parses either OTLP/HTTP protobuf or OTLP/HTTP JSON into scrubbed SpanRecords.
func DecodeTraces(payload []byte, contentType string, now time.Time, connID string) ([]model.SpanRecord, error) {
	if len(payload) == 0 {
		return nil, errors.New("empty traces payload")
	}
	if isProtobuf(contentType, payload) {
		return decodeTracesProto(payload, now, connID)
	}
	return decodeTracesJSON(payload, now, connID)
}

// DecodeMetrics parses either OTLP/HTTP protobuf or OTLP/HTTP JSON into MetricObservations.
func DecodeMetrics(payload []byte, contentType string) ([]model.MetricObservation, error) {
	if len(payload) == 0 {
		return nil, errors.New("empty metrics payload")
	}
	if isProtobuf(contentType, payload) {
		return decodeMetricsProto(payload)
	}
	return decodeMetricsJSON(payload)
}

// DecodeLogs parses either OTLP/HTTP protobuf or OTLP/HTTP JSON into LogObservations.
func DecodeLogs(payload []byte, contentType string, now time.Time) ([]model.LogObservation, error) {
	if len(payload) == 0 {
		return nil, errors.New("empty logs payload")
	}
	if isProtobuf(contentType, payload) {
		return decodeLogsProto(payload, now)
	}
	return decodeLogsJSON(payload, now)
}

// --- Pure-Stdlib Protobuf Wire Reader (OTLP v1) ---

const (
	wireVarint = 0
	wire64Bit  = 1
	wireBytes  = 2
	wire32Bit  = 5
)

func consumeTag(b []byte) (fieldNum uint64, wireType int, n int, err error) {
	v, n := binary.Uvarint(b)
	if n <= 0 {
		return 0, 0, 0, errors.New("invalid protobuf varint tag")
	}
	return v >> 3, int(v & 0x7), n, nil
}

func consumeField(b []byte, wireType int) (valVarint uint64, valBytes []byte, val64 uint64, n int, err error) {
	switch wireType {
	case wireVarint:
		v, m := binary.Uvarint(b)
		if m <= 0 {
			return 0, nil, 0, 0, errors.New("truncated varint")
		}
		return v, nil, 0, m, nil
	case wire64Bit:
		if len(b) < 8 {
			return 0, nil, 0, 0, errors.New("truncated fixed64")
		}
		return 0, nil, binary.LittleEndian.Uint64(b[:8]), 8, nil
	case wireBytes:
		l, m := binary.Uvarint(b)
		if m <= 0 || l > uint64(len(b)-m) {
			return 0, nil, 0, 0, errors.New("truncated length-delimited field")
		}
		end := m + int(l)
		return 0, b[m:end], 0, end, nil
	case wire32Bit:
		if len(b) < 4 {
			return 0, nil, 0, 0, errors.New("truncated fixed32")
		}
		return 0, nil, uint64(binary.LittleEndian.Uint32(b[:4])), 4, nil
	default:
		return 0, nil, 0, 0, fmt.Errorf("unsupported protobuf wire type %d", wireType)
	}
}

func parseKeyValueProto(b []byte) (string, string, error) {
	var key, val string
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return "", "", err
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			return "", "", err
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes {
			key = string(vb)
		} else if fn == 2 && wt == wireBytes {
			val = parseAnyValueProto(vb)
		}
	}
	return key, val, nil
}

func parseAnyValueProto(b []byte) string {
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return ""
		}
		b = b[n:]
		vv, vb, v64, m, err := consumeField(b, wt)
		if err != nil {
			return ""
		}
		b = b[m:]
		switch fn {
		case 1: // string_value
			return string(vb)
		case 2: // bool_value
			if vv != 0 {
				return "true"
			}
			return "false"
		case 3: // int_value (int64 varint)
			return strconv.FormatInt(int64(vv), 10)
		case 4: // double_value (fixed64)
			return strconv.FormatFloat(math.Float64frombits(v64), 'f', -1, 64)
		case 7: // bytes_value
			return hex.EncodeToString(vb)
		}
	}
	return ""
}

func parseResourceServiceProto(b []byte) string {
	service := "unknown"
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return service
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			return service
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes { // attributes
			k, v, err := parseKeyValueProto(vb)
			if err == nil && k == "service.name" && v != "" {
				service = v
			}
		}
	}
	return service
}

func decodeTracesProto(b []byte, now time.Time, connID string) ([]model.SpanRecord, error) {
	var out []model.SpanRecord
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return nil, err
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			return nil, err
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes { // ResourceSpans
			spans, err := parseResourceSpansProto(vb, now, connID)
			if err != nil {
				return nil, err
			}
			out = append(out, spans...)
		}
	}
	return out, nil
}

func parseResourceSpansProto(b []byte, now time.Time, connID string) ([]model.SpanRecord, error) {
	service := "unknown"
	var scopeBlocks [][]byte
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return nil, err
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			return nil, err
		}
		b = b[m:]
		switch {
		case fn == 1 && wt == wireBytes:
			service = parseResourceServiceProto(vb)
		case fn == 2 && wt == wireBytes:
			scopeBlocks = append(scopeBlocks, vb)
		}
	}
	var out []model.SpanRecord
	for _, sb := range scopeBlocks {
		for len(sb) > 0 {
			fn, wt, n, err := consumeTag(sb)
			if err != nil {
				return nil, err
			}
			sb = sb[n:]
			_, vb, _, m, err := consumeField(sb, wt)
			if err != nil {
				return nil, err
			}
			sb = sb[m:]
			if fn == 2 && wt == wireBytes { // Spans
				sp, err := parseSpanProto(vb, service, now, connID)
				if err != nil {
					return nil, err
				}
				out = append(out, sp)
			}
		}
	}
	return out, nil
}

func parseSpanProto(b []byte, service string, now time.Time, connID string) (model.SpanRecord, error) {
	sp := model.SpanRecord{
		Service:    service,
		Attrs:      make(map[string]string),
		IngestedAt: now,
		ConnID:     connID,
	}
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return sp, err
		}
		b = b[n:]
		vv, vb, v64, m, err := consumeField(b, wt)
		if err != nil {
			return sp, err
		}
		b = b[m:]
		switch fn {
		case 1:
			sp.TraceID = hex.EncodeToString(vb)
		case 2:
			sp.SpanID = hex.EncodeToString(vb)
		case 4:
			sp.ParentSpanID = hex.EncodeToString(vb)
		case 5:
			sp.Name = string(vb)
		case 6:
			sp.Kind = int(vv)
		case 7:
			if wt == wire64Bit {
				sp.StartNano = int64(v64)
			} else {
				sp.StartNano = int64(vv)
			}
		case 8:
			if wt == wire64Bit {
				sp.EndNano = int64(v64)
			} else {
				sp.EndNano = int64(vv)
			}
		case 9: // attributes
			k, v, err := parseKeyValueProto(vb)
			if err == nil && k != "" {
				applySpanAttr(&sp, k, v, now)
			}
		case 11: // events
			evSummary := parseSpanEventProto(vb, now, &sp)
			if evSummary != "" {
				sp.ErrorLogs = append(sp.ErrorLogs, evSummary)
			}
		case 15: // status
			code, msg := parseStatusProto(vb)
			sp.StatusCode = code
			sp.StatusMsg, _ = scrubber.ScrubFreeText(msg, 200)
		}
	}
	finalizeSpan(&sp)
	return sp, nil
}

func parseSpanEventProto(b []byte, now time.Time, sp *model.SpanRecord) string {
	var name, excMsg string
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			break
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			break
		}
		b = b[m:]
		if fn == 2 && wt == wireBytes {
			name = string(vb)
		} else if fn == 3 && wt == wireBytes {
			k, v, err := parseKeyValueProto(vb)
			if err == nil && (k == "exception.message" || k == "exception.type") {
				clean, leaks, _ := scrubber.ScrubPair(k, v, now)
				sp.SecretLeaks = append(sp.SecretLeaks, leaks...)
				if excMsg == "" {
					excMsg = clean
				} else {
					excMsg += ": " + clean
				}
			}
		}
	}
	if strings.EqualFold(name, "exception") || excMsg != "" {
		if excMsg != "" {
			return excMsg
		}
		return "exception"
	}
	return ""
}

func parseStatusProto(b []byte) (int, string) {
	var code int
	var msg string
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			break
		}
		b = b[n:]
		vv, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			break
		}
		b = b[m:]
		if fn == 2 && wt == wireBytes {
			msg = string(vb)
		} else if fn == 3 && wt == wireVarint {
			code = int(vv)
		}
	}
	return code, msg
}

func applySpanAttr(sp *model.SpanRecord, k, v string, now time.Time) {
	if k == "db.statement" || k == "db.query.text" {
		if scrubber.HasUnparameterizedSQL(v) {
			sp.SQLLiteral = true
		}
	}
	clean, leaks, jwtNote := scrubber.ScrubPair(k, v, now)
	sp.SecretLeaks = append(sp.SecretLeaks, leaks...)
	if jwtNote != nil {
		if jwtNote.AlgWarning != "" {
			sp.ErrorLogs = append(sp.ErrorLogs, jwtNote.AlgWarning)
		}
		if jwtNote.SkewWarning != "" {
			sp.ErrorLogs = append(sp.ErrorLogs, jwtNote.SkewWarning)
		}
	}
	if len(sp.Attrs) < 48 {
		if len(clean) > 256 {
			clean = clean[:256] + "..."
		}
		sp.Attrs[k] = clean
	}
}

func finalizeSpan(sp *model.SpanRecord) {
	if sp.EndNano > sp.StartNano && sp.StartNano > 0 {
		sp.DurationMs = float64(sp.EndNano-sp.StartNano) / 1e6
	}
	if strings.Trim(sp.ParentSpanID, "0") == "" {
		sp.ParentSpanID = ""
	}
	if sp.Name == "" {
		sp.Name = "unnamed_span"
	}
}

// --- OTLP JSON Decoders ---

type jsonTracesReq struct {
	ResourceSpans []struct {
		Resource struct {
			Attributes []jsonKV `json:"attributes"`
		} `json:"resource"`
		ScopeSpans []struct {
			Spans []jsonSpan `json:"spans"`
		} `json:"scopeSpans"`
	} `json:"resourceSpans"`
}

type jsonKV struct {
	Key   string      `json:"key"`
	Value jsonAnyVal  `json:"value"`
}

type jsonAnyVal struct {
	StringValue *string     `json:"stringValue"`
	BoolValue   *bool       `json:"boolValue"`
	IntValue    json.RawMessage `json:"intValue"`
	DoubleValue *float64    `json:"doubleValue"`
}

func (v jsonAnyVal) String() string {
	if v.StringValue != nil {
		return *v.StringValue
	}
	if v.BoolValue != nil {
		if *v.BoolValue {
			return "true"
		}
		return "false"
	}
	if len(v.IntValue) > 0 {
		return strings.Trim(string(v.IntValue), `"`)
	}
	if v.DoubleValue != nil {
		return strconv.FormatFloat(*v.DoubleValue, 'f', -1, 64)
	}
	return ""
}

type jsonSpan struct {
	TraceID           string          `json:"traceId"`
	SpanID            string          `json:"spanId"`
	ParentSpanID      string          `json:"parentSpanId"`
	Name              string          `json:"name"`
	Kind              json.RawMessage `json:"kind"`
	StartTimeUnixNano json.RawMessage `json:"startTimeUnixNano"`
	EndTimeUnixNano   json.RawMessage `json:"endTimeUnixNano"`
	Attributes        []jsonKV        `json:"attributes"`
	Events            []struct {
		Name       string   `json:"name"`
		Attributes []jsonKV `json:"attributes"`
	} `json:"events"`
	Status struct {
		Message string          `json:"message"`
		Code    json.RawMessage `json:"code"`
	} `json:"status"`
}

func decodeTracesJSON(payload []byte, now time.Time, connID string) ([]model.SpanRecord, error) {
	var req jsonTracesReq
	if err := json.Unmarshal(payload, &req); err != nil {
		return nil, err
	}
	var out []model.SpanRecord
	for _, rs := range req.ResourceSpans {
		service := "unknown"
		for _, a := range rs.Resource.Attributes {
			if a.Key == "service.name" && a.Value.String() != "" {
				service = a.Value.String()
			}
		}
		for _, ss := range rs.ScopeSpans {
			for _, js := range ss.Spans {
				sp := model.SpanRecord{
					TraceID:      normalizeID(js.TraceID),
					SpanID:       normalizeID(js.SpanID),
					ParentSpanID: normalizeID(js.ParentSpanID),
					Service:      service,
					Name:         js.Name,
					Kind:         parseEnumOrInt(js.Kind),
					StartNano:    parseNano(js.StartTimeUnixNano),
					EndNano:      parseNano(js.EndTimeUnixNano),
					StatusCode:   parseStatusCode(js.Status.Code),
					Attrs:        make(map[string]string),
					IngestedAt:   now,
					ConnID:       connID,
				}
				sp.StatusMsg, _ = scrubber.ScrubFreeText(js.Status.Message, 200)
				for _, a := range js.Attributes {
					applySpanAttr(&sp, a.Key, a.Value.String(), now)
				}
				for _, ev := range js.Events {
					if strings.EqualFold(ev.Name, "exception") {
						var msg string
						for _, ea := range ev.Attributes {
							if ea.Key == "exception.message" || ea.Key == "exception.type" {
								c, leaks, _ := scrubber.ScrubPair(ea.Key, ea.Value.String(), now)
								sp.SecretLeaks = append(sp.SecretLeaks, leaks...)
								msg += c + " "
							}
						}
						sp.ErrorLogs = append(sp.ErrorLogs, strings.TrimSpace(msg))
					}
				}
				finalizeSpan(&sp)
				out = append(out, sp)
			}
		}
	}
	return out, nil
}

func normalizeID(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if _, err := hex.DecodeString(s); err == nil {
		return strings.ToLower(s)
	}
	if raw, err := base64.StdEncoding.DecodeString(s); err == nil {
		return hex.EncodeToString(raw)
	}
	return s
}

func parseNano(raw json.RawMessage) int64 {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if s == "" {
		return 0
	}
	v, _ := strconv.ParseInt(s, 10, 64)
	return v
}

func parseEnumOrInt(raw json.RawMessage) int {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if n, err := strconv.Atoi(s); err == nil {
		return n
	}
	switch s {
	case "SPAN_KIND_INTERNAL":
		return 1
	case "SPAN_KIND_SERVER":
		return 2
	case "SPAN_KIND_CLIENT":
		return 3
	case "SPAN_KIND_PRODUCER":
		return 4
	case "SPAN_KIND_CONSUMER":
		return 5
	default:
		return 0
	}
}

func parseStatusCode(raw json.RawMessage) int {
	s := strings.Trim(strings.TrimSpace(string(raw)), `"`)
	if n, err := strconv.Atoi(s); err == nil {
		return n
	}
	switch s {
	case "STATUS_CODE_OK":
		return 1
	case "STATUS_CODE_ERROR":
		return 2
	default:
		return 0
	}
}

// --- Metrics Decoders (Cardinality + Latest Value) ---

func hashAttrCombo(kvs map[string]string) (string, string) {
	if len(kvs) == 0 {
		return "empty", ""
	}
	keys := make([]string, 0, len(kvs))
	for k := range kvs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	for i, k := range keys {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(k)
		b.WriteByte('=')
		b.WriteString(kvs[k])
	}
	sample := b.String()
	sum := sha256.Sum256([]byte(sample))
	if len(sample) > 100 {
		sample = sample[:100] + "..."
	}
	return hex.EncodeToString(sum[:8]), sample
}

func decodeMetricsJSON(payload []byte) ([]model.MetricObservation, error) {
	var req struct {
		ResourceMetrics []struct {
			ScopeMetrics []struct {
				Metrics []struct {
					Name  string `json:"name"`
					Gauge *struct {
						DataPoints []jsonMetricDP `json:"dataPoints"`
					} `json:"gauge"`
					Sum *struct {
						DataPoints []jsonMetricDP `json:"dataPoints"`
					} `json:"sum"`
				} `json:"metrics"`
			} `json:"scopeMetrics"`
		} `json:"resourceMetrics"`
	}
	if err := json.Unmarshal(payload, &req); err != nil {
		return nil, err
	}
	var out []model.MetricObservation
	for _, rm := range req.ResourceMetrics {
		for _, sm := range rm.ScopeMetrics {
			for _, m := range sm.Metrics {
				var dps []jsonMetricDP
				if m.Gauge != nil {
					dps = append(dps, m.Gauge.DataPoints...)
				}
				if m.Sum != nil {
					dps = append(dps, m.Sum.DataPoints...)
				}
				for _, dp := range dps {
					attrs := make(map[string]string, len(dp.Attributes))
					for _, a := range dp.Attributes {
						c, _, _ := scrubber.ScrubPair(a.Key, a.Value.String(), time.Now().UTC())
						attrs[a.Key] = c
					}
					h, sample := hashAttrCombo(attrs)
					val := dp.AsDouble
					if val == 0 && len(dp.AsInt) > 0 {
						iv, _ := strconv.ParseFloat(strings.Trim(string(dp.AsInt), `"`), 64)
						val = iv
					}
					out = append(out, model.MetricObservation{
						Name:          m.Name,
						AttrComboHash: h,
						SampleAttrs:   sample,
						Value:         val,
						UnixNano:      parseNano(dp.TimeUnixNano),
					})
				}
			}
		}
	}
	return out, nil
}

type jsonMetricDP struct {
	Attributes   []jsonKV        `json:"attributes"`
	TimeUnixNano json.RawMessage `json:"timeUnixNano"`
	AsDouble     float64         `json:"asDouble"`
	AsInt        json.RawMessage `json:"asInt"`
}

func decodeMetricsProto(b []byte) ([]model.MetricObservation, error) {
	var out []model.MetricObservation
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return nil, err
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			return nil, err
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes { // ResourceMetrics
			rm := vb
			for len(rm) > 0 {
				fn2, wt2, n2, err := consumeTag(rm)
				if err != nil {
					break
				}
				rm = rm[n2:]
				_, sm, _, m2, err := consumeField(rm, wt2)
				if err != nil {
					break
				}
				rm = rm[m2:]
				if fn2 == 2 && wt2 == wireBytes { // ScopeMetrics
					for len(sm) > 0 {
						fn3, wt3, n3, err := consumeTag(sm)
						if err != nil {
							break
						}
						sm = sm[n3:]
						_, mb, _, m3, err := consumeField(sm, wt3)
						if err != nil {
							break
						}
						sm = sm[m3:]
						if fn3 == 2 && wt3 == wireBytes { // Metric
							out = append(out, parseMetricProto(mb)...)
						}
					}
				}
			}
		}
	}
	return out, nil
}

func parseMetricProto(b []byte) []model.MetricObservation {
	var name string
	var dpContainers [][]byte
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			break
		}
		b = b[n:]
		_, vb, _, m, err := consumeField(b, wt)
		if err != nil {
			break
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes {
			name = string(vb)
		} else if (fn == 5 || fn == 7) && wt == wireBytes { // Gauge=5, Sum=7
			dpContainers = append(dpContainers, vb)
		}
	}
	var out []model.MetricObservation
	for _, c := range dpContainers {
		for len(c) > 0 {
			fn, wt, n, err := consumeTag(c)
			if err != nil {
				break
			}
			c = c[n:]
			_, dp, _, m, err := consumeField(c, wt)
			if err != nil {
				break
			}
			c = c[m:]
			if fn == 1 && wt == wireBytes {
				attrs := make(map[string]string)
				var val float64
				var ts int64
				for len(dp) > 0 {
					dfn, dwt, dn, err := consumeTag(dp)
					if err != nil {
						break
					}
					dp = dp[dn:]
					dvv, dvb, dv64, dm, err := consumeField(dp, dwt)
					if err != nil {
						break
					}
					dp = dp[dm:]
					switch {
					case dfn == 7 && dwt == wireBytes:
						k, v, err := parseKeyValueProto(dvb)
						if err == nil && k != "" {
							clean, _, _ := scrubber.ScrubPair(k, v, time.Now().UTC())
							attrs[k] = clean
						}
					case dfn == 3 && dwt == wire64Bit:
						ts = int64(dv64)
					case dfn == 4 && dwt == wire64Bit:
						val = math.Float64frombits(dv64)
					case dfn == 6 && dwt == wire64Bit:
						val = float64(int64(dv64))
					case dfn == 6 && dwt == wireVarint:
						val = float64(int64(dvv))
					}
				}
				h, sample := hashAttrCombo(attrs)
				out = append(out, model.MetricObservation{
					Name:          name,
					AttrComboHash: h,
					SampleAttrs:   sample,
					Value:         val,
					UnixNano:      ts,
				})
			}
		}
	}
	return out
}

// --- Logs Decoders ---

func decodeLogsJSON(payload []byte, now time.Time) ([]model.LogObservation, error) {
	var req struct {
		ResourceLogs []struct {
			ScopeLogs []struct {
				LogRecords []struct {
					TraceID      string     `json:"traceId"`
					SpanID       string     `json:"spanId"`
					SeverityText string     `json:"severityText"`
					Body         jsonAnyVal `json:"body"`
				} `json:"logRecords"`
			} `json:"scopeLogs"`
		} `json:"resourceLogs"`
	}
	if err := json.Unmarshal(payload, &req); err != nil {
		return nil, err
	}
	var out []model.LogObservation
	for _, rl := range req.ResourceLogs {
		for _, sl := range rl.ScopeLogs {
			for _, lr := range sl.LogRecords {
				clean, leaks := scrubber.ScrubFreeText(lr.Body.String(), 240)
				out = append(out, model.LogObservation{
					TraceID:     normalizeID(lr.TraceID),
					SpanID:      normalizeID(lr.SpanID),
					Severity:    lr.SeverityText,
					Body:        clean,
					SecretLeaks: leaks,
				})
			}
		}
	}
	return out, nil
}

func decodeLogsProto(b []byte, _ time.Time) ([]model.LogObservation, error) {
	var out []model.LogObservation
	for len(b) > 0 {
		fn, wt, n, err := consumeTag(b)
		if err != nil {
			return nil, err
		}
		b = b[n:]
		_, rl, _, m, err := consumeField(b, wt)
		if err != nil {
			return nil, err
		}
		b = b[m:]
		if fn == 1 && wt == wireBytes {
			for len(rl) > 0 {
				fn2, wt2, n2, err := consumeTag(rl)
				if err != nil {
					break
				}
				rl = rl[n2:]
				_, sl, _, m2, err := consumeField(rl, wt2)
				if err != nil {
					break
				}
				rl = rl[m2:]
				if fn2 == 2 && wt2 == wireBytes {
					for len(sl) > 0 {
						fn3, wt3, n3, err := consumeTag(sl)
						if err != nil {
							break
						}
						sl = sl[n3:]
						_, lr, _, m3, err := consumeField(sl, wt3)
						if err != nil {
							break
						}
						sl = sl[m3:]
						if fn3 == 2 && wt3 == wireBytes {
							var obs model.LogObservation
							for len(lr) > 0 {
								lfn, lwt, ln, err := consumeTag(lr)
								if err != nil {
									break
								}
								lr = lr[ln:]
								_, lvb, _, lm, err := consumeField(lr, lwt)
								if err != nil {
									break
								}
								lr = lr[lm:]
								switch {
								case lfn == 3 && lwt == wireBytes:
									obs.Severity = string(lvb)
								case lfn == 5 && lwt == wireBytes:
									clean, leaks := scrubber.ScrubFreeText(parseAnyValueProto(lvb), 240)
									obs.Body = clean
									obs.SecretLeaks = leaks
								case lfn == 9 && lwt == wireBytes:
									obs.TraceID = hex.EncodeToString(lvb)
								case lfn == 10 && lwt == wireBytes:
									obs.SpanID = hex.EncodeToString(lvb)
								}
							}
							out = append(out, obs)
						}
					}
				}
			}
		}
	}
	return out, nil
}
