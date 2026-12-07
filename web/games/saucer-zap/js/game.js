// Saucer Zap — Retro-Neon Laser Gun Duck Hunt with Flying Saucers!

import { SaucerAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:saucer-zap';
const SAUCERS_PER_ROUND = 10;

const SAUCER_TYPES = {
  scout: { name: 'Scout', hp: 1, pts: 150, r: 28, speed: 165, color: '#38bdf8', dome: '#a5f3fc' },
  abductor: { name: 'Abductor', hp: 1, pts: 250, r: 26, speed: 215, color: '#f472b6', dome: '#fbcfe8' },
  cruiser: { name: 'Cruiser', hp: 2, pts: 400, r: 34, speed: 145, color: '#fb923c', dome: '#fde68a' },
  golden: { name: 'Warp UFO', hp: 1, pts: 750, r: 24, speed: 305, color: '#facc15', dome: '#fef9c3' },
};

class SaucerZapGame {
  constructor() {
    this.canvas = document.getElementById('zap-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new SaucerAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = 480;
    this.h = 640;
    this.horizonY = 500;

    this.state = 'title'; // 'title' | 'round_intro' | 'volley' | 'hound' | 'round_end' | 'gameover'
    this.round = 1;
    this.score = 0;
    this.totalZapped = 0;
    this.streak = 0;
    this.scoreSubmitted = false;
    this.runStartMs = 0;

    this.roundResults = []; // 'hit' | 'miss'
    this.launchedCount = 0;
    this.ammo = 4;
    this.maxAmmo = 4;
    this.volleyHits = 0;

    this.saucers = [];
    this.beams = [];
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.stars = this._genStars(75);

    this.aim = { x: 240, y: 260, active: false };
    this.flashAlpha = 0;
    this.shake = 0;
    this.cannonRecoil = 0;
    this.phaseTimer = 0;
    this.hound = { rise: 0, happy: true, caught: 0, label: '' };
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
      out.push({ x: r(), y: r() * 0.78, rad: 0.7 + r() * 1.5, ph: r() * 6.28, sp: 1 + r() * 2 });
    }
    return out;
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.w = Math.max(260, rect.width);
    this.h = Math.max(260, rect.height);
    this.horizonY = this.h * 0.79;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    if (!this.aim.active) {
      this.aim.x = this.w * 0.5;
      this.aim.y = this.h * 0.42;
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
      if (this.state === 'volley') {
        this._fireLaser(x, y);
      }
    });
  }

  _startRun() {
    this.round = 1;
    this.score = 0;
    this.totalZapped = 0;
    this.streak = 0;
    this.scoreSubmitted = false;
    this.runStartMs = performance.now();
    this.particles = [];
    this.ripples = [];
    this.popups = [];
    this.beams = [];
    this.saucers = [];
    this.dom.overlay.classList.add('hidden');
    trackEvent('saucer-zap', 'start');
    this._startRound(1);
  }

  _startRound(r) {
    this.round = r;
    this.roundResults = [];
    this.launchedCount = 0;
    this.saucers = [];
    this.state = 'round_intro';
    this.phaseTimer = 1.45;
    this._showBanner(`ROUND ${r}`, `ZAP ${this._quotaForRound(r)} / ${SAUCERS_PER_ROUND} SAUCERS`);
    this._updateHud();
    this._renderConsole();
  }

  _showBanner(sub, main) {
    this.dom.bannerSub.textContent = sub;
    this.dom.bannerMain.textContent = main;
    this.dom.roundBanner.classList.remove('hidden');
  }

  _hideBanner() {
    this.dom.roundBanner.classList.add('hidden');
  }

  _launchVolley() {
    const remaining = SAUCERS_PER_ROUND - this.launchedCount;
    if (remaining <= 0) {
      this._evaluateRound();
      return;
    }
    const desired = this.round === 1 ? 1 : (this.round <= 3 ? 2 : (Math.random() < 0.45 ? 3 : 2));
    const count = Math.min(remaining, desired);
    this.maxAmmo = count >= 3 ? 5 : 4;
    this.ammo = this.maxAmmo;
    this.volleyHits = 0;
    this.saucers = [];

    for (let i = 0; i < count; i++) {
      this.launchedCount++;
      const kind = this._pickSaucerKind();
      const def = SAUCER_TYPES[kind];
      const speedMult = 1 + (this.round - 1) * 0.11;
      const sx = this.w * (0.16 + Math.random() * 0.68);
      const sy = this.horizonY + 12;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const spd = def.speed * speedMult * (0.9 + Math.random() * 0.22);

      this.saucers.push({
        kind,
        x: sx,
        y: sy,
        vx: dir * spd * (0.72 + Math.random() * 0.25),
        vy: -spd * (0.65 + Math.random() * 0.28),
        r: Math.max(22, Math.min(36, def.r * Math.min(1.1, this.w / 430))),
        hp: def.hp,
        maxHp: def.hp,
        pts: def.pts,
        color: def.color,
        dome: def.dome,
        age: 0,
        maxAge: kind === 'golden' ? 3.8 : Math.max(4.4, 6.4 - this.round * 0.22),
        jukeTimer: 0.7 + Math.random() * 0.7,
        spin: Math.random() * 6.28,
        hitFlash: 0,
        escaped: false,
        dead: false,
        fallVy: 0,
        fallRot: 0,
      });
      this.audio.playLaunch(kind === 'golden');
    }

    this.state = 'volley';
    this._hideBanner();
    this._renderConsole();
  }

  _pickSaucerKind() {
    const roll = Math.random();
    if (this.round >= 2 && roll < 0.11) return 'golden';
    if (this.round >= 3 && roll < 0.34) return 'cruiser';
    if (this.round >= 2 && roll < 0.65) return 'abductor';
    return 'scout';
  }

  _fireLaser(x, y) {
    if (this.ammo <= 0) {
      this.audio.playEmpty();
      return;
    }

    this.ammo--;
    this.cannonRecoil = 1;
    this.flashAlpha = 0.22;
    this.shake = Math.max(this.shake, 4.5);
    this.audio.playLaser();

    // Twin laser beams converging from left & right bottom emitter cannons
    const lx = this.w * 0.2;
    const rx = this.w * 0.8;
    const by = this.h - 4;
    this.beams.push({ x1: lx, y1: by, x2: x, y2: y, life: 1, color: '#a3e635' });
    this.beams.push({ x1: rx, y1: by, x2: x, y2: y, life: 1, color: '#22d3ee' });
    this._emitRipple(x, y, '#bef264', 34);

    // Hit detection (generous touch radius for snappy phone feel!)
    let hitAny = false;
    for (const s of this.saucers) {
      if (s.dead || s.escaped) continue;
      const dx = (x - s.x) / (s.r * 1.48);
      const dy = (y - s.y) / (s.r * 1.15);
      if (dx * dx + dy * dy <= 1) {
        hitAny = true;
        s.hp--;
        s.hitFlash = 1;
        if (s.hp > 0) {
          // Shield cracked!
          this.audio.playShieldCrack();
          this._emitBurst(s.x, s.y, '#fb923c', 12, 170);
          this._addPopup(s.x, s.y - 24, 'SHIELD CRACKED!', '#fde047');
        } else {
          // Destroyed saucer!
          s.dead = true;
          s.fallVy = -90;
          this.volleyHits++;
          this.totalZapped++;
          this.streak++;
          const mult = Math.min(5, 1 + Math.floor(this.streak / 3));
          const pts = s.pts * mult;
          this.score += pts;
          this.roundResults.push('hit');
          this.shake = Math.max(this.shake, s.kind === 'golden' ? 12 : 8);
          this.audio.playExplode(this.streak, s.kind === 'golden');
          this._emitBurst(s.x, s.y, s.color, s.kind === 'golden' ? 28 : 18, s.kind === 'golden' ? 260 : 210);
          this._emitRipple(s.x, s.y, s.color, s.r * 2.5);
          const tag = s.kind === 'golden' ? `WARP +${pts}!` : (mult > 1 ? `+${pts} ×${mult}` : `+${pts}`);
          this._addPopup(s.x, s.y - 18, tag, s.kind === 'golden' ? '#facc15' : '#bef264');

          if (s.kind === 'golden') {
            this.ammo = this.maxAmmo;
            this._addPopup(s.x, s.y - 40, 'CELLS RECHARGED!', '#38bdf8');
          }
        }
        break;
      }
    }

    if (!hitAny) {
      this.streak = 0;
      this._emitBurst(x, y, '#64748b', 5, 70);
    }

    // If out of ammo while saucers are still alive, they immediately warp out!
    const alive = this.saucers.filter((s) => !s.dead && !s.escaped);
    if (this.ammo === 0 && alive.length > 0) {
      for (const s of alive) {
        s.escaped = true;
        this.roundResults.push('miss');
      }
    }

    this._updateHud();
    this._renderConsole();
  }

  _enterHoundPhase() {
    this.state = 'hound';
    this.phaseTimer = 1.25;
    this.hound.rise = 0;
    this.hound.happy = this.volleyHits > 0;
    this.hound.caught = this.volleyHits;
    this.hound.label = this.volleyHits >= 3
      ? 'TRIPLE ZAP!'
      : (this.volleyHits === 2 ? 'DOUBLE ZAP!' : (this.volleyHits === 1 ? 'GOT ONE!' : 'WARPED AWAY!'));
    this.audio.playHound(this.hound.happy);
  }

  _evaluateRound() {
    const hits = this.roundResults.filter((r) => r === 'hit').length;
    const quota = this._quotaForRound(this.round);
    if (hits >= quota) {
      const perfect = hits === SAUCERS_PER_ROUND;
      const bonus = perfect ? 1000 : hits * 50;
      this.score += bonus;
      this.audio.playRoundClear(perfect);
      this.state = 'round_end';
      this.phaseTimer = 1.9;
      this._showBanner(
        perfect ? `PERFECT ${hits}/10! +${bonus}` : `ROUND ${this.round} CLEARED (${hits}/10)`,
        perfect ? 'LASER ACE!' : `NEXT ROUND +${bonus}`
      );
      this._updateHud();
    } else {
      this._gameOver(hits, quota);
    }
  }

  _gameOver(hits, quota) {
    this.state = 'gameover';
    this._hideBanner();
    trackEvent('saucer-zap', 'gameover', {
      score: this.score,
      sector: this.round,
      durationMs: performance.now() - this.runStartMs,
    });
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = `ROUND ${this.round} · MISSED QUOTA (${hits}/${quota})`;
    this.dom.ovTitle.textContent = 'INVASION ESCAPED!';
    this.dom.ovDesc.textContent = `You blasted ${this.totalZapped} saucers across ${this.round} round${this.round === 1 ? '' : 's'}.`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statRound.textContent = String(this.round);
    this.dom.statZapped.textContent = String(this.totalZapped);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Hunt Again';
    this.dom.overlay.classList.remove('hidden');
  }

  _updateHud() {
    this.dom.hudRound.textContent = String(this.round);
    this.dom.hudScore.textContent = this.score.toLocaleString();
    const mult = Math.min(5, 1 + Math.floor(this.streak / 3));
    if (this.streak >= 3) {
      this.dom.hudStreak.textContent = `×${mult} STREAK (${this.streak})`;
      this.dom.hudStreak.classList.remove('hidden');
    } else {
      this.dom.hudStreak.classList.add('hidden');
    }
  }

  _renderConsole() {
    this.dom.ammoCells.innerHTML = '';
    for (let i = 0; i < this.maxAmmo; i++) {
      const div = document.createElement('div');
      div.className = `ammo-cell${i >= this.ammo ? ' spent' : ''}`;
      this.dom.ammoCells.appendChild(div);
    }

    const quota = this._quotaForRound(this.round);
    this.dom.quotaLbl.textContent = `NEED ${quota}/${SAUCERS_PER_ROUND}`;
    this.dom.hitPips.innerHTML = '';
    for (let i = 0; i < SAUCERS_PER_ROUND; i++) {
      const pip = document.createElement('div');
      const res = this.roundResults[i];
      pip.className = `hit-pip${res === 'hit' ? ' hit' : (res === 'miss' ? ' miss' : '')}${i === quota - 1 ? ' quota-mark' : ''}`;
      this.dom.hitPips.appendChild(pip);
    }
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/saucer-zap', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No hunters logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: this.round };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/saucer-zap', {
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
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.8 + Math.random(), size: 2.2 + Math.random() * 2.8, color });
    }
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  }

  _emitRipple(x, y, color, maxR) {
    this.ripples.push({ x, y, r: 6, maxR, life: 1, color });
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _update(dt) {
    this.time += dt;
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.8);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);
    if (this.cannonRecoil > 0) this.cannonRecoil = Math.max(0, this.cannonRecoil - dt * 7);

    if (this.state === 'round_intro') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) this._launchVolley();
    } else if (this.state === 'round_end') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) this._startRound(this.round + 1);
    } else if (this.state === 'hound') {
      this.phaseTimer -= dt;
      const t = 1 - Math.max(0, this.phaseTimer / 1.25);
      this.hound.rise = t < 0.25 ? t / 0.25 : (t > 0.78 ? (1 - t) / 0.22 : 1);
      if (this.phaseTimer <= 0) this._launchVolley();
    } else if (this.state === 'volley') {
      let activeLeft = 0;
      for (const s of this.saucers) {
        s.spin += dt * 6;
        if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt * 6);

        if (s.dead) {
          s.fallVy += 640 * dt;
          s.y += s.fallVy * dt;
          s.fallRot += dt * 8;
          if (s.y < this.horizonY + 36) activeLeft++;
          continue;
        }

        if (s.escaped) {
          // Warp straight upward out of sky!
          s.vy -= 920 * dt;
          s.y += s.vy * dt;
          if (s.y > -60) activeLeft++;
          continue;
        }

        activeLeft++;
        s.age += dt;
        if (s.age >= s.maxAge) {
          s.escaped = true;
          this.streak = 0;
          this.roundResults.push('miss');
          this._addPopup(s.x, Math.max(60, s.y), 'ESCAPED!', '#fb7185');
          this._updateHud();
          this._renderConsole();
          continue;
        }

        // Saucer flight physics
        if (s.kind === 'abductor') {
          s.jukeTimer -= dt;
          if (s.jukeTimer <= 0) {
            s.jukeTimer = 0.5 + Math.random() * 0.55;
            s.vx = -s.vx * (0.9 + Math.random() * 0.3);
            s.vy = (Math.random() - 0.5) * 260;
          }
        } else {
          s.vy += Math.sin(this.time * 4 + s.spin) * 140 * dt;
        }

        s.x += s.vx * dt;
        s.y += s.vy * dt;

        // Bounce cleanly off left/right/top/horizon sky bounds
        const pad = s.r + 12;
        if (s.x < pad) { s.x = pad; s.vx = Math.abs(s.vx); }
        else if (s.x > this.w - pad) { s.x = this.w - pad; s.vx = -Math.abs(s.vx); }
        if (s.y < pad + 12) { s.y = pad + 12; s.vy = Math.abs(s.vy) * 0.85; }
        else if (s.y > this.horizonY - s.r - 12 && s.age > 0.45) {
          s.y = this.horizonY - s.r - 12;
          s.vy = -Math.abs(s.vy) * 0.9 - 45;
        }
      }

      if (activeLeft === 0) {
        this._enterHoundPhase();
      }
    }

    // FX decay
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt * 6.5;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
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
      pt.vy = pt.vy * 0.95 + 140 * dt;
      pt.life -= pt.decay * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 32 * dt;
      pop.life -= dt * 1.3;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }
  }

  _drawSaucer(ctx, s) {
    ctx.save();
    ctx.translate(s.x, s.y);
    if (s.dead) ctx.rotate(s.fallRot);
    else ctx.rotate(Math.max(-0.26, Math.min(0.26, s.vx * 0.0009)));

    const col = s.hitFlash > 0.2 ? '#ffffff' : s.color;
    ctx.shadowColor = col;
    ctx.shadowBlur = s.kind === 'golden' ? 22 : 14;

    // Warp trail if escaping or golden
    if (s.escaped || s.kind === 'golden') {
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-s.vx * 0.08, -s.vy * 0.08);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Glass cockpit dome
    ctx.fillStyle = s.dome;
    ctx.beginPath();
    ctx.ellipse(0, -s.r * 0.2, s.r * 0.5, s.r * 0.36, 0, Math.PI, 0);
    ctx.fill();

    // Main metallic saucer hull
    ctx.fillStyle = '#0b1224';
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, s.r, s.r * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Spinning perimeter UFO lights
    for (let k = -2; k <= 2; k++) {
      const lx = k * (s.r * 0.34);
      const blink = Math.sin(s.spin * 2 + k) > 0;
      ctx.fillStyle = blink ? '#ffffff' : col;
      ctx.beginPath();
      ctx.arc(lx, 0, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Armored shield ring for 2-HP Cruiser
    if (s.hp > 1) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.ellipse(0, -2, s.r * 1.18, s.r * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  _drawHound(ctx) {
    if (this.state !== 'hound' || this.hound.rise <= 0.01) return;
    const cx = this.w * 0.5;
    const baseY = this.horizonY + 26 - this.hound.rise * 62;
    ctx.save();
    ctx.translate(cx, baseY);
    const col = this.hound.happy ? '#a3e635' : '#fb7185';
    ctx.shadowColor = col;
    ctx.shadowBlur = 16;

    // Cyber-Hound holographic head & ears
    ctx.fillStyle = '#090f1d';
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-22, -8); ctx.lineTo(-30, -34); ctx.lineTo(-8, -22);
    ctx.moveTo(22, -8); ctx.lineTo(30, -34); ctx.lineTo(8, -22);
    ctx.fill(); ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(-24, -22, 48, 40, 14);
    ctx.fill(); ctx.stroke();

    // Visor eyes
    ctx.fillStyle = col;
    ctx.fillRect(-14, -10, 10, 5);
    ctx.fillRect(4, -10, 10, 5);

    // Grin or laugh
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (this.hound.happy) ctx.arc(0, 2, 9, 0.15, Math.PI - 0.15);
    else { ctx.moveTo(-8, 6); ctx.lineTo(0, 2); ctx.lineTo(8, 6); }
    ctx.stroke();

    // Caught mini-saucers floating above paws!
    for (let i = 0; i < this.hound.caught; i++) {
      const ox = (i - (this.hound.caught - 1) / 2) * 32;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(ox, -42, 11, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.shadowBlur = 0;
    ctx.fillStyle = col;
    ctx.font = '800 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.hound.label, 0, -56);
    ctx.restore();
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const sx = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(sx, sy);

    // Synthwave twilight sky
    const sky = ctx.createLinearGradient(0, 0, 0, this.horizonY);
    sky.addColorStop(0, '#050814');
    sky.addColorStop(0.65, '#111133');
    sky.addColorStop(1, '#2a1147');
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, this.w + 40, this.h + 40);

    // Twinkling stars
    for (const st of this.stars) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(this.time * st.sp + st.ph));
      ctx.fillStyle = `rgba(224, 242, 254, ${a})`;
      ctx.beginPath();
      ctx.arc(st.x * this.w, st.y * this.horizonY, st.rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Retro neon sun behind mountains
    const sunR = Math.min(82, this.w * 0.16);
    const sunG = ctx.createLinearGradient(0, this.horizonY - sunR * 1.4, 0, this.horizonY);
    sunG.addColorStop(0, 'rgba(250, 204, 21, 0.55)');
    sunG.addColorStop(1, 'rgba(244, 114, 182, 0.35)');
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(this.w * 0.5, this.horizonY - sunR * 0.25, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Saucers flying in the sky (behind ridge when launching/falling!)
    for (const s of this.saucers) {
      this._drawSaucer(ctx, s);
    }

    // Cyber-Hound mascot rising behind ridge
    this._drawHound(ctx);

    // Foreground neon mountain ridge & cyber skyline
    ctx.fillStyle = '#070b17';
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-10, this.h + 10);
    ctx.lineTo(-10, this.horizonY + 8);
    ctx.lineTo(this.w * 0.14, this.horizonY - 22);
    ctx.lineTo(this.w * 0.3, this.horizonY + 6);
    ctx.lineTo(this.w * 0.5, this.horizonY - 14);
    ctx.lineTo(this.w * 0.72, this.horizonY + 8);
    ctx.lineTo(this.w * 0.88, this.horizonY - 24);
    ctx.lineTo(this.w + 10, this.horizonY + 4);
    ctx.lineTo(this.w + 10, this.h + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Perspective synth grid on ground below horizon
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

    // Twin laser cannons at bottom corners
    const cannonY = this.h - 10 + this.cannonRecoil * 7;
    [this.w * 0.2, this.w * 0.8].forEach((cx) => {
      const ang = Math.atan2(this.aim.y - cannonY, this.aim.x - cx);
      ctx.save();
      ctx.translate(cx, cannonY);
      ctx.rotate(ang);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.fillRect(0, -6, 30, 12);
      ctx.strokeRect(0, -6, 30, 12);
      ctx.fillStyle = '#bef264';
      ctx.fillRect(24, -3, 8, 6);
      ctx.restore();
    });

    // Active Laser Beams
    for (const b of this.beams) {
      ctx.save();
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = b.life;
      ctx.lineWidth = 5 * b.life;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * b.life;
      ctx.stroke();
      ctx.restore();
    }

    // Ripples & particles
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.75);
      ctx.lineWidth = 2.4 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Floating score popups
    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const pop of this.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;

    // Reticle crosshair (when playing)
    if (this.state === 'volley' && this.aim.active) {
      ctx.save();
      ctx.strokeStyle = 'rgba(190, 242, 100, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(this.aim.x, this.aim.y, 16, 0, Math.PI * 2);
      ctx.moveTo(this.aim.x - 24, this.aim.y); ctx.lineTo(this.aim.x - 10, this.aim.y);
      ctx.moveTo(this.aim.x + 10, this.aim.y); ctx.lineTo(this.aim.x + 24, this.aim.y);
      ctx.moveTo(this.aim.x, this.aim.y - 24); ctx.lineTo(this.aim.x, this.aim.y - 10);
      ctx.moveTo(this.aim.x, this.aim.y + 10); ctx.lineTo(this.aim.x, this.aim.y + 24);
      ctx.stroke();
      ctx.restore();
    }

    // Muzzle sky flash
    if (this.flashAlpha > 0) {
      ctx.fillStyle = `rgba(190, 242, 100, ${this.flashAlpha})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this._update(dt);
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__saucerZap = new SaucerZapGame();
});
