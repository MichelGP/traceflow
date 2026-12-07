// Shared persistent player callsign, 1-tap random name generator,
// and resilient score submission helper with timeout & confirmation feedback.

import { detectDevice, detectPlatform, getSessionId } from './telemetry.js';

const PLAYER_KEY = 'traceflow-arcade:player-name:v1';

const ADJECTIVES = [
  'Neon', 'Orbit', 'Laser', 'Hyper', 'Turbo', 'Pulse',
  'Pixel', 'Nova', 'Astro', 'Cyber', 'Solar', 'Synth',
  'Sonic', 'Prism', 'Flux', 'Void', 'Spark', 'Lunar',
  'Warp', 'Apex', 'Echo', 'Volt', 'Hex', 'Zero',
];

const NOUNS = [
  'Otter', 'Cat', 'Fox', 'Lynx', 'Owl', 'Duck', 'Mochi', 'Pug',
  'Frog', 'Panda', 'Wolf', 'Hawk', 'Koala', 'Tiger', 'Ferret',
  'Squid', 'Gecko', 'Raven', 'Corgi', 'Shark', 'Sloth', 'Viper',
];

export function randomPlayerName() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${adj}${noun}${num}`.slice(0, 14);
}

export function getPlayerName() {
  try {
    const saved = (localStorage.getItem(PLAYER_KEY) || '').trim();
    if (saved) return saved.slice(0, 14);
  } catch { /* ignore */ }
  const generated = randomPlayerName();
  setPlayerName(generated);
  return generated;
}

export function setPlayerName(name) {
  const clean = String(name || '').trim().slice(0, 14);
  if (!clean) return '';
  try {
    localStorage.setItem(PLAYER_KEY, clean);
  } catch { /* ignore */ }
  return clean;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 5500) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...options, signal: ctrl ? ctrl.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function showScoreFeedback(formEl, message, ok = true) {
  if (!formEl || !formEl.parentElement) return;
  let pill = formEl.parentElement.querySelector('.score-saved-pill');
  if (!pill) {
    pill = document.createElement('div');
    pill.className = 'score-saved-pill';
    pill.style.cssText = [
      'margin:0 0 10px',
      'padding:7px 12px',
      'border-radius:10px',
      'font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
      'font-size:11px',
      'font-weight:800',
      'letter-spacing:0.04em',
      'text-align:center',
    ].join(';');
    formEl.insertAdjacentElement('afterend', pill);
  }
  pill.textContent = message;
  pill.style.background = ok ? 'rgba(16, 185, 129, 0.16)' : 'rgba(250, 204, 21, 0.14)';
  pill.style.border = ok ? '1px solid rgba(52, 211, 153, 0.55)' : '1px solid rgba(250, 204, 21, 0.45)';
  pill.style.color = ok ? '#6ee7b7' : '#fde047';
  pill.classList.remove('hidden');
}

export function clearScoreFeedback(formEl) {
  const pill = formEl?.parentElement?.querySelector('.score-saved-pill');
  if (pill) pill.classList.add('hidden');
}

// Unified resilient score submission (local cache + server POST with timeout & UI feedback).
export async function submitGameScore({ game, name, score, sector = 0, localKey, formEl }) {
  const cleanName = setPlayerName(name) || randomPlayerName();
  const safeScore = Math.max(1, Math.min(10_000_000, Math.round(Number(score) || 0)));
  const safeSector = Math.max(0, Math.min(9999, Math.round(Number(sector) || 0)));

  const localEntry = { name: cleanName, score: safeScore, sector: safeSector };
  let localList = [];
  if (localKey) {
    try {
      const cur = JSON.parse(localStorage.getItem(localKey) || '[]');
      localList = Array.isArray(cur) ? cur : [];
      localList.push(localEntry);
      localList.sort((a, b) => b.score - a.score);
      localList = localList.slice(0, 10);
      localStorage.setItem(localKey, JSON.stringify(localList));
    } catch { /* ignore */ }
  }

  if (formEl) {
    showScoreFeedback(formEl, 'Saving score…', true);
  }

  try {
    const res = await fetchWithTimeout(`/api/scores/${encodeURIComponent(game)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...localEntry,
        device: detectDevice(),
        platform: detectPlatform(),
        sessionId: getSessionId(),
      }),
    }, 6000);

    if (res.ok) {
      const body = await res.json();
      const serverScores = Array.isArray(body.scores) ? body.scores : localList;
      if (localKey && serverScores.length) {
        try { localStorage.setItem(localKey, JSON.stringify(serverScores.slice(0, 10))); } catch { /* ignore */ }
      }
      if (formEl) showScoreFeedback(formEl, `Saved as ${cleanName} ✓`, true);
      return { ok: true, scores: serverScores };
    }
    let errMsg = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody && errBody.error) errMsg = errBody.error;
    } catch { /* ignore */ }
    if (formEl) showScoreFeedback(formEl, `Saved locally (${errMsg})`, false);
    return { ok: false, scores: localList, error: errMsg };
  } catch {
    if (formEl) showScoreFeedback(formEl, 'Saved locally (server busy)', false);
    return { ok: false, scores: localList, error: 'timeout' };
  }
}

// Enhances any game's score-form with persisted player tag + 1-tap 🎲 randomizer button.
export function wireScoreForm(formEl, inputEl) {
  if (!formEl || !inputEl) return;
  inputEl.value = getPlayerName();

  if (!formEl.querySelector('.dice-btn')) {
    const dice = document.createElement('button');
    dice.type = 'button';
    dice.className = 'dice-btn';
    dice.title = 'Roll random arcade name';
    dice.setAttribute('aria-label', 'Roll random arcade name');
    dice.textContent = '🎲';
    dice.style.cssText = [
      'border:1px solid rgba(148,163,184,0.28)',
      'background:rgba(15,23,42,0.9)',
      'color:#f8fafc',
      'border-radius:10px',
      'padding:0 10px',
      'font-size:16px',
      'cursor:pointer',
      'flex-shrink:0',
    ].join(';');
    dice.addEventListener('click', () => {
      const next = randomPlayerName();
      inputEl.value = next;
      setPlayerName(next);
    });
    inputEl.insertAdjacentElement('afterend', dice);
  }

  inputEl.addEventListener('change', () => {
    if (inputEl.value.trim()) setPlayerName(inputEl.value);
  });

  formEl.addEventListener('submit', () => {
    const v = inputEl.value.trim() || randomPlayerName();
    inputEl.value = v;
    setPlayerName(v);
  }, true);
}
