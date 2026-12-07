// Saucer Zap — Nonstop, High-Impact Plasma Rail-Gunner vs. Alien Saucer Armada!
// Zero mascot pauses, continuous overlapping wave streams, rapid auto-recharging plasma cells
// with kill refunds, 5x-streak Chain-Lightning Hyper-Beam, sweeping searchlights, tractor beams,
// localized saucer-origin explosions (zero screen flash!), and Dreadnought Motherships!

import { SaucerAudio } from './audio.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('saucer-zap');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:saucer-zap';
const SAUCERS_PER_WAVE = 10;
const MAX_CELLS = 6;

const SAUCER_TYPES = {
  scout:      { name: 'Scout',      hp: 1, pts: 150,  r: 28, speed: 175, color: '#22d3ee', dome: '#cffafe' },
  abductor:   { name: 'Abductor',   hp: 1, pts: 260,  r: 27, speed: 215, color: '#f472b6', dome: '#fce7f3' },
  cruiser:    { name: 'Cruiser',    hp: 2, pts: 420,  r: 34, speed: 155, color: '#fb923c', dome: '#fef3c7' },
  golden:     { name: 'Warp UFO',   hp: 1, pts: 800,  r: 25, speed: 300, color: '#facc15', dome: '#fef9c3' },
  mothership: { name: 'Mothership', hp: 5, pts: 1800, r: 58, speed: 92,  color: '#f43f5e', dome: '#fecdd3' },
};

class SaucerZapGame {
  constructor() {
    this.canvas = document.getElementById('zap-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new SaucerAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = 480;
    this.h = 640;
    this.horizonY = 500;
    this.bgCanvas = document.createElement('canvas');
    this.bgCtx = this.bgCanvas.getContext('2d');

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.round = 1;
    this.score = 0;
    this.totalZapped = 0;
    this.streak = 0;
    this.overdriveTimer = 0;
    this.scoreSubmitted = false;
    this.runStartMs = 0;

    this.roundResults = []; // 'hit' | 'miss' (length 0..10)
    this.spawnedInWave = 0;
    this.spawnTimer = 0;
    this.mothershipSpawned = false;

    this.ammo = MAX_CELLS;
    this.ammoRecharge = 0;

    this.saucers = [];
    this.beams = [];
    this.chainArcs = [];
    this.fireballs = [];
    this.spikes = [];
    this.shards = [];
    this.smokes = [];
    this.particles = [];
    this.ripples = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.stars = this._genStars(90);
    this.buildings = this._genCity(24);
    this.shootingStars = [];

    this.aim = { x: 240, y: 260, active: false };
    this.shake = 0;
    this.hitstop = 0;
    this.cannonRecoil = 0;
    this.cannonHeat = 0;
    this.bannerTimer = 0;
    this.time = 0;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._renderConsole();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudRound: document.getElementById('hud-round'),
      hudScore: document.getElementById('hud-score'),
      hudStreak: document.getElementById('hud-streak'),
      hudOverdrive: document.getElementById('hud-overdrive'),
      btnMute: document.getElementById('btn-mute'),
      roundBanner: document.getElementById('round-banner'),
      bannerSub: document.getElementById('banner-sub'),
      bannerMain: document.getElementById('banner-main'),
      ammoCells: document.getElementById('ammo-cells'),
      quotaLbl: document.getElementById('quota-lbl'),
      hitPips: document.getElementById('hit-pips'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statRound: document.getElementById('stat-round'),
      statZapped: document.getElementById('stat-zapped'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _genStars(n) {
    const out = [];
    let s = 1337;
    const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < n; i++) {
      out.push({ x: r(), y: r() * 0.78, rad: 0.6 + r() * 1.6, ph: r() * 6.28, sp: 1 + r() * 2.2 });
    }
    return out;
  }

  _genCity(n) {
    const out = [];
    let s = 777;
    const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < n; i++) {
      out.push({
        xFrac: i / n,
        wFrac: 1 / n + 0.008,
        h: 22 + r() * 58,
        antenna: r() > 0.65,
        winSeed: Math.floor(r() * 999),
      });
    }
    return out;
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.w = Math.max(260, rect.width);
    this.h = Math.max(260, rect.height);
    this.horizonY = this.h * 0.80;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this._rebuildBgLayer();
    if (!this.aim.active) {
      this.aim.x = this.w * 0.5;
      this.aim.y = this.h * 0.42;
    }
  }

  _rebuildBgLayer() {
    this.bgCanvas.width = this.canvas.width;
    this.bgCanvas.height = this.canvas.height;
    const ctx = this.bgCtx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Pre-rendered twilight sky + synth sun + cyber-city skyline + ground grid
    const sky = ctx.createLinearGradient(0, 0, 0, this.horizonY);
    sky.addColorStop(0, '#030612');
    sky.addColorStop(0.55, '#0f0e30');
    sky.addColorStop(1, '#31104d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.w, this.h);

    const sunR = Math.min(78, this.w * 0.16);
    const sunG = ctx.createLinearGradient(0, this.horizonY - sunR * 1.3, 0, this.horizonY);
    sunG.addColorStop(0, 'rgba(250, 204, 21, 0.42)');
    sunG.addColorStop(1, 'rgba(244, 63, 94, 0.28)');
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(this.w * 0.5, this.horizonY - sunR * 0.2, sunR, 0, Math.PI * 2);
    ctx.fill();

    for (const b of this.buildings) {
      const bx = b.xFrac * this.w;
      const bw = b.wFrac * this.w;
      ctx.fillStyle = '#070a18';
      ctx.fillRect(bx, this.horizonY - b.h, bw, b.h + 8);
      if (b.antenna) {
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.6)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.5, this.horizonY - b.h);
        ctx.lineTo(bx + bw * 0.5, this.horizonY - b.h - 14);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      for (let wy = this.horizonY - b.h + 7; wy < this.horizonY - 6; wy += 10) {
        if ((wy + b.winSeed) % 3 !== 0) ctx.fillRect(bx + 4, wy, Math.max(3, bw - 8), 3);
      }
    }
  }

  _quotaForRound(r) {
    return Math.min(9, 6 + Math.floor((r - 1) / 2));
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

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.aim.x = e.clientX - rect.left;
      this.aim.y = e.clientY - rect.top;
      this.aim.active = true;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.unlock();
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.aim.x = x;
      this.aim.y = y;
      this.aim.active = true;
      if (this.state === 'playing') {
        this._fireRailgun(x, y);
      }
    });
  }

