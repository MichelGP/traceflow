// Turbo 84 Deluxe — Endless 80's OutRun-Style Neon Synthwave Arcade Racer (Slot 13).
// Balanced 3-class OutRun pacing, 5 selectable 1984 rides, OutRun Drift-Boosts, Slipstream drafting,
// 3-2-1-GO Rocket Launch, Jump Ramps + Airtime, rib-vaulted Neon Tunnels + acoustic echo,
// Tokyo Synthwave Rain + wet reflections, Rival Supercar Duels, Nitro Shunt takedowns,
// Clutch Slow-Mo saves, OutRun Fever ribbons, 4-station FM Stereo, Gamepad API & CRT toggle!

import { TurboAudio } from './audio.js';
import {
  EndlessRoad, ZONES, CARS, SPEED_CLASSES, getBlendedPalette,
  SEG_LEN, ROAD_W, CAMERA_H, DRAW_DIST, CHECKPOINT_SEGS,
} from './road.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('turbo-84');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:turbo-84';
const PREFS_KEY = 'traceflow-turbo84:prefs:v2';

class Turbo84Game {
  constructor() {
    this.canvas = document.getElementById('t84-canvas');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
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
    this.rainDrops = Array.from({ length: 58 }, () => ({
      x: Math.random(),
      y: Math.random(),
      l: 14 + Math.random() * 18,
      s: 1.5 + Math.random() * 1.3,
    }));

    const prefs = this._loadPrefs();
    this.speedClassId = SPEED_CLASSES[prefs.speed] ? prefs.speed : 'arcade';
    this.carId = CARS.some((c) => c.id === prefs.car) ? prefs.car : 'testarossa';
    this.crtEnabled = !!prefs.crt;
    document.body.classList.toggle('crt-on', this.crtEnabled);

    this.state = 'title'; // 'title' | 'countdown' | 'playing' | 'gameover'
    this.countdown = 0;
    this.lastCountStep = 4;

    this.playerX = 0;
    this.playerZ = 0;
    this.speed = 0;
    this.visualSteer = 0;
    this.horizonRoll = 0;
    this.skyOffset = 0;

    // Advanced arcade driving states
    this.driftAngle = 0;
    this.driftCharge = 0;
    this.driftBoostTimer = 0;
    this.slipstream = 0;
    this.airY = 0;
    this.airVy = 0;
    this.graceTimer = 0;
    this.slowMoTimer = 0;
    this.feverTrails = [];

    this.timeLeft = 38.0;
    this.lastBeepSec = 99;
    this.score = 0;
    this.zone = 1;
    this.nearMisses = 0;
    this.topMph = 0;
    this.rivalsBeaten = 0;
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

    this.curFov = 96;
    this.smoothCamY = null;
    this.smoothSteer = 0;
    this.smoothDt = 1 / 60;
    this._hudAccum = 0;
    this._hudCache = { eq: [] };
    this._drawSegs = [];
    this._carsBySeg = new Map();
    this._carListPool = [];

    this.keys = { left: false, right: false, brake: false, nitro: false };
    this.touchDrag = { active: false, id: null, startX: 0, startPlayerX: 0, targetX: 0 };

    this._cacheDom();
    this._buildGaragePickers();
    this._syncStationUi();
    this.dom.btnCrt.classList.toggle('active', this.crtEnabled);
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

  _loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; }
  }

  _savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        speed: this.speedClassId,
        car: this.carId,
        crt: this.crtEnabled,
      }));
    } catch { /* ignore */ }
  }

  _speedClass() { return SPEED_CLASSES[this.speedClassId] || SPEED_CLASSES.arcade; }
  _car() { return CARS.find((c) => c.id === this.carId) || CARS[0]; }

  _haptic(ms = 14) {
    try { navigator.vibrate?.(ms); } catch { /* ignore */ }
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudZone: document.getElementById('hud-zone'),
      hudTime: document.getElementById('hud-time'),
      timerBox: document.getElementById('timer-box'),
      hudMph: document.getElementById('hud-mph'),
      btnRadio: document.getElementById('btn-radio'),
      radioLbl: document.getElementById('radio-lbl'),
      btnCrt: document.getElementById('btn-crt'),
      btnMute: document.getElementById('btn-mute'),
      nitroFill: document.getElementById('nitro-fill'),
      eqBars: Array.from(document.querySelectorAll('#eq-bars span')),
      zoneBanner: document.getElementById('zone-banner'),
      rivalChip: document.getElementById('rival-chip'),
      statusChip: document.getElementById('status-chip'),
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
      garageBox: document.getElementById('garage-box'),
      speedPicker: document.getElementById('speed-picker'),
      carPicker: document.getElementById('car-picker'),
      rankBadge: document.getElementById('rank-badge'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statZone: document.getElementById('stat-zone'),
      statTopMph: document.getElementById('stat-topmph'),
      statNear: document.getElementById('stat-near'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _buildGaragePickers() {
    this.dom.speedPicker.querySelectorAll('.seg-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.speed === this.speedClassId);
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.speedClassId = btn.dataset.speed;
        this._savePrefs();
        this.dom.speedPicker.querySelectorAll('.seg-opt').forEach((b) => b.classList.toggle('active', b.dataset.speed === this.speedClassId));
      });
    });

    this.dom.carPicker.innerHTML = '';
    for (const car of CARS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `car-opt${car.id === this.carId ? ' active' : ''}`;
      btn.dataset.car = car.id;
      btn.title = `${car.name} (${car.tag})`;
      btn.innerHTML = `
        <span class="car-swatch" style="background:linear-gradient(135deg,${car.bodyTop},${car.trim})"></span>
        <span>${car.plate}</span>
      `;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.carId = car.id;
        this._savePrefs();
        this.dom.carPicker.querySelectorAll('.car-opt').forEach((b) => b.classList.toggle('active', b.dataset.car === this.carId));
      });
      this.dom.carPicker.appendChild(btn);
    }
  }

  _syncStationUi() {
    const st = this.audio.getStation();
    this.dom.radioLbl.textContent = st.label.split(' ')[0];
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

    this.dom.btnRadio.addEventListener('click', () => {
      this.audio.unlock();
      const st = this.audio.nextStation();
      this._syncStationUi();
      this._showCallout('1984 CAR STEREO', `📻 ${st.label}`, 950);
    });

    this.dom.btnCrt.addEventListener('click', () => {
      this.crtEnabled = !this.crtEnabled;
      document.body.classList.toggle('crt-on', this.crtEnabled);
      this.dom.btnCrt.classList.toggle('active', this.crtEnabled);
      this._savePrefs();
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

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') { e.preventDefault(); this.keys.left = true; }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); this.keys.right = true; }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); this.keys.brake = true; }
      else if (k === 'arrowup' || k === 'w') { e.preventDefault(); }
      else if (k === 'r') { this.dom.btnRadio.click(); }
      else if (k === 'v') { this.dom.btnCrt.click(); }
      else if (k === 'm') { this.dom.btnMute.click(); }
      else if (k === ' ' || k === 'shift') {
        e.preventDefault();
        if (this.state === 'playing') this._tryStartNitro();
        this.keys.nitro = true;
      } else if (k === 'enter' && (this.state === 'title' || this.state === 'gameover')) {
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
    wireHold(this.dom.btnNitro, 'nitro', () => { if (this.state === 'playing') this._tryStartNitro(); });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      this.touchDrag.active = true;
      this.touchDrag.id = e.pointerId;
      this.touchDrag.startX = e.clientX;
      this.touchDrag.startPlayerX = this.playerX;
      this.touchDrag.targetX = this.playerX;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.touchDrag.active || e.pointerId !== this.touchDrag.id || this.state !== 'playing') return;
      const dx = (e.clientX - this.touchDrag.startX) / Math.max(120, Math.min(240, this.viewW * 0.46));
      this.touchDrag.targetX = Math.max(-1.58, Math.min(1.58, this.touchDrag.startPlayerX + dx));
    });
    const endDrag = (e) => {
      if (this.touchDrag.active && e.pointerId === this.touchDrag.id) {
        this.touchDrag.active = false;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  _pollGamepad() {
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const gp = pads && pads[0];
      if (!gp) return { steer: 0, brake: false, nitro: false };
      const rawX = Math.abs(gp.axes[0] || 0) > 0.12 ? gp.axes[0] : 0;
      const dLeft = gp.buttons[14]?.pressed ? -1 : 0;
      const dRight = gp.buttons[15]?.pressed ? 1 : 0;
      const brake = !!(gp.buttons[1]?.pressed || gp.buttons[6]?.pressed);
      const nitro = !!(gp.buttons[0]?.pressed || gp.buttons[7]?.pressed || gp.buttons[5]?.pressed);
      return { steer: Math.max(-1, Math.min(1, rawX || (dLeft + dRight))), brake, nitro };
    } catch {
      return { steer: 0, brake: false, nitro: false };
    }
  }

  _tryStartNitro() {
    if (!this.nitroActive && this.nitro >= 18) {
      this.nitroActive = true;
      this.audio.playNitroIgnite();
      this._haptic(28);
      const mphMax = Math.round(this._speedClass().mph * 1.42 * this._car().speedMult);
      this._showCallout(`${mphMax} MPH HYPER-DRIVE`, '⚡ NITRO OVERDRIVE!', 900);
    }
  }

  _startRun() {
    const sc = this._speedClass();
    this.runStartMs = performance.now();
    trackEvent('turbo-84', 'start');
    this.road.setTrafficScale(sc.trafficScale);
    this.road.reset();

    this.state = 'countdown';
    this.countdown = 2.4;
    this.lastCountStep = 4;

    this.playerX = 0;
    this.playerZ = 0;
    this.speed = 0;
    this.visualSteer = 0;
    this.horizonRoll = 0;
    this.skyOffset = 0;
    this.driftAngle = 0;
    this.driftCharge = 0;
    this.driftBoostTimer = 0;
    this.slipstream = 0;
    this.airY = 0;
    this.airVy = 0;
    this.graceTimer = 0;
    this.slowMoTimer = 0;
    this.feverTrails = [];

    this.timeLeft = sc.timeStart;
    this.lastBeepSec = 99;
    this.score = 0;
    this.zone = 1;
    this.nearMisses = 0;
    this.topMph = 0;
    this.rivalsBeaten = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.nitro = 45;
    this.nitroActive = false;
    this.crashTimer = 0;
    this.shake = 0;
    this.particles = [];
    this.popups = [];
    this.curFov = 96;
    this.smoothCamY = null;
    this.smoothSteer = 0;
    this._hudAccum = 1;
    this._hudCache = { eq: [] };
    this.touchDrag.active = false;
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);

    this.dom.overlay.classList.add('hidden');
    this.dom.zoneBanner.textContent = `${ZONES[0].name} · ${sc.name}`;
    this.dom.rivalChip.classList.add('hidden');
    this.dom.statusChip.classList.add('hidden');
    this.audio.setDriving(true);
    this._showCallout('HOLD ⚡ NITRO ON GO FOR ROCKET START!', 'READY… 3', 800);
  }

  _computeRank() {
    if (this.score >= 38000) return 'S++';
    if (this.score >= 25000) return 'S+';
    if (this.score >= 16000) return 'S';
    if (this.score >= 10000) return 'A';
    if (this.score >= 5500) return 'B';
    if (this.score >= 2500) return 'C';
    return 'D';
  }

  _endRun() {
    this.state = 'gameover';
    this.nitroActive = false;
    this.audio.setDriving(false);
    const distKm = (this.playerZ / (SEG_LEN * 125)).toFixed(1);
    const rank = this._computeRank();
    trackEvent('turbo-84', 'gameover', {
      score: Math.floor(this.score),
      sector: this.zone,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `TIME EXPIRED · ZONE ${this.zone} · ${this._car().name.toUpperCase()}`;
    this.dom.ovTitle.textContent = 'RUN COMPLETE';
    this.dom.ovDesc.textContent = `${distKm} km across neon highways · ${this.rivalsBeaten} Rival${this.rivalsBeaten === 1 ? '' : 's'} beaten · ${this.nearMisses} Near-Misses!`;
    this.dom.rankBadge.innerHTML = `ARCADE RANK <strong>${rank}</strong>`;
    this.dom.rankBadge.classList.remove('hidden');
    this.dom.statScore.textContent = Math.floor(this.score).toLocaleString();
    this.dom.statZone.textContent = String(this.zone);
    this.dom.statTopMph.textContent = `${this.topMph}`;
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
    if (this.particles.length > 240) this.particles.splice(0, this.particles.length - 240);
  }

  _emitSmoke(x, y, color) {
    this.particles.push({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 45,
      vy: -25 - Math.random() * 35,
      life: 0.38, maxLife: 0.38, color, size: 7 + Math.random() * 6, spark: false,
    });
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1.0 });
    if (this.popups.length > 16) this.popups.shift();
  }

  _step(rawDt) {
    const damp = (rate, stepDt) => 1 - Math.exp(-rate * stepDt);

    // Smooth camera FOV & hill height across boosts and crests
    const targetFov = this.state === 'playing'
      ? (this.nitroActive ? 110 : (this.driftBoostTimer > 0 ? 104 : (this.slipstream > 0.35 ? 100 : 96)))
      : 96;
    this.curFov += (targetFov - this.curFov) * damp(7.5, rawDt);

    const camBaseSeg = this.road.segmentByZ(this.playerZ);
    const camPct = (this.playerZ % SEG_LEN) / SEG_LEN;
    const targetPlayerY = camBaseSeg.p1.world.y + (camBaseSeg.p2.world.y - camBaseSeg.p1.world.y) * camPct;
    if (this.smoothCamY === null) {
      this.smoothCamY = targetPlayerY;
    } else {
      this.smoothCamY += (targetPlayerY - this.smoothCamY) * damp(14, rawDt);
      const dy = this.smoothCamY - targetPlayerY;
      if (dy > 180) this.smoothCamY = targetPlayerY + 180;
      else if (dy < -180) this.smoothCamY = targetPlayerY - 180;
    }

    // Dramatic Clutch Slow-Mo scaling!
    if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
    const dt = this.slowMoTimer > 0 ? rawDt * 0.36 : rawDt;

    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - rawDt * 34);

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
      this.popups[i].life -= dt * 1.15;
      if (this.popups[i].life <= 0) this.popups.splice(i, 1);
    }

    // Throttled GPU-composited EQ visualizer bars (~20 Hz)
    this._hudAccum += rawDt;
    const hudTick = this._hudAccum >= 0.05;
    if (hudTick) {
      this._hudAccum %= 0.05;
      const eq = this.audio.getEQBars(this.dom.eqBars.length);
      for (let i = 0; i < this.dom.eqBars.length; i++) {
        const q = Math.round(Math.max(0.14, eq[i]) * 50) / 50;
        if (this._hudCache.eq[i] !== q) {
          this._hudCache.eq[i] = q;
          this.dom.eqBars[i].style.transform = `scaleY(${q})`;
        }
      }
    }

    if (this.state === 'title' || this.state === 'gameover') {
      // Smooth attract-mode cruise behind the title card
      this.playerZ += 3600 * dt;
      this.road.ensureAhead(this.playerZ);
      this.road.updateTraffic(dt, this.playerZ, 4500);
      const seg = this.road.segmentByZ(this.playerZ);
      this.skyOffset += (seg?.curve || 0) * 0.0012 * dt * 3600 * 0.01;
      return;
    }

    const gp = this._pollGamepad();
    const brakeDown = this.keys.brake || gp.brake;
    const nitroDown = this.keys.nitro || gp.nitro;

    // 3-2-1-GO Starting Grid Rocket Launch!
    if (this.state === 'countdown') {
      this.countdown -= rawDt;
      const step = Math.ceil(this.countdown / 0.78);
      if (step < this.lastCountStep && step >= 1) {
        this.lastCountStep = step;
        this.audio.playCountdown(false);
        this._showCallout('HOLD ⚡ NITRO ON GO!', `READY… ${step}`, 720);
      }
      if (nitroDown && Math.random() < 0.45) {
        this._emitSmoke(this.viewW / 2 - 40, this.viewH * 0.88, 'rgba(244, 114, 182, 0.75)');
        this._emitSmoke(this.viewW / 2 + 40, this.viewH * 0.88, 'rgba(244, 114, 182, 0.75)');
      }
      this.audio.updateEngine(nitroDown ? 0.55 : 0.12, false, false, false, false, false);
      if (this.countdown <= 0) {
        this.state = 'playing';
        this.audio.playCountdown(true);
        if (nitroDown) {
          this.speed = this._speedClass().topSpeed * 0.62;
          this.driftBoostTimer = 0.85;
          this.score += 350;
          this.shake = 6;
          this._haptic(35);
          this._emitSparks(this.viewW / 2, this.viewH * 0.86, '#22d3ee', 20, 320);
          this._showCallout('PERFECT LAUNCH +350!', '🚀 ROCKET START!', 1050);
        } else {
          this.speed = 2400;
          this._showCallout('BEAT THE CHECKPOINT CLOCK', 'GO! TURBO 84', 950);
        }
      }
      return;
    }

    // Active Playing Loop
    const sc = this._speedClass();
    const car = this._car();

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
    if (this.graceTimer > 0) this.graceTimer = Math.max(0, this.graceTimer - dt);
    if (this.driftBoostTimer > 0) this.driftBoostTimer = Math.max(0, this.driftBoostTimer - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Jump Ramp Airtime Physics
    if (this.airY > 0 || this.airVy > 0) {
      this.airY += this.airVy * dt;
      this.airVy -= 680 * dt;
      if (this.airY <= 0) {
        this.airY = 0;
        this.airVy = 0;
        this.shake = Math.max(this.shake, 7);
        this._haptic(20);
        this._emitSparks(this.viewW / 2, this.viewH * 0.87, '#f472b6', 14, 240);
      }
    }

    // Nitro logic
    if (nitroDown && this.nitro >= 18 && !this.nitroActive) {
      this._tryStartNitro();
    }
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 26);
      if (this.nitro <= 0 || (!nitroDown && this.nitro < 8)) {
        this.nitroActive = false;
      }
    } else {
      this.nitro = Math.min(100, this.nitro + dt * 2.4 * car.nitroCharge);
    }

    // Steering input (Keyboard + Gamepad + Touch Drag)
    const keySteer = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const steerInput = Math.abs(gp.steer) > 0.1 ? gp.steer : keySteer;

    const curSeg = this.road.segmentByZ(this.playerZ);
    const baseTop = (sc.topSpeed + Math.min(1650, (this.zone - 1) * 240)) * car.speedMult;
    const nitroTop = (sc.nitroSpeed + Math.min(1400, (this.zone - 1) * 220)) * car.speedMult;
    const speedRatio = Math.min(1.45, this.speed / Math.max(1, sc.topSpeed));

    // Slipstream Drafting Detection!
    const carZOffset = SEG_LEN * 5.6;
    const playerFrontZ = this.playerZ + carZOffset;
    let drafting = false;
    if (this.airY <= 5 && speedRatio > 0.5) {
      for (const tc of this.road.cars) {
        const dz = tc.z - playerFrontZ;
        if (dz > SEG_LEN * 2.8 && dz < SEG_LEN * 24 && Math.abs(tc.x - this.playerX) < 0.36) {
          drafting = true;
          break;
        }
      }
    }
    if (drafting) {
      this.slipstream = Math.min(1, this.slipstream + dt * 1.45);
      this.nitro = Math.min(100, this.nitro + dt * 11 * car.nitroCharge);
    } else {
      this.slipstream = Math.max(0, this.slipstream - dt * 2.2);
    }

    // OutRun Drift-Boost Logic!
    const absSteer = Math.abs(this.touchDrag.active ? this.visualSteer : steerInput);
    const steeringDir = Math.sign(this.touchDrag.active ? this.visualSteer : steerInput);
    const wantDrift = this.airY <= 2 && speedRatio > 0.48 && absSteer > 0.35 && (brakeDown || Math.abs(curSeg?.curve || 0) > 2.2);

    if (wantDrift) {
      this.driftAngle += (steeringDir * 0.36 - this.driftAngle) * damp(9, dt);
      this.driftCharge = Math.min(1, this.driftCharge + dt * 0.72);
    } else {
      if (this.driftCharge >= 0.48 && this.airY <= 2) {
        // Release charged Drift-Boost slingshot!
        this.driftBoostTimer = 1.05;
        this.nitro = Math.min(100, this.nitro + 18 * car.nitroCharge);
        this.score += 300;
        this.shake = Math.max(this.shake, 5);
        this.audio.playDriftBoost();
        this._haptic(22);
        this._emitSparks(this.viewW / 2, this.viewH * 0.87, '#22d3ee', 16, 280);
        this._addPopup(this.viewW / 2, this.viewH * 0.72, '🔥 DRIFT BOOST +300', '#22d3ee');
      }
      this.driftCharge = Math.max(0, this.driftCharge - dt * 2.5);
      this.driftAngle *= Math.pow(0.06, dt);
    }

    // Balanced Non-Linear Acceleration & Speed Ceiling!
    const offRoad = this.airY <= 2 && Math.abs(this.playerX) > 1.04;
    const offRoadTop = sc.topSpeed * 0.56;
    const bonusSpeed = (this.driftBoostTimer > 0 ? 1850 : 0) + (this.slipstream > 0.35 ? 1250 * this.slipstream : 0);
    const targetTop = this.nitroActive
      ? nitroTop + (this.driftBoostTimer > 0 ? 900 : 0)
      : (offRoad ? offRoadTop : baseTop + bonusSpeed);

    if (brakeDown && !wantDrift) {
      this.speed = Math.max(1200, this.speed - 7800 * dt);
    } else if (brakeDown && wantDrift) {
      // Drift trims just ~10% speed so you hold razor arcade momentum around hairpins!
      const driftCap = targetTop * 0.9;
      if (this.speed > driftCap) this.speed = Math.max(driftCap, this.speed - 3600 * dt);
      else this.speed = Math.min(driftCap, this.speed + 2400 * car.accelMult * dt);
    } else if (this.speed < targetTop) {
      // Non-linear torque: snappy low-gear launch, smooth upper-gear climb
      const lowGearBoost = this.speed < baseTop * 0.68 ? 1.45 : 0.78;
      const boostMult = this.nitroActive ? 2.2 : (this.driftBoostTimer > 0 ? 1.9 : 1.0);
      this.speed = Math.min(targetTop, this.speed + 3600 * car.accelMult * lowGearBoost * boostMult * dt);
    } else {
      // Smooth progressive drag (forgiving on shoulders!)
      const drag = offRoad ? 3400 : 2800;
      this.speed = Math.max(targetTop, this.speed - drag * dt);
    }

    const prevZ = this.playerZ;
    this.playerZ += this.speed * dt;
    this.road.ensureAhead(this.playerZ);
    this.road.updateTraffic(dt, this.playerZ, baseTop);

    // Frame-rate-independent velocity-damped steering & smooth touch drag
    if (!this.touchDrag.active) {
      const steerDamp = Math.max(0.72, 1.06 - speedRatio * 0.24);
      const driftTurnBonus = wantDrift ? 1.24 : 1.0;
      const steerRate = 2.05 * car.gripMult * steerDamp * driftTurnBonus * Math.min(1, 0.42 + speedRatio * 0.7);
      this.smoothSteer += (steerInput - this.smoothSteer) * damp(22, dt);
      this.playerX += this.smoothSteer * steerRate * dt;
      this.visualSteer += (this.smoothSteer - this.visualSteer) * damp(11, dt);
    } else {
      const prevX = this.playerX;
      this.playerX += (this.touchDrag.targetX - this.playerX) * damp(24, dt);
      const dragVel = dt > 0 ? (this.playerX - prevX) / dt : 0;
      const targetVis = Math.max(-1, Math.min(1, dragVel * 0.45));
      this.visualSteer += (targetVis - this.visualSteer) * damp(12, dt);
      this.smoothSteer = this.visualSteer;
    }

    // Centrifugal curve pull (reduced slightly during active grip/drift)
    const curvePull = (curSeg?.curve || 0) * speedRatio * speedRatio * (0.24 / car.gripMult) * (wantDrift ? 0.76 : 1.0) * dt;
    this.playerX -= curvePull;
    this.playerX = Math.max(-1.62, Math.min(1.62, this.playerX));
    if (this.touchDrag.active) {
      this.touchDrag.targetX = Math.max(-1.58, Math.min(1.58, this.touchDrag.targetX - curvePull));
    }

    // Smooth camera horizon banking into corners!
    const targetRoll = -(curSeg?.curve || 0) * speedRatio * 0.009;
    this.horizonRoll += (targetRoll - this.horizonRoll) * damp(5.5, dt);
    this.skyOffset += (curSeg?.curve || 0) * speedRatio * dt * 16;

    // Score ticks up continuously
    const fever = this.combo >= 10;
    const mult = (1 + this.combo * 0.22) * (this.nitroActive ? 1.45 : 1) * (fever ? 1.3 : 1) * sc.scoreMult;
    this.score += (this.speed / 95) * dt * mult;

    // Boost Pads, Jump Ramps & Checkpoints at visual car Z!
    const prevIdx = Math.floor((prevZ + carZOffset) / SEG_LEN);
    const curIdx = Math.floor((this.playerZ + carZOffset) / SEG_LEN);
    for (let idx = prevIdx; idx <= curIdx; idx++) {
      const seg = this.road.segmentAt(idx);
      if (!seg) continue;

      if (seg.boostPad && !seg.boostPad.hit && this.airY <= 8 && Math.abs(this.playerX - seg.boostPad.x) < 0.46) {
        seg.boostPad.hit = true;
        this.speed = Math.min(nitroTop + 1400, this.speed + 2600);
        this.driftBoostTimer = Math.max(this.driftBoostTimer, 0.9);
        this.nitro = Math.min(100, this.nitro + 28 * car.nitroCharge);
        this.score += 350;
        this.shake = Math.max(this.shake, 5);
        this.audio.playBoostPad();
        this._haptic(20);
        this._emitSparks(this.viewW / 2, this.viewH * 0.84, '#22d3ee', 16, 300);
        this._addPopup(this.viewW / 2, this.viewH * 0.72, '⚡ TURBO PAD +350', '#22d3ee');
      }

      if (seg.jumpRamp && !seg.jumpRamp.hit && this.airY <= 8 && Math.abs(this.playerX - seg.jumpRamp.x) < 0.44) {
        seg.jumpRamp.hit = true;
        this.airVy = 320 + speedRatio * 140;
        this.airY = 2;
        this.nitro = Math.min(100, this.nitro + 22 * car.nitroCharge);
        this.score += 400;
        this.audio.playJump();
        this._haptic(24);
        this._addPopup(this.viewW / 2, this.viewH * 0.66, '🚀 AIRTIME +400!', '#f472b6');
      }

      if (seg.isCheckpoint && !seg.checkpointHit) {
        seg.checkpointHit = true;
        const clutch = this.timeLeft < 1.8;
        this.zone++;
        const ext = Math.max(15, sc.timeExtBase - Math.floor((this.zone - 2) * 0.7));
        this.timeLeft = Math.min(58, this.timeLeft + ext);
        this.nitro = Math.min(100, this.nitro + 35);
        let bonus = 1200 + this.zone * 320;
        let subMsg = `+${ext}s EXTENDED · +${bonus}`;

        // Rival Duel Resolution!
        if (this.road.rival && this.road.rival.active) {
          const rv = this.road.rival;
          rv.active = false;
          if (this.playerZ + carZOffset >= rv.z - SEG_LEN * 2) {
            this.rivalsBeaten++;
            bonus += 2000;
            subMsg = `🏆 BEAT ${rv.name} (+2000) · +${ext}s`;
          } else {
            subMsg = `${rv.name} ESCAPED · +${ext}s`;
          }
          this.dom.rivalChip.classList.add('hidden');
        }

        if (clutch) {
          bonus += 1000;
          this.slowMoTimer = 0.42;
          subMsg = `CLUTCH SAVE +1000 · +${ext}s!`;
        }
        this.score += bonus;
        const zName = ZONES[(this.zone - 1) % ZONES.length].name;
        this.dom.zoneBanner.textContent = `${zName} · ${sc.name}`;
        this.audio.playCheckpoint();
        this._haptic(35);
        this._showCallout(`${subMsg} · ${zName}`, clutch ? 'CLUTCH CHECKPOINT!' : `CHECKPOINT ${this.zone - 1}!`, 1750);

        // Spawn a Rival Boss every even zone!
        if (this.zone % 2 === 0) {
          const rv = this.road.spawnRival(this.playerZ, this.zone, baseTop);
          setTimeout(() => {
            if (this.state === 'playing' && this.road.rival?.active) {
              this._showCallout('BEAT THEM TO THE NEXT CHECKPOINT (+2000)', `⚔ RIVAL: ${rv.name}!`, 1500);
            }
          }, 1850);
        }
      }
    }

    // Traffic Collision, Nitro Shunt Takedown, Stereo Doppler Whoosh & Near-Miss!
    for (const tc of this.road.cars) {
      const dz = tc.z - playerFrontZ;
      const dx = Math.abs(this.playerX - tc.x);

      // Stereo-panned Doppler Whoosh when flying past!
      if (!tc.passedSound && dz < 0 && dz > -SEG_LEN * 3 && this.speed > 5500) {
        tc.passedSound = true;
        this.audio.playPassWhoosh((tc.x - this.playerX) * 0.9);
      }

      // Skip collisions while flying cleanly airborne over cars!
      if (this.airY > 24) continue;

      if (Math.abs(dz) < SEG_LEN * 1.1 && dx < (tc.w + car.hitbox) && tc.bumpedTimer <= 0 && this.graceTimer <= 0) {
        tc.bumpedTimer = 0.8;
        const pushDir = tc.x >= this.playerX ? 1 : -1;
        if (this.nitroActive) {
          // NITRO SHUNT TAKEDOWN! Knock traffic sideways in golden sparks without losing momentum!
          tc.shuntedVx = pushDir * 4.2;
          this.speed *= 0.88;
          this.score += 500;
          this.shake = 12;
          this.audio.playShunt();
          this._haptic(30);
          this._emitSparks(this.viewW / 2 + pushDir * 45, this.viewH * 0.82, '#22d3ee', 22, 340);
          this._emitSparks(this.viewW / 2 + pushDir * 45, this.viewH * 0.82, '#facc15', 16, 280);
          this._addPopup(this.viewW / 2, this.viewH * 0.67, '⚡ NITRO SHUNT +500!', '#22d3ee');
        } else {
          // Balanced forgiving arcade bounce (58% speed retention + brief grace blink!)
          tc.shuntedVx = pushDir * 1.8;
          this.speed = Math.max(2400, this.speed * 0.58);
          this.driftBoostTimer = 0;
          this.driftCharge = 0;
          this.combo = 0;
          this.comboTimer = 0;
          this.crashTimer = 0.5;
          this.graceTimer = 0.85;
          this.shake = 16;
          this.audio.playCrash();
          this._haptic(45);
          this._emitSparks(this.viewW / 2, this.viewH * 0.82, '#facc15', 22, 340);
          this._emitSparks(this.viewW / 2, this.viewH * 0.82, '#f43f8e', 16, 270);
          this._addPopup(this.viewW / 2, this.viewH * 0.68, '💥 IMPACT!', '#fb7185');
        }
      } else if (!tc.nearMissed && dz < 0 && dz > -SEG_LEN * 2.5 && dx >= (tc.w + car.hitbox - 0.02) && dx < 0.72 && this.speed > sc.topSpeed * 0.55) {
        tc.nearMissed = true;
        this.nearMisses++;
        this.combo = Math.min(10, this.combo + 1);
        this.comboTimer = 4.4;
        const pts = Math.round(220 * this.combo * sc.scoreMult);
        this.score += pts;
        this.nitro = Math.min(100, this.nitro + 18 * car.nitroCharge);
        this.audio.playNearMiss(this.combo);
        this._haptic(14);
        const sideX = this.viewW / 2 + (tc.x > this.playerX ? 68 : -68);
        this._emitSparks(sideX, this.viewH * 0.81, '#fef08a', 12, 240);
        this._addPopup(sideX, this.viewH * 0.7, this.combo === 10 ? `🔥 FEVER ×10 +${pts}` : `NEAR MISS ×${this.combo} +${pts}`, '#facc15');
      }
    }

    // Drift smoke, off-road gravel sparks & Fever light ribbons
    const driftingVisual = wantDrift || (Math.abs(this.visualSteer) > 0.5 && speedRatio > 0.6 && Math.abs(curSeg?.curve || 0) > 1.8);
    if ((driftingVisual || offRoad) && this.airY <= 4 && Math.random() < 0.6) {
      const col = offRoad ? '#f43f8e' : (this.driftCharge >= 0.48 ? 'rgba(34, 211, 238, 0.8)' : 'rgba(244, 114, 182, 0.75)');
      this._emitSmoke(this.viewW / 2 - 40, this.viewH * 0.88, col);
      this._emitSmoke(this.viewW / 2 + 40, this.viewH * 0.88, col);
    }

    if (fever || this.nitroActive || this.driftBoostTimer > 0) {
      this.feverTrails.push({ x: this.viewW / 2 + this.visualSteer * 18, y: this.viewH * 0.84 - this.airY * 0.45, life: 0.34 });
      if (this.feverTrails.length > 20) this.feverTrails.shift();
    }
    for (let i = this.feverTrails.length - 1; i >= 0; i--) {
      this.feverTrails[i].y += 210 * dt;
      this.feverTrails[i].life -= dt;
      if (this.feverTrails[i].life <= 0) this.feverTrails.splice(i, 1);
    }

    // Update audio engine (with tunnel acoustic echo + fever + off-road rumble!)
    this.audio.updateEngine(speedRatio, driftingVisual, this.nitroActive, !!curSeg?.tunnel, fever, offRoad);

    // Sync HUD (~20 Hz dirty-checked so DOM updates never cause per-frame reflows)
    const mph = Math.round((this.speed / sc.topSpeed) * sc.mph);
    if (mph > this.topMph) this.topMph = mph;
    if (!hudTick) return;

    const hc = this._hudCache;
    const mphStr = String(mph);
    if (hc.mph !== mphStr) { hc.mph = mphStr; this.dom.hudMph.textContent = mphStr; }

    const scoreStr = Math.floor(this.score).toLocaleString();
    if (hc.score !== scoreStr) { hc.score = scoreStr; this.dom.hudScore.textContent = scoreStr; }

    const zoneStr = String(this.zone);
    if (hc.zone !== zoneStr) { hc.zone = zoneStr; this.dom.hudZone.textContent = zoneStr; }

    const timeStr = this.timeLeft.toFixed(1);
    if (hc.time !== timeStr) { hc.time = timeStr; this.dom.hudTime.textContent = timeStr; }

    const low = this.timeLeft <= 8;
    if (hc.low !== low) { hc.low = low; this.dom.timerBox.classList.toggle('low', low); }

    const nitroScale = Math.round(this.nitro) / 100;
    if (hc.nitroScale !== nitroScale) {
      hc.nitroScale = nitroScale;
      this.dom.nitroFill.style.transform = `scaleX(${nitroScale})`;
    }

    const nitroReady = this.nitro >= 18;
    if (hc.nitroReady !== nitroReady) {
      hc.nitroReady = nitroReady;
      this.dom.btnNitro.classList.toggle('ready', nitroReady);
    }

    // Status chip (Drift Charge / Slipstream / Fever)
    let statusTxt = '';
    if (this.driftCharge >= 0.48) statusTxt = '🔥 RELEASE DRIFT BOOST!';
    else if (this.slipstream > 0.35) statusTxt = '💨 SLIPSTREAM +25 MPH';
    else if (this.airY > 10) statusTxt = '🚀 AIRBORNE!';
    if (hc.statusTxt !== statusTxt) {
      hc.statusTxt = statusTxt;
      if (statusTxt) {
        this.dom.statusChip.textContent = statusTxt;
        this.dom.statusChip.classList.remove('hidden');
      } else {
        this.dom.statusChip.classList.add('hidden');
      }
    }

    // Rival distance chip
    let rivalTxt = '';
    if (this.road.rival && this.road.rival.active) {
      const distM = Math.round((this.road.rival.z - playerFrontZ) / 25);
      rivalTxt = distM >= 0 ? `⚔ ${this.road.rival.name} +${distM}m` : `✓ LEADING ${this.road.rival.name} ${Math.abs(distM)}m`;
    }
    if (hc.rivalTxt !== rivalTxt) {
      hc.rivalTxt = rivalTxt;
      if (rivalTxt) {
        this.dom.rivalChip.textContent = rivalTxt;
        this.dom.rivalChip.classList.remove('hidden');
      } else {
        this.dom.rivalChip.classList.add('hidden');
      }
    }

    const comboTxt = this.combo >= 1 ? (fever ? '🔥 OUTRUN FEVER ×10' : `NEAR MISS ×${this.combo}`) : '';
    if (hc.comboTxt !== comboTxt) {
      hc.comboTxt = comboTxt;
      if (comboTxt) {
        this.dom.comboChip.textContent = comboTxt;
        this.dom.comboChip.classList.remove('hidden');
      } else {
        this.dom.comboChip.classList.add('hidden');
      }
    }
  }

  _project(p, camX, camY, camZ, camDepth, halfW, horizonY, projW, projH) {
    p.camera.x = p.world.x - camX;
    p.camera.y = p.world.y - camY;
    p.camera.z = Math.max(1, p.world.z - camZ);
    const scale = camDepth / p.camera.z;
    p.screen.scale = scale;
    p.screen.x = halfW + scale * p.camera.x * projW;
    p.screen.y = horizonY - scale * p.camera.y * projH;
    p.screen.w = scale * (ROAD_W * 0.44) * projW;
  }

  _render() {
    const ctx = this.ctx;
    const W = this.viewW;
    const H = this.viewH;
    const halfW = W / 2;
    const horizonY = H * 0.44 + this.airY * 0.16;
    const projW = Math.min(W * 0.5, H * 0.66);
    const projH = H * 0.5;

    const camDepth = 1 / Math.tan(((this.curFov / 2) * Math.PI) / 180);
    const baseSeg = this.road.segmentByZ(this.playerZ);
    const basePercent = (this.playerZ % SEG_LEN) / SEG_LEN;
    const playerY = baseSeg.p1.world.y + (baseSeg.p2.world.y - baseSeg.p1.world.y) * basePercent;
    const camY = (this.smoothCamY !== null ? this.smoothCamY : playerY) + CAMERA_H + this.airY * 1.8;
    const zone = getBlendedPalette(baseSeg.index);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Subtle Horizon Banking Roll + Screen Shake!
    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(halfW + sx, H * 0.5 + sy);
    ctx.rotate(this.horizonRoll);
    ctx.translate(-halfW, -H * 0.5);

    // 1. Seamless Morphed 80's Synthwave Sky + Twinkling Stars (3 alpha buckets, 0 string allocs)
    const skyG = ctx.createLinearGradient(0, -40, 0, horizonY + 20);
    skyG.addColorStop(0, zone.skyTop);
    skyG.addColorStop(0.58, zone.skyMid);
    skyG.addColorStop(1, zone.skyBot);
    ctx.fillStyle = skyG;
    ctx.fillRect(-60, -60, W + 120, horizonY + 90);

    for (let b = 0; b < 3; b++) {
      ctx.fillStyle = b === 0 ? 'rgba(255,255,255,0.38)' : (b === 1 ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.85)');
      for (const st of this.stars) {
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 2.2 + st.tw));
        const bucket = tw < 0.6 ? 0 : (tw < 0.82 ? 1 : 2);
        if (bucket === b) ctx.fillRect(st.x * W, st.y * H, st.r, st.r);
      }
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
    ctx.fillStyle = zone.skyMid;
    for (let s = 0; s < 6; s++) {
      const syLine = sunY + sunR * (0.1 + s * 0.145);
      const shLine = 2 + s * 1.4;
      ctx.fillRect(sunX - sunR - 2, syLine, sunR * 2 + 4, shLine);
    }
    ctx.restore();

    // 3. Two-Layer Parallax Wireframe Mountains / Tokyo Skyline
    this._drawMountains(ctx, W, horizonY, this.skyOffset * 0.8, 0.22, zone.mtnBack, zone.mtnEdge, 0.45, zone.isCity);
    this._drawMountains(ctx, W, horizonY, this.skyOffset * 1.6, 0.13, zone.mtnFront, zone.mtnEdge, 0.85, zone.isCity);

    // Ground below horizon
    ctx.fillStyle = zone.groundA;
    ctx.fillRect(-60, horizonY, W + 120, H - horizonY + 80);

    // 4. Forward Projection Pass
    let x = 0;
    let dx = -(baseSeg.curve * basePercent);
    let maxY = H + 50;
    const drawSegs = this._drawSegs;
    drawSegs.length = 0;
    const camX = this.playerX * ROAD_W * 0.44;
    const camZ = this.playerZ;

    for (let n = 0; n < DRAW_DIST; n++) {
      const seg = this.road.segmentAt(baseSeg.index + n);
      if (!seg) break;

      this._project(seg.p1, camX - x, camY, camZ, camDepth, halfW, horizonY, projW, projH);
      this._project(seg.p2, camX - x - dx, camY, camZ, camDepth, halfW, horizonY, projW, projH);

      x += dx;
      dx += seg.curve;
      seg.clip = maxY;

      if (seg.p1.camera.z <= camDepth || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) {
        continue;
      }

      const zPal = getBlendedPalette(seg.index);
      this._drawSegment(ctx, W, seg, zPal);
      maxY = seg.p2.screen.y;
      drawSegs.push(seg);
    }

    // 5. Back-to-Front Painter Pass: Props, Tunnels, Traffic & Rival Boss (pooled arrays, zero GC)
    const carsBySeg = this._carsBySeg;
    let poolIdx = 0;
    carsBySeg.clear();
    for (const tc of this.road.cars) {
      const cIdx = Math.floor(tc.z / SEG_LEN);
      if (cIdx >= baseSeg.index && cIdx < baseSeg.index + DRAW_DIST) {
        let arr = carsBySeg.get(cIdx);
        if (!arr) {
          arr = this._carListPool[poolIdx] || (this._carListPool[poolIdx] = []);
          arr.length = 0;
          poolIdx++;
          carsBySeg.set(cIdx, arr);
        }
        arr.push(tc);
      }
    }
    const rvSegIdx = (this.road.rival && this.road.rival.active) ? Math.floor(this.road.rival.z / SEG_LEN) : -1;

    for (let i = drawSegs.length - 1; i >= 0; i--) {
      const seg = drawSegs[i];
      if (seg.p1.screen.scale <= 0) continue;

      for (const sp of seg.sprites) {
        this._drawProp(ctx, seg, sp, zone.rain);
      }
      const segCars = carsBySeg.get(seg.index);
      if (segCars) {
        for (const tc of segCars) this._drawTrafficCar(ctx, seg, tc, zone.rain);
      }
      if (seg.index === rvSegIdx) {
        this._drawRivalCar(ctx, seg, this.road.rival, zone.rain);
      }
    }

    // 6. Night Headlight Cones on the Asphalt!
    if (zone.night || baseSeg.tunnel) {
      ctx.save();
      const hg = ctx.createRadialGradient(halfW + this.visualSteer * 24, H * 0.78, 12, halfW + this.visualSteer * 35, H * 0.62, H * 0.34);
      hg.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
      hg.addColorStop(1, 'transparent');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(halfW - 35, H * 0.84);
      ctx.lineTo(halfW - 140 + this.visualSteer * 55, H * 0.5);
      ctx.lineTo(halfW + 140 + this.visualSteer * 55, H * 0.5);
      ctx.lineTo(halfW + 35, H * 0.84);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 7. Slipstream Wind Ribbons & Nitro Warp Lines!
    if (this.slipstream > 0.25) {
      ctx.save();
      ctx.strokeStyle = `rgba(34, 211, 238, ${this.slipstream * 0.75})`;
      ctx.lineWidth = 2.2;
      for (const side of [-1, 1]) {
        const off = ((this.time * 520) % 140);
        ctx.beginPath();
        ctx.moveTo(halfW + side * 24, H * 0.58 + off * 0.25);
        ctx.quadraticCurveTo(halfW + side * 56, H * 0.7, halfW + side * 66, H * 0.88);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.nitroActive || this.driftBoostTimer > 0) {
      ctx.save();
      ctx.strokeStyle = this.nitroActive ? 'rgba(34, 211, 238, 0.52)' : 'rgba(250, 204, 21, 0.38)';
      ctx.lineWidth = this.nitroActive ? 2.2 : 1.6;
      const lines = this.nitroActive ? 18 : 10;
      for (let k = 0; k < lines; k++) {
        const ang = (Math.PI * 2 * k) / lines + (this.time * 0.3);
        const r0 = Math.min(W, H) * (0.28 + ((this.time * 4 + k * 0.37) % 0.28));
        const r1 = r0 + Math.min(W, H) * (this.nitroActive ? 0.24 : 0.14);
        ctx.beginPath();
        ctx.moveTo(halfW + Math.cos(ang) * r0, horizonY + Math.sin(ang) * r0);
        ctx.lineTo(halfW + Math.cos(ang) * r1, horizonY + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Tokyo Diagonal Synthwave Rain!
    if (zone.rain && !baseSeg.tunnel) {
      ctx.save();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const rd of this.rainDrops) {
        const rx = ((rd.x + this.time * 0.35 * rd.s) % 1) * W;
        const ry = ((rd.y + this.time * 1.45 * rd.s) % 1) * H;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - rd.l * 0.28, ry + rd.l);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 9. Fever / Nitro Light Ribbons behind Player Car
    if (this.feverTrails.length > 2) {
      ctx.save();
      for (const side of [-38, 38]) {
        ctx.strokeStyle = this.combo >= 10 ? '#f43f8e' : '#22d3ee';
        ctx.lineWidth = 4;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        this.feverTrails.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x + side, pt.y);
          else ctx.lineTo(pt.x + side, pt.y);
        });
        ctx.stroke();
      }
      ctx.restore();
    }

    // 10. Particles (Smoke & Sparks)
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.maxLife);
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
    }
    ctx.globalAlpha = 1;

    // 11. Selectable 1984 Supercar / Cyber Bike (with Jump Shadow Separation!)
    this._drawPlayerCar(ctx, halfW, Math.round(H * 0.85), Math.min(1.15, Math.max(0.74, W / 560)));

    // 12. Floating Popups
    ctx.font = '900 italic 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = '#08041c';
      ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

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
    ctx.moveTo(-step - 40, horizonY + 2);
    for (let x = -step - 40; x <= W + step * 2 + 40; x += step) {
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
    ctx.lineTo(W + step * 2 + 40, horizonY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawSegment(ctx, W, seg, pal) {
    const { x: x1, y: y1, w: w1 } = seg.p1.screen;
    const { x: x2, y: y2, w: w2 } = seg.p2.screen;
    const y1o = y1 + 0.65;
    const d = seg.dark;

    // Ground band + glowing synthwave grid line (0.65px overlap avoids sub-pixel hairline gaps)
    ctx.fillStyle = seg.tunnel ? '#050312' : (d ? pal.groundA : pal.groundB);
    ctx.fillRect(-60, y2, W + 120, y1 - y2 + 1.2);
    if (!d && !seg.tunnel) {
      ctx.strokeStyle = pal.gridLine;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-60, y2);
      ctx.lineTo(W + 60, y2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Rumble strips
    const r1 = w1 * 0.14;
    const r2 = w2 * 0.14;
    ctx.fillStyle = d ? pal.rumbleA : pal.rumbleB;
    this._quad(ctx, x1 - w1 - r1, y1o, x1 - w1, y1o, x2 - w2, y2, x2 - w2 - r2, y2);
    this._quad(ctx, x1 + w1, y1o, x1 + w1 + r1, y1o, x2 + w2 + r2, y2, x2 + w2, y2);

    // Asphalt highway (darker glossy shade inside tunnels)
    ctx.fillStyle = seg.isCheckpoint ? '#fef08a' : (seg.tunnel ? (d ? '#0b0e1e' : '#11162c') : (d ? pal.roadA : pal.roadB));
    this._quad(ctx, x1 - w1, y1o, x1 + w1, y1o, x2 + w2, y2, x2 - w2, y2);

    // Glowing edge lines
    const e1 = Math.max(1.2, w1 * 0.025);
    const e2 = Math.max(1, w2 * 0.025);
    ctx.fillStyle = pal.edgeCol;
    this._quad(ctx, x1 - w1, y1o, x1 - w1 + e1, y1o, x2 - w2 + e2, y2, x2 - w2, y2);
    this._quad(ctx, x1 + w1 - e1, y1o, x1 + w1, y1o, x2 + w2, y2, x2 + w2 - e2, y2);

    // 3-lane dashed neon dividers
    if (!d) {
      const lw1 = Math.max(1.2, w1 * 0.022);
      const lw2 = Math.max(1, w2 * 0.022);
      ctx.fillStyle = pal.laneCol;
      ctx.globalAlpha = 0.85;
      for (const laneFrac of [-0.33, 0.33]) {
        const lx1 = x1 + w1 * laneFrac;
        const lx2 = x2 + w2 * laneFrac;
        this._quad(ctx, lx1 - lw1, y1o, lx1 + lw1, y1o, lx2 + lw2, y2, lx2 - lw2, y2);
      }
      ctx.globalAlpha = 1;
    }

    // Glowing Boost Pad
    if (seg.boostPad) {
      const bx1 = x1 + w1 * seg.boostPad.x;
      const bx2 = x2 + w2 * seg.boostPad.x;
      const bw1 = w1 * 0.22;
      const bw2 = w2 * 0.22;
      ctx.fillStyle = seg.boostPad.hit ? '#34d399' : '#22d3ee';
      this._quad(ctx, bx1 - bw1, y1o, bx1 + bw1, y1o, bx2 + bw2, y2, bx2 - bw2, y2);
      ctx.fillStyle = '#fef08a';
      this._quad(ctx, bx1 - bw1 * 0.5, y1o, bx1 + bw1 * 0.5, y1o, bx2 + bw2 * 0.5, y2, bx2 - bw2 * 0.5, y2);
    }

    // Glowing Magenta Jump Ramp!
    if (seg.jumpRamp) {
      const rx1 = x1 + w1 * seg.jumpRamp.x;
      const rx2 = x2 + w2 * seg.jumpRamp.x;
      const rw1 = w1 * 0.24;
      const rw2 = w2 * 0.24;
      const lift = Math.max(3, w2 * 0.09);
      ctx.fillStyle = '#f43f8e';
      this._quad(ctx, rx1 - rw1, y1o, rx1 + rw1, y1o, rx2 + rw2, y2 - lift, rx2 - rw2, y2 - lift);
      ctx.fillStyle = '#fef08a';
      this._quad(ctx, rx1 - rw1 * 0.45, y1o, rx1 + rw1 * 0.45, y1o, rx2 + rw2 * 0.45, y2 - lift, rx2 - rw2 * 0.45, y2 - lift);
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

  _drawProp(ctx, seg, sp, wetRoad) {
    const { x, y, w, scale } = seg.p1.screen;
    if (y >= seg.clip) return;
    const hUnit = scale * this.viewH * 0.5 * 280;
    if (hUnit < 2) return;

    const needsClip = (y + 6 + (wetRoad ? w * 0.1 : 0)) > seg.clip;
    if (needsClip) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-60, -60, this.viewW + 120, seg.clip + 60);
      ctx.clip();
    }

    if (sp.kind === 'tunnelrib') {
      // Rib-vaulted Neon Synthwave Tunnel Arch!
      const archH = Math.max(12, w * 0.88);
      ctx.fillStyle = 'rgba(6, 4, 22, 0.72)';
      ctx.beginPath();
      ctx.moveTo(x - w * 1.35, y);
      ctx.lineTo(x - w * 1.35, y - archH * 0.72);
      ctx.quadraticCurveTo(x, y - archH * 1.45, x + w * 1.35, y - archH * 0.72);
      ctx.lineTo(x + w * 1.35, y);
      ctx.lineTo(x + w * 1.12, y);
      ctx.lineTo(x + w * 1.12, y - archH * 0.62);
      ctx.quadraticCurveTo(x, y - archH * 1.18, x - w * 1.12, y - archH * 0.62);
      ctx.lineTo(x - w * 1.12, y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = sp.color;
      ctx.lineWidth = Math.max(2, w * 0.045);
      ctx.beginPath();
      ctx.moveTo(x - w * 1.14, y);
      ctx.lineTo(x - w * 1.14, y - archH * 0.62);
      ctx.quadraticCurveTo(x, y - archH * 1.18, x + w * 1.14, y - archH * 0.62);
      ctx.lineTo(x + w * 1.14, y);
      ctx.stroke();
    } else if (sp.kind === 'arch') {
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
      if (wetRoad) {
        ctx.globalAlpha = 0.2;
        ctx.fillStyle = sp.color;
        ctx.fillRect(x - w * 0.9, y, w * 1.8, Math.max(2, w * 0.08));
        ctx.globalAlpha = 1;
      }
    } else if (sp.kind === 'checkpoint' || sp.kind === 'startgate') {
      const isStart = sp.kind === 'startgate';
      const gH = Math.max(14, w * 0.88);
      const pW = Math.max(3, w * 0.09);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = isStart ? '#facc15' : '#22d3ee';
      ctx.lineWidth = Math.max(1.5, w * 0.02);
      ctx.fillRect(x - w * 1.16 - pW, y - gH, pW, gH);
      ctx.strokeRect(x - w * 1.16 - pW, y - gH, pW, gH);
      ctx.fillRect(x + w * 1.16, y - gH, pW, gH);
      ctx.strokeRect(x + w * 1.16, y - gH, pW, gH);
      const bH = Math.max(6, gH * 0.28);
      ctx.fillStyle = isStart ? '#1e1b4b' : '#f43f8e';
      ctx.fillRect(x - w * 1.16 - pW, y - gH, w * 2.32 + pW * 2, bH);
      ctx.strokeStyle = '#fef08a';
      ctx.strokeRect(x - w * 1.16 - pW, y - gH, w * 2.32 + pW * 2, bH);
      if (bH > 11) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 italic ${Math.round(bH * 0.65)}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isStart ? 'TURBO 84 · START' : 'CHECKPOINT', x, y - gH + bH * 0.52);
      }
      // Animated 3-2-1-GO starting grid lights!
      if (isStart && bH > 10) {
        const lit = this.state === 'playing' ? 4 : (4 - this.lastCountStep);
        for (let l = 0; l < 3; l++) {
          const lx = x + (l - 1) * (w * 0.28);
          const ly = y - gH + bH + Math.max(5, bH * 0.36);
          ctx.fillStyle = this.state === 'playing' ? '#22c55e' : (l < lit ? '#f43f5e' : '#1e293b');
          ctx.beginPath();
          ctx.arc(lx, ly, Math.max(3, bH * 0.22), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      const px = x + w * sp.offset;
      const sc = (sp.scale || 1) * Math.max(4, w * 0.42);
      if (sp.kind === 'palm') {
        const lean = sp.offset < 0 ? -sc * 0.16 : sc * 0.16;
        ctx.strokeStyle = '#140826';
        ctx.lineWidth = Math.max(2, sc * 0.09);
        ctx.beginPath();
        ctx.moveTo(px, y);
        ctx.quadraticCurveTo(px + lean * 0.4, y - sc * 0.75, px + lean, y - sc * 1.45);
        ctx.stroke();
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
        const tw = sc * 0.42;
        const th = sc * 1.65;
        ctx.fillStyle = '#090e24';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(1.2, sc * 0.03);
        ctx.fillRect(px - tw / 2, y - th, tw, th);
        ctx.strokeRect(px - tw / 2, y - th, tw, th);
        if (tw > 8) {
          ctx.fillStyle = '#e879f9';
          for (let r = 1; r < 5; r++) ctx.fillRect(px - tw * 0.3, y - th + (th * r) / 5.5, tw * 0.6, Math.max(1.5, th * 0.05));
        }
      } else if (sp.kind === 'desert' || sp.kind === 'laser') {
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
        const bw = sc * 1.05;
        const bh = sc * 0.48;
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
          ctx.font = `900 italic ${Math.round(bh * 0.42)}px ui-monospace, monospace`;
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

    if (needsClip) ctx.restore();
  }

  _drawTrafficCar(ctx, seg, car, wetRoad) {
    const pct = (car.z % SEG_LEN) / SEG_LEN;
    const x = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct;
    const y = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
    const w = seg.p1.screen.w + (seg.p2.screen.w - seg.p1.screen.w) * pct;
    if (y >= seg.clip || w < 14) return;

    const cx = x + w * car.x;
    const cw = Math.max(8, w * car.w * 1.35);
    const ch = car.kind === 'truck' ? cw * 0.92 : (car.kind === 'van' ? cw * 0.68 : cw * 0.52);

    const needsClip = (y + (wetRoad ? ch * 0.48 + 2 : ch * 0.18 + 2)) > seg.clip;
    if (needsClip) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-60, -60, this.viewW + 120, seg.clip + 60);
      ctx.clip();
    }

    // Wet Tokyo road reflection under taillights!
    if (wetRoad) {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fillRect(cx - cw * 0.36, y + 1, cw * 0.72, ch * 0.42);
    }

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(cx, y, cw * 0.56, Math.max(2, ch * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();

    // Tires
    ctx.fillStyle = '#050811';
    ctx.fillRect(cx - cw * 0.48, y - ch * 0.28, cw * 0.16, ch * 0.28);
    ctx.fillRect(cx + cw * 0.32, y - ch * 0.28, cw * 0.16, ch * 0.28);

    // Body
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

    if (car.kind !== 'truck') {
      ctx.fillStyle = 'rgba(34, 211, 238, 0.28)';
      ctx.fillRect(cx - cw * 0.28, y - ch * 0.88, cw * 0.56, ch * 0.28);
    }

    // Taillights + Blinking Amber Turn Signal when changing lanes!
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(cx - cw * 0.4, y - ch * 0.46, cw * 0.24, Math.max(2, ch * 0.13));
    ctx.fillRect(cx + cw * 0.16, y - ch * 0.46, cw * 0.24, Math.max(2, ch * 0.13));

    if (car.blinkTimer > 0 && Math.floor(this.time * 10) % 2 === 0) {
      const goRight = car.pendingLane > car.x;
      ctx.fillStyle = '#facc15';
      const bx = goRight ? cx + cw * 0.24 : cx - cw * 0.42;
      ctx.fillRect(bx, y - ch * 0.54, cw * 0.18, Math.max(3, ch * 0.18));
    }

    if (needsClip) ctx.restore();
  }

  _drawRivalCar(ctx, seg, rv, wetRoad) {
    const pct = (rv.z % SEG_LEN) / SEG_LEN;
    const x = seg.p1.screen.x + (seg.p2.screen.x - seg.p1.screen.x) * pct;
    const y = seg.p1.screen.y + (seg.p2.screen.y - seg.p1.screen.y) * pct;
    const w = seg.p1.screen.w + (seg.p2.screen.w - seg.p1.screen.w) * pct;
    if (y >= seg.clip || w < 14) return;

    const cx = x + w * rv.x;
    const cw = Math.max(12, w * 0.42);
    const ch = cw * 0.48;

    const needsClip = (y + (wetRoad ? ch * 0.48 + 2 : ch * 0.18 + 2)) > seg.clip;
    if (needsClip) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-60, -60, this.viewW + 120, seg.clip + 60);
      ctx.clip();
    }

    if (wetRoad) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
      ctx.fillRect(cx - cw * 0.4, y + 1, cw * 0.8, ch * 0.45);
    }

    // Glowing Rival Supercar Silhouette
    ctx.fillStyle = '#1e1b4b';
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = Math.max(1.8, cw * 0.045);
    ctx.beginPath();
    ctx.moveTo(cx - cw * 0.52, y - ch * 0.12);
    ctx.lineTo(cx - cw * 0.44, y - ch * 0.62);
    ctx.lineTo(cx - cw * 0.28, y - ch);
    ctx.lineTo(cx + cw * 0.28, y - ch);
    ctx.lineTo(cx + cw * 0.44, y - ch * 0.62);
    ctx.lineTo(cx + cw * 0.52, y - ch * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rival Spoiler & Blazing Neon Strip
    ctx.fillStyle = '#f43f8e';
    ctx.fillRect(cx - cw * 0.44, y - ch * 0.72, cw * 0.88, Math.max(2, ch * 0.12));
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(cx - cw * 0.36, y - ch * 0.42, cw * 0.72, Math.max(2, ch * 0.14));

    // Floating Rival Tag
    if (cw > 26) {
      ctx.font = `900 ${Math.min(13, Math.max(9, Math.round(cw * 0.18)))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#facc15';
      ctx.fillText(`⚔ ${rv.name}`, cx, y - ch - 8);
    }

    if (needsClip) ctx.restore();
  }

  _drawPlayerCar(ctx, cx, cy, sc) {
    const car = this._car();
    const isBike = car.id === 'cyberbike';
    const bounce = this.state === 'playing' && this.airY <= 2
      ? Math.sin(this.time * 34) * (Math.abs(this.playerX) > 1.04 ? 3.8 : 1.0)
      : 0;
    const wobble = this.crashTimer > 0 ? Math.sin(this.time * 42) * 0.2 * (this.crashTimer / 0.5) : 0;
    const tilt = this.visualSteer * (isBike ? 0.22 : 0.085) + this.driftAngle * 0.42 + wobble;
    const airOffset = this.airY * 0.55;
    const boostFire = this.nitroActive || this.driftBoostTimer > 0;

    ctx.save();
    if (this.graceTimer > 0 && Math.floor(this.time * 18) % 2 === 0) ctx.globalAlpha = 0.55;

    // Ground Shadow (stays on road while car flies off jump ramps!)
    ctx.save();
    ctx.translate(cx + this.visualSteer * 18, cy + 12);
    ctx.scale(sc * Math.max(0.55, 1 - this.airY * 0.0025), sc * Math.max(0.55, 1 - this.airY * 0.0025));
    const ug = ctx.createRadialGradient(0, 0, 6, 0, 0, isBike ? 52 : 82);
    ug.addColorStop(0, boostFire ? 'rgba(34, 211, 238, 0.72)' : car.glow);
    ug.addColorStop(1, 'transparent');
    ctx.fillStyle = ug;
    ctx.beginPath();
    ctx.ellipse(0, 0, isBike ? 48 : 84, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.translate(cx + this.visualSteer * 18, cy + bounce - airOffset);
    ctx.scale(sc * (1 + this.airY * 0.0014), sc * (1 + this.airY * 0.0014));
    ctx.rotate(tilt);

    if (isBike) {
      // Iconic Neo-Tokyo Cyber Bike Silhouette!
      ctx.fillStyle = '#050811';
      ctx.beginPath(); ctx.roundRect(-14, -4, 28, 28, 6); ctx.fill();
      if (boostFire) {
        const fl = 28 + Math.sin(this.time * 55) * 9;
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath(); ctx.moveTo(-8, 14); ctx.lineTo(0, 14 + fl); ctx.lineTo(8, 14); ctx.closePath(); ctx.fill();
      }
      const bg = ctx.createLinearGradient(0, -52, 0, 12);
      bg.addColorStop(0, car.bodyTop); bg.addColorStop(1, car.bodyBot);
      ctx.fillStyle = bg; ctx.strokeStyle = boostFire ? '#22d3ee' : car.trim; ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-22, 6); ctx.lineTo(-18, -26); ctx.lineTo(-9, -48); ctx.lineTo(9, -48); ctx.lineTo(18, -26); ctx.lineTo(22, 6);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Rider helmet
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, -50, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(-14, -12, 28, 6);
      ctx.restore();
      return;
    }

    // Wide 1984 Rear Tires
    ctx.fillStyle = '#050811';
    ctx.beginPath();
    ctx.roundRect(-62, -6, 22, 26, 4);
    ctx.roundRect(40, -6, 22, 26, 4);
    ctx.fill();

    // Lower Diffuser
    ctx.fillStyle = '#111827';
    ctx.fillRect(-46, 2, 92, 14);

    // Twin Plasma Afterburners (Nitro or Drift-Boost!)
    if (boostFire) {
      const fl = (this.nitroActive ? 30 : 20) + Math.sin(this.time * 55) * 9;
      for (const ex of [-24, 24]) {
        ctx.fillStyle = this.nitroActive ? '#22d3ee' : '#facc15';
        ctx.beginPath();
        ctx.moveTo(ex - 9, 10); ctx.lineTo(ex, 10 + fl); ctx.lineTo(ex + 9, 10);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(ex - 4, 10); ctx.lineTo(ex, 10 + fl * 0.65); ctx.lineTo(ex + 4, 10);
        ctx.closePath(); ctx.fill();
      }
    }

    // Wedge Supercar Body
    const bodyG = ctx.createLinearGradient(0, -48, 0, 10);
    bodyG.addColorStop(0, car.bodyTop);
    bodyG.addColorStop(0.55, car.bodyMid);
    bodyG.addColorStop(1, car.bodyBot);
    ctx.fillStyle = bodyG;
    ctx.strokeStyle = boostFire ? '#22d3ee' : car.trim;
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

    // Louvered Rear Windshield
    const glassG = ctx.createLinearGradient(0, -42, 0, -22);
    glassG.addColorStop(0, '#f43f8e');
    glassG.addColorStop(0.5, '#3b0764');
    glassG.addColorStop(1, '#22d3ee');
    ctx.fillStyle = glassG;
    ctx.beginPath();
    ctx.moveTo(-27, -41); ctx.lineTo(27, -41); ctx.lineTo(35, -24); ctx.lineTo(-35, -24);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 4, 28, 0.72)';
    ctx.lineWidth = 2;
    for (let l = -36; l <= -28; l += 4) {
      ctx.beginPath(); ctx.moveTo(-28, l); ctx.lineTo(28, l); ctx.stroke();
    }

    // Rear Spoiler Wing (DeLorean Flux gets glowing cyan flux coils!)
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = boostFire ? '#22d3ee' : car.trim;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-58, -26, 116, 7, 3);
    ctx.fill();
    ctx.stroke();

    // Full-Width Synthwave Taillights (fast layered glow without expensive shadowBlur)
    ctx.fillStyle = this.keys.brake ? 'rgba(244, 63, 94, 0.36)' : 'rgba(244, 63, 94, 0.22)';
    ctx.fillRect(-58, -18, 46, 18);
    ctx.fillRect(12, -18, 46, 18);
    ctx.fillStyle = this.keys.brake ? 'rgba(251, 113, 133, 0.55)' : 'rgba(244, 63, 94, 0.38)';
    ctx.fillRect(-55, -15, 40, 12);
    ctx.fillRect(15, -15, 40, 12);
    ctx.fillStyle = this.keys.brake ? '#ffffff' : '#f43f5e';
    ctx.fillRect(-52, -13, 34, 8);
    ctx.fillRect(18, -13, 34, 8);

    // License Plate
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-15, -12, 30, 11);
    ctx.fillStyle = '#08041c';
    ctx.font = '900 8.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(car.plate, 0, -3.5);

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
    if (scores.length && scores[0]?.name) {
      this.road.setChampionTag(scores[0].name);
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
      this.road.setChampionTag(result.scores[0].name);
      this.dom.lbList.innerHTML = result.scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _loop(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - this._last) / 1000));
    this._last = now;
    if (rawDt >= 0.003 && rawDt <= 0.04) {
      this.smoothDt += (rawDt - this.smoothDt) * 0.35;
    } else {
      this.smoothDt = rawDt || (1 / 60);
    }
    this._step(this.smoothDt);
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
