// Zabbix Ops (Desktop Zabbix 7.0 LTS & Zabbix 8.0 LTS Architecture Simulator)
// Full NVPS & OTLP APM influx deck, swappable topologies, PG with/without TimescaleDB & ClickHouse 8.0,
// multi-version config export (Zabbix 8.0 LTS / 7.0 LTS / PostgreSQL) + browser-local config importer,
// live Zabbix JSON / OTLP Wire probe, 12 guided SRE incidents, Endless On-Call, and ?mode=lab shortcut.

import { ZabbixAudio } from './audio.js';
import { SCENARIOS, LAB_PRESETS, CONFIG_STANDARDS, TOPOLOGY_PRESETS } from './scenarios.js';
import { SAMPLE_IMPORT_CONFIGS } from './configparser.js';
import { ZabbixPipelineSim } from './sim.js';
import { ZabbixOpsRenderer } from './renderer.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('zabbix-ops');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:zabbix-ops';
const PROGRESS_KEY = 'traceflow-zabbix-ops:campaign:v1';

const NODE_META = {
  workload:  { title: 'MONITORED ESTATE',  sub: 'Hosts · NVPS · Unreachable · 8.0 OTLP' },
  proxy:     { title: 'ZABBIX PROXY GROUP', sub: '7.0 Hybrid Buffer · Async · 8.0 APM' },
  preproc:   { title: 'SERVER INGRESS',    sub: 'Trappers · ConfigCache · Preproc' },
  syncer:    { title: 'CACHES & SYNCERS',  sub: 'HistoryCache · ValueCache · 8.0 CEP' },
  db:        { title: 'DATABASE TIER',     sub: 'PG (No TSDB) · TimescaleDB · CH 8.0' },
  historydb: { title: 'SELF-MONITORING',   sub: 'History · ValueCache · Queue · Alerts' },
  valcache:  { title: 'SELF-MONITORING',   sub: 'History · ValueCache · Queue · Alerts' },
  queue:     { title: 'SELF-MONITORING',   sub: 'History · ValueCache · Queue · Alerts' },
  alerts:    { title: 'SELF-MONITORING',   sub: 'History · ValueCache · Queue · Alerts' },
  webui:     { title: 'SELF-MONITORING',   sub: 'History · ValueCache · Queue · Alerts' },
};

