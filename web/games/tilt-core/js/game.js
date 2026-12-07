// Tilt Core — Phone Gyroscope Neon Labyrinth Engine & Zero-shadowBlur 60 FPS Renderer.
// Supports iOS 13+ DeviceOrientationEvent.requestPermission(), 1-tap ergonomic Zero-Tilt
// calibration, Android DeviceOrientation, and drag/keyboard fallback on desktop.

import { TiltAudio } from './audio.js';
import { BOARD_W, BOARD_H, LEVELS, getLevel } from './levels.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('tilt-core');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:tilt-core';
const BALL_R = 14;
const FIXED_DT = 1 / 120;
const WALL_PAD = 18;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function haptic(ms) {
  try {
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch { /* ignore */ }
}

class TiltCoreGame {
  constructor() {
    this.canvas = document.getElementById('tilt-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new TiltAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.viewW = BOARD_W;
    this.viewH = BOARD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.state = 'title'; // 'title' | 'playing' | 'pit_respawn' | 'warp_clear' | 'gameover'
    this.levelIdx = 0;
    this.score = 0;
    this.lives = 3;
    this.totalShards = 0;
    this.sectorTime = 0;
    this.scoreSubmitted = false;
    this.runStartMs = 0;

    // Sensor & ergonomic tilt calibration
    this.gyroActive = false;
    this.rawBeta = 0;
    this.rawGamma = 0;
    this.baseBeta = null;
    this.baseGamma = null;
    this.tiltX = 0; // -1..1
    this.tiltY = 0; // -1..1

    // Fallback drag / keyboard controls
    this.dragAnchor = null;
    this.keys = new Set();

    // Active level runtime state
    this.level = null;
    this.shards = [];
    this.switches = [];
    this.openGates = new Set();
    this.ball = { x: 80, y: 80, vx: 0, vy: 0, trail: [] };
    this.pitTarget = null;
    this.animTimer = 0;

    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.shake = 0;
    this.time = 0;
    this.acc = 0;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._loadLevel(0);
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudLevel: document.getElementById('hud-level'),
      hudScore: document.getElementById('hud-score'),
      hudLives: document.getElementById('hud-lives'),
      btnCalibrate: document.getElementById('btn-calibrate'),
      btnMute: document.getElementById('btn-mute'),
      sensorPill: document.getElementById('sensor-pill'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statSector: document.getElementById('stat-sector'),
      statShards: document.getElementById('stat-shards'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(260, rect.width);
    this.viewH = Math.max(260, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 10;
    this.scale = Math.min((this.viewW - pad * 2) / BOARD_W, (this.viewH - pad * 2) / BOARD_H);
    this.offsetX = (this.viewW - BOARD_W * this.scale) / 2;
    this.offsetY = (this.viewH - BOARD_H * this.scale) / 2;
  }

  async _enableGyro() {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this._setSensorLabel('DRAG OR ARROW KEYS TO TILT');
      return;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          this._setSensorLabel('GYRO DENIED · DRAG TO TILT');
          return;
        }
      }
    } catch {
      this._setSensorLabel('DRAG OR ARROW KEYS TO TILT');
      return;
    }

    if (!this._gyroBound) {
      this._gyroBound = true;
      window.addEventListener('deviceorientation', (e) => {
        if (e.beta == null || e.gamma == null) return;
        this.rawBeta = e.beta;
        this.rawGamma = e.gamma;
        if (!this.gyroActive) {
          this.gyroActive = true;
          this.baseBeta = e.beta;
          this.baseGamma = e.gamma;
          this._setSensorLabel('GYRO ACTIVE · TAP ⌖ ZERO TO RE-CENTER');
        }
      }, true);
    }
    this.baseBeta = null;
    this.baseGamma = null;
  }

  _zeroTilt() {
    if (this.gyroActive) {
      this.baseBeta = this.rawBeta;
      this.baseGamma = this.rawGamma;
      this._setSensorLabel('⌖ ZERO CALIBRATED TO CURRENT GRIP');
      haptic(12);
    } else {
      this._setSensorLabel('DRAG BOARD OR USE ARROW KEYS');
    }
  }

  _setSensorLabel(txt) {
    if (this.dom.sensorPill) this.dom.sensorPill.textContent = txt;
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.dom.btnStart.addEventListener('click', async () => {
      this.audio.unlock();
      await this._enableGyro();
      this._startRun();
    });

    this.dom.btnCalibrate.addEventListener('click', () => {
      this.audio.unlock();
      this._zeroTilt();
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

    // Touch-drag fallback tilt joystick (works seamlessly on desktop or without gyro)
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.dragAnchor = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragAnchor) return;
      this.dragAnchor.dx = clamp((e.clientX - this.dragAnchor.x) / 75, -1, 1);
      this.dragAnchor.dy = clamp((e.clientY - this.dragAnchor.y) / 75, -1, 1);
    });
    const clearDrag = () => { this.dragAnchor = null; };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(e.key)) {
        e.preventDefault();
        this.keys.add(e.key.toLowerCase());
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
  }

  _startRun() {
    this.levelIdx = 0;
    this.score = 0;
    this.lives = 3;
    this.totalShards = 0;
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    this.runStartMs = performance.now();
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.dom.overlay.classList.add('hidden');
    this._loadLevel(0);
    this.state = 'playing';
    trackEvent('tilt-core', 'start');
  }

  _loadLevel(idx) {
    this.levelIdx = idx;
    this.level = getLevel(idx);
    this.sectorTime = 0;
    this.shards = this.level.shards.map((s, i) => ({ ...s, idx: i, collected: false }));
    this.switches = this.level.switches.map((sw) => ({ ...sw, triggered: false }));
    this.openGates = new Set();
    this._resetBall();
    this._updateHud();
  }

  _resetBall() {
    this.ball = {
      x: this.level.start.x,
      y: this.level.start.y,
      vx: 0,
      vy: 0,
      trail: [],
    };
    this.pitTarget = null;
  }

  _readTiltInput() {
    let tx = 0;
    let ty = 0;

    if (this.gyroActive) {
      if (this.baseBeta === null) this.baseBeta = this.rawBeta;
      if (this.baseGamma === null) this.baseGamma = this.rawGamma;
      const dGamma = this.rawGamma - this.baseGamma;
      const dBeta = this.rawBeta - this.baseBeta;
      // Gentle deadzone + comfortable ±24° full-tilt range
      tx = Math.abs(dGamma) < 1.5 ? 0 : clamp(dGamma / 24, -1, 1);
      ty = Math.abs(dBeta) < 1.5 ? 0 : clamp(dBeta / 24, -1, 1);
    }

    if (this.dragAnchor) {
      tx = this.dragAnchor.dx;
      ty = this.dragAnchor.dy;
    }

    if (this.keys.has('arrowleft') || this.keys.has('a')) tx -= 1;
    if (this.keys.has('arrowright') || this.keys.has('d')) tx += 1;
    if (this.keys.has('arrowup') || this.keys.has('w')) ty -= 1;
    if (this.keys.has('arrowdown') || this.keys.has('s')) ty += 1;

    tx = clamp(tx, -1, 1);
    ty = clamp(ty, -1, 1);

    // Smooth low-pass filter so gyro noise stays buttery smooth
    this.tiltX += (tx - this.tiltX) * 0.25;
    this.tiltY += (ty - this.tiltY) * 0.25;
  }

  _collideCircleRect(b, rx, ry, rw, rh) {
    const cx = clamp(b.x, rx, rx + rw);
    const cy = clamp(b.y, ry, ry + rh);
    const dx = b.x - cx;
    const dy = b.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= BALL_R * BALL_R || d2 === 0) return false;
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const ny = dy / d;
    b.x = cx + nx * BALL_R;
    b.y = cy + ny * BALL_R;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      const bounce = 0.42;
      b.vx -= (1 + bounce) * vn * nx;
      b.vy -= (1 + bounce) * vn * ny;
      const impact = Math.abs(vn) / 320;
      if (impact > 0.22) {
        this.audio.playClank(impact);
        this._emitBurst(cx, cy, '#38bdf8', 5, 95 * impact);
        if (impact > 0.65) haptic(10);
      }
    }
    return true;
  }

  _fixedStep(dt) {
    this.time += dt;
    this.sectorTime += dt;
    this._readTiltInput();

    const b = this.ball;
    const accel = 940;
    b.vx += this.tiltX * accel * dt;
    b.vy += this.tiltY * accel * dt;

    // Boost pads
    for (const bp of this.level.boosts) {
      if (b.x > bp.x && b.x < bp.x + bp.w && b.y > bp.y && b.y < bp.y + bp.h) {
        b.vx += bp.fx * dt * 2.2;
        b.vy += bp.fy * dt * 2.2;
      }
    }

    // Subtle rolling drag & max speed clamp
    const damp = Math.pow(0.992, dt * 120);
    b.vx *= damp;
    b.vy *= damp;
    const spd = Math.hypot(b.vx, b.vy);
    if (spd > 560) {
      b.vx = (b.vx / spd) * 560;
      b.vy = (b.vy / spd) * 560;
    }

    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Outer neon border walls
    if (b.x < WALL_PAD + BALL_R) {
      b.x = WALL_PAD + BALL_R;
      if (b.vx < 0) { this.audio.playClank(Math.abs(b.vx) / 340); b.vx = -b.vx * 0.45; }
    } else if (b.x > BOARD_W - WALL_PAD - BALL_R) {
      b.x = BOARD_W - WALL_PAD - BALL_R;
      if (b.vx > 0) { this.audio.playClank(Math.abs(b.vx) / 340); b.vx = -b.vx * 0.45; }
    }
    if (b.y < WALL_PAD + BALL_R) {
      b.y = WALL_PAD + BALL_R;
      if (b.vy < 0) { this.audio.playClank(Math.abs(b.vy) / 340); b.vy = -b.vy * 0.45; }
    } else if (b.y > BOARD_H - WALL_PAD - BALL_R) {
      b.y = BOARD_H - WALL_PAD - BALL_R;
      if (b.vy > 0) { this.audio.playClank(Math.abs(b.vy) / 340); b.vy = -b.vy * 0.45; }
    }

    // Interior labyrinth walls + active laser gates
    for (const [wx, wy, ww, wh] of this.level.walls) {
      this._collideCircleRect(b, wx, wy, ww, wh);
    }
    for (const g of this.level.gates) {
      if (!this.openGates.has(g.id)) {
        this._collideCircleRect(b, g.x, g.y, g.w, g.h);
      }
    }

    // Spring Bumpers
    for (const bmp of this.level.bumpers) {
      const dx = b.x - bmp.x;
      const dy = b.y - bmp.y;
      const minD = bmp.r + BALL_R;
      const d = Math.hypot(dx, dy);
      if (d < minD && d > 0.01) {
        const nx = dx / d;
        const ny = dy / d;
        b.x = bmp.x + nx * minD;
        b.y = bmp.y + ny * minD;
        b.vx = nx * 360;
        b.vy = ny * 360;
        this.audio.playBumper();
        haptic(18);
        this._emitRipple(bmp.x, bmp.y, '#f472b6', bmp.r * 2.2);
        this._emitBurst(bmp.x + nx * bmp.r, bmp.y + ny * bmp.r, '#f472b6', 10, 160);
      }
    }

    // Pressure Switches -> deactivate Laser Gates
    for (const sw of this.switches) {
      if (sw.triggered) continue;
      if (Math.hypot(b.x - sw.x, b.y - sw.y) < sw.r + BALL_R * 0.5) {
        sw.triggered = true;
        this.openGates.add(sw.id);
        this.score += 200;
        this.audio.playSwitch();
        haptic(20);
        this._emitRipple(sw.x, sw.y, '#2dd4bf', 60);
        this._addPopup(sw.x, sw.y - 18, 'GATE OPEN +200', '#2dd4bf');
        this._updateHud();
      }
    }

    // Data Shards
    for (const sh of this.shards) {
      if (sh.collected) continue;
      if (Math.hypot(b.x - sh.x, b.y - sh.y) < BALL_R + 15) {
        sh.collected = true;
        this.totalShards++;
        this.score += 250;
        this.audio.playShard(this.totalShards);
        haptic(12);
        this._emitBurst(sh.x, sh.y, '#facc15', 14, 155);
        this._emitRipple(sh.x, sh.y, '#facc15', 42);
        this._addPopup(sh.x, sh.y - 14, '+250 ★', '#facc15');
        this._updateHud();
      }
    }

    // Void Pits (subtle rim pull + fall into pit!)
    for (const pit of this.level.pits) {
      const dx = pit.x - b.x;
      const dy = pit.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d < pit.r + BALL_R * 1.15 && d > 1) {
        // Gentle rim gravity edge
        const pull = (1 - d / (pit.r + BALL_R * 1.15)) * 420;
        b.vx += (dx / d) * pull * dt;
        b.vy += (dy / d) * pull * dt;
      }
      if (d < pit.r * 0.72) {
        this._fallInPit(pit);
        return;
      }
    }

    // Warp Goal Vortex
    const goal = this.level.goal;
    if (Math.hypot(b.x - goal.x, b.y - goal.y) < 26) {
      this._clearSector();
      return;
    }

    // Trail
    const last = b.trail[b.trail.length - 1];
    if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 5) {
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 16) b.trail.shift();
    }
  }

  _fallInPit(pit) {
    this.lives--;
    this.state = 'pit_respawn';
    this.pitTarget = pit;
    this.animTimer = 0.65;
    this.shake = 10;
    this.audio.playPitFall();
    haptic([25, 30, 35]);
    this._emitRipple(pit.x, pit.y, '#fb7185', 56);
    this._emitBurst(pit.x, pit.y, '#fb7185', 16, 150);
    this._updateHud();
  }

  _clearSector() {
    this.state = 'warp_clear';
    this.animTimer = 0.85;
    const allShards = this.shards.every((s) => s.collected);
    const speedBonus = Math.max(100, Math.round(900 - this.sectorTime * 22));
    const shardBonus = allShards ? 600 : 0;
    const total = 400 + speedBonus + shardBonus;
    this.score += total;
    this.audio.playWarpClear();
    haptic([15, 25, 30]);
    this._emitRipple(this.level.goal.x, this.level.goal.y, '#2dd4bf', 88);
    this._emitBurst(this.level.goal.x, this.level.goal.y, '#2dd4bf', 24, 210);
    this._addPopup(this.level.goal.x, this.level.goal.y - 24, allShards ? `ALL SHARDS! +${total}` : `SECTOR CLEAR +${total}`, '#2dd4bf');
    this._updateHud();
  }

  _gameOver() {
    this.state = 'gameover';
    trackEvent('tilt-core', 'gameover', {
      score: this.score,
      sector: this.levelIdx + 1,
      durationMs: performance.now() - this.runStartMs,
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = `SECTOR ${this.levelIdx + 1} · ${this.level.name.toUpperCase()}`;
    this.dom.ovTitle.textContent = 'CORE LOST!';
    this.dom.ovDesc.textContent = `You rolled through Sector ${this.levelIdx + 1} collecting ${this.totalShards} Data Shards.`;
    this.dom.statScore.textContent = this.score.toLocaleString();
    this.dom.statSector.textContent = String(this.levelIdx + 1);
    this.dom.statShards.textContent = String(this.totalShards);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Roll Again';
    this.dom.overlay.classList.remove('hidden');
  }

  _updateHud() {
    this.dom.hudLevel.textContent = this.levelIdx < LEVELS.length ? `${this.levelIdx + 1}/${LEVELS.length}` : `${this.levelIdx + 1} ∞`;
    this.dom.hudScore.textContent = this.score.toLocaleString();
    this.dom.hudLives.textContent = `${this.lives}♥`;
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/tilt-core', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No labyrinth runs logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'tilt-core',
      name,
      score: this.score,
      sector: this.levelIdx + 1,
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${s.score}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.1, size: 2.2 + Math.random() * 2.2, color });
    }
    if (this.particles.length > 160) this.particles.splice(0, this.particles.length - 160);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 6, maxR, life: 1, color });
    if (this.ripples.length > 24) this.ripples.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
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

    // Floating Neon Labyrinth Board Slab (subtle dynamic tilt shading!)
    ctx.fillStyle = '#070e1f';
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(WALL_PAD, WALL_PAD, BOARD_W - WALL_PAD * 2, BOARD_H - WALL_PAD * 2, 16);
    ctx.fill();
    ctx.stroke();

    // Subtle blueprint grid shifted slightly by board tilt for 3D parallax feel!
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.07)';
    ctx.lineWidth = 1;
    const px = this.tiltX * 5;
    const py = this.tiltY * 5;
    for (let x = WALL_PAD + 44; x < BOARD_W - WALL_PAD; x += 44) {
      ctx.beginPath(); ctx.moveTo(x + px, WALL_PAD); ctx.lineTo(x + px, BOARD_H - WALL_PAD); ctx.stroke();
    }
    for (let y = WALL_PAD + 44; y < BOARD_H - WALL_PAD; y += 44) {
      ctx.beginPath(); ctx.moveTo(WALL_PAD, y + py); ctx.lineTo(BOARD_W - WALL_PAD, y + py); ctx.stroke();
    }

    // Boost Pads
    for (const bp of this.level.boosts) {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(bp.x, bp.y, bp.w, bp.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '800 18px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const arrow = Math.abs(bp.fx) > Math.abs(bp.fy) ? (bp.fx > 0 ? '»' : '«') : (bp.fy > 0 ? '⌄' : '⌃');
      ctx.fillText(arrow, bp.x + bp.w / 2, bp.y + bp.h / 2);
    }

    // Void Pits (dark swirling vortex holes)
    for (const pit of this.level.pits) {
      ctx.fillStyle = 'rgba(251, 113, 133, 0.14)';
      ctx.beginPath(); ctx.arc(pit.x, pit.y, pit.r + 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#020308';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(pit.x, pit.y, pit.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Swirling rim arc
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pit.x, pit.y, pit.r * 0.58, this.time * 3, this.time * 3 + 2.4);
      ctx.stroke();
    }

    // Pressure Switches
    for (const sw of this.switches) {
      ctx.fillStyle = sw.triggered ? 'rgba(52, 211, 153, 0.28)' : 'rgba(56, 189, 248, 0.18)';
      ctx.strokeStyle = sw.triggered ? '#34d399' : '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sw.triggered ? 'OPEN' : 'KEY', sw.x, sw.y);
    }

    // Warp Goal Vortex
    const g = this.level.goal;
    ctx.fillStyle = 'rgba(45, 212, 191, 0.2)';
    ctx.beginPath(); ctx.arc(g.x, g.y, 32 + Math.sin(this.time * 5) * 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(g.x, g.y, 24, this.time * 2.5, this.time * 2.5 + Math.PI * 1.45); ctx.stroke();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(g.x, g.y, 14, -this.time * 4, -this.time * 4 + Math.PI * 1.2); ctx.stroke();

    // Labyrinth Walls
    for (const [wx, wy, ww, wh] of this.level.walls) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(wx, wy, ww, wh, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Active Laser Gates
    for (const gt of this.level.gates) {
      if (this.openGates.has(gt.id)) continue;
      ctx.fillStyle = 'rgba(244, 63, 94, 0.35)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(gt.x, gt.y, gt.w, gt.h, 5);
      ctx.fill();
      ctx.stroke();
    }

    // Spring Bumpers
    for (const bmp of this.level.bumpers) {
      ctx.fillStyle = 'rgba(244, 114, 182, 0.24)';
      ctx.beginPath(); ctx.arc(bmp.x, bmp.y, bmp.r + 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#18102a';
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(bmp.x, bmp.y, bmp.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Golden Data Shards
    for (const sh of this.shards) {
      if (sh.collected) continue;
      const pulse = 1 + Math.sin(this.time * 6 + sh.idx) * 0.14;
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(this.time * 2.2 + sh.idx);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(8, 0); ctx.lineTo(0, 10); ctx.lineTo(-8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Plasma Marble Trail & Orb
    const b = this.ball;
    const shrink = this.state === 'pit_respawn' ? Math.max(0.15, this.animTimer / 0.65) : (this.state === 'warp_clear' ? Math.max(0.15, this.animTimer / 0.85) : 1);
    if (b.trail.length > 1) {
      for (let i = 1; i < b.trail.length; i++) {
        const f = i / b.trail.length;
        ctx.strokeStyle = '#2dd4bf';
        ctx.globalAlpha = f * 0.42 * shrink;
        ctx.lineWidth = BALL_R * 1.2 * f;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.trail[i - 1].x, b.trail[i - 1].y);
        ctx.lineTo(b.trail[i].x, b.trail[i].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = 'rgba(45, 212, 191, 0.28)';
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R * 1.5 * shrink, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2dd4bf';
    ctx.beginPath(); ctx.arc(b.x, b.y, BALL_R * shrink, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(b.x - 3 * shrink, b.y - 3 * shrink, BALL_R * 0.45 * shrink, 0, Math.PI * 2); ctx.fill();

    // Ripples & Particles
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.75);
      ctx.lineWidth = 2.4 * r.life;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2); ctx.fill();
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

    // Live Gyro Bubble Level Indicator (top-right inside board frame)
    const gx = BOARD_W - 48;
    const gy = 48;
    ctx.fillStyle = 'rgba(5, 8, 17, 0.75)';
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(gx, gy, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2dd4bf';
    ctx.beginPath(); ctx.arc(gx + this.tiltX * 11, gy + this.tiltY * 11, 5, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);

    if (this.state === 'playing') {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 8) {
        this._fixedStep(FIXED_DT);
        this.acc -= FIXED_DT;
        steps++;
        if (this.state !== 'playing') break;
      }
    } else if (this.state === 'pit_respawn') {
      this.time += dt;
      this.animTimer -= dt;
      if (this.pitTarget) {
        this.ball.x += (this.pitTarget.x - this.ball.x) * Math.min(1, dt * 10);
        this.ball.y += (this.pitTarget.y - this.ball.y) * Math.min(1, dt * 10);
      }
      if (this.animTimer <= 0) {
        if (this.lives <= 0) this._gameOver();
        else { this._resetBall(); this.state = 'playing'; }
      }
    } else if (this.state === 'warp_clear') {
      this.time += dt;
      this.animTimer -= dt;
      this.ball.x += (this.level.goal.x - this.ball.x) * Math.min(1, dt * 9);
      this.ball.y += (this.level.goal.y - this.ball.y) * Math.min(1, dt * 9);
      if (this.animTimer <= 0) {
        this._loadLevel(this.levelIdx + 1);
        this.state = 'playing';
      }
    } else {
      this.time += dt;
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.5;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 10);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 26 * dt;
      pop.life -= dt * 1.4;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__tiltCore = new TiltCoreGame();
});
