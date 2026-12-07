// Out of the Box — Keep the Mischievous Little Cats Out of the Cardboard Box!
// Phone-first tap-to-boop, lid-slam, laser-dot & neon-yarn chaos in Traceflow Arcade style.

import { CatAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const WORLD_W = 560;
const WORLD_H = 720;
const BOX_X = WORLD_W / 2;
const BOX_Y = WORLD_H / 2;
const BOX_W = 116;
const BOX_H = 102;
const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:out-of-the-box';

const CAT_TYPES = {
  sneaker: { name: 'Mochi', color: '#38bdf8', ear: '#f472b6', radius: 26, speed: 78, pounceSpeed: 315, boopsNeeded: 1, pitch: 1.05 },
  zoomies: { name: 'Zippy', color: '#f472b6', ear: '#fde047', radius: 23, speed: 138, pounceSpeed: 365, boopsNeeded: 1, pitch: 1.32 },
  chonky:  { name: 'Biscuit', color: '#fbbf24', ear: '#fb7185', radius: 33, speed: 62, pounceSpeed: 260, boopsNeeded: 2, pitch: 0.76 },
  ninja:   { name: 'Shadow', color: '#c084fc', ear: '#34d399', radius: 25, speed: 108, pounceSpeed: 375, boopsNeeded: 1, pitch: 1.18 },
};

const BOOP_WORDS = ['BOOP!', 'NOPE!', 'SHOO!', 'MRRP!', 'NOT TODAY!', 'MINE!'];

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

class OutOfTheBoxGame {
  constructor() {
    this.canvas = document.getElementById('cat-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new CatAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.state = 'title'; // 'title' | 'playing' | 'gameover'
    this.score = 0;
    this.boops = 0;
    this.hearts = 3;
    this.combo = 0;
    this.comboTimer = 0;
    this.elapsed = 0;
    this.scoreSubmitted = false;

    // Box lid slam state
    this.lidClosedTimer = 0;
    this.lidCooldown = 0;
    this.boxShake = 0;
    this.boxHappyCat = null; // brief visual when a cat sneaks inside!

    // Distraction toys
    this.laser = null; // { x, y, vx, vy, timer }
    this.laserCd = 0;
    this.yarn = null;  // { x, y, vx, vy, rot, timer }
    this.yarnCd = 0;
    this.treat = null; // { x, y, timer }
    this.treatSpawnTimer = 14;

    this.cats = [];
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.time = 0;
    this.stars = this._genStars(70);

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._renderHearts();
    this._spawnDemoCat();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudBoops: document.getElementById('hud-boops'),
      hudHearts: document.getElementById('hud-hearts'),
      hudCombo: document.getElementById('hud-combo'),
      btnMute: document.getElementById('btn-mute'),
      btnLid: document.getElementById('btn-lid'),
      btnLaser: document.getElementById('btn-laser'),
      btnYarn: document.getElementById('btn-yarn'),
      cdLid: document.getElementById('cd-lid'),
      cdLaser: document.getElementById('cd-laser'),
      cdYarn: document.getElementById('cd-yarn'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statTime: document.getElementById('stat-time'),
      statBoops: document.getElementById('stat-boops'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
    };
  }

  _genStars(n) {
    const out = [];
    let s = 777;
    const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < n; i++) out.push({ x: r(), y: r(), rad: 0.7 + r() * 1.4, a: 0.15 + r() * 0.4, sp: 0.8 + r() * 1.8, ph: r() * 6.28 });
    return out;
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
      this._startRun();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.btnLid.addEventListener('click', () => { this.audio.unlock(); this._triggerLidSlam(); });
    this.dom.btnLaser.addEventListener('click', () => { this.audio.unlock(); this._triggerLaser(); });
    this.dom.btnYarn.addEventListener('click', () => { this.audio.unlock(); this._triggerYarn(); });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (this.state !== 'playing') return;
      const pt = this._clientToWorld(e.clientX, e.clientY);
      const touchPad = e.pointerType === 'touch' ? 22 : 12;
      this._handleTap(pt.x, pt.y, touchPad);
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || this.state !== 'playing') return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === '1') { e.preventDefault(); this._triggerLidSlam(); }
      else if (k === '2') this._triggerLaser();
      else if (k === '3') this._triggerYarn();
    });
  }

  _spawnDemoCat() {
    this.cats = [this._makeCat('sneaker', 0.4)];
  }

  _startRun() {
    trackEvent('out-of-the-box', 'start');
    this.state = 'playing';
    this.score = 0;
    this.boops = 0;
    this.hearts = 3;
    this.combo = 0;
    this.comboTimer = 0;
    this.elapsed = 0;
    this.scoreSubmitted = false;
    this.lidClosedTimer = 0;
    this.lidCooldown = 0;
    this.boxShake = 0;
    this.boxHappyCat = null;
    this.laser = null;
    this.laserCd = 0;
    this.yarn = null;
    this.yarnCd = 0;
    this.treat = null;
    this.treatSpawnTimer = 15;
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.cats = [this._makeCat('sneaker', Math.random() * Math.PI * 2)];
    this._renderHearts();
    this._updateHud();
    this.dom.overlay.classList.add('hidden');
  }

  _makeCat(kind, spawnAngle) {
    const def = CAT_TYPES[kind];
    const distOut = 290;
    const x = clamp(BOX_X + Math.cos(spawnAngle) * distOut, 44, WORLD_W - 44);
    const y = clamp(BOX_Y + Math.sin(spawnAngle) * distOut, 44, WORLD_H - 44);
    return {
      kind,
      name: def.name,
      color: def.color,
      ear: def.ear,
      radius: def.radius,
      speed: def.speed,
      pounceSpeed: def.pounceSpeed,
      boopsLeft: def.boopsNeeded,
      boopsNeeded: def.boopsNeeded,
      pitch: def.pitch,
      x,
      y,
      vx: 0,
      vy: 0,
      facing: Math.atan2(BOX_Y - y, BOX_X - x),
      ai: 'stalk', // 'stalk' | 'wiggle' | 'pounce' | 'stunned' | 'zoom'
      aiTimer: 0,
      wigglePhase: 0,
      feintDir: Math.random() < 0.5 ? -1 : 1,
      zoomTimer: kind === 'zoomies' ? 1.8 : 0,
      tailPhase: Math.random() * 6.28,
      boopFlash: 0,
    };
  }

  _handleTap(wx, wy, pad) {
    // 1. Check bonus fish treat first!
    if (this.treat && Math.hypot(wx - this.treat.x, wy - this.treat.y) <= 28 + pad) {
      this.score += 250;
      this.lidCooldown = 0;
      this.laserCd = 0;
      this.yarnCd = 0;
      this.audio.playLaser();
      this._emitBurst(this.treat.x, this.treat.y, '#38bdf8', 18, 190);
      this._addPopup(this.treat.x, this.treat.y, '+250 TOYS READY!', '#38bdf8');
      this.treat = null;
      this._updateHud();
      return;
    }

    // 2. Check cats (pick closest within generous touch radius)
    let hitCat = null;
    let bestD = Infinity;
    for (const c of this.cats) {
      const d = Math.hypot(wx - c.x, wy - c.y);
      if (d <= c.radius + pad && d < bestD) {
        bestD = d;
        hitCat = c;
      }
    }
    if (hitCat) {
      this._boopCat(hitCat);
      return;
    }

    // 3. Tap the box directly to slam the lid!
    if (Math.abs(wx - BOX_X) <= BOX_W / 2 + 16 && Math.abs(wy - BOX_Y) <= BOX_H / 2 + 16) {
      this._triggerLidSlam();
      return;
    }

    // Subtle tap ripple feedback
    this._emitRipple(wx, wy, 'rgba(148, 163, 184, 0.45)', 28);
  }

  _boopCat(c) {
    const midPounce = c.ai === 'pounce' || c.ai === 'wiggle';
    c.boopFlash = 1;
    c.boopsLeft--;

    const dx = c.x - BOX_X;
    const dy = c.y - BOX_Y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;

    this.boops++;
    this.combo++;
    this.comboTimer = 2.6;

    if (c.boopsLeft > 0) {
      // Chonky cat first boop: slows & blinks!
      c.vx = nx * 165;
      c.vy = ny * 165;
      c.ai = 'stunned';
      c.aiTimer = 0.42;
      this.score += 40;
      this.audio.playMeow(c.pitch * 0.9);
      this._emitBurst(c.x, c.y, c.color, 9, 130);
      this._addPopup(c.x, c.y - 24, 'CHONK! ×1', '#fde68a');
    } else {
      // Full hilarious boop knockback!
      c.boopsLeft = c.boopsNeeded;
      const knock = midPounce ? 460 : 380;
      c.vx = nx * knock + (Math.random() - 0.5) * 90;
      c.vy = ny * knock + (Math.random() - 0.5) * 90;
      c.ai = 'stunned';
      c.aiTimer = 0.85;
      const pts = (midPounce ? 110 : 60) + Math.min(8, this.combo) * 15;
      this.score += pts;
      this.audio.playMeow(c.pitch);
      this._emitBurst(c.x, c.y, c.color, 16, 185);
      this._emitRipple(c.x, c.y, c.color, 58);
      const word = midPounce ? `DENIED! +${pts}` : `${BOOP_WORDS[this.boops % BOOP_WORDS.length]} +${pts}`;
      this._addPopup(c.x, c.y - 26, word, c.color);
    }
    this._updateHud();
  }

  _triggerLidSlam() {
    if (this.state !== 'playing' || this.lidCooldown > 0) return;
    this.lidClosedTimer = 1.45;
    this.lidCooldown = 4.6;
    this.boxShake = 7;
    this.audio.playLidSlam();
    this._emitRipple(BOX_X, BOX_Y, '#fbbf24', 95);
    this._addPopup(BOX_X, BOX_Y - 62, 'LID SLAM!', '#fbbf24');
  }

  _triggerLaser() {
    if (this.state !== 'playing' || this.laserCd > 0) return;
    const ang = Math.random() * Math.PI * 2;
    this.laser = {
      x: clamp(BOX_X + Math.cos(ang) * 210, 50, WORLD_W - 50),
      y: clamp(BOX_Y + Math.sin(ang) * 250, 50, WORLD_H - 50),
      vx: Math.cos(ang + 1.4) * 240,
      vy: Math.sin(ang + 1.4) * 240,
      timer: 3.6,
    };
    this.laserCd = 7.5;
    this.audio.playLaser();
    this._addPopup(this.laser.x, this.laser.y - 20, 'LASER DOT!', '#f472b6');
  }

  _triggerYarn() {
    if (this.state !== 'playing' || this.yarnCd > 0) return;
    const corner = [
      [85, 95], [WORLD_W - 85, 95], [85, WORLD_H - 95], [WORLD_W - 85, WORLD_H - 95],
    ][Math.floor(Math.random() * 4)];
    this.yarn = {
      x: corner[0],
      y: corner[1],
      vx: (corner[0] < BOX_X ? 1 : -1) * 145,
      vy: (corner[1] < BOX_Y ? 1 : -1) * 95,
      rot: 0,
      timer: 4.5,
    };
    this.yarnCd = 9.0;
    this.audio.playYarn();
    this._addPopup(this.yarn.x, this.yarn.y - 22, 'YARN BALL!', '#34d399');
  }

  _step(dt) {
    this.time += dt;
    this.elapsed += dt;
    this.score += Math.floor(dt * 10); // Survival ticker

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    if (this.lidClosedTimer > 0) this.lidClosedTimer = Math.max(0, this.lidClosedTimer - dt);
    if (this.lidCooldown > 0) this.lidCooldown = Math.max(0, this.lidCooldown - dt);
    if (this.laserCd > 0) this.laserCd = Math.max(0, this.laserCd - dt);
    if (this.yarnCd > 0) this.yarnCd = Math.max(0, this.yarnCd - dt);
    if (this.boxShake > 0) this.boxShake = Math.max(0, this.boxShake - dt * 24);
    if (this.boxHappyCat) {
      this.boxHappyCat.timer -= dt;
      if (this.boxHappyCat.timer <= 0) this.boxHappyCat = null;
    }

    // Escalate number of cats over time! (1 -> 2 at 12s -> 3 at 28s -> 4 at 48s)
    const desiredCats = this.elapsed < 12 ? 1 : (this.elapsed < 28 ? 2 : (this.elapsed < 48 ? 3 : 4));
    if (this.cats.length < desiredCats) {
      const pool = this.elapsed < 16 ? ['sneaker', 'zoomies'] : (this.elapsed < 32 ? ['sneaker', 'zoomies', 'chonky'] : ['sneaker', 'zoomies', 'chonky', 'ninja']);
      const kind = pool[Math.floor(Math.random() * pool.length)];
      const cat = this._makeCat(kind, Math.random() * Math.PI * 2);
      this.cats.push(cat);
      this._addPopup(cat.x, cat.y - 28, `${cat.name.toUpperCase()} JOINED!`, cat.color);
      this.audio.playMeow(cat.pitch);
    }

    // Bonus fish treat
    if (!this.treat) {
      this.treatSpawnTimer -= dt;
      if (this.treatSpawnTimer <= 0) {
        const a = Math.random() * Math.PI * 2;
        this.treat = {
          x: clamp(BOX_X + Math.cos(a) * 215, 55, WORLD_W - 55),
          y: clamp(BOX_Y + Math.sin(a) * 265, 55, WORLD_H - 55),
          timer: 7.5,
        };
        this.treatSpawnTimer = 18 + Math.random() * 8;
      }
    } else {
      this.treat.timer -= dt;
      if (this.treat.timer <= 0) this.treat = null;
    }

    // Move Laser Dot
    if (this.laser) {
      this.laser.timer -= dt;
      this.laser.x += this.laser.vx * dt;
      this.laser.y += this.laser.vy * dt;
      // Keep laser dot dancing near perimeter away from the box
      if (this.laser.x < 40 || this.laser.x > WORLD_W - 40) this.laser.vx *= -1;
      if (this.laser.y < 40 || this.laser.y > WORLD_H - 40) this.laser.vy *= -1;
      const ldx = this.laser.x - BOX_X;
      const ldy = this.laser.y - BOX_Y;
      if (Math.hypot(ldx, ldy) < 135) {
        const l = Math.hypot(ldx, ldy) || 1;
        this.laser.vx = (ldx / l) * 240;
        this.laser.vy = (ldy / l) * 240;
      }
      if (this.laser.timer <= 0) this.laser = null;
    }

    // Move Yarn Ball
    if (this.yarn) {
      this.yarn.timer -= dt;
      this.yarn.x += this.yarn.vx * dt;
      this.yarn.y += this.yarn.vy * dt;
      this.yarn.rot += dt * 7;
      if (this.yarn.x < 34 || this.yarn.x > WORLD_W - 34) this.yarn.vx *= -1;
      if (this.yarn.y < 34 || this.yarn.y > WORLD_H - 34) this.yarn.vy *= -1;
      if (this.yarn.timer <= 0) this.yarn = null;
    }

    const paceBoost = 1 + Math.min(0.55, this.elapsed * 0.006);

    // Update Cats AI & Physics
    for (const c of this.cats) {
      c.tailPhase += dt * (c.ai === 'wiggle' ? 18 : 6);
      if (c.boopFlash > 0) c.boopFlash = Math.max(0, c.boopFlash - dt * 5);

      const distraction = this.laser || this.yarn;

      if (c.ai === 'stunned') {
        c.aiTimer -= dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.vx *= 0.92;
        c.vy *= 0.92;
        if (c.aiTimer <= 0) {
          c.ai = c.kind === 'zoomies' ? 'zoom' : 'stalk';
          c.zoomTimer = 1.4;
        }
      } else if (distraction) {
        // Cats CANNOT resist chasing the Laser Dot or Yarn Ball!
        const tx = distraction.x - c.x;
        const ty = distraction.y - c.y;
        const d = Math.hypot(tx, ty) || 1;
        c.facing = Math.atan2(ty, tx);
        const sp = c.speed * 1.45;
        if (d > 24) {
          c.x += (tx / d) * sp * dt;
          c.y += (ty / d) * sp * dt;
        }
        c.ai = 'stalk';
      } else if (c.ai === 'zoom') {
        // Zoomies cat orbits wildly before snapping inward
        c.zoomTimer -= dt;
        const angToBox = Math.atan2(BOX_Y - c.y, BOX_X - c.x);
        const tangent = angToBox + c.feintDir * 1.18;
        c.facing = tangent;
        c.x += Math.cos(tangent) * c.speed * paceBoost * 1.25 * dt;
        c.y += Math.sin(tangent) * c.speed * paceBoost * 1.25 * dt;
        if (c.zoomTimer <= 0) c.ai = 'stalk';
      } else if (c.ai === 'stalk') {
        const dx = BOX_X - c.x;
        const dy = BOX_Y - c.y;
        const d = Math.hypot(dx, dy) || 1;
        let moveAng = Math.atan2(dy, dx);
        // Ninja cat weaves playfully while stalking
        if (c.kind === 'ninja') {
          moveAng += Math.sin(this.time * 4.5 + c.tailPhase) * 0.65;
        }
        c.facing = Math.atan2(dy, dx);
        c.x += Math.cos(moveAng) * c.speed * paceBoost * dt;
        c.y += Math.sin(moveAng) * c.speed * paceBoost * dt;

        // Close enough to wiggle butt & pounce!
        if (d < 155) {
          c.ai = 'wiggle';
          c.aiTimer = c.kind === 'zoomies' ? 0.5 : 0.68;
          c.wigglePhase = 0;
        }
      } else if (c.ai === 'wiggle') {
        // Adorable pre-pounce butt-wiggle telegraph!
        c.aiTimer -= dt;
        c.wigglePhase += dt * 36;
        c.facing = Math.atan2(BOX_Y - c.y, BOX_X - c.x);
        if (c.aiTimer <= 0) {
          c.ai = 'pounce';
          const sp = c.pounceSpeed * paceBoost;
          c.vx = Math.cos(c.facing) * sp;
          c.vy = Math.sin(c.facing) * sp;
          c.aiTimer = 0.85;
        }
      } else if (c.ai === 'pounce') {
        c.aiTimer -= dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        if (c.aiTimer <= 0) c.ai = 'stalk';
      }

      // Arena walls clamp
      if (c.x < c.radius + 8) { c.x = c.radius + 8; c.vx = Math.abs(c.vx) * 0.6; }
      if (c.x > WORLD_W - c.radius - 8) { c.x = WORLD_W - c.radius - 8; c.vx = -Math.abs(c.vx) * 0.6; }
      if (c.y < c.radius + 8) { c.y = c.radius + 8; c.vy = Math.abs(c.vy) * 0.6; }
      if (c.y > WORLD_H - c.radius - 8) { c.y = WORLD_H - c.radius - 8; c.vy = -Math.abs(c.vy) * 0.6; }

      // Check collision with THE BOX!
      const inBoxX = Math.abs(c.x - BOX_X) < BOX_W * 0.44;
      const inBoxY = Math.abs(c.y - BOX_Y) < BOX_H * 0.44;
      if (inBoxX && inBoxY) {
        if (this.lidClosedTimer > 0) {
          // BONK! Bounced comically off the slammed cardboard lid!
          const bAng = Math.atan2(c.y - BOX_Y, c.x - BOX_X);
          c.x = BOX_X + Math.cos(bAng) * 86;
          c.y = BOX_Y + Math.sin(bAng) * 86;
          c.vx = Math.cos(bAng) * 440;
          c.vy = Math.sin(bAng) * 440;
          c.ai = 'stunned';
          c.aiTimer = 1.05;
          this.score += 140;
          this.boxShake = 9;
          this.audio.playBonk();
          this._emitBurst(BOX_X, BOX_Y, '#fbbf24', 18, 200);
          this._addPopup(c.x, c.y - 25, 'BONK! +140', '#fbbf24');
          this._updateHud();
        } else {
          // Cat jumped inside the box!! ("IF I FITS, I SITS!")
          this._onCatInBox(c);
          if (this.state !== 'playing') return;
        }
      }
    }

    this._syncToyButtons();
    this._updateHud();
  }

  _onCatInBox(cat) {
    this.hearts--;
    this.combo = 0;
    this.boxShake = 12;
    this.boxHappyCat = { color: cat.color, ear: cat.ear, timer: 1.0 };
    this.audio.playBoxSit();
    this._renderHearts();
    this._emitBurst(BOX_X, BOX_Y, '#f472b6', 20, 180);
    this._addPopup(BOX_X, BOX_Y - 64, 'IF I FITS, I SITS! 😸', '#f472b6');

    if (this.hearts <= 0) {
      this._gameOver(cat);
      return;
    }

    // Shoo the cat back out to a random edge so play resumes!
    const a = Math.random() * Math.PI * 2;
    cat.x = clamp(BOX_X + Math.cos(a) * 280, 44, WORLD_W - 44);
    cat.y = clamp(BOX_Y + Math.sin(a) * 280, 44, WORLD_H - 44);
    cat.vx = 0;
    cat.vy = 0;
    cat.ai = 'stunned';
    cat.aiTimer = 0.9;
  }

  _gameOver(victorCat) {
    this.state = 'gameover';
    trackEvent('out-of-the-box', 'gameover', {
      score: this.score,
      sector: Math.round(this.elapsed),
      durationMs: Math.round(this.elapsed * 1000),
    });
    this.boxHappyCat = { color: victorCat.color, ear: victorCat.ear, timer: 999 };
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = `${victorCat.name.toUpperCase()} CLAIMED THE BOX`;
    this.dom.ovTitle.textContent = 'BOX CLAIMED! 😸';
    this.dom.ovDesc.textContent = `You defended the cardboard box for ${Math.round(this.elapsed)} seconds before the cats moved in.`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statTime.textContent = `${Math.round(this.elapsed)}s`;
    this.dom.statBoops.textContent = String(this.boops);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Get a New Box!';
    this.dom.overlay.classList.remove('hidden');
  }

  _renderHearts() {
    this.dom.hudHearts.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = `heart${i >= this.hearts ? ' lost' : ''}`;
      s.textContent = '📦';
      this.dom.hudHearts.appendChild(s);
    }
  }

  _syncToyButtons() {
    this.dom.btnLid.disabled = this.lidCooldown > 0;
    this.dom.cdLid.textContent = this.lidClosedTimer > 0 ? 'SHUT!' : (this.lidCooldown > 0 ? `${Math.ceil(this.lidCooldown)}s` : 'READY');

    this.dom.btnLaser.disabled = this.laserCd > 0;
    this.dom.cdLaser.textContent = this.laser ? 'ACTIVE' : (this.laserCd > 0 ? `${Math.ceil(this.laserCd)}s` : 'READY');

    this.dom.btnYarn.disabled = this.yarnCd > 0;
    this.dom.cdYarn.textContent = this.yarn ? 'ACTIVE' : (this.yarnCd > 0 ? `${Math.ceil(this.yarnCd)}s` : 'READY');
  }

  _updateHud() {
    this.dom.hudScore.textContent = String(this.score);
    this.dom.hudBoops.textContent = String(this.boops);
    if (this.combo >= 2) {
      this.dom.hudCombo.textContent = `×${this.combo}`;
      this.dom.hudCombo.classList.remove('hidden');
    } else {
      this.dom.hudCombo.classList.add('hidden');
    }
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/out-of-the-box', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No scores yet — guard that box!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: Math.min(99, Math.round(this.elapsed)) };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/out-of-the-box', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
      });
      if (r.ok) {
        const list = (await r.json()).scores || [];
        this.dom.lbList.innerHTML = list.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('');
        return;
      }
    } catch { /* ignore */ }
    this._refreshLeaderboard();
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _emitBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const sp = speed * (0.4 + Math.random() * 0.85);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.9, size: 2.2 + Math.random() * 2.4, color });
    }
    if (this.particles.length > 280) this.particles.splice(0, this.particles.length - 280);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 10, maxR, life: 1, color });
    if (this.ripples.length > 28) this.ripples.shift();
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    // Subtle stars
    for (const s of this.stars) {
      const tw = 0.65 + 0.35 * Math.sin(this.time * s.sp + s.ph);
      ctx.fillStyle = `rgba(219, 234, 254, ${s.a * tw})`;
      ctx.beginPath();
      ctx.arc(s.x * this.viewW, s.y * this.viewH, s.rad, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Cozy neon room floor boundary
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([7, 9]);
    ctx.beginPath();
    ctx.roundRect(10, 10, WORLD_W - 20, WORLD_H - 20, 22);
    ctx.stroke();
    ctx.setLineDash([]);

    // Irresistible neon aura around THE BOX
    const aura = ctx.createRadialGradient(BOX_X, BOX_Y, 20, BOX_X, BOX_Y, 155);
    aura.addColorStop(0, this.lidClosedTimer > 0 ? 'rgba(52, 211, 153, 0.18)' : 'rgba(251, 191, 36, 0.16)');
    aura.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(BOX_X, BOX_Y, 155, 0, Math.PI * 2);
    ctx.fill();

    // Draw THE CARDBOARD BOX
    this._drawBox(ctx);

    // Draw Bonus Fish Treat
    if (this.treat) {
      const bob = Math.sin(this.time * 6) * 4;
      ctx.save();
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 14;
      ctx.fillStyle = 'rgba(14, 165, 233, 0.2)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(this.treat.x, this.treat.y + bob, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = '20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🐟', this.treat.x, this.treat.y + bob + 1);
      ctx.restore();
    }

    // Draw Laser Dot distraction
    if (this.laser) {
      ctx.save();
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#ff2e63';
      ctx.beginPath();
      ctx.arc(this.laser.x, this.laser.y, 8 + Math.sin(this.time * 24) * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(this.laser.x, this.laser.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw Neon Yarn Ball distraction
    if (this.yarn) {
      ctx.save();
      ctx.translate(this.yarn.x, this.yarn.y);
      ctx.rotate(this.yarn.rot);
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Yarn criss-cross threads
      ctx.beginPath();
      ctx.arc(-4, -2, 12, -0.7, 1.3);
      ctx.moveTo(-10, 6);
      ctx.quadraticCurveTo(0, -10, 12, 4);
      ctx.stroke();
      ctx.restore();
    }

    // Ripples
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.65);
      ctx.lineWidth = 2.4 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Draw all Mischievous Cats!
    for (const c of this.cats) {
      this._drawCat(ctx, c);
    }

    // Particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Popups
    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  _drawBox(ctx) {
    const sx = this.boxShake > 0 ? (Math.random() - 0.5) * this.boxShake : 0;
    const sy = this.boxShake > 0 ? (Math.random() - 0.5) * this.boxShake : 0;
    const closed = this.lidClosedTimer > 0;
    const x = BOX_X - BOX_W / 2 + sx;
    const y = BOX_Y - BOX_H / 2 + sy;

    ctx.save();
    ctx.shadowColor = closed ? '#34d399' : '#fbbf24';
    ctx.shadowBlur = closed ? 20 : 14;

    // Open cardboard flaps sticking outward when open
    if (!closed) {
      ctx.fillStyle = 'rgba(217, 119, 6, 0.25)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      // Top flap
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x - 10, y - 22); ctx.lineTo(x + BOX_W + 10, y - 22); ctx.lineTo(x + BOX_W, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Bottom flap
      ctx.beginPath();
      ctx.moveTo(x, y + BOX_H); ctx.lineTo(x - 10, y + BOX_H + 22); ctx.lineTo(x + BOX_W + 10, y + BOX_H + 22); ctx.lineTo(x + BOX_W, y + BOX_H);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }

    // Main box interior / closed lid
    ctx.fillStyle = closed ? 'rgba(16, 185, 129, 0.28)' : 'rgba(15, 10, 20, 0.92)';
    ctx.strokeStyle = closed ? '#34d399' : '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x, y, BOX_W, BOX_H, 8);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;

    if (closed) {
      // Tape seam across closed flaps
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, BOX_Y + sy);
      ctx.lineTo(x + BOX_W, BOX_Y + sy);
      ctx.stroke();
      ctx.fillStyle = '#a7f3d0';
      ctx.font = '800 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SEALED!', BOX_X + sx, BOX_Y + sy - 14);
    } else if (this.boxHappyCat) {
      // Smug happy cat loafing inside the box!!
      ctx.fillStyle = this.boxHappyCat.color;
      ctx.beginPath();
      ctx.arc(BOX_X + sx, BOX_Y + sy + 4, 26, 0, Math.PI * 2);
      ctx.fill();
      // Ears
      ctx.beginPath();
      ctx.moveTo(BOX_X + sx - 20, BOX_Y + sy - 10);
      ctx.lineTo(BOX_X + sx - 24, BOX_Y + sy - 32);
      ctx.lineTo(BOX_X + sx - 4, BOX_Y + sy - 20);
      ctx.moveTo(BOX_X + sx + 20, BOX_Y + sy - 10);
      ctx.lineTo(BOX_X + sx + 24, BOX_Y + sy - 32);
      ctx.lineTo(BOX_X + sx + 4, BOX_Y + sy - 20);
      ctx.fill();
      // Happy closed ^ ^ eyes
      ctx.strokeStyle = '#060a15';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(BOX_X + sx - 9, BOX_Y + sy + 2, 5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(BOX_X + sx + 9, BOX_Y + sy + 2, 5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      // Stencil inside open box
      ctx.fillStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NO CATS', BOX_X + sx, BOX_Y + sy - 7);
      ctx.fillText('ALLOWED', BOX_X + sx, BOX_Y + sy + 8);
    }

    ctx.restore();
  }

  _drawCat(ctx, c) {
    const wig = c.ai === 'wiggle' ? Math.sin(c.wigglePhase) * 6 : 0;
    const stretch = c.ai === 'pounce' ? 1.18 : 1;
    const r = c.radius;

    ctx.save();
    ctx.translate(c.x + wig, c.y);

    // Animated swishing tail behind cat
    const tailBaseAng = c.facing + Math.PI;
    const wag = Math.sin(c.tailPhase) * 0.55;
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(Math.cos(tailBaseAng) * r * 0.7, Math.sin(tailBaseAng) * r * 0.7);
    ctx.quadraticCurveTo(
      Math.cos(tailBaseAng + wag) * r * 1.55,
      Math.sin(tailBaseAng + wag) * r * 1.55,
      Math.cos(tailBaseAng + wag * 1.35) * r * 1.85,
      Math.sin(tailBaseAng + wag * 1.35) * r * 1.85
    );
    ctx.stroke();

    // Glowing body/head
    ctx.shadowColor = c.color;
    ctx.shadowBlur = c.ai === 'pounce' ? 20 : 12;
    ctx.fillStyle = c.boopFlash > 0.25 ? '#ffffff' : '#0b1224';
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 3;

    ctx.save();
    ctx.scale(stretch, 1 / Math.sqrt(stretch));
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pointy cat ears
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.3, -r * 0.82);
      ctx.lineTo(s * r * 0.85, -r * 1.38);
      ctx.lineTo(s * r * 0.88, -r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner pink ear
      ctx.shadowBlur = 0;
      ctx.fillStyle = c.ear;
      ctx.beginPath();
      ctx.moveTo(s * r * 0.44, -r * 0.78);
      ctx.lineTo(s * r * 0.76, -r * 1.15);
      ctx.lineTo(s * r * 0.76, -r * 0.48);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0b1224';
    }

    // Expressive eyes looking toward target!
    ctx.shadowBlur = 0;
    const lookX = Math.cos(c.facing) * 3;
    const lookY = Math.sin(c.facing) * 3;
    if (c.ai === 'stunned') {
      // Comical X X dizzy eyes when booped!
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2.2;
      for (const s of [-1, 1]) {
        const ex = s * r * 0.34;
        const ey = -r * 0.1;
        ctx.beginPath();
        ctx.moveTo(ex - 4, ey - 4); ctx.lineTo(ex + 4, ey + 4);
        ctx.moveTo(ex + 4, ey - 4); ctx.lineTo(ex - 4, ey + 4);
        ctx.stroke();
      }
    } else {
      for (const s of [-1, 1]) {
        const ex = s * r * 0.35;
        const ey = -r * 0.1;
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#050811';
        ctx.beginPath();
        ctx.arc(ex + lookX * 0.65, ey + lookY * 0.65, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Little pink nose & whiskers
    ctx.fillStyle = c.ear;
    ctx.beginPath();
    ctx.arc(0, r * 0.14, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.3;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.5, r * 0.12); ctx.lineTo(s * r * 1.12, r * 0.02);
      ctx.moveTo(s * r * 0.5, r * 0.24); ctx.lineTo(s * r * 1.08, r * 0.32);
      ctx.stroke();
    }
    ctx.restore();

    // Telegraph "!" badge when wiggling right before pounce!
    if (c.ai === 'wiggle') {
      ctx.fillStyle = '#fb7185';
      ctx.font = '900 18px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, -r - 16);
    }

    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    if (this.state === 'playing') {
      this._step(dt);
    } else {
      this.time += dt;
      for (const c of this.cats) c.tailPhase += dt * 5;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.5;
      r.r += (r.maxR - r.r) * Math.min(1, dt * 10);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 28 * dt;
      pop.life -= dt * 1.5;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__outOfTheBox = new OutOfTheBoxGame();
});
