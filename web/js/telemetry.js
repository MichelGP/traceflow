// Same-origin OpenTelemetry gameplay analytics beacon for Traceflow Arcade.
// Tracks low-cardinality game popularity, unique anonymous tab sessions, active players,
// playtime heartbeats, platform (iOS / Android / Desktop), and funnel conversion.

const SESSION_KEY = 'traceflow-arcade:session-id:v1';

export function getSessionId() {
  try {
    let sid = sessionStorage.getItem(SESSION_KEY);
    if (sid) return sid;
    const arr = new Uint8Array(8);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
      sid = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      sid = `${Date.now().toString(16)}${Math.floor(Math.random() * 1e6).toString(16)}`;
    }
    sessionStorage.setItem(SESSION_KEY, sid);
    return sid;
  } catch {
    return '';
  }
}

export function detectDevice() {
  try {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      return 'mobile';
    }
    if (window.innerWidth <= 860) return 'mobile';
  } catch { /* ignore */ }
  return 'desktop';
}

export function detectPlatform() {
  try {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      return 'ios';
    }
    if (/Android/i.test(ua)) {
      return 'android';
    }
  } catch { /* ignore */ }
  return detectDevice() === 'mobile' ? 'android' : 'desktop';
}

export function trackEvent(game, event, meta = {}) {
  const payload = JSON.stringify({
    game,
    event,
    device: detectDevice(),
    platform: detectPlatform(),
    sessionId: getSessionId(),
    view: meta.view || '',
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

// Drop-in popularity & active playtime tracker for every game page.
// Sends 'visit' on load, 30s 'heartbeat' while visible, and final 'leave' on pagehide.
export function initGameTelemetry(game) {
  trackEvent(game, 'visit');

  let lastMark = performance.now();
  let left = false;

  const flushActive = (evName) => {
    const now = performance.now();
    const elapsed = Math.round(now - lastMark);
    lastMark = now;
    if (elapsed >= 1500) {
      trackEvent(game, evName, { durationMs: Math.min(elapsed, 120000) });
    } else if (evName === 'leave') {
      trackEvent(game, 'leave', { durationMs: 0 });
    }
  };

  setInterval(() => {
    if (document.visibilityState === 'visible') {
      flushActive('heartbeat');
    } else {
      lastMark = performance.now();
    }
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushActive('heartbeat');
    } else {
      lastMark = performance.now();
    }
  });

  window.addEventListener('pagehide', () => {
    if (left) return;
    left = true;
    flushActive('leave');
  });
}
