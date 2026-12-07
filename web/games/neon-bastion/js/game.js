// Neon Bastion — Phone-First Tactical Tower Defense Engine & Renderer.

import { BastionAudio } from './audio.js';
import { COLS, ROWS, CELL, WORLD_W, WORLD_H, PATH_CELLS, TOWER_DEFS, ENEMY_DEFS, buildWaveQueue, waveClearBonus } from './waves.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('neon-bastion');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:neon-bastion';
const TARGET_WAVES = 15;

class NeonBastionGame {
  constructor() {
    this.canvas = document.getElementById('td-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new BastionAudio();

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
    this.autoStreak = 0;
    this.waveActive = false;
    this.gold = 110;
    this.lives = 15;
    this.wave = 0;
    this.score = 0;
    this.kills = 0;
    this.scoreSubmitted = false;

    this.buildType = 'pulse';
    this.selectedTower = null;

    this.towers = [];
    this.enemies = [];
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.fireballs = [];
    this.shards = [];
    this.ripples = [];
    this.popups = [];
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.time = 0;
    this.toastTimer = null;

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
      btnSpeed: document.getElementById('btn-speed'),
      btnAuto: document.getElementById('btn-auto'),
      btnWave: document.getElementById('btn-wave'),
      btnMute: document.getElementById('btn-mute'),
      towerBar: document.getElementById('tower-bar'),
      selName: document.getElementById('sel-name'),
      selStats: document.getElementById('sel-stats'),
      btnUpgrade: document.getElementById('btn-upgrade'),
      btnSell: document.getElementById('btn-sell'),
      btnDeselect: document.getElementById('btn-deselect'),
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

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 8;
    this.scale = Math.min((this.viewW - pad * 2) / WORLD_W, (this.viewH - pad * 2) / WORLD_H);
    this.offsetX = (this.viewW - WORLD_W * this.scale) / 2;
    this.offsetY = (this.viewH - WORLD_H * this.scale) / 2;
  }

  _clientToCell(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    const wx = (cx - rect.left - this.offsetX) / this.scale;
    const wy = (cy - rect.top - this.offsetY) / this.scale;
    return { col: Math.floor(wx / CELL), row: Math.floor(wy / CELL) };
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
      this._sendNextWave();
    });

