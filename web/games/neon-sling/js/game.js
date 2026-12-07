// Neon Sling — One-Thumb Orbital Grapple-Swing Space Runner.

import { SlingAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const WORLD_H = 720;
const FLOOR_Y = WORLD_H - 34;
const CEIL_Y = 26;
const GRAVITY = 680;
const FIXED_DT = 1 / 120;
const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-sling';

class NeonSlingGame {
  constructor() {
    this.canvas = document.getElementById('sling-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new SlingAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 560;
    this.viewH = WORLD_H;
    this.scale = 1;

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.score = 0;
    this.distM = 0;
    this.gatesPassed = 0;
    this.combo = 1;
    this.scoreSubmitted = false;
    this.runStartMs = 0;

    this.player = { x: 140, y: 340, vx: 300, vy: -80, r: 13, trail: [], supersonic: 0 };
    this.holding = false;
    this.anchor = null; // { node, len }
    this.camX = 0;
    this.shake = 0;

    this.nodes = [];
    this.gates = [];
    this.barriers = [];
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.nextGenX = 0;

    this.time = 0;
    this.acc = 0;
    this.stars = this._genStars(80);

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._initWorld();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudDist: document.getElementById('hud-dist'),
      hudCombo: document.getElementById('hud-combo'),
      btnMute: document.getElementById('btn-mute'),
      holdHint: document.getElementById('hold-hint'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statDist: document.getElementById('stat-dist'),
      statGates: document.getElementById('stat-gates'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _genStars(n) {
    const out = [];
    let s = 4242;
    const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < n; i++) out.push({ x: r(), y: r(), rad: 0.7 + r() * 1.6, depth: 0.15 + r() * 0.45, a: 0.2 + r() * 0.55 });
    return out;
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.scale = this.viewH / WORLD_H;
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      this._startRun();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    const press = (e) => {
      if (e.target.closest('.overlay') || e.target.closest('.hud-bar')) return;
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.holding = true;
      this._attachBestAnchor();
      this.dom.holdHint.classList.add('hidden');
    };
    const release = () => {
      if (!this.holding) return;
      this.holding = false;
      this._releaseAnchor();
    };

    this.canvas.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === ' ' && !e.repeat) {
        e.preventDefault();
        this.audio.unlock();
        if (this.state === 'playing') {
          this.holding = true;
          this._attachBestAnchor();
          this.dom.holdHint.classList.add('hidden');
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ') release();
    });
  }

  _initWorld() {
    this.nodes = [];
    this.gates = [];
    this.barriers = [];
    this.nextGenX = 240;
    this._generateAhead(1800);
  }

  _startRun() {
    this.state = 'playing';
    this.score = 0;
    this.distM = 0;
    this.gatesPassed = 0;
    this.combo = 1;
    this.scoreSubmitted = false;
    this.runStartMs = performance.now();
    this.holding = false;
    this.anchor = null;
    this.shake = 0;
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.player = { x: 140, y: 330, vx: 315, vy: -95, r: 13, trail: [], supersonic: 0 };
    this.camX = 0;
    this._initWorld();
    this._updateHud();
    this.dom.overlay.classList.add('hidden');
    this.dom.holdHint.classList.remove('hidden');
    trackEvent('neon-sling', 'start');
  }

  _generateAhead(targetX) {
    while (this.nextGenX < targetX) {
      const idx = this.nodes.length;
      const spacing = 225 + Math.random() * 55;
      const ny = 125 + Math.sin(idx * 1.15) * 48 + Math.random() * 55;
      this.nodes.push({ x: this.nextGenX, y: ny, r: 12, pulse: 0 });

      // Golden Boost Gate tucked cleanly along natural swing exit arcs
      if (idx > 0 && idx % 2 === 1) {
        this.gates.push({
          x: this.nextGenX + spacing * 0.48,
          y: 255 + Math.random() * 210,
          h: 118,
          passed: false,
        });
      }

      // Laser barrier further in the run (never blocking the anchor star!)
      if (idx >= 3 && idx % 3 === 0) {
        const fromBottom = idx % 6 === 0;
        const bh = 125 + Math.min(75, idx * 2.5);
        this.barriers.push({
          x: this.nextGenX + spacing * 0.52,
          y: fromBottom ? FLOOR_Y - bh : CEIL_Y,
          w: 16,
          h: bh,
        });
      }

      this.nextGenX += spacing;
    }
  }

  _attachBestAnchor() {
    let best = null;
    let bestScore = Infinity;
    for (const n of this.nodes) {
      const dx = n.x - this.player.x;
      const dy = n.y - this.player.y;
      if (dx < -35 || dx > 380) continue;
      const d = Math.hypot(dx, dy);
      if (d > 420) continue;
      const rank = Math.abs(dx - 135) + d * 0.35;
      if (rank < bestScore) {
        bestScore = rank;
        best = { node: n, len: Math.max(70, Math.min(275, d)) };
      }
    }
    if (best) {
      this.anchor = best;
      best.node.pulse = 1;
      this.audio.playGrapple();
      this._emitRipple(best.node.x, best.node.y, '#22d3ee', 52);
    }
  }

  _releaseAnchor() {
    if (!this.anchor) return;
    this.anchor = null;
    // Upswing momentum reward!
    if (this.player.vx > 325 && this.player.vy < -55) {
      this.player.vx = Math.min(680, this.player.vx * 1.14);
      this.player.vy -= 48;
      this.player.supersonic = 0.75;
      this.score += 75 * this.combo;
      this.audio.playSling(true);
      this._emitBurst(this.player.x, this.player.y, '#f472b6', 14, 180);
      this._addPopup(this.player.x, this.player.y - 24, 'SUPERSONIC!', '#f472b6');
    } else {
      this.audio.playSling(false);
    }
    this._updateHud();
  }

  _fixedStep(dt) {
    this.time += dt;
    const p = this.player;
    if (p.supersonic > 0) p.supersonic = Math.max(0, p.supersonic - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);

    // Auto-grab if user is holding and passes within range of a new anchor
    if (this.holding && !this.anchor) {
      this._attachBestAnchor();
    }

    p.vy += GRAVITY * dt;

    if (this.anchor) {
      const n = this.anchor.node;
      const dx = p.x - n.x;
      const dy = p.y - n.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;

      // Radial pendulum constraint + smooth forward swing pump
      if (d > this.anchor.len) {
        p.x = n.x + nx * this.anchor.len;
        p.y = n.y + ny * this.anchor.len;
        const vr = p.vx * nx + p.vy * ny;
        if (vr > 0) {
          p.vx -= vr * nx;
          p.vy -= vr * ny;
        }
      }
      // Subtle tangential boost along forward swing direction so momentum stays thrilling!
      const tx = -ny;
      const ty = nx;
      if (tx > 0) {
        p.vx += tx * 220 * dt;
        p.vy += ty * 220 * dt;
      }
      // Slightly reel in if very low near floor
      if (p.y > FLOOR_Y - 120 && this.anchor.len > 110) {
        this.anchor.len -= 65 * dt;
      }
    }

    // Clamp min forward speed so player never stalls awkwardly
    if (p.vx < 165) p.vx += 240 * dt;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 760) {
      p.vx = (p.vx / sp) * 760;
      p.vy = (p.vy / sp) * 760;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Ceiling soft bounce; plasma floor = crash!
    if (p.y < CEIL_Y + p.r) {
      p.y = CEIL_Y + p.r;
      if (p.vy < 0) p.vy = -p.vy * 0.55;
    }
    if (p.y > FLOOR_Y - p.r) {
      this._crash();
      return;
    }

    // Camera look-ahead
    const visibleWorldW = this.viewW / this.scale;
    const targetCamX = p.x - visibleWorldW * 0.28;
    this.camX += (targetCamX - this.camX) * Math.min(1, dt * 10);

    // Distance & procedural generation
    const newDist = Math.max(this.distM, Math.floor((p.x - 140) / 20));
    if (newDist > this.distM) {
      this.score += (newDist - this.distM) * 3;
      this.distM = newDist;
      this._updateHud();
    }
    this._generateAhead(this.camX + visibleWorldW + 900);

    // Boost Gates check
    for (const g of this.gates) {
      if (g.passed) continue;
      if (Math.abs(p.x - g.x) < 22 && Math.abs(p.y - g.y) < g.h / 2 + p.r) {
        g.passed = true;
        this.gatesPassed++;
        this.combo = Math.min(8, this.combo + 1);
        const pts = 150 * this.combo;
        this.score += pts;
        p.vx = Math.min(720, p.vx + 75);
        p.supersonic = 0.6;
        this.audio.playGate(this.combo);
        this._emitBurst(g.x, g.y, '#facc15', 18, 200);
        this._emitRipple(g.x, g.y, '#facc15', 74);
        this._addPopup(g.x, g.y - 36, `+${pts} ×${this.combo}`, '#facc15');
        this._updateHud();
      } else if (g.x < p.x - 60 && !g.passed) {
        g.passed = true;
        this.combo = 1;
        this._updateHud();
      }
    }

    // Laser Barriers collision
    for (const b of this.barriers) {
      if (
        p.x + p.r > b.x &&
        p.x - p.r < b.x + b.w &&
        p.y + p.r > b.y &&
        p.y - p.r < b.y + b.h
      ) {
        this._crash();
        return;
      }
    }

    // Prune far behind entities
    const cutoff = this.camX - 300;
    if (this.nodes.length > 24 && this.nodes[0].x < cutoff) this.nodes.shift();
    if (this.gates.length > 16 && this.gates[0].x < cutoff) this.gates.shift();
    if (this.barriers.length > 16 && this.barriers[0].x < cutoff) this.barriers.shift();

    // Comet trail
    const last = p.trail[p.trail.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 6) {
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 22) p.trail.shift();
    }
    for (const n of this.nodes) {
      if (n.pulse > 0) n.pulse = Math.max(0, n.pulse - dt * 3);
    }
  }

  _crash() {
    this.state = 'gameover';
    this.holding = false;
    this.anchor = null;
    this.shake = 14;
    this.audio.playCrash();
    this._emitBurst(this.player.x, this.player.y, '#fb7185', 26, 240);
    trackEvent('neon-sling', 'gameover', {
      score: this.score,
      sector: this.gatesPassed,
      durationMs: performance.now() - this.runStartMs,
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = 'TETHER LOST';
    this.dom.ovTitle.textContent = 'WIPEOUT!';
    this.dom.ovDesc.textContent = `You slung ${this.distM}m through ${this.gatesPassed} boost gates.`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statDist.textContent = `${this.distM}m`;
    this.dom.statGates.textContent = String(this.gatesPassed);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Sling Again';
    this.dom.overlay.classList.remove('hidden');
  }

  _updateHud() {
    this.dom.hudScore.textContent = String(this.score);
    this.dom.hudDist.textContent = `${this.distM}m`;
    if (this.combo >= 2) {
      this.dom.hudCombo.textContent = `×${this.combo} FLOW`;
      this.dom.hudCombo.classList.remove('hidden');
    } else {
      this.dom.hudCombo.classList.add('hidden');
    }
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/neon-sling', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No runs logged yet — set the record!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: this.gatesPassed };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/neon-sling', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
      });
      if (r.ok) {
        const list = (await r.json()).scores || [];
        this.dom.lbList.innerHTML = list.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('');
        return;
      }
    } catch { /* ignore */ }
    this._refreshLeaderboard();
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2, size: 2.2 + Math.random() * 2.4, color });
    }
    if (this.particles.length > 260) this.particles.splice(0, this.particles.length - 260);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 8, maxR, life: 1, color });
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    // Parallax starfield
    for (const s of this.stars) {
      const sx = ((s.x * this.viewW - this.camX * s.depth * this.scale) % this.viewW + this.viewW) % this.viewW;
      ctx.fillStyle = `rgba(207, 250, 254, ${s.a})`;
      ctx.beginPath();
      ctx.arc(sx, s.y * this.viewH, s.rad, 0, Math.PI * 2);
      ctx.fill();
    }

    const shX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.scale(this.scale, this.scale);
    ctx.translate(-this.camX + shX, shY);

    const viewWorldW = this.viewW / this.scale;

    // Plasma canyon floor hazard
    const flGrad = ctx.createLinearGradient(0, FLOOR_Y - 12, 0, WORLD_H);
    flGrad.addColorStop(0, 'rgba(251, 113, 133, 0.55)');
    flGrad.addColorStop(1, 'rgba(190, 24, 93, 0.92)');
    ctx.fillStyle = flGrad;
    ctx.fillRect(this.camX - 40, FLOOR_Y, viewWorldW + 80, WORLD_H - FLOOR_Y + 20);
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(this.camX - 40, FLOOR_Y);
    ctx.lineTo(this.camX + viewWorldW + 40, FLOOR_Y);
    ctx.stroke();

    // Boost Gates
    for (const g of this.gates) {
      if (g.x < this.camX - 60 || g.x > this.camX + viewWorldW + 60) continue;
      ctx.save();
      const col = g.passed ? 'rgba(52, 211, 153, 0.35)' : '#facc15';
      ctx.shadowColor = col;
      ctx.shadowBlur = g.passed ? 4 : 16;
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - g.h / 2);
      ctx.lineTo(g.x, g.y + g.h / 2);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(g.x, g.y - g.h / 2, 6, 0, Math.PI * 2);
      ctx.arc(g.x, g.y + g.h / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Laser Barriers
    for (const b of this.barriers) {
      if (b.x < this.camX - 60 || b.x > this.camX + viewWorldW + 60) continue;
      ctx.save();
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 14;
      ctx.fillStyle = 'rgba(251, 113, 133, 0.32)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Anchor Stars
    for (const n of this.nodes) {
      if (n.x < this.camX - 60 || n.x > this.camX + viewWorldW + 60) continue;
      const active = this.anchor && this.anchor.node === n;
      ctx.save();
      ctx.shadowColor = active ? '#f472b6' : '#22d3ee';
      ctx.shadowBlur = active ? 22 : 12;
      ctx.fillStyle = '#090f1d';
      ctx.strokeStyle = active ? '#f472b6' : '#22d3ee';
      ctx.lineWidth = active ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + n.pulse * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(n.x, n.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Active Grapple Tether Line
    if (this.anchor) {
      ctx.save();
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(this.player.x, this.player.y);
      ctx.lineTo(this.anchor.node.x, this.anchor.node.y);
      ctx.stroke();
      ctx.restore();
    }

    // Ripples
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.65);
      ctx.lineWidth = 2.2 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Player Comet Trail + Orb
    const p = this.player;
    const pCol = p.supersonic > 0 ? '#f472b6' : '#22d3ee';
    if (p.trail.length > 1) {
      for (let i = 1; i < p.trail.length; i++) {
        const f = i / p.trail.length;
        ctx.strokeStyle = pCol;
        ctx.globalAlpha = f * f * 0.65;
        ctx.lineWidth = Math.max(2, p.r * 1.55 * f);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
        ctx.lineTo(p.trail[i].x, p.trail[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.shadowColor = pCol;
    ctx.shadowBlur = 18;
    ctx.fillStyle = pCol;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Particles & popups
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    if (this.state === 'playing') {
      this.acc += dt;
      let n = 0;
      while (this.acc >= FIXED_DT && n < 8) {
        this._fixedStep(FIXED_DT);
        this.acc -= FIXED_DT;
        n++;
      }
    } else {
      this.time += dt;
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.4;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 9);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.95;
      pt.vy *= 0.95;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 28 * dt;
      pop.life -= dt * 1.5;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__neonSling = new NeonSlingGame();
});
