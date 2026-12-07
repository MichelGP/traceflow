// Neon Bastion: Overdrive — High-Intensity Desktop Command Tower Defense Engine.
// 6 heavy weapons (Pulse Flak, Helios Laser, Valkyrie Rockets, Cluster Mortar,
// Weaponized Drone Hangar, Cryo-EMP), escalating Killstreak Announcer, and ☢ NEON NUKE!

import { OverdriveAudio } from './audio.js';
import {
  COLS, ROWS, CELL, WORLD_W, WORLD_H, PATH_CELLS,
  TOWER_DEFS, ENEMY_DEFS, STREAK_TIERS, buildWaveQueue, waveClearBonus,
} from './waves.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-bastion-desktop';
const TARGET_WAVES = 20;
const STREAK_WINDOW = 3.4;

class NeonBastionOverdrive {
  constructor() {
    this.canvas = document.getElementById('ov-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new OverdriveAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.pathSet = new Set(PATH_CELLS.map(([c, r]) => `${c},${r}`));
    this.waypoints = PATH_CELLS.map(([c, r]) => ({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }));

    this.state = 'title'; // 'title' | 'playing' | 'victory' | 'gameover'
    this.endless = false;
    this.speedMult = 1;
    this.autoWave = false;
    this.autoWaveTimer = 0;
    this.waveActive = false;

    this.gold = 220;
    this.lives = 25;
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
    this.nukeCharge = 0; // 0..100
    this.nukeTargeting = false;
    this.pendingNukes = [];

    this.buildType = 'pulse';
    this.selectedTower = null;
    this.hoverCell = null;
    this.mouseWorld = { x: WORLD_W / 2, y: WORLD_H / 2 };

    // Entities & juicy FX pools
    this.towers = [];
    this.drones = [];
    this.enemies = [];
    this.projectiles = [];
    this.grenades = [];
    this.beams = [];
    this.burnZones = [];
    this.craters = [];
    this.shockwaves = [];
    this.flashes = [];
    this.particles = [];
    this.popups = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;

    this.shake = 0;
    this.screenFlash = 0;
    this.screenFlashCol = '#ffffff';
    this.hitstop = 0;
    this.time = 0;
    this.toastTimer = null;
    this.bannerTimer = null;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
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
      wepCards: Array.from(document.querySelectorAll('.wep-card[data-tower]')),
      prioBtns: Array.from(document.querySelectorAll('.prio-btn[data-prio]')),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(300, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 12;
    this.scale = Math.min((this.viewW - pad * 2) / WORLD_W, (this.viewH - pad * 2) / WORLD_H);
    this.offsetX = (this.viewW - WORLD_W * this.scale) / 2;
    this.offsetY = (this.viewH - WORLD_H * this.scale) / 2;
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
      if (col >= 0 && col < COLS && row >= 0 && row < ROWS) {
        this.hoverCell = { col, row };
      } else {
        this.hoverCell = null;
      }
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
        this._showToast('Deploy weapons alongside the neon highway, not on it');
        return;
      }

      this._buildTower(col, row);
    });

    // Desktop command hotkeys
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      const wepKeys = ['pulse', 'laser', 'rocket', 'grenade', 'drone', 'emp'];
      if (k >= '1' && k <= '6') {
        this._selectBuildWeapon(wepKeys[Number(k) - 1]);
      } else if (k === ' ') {
        e.preventDefault();
        if (this.state === 'playing') this._sendNextWave(false);
      } else if (k === 'a') {
        if (this.state === 'playing') this._toggleAutoWave();
      } else if (k === 'f') {
        this.dom.btnSpeed.click();
      } else if (k === 'u') {
        this._upgradeSelected();
      } else if (k === 's') {
        this._sellSelected();
      } else if (k === 'n') {
        if (this.state !== 'playing') return;
        if (this.nukeTargeting) {
          this._launchNeonNuke(WORLD_W / 2, WORLD_H / 2);
        } else {
          this._toggleNukeTargeting();
        }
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
      this._showToast('Auto-Wave ON (+12⚡ momentum + 5% interest!)');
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
    this.gold = 220;
    this.lives = 25;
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
    this.flashes = [];
    this.particles = [];
    this.popups = [];
    this.spawnQueue = [];
    this.shake = 0;
    this.screenFlash = 0;

    this.dom.overlay.classList.add('hidden');
    this._syncInspector();
    this._syncNukeUI();
    this._updateHud();
    this._showToast('Deploy heavy weapons (keys 1-6), then press SPACE or AUTO!');
  }

