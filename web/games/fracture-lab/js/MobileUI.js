// MobileUI: Main application shell, HiDPI renderer, landscape HUD, collapsible toolbar,
// Sandbox sliders, and persistent scoreboard integration for Fracture Lab.

import { PhysicsEngine, WORLD_W, WORLD_H, CA_W, CA_H, CA_CELL } from './PhysicsEngine.js';
import { CELL_WATER, CELL_FIRE, CELL_SMOKE, CELL_STEAM } from './MaterialRegistry.js';
import { ToolController, triggerHaptic } from './ToolController.js';
import { LevelManager, HEIST_LEVELS } from './LevelManager.js';
import { LabAudio } from './audio.js';
import { trackEvent } from '../../../js/telemetry.js';
import { wireScoreForm } from '../../../js/player.js';

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:fracture-lab';

const TOOL_TIPS = {
  tether: 'Drag objects to grab, lift & fling · Pinch to zoom · Double-tap to pause',
  joint: 'Drag from one body to another to connect with Weld, Hinge, or Spring',
  cutter: 'Drag laser blade across joints or beams to slice & trigger collapses',
  emitter: 'Hold to spray Water/Fire, or tap to drop a Timed TNT charge',
};

class MobileUI {
  constructor() {
    this.canvas = document.getElementById('lab-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.audio = new LabAudio();

    this.engine = new PhysicsEngine({
      onExplosion: () => {
        this.audio.playExplosion();
        triggerHaptic([35, 20, 50]);
      },
      onSnap: (isStone) => {
        this.audio.playSnap(isStone);
        triggerHaptic(16);
      },
    });

    this.levels = new LevelManager(this.engine);
    this.tools = new ToolController(this.canvas, this.engine, this.audio, {
      onTogglePause: () => this._togglePause(),
    });

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scoreSubmitted = false;
    this.lastClearScore = 0;

    this._cacheDom();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindUI();
    this._resize();
    this._loadHeist(0);
    this._refreshLeaderboard();
    trackEvent('fracture-lab', 'start');

    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      btnModeHeist: document.getElementById('btn-mode-heist'),
      btnModeSandbox: document.getElementById('btn-mode-sandbox'),
      levelNav: document.getElementById('level-nav'),
      btnLvlPrev: document.getElementById('btn-lvl-prev'),
      btnLvlNext: document.getElementById('btn-lvl-next'),
      hudLevel: document.getElementById('hud-level'),
      hudObjective: document.getElementById('hud-objective'),
      hudScore: document.getElementById('hud-score'),
      btnPause: document.getElementById('btn-pause'),
      btnReset: document.getElementById('btn-reset'),
      btnSandboxMenu: document.getElementById('btn-sandbox-menu'),
      btnMute: document.getElementById('btn-mute'),
      pauseChip: document.getElementById('pause-chip'),
      rotateHint: document.getElementById('rotate-hint'),
      btnDismissRotate: document.getElementById('btn-dismiss-rotate'),
      sandboxDrawer: document.getElementById('sandbox-drawer'),
      btnSdClose: document.getElementById('btn-sd-close'),
      rngGrav: document.getElementById('rng-grav'),
      valGrav: document.getElementById('val-grav'),
      rngTime: document.getElementById('rng-time'),
      valTime: document.getElementById('val-time'),
      rngElast: document.getElementById('rng-elast'),
      valElast: document.getElementById('val-elast'),
      btnClearFluids: document.getElementById('btn-clear-fluids'),
      toolbar: document.getElementById('bottom-toolbar'),
      btnCollapse: document.getElementById('btn-collapse'),
      subJoint: document.getElementById('sub-joint'),
      subEmitter: document.getElementById('sub-emitter'),
      toolTip: document.getElementById('tool-tip'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      statScore: document.getElementById('stat-score'),
      statTime: document.getElementById('stat-time'),
      statDestr: document.getElementById('stat-destr'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbList: document.getElementById('leaderboard-list'),
      btnNextLvl: document.getElementById('btn-next-lvl'),
      btnReplayLvl: document.getElementById('btn-replay-lvl'),
      toolBtns: Array.from(document.querySelectorAll('.tool-btn[data-tool]')),
      jointBtns: Array.from(document.querySelectorAll('.sub-btn[data-joint]')),
      elemBtns: Array.from(document.querySelectorAll('.sub-btn[data-elem]')),
      spawnBtns: Array.from(document.querySelectorAll('.spawn-btn[data-spawn]')),
    };
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(240, rect.width);
    const h = Math.max(180, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.tools.setViewport(w, h);
  }

  _bindUI() {
    window.addEventListener('resize', () => this._resize());

    this.dom.btnModeHeist.addEventListener('click', () => this._loadHeist(this.levels.levelIdx));
    this.dom.btnModeSandbox.addEventListener('click', () => this._loadSandbox());
    this.dom.btnLvlPrev.addEventListener('click', () => this._loadHeist(this.levels.levelIdx - 1));
    this.dom.btnLvlNext.addEventListener('click', () => this._loadHeist(this.levels.levelIdx + 1));

    this.dom.btnPause.addEventListener('click', () => this._togglePause());
    this.dom.btnReset.addEventListener('click', () => {
      if (this.levels.mode === 'heist') this._loadHeist(this.levels.levelIdx);
      else this._loadSandbox();
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.btnSandboxMenu.addEventListener('click', () => {
      this.dom.sandboxDrawer.classList.toggle('hidden');
    });
    this.dom.btnSdClose.addEventListener('click', () => {
      this.dom.sandboxDrawer.classList.add('hidden');
    });
    this.dom.btnDismissRotate.addEventListener('click', () => {
      this.dom.rotateHint.classList.add('hidden');
    });

    this.dom.btnCollapse.addEventListener('click', () => {
      const collapsed = this.dom.toolbar.classList.toggle('collapsed');
      this.dom.btnCollapse.textContent = collapsed ? '▴' : '▾';
      setTimeout(() => this._resize(), 60);
    });

    // Tools & sub-selectors
    for (const btn of this.dom.toolBtns) {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.tools.tool = btn.dataset.tool;
        this.dom.toolBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.dom.subJoint.classList.toggle('hidden', this.tools.tool !== 'joint');
        this.dom.subEmitter.classList.toggle('hidden', this.tools.tool !== 'emitter');
        this.dom.toolTip.textContent = TOOL_TIPS[this.tools.tool] || '';
      });
    }

    for (const btn of this.dom.jointBtns) {
      btn.addEventListener('click', () => {
        this.tools.jointType = btn.dataset.joint;
        this.dom.jointBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    }

    for (const btn of this.dom.elemBtns) {
      btn.addEventListener('click', () => {
        this.tools.element = btn.dataset.elem;
        this.dom.elemBtns.forEach((b) => b.classList.toggle('active', b === btn));
      });
    }

    // Sandbox sliders & spawner
    this.dom.rngGrav.addEventListener('input', () => {
      const v = Number(this.dom.rngGrav.value);
      this.engine.setGravity(v);
      this.dom.valGrav.textContent = `${v.toFixed(1)} m/s²`;
    });
    this.dom.rngTime.addEventListener('input', () => {
      const v = Number(this.dom.rngTime.value);
      this.engine.timeScale = v;
      this.dom.valTime.textContent = `${v.toFixed(1)}×`;
    });
    this.dom.rngElast.addEventListener('input', () => {
      const v = Number(this.dom.rngElast.value);
      this.engine.elasticity = v;
      this.dom.valElast.textContent = v.toFixed(2);
    });

    for (const btn of this.dom.spawnBtns) {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const mat = btn.dataset.spawn;
        const dims = mat === 'wood' ? [120, 20] : (mat === 'metal' ? [130, 18] : (mat === 'stone' ? [56, 48] : [38, 38]));
        this.engine.addBody({
          x: WORLD_W / 2 + (Math.random() - 0.5) * 160,
          y: 120,
          w: dims[0],
          h: dims[1],
          material: mat,
          isTarget: mat === 'target',
        });
        this.audio.playWeld();
      });
    }

    this.dom.btnClearFluids.addEventListener('click', () => this.engine.clearFluids());

    // Victory overlay
    this.dom.btnNextLvl.addEventListener('click', () => this._loadHeist(this.levels.levelIdx + 1));
    this.dom.btnReplayLvl.addEventListener('click', () => this._loadHeist(this.levels.levelIdx));
    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === ' ') { e.preventDefault(); this._togglePause(); }
      else if (e.key.toLowerCase() === 'r') this.dom.btnReset.click();
    });
  }

