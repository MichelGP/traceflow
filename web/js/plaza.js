// Traceflow Arcade — 4x4 Pad Launcher, Persistent Global Scoreboard & live mini-canvas previews.

import { GAMES, TOTAL_SLOTS } from './games.js';
import { getPlayerName, setPlayerName, randomPlayerName } from './player.js';
import { trackEvent } from './telemetry.js';

trackEvent('arcade', 'visit');

const gridEl = document.getElementById('arcade-grid');
const summaryEl = document.getElementById('slot-summary');
const bgCanvas = document.getElementById('bg-stars');
const bgCtx = bgCanvas.getContext('2d');

const playerInput = document.getElementById('player-name-input');
const diceBtn = document.getElementById('btn-player-dice');
const openScoresBtn = document.getElementById('btn-open-scores');

const modalEl = document.getElementById('scoreboard-modal');
const closeScoresBtn = document.getElementById('btn-close-scores');
const refreshScoresBtn = document.getElementById('btn-refresh-scores');
const sbTabsEl = document.getElementById('sb-tabs');
const sbBodyEl = document.getElementById('sb-body');
const sbStatusEl = document.getElementById('sb-status');
const sbPlayerBadgeEl = document.getElementById('sb-player-badge');

summaryEl.textContent = `${GAMES.length} / ${TOTAL_SLOTS} SLOTS LIVE · TAP A PAD TO PLAY`;

// --- Shared persistent player tag (type custom or 1-tap 🎲) ---
function syncPlayerUI() {
  const name = getPlayerName();
  if (playerInput && document.activeElement !== playerInput) {
    playerInput.value = name;
  }
  if (sbPlayerBadgeEl) {
    sbPlayerBadgeEl.textContent = `TAG: ${name}`;
  }
}
syncPlayerUI();

