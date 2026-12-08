// Boilerworks (Phone Edition — Slot 12): Touch-first Living Technical Drawing Contraptions!

import { BoilerAudio } from './audio.js';
import { BoilerSim, TOOLS, SUBSTANCES } from './sim.js';
import { BoilerRenderer } from './renderer.js';
import { PHONE_COLS, PHONE_ROWS, PHONE_LEVELS } from './levels.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('boilerworks');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:boilerworks';
const PROGRESS_KEY = 'traceflow-boilerworks:phone:scores:v1';

class BoilerworksPhoneGame {
  constructor() {
    this.canvas = document.getElementById('bw-canvas');
    this.audio = new BoilerAudio();
    this.renderer = new BoilerRenderer(this.canvas);
    this.sim = new BoilerSim(PHONE_COLS, PHONE_ROWS, {
      onDiscovery: (subId) => {
        this.audio.playDiscovery();
        this._showToast(`✨ Discovered: ${SUBSTANCES[subId]?.name || subId}!`);
      },
      onBlowout: () => this.audio.playBlowout(),
      onPipeBurst: () => this.audio.playPipeBurst(),
      onIceFreeze: () => this.audio.playIceFreeze(),
      onIceShatter: () => this.audio.playIceShatter(),
      onElectricZap: () => this.audio.playElectricZap(),
      onBackdraft: () => this.audio.playBackdraft(),
      onTarClog: () => this.audio.playTarClog(),
      onThermalShock: () => this.audio.playThermalShock(),
      onBeltPop: () => this.audio.playBeltPop(),
      onSplash: () => this.audio.playSplash(),
      onHiss: () => this.audio.playHiss(0.3, 0.22),
      onCoalBoost: () => this.audio.playCoalBoost(),
      onAmbient: (counts) => this.audio.tickAmbient(0.016, counts),
      onContractComplete: (res) => this._handleContractComplete(res),
    });

    this.activeTool = 'pipe';
    this.levelIdx = 0;
    this.dragging = false;
    this.lastDragCell = null;
    this.hoverCell = null;
    this.totalScore = this._loadCampaignScore();
    this.scoreSubmitted = false;
    this.runStartMs = performance.now();
    this.toastTimer = null;

    this._cacheDom();
    this._buildDock();
    this._buildLevelSelect();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._loadLevel(0, false);

    this.renderer.resize(PHONE_COLS, PHONE_ROWS);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this.renderer.resize(PHONE_COLS, PHONE_ROWS));
      this._ro.observe(this.canvas.parentElement);
    }

    this._refreshLeaderboard();
    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      levelSelect: document.getElementById('level-select'),
      hudBudget: document.getElementById('hud-budget'),
      btnTheme: document.getElementById('btn-theme'),
      btnBook: document.getElementById('btn-book'),
      btnClear: document.getElementById('btn-clear'),
      btnMute: document.getElementById('btn-mute'),
      goalText: document.getElementById('goal-text'),
      goalHint: document.getElementById('goal-hint'),
      goalFill: document.getElementById('goal-fill'),
      goalPct: document.getElementById('goal-pct'),
      btnRun: document.getElementById('btn-run'),
      toast: document.getElementById('bw-toast'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statStars: document.getElementById('stat-stars'),
      statScore: document.getElementById('stat-score'),
      statBudget: document.getElementById('stat-budget'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      btnNext: document.getElementById('btn-next'),
      btnSandbox: document.getElementById('btn-sandbox'),
      bookModal: document.getElementById('book-modal'),
      btnCloseBook: document.getElementById('btn-close-book'),
      bookList: document.getElementById('book-list'),
      dock: document.getElementById('tool-dock'),
    };
  }

  _loadCampaignScore() {
    try {
      const map = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
      return Object.values(map).reduce((a, b) => a + Number(b || 0), 0);
    } catch { return 0; }
  }

  _saveLevelBest(levelId, score) {
    try {
      const map = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
      map[levelId] = Math.max(Number(map[levelId] || 0), score);
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
      this.totalScore = Object.values(map).reduce((a, b) => a + Number(b || 0), 0);
    } catch { /* ignore */ }
  }

  _buildDock() {
    this.dom.dock.innerHTML = '';
    const extraSandbox = this.sim?.sandbox
      ? [
          { id: 'source', name: 'Spigot', short: 'Spigot', cost: 0, icon: '🚰', desc: 'Place a fluid spigot (tap to cycle Water / Brine / Extract).' },
          { id: 'hopper', name: 'Hopper', short: 'Hopper', cost: 0, icon: '📥', desc: 'Place a solid hopper (tap to cycle Sugar / Coal / Berry / Ore).' },
        ]
      : [];
    for (const tool of [...TOOLS, ...extraSandbox]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tool-btn${tool.id === this.activeTool ? ' active' : ''}`;
      btn.dataset.tool = tool.id;
      btn.innerHTML = `
        <span class="t-ic">${tool.icon}</span>
        <span class="t-nm">${tool.short}</span>
        <span class="t-cs">${tool.cost ? `${tool.cost}¢` : 'FREE'}</span>
      `;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.activeTool = tool.id;
        for (const el of this.dom.dock.querySelectorAll('.tool-btn')) {
          el.classList.toggle('active', el.dataset.tool === tool.id);
        }
        this._showToast(`${tool.name}: ${tool.desc}`);
      });
      this.dom.dock.appendChild(btn);
    }
  }

  _buildLevelSelect() {
    this.dom.levelSelect.innerHTML = '';
    PHONE_LEVELS.forEach((lv, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = lv.name;
      this.dom.levelSelect.appendChild(opt);
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize(PHONE_COLS, PHONE_ROWS));

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      trackEvent('boilerworks', 'start');
      this.dom.overlay.classList.add('hidden');
      this._showToast('Draw pipes & machines, then tap 🔥 IGNITE!');
    });

    this.dom.btnNext.addEventListener('click', () => {
      this.audio.unlock();
      const next = Math.min(PHONE_LEVELS.length - 1, this.levelIdx + 1);
      this._loadLevel(next, true);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnSandbox.addEventListener('click', () => {
      this.audio.unlock();
      this._loadLevel(PHONE_LEVELS.length - 1, true);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.levelSelect.addEventListener('change', () => {
      this.audio.unlock();
      this._loadLevel(Number(this.dom.levelSelect.value), true);
    });

    this.dom.btnRun.addEventListener('click', () => {
      this.audio.unlock();
      this._toggleRun();
    });

    this.dom.btnClear.addEventListener('click', () => {
      this.audio.unlock();
      this._loadLevel(this.levelIdx, true);
      this.audio.playErase();
      this._showToast('Drafting sheet reset');
    });

    this.dom.btnTheme.addEventListener('click', () => {
      const next = this.renderer.themeName === 'blueprint' ? 'paper' : 'blueprint';
      this.renderer.setTheme(next);
      this.dom.btnTheme.textContent = next === 'paper' ? '📘' : '📄';
      this._showToast(next === 'paper' ? 'Graph Paper Sketch Mode' : 'Cyanotype Blueprint Mode');
    });

    this.dom.btnBook.addEventListener('click', () => {
      this.audio.unlock();
      this._renderSketchbook();
      this.dom.bookModal.classList.remove('hidden');
    });
    this.dom.btnCloseBook.addEventListener('click', () => this.dom.bookModal.classList.add('hidden'));

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    // Touch / pointer drafting
    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      const cell = this.renderer.clientToGrid(e.clientX, e.clientY, PHONE_COLS, PHONE_ROWS);
      if (!cell) return;
      this.dragging = true;
      this.lastDragCell = cell;
      this._applyAt(cell.c, cell.r, false, null);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const cell = this.renderer.clientToGrid(e.clientX, e.clientY, PHONE_COLS, PHONE_ROWS);
      this.hoverCell = cell;
      if (!this.dragging || !cell) return;
      if (this.lastDragCell && this.lastDragCell.c === cell.c && this.lastDragCell.r === cell.r) return;
      const dragDir = this.lastDragCell && cell.c < this.lastDragCell.c ? 2 : 0;
      if (this.activeTool === 'belt' && this.lastDragCell) {
        const prev = this.sim.cellAt(this.lastDragCell.c, this.lastDragCell.r);
        if (prev && prev.type === 'belt') prev.dir = dragDir;
      }
      this.lastDragCell = cell;
      if (this.activeTool === 'pipe' || this.activeTool === 'belt' || this.activeTool === 'erase') {
        this._applyAt(cell.c, cell.r, true, dragDir);
      }
    });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
      this.lastDragCell = null;
    });
  }

  _applyAt(c, r, isDrag, dragDir) {
    const existing = this.sim.cellAt(c, r);
    // While running, tapping valves/burners/pumps/belts/spigots tunes them live!
    if (!isDrag && existing && existing.type !== 'empty' && this.activeTool !== 'erase' && existing.type !== 'pipe') {
      if (existing.type === this.activeTool || this.sim.running) {
        const res = this.sim.interactCell(c, r);
        if (res.ok) {
          this.audio.playPlace(existing.type);
          if (res.msg) this._showToast(res.msg);
          return;
        }
      }
    }

    const opts = { drag: isDrag };
    if (this.activeTool === 'belt' && dragDir != null) opts.dir = dragDir;
    const res = this.sim.placeTool(c, r, this.activeTool, opts);
    if (res.ok) {
      if (res.action === 'erase') this.audio.playErase();
      else this.audio.playPlace(this.activeTool);
      if (res.msg) this._showToast(res.msg);
      this._syncHud();
    } else if (!isDrag && res.reason === 'budget') {
      this._showToast(`Over budget by ${res.need}¢ — erase unused parts!`);
    } else if (!isDrag && res.reason === 'fixed') {
      this._showToast('Fixed workshop fixture — route around or into it');
    }
  }

  _loadLevel(idx, showNotice) {
    this.levelIdx = idx;
    const lv = PHONE_LEVELS[idx];
    this.dom.levelSelect.value = String(idx);
    this.sim.loadLevel(lv);
    if (!lv.sandbox && (this.activeTool === 'source' || this.activeTool === 'hopper')) {
      this.activeTool = 'pipe';
    }
    this._buildDock();
    this.audio.setRunning(false);
    this.runStartMs = performance.now();
    this._syncHud();
    if (showNotice) this._showToast(lv.name);
  }

  _toggleRun() {
    if (this.sim.running) {
      this.sim.running = false;
      this.sim.resetDynamicState();
      this.audio.setRunning(false);
      this.audio.playIgnite(false);
    } else {
      this.sim.resetDynamicState();
      this.sim.running = true;
      this.audio.setRunning(true);
      this.audio.playIgnite(true);
    }
    this._syncHud();
  }

  _handleContractComplete(res) {
    this.audio.playContractComplete();
    this._saveLevelBest(this.sim.contract.id, res.score);
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    trackEvent('boilerworks', 'victory', {
      score: this.totalScore,
      sector: this.levelIdx + 1,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `CONTRACT COMPLETE · ${this.sim.contract.name.toUpperCase()}`;
    this.dom.ovTitle.textContent = res.stars === 3 ? 'MASTER BLUEPRINT!' : 'CONTRAPTION VERIFIED!';
    this.dom.ovDesc.textContent = res.blowouts > 0
      ? `Delivered on spec in ${Math.round(res.elapsed)}s (with ${res.blowouts} boiler blowout${res.blowouts > 1 ? 's' : ''}).`
      : `Smooth zero-blowout run in ${Math.round(res.elapsed)}s! Total Campaign Score: ${this.totalScore.toLocaleString()}.`;
    this.dom.statStars.textContent = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    this.dom.statScore.textContent = this.totalScore.toLocaleString();
    this.dom.statBudget.textContent = `${res.spent}/${res.budget}¢`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Replay Contract';
    this.dom.btnNext.classList.toggle('hidden', this.levelIdx >= PHONE_LEVELS.length - 2);
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  _renderSketchbook() {
    this.dom.bookList.innerHTML = '';
    for (const sub of Object.values(SUBSTANCES)) {
      const unlocked = this.sim.discovered.has(sub.id);
      const row = document.createElement('div');
      row.className = `book-item${unlocked ? '' : ' locked'}`;
      row.innerHTML = `
        <span class="book-swatch" style="background:${unlocked ? sub.color : '#334155'}"></span>
        <div>
          <strong>${unlocked ? sub.name : '??? Undiscovered Substance'}</strong>
          <span>${unlocked ? sub.desc : 'Experiment with boilers, condensers, mixers & conveyors to discover.'}</span>
        </div>
      `;
      this.dom.bookList.appendChild(row);
    }
  }

  _syncHud() {
    const lv = this.sim.contract;
    this.dom.hudBudget.textContent = this.sim.sandbox ? `${this.sim.spent}¢ ∞` : `${this.sim.spent}/${this.sim.budget}¢`;
    this.dom.goalText.textContent = lv.goalText;
    this.dom.goalHint.textContent = lv.hint;
    const prog = this.sim.getOverallProgress();
    this.dom.goalFill.style.width = `${Math.round(prog.pct)}%`;
    this.dom.goalPct.textContent = this.sim.sandbox ? `${this.sim.discovered.size}/${Object.keys(SUBSTANCES).length}` : `${Math.round(prog.pct)}%`;
    this.dom.btnRun.textContent = this.sim.running ? '⏹ EDIT' : '🔥 IGNITE';
    this.dom.btnRun.classList.toggle('running', this.sim.running);
  }

  _showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.dom.toast.classList.add('hidden'), 2400);
  }

  async _refreshLeaderboard() {
    let scores = [];
    try {
      const r = await fetchWithTimeout('/api/scores/boilerworks', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No chief engineers ranked yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.totalScore <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'boilerworks',
      name,
      score: this.totalScore,
      sector: this.levelIdx + 1,
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    this.sim.step(dt);
    if (this.sim.running) {
      const prog = this.sim.getOverallProgress();
      this.dom.goalFill.style.width = `${Math.round(prog.pct)}%`;
      this.dom.goalPct.textContent = this.sim.sandbox ? `${this.sim.discovered.size}/${Object.keys(SUBSTANCES).length}` : `${Math.round(prog.pct)}%`;
    }
    this.renderer.render(this.sim, { hoverCell: this.hoverCell, activeTool: this.activeTool });
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootBoilerworks = () => {
  if (!window.__boilerworksPhone) {
    window.__boilerworksPhone = new BoilerworksPhoneGame();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootBoilerworks, { once: true });
} else {
  bootBoilerworks();
}
