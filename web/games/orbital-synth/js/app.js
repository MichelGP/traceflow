// Main application controller for Orbital Synth.
// Connects the physics simulation, procedural Web Audio synth, HiDPI canvas renderer,
// interactive editing tools, undo/redo history, presets, Harmony Puzzles, and Go patch storage.

import { SynthEngine, SCALES, NOTE_NAMES, INSTRUMENTS, barLengthToDegree } from './audio.js';
import { OrbitalWorld, PORTAL_COLORS, DRUM_LABELS, WORLD_W, WORLD_H, dist, clamp } from './physics.js';
import { OrbitalRenderer } from './renderer.js';
import { PRESETS } from './presets.js';
import { PUZZLES } from './puzzles.js';
import { PatchStorage } from './storage.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';

initGameTelemetry('orbital-synth');

const SOLVED_KEY = 'orbital-synth:solved-puzzles:v1';

const TOOL_TIPS = {
  select: 'Drag elements, bar endpoints, or emitter aim handles · Right-click to erase',
  bar: 'Click and drag to draw a musical string (shorter = higher pitch)',
  well: 'Click anywhere to place an orbital Gravity Well (+)',
  repulsor: 'Click anywhere to place a Gravity Repulsor (-)',
  emitter: 'Click and drag to place an Emitter and aim its launch direction',
  portal: 'Click twice to place a linked Wormhole pair (A, B, C, D)',
  splitter: 'Click anywhere to place a Prism Splitter that forks orbs in two',
  drum: 'Click anywhere to drop a Cosmic Drum Bumper',
  erase: 'Click any unlocked element to remove it',
};

const INST_SHORT = {
  marimba: 'Marim',
  synth: 'Synth',
  harp: 'Harp',
  bass: 'Bass',
  percussion: 'Drum',
};

class OrbitalApp {
  constructor() {
    this.canvas = document.getElementById('stage-canvas');
    this.audio = new SynthEngine();
    this.storage = new PatchStorage();

    this.world = new OrbitalWorld({
      onNote: (ev) => {
        this.audio.playNote(ev);
        this.renderer.emitBurst(ev.x, ev.y, ev.color, 13, 160);
        this.renderer.emitRipple(ev.x, ev.y, ev.color, 58 + ev.velocity * 32);
      },
      onSpawn: (x, y, color) => {
        this.renderer.emitRipple(x, y, color, 34);
      },
      onWarp: (x1, y1, x2, y2, color, pan) => {
        this.audio.playPortalWarp(pan);
        this.renderer.emitBurst(x1, y1, color, 10, 120);
        this.renderer.emitBurst(x2, y2, color, 16, 175);
        this.renderer.emitRipple(x2, y2, color, 66);
      },
      onChime: (chime) => {
        this.renderer.emitBurst(chime.x, chime.y, '#4ade80', 22, 210);
        this.renderer.emitRipple(chime.x, chime.y, '#4ade80', 95);
      },
      onPuzzleSolved: () => this._handlePuzzleSolved(),
    });

    this.renderer = new OrbitalRenderer(this.canvas, this.audio);

    this.mode = 'sandbox'; // 'sandbox' | 'puzzle'
    this.tool = 'select';
    this.drawInstrument = 'marimba';
    this.selectedId = null;
    this.showTrajectories = true;
    this.activePresetId = null;
    this.activePuzzleIdx = 0;
    this.solvedPuzzles = this._loadSolvedSet();

    this.undoStack = [];
    this.redoStack = [];
    this.dragState = null;
    this.ghost = null;
    this.toastTimer = null;
    this.savedPatches = [];
    this.audioUnlocked = false;

    this._cacheDom();
    this._populateStaticControls();
    this._bindEvents();

    this.renderer.resize();
    this.loadPreset(PRESETS[0].id);
    this._initStorage();
    this._updatePuzzleProgressUI();

    this._lastFrame = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      modeSandbox: document.getElementById('mode-sandbox'),
      modePuzzle: document.getElementById('mode-puzzle'),
      puzzleProgressPill: document.getElementById('puzzle-progress-pill'),
      btnPlay: document.getElementById('btn-play'),
      playIcon: document.getElementById('play-icon'),
      playLabel: document.getElementById('play-label'),
      btnClearOrbs: document.getElementById('btn-clear-orbs'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnPaths: document.getElementById('btn-paths'),
      btnRecord: document.getElementById('btn-record'),
      btnMute: document.getElementById('btn-mute'),
      btnDrawer: document.getElementById('btn-drawer'),
      btnDrawerClose: document.getElementById('btn-drawer-close'),
      sidebarDrawer: document.getElementById('sidebar-drawer'),
      drawerBackdrop: document.getElementById('drawer-backdrop'),
      btnClearStage: document.getElementById('btn-clear-stage'),
      audioBanner: document.getElementById('audio-banner'),
      puzzleHud: document.getElementById('puzzle-hud'),
      puzzleLevelTag: document.getElementById('puzzle-level-tag'),
      puzzleTitle: document.getElementById('puzzle-title'),
      puzzleHint: document.getElementById('puzzle-hint'),
      btnPuzzlePrev: document.getElementById('btn-puzzle-prev'),
      btnPuzzleNext: document.getElementById('btn-puzzle-next'),
      btnPuzzleReset: document.getElementById('btn-puzzle-reset'),
      victoryBanner: document.getElementById('victory-banner'),
      victorySub: document.getElementById('victory-sub'),
      btnVictoryReplay: document.getElementById('btn-victory-replay'),
      btnVictoryNext: document.getElementById('btn-victory-next'),
      toolTip: document.getElementById('tool-tip'),
      orbCounter: document.getElementById('orb-counter'),
      toast: document.getElementById('toast'),
      syncBadge: document.getElementById('sync-badge'),
      ctrlBpm: document.getElementById('ctrl-bpm'),
      valBpm: document.getElementById('val-bpm'),
      ctrlScale: document.getElementById('ctrl-scale'),
      ctrlRoot: document.getElementById('ctrl-root'),
      instrumentPicker: document.getElementById('instrument-picker'),
      ctrlGravity: document.getElementById('ctrl-gravity'),
      valGravity: document.getElementById('val-gravity'),
      ctrlWalls: document.getElementById('ctrl-walls'),
      ctrlVol: document.getElementById('ctrl-vol'),
      ctrlDelay: document.getElementById('ctrl-delay'),
      ctrlReverb: document.getElementById('ctrl-reverb'),
      inspectorPanel: document.getElementById('inspector-panel'),
      inspectorTitle: document.getElementById('inspector-title'),
      inspectorBody: document.getElementById('inspector-body'),
      btnDeleteSelected: document.getElementById('btn-delete-selected'),
      sandboxLibrary: document.getElementById('sandbox-library'),
      puzzleLibrary: document.getElementById('puzzle-library'),
      presetList: document.getElementById('preset-list'),
      savedList: document.getElementById('saved-list'),
      puzzleList: document.getElementById('puzzle-list'),
      saveForm: document.getElementById('save-patch-form'),
      patchNameInput: document.getElementById('patch-name-input'),
      toolBtns: Array.from(document.querySelectorAll('.tool-btn[data-tool]')),
    };
  }