  _togglePause() {
    this.engine.paused = !this.engine.paused;
    this.dom.btnPause.textContent = this.engine.paused ? '▶' : '❚❚';
    this.dom.btnPause.classList.toggle('active', this.engine.paused);
    this.dom.pauseChip.classList.toggle('hidden', !this.engine.paused);
  }

  _loadHeist(idx) {
    const lvl = this.levels.loadHeist(idx);
    this.tools.resetCamera();
    this.scoreSubmitted = false;
    this.engine.paused = false;
    this.dom.pauseChip.classList.add('hidden');
    this.dom.btnPause.textContent = '❚❚';
    this.dom.btnPause.classList.remove('active');
    this.dom.btnModeHeist.classList.add('active');
    this.dom.btnModeSandbox.classList.remove('active');
    this.dom.levelNav.classList.remove('hidden');
    this.dom.btnSandboxMenu.classList.add('hidden');
    this.dom.sandboxDrawer.classList.add('hidden');
    this.dom.overlay.classList.add('hidden');
    this.dom.hudLevel.textContent = lvl.short;
    this.dom.hudObjective.textContent = lvl.objective;
  }

  _loadSandbox() {
    this.levels.loadSandbox();
    this.tools.resetCamera();
    this.dom.btnModeSandbox.classList.add('active');
    this.dom.btnModeHeist.classList.remove('active');
    this.dom.levelNav.classList.add('hidden');
    this.dom.btnSandboxMenu.classList.remove('hidden');
    this.dom.overlay.classList.add('hidden');
    this.dom.hudObjective.textContent = 'Sandbox — Weld, cut, flood, burn & detonate freely';
    this.dom.rngGrav.value = String(this.engine.gravityMps2);
    this.dom.valGrav.textContent = `${this.engine.gravityMps2.toFixed(1)} m/s²`;
    this.dom.rngTime.value = String(this.engine.timeScale);
    this.dom.valTime.textContent = `${this.engine.timeScale.toFixed(1)}×`;
    this.dom.rngElast.value = String(this.engine.elasticity);
    this.dom.valElast.textContent = this.engine.elasticity.toFixed(2);
  }

