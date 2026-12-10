// Traceflow Arcade — Mobile 4x4 Pad Launcher, Desktop Studio/Command Hub,
// Persistent Global Scoreboard & live animated mini-canvas previews.

import { GAMES, DESKTOP_GAMES, ALL_SCORED_GAMES, TOTAL_SLOTS } from './games.js';
import {
  getPlayerName,
  setPlayerName,
  randomPlayerName,
  fetchWithTimeout,
  hasClaimToken,
  getClaimToken,
  checkNameStatus,
  claimPlayerName,
  linkPlayerName,
} from './player.js';
import { trackEvent } from './telemetry.js';

const gridEl = document.getElementById('arcade-grid');
const desktopGridEl = document.getElementById('desktop-grid');
const summaryEl = document.getElementById('slot-summary');
const footerHintEl = document.getElementById('footer-mode-hint');
const bgCanvas = document.getElementById('bg-stars');
const bgCtx = bgCanvas.getContext('2d');

const btnViewMobile = document.getElementById('btn-view-mobile');
const btnViewDesktop = document.getElementById('btn-view-desktop');
const playerInput = document.getElementById('player-name-input');
const diceBtn = document.getElementById('btn-player-dice');
const claimBtn = document.getElementById('btn-claim-name');
const openScoresBtn = document.getElementById('btn-open-scores');

const modalEl = document.getElementById('scoreboard-modal');
const closeScoresBtn = document.getElementById('btn-close-scores');
const refreshScoresBtn = document.getElementById('btn-refresh-scores');
const sbTabsEl = document.getElementById('sb-tabs');
const sbBodyEl = document.getElementById('sb-body');
const sbStatusEl = document.getElementById('sb-status');
const sbPlayerBadgeEl = document.getElementById('sb-player-badge');

const claimModalEl = document.getElementById('claim-modal');
const closeClaimBtn = document.getElementById('btn-close-claim');
const claimTagNameEl = document.getElementById('claim-tag-name');
const claimStatusPillEl = document.getElementById('claim-status-pill');
const claimDescEl = document.getElementById('claim-desc');
const doClaimBtn = document.getElementById('btn-do-claim');
const claimCodeSectionEl = document.getElementById('claim-code-section');
const claimCodeTextEl = document.getElementById('claim-code-text');
const copyCodeBtn = document.getElementById('btn-copy-code');
const claimLinkSectionEl = document.getElementById('claim-link-section');
const linkFormEl = document.getElementById('link-form');
const linkCodeInputEl = document.getElementById('link-code-input');
const claimFeedbackEl = document.getElementById('claim-feedback');

// --- Mobile / Desktop View Switcher (hidden & locked to mobile on phones) ---
const VIEW_KEY = 'traceflow-arcade:view:v1';
function isPhoneDevice() {
  try {
    if (window.innerWidth <= 768) return true;
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
  } catch { /* ignore */ }
  return false;
}

const phoneMode = isPhoneDevice();
summaryEl.textContent = phoneMode
  ? `${GAMES.length} / ${TOTAL_SLOTS} SLOTS LIVE · TAP A PAD TO PLAY`
  : `${GAMES.length} / ${TOTAL_SLOTS} MOBILE SLOTS · ${DESKTOP_GAMES.length} DESKTOP EDITIONS`;

let currentView = phoneMode ? 'mobile' : 'desktop';
if (!phoneMode) {
  let queryView = null;
  try {
    queryView = new URLSearchParams(window.location.search).get('view');
  } catch { /* ignore */ }
  if (queryView === 'mobile' || queryView === 'desktop') {
    currentView = queryView;
  } else {
    try {
      const savedView = localStorage.getItem(VIEW_KEY);
      if (savedView === 'mobile' || savedView === 'desktop') {
        currentView = savedView;
      }
    } catch { /* ignore */ }
  }
}

function applyView(mode) {
  const lockedMobile = isPhoneDevice();
  currentView = lockedMobile ? 'mobile' : (mode === 'desktop' ? 'desktop' : 'mobile');
  if (!lockedMobile) {
    try { localStorage.setItem(VIEW_KEY, currentView); } catch { /* ignore */ }
  }
  const isDesk = currentView === 'desktop';
  gridEl.classList.toggle('hidden', isDesk);
  desktopGridEl.classList.toggle('hidden', !isDesk);
  btnViewMobile.classList.toggle('active', !isDesk);
  btnViewDesktop.classList.toggle('active', isDesk);
  btnViewMobile.setAttribute('aria-selected', String(!isDesk));
  btnViewDesktop.setAttribute('aria-selected', String(isDesk));
  if (footerHintEl) {
    footerHintEl.textContent = lockedMobile
      ? '100% browser · touch arcade'
      : (isDesk
        ? 'widescreen desktop studio & tactical command · switch to 📱 Arcade for phone games'
        : 'phone-first 4×4 arcade · switch to 🖥️ Desktop for Orbital Synth, Overdrive TD, Boilerworks Lab, OTel & Alloy Ops & Zabbix Ops');
  }
}

btnViewMobile?.addEventListener('click', () => applyView('mobile'));
btnViewDesktop?.addEventListener('click', () => applyView('desktop'));

// --- Shared persistent player tag (type custom, 1-tap 🎲, or 🔒 zero-account claim) ---
function syncClaimBtn(name) {
  if (!claimBtn) return;
  const claimedHere = hasClaimToken(name);
  claimBtn.classList.toggle('claimed', claimedHere);
  claimBtn.textContent = claimedHere ? '✓' : '🔒';
  claimBtn.title = claimedHere
    ? 'Tag claimed on this device — tap to view link code'
    : 'Claim this tag or link from another device';
  claimBtn.setAttribute('aria-label', claimBtn.title);
}

function syncPlayerUI() {
  const name = getPlayerName();
  if (playerInput && document.activeElement !== playerInput) {
    playerInput.value = name;
  }
  const claimedHere = hasClaimToken(name);
  if (sbPlayerBadgeEl) {
    sbPlayerBadgeEl.textContent = claimedHere ? `TAG: ${name} ✓` : `TAG: ${name}`;
  }
  syncClaimBtn(name);
}
syncPlayerUI();

playerInput?.addEventListener('input', () => {
  const v = playerInput.value.trim();
  if (v) {
    const clean = setPlayerName(v);
    const claimedHere = hasClaimToken(clean);
    if (sbPlayerBadgeEl) sbPlayerBadgeEl.textContent = claimedHere ? `TAG: ${clean} ✓` : `TAG: ${clean}`;
    syncClaimBtn(clean);
  }
});

playerInput?.addEventListener('blur', () => {
  if (!playerInput.value.trim()) {
    const next = randomPlayerName();
    setPlayerName(next);
  } else {
    setPlayerName(playerInput.value);
  }
  syncPlayerUI();
});

diceBtn?.addEventListener('click', () => {
  const next = randomPlayerName();
  setPlayerName(next);
  if (playerInput) playerInput.value = next;
  syncPlayerUI();
  if (!modalEl.classList.contains('hidden')) {
    renderScoreboardBody();
  }
});

// --- Build 4x4 Mobile Arcade Grid ---
const bySlot = new Map(GAMES.map((g) => [g.slot, g]));
const previews = [];
const tileBestBadges = new Map();