  _populateStaticControls() {
    for (const [key, scale] of Object.entries(SCALES)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = scale.name;
      this.dom.ctrlScale.appendChild(opt);
    }

    NOTE_NAMES.forEach((name, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = name;
      this.dom.ctrlRoot.appendChild(opt);
    });

    for (const inst of Object.values(INSTRUMENTS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `inst-chip${inst.id === this.drawInstrument ? ' active' : ''}`;
      btn.style.setProperty('--chip-color', inst.color);
      btn.dataset.inst = inst.id;
      btn.innerHTML = `<span class="inst-dot"></span><span>${INST_SHORT[inst.id]}</span>`;
      btn.addEventListener('click', () => {
        this.drawInstrument = inst.id;
        this.dom.instrumentPicker.querySelectorAll('.inst-chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.inst === inst.id);
        });
      });
      this.dom.instrumentPicker.appendChild(btn);
    }

    this._renderPresetList();
    this._renderPuzzleList();
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());

    // Seamless audio unlock on first user interaction (including iOS touchstart)
    const unlock = () => this._unlockAudio();
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    this.dom.audioBanner.addEventListener('click', () => this._unlockAudio());

    // Mobile controls drawer
    this.dom.btnDrawer?.addEventListener('click', () => this._setDrawerOpen(true));
    this.dom.btnDrawerClose?.addEventListener('click', () => this._setDrawerOpen(false));
    this.dom.drawerBackdrop?.addEventListener('click', () => this._setDrawerOpen(false));

    // Mode switching
    this.dom.modeSandbox.addEventListener('click', () => this.setMode('sandbox'));
    this.dom.modePuzzle.addEventListener('click', () => this.setMode('puzzle'));

    // Transport controls
    this.dom.btnPlay.addEventListener('click', () => this.togglePlay());
    this.dom.btnClearOrbs.addEventListener('click', () => {
      this.world.clearOrbs();
      this.dom.victoryBanner.classList.add('hidden');
    });
    this.dom.btnUndo.addEventListener('click', () => this.undo());
    this.dom.btnRedo.addEventListener('click', () => this.redo());
    this.dom.btnPaths.addEventListener('click', () => {
      this.showTrajectories = !this.showTrajectories;
      this.dom.btnPaths.classList.toggle('active', this.showTrajectories);
    });
    this.dom.btnRecord.addEventListener('click', () => this.toggleRecord());
    this.dom.btnMute.addEventListener('click', () => this.toggleMute());
    this.dom.btnClearStage.addEventListener('click', () => this.clearStage());

    // Tools
    for (const btn of this.dom.toolBtns) {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    }

    // Synth & Physics controls
    this.dom.ctrlBpm.addEventListener('input', () => {
      const bpm = Number(this.dom.ctrlBpm.value);
      this.world.bpm = bpm;
      this.audio.setBpm(bpm);
      this.dom.valBpm.textContent = `${bpm} BPM`;
    });

    this.dom.ctrlScale.addEventListener('change', () => {
      this.audio.setScale(this.dom.ctrlScale.value, Number(this.dom.ctrlRoot.value));
      this._renderInspector();
    });

    this.dom.ctrlRoot.addEventListener('change', () => {
      this.audio.setScale(this.dom.ctrlScale.value, Number(this.dom.ctrlRoot.value));
      this._renderInspector();
    });

    this.dom.ctrlGravity.addEventListener('input', () => {
      if (this.mode === 'puzzle') return;
      const g = Number(this.dom.ctrlGravity.value);
      this.world.worldGravity = g;
      this.dom.valGravity.textContent = g === 0 ? '0 (Zero-G)' : String(g);
    });

    this.dom.ctrlWalls.addEventListener('change', () => {
      if (this.mode === 'puzzle') return;
      this.world.wallBounce = this.dom.ctrlWalls.checked;
    });