  _startRun() {
    this.state = 'playing';
    this.round = 1;
    this.score = 0;
    this.totalZapped = 0;
    this.streak = 0;
    this.overdriveTimer = 0;
    this.ammo = MAX_CELLS;
    this.ammoRecharge = 0;
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    this.runStartMs = performance.now();

    this.saucers = [];
    this.beams = [];
    this.chainArcs = [];
    this.fireballs = [];
    this.spikes = [];
    this.shards = [];
    this.smokes = [];
    this.particles = [];
    this.ripples = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.shake = 0;
    this.cannonHeat = 0;

    this.dom.overlay.classList.add('hidden');
    trackEvent('saucer-zap', 'start');
    this._beginWave(1, false);
  }

  _beginWave(r, fromClear) {
    this.round = r;
    this.roundResults = [];
    this.spawnedInWave = 0;
    this.mothershipSpawned = false;
    this.spawnTimer = fromClear ? 0.55 : 0.25;
    this.ammo = MAX_CELLS;
    const isBossWave = r % 3 === 0;
    this._showBanner(
      isBossWave ? `⚠ WAVE ${r} · MOTHERSHIP DETECTED` : `WAVE ${r} · NEED ${this._quotaForRound(r)}/${SAUCERS_PER_WAVE}`,
      isBossWave ? 'DREADNOUGHT INVASION!' : 'SKY ASSAULT INCOMING',
      1.6
    );
    if (isBossWave) this.audio.playMothershipAlert();
    this._updateHud();
    this._renderConsole();
  }

  _showBanner(sub, main, dur = 1.45) {
    this.dom.bannerSub.textContent = sub;
    this.dom.bannerMain.textContent = main;
    this.dom.roundBanner.classList.remove('hidden');
    this.bannerTimer = dur;
  }

  _pickSaucerKind() {
    const roll = Math.random();
    if (this.round >= 2 && roll < 0.12) return 'golden';
    if (this.round >= 2 && roll < 0.36) return 'cruiser';
    if (roll < 0.66) return 'abductor';
    return 'scout';
  }

  _spawnSaucer(forcedKind = null, countTowardWave = true, originPos = null) {
    const kind = forcedKind || this._pickSaucerKind();
    const def = SAUCER_TYPES[kind];
    const speedMult = 1 + (this.round - 1) * 0.095;
    const scaleR = Math.max(0.84, Math.min(1.15, this.w / 440));
    const r = def.r * scaleR;

    const fromSide = kind === 'mothership' || (!originPos && Math.random() < 0.6);
    const goRight = Math.random() < 0.5;
    let sx;
    let sy;
    let vx;
    let vy;

    if (originPos) {
      sx = originPos.x;
      sy = originPos.y;
      vx = (goRight ? 1 : -1) * def.speed * speedMult * 0.9;
      vy = 45 + Math.random() * 55;
    } else if (kind === 'mothership') {
      sx = goRight ? -r : this.w + r;
      sy = Math.max(76, this.horizonY * 0.24);
      vx = (goRight ? 1 : -1) * def.speed * (1 + this.round * 0.04);
      vy = 0;
    } else if (fromSide) {
      sx = goRight ? -r : this.w + r;
      sy = 64 + Math.random() * (this.horizonY - 155);
      vx = (goRight ? 1 : -1) * def.speed * speedMult * (0.88 + Math.random() * 0.26);
      vy = (Math.random() - 0.5) * 90;
    } else {
      sx = this.w * (0.14 + Math.random() * 0.72);
      sy = this.horizonY + 12;
      vx = (goRight ? 1 : -1) * def.speed * speedMult * (0.7 + Math.random() * 0.3);
      vy = -def.speed * speedMult * (0.68 + Math.random() * 0.25);
    }

    if (countTowardWave) this.spawnedInWave++;

    this.saucers.push({
      kind,
      counted: countTowardWave,
      x: sx,
      y: sy,
      vx,
      vy,
      r,
      hp: kind === 'mothership' ? 5 + Math.floor(this.round / 3) : def.hp,
      maxHp: kind === 'mothership' ? 5 + Math.floor(this.round / 3) : def.hp,
      pts: def.pts,
      color: def.color,
      dome: def.dome,
      age: 0,
      maxAge: kind === 'mothership' ? 14 : (kind === 'golden' ? 4.2 : Math.max(4.8, 6.8 - this.round * 0.16)),
      jukeTimer: 0.75 + Math.random() * 0.65,
      tractorPhase: Math.random() * 6.28,
      deployTimer: 2.6,
      spin: Math.random() * 6.28,
      hitFlash: 0,
      escaped: false,
      dead: false,
      fallVy: 0,
      fallRot: 0,
      trail: [],
    });
  }

