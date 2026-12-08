// Neon Bastion: Overdrive — Zoomed-Out 28x16 Dual-Front Desktop Command Tower Defense.
// 6 heavy weapons, tougher exponential difficulty, localized critter-origin multi-layer
// explosions (fireballs, starburst spikes, tumbling hull shards, smoke — zero screen flash!),
// escalating Killstreak Announcer, and localized ground-zero ☢ NEON NUKE!

import { OverdriveAudio } from './audio.js';
import {
  COLS, ROWS, CELL, WORLD_W, WORLD_H, generateDualFrontMap,
  TOWER_DEFS, ENEMY_DEFS, STREAK_TIERS, buildWaveQueue, waveClearBonus,
} from './waves.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('neon-bastion-desktop');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-bastion-desktop';
const TARGET_WAVES = 20;
const STREAK_WINDOW = 3.2;

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-6) return { dist: Math.hypot(px - x1, py - y1), frac: 0 };
  const frac = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return { dist: Math.hypot(px - (x1 + frac * dx), py - (y1 + frac * dy)), frac };
}

class NeonBastionOverdrive {
  constructor() {
    this.canvas = document.getElementById('ov-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new OverdriveAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.mapCache = document.createElement('canvas');

    // Procedural dual-front paths & unified blocked-tile set (fresh every match!)
    this.pathSet = new Set();
    this.lanes = [];
    this.corePos = { x: WORLD_W - CELL / 2, y: WORLD_H / 2 };
    this.mapName = '';
    this._generateMap();

    this.state = 'title'; // 'title' | 'playing' | 'victory' | 'gameover'
    this.endless = false;
    this.speedMult = 1;
    this.autoWave = false;
    this.autoWaveTimer = 0;
    this.waveActive = false;

    this.gold = 175;
    this.lives = 20;
    this.wave = 0;
    this.score = 0;
    this.kills = 0;
    this.bestStreak = 0;
    this.scoreSubmitted = false;
    this.runStartMs = 0;

    // Killstreak & Neon Nuke state
    this.streakCount = 0;
    this.streakTimer = 0;
    this.lastStreakTierIdx = -1;
    this.nukeCharge = 0;
    this.nukeTargeting = false;
    this.pendingNukes = [];

    this.buildType = 'pulse';
    this.selectedTower = null;
    this.hoverCell = null;
    this.mouseWorld = { x: WORLD_W / 2, y: WORLD_H / 2 };

    // Entities & localized critter-origin FX pools (zero screen flash!)
    this.towers = [];
    this.drones = [];
    this.enemies = [];
    this.projectiles = [];
    this.grenades = [];
    this.beams = [];
    this.burnZones = [];
    this.craters = [];
    this.shockwaves = [];
    this.fireballs = [];
    this.spikes = [];
    this.shards = [];
    this.smokes = [];
    this.muzzleFlashes = [];
    this.particles = [];
    this.sparks = [];
    this.embers = [];
    this.arcs = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;

    this.shake = 0;
    this.hitstop = 0;
    this.time = 0;
    this.toastTimer = null;
    this.bannerTimer = null;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }
    this._updateHud();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudWave: document.getElementById('hud-wave'),
      hudGold: document.getElementById('hud-gold'),
      hudLives: document.getElementById('hud-lives'),
      hudScore: document.getElementById('hud-score'),
      btnNuke: document.getElementById('btn-nuke'),
      nukeLabel: document.getElementById('nuke-label'),
      nukeFill: document.getElementById('nuke-fill'),
      btnMap: document.getElementById('btn-map'),
      btnSpeed: document.getElementById('btn-speed'),
      btnAuto: document.getElementById('btn-auto'),
      btnWave: document.getElementById('btn-wave'),
      btnMute: document.getElementById('btn-mute'),
      streakBanner: document.getElementById('streak-banner'),
      streakKicker: document.getElementById('streak-kicker'),
      streakTitle: document.getElementById('streak-title'),
      nukePrompt: document.getElementById('nuke-prompt'),
      toast: document.getElementById('cmd-toast'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statWave: document.getElementById('stat-wave'),
      statKills: document.getElementById('stat-kills'),
      statStreak: document.getElementById('stat-streak'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      btnEndless: document.getElementById('btn-endless'),
      inspTitle: document.getElementById('insp-title'),
      inspKills: document.getElementById('insp-kills'),
      inspEmpty: document.getElementById('insp-empty'),
      inspBody: document.getElementById('insp-body'),
      inspStats: document.getElementById('insp-stats'),
      btnUpgrade: document.getElementById('btn-upgrade'),
      btnSell: document.getElementById('btn-sell'),
      hudStreakLive: document.getElementById('hud-streak-live'),
      streakTimerBar: document.getElementById('streak-timer-bar'),
      inspLockBanner: document.getElementById('insp-lock-banner'),
      prioRow: document.getElementById('prio-row'),
      plasmaModeRow: document.getElementById('plasma-mode-row'),
      wepCards: Array.from(document.querySelectorAll('.wep-card[data-tower]')),
      prioBtns: Array.from(document.querySelectorAll('.prio-btn[data-prio]')),
      plasmaBtns: Array.from(document.querySelectorAll('.plasma-btn[data-pmode]')),
    };
  }

  _generateMap() {
    const generated = generateDualFrontMap();
    this.mapName = generated.name;
    this.pathSet = new Set();
    this.lanes = generated.lanes.map((cells) => {
      for (const [c, r] of cells) this.pathSet.add(`${c},${r}`);
      return cells.map(([c, r]) => ({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }));
    });
    this.corePos = this.lanes[0][this.lanes[0].length - 1];
    this._rebuildMapCache();
  }

  _rebuildMapCache() {
    const w = Math.max(1, Math.round(WORLD_W));
    const h = Math.max(1, Math.round(WORLD_H));
    this.mapCache.width = w;
    this.mapCache.height = h;
    const g = this.mapCache.getContext('2d');
    g.clearRect(0, 0, w, h);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const isPath = this.pathSet.has(`${c},${r}`);
        g.fillStyle = isPath ? 'rgba(30, 41, 59, 0.56)' : 'rgba(8, 13, 26, 0.72)';
        g.strokeStyle = isPath ? 'rgba(251, 146, 60, 0.2)' : 'rgba(148, 163, 184, 0.08)';
        g.lineWidth = 1;
        g.beginPath();
        g.roundRect(c * CELL + 1.5, r * CELL + 1.5, CELL - 3, CELL - 3, 6);
        g.fill();
        g.stroke();
      }
    }
    const laneCols = ['rgba(251, 146, 60, 0.26)', 'rgba(244, 114, 182, 0.24)'];
    this.lanes.forEach((wps, idx) => {
      g.strokeStyle = laneCols[idx % laneCols.length];
      g.lineWidth = 8;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      wps.forEach((wp, i) => (i === 0 ? g.moveTo(wp.x, wp.y) : g.lineTo(wp.x, wp.y)));
      g.stroke();
    });
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(300, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 10;
    this.scale = Math.min((this.viewW - pad * 2) / WORLD_W, (this.viewH - pad * 2) / WORLD_H);
    this.offsetX = (this.viewW - WORLD_W * this.scale) / 2;
    this.offsetY = (this.viewH - WORLD_H * this.scale) / 2;
    this._rebuildMapCache();
  }

