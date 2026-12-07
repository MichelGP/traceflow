// Neon Pinball v2 — "Cyber Grid" Offscreen-Cached 60 FPS Renderer,
// Sweeping Overhead Wireform Ramps, Glowing Shot Arrows, Combos,
// Plunger Skill Shot, Core Shields -> 3-Ball Multiball + Jackpots & DMD Callouts.

import { TABLE_W, TABLE_H, PLUNGER } from './table.js';
import { PinballPhysics } from './physics.js';
import { PinballAudio } from './audio.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';

initGameTelemetry('neon-pinball');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-pinball';
const MULT_STEPS = [1, 2, 3, 5, 8];
const EXTRA_BALL_THRESHOLD = 35000;

class NeonPinballGame {
  constructor() {
    this.dom = {
      canvas: document.getElementById('pinball-canvas'),
      hudScore: document.getElementById('hud-score'),
      hudBall: document.getElementById('hud-ball'),
      hudMult: document.getElementById('hud-mult'),
      btnMute: document.getElementById('btn-mute'),
      dmdText: document.getElementById('dmd-text'),
      ledSave: document.getElementById('led-save'),
      ledKick: document.getElementById('led-kick'),
      ledCore: document.getElementById('led-core'),
      ledMulti: document.getElementById('led-multi'),
      bannerToast: document.getElementById('banner-toast'),
      btnFlipL: document.getElementById('btn-flip-l'),
      btnFlipR: document.getElementById('btn-flip-r'),
      btnLaunch: document.getElementById('btn-launch'),
      btnNudge: document.getElementById('btn-nudge'),

      overlay: document.getElementById('overlay'),
      ovTitle: document.getElementById('ov-title'),
      ovSub: document.getElementById('ov-sub'),
      ovRules: document.getElementById('ov-rules'),
      ovSummary: document.getElementById('ov-summary'),
      finalScore: document.getElementById('final-score'),
      finalMult: document.getElementById('final-mult'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbList: document.getElementById('lb-list'),
      btnStart: document.getElementById('btn-start'),
    };

    this.ctx = this.dom.canvas.getContext('2d');
    this.audio = new PinballAudio();
    this.physics = new PinballPhysics((ev, data) => this._onPhysicsEvent(ev, data));

    this.tableCache = document.createElement('canvas');
    this.dpr = 1;

    this.running = false;
    this.score = 0;
    this.ballNum = 1;
    this.maxBalls = 3;
    this.extraBallAwarded = false;
    this.multIdx = 0;
    this.peakMult = 1;
    this.ballBonus = 0;
    this.ballSaveTimer = 0;
    this.bumperCombo = 0;
    this.bumperComboTimer = 0;
    this.rampCombo = 0;
    this.rampComboTimer = 0;
    this.lastRampId = '';
    this.startedAt = 0;
    this.scoreSubmitted = false;

    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.nudgeShakeX = 0;
    this.nudgeShakeY = 0;
    this.toastTimer = null;

    this.chargingLaunch = false;
    this.plungerDragId = null;
    this.plungerDragStartY = 0;
    this.touchPointers = new Map();

    this._bindControls();
    this._resize();
    if (typeof ResizeObserver !== 'undefined' && this.dom.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.dom.canvas.parentElement);
    }
    window.addEventListener('resize', () => this._resize());
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._refreshLeaderboard();

    this._lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _resize() {
    const rect = this.dom.canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width));
    const h = Math.max(360, Math.round(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.dom.canvas.width = Math.round(w * this.dpr);
    this.dom.canvas.height = Math.round(h * this.dpr);
    this._buildTableCache();
  }

  _buildTableCache() {
    const cw = this.dom.canvas.width;
    const ch = this.dom.canvas.height;
    this.tableCache.width = cw;
    this.tableCache.height = ch;
    const g = this.tableCache.getContext('2d');
    const sx = cw / TABLE_W;
    const sy = ch / TABLE_H;

    g.save();
    g.scale(sx, sy);

    // 1. Deep midnight cabinet floor
    g.fillStyle = '#060a16';
    g.fillRect(0, 0, TABLE_W, TABLE_H);

    // Subtle cyberpunk synth grid
    g.strokeStyle = 'rgba(56, 189, 248, 0.065)';
    g.lineWidth = 1;
    for (let x = 28; x < 376; x += 28) {
      g.beginPath(); g.moveTo(x, 18); g.lineTo(x, 730); g.stroke();
    }
    for (let y = 36; y < 740; y += 32) {
      g.beginPath(); g.moveTo(16, y); g.lineTo(376, y); g.stroke();
    }

    // Center cabinet emblem ring & fan-layout lane tracks
    g.strokeStyle = 'rgba(249, 115, 22, 0.14)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(196, 482, 54, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(196, 482, 34, 0, Math.PI * 2);
    g.stroke();

    // Shooter lane shaded bay
    g.fillStyle = 'rgba(15, 23, 42, 0.68)';
    g.fillRect(PLUNGER.laneLeft, 178, PLUNGER.laneRight - PLUNGER.laneLeft, 570);

    // Slingshot solid neon triangles
    const drawSlingBody = (pts, fill, stroke) => {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      g.lineTo(pts[1][0], pts[1][1]);
      g.lineTo(pts[2][0], pts[2][1]);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = stroke;
      g.lineWidth = 2.2;
      g.stroke();
    };
    drawSlingBody([[82, 538], [82, 604], [128, 624]], 'rgba(244, 114, 182, 0.14)', 'rgba(244, 114, 182, 0.55)');
    drawSlingBody([[310, 538], [310, 604], [264, 624]], 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.55)');

    // Static Walls & Rails (layered soft outer glow + crisp core, zero shadowBlur)
    for (const seg of this.physics.table.walls) {
      const col = seg.kind === 'rail' ? '#22d3ee' : (seg.kind === 'sling-back' ? '#94a3b8' : '#fb923c');
      g.strokeStyle = seg.kind === 'rail' ? 'rgba(34, 211, 238, 0.22)' : 'rgba(251, 146, 60, 0.2)';
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(seg.x1, seg.y1);
      g.lineTo(seg.x2, seg.y2);
      g.stroke();

      g.strokeStyle = col;
      g.lineWidth = 2.8;
      g.beginPath();
      g.moveTo(seg.x1, seg.y1);
      g.lineTo(seg.x2, seg.y2);
      g.stroke();
    }

    // Rounded posts
    for (const p of this.physics.table.posts) {
      g.fillStyle = '#0f172a';
      g.strokeStyle = '#7dd3fc';
      g.lineWidth = 1.8;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // One-way gate bar
    const gate = this.physics.table.oneWayGate;
    g.save();
    g.strokeStyle = 'rgba(250, 204, 21, 0.5)';
    g.lineWidth = 2;
    g.setLineDash([5, 5]);
    g.beginPath();
    g.moveTo(gate.x1, gate.y1);
    g.lineTo(gate.x2, gate.y2);
    g.stroke();
    g.restore();

    // Painted playfield labels
    g.fillStyle = 'rgba(148, 163, 184, 0.55)';
    g.font = '900 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.textAlign = 'center';
    g.fillText('ORBIT', 36, 232);
    g.fillText('L-RAMP', 93, 412);
    g.fillText('CORE', 196, 378);
    g.fillText('R-RAMP', 279, 418);
    g.fillText('KICK', 32, 594);
    g.fillText('PULL', 391, 650);

    g.restore();
  }

  _bindControls() {
    this.dom.btnMute.addEventListener('click', () => {
      this.audio.muted = !this.audio.muted;
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
      if (!this.audio.muted) this.audio.unlock();
    });

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      this._startGame();
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    const bindFlipPad = (btn, side) => {
      const down = (e) => {
        e.preventDefault();
        this.audio.unlock();
        if (!this.running) return;
        this.physics.setFlipper(side, true);
        btn.classList.add('pressed');
      };
      const up = (e) => {
        e.preventDefault();
        this.physics.setFlipper(side, false);
        btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    };
    bindFlipPad(this.dom.btnFlipL, 'left');
    bindFlipPad(this.dom.btnFlipR, 'right');

    const startCharge = (e) => {
      e.preventDefault();
      this.audio.unlock();
      if (!this.running) return;
      this.chargingLaunch = true;
      this.physics.plungerPulling = true;
      this.dom.btnLaunch.classList.add('charging');
    };
    const endCharge = (e) => {
      e.preventDefault();
      if (!this.chargingLaunch) return;
      this.chargingLaunch = false;
      this.dom.btnLaunch.classList.remove('charging');
      this.physics.releasePlunger();
    };
    this.dom.btnLaunch.addEventListener('pointerdown', startCharge);
    this.dom.btnLaunch.addEventListener('pointerup', endCharge);
    this.dom.btnLaunch.addEventListener('pointercancel', endCharge);

    this.dom.btnNudge.addEventListener('click', () => {
      this.audio.unlock();
      if (!this.running) return;
      this._doNudge((Math.random() - 0.5) * 1.4, -1);
    });

    const canvas = this.dom.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.unlock();
      if (!this.running) return;
      const rect = canvas.getBoundingClientRect();
      const tx = ((e.clientX - rect.left) / rect.width) * TABLE_W;
      const ty = ((e.clientY - rect.top) / rect.height) * TABLE_H;

      if (tx >= PLUNGER.laneLeft - 14 && ty >= 470 && this.physics.hasBallInLane()) {
        this.plungerDragId = e.pointerId;
        this.plungerDragStartY = e.clientY;
        this.physics.plungerPulling = true;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        return;
      }

      const side = tx < 196 ? 'left' : 'right';
      this.touchPointers.set(e.pointerId, side);
      this.physics.setFlipper(side, true);
      (side === 'left' ? this.dom.btnFlipL : this.dom.btnFlipR).classList.add('pressed');
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.plungerDragId === e.pointerId) {
        const dy = Math.max(0, e.clientY - this.plungerDragStartY);
        this.physics.plungerPull = Math.min(1, dy / 90);
      }
    });

    const releaseCanvasPointer = (e) => {
      if (this.plungerDragId === e.pointerId) {
        this.plungerDragId = null;
        this.physics.releasePlunger();
        return;
      }
      const side = this.touchPointers.get(e.pointerId);
      if (side) {
        this.touchPointers.delete(e.pointerId);
        const stillHeld = Array.from(this.touchPointers.values()).includes(side);
        if (!stillHeld) {
          this.physics.setFlipper(side, false);
          (side === 'left' ? this.dom.btnFlipL : this.dom.btnFlipR).classList.remove('pressed');
        }
      }
    };
    canvas.addEventListener('pointerup', releaseCanvasPointer);
    canvas.addEventListener('pointercancel', releaseCanvasPointer);

    window.addEventListener('keydown', (e) => {
      if (!this.running) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a' || k === 'z') {
        e.preventDefault();
        this.physics.setFlipper('left', true);
        this.dom.btnFlipL.classList.add('pressed');
      } else if (k === 'arrowright' || k === 'd' || k === '/') {
        e.preventDefault();
        this.physics.setFlipper('right', true);
        this.dom.btnFlipR.classList.add('pressed');
      } else if (k === ' ' || k === 'arrowdown' || k === 's') {
        e.preventDefault();
        if (!this.chargingLaunch) {
          this.chargingLaunch = true;
          this.physics.plungerPulling = true;
          this.dom.btnLaunch.classList.add('charging');
        }
      } else if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        if (!e.repeat) this._doNudge(0, -1);
      }
    });

    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a' || k === 'z') {
        this.physics.setFlipper('left', false);
        this.dom.btnFlipL.classList.remove('pressed');
      } else if (k === 'arrowright' || k === 'd' || k === '/') {
        this.physics.setFlipper('right', false);
        this.dom.btnFlipR.classList.remove('pressed');
      } else if (k === ' ' || k === 'arrowdown' || k === 's') {
        if (this.chargingLaunch) {
          this.chargingLaunch = false;
          this.dom.btnLaunch.classList.remove('charging');
          this.physics.releasePlunger();
        }
      }
    });
  }

  _startGame() {
    this.score = 0;
    this.ballNum = 1;
    this.maxBalls = 3;
    this.extraBallAwarded = false;
    this.multIdx = 0;
    this.peakMult = 1;
    this.ballBonus = 0;
    this.ballSaveTimer = 0;
    this.bumperCombo = 0;
    this.bumperComboTimer = 0;
    this.rampCombo = 0;
    this.rampComboTimer = 0;
    this.lastRampId = '';
    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);

    this.physics.resetTable();
    this.physics.spawnBallInLane();
    this.running = true;
    this.startedAt = performance.now();
    this.dom.overlay.classList.add('hidden');
    this._updateHud();
    this._setDmd('BALL 1 · FLIP TO AIM SKILL SHOT & PULL PLUNGER!');
    trackEvent('neon-pinball', 'start');
  }

  _currentMult() {
    const base = MULT_STEPS[Math.min(this.multIdx, MULT_STEPS.length - 1)];
    return this.physics.balls.length > 1 ? base * 2 : base;
  }

  _setDmd(msg) {
    if (this.dom.dmdText) this.dom.dmdText.textContent = msg;
  }

  _addPoints(basePts, x, y, color = '#fde047', label = null) {
    const mult = this._currentMult();
    const earned = Math.round(basePts * mult);
    this.score += earned;
    this.ballBonus += Math.round(basePts * 0.25);
    if (mult > this.peakMult) this.peakMult = mult;

    if (!this.extraBallAwarded && this.score >= EXTRA_BALL_THRESHOLD) {
      this.extraBallAwarded = true;
      this.maxBalls++;
      this._showBanner('⭐ EXTRA BALL EARNED!');
      this._setDmd('⭐ EXTRA BALL AWARDED AT 35,000!');
      this.audio.multiball();
    }

    if (x !== undefined && y !== undefined) {
      this.popups.push({ x, y, text: label || `+${earned}`, color, life: 1 });
      if (this.popups.length > 18) this.popups.shift();
    }
    this._updateHud();
  }

  _emitBurst(x, y, color, count = 12, speed = 165) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.3, size: 2 + Math.random() * 2.2, color });
    }
    if (this.particles.length > 160) this.particles.splice(0, this.particles.length - 160);
  }

  _emitRing(x, y, color, maxR = 46) {
    this.rings.push({ x, y, r: 8, maxR, life: 1, color });
    if (this.rings.length > 24) this.rings.shift();
  }

  _showBanner(msg, durMs = 1700) {
    this.dom.bannerToast.textContent = msg;
    this.dom.bannerToast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.bannerToast.classList.add('hidden'), durMs);
  }

  _doNudge(dx, dy) {
    const res = this.physics.nudge(dx, dy);
    this.nudgeShakeX = dx * 6;
    this.nudgeShakeY = dy * 6;
    if (res.tilted) {
      this.audio.tilt();
      this._showBanner('⛔ TILT! FLIPPERS LOCKED', 2600);
      this._setDmd('⛔ TILT! HANDS OFF THE CABINET!');
    } else {
      this.audio.nudge();
      this._setDmd(`⚠ WARNING ${res.warnings}/2 — EASY ON THE NUDGE!`);
    }
  }

  _onPhysicsEvent(ev, data) {
    if (!this.running) return;
    const isMulti = this.physics.balls.length > 1;

    switch (ev) {
      case 'flipper':
        this.audio.flipper();
        break;
      case 'launch':
        this.audio.launch(data.power);
        if (this.ballSaveTimer <= 0 && this.physics.balls.length === 1) {
          this.ballSaveTimer = 12.0;
          this._setDmd('BALL LAUNCHED · 12s BALL SAVE ACTIVE');
        }
        break;
      case 'ramp_enter': {
        const alternate = this.lastRampId && this.lastRampId !== data.ramp.id;
        this.rampCombo = this.rampComboTimer > 0 ? this.rampCombo + 1 : 1;
        this.rampComboTimer = 5.5;
        this.lastRampId = data.ramp.id;

        if (isMulti) {
          this.audio.jackpot();
          this._addPoints(5000, data.x, data.y - 16, '#facc15', 'JACKPOT!');
          this._emitBurst(data.x, data.y, '#facc15', 22, 220);
          this._emitRing(data.x, data.y, '#facc15', 68);
          this._showBanner(`⚡ ${data.ramp.label} JACKPOT!`);
          this._setDmd(`⚡ MULTIBALL JACKPOT +${(5000 * this._currentMult()).toLocaleString()}!`);
        } else {
          this.audio.ramp(this.rampCombo);
          const pts = 1200 * this.rampCombo + (alternate ? 600 : 0);
          const lbl = this.rampCombo > 1 ? `${this.rampCombo}× COMBO!` : data.ramp.label;
          this._addPoints(pts, data.x, data.y - 14, data.ramp.color, lbl);
          this._emitBurst(data.x, data.y, data.ramp.color, 14, 175);
          this._emitRing(data.x, data.y, data.ramp.color, 52);
          this._setDmd(this.rampCombo > 1
            ? `🔥 ${this.rampCombo}× RAMP COMBO! CHAIN OPPOSITE RAMP!`
            : `${data.ramp.label}! FEEDING FLIPPER FOR COMBO!`);
        }
        break;
      }
      case 'bumper':
        this.bumperCombo++;
        this.bumperComboTimer = 1.6;
        this.audio.bumper(this.bumperCombo);
        this._addPoints(data.bumper.points + Math.min(250, this.bumperCombo * 25), data.x, data.y - 18, data.bumper.color);
        this._emitBurst(data.x, data.y, data.bumper.color, 10, 175);
        this._emitRing(data.x, data.y, data.bumper.color, data.bumper.r + 24);
        break;
      case 'slingshot':
        this.audio.slingshot();
        this._addPoints(150, data.x, data.y, data.sling.color);
        this._emitBurst(data.x, data.y, data.sling.color, 8, 140);
        break;
      case 'drop_target':
        this.audio.target(data.bankCompleted);
        if (data.bankCompleted) {
          if (data.target.bank === 'core') {
            this._addPoints(2000, 196, 286, '#fb923c', 'CORE EXPOSED!');
            this._showBanner('🔓 CYBER CORE EXPOSED — SHOOT CENTER!');
            this._setDmd('🔓 CORE SHIELDS DOWN! LOCK 2 BALLS FOR MULTIBALL!');
            this._emitBurst(196, 290, '#fb923c', 22, 210);
          } else {
            this._addPoints(1500, data.x, data.y, '#34d399', 'KICKBACK ARMED!');
            this._setDmd('⚡ LEFT OUTLANE LASER KICKBACK ARMED!');
            this._emitBurst(data.x, data.y, '#34d399', 16, 180);
          }
        } else {
          this._addPoints(450, data.x, data.y, data.target.color);
          this._emitBurst(data.x, data.y, data.target.color, 8, 130);
        }
        break;
      case 'rollover':
        if (data.isSkill) {
          this.audio.skillShot();
          this.multIdx = Math.min(MULT_STEPS.length - 1, this.multIdx + 1);
          this._addPoints(2500, data.x, data.y + 18, '#facc15', 'SKILL SHOT!');
          this._showBanner('🎯 SKILL SHOT! +2,500 & +MULT!');
          this._setDmd('🎯 SKILL SHOT NAILS THE FLASHING LANE!');
          this._emitBurst(data.x, data.y, '#facc15', 22, 200);
          this._emitRing(data.x, data.y, '#facc15', 56);
        } else {
          this.audio.rollover(data.allLit);
          if (data.allLit) {
            this.multIdx = Math.min(MULT_STEPS.length - 1, this.multIdx + 1);
            const m = MULT_STEPS[this.multIdx];
            this._addPoints(1200, 180, 128, '#22d3ee', `${m}× MULT!`);
            this._showBanner(`🔥 TABLE MULTIPLIER ${m}×!`);
            this._setDmd(`🔥 C-Y-B COMPLETE · TABLE MULTIPLIER ${m}×!`);
            this._emitBurst(180, 112, '#22d3ee', 18, 180);
          } else {
            this._addPoints(300, data.x, data.y + 12, '#22d3ee');
          }
        }
        break;
      case 'spinner_hit':
        if (isMulti) {
          this.audio.jackpot();
          this._addPoints(3500, data.x + 20, data.y, '#38bdf8', 'ORBIT JACKPOT!');
          this._setDmd('⚡ LEFT ORBIT SPINNER JACKPOT!');
        }
        break;
      case 'spinner_tick':
        this.audio.spinnerTick();
        this._addPoints(120, data.x + 14, data.y, '#38bdf8');
        break;
      case 'kickback':
        this.audio.kickback();
        this._addPoints(750, data.x + 18, data.y - 16, '#34d399', 'SAVED!');
        this._emitBurst(data.x, data.y, '#34d399', 16, 200);
        this._emitRing(data.x, data.y, '#34d399', 46);
        this._setDmd('⚡ LASER KICKBACK SAVED THE BALL!');
        break;
      case 'core_lock':
        this.audio.target(true);
        this._emitRing(data.x, data.y, '#e879f9', 70);
        this._addPoints(2000, data.x, data.y - 18, '#e879f9', `LOCK ${data.locks}/${data.needed}`);
        if (data.locks < data.needed) {
          this._showBanner(`🔒 CORE LOCK ${data.locks}/${data.needed} — 1 MORE FOR MULTIBALL!`);
          this._setDmd(`🔒 CORE LOCKED (${data.locks}/${data.needed}) — SHOOT CORE AGAIN!`);
        }
        break;
      case 'core_bounce':
        this._addPoints(500, data.x, data.y - 14, '#fb923c', '+500');
        this._emitBurst(data.x, data.y, '#fb923c', 10, 140);
        break;
      case 'multiball':
        this.audio.multiball();
        this.ballSaveTimer = Math.max(this.ballSaveTimer, 12);
        this._addPoints(4000, data.x, data.y - 22, '#e879f9', '3× MULTIBALL!');
        this._emitBurst(data.x, data.y, '#facc15', 28, 250);
        this._emitRing(data.x, data.y, '#e879f9', 96);
        this._showBanner('⚡ 3-BALL MULTIBALL · SHOOT FLASHING RAMPS FOR JACKPOT!', 2600);
        this._setDmd('⚡ 3-BALL MULTIBALL ACTIVE! RAMPS & ORBIT = JACKPOT!');
        break;
      case 'drain':
        this._handleBallDrain(data.remaining);
        break;
    }
    this._updateHud();
  }

  _handleBallDrain(remaining) {
    if (remaining > 0) {
      this.audio.drain();
      return;
    }
    if (this.ballSaveTimer > 0 && !this.physics.tilted) {
      this.audio.ballSave();
      this.ballSaveTimer = 0;
      this.physics.spawnBallInLane();
      this.physics.releasePlunger(0.75);
      this._showBanner('🛡 BALL SAVED! AUTO-RELAUNCH!', 1800);
      this._setDmd('🛡 BALL SAVE TRIGGERED — KEEP PLAYING!');
      return;
    }

    this.audio.drain();
    if (!this.physics.tilted && this.ballBonus > 0) {
      const mult = MULT_STEPS[Math.min(this.multIdx, MULT_STEPS.length - 1)];
      const bonusTotal = this.ballBonus * mult;
      this.score += bonusTotal;
      this._showBanner(`BALL BONUS +${bonusTotal.toLocaleString()}!`, 1700);
      this._setDmd(`END OF BALL ${this.ballNum} BONUS: +${bonusTotal.toLocaleString()}!`);
    }
    this.ballBonus = 0;
    this.multIdx = 0;
    this.rampCombo = 0;

    if (this.ballNum < this.maxBalls) {
      this.ballNum++;
      this.physics.tilted = false;
      this.physics.tiltWarnings = 0;
      this.physics.table.kickback.armed = true;
      this.physics.spawnBallInLane();
      this._updateHud();
      setTimeout(() => {
        if (this.running) this._setDmd(`BALL ${this.ballNum} · FLIP FOR SKILL SHOT & LAUNCH!`);
      }, 1100);
    } else {
      this._gameOver();
    }
  }

  _gameOver() {
    this.running = false;
    const durMs = Math.round(performance.now() - this.startedAt);
    trackEvent('neon-pinball', 'gameover', { score: this.score, sector: this.peakMult, durationMs: durMs });

    this.dom.ovTitle.textContent = 'GAME OVER';
    this.dom.ovSub.textContent = `FINAL SCORE · PEAK ${this.peakMult}× MULTIPLIER`;
    this.dom.ovRules.classList.add('hidden');
    this.dom.ovSummary.classList.remove('hidden');
    this.dom.finalScore.textContent = this.score.toLocaleString();
    this.dom.finalMult.textContent = `${this.peakMult}×`;
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0);
    this.dom.btnStart.textContent = '▶ PLAY AGAIN';
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/neon-pinball', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No pinball wizards logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.score <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'neon-pinball',
      name,
      score: this.score,
      sector: this.peakMult,
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  _updateHud() {
    this.dom.hudScore.textContent = this.score.toLocaleString();
    this.dom.hudBall.textContent = `${this.ballNum} / ${this.maxBalls}`;
    this.dom.hudMult.textContent = `${this._currentMult()}×`;

    const tbl = this.physics.table;
    const isMulti = this.physics.balls.length > 1;
    const shieldsUp = tbl.dropTargets.filter((t) => t.bank === 'core' && !t.down).length;

    this.dom.ledSave.className = `led-pill${this.ballSaveTimer > 0 ? ' on-cyan' : ''}`;
    this.dom.ledSave.textContent = this.ballSaveTimer > 0 ? `SAVE ${Math.ceil(this.ballSaveTimer)}s` : 'BALL SAVE';

    this.dom.ledKick.className = `led-pill${tbl.kickback.armed ? ' on-emerald' : ''}`;

    if (tbl.core.exposed) {
      this.dom.ledCore.className = 'led-pill on-orange';
      this.dom.ledCore.textContent = `LOCK ${tbl.core.locks}/${tbl.core.locksNeeded}`;
    } else {
      this.dom.ledCore.className = 'led-pill';
      this.dom.ledCore.textContent = `SHIELDS ${shieldsUp}/3`;
    }

    this.dom.ledMulti.className = `led-pill${isMulti ? ' on-magenta' : ''}`;
    this.dom.ledMulti.textContent = isMulti ? `${this.physics.balls.length}× MULTI!` : 'MULTIBALL';
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._lastTime) * 0.001);
    this._lastTime = now;

    if (this.running) {
      if (this.chargingLaunch) {
        this.physics.plungerPull = Math.min(1, this.physics.plungerPull + dt * 1.15);
      }
      if (this.ballSaveTimer > 0) {
        const prev = Math.ceil(this.ballSaveTimer);
        this.ballSaveTimer = Math.max(0, this.ballSaveTimer - dt);
        if (Math.ceil(this.ballSaveTimer) !== prev) this._updateHud();
      }
      if (this.bumperComboTimer > 0) {
        this.bumperComboTimer -= dt;
        if (this.bumperComboTimer <= 0) this.bumperCombo = 0;
      }
      if (this.rampComboTimer > 0) {
        this.rampComboTimer -= dt;
        if (this.rampComboTimer <= 0) {
          this.rampCombo = 0;
          this.lastRampId = '';
        }
      }
      this.physics.step(dt);
    }

    this.nudgeShakeX *= Math.pow(0.001, dt);
    this.nudgeShakeY *= Math.pow(0.001, dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.95; p.vy *= 0.95;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt * 3.1;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].y -= 28 * dt;
      this.popups[i].life -= dt * 1.2;
      if (this.popups[i].life <= 0) this.popups.splice(i, 1);
    }

    this._render(now * 0.001);
    requestAnimationFrame((t) => this._loop(t));
  }

  _drawShotArrow(ctx, a, lit, pulseColor, t) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle + Math.PI / 2);
    const blink = lit ? (0.55 + 0.45 * Math.sin(t * 9)) : 0.2;
    ctx.fillStyle = lit ? pulseColor : 'rgba(148, 163, 184, 0.25)';
    ctx.globalAlpha = blink;
    // Double neon chevron pointing up the shot lane
    for (const dy of [0, -11]) {
      ctx.beginPath();
      ctx.moveTo(0, dy - 9);
      ctx.lineTo(10, dy + 4);
      ctx.lineTo(4, dy + 4);
      ctx.lineTo(0, dy - 1);
      ctx.lineTo(-4, dy + 4);
      ctx.lineTo(-10, dy + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  _drawBall(ctx, b, elevated = false) {
    for (let j = 0; j < b.trail.length; j++) {
      const pt = b.trail[j];
      if (Boolean(pt.onRamp) !== elevated) continue;
      const frac = (j + 1) / b.trail.length;
      ctx.fillStyle = b.color;
      ctx.globalAlpha = frac * 0.26;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, b.r * frac * (elevated ? 0.95 : 0.8), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const r = elevated ? b.r * 1.12 : b.r;
    if (elevated) {
      // Soft shadow beneath elevated wireform ball for authentic 3D depth
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.arc(b.x + 4, b.y + 7, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, r + 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(b.x - 3, b.y - 3, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  _render(t) {
    const ctx = this.ctx;
    const cw = this.dom.canvas.width;
    const ch = this.dom.canvas.height;
    const sx = cw / TABLE_W;
    const sy = ch / TABLE_H;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.tableCache, 0, 0);
    ctx.setTransform(sx, 0, 0, sy, this.nudgeShakeX * sx, this.nudgeShakeY * sy);

    const tbl = this.physics.table;
    const isMulti = this.physics.balls.length > 1;

    // 1. Guided Playfield Shot Arrows (pulsing toward live objectives!)
    for (const a of tbl.shotArrows) {
      let lit = false;
      let col = a.color;
      if (isMulti && (a.id === 'ramp-left' || a.id === 'ramp-right' || a.id === 'orbit')) {
        lit = true;
        col = '#facc15'; // Flashing GOLD JACKPOT arrows during Multiball!
      } else if (a.id === 'core') {
        lit = tbl.core.exposed;
        col = tbl.core.exposed ? '#e879f9' : '#fb923c';
      } else if (a.id === 'ramp-left' || a.id === 'ramp-right') {
        lit = this.rampComboTimer > 0 ? (this.lastRampId !== a.id) : true;
      } else if (a.id === 'orbit') {
        lit = !tbl.core.exposed;
      }
      this._drawShotArrow(ctx, a, lit, col, t);
    }

    // 2. Top C-Y-B Rollover LEDs (+ pulsing golden Skill Shot indicator!)
    tbl.rollovers.forEach((ro, idx) => {
      const isSkill = this.physics.skillShotActive && idx === this.physics.skillShotLaneIdx;
      const skillFlash = isSkill && Math.sin(t * 12) > 0;
      ctx.fillStyle = skillFlash
        ? 'rgba(250, 204, 21, 0.45)'
        : (ro.lit ? 'rgba(34, 211, 238, 0.34)' : 'rgba(15, 23, 42, 0.72)');
      ctx.strokeStyle = isSkill ? '#facc15' : (ro.lit ? '#22d3ee' : 'rgba(148, 163, 184, 0.36)');
      ctx.lineWidth = isSkill || ro.lit ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(ro.x, ro.y, 12.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSkill || ro.lit ? '#ffffff' : 'rgba(148, 163, 184, 0.65)';
      ctx.font = '900 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ro.label, ro.x, ro.y + 0.5);
    });

    // 3. Left Orbit Spinner Bar
    const sp = tbl.spinner;
    const bladeH = Math.max(2.5, Math.abs(Math.cos(sp.angle)) * 11);
    ctx.fillStyle = Math.abs(sp.spinSpeed) > 2 ? '#38bdf8' : 'rgba(56, 189, 248, 0.55)';
    ctx.fillRect(sp.x1 + 2, sp.cy - bladeH * 0.5, sp.x2 - sp.x1 - 4, bladeH);

    // 4. Center Cyber Core Hole (pulses magenta/gold once 3 shields are smashed!)
    const core = tbl.core;
    const cPulse = 0.65 + 0.35 * Math.sin(t * 8);
    ctx.fillStyle = '#02040a';
    ctx.beginPath();
    ctx.arc(core.x, core.y, core.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = core.exposed ? `rgba(232, 121, 249, ${cPulse})` : 'rgba(251, 146, 60, 0.45)';
    ctx.lineWidth = core.exposed ? 4 : 2;
    ctx.beginPath();
    ctx.arc(core.x, core.y, core.r + (core.exposed ? 1.5 : 0), 0, Math.PI * 2);
    ctx.stroke();
    if (core.exposed) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(core.x, core.y, core.r + 7, t * 3.5, t * 3.5 + Math.PI * 1.4);
      ctx.stroke();
    }

    // 5. Upper-Right Tri-Core Jet Bumpers
    for (const bm of tbl.bumpers) {
      const k = bm.hitTimer > 0 ? 1 + (bm.hitTimer / 0.18) * 0.22 : 1;
      const r = bm.r * k;
      ctx.fillStyle = bm.hitTimer > 0 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(56, 189, 248, 0.1)';
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r + 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bm.hitTimer > 0 ? bm.color : '#0b1328';
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r * 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Drop Targets (3 Core Shields + Side Kickback Targets)
    for (const tg of tbl.dropTargets) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = tg.down ? 'rgba(148, 163, 184, 0.18)' : tg.color;
      ctx.lineWidth = tg.down ? 2 : 6;
      ctx.beginPath();
      ctx.moveTo(tg.x1, tg.y1);
      ctx.lineTo(tg.x2, tg.y2);
      ctx.stroke();
    }

    // 7. Active Slingshots
    for (const sl of tbl.slingshots) {
      ctx.strokeStyle = sl.flash > 0 ? '#ffffff' : sl.color;
      ctx.lineWidth = sl.flash > 0 ? 5.2 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sl.x1, sl.y1);
      ctx.lineTo(sl.x2, sl.y2);
      ctx.stroke();
    }

    // 8. Left Outlane Laser Kickback Gate
    const kb = tbl.kickback;
    if (kb.armed || kb.flash > 0) {
      ctx.strokeStyle = kb.flash > 0 ? '#ffffff' : '#34d399';
      ctx.lineWidth = kb.flash > 0 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(19, kb.y);
      ctx.lineTo(45, kb.y);
      ctx.stroke();
    }

    // 9. Spring Plunger & Tension Gauge
    const pTop = PLUNGER.restY + this.physics.plungerPull * PLUNGER.maxPull;
    ctx.strokeStyle = this.physics.plungerPull > 0.1 ? '#fb923c' : '#64748b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    const coils = 7;
    const span = Math.max(8, 744 - pTop);
    for (let i = 0; i <= coils; i++) {
      const py = pTop + (span * i) / coils;
      const px = PLUNGER.x + (i % 2 === 0 ? -6.5 : 6.5);
      if (i === 0) ctx.moveTo(PLUNGER.x, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.fillStyle = this.physics.plungerPull > 0.65 ? '#f43f5e' : '#facc15';
    ctx.fillRect(PLUNGER.laneLeft + 3, pTop - 3, PLUNGER.laneRight - PLUNGER.laneLeft - 6, 7);

    // 10. Dual 72px Collinear Neon Flippers
    for (const f of [tbl.flippers.left, tbl.flippers.right]) {
      const tipX = f.px + Math.cos(f.angle) * f.length;
      const tipY = f.py + Math.sin(f.angle) * f.length;
      const col = this.physics.tilted ? '#475569' : (f.side === 'left' ? '#22d3ee' : '#fb923c');

      ctx.lineCap = 'round';
      ctx.strokeStyle = this.physics.tilted ? 'rgba(71,85,105,0.2)' : (f.side === 'left' ? 'rgba(34,211,238,0.26)' : 'rgba(251,146,60,0.26)');
      ctx.lineWidth = 19;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tipX, tipY); ctx.stroke();

      ctx.strokeStyle = '#0b1328';
      ctx.lineWidth = 13;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tipX, tipY); ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = 3.8;
      ctx.beginPath(); ctx.moveTo(f.px, f.py); ctx.lineTo(tipX, tipY); ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(f.px, f.py, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 11. Playfield-level Balls
    for (const b of this.physics.balls) {
      if (!b.onRamp) this._drawBall(ctx, b, false);
    }

    // 12. Overhead Translucent Neon Wireform Return Ramps (rendered ABOVE playfield!)
    for (const rm of tbl.ramps) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Translucent neon ribbon bed
      ctx.strokeStyle = rm.flash > 0 ? 'rgba(255, 255, 255, 0.34)' : `${rm.color}24`;
      ctx.lineWidth = 16;
      ctx.beginPath();
      rm.path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      // Glowing wireform center rail
      ctx.strokeStyle = rm.flash > 0 ? '#ffffff' : `${rm.color}95`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -t * 48;
      ctx.stroke();
      ctx.restore();
    }

    // 13. Elevated Wireform Ramp Balls (rendered ON TOP of the ramps!)
    for (const b of this.physics.balls) {
      if (b.onRamp) this._drawBall(ctx, b, true);
    }

    // 14. Localized Shockwaves, Sparks & Floating Popups
    for (const r of this.rings) {
      const rad = r.r + (1 - r.life) * (r.maxR - r.r);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.85);
      ctx.lineWidth = 2.4 * r.life + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.font = '900 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
  }
}

const bootPinball = () => {
  if (!window.__neonPinball) {
    window.__neonPinball = new NeonPinballGame();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootPinball, { once: true });
} else {
  bootPinball();
}
