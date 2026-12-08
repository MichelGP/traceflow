// Turbo 84 — Endless 80's OutRun-Style Neon Synthwave Arcade Racer (Slot 13).
// Pseudo-3D Super-Scaler perspective highway, 4 cycling 80's synthwave biomes,
// striped sunset sun & parallax wireframe mountains, Near-Miss drift combos,
// Nitro Overdrive, Checkpoint timer, touch/keyboard controls & Top 10 leaderboard!

import { TurboAudio } from './audio.js';
import {
  EndlessRoad, ZONES, SEG_LEN, ROAD_W, CAMERA_H, DRAW_DIST, CHECKPOINT_SEGS,
} from './road.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('turbo-84');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:turbo-84';
const MAX_SPEED = 14800;     // ~195 MPH normal top speed
const NITRO_SPEED = 19800;   // ~265 MPH Nitro Overdrive!
const ACCEL = 5400;
const BRAKE_DECEL = -11000;
const OFFROAD_MAX = 6600;
const CENTRIFUGAL = 0.28;

class Turbo84Game {
  constructor() {
    this.canvas = document.getElementById('t84-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new TurboAudio();
    this.road = new EndlessRoad();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 800;
    this.viewH = 600;
    this.stars = Array.from({ length: 65 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.44,
      r: 0.7 + Math.random() * 1.4,
      tw: Math.random() * 6.28,
    }));

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.playerX = 0;
    this.playerZ = 0;
    this.speed = 0;
    this.steerInput = 0;
    this.visualSteer = 0;
    this.skyOffset = 0;
    this.hillOffset = 0;

    this.timeLeft = 35.0;
    this.lastBeepSec = 99;
    this.score = 0;
    this.zone = 1;
    this.nearMisses = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.nitro = 45;
    this.nitroActive = false;
    this.crashTimer = 0;
    this.shake = 0;
    this.time = 0;
    this.runStartMs = 0;
    this.scoreSubmitted = false;

    this.particles = [];
    this.popups = [];
    this.calloutTimer = null;

    this.keys = { left: false, right: false, brake: false, nitro: false };
    this.touchDrag = { active: false, id: null, startX: 0, startPlayerX: 0 };

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }

    this._refreshLeaderboard();
    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudZone: document.getElementById('hud-zone'),
      hudTime: document.getElementById('hud-time'),
      timerBox: document.getElementById('timer-box'),
      hudMph: document.getElementById('hud-mph'),
      btnMute: document.getElementById('btn-mute'),
      nitroFill: document.getElementById('nitro-fill'),
      zoneBanner: document.getElementById('zone-banner'),
      comboChip: document.getElementById('combo-chip'),
      callout: document.getElementById('callout'),
      calloutSub: document.getElementById('callout-sub'),
      calloutMain: document.getElementById('callout-main'),
      btnLeft: document.getElementById('btn-left'),
      btnRight: document.getElementById('btn-right'),
      btnBrake: document.getElementById('btn-brake'),
      btnNitro: document.getElementById('btn-nitro'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statZone: document.getElementById('stat-zone'),
      statDist: document.getElementById('stat-dist'),
      statNear: document.getElementById('stat-near'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(280, rect.width);
    this.viewH = Math.max(320, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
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

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') { e.preventDefault(); this.keys.left = true; }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); this.keys.right = true; }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); this.keys.brake = true; }
      else if (k === 'arrowup' || k === 'w') { e.preventDefault(); }
      else if (k === 'm') {
        this.audio.unlock();
        this.audio.setMuted(!this.audio.muted);
        this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
      } else if (k === ' ' || k === 'shift') {
        e.preventDefault();
        if (this.state === 'playing') this._tryStartNitro();
        this.keys.nitro = true;
      } else if (k === 'enter' && this.state !== 'playing') {
        this.audio.unlock();
        this._startRun();
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') this.keys.left = false;
      else if (k === 'arrowright' || k === 'd') this.keys.right = false;
      else if (k === 'arrowdown' || k === 's') this.keys.brake = false;
      else if (k === ' ' || k === 'shift') this.keys.nitro = false;
    });

    // On-screen touch buttons
    const wireHold = (btn, prop, onDown = null) => {
      const down = (e) => {
        e.preventDefault();
        this.audio.unlock();
        this.keys[prop] = true;
        btn.classList.add('pressed');
        onDown?.();
      };
      const up = (e) => {
        e.preventDefault();
        this.keys[prop] = false;
        btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    };
    wireHold(this.dom.btnLeft, 'left');
    wireHold(this.dom.btnRight, 'right');
    wireHold(this.dom.btnBrake, 'brake');
    wireHold(this.dom.btnNitro, 'nitro', () => this._tryStartNitro());

    // Direct canvas drag-anywhere steering for effortless one-thumb phone racing!
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.touchDrag.active = true;
      this.touchDrag.id = e.pointerId;
      this.touchDrag.startX = e.clientX;
      this.touchDrag.startPlayerX = this.playerX;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.touchDrag.active || e.pointerId !== this.touchDrag.id || this.state !== 'playing') return;
      const dx = (e.clientX - this.touchDrag.startX) / Math.max(110, Math.min(220, this.viewW * 0.45));
      const target = Math.max(-1.6, Math.min(1.6, this.touchDrag.startPlayerX + dx));
      this.visualSteer = Math.max(-1, Math.min(1, (target - this.playerX) * 5.5));
      this.playerX = target;
    });
    const endDrag = (e) => {
      if (this.touchDrag.active && e.pointerId === this.touchDrag.id) {
        this.touchDrag.active = false;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  _tryStartNitro() {
    if (!this.nitroActive && this.nitro >= 18) {
      this.nitroActive = true;
      this.audio.playNitroIgnite();
      this._showCallout('265 MPH HYPER-DRIVE', '⚡ NITRO OVERDRIVE!', 900);
    }
  }

  _startRun() {
    this.runStartMs = performance.now();
    trackEvent('turbo-84', 'start');
    this.road.reset();
    this.state = 'playing';
    this.playerX = 0;
    this.playerZ = 0;
    this.speed = 3200;
    this.visualSteer = 0;
    this.skyOffset = 0;
    this.timeLeft = 35.0;
    this.lastBeepSec = 99;
    this.score = 0;
    this.zone = 1;
    this.nearMisses = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.nitro = 45;
    this.nitroActive = false;
    this.crashTimer = 0;
    this.shake = 0;
    this.particles = [];
    this.popups = [];
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);

    this.dom.overlay.classList.add('hidden');
    this.dom.zoneBanner.textContent = ZONES[0].name;
    this.audio.setDriving(true);
    this._showCallout('BEAT THE CHECKPOINT CLOCK', 'GO! TURBO 84', 1100);
  }

  _endRun() {
    this.state = 'gameover';
    this.nitroActive = false;
    this.audio.setDriving(false);
    const distKm = (this.playerZ / (SEG_LEN * 125)).toFixed(1);
    trackEvent('turbo-84', 'gameover', {
      score: Math.floor(this.score),
      sector: this.zone,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `TIME EXPIRED · ZONE ${this.zone}`;
    this.dom.ovTitle.textContent = 'RUN COMPLETE';
    this.dom.ovDesc.textContent = `You tore across ${distKm} km of neon highway with ${this.nearMisses} Near-Misses!`;
    this.dom.statScore.textContent = Math.floor(this.score).toLocaleString();
    this.dom.statZone.textContent = String(this.zone);
    this.dom.statDist.textContent = `${distKm} km`;
    this.dom.statNear.textContent = String(this.nearMisses);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'RACE AGAIN →';
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  _showCallout(sub, main, durMs = 1350) {
    this.dom.calloutSub.textContent = sub;
    this.dom.calloutMain.textContent = main;
    this.dom.callout.classList.remove('hidden');
    clearTimeout(this.calloutTimer);
    this.calloutTimer = setTimeout(() => this.dom.callout.classList.add('hidden'), durMs);
  }

  _emitSparks(x, y, color, count, speed = 260) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const sp = speed * (0.45 + Math.random() * 0.85);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.35, maxLife: 0.8,
        color, size: 2 + Math.random() * 2.5, spark: true,
      });
    }
    if (this.particles.length > 220) this.particles.splice(0, this.particles.length - 220);
  }

