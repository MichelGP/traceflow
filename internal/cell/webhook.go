package cell

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"traceflow.nl/internal/model"
	"traceflow.nl/internal/scrubber"
)

const maxSafeJSInt = 9007199254740991 // 2^53 - 1

var (
	reSafeChallenge = regexp.MustCompile(`^[A-Za-z0-9._~-]{1,256}$`)
	reSnakeKey      = regexp.MustCompile(`^[a-z]+_[a-z0-9_]+$`)
	reCamelKey      = regexp.MustCompile(`^[a-z]+[A-Z][A-Za-z0-9]*$`)
)

// AnalyzeWebhook inspects raw wire bytes, headers, HMAC signatures, clock skew, and JSON schema hygiene.
// If the request is a safe webhook verification challenge, challengeBody is non-empty and echoed as text/plain.
func AnalyzeWebhook(
	method, path, rawQuery string,
	hdr http.Header,
	raw []byte,
	hmacSecret string,
	connID, tlsVer, alpn string,
	now time.Time,
) (ev model.HookEvent, challengeBody string) {
	ev = model.HookEvent{
		ReceivedAt:     now,
		Method:         method,
		Path:           path,
		ContentType:    hdr.Get("Content-Type"),
		RawSize:        len(raw),
		Compressed:     strings.EqualFold(hdr.Get("Content-Encoding"), "gzip"),
		AcceptEncoding: hdr.Get("Accept-Encoding"),
		Headers:        make(map[string]string),
		ConnID:         connID,
		TLSVersion:     tlsVer,
		ALPN:           alpn,
		IdempotencyKey: firstNonEmpty(hdr.Get("Idempotency-Key"), hdr.Get("X-Idempotency-Key")),
		FieldTypes:     make(map[string]string),
	}

	if rawQuery != "" {
		if qv, err := url.ParseQuery(rawQuery); err == nil {
			if hc := qv.Get("hub.challenge"); reSafeChallenge.MatchString(hc) {
				challengeBody = hc
			}
			for k, vals := range qv {
				_, leaks, _ := scrubber.ScrubPair(k, strings.Join(vals, ","), now)
				ev.SecretLeaks = append(ev.SecretLeaks, leaks...)
			}
		}
	}

	var sigPresent, tsPresent bool
	for k, vals := range hdr {
		joined := strings.Join(vals, ", ")
		lk := strings.ToLower(k)
		if strings.Contains(lk, "signature") || lk == "webhook-id" {
			sigPresent = true
		}
		if lk == "date" || strings.Contains(lk, "timestamp") {
			tsPresent = true
		}
		clean, leaks, jwtNote := scrubber.ScrubPair(k, joined, now)
		ev.SecretLeaks = append(ev.SecretLeaks, leaks...)
		if jwtNote != nil {
			if jwtNote.AlgWarning != "" {
				ev.Warnings = append(ev.Warnings, jwtNote.AlgWarning)
			}
			if jwtNote.SkewWarning != "" {
				ev.Warnings = append(ev.Warnings, jwtNote.SkewWarning)
			}
		}
		if len(ev.Headers) < 32 {
			ev.Headers[lk] = clean
		}
	}

	// Clock-skew inspection via HTTP Date or Unix timestamp headers.
	if skewMs, ok := detectHeaderClockSkewMs(hdr, now); ok {
		ev.ClockSkewMs = &skewMs
		if skewMs > 5000 || skewMs < -5000 {
			ev.Warnings = append(ev.Warnings, fmt.Sprintf("clock_skew_ms:%d", skewMs))
		}
	}

	// Raw-byte HMAC-SHA256 verification.
	ev.HMACStatus, tsPresent = verifyWebhookHMAC(hdr, raw, hmacSecret, tsPresent)
	if sigPresent && !tsPresent {
		ev.Warnings = append(ev.Warnings, "signature_missing_timestamp_replay_risk")
	}
	if ev.HMACStatus == "mismatch" {
		ev.Warnings = append(ev.Warnings, "hmac_signature_mismatch_on_raw_bytes")
	}

	if len(raw) > 0 && !utf8.Valid(raw) {
		ev.Warnings = append(ev.Warnings, "invalid_utf8_bytes_in_body")
	}
	if bytes.HasPrefix(raw, []byte{0xEF, 0xBB, 0xBF}) {
		ev.Warnings = append(ev.Warnings, "utf8_bom_prefix_present")
	}
	if len(raw) > 8192 && !ev.Compressed && ev.AcceptEncoding == "" {
		ev.Warnings = append(ev.Warnings, "large_uncompressed_payload_without_accept_encoding")
	}

	// CloudEvents quick conformance check if ce-type is present.
	if hdr.Get("Ce-Type") != "" {
		if hdr.Get("Ce-Id") == "" || hdr.Get("Ce-Source") == "" || hdr.Get("Ce-Specversion") == "" {
			ev.Warnings = append(ev.Warnings, "cloudevents_missing_required_ce_headers")
		}
	}

	// JSON schema, JS int64 precision, double-encoding, and challenge check.
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) > 0 && (trimmed[0] == '{' || trimmed[0] == '[') {
		chal := inspectJSONPayload(trimmed, &ev)
		if challengeBody == "" && reSafeChallenge.MatchString(chal) {
			challengeBody = chal
		}
	}

	_, bodyLeaks := scrubber.ScrubFreeText(string(raw), 4096)
	ev.Preview = SummarizePayloadShape(raw)
	ev.SecretLeaks = dedupeStrings(append(ev.SecretLeaks, bodyLeaks...))
	ev.Warnings = dedupeStrings(ev.Warnings)
	return ev, challengeBody
}