for (let i = 1; i <= TOTAL_SLOTS; i++) {
  const numStr = String(i).padStart(2, '0');
  const game = bySlot.get(i);

  if (game) {
    const a = document.createElement('a');
    a.className = 'slot game';
    a.href = game.href;
    a.setAttribute('role', 'listitem');
    a.style.setProperty('--accent', game.accent);

    const num = document.createElement('span');
    num.className = 'slot-num';
    num.textContent = numStr;

    const canvas = document.createElement('canvas');
    canvas.className = 'slot-preview';
    canvas.width = 240;
    canvas.height = 240;

    const meta = document.createElement('div');
    meta.className = 'slot-meta';
    const titleDiv = document.createElement('div');
    titleDiv.className = 'slot-title';
    titleDiv.textContent = game.title;
    const tagDiv = document.createElement('div');
    tagDiv.className = 'slot-tag';
    tagDiv.textContent = game.tag;
    meta.append(titleDiv, tagDiv);

    a.append(num, canvas, meta);
    a.addEventListener('click', () => trackEvent(game.id, 'launch', { view: 'mobile' }));

    if (game.scored) {
      const badge = document.createElement('span');
      badge.className = 'slot-best hidden';
      a.append(badge);
      tileBestBadges.set(game.id, badge);
    }

    gridEl.appendChild(a);
    previews.push({ type: game.preview, ctx: canvas.getContext('2d'), w: 240, h: 240 });
  } else {
    const div = document.createElement('div');
    div.className = 'slot open';
    div.setAttribute('role', 'listitem');
    div.setAttribute('aria-label', `Open slot ${numStr}`);
    div.innerHTML = `
      <span class="slot-num">${numStr}</span>
      <span class="slot-plus">+</span>
      <span class="slot-open-lbl">OPEN</span>
    `;
    gridEl.appendChild(div);
  }
}

// --- Build Desktop Studio & Command Edition Cards ---
for (const dg of DESKTOP_GAMES) {
  const a = document.createElement('a');
  a.className = 'desk-card';
  a.href = dg.href;
  a.setAttribute('role', 'listitem');
  a.style.setProperty('--accent', dg.accent);

  const vis = document.createElement('div');
  vis.className = 'desk-visual';

  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;

  const deskBadge = document.createElement('span');
  deskBadge.className = 'desk-badge';
  deskBadge.textContent = '🖥️ DESKTOP';

  vis.append(canvas, deskBadge);

  if (dg.scored) {
    const badge = document.createElement('span');
    badge.className = 'slot-best hidden';
    vis.append(badge);
    tileBestBadges.set(dg.id, badge);
  }

  const info = document.createElement('div');
  info.className = 'desk-info';
  const tag = document.createElement('div');
  tag.className = 'desk-tag';
  tag.textContent = dg.tag;
  const title = document.createElement('div');
  title.className = 'desk-title';
  title.textContent = dg.title;
  const desc = document.createElement('p');
  desc.className = 'desk-desc';
  desc.textContent = dg.desc;
  const cta = document.createElement('span');
  cta.className = 'desk-cta';
  cta.textContent = 'LAUNCH DESKTOP EDITION →';
  info.append(tag, title, desc, cta);

  a.append(vis, info);
  a.addEventListener('click', () => trackEvent(dg.id, 'launch', { view: 'desktop' }));
  desktopGridEl.appendChild(a);
  previews.push({ type: dg.preview, ctx: canvas.getContext('2d'), w: 320, h: 200 });
}

applyView(currentView);
trackEvent('arcade', 'visit', { view: currentView });

// --- Persistent Global Scoreboard State & UI ---
let scoreBoards = {};
let activeTab = 'all';

function formatCompactScore(n) {
  const num = Number(n) || 0;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`;
  return num.toLocaleString();
}

function updateTileBestBadges() {
  for (const game of ALL_SCORED_GAMES) {
    const badge = tileBestBadges.get(game.id);
    if (!badge) continue;
    const list = scoreBoards[game.id] || [];
    if (list.length > 0 && list[0].score > 0) {
      badge.textContent = `🏆 ${formatCompactScore(list[0].score)}`;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
}

function loadLocalFallbackBoards() {
  const out = {};
  for (const g of ALL_SCORED_GAMES) {
    try {
      const raw = localStorage.getItem(`traceflow-arcade:scores:${g.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) out[g.id] = parsed;
      }
    } catch { /* ignore */ }
  }
  return out;
}

async function fetchAllScores() {
  if (sbStatusEl) sbStatusEl.textContent = 'SYNCING…';
  try {
    const res = await fetchWithTimeout('/api/scores', { cache: 'no-store' }, 5000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    scoreBoards = (data && typeof data.boards === 'object' && data.boards) ? data.boards : {};
    if (sbStatusEl) sbStatusEl.textContent = 'LIVE · PERSISTENT SERVER';
  } catch {
    scoreBoards = loadLocalFallbackBoards();
    if (sbStatusEl) sbStatusEl.textContent = 'LOCAL CACHE · TAP ↻ TO RETRY';
  }
  updateTileBestBadges();
  if (!modalEl.classList.contains('hidden')) {
    renderScoreboardTabs();
    renderScoreboardBody();
  }
}

function renderScoreboardTabs() {
  sbTabsEl.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `sb-tab${activeTab === 'all' ? ' active' : ''}`;
  allBtn.style.setProperty('--tab-accent', '#facc15');
  allBtn.textContent = '🏆 All Champions';
  allBtn.setAttribute('role', 'tab');
  allBtn.setAttribute('aria-selected', String(activeTab === 'all'));
  allBtn.addEventListener('click', () => {
    activeTab = 'all';
    renderScoreboardTabs();
    renderScoreboardBody();
  });
  sbTabsEl.appendChild(allBtn);

  for (const g of ALL_SCORED_GAMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sb-tab${activeTab === g.id ? ' active' : ''}`;
    btn.style.setProperty('--tab-accent', g.accent);
    btn.textContent = g.title;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(activeTab === g.id));
    btn.addEventListener('click', () => {
      activeTab = g.id;
      renderScoreboardTabs();
      renderScoreboardBody();
    });
    sbTabsEl.appendChild(btn);
  }
}

function renderScoreboardBody() {
  sbBodyEl.innerHTML = '';
  const me = getPlayerName().toLowerCase();

  if (activeTab === 'all') {
    for (const g of ALL_SCORED_GAMES) {
      const list = scoreBoards[g.id] || [];
      const top = list[0];

      const card = document.createElement('div');
      card.className = 'champ-card';
      card.style.setProperty('--accent', g.accent);
      card.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        activeTab = g.id;
        renderScoreboardTabs();
        renderScoreboardBody();
      });

      const left = document.createElement('div');
      left.className = 'champ-left';

      const dot = document.createElement('span');
      dot.className = 'champ-dot';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'champ-game';
      title.textContent = g.title;

      const holder = document.createElement('div');
      holder.className = 'champ-holder';
      if (top) {
        const strong = document.createElement('strong');
        strong.textContent = `#1 ${top.name}`;
        holder.appendChild(strong);
        if (top.verified) {
          const vb = document.createElement('span');
          vb.className = 'verified-badge';
          vb.title = 'Claimed tag';
          vb.textContent = '✓';
          holder.appendChild(vb);
        }
        if (top.sector > 0 && g.stagePrefix) {
          holder.appendChild(document.createTextNode(` · ${g.stagePrefix}${top.sector}`));
        }
        if (list.length > 1) {
          holder.appendChild(document.createTextNode(` · ${list.length} ranked`));
        }
      } else {
        holder.textContent = 'No scores yet — claim #1!';
      }

      info.append(title, holder);
      left.append(dot, info);

      const right = document.createElement('div');
      right.className = 'champ-right';

      if (top) {
        const scoreEl = document.createElement('span');
        scoreEl.className = 'champ-score';
        scoreEl.textContent = Number(top.score).toLocaleString();
        right.appendChild(scoreEl);
      }

      const playLink = document.createElement('a');
      playLink.className = 'champ-play';
      playLink.href = g.href;
      playLink.textContent = 'PLAY';
      right.appendChild(playLink);

      card.append(left, right);
      sbBodyEl.appendChild(card);
    }
    return;
  }

  const game = ALL_SCORED_GAMES.find((g) => g.id === activeTab);
  if (!game) return;
  const list = scoreBoards[game.id] || [];

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'sb-empty';
    empty.textContent = `No high scores recorded for ${game.title} yet. Set the first record!`;
    sbBodyEl.appendChild(empty);
  } else {
    const ol = document.createElement('ol');
    ol.className = 'sb-list';
    list.forEach((entry, idx) => {
      const rank = idx + 1;
      const li = document.createElement('li');
      const isMe = String(entry.name || '').trim().toLowerCase() === me;
      li.className = `sb-row rank-${rank}${isMe ? ' is-me' : ''}`;

      const rankSpan = document.createElement('span');
      rankSpan.className = 'sb-rank';
      rankSpan.textContent = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'sb-name';
      nameSpan.textContent = entry.name || 'Anon';
      if (entry.verified) {
        const vb = document.createElement('span');
        vb.className = 'verified-badge';
        vb.title = 'Claimed tag';
        vb.textContent = '✓';
        nameSpan.appendChild(vb);
      }

      const stageSpan = document.createElement('span');
      stageSpan.className = 'sb-stage';
      stageSpan.textContent = entry.sector > 0 && game.stagePrefix ? `${game.stagePrefix}${entry.sector}` : '—';

      const ptsSpan = document.createElement('span');
      ptsSpan.className = 'sb-pts';
      ptsSpan.textContent = Number(entry.score || 0).toLocaleString();

      li.append(rankSpan, nameSpan, stageSpan, ptsSpan);
      ol.appendChild(li);
    });
    sbBodyEl.appendChild(ol);
  }

  const ctaRow = document.createElement('div');
  ctaRow.className = 'sb-cta-row';
  const cta = document.createElement('a');
  cta.className = 'sb-cta-btn';
  cta.style.setProperty('--accent', game.accent);
  cta.href = game.href;
  cta.textContent = `PLAY ${game.title.toUpperCase()} →`;
  ctaRow.appendChild(cta);
  sbBodyEl.appendChild(ctaRow);
}