  _emitSmoke(x, y, color) {
    this.particles.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 45,
      vy: -25 - Math.random() * 35,
      life: 0.36, maxLife: 0.36, color, size: 7 + Math.random() * 6, spark: false,
    });
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1.0 });
    if (this.popups.length > 16) this.popups.shift();
  }

  _step(dt) {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 36);

    // Update particles & popups
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.spark) p.vy += 420 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].y -= 48 * dt;
      this.popups[i].life -= dt * 1.2;
      if (this.popups[i].life <= 0) this.popups.splice(i, 1);
    }

    if (this.state !== 'playing') {
      // Gentle attract-mode cruise behind the title card!
      this.playerZ += 4800 * dt;
      this.road.ensureAhead(this.playerZ);
      this.road.updateTraffic(dt);
      const seg = this.road.segmentByZ(this.playerZ);
      this.skyOffset += (seg?.curve || 0) * 0.0012 * dt * 4800 * 0.01;
      return;
    }

    // Countdown timer
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 8 && this.timeLeft > 0) {
      const sec = Math.ceil(this.timeLeft);
      if (sec < this.lastBeepSec) {
        this.lastBeepSec = sec;
        this.audio.playLowTimeBeep();
      }
    } else {
      this.lastBeepSec = 99;
    }
    if (this.timeLeft <= 0) {
      this._endRun();
      return;
    }

    if (this.crashTimer > 0) this.crashTimer = Math.max(0, this.crashTimer - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Nitro logic
    if (this.keys.nitro && this.nitro >= 18 && !this.nitroActive) {
      this._tryStartNitro();
    }
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 28);
      if (this.nitro <= 0 || (!this.keys.nitro && this.nitro < 8)) {
        this.nitroActive = false;
      }
    } else {
      this.nitro = Math.min(100, this.nitro + dt * 2.2);
    }

    // Speed & acceleration (auto-gas always on unless braking!)
    const offRoad = Math.abs(this.playerX) > 1.04;
    const topSpeed = this.nitroActive ? NITRO_SPEED : (offRoad ? OFFROAD_MAX : MAX_SPEED + Math.min(2400, (this.zone - 1) * 320));
    if (this.keys.brake) {
      this.speed = Math.max(1200, this.speed + BRAKE_DECEL * dt);
    } else if (this.speed < topSpeed) {
      const boostAccel = this.nitroActive ? ACCEL * 2.4 : ACCEL;
      this.speed = Math.min(topSpeed, this.speed + boostAccel * dt);
    } else {
      this.speed = Math.max(topSpeed, this.speed - 5200 * dt);
    }

    const prevZ = this.playerZ;
    this.playerZ += this.speed * dt;
    this.road.ensureAhead(this.playerZ);
    this.road.updateTraffic(dt);

    const speedRatio = Math.min(1.35, this.speed / MAX_SPEED);
    const curSeg = this.road.segmentByZ(this.playerZ);

    // Steering + authentic OutRun centrifugal curve drift!
    const steerKey = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    if (!this.touchDrag.active) {
      const steerRate = 2.15 * Math.min(1, 0.45 + speedRatio * 0.75);
      this.playerX += steerKey * steerRate * dt;
      this.visualSteer += (steerKey - this.visualSteer) * Math.min(1, dt * 10);
    } else {
      this.visualSteer *= 0.88;
    }

    // Centrifugal pull on curves
    const curvePull = (curSeg?.curve || 0) * speedRatio * speedRatio * CENTRIFUGAL * dt;
    this.playerX -= curvePull;
    this.playerX = Math.max(-1.68, Math.min(1.68, this.playerX));

    // Parallax sky & horizon shift
    this.skyOffset += (curSeg?.curve || 0) * speedRatio * dt * 18;

    // Score ticks up continuously with speed, Nitro, and Combo!
    const mult = (1 + this.combo * 0.25) * (this.nitroActive ? 1.5 : 1);
    this.score += (this.speed / 120) * dt * mult;

    // Check Boost Pads & Checkpoint Gates at the player car's visual road position!
    const carZOffset = SEG_LEN * 5.6;
    const prevIdx = Math.floor((prevZ + carZOffset) / SEG_LEN);
    const curIdx = Math.floor((this.playerZ + carZOffset) / SEG_LEN);
    for (let idx = prevIdx; idx <= curIdx; idx++) {
      const seg = this.road.segmentAt(idx);
      if (!seg) continue;
      if (seg.boostPad && !seg.boostPad.hit && Math.abs(this.playerX - seg.boostPad.x) < 0.44) {
        seg.boostPad.hit = true;
        this.speed = Math.min(NITRO_SPEED + 1200, this.speed + 3800);
        this.nitro = Math.min(100, this.nitro + 30);
        this.score += 350;
        this.shake = Math.max(this.shake, 5);
        this.audio.playBoostPad();
        this._emitSparks(this.viewW / 2, this.viewH * 0.84, '#22d3ee', 16, 300);
        this._addPopup(this.viewW / 2, this.viewH * 0.72, '⚡ TURBO PAD +350', '#22d3ee');
      }
      if (seg.isCheckpoint && !seg.checkpointHit) {
        seg.checkpointHit = true;
        this.zone++;
        const ext = Math.max(13, 19 - Math.floor((this.zone - 2) * 0.8));
        this.timeLeft = Math.min(55, this.timeLeft + ext);
        this.nitro = Math.min(100, this.nitro + 35);
        const bonus = 1200 + this.zone * 300;
        this.score += bonus;
        const zName = ZONES[(this.zone - 1) % ZONES.length].name;
        this.dom.zoneBanner.textContent = zName;
        this.audio.playCheckpoint();
        this._showCallout(`+${ext}s EXTENDED · +${bonus} · ${zName}`, `CHECKPOINT ${this.zone - 1}!`, 1700);
      }
    }

    // Traffic Collision & Near-Miss Combo Check (aligned to the car's bumper at H * 0.85)!
    const playerFrontZ = this.playerZ + carZOffset;
    for (const car of this.road.cars) {
      const dz = car.z - playerFrontZ;
      const dx = Math.abs(this.playerX - car.x);

      // Direct collision
      if (Math.abs(dz) < SEG_LEN * 1.15 && dx < (car.w + 0.14) && car.bumpedTimer <= 0) {
        car.bumpedTimer = 0.7;
        car.x += (car.x >= this.playerX ? 0.35 : -0.35);
        this.speed = Math.max(2200, this.speed * 0.36);
        this.nitroActive = false;
        this.combo = 0;
        this.comboTimer = 0;
        this.crashTimer = 0.55;
        this.shake = 18;
        this.audio.playCrash();
        this._emitSparks(this.viewW / 2, this.viewH * 0.82, '#facc15', 26, 360);
        this._emitSparks(this.viewW / 2, this.viewH * 0.82, '#f43f8e', 18, 290);
        this._addPopup(this.viewW / 2, this.viewH * 0.68, '💥 CRASH!', '#fb7185');
      }
      // Thrilling high-speed Near Miss!
      else if (!car.nearMissed && dz < 0 && dz > -SEG_LEN * 2.4 && dx >= (car.w + 0.12) && dx < 0.72 && this.speed > 7400) {
        car.nearMissed = true;
        this.nearMisses++;
        this.combo = Math.min(10, this.combo + 1);
        this.comboTimer = 4.0;
        const pts = 220 * this.combo;
        this.score += pts;
        this.nitro = Math.min(100, this.nitro + 18);
        this.audio.playNearMiss(this.combo);
        const sideX = this.viewW / 2 + (car.x > this.playerX ? 68 : -68);
        this._emitSparks(sideX, this.viewH * 0.81, '#fef08a', 12, 240);
        this._addPopup(sideX, this.viewH * 0.7, `NEAR MISS ×${this.combo} +${pts}`, '#facc15');
      }
    }

    // Drift smoke & off-road sparks
    const drifting = Math.abs(this.visualSteer) > 0.45 && speedRatio > 0.55 && Math.abs(curSeg?.curve || 0) > 1.4;
    if ((drifting || offRoad) && Math.random() < 0.55) {
      const col = offRoad ? '#f43f8e' : 'rgba(244, 114, 182, 0.75)';
      this._emitSmoke(this.viewW / 2 - 42, this.viewH * 0.88, col);
      this._emitSmoke(this.viewW / 2 + 42, this.viewH * 0.88, col);
    }

    this.audio.updateEngine(speedRatio, drifting, this.nitroActive);

    // Sync HUD
    const mph = Math.round((this.speed / MAX_SPEED) * 195);
    this.dom.hudMph.textContent = String(mph);
    this.dom.hudScore.textContent = Math.floor(this.score).toLocaleString();
    this.dom.hudZone.textContent = String(this.zone);
    this.dom.hudTime.textContent = this.timeLeft.toFixed(1);
    this.dom.timerBox.classList.toggle('low', this.timeLeft <= 8);
    this.dom.nitroFill.style.width = `${Math.round(this.nitro)}%`;
    this.dom.btnNitro.classList.toggle('ready', this.nitro >= 18);
    this.dom.comboChip.classList.toggle('hidden', this.combo < 1);
    if (this.combo >= 1) this.dom.comboChip.textContent = `NEAR MISS ×${this.combo}`;
  }

  _project(p, camX, camY, camZ, camDepth, halfW, horizonY, projW, projH) {
    p.camera.x = p.world.x - camX;
    p.camera.y = p.world.y - camY;
    p.camera.z = Math.max(1, p.world.z - camZ);
    const scale = camDepth / p.camera.z;
    p.screen.scale = scale;
    p.screen.x = Math.round(halfW + scale * p.camera.x * projW);
    p.screen.y = Math.round(horizonY - scale * p.camera.y * projH);
    p.screen.w = Math.round(scale * (ROAD_W * 0.44) * projW);
  }

  _render() {
    const ctx = this.ctx;
    const W = this.viewW;
    const H = this.viewH;
    const halfW = W / 2;
    const horizonY = Math.round(H * 0.44);
    const projW = Math.min(W * 0.5, H * 0.66);
    const projH = H * 0.5;

    const fov = this.nitroActive ? 110 : 96;
    const camDepth = 1 / Math.tan(((fov / 2) * Math.PI) / 180);
    const baseSeg = this.road.segmentByZ(this.playerZ);
    const basePercent = (this.playerZ % SEG_LEN) / SEG_LEN;
    const playerY = baseSeg.p1.world.y + (baseSeg.p2.world.y - baseSeg.p1.world.y) * basePercent;
    const zone = ZONES[baseSeg.zoneIdx % ZONES.length];

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(sx, sy);

    // 1. 80's Synthwave Gradient Sky + Twinkling Starfield
    const skyG = ctx.createLinearGradient(0, 0, 0, horizonY + 14);
    skyG.addColorStop(0, zone.skyTop);
    skyG.addColorStop(0.58, zone.skyMid);
    skyG.addColorStop(1, zone.skyBot);
    ctx.fillStyle = skyG;
    ctx.fillRect(-20, -20, W + 40, horizonY + 40);

    for (const st of this.stars) {
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 2.2 + st.tw));
      ctx.fillStyle = `rgba(255, 255, 255, ${tw * 0.85})`;
      ctx.fillRect(st.x * W, st.y * H, st.r, st.r);
    }

    // 2. Iconic Giant Striped 1984 OutRun Sunset Sun!
    const sunX = halfW - Math.sin(this.skyOffset * 0.006) * (W * 0.26);
    const sunR = Math.min(W, H) * 0.19;
    const sunY = horizonY - sunR * 0.25;
    ctx.save();
    const sunG = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR);
    sunG.addColorStop(0, zone.sunTop);
    sunG.addColorStop(0.55, zone.sunMid);
    sunG.addColorStop(1, zone.sunBot);
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    // Classic synthwave horizontal slice cutouts across lower half of sun
    ctx.fillStyle = zone.skyMid;
    for (let s = 0; s < 6; s++) {
      const syLine = sunY + sunR * (0.1 + s * 0.145);
      const shLine = 2 + s * 1.4;
      ctx.fillRect(sunX - sunR - 2, syLine, sunR * 2 + 4, shLine);
    }
    ctx.restore();

    // 3. Two-Layer Parallax Wireframe Mountains / Tokyo Skyline!
    this._drawMountains(ctx, W, horizonY, this.skyOffset * 0.8, 0.22, zone.mtnBack, zone.mtnEdge, 0.45, baseSeg.zoneIdx === 1);
    this._drawMountains(ctx, W, horizonY, this.skyOffset * 1.6, 0.13, zone.mtnFront, zone.mtnEdge, 0.85, baseSeg.zoneIdx === 1);

    // Base ground below horizon
    ctx.fillStyle = zone.groundA;
    ctx.fillRect(-20, horizonY, W + 40, H - horizonY + 40);

    // 4. Forward Projection Pass (nearest -> farthest, computing curve offsets & hill clipping)
    let x = 0;
    let dx = -(baseSeg.curve * basePercent);
    let maxY = H + 20;
    const drawSegs = [];

    for (let n = 0; n < DRAW_DIST; n++) {
      const seg = this.road.segmentAt(baseSeg.index + n);
      if (!seg) break;

      const camX = this.playerX * ROAD_W * 0.44;
      const camY = playerY + CAMERA_H;
      const camZ = this.playerZ;

      this._project(seg.p1, camX - x, camY, camZ, camDepth, halfW, horizonY, projW, projH);
      this._project(seg.p2, camX - x - dx, camY, camZ, camDepth, halfW, horizonY, projW, projH);

      x += dx;
      dx += seg.curve;
      seg.clip = maxY;

      if (seg.p1.camera.z <= camDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) {
        continue;
      }

      const zPal = ZONES[seg.zoneIdx % ZONES.length];
      this._drawSegment(ctx, W, seg, zPal);
      maxY = seg.p2.screen.y;
      drawSegs.push(seg);
    }

    // 5. Back-to-Front Painter Pass: Roadside Props, Overhead Neon Arches, Checkpoints & Retro Traffic!
    const carsBySeg = new Map();
    for (const car of this.road.cars) {
      const cIdx = Math.floor(car.z / SEG_LEN);
      if (cIdx >= baseSeg.index && cIdx < baseSeg.index + DRAW_DIST) {
        if (!carsBySeg.has(cIdx)) carsBySeg.set(cIdx, []);
        carsBySeg.get(cIdx).push(car);
      }
    }

    for (let i = drawSegs.length - 1; i >= 0; i--) {
      const seg = drawSegs[i];
      const sc = seg.p1.screen.scale;
      if (sc <= 0) continue;

      for (const sp of seg.sprites) {
        this._drawProp(ctx, seg, sp, projW, projH);
      }

      const segCars = carsBySeg.get(seg.index);
      if (segCars) {
        for (const car of segCars) {
          this._drawTrafficCar(ctx, seg, car, projW, projH);
        }
      }
    }

    // 6. High-Speed Nitro Warp Lines!
    if (this.nitroActive || this.speed > MAX_SPEED * 0.96) {
      ctx.save();
      ctx.strokeStyle = this.nitroActive ? 'rgba(34, 211, 238, 0.55)' : 'rgba(244, 114, 182, 0.25)';
      ctx.lineWidth = this.nitroActive ? 2.2 : 1.3;
      const lines = this.nitroActive ? 18 : 8;
      for (let k = 0; k < lines; k++) {
        const ang = (Math.PI * 2 * k) / lines + (this.time * 0.3);
        const r0 = Math.min(W, H) * (0.28 + ((this.time * 4 + k * 0.37) % 0.28));
        const r1 = r0 + Math.min(W, H) * (this.nitroActive ? 0.24 : 0.12);
        ctx.beginPath();
        ctx.moveTo(halfW + Math.cos(ang) * r0, horizonY + Math.sin(ang) * r0);
        ctx.lineTo(halfW + Math.cos(ang) * r1, horizonY + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 7. Particles (Drift Smoke & Near-Miss/Crash Sparks)
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      if (p.spark) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * a;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Rear-View 1984 Wedge Supercar!
    this._drawPlayerCar(ctx, halfW, Math.round(H * 0.85), Math.min(1.15, Math.max(0.74, W / 560)));

    // 9. Floating Arcade Popups
    ctx.font = '900 italic 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = '#08041c';
      ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawMountains(ctx, W, horizonY, scroll, heightFrac, fillCol, edgeCol, alpha, isCity) {
    ctx.save();
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = edgeCol;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = alpha;
    const maxH = this.viewH * heightFrac;
    const step = isCity ? 38 : 64;
    const off = ((scroll % (step * 12)) + step * 12) % (step * 12);

    ctx.beginPath();
    ctx.moveTo(-step, horizonY + 2);
    for (let x = -step; x <= W + step * 2; x += step) {
      const idx = Math.floor((x + off) / step);
      const hash = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
      const h = (0.25 + hash * 0.75) * maxH;
      const drawX = x - (off % step);
      if (isCity) {
        ctx.lineTo(drawX, horizonY - h);
        ctx.lineTo(drawX + step * 0.82, horizonY - h);
        ctx.lineTo(drawX + step * 0.82, horizonY);
      } else {
        ctx.lineTo(drawX + step * 0.5, horizonY - h);
        ctx.lineTo(drawX + step, horizonY - h * 0.2);
      }
    }
    ctx.lineTo(W + step * 2, horizonY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawSegment(ctx, W, seg, pal) {
    const { x: x1, y: y1, w: w1 } = seg.p1.screen;
    const { x: x2, y: y2, w: w2 } = seg.p2.screen;
    const d = seg.dark;

    // Ground band + glowing synthwave grid horizon bar
    ctx.fillStyle = d ? pal.groundA : pal.groundB;
    ctx.fillRect(-20, y2, W + 40, y1 - y2 + 1);
    if (!d) {
      ctx.strokeStyle = pal.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-20, y2);
      ctx.lineTo(W + 20, y2);
      ctx.stroke();
    }

    // Rumble strips (left & right shoulders)
    const r1 = w1 * 0.14;
    const r2 = w2 * 0.14;
    ctx.fillStyle = d ? pal.rumbleA : pal.rumbleB;
    this._quad(ctx, x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2);
    this._quad(ctx, x1 + w1, y1, x1 + w1 + r1, y1, x2 + w2 + r2, y2, x2 + w2, y2);

    // Asphalt highway
    ctx.fillStyle = seg.isCheckpoint ? '#fef08a' : (d ? pal.roadA : pal.roadB);
    this._quad(ctx, x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2);

    // Glowing edge lines
    const e1 = Math.max(1.2, w1 * 0.025);
    const e2 = Math.max(1, w2 * 0.025);
    ctx.fillStyle = pal.edgeCol;
    this._quad(ctx, x1 - w1, y1, x1 - w1 + e1, y1, x2 - w2 + e2, y2, x2 - w2, y2);
    this._quad(ctx, x1 + w1 - e1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 - e2, y2);

    // 3-lane dashed neon lane dividers
    if (!d) {
      const lw1 = Math.max(1.2, w1 * 0.022);
      const lw2 = Math.max(1, w2 * 0.022);
      ctx.fillStyle = pal.laneCol;
      for (const laneFrac of [-0.33, 0.33]) {
        const lx1 = x1 + w1 * laneFrac;
        const lx2 = x2 + w2 * laneFrac;
        this._quad(ctx, lx1 - lw1, y1, lx1 + lw1, y1, lx2 + lw2, y2, lx2 - lw2, y2);
      }
    }

    // Glowing Boost Pad on the road surface!
    if (seg.boostPad) {
      const bx1 = x1 + w1 * seg.boostPad.x;
      const bx2 = x2 + w2 * seg.boostPad.x;
      const bw1 = w1 * 0.22;
      const bw2 = w2 * 0.22;
      ctx.fillStyle = seg.boostPad.hit ? '#34d399' : '#22d3ee';
      this._quad(ctx, bx1 - bw1, y1, bx1 + bw1, y1, bx2 + bw2, y2, bx2 - bw2, y2);
      ctx.fillStyle = '#fef08a';
      this._quad(ctx, bx1 - bw1 * 0.5, y1, bx1 + bw1 * 0.5, y1, bx2 + bw2 * 0.5, y2, bx2 - bw2 * 0.5, y2);
    }
  }

  _quad(ctx, x1, y1, x2, y2, x3, y3, x4, y4) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  _drawProp(ctx, seg, sp, projW, projH) {
    const { x, y, w, scale } = seg.p1.screen;
    if (y >= seg.clip) return;
    const hUnit = scale * projH * 280;
    if (hUnit < 2) return;

    ctx.save();
    // Clip cleanly against hill crest
    ctx.beginPath();
    ctx.rect(-20, -20, this.viewW + 40, seg.clip + 20);
    ctx.clip();

    if (sp.kind === 'arch') {
      // Full-width glowing neon highway archway!
      const archH = Math.max(8, w * 0.72);
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = Math.max(2, w * 0.045);
      ctx.beginPath();
      ctx.moveTo(x - w * 1.15, y);
      ctx.lineTo(x - w * 1.15, y - archH * 0.65);
      ctx.quadraticCurveTo(x, y - archH * 1.25, x + w * 1.15, y - archH * 0.65);
      ctx.lineTo(x + w * 1.15, y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, w * 0.014);
      ctx.stroke();
    } else if (sp.kind === 'checkpoint') {
      // Giant glowing CHECKPOINT twin-pillar gantry!
      const gH = Math.max(14, w * 0.88);
      const pW = Math.max(3, w * 0.09);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = Math.max(1.5, w * 0.02);
      ctx.fillRect(x - w * 1.16 - pW, y - gH, pW, gH);
      ctx.strokeRect(x - w * 1.16 - pW, y - gH, pW, gH);
      ctx.fillRect(x + w * 1.16, y - gH, pW, gH);
      ctx.strokeRect(x + w * 1.16, y - gH, pW, gH);
      // Overhead banner
      const bH = Math.max(6, gH * 0.28);
      ctx.fillStyle = '#f43f8e';
      ctx.fillRect(x - w * 1.16 - pW, y - gH, w * 2.32 + pW * 2, bH);
      ctx.strokeStyle = '#fef08a';
      ctx.strokeRect(x - w * 1.16 - pW, y - gH, w * 2.32 + pW * 2, bH);
      if (bH > 11) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 italic ${Math.round(bH * 0.68)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('CHECKPOINT', x, y - gH + bH * 0.52);
      }
    } else {
      const px = x + w * sp.offset;
      const sc = (sp.scale || 1) * Math.max(4, w * 0.42);

      if (sp.kind === 'palm') {
        // Iconic 80's neon palm silhouette!
        const lean = sp.offset < 0 ? -sc * 0.16 : sc * 0.16;
        ctx.strokeStyle = '#140826';
        ctx.lineWidth = Math.max(2, sc * 0.09);
        ctx.beginPath();
        ctx.moveTo(px, y);
        ctx.quadraticCurveTo(px + lean * 0.4, y - sc * 0.75, px + lean, y - sc * 1.45);
        ctx.stroke();
        // Neon rim + palm fronds
        const tx = px + lean;
        const ty = y - sc * 1.45;
        ctx.strokeStyle = '#f472b6';
        ctx.lineWidth = Math.max(1.5, sc * 0.045);
        for (let f = 0; f < 6; f++) {
          const ang = -Math.PI + (f / 5) * Math.PI + (f % 2 === 0 ? -0.15 : 0.15);
          const flen = sc * (0.48 + (f % 2) * 0.14);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(tx + Math.cos(ang) * flen * 0.6, ty + Math.sin(ang) * flen * 0.6 - sc * 0.1, tx + Math.cos(ang) * flen, ty + Math.sin(ang) * flen + sc * 0.18);
          ctx.stroke();
        }
      } else if (sp.kind === 'city') {
        // Neon Tokyo roadside light tower
        const tw = sc * 0.42;
        const th = sc * 1.65;
        ctx.fillStyle = '#090e24';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(1.2, sc * 0.03);
        ctx.fillRect(px - tw / 2, y - th, tw, th);
        ctx.strokeRect(px - tw / 2, y - th, tw, th);
        if (tw > 8) {
          ctx.fillStyle = '#e879f9';
          for (let r = 1; r < 5; r++) {
            ctx.fillRect(px - tw * 0.3, y - th + (th * r) / 5.5, tw * 0.6, Math.max(1.5, th * 0.05));
          }
        }
      } else if (sp.kind === 'desert' || sp.kind === 'laser') {
        // Glowing cyber obelisk / pylon
        const pw = sc * 0.22;
        const ph = sc * 1.3;
        ctx.fillStyle = '#1b0b24';
        ctx.strokeStyle = sp.kind === 'laser' ? '#a3e635' : '#fb923c';
        ctx.lineWidth = Math.max(1.5, sc * 0.04);
        ctx.beginPath();
        ctx.moveTo(px - pw, y); ctx.lineTo(px, y - ph); ctx.lineTo(px + pw, y);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (sp.kind === 'billboard') {
        const bw = sc * 0.95;
        const bh = sc * 0.45;
        const poleH = sc * 0.9;
        ctx.fillStyle = '#334155';
        ctx.fillRect(px - bw * 0.06, y - poleH, Math.max(2, bw * 0.12), poleH);
        ctx.fillStyle = '#0b0520';
        ctx.strokeStyle = sp.color;
        ctx.lineWidth = Math.max(1.5, sc * 0.035);
        ctx.fillRect(px - bw / 2, y - poleH - bh, bw, bh);
        ctx.strokeRect(px - bw / 2, y - poleH - bh, bw, bh);
        if (bh > 11) {
          ctx.fillStyle = sp.color;
          ctx.font = `900 italic ${Math.round(bh * 0.44)}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(sp.text, px, y - poleH - bh * 0.5);
        }
      } else if (sp.kind === 'chevron') {
        const cw = sc * 0.48;
        const ch = sc * 0.36;
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(1.4, sc * 0.03);
        ctx.fillRect(px - cw / 2, y - ch * 1.5, cw, ch);
        ctx.strokeRect(px - cw / 2, y - ch * 1.5, cw, ch);
        if (ch > 8) {
          ctx.fillStyle = '#facc15';
          ctx.font = `900 ${Math.round(ch * 0.72)}px ui-monospace, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(sp.dir > 0 ? '>>' : '<<', px, y - ch * 1.0);
        }
      }
    }

    ctx.restore();
  }

  _drawTrafficCar(ctx, seg, car, projW, projH) {
    const pct = (car.z % SEG_LEN) / SEG_LEN;
    const x = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct;
    const y = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
    const w = seg.p1.screen.w + (seg.p2.screen.w - seg.p1.screen.w) * pct;
    if (y >= seg.clip || w < 14) return;

    const cx = x + w * car.x;
    const cw = Math.max(8, w * car.w * 1.35);
    const ch = car.kind === 'truck' ? cw * 0.92 : (car.kind === 'van' ? cw * 0.68 : cw * 0.52);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-20, -20, this.viewW + 40, seg.clip + 20);
    ctx.clip();

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(cx, y, cw * 0.56, Math.max(2, ch * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();

    // Tires
    ctx.fillStyle = '#050811';
    ctx.fillRect(cx - cw * 0.48, y - ch * 0.28, cw * 0.16, ch * 0.28);
    ctx.fillRect(cx + cw * 0.32, y - ch * 0.28, cw * 0.16, ch * 0.28);

    // Body silhouette
    ctx.fillStyle = '#111827';
    ctx.strokeStyle = car.color;
    ctx.lineWidth = Math.max(1.2, cw * 0.035);
    ctx.beginPath();
    if (car.kind === 'truck') {
      ctx.roundRect(cx - cw * 0.48, y - ch, cw * 0.96, ch * 0.85, 3);
    } else {
      ctx.moveTo(cx - cw * 0.5, y - ch * 0.16);
      ctx.lineTo(cx - cw * 0.46, y - ch * 0.58);
      ctx.lineTo(cx - cw * 0.32, y - ch);
      ctx.lineTo(cx + cw * 0.32, y - ch);
      ctx.lineTo(cx + cw * 0.46, y - ch * 0.58);
      ctx.lineTo(cx + cw * 0.5, y - ch * 0.16);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Rear glass
    if (car.kind !== 'truck') {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.fillRect(cx - cw * 0.28, y - ch * 0.88, cw * 0.56, ch * 0.28);
    }

    // Glowing neon rear taillight bar!
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(cx - cw * 0.4, y - ch * 0.46, cw * 0.24, Math.max(2, ch * 0.13));
    ctx.fillRect(cx + cw * 0.16, y - ch * 0.46, cw * 0.24, Math.max(2, ch * 0.13));
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(cx - cw * 0.1, y - ch * 0.42, cw * 0.2, Math.max(1.5, ch * 0.08));

    ctx.restore();
  }

  _drawPlayerCar(ctx, cx, cy, sc) {
    const bounce = this.state === 'playing' ? Math.sin(this.time * 36) * (Math.abs(this.playerX) > 1.04 ? 4 : 1.1) : 0;
    const wobble = this.crashTimer > 0 ? Math.sin(this.time * 42) * 0.22 * (this.crashTimer / 0.55) : 0;
    const tilt = this.visualSteer * 0.085 + wobble;

    ctx.save();
    ctx.translate(cx + this.visualSteer * 18, cy + bounce);
    ctx.scale(sc, sc);
    ctx.rotate(tilt);

    // Neon Underglow
    const ug = ctx.createRadialGradient(0, 12, 8, 0, 12, 82);
    ug.addColorStop(0, this.nitroActive ? 'rgba(34, 211, 238, 0.72)' : 'rgba(244, 63, 142, 0.55)');
    ug.addColorStop(1, 'transparent');
    ctx.fillStyle = ug;
    ctx.beginPath();
    ctx.ellipse(0, 14, 84, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wide 80's rear tires
    ctx.fillStyle = '#050811';
    ctx.beginPath();
    ctx.roundRect(-62, -6, 22, 26, 4);
    ctx.roundRect(40, -6, 22, 26, 4);
    ctx.fill();

    // Lower diffuser & twin exhausts
    ctx.fillStyle = '#111827';
    ctx.fillRect(-46, 2, 92, 14);

    // Twin Nitro Plasma Afterburners!
    if (this.nitroActive) {
      const fl = 28 + Math.sin(this.time * 55) * 10;
      for (const ex of [-24, 24]) {
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(ex - 9, 10); ctx.lineTo(ex, 10 + fl); ctx.lineTo(ex + 9, 10);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(ex - 4, 10); ctx.lineTo(ex, 10 + fl * 0.65); ctx.lineTo(ex + 4, 10);
        ctx.closePath(); ctx.fill();
      }
    }

    // Iconic 1984 Wedge Supercar Body (Testarossa / Countach silhouette!)
    const bodyG = ctx.createLinearGradient(0, -48, 0, 10);
    bodyG.addColorStop(0, '#312e81');
    bodyG.addColorStop(0.55, '#1e1b4b');
    bodyG.addColorStop(1, '#0f172a');
    ctx.fillStyle = bodyG;
    ctx.strokeStyle = this.nitroActive ? '#22d3ee' : '#f472b6';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-64, 8);
    ctx.lineTo(-58, -16);
    ctx.lineTo(-40, -24);
    ctx.lineTo(-30, -44);
    ctx.lineTo(30, -44);
    ctx.lineTo(40, -24);
    ctx.lineTo(58, -16);
    ctx.lineTo(64, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Louvered rear windshield reflecting the neon sunset
    const glassG = ctx.createLinearGradient(0, -42, 0, -22);
    glassG.addColorStop(0, '#f43f8e');
    glassG.addColorStop(0.5, '#3b0764');
    glassG.addColorStop(1, '#22d3ee');
    ctx.fillStyle = glassG;
    ctx.beginPath();
    ctx.moveTo(-27, -41); ctx.lineTo(27, -41); ctx.lineTo(35, -24); ctx.lineTo(-35, -24);
    ctx.closePath();
    ctx.fill();
    // Rear window slats
    ctx.strokeStyle = 'rgba(8, 4, 28, 0.72)';
    ctx.lineWidth = 2;
    for (let l = -36; l <= -28; l += 4) {
      ctx.beginPath(); ctx.moveTo(-28, l); ctx.lineTo(28, l); ctx.stroke();
    }

    // Iconic 80's rear spoiler wing!
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = this.nitroActive ? '#22d3ee' : '#f43f8e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-58, -26, 116, 7, 3);
    ctx.fill();
    ctx.stroke();

    // Full-width synthwave taillight strip (flares bright white-red when braking!)
    ctx.fillStyle = this.keys.brake ? '#ffffff' : '#f43f5e';
    ctx.shadowColor = '#f43f5e';
    ctx.shadowBlur = this.keys.brake ? 20 : 12;
    ctx.fillRect(-52, -13, 34, 8);
    ctx.fillRect(18, -13, 34, 8);
    ctx.shadowBlur = 0;

    // License plate ("84")
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-13, -12, 26, 11);
    ctx.fillStyle = '#08041c';
    ctx.font = '900 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('84', 0, -3.5);

    ctx.restore();
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/turbo-84', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No 1984 legends yet — hit the gas!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.score <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'turbo-84',
      name,
      score: Math.floor(this.score),
      sector: this.zone,
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this._step(dt);
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootTurbo84 = () => {
  if (!window.__turbo84) {
    window.__turbo84 = new Turbo84Game();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootTurbo84, { once: true });
} else {
  bootTurbo84();
}
