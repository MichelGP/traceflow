// Realistic Discrete-Time OpenTelemetry Collector / Grafana Alloy + Proxy + LGTM+P Pipeline Simulator.
// Supports swappable pipeline topologies (5-Tier, 2-Tier OTel Ref, Gateway-Only, Direct Agent),
// 4 OTel signals (Metrics, Logs, Traces, Profiles), combinatorial cardinality math,
// Explicit vs Exponential histograms, OTLP/gRPC HTTP/2 L4 sticky pinning, send_batch_max_size,
// memory_limiter ordering, Head vs Tail sampling, spanmetrics/servicegraph, OTTL PII redaction,
// Grafana Alloy Multi-Signal WAL (Prometheus + Loki + OTLP file_storage), and NGINX X-Scope-OrgID.

import { cloneConfig, cloneWorkload, cloneTopology, DEFAULT_LGTM, LAB_PRESETS, TOPOLOGY_PRESETS } from './scenarios.js';
import { generateConfigSnippet as genCfg, generateWirePayload as genWire } from './configgen.js';
import { parseAndApplyConfig } from './configparser.js';

const HISTORY_LEN = 120; // 120 samples (~60s at 2Hz)

export class AlloyPipelineSim {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.scenario = null;
    this.cfg = cloneConfig();
    this.lgtm = { ...DEFAULT_LGTM };
    this.labWorkload = cloneWorkload();
    this.topology = cloneTopology();
    this.running = false;
    this.paused = false;
    this.time = 0;
    this.simAcc = 0;
    this.histAcc = 0;
    this.completed = false;
    this.failed = false;

    this.manualChaos = {
      spike: 0,
      cardinality: 0,
      brownout: 0,
      debugFlood: 0,
      traceStorm: 0,
    };

    this.endlessWave = 1;
    this.endlessTimer = 0;
    this.endlessChaos = null;
    this.errorBudget = 100;
    this.score = 0;
    this.greenHoldSec = 0;