function openScoreboardModal() {
  syncPlayerUI();
  modalEl.classList.remove('hidden');
  renderScoreboardTabs();
  renderScoreboardBody();
  fetchAllScores();
}

function closeScoreboardModal() {
  modalEl.classList.add('hidden');
}

openScoresBtn?.addEventListener('click', openScoreboardModal);
closeScoresBtn?.addEventListener('click', closeScoreboardModal);
refreshScoresBtn?.addEventListener('click', fetchAllScores);
modalEl?.addEventListener('click', (e) => {
  if (e.target === modalEl) closeScoreboardModal();
});
// --- Zero-Account Tag Claim & Device Link Modal ---
function setClaimFeedback(msg, ok = true) {
  if (!claimFeedbackEl) return;
  if (!msg) {
    claimFeedbackEl.classList.add('hidden');
    claimFeedbackEl.textContent = '';
    return;
  }
  claimFeedbackEl.textContent = msg;
  claimFeedbackEl.className = `claim-feedback ${ok ? 'ok' : 'err'}`;
}

function renderClaimState(name, { claimed, ownedHere }) {
  claimTagNameEl.textContent = name;
  claimStatusPillEl.className = 'claim-status-pill';

  if (ownedHere) {
    claimStatusPillEl.classList.add('owned');
    claimStatusPillEl.textContent = '✓ CLAIMED ON THIS DEVICE';
    claimDescEl.textContent = 'Only devices with your code can submit high scores under this tag.';
    doClaimBtn.classList.add('hidden');
    claimCodeTextEl.textContent = getClaimToken(name) || 'SAVED';
    claimCodeSectionEl.classList.remove('hidden');
    claimLinkSectionEl.classList.add('hidden');
  } else if (claimed) {
    claimStatusPillEl.classList.add('taken');
    claimStatusPillEl.textContent = '🔒 CLAIMED ON ANOTHER DEVICE';
    claimDescEl.textContent = 'This tag is already locked. Paste its TF-XXXX-XXXX-XXXX code below to link this device, or pick a different tag.';
    doClaimBtn.classList.add('hidden');
    claimCodeSectionEl.classList.add('hidden');
    claimLinkSectionEl.classList.remove('hidden');
  } else {
    claimStatusPillEl.textContent = 'OPEN TAG · AVAILABLE';
    claimDescEl.textContent = 'Lock this tag with one tap — no account or email needed. You get a short code to reuse it on another device.';
    doClaimBtn.textContent = `🔒 CLAIM "${name}" NOW`;
    doClaimBtn.classList.remove('hidden');
    claimCodeSectionEl.classList.add('hidden');
    claimLinkSectionEl.classList.remove('hidden');
  }
}

async function openClaimModal() {
  const raw = (playerInput?.value || '').trim();
  const name = raw ? setPlayerName(raw) : getPlayerName();
  syncPlayerUI();
  setClaimFeedback('');
  if (linkCodeInputEl) linkCodeInputEl.value = '';
  claimModalEl.classList.remove('hidden');

  const localOwned = hasClaimToken(name);
  claimTagNameEl.textContent = name;
  if (localOwned) {
    renderClaimState(name, { claimed: true, ownedHere: true });
  } else {
    claimStatusPillEl.className = 'claim-status-pill';
    claimStatusPillEl.textContent = 'CHECKING…';
    doClaimBtn.classList.add('hidden');
    claimCodeSectionEl.classList.add('hidden');
    claimLinkSectionEl.classList.add('hidden');
  }

  const status = await checkNameStatus(name);
  if (claimModalEl.classList.contains('hidden')) return;
  renderClaimState(status.name || name, status);
}

function closeClaimModal() {
  claimModalEl?.classList.add('hidden');
}

claimBtn?.addEventListener('click', openClaimModal);
closeClaimBtn?.addEventListener('click', closeClaimModal);
claimModalEl?.addEventListener('click', (e) => {
  if (e.target === claimModalEl) closeClaimModal();
});

doClaimBtn?.addEventListener('click', async () => {
  const name = getPlayerName();
  doClaimBtn.disabled = true;
  setClaimFeedback('');
  const res = await claimPlayerName(name);
  doClaimBtn.disabled = false;
  if (res.ok) {
    syncPlayerUI();
    renderClaimState(res.name || name, { claimed: true, ownedHere: true });
    setClaimFeedback('Tag claimed! Save your code to link another phone or PC.', true);
    fetchAllScores();
  } else {
    setClaimFeedback(res.error || 'Could not claim tag', false);
    const status = await checkNameStatus(name);
    renderClaimState(status.name || name, status);
  }
});