// SummarizePayloadShape renders only structural key names, types, numeric literals, and string byte lengths
// (never raw string contents) so webhook sinks cannot be abused as arbitrary text exfiltration channels.
func SummarizePayloadShape(raw []byte) string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return "empty"
	}
	if trimmed[0] == '{' {
		dec := json.NewDecoder(bytes.NewReader(trimmed))
		dec.UseNumber()
		var obj map[string]any
		if err := dec.Decode(&obj); err == nil {
			keys := make([]string, 0, len(obj))
			for k := range obj {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			var parts []string
			limit := len(keys)
			if limit > 8 {
				limit = 8
			}
			for _, k := range keys[:limit] {
				safeKey := sanitizeShapeKey(k)
				parts = append(parts, fmt.Sprintf("%s:%s", safeKey, describeJSONValue(obj[k])))
			}
			if len(keys) > 8 {
				parts = append(parts, fmt.Sprintf("+%d_more", len(keys)-8))
			}
			return "{" + strings.Join(parts, ", ") + "}"
		}
	}
	if trimmed[0] == '[' {
		var arr []any
		if json.Unmarshal(trimmed, &arr) == nil {
			return fmt.Sprintf("array(len=%d)", len(arr))
		}
	}
	sum := sha256.Sum256(raw)
	return fmt.Sprintf("raw_body(bytes=%d, sha256=%s)", len(raw), hex.EncodeToString(sum[:4]))
}

func sanitizeShapeKey(k string) string {
	var b strings.Builder
	for _, r := range k {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '-' || r == '.' {
			b.WriteRune(r)
		}
		if b.Len() >= 32 {
			break
		}
	}
	if b.Len() == 0 {
		return "key"
	}
	return b.String()
}

func describeJSONValue(v any) string {
	switch val := v.(type) {
	case nil:
		return "null"
	case bool:
		return fmt.Sprintf("bool(%t)", val)
	case json.Number:
		s := val.String()
		if len(s) <= 24 {
			return "num(" + s + ")"
		}
		return "num(len=" + strconv.Itoa(len(s)) + ")"
	case string:
		return fmt.Sprintf("str(%dB)", len(val))
	case []any:
		return fmt.Sprintf("arr(%d)", len(val))
	case map[string]any:
		return fmt.Sprintf("obj(%d)", len(val))
	default:
		return "val"
	}
}

