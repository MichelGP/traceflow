// Pulse Snake — Phone-First Interpolated Neon Serpent Game.

import { SnakeAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const COLS = 18;
const ROWS = 22;
const CELL = 32;
const WORLD_W = COLS * CELL; // 576
const WORLD_H = ROWS * CELL; // 704
const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:pulse-snake';
const LOCAL_BEST_KEY = 'traceflow-arcade:best:pulse-snake';

const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

class PulseSnakeGame {
  constructor() {
    this.canvas = document.getElementById('snk-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new SnakeAudio();

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
    this.warpWalls = true;
    this.score = 0;
    this.best = this._loadBest();
    this.eaten = 0;
    this.scoreSubmitted = false;

    this.snake = [];
    this.prevSnake = [];
    this.dir = DIRS.up;
    this.turnQueue = [];
    this.food = { x: 9, y: 6 };
    this.bonus = null; // { x, y, timer, maxTimer }
    this.pulses = []; // glowing energy pulses traveling down the snake spine
    this.particles = [];
    this.popups = [];

    this.tickAccum = 0;
    this.time = 0;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._resize();
    this._initDemoBoard();
    this._refreshLeaderboard();

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      hudScore: document.getElementById('hud-score'),
      hudLen: document.getElementById('hud-len'),
      hudMode: document.getElementById('hud-mode'),
      btnPause: document.getElementById('btn-pause'),
      btnMute: document.getElementById('btn-mute'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      modePicker: document.getElementById('mode-picker'),
      pickWarp: document.getElementById('pick-warp'),
      pickClassic: document.getElementById('pick-classic'),
      ovStats: document.getElementById('ov-stats'),
      statScore: document.getElementById('stat-score'),
      statLen: document.getElementById('stat-len'),
      statBest: document.getElementById('stat-best'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      dpBtns: Array.from(document.querySelectorAll('.dp-btn')),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.viewW = Math.max(220, rect.width);
    this.viewH = Math.max(220, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 10;
    this.scale = Math.min((this.viewW - pad * 2) / WORLD_W, (this.viewH - pad * 2) / WORLD_H);
    this.offsetX = (this.viewW - WORLD_W * this.scale) / 2;
    this.offsetY = (this.viewH - WORLD_H * this.scale) / 2;
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    this.dom.pickWarp.addEventListener('click', () => {
      this.warpWalls = true;
      this.dom.pickWarp.classList.add('active');
      this.dom.pickClassic.classList.remove('active');
      this.dom.hudMode.textContent = 'WARP';
    });

    this.dom.pickClassic.addEventListener('click', () => {
      this.warpWalls = false;
      this.dom.pickClassic.classList.add('active');
      this.dom.pickWarp.classList.remove('active');
      this.dom.hudMode.textContent = 'CLASSIC';
    });

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'paused') {
        this.state = 'playing';
        this.dom.overlay.classList.add('hidden');
      } else {
        this._startRun();
      }
    });

    this.dom.btnPause.addEventListener('click', () => {
      this.audio.unlock();
      if (this.state === 'playing') {
        this.state = 'paused';
        this.dom.ovKicker.textContent = 'PAUSED';
        this.dom.ovTitle.textContent = 'PULSE SNAKE';
        this.dom.ovDesc.textContent = 'Tap Resume to keep gliding.';
        this.dom.modePicker.classList.add('hidden');
        this.dom.ovStats.classList.add('hidden');
        this.dom.scoreForm.classList.add('hidden');
        this.dom.lbBox.classList.add('hidden');
        this.dom.btnStart.textContent = 'Resume';
        this.dom.overlay.classList.remove('hidden');
      } else if (this.state === 'paused') {
        this.state = 'playing';
        this.dom.overlay.classList.add('hidden');
      }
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

    // D-pad buttons
    for (const btn of this.dom.dpBtns) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.audio.unlock();
        this._queueDir(DIRS[btn.dataset.dir]);
      });
    }

    // Silky swipe-anywhere on canvas (22px threshold, continuous re-anchoring!)
    let swipeX = 0;
    let swipeY = 0;
    let swiping = false;
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      swiping = true;
      swipeX = e.clientX;
      swipeY = e.clientY;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!swiping || this.state !== 'playing') return;
      const dx = e.clientX - swipeX;
      const dy = e.clientY - swipeY;
      if (Math.hypot(dx, dy) < 22) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        this._queueDir(dx > 0 ? DIRS.right : DIRS.left);
      } else {
        this._queueDir(dy > 0 ? DIRS.down : DIRS.up);
      }
      swipeX = e.clientX;
      swipeY = e.clientY;
    });
    const endSwipe = () => { swiping = false; };
    this.canvas.addEventListener('pointerup', endSwipe);
    this.canvas.addEventListener('pointercancel', endSwipe);

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      this.audio.unlock();
      const k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') { e.preventDefault(); this._queueDir(DIRS.up); }
      else if (k === 'arrowdown' || k === 's') { e.preventDefault(); this._queueDir(DIRS.down); }
      else if (k === 'arrowleft' || k === 'a') { e.preventDefault(); this._queueDir(DIRS.left); }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); this._queueDir(DIRS.right); }
      else if (k === 'm') {
        this.audio.setMuted(!this.audio.muted);
        this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
      }
    });
  }

  _queueDir(nextDir) {
    if (!nextDir || this.state !== 'playing') return;
    const ref = this.turnQueue.length > 0 ? this.turnQueue[this.turnQueue.length - 1] : this.dir;
    // Prevent 180-degree self-reversal or duplicate consecutive entries
    if (nextDir.x === -ref.x && nextDir.y === -ref.y) return;
    if (nextDir.x === ref.x && nextDir.y === ref.y) return;
    if (this.turnQueue.length < 2) {
      this.turnQueue.push(nextDir);
    } else {
      this.turnQueue[1] = nextDir;
    }
  }

  _initDemoBoard() {
    this.snake = [
      { x: 9, y: 12 }, { x: 9, y: 13 }, { x: 9, y: 14 }, { x: 9, y: 15 },
    ];
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    this.food = { x: 9, y: 7 };
  }

  _startRun() {
    this.runStartMs = performance.now();
    trackEvent('pulse-snake', 'start');
    this.score = 0;
    this.eaten = 0;
    this.scoreSubmitted = false;
    this.dir = DIRS.up;
    this.turnQueue = [];
    this.snake = [
      { x: 9, y: 13 }, { x: 9, y: 14 }, { x: 9, y: 15 }, { x: 9, y: 16 },
    ];
    this.prevSnake = this.snake.map((s) => ({ ...s }));
    this.bonus = null;
    this.pulses = [];
    this.particles = [];
    this.popups = [];
    this.tickAccum = 0;
    this._spawnFood();
    this._updateHud();
    this.dom.overlay.classList.add('hidden');
    this.state = 'playing';
  }

  _tickDuration() {
    // Starts crisp and approachable (0.145s), smoothly accelerates to 0.072s
    return Math.max(0.072, 0.145 - this.eaten * 0.0022);
  }

  _spawnFood() {
    const occupied = new Set(this.snake.map((s) => `${s.x},${s.y}`));
    if (this.bonus) occupied.add(`${this.bonus.x},${this.bonus.y}`);
    const open = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!occupied.has(`${x},${y}`)) open.push({ x, y });
      }
    }
    if (open.length === 0) return;
    this.food = open[Math.floor(Math.random() * open.length)];
  }

  _spawnBonus() {
    const occupied = new Set(this.snake.map((s) => `${s.x},${s.y}`));
    occupied.add(`${this.food.x},${this.food.y}`);
    const open = [];
    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        if (!occupied.has(`${x},${y}`)) open.push({ x, y });
      }
    }
    if (open.length === 0) return;
    const pt = open[Math.floor(Math.random() * open.length)];
    this.bonus = { x: pt.x, y: pt.y, timer: 6.5, maxTimer: 6.5 };
  }

  _stepTick() {
    if (this.turnQueue.length > 0) {
      const next = this.turnQueue.shift();
      if (!(next.x === -this.dir.x && next.y === -this.dir.y)) {
        this.dir = next;
        this.audio.playTurn();
      }
    }

    this.prevSnake = this.snake.map((s) => ({ ...s }));
    let nx = this.snake[0].x + this.dir.x;
    let ny = this.snake[0].y + this.dir.y;

    if (this.warpWalls) {
      nx = (nx + COLS) % COLS;
      ny = (ny + ROWS) % ROWS;
    } else if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
      this._gameOver();
      return;
    }

    const willEatFood = nx === this.food.x && ny === this.food.y;
    const willEatBonus = this.bonus && nx === this.bonus.x && ny === this.bonus.y;
    const growing = willEatFood || willEatBonus;

    // Self-collision check (tail vacates unless growing)
    const checkLen = growing ? this.snake.length : this.snake.length - 1;
    for (let i = 0; i < checkLen; i++) {
      if (this.snake[i].x === nx && this.snake[i].y === ny) {
        this._gameOver();
        return;
      }
    }

    this.snake.unshift({ x: nx, y: ny });
    if (!growing) {
      this.snake.pop();
    } else {
      // Pad prevSnake so newly added tail segment interpolates cleanly
      this.prevSnake.push({ ...this.prevSnake[this.prevSnake.length - 1] });
    }

    const cx = nx * CELL + CELL / 2;
    const cy = ny * CELL + CELL / 2;

    if (willEatFood) {
      this.eaten++;
      const pts = 100 + Math.floor(this.snake.length / 4) * 20;
      this.score += pts;
      this.pulses.push({ pos: 0, color: '#38bdf8' });
      this.audio.playEat(this.eaten, false);
      this._emitBurst(cx, cy, '#38bdf8', 14, 150);
      this._addPopup(cx, cy, `+${pts}`, '#38bdf8');
      this._spawnFood();
      if (this.eaten % 4 === 0 && !this.bonus) {
        this._spawnBonus();
      }
      this._updateHud();
    }

    if (willEatBonus) {
      const pts = 300;
      this.score += pts;
      this.bonus = null;
      this.pulses.push({ pos: 0, color: '#facc15' });
      this.audio.playEat(this.eaten, true);
      this._emitBurst(cx, cy, '#facc15', 22, 195);
      this._addPopup(cx, cy, '+300 OVERDRIVE!', '#facc15');
      this._updateHud();
    }
  }

  _gameOver() {
    this.state = 'gameover';
    trackEvent('pulse-snake', 'gameover', {
      score: this.score,
      sector: this.snake.length,
      durationMs: performance.now() - (this.runStartMs || performance.now()),
    });
    this.audio.playCrash();
    const head = this.snake[0];
    this._emitBurst(head.x * CELL + CELL / 2, head.y * CELL + CELL / 2, '#fb7185', 24, 210);
    if (this.score > this.best) {
      this.best = this.score;
      this._saveBest(this.best);
    }
    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = this.warpWalls ? 'WARP WALLS RUN' : 'CLASSIC WALLS RUN';
    this.dom.ovTitle.textContent = 'SIGNAL SEVERED';
    this.dom.ovDesc.textContent = `You grew to ${this.snake.length} segments!`;
    this.dom.statScore.textContent = String(this.score);
    this.dom.statLen.textContent = String(this.snake.length);
    this.dom.statBest.textContent = String(this.best);
    this.dom.modePicker.classList.remove('hidden');
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.toggle('hidden', this.score <= 0 || this.scoreSubmitted);
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Play Again';
    this.dom.overlay.classList.remove('hidden');
  }

  _updateHud() {
    this.dom.hudScore.textContent = String(this.score);
    this.dom.hudLen.textContent = String(this.snake.length);
  }

  _loadBest() {
    try { return Number(localStorage.getItem(LOCAL_BEST_KEY) || 0) || 0; } catch { return 0; }
  }

  _saveBest(v) {
    try { localStorage.setItem(LOCAL_BEST_KEY, String(v)); } catch { /* ignore */ }
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/pulse-snake', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No scores yet — set the pace!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.score, sector: this.snake.length };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/pulse-snake', {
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
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 2.1, size: 2 + Math.random() * 2.5, color });
    }
    if (this.particles.length > 260) this.particles.splice(0, this.particles.length - 260);
  }

  _addPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 1 });
  }

  _render(interp) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Arena board & faint neon grid
    ctx.fillStyle = 'rgba(7, 13, 24, 0.85)';
    ctx.beginPath();
    ctx.roundRect(0, 0, WORLD_W, WORLD_H, 14);
    ctx.fill();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 1; x < COLS; x++) {
      ctx.beginPath(); ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, WORLD_H); ctx.stroke();
    }
    for (let y = 1; y < ROWS; y++) {
      ctx.beginPath(); ctx.moveTo(0, y * CELL); ctx.lineTo(WORLD_W, y * CELL); ctx.stroke();
    }

    // Border (dashed cyan for Warp Walls, solid coral for Classic Walls)
    ctx.save();
    ctx.strokeStyle = this.warpWalls ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 113, 133, 0.72)';
    ctx.lineWidth = 2.5;
    if (this.warpWalls) ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.roundRect(1, 1, WORLD_W - 2, WORLD_H - 2, 14);
    ctx.stroke();
    ctx.restore();

    // Food orb
    const fx = this.food.x * CELL + CELL / 2;
    const fy = this.food.y * CELL + CELL / 2;
    const fPulse = 1 + Math.sin(this.time * 6) * 0.14;
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(fx, fy, 9 * fPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(fx, fy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Golden Overdrive Bonus Orb
    if (this.bonus) {
      const bx = this.bonus.x * CELL + CELL / 2;
      const by = this.bonus.y * CELL + CELL / 2;
      const frac = Math.max(0, this.bonus.timer / this.bonus.maxTimer);
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, 14, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.stroke();
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(bx, by, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Smoothly interpolated glowing snake segments (tail -> head)
    const len = this.snake.length;
    for (let i = len - 1; i >= 0; i--) {
      const cur = this.snake[i];
      const prev = this.prevSnake[i] || cur;
      // Don't interpolate across wrap teleport seams
      const wrapped = Math.abs(cur.x - prev.x) > 1 || Math.abs(cur.y - prev.y) > 1;
      const gx = wrapped ? cur.x : prev.x + (cur.x - prev.x) * interp;
      const gy = wrapped ? cur.y : prev.y + (cur.y - prev.y) * interp;
      const px = gx * CELL + CELL / 2;
      const py = gy * CELL + CELL / 2;

      const t = 1 - i / Math.max(1, len);
      let radius = (CELL * 0.34) + t * (CELL * 0.13);
      let color = `hsl(${158 + (1 - t) * 42}, 86%, ${52 + t * 14}%)`;

      // Spine eat pulse glow
      for (const pl of this.pulses) {
        if (Math.abs(pl.pos - i) < 1.3) {
          radius += 3.5;
          color = pl.color;
        }
      }

      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = i === 0 ? 18 : 8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();

      // Cute neon eyes on the head
      if (i === 0) {
        ctx.shadowBlur = 0;
        const ex = this.dir.x * 4;
        const ey = this.dir.y * 4;
        const ox = -this.dir.y * 5.2;
        const oy = this.dir.x * 5.2;
        ctx.fillStyle = '#050811';
        ctx.beginPath();
        ctx.arc(px + ex + ox, py + ey + oy, 3, 0, Math.PI * 2);
        ctx.arc(px + ex - ox, py + ey - oy, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px + ex + ox + 0.8, py + ey + oy - 0.8, 1.2, 0, Math.PI * 2);
        ctx.arc(px + ex - ox + 0.8, py + ey - oy - 0.8, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Particles & popups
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

    ctx.font = '700 13px ui-monospace, monospace';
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
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this.time += dt;

    if (this.state === 'playing') {
      const tickDur = this._tickDuration();
      this.tickAccum += dt;
      while (this.tickAccum >= tickDur && this.state === 'playing') {
        this.tickAccum -= tickDur;
        this._stepTick();
      }
      if (this.bonus) {
        this.bonus.timer -= dt;
        if (this.bonus.timer <= 0) this.bonus = null;
      }
      for (let i = this.pulses.length - 1; i >= 0; i--) {
        this.pulses[i].pos += dt * 18;
        if (this.pulses[i].pos > this.snake.length + 2) this.pulses.splice(i, 1);
      }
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
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.y -= 26 * dt;
      pop.life -= dt * 1.5;
      if (pop.life <= 0) this.popups.splice(i, 1);
    }

    const interp = this.state === 'playing' ? Math.min(1, this.tickAccum / this._tickDuration()) : 1;
    this._render(interp);
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__pulseSnake = new PulseSnakeGame();
});