  _clientToWorld(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (cx - rect.left - this.offsetX) / this.scale,
      y: (cy - rect.top - this.offsetY) / this.scale,
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      this._startNewRun();
    });

    this.dom.btnEndless.addEventListener('click', () => {
      this.audio.unlock();
      this.endless = true;
      this.state = 'playing';
      this.dom.overlay.classList.add('hidden');
      this._sendNextWave(false);
    });

    this.dom.btnWave.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'playing') this._sendNextWave(false);
    });

    this.dom.btnMap?.addEventListener('click', () => {
      this.audio.unlock();
      if (this.wave > 0 || this.waveActive) {
        this._showToast('Map locked after Wave 1 begins');
        return;
      }
      // Refund any pre-placed towers cleanly when rolling a new map
      for (const t of this.towers) this.gold += t.spent;
      this.towers = [];
      this.drones = [];
      this.selectedTower = null;
      this._generateMap();
      this._syncInspector();
      this._updateHud();
      this._showToast(`New Sector: ${this.mapName}!`);
    });

    this.dom.btnSpeed.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : (this.speedMult === 2 ? 3 : 1);
      this.dom.btnSpeed.textContent = `${this.speedMult}×`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult > 1);
    });

    this.dom.btnAuto.addEventListener('click', () => this._toggleAutoWave());

    this.dom.btnNuke.addEventListener('click', () => {
      this.audio.unlock();
      this._toggleNukeTargeting();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    for (const card of this.dom.wepCards) {
      card.addEventListener('click', () => {
        this.audio.unlock();
        this._selectBuildWeapon(card.dataset.tower);
      });
    }

    for (const pb of this.dom.prioBtns) {
      pb.addEventListener('click', () => {
        if (!this.selectedTower) return;
        this.selectedTower.prio = pb.dataset.prio;
        this._syncInspector();
      });
    }

    for (const pm of this.dom.plasmaBtns) {
      pm.addEventListener('click', () => {
        if (!this.selectedTower || this.selectedTower.type !== 'plasma') return;
        this.selectedTower.plasmaMode = pm.dataset.pmode;
        this._syncInspector();
      });
    }

    this.dom.btnUpgrade.addEventListener('click', () => this._upgradeSelected());
    this.dom.btnSell.addEventListener('click', () => this._sellSelected());
    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const w = this._clientToWorld(e.clientX, e.clientY);
      this.mouseWorld = w;
      const col = Math.floor(w.x / CELL);
      const row = Math.floor(w.y / CELL);
      this.hoverCell = col >= 0 && col < COLS && row >= 0 && row < ROWS ? { col, row } : null;
    });

    this.canvas.addEventListener('pointerleave', () => { this.hoverCell = null; });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      const w = this._clientToWorld(e.clientX, e.clientY);
      this.mouseWorld = w;

      if (this.nukeTargeting) {
        this._launchNeonNuke(w.x, w.y);
        return;
      }

      const col = Math.floor(w.x / CELL);
      const row = Math.floor(w.y / CELL);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) {
        this.selectedTower = null;
        this._syncInspector();
        return;
      }

      const existing = this.towers.find((t) => t.col === col && t.row === row);
      if (existing) {
        this.selectedTower = existing;
        this._syncInspector();
        return;
      }

      if (this.pathSet.has(`${col},${row}`)) {
        this.selectedTower = null;
        this._syncInspector();
        this._showToast('Deploy weapons alongside the dual highways, not on them');
        return;
      }

      this._buildTower(col, row);
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      const wepKeys = ['pulse', 'plasma', 'rocket', 'grenade', 'drone', 'cryo'];
      if (k >= '1' && k <= '6') {
        this._selectBuildWeapon(wepKeys[Number(k) - 1]);
      } else if (k === ' ') {
        e.preventDefault();
        if (this.state === 'playing') this._sendNextWave(false);
      } else if (k === 'a') {
        if (this.state === 'playing') this._toggleAutoWave();
      } else if (k === 'm') {
        this.dom.btnMap?.click();
      } else if (k === 'f') {
        this.dom.btnSpeed.click();
      } else if (k === 'u') {
        this._upgradeSelected();
      } else if (k === 's') {
        this._sellSelected();
      } else if (k === 'n') {
        if (this.state !== 'playing') return;
        if (this.nukeTargeting) this._launchNeonNuke(WORLD_W * 0.65, WORLD_H * 0.5);
        else this._toggleNukeTargeting();
      } else if (k === 'escape') {
        this.nukeTargeting = false;
        this.selectedTower = null;
        this._syncNukeUI();
        this._syncInspector();
      }
    });
  }

  _selectBuildWeapon(id) {
    this.buildType = id;
    this.nukeTargeting = false;
    this.selectedTower = null;
    this._syncNukeUI();
    this._syncInspector();
    this._syncArsenal();
  }

  _toggleAutoWave() {
    this.autoWave = !this.autoWave;
    if (!this.autoWave) {
      this.autoWaveTimer = 0;
      this._showToast('Auto-Wave OFF');
    } else {
      this._showToast('Auto-Wave ON (+8⚡ momentum + 3% interest)');
      if (this.state === 'playing' && !this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0) {
        this.autoWaveTimer = this.wave === 0 ? 2.5 : 3.5;
      }
    }
    this._updateHud();
  }

  _toggleNukeTargeting() {
    if (this.nukeCharge < 100) {
      this._showToast(`Neon Nuke at ${Math.floor(this.nukeCharge)}% — chain Killstreaks to arm!`);
      return;
    }
    this.nukeTargeting = !this.nukeTargeting;
    this._syncNukeUI();
  }

  _startNewRun() {
    this.runStartMs = performance.now();
    trackEvent('neon-bastion-desktop', 'start');
    this.state = 'playing';
    this.endless = false;
    this.autoWave = false;
    this.autoWaveTimer = 0;
    this.waveActive = false;
    this.gold = 175;
    this.lives = 20;
    this.wave = 0;
    this.score = 0;
    this.kills = 0;
    this.bestStreak = 0;
    this.streakCount = 0;
    this.streakTimer = 0;
    this.lastStreakTierIdx = -1;
    this.nukeCharge = 0;
    this.nukeTargeting = false;
    this.pendingNukes = [];
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    this.selectedTower = null;

    this.towers = [];
    this.drones = [];
    this.enemies = [];
    this.projectiles = [];
    this.grenades = [];
    this.beams = [];
    this.burnZones = [];
    this.craters = [];
    this.shockwaves = [];
    this.fireballs = [];
    this.spikes = [];
    this.shards = [];
    this.smokes = [];
    this.muzzleFlashes = [];
    this.particles = [];
    this.sparks = [];
    this.embers = [];
    this.arcs = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.spawnQueue = [];
    this.shake = 0;

    // Generate & render a brand-new procedural dual-front battlefield on every run!
    this._generateMap();

    this.dom.overlay.classList.add('hidden');
    this._syncInspector();
    this._syncNukeUI();
    this._updateHud();
    this._showToast(`Sector: ${this.mapName} · Keys 1-6, [M] Map, SPACE or AUTO.`);
  }

  _computePlasmaLock(col, row, rangePx) {
    const dirs = [
      { dx: 1, dy: 0, angle: 0, label: 'EAST', arrow: '→' },
      { dx: -1, dy: 0, angle: Math.PI, label: 'WEST', arrow: '←' },
      { dx: 0, dy: 1, angle: Math.PI / 2, label: 'SOUTH', arrow: '↓' },
      { dx: 0, dy: -1, angle: -Math.PI / 2, label: 'NORTH', arrow: '↑' },
    ];
    const maxSteps = Math.max(2, Math.floor(rangePx / CELL));
    const cx = (COLS - 1) / 2;
    const cy = (ROWS - 1) / 2;
    let best = null;

    for (const d of dirs) {
      let immediateRun = 0;
      let immediateBroken = false;
      let curRun = 0;
      let longestRun = 0;
      let totalPath = 0;
      let firstPathStep = 99;
      let lastPathStep = 0;
      let stepsAvail = 0;

      for (let step = 1; step <= maxSteps; step++) {
        const nc = col + d.dx * step;
        const nr = row + d.dy * step;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) break;
        stepsAvail = step;
        const isRoad = this.pathSet.has(`${nc},${nr}`);
        if (isRoad) {
          totalPath++;
          if (firstPathStep === 99) firstPathStep = step;
          lastPathStep = step;
          curRun++;
          if (curRun > longestRun) longestRun = curRun;
          if (!immediateBroken) immediateRun++;
        } else {
          immediateBroken = true;
          curRun = 0;
        }
      }

      // Strongly reward placing right at the mouth of a straight road corridor!
      let score = 0;
      if (immediateRun >= 2) score += 32 + immediateRun * 18;
      else if (immediateRun === 1) score += 14;
      score += longestRun * 12 + totalPath * 7;
      if (firstPathStep < 99) score -= (firstPathStep - 1) * 2.4;
      // Tie-breaker: point inward toward map center rather than out of bounds
      const towardCenter = (cx - col) * d.dx + (cy - row) * d.dy;
      score += towardCenter * 0.08 + stepsAvail * 0.15;

      const reachPx = Math.min(rangePx, Math.max(CELL * 1.2, stepsAvail * CELL + CELL * 0.35));
      if (!best || score > best.score) {
        best = {
          ...d,
          score,
          immediateRun,
          longestRun,
          totalPath,
          lastPathStep,
          reachPx,
        };
      }
    }
    return best;
  }

  _buildTower(col, row) {
    const def = TOWER_DEFS[this.buildType];
    if (this.gold < def.cost) {
      this._showToast(`Need ${def.cost}⚡ for ${def.name}`);
      return;
    }
    this.gold -= def.cost;
    const plasmaLock = def.id === 'plasma' ? this._computePlasmaLock(col, row, def.range) : null;
    const tower = {
      id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type: def.id,
      col,
      row,
      x: col * CELL + CELL / 2,
      y: row * CELL + CELL / 2,
      level: 1,
      spent: def.cost,
      damage: def.damage,
      range: def.range,
      fireRate: def.fireRate,
      splash: def.splash || 0,
      salvo: def.salvo || 1,
      clusters: def.clusters || 0,
      slow: def.slow || 0,
      slowDur: def.slowDur || 3.2,
      vuln: def.vuln || 1,
      shieldMult: def.shieldMult || 3.4,
      pierce: def.pierce || 0,
      pierceDecay: def.pierceDecay || 1,
      beamWidth: def.beamWidth || 20,
      droneCap: def.drones || 0,
      color: def.color,
      prio: def.id === 'plasma' ? 'strong' : 'first',
      plasmaMode: 'any',
      lockedAngle: plasmaLock ? plasmaLock.angle : null,
      lockDirLabel: plasmaLock ? plasmaLock.label : '',
      lockArrow: plasmaLock ? plasmaLock.arrow : '',
      lockRoadTiles: plasmaLock ? plasmaLock.totalPath : 0,
      lockReach: plasmaLock ? plasmaLock.reachPx : def.range,
      kills: 0,
      cooldown: 0,
      angle: plasmaLock ? plasmaLock.angle : 0,
      recoil: 0,
      barrelFlip: 1,
    };
    this.towers.push(tower);
    if (tower.type === 'drone') this._syncHangarDrones(tower);
    this.audio.playPlace(false);
    this._emitShockwave(tower.x, tower.y, tower.color, 44, 2.4);
    this._emitSparks(tower.x, tower.y, tower.color, 12, 165, plasmaLock ? plasmaLock.angle : null, plasmaLock ? 0.9 : Math.PI * 2, 0.36);
    if (plasmaLock) {
      this._showToast(`Plasma Cannon LOCKED ${plasmaLock.arrow} ${plasmaLock.label} (${plasmaLock.totalPath} road tiles)`);
    }
    this._updateHud();
  }

  _syncHangarDrones(tower) {
    const existing = this.drones.filter((d) => d.homeId === tower.id);
    while (existing.length < tower.droneCap) {
      const idx = existing.length;
      const d = {
        homeId: tower.id,
        home: tower,
        x: tower.x + Math.cos(idx * 2) * 16,
        y: tower.y + Math.sin(idx * 2) * 16,
        vx: 0,
        vy: 0,
        angle: idx * 2,
        orbitPhase: idx * 1.9,
        cooldown: 0.2,
        rocketCd: 2.4,
      };
      this.drones.push(d);
      existing.push(d);
    }
  }

  _upgradeCost(t) {
    const def = TOWER_DEFS[t.type];
    return Math.round(def.upgradeBase * Math.pow(1.72, t.level - 1));
  }

  _upgradeSelected() {
    const t = this.selectedTower;
    if (!t || t.level >= 4) return;
    const cost = this._upgradeCost(t);
    if (this.gold < cost) {
      this._showToast(`Need ${cost}⚡ to upgrade ${TOWER_DEFS[t.type].name}`);
      return;
    }
    this.gold -= cost;
    t.spent += cost;
    t.level++;
    t.damage = Math.round(t.damage * 1.44);
    t.range = Math.round(t.range * 1.08);
    t.fireRate = Math.max(0.16, t.fireRate * 0.91);
    if (t.type === 'pulse' && t.level >= 3) t.splash = t.level === 4 ? 50 : 38;
    if (t.type === 'plasma') {
      t.pierce++;
      // Keep original placement direction locked, extend rail reach along that locked axis!
      const dx = Math.round(Math.cos(t.lockedAngle));
      const dy = Math.round(Math.sin(t.lockedAngle));
      const maxSteps = Math.max(2, Math.floor(t.range / CELL));
      let stepsAvail = 0;
      let roadCount = 0;
      for (let step = 1; step <= maxSteps; step++) {
        const nc = t.col + dx * step;
        const nr = t.row + dy * step;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) break;
        stepsAvail = step;
        if (this.pathSet.has(`${nc},${nr}`)) roadCount++;
      }
      t.lockRoadTiles = roadCount;
      t.lockReach = Math.min(t.range, Math.max(CELL * 1.2, stepsAvail * CELL + CELL * 0.35));
    }
    if (t.type === 'rocket') {
      if (t.level >= 3) t.salvo = Math.min(4, t.salvo + 1);
      t.splash += 6;
    }
    if (t.type === 'grenade') t.clusters = Math.min(5, t.clusters + 1);
    if (t.type === 'cryo') {
      t.slow = Math.min(0.68, t.slow + 0.07);
      t.vuln = Math.min(1.40, t.vuln + 0.06);
      t.slowDur += 0.4;
      t.splash += 10;
    }
    if (t.type === 'drone') { t.droneCap = Math.min(4, t.droneCap + 1); this._syncHangarDrones(t); }

    this.audio.playPlace(true);
    this._emitShockwave(t.x, t.y, '#facc15', 56, 2.8);
    this._emitBurst(t.x, t.y, t.color, 14, 145);
    this._emitSparks(t.x, t.y, '#fde047', 18, 220, null, Math.PI * 2, 0.45);
    this._syncInspector();
    this._updateHud();
  }

  _sellSelected() {
    const t = this.selectedTower;
    if (!t) return;
    const refund = Math.round(t.spent * 0.72);
    this.gold += refund;
    this.towers = this.towers.filter((x) => x.id !== t.id);
    this.drones = this.drones.filter((d) => d.homeId !== t.id);
    this.selectedTower = null;
    this._addPopup(t.x, t.y, `+${refund}⚡`, '#facc15');
    this._syncInspector();
    this._updateHud();
  }

  _sendNextWave(fromAuto = false) {
    if (this.spawnQueue.length > 0 && this.enemies.length > 0) {
      if (fromAuto) return;
      if (this.spawnQueue.length > 10) {
        this._showToast('Current assault still deploying…');
        return;
      }
      this.gold += 16;
      this.score += 120;
      this._showToast('+16⚡ Early Assault Bonus!');
    } else if (!fromAuto && this.autoWaveTimer > 0.6) {
      const early = Math.max(8, Math.round(this.autoWaveTimer * 3) + 4);
      this.gold += early;
      this.score += 80;
      this._showToast(`+${early}⚡ Early Call Bonus!`);
    }

    if (fromAuto && this.wave > 0) {
      this.gold += 8;
      this._showToast(`AUTO Wave ${this.wave + 1} (+8⚡ momentum)`);
    }

    this.autoWaveTimer = 0;
    this.waveActive = true;
    this.wave++;
    this.spawnQueue.push(...buildWaveQueue(this.wave));
    this.spawnTimer = 0.05;
    this._updateHud();
  }

  // --- Localized Multi-Layer Critter Explosion & Spark Engine (ZERO full-screen flash!) ---
  _spawnCritterExplosion(x, y, color, tier = 'small') {
    const streakBoost = 1 + Math.min(0.42, Math.max(0, this.streakCount - 3) * 0.035);
    const overCol = this.streakCount >= 10 ? '#facc15' : color;

    if (tier === 'small') {
      this.fireballs.push({ x, y, r: 6, maxR: 28 * streakBoost, color, life: 1, decay: 4.1 });
      this.fireballs.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, r: 4, maxR: 16 * streakBoost, color: '#fef08a', life: 1, decay: 5.2 });
      this._emitShockwave(x, y, overCol, 34 * streakBoost, 2.3);
      this._emitSpikes(x, y, '#fef08a', 8, 24 * streakBoost);
      this._emitShards(x, y, color, 8, 155, 5);
      this._emitSparks(x, y, '#fde047', 14, 240, null, Math.PI * 2, 0.42);
      this._emitSparks(x, y, color, 8, 195, null, Math.PI * 2, 0.36);
      this._emitEmbers(x, y, '#fb923c', 5);
      this._emitBurst(x, y, color, 11, 155);
      this.shake = Math.max(this.shake, 1.3);
    } else if (tier === 'med') {
      this.smokes.push({ x, y, vx: (Math.random() - 0.5) * 18, vy: -20, r: 12, maxR: 44 * streakBoost, life: 1, decay: 1.2 });
      this.smokes.push({ x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 16, vx: (Math.random() - 0.5) * 26, vy: -14, r: 9, maxR: 34, life: 0.9, decay: 1.35 });
      this.fireballs.push({ x, y, r: 10, maxR: 50 * streakBoost, color: '#fb923c', life: 1, decay: 3.1 });
      this.fireballs.push({ x: x + (Math.random() - 0.5) * 18, y: y + (Math.random() - 0.5) * 18, r: 7, maxR: 36 * streakBoost, color, life: 1, decay: 3.4 });
      this.fireballs.push({ x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, r: 6, maxR: 28, color: '#fef08a', life: 1, decay: 4.0 });
      this._emitShockwave(x, y, color, 66 * streakBoost, 3.4);
      this._emitShockwave(x, y, '#fde047', 42 * streakBoost, 2.2);
      this._emitSpikes(x, y, '#fde047', 13, 46 * streakBoost);
      this._emitShards(x, y, color, 14, 215, 6.5);
      this._emitSparks(x, y, '#fde047', 26, 330, null, Math.PI * 2, 0.55);
      this._emitSparks(x, y, color, 14, 260, null, Math.PI * 2, 0.48);
      this._emitEmbers(x, y, '#fb923c', 12);
      this._emitBurst(x, y, color, 20, 225);
      this.shake = Math.max(this.shake, 4.4);
    } else if (tier === 'boss') {
      for (let k = 0; k < 8; k++) {
        this.smokes.push({
          x: x + (Math.random() - 0.5) * 44,
          y: y + (Math.random() - 0.5) * 44,
          vx: (Math.random() - 0.5) * 48,
          vy: -24 - Math.random() * 26,
          r: 18,
          maxR: 74,
          life: 1,
          decay: 0.78,
        });
      }
      this.fireballs.push({ x, y, r: 18, maxR: 112, color: '#facc15', life: 1, decay: 2.0 });
      this.fireballs.push({ x: x + 16, y: y - 12, r: 12, maxR: 78, color: '#f43f5e', life: 1, decay: 2.3 });
      this.fireballs.push({ x: x - 18, y: y + 12, r: 12, maxR: 74, color: '#fb923c', life: 1, decay: 2.4 });
      this.fireballs.push({ x: x + 6, y: y + 16, r: 10, maxR: 64, color: '#e879f9', life: 1, decay: 2.5 });
      this._emitShockwave(x, y, '#f43f5e', 175, 6.2);
      this._emitShockwave(x, y, '#facc15', 124, 4.2);
      this._emitShockwave(x, y, '#ffffff', 84, 3.0);
      this._emitSpikes(x, y, '#ffffff', 20, 98);
      this._emitShards(x, y, '#f43f5e', 28, 310, 8.5);
      this._emitShards(x, y, '#facc15', 14, 260, 6.5);
      this._emitSparks(x, y, '#fde047', 48, 420, null, Math.PI * 2, 0.72);
      this._emitSparks(x, y, '#f43f5e', 28, 350, null, Math.PI * 2, 0.65);
      this._emitEmbers(x, y, '#fb923c', 28);
      for (let a = 0; a < 6; a++) {
        const ang = (Math.PI * 2 * a) / 6 + Math.random() * 0.5;
        const dist = 55 + Math.random() * 55;
        this._emitArc(x, y, x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, a % 2 === 0 ? '#fde047' : '#f43f5e', 0.28);
      }
      this._emitBurst(x, y, '#facc15', 42, 310);
      this._emitBurst(x, y, '#f43f5e', 34, 250);
      this.craters.push({ x, y, r: 42, nuclear: false });
      if (this.craters.length > 65) this.craters.shift();
    }
  }

  _emitSpikes(x, y, color, count, maxLen) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      this.spikes.push({ x, y, angle, len: maxLen * (0.65 + Math.random() * 0.55), color, life: 1, decay: 5.8 });
    }
    if (this.spikes.length > 180) this.spikes.splice(0, this.spikes.length - 180);
  }

  _emitShards(x, y, color, count, speed, size) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.45 + Math.random() * 0.85);
      this.shards.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        rot: Math.random() * 6.28,
        vrot: (Math.random() - 0.5) * 16,
        size: size * (0.7 + Math.random() * 0.6),
        color,
        life: 1,
        decay: 1.5 + Math.random() * 0.8,
      });
    }
    if (this.shards.length > 260) this.shards.splice(0, this.shards.length - 260);
  }

  // --- Killstreak Announcer & Localized Ground-Zero ☢ NEON NUKE ---
  _registerKill(x, y, isBoss = false, fromNuke = false) {
    this.kills++;
    this.streakCount++;
    this.streakTimer = STREAK_WINDOW;
    if (this.streakCount > this.bestStreak) this.bestStreak = this.streakCount;

    if (!fromNuke) {
      this._addNukeCharge(isBoss ? 11 : 0.75);
    }

    let tierIdx = -1;
    for (let i = STREAK_TIERS.length - 1; i >= 0; i--) {
      if (this.streakCount >= STREAK_TIERS[i].count) {
        tierIdx = i;
        break;
      }
    }

    if (tierIdx > this.lastStreakTierIdx) {
      this.lastStreakTierIdx = tierIdx;
      const tier = STREAK_TIERS[tierIdx];
      this.score += tier.bonusPts;
      if (!fromNuke) this._addNukeCharge(tier.nukeGain);
      this.audio.playStreak(tierIdx);
      this._showStreakBanner(`${this.streakCount}× KILL CHAIN · +${tier.bonusPts}`, tier.label, tier.color);
      // Localized celebration ring right at the triggering critter (no screen flash!)
      this._emitShockwave(x, y, tier.color, 60 + tierIdx * 12, 3.2);
      this.shake = Math.max(this.shake, 3 + tierIdx * 1.1);
    }
  }

  _addNukeCharge(amt) {
    const wasReady = this.nukeCharge >= 100;
    this.nukeCharge = Math.min(100, this.nukeCharge + amt);
    if (!wasReady && this.nukeCharge >= 100) {
      this.audio.playNukeReady();
      this._showStreakBanner('PRESS [N] OR CLICK NUKE BUTTON', '☢ NEON NUKE ARMED!', '#facc15');
    }
    this._syncNukeUI();
  }

  _launchNeonNuke(wx, wy) {
    if (this.nukeCharge < 100) return;
    const x = Math.max(40, Math.min(WORLD_W - 40, wx));
    const y = Math.max(40, Math.min(WORLD_H - 40, wy));
    this.nukeCharge = 0;
    this.nukeTargeting = false;
    this._syncNukeUI();
    this.audio.playNeonNuke();
    this.pendingNukes.push({ x, y, timer: 0.28, maxTimer: 0.28 });
  }

  _detonateNeonNuke(x, y) {
    this.hitstop = 0.16;
    this.shake = 26;

    // Massive localized ground-zero thermonuclear dome, smoke cloud, plasma arcs, sparks & shockwaves (ZERO screen flash!)
    for (let k = 0; k < 14; k++) {
      const a = (Math.PI * 2 * k) / 14;
      const d = 24 + Math.random() * 68;
      this.smokes.push({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        vx: Math.cos(a) * 68,
        vy: Math.sin(a) * 68 - 18,
        r: 24,
        maxR: 112,
        life: 1,
        decay: 0.58,
      });
    }
    this.fireballs.push({ x, y, r: 28, maxR: 250, color: '#22d3ee', life: 1, decay: 1.25 });
    this.fireballs.push({ x, y, r: 20, maxR: 190, color: '#facc15', life: 1, decay: 1.55 });
    this.fireballs.push({ x, y, r: 14, maxR: 135, color: '#f43f5e', life: 1, decay: 1.85 });
    this._emitShockwave(x, y, '#ffffff', 330, 9.5);
    this._emitShockwave(x, y, '#22d3ee', 460, 6.5);
    this._emitShockwave(x, y, '#f43f5e', 600, 4.4);
    this._emitSpikes(x, y, '#ffffff', 26, 210);
    this._emitShards(x, y, '#facc15', 46, 390, 9);
    this._emitSparks(x, y, '#ffffff', 60, 520, null, Math.PI * 2, 0.85);
    this._emitSparks(x, y, '#22d3ee', 55, 440, null, Math.PI * 2, 0.8);
    this._emitSparks(x, y, '#f43f5e', 35, 360, null, Math.PI * 2, 0.72);
    this._emitEmbers(x, y, '#22d3ee', 34);
    this._emitEmbers(x, y, '#facc15', 26);
    for (let a = 0; a < 10; a++) {
      const ang = (Math.PI * 2 * a) / 10 + Math.random() * 0.4;
      const dist = 120 + Math.random() * 145;
      this._emitArc(x, y, x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, a % 2 === 0 ? '#22d3ee' : '#fde047', 0.36);
    }
    this._emitBurst(x, y, '#facc15', 75, 410);
    this._emitBurst(x, y, '#22d3ee', 60, 350);

    this.craters.push({ x, y, r: 105, nuclear: true });
    if (this.craters.length > 65) this.craters.shift();
    this.burnZones.push({ x, y, r: 185, dps: 85, life: 5.5, color: '#22d3ee', nuclear: true });

    let vaporized = 0;
    const blastR = 290;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const d = Math.hypot(e.x - x, e.y - y);
      if (d <= blastR) {
        e.shield = 0;
        const dmg = e.kind === 'boss' ? Math.max(950, e.maxHp * 0.44) : 99999;
        const before = this.enemies.length;
        this._damageEnemy(e, dmg, true, null, true);
        if (this.enemies.length < before) vaporized++;
      } else {
        e.shield = Math.max(0, e.shield - 260);
        const before = this.enemies.length;
        this._damageEnemy(e, 280, true, null, true);
        if (this.enemies.length < before) vaporized++;
      }
    }

    const nukeBonus = vaporized * 90 + 500;
    this.score += nukeBonus;
    this._showStreakBanner(`☢ ${vaporized} HOSTILES VAPORIZED · +${nukeBonus}`, 'NEON NUKE DETONATED!', '#22d3ee');
    this._updateHud();
  }

  _showStreakBanner(kicker, title, color) {
    this.dom.streakBanner.style.setProperty('--streak-col', color);
    this.dom.streakKicker.textContent = kicker;
    this.dom.streakTitle.textContent = title;
    this.dom.streakBanner.classList.remove('hidden');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.dom.streakBanner.classList.add('hidden'), 1750);
  }

  _syncNukeUI() {
    const ready = this.nukeCharge >= 100;
    this.dom.btnNuke.disabled = !ready;
    this.dom.btnNuke.classList.toggle('ready', ready);
    this.dom.btnNuke.classList.toggle('targeting', this.nukeTargeting);
    this.dom.nukeFill.style.width = `${Math.floor(this.nukeCharge)}%`;
    this.dom.nukeLabel.textContent = ready
      ? (this.nukeTargeting ? 'DROP NUKE!' : 'NEON NUKE [N]')
      : `NUKE ${Math.floor(this.nukeCharge)}%`;
    this.dom.nukePrompt.classList.toggle('hidden', !this.nukeTargeting);
  }

  _syncArsenal() {
    for (const c of this.dom.wepCards) {
      const id = c.dataset.tower;
      c.classList.toggle('active', id === this.buildType);
      c.classList.toggle('cant-afford', this.gold < TOWER_DEFS[id].cost);
    }
  }

  _syncInspector() {
    const t = this.selectedTower;
    if (!t) {
      this.dom.inspTitle.textContent = 'TOWER INSPECTOR';
      this.dom.inspKills.textContent = 'SELECT A TURRET';
      this.dom.inspEmpty.classList.remove('hidden');
      this.dom.inspBody.classList.add('hidden');
      return;
    }
    const def = TOWER_DEFS[t.type];
    this.dom.inspTitle.textContent = `${def.name.toUpperCase()} LV.${t.level}`;
    this.dom.inspKills.textContent = `${t.kills} KILLS`;
    this.dom.inspEmpty.classList.add('hidden');
    this.dom.inspBody.classList.remove('hidden');

    const extraLbl = t.type === 'plasma' ? 'PIERCE' : (t.type === 'rocket' ? 'SALVO' : (t.type === 'grenade' ? 'CLUSTERS' : (t.type === 'drone' ? 'DRONES' : (t.type === 'cryo' ? 'SLOW' : 'SPLASH'))));
    const extraVal = t.type === 'plasma' ? `${t.pierce}×` : (t.type === 'rocket' ? `${t.salvo}×` : (t.type === 'grenade' ? `${t.clusters}×` : (t.type === 'drone' ? `${t.droneCap}` : (t.type === 'cryo' ? `${Math.round(t.slow * 100)}%` : `${t.splash}px`))));
    this.dom.inspStats.innerHTML = `
      <div><span>DMG</span><strong>${t.damage}</strong></div>
      <div><span>RNG</span><strong>${t.range}</strong></div>
      <div><span>RATE</span><strong>${(1 / t.fireRate).toFixed(1)}/s</strong></div>
      <div><span>${extraLbl}</span><strong>${extraVal}</strong></div>
    `;

    const isPlasma = t.type === 'plasma';
    if (this.dom.inspLockBanner) {
      this.dom.inspLockBanner.classList.toggle('hidden', !isPlasma);
      if (isPlasma) {
        this.dom.inspLockBanner.textContent = `🔒 STRETCH LOCKED ${t.lockArrow} ${t.lockDirLabel} · ${t.lockRoadTiles} ROAD TILES`;
      }
    }
    this.dom.prioRow?.classList.toggle('hidden', isPlasma);
    this.dom.plasmaModeRow?.classList.toggle('hidden', !isPlasma);

    for (const pb of this.dom.prioBtns) {
      pb.classList.toggle('active', pb.dataset.prio === t.prio);
    }
    for (const pm of this.dom.plasmaBtns) {
      pm.classList.toggle('active', pm.dataset.pmode === (t.plasmaMode || 'any'));
    }

    if (t.level >= 4) {
      this.dom.btnUpgrade.textContent = 'MAX OVERDRIVE';
      this.dom.btnUpgrade.disabled = true;
    } else {
      const cost = this._upgradeCost(t);
      this.dom.btnUpgrade.textContent = `▲ Lv.${t.level + 1} (${cost}⚡) [U]`;
      this.dom.btnUpgrade.disabled = this.gold < cost;
    }
    this.dom.btnSell.textContent = `Sell +${Math.round(t.spent * 0.72)}⚡ [S]`;
  }

  _updateHud() {
    this.dom.hudWave.textContent = this.endless ? `${this.wave} ∞` : `${this.wave}/${TARGET_WAVES}`;
    this.dom.hudGold.textContent = `${this.gold}⚡`;
    this.dom.hudLives.textContent = `${this.lives}♥`;
    this.dom.hudScore.textContent = this.score.toLocaleString();
    this.dom.btnAuto.classList.toggle('auto-on', this.autoWave);
    this.dom.btnWave.textContent = this.autoWave && this.autoWaveTimer > 0 ? `▶ ${Math.ceil(this.autoWaveTimer)}s` : '▶ WAVE';
    this._syncArsenal();
    if (this.selectedTower) this._syncInspector();
  }

  _showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.toast.classList.add('hidden'), 2200);
  }

  _pickTarget(x, y, range, prio) {
    let best = null;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > range) continue;
      if (!best) { best = e; continue; }
      if (prio === 'strong') {
        if ((e.hp + e.shield) > (best.hp + best.shield)) best = e;
      } else if (prio === 'close') {
        if (d < Math.hypot(best.x - x, best.y - y)) best = e;
      } else if (e.progress > best.progress) {
        best = e;
      }
    }
    return best;
  }

  _step(dt) {
    this.time += dt;

    if (this.streakTimer > 0) {
      this.streakTimer = Math.max(0, this.streakTimer - dt);
      if (this.streakTimer <= 0) {
        this.streakCount = 0;
        this.lastStreakTierIdx = -1;
      }
    }
    this.dom.hudStreakLive.textContent = `${this.streakCount} CHAIN`;
    this.dom.streakTimerBar.style.width = `${(this.streakTimer / STREAK_WINDOW) * 100}%`;

    // Delayed cascading Boss hull-breach fireworks
    for (let i = this.delayedBlasts.length - 1; i >= 0; i--) {
      const db = this.delayedBlasts[i];
      db.timer -= dt;
      if (db.timer <= 0) {
        this.delayedBlasts.splice(i, 1);
        this.audio.playExplosion('med');
        this._spawnCritterExplosion(db.x, db.y, db.color, 'med');
      }
    }

    // Pending Orbital Nukes countdown
    for (let i = this.pendingNukes.length - 1; i >= 0; i--) {
      const pn = this.pendingNukes[i];
      pn.timer -= dt;
      if (pn.timer <= 0) {
        this.pendingNukes.splice(i, 1);
        this._detonateNeonNuke(pn.x, pn.y);
      }
    }

    // Spawn queue
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const item = this.spawnQueue.shift();
        this._spawnEnemy(item.kind, item.scale, item.lane);
        this.spawnTimer = item.delay;
      }
    }

    // Burn / Fallout zones DoT
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const z = this.burnZones[i];
      z.life -= dt;
      if (Math.random() < 0.32) {
        const a = Math.random() * 6.28;
        const r = Math.random() * z.r * 0.85;
        this.particles.push({ x: z.x + Math.cos(a) * r, y: z.y + Math.sin(a) * r, vx: (Math.random() - 0.5) * 18, vy: -30 - Math.random() * 28, life: 0.65, decay: 1.5, size: 2.2, color: z.color });
      }
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (Math.hypot(e.x - z.x, e.y - z.y) <= z.r) {
          this._damageEnemy(e, z.dps * dt, z.nuclear, null, z.nuclear);
        }
      }
      if (z.life <= 0) this.burnZones.splice(i, 1);
    }

    // Move enemies along their assigned lane
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        if (e.slowTimer <= 0) e.slowAmt = 0;
      }
      if (e.dashSuppress > 0) e.dashSuppress = Math.max(0, e.dashSuppress - dt);
      if (e.vulnTimer > 0) e.vulnTimer = Math.max(0, e.vulnTimer - dt);
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      if (e.regen > 0 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.regen * dt);
      if (e.maxShield > 0 && e.shield < e.maxShield && e.shieldRegenDelay <= 0) {
        e.shield = Math.min(e.maxShield, e.shield + (e.maxShield * 0.1) * dt);
      } else if (e.shieldRegenDelay > 0) {
        e.shieldRegenDelay -= dt;
      }

      // Damaged heavy hulls sputter smoke & sparks below 45% HP!
      if ((e.kind === 'boss' || e.kind === 'juggernaut') && e.hp < e.maxHp * 0.45 && Math.random() < (e.kind === 'boss' ? 0.45 : 0.24)) {
        this._emitSparks(e.x + (Math.random() - 0.5) * e.radius, e.y + (Math.random() - 0.5) * e.radius, '#fde047', 2, 145, null, Math.PI * 2, 0.28);
        if (Math.random() < 0.35) {
          this.smokes.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 14, vy: -16, r: 5, maxR: 18, life: 0.7, decay: 1.5 });
        }
      }

      let dashMult = 1;
      if (e.dash && e.dashSuppress <= 0) {
        e.dashPhase += dt * 3.4;
        if (Math.sin(e.dashPhase) > 0.68) dashMult = 1.72;
      }

      const slowFactor = e.slowTimer > 0 ? 1 - e.slowAmt : 1;
      const move = e.speed * slowFactor * dashMult * dt;
      const laneWps = this.lanes[e.lane] || this.lanes[0];
      const target = laneWps[e.wpIdx + 1];
      if (!target) {
        this.lives = Math.max(0, this.lives - e.coreDmg);
        this.enemies.splice(i, 1);
        this.shake = Math.max(this.shake, 9);
        this.audio.playCoreHit();
        this._spawnCritterExplosion(this.corePos.x, this.corePos.y, '#fb7185', 'med');
        this._updateHud();
        if (this.lives <= 0) {
          this._finish(false);
          return;
        }
        continue;
      }

      const dx = target.x - e.x;
      const dy = target.y - e.y;
      const d = Math.hypot(dx, dy);
      if (d <= move) {
        e.x = target.x;
        e.y = target.y;
        e.wpIdx++;
        e.progress += d;
      } else {
        e.x += (dx / d) * move;
        e.y += (dy / d) * move;
        e.progress += move;
      }
    }

    // Towers logic (6 simulation-balanced Overdrive weapons!)
    for (const t of this.towers) {
      if (t.cooldown > 0) t.cooldown -= dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 7);

      if (t.type === 'drone') continue;

      if (t.type === 'plasma') {
        // Stretch-Locked Piercing Plasma Railgun: permanently locked along placement road corridor!
        t.angle = t.lockedAngle != null ? t.lockedAngle : t.angle;
        if (t.cooldown > 0) continue;

        const reach = t.lockReach || t.range;
        const ex = t.x + Math.cos(t.angle) * reach;
        const ey = t.y + Math.sin(t.angle) * reach;
        const hits = [];
        for (const e of this.enemies) {
          const { dist, frac } = pointToSegmentDist(e.x, e.y, t.x, t.y, ex, ey);
          if (frac >= 0.02 && dist <= e.radius + t.beamWidth) hits.push({ frac, e });
        }
        if (hits.length === 0) continue;
        if (t.plasmaMode === 'pack' && hits.length < 2 && !hits.some((h) => h.e.kind === 'boss' || h.e.kind === 'juggernaut')) {
          continue;
        }

        hits.sort((a, b) => a.frac - b.frac);
        t.cooldown = t.fireRate;
        t.recoil = 2.0;

        const mx = t.x + Math.cos(t.angle) * 18;
        const my = t.y + Math.sin(t.angle) * 18;
        this.audio.playShot('plasma');
        this._emitMuzzleFlash(mx, my, 26, '#f43f5e', 0.16);
        this._emitSparks(mx, my, '#fde047', 16, 300, t.angle, 0.72, 0.36);
        this._emitSparks(mx, my, '#f43f5e', 10, 220, t.angle + Math.PI, 1.1, 0.28);
        this.shake = Math.max(this.shake, 3.6);

        const pierced = hits.slice(0, Math.max(2, t.pierce));
        const overcharge = pierced.length >= 3 ? 1.15 : 1.0;
        let endX = ex;
        let endY = ey;
        if (pierced.length > 0 && pierced.length >= t.pierce) {
          const last = pierced[pierced.length - 1].e;
          endX = last.x + Math.cos(t.angle) * 20;
          endY = last.y + Math.sin(t.angle) * 20;
        }
        pierced.forEach(({ e }, idx) => {
          const shieldBonus = e.shield > 0 ? 1.3 : 1;
          const dmg = t.damage * overcharge * shieldBonus * Math.pow(t.pierceDecay, idx);
          this._emitBurst(e.x, e.y, idx === 0 ? '#fde047' : '#fb7185', 8, 165);
          this._emitSparks(e.x, e.y, '#fde047', 12, 290, t.angle, 0.85, 0.4);
          this._emitSparks(e.x, e.y, '#f43f5e', 8, 220, null, Math.PI * 2, 0.35);
          this._emitShockwave(e.x, e.y, '#fb7185', 26, 2.0);
          this._damageEnemy(e, dmg, true, t, false);
        });
        if (overcharge > 1) {
          this._addPopup(t.x, t.y - 20, `${pierced.length}× RAIL PIERCE!`, '#fde047');
        }
        // Crackling plasma lightning arcs + drifting embers along the locked corridor!
        this._emitArc(mx, my, endX, endY, '#fde047', 0.22);
        this._emitArc(mx, my, endX, endY, '#f43f5e', 0.26);
        for (let s = 1; s <= 5; s++) {
          const u = s / 6;
          this._emitEmbers(mx + (endX - mx) * u, my + (endY - my) * u, '#f43f5e', 2);
        }
        this.beams.push({
          x1: mx,
          y1: my,
          x2: endX,
          y2: endY,
          color: '#f43f5e',
          width: 8 + t.level * 1.4,
          life: 0.34,
          maxLife: 0.34,
          plasmaRail: true,
        });
        continue;
      }

      if (t.cooldown > 0) continue;
      const target = this._pickTarget(t.x, t.y, t.range, t.prio);
      if (!target) continue;

      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      t.cooldown = t.fireRate;
      t.recoil = 1;

      if (t.type === 'cryo') {
        // Dedicated Cryo Spire: long-range frost bolt -> icy slow & brittle shatter nova!
        const mx = t.x + Math.cos(t.angle) * 14;
        const my = t.y + Math.sin(t.angle) * 14;
        this.audio.playShot('cryo');
        this._emitMuzzleFlash(mx, my, 14, '#22d3ee', 0.11);
        this.projectiles.push({
          kind: 'cryo',
          owner: t,
          x: mx,
          y: my,
          vx: Math.cos(t.angle) * 560,
          vy: Math.sin(t.angle) * 560,
          target,
          speed: 560,
          damage: t.damage,
          splash: t.splash,
          slow: t.slow,
          slowDur: t.slowDur,
          vuln: t.vuln,
          shieldMult: t.shieldMult,
          color: '#22d3ee',
          life: 1.2,
        });
      } else if (t.type === 'pulse') {
        t.barrelFlip *= -1;
        const px = -Math.sin(t.angle) * 4 * t.barrelFlip;
        const py = Math.cos(t.angle) * 4 * t.barrelFlip;
        const mx = t.x + Math.cos(t.angle) * 16 + px;
        const my = t.y + Math.sin(t.angle) * 16 + py;
        this._emitMuzzleFlash(mx, my, 13, '#7dd3fc', 0.08);
        this._emitSparks(mx, my, '#bae6fd', 4, 170, t.angle, 0.55, 0.18);
        this.audio.playShot('pulse');
        this.projectiles.push({
          kind: 'pulse', owner: t, x: mx, y: my,
          vx: Math.cos(t.angle) * 580, vy: Math.sin(t.angle) * 580,
          target, speed: 580, damage: t.damage, splash: t.splash, color: t.color, life: 1.3,
        });
      } else if (t.type === 'rocket') {
        this.audio.playShot('rocket');
        this._emitMuzzleFlash(t.x, t.y, 20, '#fb923c', 0.14);
        this._emitSparks(t.x, t.y, '#fde047', 10, 180, t.angle + Math.PI, 0.9, 0.3);
        this.smokes.push({ x: t.x - Math.cos(t.angle) * 10, y: t.y - Math.sin(t.angle) * 10, vx: -Math.cos(t.angle) * 28, vy: -Math.sin(t.angle) * 28, r: 6, maxR: 20, life: 0.75, decay: 1.8 });
        for (let s = 0; s < t.salvo; s++) {
          const spread = (s - (t.salvo - 1) / 2) * 0.44;
          const a = t.angle + spread;
          this.projectiles.push({
            kind: 'rocket', owner: t,
            x: t.x + Math.cos(a) * 12, y: t.y + Math.sin(a) * 12,
            vx: Math.cos(a) * 240, vy: Math.sin(a) * 240,
            target, speed: 360, damage: t.damage, splash: t.splash, color: '#fb923c', life: 2.6,
          });
        }
      } else if (t.type === 'grenade') {
        this.audio.playShot('grenade');
        this._emitMuzzleFlash(t.x + Math.cos(t.angle) * 14, t.y + Math.sin(t.angle) * 14, 16, '#bef264', 0.12);
        this.grenades.push({
          owner: t, x0: t.x, y0: t.y, tx: target.x, ty: target.y,
          t: 0, dur: 0.48, arcH: 52, damage: t.damage, splash: t.splash,
          clusters: t.clusters, isCluster: false,
        });
      }
    }

    // Autonomous Gunship Drones
    for (const d of this.drones) {
      const h = d.home;
      d.orbitPhase += dt * 3.6;
      if (d.cooldown > 0) d.cooldown -= dt;
      if (d.rocketCd > 0) d.rocketCd -= dt;

      const tgt = this._pickTarget(h.x, h.y, h.range, h.prio);
      const goalX = tgt ? tgt.x + Math.cos(d.orbitPhase) * 34 : h.x + Math.cos(d.orbitPhase * 0.7) * 42;
      const goalY = tgt ? tgt.y + Math.sin(d.orbitPhase) * 34 : h.y + Math.sin(d.orbitPhase * 1.1) * 30;

      d.vx += ((goalX - d.x) * 5.6 - d.vx * 3.6) * dt;
      d.vy += ((goalY - d.y) * 5.6 - d.vy * 3.6) * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle = tgt ? Math.atan2(tgt.y - d.y, tgt.x - d.x) : Math.atan2(d.vy, d.vx);

      if (tgt && Math.hypot(tgt.x - d.x, tgt.y - d.y) < 96) {
        if (d.cooldown <= 0) {
          d.cooldown = h.fireRate;
          this.audio.playShot('drone');
          this.beams.push({ x1: d.x, y1: d.y, x2: tgt.x, y2: tgt.y, color: '#e879f9', width: 1.8, life: 0.09 });
          this._emitMuzzleFlash(d.x, d.y, 9, '#e879f9', 0.06);
          this._damageEnemy(tgt, h.damage, false, h, false);
        }
        if (h.level >= 3 && d.rocketCd <= 0) {
          d.rocketCd = h.level === 4 ? 1.6 : 2.3;
          this.projectiles.push({
            kind: 'rocket', owner: h, x: d.x, y: d.y,
            vx: Math.cos(d.angle) * 240, vy: Math.sin(d.angle) * 240,
            target: tgt, speed: 380, damage: Math.round(h.damage * 1.5), splash: 46, color: '#c084fc', life: 1.8,
          });
        }
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }
      if (!this.enemies.includes(p.target)) p.target = this._pickTarget(p.x, p.y, 240, 'close');

      if (p.target) {
        const dx = p.target.x - p.x;
        const dy = p.target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (p.kind === 'rocket') {
          p.vx += ((dx / d) * p.speed - p.vx) * Math.min(1, dt * 8);
          p.vy += ((dy / d) * p.speed - p.vy) * Math.min(1, dt * 8);
          if (Math.random() < 0.8) {
            this.particles.push({ x: p.x, y: p.y, vx: -p.vx * 0.12 + (Math.random() - 0.5) * 22, vy: -p.vy * 0.12 + (Math.random() - 0.5) * 22, life: 0.45, decay: 1.8, size: 2.8, color: Math.random() < 0.4 ? '#fde047' : '#fb923c' });
            if (Math.random() < 0.45) {
              this._emitSparks(p.x, p.y, '#fde047', 1, 95, Math.atan2(-p.vy, -p.vx), 0.7, 0.22);
            }
          }
        } else {
          p.vx = (dx / d) * p.speed;
          p.vy = (dy / d) * p.speed;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (d <= p.target.radius + 9) {
          if (p.kind === 'cryo') {
            this._cryoNovaAt(p.x, p.y, p.splash, p.damage, p.slow, p.slowDur, p.vuln, p.shieldMult, p.owner);
          } else {
            this._explodeAt(p.x, p.y, p.damage, p.splash, p.color, p.owner, p.kind === 'rocket');
          }
          this.projectiles.splice(i, 1);
        }
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    // Parabolic Cluster Grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt / g.dur;
      if (g.t >= 1) {
        this.grenades.splice(i, 1);
        this._explodeAt(g.tx, g.ty, g.damage, g.splash, '#a3e635', g.owner, !g.isCluster);
        if (!g.isCluster) {
          this.burnZones.push({ x: g.tx, y: g.ty, r: g.splash * 0.64, dps: g.damage * 0.32, life: 2.4, color: '#84cc16', nuclear: false });
          for (let c = 0; c < g.clusters; c++) {
            const ang = (Math.PI * 2 * c) / g.clusters + Math.random() * 0.5;
            const dist = 28 + Math.random() * 34;
            this.grenades.push({
              owner: g.owner, x0: g.tx, y0: g.ty,
              tx: Math.max(20, Math.min(WORLD_W - 20, g.tx + Math.cos(ang) * dist)),
              ty: Math.max(20, Math.min(WORLD_H - 20, g.ty + Math.sin(ang) * dist)),
              t: 0, dur: 0.28, arcH: 26,
              damage: Math.round(g.damage * 0.42), splash: 38, clusters: 0, isCluster: true,
            });
          }
        }
      }
    }

    // Wave completion, interest, victory & Auto-Wave
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0 && this.state === 'playing') {
      this.waveActive = false;
      const bounty = waveClearBonus(this.wave);
      const interest = Math.min(35, Math.floor(this.gold * 0.03));
      this.gold += bounty + interest;
      this.score += (bounty + interest) * 14;
      this._addPopup(this.corePos.x - 42, this.corePos.y - 26, `CLEAR +${bounty}⚡ (+${interest} INT)`, '#34d399');
      this._emitShockwave(this.corePos.x, this.corePos.y, '#34d399', 68, 2.8);

      if (this.wave >= TARGET_WAVES && !this.endless) {
        this.autoWaveTimer = 0;
        this._updateHud();
        this._finish(true);
        return;
      }

      if (this.autoWave) this.autoWaveTimer = this.wave % 5 === 4 ? 5.5 : 3.8;
      this._updateHud();
    }

    if (this.autoWave && !this.waveActive && this.autoWaveTimer > 0 && this.state === 'playing') {
      const prev = Math.ceil(this.autoWaveTimer);
      this.autoWaveTimer -= dt;
      if (this.autoWaveTimer <= 0) this._sendNextWave(true);
      else if (Math.ceil(this.autoWaveTimer) !== prev) this._updateHud();
    }

    // Decay localized FX
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life -= dt;
      if (this.muzzleFlashes[i].life <= 0) this.muzzleFlashes.splice(i, 1);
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
      sh.vx *= 0.92;
      sh.vy *= 0.92;
      sh.rot += sh.vrot * dt;
      sh.life -= sh.decay * dt;
      if (sh.life <= 0) this.shards.splice(i, 1);
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.vx *= 0.95;
      sm.vy *= 0.95;
      sm.r += (sm.maxR - sm.r) * Math.min(1, dt * 5);
      sm.life -= sm.decay * dt;
      if (sm.life <= 0) this.smokes.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt * 2.8;
      s.r += (s.maxR - s.r) * Math.min(1, dt * 12);
      if (s.life <= 0) this.shockwaves.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.93;
      sp.vy *= 0.93;
      sp.life -= dt;
      if (sp.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const em = this.embers[i];
      em.x += (em.vx + Math.sin(this.time * 7 + em.seed) * 14) * dt;
      em.y += em.vy * dt;
      em.life -= em.decay * dt;
      if (em.life <= 0) this.embers.splice(i, 1);
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life -= dt;
      if (this.arcs[i].life <= 0) this.arcs.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 24 * dt;
      pop.life -= dt * 1.5;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _spawnEnemy(kind, scale, lane = 0, customPos = null) {
    const def = ENEMY_DEFS[kind];
    const laneWps = this.lanes[lane] || this.lanes[0];
    const start = customPos || laneWps[0];
    this.enemies.push({
      kind,
      lane,
      x: start.x,
      y: start.y,
      wpIdx: customPos ? customPos.wpIdx : 0,
      progress: customPos ? customPos.progress : 0,
      hp: Math.round(def.hp * scale),
      maxHp: Math.round(def.hp * scale),
      shield: Math.round((def.shield || 0) * scale),
      maxShield: Math.round((def.shield || 0) * scale),
      shieldRegenDelay: 0,
      speed: def.speed,
      reward: def.reward,
      radius: def.radius,
      armor: def.armor,
      regen: def.regen,
      coreDmg: def.coreDmg,
      split: def.split || 0,
      dash: !!def.dash,
      dashPhase: Math.random() * 6.28,
      dashSuppress: 0,
      escortSpawned: false,
      color: def.color,
      scale,
      slowTimer: 0,
      slowAmt: 0,
      vulnTimer: 0,
      vulnMult: 1,
      hitFlash: 0,
    });
  }

  _cryoNovaAt(x, y, splash, damage, slow, slowDur, vuln, shieldMult, owner) {
    this._emitShockwave(x, y, '#22d3ee', splash, 3.0);
    this._emitShockwave(x, y, '#bae6fd', splash * 0.65, 2.0);
    this._emitBurst(x, y, '#67e8f9', 16, 165);
    this._emitSparks(x, y, '#bae6fd', 18, 250, null, Math.PI * 2, 0.42);
    this._emitSpikes(x, y, '#e0f2fe', 8, splash * 0.55);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (Math.hypot(e.x - x, e.y - y) <= splash + e.radius) {
        e.slowTimer = Math.max(e.slowTimer, slowDur);
        e.slowAmt = Math.max(e.slowAmt, slow);
        e.vulnTimer = Math.max(e.vulnTimer, slowDur);
        e.vulnMult = Math.max(e.vulnMult || 1, vuln);
        if (e.dash) e.dashSuppress = Math.max(e.dashSuppress, 2.2);
        if (e.shield > 0) {
          e.shield = Math.max(0, e.shield - damage * shieldMult);
          e.shieldRegenDelay = 3.5;
        }
        this._damageEnemy(e, damage, true, owner, false);
      }
    }
  }

  _explodeAt(x, y, damage, splash, color, owner, heavy) {
    if (splash > 0) {
      if (heavy) {
        this.audio.playExplosion('med');
        this._spawnCritterExplosion(x, y, color, 'med');
        this.shake = Math.max(this.shake, 5.4);
        this.craters.push({ x, y, r: 22, nuclear: false });
        if (this.craters.length > 65) this.craters.shift();
      } else {
        this.audio.playExplosion('small');
        this._emitShockwave(x, y, color, splash, 2.4);
        this.fireballs.push({ x, y, r: 5, maxR: splash * 0.68, color, life: 1, decay: 4.3 });
        this._emitSpikes(x, y, '#fef08a', 7, splash * 0.55);
        this._emitSparks(x, y, '#fde047', 12, 230, null, Math.PI * 2, 0.36);
        this._emitEmbers(x, y, color, 4);
        this._emitBurst(x, y, color, 10, 145);
      }
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const d = Math.hypot(e.x - x, e.y - y);
        if (d <= splash) {
          const falloff = 1 - (d / splash) * 0.35;
          this._damageEnemy(e, damage * falloff, false, owner, false);
        }
      }
    } else {
      const hit = this._pickTarget(x, y, 22, 'close');
      if (hit) this._damageEnemy(hit, damage, false, owner, false);
      this._emitBurst(x, y, color, 5, 115);
      this._emitSparks(x, y, '#fde047', 6, 195, null, Math.PI * 2, 0.24);
    }
  }

  _damageEnemy(e, rawDmg, pierceArmor, owner, fromNuke) {
    const idx = this.enemies.indexOf(e);
    if (idx === -1) return;
    const vuln = e.vulnTimer > 0 ? e.vulnMult : 1;
    let dmg = rawDmg * vuln;

    if (e.shield > 0) {
      const hadShield = e.shield;
      e.shieldRegenDelay = 2.6;
      const absorbed = Math.min(e.shield, dmg);
      e.shield -= absorbed;
      dmg -= absorbed;
      if (hadShield > 0 && e.shield <= 0) {
        this.audio.playShieldBreak();
        this._emitShockwave(e.x, e.y, '#22d3ee', e.radius * 3.2, 2.8);
        this._emitSparks(e.x, e.y, '#67e8f9', 18, 250, null, Math.PI * 2, 0.4);
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          this._emitArc(e.x, e.y, e.x + Math.cos(a) * 34, e.y + Math.sin(a) * 34, '#22d3ee', 0.2);
        }
      }
    }

    if (dmg > 0) {
      const mult = pierceArmor ? 1 : (1 - e.armor);
      e.hp -= Math.max(0.5, dmg * mult);
      if (!fromNuke && Math.random() < (e.armor > 0.2 ? 0.65 : 0.3)) {
        this._emitSparks(e.x, e.y, e.armor > 0.2 ? '#fde047' : e.color, 3, 180, null, Math.PI * 2, 0.22);
      }
    }
    e.hitFlash = 1;

    // Dreadnought Boss deploys escort Swarmers at 50% HP!
    if (e.kind === 'boss' && !e.escortSpawned && e.hp > 0 && e.hp < e.maxHp * 0.5) {
      e.escortSpawned = true;
      this._emitShockwave(e.x, e.y, '#f43f5e', 64, 3);
      for (let k = 0; k < 5; k++) {
        this._spawnEnemy('swarmer', e.scale * 0.9, e.lane, {
          x: e.x + (Math.random() - 0.5) * 26,
          y: e.y + (Math.random() - 0.5) * 26,
          wpIdx: e.wpIdx,
          progress: e.progress,
        });
      }
      this._addPopup(e.x, e.y - 24, 'ESCORTS DEPLOYED!', '#fb7185');
    }

    if (e.hp <= 0) {
      this.enemies.splice(idx, 1);
      if (owner) owner.kills++;
      this.gold += e.reward;
      this.score += Math.round((e.reward * 22 + this.wave * 18) * (this.autoWave ? 1.15 : 1));
      const isBoss = e.kind === 'boss';

      if (isBoss) {
        this.hitstop = Math.max(this.hitstop, 0.15);
        this.shake = Math.max(this.shake, 18);
        this.audio.playExplosion('huge');
        this._spawnCritterExplosion(e.x, e.y, '#f43f5e', 'boss');
        // Cascading 6-stage secondary hull explosions right across the dying Boss!
        for (let b = 1; b <= 6; b++) {
          const ang = (Math.PI * 2 * b) / 6 + Math.random() * 0.4;
          const dist = 16 + Math.random() * 38;
          this.delayedBlasts.push({
            x: e.x + Math.cos(ang) * dist,
            y: e.y + Math.sin(ang) * dist,
            color: b % 3 === 0 ? '#e879f9' : (b % 2 === 0 ? '#facc15' : '#fb923c'),
            timer: b * 0.085,
          });
        }
      } else if (e.kind === 'juggernaut' || e.kind === 'splitter' || e.kind === 'shielder') {
        this.audio.playExplosion('med');
        this._spawnCritterExplosion(e.x, e.y, e.color, 'med');
      } else {
        this.audio.playExplosion('small');
        this._spawnCritterExplosion(e.x, e.y, e.color, 'small');
      }

      if (e.split > 0 && !fromNuke) {
        for (let k = 0; k < e.split; k++) {
          this._spawnEnemy('swarmer', e.scale * 0.78, e.lane, {
            x: e.x + (Math.random() - 0.5) * 16,
            y: e.y + (Math.random() - 0.5) * 16,
            wpIdx: e.wpIdx,
            progress: e.progress,
          });
        }
      }

      this._addPopup(e.x, e.y - 8, `+${e.reward}⚡`, '#facc15');
      this._registerKill(e.x, e.y, isBoss, fromNuke);
      this._updateHud();
    }
  }

  _finish(victory) {
    this.state = victory ? 'victory' : 'gameover';
    this.nukeTargeting = false;
    this._syncNukeUI();
    trackEvent('neon-bastion-desktop', victory ? 'victory' : 'gameover', {
      score: this.score,
      sector: this.wave,
      durationMs: performance.now() - this.runStartMs,
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = victory ? 'OVERDRIVE VICTORY · ALL 20 WAVES CLEARED' : 'COMMAND CORE BREACHED';
    this.dom.ovTitle.textContent = victory ? 'BASTION SUPREME!' : 'DEFENSE OVERRUN';
    this.dom.ovDesc.textContent = victory
      ? `Both fronts secured! Peak chain: ${this.bestStreak}×. Save your record or push into Endless Overdrive.`
      : `Your arsenal held until Wave ${this.wave} with a ${this.bestStreak}× peak killstreak.`;
    this.dom.statScore.textContent = this.score.toLocaleString();
    this.dom.statWave.textContent = String(this.wave);
    this.dom.statKills.textContent = String(this.kills);
    this.dom.statStreak.textContent = `${this.bestStreak}×`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Redeploy Command';
    this.dom.btnEndless.classList.toggle('hidden', !victory);
    this.dom.overlay.classList.remove('hidden');
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/neon-bastion-desktop', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No commanders ranked yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'neon-bastion-desktop',
      name,
      score: this.score,
      sector: this.wave,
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

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.9 + Math.random(), size: 1.8 + Math.random() * 2.2, color });
    }
    if (this.particles.length > 820) this.particles.splice(0, this.particles.length - 820);
  }

  _emitSparks(x, y, color, count, speed, baseAngle = null, spread = Math.PI * 2, maxLife = 0.42) {
    for (let i = 0; i < count; i++) {
      const a = baseAngle == null
        ? Math.random() * Math.PI * 2
        : baseAngle + (Math.random() - 0.5) * spread;
      const sp = speed * (0.45 + Math.random() * 0.85);
      const life = maxLife * (0.55 + Math.random() * 0.65);
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life,
        maxLife: life,
        color,
        width: 1.4 + Math.random() * 1.4,
      });
    }
    if (this.sparks.length > 680) this.sparks.splice(0, this.sparks.length - 680);
  }

  _emitEmbers(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      this.embers.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: (Math.random() - 0.5) * 24,
        vy: -22 - Math.random() * 38,
        life: 0.75 + Math.random() * 0.65,
        decay: 0.8 + Math.random() * 0.5,
        size: 1.4 + Math.random() * 1.8,
        seed: Math.random() * 10,
        color,
      });
    }
    if (this.embers.length > 340) this.embers.splice(0, this.embers.length - 340);
  }

  _emitArc(x1, y1, x2, y2, color, life = 0.22) {
    const segs = 6;
    const pts = [{ x: x1, y: y1 }];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const amp = Math.min(18, Math.max(5, len * 0.09));
    for (let i = 1; i < segs; i++) {
      const u = i / segs;
      const off = (Math.random() - 0.5) * 2 * amp;
      pts.push({ x: x1 + dx * u + nx * off, y: y1 + dy * u + ny * off });
    }
    pts.push({ x: x2, y: y2 });
    this.arcs.push({ pts, color, life, maxLife: life });
    if (this.arcs.length > 48) this.arcs.shift();
  }

  _drawPlasmaCorridor(ctx, x, y, angle, reach, beamWidth, color, ok, labelText = '') {
    const ex = x + Math.cos(angle) * reach;
    const ey = y + Math.sin(angle) * reach;
    ctx.save();
    // Translucent corridor strip
    ctx.strokeStyle = ok ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.14)';
    ctx.lineWidth = beamWidth * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Crisp dashed rail sightline + chevrons along the stretch
    ctx.strokeStyle = ok ? '#fb7185' : '#f43f5e';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -this.time * 55;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    // Directional lock chevrons down the corridor
    const chevCount = Math.max(2, Math.floor(reach / 54));
    ctx.strokeStyle = ok ? '#fde047' : '#fb7185';
    ctx.lineWidth = 2;
    for (let i = 1; i <= chevCount; i++) {
      const d = (reach * i) / (chevCount + 0.5);
      const cx = x + Math.cos(angle) * d;
      const cy = y + Math.sin(angle) * d;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-5, -6);
      ctx.lineTo(3, 0);
      ctx.lineTo(-5, 6);
      ctx.stroke();
      ctx.restore();
    }

    if (labelText) {
      const lx = x + Math.cos(angle) * Math.min(reach * 0.52, 130);
      const ly = y + Math.sin(angle) * Math.min(reach * 0.52, 130) - 18;
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(4, 7, 17, 0.85)';
      const w = ctx.measureText(labelText).width + 12;
      ctx.beginPath();
      ctx.roundRect(lx - w / 2, ly - 9, w, 17, 5);
      ctx.fill();
      ctx.strokeStyle = ok ? '#f43f5e' : '#ef4444';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.fillText(labelText, lx, ly + 3);
    }
    ctx.restore();
  }

  _emitShockwave(x, y, color, maxR, width = 2.6) {
    this.shockwaves.push({ x, y, r: 5, maxR, life: 1, color, width });
    if (this.shockwaves.length > 64) this.shockwaves.shift();
  }

  _emitMuzzleFlash(x, y, r, color, life = 0.09) {
    this.muzzleFlashes.push({ x, y, r, color, life, maxLife: life });
    if (this.muzzleFlashes.length > 48) this.muzzleFlashes.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
    if (this.popups.length > 80) this.popups.shift();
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

    // Zoomed-out 28x16 Procedural Tactical Grid (pre-rendered offscreen cache + animated energy pulse dashes)
    ctx.drawImage(this.mapCache, 0, 0, WORLD_W, WORLD_H);

    const dashCols = ['rgba(56, 189, 248, 0.56)', 'rgba(232, 121, 249, 0.52)'];
    this.lanes.forEach((wps, idx) => {
      ctx.save();
      ctx.strokeStyle = dashCols[idx % dashCols.length];
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([8, 12]);
      ctx.lineDashOffset = -this.time * 48;
      ctx.beginPath();
      wps.forEach((wp, i) => (i === 0 ? ctx.moveTo(wp.x, wp.y) : ctx.lineTo(wp.x, wp.y)));
      ctx.stroke();
      ctx.restore();
    });

    // Scorch craters & Nuke scars
    for (const cr of this.craters) {
      const g = ctx.createRadialGradient(cr.x, cr.y, 2, cr.x, cr.y, cr.r);
      g.addColorStop(0, cr.nuclear ? 'rgba(34, 211, 238, 0.34)' : 'rgba(2, 6, 15, 0.72)');
      g.addColorStop(0.55, cr.nuclear ? 'rgba(15, 23, 42, 0.76)' : 'rgba(15, 23, 42, 0.32)');
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, cr.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Burn / Fallout Zones
    for (const z of this.burnZones) {
      ctx.save();
      ctx.fillStyle = z.nuclear ? 'rgba(34, 211, 238, 0.13)' : 'rgba(163, 230, 53, 0.15)';
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = Math.min(1, z.life);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Twin Spawn Portals + East Command Core
    this.lanes.forEach((wps, idx) => {
      const sp = wps[0];
      const col = idx === 0 ? '#f43f5e' : '#e879f9';
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 15 + Math.sin(this.time * 5 + idx) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 20;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(this.corePos.x, this.corePos.y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#040711';
    ctx.font = '900 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.lives), this.corePos.x, this.corePos.y + 0.5);
    ctx.restore();

    // Hover placement ghost & range ring / stretch-locked Plasma corridor!
    if (this.state === 'playing' && !this.nukeTargeting && this.hoverCell) {
      const { col, row } = this.hoverCell;
      const occupied = this.pathSet.has(`${col},${row}`) || this.towers.some((t) => t.col === col && t.row === row);
      if (!occupied) {
        const def = TOWER_DEFS[this.buildType];
        const gx = col * CELL + CELL / 2;
        const gy = row * CELL + CELL / 2;
        const ok = this.gold >= def.cost;
        if (def.id === 'plasma') {
          const lock = this._computePlasmaLock(col, row, def.range);
          this._drawPlasmaCorridor(
            ctx, gx, gy, lock.angle, lock.reachPx, def.beamWidth, def.color, ok,
            `🔒 ${lock.arrow} ${lock.label} · ${lock.totalPath} TILES`
          );
          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate(lock.angle);
          ctx.strokeStyle = ok ? def.color : '#f43f5e';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = ok ? '#fde047' : '#f43f5e';
          ctx.fillRect(2, -5.5, 16, 3);
          ctx.fillRect(2, 2.5, 16, 3);
          ctx.restore();
        } else {
          ctx.save();
          ctx.fillStyle = ok ? `${def.color}16` : 'rgba(244, 63, 94, 0.14)';
          ctx.strokeStyle = ok ? def.color : '#f43f5e';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(gx, gy, def.range, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.65;
          ctx.beginPath();
          ctx.arc(gx, gy, 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (this.selectedTower) {
      if (this.selectedTower.type === 'plasma') {
        const t = this.selectedTower;
        this._drawPlasmaCorridor(
          ctx, t.x, t.y, t.lockedAngle ?? t.angle, t.lockReach || t.range, t.beamWidth, t.color, true,
          `🔒 ${t.lockArrow} ${t.lockDirLabel}`
        );
      } else {
        ctx.save();
        ctx.fillStyle = `${this.selectedTower.color}12`;
        ctx.strokeStyle = this.selectedTower.color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(this.selectedTower.x, this.selectedTower.y, this.selectedTower.range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Crisp micro-detailed Towers
    for (const t of this.towers) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#090f1d';
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      if (t.type === 'drone' || t.type === 'rocket') ctx.roundRect(-16, -16, 32, 32, 7);
      else ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(t.angle);
      ctx.fillStyle = t.color;
      if (t.type === 'pulse') {
        ctx.fillRect(3 - t.recoil * 3, -5.5, 15, 3.5);
        ctx.fillRect(3 - t.recoil * 3, 2, 15, 3.5);
      } else if (t.type === 'plasma') {
        const kick = t.recoil * 4.5;
        // Faint locked corridor laser sightline directly out of the barrel
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(18, 0);
        ctx.lineTo((t.lockReach || t.range) * 0.45, 0);
        ctx.stroke();
        ctx.restore();
        // Anchored side stabilizers indicating fixed corridor rail-lock
        ctx.fillStyle = '#334155';
        ctx.fillRect(-10, -10.5, 11, 3.5);
        ctx.fillRect(-10, 7, 11, 3.5);
        ctx.fillStyle = t.color;
        ctx.fillRect(2 - kick, -6.8, 19, 3.4);
        ctx.fillRect(2 - kick, 3.4, 19, 3.4);
        ctx.fillStyle = t.cooldown <= 0.12 ? '#fef08a' : '#fb7185';
        ctx.fillRect(5 - kick, -1.7, 15, 3.4);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-1 - kick * 0.4, 0, 4.8 + (t.cooldown <= 0.12 ? Math.sin(this.time * 16) * 0.7 : 0), 0, Math.PI * 2); ctx.fill();
      } else if (t.type === 'rocket') {
        ctx.fillRect(-7, -7, 14, 14);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(4, -5, 10, 3);
        ctx.fillRect(4, 2, 10, 3);
      } else if (t.type === 'grenade') {
        ctx.fillRect(2 - t.recoil * 4, -4.5, 14, 9);
      } else if (t.type === 'drone') {
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-8, -8, 16, 16);
      } else {
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 2.1;
        for (let k = 0; k < 3; k++) {
          const a = (Math.PI * k) / 3 + this.time * 1.4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -9, Math.sin(a) * -9);
          ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
          ctx.stroke();
        }
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.arc(0, 0, 5 + Math.sin(this.time * 7) * 0.9, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      for (let k = 0; k < t.level; k++) {
        ctx.fillStyle = t.level === 4 ? '#f43f5e' : '#facc15';
        ctx.beginPath();
        ctx.arc(t.x - (t.level - 1) * 3.8 + k * 7.6, t.y + 19, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Gunship Drones
    for (const d of this.drones) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.moveTo(9, 0); ctx.lineTo(-6, -5.5); ctx.lineTo(-3, 0); ctx.lineTo(-6, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(2, 0, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Enemies
    for (const e of this.enemies) {
      ctx.save();
      ctx.shadowColor = e.slowTimer > 0 ? '#22d3ee' : e.color;
      ctx.shadowBlur = e.kind === 'boss' ? 20 : 9;
      ctx.fillStyle = e.hitFlash > 0.2 ? '#ffffff' : (e.slowTimer > 0 ? '#67e8f9' : e.color);
      ctx.beginPath();
      if (e.kind === 'sprinter') {
        ctx.moveTo(e.x + e.radius, e.y);
        ctx.lineTo(e.x - e.radius, e.y - e.radius * 0.75);
        ctx.lineTo(e.x - e.radius * 0.5, e.y);
        ctx.lineTo(e.x - e.radius, e.y + e.radius * 0.75);
        ctx.closePath();
      } else if (e.kind === 'juggernaut' || e.kind === 'boss') {
        const sides = e.kind === 'boss' ? 8 : 6;
        for (let s = 0; s < sides; s++) {
          const a = (Math.PI * 2 * s) / sides + this.time * (e.kind === 'boss' ? 0.6 : 1.1);
          const rx = e.x + Math.cos(a) * e.radius;
          const ry = e.y + Math.sin(a) * e.radius;
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
      } else if (e.kind === 'splitter') {
        ctx.roundRect(e.x - e.radius * 0.85, e.y - e.radius * 0.85, e.radius * 1.7, e.radius * 1.7, 4);
      } else {
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      if (e.shield > 0) {
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (e.slowTimer > 0) {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.9)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const bw = e.radius * 2.4;
      ctx.fillStyle = 'rgba(2, 6, 15, 0.85)';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 8, bw, 3.5);
      ctx.fillStyle = e.hp / e.maxHp > 0.35 ? '#34d399' : '#f43f5e';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 8, bw * Math.max(0, e.hp / e.maxHp), 3.5);
      if (e.maxShield > 0 && e.shield > 0) {
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(e.x - bw / 2, e.y - e.radius - 11.5, bw * Math.max(0, e.shield / e.maxShield), 2);
      }
      ctx.restore();
    }

    // Smoke plumes (behind fireballs for realistic depth!)
    for (const sm of this.smokes) {
      ctx.fillStyle = `rgba(30, 41, 59, ${Math.max(0, sm.life * 0.55)})`;
      ctx.beginPath();
      ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Beams (Piercing Plasma Rail-Streaks & Drone Lasers)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      const frac = b.maxLife ? Math.max(0, Math.min(1, b.life / b.maxLife)) : 1;
      ctx.globalAlpha = frac;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = b.plasmaRail ? 18 : 12;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * (b.plasmaRail ? (0.45 + 0.55 * frac) : 1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = b.plasmaRail ? '#fef08a' : '#ffffff';
      ctx.lineWidth = Math.max(1.2, b.width * 0.38 * frac);
      ctx.stroke();
    }
    ctx.restore();

    // Projectiles, Cryo Bolts & Rockets
    for (const p of this.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      if (p.kind === 'rocket') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-5.5, -2.2, 11, 4.4);
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(-6.5, 0, 2.8, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'cryo') {
        ctx.fillStyle = '#67e8f9';
        ctx.beginPath();
        ctx.moveTo(6.5, 0); ctx.lineTo(0, -3.5); ctx.lineTo(-5.5, 0); ctx.lineTo(0, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(1, 0, 1.8, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-4, -1.6, 8, 3.2);
      }
      ctx.restore();
    }

    // Parabolic Grenades
    for (const g of this.grenades) {
      const gx = g.x0 + (g.tx - g.x0) * g.t;
      const gyGround = g.y0 + (g.ty - g.y0) * g.t;
      const lift = Math.sin(g.t * Math.PI) * g.arcH;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(gx, gyGround, 5, 2.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.shadowColor = '#a3e635';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#bef264';
      ctx.beginPath();
      ctx.arc(gx, gyGround - lift, g.isCluster ? 3.4 : 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pending Orbital Neon Nuke Lock-On Beam + converging plasma lightning arcs!
    for (const pn of this.pendingNukes) {
      const u = 1 - pn.timer / pn.maxTimer;
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 26;
      ctx.lineWidth = 4 + u * 28;
      ctx.beginPath();
      ctx.moveTo(pn.x, -40);
      ctx.lineTo(pn.x, pn.y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 + u * 10;
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(pn.x, pn.y, 130 * (1 - u) + 12, 0, Math.PI * 2);
      ctx.stroke();
      // Converging lightning crackle
      for (let k = 0; k < 4; k++) {
        const ang = this.time * 14 + k * 1.57;
        const rad = (1 - u) * 115 + 16;
        ctx.strokeStyle = k % 2 === 0 ? '#fde047' : '#22d3ee';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(pn.x + Math.cos(ang) * rad, pn.y + Math.sin(ang) * rad);
        ctx.lineTo(pn.x + Math.cos(ang + 0.3) * rad * 0.5, pn.y + Math.sin(ang + 0.3) * rad * 0.5);
        ctx.lineTo(pn.x, pn.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Tumbling Glowing Hull Shrapnel Shards (originating from exploding critters!)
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

    // Localized Additive Critter Fireballs, Starburst Spikes, Muzzle Flashes & Shockwaves!
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const fl of this.muzzleFlashes) {
      const a = Math.max(0, fl.life / fl.maxLife);
      const g = ctx.createRadialGradient(fl.x, fl.y, 1, fl.x, fl.y, fl.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, fl.color);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = a;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const fb of this.fireballs) {
      const a = Math.max(0, fb.life);
      const g = ctx.createRadialGradient(fb.x, fb.y, 0.5, fb.x, fb.y, fb.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, '#fef08a');
      g.addColorStop(0.62, fb.color);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const sp of this.spikes) {
      const a = Math.max(0, sp.life);
      const len = sp.len * (1.25 - a * 0.45);
      ctx.strokeStyle = sp.life > 0.6 ? '#ffffff' : sp.color;
      ctx.globalAlpha = a;
      ctx.lineWidth = 2.2 * a;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x + Math.cos(sp.angle) * len, sp.y + Math.sin(sp.angle) * len);
      ctx.stroke();
    }

    for (const sw of this.shockwaves) {
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.life * 0.85);
      ctx.lineWidth = sw.width * sw.life;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }

    // Velocity-stretched incandescent sparks!
    ctx.lineCap = 'round';
    for (const sp of this.sparks) {
      const a = Math.max(0, sp.life / sp.maxLife);
      const tail = 0.042 + 0.025 * a;
      const tx = sp.x - sp.vx * tail;
      const ty = sp.y - sp.vy * tail;
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = sp.width * (0.55 + 0.65 * a);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, sp.width * 0.45 * a);
      ctx.beginPath();
      ctx.moveTo(sp.x - sp.vx * tail * 0.35, sp.y - sp.vy * tail * 0.35);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
    }

    // Rising glowing blast embers
    for (const em of this.embers) {
      const a = Math.max(0, em.life);
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = a > 0.6 ? '#fef08a' : em.color;
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.size * Math.min(1, a + 0.2), 0, Math.PI * 2);
      ctx.fill();
    }

    // Jagged plasma / shield-break lightning arcs
    for (const arc of this.arcs) {
      const a = Math.max(0, arc.life / arc.maxLife);
      ctx.globalAlpha = a;
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 3.2 * a;
      ctx.beginPath();
      arc.pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2 * a;
      ctx.stroke();
    }
    ctx.restore();

    // Edge-only Overdrive Killstreak Energy Border (zero screen flash!)
    if (this.streakCount >= 4 && this.streakTimer > 0) {
      const intensity = Math.min(0.45, (this.streakCount - 3) * 0.032) * (0.75 + 0.25 * Math.sin(this.time * 12));
      const borderCol = this.streakCount >= 18 ? '#e879f9' : (this.streakCount >= 10 ? '#f43f5e' : '#facc15');
      ctx.save();
      ctx.strokeStyle = borderCol;
      ctx.globalAlpha = intensity;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, WORLD_W - 8, WORLD_H - 8);
      ctx.restore();
    }

    // Floating popups
    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    // ☢ Neon Nuke Targeting Reticle
    if (this.nukeTargeting && this.state === 'playing') {
      const nx = this.mouseWorld.x;
      const ny = this.mouseWorld.y;
      ctx.save();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(nx, ny, 290, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(nx, ny, 24 + Math.sin(this.time * 12) * 4, 0, Math.PI * 2);
      ctx.moveTo(nx - 42, ny); ctx.lineTo(nx + 42, ny);
      ctx.moveTo(nx, ny - 42); ctx.lineTo(nx, ny + 42);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _loop(now) {
    const rawDt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    if (this.shake > 0) this.shake = Math.max(0, this.shake - rawDt * 34);

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
    } else if (this.state === 'playing') {
      for (let i = 0; i < this.speedMult; i++) this._step(rawDt);
    } else {
      this.time += rawDt;
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootOverdrive = () => {
  if (!window.__neonBastionOverdrive) {
    window.__neonBastionOverdrive = new NeonBastionOverdrive();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootOverdrive, { once: true });
} else {
  bootOverdrive();
}