func verifyWebhookHMAC(hdr http.Header, raw []byte, secret string, tsAlready bool) (string, bool) {
	stripeSig := hdr.Get("Stripe-Signature")
	hubSig := firstNonEmpty(hdr.Get("X-Hub-Signature-256"), hdr.Get("X-Traceflow-Signature"))

	if stripeSig != "" {
		var ts, v1 string
		for _, part := range strings.Split(stripeSig, ",") {
			kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
			if len(kv) == 2 {
				if kv[0] == "t" {
					ts = kv[1]
					tsAlready = true
				} else if kv[0] == "v1" {
					v1 = kv[1]
				}
			}
		}
		if secret == "" {
			return "present_unverified", tsAlready
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(ts))
		mac.Write([]byte("."))
		mac.Write(raw)
		expected := hex.EncodeToString(mac.Sum(nil))
		if hmac.Equal([]byte(strings.ToLower(v1)), []byte(expected)) {
			return "verified", tsAlready
		}
		return "mismatch", tsAlready
	}

	if hubSig != "" {
		if secret == "" {
			return "present_unverified", tsAlready
		}
		got := strings.TrimPrefix(strings.TrimSpace(hubSig), "sha256=")
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write(raw)
		expected := hex.EncodeToString(mac.Sum(nil))
		if hmac.Equal([]byte(strings.ToLower(got)), []byte(expected)) {
			return "verified", tsAlready
		}
		return "mismatch", tsAlready
	}

	return "", tsAlready
}

func detectHeaderClockSkewMs(hdr http.Header, now time.Time) (int64, bool) {
	for _, tsHdr := range []string{"Webhook-Timestamp", "X-Signature-Timestamp"} {
		if v := strings.TrimSpace(hdr.Get(tsHdr)); v != "" {
			if sec, err := strconv.ParseInt(v, 10, 64); err == nil && sec > 1_000_000_000 {
				return (sec*1000 - now.UnixMilli()), true
			}
		}
	}
	if stripe := hdr.Get("Stripe-Signature"); stripe != "" {
		for _, p := range strings.Split(stripe, ",") {
			if strings.HasPrefix(strings.TrimSpace(p), "t=") {
				if sec, err := strconv.ParseInt(strings.TrimPrefix(strings.TrimSpace(p), "t="), 10, 64); err == nil {
					return (sec*1000 - now.UnixMilli()), true
				}
			}
		}
	}
	if d := hdr.Get("Date"); d != "" {
		if parsed, err := http.ParseTime(d); err == nil {
			return parsed.Sub(now).Milliseconds(), true
		}
	}
	return 0, false
}

func inspectJSONPayload(raw []byte, ev *model.HookEvent) (challenge string) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var root any
	if err := dec.Decode(&root); err != nil {
		ev.Warnings = append(ev.Warnings, "malformed_json_payload")
		return ""
	}

	obj, isObj := root.(map[string]any)
	if !isObj {
		ev.FieldTypes["$root"] = describeType(root)
		return ""
	}

	if ch, ok := obj["challenge"].(string); ok {
		if t, _ := obj["type"].(string); t == "url_verification" || len(obj) <= 3 {
			challenge = ch
		}
	}

	var hasSnake, hasCamel bool
	keys := make([]string, 0, len(obj))
	for k := range obj {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	fieldBudget := 48
	for _, k := range keys {
		if fieldBudget <= 0 {
			break
		}
		fieldBudget--
		if reSnakeKey.MatchString(k) {
			hasSnake = true
		}
		if reCamelKey.MatchString(k) {
			hasCamel = true
		}
		inspectField(k, obj[k], ev, 0)
	}
	if hasSnake && hasCamel {
		ev.Warnings = append(ev.Warnings, "mixed_camelCase_and_snake_case_keys")
	}
	return challenge
}