    this.alerts = [];
    this.packets = [];
    this.sparks = [];
    this.retryArcs = [];
    this.history = {
      ingest: [],
      drops: [],
      series: [],
      walPct: [],
      latency: [],
      slo: [],
    };
    this.nodes = this._makeNodes();
    this.metrics = this._makeEmptyMetrics();
  }

  _makeNodes() {
    return {
      workload:  { id: 'workload',  health: 'ok', load: 0, mem: 0, memMb: 0, memLimitMb: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      collector: { id: 'collector', health: 'ok', load: 0, mem: 0, memMb: 0, memLimitMb: 512, queue: 0, queueCap: 4000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      nginx:     { id: 'nginx',     health: 'ok', load: 0, mem: 0, memMb: 0, memLimitMb: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      gateway:   { id: 'gateway',   health: 'ok', load: 0, mem: 0, memMb: 0, memLimitMb: 1024, queue: 0, queueCap: 4000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, podLoads: [0, 0], pinned: false, spanMetricsBias: false, diag: '' },
      ingester:  { id: 'ingester',  health: 'ok', load: 0, mem: 0, memMb: 0, memLimitMb: 1024, queue: 0, queueCap: 15000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, retryAmp: 1, retryRps: 0, diag: '' },
      mimir:     { id: 'mimir',     health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, activeSeries: 0, brownout: false, diag: '' },
      loki:      { id: 'loki',      health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, activeStreams: 0, brownout: false, diag: '' },
      tempo:     { id: 'tempo',     health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, spansSec: 0, brownout: false, diag: '' },
      pyroscope: { id: 'pyroscope', health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, samplesSec: 0, brownout: false, diag: '' },
      grafana:   { id: 'grafana',   health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, slo: 100, errVis: 100, diag: '' },
    };
  }

  _makeEmptyMetrics() {
    return {
      inMetrics: 0, inLogs: 0, inTraces: 0, inProfiles: 0,
      outMetrics: 0, outLogs: 0, outTraces: 0, outProfiles: 0,
      usefulIn: 0, usefulOut: 0, usefulDropped: 0, permDrops: 0,
      dropPct: 0, slo: 100, errVis: 100, latencyMs: 45,
      activeSeries: 0, baseSeriesCalc: 0, spanMetricsSeries: 0,
      activeStreams: 0, lokiMbSec: 0,
      batchPayloadMb: 0.4, nginxRps: 0, retryRps: 0,
      piiLeaked: false, spanMetricsBias: false, h2Pinned: false,
      cost: 0, budget: 400,
      activeEventLabel: '',
    };
  }

  loadScenario(sc) {
    this.scenario = sc;
    this.cfg = cloneConfig(sc.configOverrides);
    this.lgtm = { ...DEFAULT_LGTM, ...(sc.lgtm || {}) };
    this.labWorkload = cloneWorkload(sc.workload || {});
    this.topology = cloneTopology(sc.topology);
    this.resetDynamic();
  }

  resetDynamic() {
    this.time = 0;
    this.simAcc = 0;
    this.histAcc = 0;
    this.completed = false;
    this.failed = false;
    this.running = true;
    this.paused = false;
    this.endlessWave = 1;
    this.endlessTimer = 0;
    this.endlessChaos = null;
    this.errorBudget = 100;
    this.score = 0;
    this.greenHoldSec = 0;
    this.manualChaos = { spike: 0, cardinality: 0, brownout: 0, debugFlood: 0, traceStorm: 0 };
    this.alerts = [];
    this.packets = [];
    this.sparks = [];
    this.retryArcs = [];
    this.nodes = this._makeNodes();
    this.metrics = this._makeEmptyMetrics();
    this.history = { ingest: [], drops: [], series: [], walPct: [], latency: [], slo: [] };
    for (let i = 0; i < 24; i++) {
      this.history.ingest.push(0);
      this.history.drops.push(0);
      this.history.series.push(0);
      this.history.walPct.push(0);
      this.history.latency.push(40);
      this.history.slo.push(100);
    }
    this._pushAlert('info', `${this.scenario?.code || 'LAB'}: OpenTelemetry 4-signal pipeline live. Inspect tiers, change standards, or import your own config.`);
  }

  getActiveChain() {
    const chain = ['workload'];
    for (const k of ['collector', 'nginx', 'gateway', 'ingester']) {
      if (this.topology[k]) chain.push(k);
    }
    return chain;
  }

  applyTopologyPreset(presetId) {
    if (!this.scenario?.sandbox) return null;
    const p = TOPOLOGY_PRESETS.find((t) => t.id === presetId);
    if (!p) return null;
    this.topology = cloneTopology(p.topology);
    if (p.config) {
      if (p.config.collector) Object.assign(this.cfg.collector, p.config.collector);
      if (p.config.nginx) Object.assign(this.cfg.nginx, p.config.nginx);
      if (p.config.gateway) Object.assign(this.cfg.gateway, p.config.gateway);
      if (p.config.ingester) Object.assign(this.cfg.ingester, p.config.ingester);
    }
    this.packets = [];
    this._pushAlert('info', `Topology switched: ${p.label} - ${p.desc}`);
    return p;
  }

  applyLabPreset(presetId) {
    if (!this.scenario?.sandbox) return null;
    const preset = LAB_PRESETS.find((p) => p.id === presetId);
    if (!preset) return null;
    if (preset.topology) this.topology = cloneTopology(preset.topology);
    Object.assign(this.labWorkload, preset.workload || {});
    if (preset.lgtm) Object.assign(this.lgtm, preset.lgtm);
    if (preset.config) {
      if (preset.config.collector) Object.assign(this.cfg.collector, preset.config.collector);
      if (preset.config.nginx) Object.assign(this.cfg.nginx, preset.config.nginx);
      if (preset.config.gateway) Object.assign(this.cfg.gateway, preset.config.gateway);
      if (preset.config.ingester) Object.assign(this.cfg.ingester, preset.config.ingester);
    }
    for (const k of Object.keys(this.manualChaos)) this.manualChaos[k] = 0;
    this._pushAlert('info', `Lab Preset Loaded: ${preset.label} - ${preset.desc}`);
    return preset;
  }

  importConfigText(rawText) {
    const res = parseAndApplyConfig(rawText, this);
    if (res.ok) {
      this._pushAlert(
        res.warnings.length ? 'warn' : 'ok',
        `Imported ${res.format.toUpperCase()} config (${res.applied.length} settings, ${res.warnings.length} lint warnings).`
      );
    }
    return res;
  }

  computeCost() {
    const c = this.cfg;
    const t = this.topology;
    const colRamDelta = { 512: 0, 1024: 8, 2048: 18, 4096: 35 }[c.collector.memLimitMb] ?? 0;
    const midRamDelta = (mb) => ({ 512: -6, 1024: 0, 2048: 12, 4096: 28 }[mb] ?? 0);
    let cost = 0;
    if (t.collector) {
      cost += c.collector.replicas * (25 + colRamDelta) + (c.collector.walEnabled ? 15 : 0) + (c.collector.queueSize >= 12000 ? 15 : 0) + (c.collector.loadBalanceExporter ? 10 : 0);
    }
    if (t.nginx) {
      cost += c.nginx.workers * 18 + (c.nginx.clientMaxBodyMb >= 16 ? 8 : 0);
    }
    if (t.gateway) {
      cost += c.gateway.replicas * (35 + midRamDelta(c.gateway.memLimitMb)) + (c.gateway.clustering ? 15 : 0) + (c.gateway.tailSampling ? 20 : 0) + (c.gateway.spanMetrics ? 10 : 0) + (c.gateway.serviceGraph ? 8 : 0);
    }
    if (t.ingester) {
      cost += c.ingester.replicas * (35 + midRamDelta(c.ingester.memLimitMb)) + (c.ingester.walBuffer >= 50000 ? 25 : (c.ingester.walBuffer >= 15000 ? 12 : 0)) + (c.ingester.lokiWal ? 5 : 0);
    }
    return cost;
  }

  triggerChaos(kind) {
    if (!this.scenario?.sandbox) return;
    if (kind === 'clear') {
      for (const k of Object.keys(this.manualChaos)) this.manualChaos[k] = 0;
      this.lgtm.mimirBrownout = false;
      this.lgtm.lokiBrownout = false;
      this.lgtm.tempoBrownout = false;
      this.lgtm.pyroscopeBrownout = false;
      this.lgtm.addedLatencyMs = 0;
      this._pushAlert('ok', 'Sandbox chaos & backend brownouts cleared.');
      return;
    }
    this.manualChaos[kind] = 16;
    const labels = {
      spike: 'Injected 3x Traffic Flash Crowd (16s)',
      cardinality: 'Injected user.id / request.uuid Cardinality Bomb (16s)',
      brownout: 'Injected Mimir + Loki HTTP 503 Brownout (16s)',
      debugFlood: 'Injected Production DEBUG Log Flood (16s)',
      traceStorm: 'Injected 35k spans/s Trace Tsunami (16s)',
    };
    this._pushAlert('warn', labels[kind] || `Chaos: ${kind}`);
  }

  _pushAlert(level, text) {
    const last = this.alerts[0];
    if (last && last.text === text && (this.time - last.t) < 4) return;
    this.alerts.unshift({ level, text, t: this.time });
    if (this.alerts.length > 10) this.alerts.pop();
    if (level === 'crit') this.callbacks.onAlert?.('crit');
    else if (level === 'warn') this.callbacks.onAlert?.('warn');
  }

  step(dt) {
    if (!this.running || this.paused) return;
    this._stepVisuals(dt);
    if (this.completed || this.failed) return;

    const FIXED = 1 / 20;
    this.simAcc = Math.min(0.25, this.simAcc + dt);
    while (this.simAcc >= FIXED) {
      this._simTick(FIXED);
      this.simAcc -= FIXED;
    }
  }

  _activeWorkload() {
    const w = this.labWorkload;
    let mult = 1.0;
    let cardMult = w.cardMult || 1.0;
    let logStreamMult = w.logStreamMult || 1.0;
    let traceMult = 1.0;
    let logMult = 1.0;
    let debugRatio = w.debugRatio ?? 0.15;
    let errorTraceRatio = w.errorTraceRatio ?? 0.08;
    let slowTraceRatio = w.slowTraceRatio ?? 0.05;
    let mimirBrownout = !!this.lgtm.mimirBrownout;
    let lokiBrownout = !!this.lgtm.lokiBrownout;
    let tempoBrownout = !!this.lgtm.tempoBrownout;
    let pyroscopeBrownout = !!this.lgtm.pyroscopeBrownout;
    const activeLabels = [];

    for (const ev of (w.events || [])) {
      if (this.time >= ev.at && this.time <= ev.at + ev.dur) {
        if (ev.mult) mult *= ev.mult;
        if (ev.cardMult) cardMult = Math.max(cardMult, ev.cardMult);
        if (ev.logStreamMult) logStreamMult = Math.max(logStreamMult, ev.logStreamMult);
        if (ev.traceMult) traceMult *= ev.traceMult;
        if (ev.logMult) logMult *= ev.logMult;
        if (ev.debugRatio != null) debugRatio = ev.debugRatio;
        if (ev.errorTraceRatio != null) errorTraceRatio = ev.errorTraceRatio;
        if (ev.mimirBrownout) mimirBrownout = true;
        if (ev.lokiBrownout) lokiBrownout = true;
        if (ev.tempoBrownout) tempoBrownout = true;
        if (ev.pyroscopeBrownout) pyroscopeBrownout = true;
        activeLabels.push(ev.label);
      }
    }

    if (this.scenario.endless) {
      const waveScale = 1 + (this.endlessWave - 1) * 0.14;
      mult *= waveScale;
      if (this.endlessChaos && this.endlessChaos.left > 0) {
        const ch = this.endlessChaos;
        if (ch.mult) mult *= ch.mult;
        if (ch.cardMult) cardMult = Math.max(cardMult, ch.cardMult);
        if (ch.logStreamMult) logStreamMult = Math.max(logStreamMult, ch.logStreamMult);
        if (ch.traceMult) traceMult *= ch.traceMult;
        if (ch.logMult) logMult *= ch.logMult;
        if (ch.debugRatio != null) debugRatio = ch.debugRatio;
        if (ch.mimirBrownout) mimirBrownout = true;
        if (ch.lokiBrownout) lokiBrownout = true;
        activeLabels.push(`WAVE ${this.endlessWave}: ${ch.label}`);
      }
    }

    if (this.manualChaos.spike > 0) { mult *= 2.8; activeLabels.push('3x Flash Crowd'); }
    if (this.manualChaos.cardinality > 0) { cardMult = Math.max(cardMult, 7.0); logStreamMult = Math.max(logStreamMult, 5.5); activeLabels.push('Cardinality Bomb x7'); }
    if (this.manualChaos.brownout > 0) { mimirBrownout = true; lokiBrownout = true; activeLabels.push('LGTM 503 Brownout'); }
    if (this.manualChaos.debugFlood > 0) { logMult *= 3.8; debugRatio = 0.82; activeLabels.push('DEBUG Log Flood'); }
    if (this.manualChaos.traceStorm > 0) { traceMult *= 4.6; activeLabels.push('Trace Tsunami'); }
    if (this.lgtm.mimirBrownout) activeLabels.push('Mimir 503');
    if (this.lgtm.lokiBrownout) activeLabels.push('Loki 503');
    if (this.lgtm.tempoBrownout) activeLabels.push('Tempo 503');
    if (this.lgtm.pyroscopeBrownout) activeLabels.push('Pyroscope 503');

    let wave = 1.0;
    let burstPeak = 1.0;
    if (w.pattern === 'sine') {
      wave = 1 + Math.sin(this.time * 0.7) * 0.08;
    } else if (w.pattern === 'burst') {
      const cyc = this.time % 9;
      wave = cyc < 2.2 ? 1.55 : 0.88;
      if (cyc < 2.2) burstPeak = 1.65;
    } else if (w.pattern === 'flash') {
      const cyc = this.time % 14;
      wave = cyc < 4.5 ? 2.1 : 0.92;
      if (cyc < 4.5) burstPeak = 2.0;
    }

    const scrapeMult = this.topology.collector ? (15 / this.cfg.collector.scrapeInterval) : 1.0;
    const histFactor = w.histogramMode === 'explicit_15' ? 4.8 : 1.0;
    const tempFactor = w.temporality === 'delta' ? 0.88 : 1.0;
    const baseSeriesCalc = Math.round(w.services * w.metricsPerSvc * 25 * histFactor * tempFactor);

    return {
      metrics: w.baseMetrics * mult * scrapeMult * wave,
      baseSeries: baseSeriesCalc,
      cardMult,
      logStreamMult,
      structuredMetadata: !!w.structuredMetadata,
      histogramMode: w.histogramMode,
      temporality: w.temporality,
      logs: w.baseLogs * mult * logMult * wave,
      debugRatio,
      avgLogBytes: w.avgLogBytes || 560,
      traces: w.baseTraces * mult * traceMult * wave,
      spansPerTrace: w.spansPerTrace || 12,
      errorTraceRatio,
      slowTraceRatio,
      profiles: (w.baseProfiles || 0) * mult * wave,
      piiEnabled: !!w.piiEnabled,
      burstPeak,
      mimirBrownout,
      lokiBrownout,
      tempoBrownout,
      pyroscopeBrownout,
      activeLabel: activeLabels.join(' · '),
    };
  }

  _simTick(dt) {
    this.time += dt;
    for (const k of Object.keys(this.manualChaos)) {
      if (this.manualChaos[k] > 0) this.manualChaos[k] = Math.max(0, this.manualChaos[k] - dt);
    }

    if (this.scenario.endless) {
      this.endlessTimer += dt;
      if (this.endlessChaos && this.endlessChaos.left > 0) {
        this.endlessChaos.left -= dt;
      } else if (this.endlessTimer >= 12) {
        this.endlessTimer = 0;
        const pool = [
          { label: 'user.id Cardinality Bomb (x6.5)', cardMult: 6.5, logStreamMult: 5.0, left: 15 },
          { label: 'Mimir + Loki 503 Brownout', mimirBrownout: true, lokiBrownout: true, left: 11 },
          { label: 'Flash Crowd Traffic Surge (x2.2)', mult: 2.2, left: 14 },
          { label: 'Healthcheck Trace Tsunami (x3.8)', traceMult: 3.8, left: 15 },
          { label: 'Production DEBUG Log Flood', logMult: 3.4, debugRatio: 0.82, left: 15 },
        ];
        this.endlessChaos = { ...pool[(this.endlessWave - 1) % pool.length] };
        this._pushAlert('warn', `WAVE ${this.endlessWave}: ${this.endlessChaos.label}`);
        this.endlessWave++;
      }
    }

    const w = this._activeWorkload();
    const cfg = this.cfg;
    const topo = this.topology;
    const nd = this.nodes;
    const cost = this.computeCost();
    const overBudget = !this.scenario.sandbox && cost > this.scenario.budget;

    for (const key of Object.keys(nd)) {
      nd[key].errCode = '';
      nd[key].errRate = 0;
      nd[key].diag = '';
    }

    // =========================================================================
    // TIER 0: WORKLOAD PRODUCERS (4 OTel Signals)
    // =========================================================================
    const rawUsefulLogs = w.logs * (1 - w.debugRatio);
    const rawDebugLogs = w.logs * w.debugRatio;
    const rawErrorTraces = w.traces * w.errorTraceRatio;
    const rawSlowTraces = w.traces * Math.min(0.35, w.slowTraceRatio);
    const rawOkTraces = Math.max(0, w.traces - rawErrorTraces - rawSlowTraces);
    const rawProfiles = w.profiles;
    const rawUsefulTotal = w.metrics + rawUsefulLogs + w.traces + rawProfiles;

    nd.workload.load = Math.min(1, (w.metrics + w.logs + w.traces + rawProfiles) / 95000);
    nd.workload.rps = Math.round(w.metrics + w.logs + w.traces + rawProfiles);
    nd.workload.diag = w.activeLabel || `Emitting 4 OTel signals (${w.histogramMode === 'explicit_15' ? 'Explicit 15-bucket' : 'Exponential'} hist, ${w.temporality})`;

    // =========================================================================
    // TIER 1: EDGE COLLECTOR (optional - bypassable in Lab!)
    // =========================================================================
    const col = cfg.collector;
    let colCardMult = w.cardMult;
    let colLogStreamMult = w.logStreamMult;
    let colDroppedUseful = 0;
    let m1 = w.metrics;
    let l1Useful = rawUsefulLogs;
    let l1Debug = rawDebugLogs;
    let t1Err = rawErrorTraces;
    let t1Slow = rawSlowTraces;
    let t1Ok = rawOkTraces;
    let p1 = rawProfiles;

    if (!topo.collector) {
      nd.collector.load = 0;
      nd.collector.mem = 0;
      nd.collector.memMb = 0;
      nd.collector.memLimitMb = col.memLimitMb || 512;
      nd.collector.queue = 0;
      nd.collector.diag = 'Edge Collector BYPASSED - workloads emit directly downstream.';
    } else {
      if (nd.collector.oomTimer > 0) nd.collector.oomTimer = Math.max(0, nd.collector.oomTimer - dt);

      colCardMult = col.dropHighCard ? 1.0 : w.cardMult;
      colLogStreamMult = col.dropHighCard ? 1.0 : w.logStreamMult;
      const colDebugLogs = col.dropDebugLogs ? rawDebugLogs * 0.03 : rawDebugLogs;
      const colMetrics = w.metrics * (col.dropHighCard ? 0.92 : 1.0);
      const colLogs = rawUsefulLogs + colDebugLogs;

      const headFrac = col.headSamplePct / 100;
      const colErrTraces = rawErrorTraces * headFrac;
      const colSlowTraces = rawSlowTraces * headFrac;
      const colOkTraces = rawOkTraces * headFrac;
      const colHeadDroppedErr = (rawErrorTraces + rawSlowTraces) * (1 - headFrac);
      const colProfiles = col.profilesEnabled ? rawProfiles : 0;
      const colInTotal = colMetrics + colLogs + colErrTraces + colSlowTraces + colOkTraces + colProfiles;

      const compCpuPenalty = col.compression === 'gzip' ? 1.12 : (col.compression === 'zstd' ? 1.08 : (col.compression === 'snappy' ? 1.04 : 1.0));
      const procOverhead = (col.k8sAttributes ? 1.04 : 1.0) * (col.redactPii ? 1.05 : 1.0);
      const colCapItems = col.replicas * 28000 / (compCpuPenalty * procOverhead);
      nd.collector.queueCap = col.walEnabled ? col.queueSize * 12 : col.queueSize * 2;

      // Real-world per-pod MiB demand vs configured pod limit_mib (default 512 MiB).
      // Misordered memory_limiter (placed AFTER batch) lets burst RAM overshoot!
      const colLimitMb = Math.max(256, col.memLimitMb || 512);
      const misorderBurst = (col.memoryLimiter && !col.memLimiterFirst) ? 0.28 : 0;
      const colCardMem = Math.max(0, (colCardMult - 1) * 0.14) / Math.max(1, col.replicas * 0.5);
      const colQueueMem = col.walEnabled ? (nd.collector.queue / nd.collector.queueCap) * 0.25 : (nd.collector.queue / nd.collector.queueCap) * 0.75;
      const colDemandMb = ((colInTotal / Math.max(1, colCapItems)) * 0.66 + colCardMem + colQueueMem + misorderBurst) * 512;
      const colTargetMem = Math.min(1.45, colDemandMb / colLimitMb);
      nd.collector.mem += (colTargetMem - nd.collector.mem) * Math.min(1, dt * 4);
      nd.collector.memLimitMb = colLimitMb;
      nd.collector.memMb = Math.round(nd.collector.mem * colLimitMb);
      nd.collector.load = Math.min(1.3, colInTotal / Math.max(1, colCapItems));

      colDroppedUseful = colHeadDroppedErr;
      let colOutTotal = 0;

      if (nd.collector.oomTimer > 0) {
        nd.collector.errCode = 'OOMKILL';
        nd.collector.diag = `Collector OOMKilled (${nd.collector.memMb}/${colLimitMb} MiB/pod)! Enable memory_limiter (1st proc), raise Pod RAM, scale replicas, or scrub cardinality.`;
        colDroppedUseful = colMetrics + rawUsefulLogs + rawErrorTraces + rawSlowTraces + rawOkTraces + colProfiles;
        nd.collector.errRate = colDroppedUseful;
      } else if ((!col.memoryLimiter || !col.memLimiterFirst) && nd.collector.mem > 1.06) {
        nd.collector.oomTimer = 4.2;
        nd.collector.queue = 0;
        nd.collector.errCode = 'OOMKILL';
        this._pushAlert('crit', !col.memoryLimiter
          ? `otel-collector OOMKilled (${nd.collector.memMb}/${colLimitMb} MiB) without memory_limiter!`
          : `otel-collector OOMKilled (${nd.collector.memMb}/${colLimitMb} MiB) - memory_limiter misordered after batch!`);
        this._spawnDropSparks('collector', 14);
        colDroppedUseful = colMetrics + rawUsefulLogs + rawErrorTraces + rawSlowTraces + rawOkTraces + colProfiles;
        nd.collector.errRate = colDroppedUseful;
      } else {
        const maxFlush = colCapItems * (col.memoryLimiter && nd.collector.mem > 0.9 ? 0.85 : 1.08);
        const demand = colInTotal * dt + nd.collector.queue;
        const sendNow = Math.min(demand, maxFlush * dt);
        let remain = demand - sendNow;
        if (remain > nd.collector.queueCap) {
          const overflow = (remain - nd.collector.queueCap) / dt;
          remain = nd.collector.queueCap;
          const usefulFrac = (colMetrics + rawUsefulLogs + colErrTraces + colSlowTraces + colOkTraces + colProfiles) / Math.max(1, colInTotal);
          colDroppedUseful += overflow * usefulFrac;
          nd.collector.errCode = col.memoryLimiter ? 'MEM_LIM' : 'Q_FULL';
          nd.collector.errRate += overflow;
          nd.collector.diag = col.memoryLimiter
            ? `memory_limiter refusing overflow (${nd.collector.memMb}/${colLimitMb} MiB/pod) - raise Pod RAM, scale Collectors, enable WAL, or filter noise.`
            : `Collector sending_queue full (${nd.collector.memMb}/${colLimitMb} MiB/pod) - increase queue/WAL or scale replicas.`;
        }
        nd.collector.queue = remain;
        colOutTotal = sendNow / dt;
      }

      if (col.memoryLimiter && !col.memLimiterFirst && !nd.collector.errCode) {
        nd.collector.errCode = 'MEM_ORD';
        nd.collector.diag = 'memory_limiter is misordered AFTER batch! Move memory_limiter FIRST in service.pipelines.processors.';
      } else if (col.headSamplePct < 100 && !nd.collector.diag) {
        nd.collector.diag = `Head Sampling (${col.headSamplePct}%) drops ${100 - col.headSamplePct}% of ERROR traces at edge! Use 100% + Gateway Tail Sampling.`;
      }

      const colOutScale = colOutTotal / Math.max(1, colInTotal);
      m1 = colMetrics * colOutScale;
      l1Useful = rawUsefulLogs * colOutScale;
      l1Debug = colDebugLogs * colOutScale;
      t1Err = colErrTraces * colOutScale;
      t1Slow = colSlowTraces * colOutScale;
      t1Ok = colOkTraces * colOutScale;
      p1 = colProfiles * colOutScale;
    }

    // =========================================================================
    // TIER 2: NGINX PROXY / LB (optional - bypassable in Lab!)
    // =========================================================================
    const ngx = cfg.nginx;
    const isGrpc = col.protocol === 'otlp_grpc';
    const totalToNginx = m1 + l1Useful + l1Debug + t1Err + t1Slow + t1Ok + p1;
    const cardByteMult = 1 + (colCardMult - 1) * 0.22;
    const rawBytesPerItem = (
      m1 * 280 * cardByteMult +
      (l1Useful + l1Debug) * w.avgLogBytes +
      (t1Err + t1Slow + t1Ok) * 680 +
      p1 * 480
    ) / Math.max(1, totalToNginx);
    const compRatio = topo.collector
      ? (col.compression === 'zstd' ? 0.24 : (col.compression === 'gzip' ? 0.36 : (col.compression === 'snappy' ? 0.52 : 1.0)))
      : 1.0;

    const rawBatchItems = topo.collector
      ? Math.max(40, Math.min(col.batchSize * (col.batchMaxSize === 0 ? Math.max(1.25, w.burstPeak) : 1.0), (totalToNginx / Math.max(1, col.replicas)) * (col.batchTimeoutMs / 1000) * 1.45))
      : Math.max(40, Math.min(2048, totalToNginx * 0.08));
    const effBatchItems = (topo.collector && col.batchMaxSize > 0) ? Math.min(rawBatchItems, col.batchMaxSize) : rawBatchItems;
    const batchPayloadMb = (effBatchItems * rawBytesPerItem * compRatio) / (1024 * 1024);
    const incomingRps = totalToNginx / Math.max(1, effBatchItems);
    const mbSecToNginx = (totalToNginx * rawBytesPerItem * compRatio) / (1024 * 1024);

    let ngxPassFrac = 1.0;
    let permDrops = 0;
    let ngxDroppedUseful = 0;
    let h2Pinned = false;

    if (!topo.nginx) {
      nd.nginx.load = 0;
      nd.nginx.rps = 0;
      nd.nginx.mbSec = 0;
      nd.nginx.diag = 'Proxy tier BYPASSED - Collectors connect directly to Gateway/Backends.';
      // Even without NGINX, gRPC without loadbalancing exporter & clustering can still pin if using single K8s ClusterIP!
      h2Pinned = isGrpc && topo.gateway && cfg.gateway.replicas > 1 && !(topo.collector && col.loadBalanceExporter) && !cfg.gateway.clustering;
    } else {
      nd.nginx.rps = Math.round(incomingRps);
      nd.nginx.mbSec = mbSecToNginx;
      const keepaliveMult = isGrpc ? 1.15 : (ngx.keepalive ? 1.0 : 0.38);
      const ngxCapRps = ngx.workers * 240 * keepaliveMult;
      const ngxCapMbSec = ngx.workers * 44;
      nd.nginx.load = Math.min(1.4, Math.max(incomingRps / Math.max(1, ngxCapRps), mbSecToNginx / Math.max(1, ngxCapMbSec)));

      const ngxErrors = [];
      const activeBodyLimitMb = isGrpc ? ngx.grpcMaxRecvMb : ngx.clientMaxBodyMb;
      if (batchPayloadMb > activeBodyLimitMb && totalToNginx > 100) {
        const overFrac = Math.min(0.92, 0.45 + (batchPayloadMb - activeBodyLimitMb) / Math.max(0.5, activeBodyLimitMb) * 0.45);
        ngxPassFrac *= (1 - overFrac);
        permDrops += totalToNginx * overFrac;
        if (isGrpc) {
          ngxErrors.push('gRPC 8');
          nd.nginx.diag = `gRPC RESOURCE_EXHAUSTED (permanent drop): Batch ${batchPayloadMb.toFixed(2)} MiB > max_recv_msg_size_mib (${activeBodyLimitMb} MiB)! Enable zstd, cap send_batch_max_size, or raise limit.`;
          this._pushAlert('crit', `gRPC RESOURCE_EXHAUSTED (${batchPayloadMb.toFixed(1)}MiB > ${activeBodyLimitMb}MiB) - non-retryable!`);
        } else {
          ngxErrors.push('413');
          nd.nginx.diag = `HTTP 413 (permanent drop): Batch ${batchPayloadMb.toFixed(2)} MB > client_max_body_size ${activeBodyLimitMb} MB! Raise body limit, enable zstd, or cap send_batch_max_size.`;
          this._pushAlert('crit', `NGINX 413 Payload Too Large (${batchPayloadMb.toFixed(1)}MB > ${activeBodyLimitMb}MB) - non-retryable!`);
        }
      }

      if (ngx.proxyMode === 'l7' && ngx.rateLimitRps > 0 && incomingRps > (ngx.rateLimitRps + ngx.burst * 0.25)) {
        const cap = ngx.rateLimitRps + ngx.burst * 0.25;
        ngxPassFrac *= Math.max(0.15, cap / incomingRps);
        ngxErrors.push('429');
        if (!nd.nginx.diag) nd.nginx.diag = `HTTP 429: Incoming ${Math.round(incomingRps)} RPS exceeds limit_req (${ngx.rateLimitRps} r/s)!`;
      }

      if (incomingRps > ngxCapRps || mbSecToNginx > ngxCapMbSec) {
        const keep = Math.min(ngxCapRps / Math.max(1, incomingRps), ngxCapMbSec / Math.max(1, mbSecToNginx));
        ngxPassFrac *= Math.max(0.2, keep);
        ngxErrors.push('502');
        if (!nd.nginx.diag) {
          nd.nginx.diag = (!ngx.keepalive && !isGrpc)
            ? `HTTP 502: Upstream keepalive OFF! Port exhaustion at ${Math.round(incomingRps)} RPS - enable keepalive or scale workers.`
            : `HTTP 502: Proxy worker saturation (${Math.round(incomingRps)} RPS) - add workers or increase batch_size.`;
        }
      }

      const downstreamSlowSec = (topo.gateway ? (nd.gateway.queue / Math.max(1, nd.gateway.queueCap)) * 8 : 0) +
        (topo.ingester ? (nd.ingester.queue / Math.max(1, nd.ingester.queueCap)) * 12 : 0) +
        (topo.ingester && nd.ingester.retryAmp > 1.3 ? (nd.ingester.retryAmp - 1) * 5.5 : 0) +
        (this.lgtm.addedLatencyMs / 1000);
      if (downstreamSlowSec > ngx.proxyReadTimeoutS * 0.85 && totalToNginx > 100) {
        const timeoutDrop = Math.min(0.65, (downstreamSlowSec - ngx.proxyReadTimeoutS * 0.85) / 10);
        ngxPassFrac *= (1 - timeoutDrop);
        ngxErrors.push('504');
        if (!nd.nginx.diag) nd.nginx.diag = `HTTP 504: Downstream latency (${downstreamSlowSec.toFixed(1)}s) hit proxy_read_timeout (${ngx.proxyReadTimeoutS}s)!`;
      }

      h2Pinned = isGrpc && ngx.proxyMode === 'l4_tcp' && !(topo.collector && col.loadBalanceExporter) && topo.gateway && cfg.gateway.replicas > 1;
      if (ngx.tenantHostHeader && ngx.proxyMode === 'l4_tcp' && !ngxErrors.length) {
        ngxErrors.push('L4_ORG');
        nd.nginx.diag = 'X-Scope-OrgID from $host requires L7 HTTP/gRPC proxy mode (L4 TCP cannot inspect Host headers).';
      } else if (h2Pinned && !nd.nginx.diag) {
        nd.nginx.diag = 'L4 TCP proxy is pinning HTTP/2 OTLP/gRPC streams to Gateway Pod 0! Switch to L7 gRPC or enable Collector loadbalancing exporter.';
      }

      ngxDroppedUseful = (m1 + l1Useful + t1Err + t1Slow + t1Ok + p1) * (1 - ngxPassFrac);
      if (ngxErrors.length) {
        nd.nginx.errCode = ngxErrors[0];
        nd.nginx.errRate = totalToNginx * (1 - ngxPassFrac);
        if (Math.random() < 0.35) this._spawnDropSparks('nginx', 4);
      }
    }

    const m2 = m1 * ngxPassFrac;
    const l2Useful = l1Useful * ngxPassFrac;
    const l2Debug = l1Debug * ngxPassFrac;
    const t2Err = t1Err * ngxPassFrac;
    const t2Slow = t1Slow * ngxPassFrac;
    const t2Ok = t1Ok * ngxPassFrac;
    const p2 = p1 * ngxPassFrac;

    // =========================================================================
    // TIER 3: GATEWAY COLLECTOR POOL (optional - bypassable in Lab!)
    // =========================================================================
    const gw = cfg.gateway;
    let gwCardMult = colCardMult;
    let gwLogStreamMult = colLogStreamMult;
    let spanMetricsBias = false;
    let gwDroppedUseful = 0;
    let m3 = m2;
    let l3Useful = l2Useful;
    let l3Debug = l2Debug;
    let t3Err = t2Err;
    let t3Slow = t2Slow;
    let t3Ok = t2Ok;
    let p3 = p2;

    if (!topo.gateway) {
      nd.gateway.load = 0;
      nd.gateway.mem = 0;
      nd.gateway.queue = 0;
      nd.gateway.podLoads = [];
      nd.gateway.pinned = false;
      nd.gateway.spanMetricsBias = false;
      nd.gateway.diag = 'Gateway Pool BYPASSED - no centralized Tail Sampling or spanmetrics.';
    } else {
      if (nd.gateway.oomTimer > 0) nd.gateway.oomTimer = Math.max(0, nd.gateway.oomTimer - dt);

      const imbalanceMult = h2Pinned
        ? Math.min(gw.replicas * 0.82, 3.1)
        : ((topo.nginx && ngx.lbAlgo === 'round_robin' && !gw.clustering && !(topo.collector && col.loadBalanceExporter) && gw.replicas > 1) ? 1.32 : 1.0);

      gwCardMult = ((topo.collector && col.dropHighCard) || gw.dropHighCard) ? 1.0 : w.cardMult;
      gwLogStreamMult = ((topo.collector && col.dropHighCard) || gw.dropHighCard) ? 1.0 : w.logStreamMult;
      const gwDebugLogs = gw.dropDebugLogs ? l2Debug * 0.03 : l2Debug;
      const gwLogs = l2Useful + gwDebugLogs;

      spanMetricsBias = gw.spanMetrics && gw.tailSampling && gw.samplePct < 100 && gw.spanMetricsOrder === 'after_tail';
      const derivedRedRate = gw.spanMetrics ? (t2Err + t2Slow + t2Ok) * 0.08 : 0;
      const gwMetrics = m2 * (gw.dropHighCard && !(topo.collector && col.dropHighCard) ? 0.92 : 1.0) + derivedRedRate;

      let gwErrTraces = t2Err;
      let gwSlowTraces = t2Slow;
      let gwOkTraces = t2Ok;
      let splitTracePenalty = 0;
      if (gw.tailSampling) {
        const hasAffinity = gw.clustering || (topo.collector && col.loadBalanceExporter) || (topo.nginx && ngx.proxyMode === 'l7' && ngx.lbAlgo === 'consistent_hash');
        if (!hasAffinity && gw.replicas > 1) {
          splitTracePenalty = Math.min(0.45, 0.18 + (w.spansPerTrace / 40) * 0.22);
          gwErrTraces = t2Err * (1 - splitTracePenalty);
          gwSlowTraces = t2Slow * (1 - splitTracePenalty);
          nd.gateway.diag = `Tail Sampling split across pods (${Math.round(splitTracePenalty * 100)}% error loss on ${w.spansPerTrace}-span traces)! Enable Clustering, loadbalancing exporter, or TRACE_HASH.`;
        }
        gwOkTraces = t2Ok * (gw.samplePct / 100);
      }
      const gwProfiles = p2;

      const gwInTotal = m2 + l2Useful + l2Debug + t2Err + t2Slow + t2Ok + p2;
      const gwPostFilterTotal = gwMetrics + gwLogs + gwErrTraces + gwSlowTraces + gwOkTraces + gwProfiles;

      const tailCpuCost = (gw.tailSampling ? 1.18 : 1.0) * (gw.spanMetrics ? 1.06 : 1.0) * (gw.serviceGraph ? 1.04 : 1.0) * (gw.redactPii ? 1.04 : 1.0);
      const gwCapItems = (gw.replicas * 27000) / (imbalanceMult * tailCpuCost);
      nd.gateway.queueCap = gw.replicas * 3000;

      const gwLimitMb = Math.max(256, gw.memLimitMb || 1024);
      const gwCardMem = Math.max(0, (gwCardMult - 1) * 0.16) / Math.max(1, gw.replicas * 0.6);
      const tailBufferMem = gw.tailSampling
        ? Math.min(0.48, ((t2Err + t2Slow + t2Ok) * gw.decisionWaitS) / Math.max(1, gw.replicas * 260000))
        : 0;
      const gwDemandMb = ((gwInTotal / Math.max(1, gwCapItems)) * 0.70 + gwCardMem + tailBufferMem + (nd.gateway.queue / nd.gateway.queueCap) * 0.42) * 1024;
      const gwTargetMem = Math.min(1.5, gwDemandMb / gwLimitMb);
      nd.gateway.mem += (gwTargetMem - nd.gateway.mem) * Math.min(1, dt * 4);
      nd.gateway.memLimitMb = gwLimitMb;
      nd.gateway.memMb = Math.round(nd.gateway.mem * gwLimitMb);
      nd.gateway.load = Math.min(1.4, gwInTotal / Math.max(1, gwCapItems));

      const podLoads = [];
      const avgPodLoad = gwInTotal / Math.max(1, gw.replicas * 27000 / tailCpuCost);
      for (let i = 0; i < Math.min(6, gw.replicas); i++) {
        if (h2Pinned) {
          const share = i === 0 ? 0.78 : (0.22 / Math.max(1, gw.replicas - 1));
          podLoads.push(Math.min(1.3, avgPodLoad * gw.replicas * share));
        } else {
          const jitter = 1 + ((i % 2 === 0 ? 0.05 : -0.05) * (imbalanceMult > 1.1 ? 2.5 : 0.4));
          podLoads.push(Math.min(1.3, avgPodLoad * jitter));
        }
      }
      nd.gateway.podLoads = podLoads;
      nd.gateway.pinned = h2Pinned;
      nd.gateway.spanMetricsBias = spanMetricsBias;

      gwDroppedUseful = (t2Err + t2Slow) * splitTracePenalty;
      let gwOutScale = 1.0;

      if (nd.gateway.oomTimer > 0) {
        nd.gateway.errCode = 'OOMKILL';
        nd.gateway.diag = `Gateway OOMKilled (${nd.gateway.memMb}/${gwLimitMb} MiB/pod)! Enable memory_limiter, raise Pod RAM, fix HTTP/2 pinning, or lower decision_wait.`;
        gwDroppedUseful += gwMetrics + l2Useful + gwErrTraces + gwSlowTraces + gwOkTraces + gwProfiles;
        nd.gateway.errRate = gwInTotal;
        gwOutScale = 0;
      } else if (!gw.memoryLimiter && nd.gateway.mem > 1.04) {
        nd.gateway.oomTimer = 4.5;
        nd.gateway.queue = 0;
        nd.gateway.errCode = 'OOMKILL';
        this._pushAlert('crit', `otel-gateway OOMKilled (${nd.gateway.memMb}/${gwLimitMb} MiB)! Enable memory_limiter or raise Pod RAM.`);
        this._spawnDropSparks('gateway', 16);
        gwDroppedUseful += gwMetrics + l2Useful + gwErrTraces + gwSlowTraces + gwOkTraces + gwProfiles;
        nd.gateway.errRate = gwInTotal;
        gwOutScale = 0;
      } else {
        const demand = gwPostFilterTotal * dt + nd.gateway.queue;
        const flush = Math.min(demand, gwCapItems * 1.08 * dt);
        let rem = demand - flush;
        if (rem > nd.gateway.queueCap) {
          const ovf = (rem - nd.gateway.queueCap) / dt;
          rem = nd.gateway.queueCap;
          const uFrac = (gwMetrics + l2Useful + gwErrTraces + gwSlowTraces + gwOkTraces + gwProfiles) / Math.max(1, gwPostFilterTotal);
          gwDroppedUseful += ovf * uFrac;
          nd.gateway.errCode = h2Pinned ? 'H2_PIN' : (gw.memoryLimiter ? 'MEM_LIM' : 'Q_FULL');
          nd.gateway.errRate += ovf;
          if (!nd.gateway.diag) {
            nd.gateway.diag = h2Pinned
              ? 'HTTP/2 gRPC pinned onto Pod 0! Switch Proxy to L7 gRPC or enable Collector loadbalancing exporter.'
              : 'Gateway saturated - scale Gateway replicas, enable clustering, or filter noise earlier.';
          }
          if (Math.random() < 0.35) this._spawnDropSparks('gateway', 4);
        }
        nd.gateway.queue = rem;
        gwOutScale = (flush / dt) / Math.max(1, gwPostFilterTotal);
      }

      if (spanMetricsBias && !nd.gateway.errCode) {
        nd.gateway.errCode = 'BIAS!';
        nd.gateway.diag = `spanmetrics is wired AFTER tail_sampling (${gw.samplePct}% 2xx) - RED metrics are distorted! Move spanmetrics BEFORE tail_sampling.`;
      } else if (h2Pinned && !nd.gateway.errCode) {
        nd.gateway.errCode = 'H2_PIN';
        if (!nd.gateway.diag) nd.gateway.diag = 'HTTP/2 sticky pinning: Pod 0 carries ~78% load while sibling pods sit idle.';
      }

      m3 = gwMetrics * gwOutScale;
      l3Useful = l2Useful * gwOutScale;
      l3Debug = gwDebugLogs * gwOutScale;
      t3Err = gwErrTraces * gwOutScale;
      t3Slow = gwSlowTraces * gwOutScale;
      t3Ok = gwOkTraces * gwOutScale;
      p3 = gwProfiles * gwOutScale;
    }

    // =========================================================================
    // TIER 4: INGESTER / MULTI-SIGNAL WAL & LGTM+P BACKENDS
    // =========================================================================
    const ing = cfg.ingester;
    const ingInTotal = m3 + l3Useful + l3Debug + t3Err + t3Slow + t3Ok + p3;

    // Multi-tenant isolation from NGINX $host -> X-Scope-OrgID increases effective per-tenant headroom!
    const multiTenantBoost = (topo.nginx && ngx.tenantHostHeader && ngx.proxyMode === 'l7') ? 1.25 : 1.0;
    const effMimirMaxSeries = Math.round(this.lgtm.mimirMaxSeries * multiTenantBoost);
    const effLokiMaxStreams = Math.round(this.lgtm.lokiMaxStreams * multiTenantBoost);

    const spanMetricsSeries = (topo.gateway && gw.spanMetrics)
      ? Math.round(this.labWorkload.services * 160 * (gwCardMult > 1 ? gwCardMult * 1.6 : 1.0))
      : 0;
    const serviceGraphSeries = (topo.gateway && gw.serviceGraph) ? Math.round(this.labWorkload.services * 30) : 0;
    const tempConversionFactor = (topo.ingester && w.temporality === 'cumulative' && ing.temporality === 'delta') ? 0.90 : 1.0;
    const activeSeries = Math.round((w.baseSeries * gwCardMult * tempConversionFactor + spanMetricsSeries + serviceGraphSeries) * (m3 > 50 ? 1 : 0.25));
    const effectiveStreamMult = w.structuredMetadata ? (1 + (gwLogStreamMult - 1) * 0.22) : gwLogStreamMult;
    const activeStreams = Math.round(2400 * effectiveStreamMult * ((l3Useful + l3Debug) > 20 ? 1 : 0.2));

    nd.mimir.activeSeries = activeSeries;
    nd.mimir.brownout = w.mimirBrownout;
    nd.loki.activeStreams = activeStreams;
    nd.loki.brownout = w.lokiBrownout;
    nd.tempo.brownout = w.tempoBrownout;
    nd.pyroscope.brownout = w.pyroscopeBrownout;

    const mimirCapNow = w.mimirBrownout ? 0 : this.lgtm.mimirMaxRate * (activeSeries > effMimirMaxSeries ? Math.max(0.18, effMimirMaxSeries / activeSeries) : 1.0);
    const activeExpComp = topo.gateway ? gw.compression : (topo.collector ? col.compression : 'none');
    const logBytesPerItem = w.avgLogBytes * (activeExpComp === 'zstd' ? 0.45 : (activeExpComp === 'gzip' ? 0.6 : 1.0));
    const lokiCapItemsNow = w.lokiBrownout ? 0 : ((this.lgtm.lokiMaxMbSec * 1024 * 1024) / Math.max(120, logBytesPerItem)) * (activeStreams > effLokiMaxStreams ? Math.max(0.22, effLokiMaxStreams / activeStreams) : 1.0);
    const tempoCapNow = w.tempoBrownout ? 0 : this.lgtm.tempoMaxSpans;
    const pyroCapNow = w.pyroscopeBrownout ? 0 : this.lgtm.pyroscopeMaxSamples;

    let ingDroppedUseful = 0;
    let outM = 0;
    let outLUseful = 0;
    let outLDebug = 0;
    let outTErr = 0;
    let outTSlow = 0;
    let outTOk = 0;
    let outP = 0;
    let lokiMbSec = 0;

    if (!topo.ingester) {
      // Bypassed Ingester: upstream exports directly into LGTM+P (no dedicated Ingester WAL!)
      nd.ingester.load = 0;
      nd.ingester.mem = 0;
      nd.ingester.queue = 0;
      nd.ingester.retryAmp = 1;
      nd.ingester.retryRps = 0;
      nd.ingester.diag = 'Ingester / WAL tier BYPASSED - exporting directly into LGTM+P (brownouts drop unless Collector WAL handles backpressure).';

      outM = Math.min(m3, mimirCapNow);
      const tryL = l3Useful + l3Debug;
      const outL = Math.min(tryL, lokiCapItemsNow);
      const lFrac = outL / Math.max(1, tryL);
      outLUseful = l3Useful * lFrac;
      outLDebug = l3Debug * lFrac;
      const tryT = t3Err + t3Slow + t3Ok;
      const outT = Math.min(tryT, tempoCapNow);
      const tFrac = outT / Math.max(1, tryT);
      outTErr = t3Err * tFrac;
      outTSlow = t3Slow * tFrac;
      outTOk = t3Ok * tFrac;
      outP = Math.min(p3, pyroCapNow);
      ingDroppedUseful = Math.max(0, (m3 - outM) + (l3Useful - outLUseful) + ((t3Err + t3Slow + t3Ok) - outT) + (p3 - outP));
      lokiMbSec = (tryL * logBytesPerItem) / (1024 * 1024);

      this._updateBackendDiagnostics(nd, w, {
        tryM: m3, outM, mimirCapNow, activeSeries, effMimirMaxSeries,
        tryLTotal: tryL, outL, lokiCapItemsNow, lokiMbSec, activeStreams, effLokiMaxStreams,
        tryTTotal: tryT, outT, tempoCapNow,
        tryP: p3, outP, pyroCapNow,
      });
    } else {
      if (nd.ingester.oomTimer > 0) nd.ingester.oomTimer = Math.max(0, nd.ingester.oomTimer - dt);

      nd.ingester.queueCap = ing.walBuffer * 7.5 * Math.max(1, ing.replicas * 0.65);
      const shardEff = Math.min(1.4, 0.45 + Math.log2(ing.maxShards) * 0.19);
      const ingCapItems = ing.replicas * 28000 * shardEff;

      const backendTrouble = w.mimirBrownout || w.lokiBrownout || w.tempoBrownout || w.pyroscopeBrownout ||
        activeSeries > effMimirMaxSeries || activeStreams > effLokiMaxStreams;

      let targetRetryAmp = 1.0;
      if (ing.retryEnabled && (nd.ingester.queue > nd.ingester.queueCap * 0.12 || backendTrouble)) {
        targetRetryAmp = ing.retryBackoff === 'aggressive'
          ? (ing.retryJitter ? 2.15 : 3.2)
          : (ing.retryJitter ? 1.08 : 1.38);
      }
      nd.ingester.retryAmp += (targetRetryAmp - nd.ingester.retryAmp) * Math.min(1, dt * 2.5);
      nd.ingester.retryRps = Math.max(0, Math.round((nd.ingester.retryAmp - 1) * (ingInTotal / 200)));

      if (nd.ingester.retryAmp > 1.75) {
        nd.ingester.errCode = 'R_STORM';
        nd.ingester.diag = `RETRY STORM (x${nd.ingester.retryAmp.toFixed(1)} load)! Switch to Exponential Backoff + Jitter & larger WAL buffer.`;
        this._pushAlert('crit', `Retry Storm amplifying Ingester traffic x${nd.ingester.retryAmp.toFixed(1)}!`);
        if (Math.random() < 0.45) this._spawnRetryArc();
      } else if (nd.ingester.retryAmp > 1.12 && Math.random() < 0.18) {
        this._spawnRetryArc();
      }

      const ingLimitMb = Math.max(256, ing.memLimitMb || 1024);
      const ingWorkLoad = (ingInTotal * nd.ingester.retryAmp) / Math.max(1, ingCapItems);
      const ingDemandMb = (ingWorkLoad * 0.65 + (nd.ingester.queue / Math.max(1, nd.ingester.queueCap)) * (ing.otlpFileWal ? 0.22 : 0.55) + (gwCardMult > 2 ? 0.15 : 0)) * 1024;
      const ingTargetMem = Math.min(1.5, ingDemandMb / ingLimitMb);
      nd.ingester.mem += (ingTargetMem - nd.ingester.mem) * Math.min(1, dt * 3.5);
      nd.ingester.memLimitMb = ingLimitMb;
      nd.ingester.memMb = Math.round(nd.ingester.mem * ingLimitMb);
      nd.ingester.load = Math.min(1.4, ingWorkLoad);

      if (nd.ingester.oomTimer > 0) {
        nd.ingester.errCode = 'OOMKILL';
        nd.ingester.diag = `Ingester OOMKilled (${nd.ingester.memMb}/${ingLimitMb} MiB/pod)! Enable memory_limiter, raise Pod RAM, fix retry storms, or enable disk WAL.`;
        ingDroppedUseful = m3 + l3Useful + t3Err + t3Slow + t3Ok + p3;
        nd.ingester.errRate = ingInTotal;
      } else if (!ing.memoryLimiter && nd.ingester.mem > 1.05) {
        nd.ingester.oomTimer = 4.5;
        // Disk WAL preserves queued data across restarts; RAM-only queue loses it!
        nd.ingester.queue *= ing.otlpFileWal ? 0.72 : 0.15;
        nd.ingester.errCode = 'OOMKILL';
        this._pushAlert('crit', `Ingester OOMKilled (${nd.ingester.memMb}/${ingLimitMb} MiB) under load/retry pressure!`);
        this._spawnDropSparks('ingester', 16);
        ingDroppedUseful = m3 + l3Useful + t3Err + t3Slow + t3Ok + p3;
        nd.ingester.errRate = ingInTotal;
      } else {
        const walDrainCap = Math.max(0, ingCapItems / Math.max(1, nd.ingester.retryAmp * 0.85));
        const availableTotal = ingInTotal + Math.min(nd.ingester.queue / dt, walDrainCap * 0.75);
        const scaleFromPool = availableTotal / Math.max(1, ingInTotal);

        const tryM = m3 * scaleFromPool;
        const tryLTotal = (l3Useful + l3Debug) * scaleFromPool;
        const tryTTotal = (t3Err + t3Slow + t3Ok) * scaleFromPool;
        const tryP = p3 * scaleFromPool;

        const stormPenalty = nd.ingester.retryAmp > 1.6 ? (1 / Math.sqrt(nd.ingester.retryAmp)) : 1.0;
        outM = Math.min(tryM, mimirCapNow * stormPenalty);
        const outL = Math.min(tryLTotal, lokiCapItemsNow * stormPenalty);
        const outT = Math.min(tryTTotal, tempoCapNow * stormPenalty);
        outP = Math.min(tryP, pyroCapNow * stormPenalty);

        const lFrac = outL / Math.max(1, tryLTotal);
        outLUseful = l3Useful * scaleFromPool * lFrac;
        outLDebug = l3Debug * scaleFromPool * lFrac;

        const tFrac = outT / Math.max(1, tryTTotal);
        outTErr = t3Err * scaleFromPool * tFrac;
        outTSlow = t3Slow * scaleFromPool * tFrac;
        outTOk = t3Ok * scaleFromPool * tFrac;

        // Alloy v1.8+/1.9+ Loki Disk WAL physics: if Loki is in 503/429 and lokiWal is OFF,
        // rejected logs cannot persist to disk WAL and drop directly!
        let lokiNoWalDrop = 0;
        if (!ing.lokiWal && (tryLTotal - outL) > 100) {
          lokiNoWalDrop = Math.max(0, (l3Useful - outLUseful));
          ingDroppedUseful += lokiNoWalDrop;
          if (!nd.ingester.errCode) {
            nd.ingester.errCode = 'NO_LWAL';
            nd.ingester.diag = 'loki.write Disk WAL is OFF (Alloy v1.2 style) - rejected logs dropped during Loki 503/429! Enable Loki Disk WAL.';
          }
        }

        const acceptedTotal = outM + outL + outT + outP;
        const rejectedTotal = Math.max(0, availableTotal - acceptedTotal);
        const bufferedInDelta = (ingInTotal - acceptedTotal - lokiNoWalDrop);

        if (ing.retryEnabled) {
          let nextQ = nd.ingester.queue + bufferedInDelta * dt;
          if (nextQ < 0) nextQ = 0;
          if (nextQ > nd.ingester.queueCap) {
            const ovf = (nextQ - nd.ingester.queueCap) / dt;
            nextQ = nd.ingester.queueCap;
            const uFrac = (m3 + l3Useful + t3Err + t3Slow + t3Ok + p3) / Math.max(1, ingInTotal);
            ingDroppedUseful += ovf * uFrac;
            nd.ingester.errCode = 'WAL_FULL';
            nd.ingester.errRate += ovf;
            if (!nd.ingester.diag) nd.ingester.diag = 'WAL Buffer FULL - increase WAL Buffer size, raise max_shards, or fix backend bottleneck.';
            if (Math.random() < 0.4) this._spawnDropSparks('ingester', 5);
          }
          nd.ingester.queue = nextQ;
        } else {
          nd.ingester.queue = Math.max(0, nd.ingester.queue - ingCapItems * 0.5 * dt);
          const uFrac = (m3 + l3Useful + t3Err + t3Slow + t3Ok + p3) / Math.max(1, ingInTotal);
          ingDroppedUseful += rejectedTotal * uFrac;
          if (rejectedTotal > 200) {
            nd.ingester.errCode = 'NO_RETRY';
            nd.ingester.errRate += rejectedTotal;
            nd.ingester.diag = 'retry_on_failure disabled - transient 503/429 responses drop immediately!';
          }
        }

        lokiMbSec = (tryLTotal * logBytesPerItem) / (1024 * 1024);
        this._updateBackendDiagnostics(nd, w, {
          tryM, outM, mimirCapNow, activeSeries, effMimirMaxSeries,
          tryLTotal, outL, lokiCapItemsNow, lokiMbSec, activeStreams, effLokiMaxStreams,
          tryTTotal, outT, tempoCapNow,
          tryP, outP, pyroCapNow,
        });
      }
    }

    // =========================================================================
    // TIER 5: GRAFANA SLO, COMPLIANCE & VISIBILITY SCORING
    // =========================================================================
    const piiRedacted = (topo.collector && col.redactPii) || (topo.gateway && gw.redactPii);
    const piiLeaked = w.piiEnabled && !piiRedacted;
    if (piiLeaked) {
      const targetNode = topo.collector ? nd.collector : (topo.gateway ? nd.gateway : nd.workload);
      if (!targetNode.errCode) targetNode.errCode = 'PII!';
      if (!targetNode.diag) targetNode.diag = 'Compliance alert: Raw PII leaking in logs & spans! Enable OTTL PII Redaction.';
    }

    const expectedHealthyTraces = (topo.gateway && gw.tailSampling) ? rawOkTraces * (gw.samplePct / 100) : rawOkTraces;
    const scrubbedMetrics = ((topo.collector && col.dropHighCard) || (topo.gateway && gw.dropHighCard)) ? w.metrics * 0.92 : w.metrics;
    const expectedProfiles = (topo.collector && !col.profilesEnabled) ? 0 : rawProfiles;
    const expectedTraces = rawErrorTraces + rawSlowTraces + expectedHealthyTraces;
    const expectedUsefulTarget = scrubbedMetrics + rawUsefulLogs + expectedTraces + expectedProfiles;
    const usefulDelivered =
      Math.min(scrubbedMetrics, outM) +
      Math.min(rawUsefulLogs, outLUseful) +
      Math.min(expectedTraces, outTErr + outTSlow + outTOk) +
      Math.min(expectedProfiles, outP);
    const totalDroppedUseful = colDroppedUseful + ngxDroppedUseful + gwDroppedUseful + ingDroppedUseful;

    const walBufferedPct = topo.ingester ? (nd.ingester.queue / Math.max(1, nd.ingester.queueCap)) : 0;
    const dropPct = Math.min(100, (totalDroppedUseful / Math.max(1, expectedUsefulTarget)) * 100);
    const errVisPct = rawErrorTraces > 1 ? Math.min(100, (outTErr / Math.max(1, rawErrorTraces)) * 100) : 100;
    const freshnessPenalty = (topo.collector && col.scrapeInterval >= 60) ? 5 : 0;
    const tailLatencyMs = (topo.gateway && gw.tailSampling) ? gw.decisionWaitS * 120 : 0;
    const latencyMs = Math.round(
      35 +
      this.lgtm.addedLatencyMs +
      (topo.collector ? col.batchTimeoutMs * 0.22 : 0) +
      tailLatencyMs +
      (topo.collector ? (nd.collector.queue / Math.max(1, nd.collector.queueCap)) * 900 : 0) +
      (topo.gateway ? (nd.gateway.queue / Math.max(1, nd.gateway.queueCap)) * 1400 : 0) +
      walBufferedPct * 2600 +
      (topo.ingester ? (nd.ingester.retryAmp - 1) * 900 : 0)
    );
    const latencyPenalty = latencyMs > 3400 ? Math.min(12, (latencyMs - 3400) / 350) : 0;
    const budgetPenalty = overBudget ? Math.min(15, (cost - this.scenario.budget) * 0.12) : 0;
    const piiPenalty = piiLeaked ? 14 : 0;
    const biasPenalty = spanMetricsBias ? 10 : 0;

    const anyBrownout = w.mimirBrownout || w.lokiBrownout || w.pyroscopeBrownout;
    const deliveryComponent = anyBrownout
      ? Math.max(0, 100 - dropPct * 1.15)
      : Math.min(100, (usefulDelivered / Math.max(1, expectedUsefulTarget)) * 100);
    const errComponent = w.tempoBrownout ? 98 : errVisPct;
    const rawSlo = Math.max(0, Math.min(100, deliveryComponent * 0.68 + errComponent * 0.32 - freshnessPenalty - latencyPenalty - budgetPenalty - piiPenalty - biasPenalty));
    this.metrics.slo += (rawSlo - this.metrics.slo) * Math.min(1, dt * 2.2);

    for (const k of ['collector', 'nginx', 'gateway', 'ingester', 'mimir', 'loki', 'tempo', 'pyroscope']) {
      const n = nd[k];
      if ((k in topo) && !topo[k]) {
        n.health = 'ok';
        continue;
      }
      if (n.oomTimer > 0 || n.errCode === '413' || n.errCode === 'gRPC 8' || n.errCode === 'R_STORM' || n.errCode === 'WAL_FULL' || n.errCode === 'CARD!' || n.errCode === '503' || n.errCode === 'PII!' || n.errCode === 'NO_LWAL') {
        n.health = 'crit';
      } else if (n.errCode || n.load > 0.88 || n.mem > 0.86 || (n.queueCap > 10 && n.queue / n.queueCap > 0.72)) {
        n.health = 'warn';
      } else {
        n.health = 'ok';
      }
    }
    nd.grafana.slo = this.metrics.slo;
    nd.grafana.errVis = errVisPct;
    nd.grafana.health = (this.metrics.slo >= 92 && !piiLeaked && !spanMetricsBias) ? 'ok' : (this.metrics.slo >= 78 ? 'warn' : 'crit');
    nd.grafana.diag = piiLeaked
      ? 'Compliance violation: PII leaking in telemetry! Enable OTTL redaction.'
      : spanMetricsBias
        ? 'RED metrics distorted: spanmetrics is AFTER tail_sampling! Reorder before tail_sampling.'
        : overBudget
          ? `Over infra budget ($${cost} > $${this.scenario.budget})! Trim unused replicas or filter earlier.`
          : (this.metrics.slo >= 95 ? 'All 4 OTel signals, exemplars & SLOs healthy!' : 'SLO degraded - inspect red/amber pipeline tiers.');

    Object.assign(this.metrics, {
      inMetrics: Math.round(w.metrics),
      inLogs: Math.round(w.logs),
      inTraces: Math.round(w.traces),
      inProfiles: Math.round(rawProfiles),
      outMetrics: Math.round(outM),
      outLogs: Math.round(outLUseful + outLDebug),
      outTraces: Math.round(outTErr + outTSlow + outTOk),
      outProfiles: Math.round(outP),
      usefulIn: Math.round(rawUsefulTotal),
      usefulOut: Math.round(usefulDelivered),
      usefulDropped: Math.round(totalDroppedUseful),
      permDrops: Math.round(permDrops),
      dropPct,
      errVis: errVisPct,
      latencyMs,
      activeSeries,
      baseSeriesCalc: w.baseSeries,
      spanMetricsSeries,
      activeStreams,
      lokiMbSec,
      batchPayloadMb,
      nginxRps: Math.round(incomingRps),
      retryRps: nd.ingester.retryRps,
      piiLeaked,
      spanMetricsBias,
      h2Pinned,
      cost,
      budget: this.scenario.budget,
      activeEventLabel: w.activeLabel,
    });

    this.histAcc += dt;
    if (this.histAcc >= 0.5) {
      this.histAcc -= 0.5;
      const pushH = (arr, v) => { arr.push(v); if (arr.length > HISTORY_LEN) arr.shift(); };
      pushH(this.history.ingest, Math.round(outM + outLUseful + outLDebug + outTErr + outTSlow + outTOk + outP));
      pushH(this.history.drops, Math.round(totalDroppedUseful));
      pushH(this.history.series, activeSeries);
      pushH(this.history.walPct, Math.round(walBufferedPct * 100));
      pushH(this.history.latency, latencyMs);
      pushH(this.history.slo, Math.round(this.metrics.slo));
    }

    this._emitFlowPackets(dt, {
      m: outM, l: outLUseful + outLDebug, t: outTErr + outTSlow + outTOk, p: outP,
      inM: m1, inL: l1Useful + l1Debug, inT: t1Err + t1Slow + t1Ok, inP: p1,
      srcP: rawProfiles,
    });

    if (this.scenario.endless) {
      if (this.metrics.slo >= 85 && !overBudget) {
        this.score += Math.round((this.metrics.slo * 0.4 + this.endlessWave * 8) * dt);
        this.errorBudget = Math.min(100, this.errorBudget + dt * 1.4);
      } else {
        const drain = (Math.max(0, 85 - this.metrics.slo) * 0.25 + (overBudget ? 3.5 : 0)) * dt;
        this.errorBudget = Math.max(0, this.errorBudget - drain);
      }
      if (this.errorBudget <= 0 && !this.failed) {
        this.failed = true;
        this.callbacks.onEndlessOver?.({
          score: Math.round(this.score),
          wave: this.endlessWave,
          elapsed: this.time,
          slo: this.metrics.slo,
        });
      }
    } else if (!this.scenario.sandbox) {
      const memMisordered = topo.collector && col.memoryLimiter && !col.memLimiterFirst;
      const l4OrgError = topo.nginx && nd.nginx.errCode === 'L4_ORG';
      const targetOk = this.metrics.slo >= this.scenario.targetSlo &&
        dropPct <= this.scenario.targetDropMax &&
        !overBudget && !piiLeaked && !spanMetricsBias && !h2Pinned && !memMisordered && !l4OrgError &&
        nd.collector.oomTimer <= 0 && nd.gateway.oomTimer <= 0 && nd.ingester.oomTimer <= 0;

      if (targetOk) {
        this.greenHoldSec += dt;
      } else {
        this.greenHoldSec = Math.max(0, this.greenHoldSec - dt * 0.55);
      }

      if (this.greenHoldSec >= this.scenario.holdSec && !this.completed) {
        this.completed = true;
        const budgetSaved = Math.max(0, this.scenario.budget - cost);
        const stars = 1 + (this.metrics.slo >= 98 ? 1 : 0) + (budgetSaved >= 25 && this.time <= this.scenario.durationSec * 1.25 ? 1 : 0);
        const score = Math.round(1200 + this.metrics.slo * 12 + budgetSaved * 5 + stars * 250);
        this.callbacks.onScenarioComplete?.({
          stars,
          score,
          slo: this.metrics.slo,
          cost,
          budget: this.scenario.budget,
          elapsed: this.time,
        });
      }
    }
  }

  _updateBackendDiagnostics(nd, w, b) {
    nd.mimir.load = Math.min(1.4, Math.max(b.tryM / Math.max(1, this.lgtm.mimirMaxRate), b.activeSeries / Math.max(1, b.effMimirMaxSeries)));
    if (w.mimirBrownout) {
      nd.mimir.errCode = '503';
      nd.mimir.diag = 'Mimir distributor 503 brownout! Buffered cleanly when Ingester WAL + Exponential Backoff + Jitter are active.';
    } else if (b.activeSeries > b.effMimirMaxSeries) {
      nd.mimir.errCode = 'CARD!';
      nd.mimir.errRate = Math.max(0, b.tryM - b.outM);
      nd.mimir.diag = `429 max_global_series (${(b.activeSeries / 1000).toFixed(0)}k > ${(b.effMimirMaxSeries / 1000).toFixed(0)}k)! ${w.histogramMode === 'explicit_15' ? 'Switch to Exponential Histograms or ' : ''}enable OTTL Cardinality Guard.`;
      if (Math.random() < 0.35) this._spawnDropSparks('mimir', 4);
    } else if (b.tryM > b.mimirCapNow + 200) {
      nd.mimir.errCode = '429';
      nd.mimir.errRate = b.tryM - b.outM;
      nd.mimir.diag = 'Mimir ingestion_rate limit hit! Increase scrape_interval or drop noisy metrics.';
    }

    nd.loki.load = Math.min(1.4, Math.max(b.lokiMbSec / Math.max(1, this.lgtm.lokiMaxMbSec), b.activeStreams / Math.max(1, b.effLokiMaxStreams)));
    if (w.lokiBrownout) {
      nd.loki.errCode = '503';
      nd.loki.diag = 'Loki distributor 503 brownout! Requires Alloy loki.write Disk WAL to avoid log loss.';
    } else if (b.activeStreams > b.effLokiMaxStreams) {
      nd.loki.errCode = 'STREAMS';
      nd.loki.errRate = Math.max(0, b.tryLTotal - b.outL);
      nd.loki.diag = `Loki 429 max_streams (${(b.activeStreams / 1000).toFixed(1)}k > ${(b.effLokiMaxStreams / 1000).toFixed(0)}k)! Enable OTLP Structured Metadata or drop request.uuid.`;
      if (Math.random() < 0.35) this._spawnDropSparks('loki', 4);
    } else if (b.tryLTotal > b.lokiCapItemsNow + 150) {
      nd.loki.errCode = '429';
      nd.loki.errRate = b.tryLTotal - b.outL;
      nd.loki.diag = `Loki MB/s ceiling hit (${b.lokiMbSec.toFixed(1)} > ${this.lgtm.lokiMaxMbSec} MB/s)! Filter DEBUG logs at Collector & enable zstd.`;
      if (Math.random() < 0.35) this._spawnDropSparks('loki', 4);
    }

    nd.tempo.spansSec = Math.round(b.outT);
    nd.tempo.load = Math.min(1.4, b.tryTTotal / Math.max(1, this.lgtm.tempoMaxSpans));
    if (w.tempoBrownout) {
      nd.tempo.errCode = '503';
      nd.tempo.diag = 'Tempo distributor 503 brownout!';
    } else if (b.tryTTotal > b.tempoCapNow + 150) {
      nd.tempo.errCode = '429';
      nd.tempo.errRate = b.tryTTotal - b.outT;
      nd.tempo.diag = `Tempo span ceiling hit (${(b.tryTTotal / 1000).toFixed(1)}k > ${(this.lgtm.tempoMaxSpans / 1000).toFixed(0)}k sp/s)! Enable Gateway Tail Sampling.`;
      if (Math.random() < 0.35) this._spawnDropSparks('tempo', 4);
    }

    const profilesOff = this.topology.collector && !this.cfg.collector.profilesEnabled;
    nd.pyroscope.samplesSec = Math.round(b.outP);
    nd.pyroscope.load = profilesOff ? 0 : Math.min(1.4, b.tryP / Math.max(1, this.lgtm.pyroscopeMaxSamples));
    if (profilesOff) {
      nd.pyroscope.diag = 'Profiles (P) pipeline disabled at Edge Collector - 0 samples/s forwarded.';
    } else if (w.pyroscopeBrownout) {
      nd.pyroscope.errCode = '503';
      nd.pyroscope.diag = 'Pyroscope 503 brownout!';
    } else if (b.tryP > b.pyroCapNow + 150) {
      nd.pyroscope.errCode = '429';
      nd.pyroscope.errRate = b.tryP - b.outP;
      nd.pyroscope.diag = `Pyroscope ceiling hit (${(b.tryP / 1000).toFixed(1)}k > ${(this.lgtm.pyroscopeMaxSamples / 1000).toFixed(0)}k/s)! Disable Profiles (P) at Collector or raise quota.`;
      if (Math.random() < 0.3) this._spawnDropSparks('pyroscope', 3);
    }
  }

  _emitFlowPackets(dt, f) {
    if (this.packets.length > 165) return;
    const tryAdd = (from, to, kind, rate) => {
      if (rate < 120) return;
      const prob = Math.min(0.65, (rate / 16000) * dt * 20);
      if (Math.random() < prob) {
        this.packets.push({
          from, to, kind, t: 0,
          speed: 0.72 + Math.random() * 0.35,
          lane: (Math.random() - 0.5) * 16,
        });
      }
    };

    const chain = this.getActiveChain();
    for (let i = 0; i < chain.length - 1; i++) {
      tryAdd(chain[i], chain[i + 1], 'm', f.inM);
      tryAdd(chain[i], chain[i + 1], 'l', f.inL);
      tryAdd(chain[i], chain[i + 1], 't', f.inT);
      const pRate = (chain[i] === 'workload' && chain[i + 1] === 'collector') ? f.srcP : f.inP;
      tryAdd(chain[i], chain[i + 1], 'p', pRate);
    }
    const lastStage = chain[chain.length - 1];
    tryAdd(lastStage, 'mimir', 'm', f.m);
    tryAdd(lastStage, 'loki', 'l', f.l);
    tryAdd(lastStage, 'tempo', 't', f.t);
    tryAdd(lastStage, 'pyroscope', 'p', f.p);

    if (f.m + f.l + f.t + f.p > 500 && Math.random() < dt * 7) {
      const pool = ['mimir', 'loki', 'tempo', ...(f.p > 120 ? ['pyroscope'] : [])];
      const src = pool[Math.floor(Math.random() * pool.length)];
      const kind = src === 'mimir' ? 'm' : (src === 'loki' ? 'l' : (src === 'tempo' ? 't' : 'p'));
      tryAdd(src, 'grafana', kind, 12000);
    }
  }

  _spawnDropSparks(nodeId, count) {
    for (let i = 0; i < count; i++) {
      this.sparks.push({
        nodeId,
        ox: (Math.random() - 0.5) * 24,
        oy: (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 85,
        vy: -30 - Math.random() * 75,
        life: 0.55 + Math.random() * 0.3,
        maxLife: 0.85,
      });
    }
    if (this.sparks.length > 100) this.sparks.splice(0, this.sparks.length - 100);
  }

  _spawnRetryArc() {
    this.retryArcs.push({ t: 0, life: 0.75, maxLife: 0.75 });
    if (this.retryArcs.length > 12) this.retryArcs.shift();
  }

  _stepVisuals(dt) {
    for (let i = this.packets.length - 1; i >= 0; i--) {
      this.packets[i].t += this.packets[i].speed * dt;
      if (this.packets[i].t >= 1) this.packets.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.ox += s.vx * dt;
      s.oy += s.vy * dt;
      s.vy += 170 * dt;
      s.life -= dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.retryArcs.length - 1; i >= 0; i--) {
      const a = this.retryArcs[i];
      a.t = Math.min(1, a.t + dt * 1.45);
      a.life -= dt;
      if (a.life <= 0) this.retryArcs.splice(i, 1);
    }
  }

  generateConfigSnippet(nodeId, standard = 'otel_120') {
    return genCfg(this, nodeId, standard);
  }

  generateWirePayload(signal = 'metrics') {
    return genWire(this, signal);
  }
}