copyCodeBtn?.addEventListener('click', async () => {
  const code = claimCodeTextEl?.textContent?.trim();
  if (!code) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(code);
    } else {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    copyCodeBtn.textContent = 'COPIED ✓';
    setTimeout(() => { copyCodeBtn.textContent = 'COPY'; }, 1800);
  } catch {
    setClaimFeedback('Select the code above and copy it manually.', false);
  }
});

linkFormEl?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = getPlayerName();
  const code = (linkCodeInputEl?.value || '').trim();
  setClaimFeedback('');
  const res = await linkPlayerName(name, code);
  if (res.ok) {
    syncPlayerUI();
    renderClaimState(res.name || name, { claimed: true, ownedHere: true });
    setClaimFeedback('Device linked! This browser is now verified for your tag.', true);
    fetchAllScores();
  } else {
    setClaimFeedback(res.error || 'Link code did not match', false);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!modalEl.classList.contains('hidden')) closeScoreboardModal();
    if (claimModalEl && !claimModalEl.classList.contains('hidden')) closeClaimModal();
  }
});

fetchAllScores();

// --- Subtle twinkling starfield backdrop ---
const stars = [];
let seed = 9001;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
for (let i = 0; i < 90; i++) {
  stars.push({ x: rnd(), y: rnd(), r: 0.6 + rnd() * 1.5, a: 0.18 + rnd() * 0.5, sp: 0.7 + rnd() * 1.8, ph: rnd() * 6.28 });
}

function resizeBg() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  bgCanvas.width = Math.floor(window.innerWidth * dpr);
  bgCanvas.height = Math.floor(window.innerHeight * dpr);
  bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeBg);
resizeBg();

function drawBg(t) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const g = bgCtx.createRadialGradient(w * 0.5, h * 0.4, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
  g.addColorStop(0, '#0e172a');
  g.addColorStop(0.55, '#070b16');
  g.addColorStop(1, '#03050c');
  bgCtx.fillStyle = g;
  bgCtx.fillRect(0, 0, w, h);

  for (const s of stars) {
    const tw = 0.65 + 0.35 * Math.sin(t * s.sp + s.ph);
    bgCtx.fillStyle = `rgba(219, 234, 254, ${s.a * tw})`;
    bgCtx.beginPath();
    bgCtx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
    bgCtx.fill();
  }
}

