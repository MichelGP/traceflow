// Realistic Discrete-Time Grafana Alloy (Prometheus/OTel) + NGINX + LGTM Pipeline Simulation Engine.
// Models multi-signal telemetry (Metrics, Logs, Traces), cardinality multiplication, batching vs
// HTTP 413 payload size, NGINX keepalive/502/429/504, memory_limiter vs OOMKill restarts,
// Gateway clustering + consistent-hash tail sampling, Ingester WAL buffering & retry storms!

import { cloneConfig, DEFAULT_LGTM } from './scenarios.js';

const HISTORY_LEN = 120; // 120 samples (~60s of sparklines at 2Hz)

export class AlloyPipelineSim {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.scenario = null;
    this.cfg = cloneConfig();
    this.lgtm = { ...DEFAULT_LGTM };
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
    this.errorBudget = 100; // Used in Endless On-Call mode (0% = paged out!)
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
      workload:  { id: 'workload',  health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      collector: { id: 'collector', health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 4000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      nginx:     { id: 'nginx',     health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      gateway:   { id: 'gateway',   health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 4000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, diag: '' },
      ingester:  { id: 'ingester',  health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 15000, oomTimer: 0, errCode: '', errRate: 0, rps: 0, mbSec: 0, retryAmp: 1, retryRps: 0, diag: '' },
      mimir:     { id: 'mimir',     health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, activeSeries: 0, brownout: false, diag: '' },
      loki:      { id: 'loki',      health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, activeStreams: 0, brownout: false, diag: '' },
      tempo:     { id: 'tempo',     health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, spansSec: 0, brownout: false, diag: '' },
      grafana:   { id: 'grafana',   health: 'ok', load: 0, mem: 0, queue: 0, queueCap: 1, oomTimer: 0, errCode: '', errRate: 0, slo: 100, errVis: 100, diag: '' },
    };
  }

  _makeEmptyMetrics() {
    return {
      inMetrics: 0, inLogs: 0, inTraces: 0,
      outMetrics: 0, outLogs: 0, outTraces: 0,
      usefulIn: 0, usefulOut: 0, usefulDropped: 0,
      dropPct: 0, slo: 100, errVis: 100, latencyMs: 45,
      activeSeries: 0, activeStreams: 0,
      batchPayloadMb: 0.4, nginxRps: 0, retryRps: 0,
      cost: 0, budget: 400,
      activeEventLabel: '',
    };
  }

  loadScenario(sc) {
    this.scenario = sc;
    this.cfg = cloneConfig(sc.configOverrides);
    this.lgtm = { ...DEFAULT_LGTM, ...(sc.lgtm || {}) };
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
    this._pushAlert('info', `${this.scenario?.code || 'LAB'}: Pipeline telemetry live — inspect red/amber nodes to fix drops.`);
  }

  computeCost() {
    const c = this.cfg;
    let cost = 0;
    cost += c.collector.replicas * 25 + (c.collector.walEnabled ? 15 : 0) + (c.collector.queueSize >= 12000 ? 15 : 0);
    cost += c.nginx.workers * 18 + (c.nginx.clientMaxBodyMb >= 16 ? 8 : 0);
    cost += c.gateway.replicas * 35 + (c.gateway.clustering ? 15 : 0) + (c.gateway.tailSampling ? 20 : 0);
    cost += c.ingester.replicas * 35 + (c.ingester.walBuffer >= 50000 ? 25 : (c.ingester.walBuffer >= 15000 ? 12 : 0));
    return cost;
  }

  triggerChaos(kind) {
    if (!this.scenario?.sandbox) return;
    if (kind === 'clear') {
      for (const k of Object.keys(this.manualChaos)) this.manualChaos[k] = 0;
      this._pushAlert('ok', 'Sandbox chaos cleared — baseline traffic restored.');
      return;
    }
    this.manualChaos[kind] = 16;
    const labels = {
      spike: '⚡ Injected 3× Traffic Flash Crowd (16s)',
      cardinality: '💣 Injected user_id / request_uuid Cardinality Bomb (16s)',
      brownout: '🔥 Injected Mimir + Loki HTTP 503 Brownout (16s)',
      debugFlood: '📜 Injected Production DEBUG Log Flood (16s)',
      traceStorm: '🕸️ Injected 35k spans/s Healthcheck Trace Tsunami (16s)',
    };
    this._pushAlert('warn', labels[kind] || `Chaos: ${kind}`);
  }

  _pushAlert(level, text) {
    const last = this.alerts[0];
    if (last && last.text === text && (this.time - last.t) < 4) return;
    this.alerts.unshift({ level, text, t: this.time });
    if (this.alerts.length > 8) this.alerts.pop();
    if (level === 'crit') this.callbacks.onAlert?.('crit');
    else if (level === 'warn') this.callbacks.onAlert?.('warn');
  }

  step(dt) {
    if (!this.running || this.paused) return;
    this._stepVisuals(dt);
    if (this.completed || this.failed) return;

    const FIXED = 1 / 20; // 20 Hz deterministic pipeline solver
    this.simAcc = Math.min(0.25, this.simAcc + dt);
    while (this.simAcc >= FIXED) {
      this._simTick(FIXED);
      this.simAcc -= FIXED;
    }
  }

  _activeWorkload() {
    const w = this.scenario.workload;
    let mult = 1.0;
    let cardMult = w.cardMult || 1.0;
    let logStreamMult = w.logStreamMult || 1.0;
    let traceMult = 1.0;
    let logMult = 1.0;
    let debugRatio = w.debugRatio ?? 0.15;
    let mimirBrownout = false;
    let lokiBrownout = false;
    let tempoBrownout = false;
    const activeLabels = [];

    // Scripted incident events
    for (const ev of (w.events || [])) {
      if (this.time >= ev.at && this.time <= ev.at + ev.dur) {
        if (ev.mult) mult *= ev.mult;
        if (ev.cardMult) cardMult = Math.max(cardMult, ev.cardMult);
        if (ev.logStreamMult) logStreamMult = Math.max(logStreamMult, ev.logStreamMult);
        if (ev.traceMult) traceMult *= ev.traceMult;
        if (ev.logMult) logMult *= ev.logMult;
        if (ev.debugRatio != null) debugRatio = ev.debugRatio;
        if (ev.mimirBrownout) mimirBrownout = true;
        if (ev.lokiBrownout) lokiBrownout = true;
        if (ev.tempoBrownout) tempoBrownout = true;
        activeLabels.push(ev.label);
      }
    }

    // Endless On-Call Chaos generator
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

    // Sandbox manual chaos
    if (this.manualChaos.spike > 0) { mult *= 2.8; activeLabels.push('3× Flash Crowd'); }
    if (this.manualChaos.cardinality > 0) { cardMult = Math.max(cardMult, 7.0); logStreamMult = Math.max(logStreamMult, 5.5); activeLabels.push('Cardinality Bomb ×7'); }
    if (this.manualChaos.brownout > 0) { mimirBrownout = true; lokiBrownout = true; activeLabels.push('LGTM 503 Brownout'); }
    if (this.manualChaos.debugFlood > 0) { logMult *= 3.8; debugRatio = 0.82; activeLabels.push('DEBUG Log Flood'); }
    if (this.manualChaos.traceStorm > 0) { traceMult *= 4.6; activeLabels.push('Trace Tsunami'); }

    // Natural smooth traffic oscillation
    const wave = 1 + Math.sin(this.time * 0.7) * 0.06;
    const scrapeMult = 15 / this.cfg.collector.scrapeInterval; // 5s = 3x samples, 15s = 1x, 30s = 0.5x

    return {
      metrics: w.baseMetrics * mult * scrapeMult * wave,
      baseSeries: w.baseSeries,
      cardMult,
      logStreamMult,
      logs: w.baseLogs * mult * logMult * wave,
      debugRatio,
      traces: w.baseTraces * mult * traceMult * wave,
      errorTraceRatio: w.errorTraceRatio ?? 0.08,
      mimirBrownout,
      lokiBrownout,
      tempoBrownout,
      activeLabel: activeLabels.join(' · '),
    };
  }

  _simTick(dt) {
    this.time += dt;
    for (const k of Object.keys(this.manualChaos)) {
      if (this.manualChaos[k] > 0) this.manualChaos[k] = Math.max(0, this.manualChaos[k] - dt);
    }

    // Endless On-Call wave director
    if (this.scenario.endless) {
      this.endlessTimer += dt;
      if (this.endlessChaos && this.endlessChaos.left > 0) {
        this.endlessChaos.left -= dt;
      } else if (this.endlessTimer >= 12) {
        this.endlessTimer = 0;
        const pool = [
          { label: 'user_id Cardinality Bomb (×6.5)', cardMult: 6.5, logStreamMult: 5.0, left: 15 },
          { label: 'Mimir + Loki 503 Brownout', mimirBrownout: true, lokiBrownout: true, left: 11 },
          { label: 'Flash Crowd Traffic Surge (×2.2)', mult: 2.2, left: 14 },
          { label: 'Healthcheck Trace Tsunami (×3.8)', traceMult: 3.8, left: 15 },
          { label: 'Production DEBUG Log Flood', logMult: 3.4, debugRatio: 0.82, left: 15 },
        ];
        this.endlessChaos = { ...pool[(this.endlessWave - 1) % pool.length] };
        this._pushAlert('warn', `WAVE ${this.endlessWave}: ${this.endlessChaos.label}`);
        this.endlessWave++;
      }
    }

    const w = this._activeWorkload();
    const cfg = this.cfg;
    const nd = this.nodes;
    const cost = this.computeCost();
    const overBudget = !this.scenario.sandbox && cost > this.scenario.budget;

    // Reset per-tick error codes
    for (const key of Object.keys(nd)) {
      nd[key].errCode = '';
      nd[key].errRate = 0;
      nd[key].diag = '';
    }

    // =========================================================================
    // TIER 1: WORKLOADS
    // =========================================================================
    const rawUsefulLogs = w.logs * (1 - w.debugRatio);
    const rawDebugLogs = w.logs * w.debugRatio;
    const rawErrorTraces = w.traces * w.errorTraceRatio;
    const rawOkTraces = w.traces * (1 - w.errorTraceRatio);
    // Note: Useful baseline for SLO counts actual useful signals (excludes noisy DEBUG logs;
    // metrics freshness adjusts if scrapeInterval=60s)
    const rawUsefulTotal = w.metrics + rawUsefulLogs + w.traces;

    nd.workload.load = Math.min(1, (w.metrics + w.logs + w.traces) / 80000);
    nd.workload.rps = Math.round(w.metrics + w.logs + w.traces);
    nd.workload.diag = w.activeLabel || 'Normal K8s + OTLP workload emission';

    // =========================================================================
    // TIER 2: COLLECTOR ALLOYS (alloy-collector)
    // =========================================================================
    const col = cfg.collector;
    if (nd.collector.oomTimer > 0) nd.collector.oomTimer = Math.max(0, nd.collector.oomTimer - dt);

    // Edge filtering drops noisy debug logs and high-cardinality labels BEFORE RAM & NGINX!
    const colCardMult = col.dropHighCard ? 1.0 : w.cardMult;
    const colLogStreamMult = col.dropHighCard ? 1.0 : w.logStreamMult;
    const colDebugLogs = col.dropDebugLogs ? rawDebugLogs * 0.03 : rawDebugLogs;
    const colMetrics = w.metrics * (col.dropHighCard ? 0.92 : 1.0);
    const colLogs = rawUsefulLogs + colDebugLogs;
    const colTraces = w.traces;
    const colInTotal = colMetrics + colLogs + colTraces;

    // Collector capacity, RAM & OOMKill physics
    const compCpuPenalty = col.compression === 'gzip' ? 1.12 : (col.compression === 'zstd' ? 1.08 : 1.0);
    const colCapItems = col.replicas * 26000 / compCpuPenalty;
    nd.collector.queueCap = col.walEnabled ? col.queueSize * 12 : col.queueSize * 2;

    // Cardinality + queue inflates RAM usage!
    const colCardMem = Math.max(0, (colCardMult - 1) * 0.14) / Math.max(1, col.replicas * 0.5);
    const colQueueMem = col.walEnabled ? (nd.collector.queue / nd.collector.queueCap) * 0.25 : (nd.collector.queue / nd.collector.queueCap) * 0.75;
    const colTargetMem = Math.min(1.45, (colInTotal / Math.max(1, colCapItems)) * 0.68 + colCardMem + colQueueMem);
    nd.collector.mem += (colTargetMem - nd.collector.mem) * Math.min(1, dt * 4);
    nd.collector.load = Math.min(1.3, colInTotal / Math.max(1, colCapItems));

    let colDroppedUseful = 0;
    let colOutTotal = 0;

    if (nd.collector.oomTimer > 0) {
      // Pod restarting after OOMKill!
      nd.collector.errCode = 'OOMKILL';
      nd.collector.diag = 'Pod OOMKilled! Enable memory_limiter or scale Collector replicas / drop high-card labels.';
      colDroppedUseful = colMetrics + rawUsefulLogs + colTraces;
      nd.collector.errRate = colDroppedUseful;
    } else if (!col.memoryLimiter && nd.collector.mem > 1.06) {
      nd.collector.oomTimer = 4.2;
      nd.collector.queue = 0;
      nd.collector.errCode = 'OOMKILL';
      this._pushAlert('crit', 'alloy-collector OOMKilled! RAM hit 100% without memory_limiter.');
      this._spawnDropSparks('collector', 14);
      colDroppedUseful = colMetrics + rawUsefulLogs + colTraces;
      nd.collector.errRate = colDroppedUseful;
    } else {
      // Queue + backpressure handling
      const maxFlush = colCapItems * (col.memoryLimiter && nd.collector.mem > 0.9 ? 0.85 : 1.08);
      const demand = colInTotal * dt + nd.collector.queue;
      const sendNow = Math.min(demand, maxFlush * dt);
      let remain = demand - sendNow;
      if (remain > nd.collector.queueCap) {
        const overflow = (remain - nd.collector.queueCap) / dt;
        remain = nd.collector.queueCap;
        const usefulFrac = (colMetrics + rawUsefulLogs + colTraces) / Math.max(1, colInTotal);
        colDroppedUseful += overflow * usefulFrac;
        nd.collector.errCode = col.memoryLimiter ? 'MEM_LIM' : 'Q_FULL';
        nd.collector.errRate += overflow;
        nd.collector.diag = col.memoryLimiter
          ? 'memory_limiter refusing overflow — scale Collectors, enable WAL, or filter DEBUG/cardinality!'
          : 'Collector queue full — increase queue/WAL or scale replicas!';
      }
      nd.collector.queue = remain;
      colOutTotal = sendNow / dt;
    }

    const colOutScale = colOutTotal / Math.max(1, colInTotal);
    let m1 = colMetrics * colOutScale;
    let l1Useful = rawUsefulLogs * colOutScale;
    let l1Debug = colDebugLogs * colOutScale;
    let t1Err = rawErrorTraces * colOutScale;
    let t1Ok = rawOkTraces * colOutScale;

    // =========================================================================
    // TIER 3: NGINX FRONT PROXY (Client Max Body 413, Keepalive 502, Rate Limit 429, Timeout 504)
    // =========================================================================
    const ngx = cfg.nginx;
    const totalToNginx = m1 + l1Useful + l1Debug + t1Err + t1Ok;
    // Avg uncompressed bytes per telemetry item (~320B metrics, ~580B logs, ~720B traces, inflated by high card)
    const cardByteMult = 1 + (colCardMult - 1) * 0.22;
    const rawBytesPerItem = (
      m1 * 280 * cardByteMult +
      (l1Useful + l1Debug) * 560 +
      (t1Err + t1Ok) * 680
    ) / Math.max(1, totalToNginx);

    const compRatio = col.compression === 'zstd' ? 0.24 : (col.compression === 'gzip' ? 0.36 : 1.0);
    // Effective batch items depends on batchSize and timeout
    const effBatchItems = Math.max(40, Math.min(col.batchSize, (totalToNginx / Math.max(1, col.replicas)) * (col.batchTimeoutMs / 1000) * 1.4));
    const batchPayloadMb = (effBatchItems * rawBytesPerItem * compRatio) / (1024 * 1024);
    const incomingRps = totalToNginx / Math.max(1, effBatchItems);
    const mbSecToNginx = (totalToNginx * rawBytesPerItem * compRatio) / (1024 * 1024);

    nd.nginx.rps = Math.round(incomingRps);
    nd.nginx.mbSec = mbSecToNginx;

    // Keepalive dramatically raises NGINX upstream RPS capacity
    const keepaliveMult = ngx.keepalive ? 1.0 : 0.38;
    const ngxCapRps = ngx.workers * 240 * keepaliveMult;
    const ngxCapMbSec = ngx.workers * 42;
    nd.nginx.load = Math.min(1.4, Math.max(incomingRps / Math.max(1, ngxCapRps), mbSecToNginx / Math.max(1, ngxCapMbSec)));

    let ngxPassFrac = 1.0;
    const ngxErrors = [];

    // 1. Check HTTP 413 Payload Too Large!
    if (batchPayloadMb > ngx.clientMaxBodyMb && totalToNginx > 100) {
      const overFrac = Math.min(0.92, 0.45 + (batchPayloadMb - ngx.clientMaxBodyMb) / Math.max(0.5, ngx.clientMaxBodyMb) * 0.45);
      ngxPassFrac *= (1 - overFrac);
      ngxErrors.push('413');
      nd.nginx.diag = `HTTP 413: Batch is ${batchPayloadMb.toFixed(2)} MB > client_max_body_size ${ngx.clientMaxBodyMb} MB! Raise body limit, enable zstd, or lower Collector batch_size.`;
      this._pushAlert('crit', `NGINX 413 Payload Too Large (${batchPayloadMb.toFixed(1)}MB > ${ngx.clientMaxBodyMb}MB)!`);
    }

    // 2. Check HTTP 429 Rate Limit (limit_req)
    if (ngx.rateLimitRps > 0 && incomingRps > (ngx.rateLimitRps + ngx.burst * 0.25)) {
      const cap = ngx.rateLimitRps + ngx.burst * 0.25;
      const keep = Math.max(0.15, cap / incomingRps);
      ngxPassFrac *= keep;
      ngxErrors.push('429');
      if (!nd.nginx.diag) nd.nginx.diag = `HTTP 429: Incoming ${Math.round(incomingRps)} RPS exceeds limit_req (${ngx.rateLimitRps} r/s)! Raise limit_req or increase batch_size.`;
    }

    // 3. Check HTTP 502 Bad Gateway (worker/keepalive connection exhaustion!)
    if (incomingRps > ngxCapRps || mbSecToNginx > ngxCapMbSec) {
      const keep = Math.min(ngxCapRps / Math.max(1, incomingRps), ngxCapMbSec / Math.max(1, mbSecToNginx));
      ngxPassFrac *= Math.max(0.2, keep);
      ngxErrors.push('502');
      if (!nd.nginx.diag) {
        nd.nginx.diag = !ngx.keepalive
          ? `HTTP 502: Upstream keepalive OFF! Port exhaustion at ${Math.round(incomingRps)} RPS — enable keepalive or scale NGINX workers.`
          : `HTTP 502: NGINX worker saturation (${Math.round(incomingRps)} RPS) — add NGINX workers or increase Collector batch_size.`;
      }
    }

    // 4. Check HTTP 504 Gateway Timeout (if downstream Gateway/Ingester latency exceeds proxy_read_timeout!)
    const downstreamSlowSec = (nd.gateway.queue / Math.max(1, nd.gateway.queueCap)) * 8 +
      (nd.ingester.queue / Math.max(1, nd.ingester.queueCap)) * 12 +
      (nd.ingester.retryAmp > 1.3 ? (nd.ingester.retryAmp - 1) * 5.5 : 0);
    if (downstreamSlowSec > ngx.proxyReadTimeoutS * 0.85 && totalToNginx > 100) {
      const timeoutDrop = Math.min(0.65, (downstreamSlowSec - ngx.proxyReadTimeoutS * 0.85) / 10);
      ngxPassFrac *= (1 - timeoutDrop);
      ngxErrors.push('504');
      if (!nd.nginx.diag) nd.nginx.diag = `HTTP 504: Downstream latency (${downstreamSlowSec.toFixed(1)}s) hit proxy_read_timeout (${ngx.proxyReadTimeoutS}s)! Raise timeout & fix downstream backlog.`;
    }

    const ngxDroppedUseful = (m1 + l1Useful + t1Err + t1Ok) * (1 - ngxPassFrac);
    if (ngxErrors.length) {
      nd.nginx.errCode = ngxErrors[0];
      nd.nginx.errRate = totalToNginx * (1 - ngxPassFrac);
      if (Math.random() < 0.35) this._spawnDropSparks('nginx', 4);
    }

    let m2 = m1 * ngxPassFrac;
    let l2Useful = l1Useful * ngxPassFrac;
    let l2Debug = l1Debug * ngxPassFrac;
    let t2Err = t1Err * ngxPassFrac;
    let t2Ok = t1Ok * ngxPassFrac;

    // =========================================================================
    // TIER 4A: GATEWAY ALLOYS (alloy-gateway — Clustering, Relabel, Tail Sampling)
    // =========================================================================
    const gw = cfg.gateway;
    if (nd.gateway.oomTimer > 0) nd.gateway.oomTimer = Math.max(0, nd.gateway.oomTimer - dt);

    // Hot-spot penalty if NGINX uses round_robin & Gateway isn't clustered
    const imbalanceMult = (ngx.lbAlgo === 'round_robin' && !gw.clustering && gw.replicas > 1) ? 1.35 : 1.0;

    // Gateway filtering & Tail Sampling!
    const gwCardMult = (col.dropHighCard || gw.dropHighCard) ? 1.0 : w.cardMult;
    const gwLogStreamMult = (col.dropHighCard || gw.dropHighCard) ? 1.0 : w.logStreamMult;
    const gwDebugLogs = gw.dropDebugLogs ? l2Debug * 0.03 : l2Debug;
    const gwMetrics = m2 * (gw.dropHighCard && !col.dropHighCard ? 0.92 : 1.0);
    const gwLogs = l2Useful + gwDebugLogs;

    // Tail sampling keeps 100% of error traces IF trace-ID affinity is active (clustering OR consistent_hash);
    // without affinity, split spans lose ~22% of error traces!
    let gwErrTraces = t2Err;
    let gwOkTraces = t2Ok;
    let splitTracePenalty = 0;
    if (gw.tailSampling) {
      const hasAffinity = gw.clustering || ngx.lbAlgo === 'consistent_hash';
      if (!hasAffinity && gw.replicas > 1) {
        splitTracePenalty = 0.24;
        gwErrTraces = t2Err * (1 - splitTracePenalty);
        nd.gateway.diag = 'Tail Sampling split across pods! Enable Gateway Clustering or NGINX consistent_hash for 100% error trace assembly.';
      }
      gwOkTraces = t2Ok * (gw.samplePct / 100);
    }
    const gwInTotal = m2 + l2Useful + l2Debug + t2Err + t2Ok;
    const gwPostFilterTotal = gwMetrics + gwLogs + gwErrTraces + gwOkTraces;

    // Gateway capacity & RAM
    const tailCpuCost = gw.tailSampling ? 1.2 : 1.0;
    const gwCapItems = (gw.replicas * 25000) / (imbalanceMult * tailCpuCost);
    nd.gateway.queueCap = gw.replicas * 3000;
    const gwCardMem = Math.max(0, (gwCardMult - 1) * 0.16) / Math.max(1, gw.replicas * 0.6);
    const gwTailMem = gw.tailSampling ? 0.14 : 0;
    const gwTargetMem = Math.min(1.5, (gwInTotal / Math.max(1, gwCapItems)) * 0.72 + gwCardMem + gwTailMem + (nd.gateway.queue / nd.gateway.queueCap) * 0.45);
    nd.gateway.mem += (gwTargetMem - nd.gateway.mem) * Math.min(1, dt * 4);
    nd.gateway.load = Math.min(1.4, gwInTotal / Math.max(1, gwCapItems));

    let gwDroppedUseful = t2Err * splitTracePenalty;
    let gwOutScale = 1.0;

    if (nd.gateway.oomTimer > 0) {
      nd.gateway.errCode = 'OOMKILL';
      nd.gateway.diag = 'Gateway OOMKilled! Enable memory_limiter, add replicas, or scrub cardinality!';
      gwDroppedUseful += gwMetrics + l2Useful + gwErrTraces + gwOkTraces;
      nd.gateway.errRate = gwInTotal;
      gwOutScale = 0;
    } else if (!gw.memoryLimiter && nd.gateway.mem > 1.04) {
      nd.gateway.oomTimer = 4.5;
      nd.gateway.queue = 0;
      nd.gateway.errCode = 'OOMKILL';
      this._pushAlert('crit', 'alloy-gateway OOMKilled! Enable memory_limiter & scale Gateway pods.');
      this._spawnDropSparks('gateway', 16);
      gwDroppedUseful += gwMetrics + l2Useful + gwErrTraces + gwOkTraces;
      nd.gateway.errRate = gwInTotal;
      gwOutScale = 0;
    } else {
      const demand = gwPostFilterTotal * dt + nd.gateway.queue;
      const flush = Math.min(demand, gwCapItems * 1.08 * dt);
      let rem = demand - flush;
      if (rem > nd.gateway.queueCap) {
        const ovf = (rem - nd.gateway.queueCap) / dt;
        rem = nd.gateway.queueCap;
        const uFrac = (gwMetrics + l2Useful + gwErrTraces + gwOkTraces) / Math.max(1, gwPostFilterTotal);
        gwDroppedUseful += ovf * uFrac;
        nd.gateway.errCode = gw.memoryLimiter ? 'MEM_LIM' : 'Q_FULL';
        nd.gateway.errRate += ovf;
        if (!nd.gateway.diag) nd.gateway.diag = 'Gateway saturated — scale Gateway replicas, enable clustering, or filter noise earlier!';
        if (Math.random() < 0.35) this._spawnDropSparks('gateway', 4);
      }
      nd.gateway.queue = rem;
      gwOutScale = (flush / dt) / Math.max(1, gwPostFilterTotal);
    }

    let m3 = gwMetrics * gwOutScale;
    let l3Useful = l2Useful * gwOutScale;
    let l3Debug = gwDebugLogs * gwOutScale;
    let t3Err = gwErrTraces * gwOutScale;
    let t3Ok = gwOkTraces * gwOutScale;

    // =========================================================================
    // TIER 4B: INGESTING / FORWARDING ALLOYS (WAL, Shards, Retries, Backoff & Jitter!)
    // =========================================================================
    const ing = cfg.ingester;
    if (nd.ingester.oomTimer > 0) nd.ingester.oomTimer = Math.max(0, nd.ingester.oomTimer - dt);

    const ingInTotal = m3 + l3Useful + l3Debug + t3Err + t3Ok;
    nd.ingester.queueCap = ing.walBuffer * 7.5 * Math.max(1, ing.replicas * 0.65);

    // Parallel flush throughput driven by replicas & max_shards
    const shardEff = Math.min(1.4, 0.45 + Math.log2(ing.maxShards) * 0.19);
    const ingCapItems = ing.replicas * 26000 * shardEff;

    // Check LGTM backend pressure BEFORE flushing so WAL absorbs brownouts/429s!
    const activeSeries = Math.round(w.baseSeries * gwCardMult * (m3 > 50 ? 1 : 0.25));
    const activeStreams = Math.round(2400 * gwLogStreamMult * ((l3Useful + l3Debug) > 20 ? 1 : 0.2));
    nd.mimir.activeSeries = activeSeries;
    nd.mimir.brownout = w.mimirBrownout;
    nd.loki.activeStreams = activeStreams;
    nd.loki.brownout = w.lokiBrownout;
    nd.tempo.brownout = w.tempoBrownout;

    // Retry amplification physics!
    const backendTrouble = w.mimirBrownout || w.lokiBrownout || w.tempoBrownout ||
      activeSeries > this.lgtm.mimirMaxSeries || activeStreams > this.lgtm.lokiMaxStreams;

    let targetRetryAmp = 1.0;
    if (ing.retryEnabled && (nd.ingester.queue > nd.ingester.queueCap * 0.12 || backendTrouble)) {
      if (ing.retryBackoff === 'aggressive') {
        targetRetryAmp = ing.retryJitter ? 2.15 : 3.2; // Massive retry storm!
      } else {
        targetRetryAmp = ing.retryJitter ? 1.08 : 1.38; // Clean exponential backoff!
      }
    }
    nd.ingester.retryAmp += (targetRetryAmp - nd.ingester.retryAmp) * Math.min(1, dt * 2.5);
    nd.ingester.retryRps = Math.max(0, Math.round((nd.ingester.retryAmp - 1) * (ingInTotal / 200)));

    if (nd.ingester.retryAmp > 1.75) {
      nd.ingester.errCode = 'R_STORM';
      nd.ingester.diag = `RETRY STORM (×${nd.ingester.retryAmp.toFixed(1)} load)! Switch to Exponential Backoff + enable Jitter & larger WAL buffer.`;
      this._pushAlert('crit', `Retry Storm amplifying Ingester traffic ×${nd.ingester.retryAmp.toFixed(1)}!`);
      if (Math.random() < 0.45) this._spawnRetryArc();
    } else if (nd.ingester.retryAmp > 1.12 && Math.random() < 0.18) {
      this._spawnRetryArc();
    }

    // Ingester RAM & OOM check
    const ingWorkLoad = (ingInTotal * nd.ingester.retryAmp) / Math.max(1, ingCapItems);
    const ingTargetMem = Math.min(1.5, ingWorkLoad * 0.65 + (nd.ingester.queue / Math.max(1, nd.ingester.queueCap)) * 0.25 + (gwCardMult > 2 ? 0.15 : 0));
    nd.ingester.mem += (ingTargetMem - nd.ingester.mem) * Math.min(1, dt * 3.5);
    nd.ingester.load = Math.min(1.4, ingWorkLoad);

    // Compute how much LGTM can actually accept right now (per signal!)
    const mimirCapNow = w.mimirBrownout ? 0 : this.lgtm.mimirMaxRate * (activeSeries > this.lgtm.mimirMaxSeries ? Math.max(0.18, this.lgtm.mimirMaxSeries / activeSeries) : 1.0);
    const logBytesPerItem = 540 * (gw.compression === 'zstd' ? 0.45 : (gw.compression === 'gzip' ? 0.6 : 1.0));
    const lokiCapItemsNow = w.lokiBrownout ? 0 : ((this.lgtm.lokiMaxMbSec * 1024 * 1024) / logBytesPerItem) * (activeStreams > this.lgtm.lokiMaxStreams ? Math.max(0.22, this.lgtm.lokiMaxStreams / activeStreams) : 1.0);
    const tempoCapNow = w.tempoBrownout ? 0 : this.lgtm.tempoMaxSpans;

    let ingDroppedUseful = 0;
    let outM = 0;
    let outLUseful = 0;
    let outLDebug = 0;
    let outTErr = 0;
    let outTOk = 0;

    if (nd.ingester.oomTimer > 0) {
      nd.ingester.errCode = 'OOMKILL';
      nd.ingester.diag = 'Ingester OOMKilled! Enable memory_limiter, fix retry storms, or add replicas.';
      ingDroppedUseful = m3 + l3Useful + t3Err + t3Ok;
      nd.ingester.errRate = ingInTotal;
    } else if (!ing.memoryLimiter && nd.ingester.mem > 1.05) {
      nd.ingester.oomTimer = 4.5;
      nd.ingester.queue *= 0.25; // RAM queue lost, partial WAL survives
      nd.ingester.errCode = 'OOMKILL';
      this._pushAlert('crit', 'alloy-ingester OOMKilled under retry/load pressure!');
      this._spawnDropSparks('ingester', 16);
      ingDroppedUseful = m3 + l3Useful + t3Err + t3Ok;
      nd.ingester.errRate = ingInTotal;
    } else {
      // Total offered to LGTM = inbound + draining WAL (throttled by ingCapItems / retryAmp)
      const walDrainCap = Math.max(0, ingCapItems / Math.max(1, nd.ingester.retryAmp * 0.85));
      const availableTotal = ingInTotal + Math.min(nd.ingester.queue / dt, walDrainCap * 0.75);
      const scaleFromPool = availableTotal / Math.max(1, ingInTotal);

      const tryM = m3 * scaleFromPool;
      const tryLTotal = (l3Useful + l3Debug) * scaleFromPool;
      const tryTTotal = (t3Err + t3Ok) * scaleFromPool;

      // Apply LGTM per-backend ceilings (with retry penalty on distributors during retry storms!)
      const stormPenalty = nd.ingester.retryAmp > 1.6 ? (1 / Math.sqrt(nd.ingester.retryAmp)) : 1.0;
      outM = Math.min(tryM, mimirCapNow * stormPenalty);
      const outL = Math.min(tryLTotal, lokiCapItemsNow * stormPenalty);
      const outT = Math.min(tryTTotal, tempoCapNow * stormPenalty);

      const lFrac = outL / Math.max(1, tryLTotal);
      outLUseful = l3Useful * scaleFromPool * lFrac;
      outLDebug = l3Debug * scaleFromPool * lFrac;

      const tFrac = outT / Math.max(1, tryTTotal);
      outTErr = t3Err * scaleFromPool * tFrac;
      outTOk = t3Ok * scaleFromPool * tFrac;

      const acceptedTotal = outM + outL + outT;
      const rejectedTotal = Math.max(0, availableTotal - acceptedTotal);

      // Update WAL queue: if retryEnabled, rejected items stay in WAL up to walBuffer; if retry OFF, rejected items drop immediately!
      if (ing.retryEnabled) {
        let nextQ = nd.ingester.queue + (ingInTotal - acceptedTotal) * dt;
        if (nextQ < 0) nextQ = 0;
        if (nextQ > nd.ingester.queueCap) {
          const ovf = (nextQ - nd.ingester.queueCap) / dt;
          nextQ = nd.ingester.queueCap;
          const uFrac = (m3 + l3Useful + t3Err + t3Ok) / Math.max(1, ingInTotal);
          ingDroppedUseful += ovf * uFrac;
          nd.ingester.errCode = 'WAL_FULL';
          nd.ingester.errRate += ovf;
          if (!nd.ingester.diag) nd.ingester.diag = 'WAL Buffer FULL — increase WAL Buffer size, raise max_shards, or fix LGTM bottleneck!';
          if (Math.random() < 0.4) this._spawnDropSparks('ingester', 5);
        }
        nd.ingester.queue = nextQ;
      } else {
        nd.ingester.queue = Math.max(0, nd.ingester.queue - ingCapItems * 0.5 * dt);
        const uFrac = (m3 + l3Useful + t3Err + t3Ok) / Math.max(1, ingInTotal);
        ingDroppedUseful += rejectedTotal * uFrac;
        if (rejectedTotal > 200) {
          nd.ingester.errCode = 'NO_RETRY';
          nd.ingester.errRate += rejectedTotal;
          nd.ingester.diag = 'Retries disabled — every 503/429 rejection is immediately dropped! Enable retry_on_failure.';
        }
      }

      // Per-LGTM Backend health diagnostics
      nd.mimir.load = Math.min(1.4, Math.max(tryM / Math.max(1, this.lgtm.mimirMaxRate), activeSeries / Math.max(1, this.lgtm.mimirMaxSeries)));
      if (w.mimirBrownout) {
        nd.mimir.errCode = '503';
        nd.mimir.diag = 'Mimir distributor 503 brownout! Rely on Ingester WAL + Exponential Backoff + Jitter to buffer cleanly.';
      } else if (activeSeries > this.lgtm.mimirMaxSeries) {
        nd.mimir.errCode = 'CARD!';
        nd.mimir.errRate = Math.max(0, tryM - outM);
        nd.mimir.diag = `429 max_global_series_per_user (${(activeSeries / 1000).toFixed(0)}k > ${(this.lgtm.mimirMaxSeries / 1000).toFixed(0)}k)! Drop high-cardinality labels in Collector or Gateway.`;
        if (Math.random() < 0.35) this._spawnDropSparks('mimir', 4);
      } else if (tryM > mimirCapNow + 200) {
        nd.mimir.errCode = '429';
        nd.mimir.errRate = tryM - outM;
        nd.mimir.diag = 'Mimir ingestion_rate limit hit! Increase scrape_interval or drop noisy metrics.';
      }

      const lokiMbSec = (tryLTotal * logBytesPerItem) / (1024 * 1024);
      nd.loki.load = Math.min(1.4, Math.max(lokiMbSec / Math.max(1, this.lgtm.lokiMaxMbSec), activeStreams / Math.max(1, this.lgtm.lokiMaxStreams)));
      if (w.lokiBrownout) {
        nd.loki.errCode = '503';
        nd.loki.diag = 'Loki distributor 503 brownout! Buffered in Ingester WAL if retries & WAL are properly sized.';
      } else if (activeStreams > this.lgtm.lokiMaxStreams) {
        nd.loki.errCode = 'STREAMS';
        nd.loki.errRate = Math.max(0, tryLTotal - outL);
        nd.loki.diag = `Loki 429 max_streams (${(activeStreams / 1000).toFixed(1)}k > ${(this.lgtm.lokiMaxStreams / 1000).toFixed(0)}k)! Scrub request_uuid labels via relabel.`;
        if (Math.random() < 0.35) this._spawnDropSparks('loki', 4);
      } else if (tryLTotal > lokiCapItemsNow + 150) {
        nd.loki.errCode = '429';
        nd.loki.errRate = tryLTotal - outL;
        nd.loki.diag = `Loki MB/s limit hit (${lokiMbSec.toFixed(1)} > ${this.lgtm.lokiMaxMbSec} MB/s)! Filter DEBUG logs at Collector & enable zstd.`;
        if (Math.random() < 0.35) this._spawnDropSparks('loki', 4);
      }

      nd.tempo.spansSec = Math.round(outT);
      nd.tempo.load = Math.min(1.4, tryTTotal / Math.max(1, this.lgtm.tempoMaxSpans));
      if (w.tempoBrownout) {
        nd.tempo.errCode = '503';
        nd.tempo.diag = 'Tempo distributor 503 brownout!';
      } else if (tryTTotal > tempoCapNow + 150) {
        nd.tempo.errCode = '429';
        nd.tempo.errRate = tryTTotal - outT;
        nd.tempo.diag = `Tempo span ceiling hit (${(tryTTotal / 1000).toFixed(1)}k > ${(this.lgtm.tempoMaxSpans / 1000).toFixed(0)}k spans/s)! Enable Gateway Tail Sampling!`;
        if (Math.random() < 0.35) this._spawnDropSparks('tempo', 4);
      }
    }

    // =========================================================================
    // TIER 5: GRAFANA SLO, VISIBILITY & LATENCY SCORING
    // =========================================================================
    // Intentional Tail Sampling of healthy 2xx traces is NOT counted as a drop — only unintended drops & lost error traces!
    const expectedHealthyTraces = gw.tailSampling ? rawOkTraces * (gw.samplePct / 100) : rawOkTraces;
    const expectedUsefulTarget = (col.dropHighCard || gw.dropHighCard ? w.metrics * 0.92 : w.metrics) + rawUsefulLogs + rawErrorTraces + expectedHealthyTraces;
    const usefulDelivered = Math.min(expectedUsefulTarget, outM + outLUseful + outTErr + outTOk);
    const totalDroppedUseful = colDroppedUseful + ngxDroppedUseful + gwDroppedUseful + ingDroppedUseful;

    // During a brownout, items safely sitting inside WAL are BUFFERED (not dropped!) — small latency bump, zero drop!
    const walBufferedPct = nd.ingester.queue / Math.max(1, nd.ingester.queueCap);
    const dropPct = Math.min(100, (totalDroppedUseful / Math.max(1, expectedUsefulTarget)) * 100);
    const errVisPct = Math.min(100, (outTErr / Math.max(1, rawErrorTraces)) * 100);
    const freshnessPenalty = col.scrapeInterval >= 60 ? 5 : 0;
    const latencyMs = Math.round(
      35 +
      col.batchTimeoutMs * 0.22 +
      (nd.collector.queue / Math.max(1, nd.collector.queueCap)) * 900 +
      (nd.gateway.queue / Math.max(1, nd.gateway.queueCap)) * 1400 +
      walBufferedPct * 2600 +
      (nd.ingester.retryAmp - 1) * 900
    );
    const latencyPenalty = latencyMs > 3200 ? Math.min(12, (latencyMs - 3200) / 350) : 0;
    const budgetPenalty = overBudget ? Math.min(15, (cost - this.scenario.budget) * 0.12) : 0;

    // Smooth live SLO (weighted blend: 65% zero-drop useful delivery, 35% error-trace visibility - penalties)
    const deliveryComponent = w.mimirBrownout || w.lokiBrownout
      ? Math.max(0, 100 - dropPct * 1.15) // During brownout, buffering in WAL keeps SLO green!
      : Math.min(100, (usefulDelivered / Math.max(1, expectedUsefulTarget)) * 100);
    const errComponent = w.tempoBrownout ? 98 : errVisPct;
    const rawSlo = Math.max(0, Math.min(100, deliveryComponent * 0.68 + errComponent * 0.32 - freshnessPenalty - latencyPenalty - budgetPenalty));
    this.metrics.slo += (rawSlo - this.metrics.slo) * Math.min(1, dt * 2.2);

    // Update node health badges
    for (const k of ['collector', 'nginx', 'gateway', 'ingester', 'mimir', 'loki', 'tempo']) {
      const n = nd[k];
      if (n.oomTimer > 0 || n.errCode === '413' || n.errCode === 'R_STORM' || n.errCode === 'WAL_FULL' || n.errCode === 'CARD!' || n.errCode === '503') {
        n.health = 'crit';
      } else if (n.errCode || n.load > 0.88 || n.mem > 0.86 || (n.queueCap > 10 && n.queue / n.queueCap > 0.72)) {
        n.health = 'warn';
      } else {
        n.health = 'ok';
      }
    }
    nd.grafana.slo = this.metrics.slo;
    nd.grafana.errVis = errVisPct;
    nd.grafana.health = this.metrics.slo >= 92 ? 'ok' : (this.metrics.slo >= 78 ? 'warn' : 'crit');
    nd.grafana.diag = overBudget
      ? `Over infra budget ($${cost} > $${this.scenario.budget})! Trim unused replicas or filter earlier.`
      : (this.metrics.slo >= 95 ? 'All LGTM dashboards & alerts healthy!' : 'SLO degraded — inspect red/amber pipeline tiers.');

    // Sync metrics snapshot
    Object.assign(this.metrics, {
      inMetrics: Math.round(w.metrics),
      inLogs: Math.round(w.logs),
      inTraces: Math.round(w.traces),
      outMetrics: Math.round(outM),
      outLogs: Math.round(outLUseful + outLDebug),
      outTraces: Math.round(outTErr + outTOk),
      usefulIn: Math.round(rawUsefulTotal),
      usefulOut: Math.round(usefulDelivered),
      usefulDropped: Math.round(totalDroppedUseful),
      dropPct,
      errVis: errVisPct,
      latencyMs,
      activeSeries,
      activeStreams,
      batchPayloadMb,
      nginxRps: Math.round(incomingRps),
      retryRps: nd.ingester.retryRps,
      cost,
      budget: this.scenario.budget,
      activeEventLabel: w.activeLabel,
    });

    // Record Grafana Sparkline history every 0.5s
    this.histAcc += dt;
    if (this.histAcc >= 0.5) {
      this.histAcc -= 0.5;
      const pushH = (arr, v) => { arr.push(v); if (arr.length > HISTORY_LEN) arr.shift(); };
      pushH(this.history.ingest, Math.round(outM + outLUseful + outLDebug + outTErr + outTOk));
      pushH(this.history.drops, Math.round(totalDroppedUseful));
      pushH(this.history.series, activeSeries);
      pushH(this.history.walPct, Math.round(walBufferedPct * 100));
      pushH(this.history.latency, latencyMs);
      pushH(this.history.slo, Math.round(this.metrics.slo));
    }

    // Spawn animated telemetry packets across links
    this._emitFlowPackets(dt, {
      m1, l1: l1Useful + l1Debug, t1: t1Err + t1Ok,
      m2, l2: l2Useful + l2Debug, t2: t2Err + t2Ok,
      m3, l3: l3Useful + l3Debug, t3: t3Err + t3Ok,
      outM, outL: outLUseful + outLDebug, outT: outTErr + outTOk,
    });

    // Scenario Victory / Endless Shift Progression!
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
      const targetOk = this.metrics.slo >= this.scenario.targetSlo &&
        dropPct <= this.scenario.targetDropMax &&
        !overBudget &&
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

  _emitFlowPackets(dt, f) {
    if (this.packets.length > 140) return;
    const tryAdd = (from, to, kind, rate) => {
      if (rate < 120) return;
      const prob = Math.min(0.65, (rate / 16000) * dt * 22);
      if (Math.random() < prob) {
        this.packets.push({
          from,
          to,
          kind, // 'm' | 'l' | 't'
          t: 0,
          speed: 0.72 + Math.random() * 0.35,
          lane: (Math.random() - 0.5) * 14,
        });
      }
    };
    tryAdd('workload', 'collector', 'm', f.m1);
    tryAdd('workload', 'collector', 'l', f.l1);
    tryAdd('workload', 'collector', 't', f.t1);

    tryAdd('collector', 'nginx', 'm', f.m1);
    tryAdd('collector', 'nginx', 'l', f.l1);
    tryAdd('collector', 'nginx', 't', f.t1);

    tryAdd('nginx', 'gateway', 'm', f.m2);
    tryAdd('nginx', 'gateway', 'l', f.l2);
    tryAdd('nginx', 'gateway', 't', f.t2);

    tryAdd('gateway', 'ingester', 'm', f.m3);
    tryAdd('gateway', 'ingester', 'l', f.l3);
    tryAdd('gateway', 'ingester', 't', f.t3);

    tryAdd('ingester', 'mimir', 'm', f.outM);
    tryAdd('ingester', 'loki', 'l', f.outL);
    tryAdd('ingester', 'tempo', 't', f.outT);

    if (f.outM + f.outL + f.outT > 500 && Math.random() < dt * 7) {
      const src = ['mimir', 'loki', 'tempo'][Math.floor(Math.random() * 3)];
      tryAdd(src, 'grafana', src === 'mimir' ? 'm' : (src === 'loki' ? 'l' : 't'), 12000);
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

  // Generate authentic Grafana Alloy River / nginx.conf config snippet for the selected tier!
  generateConfigSnippet(nodeId) {
    const c = this.cfg;
    if (nodeId === 'collector') {
      return `// alloy-collector (replicas: ${c.collector.replicas})
prometheus.scrape "k8s_pods" {
  scrape_interval = "${c.collector.scrapeInterval}s"
  forward_to      = [${c.collector.dropHighCard ? 'prometheus.relabel.card_guard.receiver' : 'otelcol.receiver.prometheus.edge.receiver'}]
}${c.collector.dropHighCard ? `

prometheus.relabel "card_guard" {
  rule {
    action = "labeldrop"
    regex  = "(user_id|request_uuid|pod_ip)"
  }
  forward_to = [otelcol.receiver.prometheus.edge.receiver]
}` : ''}${c.collector.dropDebugLogs ? `

otelcol.processor.filter "drop_debug" {
  logs { log_record = ["severity_text == \\"DEBUG\\""] }
  output { logs = [otelcol.processor.batch.edge.input] }
}` : ''}${c.collector.memoryLimiter ? `

otelcol.processor.memory_limiter "edge" {
  check_interval = "1s"
  limit          = "512MiB"
  spike_limit    = "128MiB"
}` : '\n// WARNING: memory_limiter DISABLED (OOMKill risk!)'}

otelcol.processor.batch "edge" {
  send_batch_size = ${c.collector.batchSize}
  timeout         = "${c.collector.batchTimeoutMs}ms"
  output { metrics = [otelcol.exporter.otlphttp.nginx.input] }
}

otelcol.exporter.otlphttp "nginx" {
  client {
    endpoint    = "https://nginx-otel.internal:443"
    compression = "${c.collector.compression}"
  }
  sending_queue {
    enabled    = true
    queue_size = ${c.collector.queueSize}${c.collector.walEnabled ? '\n    storage    = otelcol.storage.file.wal.handler' : ''}
  }
}`;
    }

    if (nodeId === 'nginx') {
      return `# /etc/nginx/conf.d/alloy-gateway.conf
worker_processes ${c.nginx.workers};

upstream alloy_gateway {
  ${c.nginx.lbAlgo === 'consistent_hash' ? 'hash $http_x_trace_id consistent;' : (c.nginx.lbAlgo === 'least_conn' ? 'least_conn;' : '# default round_robin')}
  server alloy-gw-0:4318;
  server alloy-gw-1:4318;
  ${c.nginx.keepalive ? 'keepalive 128;' : '# WARNING: keepalive disabled (502 port risk!)'}
}
${c.nginx.rateLimitRps > 0 ? `limit_req_zone $binary_remote_addr zone=otlp:10m rate=${c.nginx.rateLimitRps}r/s;\n` : ''}
server {
  listen 443 ssl http2;
  client_max_body_size ${c.nginx.clientMaxBodyMb}m;

  location /v1/ {
    ${c.nginx.rateLimitRps > 0 ? `limit_req zone=otlp burst=${c.nginx.burst} nodelay;` : '# rate limit disabled'}
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_read_timeout ${c.nginx.proxyReadTimeoutS}s;
    proxy_pass http://alloy_gateway;
  }
}`;
    }

    if (nodeId === 'gateway') {
      return `// alloy-gateway (replicas: ${c.gateway.replicas}, cluster=${c.gateway.clustering})
// flags: ${c.gateway.clustering ? '--cluster.enabled=true' : '--cluster.enabled=false'}
${c.gateway.memoryLimiter ? `
otelcol.processor.memory_limiter "gw" {
  limit       = "1024MiB"
  spike_limit = "256MiB"
}` : '// WARNING: memory_limiter DISABLED!'}${c.gateway.dropHighCard ? `

prometheus.relabel "gw_card_guard" {
  rule {
    action = "labeldrop"
    regex  = "(user_id|request_uuid|pod_ip)"
  }
}` : ''}${c.gateway.tailSampling ? `

otelcol.processor.tail_sampling "tempo_guard" {
  decision_wait = "5s"
  policy { name = "errors", type = "status_code", status_code { status_codes = ["ERROR"] } }
  policy { name = "slow",   type = "latency",     latency { threshold_ms = 500 } }
  policy { name = "ok_2xx", type = "probabilistic", probabilistic { sampling_percentage = ${c.gateway.samplePct} } }
}` : '\n// tail_sampling disabled (forwarding 100% spans)'}

otelcol.processor.batch "gw" {
  send_batch_size = ${c.gateway.batchSize}
}

otelcol.exporter.otlp "to_ingester" {
  client { compression = "${c.gateway.compression}" }
}`;
    }

    if (nodeId === 'ingester') {
      return `// alloy-ingester (replicas: ${c.ingester.replicas})
prometheus.remote_write "mimir" {
  endpoint {
    url = "http://mimir-distributor:8080/api/v1/push"
    queue_config {
      capacity             = ${c.ingester.walBuffer}
      max_shards           = ${c.ingester.maxShards}
      min_backoff          = "${c.ingester.retryBackoff === 'aggressive' ? '250ms' : '1s'}"
      max_backoff          = "${c.ingester.retryBackoff === 'aggressive' ? '500ms' : '30s'}"
      retry_on_http_429    = ${c.ingester.retryEnabled}
    }
  }
  wal { truncate_frequency = "30m" }
}

otelcol.exporter.otlphttp "loki_tempo" {
  retry_on_failure {
    enabled          = ${c.ingester.retryEnabled}
    initial_interval = "${c.ingester.retryBackoff === 'aggressive' ? '0.3s' : '2s'}"
    max_interval     = "${c.ingester.retryBackoff === 'aggressive' ? '0.6s' : '30s'}"
    randomization_factor = ${c.ingester.retryJitter ? '0.5' : '0.0'}
  }
}`;
    }

    return `// Grafana LGTM Backend Limits (Active Tenant)
// Mimir : max_ingestion_rate = ${(this.lgtm.mimirMaxRate / 1000).toFixed(0)}k/s, max_global_series = ${(this.lgtm.mimirMaxSeries / 1000).toFixed(0)}k
// Loki  : ingestion_rate_mb  = ${this.lgtm.lokiMaxMbSec} MB/s, max_streams = ${(this.lgtm.lokiMaxStreams / 1000).toFixed(0)}k
// Tempo : max_spans_per_sec  = ${(this.lgtm.tempoMaxSpans / 1000).toFixed(0)}k/s
// Grafana SLO: ${this.metrics.slo.toFixed(1)}% · Error Trace Visibility: ${this.metrics.errVis.toFixed(0)}%`;
  }
}
