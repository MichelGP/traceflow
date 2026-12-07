// Neon Pinball — Offscreen-Cached Zero-shadowBlur 60 FPS Renderer,
// Multi-Touch Flipper & Plunger Controls, 3-Ball Multiball, Ball Save & Scoreboard.

import { TABLE_W, TABLE_H, PLUNGER } from './table.js';
import { PinballPhysics } from './physics.js';
import { PinballAudio } from './audio.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';

initGameTelemetry('neon-pinball');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-pinball';
const MULT_STEPS = [1, 2, 3, 5, 8];
const EXTRA_BALL_THRESHOLD = 25000;

class NeonPinballGame {
  constructor() {
    this.dom = {
      canvas: document.getElementById('pinball-canvas'),
      hudScore: document.getElementById('hud-score'),
      hudBall: document.getElementById('hud-ball'),
      hudMult: document.getElementById('hud-mult'),
      btnMute: document.getElementById('btn-mute'),
      ledSave: document.getElementById('led-save'),
      ledKick: document.getElementById('led-kick'),
      ledVault: document.getElementById('led-vault'),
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

    // Offscreen static cabinet artwork cache (zero per-frame shadowBlur!)
    this.tableCache = document.createElement('canvas');
    this.dpr = 1;

    // Arcade game state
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
    this.startedAt = 0;
    this.scoreSubmitted = false;

    // Visual effects (localized bursts — zero screen flashes!)
    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.nudgeShakeX = 0;
    this.nudgeShakeY = 0;
    this.toastTimer = null;

    // Input state
    this.chargingLaunch = false;
    this.plungerDragId = null;
    this.plungerDragStartY = 0;
    this.touchPointers = new Map(); // pointerId -> 'left' | 'right'

    this._bindControls();
    this._resize();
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

    // Subtle cyberpunk synthwave perspective grid lines
    g.strokeStyle = 'rgba(56, 189, 248, 0.075)';
    g.lineWidth = 1;
    for (let x = 28; x < 374; x += 28) {
      g.beginPath();
      g.moveTo(x, 20);
      g.lineTo(x, 730);
      g.stroke();
    }
    for (let y = 40; y < 740; y += 32) {
      g.beginPath();
      g.moveTo(18, y);
      g.lineTo(374, y);
      g.stroke();
    }

    // Center decorative neon chevron emblem
    g.strokeStyle = 'rgba(249, 115, 22, 0.14)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(196, 480, 52, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(156, 560); g.lineTo(196, 525); g.lineTo(236, 560);
    g.moveTo(166, 580); g.lineTo(196, 552); g.lineTo(226, 580);
    g.stroke();

    // Shooter lane shaded bay
    g.fillStyle = 'rgba(15, 23, 42, 0.65)';
    g.fillRect(PLUNGER.laneLeft, 196, PLUNGER.laneRight - PLUNGER.laneLeft, 552);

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
      g.lineWidth = 2.5;
      g.stroke();
    };
    drawSlingBody([[76, 520], [76, 594], [126, 614]], 'rgba(244, 114, 182, 0.14)', 'rgba(244, 114, 182, 0.55)');
    drawSlingBody([[316, 520], [316, 594], [266, 614]], 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.55)');

    // Static Walls & Rails (layered soft outer glow + crisp core stroke, zero shadowBlur!)
    for (const seg of this.physics.table.walls) {
      if (seg.kind === 'target-back') continue;
      const col = seg.kind === 'rail' ? '#22d3ee' : (seg.kind === 'sling-back' ? '#94a3b8' : '#fb923c');
      g.strokeStyle = seg.kind === 'rail' ? 'rgba(34, 211, 238, 0.24)' : 'rgba(251, 146, 60, 0.22)';
      g.lineWidth = 8;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(seg.x1, seg.y1);
      g.lineTo(seg.x2, seg.y2);
      g.stroke();

      g.strokeStyle = col;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(seg.x1, seg.y1);
      g.lineTo(seg.x2, seg.y2);
      g.stroke();
    }

    // Rounded chrome-cyan posts
    for (const p of this.physics.table.posts) {
      g.fillStyle = '#0f172a';
      g.strokeStyle = '#7dd3fc';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // One-way gate visual dashed bar
    const gate = this.physics.table.oneWayGate;
    g.save();
    g.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    g.lineWidth = 2;
    g.setLineDash([5, 5]);
    g.beginPath();
    g.moveTo(gate.x1, gate.y1);
    g.lineTo(gate.x2, gate.y2);
    g.stroke();
    g.restore();

    // Subtle table labels
    g.fillStyle = 'rgba(148, 163, 184, 0.48)';
    g.font = '800 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    g.textAlign = 'center';
    g.fillText('ORBIT', 40, 238);
    g.fillText('KICK', 36, 584);
    g.fillText('VAULT', 196, 424);
    g.fillText('PULL', 390, 646);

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

    // Dedicated bottom flipper touch pads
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

    // Launch button (hold to charge spring, release to fire)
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

    // Direct canvas multi-touch: right lane = drag plunger; left/right half = flippers!
    const canvas = this.dom.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.unlock();
      if (!this.running) return;
      const rect = canvas.getBoundingClientRect();
      const tx = ((e.clientX - rect.left) / rect.width) * TABLE_W;
      const ty = ((e.clientY - rect.top) / rect.height) * TABLE_H;

      if (tx >= PLUNGER.laneLeft - 14 && ty >= 480 && this.physics.hasBallInLane()) {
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
        this.physics.plungerPull = Math.min(1, dy / 95);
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
        // Only release if no other active touch holds that same side
        const stillHeld = Array.from(this.touchPointers.values()).includes(side);
        if (!stillHeld) {
          this.physics.setFlipper(side, false);
          (side === 'left' ? this.dom.btnFlipL : this.dom.btnFlipR).classList.remove('pressed');
        }
      }
    };
    canvas.addEventListener('pointerup', releaseCanvasPointer);
    canvas.addEventListener('pointercancel', releaseCanvasPointer);

    // Desktop keyboard controls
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
    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);

