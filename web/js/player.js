// Shared persistent player callsign, 1-tap random name generator,
// zero-account tag claiming + device link code storage, and resilient score submission.

import { detectDevice, detectPlatform, getSessionId } from './telemetry.js';

const PLAYER_KEY = 'traceflow-arcade:player-name:v1';
const TOKENS_KEY = 'traceflow-arcade:name-tokens:v1';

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

// --- Zero-Account Name Claiming & Device Link Code Helpers ---
function readTokenMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(TOKENS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function getClaimToken(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '';
  return readTokenMap()[key] || '';
}

export function setClaimToken(name, token) {
  const key = String(name || '').trim().toLowerCase();
  const cleanTok = String(token || '').trim().toUpperCase();
  if (!key || !cleanTok) return;
  try {
    const map = readTokenMap();
    map[key] = cleanTok;
    localStorage.setItem(TOKENS_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

export function hasClaimToken(name) {
  return Boolean(getClaimToken(name));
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

export async function checkNameStatus(name) {
  const clean = String(name || '').trim();
  if (clean.length < 2) return { name: clean, claimed: false, ownedHere: false };
  const ownedHere = hasClaimToken(clean);
  try {
    const res = await fetchWithTimeout(`/api/names/${encodeURIComponent(clean)}`, { cache: 'no-store' }, 4500);
    if (res.ok) {
      const data = await res.json();
      return { name: data.name || clean, claimed: !!data.claimed, ownedHere: !!data.claimed && ownedHere };
    }
  } catch { /* ignore */ }
  return { name: clean, claimed: ownedHere, ownedHere };
}

export async function claimPlayerName(name) {
  const clean = setPlayerName(name);
  if (clean.length < 2) return { ok: false, error: 'Tag must be at least 2 characters' };
  const existing = getClaimToken(clean);
  try {
    const res = await fetchWithTimeout('/api/names/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: clean, token: existing }),
    }, 5500);
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setPlayerName(body.name || clean);
      if (body.token) setClaimToken(body.name || clean, body.token);
      return { ok: true, name: body.name || clean, token: body.token || existing };
    }
    return { ok: false, error: body.error || `HTTP ${res.status}` };
  } catch {
    return { ok: false, error: 'Server unreachable — try again' };
  }
}

export async function linkPlayerName(name, code) {
  const clean = String(name || '').trim().slice(0, 14);
  const tok = String(code || '').trim().toUpperCase();
  if (clean.length < 2 || tok.length < 8) {
    return { ok: false, error: 'Enter your tag and full TF-XXXX-XXXX-XXXX code' };
  }
  try {
    const res = await fetchWithTimeout('/api/names/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: clean, token: tok }),
    }, 5500);
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      const canonical = body.name || clean;
      setPlayerName(canonical);
      setClaimToken(canonical, tok);
      return { ok: true, name: canonical, token: tok };
    }
    return { ok: false, error: body.error || 'Code did not match this tag' };
  } catch {
    return { ok: false, error: 'Server unreachable — try again' };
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

// Unified resilient score submission (local cache + server POST with claimToken & UI feedback).
export async function submitGameScore({ game, name, score, sector = 0, localKey, formEl }) {
  const cleanName = setPlayerName(name) || randomPlayerName();
  const safeScore = Math.max(1, Math.min(10_000_000, Math.round(Number(score) || 0)));
  const safeSector = Math.max(0, Math.min(9999, Math.round(Number(sector) || 0)));
  const claimToken = getClaimToken(cleanName);

  const localEntry = { name: cleanName, score: safeScore, sector: safeSector, verified: Boolean(claimToken) };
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
        name: cleanName,
        score: safeScore,
        sector: safeSector,
        claimToken,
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
      if (formEl) showScoreFeedback(formEl, `Saved as ${cleanName}${claimToken ? ' (verified)' : ''} ✓`, true);
      return { ok: true, scores: serverScores };
    }
    let errMsg = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody && errBody.error) errMsg = errBody.error;
    } catch { /* ignore */ }
    if (res.status === 403 && formEl) {
      // Name belongs to someone else — let player roll 🎲 or change tag right away!
      formEl.classList.remove('hidden');
      showScoreFeedback(formEl, 'Tag is claimed — pick another or link code on /', false);
      return { ok: false, claimedConflict: true, scores: localList, error: errMsg };
    }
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
