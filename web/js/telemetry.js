// Lightweight same-origin telemetry beacon for Traceflow Arcade.
// Posts low-cardinality anonymous gameplay events to /api/telemetry,
// which the Go backend exports as OTLP metrics, traces, and logs to Grafana LGTM.

function detectDevice() {
  try {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      return 'mobile';
    }
    if (window.innerWidth <= 860) return 'mobile';
  } catch { /* ignore */ }
  return 'desktop';
}

export function trackEvent(game, event, meta = {}) {
  const payload = JSON.stringify({
    game,
    event,
    device: detectDevice(),
    score: Math.max(0, Math.round(meta.score || 0)),
    sector: Math.max(0, Math.round(meta.sector || 0)),
    durationMs: Math.max(0, Math.round(meta.durationMs || 0)),
  });

  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/telemetry', blob)) return;
    }
    fetch('/api/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never break gameplay if telemetry endpoint is offline
  }
}
