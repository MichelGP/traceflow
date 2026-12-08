// Neon Bastion (Phone-Optimized Overdrive Edition) — 60 FPS Zero-shadowBlur Engine.
// Procedural portrait maps (fresh every match), full 6-weapon Overdrive arsenal,
// 7 enemy classes, Killstreak Announcer, and localized ground-zero ☢ NEON NUKE!

import { BastionAudio } from './audio.js';
import {
  COLS, ROWS, CELL, WORLD_W, WORLD_H, generatePortraitMap,
  TOWER_DEFS, ENEMY_DEFS, STREAK_TIERS, buildWaveQueue, waveClearBonus,
} from './waves.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('neon-bastion');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-bastion';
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

class NeonBastionGame {
  constructor() {
    this.canvas = document.getElementById('td-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new BastionAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.mapCache = document.createElement('canvas');

    this.pathSet = new Set();
    this.lanes = [];
    this.corePos = { x: WORLD_W / 2, y: WORLD_H - CELL / 2 };
    this.mapName = '';
    this._generateMap();

    this.state = 'title'; // 'title' | 'playing' | 'victory' | 'gameover'
    this.endless = false;
    this.speedMult = 1;
    this.autoWave = false;
    this.autoWaveTimer = 0;
    this.autoStreak = 0;
    this.waveActive = false;

    this.gold = 155;
    this.lives = 18;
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

    this.towers = [];
    this.drones = [];
    this.enemies = [];
    this.projectiles = [];
    this.grenades = [];
    this.beams = [];
    this.burnZones = [];
    this.craters = [];
    this.fireballs = [];
    this.shards = [];
    this.ripples = [];
    this.particles = [];
    this.sparks = [];
    this.spikes = [];
    this.embers = [];
    this.arcs = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.time = 0;
    this.shake = 0;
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
    this._syncNukeUI();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudWave: document.getElementById('hud-wave'),
      hudGold: document.getElementById('hud-gold'),
      hudLives: document.getElementById('hud-lives'),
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
      towerBar: document.getElementById('tower-bar'),
      selName: document.getElementById('sel-name'),
      selStats: document.getElementById('sel-stats'),
      btnUpgrade: document.getElementById('btn-upgrade'),
      btnSell: document.getElementById('btn-sell'),
      btnDeselect: document.getElementById('btn-deselect'),
      prioBtns: Array.from(document.querySelectorAll('.prio-btn[data-prio]')),
      toast: document.getElementById('td-toast'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statWave: document.getElementById('stat-wave'),
      statKills: document.getElementById('stat-kills'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      btnEndless: document.getElementById('btn-endless'),
      buildCards: Array.from(document.querySelectorAll('.build-card')),
    };
  }

  _generateMap() {
    const gen = generatePortraitMap();
    this.mapName = gen.name;
    this.pathSet = new Set();
    this.lanes = gen.lanes.map((cells) => {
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
        g.fillStyle = isPath ? 'rgba(30, 41, 59, 0.56)' : 'rgba(9, 15, 29, 0.72)';
        g.strokeStyle = isPath ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.09)';
        g.lineWidth = 1;
        g.beginPath();
        g.roundRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4, 7);
        g.fill();
        g.stroke();
      }
    }

    const laneCols = ['rgba(56, 189, 248, 0.28)', 'rgba(244, 114, 182, 0.26)'];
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
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 6;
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

    this.dom.btnMap.addEventListener('click', () => {
      this.audio.unlock();
      if (this.wave > 0 || this.waveActive) {
        this._showToast('Map locked after Wave 1 begins');
        return;
      }
      for (const t of this.towers) this.gold += t.spent;
      this.towers = [];
      this.drones = [];
      this.selectedTower = null;
      this._generateMap();
      this._syncTowerBar();
      this._updateHud();
      this._showToast(`New Map: ${this.mapName}!`);
    });

    this.dom.btnNuke.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      if (this.nukeCharge < 100) {
        this._showToast(`Nuke ${Math.floor(this.nukeCharge)}% — chain Killstreaks!`);
        return;
      }
      this.nukeTargeting = !this.nukeTargeting;
      this._syncNukeUI();
    });

    this.dom.btnAuto.addEventListener('click', () => {
      this.audio.unlock();
      this.autoWave = !this.autoWave;
      if (!this.autoWave) {
        this.autoStreak = 0;
        this.autoWaveTimer = 0;
        this._showToast('Auto-Wave OFF');
      } else {
        this._showToast('Auto-Wave ON (+8⚡ momentum!)');
        if (this.state === 'playing' && !this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0) {
          this.autoWaveTimer = this.wave === 0 ? 2.5 : 3.5;
        }
      }
      this._updateHud();
    });

    this.dom.btnSpeed.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : (this.speedMult === 2 ? 3 : 1);
      this.dom.btnSpeed.textContent = `${this.speedMult}×`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult > 1);
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    for (const card of this.dom.buildCards) {
      card.addEventListener('click', () => {
        this.audio.unlock();
        this.buildType = card.dataset.tower;
        this.nukeTargeting = false;
        this.selectedTower = null;
        this._syncNukeUI();
        this._syncTowerBar();
        this._syncBuildDock();
      });
    }

    for (const pb of this.dom.prioBtns) {
      pb.addEventListener('click', () => {
        if (!this.selectedTower) return;
        this.selectedTower.prio = pb.dataset.prio;
        this._syncTowerBar();
      });
    }

    this.dom.btnUpgrade.addEventListener('click', () => this._upgradeSelected());
    this.dom.btnSell.addEventListener('click', () => this._sellSelected());
    this.dom.btnDeselect.addEventListener('click', () => {
      this.selectedTower = null;
      this._syncTowerBar();
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const w = this._clientToWorld(e.clientX, e.clientY);
      const col = Math.floor(w.x / CELL);
      const row = Math.floor(w.y / CELL);
      this.hoverCell = col >= 0 && col < COLS && row >= 0 && row < ROWS ? { col, row } : null;
    });
    this.canvas.addEventListener('pointerleave', () => { this.hoverCell = null; });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      const w = this._clientToWorld(e.clientX, e.clientY);

      if (this.nukeTargeting) {
        this._launchNeonNuke(w.x, w.y);
        return;
      }

      const col = Math.floor(w.x / CELL);
      const row = Math.floor(w.y / CELL);
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) {
        this.selectedTower = null;
        this._syncTowerBar();
        return;
      }

      const existing = this.towers.find((t) => t.col === col && t.row === row);
      if (existing) {
        this.selectedTower = existing;
        this._syncTowerBar();
        return;
      }

      if (this.pathSet.has(`${col},${row}`)) {
        this.selectedTower = null;
        this._syncTowerBar();
        this._showToast('Deploy towers beside the glowing lane');
        return;
      }

      this._buildTower(col, row);
    });
  }

  _startNewRun() {
    this.runStartMs = performance.now();
    trackEvent('neon-bastion', 'start');
    this.state = 'playing';
    this.endless = false;
    this.autoWave = false;
    this.autoWaveTimer = 0;
    this.autoStreak = 0;
    this.waveActive = false;
    this.gold = 155;
    this.lives = 18;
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
    this.fireballs = [];
    this.shards = [];
    this.ripples = [];
    this.particles = [];
    this.sparks = [];
    this.spikes = [];
    this.embers = [];
    this.arcs = [];
    this.delayedBlasts = [];
    this.popups = [];
    this.spawnQueue = [];
    this.shake = 0;

    // Fresh procedural portrait map on every run!
    this._generateMap();

    this.dom.overlay.classList.add('hidden');
    this._syncTowerBar();
    this._syncNukeUI();
    this._updateHud();
    this._showToast(`Sector: ${this.mapName} · Tap ↻ to reroll or ▶ Wave!`);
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
      let stepsAvail = 0;

      for (let step = 1; step <= maxSteps; step++) {
        const nc = col + d.dx * step;
        const nr = row + d.dy * step;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) break;
        stepsAvail = step;
        if (this.pathSet.has(`${nc},${nr}`)) {
          totalPath++;
          if (firstPathStep === 99) firstPathStep = step;
          curRun++;
          if (curRun > longestRun) longestRun = curRun;
          if (!immediateBroken) immediateRun++;
        } else {
          immediateBroken = true;
          curRun = 0;
        }
      }

      let score = 0;
      if (immediateRun >= 2) score += 32 + immediateRun * 18;
      else if (immediateRun === 1) score += 14;
      score += longestRun * 12 + totalPath * 7;
      if (firstPathStep < 99) score -= (firstPathStep - 1) * 2.4;
      score += ((cx - col) * d.dx + (cy - row) * d.dy) * 0.08 + stepsAvail * 0.15;

      const reachPx = Math.min(rangePx, Math.max(CELL * 1.2, stepsAvail * CELL + CELL * 0.35));
      if (!best || score > best.score) {
        best = { ...d, score, immediateRun, longestRun, totalPath, reachPx };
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
      lockedAngle: plasmaLock ? plasmaLock.angle : null,
      lockDirLabel: plasmaLock ? plasmaLock.label : '',
      lockArrow: plasmaLock ? plasmaLock.arrow : '',
      lockRoadTiles: plasmaLock ? plasmaLock.totalPath : 0,
      lockReach: plasmaLock ? plasmaLock.reachPx : def.range,
      kills: 0,
      cooldown: 0,
      angle: plasmaLock ? plasmaLock.angle : 0,
      recoil: 0,
    };
    this.towers.push(tower);
    if (tower.type === 'drone') this._syncTowerDrones(tower);
    this.selectedTower = plasmaLock ? tower : null;
    this.audio.playPlace(false);
    this._emitRipple(tower.x, tower.y, tower.color, 46);
    this._emitSparks(tower.x, tower.y, tower.color, 10, 150, plasmaLock ? plasmaLock.angle : null, plasmaLock ? 0.9 : Math.PI * 2, 0.34);
    if (plasmaLock) {
      this._showToast(`Plasma LOCKED ${plasmaLock.arrow} ${plasmaLock.label} (${plasmaLock.totalPath} tiles)`);
    }
    this._syncTowerBar();
    this._updateHud();
  }

  _syncTowerDrones(tower) {
    const existing = this.drones.filter((d) => d.homeId === tower.id);
    while (existing.length < tower.droneCap) {
      const idx = existing.length;
      const d = {
        homeId: tower.id,
        tower,
        x: tower.x,
        y: tower.y,
        angle: idx * Math.PI,
        orbitAng: idx * (Math.PI * 2 / Math.max(1, tower.droneCap)),
        cooldown: 0.1 * idx,
        rocketCd: 1.8,
      };
      this.drones.push(d);
      existing.push(d);
    }
  }

  _upgradeCost(t) {
    const def = TOWER_DEFS[t.type];
    return Math.round(def.upgradeBase * Math.pow(1.68, t.level - 1));
  }

  _upgradeSelected() {
    const t = this.selectedTower;
    if (!t || t.level >= 4) return;
    const cost = this._upgradeCost(t);
    if (this.gold < cost) {
      this._showToast(`Need ${cost}⚡ to upgrade`);
      return;
    }
    this.gold -= cost;
    t.spent += cost;
    t.level++;
    t.damage = Math.round(t.damage * 1.45);
    t.range = Math.round(t.range * 1.09);
    t.fireRate = Math.max(0.16, t.fireRate * 0.90);
    if (t.type === 'pulse' && t.level >= 3) t.splash = 38;
    if (t.type === 'plasma') {
      t.pierce++;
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
    if (t.type === 'drone') {
      t.droneCap = Math.min(4, t.droneCap + 1);
      this._syncTowerDrones(t);
    }
    if (t.type === 'cryo') {
      t.slow = Math.min(0.68, t.slow + 0.07);
      t.vuln = Math.min(1.40, t.vuln + 0.06);
      t.slowDur += 0.4;
      t.splash += 10;
    }
    this.audio.playPlace(true);
    this._emitRipple(t.x, t.y, '#facc15', 56);
    this._syncTowerBar();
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
    this._syncTowerBar();
    this._updateHud();
  }

  _sendNextWave(fromAuto = false) {
    if (this.spawnQueue.length > 0 && this.enemies.length > 0) {
      if (fromAuto) return;
      if (this.spawnQueue.length > 5) {
        this._showToast('Wave still spawning…');
        return;
      }
      this.gold += 16;
      this.score += 120;
      this._showToast('+16⚡ Early Wave Bonus!');
    } else if (!fromAuto && this.autoWaveTimer > 0.6) {
      const early = Math.max(6, Math.round(this.autoWaveTimer * 3) + 4);
      this.gold += early;
      this.score += 80;
      this._showToast(`+${early}⚡ Early Call Bonus!`);
    }

    if (fromAuto && this.wave > 0) {
      this.autoStreak++;
      this.gold += 8;
      this._showToast(`AUTO Wave ${this.wave + 1} (+8⚡)`);
    }

    this.autoWaveTimer = 0;
    this.waveActive = true;
    this.wave++;
    const q = buildWaveQueue(this.wave, this.lanes.length);
    this.spawnQueue.push(...q);
    this.spawnTimer = 0.05;
    this._updateHud();
  }

  _launchNeonNuke(tx, ty) {
    if (this.nukeCharge < 100) return;
    this.nukeCharge = 0;
    this.nukeTargeting = false;
    this._syncNukeUI();
    this.audio.playNeonNuke();
    this.pendingNukes.push({ x: tx, y: ty, timer: 0.28, maxTimer: 0.28 });
    this._showToast('☢ NEON NUKE INBOUND!');
  }

  _detonateNeonNuke(nx, ny) {
    // Ground-zero localized nuclear blast (ZERO screen flashes!)
    const blastR = 175;
    this.shake = 14;
    this.craters.push({ x: nx, y: ny, r: 58, nuclear: true });
    if (this.craters.length > 18) this.craters.shift();

    this.burnZones.push({ x: nx, y: ny, r: 105, dps: 58 + this.wave * 10, life: 4.5, color: '#22d3ee', nuclear: true });
    this.fireballs.push({ x: nx, y: ny, r: 18, maxR: 155, life: 1, decay: 1.45, color: '#22d3ee' });
    this.fireballs.push({ x: nx, y: ny, r: 12, maxR: 105, life: 1, decay: 1.85, color: '#facc15' });
    this.fireballs.push({ x: nx, y: ny, r: 8, maxR: 72, life: 1, decay: 2.2, color: '#f43f5e' });
    this._emitRipple(nx, ny, '#ffffff', blastR * 0.55);
    this._emitRipple(nx, ny, '#22d3ee', blastR);
    this._emitRipple(nx, ny, '#facc15', blastR * 0.8);
    this._emitSpikes(nx, ny, '#ffffff', 16, 120);
    this._emitSparks(nx, ny, '#ffffff', 36, 380, null, Math.PI * 2, 0.72);
    this._emitSparks(nx, ny, '#22d3ee', 34, 320, null, Math.PI * 2, 0.68);
    this._emitSparks(nx, ny, '#f43f5e', 22, 260, null, Math.PI * 2, 0.6);
    this._emitEmbers(nx, ny, '#22d3ee', 18);
    this._emitEmbers(nx, ny, '#facc15', 14);
    for (let k = 0; k < 7; k++) {
      const a = (Math.PI * 2 * k) / 7 + Math.random() * 0.4;
      const dist = 85 + Math.random() * 85;
      this._emitArc(nx, ny, nx + Math.cos(a) * dist, ny + Math.sin(a) * dist, k % 2 === 0 ? '#22d3ee' : '#fde047', 0.3);
    }
    this._emitBurst(nx, ny, '#22d3ee', 30, 280);
    this._emitBurst(nx, ny, '#facc15', 22, 220);
    this.shake = 18;

    const baseDmg = 720 + this.wave * 180;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dist = Math.hypot(e.x - nx, e.y - ny);
      if (dist <= blastR + e.radius) {
        const falloff = 1 - Math.min(0.65, (dist / blastR) * 0.55);
        this._damageEnemy(e, baseDmg * falloff, true, null);
      }
    }
    this._addPopup(nx, ny - 26, '☢ NEON NUKE!', '#22d3ee');
  }

  _spawnEnemy(kind, scale, laneIdx = 0) {
    const def = ENEMY_DEFS[kind] || ENEMY_DEFS.swarmer;
    const lane = this.lanes[laneIdx % this.lanes.length];
    const start = lane[0];
    this.enemies.push({
      id: `e_${Math.random().toString(36).slice(2, 8)}`,
      kind,
      laneIdx: laneIdx % this.lanes.length,
      wpIdx: 1,
      x: start.x,
      y: start.y,
      distTraveled: 0,
      hp: Math.round(def.hp * scale),
      maxHp: Math.round(def.hp * scale),
      shield: Math.round(def.shield * scale),
      maxShield: Math.round(def.shield * scale),
      speed: def.speed,
      reward: def.reward,
      radius: def.radius,
      armor: def.armor,
      regen: def.regen,
      coreDmg: def.coreDmg,
      split: def.split || 0,
      dash: !!def.dash,
      dashTimer: 1.2 + Math.random() * 1.4,
      color: def.color,
      slowTimer: 0,
      slowFactor: 1,
      vulnTimer: 0,
      vulnMult: 1,
      hitFlash: 0,
      dead: false,
    });
  }

  _damageEnemy(e, rawDmg, ignoreArmor = false, sourceTower = null) {
    if (e.dead) return;
    let dmg = rawDmg * (e.vulnTimer > 0 ? e.vulnMult : 1);
    if (e.shield > 0) {
      const hadShield = e.shield;
      const absorbed = Math.min(e.shield, dmg);
      e.shield -= absorbed;
      dmg -= absorbed;
      if (hadShield > 0 && e.shield <= 0) {
        this.audio.playShieldBreak();
        this._emitRipple(e.x, e.y, '#22d3ee', e.radius * 3.1);
        this._emitSparks(e.x, e.y, '#67e8f9', 14, 220, null, Math.PI * 2, 0.36);
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          this._emitArc(e.x, e.y, e.x + Math.cos(a) * 28, e.y + Math.sin(a) * 28, '#22d3ee', 0.18);
        }
      }
    }
    if (dmg > 0) {
      const mult = ignoreArmor ? 1 : (1 - e.armor);
      e.hp -= Math.max(1, dmg * mult);
      if (Math.random() < (e.armor > 0.2 ? 0.55 : 0.25)) {
        this._emitSparks(e.x, e.y, e.armor > 0.2 ? '#fde047' : e.color, 3, 155, null, Math.PI * 2, 0.2);
      }
    }
    e.hitFlash = 0.28;

    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      if (sourceTower) sourceTower.kills++;
      this.kills++;
      this.gold += e.reward;
      const pts = e.reward * 14 + this.wave * 8;
      this.score += pts;

      // Dramatic localized critter-origin explosion + sparks (zero screen flashes!)
      const isBoss = e.kind === 'boss';
      const isHeavy = isBoss || e.kind === 'juggernaut' || e.kind === 'splitter' || e.kind === 'shielder';
      const streakBoost = 1 + Math.min(0.35, Math.max(0, this.streakCount - 3) * 0.03);
      this.audio.playExplosion(isBoss ? 'huge' : (isHeavy ? 'med' : 'small'));
      this.fireballs.push({
        x: e.x,
        y: e.y,
        r: 5,
        maxR: e.radius * (isBoss ? 4.4 : (isHeavy ? 3.2 : 2.5)) * streakBoost,
        life: 1,
        decay: isBoss ? 1.85 : (isHeavy ? 2.4 : 3.2),
        color: e.color,
      });
      if (isHeavy) {
        this.fireballs.push({
          x: e.x + (Math.random() - 0.5) * 14,
          y: e.y + (Math.random() - 0.5) * 14,
          r: 4,
          maxR: e.radius * 2.4 * streakBoost,
          life: 1,
          decay: 2.8,
          color: '#fb923c',
        });
      }
      this._emitRipple(e.x, e.y, e.color, e.radius * (isBoss ? 4.8 : 3.1) * streakBoost);
      if (isHeavy) this._emitRipple(e.x, e.y, '#fde047', e.radius * 2.2 * streakBoost);
      this._emitSpikes(e.x, e.y, '#fef08a', isBoss ? 14 : (isHeavy ? 9 : 6), e.radius * (isBoss ? 3.8 : 2.4) * streakBoost);
      this._emitSparks(e.x, e.y, '#fde047', isBoss ? 34 : (isHeavy ? 18 : 10), isBoss ? 330 : (isHeavy ? 250 : 195), null, Math.PI * 2, isBoss ? 0.62 : 0.4);
      this._emitSparks(e.x, e.y, e.color, isBoss ? 20 : (isHeavy ? 10 : 6), isBoss ? 260 : 185, null, Math.PI * 2, 0.38);
      this._emitEmbers(e.x, e.y, '#fb923c', isBoss ? 16 : (isHeavy ? 8 : 3));
      this._emitBurst(e.x, e.y, e.color, isBoss ? 24 : (isHeavy ? 16 : 9), isBoss ? 220 : (isHeavy ? 175 : 130));
      this.shake = Math.max(this.shake, isBoss ? 13 : (isHeavy ? 3.5 : 1.0));
      if (isBoss) {
        for (let b = 1; b <= 5; b++) {
          const ang = (Math.PI * 2 * b) / 5 + Math.random() * 0.4;
          const dist = 16 + Math.random() * 28;
          this.delayedBlasts.push({
            x: e.x + Math.cos(ang) * dist,
            y: e.y + Math.sin(ang) * dist,
            r: 44,
            dmg: 0,
            color: b % 2 === 0 ? '#facc15' : '#fb923c',
            tower: null,
            timer: b * 0.085,
          });
        }
        for (let a = 0; a < 4; a++) {
          const ang = (Math.PI * 2 * a) / 4 + Math.random() * 0.5;
          this._emitArc(e.x, e.y, e.x + Math.cos(ang) * 58, e.y + Math.sin(ang) * 58, '#fde047', 0.25);
        }
      }
      for (let k = 0; k < (isBoss ? 14 : (isHeavy ? 8 : 5)); k++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 70 + Math.random() * (isBoss ? 190 : 130);
        this.shards.push({
          x: e.x,
          y: e.y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          rot: Math.random() * 6.28,
          vrot: (Math.random() - 0.5) * 16,
          size: (isBoss ? 5.5 : 3.8) + Math.random() * 3.8,
          life: 1,
          color: e.color,
        });
      }
      if (this.shards.length > 110) this.shards.splice(0, this.shards.length - 110);

      // Hydra Pod splits into mini swarmers right at its death spot!
      if (e.split > 0) {
        const lane = this.lanes[e.laneIdx];
        for (let s = 0; s < e.split; s++) {
          const def = ENEMY_DEFS.swarmer;
          const hp = Math.max(24, Math.round(e.maxHp * 0.22));
          this.enemies.push({
            id: `es_${Math.random().toString(36).slice(2, 7)}`,
            kind: 'swarmer',
            laneIdx: e.laneIdx,
            wpIdx: e.wpIdx,
            x: e.x + (Math.random() - 0.5) * 16,
            y: e.y + (Math.random() - 0.5) * 16,
            distTraveled: e.distTraveled,
            hp,
            maxHp: hp,
            shield: 0,
            maxShield: 0,
            speed: def.speed * 1.08,
            reward: 2,
            radius: 7,
            armor: 0,
            regen: 0,
            coreDmg: 1,
            split: 0,
            dash: false,
            dashTimer: 0,
            color: '#a3e635',
            slowTimer: 0,
            slowFactor: 1,
            vulnTimer: 0,
            vulnMult: 1,
            hitFlash: 0,
            dead: false,
          });
        }
        if (lane) this._addPopup(e.x, e.y - 12, 'SPLIT!', '#a3e635');
      }

      // Killstreak & Neon Nuke charge
      this._registerKill(isHeavy ? 4.5 : 2.1);
      if (this.selectedTower && this.selectedTower === sourceTower) this._syncTowerBar();
      this._updateHud();
    }
  }

  _registerKill(baseCharge) {
    this.streakCount++;
    this.streakTimer = STREAK_WINDOW;
    if (this.streakCount > this.bestStreak) this.bestStreak = this.streakCount;

    const prevNuke = this.nukeCharge;
    let chargeGain = baseCharge;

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
      chargeGain += tier.nukeGain;
      this.score += tier.bonusPts;
      this.audio.playStreak(tierIdx);
      this.dom.streakKicker.textContent = `${this.streakCount}× CHAIN`;
      this.dom.streakTitle.textContent = tier.label;
      this.dom.streakTitle.style.color = tier.color;
      this.dom.streakBanner.style.borderColor = tier.color;
      this.dom.streakBanner.classList.remove('hidden');
      clearTimeout(this.bannerTimer);
      this.bannerTimer = setTimeout(() => this.dom.streakBanner.classList.add('hidden'), 1500);
    }

    this.nukeCharge = Math.min(100, this.nukeCharge + chargeGain);
    if (prevNuke < 100 && this.nukeCharge >= 100) {
      this.audio.playNukeReady();
      this._showToast('☢ NEON NUKE READY — TAP ☢!');
    }
    this._syncNukeUI();
  }

  _pickTarget(t, range = t.range) {
    let best = null;
    let bestVal = -Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - t.x, e.y - t.y);
      if (d > range) continue;
      let val = e.distTraveled;
      if (t.prio === 'strong') val = e.hp + e.shield;
      else if (t.prio === 'close') val = -d;
      if (val > bestVal) {
        bestVal = val;
        best = e;
      }
    }
    return best;
  }

  _step(dt) {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 32);

    if (this.streakTimer > 0) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) {
        this.streakCount = 0;
        this.lastStreakTierIdx = -1;
      }
    }

    // Pending orbital nukes
    for (let i = this.pendingNukes.length - 1; i >= 0; i--) {
      const pn = this.pendingNukes[i];
      pn.timer -= dt;
      if (pn.timer <= 0) {
        this.pendingNukes.splice(i, 1);
        this._detonateNeonNuke(pn.x, pn.y);
      }
    }

    // Delayed cluster sub-bombs
    for (let i = this.delayedBlasts.length - 1; i >= 0; i--) {
      const db = this.delayedBlasts[i];
      db.timer -= dt;
      if (db.timer <= 0) {
        this.delayedBlasts.splice(i, 1);
        this._explodeAt(db.x, db.y, db.r, db.dmg, db.color, db.tower, false);
      }
    }

    // Spawner
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const next = this.spawnQueue.shift();
        this._spawnEnemy(next.kind, next.scale, next.lane);
        this.spawnTimer = next.delay;
      }
    }

    // Move enemies along their procedural lane
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) { this.enemies.splice(i, 1); continue; }
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 2.5);
      if (e.slowTimer > 0) {
        e.slowTimer -= dt;
        if (e.slowTimer <= 0) e.slowFactor = 1;
      }
      if (e.vulnTimer > 0) {
        e.vulnTimer -= dt;
        if (e.vulnTimer <= 0) e.vulnMult = 1;
      }
      if (e.regen > 0 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.regen * dt);
      }
      if ((e.kind === 'boss' || e.kind === 'juggernaut') && e.hp < e.maxHp * 0.45 && Math.random() < (e.kind === 'boss' ? 0.35 : 0.18)) {
        this._emitSparks(e.x + (Math.random() - 0.5) * e.radius, e.y + (Math.random() - 0.5) * e.radius, '#fde047', 2, 130, null, Math.PI * 2, 0.25);
      }

      let spd = e.speed * e.slowFactor;
      if (e.dash) {
        e.dashTimer -= dt;
        if (e.dashTimer <= 0) {
          spd *= 1.9;
          if (e.dashTimer < -0.25) e.dashTimer = 1.9 + Math.random() * 0.4;
        }
      }

      const wps = this.lanes[e.laneIdx];
      const wp = wps[e.wpIdx];
      if (!wp) {
        this.enemies.splice(i, 1);
        continue;
      }
      const dx = wp.x - e.x;
      const dy = wp.y - e.y;
      const dist = Math.hypot(dx, dy);
      const step = spd * dt;
      if (dist <= step) {
        e.x = wp.x;
        e.y = wp.y;
        e.distTraveled += dist;
        e.wpIdx++;
        if (e.wpIdx >= wps.length) {
          this.enemies.splice(i, 1);
          this.lives = Math.max(0, this.lives - e.coreDmg);
          this.audio.playCoreHit();
          this.shake = 7;
          this._emitRipple(this.corePos.x, this.corePos.y, '#fb7185', 58);
          this._updateHud();
          if (this.lives <= 0) {
            this._endRun(false);
            return;
          }
        }
      } else {
        e.x += (dx / dist) * step;
        e.y += (dy / dist) * step;
        e.distTraveled += step;
      }
    }

    // Burn / Fallout Zones
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const z = this.burnZones[i];
      z.life -= dt;
      if (z.life <= 0) { this.burnZones.splice(i, 1); continue; }
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(e.x - z.x, e.y - z.y) <= z.r + e.radius) {
          this._damageEnemy(e, z.dps * dt, z.nuclear, null);
        }
      }
    }

    // Towers firing logic (6 simulation-balanced Overdrive weapons!)
    for (const t of this.towers) {
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 6.5);
      if (t.cooldown > 0) t.cooldown -= dt;

      if (t.type === 'drone') continue; // Drones operate independently below

      if (t.type === 'plasma') {
        // Stretch-Locked Piercing Plasma Railgun: fixed along placement road corridor!
        t.angle = t.lockedAngle != null ? t.lockedAngle : t.angle;
        if (t.cooldown > 0) continue;

        const reach = t.lockReach || t.range;
        const ex = t.x + Math.cos(t.angle) * reach;
        const ey = t.y + Math.sin(t.angle) * reach;
        const hits = [];
        for (const e of this.enemies) {
          if (e.dead) continue;
          const { dist, frac } = pointToSegmentDist(e.x, e.y, t.x, t.y, ex, ey);
          if (frac >= 0.02 && dist <= e.radius + t.beamWidth) hits.push({ frac, e });
        }
        if (hits.length === 0) continue;

        hits.sort((a, b) => a.frac - b.frac);
        t.cooldown = t.fireRate;
        t.recoil = 1.9;
        this.audio.playShot('plasma');
        const mx = t.x + Math.cos(t.angle) * 16;
        const my = t.y + Math.sin(t.angle) * 16;
        this._emitSparks(mx, my, '#fde047', 12, 260, t.angle, 0.72, 0.34);
        this.shake = Math.max(this.shake, 3.0);

        const pierced = hits.slice(0, Math.max(2, t.pierce));
        const overcharge = pierced.length >= 3 ? 1.15 : 1.0;
        let endX = ex;
        let endY = ey;
        if (pierced.length > 0 && pierced.length >= t.pierce) {
          const last = pierced[pierced.length - 1].e;
          endX = last.x + Math.cos(t.angle) * 18;
          endY = last.y + Math.sin(t.angle) * 18;
        }
        pierced.forEach(({ e }, idx) => {
          const shieldBonus = e.shield > 0 ? 1.3 : 1;
          const dmg = t.damage * overcharge * shieldBonus * Math.pow(t.pierceDecay, idx);
          this._damageEnemy(e, dmg, true, t);
          this._emitBurst(e.x, e.y, idx === 0 ? '#fde047' : '#fb7185', 6, 130);
          this._emitSparks(e.x, e.y, '#fde047', 9, 250, t.angle, 0.85, 0.36);
          this._emitRipple(e.x, e.y, '#fb7185', 22);
        });
        if (overcharge > 1) {
          this._addPopup(t.x, t.y - 18, `${pierced.length}× RAIL!`, '#fde047');
        }
        this._emitArc(mx, my, endX, endY, '#fde047', 0.2);
        this._emitBurst(mx, my, '#f43f5e', 7, 110);
        this.beams.push({
          x1: mx,
          y1: my,
          x2: endX,
          y2: endY,
          color: t.color,
          width: 7.5 + t.level * 1.2,
          life: 0.34,
          maxLife: 0.34,
          plasmaRail: true,
        });
        continue;
      }

      if (t.cooldown > 0) continue;

      const target = this._pickTarget(t);
      if (!target) continue;
      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      t.cooldown = t.fireRate;
      t.recoil = 1;

      if (t.type === 'cryo') {
        // Dedicated Cryo Spire: long-range frost bolt that detonates into an icy slow & brittle nova!
        this.audio.playShot('cryo');
        this.projectiles.push({
          kind: 'cryo',
          x: t.x + Math.cos(t.angle) * 14,
          y: t.y + Math.sin(t.angle) * 14,
          vx: Math.cos(t.angle) * 540,
          vy: Math.sin(t.angle) * 540,
          target,
          dmg: t.damage,
          splash: t.splash,
          slow: t.slow,
          slowDur: t.slowDur,
          vuln: t.vuln,
          shieldMult: t.shieldMult,
          color: t.color,
          tower: t,
          life: 1.1,
        });
      } else if (t.type === 'pulse') {
        this.audio.playShot('pulse');
        this.projectiles.push({
          kind: 'pulse',
          x: t.x + Math.cos(t.angle) * 14,
          y: t.y + Math.sin(t.angle) * 14,
          vx: Math.cos(t.angle) * 520,
          vy: Math.sin(t.angle) * 520,
          target,
          dmg: t.damage,
          splash: t.splash,
          color: t.color,
          tower: t,
          life: 1.2,
        });
      } else if (t.type === 'rocket') {
        this.audio.playShot('rocket');
        for (let s = 0; s < t.salvo; s++) {
          const spread = (s - (t.salvo - 1) / 2) * 0.42;
          const a = t.angle + spread;
          this.projectiles.push({
            kind: 'rocket',
            x: t.x + Math.cos(a) * 12,
            y: t.y + Math.sin(a) * 12,
            vx: Math.cos(a) * 260,
            vy: Math.sin(a) * 260,
            target,
            dmg: t.damage,
            splash: t.splash,
            color: t.color,
            tower: t,
            life: 2.2,
          });
        }
      } else if (t.type === 'grenade') {
        this.audio.playShot('grenade');
        this.grenades.push({
          sx: t.x,
          sy: t.y,
          tx: target.x,
          ty: target.y,
          t: 0,
          dur: 0.44,
          dmg: t.damage,
          splash: t.splash,
          clusters: t.clusters,
          color: t.color,
          tower: t,
        });
      }
    }

    // Autonomous Hunter Drones (gains mini-rockets at Lv.3+!)
    for (const d of this.drones) {
      const home = d.tower;
      const target = this._pickTarget(home, home.range);
      d.orbitAng += dt * 2.5;
      const goalX = target ? (target.x + Math.cos(d.orbitAng) * 34) : (home.x + Math.cos(d.orbitAng) * 36);
      const goalY = target ? (target.y + Math.sin(d.orbitAng) * 34) : (home.y + Math.sin(d.orbitAng) * 36);
      d.x += (goalX - d.x) * Math.min(1, dt * 6);
      d.y += (goalY - d.y) * Math.min(1, dt * 6);
      if (target) d.angle = Math.atan2(target.y - d.y, target.x - d.x);

      d.cooldown -= dt;
      d.rocketCd -= dt;
      if (target && d.cooldown <= 0) {
        d.cooldown = home.fireRate;
        this.audio.playShot('drone');
        this._damageEnemy(target, home.damage, false, home);
        this.beams.push({ x1: d.x, y1: d.y, x2: target.x, y2: target.y, color: '#e879f9', width: 2.2, life: 0.14, maxLife: 0.14 });
      }
      if (target && home.level >= 3 && d.rocketCd <= 0) {
        d.rocketCd = home.level === 4 ? 1.6 : 2.3;
        this.projectiles.push({
          kind: 'rocket',
          x: d.x,
          y: d.y,
          vx: Math.cos(d.angle) * 260,
          vy: Math.sin(d.angle) * 260,
          target,
          dmg: Math.round(home.damage * 1.3),
          splash: 44,
          color: '#c084fc',
          tower: home,
          life: 1.8,
        });
      }
    }

    // Projectiles (Pulse Flak, Cryo Frost Bolts & Homing Valkyrie Rockets)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }

      if (p.kind === 'rocket') {
        if (!p.target || p.target.dead) p.target = this._pickTarget({ x: p.x, y: p.y, prio: 'close' }, 260);
        if (p.target) {
          const dx = p.target.x - p.x;
          const dy = p.target.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          p.vx += (dx / d) * 1150 * dt;
          p.vy += (dy / d) * 1150 * dt;
          const spd = Math.hypot(p.vx, p.vy);
          if (spd > 430) { p.vx = (p.vx / spd) * 430; p.vy = (p.vy / spd) * 430; }
        }
        if (Math.random() < 0.55) {
          this._emitSparks(p.x, p.y, '#fde047', 1, 85, Math.atan2(-p.vy, -p.vx), 0.7, 0.2);
        }
      } else if (p.kind === 'cryo' && p.target && !p.target.dead) {
        const dx = p.target.x - p.x;
        const dy = p.target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx = (dx / d) * 540;
        p.vy = (dy / d) * 540;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      let hit = null;
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) <= e.radius + 8) {
          hit = e;
          break;
        }
      }
      if (hit) {
        if (p.kind === 'cryo') {
          this._cryoNovaAt(p.x, p.y, p.splash, p.dmg, p.slow, p.slowDur, p.vuln, p.shieldMult, p.tower);
        } else if (p.splash > 0) {
          this._explodeAt(p.x, p.y, p.splash, p.dmg, p.color, p.tower, p.kind === 'rocket');
        } else {
          this._damageEnemy(hit, p.dmg, false, p.tower);
          this._emitBurst(p.x, p.y, p.color, 4, 90);
        }
        this.projectiles.splice(i, 1);
      }
    }

    // Lobbed Cluster Mortar Grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      if (g.t >= g.dur) {
        this.grenades.splice(i, 1);
        this._explodeAt(g.tx, g.ty, g.splash, g.dmg, g.color, g.tower, true);
        this.burnZones.push({ x: g.tx, y: g.ty, r: g.splash * 0.64, dps: g.dmg * 0.32, life: 2.4, color: '#a3e635', nuclear: false });
        for (let k = 0; k < g.clusters; k++) {
          const a = (Math.PI * 2 * k) / g.clusters + Math.random() * 0.5;
          const dist = 24 + Math.random() * 26;
          this.delayedBlasts.push({
            x: g.tx + Math.cos(a) * dist,
            y: g.ty + Math.sin(a) * dist,
            r: g.splash * 0.58,
            dmg: g.dmg * 0.42,
            color: '#bef264',
            tower: g.tower,
            timer: 0.14 + k * 0.06,
          });
        }
      }
    }

    // Visual FX decay
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt * (this.beams[i].plasmaRail ? 1.0 : 3.5);
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.r += (r.maxR - r.r) * Math.min(1, dt * 8);
      r.life -= dt * 2.8;
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const fb = this.fireballs[i];
      fb.r += (fb.maxR - fb.r) * Math.min(1, dt * 7);
      fb.life -= fb.decay * dt;
      if (fb.life <= 0) this.fireballs.splice(i, 1);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vx *= 0.94;
      sh.vy *= 0.94;
      sh.rot += sh.vrot * dt;
      sh.life -= dt * 2.0;
      if (sh.life <= 0) this.shards.splice(i, 1);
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
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= 0.93;
      sp.vy *= 0.93;
      sp.life -= dt;
      if (sp.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      this.spikes[i].life -= this.spikes[i].decay * dt;
      if (this.spikes[i].life <= 0) this.spikes.splice(i, 1);
    }
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const em = this.embers[i];
      em.x += (em.vx + Math.sin(this.time * 7 + em.seed) * 12) * dt;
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
      pop.y -= 26 * dt;
      pop.life -= dt * 1.15;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    // Wave completion & Auto-Wave trigger
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0) {
      this.waveActive = false;
      const bonus = waveClearBonus(this.wave);
      this.gold += bonus;
      this.score += this.wave * 150;
      this._addPopup(this.corePos.x, this.corePos.y - 26, `+${bonus}⚡ CLEAR`, '#facc15');
      this._updateHud();

      if (!this.endless && this.wave >= TARGET_WAVES) {
        this._endRun(true);
        return;
      }
      if (this.autoWave) {
        this.autoWaveTimer = 3.2;
      }
    }

    if (!this.waveActive && this.autoWave && this.autoWaveTimer > 0) {
      this.autoWaveTimer -= dt;
      if (this.autoWaveTimer <= 0) {
        this._sendNextWave(true);
      }
    }
  }

  _cryoNovaAt(x, y, radius, dmg, slow, slowDur, vuln, shieldMult, tower) {
    this._emitRipple(x, y, '#22d3ee', radius);
    this._emitRipple(x, y, '#bae6fd', radius * 0.62);
    this._emitBurst(x, y, '#67e8f9', 12, 145);
    this._emitSparks(x, y, '#bae6fd', 12, 220, null, Math.PI * 2, 0.36);
    this._emitSpikes(x, y, '#e0f2fe', 6, radius * 0.52);
    for (const e of this.enemies) {
      if (!e.dead && Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
        e.slowTimer = Math.max(e.slowTimer, slowDur);
        e.slowFactor = Math.min(e.slowFactor, 1 - slow);
        e.vulnTimer = Math.max(e.vulnTimer, slowDur);
        e.vulnMult = Math.max(e.vulnMult, vuln);
        if (e.dash) e.dashTimer = Math.max(e.dashTimer, 1.8);
        if (e.shield > 0) e.shield = Math.max(0, e.shield - dmg * shieldMult);
        this._damageEnemy(e, dmg, true, tower);
      }
    }
  }

  _explodeAt(x, y, radius, dmg, color, tower, heavySound = false) {
    if (heavySound) {
      this.audio.playExplosion('med');
      this.shake = Math.max(this.shake, 3.8);
    }
    this.fireballs.push({ x, y, r: 6, maxR: radius * 0.92, life: 1, decay: 2.9, color });
    this._emitRipple(x, y, color, radius);
    this._emitSpikes(x, y, '#fef08a', heavySound ? 10 : 6, radius * 0.65);
    this._emitSparks(x, y, '#fde047', heavySound ? 18 : 10, heavySound ? 260 : 195, null, Math.PI * 2, 0.42);
    this._emitEmbers(x, y, color, heavySound ? 7 : 3);
    this._emitBurst(x, y, color, heavySound ? 14 : 9, 165);
    if (dmg > 0) {
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
          this._damageEnemy(e, dmg, false, tower);
        }
      }
    }
  }

  _endRun(victory) {
    this.state = victory ? 'victory' : 'gameover';
    this.nukeTargeting = false;
    this._syncNukeUI();
    const durMs = Math.round(performance.now() - this.runStartMs);
    trackEvent('neon-bastion', victory ? 'victory' : 'gameover', {
      score: this.score,
      sector: this.wave,
      durationMs: durMs,
    });

    this.dom.ovKicker.textContent = victory ? 'SECTOR SECURED · OVERDRIVE VICTORY' : 'CORE BREACHED';
    this.dom.ovTitle.textContent = victory ? 'VICTORY!' : 'GAME OVER';
    this.dom.ovDesc.textContent = victory
      ? `You conquered all ${TARGET_WAVES} Overdrive waves on ${this.mapName}! Save your score or push into Endless.`
      : `Core fell on Wave ${this.wave} (${this.mapName}). Save your score or deploy on a fresh map!`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.statScore.textContent = this.score.toLocaleString();
    this.dom.statWave.textContent = String(this.wave);
    this.dom.statKills.textContent = String(this.kills);
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0);
    this.dom.btnEndless.classList.toggle('hidden', !victory);
    this.dom.btnStart.textContent = 'New Procedural Map';
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  _syncNukeUI() {
    const pct = Math.floor(this.nukeCharge);
    const ready = pct >= 100;
    this.dom.btnNuke.disabled = !ready;
    this.dom.btnNuke.classList.toggle('ready', ready && !this.nukeTargeting);
    this.dom.btnNuke.classList.toggle('armed', this.nukeTargeting);
    this.dom.nukeFill.style.width = `${pct}%`;
    this.dom.nukeLabel.textContent = this.nukeTargeting ? '☢ TAP!' : (ready ? '☢ READY' : `☢ ${pct}%`);
    this.dom.nukePrompt.classList.toggle('hidden', !this.nukeTargeting);
  }

  _syncTowerBar() {
    const t = this.selectedTower;
    if (!t) {
      this.dom.towerBar.classList.add('hidden');
      return;
    }
    const def = TOWER_DEFS[t.type];
    this.dom.towerBar.classList.remove('hidden');
    this.dom.selName.textContent = `${def.name} Lv.${t.level}`;
    const perk = t.type === 'plasma'
      ? `🔒 ${t.lockArrow}${t.lockDirLabel} · PIERCE ${t.pierce}×`
      : (t.type === 'cryo' ? `SLOW ${Math.round(t.slow * 100)}%` : `RNG ${t.range}`);
    this.dom.selStats.textContent = `DMG ${t.damage} · ${perk} · ${t.kills} kills`;
    if (t.level >= 4) {
      this.dom.btnUpgrade.textContent = 'MAX LV';
      this.dom.btnUpgrade.disabled = true;
    } else {
      const cost = this._upgradeCost(t);
      this.dom.btnUpgrade.textContent = `▲ ${cost}⚡`;
      this.dom.btnUpgrade.disabled = this.gold < cost;
    }
    this.dom.btnSell.textContent = `Sell +${Math.round(t.spent * 0.72)}⚡`;
    for (const pb of this.dom.prioBtns) {
      pb.classList.toggle('active', pb.dataset.prio === t.prio);
    }
  }

  _syncBuildDock() {
    for (const card of this.dom.buildCards) {
      const id = card.dataset.tower;
      const def = TOWER_DEFS[id];
      card.classList.toggle('active', this.buildType === id);
      card.classList.toggle('cant-afford', this.gold < def.cost);
    }
  }

  _updateHud() {
    this.dom.hudWave.textContent = this.endless ? `${this.wave}∞` : `${this.wave}/${TARGET_WAVES}`;
    this.dom.hudGold.textContent = `${Math.floor(this.gold)}⚡`;
    this.dom.hudLives.textContent = `${this.lives}♥`;
    this.dom.btnAuto.classList.toggle('auto-on', this.autoWave);
    if (this.dom.btnMap) this.dom.btnMap.disabled = this.wave > 0 || this.waveActive;
    this._syncBuildDock();
    if (this.selectedTower) this._syncTowerBar();
  }

  _showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.toast.classList.add('hidden'), 1900);
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/neon-bastion', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No scores yet — defend the core!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.score <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'neon-bastion',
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
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.1, size: 2 + Math.random() * 2.2, color });
    }
    if (this.particles.length > 220) this.particles.splice(0, this.particles.length - 220);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 8, maxR, life: 1, color });
    if (this.ripples.length > 42) this.ripples.shift();
  }

  _emitSparks(x, y, color, count, speed, baseAngle = null, spread = Math.PI * 2, maxLife = 0.38) {
    for (let i = 0; i < count; i++) {
      const a = baseAngle == null ? Math.random() * Math.PI * 2 : baseAngle + (Math.random() - 0.5) * spread;
      const sp = speed * (0.45 + Math.random() * 0.85);
      const life = maxLife * (0.55 + Math.random() * 0.65);
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, maxLife: life, color, width: 1.4 + Math.random() * 1.2 });
    }
    if (this.sparks.length > 360) this.sparks.splice(0, this.sparks.length - 360);
  }

  _emitSpikes(x, y, color, count, maxLen) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      this.spikes.push({ x, y, angle, len: maxLen * (0.65 + Math.random() * 0.55), color, life: 1, decay: 5.5 });
    }
    if (this.spikes.length > 100) this.spikes.splice(0, this.spikes.length - 100);
  }

  _emitEmbers(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      this.embers.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 20,
        vy: -20 - Math.random() * 32,
        life: 0.7 + Math.random() * 0.55,
        decay: 0.85 + Math.random() * 0.5,
        size: 1.3 + Math.random() * 1.5,
        seed: Math.random() * 10,
        color,
      });
    }
    if (this.embers.length > 180) this.embers.splice(0, this.embers.length - 180);
  }

  _emitArc(x1, y1, x2, y2, color, life = 0.2) {
    const segs = 5;
    const pts = [{ x: x1, y: y1 }];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const amp = Math.min(14, Math.max(4, len * 0.09));
    for (let i = 1; i < segs; i++) {
      const u = i / segs;
      const off = (Math.random() - 0.5) * 2 * amp;
      pts.push({ x: x1 + dx * u + nx * off, y: y1 + dy * u + ny * off });
    }
    pts.push({ x: x2, y: y2 });
    this.arcs.push({ pts, color, life, maxLife: life });
    if (this.arcs.length > 32) this.arcs.shift();
  }

  _drawPlasmaCorridor(ctx, x, y, angle, reach, beamWidth, ok) {
    const ex = x + Math.cos(angle) * reach;
    const ey = y + Math.sin(angle) * reach;
    ctx.save();
    ctx.strokeStyle = ok ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.12)';
    ctx.lineWidth = beamWidth * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    ctx.strokeStyle = ok ? '#fb7185' : '#f43f5e';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 7]);
    ctx.lineDashOffset = -this.time * 48;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    const chevCount = Math.max(2, Math.floor(reach / 58));
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    for (let i = 1; i <= chevCount; i++) {
      const d = (reach * i) / (chevCount + 0.5);
      ctx.save();
      ctx.translate(x + Math.cos(angle) * d, y + Math.sin(angle) * d);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-4, -5); ctx.lineTo(3, 0); ctx.lineTo(-4, 5);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
    if (this.popups.length > 24) this.popups.shift();
  }

  _render() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(this.offsetX + sx, this.offsetY + sy);
    ctx.scale(this.scale, this.scale);

    // 1. Pre-rendered offscreen procedural tactical map (1 fast drawImage, zero shadowBlur!)
    ctx.drawImage(this.mapCache, 0, 0, WORLD_W, WORLD_H);

    // Animated lane direction pulses
    const dashCols = ['rgba(125, 211, 252, 0.55)', 'rgba(244, 114, 182, 0.5)'];
    this.lanes.forEach((wps, idx) => {
      ctx.save();
      ctx.strokeStyle = dashCols[idx % dashCols.length];
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([8, 12]);
      ctx.lineDashOffset = -this.time * 42;
      ctx.beginPath();
      wps.forEach((wp, i) => (i === 0 ? ctx.moveTo(wp.x, wp.y) : ctx.lineTo(wp.x, wp.y)));
      ctx.stroke();
      ctx.restore();
    });

    // 2. Scorch craters & fallout burn zones
    for (const cr of this.craters) {
      ctx.fillStyle = cr.nuclear ? 'rgba(34, 211, 238, 0.16)' : 'rgba(2, 6, 15, 0.45)';
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, cr.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const z of this.burnZones) {
      ctx.fillStyle = z.nuclear ? 'rgba(34, 211, 238, 0.14)' : 'rgba(163, 230, 53, 0.14)';
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = Math.min(1, z.life * 0.6);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 3. Spawn Portals & Core Nexus
    this.lanes.forEach((wps, idx) => {
      const sp = wps[0];
      const col = idx === 0 ? '#f43f5e' : '#e879f9';
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 15 + Math.sin(this.time * 4.5 + idx) * 2, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Core aura (concentric circle — zero shadowBlur)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.beginPath();
    ctx.arc(this.corePos.x, this.corePos.y, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(this.corePos.x, this.corePos.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#040711';
    ctx.font = '900 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.lives), this.corePos.x, this.corePos.y + 0.5);

    // 4. Hover Plasma Corridor Preview & Selected Tower Range / Corridor
    if (this.state === 'playing' && !this.nukeTargeting && this.hoverCell && this.buildType === 'plasma') {
      const { col, row } = this.hoverCell;
      const occupied = this.pathSet.has(`${col},${row}`) || this.towers.some((t) => t.col === col && t.row === row);
      if (!occupied) {
        const def = TOWER_DEFS.plasma;
        const lock = this._computePlasmaLock(col, row, def.range);
        this._drawPlasmaCorridor(ctx, col * CELL + CELL / 2, row * CELL + CELL / 2, lock.angle, lock.reachPx, def.beamWidth, this.gold >= def.cost);
      }
    }
    if (this.selectedTower) {
      if (this.selectedTower.type === 'plasma') {
        const t = this.selectedTower;
        this._drawPlasmaCorridor(ctx, t.x, t.y, t.lockedAngle ?? t.angle, t.lockReach || t.range, t.beamWidth, true);
      } else {
        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.strokeStyle = this.selectedTower.color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(this.selectedTower.x, this.selectedTower.y, this.selectedTower.range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Towers (6 distinct silhouettes, zero shadowBlur)
    for (const t of this.towers) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#091122';
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (t.type === 'drone' || t.type === 'cryo') {
        ctx.roundRect(-16, -16, 32, 32, 8);
      } else {
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();

      ctx.rotate(t.angle);
      ctx.fillStyle = t.color;
      if (t.type === 'pulse') {
        ctx.fillRect(3 - t.recoil * 3, -5, 14, 3.5);
        ctx.fillRect(3 - t.recoil * 3, 1.5, 14, 3.5);
      } else if (t.type === 'plasma') {
        const kick = t.recoil * 4.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 7]);
        ctx.beginPath();
        ctx.moveTo(18, 0);
        ctx.lineTo((t.lockReach || t.range) * 0.42, 0);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#334155';
        ctx.fillRect(-10, -10.5, 11, 3.5);
        ctx.fillRect(-10, 7, 11, 3.5);
        ctx.fillStyle = t.color;
        ctx.fillRect(2 - kick, -6.5, 18, 3.2);
        ctx.fillRect(2 - kick, 3.3, 18, 3.2);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(5 - kick, -1.6, 13, 3.2);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-1 - kick * 0.4, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.type === 'rocket') {
        ctx.fillRect(-5, -8, 16, 5);
        ctx.fillRect(-5, 3, 16, 5);
      } else if (t.type === 'grenade') {
        ctx.beginPath();
        ctx.arc(2 - t.recoil * 3, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      } else if (t.type === 'cryo') {
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 2.2;
        for (let k = 0; k < 3; k++) {
          const a = (Math.PI * k) / 3 + this.time * 1.4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -9, Math.sin(a) * -9);
          ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
          ctx.stroke();
        }
        ctx.fillStyle = '#67e8f9';
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-6, -2, 12, 4);
        ctx.fillRect(-2, -6, 4, 12);
      }
      ctx.restore();

      // Level pips (Lv.1..4)
      for (let k = 0; k < t.level; k++) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(t.x - (t.level - 1) * 4.5 + k * 9, t.y + 21, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Autonomous Hunter Drones
    for (const d of this.drones) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.moveTo(8, 0); ctx.lineTo(-6, -5); ctx.lineTo(-3, 0); ctx.lineTo(-6, 5); ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 7. Beams (Piercing Plasma Rail-Streaks & Drone Lasers)
    for (const b of this.beams) {
      const frac = Math.max(0, Math.min(1, b.life / (b.maxLife || 0.16)));
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = frac * (b.plasmaRail ? 0.92 : 1);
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
    ctx.globalAlpha = 1;

    // 8. Projectiles & Lobbed Grenades
    for (const p of this.projectiles) {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'rocket' ? 4.5 : (p.kind === 'cryo' ? 4.2 : 3.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'cryo' ? 2.1 : 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const g of this.grenades) {
      const u = Math.min(1, g.t / g.dur);
      const gx = g.sx + (g.tx - g.sx) * u;
      const gy = g.sy + (g.ty - g.sy) * u - Math.sin(u * Math.PI) * 34;
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(gx, gy, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. Pending Orbital Nuke Reticles
    for (const pn of this.pendingNukes) {
      const u = 1 - pn.timer / pn.maxTimer;
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pn.x, pn.y, 70 * (1 - u * 0.7), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pn.x, pn.y - 420 * (1 - u));
      ctx.lineTo(pn.x, pn.y);
      ctx.stroke();
    }

    // 10. Enemies (7 classes + shields + HP bars, zero shadowBlur)
    for (const e of this.enemies) {
      ctx.fillStyle = e.hitFlash > 0.15 ? '#ffffff' : (e.slowTimer > 0 ? '#7dd3fc' : e.color);
      ctx.beginPath();
      if (e.kind === 'sprinter') {
        ctx.moveTo(e.x, e.y - e.radius);
        ctx.lineTo(e.x + e.radius, e.y + e.radius * 0.8);
        ctx.lineTo(e.x - e.radius, e.y + e.radius * 0.8);
        ctx.closePath();
      } else if (e.kind === 'juggernaut' || e.kind === 'boss') {
        for (let s = 0; s < 6; s++) {
          const a = (Math.PI * 2 * s) / 6 + this.time * 1.4;
          const rx = e.x + Math.cos(a) * e.radius;
          const ry = e.y + Math.sin(a) * e.radius;
          if (s === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.closePath();
      } else {
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      }
      ctx.fill();

      if (e.shield > 0) {
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (e.slowTimer > 0) {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const bw = e.radius * 2.2;
      ctx.fillStyle = 'rgba(2, 6, 15, 0.82)';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 8, bw, 3.5);
      ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#34d399' : '#fb7185';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 8, bw * Math.max(0, e.hp / e.maxHp), 3.5);
    }

    // 11. Localized Shards, Ripples, Concentric Fireballs & Sparks (ZERO shadowBlur, ZERO gradients!)
    for (const sh of this.shards) {
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.globalAlpha = Math.max(0, sh.life);
      ctx.fillStyle = sh.life > 0.7 ? '#ffffff' : sh.color;
      ctx.beginPath();
      ctx.moveTo(sh.size, 0);
      ctx.lineTo(-sh.size * 0.7, -sh.size * 0.55);
      ctx.lineTo(-sh.size * 0.4, sh.size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.75);
      ctx.lineWidth = 2.4 * r.life + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const fb of this.fireballs) {
      const a = Math.max(0, fb.life);
      ctx.globalAlpha = a * 0.45;
      ctx.fillStyle = fb.color;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a * 0.7;
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a * 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const sp of this.spikes) {
      const a = Math.max(0, sp.life);
      const len = sp.len * (1.25 - a * 0.45);
      ctx.strokeStyle = sp.life > 0.6 ? '#ffffff' : sp.color;
      ctx.globalAlpha = a;
      ctx.lineWidth = 2.0 * a;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x + Math.cos(sp.angle) * len, sp.y + Math.sin(sp.angle) * len);
      ctx.stroke();
    }

    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }

    // Velocity-stretched sparks (zero shadowBlur for 60 FPS on phones!)
    ctx.lineCap = 'round';
    for (const sp of this.sparks) {
      const a = Math.max(0, sp.life / sp.maxLife);
      const tail = 0.04 + 0.022 * a;
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = sp.width * (0.55 + 0.65 * a);
      ctx.beginPath();
      ctx.moveTo(sp.x - sp.vx * tail, sp.y - sp.vy * tail);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, sp.width * 0.42 * a);
      ctx.beginPath();
      ctx.moveTo(sp.x - sp.vx * tail * 0.35, sp.y - sp.vy * tail * 0.35);
      ctx.lineTo(sp.x, sp.y);
      ctx.stroke();
    }

    for (const em of this.embers) {
      const a = Math.max(0, em.life);
      ctx.globalAlpha = a * 0.85;
      ctx.fillStyle = a > 0.6 ? '#fef08a' : em.color;
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.size, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const arc of this.arcs) {
      const a = Math.max(0, arc.life / arc.maxLife);
      ctx.globalAlpha = a;
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 2.8 * a;
      ctx.beginPath();
      arc.pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1 * a;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (this.streakCount >= 4 && this.streakTimer > 0) {
      const intensity = Math.min(0.42, (this.streakCount - 3) * 0.03) * (0.75 + 0.25 * Math.sin(this.time * 12));
      ctx.strokeStyle = this.streakCount >= 18 ? '#e879f9' : (this.streakCount >= 10 ? '#f43f5e' : '#facc15');
      ctx.globalAlpha = intensity;
      ctx.lineWidth = 7;
      ctx.strokeRect(3.5, 3.5, WORLD_W - 7, WORLD_H - 7);
      ctx.globalAlpha = 1;
    }

    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
  }

  _loop(now) {
    const rawDt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    if (this.state === 'playing') {
      for (let i = 0; i < this.speedMult; i++) this._step(rawDt);
    } else {
      this.time += rawDt;
    }
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootBastion = () => {
  if (!window.__neonBastion) {
    window.__neonBastion = new NeonBastionGame();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootBastion, { once: true });
} else {
  bootBastion();
}