  _onHeistComplete() {
    const lvl = HEIST_LEVELS[this.levels.levelIdx];
    const timeBonus = Math.max(100, Math.round(1500 - this.engine.simTime * 28));
    this.lastClearScore = timeBonus + this.engine.destructionScore;
    this.audio.playVictory();
    triggerHaptic([20, 30, 40]);

    trackEvent('fracture-lab', 'victory', {
      score: this.lastClearScore,
      sector: lvl.index,
      durationMs: Math.round(this.engine.simTime * 1000),
    });

    this._refreshLeaderboard();
    this.dom.ovKicker.textContent = `HEIST ${lvl.index} / ${HEIST_LEVELS.length} CLEARED`;
    this.dom.ovTitle.textContent = lvl.title.toUpperCase();
    this.dom.ovDesc.textContent = 'Extraction complete with custom multi-physics!';
    this.dom.statScore.textContent = String(this.lastClearScore);
    this.dom.statTime.textContent = `${this.engine.simTime.toFixed(1)}s`;
    this.dom.statDestr.textContent = String(this.engine.destructionScore);
    this.dom.scoreForm.classList.toggle('hidden', this.scoreSubmitted);
    this.dom.overlay.classList.remove('hidden');
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetch('/api/scores/fracture-lab', { cache: 'no-store' });
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No engineers logged yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const entry = { name, score: this.lastClearScore, sector: this.levels.levelIdx + 1 };
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]');
      cur.push(entry);
      cur.sort((a, b) => b.score - a.score);
      localStorage.setItem(LOCAL_SCORES_KEY, JSON.stringify(cur.slice(0, 10)));
    } catch { /* ignore */ }
    try {
      const r = await fetch('/api/scores/fracture-lab', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
      });
      if (r.ok) {
        const list = (await r.json()).scores || [];
        this.dom.lbList.innerHTML = list.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}</span><strong>${s.score}</strong></li>`).join('');
        return;
      }
    } catch { /* ignore */ }
    this._refreshLeaderboard();
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.tools.viewW, this.tools.viewH);

    const { scale, offsetX, offsetY } = this.tools.getTransform();
    const sx = this.engine.shake > 0 ? (Math.random() - 0.5) * this.engine.shake : 0;
    const sy = this.engine.shake > 0 ? (Math.random() - 0.5) * this.engine.shake : 0;

    ctx.translate(offsetX + sx, offsetY + sy);
    ctx.scale(scale, scale);

    // Subtle blueprint grid
    ctx.fillStyle = 'rgba(7, 12, 24, 0.72)';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.lineWidth = 1;
    for (let x = 48; x < WORLD_W; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WORLD_H); ctx.stroke();
    }
    for (let y = 48; y < WORLD_H; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WORLD_W, y); ctx.stroke();
    }

    // Extraction Zone (Heist mode)
    if (this.levels.zone) {
      const z = this.levels.zone;
      const pct = Math.min(1, this.levels.inZoneTimer / 0.75);
      ctx.save();
      ctx.fillStyle = `rgba(52, 211, 153, ${0.12 + pct * 0.25})`;
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.roundRect(z.x, z.y, z.w, z.h, 10);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '800 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(z.label, z.x + z.w / 2, z.y + 18);
      ctx.restore();
    }

    // Cellular Automata layer (Water, Fire, Smoke, Steam)
    const ca = this.engine.ca;
    for (let y = 0; y < CA_H; y++) {
      for (let x = 0; x < CA_W; x++) {
        const cell = ca[y * CA_W + x];
        if (cell === 0) continue;
        if (cell === CELL_WATER) ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
        else if (cell === CELL_FIRE) ctx.fillStyle = (x + y) & 1 ? 'rgba(251, 146, 60, 0.92)' : 'rgba(250, 204, 21, 0.9)';
        else if (cell === CELL_SMOKE) ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
        else if (cell === CELL_STEAM) ctx.fillStyle = 'rgba(226, 232, 240, 0.5)';
        ctx.fillRect(x * CA_CELL, y * CA_CELL, CA_CELL + 0.5, CA_CELL + 0.5);
      }
    }

    // Rigid Bodies
    for (const b of this.engine.bodies) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);

      ctx.fillStyle = b.mat.fill;
      ctx.strokeStyle = b.burning ? '#fb923c' : b.mat.stroke;
      ctx.lineWidth = b.isTarget ? 3 : 2;
      if (b.isTarget || b.burning || b.material === 'explosive') {
        ctx.shadowColor = b.burning ? '#fb923c' : b.mat.stroke;
        ctx.shadowBlur = 12;
      }
      ctx.beginPath();
      ctx.roundRect(-b.w / 2, -b.h / 2, b.w, b.h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Heat glow overlay on conductive metal!
      if (b.material === 'metal' && b.heat > 12) {
        ctx.fillStyle = `rgba(251, 146, 60, ${Math.min(0.65, b.heat / 110)})`;
        ctx.fillRect(-b.w / 2 + 2, -b.h / 2 + 2, b.w - 4, b.h - 4);
      }

      // Material glyphs / structural damage cracks
      if (b.material === 'explosive') {
        ctx.fillStyle = '#fde047';
        ctx.font = '800 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.fuseTimer > 0 ? b.fuseTimer.toFixed(1) : 'TNT', 0, 0.5);
      } else if (b.isTarget) {
        ctx.fillStyle = '#fef08a';
        ctx.font = '800 13px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', 0, 1);
      } else if (b.integrity < b.maxIntegrity * 0.7 && !b.isStatic) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-b.w * 0.25, -b.h * 0.3);
        ctx.lineTo(0, 0);
        ctx.lineTo(b.w * 0.2, b.h * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Structural Joints (Weld / Hinge / Spring)
    for (const j of this.engine.joints) {
      const pa = this.engine.localToWorld(j.bodyA, j.localA.x, j.localA.y);
      const pb = this.engine.localToWorld(j.bodyB, j.localB.x, j.localB.y);
      ctx.save();
      if (j.type === 'spring') {
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = j.type === 'weld' ? '#38bdf8' : '#facc15';
        ctx.beginPath();
        ctx.arc((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Active Tool Visuals (Gravity Tether / Joint Preview / Laser Cutter)
    if (this.engine.tether) {
      const p = this.engine.localToWorld(this.engine.tether.body, this.engine.tether.localX, this.engine.tether.localY);
      ctx.save();
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(this.engine.tether.targetX, this.engine.tether.targetY);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(this.engine.tether.targetX, this.engine.tether.targetY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (this.tools.jointDrag) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(this.tools.jointDrag.x1, this.tools.jointDrag.y1);
      ctx.lineTo(this.tools.jointDrag.x2, this.tools.jointDrag.y2);
      ctx.stroke();
      ctx.restore();
    }

    if (this.tools.cutDrag) {
      ctx.save();
      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(this.tools.cutDrag.x1, this.tools.cutDrag.y1);
      ctx.lineTo(this.tools.cutDrag.x2, this.tools.cutDrag.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Pooled Spark / Debris Particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.engine.pool.items) {
      if (!p.active) continue;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Arena frame border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);

    ctx.restore();
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;

    this.tools.tickContinuous();
    this.engine.update(dt);

    if (!this.engine.paused && this.levels.checkObjective(dt)) {
      this._onHeistComplete();
    }

    this.dom.hudScore.textContent = `${this.engine.destructionScore} pts · ${this.engine.simTime.toFixed(1)}s`;
    this._render();
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__fractureLab = new MobileUI();
});