class ZabbixOpsGame {
  constructor() {
    this.canvas = document.getElementById('ops-canvas');
    this.audio = new ZabbixAudio();
    this.renderer = new ZabbixOpsRenderer(this.canvas);
    this.sim = new ZabbixPipelineSim({
      onAlert: (lvl) => this.audio.playAlert(lvl),
      onScenarioComplete: (res) => this._handleScenarioComplete(res),
      onEndlessOver: (res) => this._handleEndlessOver(res),
    });

    this.scenarioIdx = 0;
    this.selectedNode = 'proxy';
    this.hoverNode = null;
    this.inspMode = 'tune';          // 'tune' | 'config' | 'wire'
    this.configStandard = 'zbx_80';  // 'zbx_80' | 'zbx_70' | 'db_pg'
    this.importOpen = false;
    this.importDraft = '';
    this.lastImportResult = null;
    this.wireSignal = 'agent';       // 'agent' | 'proxy' | 'otlp' | 'alerts'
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
      kpiNvps: document.getElementById('kpi-nvps'),
      kpiHc: document.getElementById('kpi-hc'),
      kpiVc: document.getElementById('kpi-vc'),
      kpiQueue: document.getElementById('kpi-queue'),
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
      trackEvent('zabbix-ops', 'start');
      this.dom.overlay.classList.add('hidden');
      if (this.sim.completed || this.sim.failed) this._loadScenario(this.scenarioIdx, false);
      else { this.sim.paused = false; this._syncPauseBtn(); }
    });

    this.dom.btnNext.addEventListener('click', () => {
      this.audio.unlock();
      this._loadScenario(Math.min(SCENARIOS.length - 1, this.scenarioIdx + 1), false);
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
      this._showToast('Zabbix simulation state & configs reset');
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
        this._renderInspector();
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
      else if (k === '1') this._selectNode('proxy');
      else if (k === '2') this._selectNode('preproc');
      else if (k === '3') this._selectNode('syncer');
      else if (k === '4') this._selectNode('db');
      else if (k === '5') this._selectNode('historydb');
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
      'zbx-1': 'proxy', 'zbx-2': 'db', 'zbx-3': 'preproc', 'zbx-4': 'syncer',
      'zbx-5': 'proxy', 'zbx-6': 'preproc', 'zbx-7': 'preproc', 'zbx-8': 'syncer',
      'zbx-9': 'syncer', 'zbx-10': 'proxy', 'zbx-11': 'db', 'zbx-12': 'proxy',
      'sandbox': 'workload',
    };
    this.selectedNode = focusMap[sc.id] || 'proxy';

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
      const stdOptions = CONFIG_STANDARDS.map((st) =>
        `<option value="${st.id}"${this.configStandard === st.id ? ' selected' : ''}>${this._esc(st.label)}</option>`
      ).join('');
      bar.innerHTML = `
        <div class="subbar-group">
          <select id="cfg-standard-select" class="subbar-select" aria-label="Zabbix Standard">${stdOptions}</select>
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
        navigator.clipboard?.writeText(txt).then(() => this._showToast('Copied Zabbix config')).catch(() => {});
      });
      return;
    }

    if (this.inspMode === 'wire') {
      bar.classList.remove('hidden');
      const sigs = [
        { k: 'agent',  l: 'Agent JSON' },
        { k: 'proxy',  l: 'Proxy Batch' },
        { k: 'otlp',   l: '8.0 OTLP' },
        { k: 'alerts', l: 'CEP Alert' },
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
        navigator.clipboard?.writeText(txt).then(() => this._showToast('Copied Zabbix wire JSON')).catch(() => {});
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
        ? `Detected ${res.format}${stdLabel} (${res.applied.length} applied, ${res.warnings.length} warnings)`
        : 'Import Failed';
      const appliedLines = (res.applied || []).map((a) => `<div class="lint-ok">+ ${this._esc(a)}</div>`).join('');
      const warnLines = (res.warnings || []).map((w) => `<div class="${res.ok ? 'lint-warn' : 'lint-err'}">! ${this._esc(w)}</div>`).join('');
      lintHtml = `<div class="lint-report" id="import-lint-report"><div class="lint-hdr">${this._esc(hdr)}</div>${appliedLines}${warnLines}</div>`;
    }

    box.innerHTML = `
      <div class="import-head">
        <span>PASTE ZABBIX 7/8 OR PG CONF (LOCAL)</span>
        <button class="subbar-btn" id="btn-close-import" type="button">Close</button>
      </div>
      <div class="import-samples">
        <button class="subbar-btn" data-sample="zbx_broken" type="button">Sample: Broken 7.0</button>
        <button class="subbar-btn" data-sample="zbx8_apm" type="button">Sample: 8.0 APM Proxy</button>
        <button class="subbar-btn" data-sample="zbx8_server_ha" type="button">Sample: 8.0 Server HA</button>
      </div>
      <textarea id="import-ta" class="import-ta" rows="5" spellcheck="false" placeholder="Paste zabbix_server.conf, zabbix_proxy.conf, or postgresql.conf here..."></textarea>
      <div class="import-actions">
        <button class="import-apply" id="btn-apply-import" type="button">Apply &amp; Lint</button>
        <button class="subbar-btn" id="btn-clear-import" type="button">Clear</button>
      </div>
      ${lintHtml}
    `;

    const ta = box.querySelector('#import-ta');
    ta.value = this.importDraft;
    ta.addEventListener('input', () => { this.importDraft = ta.value; });

    box.querySelectorAll('[data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.importDraft = SAMPLE_IMPORT_CONFIGS[btn.dataset.sample] || '';
        ta.value = this.importDraft;
        this._showToast(`Loaded ${btn.textContent}`);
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
        this._showToast('Could not detect Zabbix or PostgreSQL format');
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
    const meta = NODE_META[id] || NODE_META.proxy;
    this.dom.inspTitle.textContent = meta.title;
    this.dom.inspSub.textContent = meta.sub;

    const outSet = new Set(['historydb', 'valcache', 'queue', 'alerts', 'webui']);
    for (const tab of this.dom.tierTabs) {
      const match = tab.dataset.node === id || (tab.dataset.node === 'historydb' && outSet.has(id));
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
        <div class="ctrl-top"><span class="ctrl-label">${label}</span><span class="ctrl-val">${fmt(val)}</span></div>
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
          setVal(Math.max(min, Math.min(max, getVal() + Number(b.dataset.d))));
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

    if (id === 'proxy' && !this.sim.topology.proxy) {
      const bypassRow = document.createElement('div');
      bypassRow.className = 'ctrl-row';
      bypassRow.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label" style="color:#fde68a;">Proxy Tier Bypassed (Direct Server)</span>
          <button class="toggle-btn on" id="btn-enable-proxy" type="button">Enable Proxy</button>
        </div>
        <div class="ctrl-help">Zabbix Server is polling all hosts directly ($0 Proxy cost). Enable Zabbix Proxy Group HA to offload polling, WAN buffering, and 8.0 OTLP APM ingestion.</div>
      `;
      bypassRow.querySelector('#btn-enable-proxy')?.addEventListener('click', () => {
        this.sim.topology.proxy = true;
        this.sim.packets = [];
        this.audio.playToggle(true);
        this._showToast('Enabled Zabbix Proxy Group');
        this._renderInspector();
      });
      box.appendChild(bypassRow);
    }

    if (id === 'workload') {
      if (!isLab) {
        const notice = document.createElement('div');
        notice.className = 'ctrl-row';
        notice.innerHTML = `
          <div class="ctrl-top"><span class="ctrl-label">Scripted Incident Estate</span><button class="toggle-btn on" id="btn-go-lab" type="button">Open Lab</button></div>
          <div class="ctrl-help">Estate sliders unlock in <strong>Live Zabbix 7/8 Simulation Lab</strong> so you can freely dial Hosts, NVPS, Unreachable %, LLD, JSON payloads, and 8.0 OTLP APM.</div>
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
          NVPS: <strong>${m.inNvps.toLocaleString()}/s</strong> (${w.hosts} hosts x ${w.itemsPerHost} items / ${w.avgIntervalS}s)<br>
          Unreachable: <strong>${Math.round(w.unreachablePct * 100)}%</strong> · Agents: <strong>${w.activeAgents ? 'Active' : 'Passive'}</strong> · SNMP: <strong>${w.snmpBulk ? 'Bulk' : 'Single-Get'}</strong><br>
          Dependent JSON: <strong>${w.depJsonKb} KB</strong> · LLD: <strong>x${w.lldMult.toFixed(1)}</strong> · VC Window: <strong>${w.triggerWindowH}h</strong><br>
          Zabbix 8.0 OTLP APM: <strong>${m.inOtlp.toLocaleString()}/s</strong> · Alert Storm: <strong>${w.alertStorm ? 'ACTIVE' : 'off'}</strong>
        `;
        box.appendChild(summary);
        return;
      }

      addSection('Zabbix Topologies');
      const tGrid = document.createElement('div');
      tGrid.className = 'preset-grid';
      for (const tp of TOPOLOGY_PRESETS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'preset-btn';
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

      addSection('1-Click Zabbix 7/8 Demo Presets');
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

      const fBox = document.createElement('div');
      fBox.className = 'formula-box';
      fBox.id = 'nvps-formula-box';
      box.appendChild(fBox);
      this._refreshFormulaReadout();

      addSection('Estate Scale & NVPS');
      addSlider('Monitored Hosts', () => w.hosts, (v) => { w.hosts = v; }, 50, 5000, 50, (v) => `${v} hosts`, '', 'cyan');
      addSlider('Items per Host', () => w.itemsPerHost, (v) => { w.itemsPerHost = v; }, 20, 400, 10, (v) => `${v} items`, '', 'cyan');
      addSegmented('Avg Update Interval', [{ v: 10, l: '10s' }, { v: 30, l: '30s' }, { v: 60, l: '60s' }], () => w.avgIntervalS, (v) => { w.avgIntervalS = v; }, 'NVPS = Hosts x Items / Interval.');
      addSlider('Zabbix 8.0 OTLP APM Rate', () => w.otlpRate, (v) => { w.otlpRate = v; }, 0, 25000, 500, (v) => `${(v / 1000).toFixed(1)}k/s`, 'Ingested by Zabbix 8.0 zabbix-proxy-apm (:4317) into ClickHouse.', 'pink');

      addSection('Workload Characteristics');
      addSlider('Unreachable Hosts %', () => Math.round(w.unreachablePct * 100), (v) => { w.unreachablePct = v / 100; }, 0, 35, 1, (v) => `${v}%`, 'High unreachable % locks up synchronous pollers when Timeout is high.', 'orange');
      addToggle('Active Zabbix Agent 2', () => w.activeAgents, (v) => { w.activeAgents = v; }, 'Active checks push into StartTrappers; Passive checks consume StartPollers.');
      addToggle('SNMP Bulk Requests', () => w.snmpBulk, (v) => { w.snmpBulk = v; }, 'Disabling forces slow single-get SNMP polling (3x poller load).');
      addSlider('Dependent Master JSON Size', () => w.depJsonKb, (v) => { w.depJsonKb = v; }, 4, 512, 16, (v) => `${v} KB`, 'Large API/K8s JSON master payloads stress Preprocessing workers.', 'purple');
      addSlider('LLD Churn Multiplier', () => w.lldMult, (v) => { w.lldMult = v; }, 1.0, 12.0, 0.5, (v) => `x${v.toFixed(1)}`, 'Drives Configuration Cache (CacheSize) pressure.', 'purple');
      addSlider('Trigger Window (Value Cache)', () => w.triggerWindowH, (v) => { w.triggerWindowH = v; }, 1, 24, 1, (v) => `${v}h`, 'Longer avg/min/percentile trigger functions expand ValueCacheSize demand.', 'orange');
      addToggle('Core Router Outage Alert Storm', () => w.alertStorm, (v) => { w.alertStorm = v; }, 'Fires 4,500 symptom alerts/s to test Zabbix 8.0 CEP correlation.', true);
      addSegmented('Traffic Waveform', [{ v: 'steady', l: 'STEADY' }, { v: 'sine', l: 'SINE' }, { v: 'burst', l: 'BURST' }, { v: 'flash', l: 'FLASH' }], () => w.pattern, (v) => { w.pattern = v; }, '');
    } else if (id === 'proxy') {
      addStepper('Proxy Group Replicas ($25/ea)', () => c.proxy.replicas, (v) => { c.proxy.replicas = v; }, 1, 6, 'x', 'Zabbix 7.0+ Proxy Group HA with automatic host rebalancing.');
      addSegmented('Proxy Mode', [{ v: 'active', l: 'ACTIVE' }, { v: 'passive', l: 'PASSIVE' }], () => c.proxy.mode, (v) => { c.proxy.mode = v; }, 'Active proxies push batches to Server Trappers.');
      addSegmented('ProxyBufferMode (7.0+)', [{ v: 'memory', l: 'MEMORY' }, { v: 'hybrid', l: 'HYBRID ($5)' }, { v: 'disk', l: 'DISK' }], () => c.proxy.bufferMode, (v) => { c.proxy.bufferMode = v; }, 'HYBRID uses fast RAM and spills cleanly to disk on WAN drops without SQLite IOPS lag.');
      addSegmented('ProxyMemoryBufferSize', [{ v: 64, l: '64M' }, { v: 256, l: '256M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }], () => c.proxy.bufferMb, (v) => { c.proxy.bufferMb = v; }, 'In-RAM buffer before spilling to disk (or dropping in memory-only mode).');
      addToggle('Zabbix 7.0+ Async Pollers', () => c.proxy.asyncPollers, (v) => { c.proxy.asyncPollers = v; }, 'StartAgentPollers / StartSNMPPollers / StartHTTPPollers (up to 1,000 concurrent checks/poller).');
      addSegmented('StartPollers', [{ v: 5, l: '5' }, { v: 20, l: '20' }, { v: 50, l: '50' }, { v: 100, l: '100' }], () => c.proxy.pollers, (v) => { c.proxy.pollers = v; }, 'Synchronous/async polling pool size.');
      addSegmented('StartPollersUnreachable', [{ v: 1, l: '1' }, { v: 5, l: '5' }, { v: 15, l: '15' }, { v: 30, l: '30' }], () => c.proxy.unreachablePollers, (v) => { c.proxy.unreachablePollers = v; }, 'Dedicated pollers preventing unreachable hosts from locking regular StartPollers.');
      addSegmented('Timeout', [{ v: 3, l: '3s' }, { v: 10, l: '10s' }, { v: 30, l: '30s' }], () => c.proxy.timeoutS, (v) => { c.proxy.timeoutS = v; }, 'Long timeouts (30s) starve synchronous pollers during network flaps.');
      addSegmented('ProxyConfigFrequency', [{ v: 10, l: '10s' }, { v: 60, l: '60s' }, { v: 300, l: '300s' }], () => c.proxy.proxyConfigFreqS, (v) => { c.proxy.proxyConfigFreqS = v; }, 'How often Proxies sync configuration updates from Server.');
      addToggle('Edge Proxy Preprocessing ($15)', () => c.proxy.edgePreproc, (v) => { c.proxy.edgePreproc = v; }, 'Runs heavy JSONPath/Regex preprocessing on Proxies (-55% Server preproc load).');
      addToggle('8.0 APM OTLP Collector ($10)', () => c.proxy.apmCollector, (v) => { c.proxy.apmCollector = v; }, 'Zabbix 8.0 zabbix-proxy-apm (StartAPMCollector=1, :4317). Turn OFF for pure infra monitoring.');
      if (c.proxy.apmCollector) {
        addSegmented('StartTelemetryQueryPollers (8.0)', [{ v: 0, l: '0' }, { v: 2, l: '2' }, { v: 4, l: '4' }, { v: 8, l: '8' }], () => c.proxy.telemetryQueryPollers, (v) => { c.proxy.telemetryQueryPollers = v; }, 'Zabbix 8.0 workers querying OTLP telemetry in ClickHouse for triggers & graphs.');
      }
    } else if (id === 'preproc') {
      addSegmented('StartTrappers', [{ v: 2, l: '2' }, { v: 10, l: '10' }, { v: 25, l: '25 ($8)' }, { v: 50, l: '50 ($8)' }], () => c.preproc.trappers, (v) => { c.preproc.trappers = v; }, 'Handles incoming Active Agent 2 & Active Proxy batches.');
      addSegmented('StartPreprocessors', [{ v: 2, l: '2' }, { v: 8, l: '8' }, { v: 16, l: '16 ($12)' }, { v: 32, l: '32 ($12)' }], () => c.preproc.preprocessors, (v) => { c.preproc.preprocessors = v; }, 'Worker threads executing JSONPath, Regex, JS, and Dependent item fan-out.');
      addSegmented('CacheSize (Config Cache)', [{ v: 64, l: '64M' }, { v: 256, l: '256M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }], () => c.preproc.configCacheMb, (v) => { c.preproc.configCacheMb = v; }, 'Stores host/item/trigger/LLD metadata in RAM. Reaching 100% stalls config sync.');
      addSegmented('CacheUpdateFrequency', [{ v: 10, l: '10s' }, { v: 60, l: '60s' }, { v: 300, l: '300s' }], () => c.preproc.cacheUpdateFreqS, (v) => { c.preproc.cacheUpdateFreqS = v; }, 'Configuration Syncer reload interval (10s adds ~10% DB read overhead).');
      addToggle('Discard Unchanged w/ Heartbeat', () => c.preproc.discardUnchanged, (v) => { c.preproc.discardUnchanged = v; }, 'Throttling preprocessing step dropping unchanged values (-58% History Cache & DB write load).');
      addToggle('Zabbix Server HA Standby ($30)', () => c.preproc.haStandby, (v) => { c.preproc.haStandby = v; }, 'Active/Standby HANodeName cluster for Server high availability.');
    } else if (id === 'syncer') {
      addSegmented('HistoryCacheSize', [{ v: 64, l: '64M' }, { v: 256, l: '256M' }, { v: 1024, l: '1G' }, { v: 2048, l: '2G' }], () => c.syncer.historyCacheMb, (v) => { c.syncer.historyCacheMb = v; }, 'Shared RAM queue feeding History Syncers. Hitting 100% halts ingestion.');
      addSegmented('ValueCacheSize', [{ v: 16, l: '16M' }, { v: 64, l: '64M' }, { v: 256, l: '256M' }, { v: 1024, l: '1G' }], () => c.syncer.valueCacheMb, (v) => { c.syncer.valueCacheMb = v; }, 'Serves trigger history functions from RAM. Exhausting drops Zabbix into Low-Memory Mode!');
      addSegmented('StartDBSyncers', [{ v: 2, l: '2' }, { v: 4, l: '4' }, { v: 8, l: '8' }, { v: 16, l: '16' }, { v: 32, l: '32!' }], () => c.syncer.dbSyncers, (v) => { c.syncer.dbSyncers = v; }, 'Sweet spot is 4-16. Too low starves History Cache; >=24 causes PostgreSQL lock contention!');
      addSegmented('TrendCacheSize', [{ v: 32, l: '32M' }, { v: 128, l: '128M' }, { v: 512, l: '512M' }], () => c.syncer.trendCacheMb, (v) => { c.syncer.trendCacheMb = v; }, 'Caches hourly min/avg/max trend rollups.');
      addToggle('Zabbix 8.0 CEP Correlation', () => c.syncer.cepEnabled, (v) => { c.syncer.cepEnabled = v; }, 'Complex Event Processing sliding windows auto-suppress ~96% symptom alerts during outages.');
      addToggle('Classic Trigger Dependencies', () => c.syncer.triggerDeps, (v) => { c.syncer.triggerDeps = v; }, 'Static parent/child trigger dependencies (~65% storm reduction).');
      addSegmented('StartEscalators', [{ v: 1, l: '1' }, { v: 2, l: '2' }, { v: 4, l: '4' }, { v: 8, l: '8' }], () => c.syncer.escalators, (v) => { c.syncer.escalators = v; }, 'Processes action escalations & recovery notifications.');
      addSegmented('StartAlerters', [{ v: 1, l: '1' }, { v: 4, l: '4' }, { v: 8, l: '8' }, { v: 16, l: '16' }], () => c.syncer.alerters, (v) => { c.syncer.alerters = v; }, 'Dispatches webhook, PagerDuty, Slack, and email alerts.');
    } else if (id === 'db') {
      addSegmented('PostgreSQL Engine', [
        { v: 'standard', l: 'PG (NO TSDB)' },
        { v: 'timescaledb', l: 'PG+TSDB ($18)' },
        { v: 'clickhouse', l: 'PG+CH 8.0 ($42)' },
      ], () => c.db.engine, (v) => { c.db.engine = v; }, 'Compare plain PostgreSQL (Housekeeper locks) vs PG + TimescaleDB (drop_chunks) vs PG + Zabbix 8.0 ClickHouse (APM/OTLP & 10x writes).');
      if (c.db.engine === 'timescaledb') {
        addToggle('TimescaleDB Chunk Compression', () => c.db.timescaleCompress, (v) => { c.db.timescaleCompress = v; }, 'Compresses chunks >7d (~85% disk savings & +25% effective IOPS headroom).');
      }
      addToggle('8.0 PG Native Multi-Host HA ($22)', () => c.db.multiHostHa, (v) => { c.db.multiHostHa = v; }, 'Zabbix 8.0 DBHost=pg1:5432,pg2:5432,pg3:5432 automatic read-write failover.');
      addSegmented('shared_buffers (RAM)', [{ v: 1, l: '1G' }, { v: 4, l: '4G' }, { v: 8, l: '8G' }, { v: 16, l: '16G' }], () => c.db.bufferPoolGb, (v) => { c.db.bufferPoolGb = v; }, 'PostgreSQL buffer pool caching hot indexes & history pages.');
      addStepper('Storage IOPS Tier ($30/ea)', () => c.db.iopsTier, (v) => { c.db.iopsTier = v; }, 1, 5, 'x', 'NVMe storage throughput tier for PostgreSQL.');
      if (c.db.engine === 'standard') {
        addSegmented('MaxHousekeeperDelete', [{ v: 500, l: '500' }, { v: 5000, l: '5k' }, { v: 50000, l: '50k!' }], () => c.db.housekeeperMaxDel, (v) => { c.db.housekeeperMaxDel = v; }, 'High delete batches lock non-partitioned history tables during sweeps.');
      }
      addSegmented('History Retention', [{ v: 7, l: '7d' }, { v: 30, l: '30d' }, { v: 90, l: '90d' }], () => c.db.historyRetentionDays, (v) => { c.db.historyRetentionDays = v; }, 'Raw history storage period.');
    } else {
      const statusBox = document.createElement('div');
      statusBox.className = 'ctrl-row';
      statusBox.id = 'outputs-live-box';
      statusBox.innerHTML = this._renderOutputsLiveHTML();
      box.appendChild(statusBox);

      if (isLab) {
        addSection('Live Fault Injection (Sandbox)');
        addToggle('WAN Link Drop (Isolate Proxy)', () => this.sim.limits.wanDrop, (v) => { this.sim.limits.wanDrop = v; }, 'Tests ProxyBufferMode=memory vs Zabbix 7.0+ hybrid buffer.', true);
        addToggle('Housekeeper DELETE Sweep', () => this.sim.limits.housekeeperActive, (v) => { this.sim.limits.housekeeperActive = v; }, 'Compare PG without TimescaleDB (locks!) vs PG + TimescaleDB / ClickHouse.', true);
        addToggle('PostgreSQL Primary Crash', () => this.sim.limits.dbPrimaryDown, (v) => { this.sim.limits.dbPrimaryDown = v; }, 'Tests Zabbix 8.0 native multi-host DBHost failover.', true);
        addSlider('Injected DB Latency', () => this.sim.limits.addedDbLatencyMs, (v) => { this.sim.limits.addedDbLatencyMs = v; }, 0, 500, 25, (v) => `+${v} ms`, '');
      }
    }
  }

  _renderOutputsLiveHTML() {
    const m = this.sim.metrics;
    const nd = this.sim.nodes;
    return `
      <div style="display:flex;flex-direction:column;gap:5px;font-family:ui-monospace,monospace;font-size:10.5px;">
        <div style="display:flex;justify-content:space-between;"><span style="color:#38bdf8;font-weight:800;">NVPS / OTLP</span><span><strong>${m.outNvps.toLocaleString()}</strong>/${m.inNvps.toLocaleString()} NVPS · <strong>${m.outOtlp.toLocaleString()}</strong> OT</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#f97316;font-weight:800;">VALUE CACHE</span><span>HIT <strong>${m.vcHitPct.toFixed(1)}%</strong> · ${nd.syncer.vcUsedMb}M/${this.sim.cfg.syncer.valueCacheMb}M</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#a78bfa;font-weight:800;">ZBX QUEUE</span><span><strong>${m.queueItems}</strong> (Agent:${m.queueAgent} · Poll:${m.queuePoller} · WAN:${m.queueProxyWan})</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#94a3b8;font-weight:700;">QUEUE AGE</span><span>&gt;10s:<strong>${m.queue10s}</strong> · &gt;1m:<strong>${m.queue1m}</strong> · &gt;10m:<strong>${m.queue10m}</strong></span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#ec4899;font-weight:800;">PREPROC Q</span><span><strong>${m.preprocQueue.toLocaleString()}</strong> (internal) · CFG ${nd.preproc.cfgUsedMb}M/${this.sim.cfg.preproc.configCacheMb}M</span></div>
        <div style="display:flex;justify-content:space-between;"><span style="color:#facc15;font-weight:800;">ALERTS / SLO</span><span>BKLG <strong>${m.alertBacklog}</strong> · SLO <strong>${m.slo.toFixed(1)}%</strong></span></div>
      </div>
    `;
  }

  _refreshFormulaReadout() {
    const el = document.getElementById('nvps-formula-box');
    if (!el) return;
    const w = this.sim.labWorkload;
    const m = this.sim.metrics;
    el.innerHTML = `NVPS = ${w.hosts} hosts x ${w.itemsPerHost} items / ${w.avgIntervalS}s = <strong>${m.inNvps.toLocaleString()} NVPS</strong> + <strong>${m.inOtlp.toLocaleString()} OTLP/s</strong> · CFG ~${this.sim.nodes.preproc.cfgUsedMb}M · VC ~${this.sim.nodes.syncer.vcUsedMb}M`;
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

    this.dom.kpiNvps.textContent = `${(m.outNvps / 1000).toFixed(1)}k`;
    this.dom.kpiNvps.className = 'cyan';

    this.dom.kpiHc.textContent = `${m.hcPct}%`;
    this.dom.kpiHc.className = m.hcPct >= 85 ? 'red' : (m.hcPct >= 55 ? 'gold' : 'green');

    this.dom.kpiVc.textContent = `${m.vcHitPct.toFixed(0)}%`;
    this.dom.kpiVc.className = m.vcHitPct < 90 ? 'red' : 'orange';

    this.dom.kpiQueue.textContent = `${m.queueItems}`;
    this.dom.kpiQueue.className = m.queueItems > 800 ? 'red' : (m.queueItems > 250 ? 'gold' : 'purple');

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
      const isBypassed = (k in this.sim.topology) && !this.sim.topology[k];
      const isCrit = !isBypassed && (k === 'historydb'
        ? (nd.valcache.health === 'crit' || nd.queue.health === 'crit' || nd.alerts.health === 'crit')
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
      this._refreshFormulaReadout();
      const liveOut = document.getElementById('outputs-live-box');
      if (liveOut) liveOut.innerHTML = this._renderOutputsLiveHTML();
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
    trackEvent('zabbix-ops', 'victory', {
      score: this.lastRunScore,
      sector: this.scenarioIdx + 1,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `INCIDENT RESOLVED · ${this.sim.scenario.code}`;
    this.dom.ovTitle.textContent = res.stars === 3 ? 'ZABBIX ARCHITECT!' : 'MONITORING STABILIZED!';
    this.dom.ovDesc.textContent = `Sustained ${res.slo.toFixed(1)}% Zabbix SLO under $${res.budget} budget in ${Math.round(res.elapsed)}s. Campaign Score: ${this.campaignScore.toLocaleString()}.`;
    this.dom.statStars.textContent = '*'.repeat(res.stars) + '-'.repeat(3 - res.stars);
    this.dom.statScore.textContent = this.lastRunScore.toLocaleString();
    this.dom.statSlo.textContent = `${res.slo.toFixed(1)}%`;
    this.dom.statCost.textContent = `$${res.cost}`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Replay Incident';
    const nextIdx = this.scenarioIdx + 1;
    const hasNext = nextIdx < SCENARIOS.length && !SCENARIOS[nextIdx].endless && !SCENARIOS[nextIdx].sandbox;
    this.dom.btnNext.classList.toggle('hidden', !hasNext);
    this.dom.overlay.classList.remove('hidden');
    this._refreshLeaderboard();
  }

  _handleEndlessOver(res) {
    this.audio.playPagedOut();
    this.lastRunScore = Math.max(this.campaignScore, res.score);
    this.scoreSubmitted = false;
    clearScoreFeedback(this.dom.scoreForm);
    trackEvent('zabbix-ops', 'gameover', {
      score: this.lastRunScore,
      sector: res.wave,
      durationMs: Math.round(performance.now() - this.runStartMs),
    });

    this.dom.ovKicker.textContent = `ERROR BUDGET EXHAUSTED · WAVE ${res.wave}`;
    this.dom.ovTitle.textContent = 'SHIFT OVER';
    this.dom.ovDesc.textContent = `Held Zabbix 8.0 alive through Wave ${res.wave} (${Math.round(res.elapsed)}s) for ${res.score.toLocaleString()} pts.`;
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
      const r = await fetchWithTimeout('/api/scores/zabbix-ops', { cache: 'no-store' }, 5000);
      if (r.ok) scores = (await r.json()).scores || [];
    } catch { /* fallback */ }
    if (!scores.length) {
      try { scores = JSON.parse(localStorage.getItem(LOCAL_SCORES_KEY) || '[]'); } catch { scores = []; }
    }
    this.dom.lbBox.classList.remove('hidden');
    this.dom.lbList.innerHTML = scores.length
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' (verified)' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No Zabbix specialists ranked yet.</span></li>';
  }

  async _submitScore() {
    const name = this.dom.scoreName.value.trim();
    if (!name || this.scoreSubmitted || this.lastRunScore <= 0) return;
    this.scoreSubmitted = true;
    this.dom.scoreForm.classList.add('hidden');
    const result = await submitGameScore({
      game: 'zabbix-ops',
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

const bootZabbixOps = () => {
  if (!window.__zabbixOps) {
    window.__zabbixOps = new ZabbixOpsGame();
  }
};
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootZabbixOps, { once: true });
} else {
  bootZabbixOps();
}
