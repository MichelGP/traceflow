// Alloy Ops (Desktop SRE Simulator): Interactive Grafana Alloy, NGINX & LGTM Pipeline Game!

import { AlloyAudio } from './audio.js';
import { SCENARIOS } from './scenarios.js';
import { AlloyPipelineSim } from './sim.js';
import { AlloyOpsRenderer } from './renderer.js';
import { trackEvent, initGameTelemetry } from '../../../js/telemetry.js';
import { wireScoreForm, submitGameScore, clearScoreFeedback, fetchWithTimeout } from '../../../js/player.js';

initGameTelemetry('alloy-ops');

const LOCAL_SCORES_KEY = 'traceflow-arcade:scores:alloy-ops';
const PROGRESS_KEY = 'traceflow-alloy-ops:campaign:v1';

const NODE_META = {
  workload:  { title: 'WORKLOAD PRODUCERS', sub: 'K8s Pods · Prometheus Scrape & OTLP Push' },
  collector: { title: 'COLLECTOR ALLOY',    sub: 'alloy-collector · Edge DaemonSet' },
  nginx:     { title: 'NGINX FRONT PROXY',  sub: 'nginx-ingress · TLS & Rate Limit' },
  gateway:   { title: 'GATEWAY ALLOY',      sub: 'alloy-gateway · Cluster & Sampling' },
  ingester:  { title: 'INGESTING ALLOY',    sub: 'alloy-ingester · WAL, Shards & Retries' },
  mimir:     { title: 'GRAFANA MIMIR',      sub: 'LGTM Metrics · Active Series & Rate Limits' },
  loki:      { title: 'GRAFANA LOKI',       sub: 'LGTM Logs · MB/s & Stream Cardinality' },
  tempo:     { title: 'GRAFANA TEMPO',      sub: 'LGTM Traces · Span Distributor' },
  grafana:   { title: 'GRAFANA SLO ENGINE', sub: 'Dashboards · Alerts · Error Visibility' },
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
    this.selectedNode = 'nginx';
    this.hoverNode = null;
    this.inspMode = 'tune'; // 'tune' | 'config'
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
    this._loadScenario(0, true); // Starts paused behind title overlay until acknowledged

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
      inspDiag: document.getElementById('insp-diag'),
      inspControls: document.getElementById('insp-controls'),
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
      this._loadScenario(idx >= 0 ? idx : 7, false);
      this.dom.overlay.classList.add('hidden');
    });

    this.dom.btnSandbox.addEventListener('click', () => {
      this.audio.unlock();
      const idx = SCENARIOS.findIndex((s) => s.sandbox);
      this._loadScenario(idx >= 0 ? idx : SCENARIOS.length - 1, false);
      this.dom.overlay.classList.add('hidden');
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
      this.dom.btnSpeed.textContent = `${this.speedMult}×`;
      this.dom.btnSpeed.classList.toggle('active', this.speedMult > 1);
    });

    this.dom.btnReset.addEventListener('click', () => {
      this.audio.unlock();
      this._loadScenario(this.scenarioIdx, false);
      this._showToast('Incident state & configs reset');
    });

    this.dom.btnMute.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.dom.btnMute.textContent = this.audio.muted ? '🔇' : '🔊';
    });

    this.dom.tabTune.addEventListener('click', () => { this.inspMode = 'tune'; this._renderInspector(); });
    this.dom.tabConfig.addEventListener('click', () => { this.inspMode = 'config'; this._renderInspector(); });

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
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === '1') this._selectNode('collector');
      else if (k === '2') this._selectNode('nginx');
      else if (k === '3') this._selectNode('gateway');
      else if (k === '4') this._selectNode('ingester');
      else if (k === '5') this._selectNode('mimir');
      else if (k === 'c') { this.inspMode = this.inspMode === 'tune' ? 'config' : 'tune'; this._renderInspector(); }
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

    // Auto-focus the most relevant node for the incident!
    const focusMap = { 'inc-1': 'nginx', 'inc-2': 'collector', 'inc-3': 'ingester', 'inc-4': 'gateway', 'inc-5': 'gateway', 'inc-6': 'collector', 'inc-7': 'collector' };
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
    this.dom.btnPause.textContent = this.sim.paused ? '▶ RESUME' : '⏸ PAUSE';
    this.dom.btnPause.classList.toggle('paused', this.sim.paused);
  }

  _selectNode(id) {
    this.selectedNode = id;
    this.audio.playSelect();
    this._renderInspector();
  }

  _renderInspector() {
    const id = this.selectedNode;
    const meta = NODE_META[id] || NODE_META.collector;
    this.dom.inspTitle.textContent = meta.title;
    this.dom.inspSub.textContent = meta.sub;

    const lgtmSet = new Set(['mimir', 'loki', 'tempo', 'grafana']);
    for (const tab of this.dom.tierTabs) {
      const match = tab.dataset.node === id || (tab.dataset.node === 'mimir' && lgtmSet.has(id));
      tab.classList.toggle('active', match);
    }

    this.dom.tabTune.classList.toggle('active', this.inspMode === 'tune');
    this.dom.tabConfig.classList.toggle('active', this.inspMode === 'config');
    this.dom.inspControls.classList.toggle('hidden', this.inspMode !== 'tune');
    this.dom.inspConfig.classList.toggle('hidden', this.inspMode !== 'config');

    this._updateInspectorDiag();
    if (this.inspMode === 'config') {
      this.dom.inspConfig.textContent = this.sim.generateConfigSnippet(id);
      return;
    }

    const box = this.dom.inspControls;
    box.innerHTML = '';

    const addStepper = (label, getVal, setVal, min, max, unit, help) => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const val = getVal();
      row.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label">${label}</span>
          <div class="stepper">
            <button class="step-btn" data-d="-1" type="button">−</button>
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
        <div class="ctrl-help">${help}</div>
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

    const addToggle = (label, getVal, setVal, help) => {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      const on = !!getVal();
      row.innerHTML = `
        <div class="ctrl-top">
          <span class="ctrl-label">${label}</span>
          <button class="toggle-btn${on ? ' on' : ''}" type="button">${on ? 'ENABLED' : 'OFF'}</button>
        </div>
        <div class="ctrl-help">${help}</div>
      `;
      row.querySelector('.toggle-btn').addEventListener('click', () => {
        setVal(!getVal());
        this.audio.playToggle(getVal());
        this._renderInspector();
      });
      box.appendChild(row);
    };

    const c = this.sim.cfg;

    if (id === 'collector') {
      addStepper('Replicas ($25/ea)', () => c.collector.replicas, (v) => { c.collector.replicas = v; }, 1, 8, '×', 'Horizontal alloy-collector DaemonSet / agent capacity.');
      addSegmented('send_batch_size', [{ v: 256, l: '256' }, { v: 1024, l: '1k' }, { v: 4096, l: '4k' }, { v: 16384, l: '16k' }], () => c.collector.batchSize, (v) => { c.collector.batchSize = v; }, 'Larger batches slash NGINX RPS (fewer 502s) but increase payload MB (watch NGINX 413!).');
      addSegmented('HTTP Compression', [{ v: 'none', l: 'NONE' }, { v: 'gzip', l: 'GZIP' }, { v: 'zstd', l: 'ZSTD' }], () => c.collector.compression, (v) => { c.collector.compression = v; }, 'ZSTD shrinks batch size by 76% (prevents NGINX 413 & saves bandwidth) for minimal CPU.');
      addToggle('memory_limiter', () => c.collector.memoryLimiter, (v) => { c.collector.memoryLimiter = v; }, 'Prevents OOMKill pod crashes under spikes by exerting clean backpressure.');
      addToggle('Cardinality Guard (relabel)', () => c.collector.dropHighCard, (v) => { c.collector.dropHighCard = v; }, 'Drops rogue user_id / request_uuid / pod_ip labels at edge before RAM & Mimir explode.');
      addToggle('Drop DEBUG Logs', () => c.collector.dropDebugLogs, (v) => { c.collector.dropDebugLogs = v; }, 'Filters verbose DEBUG chatter at edge so critical INFO/ERROR logs survive Loki limits.');
      addToggle('Local WAL Disk Queue ($15)', () => c.collector.walEnabled, (v) => { c.collector.walEnabled = v; }, 'Persists sending_queue to disk (3.5× buffer & lower RAM pressure).');
      addSegmented('scrape_interval', [{ v: 5, l: '5s' }, { v: 15, l: '15s' }, { v: 30, l: '30s' }, { v: 60, l: '60s' }], () => c.collector.scrapeInterval, (v) => { c.collector.scrapeInterval = v; }, '15s is standard; 5s triples Prometheus volume; 60s trades freshness for lower load.');
    } else if (id === 'nginx') {
      addStepper('Worker Processes ($18/ea)', () => c.nginx.workers, (v) => { c.nginx.workers = v; }, 1, 8, 'w', 'Scales NGINX worker_connections RPS & throughput ceiling.');
      addSegmented('client_max_body_size', [{ v: 1, l: '1 MB' }, { v: 4, l: '4 MB' }, { v: 16, l: '16 MB' }, { v: 64, l: '64 MB' }], () => c.nginx.clientMaxBodyMb, (v) => { c.nginx.clientMaxBodyMb = v; }, 'Must exceed compressed Collector batch payload MB or NGINX returns HTTP 413!');
      addToggle('upstream keepalive 128', () => c.nginx.keepalive, (v) => { c.nginx.keepalive = v; }, 'Reuses TCP connections to Gateway Alloys — disabling causes port exhaustion (502)!');
      addSegmented('proxy_read_timeout', [{ v: 5, l: '5s' }, { v: 15, l: '15s' }, { v: 30, l: '30s' }, { v: 60, l: '60s' }], () => c.nginx.proxyReadTimeoutS, (v) => { c.nginx.proxyReadTimeoutS = v; }, 'Prevents premature HTTP 504 timeouts while downstream WAL/Gateway drains bursts.');
      addSegmented('Load Balancing', [{ v: 'round_robin', l: 'RR' }, { v: 'least_conn', l: 'LEAST_CONN' }, { v: 'consistent_hash', l: 'TRACE_HASH' }], () => c.nginx.lbAlgo, (v) => { c.nginx.lbAlgo = v; }, 'TRACE_HASH routes spans by trace_id so Gateway Tail Sampling keeps 100% of error traces!');
      addSegmented('limit_req (RPS)', [{ v: 0, l: 'OFF' }, { v: 80, l: '80' }, { v: 200, l: '200' }, { v: 450, l: '450' }, { v: 900, l: '900' }], () => c.nginx.rateLimitRps, (v) => { c.nginx.rateLimitRps = v; }, 'Rate limit protects unguarded backends, but setting it below incoming RPS causes 429 drops.');
    } else if (id === 'gateway') {
      addStepper('Replicas ($35/ea)', () => c.gateway.replicas, (v) => { c.gateway.replicas = v; }, 1, 8, '×', 'Stateless/clustered alloy-gateway processing pool.');
      addToggle('--cluster.enabled ($15)', () => c.gateway.clustering, (v) => { c.gateway.clustering = v; }, 'Gossip clustering balances load evenly & coordinates trace-ID affinity for Tail Sampling.');
      addToggle('memory_limiter', () => c.gateway.memoryLimiter, (v) => { c.gateway.memoryLimiter = v; }, 'Essential guard against OOMKill crashes during spikes & cardinality storms.');
      addToggle('Cardinality Guard (relabel)', () => c.gateway.dropHighCard, (v) => { c.gateway.dropHighCard = v; }, 'Strips high-cardinality labels centrally before Ingester WAL & Mimir/Loki.');
      addToggle('Drop DEBUG Logs', () => c.gateway.dropDebugLogs, (v) => { c.gateway.dropDebugLogs = v; }, 'Drops verbose DEBUG logs centrally before Loki.');
      addToggle('Tail Sampling ($20)', () => c.gateway.tailSampling, (v) => { c.gateway.tailSampling = v; }, 'Keeps 100% of ERROR & slow (>500ms) traces while sampling healthy 2xx spans!');
      if (c.gateway.tailSampling) {
        addSegmented('Healthy 2xx Sample %', [{ v: 10, l: '10%' }, { v: 20, l: '20%' }, { v: 50, l: '50%' }, { v: 100, l: '100%' }], () => c.gateway.samplePct, (v) => { c.gateway.samplePct = v; }, 'Lower % protects Tempo during trace tsunamis with zero loss of critical error traces.');
      }
      addSegmented('Export Compression', [{ v: 'none', l: 'NONE' }, { v: 'gzip', l: 'GZIP' }, { v: 'zstd', l: 'ZSTD' }], () => c.gateway.compression, (v) => { c.gateway.compression = v; }, 'Compresses logs & metrics forwarded into Loki & Mimir.');
    } else if (id === 'ingester') {
      addStepper('Replicas ($35/ea)', () => c.ingester.replicas, (v) => { c.ingester.replicas = v; }, 1, 8, '×', 'Parallel remote_write & OTLP exporter pods feeding LGTM.');
      addSegmented('WAL Disk Buffer', [{ v: 1500, l: '1.5k' }, { v: 5000, l: '5k' }, { v: 15000, l: '15k' }, { v: 50000, l: '50k' }], () => c.ingester.walBuffer, (v) => { c.ingester.walBuffer = v; }, 'Absorbs Mimir/Loki 503 brownouts cleanly without dropping telemetry!');
      addSegmented('max_shards / consumers', [{ v: 2, l: '2' }, { v: 8, l: '8' }, { v: 16, l: '16' }, { v: 48, l: '48' }], () => c.ingester.maxShards, (v) => { c.ingester.maxShards = v; }, 'Parallel remote_write flush shards to drain WAL rapidly once LGTM recovers.');
      addToggle('retry_on_failure', () => c.ingester.retryEnabled, (v) => { c.ingester.retryEnabled = v; }, 'Must stay ON so transient 503/429 responses buffer in WAL instead of dropping.');
      addSegmented('Retry Backoff', [{ v: 'aggressive', l: 'AGGRESSIVE' }, { v: 'exponential', l: 'EXPONENTIAL' }], () => c.ingester.retryBackoff, (v) => { c.ingester.retryBackoff = v; }, 'AGGRESSIVE retries cause ×3 Retry Storms! EXPONENTIAL backs off cleanly.');
      addToggle('Retry Jitter', () => c.ingester.retryJitter, (v) => { c.ingester.retryJitter = v; }, 'Desynchronizes retrying pods so thundering herds don’t re-crash LGTM.');
      addToggle('memory_limiter', () => c.ingester.memoryLimiter, (v) => { c.ingester.memoryLimiter = v; }, 'Prevents Ingester OOMKill under WAL replay or retry load.');
    } else {
      // LGTM or Workload live telemetry card
      const m = this.sim.metrics;
      const lgtm = this.sim.lgtm;
      const html = `
        <div class="ctrl-row">
          <div class="ctrl-top"><span class="ctrl-label">Mimir (Prometheus Metrics)</span><span class="ctrl-val">${(m.outMetrics / 1000).toFixed(1)}k / ${(lgtm.mimirMaxRate / 1000).toFixed(0)}k/s</span></div>
          <div class="ctrl-help">Active Series: <strong>${(m.activeSeries / 1000).toFixed(1)}k</strong> / ${(lgtm.mimirMaxSeries / 1000).toFixed(0)}k ceiling${this.sim.nodes.mimir.brownout ? ' · <span style="color:#fb7185">503 BROWNOUT</span>' : ''}</div>
        </div>
        <div class="ctrl-row">
          <div class="ctrl-top"><span class="ctrl-label">Loki (Structured Logs)</span><span class="ctrl-val">${(m.outLogs / 1000).toFixed(1)}k lines/s</span></div>
          <div class="ctrl-help">Max ${lgtm.lokiMaxMbSec} MB/s · Active Streams: <strong>${(m.activeStreams / 1000).toFixed(1)}k</strong> / ${(lgtm.lokiMaxStreams / 1000).toFixed(0)}k</div>
        </div>
        <div class="ctrl-row">
          <div class="ctrl-top"><span class="ctrl-label">Tempo (Distributed Traces)</span><span class="ctrl-val">${(m.outTraces / 1000).toFixed(1)}k / ${(lgtm.tempoMaxSpans / 1000).toFixed(0)}k sp/s</span></div>
          <div class="ctrl-help">Error Trace Visibility in Grafana: <strong>${m.errVis.toFixed(0)}%</strong> (use Gateway Tail Sampling!)</div>
        </div>
        <div class="ctrl-row">
          <div class="ctrl-top"><span class="ctrl-label">Grafana SLO &amp; Latency</span><span class="ctrl-val">${m.slo.toFixed(1)}% · ${m.latencyMs}ms</span></div>
          <div class="ctrl-help">Click Collector, NGINX, Gateway, or Ingester to tune pipeline resilience.</div>
        </div>
      `;
      box.innerHTML = html;
    }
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

    this.dom.kpiCost.textContent = sc.sandbox ? `$${m.cost} ∞` : `$${m.cost}/$${sc.budget}`;
    this.dom.kpiCost.className = (!sc.sandbox && m.cost > sc.budget) ? 'red' : 'gold';

    if (sc.endless) {
      this.dom.kpiGoal.textContent = `${Math.round(this.sim.errorBudget)}%`;
      this.dom.kpiGoal.className = this.sim.errorBudget > 40 ? 'green' : 'red';
      this.dom.briefFill.style.width = `${Math.round(this.sim.errorBudget)}%`;
    } else if (sc.sandbox) {
      this.dom.kpiGoal.textContent = 'LAB';
      this.dom.briefFill.style.width = `${Math.round(m.slo)}%`;
    } else {
      const pct = Math.min(100, Math.round((this.sim.greenHoldSec / Math.max(1, sc.holdSec)) * 100));
      this.dom.kpiGoal.textContent = `${pct}%`;
      this.dom.kpiGoal.className = pct >= 80 ? 'green' : 'purple';
      this.dom.briefFill.style.width = `${pct}%`;
    }

    // Highlight alerting tier tabs in red
    const nd = this.sim.nodes;
    for (const tab of this.dom.tierTabs) {
      const k = tab.dataset.node;
      const isCrit = k === 'mimir'
        ? (nd.mimir.health === 'crit' || nd.loki.health === 'crit' || nd.tempo.health === 'crit')
        : nd[k]?.health === 'crit';
      tab.classList.toggle('alert', isCrit);
    }

    // Live alertmanager feed
    const critAlerts = this.sim.alerts.filter((a) => a.level === 'crit' || a.level === 'warn').length;
    this.dom.alertCount.textContent = `${critAlerts} EVENTS`;
    this.dom.alertsList.innerHTML = this.sim.alerts.map((a) => `<li class="${a.level}">[${a.t.toFixed(0)}s] ${this._esc(a.text)}</li>`).join('');

    this._updateInspectorDiag();
    if (this.inspMode === 'config') {
      this.dom.inspConfig.textContent = this.sim.generateConfigSnippet(this.selectedNode);
    } else if (['mimir', 'loki', 'tempo', 'grafana', 'workload'].includes(this.selectedNode)) {
      this._renderInspector();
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
    this.dom.ovDesc.textContent = `Sustained ${res.slo.toFixed(1)}% Grafana SLO under $${res.budget} budget in ${Math.round(res.elapsed)}s! Campaign Score: ${this.campaignScore.toLocaleString()}.`;
    this.dom.statStars.textContent = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    this.dom.statScore.textContent = this.lastRunScore.toLocaleString();
    this.dom.statSlo.textContent = `${res.slo.toFixed(1)}%`;
    this.dom.statCost.textContent = `$${res.cost}`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Replay Incident';
    this.dom.btnNext.classList.toggle('hidden', this.scenarioIdx >= SCENARIOS.length - 3);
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
    this.dom.ovDesc.textContent = `You held the LGTM pipeline alive through Wave ${res.wave} (${Math.round(res.elapsed)}s) for ${res.score.toLocaleString()} pts!`;
    this.dom.statStars.textContent = `W${res.wave}`;
    this.dom.statScore.textContent = this.lastRunScore.toLocaleString();
    this.dom.statSlo.textContent = `${res.slo.toFixed(1)}%`;
    this.dom.statCost.textContent = `$${this.sim.metrics.cost}`;
    this.dom.ovStats.classList.remove('hidden');
    this.dom.scoreForm.classList.remove('hidden');
    this.dom.lbBox.classList.remove('hidden');
    this.dom.btnStart.textContent = 'Start New Shift →';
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
      ? scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('')
      : '<li><span style="color:#94a3b8">No on-call legends ranked yet!</span></li>';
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
      this.dom.lbList.innerHTML = result.scores.slice(0, 6).map((s, i) => `<li><span><span class="rank">#${i + 1}</span>${this._esc(s.name)}${s.verified ? ' ✓' : ''}</span><strong>${Number(s.score).toLocaleString()}</strong></li>`).join('');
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
