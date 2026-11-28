package scrubber

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"
)

var (
	sensitiveKeyFragments = []string{
		"authorization",
		"cookie",
		"api-key",
		"apikey",
		"x-api-key",
		"x-auth-token",
		"secret",
		"password",
		"passwd",
		"access_token",
		"refresh_token",
		"private_key",
		"session_key",
	}

	reBearer    = regexp.MustCompile(`(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}`)
	reVendorKey = regexp.MustCompile(`\b(sk-[A-Za-z0-9_-]{16,}|rk_(?:live|test)_[A-Za-z0-9]{12,}|pk_(?:live|test)_[A-Za-z0-9]{12,}|whsec_[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{16,}|AKIA[0-9A-Z]{16})\b`)
	reJWT       = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b`)
	reEmail     = regexp.MustCompile(`(?i)\b[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,24}\b`)

	// Matches SQL predicates with quoted string literals or large numeric IDs where $1 / ? placeholders were omitted.
	reSQLQuotedLiteral = regexp.MustCompile(`(?i)\b(?:WHERE|AND|OR|VALUES|SET)\b[^;]*?(?:=\s*'[^']{1,}'|IN\s*\(\s*'[^']{1,}')`)
	reSQLNumericID     = regexp.MustCompile(`(?i)\b(?:WHERE|AND)\s+[a-z_][a-z0-9_.]*(?:id|_id)\s*=\s*[0-9]{2,}\b`)
	reSQLPlaceholder   = regexp.MustCompile(`(\$\d+|\?|:[a-zA-Z_][a-zA-Z0-9_]*)`)
)

// JWTInspection reports safe structural warnings from a JWT before the token is discarded.
type JWTInspection struct {
	AlgWarning  string
	SkewWarning string
}

// IsSensitiveKey checks if a header or attribute name carries credentials.
func IsSensitiveKey(key string) bool {
	lower := strings.ToLower(strings.TrimSpace(key))
	for _, frag := range sensitiveKeyFragments {
		if strings.Contains(lower, frag) {
			return true
		}
	}
	return false
}

// ScrubPair redacts credentials in a key-value pair and returns leak descriptions if raw secrets were detected.
func ScrubPair(key, val string, now time.Time) (clean string, leaks []string, jwtNote *JWTInspection) {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return "", nil, nil
	}

	if jwtMatch := reJWT.FindString(trimmed); jwtMatch != "" {
		jwtNote = InspectJWT(jwtMatch, now)
	}

	if IsSensitiveKey(key) {
		// Allow already-redacted placeholders without false-positive leak alerts.
		upper := strings.ToUpper(trimmed)
		if strings.Contains(upper, "REDACTED") || trimmed == "***" {
			return "[REDACTED]", nil, jwtNote
		}
		leaks = append(leaks, fmt.Sprintf("sensitive_key:%s", strings.ToLower(key)))
		return "[REDACTED]", leaks, jwtNote
	}

	out := val
	if reJWT.MatchString(out) {
		leaks = append(leaks, fmt.Sprintf("jwt_in_%s", strings.ToLower(key)))
		out = reJWT.ReplaceAllString(out, "[REDACTED:JWT]")
	}
	if reBearer.MatchString(out) {
		leaks = append(leaks, fmt.Sprintf("auth_scheme_in_%s", strings.ToLower(key)))
		out = reBearer.ReplaceAllString(out, "[REDACTED:AUTH]")
	}
	if reVendorKey.MatchString(out) {
		leaks = append(leaks, fmt.Sprintf("api_key_in_%s", strings.ToLower(key)))
		out = reVendorKey.ReplaceAllString(out, "[REDACTED:KEY]")
	}
	if reEmail.MatchString(out) {
		out = reEmail.ReplaceAllString(out, "[REDACTED:EMAIL]")
	}
	return out, leaks, jwtNote
}

// ScrubFreeText scrubs secret patterns from arbitrary text previews or log messages.
func ScrubFreeText(s string, maxLen int) (string, []string) {
	clean, leaks, _ := ScrubPair("body", s, time.Now().UTC())
	// Strip control characters except newline and tab so output stays clean plain text.
	var b strings.Builder
	if len(clean) > maxLen && maxLen > 0 {
		clean = clean[:maxLen] + "...[truncated]"
	}
	b.Grow(len(clean))
	for _, r := range clean {
		if r == '\n' || r == '\t' || (r >= 0x20 && r != 0x7f) {
			b.WriteRune(r)
		} else {
			b.WriteByte(' ')
		}
	}
	return b.String(), leaks
}

// InspectJWT checks alg safety and exp/nbf clock skew without retaining the token or signature.
func InspectJWT(token string, now time.Time) *JWTInspection {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil
	}
	hdrBytes, err1 := base64.RawURLEncoding.DecodeString(parts[0])
	payBytes, err2 := base64.RawURLEncoding.DecodeString(parts[1])
	if err1 != nil || err2 != nil {
		return nil
	}
	var hdr map[string]any
	var pay map[string]any
	if json.Unmarshal(hdrBytes, &hdr) != nil || json.Unmarshal(payBytes, &pay) != nil {
		return nil
	}

	out := &JWTInspection{}
	if alg, ok := hdr["alg"].(string); ok {
		if strings.EqualFold(alg, "none") || alg == "" {
			out.AlgWarning = "JWT uses insecure alg=none"
		}
	}
	nowSec := now.Unix()
	if exp, ok := toInt64(pay["exp"]); ok && exp < nowSec {
		out.SkewWarning = fmt.Sprintf("JWT expired %ds ago (exp=%d, server_utc=%d)", nowSec-exp, exp, nowSec)
	} else if nbf, ok := toInt64(pay["nbf"]); ok && nbf > nowSec+5 {
		out.SkewWarning = fmt.Sprintf("JWT not valid yet by %ds (nbf=%d, server_utc=%d; check clock skew)", nbf-nowSec, nbf, nowSec)
	}
	if out.AlgWarning == "" && out.SkewWarning == "" {
		return nil
	}
	return out
}

// HasUnparameterizedSQL detects likely raw literal interpolation inside db.statement spans.
func HasUnparameterizedSQL(stmt string) bool {
	s := strings.TrimSpace(stmt)
	if len(s) < 12 {
		return false
	}
	if reSQLPlaceholder.MatchString(s) {
		return false
	}
	return reSQLQuotedLiteral.MatchString(s) || reSQLNumericID.MatchString(s)
}

// NormalizeOperation replaces UUIDs, hex IDs, and numeric path segments so N+1 loops cluster cleanly.
var (
	reUUID   = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`)
	reNumSeg = regexp.MustCompile(`/\d+\b`)
	reInNums = regexp.MustCompile(`\b=\s*\d+\b`)
	reInStrs = regexp.MustCompile(`'[^']*'`)
)

func NormalizeSignature(name, dbStmt, httpURL string) string {
	target := name
	if dbStmt != "" {
		target = dbStmt
	} else if httpURL != "" {
		target = name + " " + httpURL
	}
	target = reUUID.ReplaceAllString(target, ":uuid")
	target = reNumSeg.ReplaceAllString(target, "/:id")
	target = reInStrs.ReplaceAllString(target, "?")
	target = reInNums.ReplaceAllString(target, "= ?")
	if len(target) > 120 {
		target = target[:120]
	}
	return strings.TrimSpace(target)
}

func toInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case float64:
		return int64(n), true
	case json.Number:
		i, err := n.Int64()
		return i, err == nil
	default:
		return 0, false
	}
}
