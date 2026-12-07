// Traceflow Arcade — 4x4 Pad Launcher with live animated mini-canvas game previews.

import { GAMES, TOTAL_SLOTS } from './games.js';
import { trackEvent } from './telemetry.js';

trackEvent('arcade', 'visit');

const gridEl = document.getElementById('arcade-grid');
const summaryEl = document.getElementById('slot-summary');
const bgCanvas = document.getElementById('bg-stars');
const bgCtx = bgCanvas.getContext('2d');

summaryEl.textContent = `${GAMES.length} / ${TOTAL_SLOTS} SLOTS LIVE · TAP A PAD TO PLAY`;

const bySlot = new Map(GAMES.map((g) => [g.slot, g]));
const previews = [];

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
    meta.innerHTML = `<div class="slot-title">${game.title}</div><div class="slot-tag">${game.tag}</div>`;

    a.append(num, canvas, meta);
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

// Subtle twinkling starfield backdrop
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

function drawOrbitalPreview(ctx, t) {
  const w = 240;
  const cx = 120;
  const cy = 104;
  ctx.clearRect(0, 0, w, w);

  // Gravity glow rings
  for (let i = 0; i < 3; i++) {
    const cyc = ((t * -0.45 + i / 3) % 1 + 1) % 1;
    ctx.strokeStyle = `rgba(56, 189, 248, ${Math.sin(cyc * Math.PI) * 0.32})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 18 + cyc * 62, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Central gravity sun
  ctx.fillStyle = '#090f1d';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Vibrating synth bar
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

  // Twin orbiting comets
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

  // Outer rim
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Concentric rotating neon brick rings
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

  // Glowing center core
  ctx.fillStyle = '#c084fc';
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();

  // Orbiting plasma paddle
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

  // Bouncing ball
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
  // Glowing winding lane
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

  // Turret firing pulse bolt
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

  // Enemy moving along lane + laser zap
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

  // Core nexus
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(175, 160, 12, 0, Math.PI * 2);
  ctx.fill();
}

function drawSnakePreview(ctx, t) {
  ctx.clearRect(0, 0, 240, 240);
  // Subtle board frame
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.strokeRect(36, 30, 168, 138);
  ctx.setLineDash([]);

  // Smooth figure-8 glowing neon snake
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

  // Pulsing energy orb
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
  // Neon cardboard box in center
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
  // Open flaps
  ctx.beginPath();
  ctx.moveTo(84, 72); ctx.lineTo(74, 54); ctx.lineTo(166, 54); ctx.lineTo(156, 72);
  ctx.stroke();
  ctx.restore();

  // Mischievous neon cat sneaking & bouncing off the box!
  const cycle = Math.abs(Math.sin(t * 2.4));
  const cx = 56 + cycle * 42;
  const cy = 126 - Math.sin(t * 4.8) * 10;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#0b1224';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  // Ears
  ctx.beginPath();
  ctx.moveTo(-12, -10); ctx.lineTo(-18, -24); ctx.lineTo(-3, -15);
  ctx.moveTo(12, -10); ctx.lineTo(18, -24); ctx.lineTo(3, -15);
  ctx.fill(); ctx.stroke();
  // Head
  ctx.beginPath();
  ctx.arc(0, 0, 16, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  // Eyes
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(-5, -2, 3, 0, Math.PI * 2);
  ctx.arc(5, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  // Pink nose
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

  // Mini warped spacetime mesh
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

  // Accretion glow & swirling stars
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

  // Event horizon core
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
  }
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
