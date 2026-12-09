// OTel & Alloy Ops (Desktop SRE & OpenTelemetry Pipeline Simulator)
// Full 4-signal live influx/cardinality control deck, swappable pipeline topologies,
// multi-standard OTel Collector YAML (v0.120+ / v0.100) + Grafana Alloy (v1.9+ Multi-WAL / v1.2)
// export & browser-local config importer/linter, NGINX X-Scope-OrgID, live OTLP Wire JSON probe,
// 12 guided SRE incidents, Endless On-Call, and ?mode=lab shortcut.

import { AlloyAudio } from './audio.js';
import { SCENARIOS, LAB_PRESETS, CONFIG_STANDARDS, TOPOLOGY_PRESETS } from './scenarios.js';
import { SAMPLE_IMPORT_CONFIGS } from './configparser.js';
import { AlloyPipelineSim } from './sim.js';
import { AlloyOpsRenderer } from './renderer.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('alloy-ops');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:alloy-ops';
const PROGRESS_KEY = 'traceflow-alloy-ops:campaign:v1';

const NODE_META = {
  workload:  { title: 'WORKLOAD INFLUX',    sub: '4 OTel Signals · Cardinality & Shape' },
  collector: { title: 'EDGE COLLECTOR',     sub: 'otelcol-agent · DaemonSet / Sidecar' },
  nginx:     { title: 'PROXY / LOAD BAL.',  sub: 'NGINX · L4 TCP vs L7 HTTP/gRPC' },
  gateway:   { title: 'GATEWAY POOL',       sub: 'otelcol-gateway · spanmetrics & Tail' },
  ingester:  { title: 'EXPORTER / WAL',     sub: 'sending_queue · file_storage & Retries' },
  mimir:     { title: 'BACKENDS (LGTM+P)',  sub: 'Mimir · Loki · Tempo · Pyroscope' },
  loki:      { title: 'BACKENDS (LGTM+P)',  sub: 'Mimir · Loki · Tempo · Pyroscope' },
  tempo:     { title: 'BACKENDS (LGTM+P)',  sub: 'Mimir · Loki · Tempo · Pyroscope' },
  pyroscope: { title: 'BACKENDS (LGTM+P)',  sub: 'Mimir · Loki · Tempo · Pyroscope' },
  grafana:   { title: 'BACKENDS (LGTM+P)',  sub: 'SLO · Error Visibility · Compliance' },
};

class AlloyOpsGame {
  constructor() {
    this.canvas = document.getElementById('ops-canvas');
    this.audio = new AlloyAudio();
    this.renderer = new AlloyOpsRenderer(this.canvas);
    this.sim = new AlloyPipelineSim({
      onAlert: (lvl) => this.audio.playAlert(lvl),
      onScenarioComplete: (res) => this._handleScenarioComplete(res),
      onEndlessOver: (res) => this._handleEndlessOver(res),
    });

    this.scenarioIdx = 0;
    this.selectedNode = 'collector';
    this.hoverNode = null;
    this.inspMode = 'tune';          // 'tune' | 'config' | 'wire'
    this.configStandard = 'otel_120'; // 'otel_120' | 'otel_100' | 'alloy_19' | 'alloy_12'
    this.importOpen = false;
    this.importDraft = '';
    this.lastImportResult = null;
    this.wireSignal = 'metrics';      // 'metrics' | 'logs' | 'traces' | 'profiles'
    this.speedMult = 1;
    this.campaignScore = this._loadCampaignScore();
    this.lastRunScore = 0;
    this.scoreSubmitted = false;
    this.runStartMs = performance.now();
    this.toastTimer = null;
    this.uiAcc = 0;

    this._cacheDom();
    this._buildScenarioSelect();
    wireScoreForm(this.dom.scoreForm, this.dom.scoreName);
    this._bindEvents();

    // Direct live demo shortcut: ?mode=lab skips overlay and opens Live OTel Simulation Lab with 0·Src!
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'lab') {
      const labIdx = SCENARIOS.findIndex((s) => s.sandbox);
      this._loadScenario(labIdx >= 0 ? labIdx : SCENARIOS.length - 1, false);
      this.selectedNode = 'workload';
      this.dom.overlay.classList.add('hidden');
      this._renderInspector();
    } else {
      this._loadScenario(0, true);
    }

