// Core Breaker — Phone-First 360° Orbital Arkanoid Engine & Renderer.
// Fixed-timestep 120 Hz polar collision physics, one-thumb orbital track + direct
// radial touch + desktop mouse/keyboard controls, 5 power-ups, particles & high scores.

import { ArcadeAudio } from './audio.js';
import { SECTORS } from './levels.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const LOGICAL = 660;
const CX = LOGICAL / 2;
const CY = LOGICAL / 2;
const RIM_R = 296;
const PADDLE_R = 276;
const PADDLE_THICK = 14;
const BASE_HALF_ARC = 0.265; // ~30.4 deg total arc
const BALL_R = 8.5;
const CORE_R = 34;
const FIXED_DT = 1 / 120;
const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:core-breaker';

const POWERUPS = {
  multi: { id: 'multi', label: '3× MULTI', short: '3×', color: '#38bdf8' },
  wide: { id: 'wide', label: 'WIDE ARC', short: '↔', color: '#c084fc' },
  plasma: { id: 'plasma', label: 'PLASMA', short: '⚡', color: '#f472b6' },
  shield: { id: 'shield', label: '360° SHIELD', short: '🛡', color: '#34d399' },
  slow: { id: 'slow', label: 'TIME SLOW', short: '⏱', color: '#facc15' },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function wrapAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

class CoreBreakerGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new ArcadeAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 660;
    this.viewH = 660;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    // Game state
    this.state = 'title'; // 'title' | 'playing' | 'paused' | 'sectorClear' | 'gameover' | 'victory'
    this.sectorIdx = 0;
    this.score = 0;
    this.shields = 3;
    this.combo = 0;
    this.maxCombo = 1;
    this.scoreSubmitted = false;

    // Paddle
    this.paddleAngle = Math.PI / 2; // Start at bottom (intuitive on phones!)
    this.targetPaddleAngle = Math.PI / 2;
    this.paddleVel = 0;
    this.paddleFlash = 0;
    this.keys = { left: false, right: false };

    // Active buffs
    this.buffs = {
      wide: 0,
      plasma: 0,
      slow: 0,
      barrier: 0, // hit charges
    };

    // World entities
    this.rings = [];
    this.balls = [];
    this.powerups = [];
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.shake = 0;
    this.corePulse = 0;
    this.gravity = 0;
    this.baseBallSpeed = 315;

    this.time = 0;
    this.acc = 0;
    this.stars = this._genStars(95);

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._loadSector(0, false);
    this._renderShields();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudSector: document.getElementById('hud-sector'),
      hudScore: document.getElementById('hud-score'),
      hudShields: document.getElementById('hud-shields'),
      hudCombo: document.getElementById('hud-combo'),
      powerupStrip: document.getElementById('powerup-strip'),
      btnPause: document.getElementById('btn-pause'),
      btnMute: document.getElementById('btn-mute'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-final-score'),
      statSector: document.getElementById('stat-final-sector'),
      statCombo: document.getElementById('stat-final-combo'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      btnRestart: document.getElementById('btn-restart'),
      thumbPad: document.getElementById('thumb-pad'),
      thumbHint: document.getElementById('thumb-hint'),
      thumbIndicator: document.getElementById('thumb-indicator'),
    };
  }

  _genStars(n) {
    const out = [];
    let s = 1337;
    const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < n; i++) {
      out.push({ x: rnd(), y: rnd(), r: 0.7 + rnd() * 1.4, a: 0.2 + rnd() * 0.5, sp: 0.8 + rnd() * 2, ph: rnd() * 6.28 });
    }
    return out;
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 10;
    this.scale = Math.min((this.viewW - pad * 2) / LOGICAL, (this.viewH - pad * 2) / LOGICAL);
    this.offsetX = (this.viewW - LOGICAL * this.scale) / 2;
    this.offsetY = (this.viewH - LOGICAL * this.scale) / 2;
  }

  _clientToLogical(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (cx - rect.left - this.offsetX) / this.scale,
      y: (cy - rect.top - this.offsetY) / this.scale,
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    // Buttons
    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'paused') {
        this._resume();
      } else if (this.state === 'sectorClear') {
        this._loadSector(this.sectorIdx + 1, true);
        this._hideOverlay();
        this.state = 'playing';
      } else {
        this._startNewRun();
      }
    });

    this.dom.btnRestart.addEventListener('click', () => {
      this.audio.unlock();
      this._startNewRun();
    });

    this.dom.btnPause.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'playing') this._pause();
      else if (this.state === 'paused') this._resume();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitHighScore();
    });

    // Direct canvas pointer control (Desktop mouse hover + Touch radial drag + Tap to launch)
    let canvasDownTime = 0;
    let canvasMoved = 0;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.canvas.setPointerCapture(e.pointerId);
      canvasDownTime = performance.now();
      canvasMoved = 0;
      this._aimAtClient(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.state !== 'playing') return;
      if (e.pointerType === 'mouse' || e.buttons > 0) {
        canvasMoved += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
        this._aimAtClient(e.clientX, e.clientY);
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.state !== 'playing') return;
      const dt = performance.now() - canvasDownTime;
      if (dt < 260 && canvasMoved < 18) {
        this._launchDockedBalls();
      }
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });

    // Phone-First One-Thumb Orbital Track (relative smooth drag + tap to launch)
    let thumbActive = false;
    let thumbLastX = 0;
    let thumbDownTime = 0;
    let thumbDist = 0;

    this.dom.thumbPad.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      this.dom.thumbPad.setPointerCapture(e.pointerId);
      thumbActive = true;
      thumbLastX = e.clientX;
      thumbDownTime = performance.now();
      thumbDist = 0;
    });

    this.dom.thumbPad.addEventListener('pointermove', (e) => {
      if (!thumbActive || this.state !== 'playing') return;
      const dx = e.clientX - thumbLastX;
      thumbLastX = e.clientX;
      thumbDist += Math.abs(dx);
      // Dragging right slides the bottom paddle right (counter-clockwise in Y-down polar = -angle)
      const rect = this.dom.thumbPad.getBoundingClientRect();
      const sensitivity = (Math.PI * 1.95) / Math.max(220, rect.width);
      this.targetPaddleAngle = wrapAngle(this.targetPaddleAngle - dx * sensitivity);
      this._updateThumbIndicator();
    });

    const endThumb = (e) => {
      if (!thumbActive) return;
      thumbActive = false;
      if (this.state === 'playing' && performance.now() - thumbDownTime < 260 && thumbDist < 14) {
        this._launchDockedBalls();
      }
      try {
        this.dom.thumbPad.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    this.dom.thumbPad.addEventListener('pointerup', endThumb);
    this.dom.thumbPad.addEventListener('pointercancel', endThumb);

    // Keyboard controls for desktop
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      this.audio.unlock();
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.keys.left = true;
      else if (k === 'arrowright' || k === 'd') this.keys.right = true;
      else if (k === ' ') {
        e.preventDefault();
        if (this.state === 'playing') this._launchDockedBalls();
      } else if (k === 'p' || k === 'escape') {
        if (this.state === 'playing') this._pause();
        else if (this.state === 'paused') this._resume();
      } else if (k === 'm') {
        this.audio.setMuted(!this.audio.muted);
        this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
      }
    });

    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.keys.left = false;
      else if (k === 'arrowright' || k === 'd') this.keys.right = false;
    });
  }

  _aimAtClient(cx, cy) {
    const pt = this._clientToLogical(cx, cy);
    const dx = pt.x - CX;
    const dy = pt.y - CY;
    if (Math.hypot(dx, dy) > 20) {
      this.targetPaddleAngle = Math.atan2(dy, dx);
      this._updateThumbIndicator();
    }
  }

  _updateThumbIndicator() {
    // Map paddle angle around bottom (pi/2) visually onto the thumb indicator strip
    const norm = wrapAngle(this.paddleAngle - Math.PI / 2) / Math.PI; // -1..1
    const pct = clamp(50 - norm * 38, 12, 88);
    this.dom.thumbIndicator.style.left = `${pct}%`;
  }

  _startNewRun() {
    this.runStartMs = performance.now();
    trackEvent('core-breaker', 'start');
    this.score = 0;
    this.shields = 3;
    this.combo = 0;
    this.maxCombo = 1;
    this.scoreSubmitted = false;
    this.buffs = { wide: 0, plasma: 0, slow: 0, barrier: 0 };
    this._loadSector(0, true);
    this._renderShields();
    this._updateHud();
    this._hideOverlay();
    this.state = 'playing';
  }

  _loadSector(idx, resetPaddle = true) {
    this.sectorIdx = clamp(idx, 0, SECTORS.length - 1);
    const sec = SECTORS[this.sectorIdx];
    this.rings = sec.build();
    this.baseBallSpeed = sec.ballSpeed;
    this.gravity = sec.gravity || 0;
    this.powerups = [];
    this.balls = [];
    this.combo = 0;
    if (resetPaddle) {
      this.paddleAngle = Math.PI / 2;
      this.targetPaddleAngle = Math.PI / 2;
    }
    this._spawnDockedBall();
    this._updateHud();
  }

  _spawnDockedBall() {
    const r = PADDLE_R - PADDLE_THICK / 2 - BALL_R - 3;
    const x = CX + Math.cos(this.paddleAngle) * r;
    const y = CY + Math.sin(this.paddleAngle) * r;
    this.balls.push({
      x,
      y,
      vx: 0,
      vy: 0,
      docked: true,
      trail: [{ x, y }],
    });
    this.dom.thumbHint.textContent = 'SLIDE TO AIM · TAP TO LAUNCH';
  }

  _launchDockedBalls() {
    let launched = false;
    for (const b of this.balls) {
      if (!b.docked) continue;
      b.docked = false;
      // Launch inward with slight angle offset so it hits immediately off-center
      const inAngle = this.paddleAngle + Math.PI + 0.14;
      const sp = this._currentBallSpeed();
      b.vx = Math.cos(inAngle) * sp;
      b.vy = Math.sin(inAngle) * sp;
      launched = true;
    }
    if (launched) {
      this.audio.playPaddle(0);
      this.dom.thumbHint.textContent = 'SLIDE TO ORBIT 360°';
    }
  }

  _currentBallSpeed() {
    const mult = this.buffs.slow > 0 ? 0.68 : 1;
    return this.baseBallSpeed * mult;
  }

  _paddleHalfArc() {
    return this.buffs.wide > 0 ? BASE_HALF_ARC * 1.48 : BASE_HALF_ARC;
  }

  _pause() {
    this.state = 'paused';
    this._showOverlay({
      kicker: `SECTOR ${this.sectorIdx + 1} · ${SECTORS[this.sectorIdx].name.toUpperCase()}`,
      title: 'PAUSED',
      desc: SECTORS[this.sectorIdx].subtitle,
      cta: 'Resume',
      showRestart: true,
    });
  }

  _resume() {
    this._hideOverlay();
    this.state = 'playing';
  }

  _hideOverlay() {
    this.dom.overlay.classList.add('hidden');
  }

  _showOverlay({ kicker, title, desc, cta, showRestart = false, showStats = false, showScoreForm = false, showLeaderboard = false }) {
    this.dom.ovKicker.textContent = kicker;
    this.dom.ovTitle.textContent = title;
    this.dom.ovDesc.textContent = desc;
    this.dom.btnStart.textContent = cta;
    this.dom.btnRestart.classList.toggle('hidden', !showRestart);
    this.dom.ovStats.classList.toggle('hidden', !showStats);
    this.dom.scoreForm.classList.toggle('hidden', !showScoreForm || this.scoreSubmitted);
    this.dom.lbBox.classList.toggle('hidden', !showLeaderboard);
    if (showStats) {
      this.dom.statScore.textContent = String(this.score);
      this.dom.statSector.textContent = `${this.sectorIdx + 1}/${SECTORS.length}`;
      this.dom.statCombo.textContent = `×${this.maxCombo}`;
    }
    this.dom.overlay.classList.remove('hidden');
  }

  _renderShields() {
    this.dom.hudShields.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const pip = document.createElement('span');
      pip.className = `shield-pip${i >= this.shields ? ' lost' : ''}`;
      this.dom.hudShields.appendChild(pip);
    }
  }

  _updateHud() {
    this.dom.hudSector.textContent = `${this.sectorIdx + 1}/${SECTORS.length}`;
    this.dom.hudScore.textContent = String(this.score);
    if (this.combo >= 2) {
      this.dom.hudCombo.textContent = `×${this.combo}`;
      this.dom.hudCombo.classList.remove('hidden');
    } else {
      this.dom.hudCombo.classList.add('hidden');
    }

    const chips = [];
    if (this.buffs.wide > 0) chips.push({ t: `↔ ${Math.ceil(this.buffs.wide)}s`, c: POWERUPS.wide.color });
    if (this.buffs.plasma > 0) chips.push({ t: `⚡ ${Math.ceil(this.buffs.plasma)}s`, c: POWERUPS.plasma.color });
    if (this.buffs.slow > 0) chips.push({ t: `⏱ ${Math.ceil(this.buffs.slow)}s`, c: POWERUPS.slow.color });
    if (this.buffs.barrier > 0) chips.push({ t: `🛡 ×${this.buffs.barrier}`, c: POWERUPS.shield.color });
    this.dom.powerupStrip.innerHTML = chips
      .map((ch) => `<span class="pu-chip" style="color:${ch.c}">${ch.t}</span>`)
      .join('');
  }

  // Fixed-timestep physics update
  _fixedStep(dt) {
    this.time += dt;

    // Keyboard paddle orbit
    const keySpeed = 3.1;
    if (this.keys.left) this.targetPaddleAngle = wrapAngle(this.targetPaddleAngle + keySpeed * dt);
    if (this.keys.right) this.targetPaddleAngle = wrapAngle(this.targetPaddleAngle - keySpeed * dt);

    // Smooth responsive paddle tracking
    const angDiff = wrapAngle(this.targetPaddleAngle - this.paddleAngle);
    const stepAng = angDiff * Math.min(1, dt * 24);
    this.paddleVel = stepAng / dt;
    this.paddleAngle = wrapAngle(this.paddleAngle + stepAng);
    if (Math.abs(angDiff) > 0.002) this._updateThumbIndicator();

    // Decay timers & flashes
    if (this.paddleFlash > 0) this.paddleFlash = Math.max(0, this.paddleFlash - dt * 4);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);
    if (this.corePulse > 0) this.corePulse = Math.max(0, this.corePulse - dt * 3);

    let hudDirty = false;
    for (const key of ['wide', 'plasma', 'slow']) {
      if (this.buffs[key] > 0) {
        const prev = Math.ceil(this.buffs[key]);
        this.buffs[key] = Math.max(0, this.buffs[key] - dt);
        if (Math.ceil(this.buffs[key]) !== prev) hudDirty = true;
      }
    }

    // Rotate concentric brick rings
    for (const ring of this.rings) {
      ring.angle = wrapAngle(ring.angle + ring.rotSpeed * dt);
      for (const br of ring.bricks) {
        if (br.hitFlash > 0) br.hitFlash = Math.max(0, br.hitFlash - dt * 5);
      }
    }

    // Update balls
    const desiredSpeed = this._currentBallSpeed();
    const halfArc = this._paddleHalfArc();

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.docked) {
        const r = PADDLE_R - PADDLE_THICK / 2 - BALL_R - 3;
        b.x = CX + Math.cos(this.paddleAngle) * r;
        b.y = CY + Math.sin(this.paddleAngle) * r;
        b.trail = [{ x: b.x, y: b.y }];
        continue;
      }

      // Optional central gravity well in Gravity sectors
      if (this.gravity > 0) {
        const dx = CX - b.x;
        const dy = CY - b.y;
        const dSq = dx * dx + dy * dy + 65 * 65;
        const d = Math.sqrt(dSq);
        const f = Math.min(this.gravity / dSq, 680);
        b.vx += (dx / d) * f * dt;
        b.vy += (dy / d) * f * dt;
      }

      // Gently regulate speed toward current target speed so physics stays crisp
      const curSp = Math.hypot(b.vx, b.vy) || 1;
      const newSp = curSp + (desiredSpeed - curSp) * Math.min(1, dt * 4);
      b.vx = (b.vx / curSp) * newSp;
      b.vy = (b.vy / curSp) * newSp;

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Central Quantum Core bounce
      const cdx = b.x - CX;
      const cdy = b.y - CY;
      const cd = Math.hypot(cdx, cdy);
      if (cd < CORE_R + BALL_R && cd > 1e-4) {
        const nx = cdx / cd;
        const ny = cdy / cd;
        b.x = CX + nx * (CORE_R + BALL_R + 0.8);
        b.y = CY + ny * (CORE_R + BALL_R + 0.8);
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 2 * vn * nx;
          b.vy -= 2 * vn * ny;
        }
        this.corePulse = 1;
        this.score += 25;
        hudDirty = true;
        this.audio.playBrick(Math.max(1, this.combo), clamp(cdx / RIM_R, -0.8, 0.8), 0);
        this._emitRipple(CX, CY, '#c084fc', 68);
      }

      // Brick collisions
      this._collideBricks(b);

      // Curved orbital paddle collision
      const rx = b.x - CX;
      const ry = b.y - CY;
      const rDist = Math.hypot(rx, ry);
      const radialVel = rDist > 1e-3 ? (rx * b.vx + ry * b.vy) / rDist : 0;

      if (
        radialVel > 0 &&
        rDist >= PADDLE_R - PADDLE_THICK / 2 - BALL_R &&
        rDist <= PADDLE_R + PADDLE_THICK / 2 + BALL_R + 4
      ) {
        const bAng = Math.atan2(ry, rx);
        const diff = wrapAngle(bAng - this.paddleAngle);
        const angularPad = BALL_R / PADDLE_R;
        if (Math.abs(diff) <= halfArc + angularPad) {
          const hitNorm = clamp(diff / halfArc, -1, 1);
          const spinBias = clamp(this.paddleVel * 0.035, -0.18, 0.18);
          const outAngle = this.paddleAngle + Math.PI - hitNorm * 0.86 + spinBias;
          const sp = this._currentBallSpeed();
          b.vx = Math.cos(outAngle) * sp;
          b.vy = Math.sin(outAngle) * sp;
          const safeR = PADDLE_R - PADDLE_THICK / 2 - BALL_R - 1.5;
          b.x = CX + Math.cos(bAng) * safeR;
          b.y = CY + Math.sin(bAng) * safeR;

          this.paddleFlash = 1;
          this.combo = 0;
          hudDirty = true;
          this.audio.playPaddle(clamp(rx / RIM_R, -0.85, 0.85));
          this._emitBurst(b.x, b.y, '#38bdf8', 9, 130);
        }
      }

      // Outer rim check (360° shield barrier or ball lost)
      if (rDist > RIM_R + BALL_R * 0.4) {
        if (this.buffs.barrier > 0 && radialVel > 0) {
          const nx = -rx / rDist;
          const ny = -ry / rDist;
          b.x = CX - nx * (RIM_R - BALL_R - 1);
          b.y = CY - ny * (RIM_R - BALL_R - 1);
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 2 * vn * nx;
            b.vy -= 2 * vn * ny;
          }
          this.buffs.barrier--;
          hudDirty = true;
          this.audio.playShieldBounce(clamp(rx / RIM_R, -0.8, 0.8));
          this._emitRipple(b.x, b.y, '#34d399', 80);
          this._emitBurst(b.x, b.y, '#34d399', 14, 170);
        } else if (rDist > RIM_R + 34) {
          this.balls.splice(i, 1);
          continue;
        }
      }

      // Trail sampling
      const last = b.trail[b.trail.length - 1];
      if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 5) {
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 18) b.trail.shift();
      }
    }

    // Check if all balls lost
    if (this.balls.length === 0) {
      this.shields--;
      this.combo = 0;
      this.shake = 10;
      this.audio.playLifeLost();
      this._renderShields();
      this._updateHud();
      if (this.shields <= 0) {
        this._endRun(false);
        return;
      }
      this._spawnDockedBall();
    }

    // Update falling radial power-ups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      pu.r += pu.speed * dt;
      pu.x = CX + Math.cos(pu.angle) * pu.r;
      pu.y = CY + Math.sin(pu.angle) * pu.r;

      if (Math.abs(pu.r - PADDLE_R) < 22) {
        const diff = Math.abs(wrapAngle(pu.angle - this.paddleAngle));
        if (diff <= halfArc + 0.08) {
          this._collectPowerup(pu);
          this.powerups.splice(i, 1);
          hudDirty = true;
          continue;
        }
      }
      if (pu.r > RIM_R + 30) {
        this.powerups.splice(i, 1);
      }
    }

    // Check sector clear (all destructible bricks broken)
    const remaining = this._countDestructibleBricks();
    if (remaining === 0 && this.state === 'playing') {
      this._onSectorCleared();
      return;
    }

    if (hudDirty) this._updateHud();
  }

  _collideBricks(ball) {
    const bx = ball.x - CX;
    const by = ball.y - CY;
    const brDist = Math.hypot(bx, by);
    const bAng = Math.atan2(by, bx);

    for (const ring of this.rings) {
      for (let i = ring.bricks.length - 1; i >= 0; i--) {
        const br = ring.bricks[i];
        // Quick radial broad-phase
        if (brDist + BALL_R < br.rInner || brDist - BALL_R > br.rOuter) continue;

        const aStart = br.baseStart + ring.angle;
        const aEnd = br.baseEnd + ring.angle;
        const aMid = (aStart + aEnd) / 2;
        const aHalf = (aEnd - aStart) / 2;

        const rClosest = clamp(brDist, br.rInner, br.rOuter);
        const dAng = wrapAngle(bAng - aMid);
        const angClosest = aMid + clamp(dAng, -aHalf, aHalf);

        const cx = CX + Math.cos(angClosest) * rClosest;
        const cy = CY + Math.sin(angClosest) * rClosest;
        const dx = ball.x - cx;
        const dy = ball.y - cy;
        const dist = Math.hypot(dx, dy);

        if (dist < BALL_R) {
          const isPlasma = this.buffs.plasma > 0 && br.kind !== 'shield';
          if (!isPlasma) {
            let nx = dist > 1e-4 ? dx / dist : Math.cos(bAng);
            let ny = dist > 1e-4 ? dy / dist : Math.sin(bAng);
            ball.x = cx + nx * (BALL_R + 0.6);
            ball.y = cy + ny * (BALL_R + 0.6);
            const vn = ball.vx * nx + ball.vy * ny;
            if (vn < 0) {
              ball.vx -= 2 * vn * nx;
              ball.vy -= 2 * vn * ny;
            }
          }

          this._hitBrick(ring, i, cx, cy);
          return; // 1 brick collision per substep keeps reflection clean
        }
      }
    }
  }

  _hitBrick(ring, brickIdx, hx, hy) {
    const br = ring.bricks[brickIdx];
    const pan = clamp((hx - CX) / RIM_R, -0.85, 0.85);

    if (br.kind === 'shield') {
      br.hitFlash = 1;
      this.audio.playArmor(pan);
      this._emitBurst(hx, hy, '#94a3b8', 7, 110);
      return;
    }

    br.hp -= this.buffs.plasma > 0 ? 2 : 1;
    br.hitFlash = 1;

    if (br.hp > 0) {
      this.score += 40;
      this.audio.playArmor(pan);
      this._emitBurst(hx, hy, br.color, 8, 120);
      this._updateHud();
      return;
    }

    // Brick shattered!
    ring.bricks.splice(brickIdx, 1);
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const pts = (br.kind === 'bomb' ? 150 : 100) * Math.min(8, this.combo);
    this.score += pts;

    const midAng = (br.baseStart + br.baseEnd) / 2 + ring.angle;
    const midR = (br.rInner + br.rOuter) / 2;
    const mx = CX + Math.cos(midAng) * midR;
    const my = CY + Math.sin(midAng) * midR;

    this._emitBurst(mx, my, br.color, 15, 190);
    this._emitRipple(mx, my, br.color, 54);
    this._addPopup(mx, my, `+${pts}`, br.color);

    if (br.kind === 'bomb') {
      this.shake = 11;
      this.audio.playBomb(pan);
      this._emitRipple(mx, my, '#fb7185', 115);
      this._detonateAround(mx, my, 74);
      this._maybeDropPowerup(midR, midAng, true);
    } else {
      this.audio.playBrick(this.combo, pan, br.ring);
      this._maybeDropPowerup(midR, midAng, false);
    }
    this._updateHud();
  }

  _detonateAround(ex, ey, radius) {
    for (const ring of this.rings) {
      for (let i = ring.bricks.length - 1; i >= 0; i--) {
        const br = ring.bricks[i];
        if (br.kind === 'shield') continue;
        const aMid = (br.baseStart + br.baseEnd) / 2 + ring.angle;
        const rMid = (br.rInner + br.rOuter) / 2;
        const bx = CX + Math.cos(aMid) * rMid;
        const by = CY + Math.sin(aMid) * rMid;
        if (Math.hypot(bx - ex, by - ey) <= radius) {
          ring.bricks.splice(i, 1);
          this.score += 120;
          this._emitBurst(bx, by, br.color, 11, 175);
        }
      }
    }
  }

  _maybeDropPowerup(r, angle, guaranteed) {
    if (!guaranteed && Math.random() > 0.23) return;
    if (this.powerups.length >= 4) return;
    const keys = Object.keys(POWERUPS);
    const kind = keys[Math.floor(Math.random() * keys.length)];
    this.powerups.push({
      kind,
      r,
      angle,
      speed: 108,
      x: CX + Math.cos(angle) * r,
      y: CY + Math.sin(angle) * r,
    });
  }

  _collectPowerup(pu) {
    const info = POWERUPS[pu.kind];
    this.audio.playPowerup();
    this.score += 200;
    this._emitBurst(pu.x, pu.y, info.color, 18, 200);
    this._addPopup(pu.x, pu.y, info.label, info.color);

    if (pu.kind === 'multi') {
      const active = this.balls.filter((b) => !b.docked);
      const spawns = [];
      for (const b of active) {
        if (this.balls.length + spawns.length >= 9) break;
        const ang = Math.atan2(b.vy, b.vx);
        const sp = Math.hypot(b.vx, b.vy);
        for (const delta of [-0.36, 0.36]) {
          spawns.push({
            x: b.x,
            y: b.y,
            vx: Math.cos(ang + delta) * sp,
            vy: Math.sin(ang + delta) * sp,
            docked: false,
            trail: [{ x: b.x, y: b.y }],
          });
        }
      }
      this.balls.push(...spawns);
    } else if (pu.kind === 'wide') {
      this.buffs.wide = Math.min(24, this.buffs.wide + 14);
    } else if (pu.kind === 'plasma') {
      this.buffs.plasma = Math.min(16, this.buffs.plasma + 8);
    } else if (pu.kind === 'slow') {
      this.buffs.slow = Math.min(18, this.buffs.slow + 10);
    } else if (pu.kind === 'shield') {
      this.buffs.barrier = Math.min(3, this.buffs.barrier + 1);
    }
  }

  _countDestructibleBricks() {
    let n = 0;
    for (const r of this.rings) {
      for (const b of r.bricks) {
        if (b.kind !== 'shield') n++;
      }
    }
    return n;
  }

  _onSectorCleared() {
    this.audio.playSectorClear();
    this.score += 500 + this.sectorIdx * 250;
    this._updateHud();

    if (this.sectorIdx >= SECTORS.length - 1) {
      this._endRun(true);
      return;
    }

    this.state = 'sectorClear';
    const next = SECTORS[this.sectorIdx + 1];
    this._showOverlay({
      kicker: `SECTOR ${this.sectorIdx + 1} CLEARED`,
      title: `NEXT: ${next.name.toUpperCase()}`,
      desc: next.subtitle,
      cta: `Launch Sector ${next.index}`,
      showStats: true,
    });
  }

  _endRun(victory) {
    this.state = victory ? 'victory' : 'gameover';
    trackEvent('core-breaker', victory ? 'victory' : 'gameover', {
      score: this.score,
      sector: this.sectorIdx + 1,
      durationMs: performance.now() - (this.runStartMs || performance.now()),
    });
    this._refreshLeaderboard();
    this._showOverlay({
      kicker: victory ? 'ALL 8 SECTORS SHATTERED' : 'SHIELDS DEPLETED',
      title: victory ? 'ARCADE CHAMPION!' : 'RUN COMPLETE',
      desc: victory
        ? 'You conquered every rotating ring of the Supernova Nexus!'
        : `You reached Sector ${this.sectorIdx + 1} (${SECTORS[this.sectorIdx].name}).`,
      cta: 'Play Again',
      showStats: true,
      showScoreForm: this.score > 0,
      showLeaderboard: true,
    });
  }

  // Leaderboard persistence (/api/scores/core-breaker + localStorage fallback)
  async _refreshLeaderboard() {
    let scores = [];
    try {
      const res = await fetch('/api/scores/core-breaker', { cache: 'no-store' });
      if (res.ok) {
        const body = await res.json();
        scores = Array.isArray(body.scores) ? body.scores : [];
      }
    } catch {
      scores = this._readLocalScores();
    }
    if (scores.length === 0) scores = this._readLocalScores();
    this._renderLeaderboard(scores);
  }

  async _submitHighScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');

    const entry = { name, score: this.score, sector: this.sectorIdx + 1 };
    const local = this._readLocalScores();
    local.push(entry);
    local.sort((a, b) => b.score - a.score);
    this._writeLocalScores(local.slice(0, 10));

    try {
      const res = await fetch('/api/scores/core-breaker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });
      if (res.ok) {
        const body = await res.json();
        if (Array.isArray(body.scores)) {
          this._renderLeaderboard(body.scores);
          return;
        }
      }
    } catch {
      // Fallback already saved locally
    }
    this._renderLeaderboard(local.slice(0, 10));
  }

  _readLocalScores() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _writeLocalScores(list) {
    try {
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  _renderLeaderboard(scores) {
    this.dom.lbList.innerHTML = '';
    if (!scores || scores.length === 0) {
      this.dom.lbList.innerHTML = '<li><span style="color:#94a3b8">No scores yet — claim #1!</span></li>';
      return;
    }
    scores.slice(0, 8).forEach((s, idx) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = `#${idx + 1}`;
      left.append(rank, document.createTextNode(s.name || 'Pilot'));
      const right = document.createElement('strong');
      right.textContent = String(s.score || 0);
      li.append(left, right);
      this.dom.lbList.appendChild(li);
    });
  }

  // Visual effects helpers
  _emitBurst(x, y, color, count = 12, speed = 160) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: 1.7 + Math.random() * 1.4, size: 2 + Math.random() * 2.5, color,
      });
    }
    if (this.particles.length > 360) this.particles.splice(0, this.particles.length - 360);
  }

  _emitRipple(x, y, color, maxR = 64) {
    this.ripples.push({ x, y, r: 8, maxR, life: 1, color });
    if (this.ripples.length > 36) this.ripples.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
    if (this.popups.length > 24) this.popups.shift();
  }

  _updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.3;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 9);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.y -= 28 * dt;
      p.life -= dt * 1.5;
      if (p.life <= 0) this.popups.splice(i, 1);
    }
  }

  // Rendering
  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Space backdrop & stars
    ctx.clearRect(0, 0, this.viewW, this.viewH);
    for (const s of this.stars) {
      const tw = 0.65 + 0.35 * Math.sin(this.time * s.sp + s.ph);
      ctx.fillStyle = `rgba(219, 234, 254, ${s.a * tw})`;
      ctx.beginPath();
      ctx.arc(s.x * this.viewW, s.y * this.viewH, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;

    ctx.translate(this.offsetX + sx, this.offsetY + sy);
    ctx.scale(this.scale, this.scale);

    // Outer containment rim
    const bgGlow = ctx.createRadialGradient(CX, CY, 16, CX, CY, RIM_R + 20);
    bgGlow.addColorStop(0, this.gravity > 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(192, 132, 252, 0.08)');
    bgGlow.addColorStop(0.7, 'rgba(14, 23, 42, 0.18)');
    bgGlow.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = bgGlow;
    ctx.beginPath();
    ctx.arc(CX, CY, RIM_R + 18, 0, Math.PI * 2);
    ctx.fill();

    // Rim ring + optional 360° shield barrier
    ctx.strokeStyle = this.buffs.barrier > 0 ? '#34d399' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = this.buffs.barrier > 0 ? 3.5 : 1.5;
    if (this.buffs.barrier <= 0) ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(CX, CY, RIM_R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Paddle track guide
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(CX, CY, PADDLE_R, 0, Math.PI * 2);
    ctx.stroke();

    // Central gravity rings if sector has gravity
    if (this.gravity > 0) {
      for (let i = 0; i < 3; i++) {
        const cyc = ((this.time * -0.5 + i / 3) % 1 + 1) % 1;
        const rr = CORE_R + cyc * 170;
        ctx.strokeStyle = `rgba(56, 189, 248, ${Math.sin(cyc * Math.PI) * 0.26})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(CX, CY, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Central Quantum Core
    const cr = CORE_R * (1 + this.corePulse * 0.14);
    ctx.save();
    ctx.shadowColor = this.gravity > 0 ? '#38bdf8' : '#c084fc';
    ctx.shadowBlur = 18 + this.corePulse * 16;
    const cg = ctx.createRadialGradient(CX, CY, 4, CX, CY, cr);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.35, this.gravity > 0 ? '#38bdf8' : '#c084fc');
    cg.addColorStop(1, 'rgba(15, 23, 42, 0.9)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(CX, CY, cr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ripples
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.65);
      ctx.lineWidth = 2.4 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Concentric Arc Bricks
    for (const ring of this.rings) {
      for (const br of ring.bricks) {
        this._drawBrick(ctx, br, ring.angle);
      }
    }

    // Power-up capsules
    for (const pu of this.powerups) {
      const info = POWERUPS[pu.kind];
      ctx.save();
      ctx.shadowColor = info.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#090f1d';
      ctx.strokeStyle = info.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(pu.x, pu.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = info.color;
      ctx.font = '700 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(info.short, pu.x, pu.y + 0.5);
      ctx.restore();
    }

    // Curved Plasma Paddle
    this._drawPaddle(ctx);

    // Balls + trails
    for (const b of this.balls) {
      const bColor = this.buffs.plasma > 0 ? '#f472b6' : '#38bdf8';
      if (b.docked) {
        // Dotted inward aim vector
        const inA = this.paddleAngle + Math.PI + 0.14;
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x + Math.cos(inA) * 95, b.y + Math.sin(inA) * 95);
        ctx.stroke();
        ctx.restore();
      } else if (b.trail.length > 1) {
        for (let i = 1; i < b.trail.length; i++) {
          const f = i / b.trail.length;
          ctx.strokeStyle = bColor;
          ctx.globalAlpha = f * f * 0.55;
          ctx.lineWidth = Math.max(1.5, BALL_R * 1.6 * f);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(b.trail[i - 1].x, b.trail[i - 1].y);
          ctx.lineTo(b.trail[i].x, b.trail[i].y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.shadowColor = bColor;
      ctx.shadowBlur = 16;
      ctx.fillStyle = bColor;
      ctx.beginPath();
      ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, BALL_R * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Particles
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

    // Floating score popups
    ctx.font = '700 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  _drawBrick(ctx, br, ringAngle) {
    const a1 = br.baseStart + ringAngle;
    const a2 = br.baseEnd + ringAngle;
    const rMid = (br.rInner + br.rOuter) / 2;
    const thick = br.rOuter - br.rInner;

    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, rMid, a1, a2);
    ctx.lineWidth = thick;
    ctx.lineCap = 'butt';

    if (br.kind === 'shield') {
      ctx.strokeStyle = br.hitFlash > 0 ? '#cbd5e1' : '#334155';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(CX, CY, br.rOuter - 1, a1, a2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const pulse = br.kind === 'bomb' ? 0.72 + 0.28 * Math.sin(this.time * 8) : 1;
    ctx.shadowColor = br.color;
    ctx.shadowBlur = br.kind === 'bomb' ? 16 * pulse : 8 + br.hitFlash * 12;
    ctx.strokeStyle = br.hitFlash > 0.2 ? '#ffffff' : br.color;
    ctx.globalAlpha = br.kind === 'armor' ? 0.92 : 0.84 * pulse;
    ctx.stroke();

    // Inner bright highlight rim
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(CX, CY, br.rOuter - 2.5, a1 + 0.015, a2 - 0.015);
    ctx.stroke();

    // Armor HP pips or bomb core dot
    if (br.kind === 'armor' || br.kind === 'bomb') {
      const aMid = (a1 + a2) / 2;
      const mx = CX + Math.cos(aMid) * rMid;
      const my = CY + Math.sin(aMid) * rMid;
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = '#060a15';
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(br.kind === 'bomb' ? '✦' : String(br.hp), mx, my + 0.5);
    }

    ctx.restore();
  }

  _drawPaddle(ctx) {
    const half = this._paddleHalfArc();
    const a1 = this.paddleAngle - half;
    const a2 = this.paddleAngle + half;
    const col = this.buffs.wide > 0 ? '#c084fc' : '#38bdf8';

    ctx.save();
    ctx.shadowColor = col;
    ctx.shadowBlur = 16 + this.paddleFlash * 16;
    ctx.strokeStyle = this.paddleFlash > 0.35 ? '#ffffff' : col;
    ctx.lineWidth = PADDLE_THICK;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(CX, CY, PADDLE_R, a1, a2);
    ctx.stroke();

    // Hot white center core line
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(CX, CY, PADDLE_R, a1 + 0.025, a2 - 0.025);
    ctx.stroke();
    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    if (this.state === 'playing') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 8) {
        this._fixedStep(FIXED_DT);
        this.acc -= FIXED_DT;
        steps++;
      }
    } else {
      // Gentle background ring spin on title/overlay screens!
      this.time += dt;
      for (const ring of this.rings) {
        ring.angle = wrapAngle(ring.angle + ring.rotSpeed * 0.4 * dt);
      }
    }

    this._updateEffects(dt);
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__coreBreaker = new CoreBreakerGame();
});
