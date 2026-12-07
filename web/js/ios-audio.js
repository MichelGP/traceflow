// Shared iOS / iPhone Safari Web Audio unlocker for Traceflow Arcade.
// Fixes three iOS pitfalls:
// 1. iPhone hardware silent/ringer switch muting Web Audio ("ambient" vs "playback" AudioSession).
// 2. AudioContext entering "interrupted" state on app switch / lock screen / notifications.
// 3. Safari requiring synchronous touchstart/touchend/click activation to unlock WebKit audio.

let silentEl = null;
let htmlAudioUnlocked = false;
let sessionConfigured = false;
const kickedContexts = new WeakSet();

function ensurePlaybackSession() {
  if (!sessionConfigured) {
    try {
      if (typeof navigator !== 'undefined' && 'audioSession' in navigator && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
        sessionConfigured = true;
      }
    } catch {
      // Ignore on browsers without Navigator.audioSession
    }
  }

  if (htmlAudioUnlocked) return;

  try {
    if (!silentEl) {
      silentEl = document.createElement('audio');
      silentEl.setAttribute('playsinline', '');
      silentEl.setAttribute('webkit-playsinline', '');
      silentEl.preload = 'auto';
      silentEl.loop = false;
      silentEl.muted = false;
      silentEl.volume = 1;
      silentEl.src = '/js/silence.wav';
    }
    const p = silentEl.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        htmlAudioUnlocked = true;
        try { silentEl.pause(); silentEl.currentTime = 0; } catch { /* ignore */ }
      }).catch(() => {
        // Will retry cleanly on the next user touch
      });
    } else {
      htmlAudioUnlocked = true;
    }
  } catch {
    // Ignore if media element cannot play yet
  }
}

export function unlockIOSAudio(ctx) {
  if (ctx && ctx.state === 'running' && htmlAudioUnlocked && kickedContexts.has(ctx)) {
    return;
  }
  ensurePlaybackSession();
  if (!ctx) return;

  if (ctx.state !== 'running') {
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  }

  // Synchronous 1-sample Web Audio kick required by iOS WebKit
  if (!kickedContexts.has(ctx) || ctx.state !== 'running') {
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      kickedContexts.add(ctx);
    } catch { /* ignore */ }
  }
}

export function attachAudioUnlock(unlockFn) {
  if (typeof window === 'undefined' || typeof unlockFn !== 'function') return;

  const trigger = () => {
    try {
      unlockFn();
    } catch { /* ignore */ }
  };

  window.addEventListener('touchstart', trigger, { capture: true, passive: true });
  window.addEventListener('touchend', trigger, { capture: true, passive: true });
  window.addEventListener('pointerdown', trigger, { capture: true, passive: true });
  window.addEventListener('click', trigger, { capture: true, passive: true });
  window.addEventListener('keydown', trigger, { capture: true, passive: true });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) trigger();
  });
  window.addEventListener('pageshow', trigger);
}
