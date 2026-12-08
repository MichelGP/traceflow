// Boilerworks: Blueprint Lab (Desktop Edition) — Widescreen 18x11 Technical Drawing Contraption Studio!

import { BoilerAudio } from '../../boilerworks/js/audio.js';
import { BoilerSim, TOOLS, SUBSTANCES, SOLIDS } from '../../boilerworks/js/sim.js';
import { BoilerRenderer } from '../../boilerworks/js/renderer.js';
import { DESK_COLS, DESK_ROWS, DESKTOP_LEVELS } from './levels.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('boilerworks-desktop');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:boilerworks-desktop';
const PROGRESS_KEY = 'traceflow-boilerworks:desktop:scores:v1';
const BLUEPRINT_KEY = 'traceflow-boilerworks:desktop:saved-bp:v1';

class BoilerworksDesktopLab {
  constructor() {
    this.canvas = document.getElementById('bw-canvas');
    this.audio = new BoilerAudio();
    this.renderer = new BoilerRenderer(this.canvas);
    this.sim = new BoilerSim(DESK_COLS, DESK_ROWS, {
      onDiscovery: (subId) => {
        this.audio.playDiscovery();
        this._showToast(`✨ Discovered Recipe: ${SUBSTANCES[subId]?.name || subId}!`);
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
    this.speedMult = 1;
    this.dragging = false;
    this.dragButton = 0;
    this.lastDragCell = null;
    this.hoverCell = null;
    this.selectedCell = null;
    this.totalScore = this._loadCampaignScore();
    this.scoreSubmitted = false;
    this.runStartMs = performance.now();
    this.toastTimer = null;
    this._inspAcc = 0;
    this._lastInspKey = '';

    this._cacheDom();
    this._buildPalette();
    this._buildLevelSelect();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();
    this._loadLevel(0, false);

    this.renderer.resize(DESK_COLS, DESK_ROWS);
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this.renderer.resize(DESK_COLS, DESK_ROWS));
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
      hudPower: document.getElementById('hud-power'),
      hudProgress: document.getElementById('hud-progress'),
      hudScore: document.getElementById('hud-score'),
      btnRun: document.getElementById('btn-run'),
      btnSpeed: document.getElementById('btn-speed'),
      btnTheme: document.getElementById('btn-theme'),
      btnBook: document.getElementById('btn-book'),
      btnSave: document.getElementById('btn-save'),
      btnLoad: document.getElementById('btn-load'),
      btnClear: document.getElementById('btn-clear'),
      btnMute: document.getElementById('btn-mute'),
      goalText: document.getElementById('goal-text'),
      goalHint: document.getElementById('goal-hint'),
      goalFill: document.getElementById('goal-fill'),
      toast: document.getElementById('bw-toast'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statStars: document.getElementById('stat-stars'),
      statScore: document.getElementById('stat-score'),
      statBudget: document.getElementById('stat-budget'),
      statBlowouts: document.getElementById('stat-blowouts'),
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
      palette: document.getElementById('tool-palette'),
      inspTitle: document.getElementById('insp-title'),
      inspCoord: document.getElementById('insp-coord'),
      inspBody: document.getElementById('insp-body'),
      inspActions: document.getElementById('insp-actions'),
      btnRotate: document.getElementById('btn-rotate'),
      sandboxSpawners: document.getElementById('sandbox-spawners'),
      spawnBtns: Array.from(document.querySelectorAll('[data-spawn]')),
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

  _buildPalette() {
    this.dom.palette.innerHTML = '';
    for (const tool of TOOLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tool-card${tool.id === this.activeTool ? ' active' : ''}`;
      btn.dataset.tool = tool.id;
      btn.innerHTML = `
        <div class="tc-top">
          <span class="tc-key">${tool.key}</span>
          <span class="tc-ic">${tool.icon}</span>
          <span class="tc-nm">${tool.short}</span>
          <span class="tc-cs">${tool.cost ? `${tool.cost}¢` : 'FREE'}</span>
        </div>
        <div class="tc-desc">${tool.desc}</div>
      `;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this._selectTool(tool.id);
      });
      this.dom.palette.appendChild(btn);
    }
  }

  _selectTool(id) {
    this.activeTool = id;
    for (const el of this.dom.palette.querySelectorAll('.tool-card')) {
      el.classList.toggle('active', el.dataset.tool === id);
    }
    for (const el of this.dom.spawnBtns) {
      el.classList.toggle('active', el.dataset.spawn === id);
    }
  }

  _buildLevelSelect() {
    this.dom.levelSelect.innerHTML = '';
    DESKTOP_LEVELS.forEach((lv, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = lv.name;
      this.dom.levelSelect.appendChild(opt);
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize(DESK_COLS, DESK_ROWS));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      trackEvent('boilerworks-desktop', 'start');
      this.dom.overlay.classList.add('hidden');
      this._showToast('Drag pipes & belts, right-click to erase, [Space] to IGNITE!');
    });

    this.dom.btnNext.addEventListener('click', () => {
      this.audio.unlock();
      const next = Math.min(DESKTOP_LEVELS.length - 1, this.levelIdx + 1);
      this._loadLevel(next, true);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnSandbox.addEventListener('click', () => {
      this.audio.unlock();
      this._loadLevel(DESKTOP_LEVELS.length - 1, true);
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

    this.dom.btnSpeed.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : 1;
      this.dom.btnSpeed.textContent = `${this.speedMult}×`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult > 1);
    });

    this.dom.btnTheme.addEventListener('click', () => this._toggleTheme());
    this.dom.btnBook.addEventListener('click', () => {
      this.audio.unlock();
      this._renderSketchbook();
      this.dom.bookModal.classList.remove('hidden');
    });
    this.dom.btnCloseBook.addEventListener('click', () => this.dom.bookModal.classList.add('hidden'));

    this.dom.btnSave.addEventListener('click', () => {
      try {
        const bp = this.sim.exportBlueprint();
        localStorage.setItem(BLUEPRINT_KEY, JSON.stringify({ levelIdx: this.levelIdx, bp }));
        this._showToast(`Saved blueprint (${bp.items.length} components)`);
      } catch {
        this._showToast('Could not save blueprint locally');
      }
    });

    this.dom.btnLoad.addEventListener('click', () => {
      try {
        const saved = JSON.parse(localStorage.getItem(BLUEPRINT_KEY) || 'null');
        if (!saved?.bp) {
          this._showToast('No saved blueprint yet — click 💾 first');
          return;
        }
        if (saved.levelIdx != null && saved.levelIdx !== this.levelIdx && DESKTOP_LEVELS[saved.levelIdx]) {
          this._loadLevel(saved.levelIdx, false);
        }
        this.sim.importBlueprint(saved.bp);
        this.sim.running = false;
        this._syncHud();
        this._showToast(`Loaded saved blueprint (${saved.bp.items.length} parts)`);
      } catch {
        this._showToast('Saved blueprint invalid');
      }
    });

    this.dom.btnClear.addEventListener('click', () => {
      this.audio.unlock();
      this._loadLevel(this.levelIdx, true);
      this.audio.playErase();
      this._showToast('Drafting board reset');
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.btnRotate.addEventListener('click', () => this._rotateSelected());

    for (const btn of this.dom.spawnBtns) {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this._selectTool(btn.dataset.spawn);
        this._showToast(`Click anywhere to place a ${btn.dataset.spawn === 'source' ? 'Fluid Spigot' : 'Solid Hopper'} (click again to cycle type)`);
      });
    }

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      const cell = this.renderer.clientToGrid(e.clientX, e.clientY, DESK_COLS, DESK_ROWS);
      if (!cell) return;
      this.selectedCell = cell;
      this.dragging = true;
      this.dragButton = e.button;
      this.lastDragCell = cell;
      if (e.button === 2) {
        this._applyAt(cell.c, cell.r, 'erase', false, null);
      } else {
        this._applyAt(cell.c, cell.r, this.activeTool, false, null);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const cell = this.renderer.clientToGrid(e.clientX, e.clientY, DESK_COLS, DESK_ROWS);
      this.hoverCell = cell;
      if (!this.dragging || !cell) return;
      if (this.lastDragCell && this.lastDragCell.c === cell.c && this.lastDragCell.r === cell.r) return;
      const tool = this.dragButton === 2 ? 'erase' : this.activeTool;
      const dragDir = this.lastDragCell && cell.c < this.lastDragCell.c ? 2 : 0;
      if (tool === 'belt' && this.lastDragCell) {
        const prev = this.sim.cellAt(this.lastDragCell.c, this.lastDragCell.r);
        if (prev && prev.type === 'belt') prev.dir = dragDir;
      }
      this.lastDragCell = cell;
      if (tool === 'pipe' || tool === 'belt' || tool === 'erase') {
        this._applyAt(cell.c, cell.r, tool, true, dragDir);
      }
    });

    this.canvas.addEventListener('pointerleave', () => { this.hoverCell = null; });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
      this.lastDragCell = null;
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const k = e.key.toLowerCase();
      const keyMap = {
        '1': 'pipe', '2': 'burner', '3': 'boiler', '4': 'condenser', '5': 'pump',
        '6': 'vat', '7': 'mixer', '8': 'belt', '9': 'turbine', '0': 'valve', x: 'erase',
      };
      if (keyMap[k]) {
        this._selectTool(keyMap[k]);
      } else if (k === ' ') {
        e.preventDefault();
        this.audio.unlock();
        this._toggleRun();
      } else if (k === 'r') {
        this._rotateSelected();
      } else if (k === 't') {
        this._toggleTheme();
      } else if (k === 'f') {
        this.dom.btnSpeed.click();
      } else if (k === 'b') {
        this._renderSketchbook();
        this.dom.bookModal.classList.toggle('hidden');
      } else if (k === 'escape') {
        this.dom.bookModal.classList.add('hidden');
      }
    });
  }

  _toggleTheme() {
    const next = this.renderer.themeName === 'blueprint' ? 'paper' : 'blueprint';
    this.renderer.setTheme(next);
    this.dom.btnTheme.textContent = next === 'paper' ? '📘 BLUE' : '📄 PAPER';
    this._showToast(next === 'paper' ? 'Childhood Graph Paper Mode' : 'Cyanotype Blueprint Mode');
  }

  _rotateSelected() {
    const target = this.selectedCell || this.hoverCell;
    if (!target) return;
    const res = this.sim.interactCell(target.c, target.r);
    if (res.ok) {
      this.audio.playPlace('pump');
      if (res.msg) this._showToast(res.msg);
    }
  }

  _applyAt(c, r, toolId, isDrag, dragDir) {
    const existing = this.sim.cellAt(c, r);
    if (!isDrag && existing && existing.type !== 'empty' && toolId !== 'erase' && existing.type !== 'pipe') {
      if (existing.type === toolId || this.sim.running) {
        const res = this.sim.interactCell(c, r);
        if (res.ok) {
          this.audio.playPlace(existing.type);
          if (res.msg) this._showToast(res.msg);
          return;
        }
      }
    }

    const opts = { drag: isDrag };
    if (toolId === 'belt' && dragDir != null) opts.dir = dragDir;
    const res = this.sim.placeTool(c, r, toolId, opts);
    if (res.ok) {
      if (res.action === 'erase') this.audio.playErase();
      else this.audio.playPlace(toolId);
      if (res.msg) this._showToast(res.msg);
      this._syncHud();
    } else if (!isDrag && res.reason === 'budget') {
      this._showToast(`Over budget by ${res.need}¢ — right-click parts to refund!`);
    }
  }

  _loadLevel(idx, showNotice) {
    this.levelIdx = idx;
    const lv = DESKTOP_LEVELS[idx];
    this.dom.levelSelect.value = String(idx);
    this.sim.loadLevel(lv);
    this.audio.setRunning(false);
    this.selectedCell = null;
    this.runStartMs = performance.now();
    this.dom.sandboxSpawners.classList.toggle('hidden', !lv.sandbox);
    if (!lv.sandbox && (this.activeTool === 'source' || this.activeTool === 'hopper')) {
      this._selectTool('pipe');
    }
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
    trackEvent('boilerworks-desktop', 'victory', {
      score: this.totalScore,
      sector: this.levelIdx + 1,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `ENGINEERING CONTRACT VERIFIED · ${this.sim.contract.name.toUpperCase()}`;
    this.dom.ovTitle.textContent = res.stars === 3 ? 'MASTER SCHEMATIC!' : 'CONTRAPTION APPROVED!';
    this.dom.ovDesc.textContent = `Delivered on spec in ${Math.round(res.elapsed)}s! Total Desktop Campaign Score: ${this.totalScore.toLocaleString()}.`;
    this.dom.statStars.textContent = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    this.dom.statScore.textContent = this.totalScore.toLocaleString();
    this.dom.statBudget.textContent = `${res.spent}/${res.budget}¢`;
    this.dom.statBlowouts.textContent = String(res.blowouts);
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Refine Blueprint';
    this.dom.btnNext.classList.toggle('hidden', this.levelIdx >= DESKTOP_LEVELS.length - 2);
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
          <span>${unlocked ? sub.desc : 'Experiment with boilers, condensers, mixers & conveyors to synthesize.'}</span>
        </div>
      `;
      this.dom.bookList.appendChild(row);
    }
  }

  _syncInspector() {
    const coord = this.hoverCell || this.selectedCell;
    if (!coord) return;
    const cell = this.sim.cellAt(coord.c, coord.r);
    if (!cell || cell.type === 'empty') {
      this.dom.inspTitle.textContent = 'LIVE TELEMETRY';
      this.dom.inspCoord.textContent = `(${coord.c}, ${coord.r})`;
      this.dom.inspBody.textContent = 'Empty drafting square. Select a component (1–0) or drag Pipes / Belts directly across the board.';
      this.dom.inspActions.classList.add('hidden');
      return;
    }

    this.dom.inspTitle.textContent = `${cell.type.toUpperCase()}${cell.fixed ? ' [FIXED]' : ''}`;
    this.dom.inspCoord.textContent = `(${coord.c}, ${coord.r})`;

    const subName = cell.fluid ? (SUBSTANCES[cell.fluid]?.name || cell.fluid) : 'Empty';
    const faultTag = cell.frozen > 0.45 ? '🧊 FROZEN'
      : cell.burstTimer > 0 ? '💦 BURSTING'
      : cell.backdraft > 0 ? '🔥 BACKDRAFT'
      : cell.extinguished > 0 ? '💨 DOUSED'
      : cell.tripTimer > 0 ? '⚡ TRIPPED'
      : cell.overflow > 0.1 ? '🌊 OVERFLOW'
      : cell.fluid === 'tar' ? '🖤 TAR CLOG'
      : cell.crack > 0.25 ? '⚠️ CRACKED'
      : 'NOMINAL';

    const extra = cell.type === 'burner'
      ? `<div><span>FLAME</span><strong>${cell.backdraft > 0 ? 'FLARE!!' : (cell.coalTimer > 0 ? 'COAL++' : `${Math.round(cell.throttle * 100)}%`)}</strong></div><div><span>STATUS</span><strong>${faultTag}</strong></div>`
      : cell.type === 'turbine'
        ? `<div><span>RPM</span><strong>${Math.round(cell.rpm * 100)}%</strong></div><div><span>STATUS</span><strong>${faultTag}</strong></div>`
        : cell.type === 'hopper'
          ? `<div><span>SOLID</span><strong>${SOLIDS[cell.hopperSolid]?.name || cell.hopperSolid}</strong></div><div><span>RATE</span><strong>${cell.hopperRate.toFixed(1)}s</strong></div>`
          : cell.type === 'drain'
            ? `<div><span>FILLED</span><strong>${cell.delivered.toFixed(1)}/${cell.targetAmount}L</strong></div><div><span>STATE</span><strong>${cell.statusHint || 'WAIT'}</strong></div>`
            : `<div><span>HEAD</span><strong>${cell.head.toFixed(1)} BAR</strong></div><div><span>STATUS</span><strong>${faultTag}</strong></div>`;

    this.dom.inspBody.innerHTML = `
      <div class="insp-grid">
        <div><span>FLUID</span><strong>${subName}</strong></div>
        <div><span>TEMP</span><strong>${Math.round(cell.temp)}°C</strong></div>
        <div><span>VOL</span><strong>${cell.amount.toFixed(2)}L</strong></div>
        <div><span>CAP</span><strong>${cell.cap.toFixed(1)}L</strong></div>
        ${extra}
      </div>
    `;
    const tunable = ['pump', 'belt', 'burner', 'valve'].includes(cell.type) || (!cell.fixed && (cell.type === 'source' || cell.type === 'hopper'));
    this.dom.inspActions.classList.toggle('hidden', !tunable);
  }

  _syncHud() {
    const lv = this.sim.contract;
    this.dom.hudBudget.textContent = this.sim.sandbox ? `${this.sim.spent}¢ ∞` : `${this.sim.spent}/${this.sim.budget}¢`;
    this.dom.hudPower.textContent = `${Math.round(this.sim.mechPower * 100)}%⚡`;
    this.dom.hudScore.textContent = this.totalScore.toLocaleString();
    this.dom.goalText.textContent = lv.goalText;
    this.dom.goalHint.textContent = lv.hint;
    const prog = this.sim.getOverallProgress();
    this.dom.goalFill.style.width = `${Math.round(prog.pct)}%`;
    this.dom.hudProgress.textContent = this.sim.sandbox ? `${this.sim.discovered.size}/${Object.keys(SUBSTANCES).length}` : `${Math.round(prog.pct)}%`;
    this.dom.btnRun.textContent = this.sim.running ? '⏹ STOP / EDIT [Space]' : '🔥 IGNITE [Space]';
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
      const r = await fetchWithTimeout('/api/scores/boilerworks-desktop', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No blueprint engineers ranked yet!</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.totalScore <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'boilerworks-desktop',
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
      this.dom.lbList.innerHTML = result.scores.slice(0, 7).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    for (let i = 0; i < this.speedMult; i++) this.sim.step(dt);
    if (this.sim.running) {
      const prog = this.sim.getOverallProgress();
      this.dom.goalFill.style.width = `${Math.round(prog.pct)}%`;
      this.dom.hudProgress.textContent = this.sim.sandbox ? `${this.sim.discovered.size}/${Object.keys(SUBSTANCES).length}` : `${Math.round(prog.pct)}%`;
      this.dom.hudPower.textContent = `${Math.round(this.sim.mechPower * 100)}%⚡`;
    }
    this._inspAcc += dt;
    const inspCoord = this.hoverCell || this.selectedCell;
    const inspKey = inspCoord ? `${inspCoord.c},${inspCoord.r}` : '';
    if (inspKey !== this._lastInspKey || this._inspAcc >= 0.16) {
      this._inspAcc = 0;
      this._lastInspKey = inspKey;
      this._syncInspector();
    }
    this.renderer.render(this.sim, {
      hoverCell: this.hoverCell,
      selectedCell: this.selectedCell,
      activeTool: this.activeTool,
    });
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootBoilerworksDesktop = () => {
  if (!window.__boilerworksDesktop) {
    window.__boilerworksDesktop = new BoilerworksDesktopLab();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootBoilerworksDesktop, { once: true });
} else {
  bootBoilerworksDesktop();
}