// --- Live Mini-Canvas Previews ---
function drawOrbitalPreview(ctx, t, w = 320, h = 200) {
  const cx = w * 0.5;
  const cy = h * 0.46;
  ctx.clearRect(0, 0, w, h);

  for (let i = 0; i < 3; i++) {
    const cyc = ((t * -0.45 + i / 3) % 1 + 1) % 1;
    ctx.strokeStyle = `rgba(56, 189, 248, ${Math.sin(cyc * Math.PI) * 0.34})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 16 + cyc * 66, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const vib = Math.sin(t * 14) * 5 * Math.max(0, Math.sin(t * 2.2));
  ctx.save();
  ctx.shadowColor = '#c084fc';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.22, h * 0.78);
  ctx.quadraticCurveTo(cx, h * 0.84 + vib, w * 0.78, h * 0.74);
  ctx.stroke();
  ctx.restore();

  for (let k = 0; k < 2; k++) {
    const a = t * (1.8 + k * 0.5) + k * Math.PI;
    const rx = 74 - k * 18;
    const ry = 42 + k * 10;
    const col = k === 0 ? '#38bdf8' : '#34d399';
    for (let j = 10; j >= 0; j--) {
      const ta = a - j * 0.11;
      const x = cx + Math.cos(ta) * rx;
      const y = cy + Math.sin(ta) * ry;
      ctx.fillStyle = col;
      ctx.globalAlpha = ((10 - j) / 10) * 0.85;
      ctx.beginPath();
      ctx.arc(x, y, j === 0 ? 6 : 3.5 * ((10 - j) / 10), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function drawOverdrivePreview(ctx, t, w = 320, h = 200) {
  ctx.clearRect(0, 0, w, h);

  // Winding neon highway
  ctx.strokeStyle = 'rgba(251, 146, 60, 0.34)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(24, 52);
  ctx.lineTo(130, 52);
  ctx.lineTo(130, 144);
  ctx.lineTo(222, 144);
  ctx.lineTo(222, 68);
  ctx.lineTo(298, 68);
  ctx.stroke();

  // Enemy cluster + Helios laser melt + Rocket trail
  const p = (t * 0.35) % 1;
  const ex = p < 0.5 ? 130 : 130 + ((p - 0.5) * 2) * 92;
  const ey = p < 0.5 ? 52 + (p * 2) * 92 : 144;

  // Helios Laser Tower
  ctx.save();
  ctx.shadowColor = '#f43f5e';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(74, 108);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.fillStyle = '#090f1d';
  ctx.beginPath();
  ctx.arc(74, 108, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Orbiting purple gunship drone
  const da = t * 3.4;
  const dx = 180 + Math.cos(da) * 32;
  const dy = 92 + Math.sin(da) * 22;
  ctx.fillStyle = '#e879f9';
  ctx.beginPath();
  ctx.arc(dx, dy, 5, 0, Math.PI * 2);
  ctx.fill();

  // Periodic ☢ NEON NUKE shockwave blast!
  const nukeCyc = (t * 0.45) % 1;
  if (nukeCyc > 0.62) {
    const u = (nukeCyc - 0.62) / 0.38;
    ctx.strokeStyle = `rgba(34, 211, 238, ${1 - u})`;
    ctx.lineWidth = 5 * (1 - u) + 1;
    ctx.beginPath();
    ctx.arc(ex, ey, 10 + u * 84, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(250, 204, 21, ${1 - u})`;
    ctx.lineWidth = 3 * (1 - u);
    ctx.beginPath();
    ctx.arc(ex, ey, 6 + u * 54, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hostile targets
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(ex, ey, 8, 0, Math.PI * 2);
  ctx.fill();
}

function drawBreakerPreview(ctx, t) {
  const cx = 120;
  const cy = 104;
  ctx.clearRect(0, 0, 240, 240);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const ringDefs = [
    { r: 28, n: 6, speed: 0.7, col: '#f472b6' },
    { r: 44, n: 8, speed: -0.55, col: '#34d399' },
    { r: 60, n: 10, speed: 0.4, col: '#38bdf8' },
  ];
  for (const rd of ringDefs) {
    const step = (Math.PI * 2) / rd.n;
    ctx.strokeStyle = rd.col;
    ctx.lineWidth = 9;
    for (let i = 0; i < rd.n; i++) {
      if (rd.n === 10 && i % 4 === 0) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, rd.r, i * step + t * rd.speed + 0.08, (i + 1) * step + t * rd.speed - 0.08);
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#c084fc';
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();

  const pAng = Math.PI / 2 + Math.sin(t * 1.5) * 1.1;
  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, 74, pAng - 0.36, pAng + 0.36);
  ctx.stroke();
  ctx.restore();

  const bRad = 46 + Math.abs(Math.sin(t * 2.8)) * 24;
  const bAng = pAng + Math.sin(t * 2.8) * 0.4;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx + Math.cos(bAng) * bRad, cy + Math.sin(bAng) * bRad, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBastionPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(42, 46); ctx.lineTo(188, 46); ctx.lineTo(188, 106);
  ctx.lineTo(54, 106); ctx.lineTo(54, 160); ctx.lineTo(175, 160);
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(120, 76, 15, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();

  const p = (t * 0.45) % 1;
  const ex = p < 0.5 ? 42 + (p * 2) * 146 : 188 - ((p - 0.5) * 2) * 134;
  const ey = p < 0.5 ? 46 : 106;
  if (Math.sin(t * 9) > 0.35) {
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(120, 76); ctx.lineTo(ex, ey); ctx.stroke();
  }
  ctx.fillStyle = '#f472b6';
  ctx.beginPath(); ctx.arc(ex, ey, 8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath(); ctx.arc(175, 160, 12, 0, Math.PI * 2); ctx.fill();
}

function drawSnakePreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.strokeRect(36, 30, 168, 138);
  ctx.setLineDash([]);

  const segs = 12;
  for (let i = segs - 1; i >= 0; i--) {
    const a = t * 2.0 - i * 0.22;
    const x = 120 + Math.sin(a) * 58;
    const y = 98 + Math.sin(a * 2) * 34;
    const frac = 1 - i / segs;
    ctx.fillStyle = `hsl(${158 + (1 - frac) * 38}, 88%, ${54 + frac * 12}%)`;
    ctx.beginPath();
    ctx.arc(x, y, 5 + frac * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(166, 62, 7 + Math.sin(t * 6) * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCatBoxPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  ctx.save();
  ctx.shadowColor = '#fbbf24';
  ctx.shadowBlur = 12;
  ctx.fillStyle = 'rgba(217, 119, 6, 0.22)';
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(84, 72, 72, 62, 6);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(84, 72); ctx.lineTo(74, 54); ctx.lineTo(166, 54); ctx.lineTo(156, 72);
  ctx.stroke();
  ctx.restore();

  const cycle = Math.abs(Math.sin(t * 2.4));
  const cx = 56 + cycle * 42;
  const cy = 126 - Math.sin(t * 4.8) * 10;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#0b1224';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-12, -10); ctx.lineTo(-18, -24); ctx.lineTo(-3, -15);
  ctx.moveTo(12, -10); ctx.lineTo(18, -24); ctx.lineTo(3, -15);
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath(); ctx.arc(-5, -2, 3, 0, Math.PI * 2); ctx.arc(5, -2, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f472b6';
  ctx.beginPath(); ctx.arc(0, 3, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDarkMatterPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  const cx = 120;
  const cy = 104;
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 6; i++) {
    const p = 32 + i * 29;
    ctx.beginPath(); ctx.moveTo(32, p); ctx.quadraticCurveTo(cx, p + (cy - p) * 0.35, 208, p); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p, 24); ctx.quadraticCurveTo(p + (cx - p) * 0.35, cy, p, 178); ctx.stroke();
  }
  for (let k = 0; k < 4; k++) {
    const a = t * (2.2 + k * 0.3) + k * 1.57;
    const rad = 34 + (k % 2) * 18;
    ctx.fillStyle = k === 0 ? '#facc15' : '#38bdf8';
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad * 0.78, 4.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#020206';
  ctx.strokeStyle = '#c4b5fd';
  ctx.lineWidth = 2.8;
  ctx.beginPath(); ctx.arc(cx, cy, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawSlingPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  const ax = 106;
  const ay = 64;
  ctx.save();
  ctx.shadowColor = '#22d3ee';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(ax, ay, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath(); ctx.arc(ax, ay, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(186, 56); ctx.lineTo(186, 134); ctx.stroke();
  ctx.restore();

  const ph = (t * 0.9) % 1;
  let px;
  let py;
  if (ph < 0.65) {
    const u = ph / 0.65;
    const ang = 2.35 - u * 1.9;
    px = ax + Math.cos(ang) * 68;
    py = ay + Math.sin(ang) * 68;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(px, py); ctx.stroke();
  } else {
    const u = (ph - 0.65) / 0.35;
    px = ax + Math.cos(0.45) * 68 + u * 66;
    py = ay + Math.sin(0.45) * 68 - u * 26 + u * u * 14;
  }

  for (let j = 8; j >= 0; j--) {
    const tp = Math.max(0, ph - j * 0.025);
    let tx;
    let ty;
    if (tp < 0.65) {
      const a = 2.35 - (tp / 0.65) * 1.9;
      tx = ax + Math.cos(a) * 68;
      ty = ay + Math.sin(a) * 68;
    } else {
      const u = (tp - 0.65) / 0.35;
      tx = ax + Math.cos(0.45) * 68 + u * 66;
      ty = ay + Math.sin(0.45) * 68 - u * 26 + u * u * 14;
    }
    ctx.fillStyle = ph >= 0.65 ? '#facc15' : '#22d3ee';
    ctx.globalAlpha = ((8 - j) / 8) * 0.85;
    ctx.beginPath(); ctx.arc(tx, ty, j === 0 ? 7 : 4.2 * ((8 - j) / 8), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawSaucerPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // Horizon cyber-ridge
  ctx.strokeStyle = 'rgba(163, 230, 53, 0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(20, 166);
  ctx.lineTo(68, 146);
  ctx.lineTo(124, 164);
  ctx.lineTo(176, 142);
  ctx.lineTo(220, 166);
  ctx.stroke();

  // Swooping Neon Flying Saucer
  const ux = 120 + Math.sin(t * 2.2) * 52;
  const uy = 84 + Math.cos(t * 3.1) * 24;

  // Twin laser zap cycling onto saucer!
  const zap = Math.sin(t * 5.2) > 0.45;
  if (zap) {
    ctx.save();
    ctx.shadowColor = '#a3e635';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#a3e635';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(46, 182); ctx.lineTo(ux, uy);
    ctx.moveTo(194, 182); ctx.lineTo(ux, uy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(ux, uy);
  ctx.rotate(Math.cos(t * 2.2) * 0.16);
  ctx.shadowColor = zap ? '#a3e635' : '#38bdf8';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#a5f3fc';
  ctx.beginPath();
  ctx.ellipse(0, -6, 16, 11, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = zap ? '#bef264' : '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 30, 11, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();

  // Crosshair reticle
  ctx.strokeStyle = 'rgba(190, 242, 100, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(ux, uy, 22, 0, Math.PI * 2);
  ctx.stroke();
}

function drawTiltPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // Subtle tilting neon labyrinth frame
  ctx.save();
  ctx.translate(120, 100);
  ctx.rotate(Math.sin(t * 1.4) * 0.06);

  // Board frame
  ctx.fillStyle = 'rgba(6, 15, 28, 0.86)';
  ctx.strokeStyle = 'rgba(45, 212, 191, 0.52)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-78, -62, 156, 124, 12);
  ctx.fill();
  ctx.stroke();

  // Maze walls
  ctx.fillStyle = 'rgba(45, 212, 191, 0.24)';
  ctx.strokeStyle = '#2dd4bf';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-52, -26, 76, 12, 4);
  ctx.roundRect(-18, 14, 74, 12, 4);
  ctx.fill();
  ctx.stroke();

  // Void hazard pit
  ctx.fillStyle = '#02040a';
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(46, -24, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Golden Data Shard
  const pulse = 1 + Math.sin(t * 5) * 0.14;
  ctx.save();
  ctx.translate(-46, 32);
  ctx.rotate(t * 1.8);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(0, -9 * pulse);
  ctx.lineTo(7 * pulse, 0);
  ctx.lineTo(0, 9 * pulse);
  ctx.lineTo(-7 * pulse, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Warp Vortex goal
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(48, 38, 13, t * 2, t * 2 + Math.PI * 1.5);
  ctx.stroke();

  // Rolling plasma marble along S-curve channel
  const ph = (t * 0.55) % 1;
  let bx;
  let by;
  if (ph < 0.35) {
    const u = ph / 0.35;
    bx = -54 + u * 100;
    by = -44;
  } else if (ph < 0.65) {
    const u = (ph - 0.35) / 0.3;
    bx = 46 - u * 94;
    by = -44 + u * 42;
  } else {
    const u = (ph - 0.65) / 0.35;
    bx = -48 + u * 96;
    by = -2 + u * 40;
  }

  // Soft glow halo (no shadowBlur for crisp 60 FPS)
  ctx.fillStyle = 'rgba(45, 212, 191, 0.28)';
  ctx.beginPath();
  ctx.arc(bx, by, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5eead4';
  ctx.beginPath();
  ctx.arc(bx, by, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bx - 2.5, by - 2.5, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawChessPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  const bx = 52;
  const by = 32;
  const cell = 34;

  // Mini 4x4 neon chessboard slice
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = ((r + c) & 1) === 0 ? '#162442' : '#091021';
      ctx.fillRect(bx + c * cell, by + r * cell, cell, cell);
    }
  }
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, cell * 4, cell * 4);

  // Crimson King in upper-right square with pulsing check ring
  const kx = bx + 2.5 * cell;
  const ky = by + 0.5 * cell;
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  ctx.strokeStyle = `rgba(244, 63, 94, ${0.4 + 0.5 * pulse})`;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(bx + 2 * cell + 2, by + 2, cell - 4, cell - 4);
  ctx.fillStyle = '#23081a';
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(kx, ky + 4, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(kx, ky - 11); ctx.lineTo(kx, ky - 2);
  ctx.moveTo(kx - 4, ky - 7); ctx.lineTo(kx + 4, ky - 7);
  ctx.stroke();

  // Animated Cyan Knight executing a classic L-jump!
  const ph = (t * 0.85) % 2;
  const u = ph < 1 ? Math.min(1, ph * 1.6) : Math.min(1, (ph - 1) * 1.6);
  const ease = 1 - Math.pow(1 - u, 3);
  const p0 = { x: bx + 0.5 * cell, y: by + 3.5 * cell };
  const p1 = { x: bx + 1.5 * cell, y: by + 1.5 * cell };
  const from = ph < 1 ? p0 : p1;
  const to = ph < 1 ? p1 : p0;
  const nx = from.x + (to.x - from.x) * ease;
  const ny = from.y + (to.y - from.y) * ease;

  // Circuit L-path highlight
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p0.x, p1.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Cyan piece halo & silhouette
  ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.beginPath();
  ctx.arc(nx, ny, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b2239';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(nx, ny, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawPinballPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // Portrait cabinet frame outline
  ctx.fillStyle = 'rgba(7, 12, 24, 0.85)';
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.52)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(54, 24, 132, 152, [58, 58, 12, 12]);
  ctx.fill();
  ctx.stroke();

  // Tri-Core glowing bumpers
  const bumpers = [
    { x: 96, y: 74, col: '#22d3ee', ph: 0 },
    { x: 144, y: 74, col: '#e879f9', ph: 2.1 },
    { x: 120, y: 108, col: '#facc15', ph: 4.2 },
  ];
  for (const bm of bumpers) {
    const hit = Math.max(0, Math.sin(t * 4.5 + bm.ph));
    const r = 11 + hit * 2;
    ctx.fillStyle = hit > 0.7 ? bm.col : '#0b1328';
    ctx.strokeStyle = bm.col;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(bm.x, bm.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Snapping neon flippers
  const fl = Math.sin(t * 5.2) > 0.45 ? -0.45 : 0.36;
  const fr = Math.sin(t * 5.2 + 1.8) > 0.45 ? Math.PI + 0.45 : Math.PI - 0.36;
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#22d3ee';
  ctx.beginPath();
  ctx.moveTo(80, 150);
  ctx.lineTo(80 + Math.cos(fl) * 32, 150 + Math.sin(fl) * 32);
  ctx.stroke();
  ctx.strokeStyle = '#fb923c';
  ctx.beginPath();
  ctx.moveTo(160, 150);
  ctx.lineTo(160 + Math.cos(fr) * 32, 150 + Math.sin(fr) * 32);
  ctx.stroke();

  // Ricocheting glowing pinball
  const bx = 120 + Math.sin(t * 3.8) * 34;
  const by = 96 + Math.cos(t * 5.1) * 42;
  ctx.fillStyle = 'rgba(224, 242, 254, 0.28)';
  ctx.beginPath();
  ctx.arc(bx, by, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawShipBattlePreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // 6x6 space radar grid frame
  const bx = 46;
  const by = 28;
  const size = 148;
  const cell = size / 6;

  ctx.fillStyle = 'rgba(5, 11, 24, 0.88)';
  ctx.fillRect(bx, by, size, size);

  // Subtle rotating radar sweep wedge
  ctx.save();
  ctx.beginPath();
  ctx.rect(bx, by, size, size);
  ctx.clip();
  const cx = bx + size * 0.5;
  const cy = by + size * 0.5;
  const ang = (t * 1.15) % (Math.PI * 2);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, size * 0.72, ang - 0.45, ang);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.48)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(ang) * size * 0.72, cy + Math.sin(ang) * size * 0.72);
  ctx.stroke();

  // Grid lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(bx + i * cell, by);
    ctx.lineTo(bx + i * cell, by + size);
    ctx.moveTo(bx, by + i * cell);
    ctx.lineTo(bx + size, by + i * cell);
    ctx.stroke();
  }

  // Glowing neon starship dreadnought hull across row 4
  const sx = bx + 0.55 * cell;
  const sy = by + 4.5 * cell;
  const sw = 3.9 * cell;
  ctx.fillStyle = 'rgba(14, 116, 144, 0.52)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 7);
  ctx.lineTo(sx + sw * 0.65, sy - 9);
  ctx.lineTo(sx + sw, sy);
  ctx.lineTo(sx + sw * 0.65, sy + 9);
  ctx.lineTo(sx, sy + 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Pulsing targeting reticle + plasma hit ring on upper sector
  const hx = bx + 3.5 * cell;
  const hy = by + 2.5 * cell;
  const pulse = (t * 1.4) % 1;
  ctx.strokeStyle = `rgba(244, 63, 94, ${Math.max(0.1, 1 - pulse)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(hx, hy, 6 + pulse * 18, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(hx - 6, hy - 6); ctx.lineTo(hx + 6, hy + 6);
  ctx.moveTo(hx + 6, hy - 6); ctx.lineTo(hx - 6, hy + 6);
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(hx, hy, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Miss sonar ping dot
  const mx = bx + 1.5 * cell;
  const my = by + 1.5 * cell;
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.6)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.58)';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, size, size);
}

function drawBoilerworksPreview(ctx, t, w = 240, h = 240) {
  // Cyanotype technical drawing background + grid
  ctx.fillStyle = '#061124';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 20) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = 0; y <= h; y += 20) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();

  const sx = w / 240;
  const sy = h / 240;
  ctx.save();
  ctx.scale(sx, sy);

  // Connecting cutaway pipes (boiler -> top steam loop -> condenser -> mixing vat)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(64, 108); ctx.lineTo(64, 48); ctx.lineTo(176, 48); ctx.lineTo(176, 106);
  ctx.stroke();

  // Animated steam/fluid stream inside pipes
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 5;
  ctx.setLineDash([7, 7]);
  ctx.lineDashOffset = -t * 36;
  ctx.beginPath();
  ctx.moveTo(64, 108); ctx.lineTo(64, 48); ctx.lineTo(132, 48);
  ctx.stroke();
  ctx.strokeStyle = '#67e8f9';
  ctx.beginPath();
  ctx.moveTo(132, 48); ctx.lineTo(176, 48); ctx.lineTo(176, 106);
  ctx.stroke();
  ctx.setLineDash([]);

  // Copper Boiler left
  ctx.fillStyle = 'rgba(15, 28, 52, 0.85)';
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(36, 106, 56, 58, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
  ctx.fillRect(40, 132, 48, 28);
  // Rising bubbles inside boiler
  for (let i = 0; i < 4; i++) {
    const by = 156 - ((t * 28 + i * 11) % 36);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(48 + i * 10, by, 2.5, 0, Math.PI * 2); ctx.stroke();
  }

  // Flickering Fire underneath Boiler
  for (let i = 0; i < 4; i++) {
    const fx = 46 + i * 12;
    const fh = 18 + Math.sin(t * 14 + i * 1.9) * 5;
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(fx - 6, 186); ctx.lineTo(fx, 186 - fh); ctx.lineTo(fx + 6, 186);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(fx - 3, 186); ctx.lineTo(fx, 186 - fh * 0.6); ctx.lineTo(fx + 3, 186);
    ctx.closePath(); ctx.fill();
  }

  // Open-top Mixing Vat right with sloshing emerald/gold brew + spinning paddle
  ctx.fillStyle = 'rgba(15, 28, 52, 0.78)';
  ctx.fillRect(146, 114, 60, 62);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.82)';
  ctx.beginPath();
  ctx.moveTo(148, 174);
  for (let x = 0; x <= 56; x += 6) {
    ctx.lineTo(148 + x, 138 + Math.sin(t * 7 + x * 0.2) * 3);
  }
  ctx.lineTo(204, 174); ctx.closePath(); ctx.fill();
  // Spinning mixer paddle
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.6;
  const bw = Math.cos(t * 7) * 16;
  ctx.beginPath();
  ctx.moveTo(176, 114); ctx.lineTo(176, 162);
  ctx.moveTo(176 - bw, 154); ctx.lineTo(176 + bw, 154);
  ctx.stroke();
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(146, 114); ctx.lineTo(146, 176); ctx.lineTo(206, 176); ctx.lineTo(206, 114);
  ctx.stroke();

  // Lopende band (Conveyor Belt) at bottom carrying glowing cubes!
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(24, 196, 192, 16, 8); ctx.fill(); ctx.stroke();
  const cubeX = 36 + ((t * 48) % 168);
  ctx.fillStyle = '#fef9c3';
  ctx.strokeStyle = '#facc15';
  ctx.fillRect(cubeX, 184, 11, 11);
  ctx.strokeRect(cubeX, 184, 11, 11);
  const cubeX2 = 36 + ((t * 48 + 84) % 168);
  ctx.fillStyle = '#e879f9';
  ctx.fillRect(cubeX2, 184, 11, 11);

  ctx.restore();
}

function drawTurbo84Preview(ctx, t) {
  const w = 240, h = 240, hor = 108;
  // 80s sunset sky
  const sg = ctx.createLinearGradient(0, 0, 0, hor);
  sg.addColorStop(0, '#08041c');
  sg.addColorStop(0.55, '#2b0b54');
  sg.addColorStop(1, '#f43f8e');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, hor);

  // Giant striped sunset sun
  const sunG = ctx.createLinearGradient(120, 44, 120, 108);
  sunG.addColorStop(0, '#fef08a');
  sunG.addColorStop(0.55, '#fb923c');
  sunG.addColorStop(1, '#f43f8e');
  ctx.fillStyle = sunG;
  ctx.beginPath(); ctx.arc(120, 82, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2b0b54';
  for (let i = 0; i < 4; i++) ctx.fillRect(84, 84 + i * 7, 72, 2 + i * 0.9);

  // Dark neon horizon mountains
  ctx.fillStyle = '#120629';
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, hor); ctx.lineTo(36, 86); ctx.lineTo(74, hor); ctx.lineTo(118, 92);
  ctx.lineTo(168, 82); ctx.lineTo(206, 94); ctx.lineTo(240, 86); ctx.lineTo(240, hor);
  ctx.closePath(); ctx.fill(); ctx.stroke();

  // Synthwave ground & scrolling perspective grid
  ctx.fillStyle = '#0b061d';
  ctx.fillRect(0, hor, w, h - hor);
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const u = ((i / 7) + (t * 0.9) % (1 / 7));
    const y = hor + u * u * (h - hor);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  // Curving pseudo-3D neon highway
  const curve = Math.sin(t * 1.4) * 28;
  ctx.fillStyle = '#161a32';
  ctx.beginPath();
  ctx.moveTo(112 + curve, hor);
  ctx.lineTo(128 + curve, hor);
  ctx.lineTo(222, h);
  ctx.lineTo(18, h);
  ctx.closePath();
  ctx.fill();

  // Neon cyan & pink road edges
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(112 + curve, hor); ctx.lineTo(18, h);
  ctx.moveTo(128 + curve, hor); ctx.lineTo(222, h);
  ctx.stroke();

  // Dashed center synth lane
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = 2.2;
  ctx.setLineDash([8, 10]);
  ctx.lineDashOffset = -t * 72;
  ctx.beginPath();
  ctx.moveTo(120 + curve, hor); ctx.lineTo(120, h);
  ctx.stroke();
  ctx.setLineDash([]);

  // 1984 Wedge Supercar silhouette at bottom center
  const cx = 120 + Math.sin(t * 2.1) * 14;
  const cy = 196;
  ctx.fillStyle = '#1e1b4b';
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy + 12); ctx.lineTo(cx - 24, cy - 4); ctx.lineTo(cx - 14, cy - 16);
  ctx.lineTo(cx + 14, cy - 16); ctx.lineTo(cx + 24, cy - 4); ctx.lineTo(cx + 28, cy + 12);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(cx - 22, cy, 14, 5);
  ctx.fillRect(cx + 8, cy, 14, 5);
  ctx.fillStyle = '#22d3ee';
  ctx.fillRect(cx - 12, cy + 12, 6, 8 + Math.sin(t * 30) * 3);
  ctx.fillRect(cx + 6, cy + 12, 6, 8 + Math.sin(t * 30) * 3);
}

function drawAlloyOpsPreview(ctx, t, w = 360, h = 225) {
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, w, h);

  // Subtle NOC grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  const cy = h * 0.44;
  const nodes = [
    { x: w * 0.12, y: cy, col: '#f97316', lbl: 'COL' },
    { x: w * 0.34, y: cy, col: '#22c55e', lbl: 'NGX' },
    { x: w * 0.56, y: cy, col: '#a78bfa', lbl: 'GW' },
    { x: w * 0.76, y: cy, col: '#38bdf8', lbl: 'ING' },
  ];
  const lgtm = [
    { x: w * 0.91, y: cy - 36, col: '#f97316', lbl: 'M' },
    { x: w * 0.91, y: cy - 12, col: '#34d399', lbl: 'L' },
    { x: w * 0.91, y: cy + 12, col: '#a78bfa', lbl: 'T' },
    { x: w * 0.91, y: cy + 36, col: '#facc15', lbl: 'G' },
  ];

  // Connecting pipes
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < nodes.length - 1; i++) {
    ctx.beginPath();
    ctx.moveTo(nodes[i].x + 18, cy);
    ctx.lineTo(nodes[i + 1].x - 18, cy);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(nodes[3].x + 18, cy);
    ctx.lineTo(lgtm[i].x - 13, lgtm[i].y);
    ctx.stroke();
  }

  // Animated Metric / Log / Trace packets
  const sigCols = ['#f97316', '#34d399', '#a78bfa'];
  for (let i = 0; i < 9; i++) {
    const u = (t * 0.65 + i * 0.11) % 1;
    const px = nodes[0].x + u * (nodes[3].x - nodes[0].x);
    const py = cy + ((i % 3) - 1) * 7;
    ctx.fillStyle = sigCols[i % 3];
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 3; i++) {
    const u = (t * 0.9 + i * 0.33) % 1;
    const px = nodes[3].x + 16 + u * (lgtm[i].x - 14 - (nodes[3].x + 16));
    const py = cy + u * (lgtm[i].y - cy);
    ctx.fillStyle = lgtm[i].col;
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Main Alloy + NGINX tier boxes
  ctx.font = '800 9px ui-monospace, monospace';
  ctx.textAlign = 'center';
  for (const n of nodes) {
    ctx.fillStyle = '#131a2a';
    ctx.strokeStyle = n.col;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(n.x - 18, n.y - 22, 36, 44, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(n.lbl, n.x, n.y + 3);
  }

  // LGTM mini cards
  for (const b of lgtm) {
    ctx.fillStyle = '#131a2a';
    ctx.strokeStyle = b.col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(b.x - 12, b.y - 9, 24, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = b.col;
    ctx.fillText(b.lbl, b.x, b.y + 3);
  }

  // Bottom Grafana live sparkline strip
  const sy = h * 0.78;
  ctx.fillStyle = 'rgba(15, 20, 32, 0.9)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(14, sy - 16, w - 28, 36, 6);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let k = 0; k <= 36; k++) {
    const px = 20 + (k / 36) * (w - 40);
    const py = sy + 6 - (Math.sin(t * 2.5 + k * 0.35) * 6 + Math.cos(k * 0.2) * 4 + 8);
    if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawZabbixOpsPreview(ctx, t, w, h) {
  ctx.fillStyle = '#0b0e14';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(239, 68, 68, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  const cy = h * 0.44;
  const nodes = [
    { x: w * 0.13, y: cy, col: '#f97316', lbl: 'PRX' },
    { x: w * 0.35, y: cy, col: '#a78bfa', lbl: 'PRE' },
    { x: w * 0.57, y: cy, col: '#ef4444', lbl: 'SYN' },
    { x: w * 0.78, y: cy, col: '#22c55e', lbl: 'DB' },
  ];
  const outs = [
    { x: w * 0.92, y: cy - 30, col: '#38bdf8', lbl: 'CH' },
    { x: w * 0.92, y: cy,      col: '#f97316', lbl: 'VC' },
    { x: w * 0.92, y: cy + 30, col: '#facc15', lbl: 'Q' },
  ];

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < nodes.length - 1; i++) {
    ctx.beginPath();
    ctx.moveTo(nodes[i].x + 18, cy);
    ctx.lineTo(nodes[i + 1].x - 18, cy);
    ctx.stroke();
  }
  for (const o of outs) {
    ctx.beginPath();
    ctx.moveTo(nodes[3].x + 18, cy);
    ctx.lineTo(o.x - 13, o.y);
    ctx.stroke();
  }

  const sigCols = ['#38bdf8', '#f97316', '#ec4899'];
  for (let i = 0; i < 9; i++) {
    const u = (t * 0.65 + i * 0.11) % 1;
    const px = nodes[0].x + u * (nodes[3].x - nodes[0].x);
    const py = cy + ((i % 3) - 1) * 7;
    ctx.fillStyle = sigCols[i % 3];
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = '800 9px ui-monospace, monospace';
  ctx.textAlign = 'center';
  for (const n of nodes) {
    ctx.fillStyle = '#131a2a';
    ctx.strokeStyle = n.col;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(n.x - 18, n.y - 22, 36, 44, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(n.lbl, n.x, n.y + 3);
  }

  for (const b of outs) {
    ctx.fillStyle = '#131a2a';
    ctx.strokeStyle = b.col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(b.x - 12, b.y - 10, 24, 20, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = b.col;
    ctx.fillText(b.lbl, b.x, b.y + 3);
  }

  const sy = h * 0.78;
  ctx.fillStyle = 'rgba(15, 20, 32, 0.9)';
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(14, sy - 16, w - 28, 36, 6);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let k = 0; k <= 36; k++) {
    const px = 20 + (k / 36) * (w - 40);
    const py = sy + 6 - (Math.sin(t * 2.2 + k * 0.3) * 5 + Math.cos(k * 0.25) * 4 + 9);
    if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function tick(now) {
  const t = now * 0.001;
  drawBg(t);
  for (const p of previews) {
    if (p.type === 'orbital') drawOrbitalPreview(p.ctx, t, p.w, p.h);
    else if (p.type === 'overdrive') drawOverdrivePreview(p.ctx, t, p.w, p.h);
    else if (p.type === 'boilerworks' || p.type === 'boilerworks-desk') drawBoilerworksPreview(p.ctx, t, p.w, p.h);
    else if (p.type === 'alloyops') drawAlloyOpsPreview(p.ctx, t, p.w, p.h);
    else if (p.type === 'zabbixops') drawZabbixOpsPreview(p.ctx, t, p.w, p.h);
    else if (p.type === 'turbo84') drawTurbo84Preview(p.ctx, t);
    else if (p.type === 'breaker') drawBreakerPreview(p.ctx, t);
    else if (p.type === 'bastion') drawBastionPreview(p.ctx, t);
    else if (p.type === 'snake') drawSnakePreview(p.ctx, t);
    else if (p.type === 'catbox') drawCatBoxPreview(p.ctx, t);
    else if (p.type === 'darkmatter') drawDarkMatterPreview(p.ctx, t);
    else if (p.type === 'sling') drawSlingPreview(p.ctx, t);
    else if (p.type === 'saucer') drawSaucerPreview(p.ctx, t);
    else if (p.type === 'tilt') drawTiltPreview(p.ctx, t);
    else if (p.type === 'chess') drawChessPreview(p.ctx, t);
    else if (p.type === 'pinball') drawPinballPreview(p.ctx, t);
    else if (p.type === 'shipbattle') drawShipBattlePreview(p.ctx, t);
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