    this.dom.ctrlVol.addEventListener('input', () => {
      this.audio.setVolume(Number(this.dom.ctrlVol.value) / 100);
    });
    this.dom.ctrlDelay.addEventListener('input', () => {
      this.audio.setDelayMix(Number(this.dom.ctrlDelay.value) / 100);
    });
    this.dom.ctrlReverb.addEventListener('input', () => {
      this.audio.setReverbMix(Number(this.dom.ctrlReverb.value) / 100);
    });

    // Inspector delete
    this.dom.btnDeleteSelected.addEventListener('click', () => {
      if (this.selectedId) this._deleteElement(this.selectedId);
    });

    // Save patch form
    this.dom.saveForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._saveCurrentPatch();
    });

    // Puzzle navigation
    this.dom.btnPuzzlePrev.addEventListener('click', () => {
      this.loadPuzzle((this.activePuzzleIdx - 1 + PUZZLES.length) % PUZZLES.length);
    });
    this.dom.btnPuzzleNext.addEventListener('click', () => {
      this.loadPuzzle((this.activePuzzleIdx + 1) % PUZZLES.length);
    });
    this.dom.btnPuzzleReset.addEventListener('click', () => this.loadPuzzle(this.activePuzzleIdx));
    this.dom.btnVictoryReplay.addEventListener('click', () => this.loadPuzzle(this.activePuzzleIdx));
    this.dom.btnVictoryNext.addEventListener('click', () => {
      this.loadPuzzle((this.activePuzzleIdx + 1) % PUZZLES.length);
    });

    // Canvas pointer interactions
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
    this.canvas.addEventListener('pointercancel', () => {
      this.dragState = null;
      this.ghost = null;
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const pt = this.renderer.screenToWorld(e.clientX, e.clientY);
      const hit = this.world.hitTest(pt.x, pt.y);
      if (hit && !hit.element.locked) {
        this._deleteElement(hit.element.id);
      }
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === ' ') {
        e.preventDefault();
        this.togglePlay();
      } else if (key === 'c') {
        this.world.clearOrbs();
      } else if (key === 't') {
        this.showTrajectories = !this.showTrajectories;
        this.dom.btnPaths.classList.toggle('active', this.showTrajectories);
      } else if (key === 'm') {
        this.toggleMute();
      } else if (key === 'delete' || key === 'backspace') {
        if (this.selectedId) this._deleteElement(this.selectedId);
      } else if (key === '1' || key === 'v') this.setTool('select');
      else if (key === '2') this.setTool('bar');
      else if (key === '3') this.setTool('well');
      else if (key === '4') this.setTool('repulsor');
      else if (key === '5') this.setTool('emitter');
      else if (key === '6') this.setTool('portal');
      else if (key === '7') this.setTool('splitter');
      else if (key === '8') this.setTool('drum');
      else if (key === '9' || key === 'x') this.setTool('erase');
    });
  }

  async _unlockAudio() {
    if (this.audioUnlocked) return;
    try {
      await this.audio.ensureStarted();
      this.audioUnlocked = true;
      this.dom.audioBanner.classList.add('hidden');
      trackEvent('orbital-synth', 'start');
    } catch {
      // Will retry on next user gesture
    }
  }

  async _initStorage() {
    const online = await this.storage.checkHealth();
    this.dom.syncBadge.textContent = online ? 'Go Server Synced' : 'Local Storage';
    this.dom.syncBadge.classList.toggle('online', online);
    await this._refreshSavedPatches();
  }

  async _refreshSavedPatches() {
    this.savedPatches = await this.storage.list();
    this._renderSavedList();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.world.mode = mode;
    this.selectedId = null;
    this.dom.victoryBanner.classList.add('hidden');

    this.dom.modeSandbox.classList.toggle('active', mode === 'sandbox');
    this.dom.modePuzzle.classList.toggle('active', mode === 'puzzle');
    this.dom.puzzleHud.classList.toggle('hidden', mode !== 'puzzle');
    this.dom.sandboxLibrary.classList.toggle('hidden', mode !== 'sandbox');
    this.dom.puzzleLibrary.classList.toggle('hidden', mode !== 'puzzle');

    // Lock world gravity & wall controls in puzzle mode so level physics stay fair
    this.dom.ctrlGravity.disabled = mode === 'puzzle';
    this.dom.ctrlWalls.disabled = mode === 'puzzle';

    if (mode === 'puzzle') {
      this.loadPuzzle(this.activePuzzleIdx);
    } else {
      this._clearPuzzleBadges();
      this.loadPreset(this.activePresetId || PRESETS[0].id);
    }
  }

  setTool(tool) {
    // Check if tool is allowed in current puzzle
    if (this.mode === 'puzzle' && tool !== 'select' && tool !== 'erase') {
      const rem = this._getPuzzleRemaining(tool);
      if (rem <= 0) {
        this.showToast(`No ${tool} pieces left in this puzzle's budget`);
        return;
      }
    }
    this.tool = tool;
    for (const btn of this.dom.toolBtns) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    }
    this.dom.toolTip.textContent = TOOL_TIPS[tool] || '';
    this.canvas.style.cursor = tool === 'select' ? 'default' : (tool === 'erase' ? 'not-allowed' : 'crosshair');
  }

  togglePlay() {
    this.world.playing = !this.world.playing;
    this.dom.playIcon.textContent = this.world.playing ? '❚❚' : '▶';
    this.dom.playLabel.textContent = this.world.playing ? 'Pause' : 'Play';
  }

  toggleMute() {
    const next = !this.audio.muted;
    this.audio.setMuted(next);
    this.dom.btnMute.textContent = next ? '🔇' : '🔊';
    this.dom.btnMute.classList.toggle('active', next);
  }

  async toggleRecord() {
    if (!this.audio.recording) {
      await this._unlockAudio();
      await this.audio.startRecording();
      this.dom.btnRecord.classList.add('recording');
      this.dom.btnRecord.textContent = '■ Stop WAV';
      this.showToast('Recording stereo audio…');
    } else {
      const blob = this.audio.stopRecording();
      this.dom.btnRecord.classList.remove('recording');
      this.dom.btnRecord.textContent = '● Rec WAV';
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `orbital-synth-${new Date().toISOString().replace(/[:.]/g, '-')}.wav`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        this.showToast('Exported stereo WAV recording!');
      }
    }
  }

  clearStage() {
    this._pushUndo();
    if (this.mode === 'puzzle') {
      // Remove only player-placed (unlocked) elements
      this.world.elements = this.world.elements.filter((e) => e.locked);
      this.world.clearOrbs();
      this.dom.victoryBanner.classList.add('hidden');
      this._updatePuzzleBudgets();
    } else {
      this.world.clearAll();
      this.activePresetId = null;
      this._renderPresetList();
    }
    this.selectedId = null;
    this._renderInspector();
  }

  loadPreset(presetId) {
    const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
    this.activePresetId = preset.id;
    this.undoStack = [];
    this.redoStack = [];
    this._updateUndoButtons();

    this.world.importState(preset.state);
    this.audio.setBpm(preset.state.bpm);
    this.audio.setScale(preset.scale, preset.root);

    this._syncControlsFromState(preset.scale, preset.root);
    this.selectedId = null;
    this._renderInspector();
    this._renderPresetList();
    this.showToast(`Loaded "${preset.name}"`);
  }

  loadPuzzle(index) {
    this.activePuzzleIdx = clamp(index, 0, PUZZLES.length - 1);
    const pz = PUZZLES[this.activePuzzleIdx];
    this.undoStack = [];
    this.redoStack = [];
    this._updateUndoButtons();
    this.dom.victoryBanner.classList.add('hidden');

    this.world.importState(pz.state);
    this.world.playing = true;
    this.dom.playIcon.textContent = '❚❚';
    this.dom.playLabel.textContent = 'Pause';
    this.audio.setBpm(pz.state.bpm);
    this.audio.setScale(pz.scale, pz.root);
    this._syncControlsFromState(pz.scale, pz.root);

    this.dom.puzzleLevelTag.textContent = `LEVEL ${pz.index} / ${PUZZLES.length}`;
    this.dom.puzzleTitle.textContent = pz.title;
    this.dom.puzzleHint.textContent = pz.hint;

    this.selectedId = null;
    this._renderInspector();
    this._updatePuzzleBudgets();
    this._renderPuzzleList();

    // Auto-select the first available budgeted tool so players can start right away
    const firstBudgetTool = Object.keys(pz.budget).find((k) => (pz.budget[k] || 0) > 0);
    if (firstBudgetTool) this.setTool(firstBudgetTool);
    else this.setTool('select');
  }

  _syncControlsFromState(scaleKey, rootIdx) {
    this.dom.ctrlBpm.value = String(this.world.bpm);
    this.dom.valBpm.textContent = `${this.world.bpm} BPM`;
    this.dom.ctrlGravity.value = String(this.world.worldGravity);
    this.dom.valGravity.textContent = this.world.worldGravity === 0 ? '0 (Zero-G)' : String(this.world.worldGravity);
    this.dom.ctrlWalls.checked = !!this.world.wallBounce;
    if (scaleKey) this.dom.ctrlScale.value = scaleKey;
    if (rootIdx !== undefined) this.dom.ctrlRoot.value = String(rootIdx);
  }

  _handlePuzzleSolved() {
    const pz = PUZZLES[this.activePuzzleIdx];
    if (!pz) return;
    this.solvedPuzzles.add(pz.id);
    this._saveSolvedSet();
    trackEvent('orbital-synth', 'victory', { sector: pz.index });
    this._updatePuzzleProgressUI();
    this._renderPuzzleList();
    this.audio.playVictoryFanfare();

    const isLast = this.activePuzzleIdx >= PUZZLES.length - 1;
    this.dom.victorySub.textContent = isLast
      ? 'You solved all 8 Harmony Puzzles! Try Sandbox mode to compose your own.'
      : `"${pz.title}" resonated cleanly! Ready for the next level?`;
    this.dom.btnVictoryNext.textContent = isLast ? 'Replay From Level 1' : 'Next Puzzle →';
    this.dom.victoryBanner.classList.remove('hidden');
  }

  _getPuzzleRemaining(toolKey) {
    if (this.mode !== 'puzzle') return Infinity;
    const pz = PUZZLES[this.activePuzzleIdx];
    const allowed = pz.budget[toolKey] || 0;
    let used = 0;
    for (const el of this.world.elements) {
      if (el.locked) continue;
      if (toolKey === 'well' && el.type === 'well' && !el.repulse) used++;
      else if (toolKey === 'repulsor' && el.type === 'well' && el.repulse) used++;
      else if (el.type === toolKey) used++;
    }
    return Math.max(0, allowed - used);
  }

  _updatePuzzleBudgets() {
    if (this.mode !== 'puzzle') return;
    const pz = PUZZLES[this.activePuzzleIdx];
    const budgetKeys = ['bar', 'well', 'repulsor', 'emitter', 'portal', 'splitter', 'drum'];
    for (const key of budgetKeys) {
      const btn = this.dom.toolBtns.find((b) => b.dataset.tool === key);
      const badge = btn?.querySelector('.tool-badge');
      if (!btn || !badge) continue;
      const total = pz.budget[key] || 0;
      const rem = this._getPuzzleRemaining(key);
      if (total > 0) {
        badge.textContent = String(rem);
        badge.classList.add('visible');
        badge.classList.toggle('empty', rem === 0);
        btn.disabled = false;
      } else {
        badge.classList.remove('visible');
        btn.disabled = true;
      }
    }
  }

  _clearPuzzleBadges() {
    for (const btn of this.dom.toolBtns) {
      btn.disabled = false;
      const badge = btn.querySelector('.tool-badge');
      if (badge) badge.classList.remove('visible');
    }
  }

  // Undo / Redo helpers
  _snapshot() {
    return JSON.stringify(this.world.exportState());
  }

  _pushUndo() {
    this.undoStack.push(this._snapshot());
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
    this._updateUndoButtons();
  }

  undo() {
    if (this.undoStack.length === 0) return;
    this.redoStack.push(this._snapshot());
    const prev = JSON.parse(this.undoStack.pop());
    this.world.importState(prev);
    this.selectedId = null;
    this._syncControlsFromState();
    this._renderInspector();
    this._updateUndoButtons();
    this._updatePuzzleBudgets();
  }

  redo() {
    if (this.redoStack.length === 0) return;
    this.undoStack.push(this._snapshot());
    const next = JSON.parse(this.redoStack.pop());
    this.world.importState(next);
    this.selectedId = null;
    this._syncControlsFromState();
    this._renderInspector();
    this._updateUndoButtons();
    this._updatePuzzleBudgets();
  }

  _updateUndoButtons() {
    this.dom.btnUndo.disabled = this.undoStack.length === 0;
    this.dom.btnRedo.disabled = this.redoStack.length === 0;
  }

  // Interactive Pointer Handling
  _onPointerDown(e) {
    if (e.button !== 0) return;
    this._unlockAudio();
    this.canvas.setPointerCapture(e.pointerId);

    const pt = this.renderer.screenToWorld(e.clientX, e.clientY);
    const wx = clamp(pt.x, 12, WORLD_W - 12);
    const wy = clamp(pt.y, 12, WORLD_H - 12);
    const touchPad = e.pointerType === 'touch' ? 14 : 0;

    if (this.tool === 'erase') {
      const hit = this.world.hitTest(wx, wy, touchPad);
      if (hit && !hit.element.locked) {
        this._deleteElement(hit.element.id);
      }
      return;
    }

    if (this.tool === 'select') {
      const hit = this.world.hitTest(wx, wy, touchPad);
      if (!hit) {
        this.selectedId = null;
        this._renderInspector();
        return;
      }
      this.selectedId = hit.element.id;
      this._renderInspector();
      if (!hit.element.locked) {
        this._pushUndo();
        this.dragState = {
          kind: 'move',
          element: hit.element,
          part: hit.part,
          startX: wx,
          startY: wy,
          orig: { ...hit.element },
        };
      }
      return;
    }

    // Check puzzle tool budget before creating
    if (this.mode === 'puzzle' && this._getPuzzleRemaining(this.tool) <= 0) {
      this.showToast(`Budget empty for ${this.tool} — move or remove an existing one`);
      return;
    }

    if (this.tool === 'bar') {
      this.dragState = { kind: 'draw-bar', x1: wx, y1: wy };
      this.ghost = { type: 'bar', x1: wx, y1: wy, x2: wx, y2: wy, instrument: this.drawInstrument };
      return;
    }

    if (this.tool === 'emitter') {
      this.dragState = { kind: 'draw-emitter', x: wx, y: wy };
      this.ghost = { type: 'emitter', x: wx, y: wy, x2: wx + 40, y2: wy };
      return;
    }

    // Single-click placements: well, repulsor, portal, splitter, drum
    this._pushUndo();
    let created = null;

    if (this.tool === 'well' || this.tool === 'repulsor') {
      created = this.world.addElement({
        type: 'well',
        x: wx,
        y: wy,
        strength: 105000,
        radius: 26,
        repulse: this.tool === 'repulsor',
      });
    } else if (this.tool === 'portal') {
      const pairId = this._pickNextPortalPair();
      created = this.world.addElement({
        type: 'portal',
        x: wx,
        y: wy,
        pairId,
        color: PORTAL_COLORS[pairId],
        exitAngle: null,
        radius: 25,
      });
      const count = this.world.elements.filter((el) => el.type === 'portal' && el.pairId === pairId).length;
      if (count === 1) {
        this.showToast(`Placed Portal ${pairId} entrance — click again to place its linked exit`);
      } else {
        this.showToast(`Linked Portal ${pairId} pair ready!`);
      }
    } else if (this.tool === 'splitter') {
      created = this.world.addElement({
        type: 'splitter',
        x: wx,
        y: wy,
        spreadDeg: 24,
        radius: 22,
        instrument: 'harp',
        degree: 9,
      });
    } else if (this.tool === 'drum') {
      const existingDrums = this.world.elements.filter((el) => el.type === 'drum').length;
      created = this.world.addElement({
        type: 'drum',
        x: wx,
        y: wy,
        radius: 26,
        drumIndex: existingDrums % 4,
        restitution: 1.08,
      });
    }

    if (created) {
      this.selectedId = created.id;
      this.renderer.emitRipple(wx, wy, '#38bdf8', 48);
      this._onPuzzleEdited();
      this._renderInspector();
      this._updatePuzzleBudgets();
      if (this.mode === 'puzzle' && this._getPuzzleRemaining(this.tool) <= 0) {
        this.setTool('select');
      }
    }
  }

  _onPointerMove(e) {
    if (!this.dragState) return;
    const pt = this.renderer.screenToWorld(e.clientX, e.clientY);
    const wx = clamp(pt.x, 12, WORLD_W - 12);
    const wy = clamp(pt.y, 12, WORLD_H - 12);

    if (this.dragState.kind === 'draw-bar') {
      this.ghost.x2 = wx;
      this.ghost.y2 = wy;
      return;
    }

    if (this.dragState.kind === 'draw-emitter') {
      this.ghost.x2 = wx;
      this.ghost.y2 = wy;
      return;
    }

    if (this.dragState.kind === 'move') {
      const { element, part, startX, startY, orig } = this.dragState;
      const dx = wx - startX;
      const dy = wy - startY;

      if (element.type === 'bar') {
        if (part === 'p1') {
          element.x1 = wx;
          element.y1 = wy;
        } else if (part === 'p2') {
          element.x2 = wx;
          element.y2 = wy;
        } else {
          element.x1 = clamp(orig.x1 + dx, 12, WORLD_W - 12);
          element.y1 = clamp(orig.y1 + dy, 12, WORLD_H - 12);
          element.x2 = clamp(orig.x2 + dx, 12, WORLD_W - 12);
          element.y2 = clamp(orig.y2 + dy, 12, WORLD_H - 12);
        }
        if (element.autoPitch) {
          element.degree = barLengthToDegree(dist(element.x1, element.y1, element.x2, element.y2));
        }
      } else if (part === 'handle' && element.type === 'emitter') {
        element.angle = Math.atan2(wy - element.y, wx - element.x);
      } else if (part === 'handle' && element.type === 'portal') {
        element.exitAngle = Math.atan2(wy - element.y, wx - element.x);
      } else {
        element.x = clamp(orig.x + dx, 16, WORLD_W - 16);
        element.y = clamp(orig.y + dy, 16, WORLD_H - 16);
      }
      this._onPuzzleEdited(false);
    }
  }

  _onPointerUp(e) {
    if (!this.dragState) return;
    const state = this.dragState;
    this.dragState = null;

    if (state.kind === 'draw-bar' && this.ghost) {
      const { x1, y1, x2, y2, instrument } = this.ghost;
      this.ghost = null;
      if (dist(x1, y1, x2, y2) >= 28) {
        this._pushUndo();
        const bar = this.world.addElement({
          type: 'bar',
          x1,
          y1,
          x2,
          y2,
          instrument,
          autoPitch: true,
          restitution: 0.96,
        });
        this.selectedId = bar.id;
        // Preview note immediately on draw!
        this.audio.playNote({
          instrument: bar.instrument,
          degree: bar.degree,
          velocity: 0.65,
          pan: clamp(((x1 + x2) / 2 / WORLD_W) * 2 - 1, -0.8, 0.8),
        });
        this._onPuzzleEdited();
        this._renderInspector();
        this._updatePuzzleBudgets();
        if (this.mode === 'puzzle' && this._getPuzzleRemaining('bar') <= 0) {
          this.setTool('select');
        }
      }
      return;
    }

    if (state.kind === 'draw-emitter' && this.ghost) {
      const { x, y, x2, y2 } = this.ghost;
      this.ghost = null;
      const angle = dist(x, y, x2, y2) > 10 ? Math.atan2(y2 - y, x2 - x) : 0;
      this._pushUndo();
      const em = this.world.addElement({
        type: 'emitter',
        x,
        y,
        angle,
        speed: 315,
        rateBeats: 2,
        phaseBeats: 0,
        orbLife: 18,
        color: '#38bdf8',
      });
      this.selectedId = em.id;
      this._onPuzzleEdited();
      this._renderInspector();
      this._updatePuzzleBudgets();
      return;
    }

    if (state.kind === 'move') {
      this._renderInspector();
    }

    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released
    }
  }

  _pickNextPortalPair() {
    const ids = ['A', 'B', 'C', 'D'];
    for (const id of ids) {
      const count = this.world.elements.filter((e) => e.type === 'portal' && e.pairId === id).length;
      if (count === 1) return id;
    }
    for (const id of ids) {
      const count = this.world.elements.filter((e) => e.type === 'portal' && e.pairId === id).length;
      if (count === 0) return id;
    }
    return 'A';
  }

  _deleteElement(id) {
    const el = this.world.getElement(id);
    if (!el || el.locked) return;
    this._pushUndo();
    this.world.removeElement(id);
    if (this.selectedId === id) this.selectedId = null;
    this._onPuzzleEdited();
    this._renderInspector();
    this._updatePuzzleBudgets();
  }

  _onPuzzleEdited(clearOrbs = false) {
    if (this.mode !== 'puzzle') return;
    // Reset lit chimes when editing puzzle layout so solutions stay genuine
    for (const el of this.world.elements) {
      if (el.type === 'chime') {
        el.hit = false;
        el.hitTimer = 0;
      }
    }
    this.world.puzzleSolved = false;
    this.dom.victoryBanner.classList.add('hidden');
    if (clearOrbs) this.world.clearOrbs();
  }

  // Contextual Inspector Panel
  _renderInspector() {
    const el = this.selectedId ? this.world.getElement(this.selectedId) : null;
    if (!el) {
      this.dom.inspectorPanel.classList.add('hidden');
      return;
    }

    this.dom.inspectorPanel.classList.remove('hidden');
    this.dom.btnDeleteSelected.disabled = !!el.locked;
    const body = this.dom.inspectorBody;
    body.innerHTML = '';

    const typeNames = {
      bar: 'Musical Bar',
      well: el.repulse ? 'Gravity Repulsor' : 'Gravity Well',
      emitter: 'Orb Emitter',
      portal: `Wormhole ${el.pairId}`,
      splitter: 'Prism Splitter',
      drum: 'Cosmic Drum',
      chime: 'Target Chime',
    };
    this.dom.inspectorTitle.textContent = `${typeNames[el.type] || el.type}${el.locked ? ' (Locked)' : ''}`;

    if (el.locked) {
      body.innerHTML = '<div class="empty-note">Locked puzzle fixture — route orbs around or through it.</div>';
      return;
    }

    if (el.type === 'bar') {
      this._addSelect(body, 'Voice', Object.values(INSTRUMENTS).map((i) => [i.id, i.name]), el.instrument, (val) => {
        el.instrument = val;
      });
      this._addCheckbox(body, 'Auto-pitch from length', el.autoPitch, (checked) => {
        el.autoPitch = checked;
        if (checked) el.degree = barLengthToDegree(dist(el.x1, el.y1, el.x2, el.y2));
        this._renderInspector();
      });
      if (!el.autoPitch) {
        const noteLabel = (v) =>
          el.instrument === 'percussion'
            ? DRUM_LABELS[v % 4]
            : this.audio.getNoteInfo(v, el.instrument === 'bass' ? -1 : 0).name;
        this._addSlider(body, 'Scale Note', 0, 16, 1, el.degree, noteLabel, (v) => {
          el.degree = v;
        });
      }
      this._addSlider(body, 'Bounce', 0.65, 1.15, 0.01, el.restitution, (v) => `${Math.round(v * 100)}%`, (v) => {
        el.restitution = v;
      });
    } else if (el.type === 'well') {
      this._addCheckbox(body, 'Repulsor mode (push away)', el.repulse, (checked) => {
        if (this.mode === 'puzzle') return;
        el.repulse = checked;
        this._renderInspector();
      }, this.mode === 'puzzle');
      this._addSlider(body, 'Strength', 35000, 220000, 5000, el.strength, (v) => `${Math.round(v / 1000)}k`, (v) => {
        el.strength = v;
      });
    } else if (el.type === 'emitter') {
      this._addSlider(body, 'Launch Speed', 140, 560, 5, el.speed, (v) => `${v} px/s`, (v) => {
        el.speed = v;
      });
      this._addSelect(
        body,
        'Beat Division',
        [
          ['0.5', '1/2 Beat (8th)'],
          ['1', '1 Beat (Quarter)'],
          ['1.5', '1.5 Beats (Dotted)'],
          ['2', '2 Beats (Half)'],
          ['3', '3 Beats (Polyrhythm)'],
          ['4', '4 Beats (Bar)'],
        ],
        String(el.rateBeats),
        (v) => {
          el.rateBeats = Number(v);
        }
      );
      const deg = Math.round(((el.angle * 180) / Math.PI + 360) % 360);
      this._addSlider(body, 'Aim Angle', 0, 359, 1, deg, (v) => `${v}°`, (v) => {
        el.angle = (v * Math.PI) / 180;
      });
    } else if (el.type === 'portal') {
      this._addSelect(
        body,
        'Portal Pair',
        ['A', 'B', 'C', 'D'].map((id) => [id, `Pair ${id}`]),
        el.pairId,
        (v) => {
          el.pairId = v;
          el.color = PORTAL_COLORS[v];
          this._renderInspector();
        }
      );
      const hasCustom = el.exitAngle !== null && el.exitAngle !== undefined;
      this._addCheckbox(body, 'Redirect exit direction', hasCustom, (checked) => {
        el.exitAngle = checked ? 0 : null;
        this._renderInspector();
      });
      if (hasCustom) {
        const deg = Math.round(((el.exitAngle * 180) / Math.PI + 360) % 360);
        this._addSlider(body, 'Exit Angle', 0, 359, 1, deg, (v) => `${v}°`, (v) => {
          el.exitAngle = (v * Math.PI) / 180;
        });
      }
    } else if (el.type === 'splitter') {
      this._addSlider(body, 'Fork Spread', 8, 55, 1, el.spreadDeg, (v) => `±${v}°`, (v) => {
        el.spreadDeg = v;
      });
      this._addSelect(body, 'Chime Voice', Object.values(INSTRUMENTS).map((i) => [i.id, i.name]), el.instrument, (val) => {
        el.instrument = val;
      });
    } else if (el.type === 'drum') {
      this._addSelect(
        body,
        'Drum Voice',
        DRUM_LABELS.map((lbl, idx) => [String(idx), lbl]),
        String(el.drumIndex),
        (v) => {
          el.drumIndex = Number(v);
        }
      );
      this._addSlider(body, 'Kick Power', 0.9, 1.3, 0.02, el.restitution, (v) => `${Math.round(v * 100)}%`, (v) => {
        el.restitution = v;
      });
    }
  }

  _addSlider(container, label, min, max, step, value, format, onChange) {
    const row = document.createElement('div');
    row.className = 'control-row';
    const lbl = document.createElement('label');
    const strong = document.createElement('strong');
    strong.textContent = format(value);
    lbl.append(label, strong);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      strong.textContent = format(v);
      onChange(v);
    });
    row.append(lbl, input);
    container.appendChild(row);
  }

  _addSelect(container, label, options, value, onChange) {
    const col = document.createElement('div');
    col.className = 'control-col';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    const sel = document.createElement('select');
    for (const [val, text] of options) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      if (val === value) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    col.append(lbl, sel);
    container.appendChild(col);
  }

  _addCheckbox(container, label, checked, onChange, disabled = false) {
    const row = document.createElement('label');
    row.className = 'checkbox-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!checked;
    cb.disabled = disabled;
    cb.addEventListener('change', () => onChange(cb.checked));
    const span = document.createElement('span');
    span.textContent = label;
    row.append(cb, span);
    container.appendChild(row);
  }

  // Lists Rendering
  _renderPresetList() {
    this.dom.presetList.innerHTML = '';
    for (const preset of PRESETS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `list-card${this.activePresetId === preset.id ? ' active' : ''}`;
      card.innerHTML = `
        <div class="list-card-main">
          <div class="list-card-title">${preset.name}</div>
          <div class="list-card-sub">${preset.subtitle}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        this.loadPreset(preset.id);
        this._setDrawerOpen(false);
      });
      this.dom.presetList.appendChild(card);
    }
  }

  _renderSavedList() {
    this.dom.savedList.innerHTML = '';
    if (this.savedPatches.length === 0) {
      this.dom.savedList.innerHTML = '<div class="empty-note">No saved patches yet. Build something wild and save it!</div>';
      return;
    }

    for (const patch of this.savedPatches) {
      const row = document.createElement('div');
      row.className = 'list-card';
      const main = document.createElement('div');
      main.className = 'list-card-main';
      main.innerHTML = `
        <div class="list-card-title">${this._escape(patch.name)}</div>
        <div class="list-card-sub">${patch.data?.elements?.length ?? 0} pieces · ${patch.data?.bpm ?? 116} BPM</div>
      `;
      main.addEventListener('click', () => {
        this._loadSavedPatch(patch);
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini-btn danger';
      del.textContent = '✕';
      del.title = 'Delete patch';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.storage.remove(patch.id);
        await this._refreshSavedPatches();
        this.showToast(`Deleted "${patch.name}"`);
      });

      row.append(main, del);
      this.dom.savedList.appendChild(row);
    }
  }

  _renderPuzzleList() {
    this.dom.puzzleList.innerHTML = '';
    PUZZLES.forEach((pz, idx) => {
      const solved = this.solvedPuzzles.has(pz.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `list-card${this.activePuzzleIdx === idx ? ' active' : ''}`;
      card.innerHTML = `
        <div class="list-card-main">
          <div class="list-card-title">${pz.index}. ${pz.title}</div>
          <div class="list-card-sub">${Object.entries(pz.budget).map(([k, v]) => `${v}× ${k}`).join(', ')}</div>
        </div>
        ${solved ? '<span class="check-badge">✓</span>' : ''}
      `;
      card.addEventListener('click', () => {
        this.loadPuzzle(idx);
        this._setDrawerOpen(false);
      });
      this.dom.puzzleList.appendChild(card);
    });
  }

  async _saveCurrentPatch() {
    const name = this.dom.patchNameInput.value.trim();
    if (!name) return;
    const payload = {
      ...this.world.exportState(),
      scale: this.audio.scaleKey,
      root: this.audio.rootIndex,
    };
    try {
      const saved = await this.storage.save(name, payload);
      this.dom.patchNameInput.value = '';
      await this._refreshSavedPatches();
      this.showToast(`Saved "${saved.name}"`);
    } catch (err) {
      this.showToast(`Save failed: ${err.message}`);
    }
  }

  _loadSavedPatch(patch) {
    if (!patch?.data) return;
    this.activePresetId = null;
    this.undoStack = [];
    this.redoStack = [];
    this._updateUndoButtons();

    this.world.importState(patch.data);
    this.audio.setBpm(patch.data.bpm ?? 116);
    if (patch.data.scale) {
      this.audio.setScale(patch.data.scale, patch.data.root ?? 0);
    }
    this._syncControlsFromState(patch.data.scale, patch.data.root);
    this.selectedId = null;
    this._renderInspector();
    this._renderPresetList();
    this.showToast(`Loaded "${patch.name}"`);
  }

  _loadSolvedSet() {
    try {
      const raw = localStorage.getItem(SOLVED_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  }

  _saveSolvedSet() {
    try {
      localStorage.setItem(SOLVED_KEY, JSON.stringify(Array.from(this.solvedPuzzles)));
    } catch {
      // Ignore
    }
  }

  _updatePuzzleProgressUI() {
    this.dom.puzzleProgressPill.textContent = `${this.solvedPuzzles.size}/${PUZZLES.length}`;
  }

  _setDrawerOpen(open) {
    if (!this.dom.sidebarDrawer) return;
    this.dom.sidebarDrawer.classList.toggle('open', !!open);
    this.dom.drawerBackdrop?.classList.toggle('hidden', !open);
  }

  showToast(msg) {
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.dom.toast.classList.add('hidden');
    }, 2600);
  }

  _escape(str) {
    return String(str).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._lastFrame) / 1000);
    this._lastFrame = now;

    this.world.step(dt);
    this.renderer.updateEffects(dt);
    this.renderer.render(this.world, {
      selectedId: this.selectedId,
      showTrajectories: this.showTrajectories,
      ghost: this.ghost,
    });

    this.dom.orbCounter.textContent = `${this.world.orbs.length} orb${this.world.orbs.length === 1 ? '' : 's'}`;
    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__orbitalSynth = new OrbitalApp();
});