playerInput?.addEventListener('input', () => {
  const v = playerInput.value.trim();
  if (v) {
    setPlayerName(v);
    if (sbPlayerBadgeEl) sbPlayerBadgeEl.textContent = `TAG: ${v.slice(0, 14)}`;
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

// --- Build 4x4 Grid ---
const bySlot = new Map(GAMES.map((g) => [g.slot, g]));
const scoredGames = GAMES.filter((g) => g.scored);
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

    if (game.scored) {
      const badge = document.createElement('span');
      badge.className = 'slot-best hidden';
      a.append(badge);
      tileBestBadges.set(game.id, badge);
    }

    gridEl.appendChild(a);
    previews.push({ type: game.preview, ctx: canvas.getContext('2d') });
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
  for (const game of scoredGames) {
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
  for (const g of scoredGames) {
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
    const res = await fetch('/api/scores', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    scoreBoards = (data && typeof data.boards === 'object' && data.boards) ? data.boards : {};
    if (sbStatusEl) sbStatusEl.textContent = 'LIVE · PERSISTENT SERVER';
  } catch {
    scoreBoards = loadLocalFallbackBoards();
    if (sbStatusEl) sbStatusEl.textContent = 'OFFLINE · LOCAL CACHE';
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

  for (const g of scoredGames) {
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
    for (const g of scoredGames) {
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

  const game = scoredGames.find((g) => g.id === activeTab);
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
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modalEl.classList.contains('hidden')) {
    closeScoreboardModal();
  }
});

// Initial background sync to decorate game tiles with #1 badges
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
function drawOrbitalPreview(ctx, t) {
  const w = 240;
  const cx = 120;
  const cy = 104;
  ctx.clearRect(0, 0, w, w);

  for (let i = 0; i < 3; i++) {
    const cyc = ((t * -0.45 + i / 3) % 1 + 1) % 1;
    ctx.strokeStyle = `rgba(56, 189, 248, ${Math.sin(cyc * Math.PI) * 0.32})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 18 + cyc * 62, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const vib = Math.sin(t * 14) * 4 * Math.max(0, Math.sin(t * 2.2));
  ctx.save();
  ctx.shadowColor = '#c084fc';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#c084fc';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(52, 152);
  ctx.quadraticCurveTo(120, 162 + vib, 188, 146);
  ctx.stroke();
  ctx.restore();

  for (let k = 0; k < 2; k++) {
    const a = t * (1.8 + k * 0.5) + k * Math.PI;
    const rx = 56 - k * 14;
    const ry = 38 + k * 10;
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

function drawBreakerPreview(ctx, t) {
  const w = 240;
  const cx = 120;
  const cy = 104;
  ctx.clearRect(0, 0, w, w);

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
    ctx.lineCap = 'butt';
    for (let i = 0; i < rd.n; i++) {
      if (rd.n === 10 && i % 4 === 0) continue;
      const a1 = i * step + t * rd.speed + 0.08;
      const a2 = (i + 1) * step + t * rd.speed - 0.08;
      ctx.beginPath();
      ctx.arc(cx, cy, rd.r, a1, a2);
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
  const bx = cx + Math.cos(bAng) * bRad;
  const by = cy + Math.sin(bAng) * bRad;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#f472b6';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(bx, by, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawBastionPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(42, 46);
  ctx.lineTo(188, 46);
  ctx.lineTo(188, 106);
  ctx.lineTo(54, 106);
  ctx.lineTo(54, 160);
  ctx.lineTo(175, 160);
  ctx.stroke();

  ctx.save();
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(120, 76, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const p = (t * 0.45) % 1;
  const ex = p < 0.5 ? 42 + (p * 2) * 146 : 188 - ((p - 0.5) * 2) * 134;
  const ey = p < 0.5 ? 46 : 106;

  if (Math.sin(t * 9) > 0.35) {
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(120, 76);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.arc(ex, ey, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(175, 160, 12, 0, Math.PI * 2);
  ctx.fill();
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

  const ox = 166;
  const oy = 62;
  ctx.save();
  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(ox, oy, 7 + Math.sin(t * 6) * 1.5, 0, Math.PI * 2);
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
  ctx.fill();
  ctx.stroke();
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
  ctx.beginPath();
  ctx.arc(-5, -2, 3, 0, Math.PI * 2);
  ctx.arc(5, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.arc(0, 3, 2.2, 0, Math.PI * 2);
  ctx.fill();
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
    ctx.beginPath();
    ctx.moveTo(32, p);
    ctx.quadraticCurveTo(cx, p + (cy - p) * 0.35, 208, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, 24);
    ctx.quadraticCurveTo(p + (cx - p) * 0.35, cy, p, 178);
    ctx.stroke();
  }

  for (let k = 0; k < 4; k++) {
    const a = t * (2.2 + k * 0.3) + k * 1.57;
    const rad = 34 + (k % 2) * 18;
    const sx = cx + Math.cos(a) * rad;
    const sy = cy + Math.sin(a) * rad * 0.78;
    ctx.fillStyle = k === 0 ? '#facc15' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#020206';
  ctx.strokeStyle = '#c4b5fd';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFracturePreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // Rippling fluid basin at bottom
  ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
  ctx.beginPath();
  ctx.moveTo(26, 174);
  for (let x = 26; x <= 214; x += 12) {
    const y = 148 + Math.sin(x * 0.08 + t * 4.2) * 4;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(214, 174);
  ctx.closePath();
  ctx.fill();

  // Rhythmic blast / collapse cycle
  const cyc = (t * 0.55) % 1;
  const blast = cyc > 0.55 ? Math.min(1, (cyc - 0.55) / 0.35) : 0;
  const ease = blast * blast;

  // Destructible tower blocks (wood beams + stone blocks + red explosive)
  const blocks = [
    { x: 74, y: 122, w: 32, h: 24, col: '#94a3b8', dx: -16, dy: 4, rot: -0.35 },
    { x: 134, y: 122, w: 32, h: 24, col: '#94a3b8', dx: 18, dy: 6, rot: 0.4 },
    { x: 68, y: 98, w: 104, h: 16, col: '#fb923c', dx: 4, dy: 18, rot: 0.16 },
    { x: 84, y: 66, w: 28, h: 28, col: '#fb923c', dx: -26, dy: -10, rot: -0.75 },
    { x: 128, y: 66, w: 28, h: 28, col: '#e2e8f0', dx: 24, dy: -14, rot: 0.65 },
  ];

  for (const b of blocks) {
    ctx.save();
    const bx = b.x + b.w * 0.5 + b.dx * ease;
    const by = b.y + b.h * 0.5 + b.dy * ease;
    ctx.translate(bx, by);
    ctx.rotate(b.rot * ease);
    ctx.fillStyle = `${b.col}33`;
    ctx.strokeStyle = b.col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(-b.w * 0.5, -b.h * 0.5, b.w, b.h, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Explosive charge & radial blast ring + fire particles
  if (blast === 0) {
    const pulse = 0.7 + 0.3 * Math.sin(t * 14);
    ctx.save();
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 14;
    ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
    ctx.beginPath();
    ctx.arc(120, 82, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    const ringR = 14 + blast * 62;
    ctx.strokeStyle = `rgba(251, 146, 60, ${1 - blast})`;
    ctx.lineWidth = 4 * (1 - blast) + 1;
    ctx.beginPath();
    ctx.arc(120, 92, ringR, 0, Math.PI * 2);
    ctx.stroke();

    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2 + 0.3;
      const dist = 10 + blast * 50;
      ctx.fillStyle = k % 2 === 0 ? `rgba(250, 204, 21, ${1 - blast})` : `rgba(249, 115, 22, ${1 - blast})`;
      ctx.beginPath();
      ctx.arc(120 + Math.cos(ang) * dist, 92 + Math.sin(ang) * dist, 3.8 * (1 - blast * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawSlingPreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);

  // Anchor star
  const ax = 106;
  const ay = 64;
  ctx.save();
  ctx.shadowColor = '#22d3ee';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(ax, ay, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(ax, ay, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Golden Boost Gate on right
  ctx.save();
  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(186, 56);
  ctx.lineTo(186, 134);
  ctx.stroke();
  ctx.restore();

  // Pendulum swing -> supersonic release loop
  const ph = (t * 0.9) % 1;
  let px;
  let py;
  if (ph < 0.65) {
    const u = ph / 0.65;
    const ang = 2.35 - u * 1.9;
    px = ax + Math.cos(ang) * 68;
    py = ay + Math.sin(ang) * 68;

    // Grapple energy tether
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(px, py);
    ctx.stroke();
  } else {
    const u = (ph - 0.65) / 0.35;
    const sx = ax + Math.cos(0.45) * 68;
    const sy = ay + Math.sin(0.45) * 68;
    px = sx + u * 66;
    py = sy - u * 26 + u * u * 14;
  }

  // Comet trail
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
    ctx.beginPath();
    ctx.arc(tx, ty, j === 0 ? 7 : 4.2 * ((8 - j) / 8), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function tick(now) {
  const t = now * 0.001;
  drawBg(t);
  for (const p of previews) {
    if (p.type === 'orbital') drawOrbitalPreview(p.ctx, t);
    else if (p.type === 'breaker') drawBreakerPreview(p.ctx, t);
    else if (p.type === 'bastion') drawBastionPreview(p.ctx, t);
    else if (p.type === 'snake') drawSnakePreview(p.ctx, t);
    else if (p.type === 'catbox') drawCatBoxPreview(p.ctx, t);
    else if (p.type === 'darkmatter') drawDarkMatterPreview(p.ctx, t);
    else if (p.type === 'fracture') drawFracturePreview(p.ctx, t);
    else if (p.type === 'sling') drawSlingPreview(p.ctx, t);
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