func inspectField(path string, val any, ev *model.HookEvent, depth int) {
	ev.FieldTypes[path] = describeType(val)
	switch v := val.(type) {
	case json.Number:
		s := v.String()
		if !strings.ContainsAny(s, ".eE") {
			if iv, err := strconv.ParseInt(s, 10, 64); err == nil {
				abs := iv
				if abs < 0 {
					abs = -abs
				}
				if abs > maxSafeJSInt {
					ev.Warnings = append(ev.Warnings, "js_unsafe_int64:"+path)
				}
				lower := strings.ToLower(path)
				if strings.HasSuffix(lower, "_at") || strings.Contains(lower, "timestamp") || lower == "exp" || lower == "iat" {
					if iv > 1_000_000 && iv < 100_000_000 {
						ev.Warnings = append(ev.Warnings, "timestamp_looks_like_1970_unit_bug:"+path)
					} else if iv > 10_000_000_000_000 {
						ev.Warnings = append(ev.Warnings, "timestamp_looks_like_micro_or_nanoseconds:"+path)
					}
				}
			} else if _, uerr := strconv.ParseUint(s, 10, 64); uerr == nil {
				ev.Warnings = append(ev.Warnings, "js_unsafe_uint64:"+path)
			}
		} else if fv, err := v.Float64(); err == nil && math.Abs(fv) > float64(maxSafeJSInt) {
			ev.Warnings = append(ev.Warnings, "js_unsafe_number:"+path)
		}
	case string:
		ts := strings.TrimSpace(v)
		if len(ts) >= 2 && ((ts[0] == '{' && ts[len(ts)-1] == '}') || (ts[0] == '[' && ts[len(ts)-1] == ']')) {
			if json.Valid([]byte(ts)) {
				ev.Warnings = append(ev.Warnings, "double_encoded_json_string:"+path)
			}
		}
		_, leaks, _ := scrubber.ScrubPair(path, v, time.Now().UTC())
		ev.SecretLeaks = append(ev.SecretLeaks, leaks...)
	case map[string]any:
		if depth < 1 {
			subKeys := make([]string, 0, len(v))
			for sk := range v {
				subKeys = append(subKeys, sk)
			}
			sort.Strings(subKeys)
			for i, sk := range subKeys {
				if i >= 16 {
					break
				}
				inspectField(path+"."+sk, v[sk], ev, depth+1)
			}
		}
	}
}

func describeType(v any) string {
	if v == nil {
		return "null"
	}
	switch x := v.(type) {
	case bool:
		return "bool"
	case json.Number, float64:
		return "number"
	case string:
		return "string"
	case []any:
		return fmt.Sprintf("array(max_len=%d)", len(x))
	case map[string]any:
		return "object"
	default:
		return "unknown"
	}
}

// ParseCSPReports extracts violations from application/csp-report and application/reports+json payloads.
func ParseCSPReports(raw []byte) []model.CSPViolation {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil
	}
	var out []model.CSPViolation
	if trimmed[0] == '[' {
		var reports []struct {
			Type string `json:"type"`
			Body struct {
				EffectiveDirective string `json:"effectiveDirective"`
				ViolatedDirective  string `json:"violatedDirective"`
				BlockedURL         string `json:"blockedURL"`
				DocumentURL        string `json:"documentURL"`
				Disposition        string `json:"disposition"`
			} `json:"body"`
		}
		if json.Unmarshal(trimmed, &reports) == nil {
			for _, r := range reports {
				dir := firstNonEmpty(r.Body.EffectiveDirective, r.Body.ViolatedDirective)
				if dir != "" || r.Body.BlockedURL != "" {
					out = append(out, model.CSPViolation{
						EffectiveDirective: sanitizeCSPField(dir),
						BlockedURI:         sanitizeCSPField(r.Body.BlockedURL),
						DocumentURI:        sanitizeCSPField(r.Body.DocumentURL),
						Disposition:        sanitizeCSPField(r.Body.Disposition),
						Count:              1,
					})
				}
			}
		}
		return out
	}

	var legacy struct {
		CSPReport struct {
			EffectiveDirective string `json:"effective-directive"`
			ViolatedDirective  string `json:"violated-directive"`
			BlockedURI         string `json:"blocked-uri"`
			DocumentURI        string `json:"document-uri"`
			Disposition        string `json:"disposition"`
		} `json:"csp-report"`
	}
	if json.Unmarshal(trimmed, &legacy) == nil {
		dir := firstNonEmpty(legacy.CSPReport.EffectiveDirective, legacy.CSPReport.ViolatedDirective)
		if dir != "" || legacy.CSPReport.BlockedURI != "" {
			out = append(out, model.CSPViolation{
				EffectiveDirective: sanitizeCSPField(dir),
				BlockedURI:         sanitizeCSPField(legacy.CSPReport.BlockedURI),
				DocumentURI:        sanitizeCSPField(legacy.CSPReport.DocumentURI),
				Disposition:        sanitizeCSPField(legacy.CSPReport.Disposition),
				Count:              1,
			})
		}
	}
	return out
}

func sanitizeCSPField(s string) string {
	clean, _ := scrubber.ScrubFreeText(strings.TrimSpace(s), 120)
	return clean
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func dedupeStrings(in []string) []string {
	if len(in) <= 1 {
		return in
	}
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s == "" {
			continue
		}
		if _, ok := seen[s]; !ok {
			seen[s] = struct{}{}
			out = append(out, s)
		}
	}
	return out
}