  _activateOverdrive(reason) {
    const wasOn = this.overdriveTimer > 0;
    this.overdriveTimer = Math.max(this.overdriveTimer, 5.5);
    this.ammo = MAX_CELLS;
    if (!wasOn) {
      this.audio.playOverdriveStart();
      this._showBanner(reason, '⚡ HYPER-BEAM OVERDRIVE!', 1.25);
    }
    this._updateHud();
    this._renderConsole();
  }

  // --- Localized Multi-Layer Saucer Explosion (ZERO full-screen strobe flash!) ---
  _spawnSaucerExplosion(x, y, color, tier = 'small') {
    const isBoss = tier === 'boss';
    const isMed = tier === 'med';

    // Smoke plume
    const smokeN = isBoss ? 6 : (isMed ? 3 : 1);
    for (let k = 0; k < smokeN; k++) {
      this.smokes.push({
        x: x + (Math.random() - 0.5) * (isBoss ? 48 : 16),
        y: y + (Math.random() - 0.5) * (isBoss ? 24 : 12),
        vx: (Math.random() - 0.5) * 35,
        vy: -20 - Math.random() * 25,
        r: isBoss ? 22 : (isMed ? 14 : 9),
        maxR: isBoss ? 78 : (isMed ? 44 : 28),
        life: 1,
        decay: isBoss ? 0.85 : 1.4,
      });
    }

    // Multi-lobe white->gold->neon fireball right at saucer (x, y)
    this.fireballs.push({ x, y, r: 8, maxR: isBoss ? 105 : (isMed ? 54 : 34), color: '#facc15', life: 1, decay: isBoss ? 2.1 : 3.4 });
    this.fireballs.push({ x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 10, r: 6, maxR: isBoss ? 78 : (isMed ? 40 : 24), color, life: 1, decay: isBoss ? 2.4 : 3.9 });

    // Sharp plasma starburst spikes
    const spCount = isBoss ? 16 : (isMed ? 10 : 7);
    const spLen = isBoss ? 88 : (isMed ? 46 : 28);
    for (let i = 0; i < spCount; i++) {
      const angle = (Math.PI * 2 * i) / spCount + (Math.random() - 0.5) * 0.35;
      this.spikes.push({ x, y, angle, len: spLen * (0.65 + Math.random() * 0.55), color, life: 1, decay: 5.2 });
    }

    // Tumbling metallic saucer hull shards
    const shCount = isBoss ? 20 : (isMed ? 11 : 7);
    for (let i = 0; i < shCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (isBoss ? 290 : (isMed ? 210 : 155)) * (0.45 + Math.random() * 0.8);
      this.shards.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        rot: Math.random() * 6.28,
        vrot: (Math.random() - 0.5) * 16,
        size: (isBoss ? 9 : (isMed ? 6.5 : 5)) * (0.7 + Math.random() * 0.6),
        color,
        life: 1,
        decay: 1.45 + Math.random() * 0.7,
      });
    }

    this._emitRipple(x, y, color, isBoss ? 150 : (isMed ? 74 : 46));
    if (isBoss) this._emitRipple(x, y, '#facc15', 105);
    this._emitBurst(x, y, color, isBoss ? 44 : (isMed ? 22 : 14), isBoss ? 320 : 220);
  }

  _fireRailgun(x, y) {
    if (this.ammo <= 0) {
      this.audio.playEmpty();
      return;
    }

    const hyper = this.overdriveTimer > 0;
    this.ammo--;
    this.cannonRecoil = 1;
    this.cannonHeat = Math.min(1, this.cannonHeat + 0.35);
    this.shake = Math.max(this.shake, hyper ? 8.5 : 5);
    this.audio.playRailgun(hyper);

    // Twin Heavy Plasma Rail-Cannons converging on tap point
    const lx = this.w * 0.18;
    const rx = this.w * 0.82;
    const by = this.h - 10;
    const col1 = hyper ? '#e879f9' : '#a3e635';
    const col2 = hyper ? '#facc15' : '#22d3ee';
    this.beams.push({ x1: lx, y1: by, x2: x, y2: y, life: 1, color: col1, hyper });
    this.beams.push({ x1: rx, y1: by, x2: x, y2: y, life: 1, color: col2, hyper });
    // Muzzle starburst sparks at cannon barrels
    this.fireballs.push({ x: lx, y: by - 12, r: 5, maxR: hyper ? 34 : 22, color: col1, life: 1, decay: 7 });
    this.fireballs.push({ x: rx, y: by - 12, r: 5, maxR: hyper ? 34 : 22, color: col2, life: 1, decay: 7 });
    this._emitRipple(x, y, hyper ? '#facc15' : '#bef264', hyper ? 54 : 36);

    const hitPad = hyper ? 1.75 : 1.5;
    let hitTarget = null;
    for (const s of this.saucers) {
      if (s.dead || s.escaped) continue;
      const dx = (x - s.x) / (s.r * hitPad);
      const dy = (y - s.y) / (s.r * (hitPad * 0.82));
      if (dx * dx + dy * dy <= 1) {
        hitTarget = s;
        break;
      }
    }

    if (hitTarget) {
      this._damageSaucer(hitTarget, hyper ? 2 : 1, hyper);
      // Hyper-Beam Chain Lightning leaps to nearby saucers!
      if (hyper) {
        let chained = 0;
        for (const other of this.saucers) {
          if (other === hitTarget || other.dead || other.escaped || chained >= 2) continue;
          if (Math.hypot(other.x - hitTarget.x, other.y - hitTarget.y) <= 220) {
            this.chainArcs.push({ x1: hitTarget.x, y1: hitTarget.y, x2: other.x, y2: other.y, life: 1, color: '#facc15' });
            this._damageSaucer(other, 2, true);
            chained++;
          }
        }
      }
    } else {
      this.streak = 0;
      this._emitBurst(x, y, '#64748b', 6, 85);
    }

    this._updateHud();
    this._renderConsole();
  }

  _damageSaucer(s, dmg, hyper) {
    if (s.dead || s.escaped) return;
    s.hp -= dmg;
    s.hitFlash = 1;

    if (s.hp > 0) {
      // Armor / Shield hit — refund 1 cell for clean aim!
      this.ammo = Math.min(MAX_CELLS, this.ammo + 1);
      this.audio.playShieldCrack();
      this.fireballs.push({ x: s.x, y: s.y, r: 5, maxR: 26, color: '#fb923c', life: 1, decay: 5 });
      this._emitBurst(s.x, s.y, '#fde047', 12, 175);
      this._addPopup(s.x, s.y - s.r * 0.6, s.kind === 'mothership' ? `HULL ${s.hp}/${s.maxHp}` : 'SHIELD CRACKED!', '#fde047');
      return;
    }

    // Saucer destroyed! Instant kill refund (+2 cells) keeps flow unstoppable!
    s.dead = true;
    s.fallVy = -85;
    this.ammo = Math.min(MAX_CELLS, this.ammo + 2);
    this.totalZapped++;
    this.streak++;

    const mult = Math.min(6, 1 + Math.floor(this.streak / 3));
    const pts = s.pts * mult;
    this.score += pts;
    if (s.counted && this.roundResults.length < SAUCERS_PER_WAVE) {
      this.roundResults.push('hit');
    }

    const isBoss = s.kind === 'mothership';
    const isMed = s.kind === 'cruiser' || s.kind === 'golden';
    this.hitstop = Math.max(this.hitstop, isBoss ? 0.12 : (hyper ? 0.035 : 0.02));
    this.shake = Math.max(this.shake, isBoss ? 18 : (isMed ? 10 : 6.5));
    this.audio.playExplode(this.streak, s.kind);
    this._spawnSaucerExplosion(s.x, s.y, s.color, isBoss ? 'boss' : (isMed ? 'med' : 'small'));

    if (isBoss) {
      for (let b = 1; b <= 3; b++) {
        this.delayedBlasts.push({
          x: s.x + (Math.random() - 0.5) * 68,
          y: s.y + (Math.random() - 0.5) * 34,
          color: b % 2 === 0 ? '#facc15' : '#f43f5e',
          timer: b * 0.09,
        });
      }
      this._activateOverdrive('MOTHERSHIP DESTROYED!');
    } else if (s.kind === 'golden') {
      this._activateOverdrive('GOLDEN WARP UFO!');
    } else if (this.streak > 0 && this.streak % 5 === 0) {
      this._activateOverdrive(`${this.streak}× SNIPER STREAK!`);
    }

    const tag = isBoss ? `MOTHERSHIP +${pts}!` : (s.kind === 'golden' ? `WARP +${pts}!` : (mult > 1 ? `+${pts} ×${mult}` : `+${pts}`));
    this._addPopup(s.x, s.y - 16, tag, isBoss || s.kind === 'golden' ? '#facc15' : '#bef264');
  }

  _checkWaveCompletion() {
    if (this.roundResults.length < SAUCERS_PER_WAVE) return;
    // Wait until any active Mothership finishes or wave saucers clear cleanly
    const bossAlive = this.saucers.some((s) => s.kind === 'mothership' && !s.dead && !s.escaped);
    if (bossAlive) return;

    const hits = this.roundResults.filter((r) => r === 'hit').length;
    const quota = this._quotaForRound(this.round);
    if (hits >= quota) {
      const perfect = hits === SAUCERS_PER_WAVE;
      const bonus = perfect ? 1500 : hits * 65;
      this.score += bonus;
      this.audio.playWaveClear(perfect);
      this._addPopup(this.w * 0.5, this.h * 0.34, perfect ? `PERFECT WAVE! +${bonus}` : `WAVE CLEAR +${bonus}`, '#facc15');
      this._beginWave(this.round + 1, true);
    } else {
      this._gameOver(hits, quota);
    }
  }

  _gameOver(hits, quota) {
    this.state = 'gameover';
    this.dom.roundBanner.classList.add('hidden');
    trackEvent('saucer-zap', 'gameover', {
      score: this.score,
      sector: this.round,
      durationMs: performance.now() - this.runStartMs,
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = `WAVE ${this.round} · QUOTA MISSED (${hits}/${quota})`;
    this.dom.ovTitle.textContent = 'INVASION BREACHED!';
    this.dom.ovDesc.textContent = `You vaporized ${this.totalZapped} saucers across ${this.round} wave${this.round === 1 ? '' : 's'}.`;
    this.dom.statScore.textContent = this.score.toLocaleString();
    this.dom.statRound.textContent = String(this.round);
    this.dom.statZapped.textContent = String(this.totalZapped);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Re-Engage Armada';
    this.dom.overlay.classList.remove('hidden');
  }

  _updateHud() {
    this.dom.hudRound.textContent = String(this.round);
    this.dom.hudScore.textContent = this.score.toLocaleString();
    const mult = Math.min(6, 1 + Math.floor(this.streak / 3));
    if (this.streak >= 3) {
      this.dom.hudStreak.textContent = `×${mult} (${this.streak})`;
      this.dom.hudStreak.classList.remove('hidden');
    } else {
      this.dom.hudStreak.classList.add('hidden');
    }
    this.dom.hudOverdrive.classList.toggle('hidden', this.overdriveTimer <= 0);
  }

  _renderConsole() {
    const hyper = this.overdriveTimer > 0;
    this.dom.ammoCells.innerHTML = '';
    for (let i = 0; i < MAX_CELLS; i++) {
      const div = document.createElement('div');
      div.className = `ammo-cell${hyper ? ' hyper' : ''}${i >= this.ammo ? ' spent' : ''}`;
      this.dom.ammoCells.appendChild(div);
    }

    const quota = this._quotaForRound(this.round);
    this.dom.quotaLbl.textContent = `NEED ${quota}/${SAUCERS_PER_WAVE}`;
    this.dom.hitPips.innerHTML = '';
    for (let i = 0; i < SAUCERS_PER_WAVE; i++) {
      const pip = document.createElement('div');
      const res = this.roundResults[i];
      pip.className = `hit-pip${res === 'hit' ? ' hit' : (res === 'miss' ? ' miss' : '')}${i === quota - 1 ? ' quota-mark' : ''}`;
      this.dom.hitPips.appendChild(pip);
    }
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/saucer-zap', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No hunters logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'saucer-zap',
      name,
      score: this.score,
      sector: this.round,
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
      const sp = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.8 + Math.random(), size: 2.2 + Math.random() * 2.8, color });
    }
    if (this.particles.length > 180) this.particles.splice(0, this.particles.length - 180);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 6, maxR, life: 1, color });
    if (this.ripples.length > 36) this.ripples.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _update(dt) {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 32);
    if (this.cannonRecoil > 0) this.cannonRecoil = Math.max(0, this.cannonRecoil - dt * 8);
    if (this.cannonHeat > 0) this.cannonHeat = Math.max(0, this.cannonHeat - dt * 1.4);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.dom.roundBanner.classList.add('hidden');
    }

    // Occasional dramatic shooting star in twilight sky
    if (Math.random() < dt * 0.45 && this.shootingStars.length < 3) {
      this.shootingStars.push({ x: Math.random() * this.w, y: Math.random() * this.horizonY * 0.4, vx: 380 + Math.random() * 240, vy: 120 + Math.random() * 80, life: 0.7 });
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const ss = this.shootingStars[i];
      ss.x += ss.vx * dt;
      ss.y += ss.vy * dt;
      ss.life -= dt;
      if (ss.life <= 0) this.shootingStars.splice(i, 1);
    }

    if (this.state === 'playing') {
      // Rapid continuous plasma capacitor recharge
      if (this.ammo < MAX_CELLS) {
        const rate = this.overdriveTimer > 0 ? 0.25 : 0.52;
        this.ammoRecharge += dt;
        if (this.ammoRecharge >= rate) {
          this.ammoRecharge -= rate;
          this.ammo++;
          this._renderConsole();
        }
      } else {
        this.ammoRecharge = 0;
      }

      // Overdrive countdown
      if (this.overdriveTimer > 0) {
        this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
        if (this.overdriveTimer === 0) {
          this._updateHud();
          this._renderConsole();
        }
      }

      // Continuous flowing UFO stream (NO dead stops!)
      const activeAlive = this.saucers.filter((s) => !s.dead && !s.escaped).length;
      const maxConcurrent = Math.min(4, 2 + Math.floor((this.round - 1) / 2));
      if (this.round % 3 === 0 && !this.mothershipSpawned && this.spawnedInWave >= 4) {
        this.mothershipSpawned = true;
        this._spawnSaucer('mothership', false);
      }

      if (this.spawnedInWave < SAUCERS_PER_WAVE && activeAlive < maxConcurrent) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this._spawnSaucer();
          // Launch overlapping pair occasionally from Wave 2+
          if (this.round >= 2 && this.spawnedInWave < SAUCERS_PER_WAVE && activeAlive + 1 < maxConcurrent && Math.random() < 0.45) {
            this._spawnSaucer();
          }
          this.spawnTimer = Math.max(0.55, 1.35 - this.round * 0.08);
        }
      }

      // Update saucers
      for (let i = this.saucers.length - 1; i >= 0; i--) {
        const s = this.saucers[i];
        s.spin += dt * 7;
        s.tractorPhase += dt * 3.2;
        if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt * 7);

        if (s.dead) {
          s.fallVy += 680 * dt;
          s.y += s.fallVy * dt;
          s.x += s.vx * 0.35 * dt;
          s.fallRot += dt * 9;
          // Burning wreckage smoke trail while plunging behind skyline!
          if (Math.random() < 0.65) {
            this.smokes.push({ x: s.x, y: s.y, vx: 0, vy: -18, r: 6, maxR: 20, life: 0.7, decay: 1.6 });
            this.particles.push({ x: s.x, y: s.y, vx: (Math.random() - 0.5) * 40, vy: -30, life: 0.5, decay: 1.8, size: 2.5, color: '#fb923c' });
          }
          if (s.y > this.horizonY + 46) this.saucers.splice(i, 1);
          continue;
        }

        if (s.escaped) {
          s.vy -= 980 * dt;
          s.y += s.vy * dt;
          if (s.y < -80) this.saucers.splice(i, 1);
          continue;
        }

        s.age += dt;
        if (s.age >= s.maxAge) {
          s.escaped = true;
          if (s.counted && this.roundResults.length < SAUCERS_PER_WAVE) {
            this.roundResults.push('miss');
            this.streak = 0;
            this._addPopup(s.x, Math.max(58, s.y), 'WARPED AWAY!', '#fb7185');
            this._updateHud();
            this._renderConsole();
          }
          continue;
        }

        if (s.kind === 'mothership') {
          s.x += s.vx * dt;
          s.y += Math.sin(this.time * 1.8) * 18 * dt;
          if (s.x < s.r + 18) s.vx = Math.abs(s.vx);
          if (s.x > this.w - s.r - 18) s.vx = -Math.abs(s.vx);
          s.deployTimer -= dt;
          if (s.deployTimer <= 0 && activeAlive < 5) {
            s.deployTimer = 3.2;
            this._spawnSaucer('scout', false, { x: s.x, y: s.y + 24 });
          }
        } else {
          if (s.kind === 'abductor') {
            s.jukeTimer -= dt;
            if (s.jukeTimer <= 0) {
              s.jukeTimer = 0.6 + Math.random() * 0.65;
              s.vx = -s.vx * (0.9 + Math.random() * 0.25);
              s.vy = (Math.random() - 0.5) * 230;
            }
          } else {
            s.vy += Math.sin(this.time * 3.8 + s.spin) * 130 * dt;
          }
          s.x += s.vx * dt;
          s.y += s.vy * dt;

          const pad = s.r + 10;
          if (s.x < pad && s.age > 0.45) { s.x = pad; s.vx = Math.abs(s.vx); }
          else if (s.x > this.w - pad && s.age > 0.45) { s.x = this.w - pad; s.vx = -Math.abs(s.vx); }
          if (s.y < pad + 14) { s.y = pad + 14; s.vy = Math.abs(s.vy) * 0.85; }
          else if (s.y > this.horizonY - s.r - 14 && s.age > 0.5) {
            s.y = this.horizonY - s.r - 14;
            s.vy = -Math.abs(s.vy) * 0.88 - 40;
          }
        }

        s.trail.push({ x: s.x, y: s.y });
        if (s.trail.length > 9) s.trail.shift();
      }

      this._checkWaveCompletion();
    }

    // Delayed Boss fireworks
    for (let i = this.delayedBlasts.length - 1; i >= 0; i--) {
      const db = this.delayedBlasts[i];
      db.timer -= dt;
      if (db.timer <= 0) {
        this.delayedBlasts.splice(i, 1);
        this.audio.playExplode(this.streak, 'cruiser');
        this._spawnSaucerExplosion(db.x, db.y, db.color, 'med');
      }
    }

    // Decay localized FX
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt * (this.beams[i].hyper ? 5.0 : 6.2);
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.chainArcs.length - 1; i >= 0; i--) {
      this.chainArcs[i].life -= dt * 5.2;
      if (this.chainArcs[i].life <= 0) this.chainArcs.splice(i, 1);
    }
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const fb = this.fireballs[i];
      fb.life -= fb.decay * dt;
      fb.r += (fb.maxR - fb.r) * Math.min(1, dt * 13);
      if (fb.life <= 0) this.fireballs.splice(i, 1);
    }
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      this.spikes[i].life -= this.spikes[i].decay * dt;
      if (this.spikes[i].life <= 0) this.spikes.splice(i, 1);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 260 * dt;
      sh.vx *= 0.96;
      sh.rot += sh.vrot * dt;
      sh.life -= sh.decay * dt;
      if (sh.life <= 0) this.shards.splice(i, 1);
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.r += (sm.maxR - sm.r) * Math.min(1, dt * 4.5);
      sm.life -= sm.decay * dt;
      if (sm.life <= 0) this.smokes.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.8;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 11);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.95;
      pt.vy = pt.vy * 0.95 + 150 * dt;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 34 * dt;
      pop.life -= dt * 1.3;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _drawLightningLine(ctx, x1, y1, x2, y2, jitter) {
    const segs = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const mx = x1 + (x2 - x1) * f + (Math.random() - 0.5) * jitter;
      const my = y1 + (y2 - y1) * f + (Math.random() - 0.5) * jitter;
      ctx.lineTo(mx, my);
    }
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  _drawSaucer(ctx, s) {
    // Glowing flight wake trail
    if (s.trail.length > 2 && !s.dead) {
      ctx.save();
      for (let i = 1; i < s.trail.length; i++) {
        const f = i / s.trail.length;
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = f * 0.28;
        ctx.lineWidth = Math.max(2, s.r * 0.28 * f);
        ctx.beginPath();
        ctx.moveTo(s.trail[i - 1].x, s.trail[i - 1].y);
        ctx.lineTo(s.trail[i].x, s.trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Dramatic Abductor tractor-beam cone (fast alpha fill, zero per-frame gradient!)
    if (s.kind === 'abductor' && !s.dead && !s.escaped && Math.sin(s.tractorPhase) > 0.15) {
      const alpha = (Math.sin(s.tractorPhase) - 0.15) * 0.2;
      ctx.fillStyle = `rgba(244, 114, 182, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(s.x - 8, s.y + 6);
      ctx.lineTo(s.x + 8, s.y + 6);
      ctx.lineTo(s.x + 40, this.horizonY);
      ctx.lineTo(s.x - 40, this.horizonY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.save();
    ctx.translate(s.x, s.y);
    if (s.dead) ctx.rotate(s.fallRot);
    else ctx.rotate(Math.max(-0.28, Math.min(0.28, s.vx * 0.0009)));

    const col = s.hitFlash > 0.2 ? '#ffffff' : s.color;

    // Fast GPU-friendly neon outer aura (replaces expensive shadowBlur!)
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.ellipse(0, 0, s.r * 1.24, s.r * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Glass dome
    ctx.fillStyle = s.dome;
    ctx.beginPath();
    ctx.ellipse(0, -s.r * 0.2, s.r * 0.5, s.r * 0.36, 0, Math.PI, 0);
    ctx.fill();

    // Metallic hull
    ctx.fillStyle = '#090f1d';
    ctx.strokeStyle = col;
    ctx.lineWidth = s.kind === 'mothership' ? 4 : 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, s.r, s.r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Perimeter UFO lights
    const lightN = s.kind === 'mothership' ? 4 : 2;
    for (let k = -lightN; k <= lightN; k++) {
      const lx = k * (s.r * (0.72 / lightN));
      const blink = Math.sin(s.spin * 2 + k) > 0;
      ctx.fillStyle = blink ? '#ffffff' : col;
      ctx.beginPath();
      ctx.arc(lx, 0, s.kind === 'mothership' ? 3.6 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shield ring for Armored Cruiser / Mothership
    if (s.hp > 1) {
      ctx.strokeStyle = s.kind === 'mothership' ? 'rgba(244, 63, 94, 0.78)' : 'rgba(250, 204, 21, 0.75)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.ellipse(0, -2, s.r * 1.18, s.r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Mothership HP bar
    if (s.kind === 'mothership' && !s.dead) {
      ctx.shadowBlur = 0;
      const bw = s.r * 1.8;
      ctx.fillStyle = 'rgba(2, 6, 15, 0.85)';
      ctx.fillRect(-bw / 2, -s.r * 0.78, bw, 6);
      ctx.fillStyle = '#f43f5e';
      ctx.fillRect(-bw / 2, -s.r * 0.78, bw * Math.max(0, s.hp / s.maxHp), 6);
    }

    ctx.restore();
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(sx, sy);

    // Blit pre-rendered static sky, sun & cyber-city skyline in 1 GPU call!
    ctx.drawImage(this.bgCanvas, 0, 0, this.w, this.h);

    // Lightweight twinkling stars + shooting stars
    ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
    for (let i = 0; i < this.stars.length; i += 2) {
      const st = this.stars[i];
      ctx.fillRect(st.x * this.w, st.y * this.horizonY, st.rad * 1.4, st.rad * 1.4);
    }
    for (const ss of this.shootingStars) {
      ctx.strokeStyle = `rgba(224, 242, 254, ${ss.life})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ss.x, ss.y);
      ctx.lineTo(ss.x - ss.vx * 0.08, ss.y - ss.vy * 0.08);
      ctx.stroke();
    }

    // Fast sweeping anti-air searchlights (zero per-frame gradient allocations!)
    ctx.fillStyle = this.overdriveTimer > 0 ? 'rgba(232, 121, 249, 0.09)' : 'rgba(56, 189, 248, 0.08)';
    for (let i = 0; i < 3; i++) {
      const bx = this.w * (0.18 + i * 0.32);
      const sway = Math.sin(this.time * (0.7 + i * 0.28) + i * 2.1) * 0.48;
      const ang = -Math.PI / 2 + sway;
      const len = this.horizonY * 1.1;
      ctx.beginPath();
      ctx.moveTo(bx - 5, this.horizonY);
      ctx.lineTo(bx + 5, this.horizonY);
      ctx.lineTo(bx + Math.cos(ang + 0.08) * len, this.horizonY + Math.sin(ang + 0.08) * len);
      ctx.lineTo(bx + Math.cos(ang - 0.08) * len, this.horizonY + Math.sin(ang - 0.08) * len);
      ctx.closePath();
      ctx.fill();
    }

    // Smoke plumes behind saucers/fireballs
    for (const sm of this.smokes) {
      ctx.fillStyle = `rgba(30, 41, 59, ${Math.max(0, sm.life * 0.55)})`;
      ctx.beginPath();
      ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Saucers
    for (const s of this.saucers) {
      this._drawSaucer(ctx, s);
    }

    // Foreground neon cyber-ridge & perspective floor grid
    ctx.fillStyle = '#060a16';
    ctx.strokeStyle = this.overdriveTimer > 0 ? 'rgba(232, 121, 249, 0.65)' : 'rgba(163, 230, 53, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-10, this.h + 10);
    ctx.lineTo(-10, this.horizonY + 6);
    ctx.lineTo(this.w * 0.14, this.horizonY - 14);
    ctx.lineTo(this.w * 0.34, this.horizonY + 6);
    ctx.lineTo(this.w * 0.54, this.horizonY - 10);
    ctx.lineTo(this.w * 0.78, this.horizonY + 7);
    ctx.lineTo(this.w * 0.92, this.horizonY - 16);
    ctx.lineTo(this.w + 10, this.horizonY + 4);
    ctx.lineTo(this.w + 10, this.h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 5; i++) {
      const gy = this.horizonY + i * ((this.h - this.horizonY) / 5);
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(this.w, gy); ctx.stroke();
    }
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(this.w * 0.5 + i * 38, this.horizonY);
      ctx.lineTo(this.w * 0.5 + i * 115, this.h);
      ctx.stroke();
    }

    // Heavy Twin Plasma Rail-Cannons at bottom corners (zero shadowBlur!)
    const cannonY = this.h - 10 + this.cannonRecoil * 9;
    const hyper = this.overdriveTimer > 0;
    [this.w * 0.18, this.w * 0.82].forEach((cx) => {
      const ang = Math.atan2(this.aim.y - cannonY, this.aim.x - cx);
      ctx.save();
      ctx.translate(cx, cannonY);
      ctx.rotate(ang);
      ctx.fillStyle = '#0b1224';
      ctx.strokeStyle = hyper ? '#e879f9' : '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.fillRect(0, -10, 38, 7);
      ctx.strokeRect(0, -10, 38, 7);
      ctx.fillRect(0, 3, 38, 7);
      ctx.strokeRect(0, 3, 38, 7);
      ctx.fillStyle = hyper ? '#facc15' : (this.cannonHeat > 0.4 ? '#bef264' : '#22d3ee');
      ctx.fillRect(4, -2.5, 32, 5);
      ctx.restore();
    });

    // Tumbling Metallic Saucer Hull Shards
    for (const sh of this.shards) {
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.globalAlpha = Math.max(0, sh.life);
      ctx.fillStyle = sh.life > 0.72 ? '#ffffff' : sh.color;
      ctx.beginPath();
      ctx.moveTo(sh.size, 0);
      ctx.lineTo(-sh.size * 0.7, -sh.size * 0.55);
      ctx.lineTo(-sh.size * 0.4, sh.size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Additive Heavy Railgun Beams, Lightning Chain Arcs, Fast Concentric Fireballs & Sparks (ZERO shadowBlur!)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const b of this.beams) {
      const a = Math.max(0, b.life);
      // Outer soft plasma halo
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = a * 0.32;
      ctx.lineWidth = (b.hyper ? 22 : 14) * a;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      // Core neon beam
      ctx.globalAlpha = a * 0.9;
      ctx.lineWidth = (b.hyper ? 9 : 5.5) * a;
      ctx.stroke();

      // Blinding white inner core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = (b.hyper ? 4 : 2.2) * a;
      ctx.stroke();

      // Crackling plasma arc wrapping the rail beam
      ctx.strokeStyle = b.hyper ? '#fef08a' : '#bef264';
      ctx.lineWidth = 1.6 * a;
      this._drawLightningLine(ctx, b.x1, b.y1, b.x2, b.y2, b.hyper ? 18 : 11);
    }

    for (const ca of this.chainArcs) {
      const a = Math.max(0, ca.life);
      ctx.strokeStyle = ca.color;
      ctx.globalAlpha = a * 0.85;
      ctx.lineWidth = 3.2 * a;
      this._drawLightningLine(ctx, ca.x1, ca.y1, ca.x2, ca.y2, 22);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3 * a;
      this._drawLightningLine(ctx, ca.x1, ca.y1, ca.x2, ca.y2, 14);
    }

    // Fast 3-layer concentric fireballs (zero per-frame RadialGradient allocations!)
    for (const fb of this.fireballs) {
      const a = Math.max(0, fb.life);
      ctx.fillStyle = fb.color;
      ctx.globalAlpha = a * 0.42;
      ctx.beginPath(); ctx.arc(fb.x, fb.y, fb.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.globalAlpha = a * 0.68;
      ctx.beginPath(); ctx.arc(fb.x, fb.y, fb.r * 0.56, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = a * 0.9;
      ctx.beginPath(); ctx.arc(fb.x, fb.y, fb.r * 0.25, 0, Math.PI * 2); ctx.fill();
    }

    for (const sp of this.spikes) {
      const a = Math.max(0, sp.life);
      const len = sp.len * (1.25 - a * 0.4);
      ctx.strokeStyle = sp.life > 0.6 ? '#ffffff' : sp.color;
      ctx.globalAlpha = a;
      ctx.lineWidth = 2.4 * a;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x + Math.cos(sp.angle) * len, sp.y + Math.sin(sp.angle) * len);
      ctx.stroke();
    }

    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.8);
      ctx.lineWidth = 2.8 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Floating score popups
    ctx.font = '900 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    // Plasma Reticle Crosshair
    if (this.state === 'playing' && this.aim.active) {
      ctx.save();
      ctx.strokeStyle = hyper ? 'rgba(250, 204, 21, 0.92)' : 'rgba(190, 242, 100, 0.88)';
      ctx.lineWidth = hyper ? 2.2 : 1.8;
      const rad = hyper ? 22 : 16;
      ctx.beginPath();
      ctx.arc(this.aim.x, this.aim.y, rad, 0, Math.PI * 2);
      ctx.moveTo(this.aim.x - rad - 8, this.aim.y); ctx.lineTo(this.aim.x - rad + 6, this.aim.y);
      ctx.moveTo(this.aim.x + rad - 6, this.aim.y); ctx.lineTo(this.aim.x + rad + 8, this.aim.y);
      ctx.moveTo(this.aim.x, this.aim.y - rad - 8); ctx.lineTo(this.aim.x, this.aim.y - rad + 6);
      ctx.moveTo(this.aim.x, this.aim.y + rad - 6); ctx.lineTo(this.aim.x, this.aim.y + rad + 8);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
    } else {
      this._update(dt);
    }
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__saucerZap = new SaucerZapGame();
});
