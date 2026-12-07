// Dark Matter — Phone-First Blackmatter Singularity Physics Game & Zen Galaxy Sandbox.
// Features a real-time warped spacetime lattice, orbital fusion supernovas,
// matter-antimatter annihilation slingshots, and dark energy shockwaves.

import { DarkMatterAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const WORLD_W = 560;
const WORLD_H = 740;
const FIXED_DT = 1 / 60;
const GRID_COLS = 15;
const GRID_ROWS = 20;
const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:dark-matter';

const PHASES = [
  { name: 'I · MICRO', mass: 0, horizon: 22, pull: 1.0 },
  { name: 'II · HORIZON', mass: 18, horizon: 27, pull: 1.18 },
  { name: 'III · QUASAR', mass: 45, horizon: 32, pull: 1.35 },
  { name: 'IV · SUPERMASS', mass: 85, horizon: 37, pull: 1.52 },
  { name: 'V · TITAN', mass: 140, horizon: 42, pull: 1.72 },
];

const STAR_COLORS = ['#38bdf8', '#34d399', '#c084fc', '#7dd3fc'];

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

class DarkMatterGame {
  constructor() {
    this.canvas = document.getElementById('dm-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new DarkMatterAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.mode = 'arcade'; // 'arcade' | 'zen'
    this.zenTool = 'attract'; // 'attract' | 'vortex' | 'repulse'

    this.score = 0;
    this.mass = 0;
    this.shields = 3;
    this.absorbedCount = 0;
    this.scoreSubmitted = false;
    this.elapsed = 0;

    // Singularity core
    this.core = { x: WORLD_W / 2, y: WORLD_H / 2, tx: WORLD_W / 2, ty: WORLD_H / 2, pulling: false, radius: 22 };
    this.shockCd = 0;
    this.shake = 0;

    this.orbs = [];
    this.particles = [];
    this.waves = []; // expanding spacetime ripples { x, y, r, maxR, life, color }
    this.popups = [];
    this.spawnTimer = 0;
    this.time = 0;
    this.acc = 0;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._renderShields();
    this._seedZenOrbs(45);
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudPhase: document.getElementById('hud-phase'),
      hudShields: document.getElementById('hud-shields'),
      btnMute: document.getElementById('btn-mute'),
      barArcade: document.getElementById('bar-arcade'),
      barZen: document.getElementById('bar-zen'),
      btnShockwave: document.getElementById('btn-shockwave'),
      cdShock: document.getElementById('cd-shock'),
      zenBtns: Array.from(document.querySelectorAll('.zen-btn[data-zen]')),
      btnZenSpawn: document.getElementById('btn-zen-spawn'),
      btnZenMenu: document.getElementById('btn-zen-menu'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      modePicker: document.getElementById('mode-picker'),
      pickArcade: document.getElementById('pick-arcade'),
      pickZen: document.getElementById('pick-zen'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statMass: document.getElementById('stat-mass'),
      statPhase: document.getElementById('stat-phase'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 6;
    this.scale = Math.min((this.viewW - pad * 2) / WORLD_W, (this.viewH - pad * 2) / WORLD_H);
    this.offsetX = (this.viewW - WORLD_W * this.scale) / 2;
    this.offsetY = (this.viewH - WORLD_H * this.scale) / 2;
  }

  _clientToWorld(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clamp((cx - rect.left - this.offsetX) / this.scale, 28, WORLD_W - 28),
      y: clamp((cy - rect.top - this.offsetY) / this.scale, 28, WORLD_H - 28),
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.dom.pickArcade.addEventListener('click', () => {
      this.mode = 'arcade';
      this.dom.pickArcade.classList.add('active');
      this.dom.pickZen.classList.remove('active');
    });
    this.dom.pickZen.addEventListener('click', () => {
      this.mode = 'zen';
      this.dom.pickZen.classList.add('active');
      this.dom.pickArcade.classList.remove('active');
    });

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      this._startRun();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.btnShockwave.addEventListener('click', () => {
      this.audio.unlock();
      this._triggerShockwave();
    });

    for (const btn of this.dom.zenBtns) {
      btn.addEventListener('click', () => {
        this.zenTool = btn.dataset.zen;
        this.dom.zenBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    }

    this.dom.btnZenSpawn.addEventListener('click', () => {
      this.audio.unlock();
      this._seedZenOrbs(24);
      this.audio.playAbsorb(4, true);
    });

    this.dom.btnZenMenu.addEventListener('click', () => {
      this.state = 'title';
      this.audio.setPullIntensity(0);
      this.dom.ovStats.classList.add('hidden');
      this.dom.scoreForm.classList.add('hidden');
      this.dom.lbBox.classList.add('hidden');
      this.dom.modePicker.classList.remove('hidden');
      this.dom.btnStart.textContent = 'Ignite Singularity';
      this.dom.overlay.classList.remove('hidden');
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    // Touch & mouse singularity sculpting + double-tap Shockwave!
    let lastTapTime = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.canvas.setPointerCapture(e.pointerId);
      const pt = this._clientToWorld(e.clientX, e.clientY);
      this.core.tx = pt.x;
      this.core.ty = pt.y;
      this.core.pulling = true;

      const now = performance.now();
      if (now - lastTapTime < 280 && this.mode === 'arcade') {
        this._triggerShockwave();
      }
      lastTapTime = now;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.state !== 'playing' || !this.core.pulling) return;
      const pt = this._clientToWorld(e.clientX, e.clientY);
      this.core.tx = pt.x;
      this.core.ty = pt.y;
    });

    const release = (e) => {
      this.core.pulling = false;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === ' ' && this.state === 'playing' && this.mode === 'arcade') {
        e.preventDefault();
        this._triggerShockwave();
      }
    });
  }

  _startRun() {
    trackEvent('dark-matter', 'start');
    this.state = 'playing';
    this.score = 0;
    this.mass = 0;
    this.shields = 3;
    this.absorbedCount = 0;
    this.scoreSubmitted = false;
    this.elapsed = 0;
    this.shockCd = 0;
    this.shake = 0;
    this.core = { x: WORLD_W / 2, y: WORLD_H / 2, tx: WORLD_W / 2, ty: WORLD_H / 2, pulling: false, radius: 22 };
    this.orbs = [];
    this.particles = [];
    this.waves = [];
    this.popups = [];

    this.dom.barArcade.classList.toggle('hidden', this.mode !== 'arcade');
    this.dom.barZen.classList.toggle('hidden', this.mode !== 'zen');
    this.dom.hudShields.classList.toggle('hidden', this.mode !== 'arcade');
    this.dom.overlay.classList.add('hidden');

    if (this.mode === 'zen') {
      this._seedZenOrbs(95);
    } else {
      for (let i = 0; i < 8; i++) this._spawnOrb('star');
    }
    this._renderShields();
    this._updateHud();
  }

  _currentPhase() {
    let idx = 0;
    for (let i = 0; i < PHASES.length; i++) {
      if (this.mass >= PHASES[i].mass) idx = i;
    }
    return { idx, ...PHASES[idx] };
  }

  _seedZenOrbs(n) {
    for (let i = 0; i < n && this.orbs.length < 130; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 75 + Math.random() * 210;
      const sp = 55 + Math.random() * 85;
      this.orbs.push({
        kind: 'star',
        x: clamp(WORLD_W / 2 + Math.cos(a) * dist, 20, WORLD_W - 20),
        y: clamp(WORLD_H / 2 + Math.sin(a) * dist, 20, WORLD_H - 20),
        vx: -Math.sin(a) * sp,
        vy: Math.cos(a) * sp,
        r: 4.5 + Math.random() * 3.5,
        mass: 1,
        color: STAR_COLORS[i % STAR_COLORS.length],
        trail: [],
      });
    }
  }

  _spawnOrb(forceKind) {
    if (this.orbs.length >= 44) return;
    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    if (edge === 0) { x = Math.random() * WORLD_W; y = -16; }
    else if (edge === 1) { x = WORLD_W + 16; y = Math.random() * WORLD_H; }
    else if (edge === 2) { x = Math.random() * WORLD_W; y = WORLD_H + 16; }
    else { x = -16; y = Math.random() * WORLD_H; }

    const ang = Math.atan2(WORLD_H / 2 + (Math.random() - 0.5) * 260 - y, WORLD_W / 2 + (Math.random() - 0.5) * 220 - x);
    const antiChance = Math.min(0.36, 0.16 + this.elapsed * 0.003);
    const kind = forceKind || (Math.random() < antiChance ? 'antimatter' : 'star');
    const sp = (kind === 'antimatter' ? 88 : 78) + Math.random() * 55 + Math.min(55, this.elapsed * 0.45);

    this.orbs.push({
      kind,
      x,
      y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      r: kind === 'antimatter' ? 11 : 7.5,
      mass: kind === 'antimatter' ? 2 : 1,
      color: kind === 'antimatter' ? '#fb7185' : STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
      trail: [],
      age: 0,
    });
  }

  _triggerShockwave() {
    if (this.state !== 'playing' || this.mode !== 'arcade' || this.shockCd > 0) return;
    this.shockCd = 3.2;
    this.shake = 8;
    this.audio.playShockwave();
    this.waves.push({ x: this.core.x, y: this.core.y, r: this.core.radius, maxR: 250, life: 1, color: '#a78bfa' });

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      const dx = o.x - this.core.x;
      const dy = o.y - this.core.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 245) {
        const push = o.kind === 'antimatter' ? 520 : 280;
        o.vx = (dx / d) * push;
        o.vy = (dy / d) * push;
        if (o.kind === 'antimatter' && d < 120) {
          // Vaporize point-blank antimatter!
          this.orbs.splice(i, 1);
          this.score += 180;
          this._emitBurst(o.x, o.y, '#fb7185', 14, 190);
          this._addPopup(o.x, o.y, 'REPELLED +180', '#c4b5fd');
        }
      }
    }
    this._updateHud();
  }

  _fixedStep(dt) {
    this.time += dt;
    this.elapsed += dt;
    if (this.shockCd > 0) this.shockCd = Math.max(0, this.shockCd - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);

    const phase = this._currentPhase();
    const targetR = this.mode === 'zen' ? 24 : phase.horizon;
    this.core.radius += (targetR - this.core.radius) * Math.min(1, dt * 6);

    // Smooth core follow
    this.core.x += (this.core.tx - this.core.x) * Math.min(1, dt * 11);
    this.core.y += (this.core.ty - this.core.y) * Math.min(1, dt * 11);

    this.audio.setPullIntensity(this.core.pulling ? 1 : 0.12);

    // Arcade spawner
    if (this.mode === 'arcade') {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this._spawnOrb();
        this.spawnTimer = Math.max(0.32, 0.85 - this.elapsed * 0.006);
      }
    }

    // Gravity forces & orb integration
    const activePull = this.core.pulling ? (this.mode === 'zen' ? 24000000 : 21000000 * phase.pull) : 4200000;

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age = (o.age || 0) + dt;
      const dx = this.core.x - o.x;
      const dy = this.core.y - o.y;
      const dSq = dx * dx + dy * dy;
      const d = Math.sqrt(dSq) || 1;
      const soft = 48;
      const f = Math.min(activePull / (dSq + soft * soft), 1500);

      if (this.mode === 'zen') {
        if (this.zenTool === 'repulse' && this.core.pulling) {
          o.vx -= (dx / d) * f * dt;
          o.vy -= (dy / d) * f * dt;
        } else if (this.zenTool === 'vortex') {
          const tx = -dy / d;
          const ty = dx / d;
          o.vx += ((dx / d) * f * 0.65 + tx * f * 0.85) * dt;
          o.vy += ((dy / d) * f * 0.65 + ty * f * 0.85) * dt;
        } else {
          o.vx += (dx / d) * f * dt;
          o.vy += (dy / d) * f * dt;
        }
        // Soft damping & wall wrap in Zen mode
        o.vx *= 0.996;
        o.vy *= 0.996;
      } else {
        // Arcade mode: pull Star Matter strongly, antimatter gently drifts in
        const mult = o.kind === 'antimatter' ? (this.core.pulling ? 0.32 : 0.22) : 1.0;
        // Add tiny tangential orbital swirl so stars visibly curve around your singularity!
        const tx = -dy / d;
        const ty = dx / d;
        o.vx += ((dx / d) * f * mult + tx * f * 0.16 * mult) * dt;
        o.vy += ((dy / d) * f * mult + ty * f * 0.16 * mult) * dt;
      }

      const sp = Math.hypot(o.vx, o.vy);
      if (sp > 580) {
        o.vx = (o.vx / sp) * 580;
        o.vy = (o.vy / sp) * 580;
      }
      o.x += o.vx * dt;
      o.y += o.vy * dt;

      if (this.mode === 'zen') {
        if (o.x < 10) { o.x = 10; o.vx = Math.abs(o.vx) * 0.8; }
        if (o.x > WORLD_W - 10) { o.x = WORLD_W - 10; o.vx = -Math.abs(o.vx) * 0.8; }
        if (o.y < 10) { o.y = 10; o.vy = Math.abs(o.vy) * 0.8; }
        if (o.y > WORLD_H - 10) { o.y = WORLD_H - 10; o.vy = -Math.abs(o.vy) * 0.8; }
      } else {
        // Event horizon absorption!
        if (d < this.core.radius + o.r * 0.65) {
          this.orbs.splice(i, 1);
          if (o.kind === 'antimatter') {
            this.shields--;
            this.shake = 12;
            this.audio.playHit();
            this.waves.push({ x: this.core.x, y: this.core.y, r: this.core.radius, maxR: 165, life: 1, color: '#fb7185' });
            this._emitBurst(o.x, o.y, '#fb7185', 22, 220);
            this._addPopup(this.core.x, this.core.y - 42, 'ANTIMATTER HIT!', '#fb7185');
            this._renderShields();
            if (this.shields <= 0) {
              this._gameOver();
              return;
            }
          } else {
            const isSuper = o.kind === 'supernova';
            this.absorbedCount++;
            this.mass += isSuper ? 4 : 1;
            const pts = (isSuper ? 300 : 80) * (phase.idx + 1);
            this.score += pts;
            this.audio.playAbsorb(this.absorbedCount, isSuper);
            this._emitBurst(o.x, o.y, o.color, isSuper ? 20 : 10, isSuper ? 190 : 130);
            if (isSuper) {
              this.waves.push({ x: this.core.x, y: this.core.y, r: this.core.radius, maxR: 150, life: 1, color: '#facc15' });
              this._addPopup(this.core.x, this.core.y - 36, `SUPERNOVA +${pts}`, '#facc15');
            }
          }
          this._updateHud();
          continue;
        }
        if (o.x < -70 || o.x > WORLD_W + 70 || o.y < -70 || o.y > WORLD_H + 70) {
          this.orbs.splice(i, 1);
          continue;
        }
      }

      if (o.trail.length === 0 || Math.hypot(o.x - o.trail[o.trail.length - 1].x, o.y - o.trail[o.trail.length - 1].y) > 5) {
        o.trail.push({ x: o.x, y: o.y });
        if (o.trail.length > (this.mode === 'zen' ? 8 : 14)) o.trail.shift();
      }
    }

    // Orb-to-orb Fusion (Star + Star -> Supernova!) & Annihilation (Star + Antimatter -> Boom!)
    if (this.mode === 'arcade') {
      for (let i = this.orbs.length - 1; i >= 0; i--) {
        const a = this.orbs[i];
        if (!a) continue;
        for (let j = i - 1; j >= 0; j--) {
          const b = this.orbs[j];
          if (!b) continue;
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist >= a.r + b.r) continue;

          if ((a.kind === 'antimatter') !== (b.kind === 'antimatter')) {
            // Matter-Antimatter Annihilation!
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            this.orbs.splice(i, 1);
            this.orbs.splice(j, 1);
            this.score += 400;
            this.shake = 10;
            this.audio.playAnnihilate();
            this.waves.push({ x: mx, y: my, r: 10, maxR: 170, life: 1, color: '#38bdf8' });
            this._emitBurst(mx, my, '#facc15', 24, 230);
            this._addPopup(mx, my, 'ANNIHILATION +400!', '#38bdf8');
            this._updateHud();
            break;
          } else if (a.kind === 'star' && b.kind === 'star' && Math.hypot(a.vx - b.vx, a.vy - b.vy) > 95) {
            // Star Fusion into Supernova!
            a.kind = 'supernova';
            a.r = 12.5;
            a.color = '#facc15';
            a.vx = (a.vx + b.vx) * 0.5;
            a.vy = (a.vy + b.vy) * 0.5;
            this.orbs.splice(j, 1);
            this._emitBurst(a.x, a.y, '#facc15', 12, 140);
            this._addPopup(a.x, a.y - 16, 'FUSION ✦', '#facc15');
            break;
          }
        }
      }
    }

    // Update shockwave button readout
    this.dom.btnShockwave.disabled = this.shockCd > 0;
    this.dom.cdShock.textContent = this.shockCd > 0 ? `${this.shockCd.toFixed(1)}s` : 'READY';
  }

  _gameOver() {
    this.state = 'gameover';
    trackEvent('dark-matter', 'gameover', {
      score: this.score,
      sector: this._currentPhase().idx + 1,
      durationMs: Math.round(this.elapsed * 1000),
    });
    this.audio.setPullIntensity(0);
    const phase = this._currentPhase();
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = 'EVENT HORIZON DESTABILIZED';
    this.dom.ovTitle.textContent = 'SINGULARITY COLLAPSED';
    this.dom.ovDesc.textContent = `You reached ${phase.name} absorbing ${this.absorbedCount} stars!`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statMass.textContent = String(this.mass);
    this.dom.statPhase.textContent = phase.name.split(' ')[0];
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.modePicker.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Ignite Again';
    this.dom.overlay.classList.remove('hidden');
  }

  _renderShields() {
    this.dom.hudShields.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const p = document.createElement('span');
      p.className = `shield-pip${i >= this.shields ? ' lost' : ''}`;
      this.dom.hudShields.appendChild(p);
    }
  }

  _updateHud() {
    this.dom.hudScore.textContent = String(this.score);
    this.dom.hudPhase.textContent = this.mode === 'zen' ? 'ZEN GALAXY' : this._currentPhase().name;
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/dark-matter', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No singularities logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: this._currentPhase().idx + 1 };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/dark-matter', {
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
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const sp = speed * (0.4 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.9, size: 2 + Math.random() * 2.5, color });
    }
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  // Real-time warped spacetime coordinate mesh!
  _warpPoint(gx, gy) {
    let x = gx;
    let y = gy;
    const dx = this.core.x - gx;
    const dy = this.core.y - gy;
    const dSq = dx * dx + dy * dy;
    const d = Math.sqrt(dSq) || 1;
    const strength = (this.core.pulling ? 46000 : 18000) * (this.core.radius / 22);
    const sign = (this.mode === 'zen' && this.zenTool === 'repulse' && this.core.pulling) ? -1 : 1;
    const disp = Math.min(d * 0.62, strength / (dSq + 1600));
    x += (dx / d) * disp * sign;
    y += (dy / d) * disp * sign;

    // Ripple deformation from active shockwaves!
    for (const w of this.waves) {
      const wdx = gx - w.x;
      const wdy = gy - w.y;
      const wd = Math.hypot(wdx, wdy) || 1;
      const band = Math.abs(wd - w.r);
      if (band < 45) {
        const push = (1 - band / 45) * 14 * w.life;
        x += (wdx / wd) * push;
        y += (wdy / wd) * push;
      }
    }
    return [x, y];
  }

  _drawSpacetimeGrid(ctx) {
    const stepX = WORLD_W / GRID_COLS;
    const stepY = WORLD_H / GRID_ROWS;
    const pts = [];
    for (let r = 0; r <= GRID_ROWS; r++) {
      const row = [];
      for (let c = 0; c <= GRID_COLS; c++) {
        row.push(this._warpPoint(c * stepX, r * stepY));
      }
      pts.push(row);
    }

    ctx.save();
    ctx.strokeStyle = this.core.pulling ? 'rgba(167, 139, 250, 0.22)' : 'rgba(148, 163, 184, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = 0; r <= GRID_ROWS; r++) {
      for (let c = 0; c <= GRID_COLS; c++) {
        const [x, y] = pts[r][c];
        if (c === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    for (let c = 0; c <= GRID_COLS; c++) {
      for (let r = 0; r <= GRID_ROWS; r++) {
        const [x, y] = pts[r][c];
        if (r === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(this.offsetX + sx, this.offsetY + sy);
    ctx.scale(this.scale, this.scale);

    // 1. Live Warped Spacetime Grid
    this._drawSpacetimeGrid(ctx);

    // 2. Shockwave rings
    for (const w of this.waves) {
      ctx.strokeStyle = w.color;
      ctx.globalAlpha = Math.max(0, w.life * 0.72);
      ctx.lineWidth = 3 * w.life;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 3. Orbs & trails
    for (const o of this.orbs) {
      if (o.trail.length > 1) {
        for (let i = 1; i < o.trail.length; i++) {
          const f = i / o.trail.length;
          ctx.strokeStyle = o.color;
          ctx.globalAlpha = f * f * 0.45;
          ctx.lineWidth = Math.max(1.2, o.r * 1.15 * f);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(o.trail[i - 1].x, o.trail[i - 1].y);
          ctx.lineTo(o.trail[i].x, o.trail[i].y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.shadowColor = o.color;
      ctx.shadowBlur = o.kind === 'supernova' ? 20 : 12;
      ctx.fillStyle = o.color;
      if (o.kind === 'antimatter') {
        // Spiky crimson antimatter mine
        ctx.translate(o.x, o.y);
        ctx.rotate(this.time * 3.5);
        ctx.beginPath();
        for (let s = 0; s < 10; s++) {
          const rad = s % 2 === 0 ? o.r * 1.25 : o.r * 0.62;
          const a = (Math.PI * 2 * s) / 10;
          if (s === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4. Black Matter Singularity Core & Accretion Disk
    const cr = this.core.radius;
    ctx.save();
    ctx.translate(this.core.x, this.core.y);

    // Outer violet lensing halo
    const halo = ctx.createRadialGradient(0, 0, cr * 0.85, 0, 0, cr * 3.2);
    halo.addColorStop(0, this.core.pulling ? 'rgba(167, 139, 250, 0.55)' : 'rgba(139, 92, 246, 0.25)');
    halo.addColorStop(0.5, 'rgba(56, 189, 248, 0.12)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, cr * 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Spinning accretion swirl arcs
    ctx.save();
    ctx.rotate(this.time * (this.core.pulling ? 4.4 : 1.7));
    for (let k = 0; k < 3; k++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.strokeStyle = k === 0 ? '#38bdf8' : '#c084fc';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, cr + 7, 0, 1.15);
      ctx.stroke();
    }
    ctx.restore();

    // Pure pitch-black Event Horizon with razor-thin photon ring!
    ctx.shadowColor = '#c084fc';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#020206';
    ctx.strokeStyle = this.core.pulling ? '#e9d5ff' : '#a78bfa';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, cr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 5. Particles & popups
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.font = '800 12px ui-monospace, monospace';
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
      while (this.acc >= FIXED_DT && n < 5) {
        this._fixedStep(FIXED_DT);
        this.acc -= FIXED_DT;
        n++;
      }
    } else {
      this.time += dt;
      // Gently orbit demo particles on title screen
      for (const o of this.orbs) {
        const dx = this.core.x - o.x;
        const dy = this.core.y - o.y;
        const dSq = dx * dx + dy * dy + 60 * 60;
        const d = Math.sqrt(dSq);
        const f = 8500000 / dSq;
        o.vx += (dx / d) * f * dt;
        o.vy += (dy / d) * f * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
      }
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.life -= dt * 2.1;
      w.r += (w.maxR - w.r) * Math.min(1, dt * 8);
      if (w.life <= 0) this.waves.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 26 * dt;
      pop.life -= dt * 1.5;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__darkMatter = new DarkMatterGame();
});