    this.renderer.resize();
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this.renderer.resize());
      this._ro.observe(this.canvas.parentElement);
    }

    this._refreshLeaderboard();
    this._last = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _cacheDom() {
    this.dom = {
      scenarioSelect: document.getElementById('scenario-select'),
      kpiSlo: document.getElementById('kpi-slo'),
      kpiDrop: document.getElementById('kpi-drop'),
      kpiSeries: document.getElementById('kpi-series'),
      kpiErrVis: document.getElementById('kpi-errvis'),
      kpiCost: document.getElementById('kpi-cost'),
      kpiGoalLbl: document.getElementById('kpi-goal-lbl'),
      kpiGoal: document.getElementById('kpi-goal'),
      btnPause: document.getElementById('btn-pause'),
      btnSpeed: document.getElementById('btn-speed'),
      btnReset: document.getElementById('btn-reset'),
      btnMute: document.getElementById('btn-mute'),
      briefSev: document.getElementById('brief-sev'),
      briefSummary: document.getElementById('brief-summary'),
      briefHint: document.getElementById('brief-hint'),
      briefFill: document.getElementById('brief-fill'),
      chaosBar: document.getElementById('chaos-bar'),
      toast: document.getElementById('ops-toast'),
      overlay: document.getElementById('overlay'),
      ovKicker: document.getElementById('ov-kicker'),
      ovTitle: document.getElementById('ov-title'),
      ovDesc: document.getElementById('ov-desc'),
      ovStats: document.getElementById('ov-stats'),
      statStars: document.getElementById('stat-stars'),
      statScore: document.getElementById('stat-score'),
      statSlo: document.getElementById('stat-slo'),
      statCost: document.getElementById('stat-cost'),
      scoreForm: document.getElementById('score-form'),
      scoreName: document.getElementById('score-name'),
      lbBox: document.getElementById('leaderboard-box'),
      lbList: document.getElementById('leaderboard-list'),
      btnStart: document.getElementById('btn-start'),
      btnNext: document.getElementById('btn-next'),
      btnEndless: document.getElementById('btn-endless'),
      btnSandbox: document.getElementById('btn-sandbox'),
      tierTabs: Array.from(document.querySelectorAll('.tier-tab')),
      inspTitle: document.getElementById('insp-title'),
      inspSub: document.getElementById('insp-sub'),
      tabTune: document.getElementById('tab-tune'),
      tabConfig: document.getElementById('tab-config'),
      tabWire: document.getElementById('tab-wire'),
      inspSubbar: document.getElementById('insp-subbar'),
      inspDiag: document.getElementById('insp-diag'),
      inspControls: document.getElementById('insp-controls'),
      inspImport: document.getElementById('insp-import'),
      inspConfig: document.getElementById('insp-config'),
      alertsList: document.getElementById('alerts-list'),
      alertCount: document.getElementById('alert-count'),
    };
  }

  _loadCampaignScore() {
    try {
      const m = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
      return Object.values(m).reduce((a, b) => a + Number(b || 0), 0);
    } catch { return 0; }
  }

  _saveScenarioBest(id, score) {
    try {
      const m = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
      m[id] = Math.max(Number(m[id] || 0), score);
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(m));
      this.campaignScore = Object.values(m).reduce((a, b) => a + Number(b || 0), 0);
    } catch { /* ignore */ }
  }

  _buildScenarioSelect() {
    this.dom.scenarioSelect.innerHTML = '';
    SCENARIOS.forEach((sc, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = sc.name;
      this.dom.scenarioSelect.appendChild(opt);
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());

    this.dom.btnStart.addEventListener('click', () => {
      this.audio.unlock();
      trackEvent('alloy-ops', 'start');
      this.dom.overlay.classList.add('hidden');
      if (this.sim.completed || this.sim.failed) {
        this._loadScenario(this.scenarioIdx, false);
      } else {
        this.sim.paused = false;
        this._syncPauseBtn();
      }
    });

    this.dom.btnNext.addEventListener('click', () => {
      this.audio.unlock();
      const next = Math.min(SCENARIOS.length - 1, this.scenarioIdx + 1);
      this._loadScenario(next, false);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnEndless.addEventListener('click', () => {
      this.audio.unlock();
      const idx = SCENARIOS.findIndex((s) => s.endless);
      this._loadScenario(idx >= 0 ? idx : SCENARIOS.length - 2, false);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnSandbox.addEventListener('click', () => {
      this.audio.unlock();
      const idx = SCENARIOS.findIndex((s) => s.sandbox);
      this._loadScenario(idx >= 0 ? idx : SCENARIOS.length - 1, false);
      this.selectedNode = 'workload';
      this.dom.overlay.classList.add('hidden');
      this._renderInspector();
    });

    this.dom.scenarioSelect.addEventListener('change', () => {
      this.audio.unlock();
      this._loadScenario(Number(this.dom.scenarioSelect.value), false);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnPause.addEventListener('click', () => {
      this.audio.unlock();
      this.sim.paused = !this.sim.paused;
      this._syncPauseBtn();
    });

    this.dom.btnSpeed.addEventListener('click', () => {
      this.speedMult = this.speedMult === 1 ? 2 : 1;
      this.dom.btnSpeed.textContent = `${this.speedMult}x`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult > 1);
    });

    this.dom.btnReset.addEventListener('click', () => {
      this.audio.unlock();
      this._loadScenario(this.scenarioIdx, false);
      this._showToast('Simulation state & configs reset');
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? 'MUTE' : 'SFX';
    });

    this.dom.tabTune.addEventListener('click', () => { this.inspMode = 'tune'; this._renderInspector(); });
    this.dom.tabConfig.addEventListener('click', () => { this.inspMode = 'config'; this._renderInspector(); });
    this.dom.tabWire.addEventListener('click', () => { this.inspMode = 'wire'; this._renderInspector(); });

    for (const tab of this.dom.tierTabs) {
      tab.addEventListener('click', () => {
        this.audio.unlock();
        this._selectNode(tab.dataset.node);
      });
    }

    for (const btn of document.querySelectorAll('[data-chaos]')) {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.sim.triggerChaos(btn.dataset.chaos);
        this.audio.playToggle(btn.dataset.chaos !== 'clear');
        if (['mimir', 'loki', 'tempo', 'pyroscope', 'grafana'].includes(this.selectedNode)) {
          this._renderInspector();
        }
      });
    }

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      const hit = this.renderer.hitTest(e.clientX, e.clientY);
      if (hit) this._selectNode(hit);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      this.hoverNode = this.renderer.hitTest(e.clientX, e.clientY);
      this.canvas.style.cursor = this.hoverNode ? 'pointer' : 'default';
    });
    this.canvas.addEventListener('pointerleave', () => { this.hoverNode = null; });

    this.dom.scoreForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._submitScore();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === '0') this._selectNode('workload');
      else if (k === '1') this._selectNode('collector');
      else if (k === '2') this._selectNode('nginx');
      else if (k === '3') this._selectNode('gateway');
      else if (k === '4') this._selectNode('ingester');
      else if (k === '5') this._selectNode('mimir');
      else if (k === 'c') { this.inspMode = this.inspMode === 'config' ? 'tune' : 'config'; this._renderInspector(); }
      else if (k === 'w') { this.inspMode = this.inspMode === 'wire' ? 'tune' : 'wire'; this._renderInspector(); }
      else if (k === ' ') { e.preventDefault(); this.sim.paused = !this.sim.paused; this._syncPauseBtn(); }
      else if (k === 'f') { this.dom.btnSpeed.click(); }
      else if (k === 'r') { this._loadScenario(this.scenarioIdx, false); }
      else if (k === 'm') { this.dom.btnMute.click(); }
    });
  }

  _loadScenario(idx, startPaused) {
    this.scenarioIdx = idx;
    const sc = SCENARIOS[idx];
    this.dom.scenarioSelect.value = String(idx);
    this.sim.loadScenario(sc);
    this.sim.paused = !!startPaused;
    this.runStartMs = performance.now();
    this._syncPauseBtn();

    const focusMap = {
      'inc-1': 'nginx', 'inc-2': 'collector', 'inc-3': 'ingester', 'inc-4': 'gateway',
      'inc-5': 'gateway', 'inc-6': 'collector', 'inc-7': 'collector',
      'inc-8': 'nginx', 'inc-9': 'collector', 'inc-10': 'nginx',
      'inc-11': 'collector', 'inc-12': 'collector', 'sandbox': 'workload',
    };
    this.selectedNode = focusMap[sc.id] || 'collector';

    this.dom.briefSev.textContent = sc.severity;
    this.dom.briefSev.classList.toggle('lab', !!sc.sandbox);
    this.dom.briefSummary.textContent = sc.summary;
    this.dom.briefHint.textContent = sc.hint;
    this.dom.chaosBar.classList.toggle('hidden', !sc.sandbox);
    this.dom.kpiGoalLbl.textContent = sc.endless ? 'ERR BUDGET' : (sc.sandbox ? 'MODE' : 'STABILITY');

    this._renderInspector();
    this._syncHud();
  }

  _syncPauseBtn() {
    this.dom.btnPause.textContent = this.sim.paused ? 'RESUME' : 'PAUSE';
    this.dom.btnPause.classList.toggle('paused', this.sim.paused);
  }

  _selectNode(id) {
    this.selectedNode = id;
    this.audio.playSelect();
    this._renderInspector();
  }

  _renderSubbar() {
    const bar = this.dom.inspSubbar;
    if (this.inspMode === 'config') {
      bar.classList.remove('hidden');
      const isCollectorTier = ['collector', 'gateway', 'ingester'].includes(this.selectedNode);
      const stdOptions = CONFIG_STANDARDS.map((st) =>
        `<option value="${st.id}"${this.configStandard === st.id ? ' selected' : ''}>${this._esc(st.label)}</option>`
      ).join('');
      bar.innerHTML = `
        <div class="subbar-group">
          ${isCollectorTier ? `
            <select id="cfg-standard-select" class="subbar-select" aria-label="Config Standard">${stdOptions}</select>
          ` : `<span style="font-size:10px;color:#94a3b8;font-family:ui-monospace,monospace;">${this.selectedNode === 'nginx' ? 'nginx.conf' : 'Live Snapshot'}</span>`}
        </div>
        <div class="subbar-group">
          <button class="subbar-btn${this.importOpen ? ' active' : ''}" id="btn-toggle-import" type="button">Import</button>
          <button class="subbar-btn" id="btn-copy-cfg" type="button">Copy</button>
        </div>
      `;
      bar.querySelector('#cfg-standard-select')?.addEventListener('change', (e) => {
        this.configStandard = e.target.value;
        this._renderInspector();
      });
      bar.querySelector('#btn-toggle-import')?.addEventListener('click', () => {
        this.importOpen = !this.importOpen;
        this._renderInspector();
      });
      bar.querySelector('#btn-copy-cfg')?.addEventListener('click', () => {
        const txt = this.dom.inspConfig.textContent || '';
        navigator.clipboard?.writeText(txt).then(() => this._showToast('Copied config snippet')).catch(() => {});
      });
      return;
    }

    if (this.inspMode === 'wire') {
      bar.classList.remove('hidden');
      const sigs = [
        { k: 'metrics', l: 'Metrics' },
        { k: 'logs', l: 'Logs' },
        { k: 'traces', l: 'Traces' },
        { k: 'profiles', l: 'Profiles' },
      ];
      bar.innerHTML = `
        <div class="subbar-group">
          ${sigs.map((s) => `<button class="subbar-btn${this.wireSignal === s.k ? ' active' : ''}" data-sig="${s.k}" type="button">${s.l}</button>`).join('')}
        </div>
        <button class="subbar-btn" id="btn-copy-wire" type="button">Copy</button>
      `;
      bar.querySelectorAll('[data-sig]').forEach((b) => {
        b.addEventListener('click', () => {
          this.wireSignal = b.dataset.sig;
          this._renderInspector();
        });
      });
      bar.querySelector('#btn-copy-wire')?.addEventListener('click', () => {
        const txt = this.dom.inspConfig.textContent || '';
        navigator.clipboard?.writeText(txt).then(() => this._showToast('Copied OTLP wire JSON')).catch(() => {});
      });
      return;
    }

    bar.classList.add('hidden');
    bar.innerHTML = '';
  }

  _renderImportDrawer() {
    const box = this.dom.inspImport;
    if (!(this.inspMode === 'config' && this.importOpen)) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    const res = this.lastImportResult;
    let lintHtml = '';
    if (res) {
      const stdObj = CONFIG_STANDARDS.find((s) => s.id === res.detectedStandard);
      const stdLabel = stdObj ? ` · ${stdObj.label}` : '';
      const hdr = res.ok
        ? `Detected ${res.format.toUpperCase()}${stdLabel} (${res.applied.length} applied, ${res.warnings.length} warnings)`
        : 'Import Failed';
      const appliedLines = (res.applied || []).map((a) => `<div class="lint-ok">+ ${this._esc(a)}</div>`).join('');
      const warnLines = (res.warnings || []).map((w) => `<div class="${res.ok ? 'lint-warn' : 'lint-err'}">! ${this._esc(w)}</div>`).join('');
      lintHtml = `
        <div class="lint-report" id="import-lint-report">
          <div class="lint-hdr">${this._esc(hdr)}</div>
          ${appliedLines}
          ${warnLines}
        </div>
      `;
    }

    box.innerHTML = `
      <div class="import-head">
        <span>PASTE CONFIG (100% BROWSER-LOCAL)</span>
        <button class="subbar-btn" id="btn-close-import" type="button">Close</button>
      </div>
      <div class="import-samples">
        <button class="subbar-btn" data-sample="otel_broken" type="button">Sample: OTel</button>
        <button class="subbar-btn" data-sample="alloy_wal" type="button">Sample: Alloy WAL</button>
        <button class="subbar-btn" data-sample="nginx_tenant" type="button">Sample: NGINX Tenant</button>
      </div>
      <textarea id="import-ta" class="import-ta" rows="5" spellcheck="false" placeholder="Paste your OTel Collector YAML, Grafana Alloy (.alloy), or nginx.conf here..."></textarea>
      <div class="import-actions">
        <button class="import-apply" id="btn-apply-import" type="button">Apply &amp; Lint</button>
        <button class="subbar-btn" id="btn-clear-import" type="button">Clear</button>
      </div>
      ${lintHtml}
    `;

    const ta = box.querySelector('#import-ta');
    ta.value = this.importDraft;
    ta.addEventListener('input', () => {
      this.importDraft = ta.value;
    });

    box.querySelectorAll('[data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sample;
        this.importDraft = SAMPLE_IMPORT_CONFIGS[key] || '';
        ta.value = this.importDraft;
        this._showToast(`Loaded ${btn.textContent} into importer`);
      });
    });

    box.querySelector('#btn-apply-import')?.addEventListener('click', () => {
      this.importDraft = ta.value;
      const out = this.sim.importConfigText(this.importDraft);
      this.lastImportResult = out;
      if (out.ok) {
        if (out.detectedStandard) this.configStandard = out.detectedStandard;
        this.audio.playToggle(true);
        this._showToast(`Applied ${out.applied.length} settings (${out.warnings.length} warnings)`);
      } else {
        this._showToast('Could not detect OTel, Alloy, or NGINX format');
      }
      this._renderInspector();
    });

    box.querySelector('#btn-clear-import')?.addEventListener('click', () => {
      this.importDraft = '';
      this.lastImportResult = null;
      this._renderInspector();
    });

    box.querySelector('#btn-close-import')?.addEventListener('click', () => {
      this.importOpen = false;
      this._renderInspector();
    });
  }

  _renderInspector() {
    const id = this.selectedNode;
    const meta = NODE_META[id] || NODE_META.collector;
    this.dom.inspTitle.textContent = meta.title;
    this.dom.inspSub.textContent = meta.sub;

    const lgtmSet = new Set(['mimir', 'loki', 'tempo', 'pyroscope', 'grafana']);
    for (const tab of this.dom.tierTabs) {
      const match = tab.dataset.node === id || (tab.dataset.node === 'mimir' && lgtmSet.has(id));
      tab.classList.toggle('active', match);
    }

    this.dom.tabTune.classList.toggle('active', this.inspMode === 'tune');
    this.dom.tabConfig.classList.toggle('active', this.inspMode === 'config');
    this.dom.tabWire.classList.toggle('active', this.inspMode === 'wire');
    this.dom.inspControls.classList.toggle('hidden', this.inspMode !== 'tune');
    this.dom.inspConfig.classList.toggle('hidden', this.inspMode === 'tune');

    this._renderSubbar();
    this._renderImportDrawer();
    this._updateInspectorDiag();

    if (this.inspMode === 'config') {
      this.dom.inspConfig.textContent = this.sim.generateConfigSnippet(id, this.configStandard);
      return;
    }
    if (this.inspMode === 'wire') {
      this.dom.inspConfig.textContent = this.sim.generateWirePayload(this.wireSignal);
      return;
    }

    const box = this.dom.inspControls;
    box.innerHTML = '';

    const addSection = (title) => {
      const el = document.createElement('div');
      el.className = 'sec-hdr';
      el.textContent = title;
      box.appendChild(el);
    };

    const addSlider = (label, getVal, setVal, min, max, step, fmt, help, tone = '') => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const val = getVal();
      row.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label">${label}</span>
          <span class="ctrl-val">${fmt(val)}</span>
        </div>
        <input class="range-slider ${tone}" type="range" min="${min}" max="${max}" step="${step}" value="${val}" />
        ${help ? `<div class="ctrl-help">${help}</div>` : ''}
      `;
      const input = row.querySelector('input');
      const valSpan = row.querySelector('.ctrl-val');
      input.addEventListener('input', () => {
        const next = Number(input.value);
        setVal(next);
        valSpan.textContent = fmt(next);
        this._refreshFormulaReadout();
      });
      box.appendChild(row);
    };

    const addStepper = (label, getVal, setVal, min, max, unit, help) => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const val = getVal();
      row.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label">${label}</span>
          <div class="stepper">
            <button class="step-btn" data-d="-1" type="button">-</button>
            <span class="ctrl-val">${val}${unit}</span>
            <button class="step-btn" data-d="1" type="button">+</button>
          </div>
        </div>
        <div class="ctrl-help">${help}</div>
      `;
      row.querySelectorAll('.step-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const next = Math.max(min, Math.min(max, getVal() + Number(b.dataset.d)));
          setVal(next);
          this.audio.playToggle(true);
          this._renderInspector();
        });
      });
      box.appendChild(row);
    };

    const addSegmented = (label, opts, getVal, setVal, help) => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const cur = getVal();
      row.innerHTML = `
        <div class="ctrl-top"><span class="ctrl-label">${label}</span><span class="ctrl-val">${opts.find((o) => o.v === cur)?.l ?? cur}</span></div>
        <div class="seg-group">${opts.map((o) => `<button class="seg-btn${o.v === cur ? ' active' : ''}" data-v="${o.v}" type="button">${o.l}</button>`).join('')}</div>
        ${help ? `<div class="ctrl-help">${help}</div>` : ''}
      `;
      row.querySelectorAll('.seg-btn').forEach((b, i) => {
        b.addEventListener('click', () => {
          setVal(opts[i].v);
          this.audio.playToggle(true);
          this._renderInspector();
        });
      });
      box.appendChild(row);
    };

    const addToggle = (label, getVal, setVal, help, danger = false) => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const on = !!getVal();
      row.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label">${label}</span>
          <button class="toggle-btn${danger ? ' danger' : ''}${on ? ' on' : ''}" type="button">${on ? 'ENABLED' : 'OFF'}</button>
        </div>
        ${help ? `<div class="ctrl-help">${help}</div>` : ''}
      `;
      row.querySelector('.toggle-btn').addEventListener('click', () => {
        setVal(!getVal());
        this.audio.playToggle(getVal());
        this._renderInspector();
      });
      box.appendChild(row);
    };

    const c = this.sim.cfg;
    const w = this.sim.labWorkload;
    const isLab = !!this.sim.scenario?.sandbox;

    if (['collector', 'nginx', 'gateway', 'ingester'].includes(id) && !this.sim.topology[id]) {
      const bypassRow = document.createElement('div');
      bypassRow.className = 'ctrl-row';
      bypassRow.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label" style="color:#fde68a;">Tier Bypassed in Current Topology</span>
          ${isLab ? '<button class="toggle-btn on" id="btn-enable-tier" type="button">Enable Tier</button>' : ''}
        </div>
        <div class="ctrl-help">Traffic currently skips this tier ($0 cost). ${isLab ? 'Enable it here or switch topologies in 0·Src.' : 'Switch to Lab mode to customize topology.'}</div>
      `;
      bypassRow.querySelector('#btn-enable-tier')?.addEventListener('click', () => {
        this.sim.topology[id] = true;
        this.sim.packets = [];
        this.audio.playToggle(true);
        this._showToast(`Enabled ${meta.title}`);
        this._renderInspector();
      });
      box.appendChild(bypassRow);
    }

    if (id === 'workload') {
      if (!isLab) {
        const notice = document.createElement('div');
        notice.className = 'ctrl-row';
        notice.innerHTML = `
          <div class="ctrl-top"><span class="ctrl-label">Scripted Incident Traffic</span><button class="toggle-btn on" id="btn-go-lab" type="button">Open Lab</button></div>
          <div class="ctrl-help">Workload sliders unlock in <strong>Live OTel Simulation Lab</strong> so you can freely dial every signal, cardinality dimension, histogram mode, and fault.</div>
        `;
        notice.querySelector('#btn-go-lab').addEventListener('click', () => {
          const labIdx = SCENARIOS.findIndex((s) => s.sandbox);
          this._loadScenario(labIdx >= 0 ? labIdx : SCENARIOS.length - 1, false);
          this.selectedNode = 'workload';
          this._renderInspector();
        });
        box.appendChild(notice);

        const m = this.sim.metrics;
        const summary = document.createElement('div');
        summary.className = 'formula-box';
        summary.innerHTML = `
          Metrics: <strong>${(m.inMetrics / 1000).toFixed(1)}k/s</strong> (${w.services} svc x ${w.metricsPerSvc} m, card x${w.cardMult.toFixed(1)})<br>
          Histograms: <strong>${w.histogramMode === 'explicit_15' ? 'Explicit 15-bucket' : 'Exponential Native'}</strong> · ${w.temporality}<br>
          Logs: <strong>${(m.inLogs / 1000).toFixed(1)}k/s</strong> (${Math.round(w.debugRatio * 100)}% DEBUG, ${w.avgLogBytes}B)<br>
          Traces: <strong>${(m.inTraces / 1000).toFixed(1)}k/s</strong> (${w.spansPerTrace} sp/tr, ${Math.round(w.errorTraceRatio * 100)}% ERR)<br>
          Profiles: <strong>${(m.inProfiles / 1000).toFixed(1)}k/s</strong> · PII: <strong>${w.piiEnabled ? 'ACTIVE' : 'off'}</strong>
        `;
        box.appendChild(summary);
        return;
      }

      addSection('Pipeline Topology (Swappable Tiers)');
      const tGrid = document.createElement('div');
      tGrid.className = 'preset-grid';
      const curT = this.sim.topology;
      for (const tp of TOPOLOGY_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        const match = tp.topology.collector === curT.collector &&
          tp.topology.nginx === curT.nginx &&
          tp.topology.gateway === curT.gateway &&
          tp.topology.ingester === curT.ingester;
        b.className = `preset-btn${match ? ' active' : ''}`;
        b.textContent = tp.label;
        b.title = tp.desc;
        b.addEventListener('click', () => {
          this.sim.applyTopologyPreset(tp.id);
          this.audio.playToggle(true);
          this._showToast(`Topology: ${tp.label}`);
          this._renderInspector();
        });
        tGrid.appendChild(b);
      }
      box.appendChild(tGrid);

      const tPills = document.createElement('div');
      tPills.className = 'topo-toggles';
      const tierDefs = [
        { k: 'collector', l: '1·Col' },
        { k: 'nginx', l: '2·Prx' },
        { k: 'gateway', l: '3·GW' },
        { k: 'ingester', l: '4·Ing' },
      ];
      for (const td of tierDefs) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `topo-pill${curT[td.k] ? ' on' : ''}`;
        pill.textContent = `${td.l} ${curT[td.k] ? 'ON' : 'OFF'}`;
        pill.title = `Toggle ${td.l} tier active vs bypassed`;
        pill.addEventListener('click', () => {
          this.sim.topology[td.k] = !this.sim.topology[td.k];
          this.sim.packets = [];
          this.audio.playToggle(this.sim.topology[td.k]);
          this._renderInspector();
        });
        tPills.appendChild(pill);
      }
      box.appendChild(tPills);

      addSection('1-Click OTel Demo Presets');
      const pGrid = document.createElement('div');
      pGrid.className = 'preset-grid';
      for (const p of LAB_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'preset-btn';
        b.textContent = p.label;
        b.title = p.desc;
        b.addEventListener('click', () => {
          this.sim.applyLabPreset(p.id);
          this.audio.playToggle(true);
          this._showToast(`Preset: ${p.label}`);
          this._renderInspector();
        });
        pGrid.appendChild(b);
      }
      box.appendChild(pGrid);

      // Live Cardinality Formula Box
      const fBox = document.createElement('div');
      fBox.className = 'formula-box';
      fBox.id = 'card-formula-box';
      box.appendChild(fBox);
      this._refreshFormulaReadout();

      addSection('Signal Influx Rates (4 OTel Signals)');
      addSlider('Metrics Rate', () => w.baseMetrics, (v) => { w.baseMetrics = v; }, 0, 80000, 1000, (v) => `${(v / 1000).toFixed(0)}k pts/s`, '', 'orange');
      addSlider('Logs Rate', () => w.baseLogs, (v) => { w.baseLogs = v; }, 0, 60000, 1000, (v) => `${(v / 1000).toFixed(0)}k lines/s`, '', 'green');
      addSlider('Traces Rate', () => w.baseTraces, (v) => { w.baseTraces = v; }, 0, 60000, 1000, (v) => `${(v / 1000).toFixed(0)}k sp/s`, '', 'purple');
      addSlider('Profiles Rate (eBPF)', () => w.baseProfiles, (v) => { w.baseProfiles = v; }, 0, 25000, 500, (v) => `${(v / 1000).toFixed(1)}k sm/s`, '4th OTel signal (OTLP Profiles -> Pyroscope).', 'pink');

      addSection('Metrics Cardinality & Data Model');
      addSlider('Services / Pods', () => w.services, (v) => { w.services = v; }, 4, 100, 2, (v) => `${v} svcs`, '', 'orange');
      addSlider('Label Cardinality (user.id / route)', () => w.cardMult, (v) => { w.cardMult = v; }, 1.0, 15.0, 0.5, (v) => `x${v.toFixed(1)}`, 'Combines with Services x Metrics x Histograms to compute live Active Series.', 'orange');
      addSegmented('Histogram Type', [{ v: 'exponential', l: 'EXPONENTIAL' }, { v: 'explicit_15', l: 'EXPLICIT 15-BKT' }], () => w.histogramMode, (v) => { w.histogramMode = v; }, 'Explicit 15-bucket histograms inflate series ~4.8x; OTel Exponential Histograms collapse bucket bloat.');
      addSegmented('Metric Temporality', [{ v: 'cumulative', l: 'CUMULATIVE' }, { v: 'delta', l: 'DELTA' }], () => w.temporality, (v) => { w.temporality = v; }, 'Delta temporality reduces stateful series churn on ephemeral K8s pods.');

      addSection('Logs & Traces Shape');
      addSlider('DEBUG Log Ratio', () => Math.round(w.debugRatio * 100), (v) => { w.debugRatio = v / 100; }, 0, 95, 5, (v) => `${v}%`, '', 'green');
      addSlider('Avg Log Payload Size', () => w.avgLogBytes, (v) => { w.avgLogBytes = v; }, 240, 3200, 80, (v) => `${v} B`, '', 'green');
      addSlider('Log Stream Cardinality', () => w.logStreamMult, (v) => { w.logStreamMult = v; }, 1.0, 12.0, 0.5, (v) => `x${v.toFixed(1)}`, '', 'green');
      addToggle('Loki OTLP Structured Metadata', () => w.structuredMetadata, (v) => { w.structuredMetadata = v; }, 'Keeps high-cardinality attributes out of Loki stream index (-78% stream explosion).');
      addSlider('Trace Fan-out (Spans/Trace)', () => w.spansPerTrace, (v) => { w.spansPerTrace = v; }, 4, 40, 2, (v) => `${v} sp/tr`, 'Deeper traces suffer higher split-trace loss when Tail Sampling lacks traceID affinity.', 'purple');
      addSlider('Error Trace Ratio', () => Math.round(w.errorTraceRatio * 100), (v) => { w.errorTraceRatio = v / 100; }, 1, 30, 1, (v) => `${v}%`, '', 'purple');
      addToggle('Inject PII in Logs & Spans', () => w.piiEnabled, (v) => { w.piiEnabled = v; }, 'Adds raw customer.email + auth.token attributes (requires OTTL redaction!).', true);
      addSegmented('Traffic Waveform', [{ v: 'steady', l: 'STEADY' }, { v: 'sine', l: 'SINE' }, { v: 'burst', l: 'BURST' }, { v: 'flash', l: 'FLASH' }], () => w.pattern, (v) => { w.pattern = v; }, 'Burst/Flash modes stress unbounded send_batch_max_size and queues.');
    } else if (id === 'collector') {
      addStepper('Replicas ($25/ea)', () => c.collector.replicas, (v) => { c.collector.replicas = v; }, 1, 8, 'x', 'Edge otelcol-agent DaemonSet / Collector capacity.');
      addSegmented('Pod RAM (limit_mib)', [{ v: 512, l: '512M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }, { v: 4096, l: '4G' }], () => c.collector.memLimitMb, (v) => { c.collector.memLimitMb = v; }, 'Per-pod memory_limiter limit_mib (spike_limit = 25%, K8s container limit ~1.25x). Higher RAM absorbs bursts (+$8/$18/$35 per replica).');
      addSegmented('OTLP Protocol', [{ v: 'otlp_grpc', l: 'OTLP/gRPC' }, { v: 'otlp_http', l: 'OTLP/HTTP' }], () => c.collector.protocol, (v) => { c.collector.protocol = v; }, 'gRPC (:4317) multiplexes HTTP/2 (watch L4 TCP pinning & 4 MiB limit); HTTP (:4318) uses 413 body limits.');
      addToggle('loadbalancing Exporter ($10)', () => c.collector.loadBalanceExporter, (v) => { c.collector.loadBalanceExporter = v; }, 'Routes spans by traceID directly to Gateway pods - fixes HTTP/2 pinning & Tail Sampling affinity.');
      addSegmented('send_batch_size', [{ v: 256, l: '256' }, { v: 1024, l: '1k' }, { v: 4096, l: '4k' }, { v: 16384, l: '16k' }], () => c.collector.batchSize, (v) => { c.collector.batchSize = v; }, 'Target items per batch; larger batches reduce RPS.');
      addSegmented('send_batch_max_size', [{ v: 0, l: '0 (INF)' }, { v: 2048, l: '2k' }, { v: 4096, l: '4k' }, { v: 8192, l: '8k' }], () => c.collector.batchMaxSize, (v) => { c.collector.batchMaxSize = v; }, 'Hard upper cap! Unbounded (0) lets bursts exceed HTTP 413 or gRPC 4 MiB max_recv_msg_size.');
      addSegmented('Compression', [{ v: 'none', l: 'NONE' }, { v: 'snappy', l: 'SNAPPY' }, { v: 'gzip', l: 'GZIP' }, { v: 'zstd', l: 'ZSTD' }], () => c.collector.compression, (v) => { c.collector.compression = v; }, 'ZSTD shrinks wire payload by 76% (prevents 413 / gRPC RESOURCE_EXHAUSTED).');
      addSegmented('Head Sampling (Edge)', [{ v: 100, l: '100%' }, { v: 50, l: '50%' }, { v: 20, l: '20%' }, { v: 10, l: '10%' }], () => c.collector.headSamplePct, (v) => { c.collector.headSamplePct = v; }, 'probabilistic_sampler cuts trace load early, BUT drops ERROR traces at the same rate!');
      addToggle('memory_limiter (1st proc)', () => c.collector.memoryLimiter, (v) => { c.collector.memoryLimiter = v; }, 'Must run first in every OTel pipeline to exert clean backpressure instead of OOMKill.');
      if (c.collector.memoryLimiter) {
        addToggle('memory_limiter First (Order)', () => c.collector.memLimiterFirst, (v) => { c.collector.memLimiterFirst = v; }, 'Keep ON (#1 in processors list). Turning OFF simulates placing memory_limiter after batch/sampling (burst OOM risk).');
      }
      addToggle('Profiles Pipeline (P -> Pyroscope)', () => c.collector.profilesEnabled, (v) => { c.collector.profilesEnabled = v; }, '4th OTel signal (eBPF continuous profiling). Turn OFF for classic 3-signal LGTM or to stop Pyroscope 429 storms.');
      addToggle('OTTL Cardinality Guard', () => c.collector.dropHighCard, (v) => { c.collector.dropHighCard = v; }, 'transform processor deleting user.id, request.uuid & raw http.target at the edge.');
      addToggle('OTTL Drop DEBUG Logs', () => c.collector.dropDebugLogs, (v) => { c.collector.dropDebugLogs = v; }, 'filter processor dropping severity_number < INFO before Loki.');
      addToggle('OTTL PII Redaction', () => c.collector.redactPii, (v) => { c.collector.redactPii = v; }, 'redaction processor masking emails & bearer tokens for compliance.');
      addToggle('k8sattributes Enrichment', () => c.collector.k8sAttributes, (v) => { c.collector.k8sAttributes = v; }, 'Stamps k8s.pod.name & k8s.namespace.name onto Resource attributes (see Wire tab).');
      addToggle('file_storage WAL ($15)', () => c.collector.walEnabled, (v) => { c.collector.walEnabled = v; }, 'Persists sending_queue to disk (higher capacity & survives OOM restarts).');
      addSegmented('scrape_interval', [{ v: 5, l: '5s' }, { v: 15, l: '15s' }, { v: 30, l: '30s' }, { v: 60, l: '60s' }], () => c.collector.scrapeInterval, (v) => { c.collector.scrapeInterval = v; }, 'Prometheus receiver scrape interval (5s triples metric rate).');
    } else if (id === 'nginx') {
      const isGrpc = c.collector.protocol === 'otlp_grpc';
      addStepper('Worker Processes ($18/ea)', () => c.nginx.workers, (v) => { c.nginx.workers = v; }, 1, 8, 'w', 'Scales proxy worker RPS and bandwidth capacity.');
      addSegmented('Proxy Layer (L4 vs L7)', [{ v: 'l7', l: 'L7 HTTP/gRPC' }, { v: 'l4_tcp', l: 'L4 TCP' }], () => c.nginx.proxyMode, (v) => { c.nginx.proxyMode = v; }, 'L4 TCP load balancers pin HTTP/2 OTLP/gRPC streams onto Gateway Pod 0!');
      if (isGrpc) {
        addSegmented('gRPC max_recv_msg_size', [{ v: 4, l: '4 MiB' }, { v: 16, l: '16 MiB' }, { v: 32, l: '32 MiB' }], () => c.nginx.grpcMaxRecvMb, (v) => { c.nginx.grpcMaxRecvMb = v; }, 'Default gRPC limit is 4 MiB. Larger batches fail with permanent RESOURCE_EXHAUSTED (Code 8).');
      } else {
        addSegmented('client_max_body_size', [{ v: 1, l: '1 MB' }, { v: 4, l: '4 MB' }, { v: 16, l: '16 MB' }, { v: 64, l: '64 MB' }], () => c.nginx.clientMaxBodyMb, (v) => { c.nginx.clientMaxBodyMb = v; }, 'Must exceed compressed OTLP/HTTP batch MB or NGINX drops permanently with HTTP 413.');
      }
      addToggle('upstream keepalive 128', () => c.nginx.keepalive, (v) => { c.nginx.keepalive = v; }, 'Reuses TCP sockets to Gateway; disabling on OTLP/HTTP triggers 502 port exhaustion.');
      addSegmented('proxy_read_timeout', [{ v: 5, l: '5s' }, { v: 15, l: '15s' }, { v: 30, l: '30s' }, { v: 60, l: '60s' }], () => c.nginx.proxyReadTimeoutS, (v) => { c.nginx.proxyReadTimeoutS = v; }, 'Prevents premature HTTP 504 timeouts during downstream WAL backlogs.');
      addSegmented('Load Balancing', [{ v: 'round_robin', l: 'RR' }, { v: 'least_conn', l: 'LEAST_CONN' }, { v: 'consistent_hash', l: 'TRACE_HASH' }], () => c.nginx.lbAlgo, (v) => { c.nginx.lbAlgo = v; }, 'TRACE_HASH pins spans with the same trace_id to one Gateway pod for Tail Sampling.');
      addSegmented('limit_req (RPS)', [{ v: 0, l: 'OFF' }, { v: 80, l: '80' }, { v: 200, l: '200' }, { v: 450, l: '450' }, { v: 900, l: '900' }], () => c.nginx.rateLimitRps, (v) => { c.nginx.rateLimitRps = v; }, 'Optional L7 rate limit (setting below incoming RPS causes 429 drops).');
      addToggle('X-Scope-OrgID from $host', () => c.nginx.tenantHostHeader, (v) => { c.nginx.tenantHostHeader = v; }, 'Optional L7 map $host -> X-Scope-OrgID header for multi-tenant Mimir/Loki/Tempo isolation (+25% effective tenant quota).');
      if (c.nginx.tenantHostHeader) {
        addToggle('Strict 403 Unknown $host', () => c.nginx.strictTenantHost, (v) => { c.nginx.strictTenantHost = v; }, 'Rejects unmapped hostnames with HTTP 403 before forwarding to Gateway.');
      }
    } else if (id === 'gateway') {
      addStepper('Replicas ($35/ea)', () => c.gateway.replicas, (v) => { c.gateway.replicas = v; }, 1, 8, 'x', 'Gateway Collector pool (check Pod Load Balance bars for HTTP/2 pinning!).');
      addSegmented('Pod RAM (limit_mib)', [{ v: 512, l: '512M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }, { v: 4096, l: '4G' }], () => c.gateway.memLimitMb, (v) => { c.gateway.memLimitMb = v; }, 'Per-pod RAM for tail_sampling trace buffers & cardinality maps (-$6 at 512M, +$12 at 2G, +$28 at 4G per replica).');
      addToggle('Clustering / traceID Affinity ($15)', () => c.gateway.clustering, (v) => { c.gateway.clustering = v; }, 'Coordinates trace-ID routing across Gateway replicas for 100% error trace assembly.');
      addToggle('memory_limiter', () => c.gateway.memoryLimiter, (v) => { c.gateway.memoryLimiter = v; }, 'Guards Gateway RAM during tail_sampling bursts & cardinality spikes.');
      addToggle('spanmetrics Connector ($10)', () => c.gateway.spanMetrics, (v) => { c.gateway.spanMetrics = v; }, 'Derives RED metrics + Exemplars from traces (watch Mimir series if cardinality is unscrubbed!).');
      if (c.gateway.spanMetrics) {
        addSegmented('spanmetrics Pipeline Order', [{ v: 'before_tail', l: 'BEFORE TAIL' }, { v: 'after_tail', l: 'AFTER TAIL' }], () => c.gateway.spanMetricsOrder, (v) => { c.gateway.spanMetricsOrder = v; }, 'Must run BEFORE tail_sampling! Placing it after distorts RED request & error counts.');
      }
      addToggle('servicegraph Connector ($8)', () => c.gateway.serviceGraph, (v) => { c.gateway.serviceGraph = v; }, 'Derives service-to-service topology edge metrics from parent/child span pairs.');
      addToggle('X-Scope-OrgID Tenant Routing', () => c.gateway.tenantRouting, (v) => { c.gateway.tenantRouting = v; }, 'Uses headers_setter / tenant context routing to preserve X-Scope-OrgID across backends.');
      addToggle('tail_sampling Processor ($20)', () => c.gateway.tailSampling, (v) => { c.gateway.tailSampling = v; }, 'Keeps 100% of ERROR & slow (>500ms) traces while sampling healthy 2xx spans.');
      if (c.gateway.tailSampling) {
        addSegmented('Healthy 2xx Sample %', [{ v: 10, l: '10%' }, { v: 20, l: '20%' }, { v: 50, l: '50%' }, { v: 100, l: '100%' }], () => c.gateway.samplePct, (v) => { c.gateway.samplePct = v; }, 'Protects Tempo during trace storms with zero loss of error traces.');
        addSegmented('decision_wait', [{ v: 2, l: '2s' }, { v: 5, l: '5s' }, { v: 10, l: '10s' }], () => c.gateway.decisionWaitS, (v) => { c.gateway.decisionWaitS = v; }, 'Longer decision_wait holds more complete traces in RAM (raises Gateway memory & latency).');
      }
      addToggle('OTTL Cardinality Guard', () => c.gateway.dropHighCard, (v) => { c.gateway.dropHighCard = v; }, 'Central attribute scrubbing before spanmetrics & Mimir/Loki.');
      addToggle('OTTL Drop DEBUG Logs', () => c.gateway.dropDebugLogs, (v) => { c.gateway.dropDebugLogs = v; }, 'Central DEBUG log filtering before Loki.');
      addToggle('OTTL PII Redaction', () => c.gateway.redactPii, (v) => { c.gateway.redactPii = v; }, 'Central PII redaction across logs and spans.');
      addSegmented('Export Compression', [{ v: 'none', l: 'NONE' }, { v: 'gzip', l: 'GZIP' }, { v: 'zstd', l: 'ZSTD' }], () => c.gateway.compression, (v) => { c.gateway.compression = v; }, 'Compresses traffic forwarded to Ingester / LGTM+P.');
    } else if (id === 'ingester') {
      addStepper('Replicas ($35/ea)', () => c.ingester.replicas, (v) => { c.ingester.replicas = v; }, 1, 8, 'x', 'Parallel remote_write & OTLP exporter tier.');
      addSegmented('Pod RAM (limit_mib)', [{ v: 512, l: '512M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }, { v: 4096, l: '4G' }], () => c.ingester.memLimitMb, (v) => { c.ingester.memLimitMb = v; }, 'Per-pod memory_limiter limit_mib for WAL replay & retry queues (-$6 at 512M, +$12 at 2G, +$28 at 4G per replica).');
      addSegmented('file_storage WAL Buffer', [{ v: 1500, l: '1.5k' }, { v: 5000, l: '5k' }, { v: 15000, l: '15k' }, { v: 50000, l: '50k' }], () => c.ingester.walBuffer, (v) => { c.ingester.walBuffer = v; }, 'Disk-backed sending_queue absorbing 503 brownouts cleanly.');
      addToggle('Loki Disk WAL ($5, Alloy v1.8+)', () => c.ingester.lokiWal, (v) => { c.ingester.lokiWal = v; }, 'Native Grafana Alloy loki.write WAL. Without it, logs drop immediately during Loki 503 brownouts.');
      addToggle('OTLP file_storage WAL', () => c.ingester.otlpFileWal, (v) => { c.ingester.otlpFileWal = v; }, 'Persists OTLP sending_queue (traces, profiles, metrics) to disk across restarts.');
      addSegmented('num_consumers / shards', [{ v: 2, l: '2' }, { v: 8, l: '8' }, { v: 16, l: '16' }, { v: 48, l: '48' }], () => c.ingester.maxShards, (v) => { c.ingester.maxShards = v; }, 'Parallel flush concurrency to drain WAL after backend recovery.');
      addToggle('retry_on_failure', () => c.ingester.retryEnabled, (v) => { c.ingester.retryEnabled = v; }, 'Retries transient 503/429 (permanent 413/400 errors are never retried per OTel spec).');
      addSegmented('Retry Backoff', [{ v: 'aggressive', l: 'AGGRESSIVE' }, { v: 'exponential', l: 'EXPONENTIAL' }], () => c.ingester.retryBackoff, (v) => { c.ingester.retryBackoff = v; }, 'Aggressive retries trigger x3 Retry Storms; Exponential backs off smoothly.');
      addToggle('Retry Jitter', () => c.ingester.retryJitter, (v) => { c.ingester.retryJitter = v; }, 'Desynchronizes retrying pods to prevent thundering herds.');
      addSegmented('Export Temporality', [{ v: 'cumulative', l: 'CUMULATIVE' }, { v: 'delta', l: 'DELTA' }], () => c.ingester.temporality, (v) => { c.ingester.temporality = v; }, 'Optional cumulativetodelta conversion to reduce long-lived series state.');
      addToggle('memory_limiter', () => c.ingester.memoryLimiter, (v) => { c.ingester.memoryLimiter = v; }, 'Protects Ingester pods from OOMKill under WAL replay.');
    } else {
      // Backends: LGTM + Pyroscope (read-only live status in Incidents, full quota & fault controls in Lab!)
      const m = this.sim.metrics;
      const l = this.sim.lgtm;
      const statusBox = document.createElement('div');
      statusBox.className = 'ctrl-row';
      statusBox.id = 'backends-live-box';
      statusBox.innerHTML = this._renderBackendsLiveHTML();
      box.appendChild(statusBox);

      if (isLab) {
        addSection('Live Fault Injection (503 & Latency)');
        addToggle('Mimir 503 Brownout', () => l.mimirBrownout, (v) => { l.mimirBrownout = v; }, '', true);
        addToggle('Loki 503 Brownout', () => l.lokiBrownout, (v) => { l.lokiBrownout = v; }, '', true);
        addToggle('Tempo 503 Brownout', () => l.tempoBrownout, (v) => { l.tempoBrownout = v; }, '', true);
        addToggle('Pyroscope 503 Brownout', () => l.pyroscopeBrownout, (v) => { l.pyroscopeBrownout = v; }, '', true);
        addSlider('Injected Backend Latency', () => l.addedLatencyMs, (v) => { l.addedLatencyMs = v; }, 0, 5000, 100, (v) => `+${v} ms`, 'Tests NGINX proxy_read_timeout & end-to-end p99.');

        addSection('Backend Quotas');
        addSlider('Mimir Max Active Series', () => l.mimirMaxSeries, (v) => { l.mimirMaxSeries = v; }, 15000, 180000, 5000, (v) => `${(v / 1000).toFixed(0)}k`, '', 'orange');
        addSlider('Mimir Max Rate', () => l.mimirMaxRate, (v) => { l.mimirMaxRate = v; }, 10000, 90000, 2000, (v) => `${(v / 1000).toFixed(0)}k/s`, '', 'orange');
        addSlider('Loki Max MB/s', () => l.lokiMaxMbSec, (v) => { l.lokiMaxMbSec = v; }, 6, 60, 2, (v) => `${v} MB/s`, '', 'green');
        addSlider('Loki Max Streams', () => l.lokiMaxStreams, (v) => { l.lokiMaxStreams = v; }, 4000, 50000, 2000, (v) => `${(v / 1000).toFixed(0)}k`, '', 'green');
        addSlider('Tempo Max Spans/s', () => l.tempoMaxSpans, (v) => { l.tempoMaxSpans = v; }, 5000, 60000, 2000, (v) => `${(v / 1000).toFixed(0)}k/s`, '', 'purple');
        addSlider('Pyroscope Max Samples/s', () => l.pyroscopeMaxSamples, (v) => { l.pyroscopeMaxSamples = v; }, 4000, 40000, 2000, (v) => `${(v / 1000).toFixed(0)}k/s`, '', 'pink');
      } else {
        const tip = document.createElement('div');
        tip.className = 'ctrl-help';
        tip.style.padding = '4px 6px';
        tip.textContent = `SLO: ${m.slo.toFixed(1)}% · Error Vis: ${m.errVis.toFixed(0)}% · Switch to Live OTel Simulation Lab to adjust backend quotas and inject 503 faults.`;
        box.appendChild(tip);
      }
    }
  }

  _renderBackendsLiveHTML() {
    const m = this.sim.metrics;
    const l = this.sim.lgtm;
    return `
      <div style="display:flex;flex-direction:column;gap:5px;font-family:ui-monospace,monospace;font-size:10.5px;">
        <div style="display:flex;justify-content:space-between;"><span style="color:#f97316;font-weight:800;">MIMIR</span><span>${(m.outMetrics / 1000).toFixed(1)}k/${(l.mimirMaxRate / 1000).toFixed(0)}k/s · SER <strong>${(m.activeSeries / 1000).toFixed(1)}k</strong>/${(l.mimirMaxSeries / 1000).toFixed(0)}k</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#34d399;font-weight:800;">LOKI</span><span>${m.lokiMbSec.toFixed(1)}/${l.lokiMaxMbSec} MB/s · STR <strong>${(m.activeStreams / 1000).toFixed(1)}k</strong>/${(l.lokiMaxStreams / 1000).toFixed(0)}k</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#a78bfa;font-weight:800;">TEMPO</span><span>${(m.outTraces / 1000).toFixed(1)}k/${(l.tempoMaxSpans / 1000).toFixed(0)}k sp/s · ERR VIS <strong>${m.errVis.toFixed(0)}%</strong></span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#ec4899;font-weight:800;">PYROSCOPE</span><span>${(this.sim.topology.collector && !this.sim.cfg.collector.profilesEnabled) ? '<span style="color:#94a3b8;">OFF (disabled at Collector)</span>' : `${(m.outProfiles / 1000).toFixed(1)}k/${(l.pyroscopeMaxSamples / 1000).toFixed(0)}k sm/s`}</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#facc15;font-weight:800;">GRAFANA</span><span>SLO <strong>${m.slo.toFixed(1)}%</strong> · p99 ${m.latencyMs}ms · PII ${m.piiLeaked ? '<strong style="color:#fb7185">LEAK</strong>' : 'OK'}</span></div>
      </div>
    `;
  }

  _refreshFormulaReadout() {
    const el = document.getElementById('card-formula-box');
    if (!el) return;
    const w = this.sim.labWorkload;
    const m = this.sim.metrics;
    const histMult = w.histogramMode === 'explicit_15' ? '4.8x (15-bkt)' : '1.0x (Exp)';
    const scrubbed = this.sim.cfg.collector.dropHighCard || this.sim.cfg.gateway.dropHighCard;
    el.innerHTML = `Active Series = ${w.services} svc x ${w.metricsPerSvc} m x 25 x ${histMult} x ${scrubbed ? '1.0 (scrubbed)' : w.cardMult.toFixed(1)}${m.spanMetricsSeries > 0 ? ` + ${(m.spanMetricsSeries / 1000).toFixed(1)}k spanmetrics` : ''} = <strong>${(m.activeSeries / 1000).toFixed(1)}k</strong> / ${(this.sim.lgtm.mimirMaxSeries / 1000).toFixed(0)}k`;
  }

  _updateInspectorDiag() {
    const node = this.sim.nodes[this.selectedNode];
    const diag = node?.diag || '';
    if (!diag) {
      this.dom.inspDiag.classList.add('hidden');
      return;
    }
    this.dom.inspDiag.textContent = diag;
    this.dom.inspDiag.classList.toggle('ok', node.health === 'ok');
    this.dom.inspDiag.classList.remove('hidden');
  }

  _syncHud() {
    const m = this.sim.metrics;
    const sc = this.sim.scenario;
    this.dom.kpiSlo.textContent = `${m.slo.toFixed(1)}%`;
    this.dom.kpiSlo.className = m.slo >= 95 ? 'green' : (m.slo >= 82 ? 'gold' : 'red');

    this.dom.kpiDrop.textContent = `${m.dropPct.toFixed(1)}%`;
    this.dom.kpiDrop.className = m.dropPct <= 2 ? 'green' : (m.dropPct <= 8 ? 'gold' : 'red');

    this.dom.kpiSeries.textContent = `${(m.activeSeries / 1000).toFixed(0)}k/${(this.sim.lgtm.mimirMaxSeries / 1000).toFixed(0)}k`;
    this.dom.kpiSeries.className = m.activeSeries > this.sim.lgtm.mimirMaxSeries ? 'red' : 'orange';

    this.dom.kpiErrVis.textContent = `${m.errVis.toFixed(0)}%`;
    this.dom.kpiErrVis.className = m.errVis >= 98 ? 'green' : (m.errVis >= 80 ? 'gold' : 'red');

    this.dom.kpiCost.textContent = sc.sandbox ? `$${m.cost}` : `$${m.cost}/$${sc.budget}`;
    this.dom.kpiCost.className = (!sc.sandbox && m.cost > sc.budget) ? 'red' : 'gold';

    if (sc.endless) {
      this.dom.kpiGoal.textContent = `${Math.round(this.sim.errorBudget)}%`;
      this.dom.kpiGoal.className = this.sim.errorBudget > 40 ? 'green' : 'red';
      this.dom.briefFill.style.width = `${Math.round(this.sim.errorBudget)}%`;
    } else if (sc.sandbox) {
      this.dom.kpiGoal.textContent = 'LAB';
      this.dom.kpiGoal.className = 'cyan';
      this.dom.briefFill.style.width = `${Math.round(m.slo)}%`;
    } else {
      const pct = Math.min(100, Math.round((this.sim.greenHoldSec / Math.max(1, sc.holdSec)) * 100));
      this.dom.kpiGoal.textContent = `${pct}%`;
      this.dom.kpiGoal.className = pct >= 80 ? 'green' : 'purple';
      this.dom.briefFill.style.width = `${pct}%`;
    }

    const nd = this.sim.nodes;
    for (const tab of this.dom.tierTabs) {
      const k = tab.dataset.node;
      const isBypassed = ['collector', 'nginx', 'gateway', 'ingester'].includes(k) && !this.sim.topology[k];
      const isCrit = !isBypassed && (k === 'mimir'
        ? (nd.mimir.health === 'crit' || nd.loki.health === 'crit' || nd.tempo.health === 'crit' || nd.pyroscope.health === 'crit')
        : nd[k]?.health === 'crit');
      tab.classList.toggle('alert', isCrit);
      tab.classList.toggle('bypassed', isBypassed);
    }

    const critAlerts = this.sim.alerts.filter((a) => a.level === 'crit' || a.level === 'warn').length;
    this.dom.alertCount.textContent = `${critAlerts} EVENTS`;
    this.dom.alertsList.innerHTML = this.sim.alerts.map((a) => `<li class="${a.level}">[${a.t.toFixed(0)}s] ${this._esc(a.text)}</li>`).join('');

    this._updateInspectorDiag();
    if (this.inspMode === 'config') {
      this.dom.inspConfig.textContent = this.sim.generateConfigSnippet(this.selectedNode, this.configStandard);
    } else if (this.inspMode === 'wire') {
      this.dom.inspConfig.textContent = this.sim.generateWirePayload(this.wireSignal);
    } else {
      // Smooth live readouts without destroying active range sliders while dragging!
      this._refreshFormulaReadout();
      const liveBackends = document.getElementById('backends-live-box');
      if (liveBackends) liveBackends.innerHTML = this._renderBackendsLiveHTML();
      if (this.selectedNode === 'workload' && !this.sim.scenario?.sandbox) {
        this._renderInspector();
      }
    }
  }

  _handleScenarioComplete(res) {
    this.audio.playResolved();
    this._saveScenarioBest(this.sim.scenario.id, res.score);
    this.lastRunScore = Math.max(this.campaignScore, res.score);
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    trackEvent('alloy-ops', 'victory', {
      score: this.lastRunScore,
      sector: this.scenarioIdx + 1,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `INCIDENT RESOLVED · ${this.sim.scenario.code}`;
    this.dom.ovTitle.textContent = res.stars === 3 ? 'PRINCIPAL SRE!' : 'PIPELINE STABILIZED!';
    this.dom.ovDesc.textContent = `Sustained ${res.slo.toFixed(1)}% Grafana SLO under $${res.budget} budget in ${Math.round(res.elapsed)}s. Campaign Score: ${this.campaignScore.toLocaleString()}.`;
    this.dom.statStars.textContent = '*'.repeat(res.stars) + '-'.repeat(3 - res.stars);
    this.dom.statScore.textContent = this.lastRunScore.toLocaleString();
    this.dom.statSlo.textContent = `${res.slo.toFixed(1)}%`;
    this.dom.statCost.textContent = `$${res.cost}`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Replay Incident';
    const nextIdx = this.scenarioIdx + 1;
    const hasNextIncident = nextIdx < SCENARIOS.length && !SCENARIOS[nextIdx].endless && !SCENARIOS[nextIdx].sandbox;
    this.dom.btnNext.classList.toggle('hidden', !hasNextIncident);
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  _handleEndlessOver(res) {
    this.audio.playPagedOut();
    this.lastRunScore = Math.max(this.campaignScore, res.score);
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    trackEvent('alloy-ops', 'gameover', {
      score: this.lastRunScore,
      sector: res.wave,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `ERROR BUDGET EXHAUSTED · WAVE ${res.wave}`;
    this.dom.ovTitle.textContent = 'SHIFT OVER';
    this.dom.ovDesc.textContent = `You held the OpenTelemetry pipeline alive through Wave ${res.wave} (${Math.round(res.elapsed)}s) for ${res.score.toLocaleString()} pts.`;
    this.dom.statStars.textContent = `W${res.wave}`;
    this.dom.statScore.textContent = this.lastRunScore.toLocaleString();
    this.dom.statSlo.textContent = `${res.slo.toFixed(1)}%`;
    this.dom.statCost.textContent = `$${this.sim.metrics.cost}`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Start New Shift';
    this.dom.btnNext.classList.add('hidden');
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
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
      const r = await fetchWithTimeout('/api/scores/alloy-ops', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' (verified)' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No on-call legends ranked yet.</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.lastRunScore <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'alloy-ops',
      name,
      score: this.lastRunScore,
      sector: this.sim.scenario.endless ? this.sim.endlessWave : (this.scenarioIdx + 1),
      localKey: LOCAL_SCORES_KEY,
      formEl: this.dom.scoreForm,
    });
    if (result.claimedConflict) {
      this.scoreSubmitted = false;
      return;
    }
    if (result.scores.length) {
      this.dom.lbList.innerHTML = result.scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' (verified)' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
    }
  }

  _esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    for (let i = 0; i < this.speedMult; i++) this.sim.step(dt);

    this.uiAcc += dt;
    if (this.uiAcc >= 0.2) {
      this.uiAcc = 0;
      this._syncHud();
    }
    this.renderer.render(this.sim, {
      selectedNode: this.selectedNode,
      hoverNode: this.hoverNode,
    });
    requestAnimationFrame((t) => this._loop(t));
  }
}

const bootAlloyOps = () => {
  if (!window.__alloyOps) {
    window.__alloyOps = new AlloyOpsGame();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootAlloyOps, { once: true });
} else {
  bootAlloyOps();
}