    this.physics.resetTable(false);
    this.physics.spawnBallInLane();
    this.running = true;
    this.startedAt = performance.now();
    this.dom.overlay.classList.add('hidden');
    this._updateHud();
    this._showBanner('BALL 1 · PULL PLUNGER!');
    trackEvent('neon-pinball', 'start');
  }

  _currentMult() {
    const base = MULT_STEPS[Math.min(this.multIdx, MULT_STEPS.length - 1)];
    return this.physics.balls.length > 1 ? base * 2 : base;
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
      this.audio.multiball();
    }

    if (x !== undefined && y !== undefined) {
      this.popups.push({ x, y, text: label || `+${earned}`, color, life: 1 });
      if (this.popups.length > 18) this.popups.shift();
    }
    this._updateHud();
  }

  _emitBurst(x, y, color, count = 14, speed = 170) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.3, size: 2 + Math.random() * 2.4, color });
    }
    if (this.particles.length > 160) this.particles.splice(0, this.particles.length - 160);
  }

  _emitRing(x, y, color, maxR = 46) {
    this.rings.push({ x, y, r: 10, maxR, life: 1, color });
    if (this.rings.length > 24) this.rings.shift();
  }

  _showBanner(msg, durMs = 1900) {
    this.dom.bannerToast.textContent = msg;
    this.dom.bannerToast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.bannerToast.classList.add('hidden'), durMs);
  }

  _doNudge(dx, dy) {
    const res = this.physics.nudge(dx, dy);
    this.nudgeShakeX = dx * 7;
    this.nudgeShakeY = dy * 7;
    if (res.tilted) {
      this.audio.tilt();
      this._showBanner('⛔ TILT! FLIPPERS LOCKED', 2600);
    } else {
      this.audio.nudge();
      this._showBanner(`⚠ NUDGE WARNING (${res.warnings}/2)`, 1100);
    }
  }

  _onPhysicsEvent(ev, data) {
    if (!this.running) return;
    switch (ev) {
      case 'flipper':
        this.audio.flipper();
        break;
      case 'launch':
        this.audio.launch(data.power);
        if (this.ballSaveTimer <= 0 && this.physics.balls.length === 1) {
          this.ballSaveTimer = 12.0; // Fair 12s Ball Save on fresh launch!
          this._showBanner('BALL SAVE ACTIVE (12s)', 1400);
        }
        break;
      case 'bumper':
        this.bumperCombo++;
        this.bumperComboTimer = 1.6;
        this.audio.bumper(this.bumperCombo);
        this._addPoints(data.bumper.points + Math.min(300, this.bumperCombo * 25), data.x, data.y - 20, data.bumper.color);
        this._emitBurst(data.x, data.y, data.bumper.color, 12, 190);
        this._emitRing(data.x, data.y, data.bumper.color, data.bumper.r + 28);
        break;
      case 'slingshot':
        this.audio.slingshot();
        this._addPoints(150, data.x, data.y, data.sling.color);
        this._emitBurst(data.x, data.y, data.sling.color, 10, 150);
        break;
      case 'drop_target':
        this.audio.target(data.bankCompleted);
        if (data.bankCompleted) {
          if (data.target.bank === 'left') {
            this._addPoints(2500, data.x + 30, data.y, '#34d399', 'KICKBACK ARMED!');
            this._showBanner('⚡ LASER KICKBACK ARMED!');
          } else {
            this._addPoints(2500, data.x - 30, data.y, '#fb923c', 'VAULT OPEN!');
            this._showBanner('🔓 CYBER VAULT OPEN — SHOOT CENTER!');
          }
          this._emitBurst(data.x, data.y, data.target.color, 22, 220);
        } else {
          this._addPoints(500, data.x, data.y, data.target.color);
          this._emitBurst(data.x, data.y, data.target.color, 10, 140);
        }
        break;
      case 'rollover':
        this.audio.rollover(data.allLit);
        if (data.allLit) {
          this.multIdx = Math.min(MULT_STEPS.length - 1, this.multIdx + 1);
          const m = MULT_STEPS[this.multIdx];
          this._addPoints(1200, data.x, data.y + 18, '#facc15', `${m}× MULTIPLIER!`);
          this._showBanner(`🔥 TABLE MULTIPLIER ${m}×!`);
          this._emitBurst(196, 118, '#facc15', 20, 200);
        } else {
          this._addPoints(300, data.x, data.y + 14, '#22d3ee');
        }
        break;
      case 'spinner_tick':
        this.audio.spinnerTick();
        this._addPoints(120, data.x + 14, data.y, '#38bdf8');
        break;
      case 'kickback':
        this.audio.kickback();
        this._addPoints(750, data.x + 18, data.y - 16, '#34d399', 'SAVED!');
        this._emitBurst(data.x, data.y, '#34d399', 18, 220);
        this._emitRing(data.x, data.y, '#34d399', 48);
        this._showBanner('⚡ LASER KICKBACK SAVE!');
        break;
      case 'vault_enter':
        if (data.open) {
          this._emitRing(data.x, data.y, '#e879f9', 72);
        } else {
          this._addPoints(600, data.x, data.y - 14, '#e879f9', 'VAULT +600');
          this._emitBurst(data.x, data.y, '#e879f9', 12, 160);
        }
        break;
      case 'multiball':
        this.audio.multiball();
        this.ballSaveTimer = Math.max(this.ballSaveTimer, 10);
        this._addPoints(3000, data.x, data.y - 24, '#e879f9', '3× MULTIBALL!');
        this._emitBurst(data.x, data.y, '#facc15', 28, 250);
        this._emitRing(data.x, data.y, '#e879f9', 96);
        this._showBanner('⚡ 3-BALL MULTIBALL · 2× SCORE!', 2600);
        break;
      case 'drain':
        this._handleBallDrain(data.remaining);
        break;
    }
    this._updateHud();
  }

  _handleBallDrain(remaining) {
    if (remaining > 0) {
      // Still in Multiball!
      this.audio.drain();
      return;
    }

    // Ball Save rescues the player automatically if timer is still active and not tilted!
    if (this.ballSaveTimer > 0 && !this.physics.tilted) {
      this.audio.ballSave();
      this.ballSaveTimer = 0;
      this.physics.spawnBallInLane();
      this.physics.releasePlunger(0.88);
      this._showBanner('🛡 BALL SAVED! AUTO-RELAUNCH!', 1900);
      return;
    }

    this.audio.drain();
    // Award end-of-ball bonus if not tilted
    if (!this.physics.tilted && this.ballBonus > 0) {
      const mult = MULT_STEPS[Math.min(this.multIdx, MULT_STEPS.length - 1)];
      const bonusTotal = this.ballBonus * mult;
      this.score += bonusTotal;
      this._showBanner(`BALL BONUS +${bonusTotal.toLocaleString()}!`, 1800);
    }
    this.ballBonus = 0;
    this.multIdx = 0;

    if (this.ballNum < this.maxBalls) {
      this.ballNum++;
      this.physics.tilted = false;
      this.physics.tiltWarnings = 0;
      this.physics.table.kickback.armed = true;
      this.physics.spawnBallInLane();
      this._updateHud();
      setTimeout(() => {
        if (this.running) this._showBanner(`BALL ${this.ballNum} · READY TO LAUNCH!`);
      }, 900);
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

    const isMulti = this.physics.balls.length > 1;
    this.dom.ledSave.className = `led-pill${this.ballSaveTimer > 0 ? ' on-cyan' : ''}`;
    this.dom.ledSave.textContent = this.ballSaveTimer > 0 ? `SAVE ${Math.ceil(this.ballSaveTimer)}s` : 'BALL SAVE';

    this.dom.ledKick.className = `led-pill${this.physics.table.kickback.armed ? ' on-emerald' : ''}`;
    this.dom.ledVault.className = `led-pill${this.physics.table.vault.open ? ' on-orange' : ''}`;
    this.dom.ledVault.textContent = this.physics.table.vault.open ? 'VAULT OPEN!' : 'VAULT LOCKED';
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
        const prevCeil = Math.ceil(this.ballSaveTimer);
        this.ballSaveTimer = Math.max(0, this.ballSaveTimer - dt);
        if (Math.ceil(this.ballSaveTimer) !== prevCeil) this._updateHud();
      }
      if (this.bumperComboTimer > 0) {
        this.bumperComboTimer -= dt;
        if (this.bumperComboTimer <= 0) this.bumperCombo = 0;
      }

      this.physics.step(dt);
    }

    // Decay subtle table nudge offset & visual effects
    this.nudgeShakeX *= Math.pow(0.001, dt);
    this.nudgeShakeY *= Math.pow(0.001, dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.95;
      p.vy *= 0.95;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt * 3.2;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 28 * dt;
      pop.life -= dt * 1.25;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render(now * 0.001);
    requestAnimationFrame((t) => this._loop(t));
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

    // 1. Top C-Y-B Rollover Lane LEDs
    for (const ro of tbl.rollovers) {
      ctx.fillStyle = ro.lit ? 'rgba(34, 211, 238, 0.34)' : 'rgba(15, 23, 42, 0.7)';
      ctx.strokeStyle = ro.lit ? '#22d3ee' : 'rgba(148, 163, 184, 0.36)';
      ctx.lineWidth = ro.lit ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(ro.x, ro.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ro.lit ? '#ffffff' : 'rgba(148, 163, 184, 0.65)';
      ctx.font = '900 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ro.label, ro.x, ro.y + 0.5);
    }

    // 2. Left Orbit Spinner Bar
    const sp = tbl.spinner;
    const bladeH = Math.max(2.5, Math.abs(Math.cos(sp.angle)) * 12);
    ctx.fillStyle = Math.abs(sp.spinSpeed) > 2 ? '#38bdf8' : 'rgba(56, 189, 248, 0.55)';
    ctx.fillRect(sp.x1 + 2, sp.cy - bladeH * 0.5, sp.x2 - sp.x1 - 4, bladeH);

    // 3. Center Cyber Vault (pulses bright orange/magenta when Multiball is unlocked!)
    const v = tbl.vault;
    const vPulse = 0.7 + 0.3 * Math.sin(t * 7);
    ctx.fillStyle = '#02040a';
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = v.open ? `rgba(232, 121, 249, ${vPulse})` : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = v.open ? 4 : 2;
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.r + (v.open ? 2 : 0), 0, Math.PI * 2);
    ctx.stroke();
    if (v.open) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(v.x, v.y, v.r + 8, t * 3, t * 3 + Math.PI * 1.3);
      ctx.stroke();
    }

    // 4. Tri-Core Pop Bumpers
    for (const bm of tbl.bumpers) {
      const kickScale = bm.hitTimer > 0 ? 1 + (bm.hitTimer / 0.18) * 0.22 : 1;
      const r = bm.r * kickScale;
      // Soft outer halo (zero shadowBlur)
      ctx.fillStyle = bm.hitTimer > 0 ? 'rgba(255, 255, 255, 0.26)' : 'rgba(56, 189, 248, 0.12)';
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r + 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bm.hitTimer > 0 ? bm.color : '#0b1328';
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(bm.x, bm.y, r * 0.52, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 5. Left & Right Drop Targets
    for (const tg of tbl.dropTargets) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = tg.down ? 'rgba(148, 163, 184, 0.2)' : tg.color;
      ctx.lineWidth = tg.down ? 2.5 : 6;
      ctx.beginPath();
      ctx.moveTo(tg.x1, tg.y1);
      ctx.lineTo(tg.x2, tg.y2);
      ctx.stroke();
    }

    // 6. Active Slingshot Edges (glow hot on kick!)
    for (const sl of tbl.slingshots) {
      ctx.strokeStyle = sl.flash > 0 ? '#ffffff' : sl.color;
      ctx.lineWidth = sl.flash > 0 ? 5.5 : 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sl.x1, sl.y1);
      ctx.lineTo(sl.x2, sl.y2);
      ctx.stroke();
    }

    // 7. Left Outlane Laser Kickback Gate
    const kb = tbl.kickback;
    if (kb.armed || kb.flash > 0) {
      ctx.strokeStyle = kb.flash > 0 ? '#ffffff' : '#34d399';
      ctx.lineWidth = kb.flash > 0 ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(21, kb.y);
      ctx.lineTo(51, kb.y);
      ctx.stroke();
    }

    // 8. Spring Plunger Mechanism & Tension Bar
    const pTop = PLUNGER.restY + this.physics.plungerPull * PLUNGER.maxPull;
    // Spring coils
    ctx.strokeStyle = this.physics.plungerPull > 0.1 ? '#fb923c' : '#64748b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const coils = 7;
    const span = Math.max(8, 744 - pTop);
    for (let i = 0; i <= coils; i++) {
      const py = pTop + (span * i) / coils;
      const px = PLUNGER.x + (i % 2 === 0 ? -7 : 7);
      if (i === 0) ctx.moveTo(PLUNGER.x, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Plunger head cap
    ctx.fillStyle = this.physics.plungerPull > 0.65 ? '#f43f5e' : '#facc15';
    ctx.fillRect(PLUNGER.laneLeft + 3, pTop - 3, PLUNGER.laneRight - PLUNGER.laneLeft - 6, 8);

    // 9. Dual Neon Flippers
    for (const f of [tbl.flippers.left, tbl.flippers.right]) {
      const tipX = f.px + Math.cos(f.angle) * f.length;
      const tipY = f.py + Math.sin(f.angle) * f.length;
      const col = this.physics.tilted ? '#475569' : (f.side === 'left' ? '#22d3ee' : '#fb923c');

      // Outer glow stroke
      ctx.strokeStyle = this.physics.tilted ? 'rgba(71,85,105,0.2)' : (f.side === 'left' ? 'rgba(34,211,238,0.28)' : 'rgba(251,146,60,0.28)');
      ctx.lineWidth = 21;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(f.px, f.py);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Core tapered blade
      ctx.strokeStyle = '#0b1328';
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(f.px, f.py);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(f.px, f.py);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      // Pivot bolt
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(f.px, f.py, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 10. Pinballs with glowing trails (supports 3-Ball Multiball!)
    for (const b of this.physics.balls) {
      for (let j = 0; j < b.trail.length; j++) {
        const pt = b.trail[j];
        const frac = (j + 1) / b.trail.length;
        ctx.fillStyle = b.color;
        ctx.globalAlpha = frac * 0.25;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, b.r * frac * 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Ball aura
      ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 4, 0, Math.PI * 2);
      ctx.fill();

      // Metallic neon sphere
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Specular gleam
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x - 3.5, b.y - 3.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 11. Localized shockwaves, sparks & floating score popups (zero screen flashes)
    for (const r of this.rings) {
      const rad = r.r + (1 - r.life) * (r.maxR - r.r);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.85);
      ctx.lineWidth = 2.6 * r.life + 0.5;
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

new NeonPinballGame();