  _buildTower(col, row) {
    const def = TOWER_DEFS[this.buildType];
    if (this.gold < def.cost) {
      this._showToast(`Need ${def.cost}⚡ for ${def.name}`);
      return;
    }
    this.gold -= def.cost;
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
      vuln: def.vuln || 1,
      droneCap: def.drones || 0,
      color: def.color,
      prio: 'first',
      kills: 0,
      cooldown: 0,
      angle: 0,
      recoil: 0,
      barrelFlip: 1,
      lockTarget: null,
      lockTime: 0,
    };
    this.towers.push(tower);
    if (tower.type === 'drone') {
      this._syncHangarDrones(tower);
    }
    this.audio.playPlace(false);
    this._emitShockwave(tower.x, tower.y, tower.color, 48, 2.5);
    this._updateHud();
  }

  _syncHangarDrones(tower) {
    const existing = this.drones.filter((d) => d.homeId === tower.id);
    while (existing.length < tower.droneCap) {
      const idx = existing.length;
      const d = {
        homeId: tower.id,
        home: tower,
        x: tower.x + Math.cos(idx * 2) * 20,
        y: tower.y + Math.sin(idx * 2) * 20,
        vx: 0,
        vy: 0,
        angle: idx * 2,
        orbitPhase: idx * 1.9,
        cooldown: 0.2,
        rocketCd: 2.2,
        trail: [],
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
      this._showToast(`Need ${cost}⚡ to upgrade ${TOWER_DEFS[t.type].name}`);
      return;
    }
    this.gold -= cost;
    t.spent += cost;
    t.level++;
    t.damage = Math.round(t.damage * 1.52);
    t.range = Math.round(t.range * 1.1);
    t.fireRate = Math.max(0.14, t.fireRate * 0.88);
    if (t.type === 'pulse' && t.level >= 3) t.splash = t.level === 4 ? 64 : 46;
    if (t.type === 'rocket') { t.salvo = Math.min(4, t.salvo + 1); t.splash += 12; }
    if (t.type === 'grenade') { t.clusters = Math.min(6, t.clusters + 1); t.splash += 10; }
    if (t.type === 'emp') { t.slow = Math.min(0.64, t.slow + 0.06); t.vuln = Math.min(1.45, t.vuln + 0.06); t.splash = t.range; }
    if (t.type === 'drone') { t.droneCap = Math.min(4, t.droneCap + 1); this._syncHangarDrones(t); }

    this.audio.playPlace(true);
    this._emitShockwave(t.x, t.y, '#facc15', 66, 3);
    this._emitBurst(t.x, t.y, t.color, 14, 150);
    this._syncInspector();
    this._updateHud();
  }

  _sellSelected() {
    const t = this.selectedTower;
    if (!t) return;
    const refund = Math.round(t.spent * 0.75);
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
      if (this.spawnQueue.length > 8) {
        this._showToast('Current wave still deploying…');
        return;
      }
      this.gold += 22;
      this.score += 150;
      this._showToast('+22⚡ Early Assault Bonus!');
    } else if (!fromAuto && this.autoWaveTimer > 0.6) {
      const early = Math.max(10, Math.round(this.autoWaveTimer * 4) + 6);
      this.gold += early;
      this.score += 100;
      this._showToast(`+${early}⚡ Early Call Bonus!`);
    }

    if (fromAuto && this.wave > 0) {
      this.gold += 12;
      this._showToast(`AUTO Wave ${this.wave + 1} (+12⚡ momentum)`);
    }

    this.autoWaveTimer = 0;
    this.waveActive = true;
    this.wave++;
    this.spawnQueue.push(...buildWaveQueue(this.wave));
    this.spawnTimer = 0.05;
    this._updateHud();
  }

  // --- Killstreak Announcer & ☢ NEON NUKE ---
  _registerKill(x, y, isBoss = false, fromNuke = false) {
    this.kills++;
    this.streakCount++;
    this.streakTimer = STREAK_WINDOW;
    if (this.streakCount > this.bestStreak) this.bestStreak = this.streakCount;

    if (!fromNuke) {
      this._addNukeCharge(isBoss ? 14 : 1.15);
    }

    // Check escalated killstreak tier transitions!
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
      this.screenFlashCol = tier.color;
      this.screenFlash = Math.max(this.screenFlash, 0.16);
      this.shake = Math.max(this.shake, 4 + tierIdx * 1.4);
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
    this.hitstop = 0.2;
    this.shake = 30;
    this.screenFlashCol = '#e0f2fe';
    this.screenFlash = 0.92;

    // Triple expanding plasma shockwaves
    this._emitShockwave(x, y, '#ffffff', 320, 10);
    this._emitShockwave(x, y, '#22d3ee', 440, 7);
    this._emitShockwave(x, y, '#f43f5e', 560, 5);
    this._emitFlash(x, y, 240, '#ffffff', 0.45);
    this._emitBurst(x, y, '#facc15', 70, 440);
    this._emitBurst(x, y, '#22d3ee', 55, 380);
    this._emitBurst(x, y, '#f43f5e', 45, 320);

    // Scorched nuclear crater + ionized fallout burn zone!
    this.craters.push({ x, y, r: 95, nuclear: true, alpha: 0.9 });
    if (this.craters.length > 55) this.craters.shift();
    this.burnZones.push({ x, y, r: 175, dps: 75, life: 5.5, color: '#22d3ee', nuclear: true });

    let vaporized = 0;
    const blastR = 290;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const d = Math.hypot(e.x - x, e.y - y);
      if (d <= blastR) {
        e.shield = 0;
        const dmg = e.kind === 'boss' ? Math.max(900, e.maxHp * 0.48) : 99999;
        const before = this.enemies.length;
        this._damageEnemy(e, dmg, true, null, true);
        if (this.enemies.length < before) vaporized++;
      } else {
        // Global map-wide shockwave blast!
        e.shield = Math.max(0, e.shield - 250);
        const before = this.enemies.length;
        this._damageEnemy(e, 340, true, null, true);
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

    const extraLbl = t.type === 'rocket' ? `SALVO` : (t.type === 'grenade' ? `CLUSTERS` : (t.type === 'drone' ? `DRONES` : (t.type === 'emp' ? `SLOW` : `SPLASH`)));
    const extraVal = t.type === 'rocket' ? `${t.salvo}×` : (t.type === 'grenade' ? `${t.clusters}×` : (t.type === 'drone' ? `${t.droneCap}` : (t.type === 'emp' ? `${Math.round(t.slow * 100)}%` : `${t.splash}px`)));
    this.dom.inspStats.innerHTML = `
      <div><span>DMG</span><strong>${t.damage}</strong></div>
      <div><span>RNG</span><strong>${t.range}</strong></div>
      <div><span>RATE</span><strong>${t.type === 'laser' ? 'BEAM' : `${(1 / t.fireRate).toFixed(1)}/s`}</strong></div>
      <div><span>${extraLbl}</span><strong>${extraVal}</strong></div>
    `;

    for (const pb of this.dom.prioBtns) {
      pb.classList.toggle('active', pb.dataset.prio === t.prio);
    }

    if (t.level >= 4) {
      this.dom.btnUpgrade.textContent = 'MAX OVERDRIVE';
      this.dom.btnUpgrade.disabled = true;
    } else {
      const cost = this._upgradeCost(t);
      this.dom.btnUpgrade.textContent = `▲ Lv.${t.level + 1} (${cost}⚡) [U]`;
      this.dom.btnUpgrade.disabled = this.gold < cost;
    }
    this.dom.btnSell.textContent = `Sell +${Math.round(t.spent * 0.75)}⚡ [S]`;
  }

  _updateHud() {
    this.dom.hudWave.textContent = this.endless ? `${this.wave} ∞` : `${this.wave}/${TARGET_WAVES}`;
    this.dom.hudGold.textContent = `${this.gold}⚡`;
    this.dom.hudLives.textContent = `${this.lives}♥`;
    this.dom.hudScore.textContent = this.score.toLocaleString();
    this.dom.btnAuto.classList.toggle('auto-on', this.autoWave);
    if (this.autoWave && this.autoWaveTimer > 0) {
      this.dom.btnWave.textContent = `▶ ${Math.ceil(this.autoWaveTimer)}s`;
    } else {
      this.dom.btnWave.textContent = '▶ WAVE';
    }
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
      } else {
        if (e.progress > best.progress) best = e;
      }
    }
    return best;
  }

  _step(dt) {
    this.time += dt;

    // Decay killstreak timer
    if (this.streakTimer > 0) {
      this.streakTimer = Math.max(0, this.streakTimer - dt);
      if (this.streakTimer <= 0) {
        this.streakCount = 0;
        this.lastStreakTierIdx = -1;
      }
    }
    this.dom.hudStreakLive.textContent = `${this.streakCount} CHAIN`;
    this.dom.streakTimerBar.style.width = `${(this.streakTimer / STREAK_WINDOW) * 100}%`;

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
        this._spawnEnemy(item.kind, item.scale);
        this.spawnTimer = item.delay;
      }
    }

    // Burn / Fallout zones DoT
    for (let i = this.burnZones.length - 1; i >= 0; i--) {
      const z = this.burnZones[i];
      z.life -= dt;
      if (Math.random() < 0.35) {
        const a = Math.random() * 6.28;
        const r = Math.random() * z.r * 0.85;
        this.particles.push({ x: z.x + Math.cos(a) * r, y: z.y + Math.sin(a) * r, vx: (Math.random() - 0.5) * 20, vy: -35 - Math.random() * 35, life: 0.7, decay: 1.5, size: 2.5, color: z.color });
      }
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (Math.hypot(e.x - z.x, e.y - z.y) <= z.r) {
          this._damageEnemy(e, z.dps * dt, z.nuclear, null, z.nuclear);
        }
      }
      if (z.life <= 0) this.burnZones.splice(i, 1);
    }

    // Move enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.vulnTimer > 0) e.vulnTimer = Math.max(0, e.vulnTimer - dt);
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      if (e.regen > 0 && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + e.regen * dt);
      if (e.maxShield > 0 && e.shield < e.maxShield && e.shieldRegenDelay <= 0) {
        e.shield = Math.min(e.maxShield, e.shield + (e.maxShield * 0.08) * dt);
      } else if (e.shieldRegenDelay > 0) {
        e.shieldRegenDelay -= dt;
      }

      // Sprinter periodic phase-dash
      let dashMult = 1;
      if (e.dash) {
        e.dashPhase += dt * 3.2;
        if (Math.sin(e.dashPhase) > 0.72) dashMult = 1.65;
      }

      const slowFactor = e.slowTimer > 0 ? 1 - e.slowAmt : 1;
      const move = e.speed * slowFactor * dashMult * dt;
      const target = this.waypoints[e.wpIdx + 1];
      if (!target) {
        this.lives = Math.max(0, this.lives - e.coreDmg);
        this.enemies.splice(i, 1);
        this.shake = Math.max(this.shake, 10);
        this.screenFlashCol = '#fb7185';
        this.screenFlash = Math.max(this.screenFlash, 0.25);
        this.audio.playCoreHit();
        const core = this.waypoints[this.waypoints.length - 1];
        this._emitShockwave(core.x, core.y, '#fb7185', 86, 4);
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

    // Towers logic
    for (const t of this.towers) {
      if (t.cooldown > 0) t.cooldown -= dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 8);

      // Helios Laser continuous ramping beam!
      if (t.type === 'laser') {
        let tgt = t.lockTarget;
        if (!tgt || !this.enemies.includes(tgt) || Math.hypot(tgt.x - t.x, tgt.y - t.y) > t.range) {
          tgt = this._pickTarget(t.x, t.y, t.range, t.prio);
          t.lockTarget = tgt;
          t.lockTime = 0;
        }
        if (tgt) {
          t.angle = Math.atan2(tgt.y - t.y, tgt.x - t.x);
          t.lockTime = Math.min(2.6, t.lockTime + dt);
          const ramp = 1 + (t.lockTime / 2.6) * 1.65;
          const dps = t.damage * ramp;
          this.beams.push({ x1: t.x + Math.cos(t.angle) * 18, y1: t.y + Math.sin(t.angle) * 18, x2: tgt.x, y2: tgt.y, color: '#f43f5e', width: 2.5 + ramp * 2.1, life: 0.14 });
          if (Math.random() < 0.4) this._emitBurst(tgt.x, tgt.y, '#fde047', 1, 90);
          this._damageEnemy(tgt, dps * dt, true, t, false);

          // Lv.3-4 Laser refracts chain arcs to nearby enemies!
          if (t.level >= 3) {
            let chained = 0;
            const maxChain = t.level === 4 ? 2 : 1;
            for (const other of this.enemies) {
              if (other === tgt || chained >= maxChain) continue;
              if (Math.hypot(other.x - tgt.x, other.y - tgt.y) <= 105) {
                this.beams.push({ x1: tgt.x, y1: tgt.y, x2: other.x, y2: other.y, color: '#fda4af', width: 2.2, life: 0.12 });
                this._damageEnemy(other, dps * 0.48 * dt, true, t, false);
                chained++;
              }
            }
          }
        }
        continue;
      }

      if (t.type === 'drone') continue; // Handled in autonomous drone loop below!

      if (t.cooldown > 0) continue;
      const target = this._pickTarget(t.x, t.y, t.range, t.prio);
      if (!target) continue;

      t.angle = Math.atan2(target.y - t.y, target.x - t.x);
      t.cooldown = t.fireRate;
      t.recoil = 1;

      if (t.type === 'pulse') {
        t.barrelFlip *= -1;
        const px = -Math.sin(t.angle) * 5 * t.barrelFlip;
        const py = Math.cos(t.angle) * 5 * t.barrelFlip;
        const mx = t.x + Math.cos(t.angle) * 20 + px;
        const my = t.y + Math.sin(t.angle) * 20 + py;
        this._emitFlash(mx, my, 16, '#7dd3fc', 0.1);
        this.audio.playShot('pulse');
        this.projectiles.push({
          kind: 'pulse', owner: t, x: mx, y: my,
          vx: Math.cos(t.angle) * 560, vy: Math.sin(t.angle) * 560,
          target, speed: 560, damage: t.damage, splash: t.splash, color: t.color, life: 1.4,
        });
      } else if (t.type === 'rocket') {
        this.audio.playShot('rocket');
        this._emitFlash(t.x, t.y, 26, '#fb923c', 0.14);
        for (let s = 0; s < t.salvo; s++) {
          const spread = (s - (t.salvo - 1) / 2) * 0.42;
          const a = t.angle + spread;
          this.projectiles.push({
            kind: 'rocket', owner: t,
            x: t.x + Math.cos(a) * 14, y: t.y + Math.sin(a) * 14,
            vx: Math.cos(a) * 230, vy: Math.sin(a) * 230,
            target, speed: 340, damage: t.damage, splash: t.splash, color: '#fb923c', life: 2.8,
          });
        }
      } else if (t.type === 'grenade') {
        this.audio.playShot('grenade');
        this._emitFlash(t.x + Math.cos(t.angle) * 16, t.y + Math.sin(t.angle) * 16, 22, '#bef264', 0.14);
        this.grenades.push({
          owner: t, x0: t.x, y0: t.y, tx: target.x, ty: target.y,
          t: 0, dur: 0.52, arcH: 64, damage: t.damage, splash: t.splash,
          clusters: t.clusters, isCluster: false,
        });
      } else if (t.type === 'emp') {
        this.audio.playShot('emp');
        this._emitShockwave(t.x, t.y, '#22d3ee', t.range, 3.5);
        this._emitFlash(t.x, t.y, 44, '#22d3ee', 0.18);
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (Math.hypot(e.x - t.x, e.y - t.y) <= t.range) {
            e.slowTimer = 2.6;
            e.slowAmt = Math.max(e.slowAmt, t.slow);
            e.vulnTimer = 3.2;
            e.vulnMult = Math.max(e.vulnMult || 1, t.vuln);
            if (e.shield > 0) {
              e.shield = Math.max(0, e.shield - t.damage * 3.5);
              e.shieldRegenDelay = 3.5;
            }
            this._damageEnemy(e, t.damage, true, t, false);
          }
        }
      }
    }

    // Autonomous Weaponized Gunship Drones!
    for (const d of this.drones) {
      const h = d.home;
      d.orbitPhase += dt * 3.4;
      if (d.cooldown > 0) d.cooldown -= dt;
      if (d.rocketCd > 0) d.rocketCd -= dt;

      const tgt = this._pickTarget(h.x, h.y, h.range, h.prio);
      let goalX;
      let goalY;
      if (tgt) {
        goalX = tgt.x + Math.cos(d.orbitPhase) * 44;
        goalY = tgt.y + Math.sin(d.orbitPhase) * 44;
      } else {
        goalX = h.x + Math.cos(d.orbitPhase * 0.7) * 52;
        goalY = h.y + Math.sin(d.orbitPhase * 1.1) * 38;
      }

      const dx = goalX - d.x;
      const dy = goalY - d.y;
      d.vx += (dx * 5.2 - d.vx * 3.5) * dt;
      d.vy += (dy * 5.2 - d.vy * 3.5) * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle = tgt ? Math.atan2(tgt.y - d.y, tgt.x - d.x) : Math.atan2(d.vy, d.vx);

      if (tgt && Math.hypot(tgt.x - d.x, tgt.y - d.y) < 110) {
        if (d.cooldown <= 0) {
          d.cooldown = h.fireRate;
          this.audio.playShot('drone');
          this.beams.push({ x1: d.x, y1: d.y, x2: tgt.x, y2: tgt.y, color: '#e879f9', width: 2.2, life: 0.1 });
          this._emitFlash(d.x, d.y, 12, '#e879f9', 0.08);
          this._damageEnemy(tgt, h.damage, false, h, false);
        }
        // Lv.3+ Gunship Drones also fire micro-rockets!
        if (h.level >= 3 && d.rocketCd <= 0) {
          d.rocketCd = h.level === 4 ? 1.5 : 2.2;
          this.projectiles.push({
            kind: 'rocket', owner: h, x: d.x, y: d.y,
            vx: Math.cos(d.angle) * 240, vy: Math.sin(d.angle) * 240,
            target: tgt, speed: 370, damage: Math.round(h.damage * 1.6), splash: 54, color: '#c084fc', life: 2.0,
          });
        }
      }
    }

    // Update Projectiles (Pulse Flak & Homing Rockets)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }

      if (!this.enemies.includes(p.target)) {
        p.target = this._pickTarget(p.x, p.y, 260, 'close');
      }
      if (p.target) {
        const dx = p.target.x - p.x;
        const dy = p.target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        if (p.kind === 'rocket') {
          // Smooth curved missile steering + glowing smoke trail!
          const desiredVx = (dx / d) * p.speed;
          const desiredVy = (dy / d) * p.speed;
          p.vx += (desiredVx - p.vx) * Math.min(1, dt * 7.5);
          p.vy += (desiredVy - p.vy) * Math.min(1, dt * 7.5);
          if (Math.random() < 0.7) {
            this.particles.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 18, vy: (Math.random() - 0.5) * 18, life: 0.45, decay: 1.6, size: 3.4, color: '#fb923c' });
          }
        } else {
          p.vx = (dx / d) * p.speed;
          p.vy = (dy / d) * p.speed;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (d <= p.target.radius + 10) {
          this._explodeAt(p.x, p.y, p.damage, p.splash, p.color, p.owner, p.kind === 'rocket');
          this.projectiles.splice(i, 1);
        }
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    // Update Parabolic Cluster Grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt / g.dur;
      if (g.t >= 1) {
        this.grenades.splice(i, 1);
        this._explodeAt(g.tx, g.ty, g.damage, g.splash, '#a3e635', g.owner, !g.isCluster);
        if (!g.isCluster) {
          // Burn zone + cluster sub-grenades!
          this.burnZones.push({ x: g.tx, y: g.ty, r: g.splash * 0.68, dps: g.damage * 0.42, life: 2.8, color: '#84cc16', nuclear: false });
          for (let c = 0; c < g.clusters; c++) {
            const ang = (Math.PI * 2 * c) / g.clusters + Math.random() * 0.5;
            const dist = 34 + Math.random() * 44;
            this.grenades.push({
              owner: g.owner, x0: g.tx, y0: g.ty,
              tx: Math.max(24, Math.min(WORLD_W - 24, g.tx + Math.cos(ang) * dist)),
              ty: Math.max(24, Math.min(WORLD_H - 24, g.ty + Math.sin(ang) * dist)),
              t: 0, dur: 0.3, arcH: 30,
              damage: Math.round(g.damage * 0.48), splash: 46, clusters: 0, isCluster: true,
            });
          }
        }
      }
    }

    // Wave completion, interest, victory & Auto-Wave
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0 && this.state === 'playing') {
      this.waveActive = false;
      const bounty = waveClearBonus(this.wave);
      const interest = Math.min(60, Math.floor(this.gold * 0.05));
      this.gold += bounty + interest;
      this.score += (bounty + interest) * 12;
      const core = this.waypoints[this.waypoints.length - 1];
      this._addPopup(core.x - 40, core.y - 30, `CLEAR +${bounty}⚡ (+${interest} INT)`, '#34d399');
      this._emitShockwave(core.x, core.y, '#34d399', 80, 3);

      if (this.wave >= TARGET_WAVES && !this.endless) {
        this.autoWaveTimer = 0;
        this._updateHud();
        this._finish(true);
        return;
      }

      if (this.autoWave) {
        this.autoWaveTimer = this.wave % 5 === 4 ? 6.0 : 4.2;
      }
      this._updateHud();
    }

    if (this.autoWave && !this.waveActive && this.autoWaveTimer > 0 && this.state === 'playing') {
      const prev = Math.ceil(this.autoWaveTimer);
      this.autoWaveTimer -= dt;
      if (this.autoWaveTimer <= 0) this._sendNextWave(true);
      else if (Math.ceil(this.autoWaveTimer) !== prev) this._updateHud();
    }

    // Decay FX
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].life -= dt;
      if (this.flashes[i].life <= 0) this.flashes.splice(i, 1);
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt * 2.5;
      s.r += (s.maxR - s.r) * Math.min(1, dt * 11);
      if (s.life <= 0) this.shockwaves.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.93;
      pt.vy *= 0.93;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 26 * dt;
      pop.life -= dt * 1.45;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _spawnEnemy(kind, scale, customPos = null) {
    const def = ENEMY_DEFS[kind];
    const start = customPos || this.waypoints[0];
    this.enemies.push({
      kind,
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
      color: def.color,
      scale,
      slowTimer: 0,
      slowAmt: 0,
      vulnTimer: 0,
      vulnMult: 1,
      hitFlash: 0,
    });
  }

  _explodeAt(x, y, damage, splash, color, owner, heavy) {
    if (splash > 0) {
      this._emitShockwave(x, y, color, splash, heavy ? 4.2 : 2.4);
      this._emitFlash(x, y, splash * 0.72, color, heavy ? 0.16 : 0.1);
      this._emitBurst(x, y, color, heavy ? 22 : 10, heavy ? 230 : 145);
      if (heavy) {
        this.audio.playExplosion('med');
        this.shake = Math.max(this.shake, 5.5);
        this.craters.push({ x, y, r: 22, nuclear: false, alpha: 0.45 });
        if (this.craters.length > 55) this.craters.shift();
      } else {
        this.audio.playExplosion('small');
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
      const hit = this._pickTarget(x, y, 28, 'close');
      if (hit) this._damageEnemy(hit, damage, false, owner, false);
      this._emitBurst(x, y, color, 5, 110);
    }
  }

  _damageEnemy(e, rawDmg, pierceArmor, owner, fromNuke) {
    const idx = this.enemies.indexOf(e);
    if (idx === -1) return;
    const vuln = e.vulnTimer > 0 ? e.vulnMult : 1;
    let dmg = rawDmg * vuln;

    if (e.shield > 0) {
      e.shieldRegenDelay = 2.8;
      const absorbed = Math.min(e.shield, dmg);
      e.shield -= absorbed;
      dmg -= absorbed;
    }

    if (dmg > 0) {
      const mult = pierceArmor ? 1 : (1 - e.armor);
      e.hp -= Math.max(0.5, dmg * mult);
    }
    e.hitFlash = 1;

    if (e.hp <= 0) {
      this.enemies.splice(idx, 1);
      if (owner) owner.kills++;
      this.gold += e.reward;
      this.score += Math.round((e.reward * 18 + this.wave * 15) * (this.autoWave ? 1.15 : 1));
      const isBoss = e.kind === 'boss';

      if (isBoss) {
        this.hitstop = Math.max(this.hitstop, 0.14);
        this.shake = Math.max(this.shake, 18);
        this.screenFlashCol = '#f43f5e';
        this.screenFlash = Math.max(this.screenFlash, 0.4);
        this.audio.playExplosion('huge');
        this._emitShockwave(e.x, e.y, '#f43f5e', 170, 6);
        this._emitFlash(e.x, e.y, 120, '#fde047', 0.25);
        this._emitBurst(e.x, e.y, '#f43f5e', 42, 300);
        this._emitBurst(e.x, e.y, '#facc15', 26, 220);
      } else {
        this.audio.playExplosion('small');
        this._emitBurst(e.x, e.y, e.color, 13, 175);
        this._emitFlash(e.x, e.y, 24, e.color, 0.08);
      }

      // Hydra Splitter bursts into 3 agile mini-swarmers unless vaporized by Neon Nuke!
      if (e.split > 0 && !fromNuke) {
        for (let k = 0; k < e.split; k++) {
          this._spawnEnemy('swarmer', e.scale * 0.72, {
            x: e.x + (Math.random() - 0.5) * 18,
            y: e.y + (Math.random() - 0.5) * 18,
            wpIdx: e.wpIdx,
            progress: e.progress,
          });
        }
      }

      this._addPopup(e.x, e.y - 10, `+${e.reward}⚡`, '#facc15');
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
      ? `Command center secured! Peak chain: ${this.bestStreak}×. Save your record or push into Endless Overdrive.`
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
      const r = await fetch('/api/scores/neon-bastion-desktop', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No commanders ranked yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: this.wave };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/neon-bastion-desktop', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
      });
      if (r.ok) {
        const list = (await r.json()).scores || [];
        this.dom.lbList.innerHTML = list.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
        return;
      }
    } catch { /* ignore */ }
    this._refreshLeaderboard();
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.3 + Math.random() * 0.9);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.8 + Math.random(), size: 2 + Math.random() * 2.8, color });
    }
    if (this.particles.length > 680) this.particles.splice(0, this.particles.length - 680);
  }

  _emitShockwave(x, y, color, maxR, width = 3) {
    this.shockwaves.push({ x, y, r: 8, maxR, life: 1, color, width });
    if (this.shockwaves.length > 48) this.shockwaves.shift();
  }

  _emitFlash(x, y, r, color, life = 0.12) {
    this.flashes.push({ x, y, r, color, life, maxLife: life });
    if (this.flashes.length > 40) this.flashes.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
    if (this.popups.length > 75) this.popups.shift();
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

    // Tactical grid tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const isPath = this.pathSet.has(`${c},${r}`);
        ctx.fillStyle = isPath ? 'rgba(30, 41, 59, 0.52)' : 'rgba(9, 15, 30, 0.62)';
        ctx.strokeStyle = isPath ? 'rgba(251, 146, 60, 0.18)' : 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4, 8);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Glowing dual-tone energy highway spine
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.24)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.waypoints.forEach((wp, i) => (i === 0 ? ctx.moveTo(wp.x, wp.y) : ctx.lineTo(wp.x, wp.y)));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 12]);
    ctx.lineDashOffset = -this.time * 48;
    ctx.stroke();
    ctx.restore();

    // Scorch craters & Nuke fallout scars
    for (const cr of this.craters) {
      const g = ctx.createRadialGradient(cr.x, cr.y, 2, cr.x, cr.y, cr.r);
      g.addColorStop(0, cr.nuclear ? 'rgba(34, 211, 238, 0.35)' : 'rgba(2, 6, 15, 0.72)');
      g.addColorStop(0.55, cr.nuclear ? 'rgba(15, 23, 42, 0.78)' : 'rgba(15, 23, 42, 0.32)');
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cr.x, cr.y, cr.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active Burning Plasma / Radiation Zones
    for (const z of this.burnZones) {
      ctx.save();
      ctx.fillStyle = z.nuclear ? 'rgba(34, 211, 238, 0.14)' : 'rgba(163, 230, 53, 0.16)';
      ctx.strokeStyle = z.color;
      ctx.globalAlpha = Math.min(1, z.life);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Spawn Portal & Command Core Nexus
    const sp = this.waypoints[0];
    const core = this.waypoints[this.waypoints.length - 1];
    ctx.save();
    ctx.shadowColor = '#f43f5e';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 20 + Math.sin(this.time * 5) * 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(core.x, core.y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#040711';
    ctx.font = '900 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.lives), core.x, core.y + 0.5);
    ctx.restore();

    // Hover placement ghost & range ring (Desktop precision!)
    if (this.state === 'playing' && !this.nukeTargeting && this.hoverCell) {
      const { col, row } = this.hoverCell;
      const occupied = this.pathSet.has(`${col},${row}`) || this.towers.some((t) => t.col === col && t.row === row);
      if (!occupied) {
        const def = TOWER_DEFS[this.buildType];
        const gx = col * CELL + CELL / 2;
        const gy = row * CELL + CELL / 2;
        const ok = this.gold >= def.cost;
        ctx.save();
        ctx.fillStyle = ok ? `${def.color}18` : 'rgba(244, 63, 94, 0.14)';
        ctx.strokeStyle = ok ? def.color : '#f43f5e';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(gx, gy, def.range, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.65;
        ctx.beginPath();
        ctx.arc(gx, gy, 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Selected tower range circle
    if (this.selectedTower) {
      ctx.save();
      ctx.fillStyle = `${this.selectedTower.color}14`;
      ctx.strokeStyle = this.selectedTower.color;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(this.selectedTower.x, this.selectedTower.y, this.selectedTower.range, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Towers
    for (const t of this.towers) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#090f1d';
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      if (t.type === 'drone' || t.type === 'rocket') {
        ctx.roundRect(-21, -21, 42, 42, 9);
      } else {
        ctx.arc(0, 0, 21, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();

      ctx.rotate(t.angle);
      ctx.fillStyle = t.color;
      if (t.type === 'pulse') {
        ctx.fillRect(4 - t.recoil * 4, -7, 19, 4.5);
        ctx.fillRect(4 - t.recoil * 4, 2.5, 19, 4.5);
      } else if (t.type === 'laser') {
        ctx.fillRect(2, -3, 22, 6);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
      } else if (t.type === 'rocket') {
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(-9, -9, 18, 18);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(5, -6, 12, 4);
        ctx.fillRect(5, 2, 12, 4);
      } else if (t.type === 'grenade') {
        ctx.fillRect(2 - t.recoil * 5, -6, 18, 12);
      } else if (t.type === 'drone') {
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 2;
        ctx.strokeRect(-10, -10, 20, 20);
      } else {
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.arc(0, 0, 9 + Math.sin(this.time * 8) * 1.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // Level stars
      for (let k = 0; k < t.level; k++) {
        ctx.fillStyle = t.level === 4 ? '#f43f5e' : '#facc15';
        ctx.beginPath();
        ctx.arc(t.x - (t.level - 1) * 4.5 + k * 9, t.y + 25, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Autonomous Gunship Drones
    for (const d of this.drones) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-8, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(2, 0, 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // Enemies
    for (const e of this.enemies) {
      ctx.save();
      ctx.shadowColor = e.slowTimer > 0 ? '#22d3ee' : e.color;
      ctx.shadowBlur = e.kind === 'boss' ? 24 : 12;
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
        ctx.roundRect(e.x - e.radius * 0.85, e.y - e.radius * 0.85, e.radius * 1.7, e.radius * 1.7, 5);
      } else {
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      // Energy shield bubble
      if (e.shield > 0) {
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // HP & Shield bars
      const bw = e.radius * 2.3;
      ctx.fillStyle = 'rgba(2, 6, 15, 0.85)';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 11, bw, 4.5);
      ctx.fillStyle = e.hp / e.maxHp > 0.35 ? '#34d399' : '#f43f5e';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 11, bw * Math.max(0, e.hp / e.maxHp), 4.5);
      if (e.maxShield > 0 && e.shield > 0) {
        ctx.fillStyle = '#22d3ee';
        ctx.fillRect(e.x - bw / 2, e.y - e.radius - 15, bw * Math.max(0, e.shield / e.maxShield), 2.5);
      }
      ctx.restore();
    }

    // Beams (Helios Laser + Drone Micro-Lasers)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, b.width * 0.38);
      ctx.stroke();
    }
    ctx.restore();

    // Projectiles (Pulse Bolts & Valkyrie Rockets)
    for (const p of this.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 12;
      if (p.kind === 'rocket') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-7, -2.8, 14, 5.6);
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(-8, 0, 3.5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.fillRect(-5, -2, 10, 4);
      }
      ctx.restore();
    }

    // Arcing Parabolic Grenades
    for (const g of this.grenades) {
      const gx = g.x0 + (g.tx - g.x0) * g.t;
      const gyGround = g.y0 + (g.ty - g.y0) * g.t;
      const lift = Math.sin(g.t * Math.PI) * g.arcH;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath(); ctx.ellipse(gx, gyGround, 6, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.shadowColor = '#a3e635';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#bef264';
      ctx.beginPath();
      ctx.arc(gx, gyGround - lift, g.isCluster ? 4.2 : 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Pending Orbital Neon Nuke Lock-On Beam!
    for (const pn of this.pendingNukes) {
      const u = 1 - pn.timer / pn.maxTimer;
      ctx.save();
      ctx.strokeStyle = '#22d3ee';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 24;
      ctx.lineWidth = 4 + u * 26;
      ctx.beginPath();
      ctx.moveTo(pn.x, -40);
      ctx.lineTo(pn.x, pn.y);
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pn.x, pn.y, 120 * (1 - u) + 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Additive Flashes, Shockwaves & Explosions
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const fl of this.flashes) {
      const a = Math.max(0, fl.life / fl.maxLife);
      const rad = fl.r * (0.6 + 0.5 * (1 - a));
      const g = ctx.createRadialGradient(fl.x, fl.y, 1, fl.x, fl.y, rad);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.35, fl.color);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = a;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, rad, 0, Math.PI * 2);
      ctx.fill();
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
    ctx.restore();

    // Floating popups
    ctx.font = '800 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    // ☢ Neon Nuke Targeting Crosshair
    if (this.nukeTargeting && this.state === 'playing') {
      const nx = this.mouseWorld.x;
      const ny = this.mouseWorld.y;
      ctx.save();
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(nx, ny, 290, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(nx, ny, 28 + Math.sin(this.time * 12) * 5, 0, Math.PI * 2);
      ctx.moveTo(nx - 48, ny); ctx.lineTo(nx + 48, ny);
      ctx.moveTo(nx, ny - 48); ctx.lineTo(nx, ny + 48);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Full-screen explosion / Nuke flash overlay
    if (this.screenFlash > 0) {
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.fillStyle = this.screenFlashCol;
      ctx.globalAlpha = Math.min(0.92, this.screenFlash);
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      ctx.restore();
    }
  }

  _loop(now) {
    const rawDt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    if (this.shake > 0) this.shake = Math.max(0, this.shake - rawDt * 34);
    if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - rawDt * 2.2);

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
    } else if (this.state === 'playing') {
      const steps = this.speedMult;
      for (let i = 0; i < steps; i++) this._step(rawDt);
    } else {
      this.time += rawDt;
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__neonBastionOverdrive = new NeonBastionOverdrive();
});