    this.dom.btnWave.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'playing') this._sendNextWave(false);
    });

    this.dom.btnAuto.addEventListener('click', () => {
      this.audio.unlock();
      this.autoWave = !this.autoWave;
      if (!this.autoWave) {
        this.autoStreak = 0;
        this.autoWaveTimer = 0;
        this._showToast('Auto-Wave OFF');
      } else {
        this._showToast('Auto-Wave ON (+6⚡ & +10% score streak!)');
        if (this.state === 'playing' && !this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0) {
          this.autoWaveTimer = this.wave === 0 ? 2.5 : 3.5;
        }
      }
      this._updateHud();
    });

    this.dom.btnSpeed.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : 1;
      this.dom.btnSpeed.textContent = `${this.speedMult}×`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult === 2);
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
        this.selectedTower = null;
        this._syncTowerBar();
        this._syncBuildDock();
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

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      const { col, row } = this._clientToCell(e.clientX, e.clientY);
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
        this._showToast('Build beside the glowing lane, not on it');
        return;
      }

      // Build tower on empty tile
      const def = TOWER_DEFS[this.buildType];
      if (this.gold < def.cost) {
        this._showToast(`Need ${def.cost}⚡ to build ${def.name}`);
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
        splash: def.splash,
        slow: def.slow,
        pierceArmor: def.pierceArmor,
        color: def.color,
        cooldown: 0,
        angle: 0,
        recoil: 0,
      };
      this.towers.push(tower);
      this.selectedTower = null;
      this.audio.playPlace(false);
      this._emitRipple(tower.x, tower.y, tower.color, 44);
      this._syncTowerBar();
      this._updateHud();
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
    this.gold = 110;
    this.lives = 15;
    this.wave = 0;
    this.score = 0;
    this.kills = 0;
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    this.selectedTower = null;
    this.towers = [];
    this.enemies = [];
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.fireballs = [];
    this.shards = [];
    this.ripples = [];
    this.popups = [];
    this.spawnQueue = [];
    this.dom.overlay.classList.add('hidden');
    this._syncTowerBar();
    this._updateHud();
    this._showToast('Place turrets, then tap ▶ Wave or AUTO!');
  }

  _sendNextWave(fromAuto = false) {
    if (this.spawnQueue.length > 0 && this.enemies.length > 0) {
      if (fromAuto) return;
      // Allow early wave call if at least almost finished spawning, granting +15 energy bonus
      if (this.spawnQueue.length > 4) {
        this._showToast('Wave still spawning…');
        return;
      }
      this.gold += 15;
      this.score += 100;
      this._showToast('+15⚡ Early Wave Bonus!');
    } else if (!fromAuto && this.autoWaveTimer > 0.6) {
      const earlyBonus = Math.max(6, Math.round(this.autoWaveTimer * 3) + 4);
      this.gold += earlyBonus;
      this.score += 75;
      this._showToast(`+${earlyBonus}⚡ Early Call Bonus!`);
    }

    if (fromAuto) {
      this.autoStreak++;
      if (this.wave > 0) {
        this.gold += 6;
        this._showToast(`AUTO Wave ${this.wave + 1} (+6⚡ momentum)`);
      }
    }

    this.autoWaveTimer = 0;
    this.waveActive = true;
    this.wave++;
    const next = buildWaveQueue(this.wave);
    this.spawnQueue.push(...next);
    this.spawnTimer = 0.05;
    this._updateHud();
  }

  _upgradeCost(t) {
    const def = TOWER_DEFS[t.type];
    return Math.round(def.upgradeBase * Math.pow(1.72, t.level - 1));
  }

  _upgradeSelected() {
    const t = this.selectedTower;
    if (!t || t.level >= 3) return;
    const cost = this._upgradeCost(t);
    if (this.gold < cost) {
      this._showToast(`Need ${cost}⚡ to upgrade`);
      return;
    }
    this.gold -= cost;
    t.spent += cost;
    t.level++;
    t.damage = Math.round(t.damage * 1.44);
    t.range = Math.round(t.range * 1.1);
    t.fireRate = Math.max(0.2, t.fireRate * 0.90);
    if (t.splash > 0) t.splash = Math.round(t.splash * 1.15);
    if (t.slow > 0) t.slow = Math.min(0.68, t.slow + 0.08);
    this.audio.playPlace(true);
    this._emitRipple(t.x, t.y, t.color, 58);
    this._syncTowerBar();
    this._updateHud();
  }

  _sellSelected() {
    const t = this.selectedTower;
    if (!t) return;
    const refund = Math.round(t.spent * 0.72);
    this.gold += refund;
    this.towers = this.towers.filter((x) => x.id !== t.id);
    this.selectedTower = null;
    this._addPopup(t.x, t.y, `+${refund}⚡`, '#facc15');
    this._syncTowerBar();
    this._updateHud();
  }

  _syncTowerBar() {
    const t = this.selectedTower;
    if (!t) {
      this.dom.towerBar.classList.add('hidden');
      return;
    }
    this.dom.towerBar.classList.remove('hidden');
    this.dom.selName.textContent = `${TOWER_DEFS[t.type].name} Lv.${t.level}`;
    this.dom.selStats.textContent = `DMG ${t.damage} · RNG ${t.range}`;
    if (t.level >= 3) {
      this.dom.btnUpgrade.textContent = 'MAX';
      this.dom.btnUpgrade.disabled = true;
    } else {
      const cost = this._upgradeCost(t);
      this.dom.btnUpgrade.textContent = `▲ ${cost}⚡`;
      this.dom.btnUpgrade.disabled = this.gold < cost;
    }
    this.dom.btnSell.textContent = `Sell +${Math.round(t.spent * 0.72)}⚡`;
  }

  _syncBuildDock() {
    for (const card of this.dom.buildCards) {
      const id = card.dataset.tower;
      card.classList.toggle('active', id === this.buildType);
      card.classList.toggle('cant-afford', this.gold < TOWER_DEFS[id].cost);
    }
  }

  _updateHud() {
    this.dom.hudWave.textContent = this.endless ? `${this.wave} ∞` : `${this.wave}/${TARGET_WAVES}`;
    this.dom.hudGold.textContent = `${this.gold}⚡`;
    this.dom.hudLives.textContent = `${this.lives}♥`;
    this.dom.btnAuto.classList.toggle('auto-on', this.autoWave);
    if (this.autoWave && this.autoWaveTimer > 0) {
      this.dom.btnWave.textContent = `▶ ${Math.ceil(this.autoWaveTimer)}s`;
    } else {
      this.dom.btnWave.textContent = '▶ Wave';
    }
    this._syncBuildDock();
    if (this.selectedTower) this._syncTowerBar();
  }

  _showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.toast.classList.add('hidden'), 2000);
  }

  _step(dt) {
    this.time += dt;

    // Spawn enemies
    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const item = this.spawnQueue.shift();
        this._spawnEnemy(item.kind, item.scale);
        this.spawnTimer = item.delay;
      }
    }

    // Move enemies along waypoints
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      if (e.regen > 0 && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.regen * dt);
      }

      const slowFactor = e.slowTimer > 0 ? 1 - e.slowAmt : 1;
      const move = e.speed * slowFactor * dt;
      const target = this.waypoints[e.wpIdx + 1];
      if (!target) {
        // Reached Core Nexus
        this.lives = Math.max(0, this.lives - e.coreDmg);
        this.enemies.splice(i, 1);
        this.audio.playCoreHit();
        const core = this.waypoints[this.waypoints.length - 1];
        this._emitRipple(core.x, core.y, '#fb7185', 70);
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

    // Towers aim & fire at furthest enemy in range
    for (const t of this.towers) {
      if (t.cooldown > 0) t.cooldown -= dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 6);
      if (t.cooldown > 0) continue;

      let best = null;
      for (const e of this.enemies) {
        if (Math.hypot(e.x - t.x, e.y - t.y) <= t.range) {
          if (!best || e.progress > best.progress) best = e;
        }
      }
      if (!best) continue;

      t.angle = Math.atan2(best.y - t.y, best.x - t.x);
      t.cooldown = t.fireRate;
      t.recoil = 1;
      this.audio.playShot(t.type);

      if (t.type === 'prism') {
        // Instant piercing sniper beam!
        this.beams.push({ x1: t.x, y1: t.y, x2: best.x, y2: best.y, color: t.color, life: 1 });
        this._damageEnemy(best, t.damage, true);
      } else {
        this.projectiles.push({
          x: t.x + Math.cos(t.angle) * 14,
          y: t.y + Math.sin(t.angle) * 14,
          target: best,
          speed: t.type === 'nova' ? 290 : 420,
          damage: t.damage,
          splash: t.splash,
          slow: t.slow,
          color: t.color,
          kind: t.type,
        });
      }
    }

    // Update projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!this.enemies.includes(p.target)) {
        // Retarget nearest if target already popped
        const near = this.enemies[0];
        if (!near) {
          this.projectiles.splice(i, 1);
          continue;
        }
        p.target = near;
      }
      const dx = p.target.x - p.x;
      const dy = p.target.y - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (d <= step + p.target.radius) {
        this._impactProjectile(p);
        this.projectiles.splice(i, 1);
      } else {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
      }
    }

    // Check wave completion, clear bounty, victory, and Auto-Wave countdown
    if (this.waveActive && this.spawnQueue.length === 0 && this.enemies.length === 0 && this.state === 'playing') {
      this.waveActive = false;
      const bonus = waveClearBonus(this.wave);
      this.gold += bonus;
      this.score += bonus * 10;
      const core = this.waypoints[this.waypoints.length - 1];
      this._addPopup(core.x, core.y - 26, `CLEAR +${bonus}⚡`, '#34d399');
      this._emitRipple(core.x, core.y, '#34d399', 64);

      if (this.wave >= TARGET_WAVES && !this.endless) {
        this.autoWaveTimer = 0;
        this._updateHud();
        this._finish(true);
        return;
      }

      if (this.autoWave) {
        // Slightly longer breather right before Boss waves (wave % 5 === 4)
        this.autoWaveTimer = this.wave % 5 === 4 ? 6.0 : 4.5;
      }
      this._updateHud();
    }

    if (this.autoWave && !this.waveActive && this.autoWaveTimer > 0 && this.state === 'playing') {
      const prevSec = Math.ceil(this.autoWaveTimer);
      this.autoWaveTimer -= dt;
      if (this.autoWaveTimer <= 0) {
        this._sendNextWave(true);
      } else if (Math.ceil(this.autoWaveTimer) !== prevSec) {
        this._updateHud();
      }
    }

    // Decay visual effects
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt * 5;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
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
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const fb = this.fireballs[i];
      fb.life -= fb.decay * dt;
      fb.r += (fb.maxR - fb.r) * Math.min(1, dt * 13);
      if (fb.life <= 0) this.fireballs.splice(i, 1);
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
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.5;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 10);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 24 * dt;
      pop.life -= dt * 1.7;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _spawnEnemy(kind, scale) {
    const def = ENEMY_DEFS[kind];
    const start = this.waypoints[0];
    this.enemies.push({
      kind,
      x: start.x,
      y: start.y,
      wpIdx: 0,
      progress: 0,
      hp: Math.round(def.hp * scale),
      maxHp: Math.round(def.hp * scale),
      speed: def.speed,
      reward: def.reward,
      radius: def.radius,
      armor: def.armor,
      regen: def.regen,
      coreDmg: def.coreDmg,
      color: def.color,
      slowTimer: 0,
      slowAmt: 0,
      hitFlash: 0,
    });
  }

  _impactProjectile(p) {
    if (p.splash > 0) {
      this._emitRipple(p.target.x, p.target.y, p.color, p.splash);
      this._emitBurst(p.target.x, p.target.y, p.color, 10, 140);
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        if (Math.hypot(e.x - p.target.x, e.y - p.target.y) <= p.splash) {
          if (p.slow > 0) {
            e.slowTimer = 2.4;
            e.slowAmt = Math.max(e.slowAmt, p.slow);
          }
          this._damageEnemy(e, p.damage, false);
        }
      }
    } else {
      if (p.slow > 0) {
        p.target.slowTimer = 2.4;
        p.target.slowAmt = Math.max(p.target.slowAmt, p.slow);
      }
      this._damageEnemy(p.target, p.damage, false);
    }
  }

  _damageEnemy(e, rawDmg, pierceArmor) {
    const idx = this.enemies.indexOf(e);
    if (idx === -1) return;
    const mult = pierceArmor ? 1 : (1 - e.armor);
    e.hp -= Math.max(2, rawDmg * mult);
    e.hitFlash = 1;
    if (e.hp <= 0) {
      this.enemies.splice(idx, 1);
      this.gold += e.reward;
      this.kills++;
      const scoreMult = this.autoWave ? 1.1 : 1;
      this.score += Math.round((e.reward * 15 + this.wave * 10) * scoreMult);
      this.audio.playPop(e.kind === 'boss');
      const big = e.kind === 'boss' || e.kind === 'tank';
      this.fireballs.push({ x: e.x, y: e.y, r: 6, maxR: e.kind === 'boss' ? 56 : (big ? 34 : 24), color: e.color, life: 1, decay: e.kind === 'boss' ? 2.6 : 4.2 });
      this._emitRipple(e.x, e.y, e.color, e.kind === 'boss' ? 76 : (big ? 42 : 28));
      const shardCount = e.kind === 'boss' ? 14 : (big ? 8 : 5);
      for (let s = 0; s < shardCount; s++) {
        const a = Math.random() * Math.PI * 2;
        const sp = (big ? 165 : 120) * (0.45 + Math.random() * 0.8);
        this.shards.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 6.28, vrot: (Math.random() - 0.5) * 14, size: big ? 6 : 4.5, color: e.color, life: 1, decay: 1.8 });
      }
      if (this.shards.length > 160) this.shards.splice(0, this.shards.length - 160);
      this._emitBurst(e.x, e.y, e.color, e.kind === 'boss' ? 24 : 11, e.kind === 'boss' ? 200 : 145);
      this._addPopup(e.x, e.y, `+${e.reward}⚡`, '#facc15');
      this._updateHud();
    }
  }

  _finish(victory) {
    this.state = victory ? 'victory' : 'gameover';
    trackEvent('neon-bastion', victory ? 'victory' : 'gameover', {
      score: this.score,
      sector: this.wave,
      durationMs: performance.now() - (this.runStartMs || performance.now()),
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = victory ? 'SECTOR SECURED' : 'CORE BREACHED';
    this.dom.ovTitle.textContent = victory ? 'BASTION VICTORIOUS!' : 'DEFENSE FALLEN';
    this.dom.ovDesc.textContent = victory
      ? 'You survived all 15 waves! Save your score or push into Endless mode.'
      : `Your bastion held until Wave ${this.wave}.`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statWave.textContent = String(this.wave);
    this.dom.statKills.textContent = String(this.kills);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Play Again';
    this.dom.btnEndless.classList.toggle('hidden', !victory);
    this.dom.overlay.classList.remove('hidden');
  }

  // Leaderboard API
  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/neon-bastion', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback below */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No scores yet — defend the core!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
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
      this.dom.lbList.innerHTML = result.scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${s.score}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2, size: 2 + Math.random() * 2, color });
    }
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 8, maxR, life: 1, color });
    if (this.ripples.length > 30) this.ripples.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Tactical grid tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const isPath = this.pathSet.has(`${c},${r}`);
        ctx.fillStyle = isPath ? 'rgba(30, 41, 59, 0.42)' : 'rgba(11, 18, 34, 0.52)';
        ctx.strokeStyle = isPath ? 'rgba(56, 189, 248, 0.14)' : 'rgba(148, 163, 184, 0.1)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(c * CELL + 2, r * CELL + 2, CELL - 4, CELL - 4, 8);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Glowing energy track spine along waypoints
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.waypoints.forEach((wp, i) => (i === 0 ? ctx.moveTo(wp.x, wp.y) : ctx.lineTo(wp.x, wp.y)));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.lineDashOffset = -this.time * 36;
    ctx.stroke();
    ctx.restore();

    // Spawn Portal & Core Nexus
    const sp = this.waypoints[0];
    const core = this.waypoints[this.waypoints.length - 1];
    ctx.save();
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 18 + Math.sin(this.time * 4) * 2, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(core.x, core.y, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#060a15';
    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(this.lives), core.x, core.y + 0.5);
    ctx.restore();

    // Selected tower range circle
    if (this.selectedTower) {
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

    // Towers
    for (const t of this.towers) {
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#0b1224';
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Turret barrel
      ctx.rotate(t.angle);
      ctx.fillStyle = t.color;
      ctx.fillRect(4 - t.recoil * 4, -3.5, 18, 7);
      ctx.restore();

      // Level pips
      for (let k = 0; k < t.level; k++) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(t.x - (t.level - 1) * 5 + k * 10, t.y + 24, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Beams
    for (const b of this.beams) {
      ctx.save();
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = b.life;
      ctx.lineWidth = 4 * b.life;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Projectiles
    for (const p of this.projectiles) {
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.kind === 'nova' ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Enemies
    for (const e of this.enemies) {
      ctx.save();
      ctx.shadowColor = e.slowTimer > 0 ? '#a78bfa' : e.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = e.hitFlash > 0.2 ? '#ffffff' : (e.slowTimer > 0 ? '#c4b5fd' : e.color);
      ctx.beginPath();
      if (e.kind === 'dasher') {
        ctx.moveTo(e.x, e.y - e.radius);
        ctx.lineTo(e.x + e.radius, e.y + e.radius * 0.8);
        ctx.lineTo(e.x - e.radius, e.y + e.radius * 0.8);
        ctx.closePath();
      } else if (e.kind === 'tank' || e.kind === 'boss') {
        for (let s = 0; s < 6; s++) {
          const a = (Math.PI * 2 * s) / 6 + this.time;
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
      ctx.shadowBlur = 0;

      // Crisp HP bar
      const bw = e.radius * 2.2;
      ctx.fillStyle = 'rgba(2, 6, 15, 0.8)';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 9, bw, 4);
      ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#34d399' : '#fb7185';
      ctx.fillRect(e.x - bw / 2, e.y - e.radius - 9, bw * Math.max(0, e.hp / e.maxHp), 4);
      ctx.restore();
    }

    // Localized tumbling critter hull shards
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

    // Ripples, localized critter fireballs & particles
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.65);
      ctx.lineWidth = 2 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const fb of this.fireballs) {
      const a = Math.max(0, fb.life);
      const g = ctx.createRadialGradient(fb.x, fb.y, 1, fb.x, fb.y, fb.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.3, '#fef08a');
      g.addColorStop(0.65, fb.color);
      g.addColorStop(1, 'transparent');
      ctx.globalAlpha = Math.min(1, a * 1.1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, fb.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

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

  _loop(now) {
    const rawDt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    if (this.state === 'playing') {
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
  window.__neonBastion = new NeonBastionGame();
});
