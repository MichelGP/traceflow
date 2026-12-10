// Realistic Discrete-Time Zabbix 7.0 LTS & Zabbix 8.0 LTS Pipeline Physics Engine (10 Hz).
// Simulates NVPS, Zabbix 7.0 Async Pollers & Hybrid Proxy Buffer, Unreachable Poller Lockups,
// Config Cache & Config Syncer, Preprocessing Queue & Discard Unchanged, History Cache,
// Value Cache Low-Memory Mode, DB Syncer starvation vs lock contention, PostgreSQL with/without
// TimescaleDB (Housekeeper lock cliffs vs drop_chunks), Zabbix 8.0 ClickHouse APM/OTLP,
// Zabbix 8.0 CEP Cause/Symptom Suppression, and PostgreSQL Native Multi-Host DBHost Failover.

import { cloneConfig, cloneWorkload, cloneTopology, DEFAULT_LIMITS, LAB_PRESETS, TOPOLOGY_PRESETS } from './scenarios.js';
import { generateConfigSnippet as genCfg, generateWirePayload as genWire } from './configgen.js';
import { parseAndApplyConfig } from './configparser.js';

const HISTORY_LEN = 120; // 60s at 2Hz

export class ZabbixPipelineSim {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.scenario = null;
    this.cfg = cloneConfig();
    this.limits = { ...DEFAULT_LIMITS };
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
      unreachable: 0,
      housekeeper: 0,
      wanDrop: 0,
      lldSpike: 0,
      dbFailover: 0,
      alertStorm: 0,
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
    this.lockArcs = [];
    this.history = {
      nvps: [],
      hcPct: [],
      queue: [],
      dbIops: [],
      slo: [],
    };
    this.nodes = this._makeNodes();
    this.metrics = this._makeEmptyMetrics();
  }

  _makeNodes() {
    return {
      workload:  { id: 'workload',  health: 'ok', load: 0, errCode: '', diag: '' },
      proxy:     { id: 'proxy',     health: 'ok', load: 0, pollerBusy: 0, bufFrac: 0, bufUsedMb: 0, bufLimitMb: 256, bufQueue: 0, bufCap: 30000, errCode: '', diag: '' },
      preproc:   { id: 'preproc',   health: 'ok', load: 0, trapBusy: 0, prepBusy: 0, cfgFrac: 0, cfgUsedMb: 40, cfgLimitMb: 256, prepQueue: 0, errCode: '', diag: '' },
      syncer:    { id: 'syncer',    health: 'ok', load: 0, hcFrac: 0, hcUsedMb: 0, hcLimitMb: 256, hcQueue: 0, vcFrac: 0, vcUsedMb: 40, vcLimitMb: 256, vcLowMem: false, syncerLoads: [0, 0, 0, 0], lockContention: false, errCode: '', diag: '' },
      db:        { id: 'db',        health: 'ok', load: 0, iopsPct: 0, hkLock: false, primaryDown: false, errCode: '', diag: '' },
      historydb: { id: 'historydb', health: 'ok', load: 0, errCode: '', diag: '' },
      valcache:  { id: 'valcache',  health: 'ok', load: 0, hitPct: 100, lowMem: false, errCode: '', diag: '' },
      queue:     { id: 'queue',     health: 'ok', load: 0, total: 0, q10s: 0, q1m: 0, q10m: 0, qAgent: 0, qPoller: 0, qProxyWan: 0, overdueSec: 0, errCode: '', diag: '' },
      alerts:    { id: 'alerts',    health: 'ok', load: 0, backlog: 0, errCode: '', diag: '' },
      webui:     { id: 'webui',     health: 'ok', load: 0, slo: 100, errCode: '', diag: '' },
    };
  }

  _makeEmptyMetrics() {
    return {
      inNvps: 0, outNvps: 0,
      inOtlp: 0, outOtlp: 0,
      dropPct: 0, slo: 100,
      pollerBusyPct: 0,
      hcPct: 0, vcHitPct: 100,
      preprocQueue: 0,
      queueItems: 0, queue10s: 0, queue1m: 0, queue10m: 0,
      queueAgent: 0, queuePoller: 0, queueProxyWan: 0,
      alertBacklog: 0,
      dbIopsPct: 0, dbLatencyMs: 8,
      cost: 0, budget: 350,
      activeEventLabel: '',
    };
  }

  loadScenario(sc) {
    this.scenario = sc;
    this.cfg = cloneConfig(sc.configOverrides);
    this.limits = { ...DEFAULT_LIMITS, ...(sc.limits || {}) };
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
    this.manualChaos = { unreachable: 0, housekeeper: 0, wanDrop: 0, lldSpike: 0, dbFailover: 0, alertStorm: 0 };
    this.alerts = [];
    this.packets = [];
    this.sparks = [];
    this.lockArcs = [];
    this.nodes = this._makeNodes();
    this.metrics = this._makeEmptyMetrics();
    this.history = { nvps: [], hcPct: [], queue: [], dbIops: [], slo: [] };
    for (let i = 0; i < 24; i++) {
      this.history.nvps.push(0);
      this.history.hcPct.push(0);
      this.history.queue.push(0);
      this.history.dbIops.push(0);
      this.history.slo.push(100);
    }
    this._pushAlert('info', `${this.scenario?.code || 'LAB'}: Zabbix 7.0/8.0 LTS pipeline live. Inspect tiers, switch DB engines, or import zabbix_server.conf.`);
  }

  getActiveChain() {
    const chain = ['workload'];
    for (const k of ['proxy', 'preproc', 'syncer', 'db']) {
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
      if (p.config.proxy) Object.assign(this.cfg.proxy, p.config.proxy);
      if (p.config.preproc) Object.assign(this.cfg.preproc, p.config.preproc);
      if (p.config.syncer) Object.assign(this.cfg.syncer, p.config.syncer);
      if (p.config.db) Object.assign(this.cfg.db, p.config.db);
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
    if (preset.limits) Object.assign(this.limits, preset.limits);
    if (preset.config) {
      if (preset.config.proxy) Object.assign(this.cfg.proxy, preset.config.proxy);
      if (preset.config.preproc) Object.assign(this.cfg.preproc, preset.config.preproc);
      if (preset.config.syncer) Object.assign(this.cfg.syncer, preset.config.syncer);
      if (preset.config.db) Object.assign(this.cfg.db, preset.config.db);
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
        `Imported ${res.format} (${res.applied.length} settings, ${res.warnings.length} warnings).`
      );
    }
    return res;
  }

  computeCost() {
    const c = this.cfg;
    const t = this.topology;
    let cost = 0;
    if (t.proxy) {
      const bufCost = { 64: 0, 256: 6, 1024: 18, 2048: 32 }[c.proxy.bufferMb] ?? 6;
      cost += c.proxy.replicas * 25 + bufCost + (c.proxy.bufferMode === 'hybrid' ? 5 : 0) + (c.proxy.edgePreproc ? 15 : 0) + (c.proxy.apmCollector ? 10 : 0);
    }
    if (t.preproc) {
      const cfgCost = { 64: 0, 256: 6, 1024: 18, 2048: 32 }[c.preproc.configCacheMb] ?? 6;
      cost += cfgCost + (c.preproc.haStandby ? 30 : 0) + (c.preproc.preprocessors >= 16 ? 12 : 0) + (c.preproc.trappers >= 25 ? 8 : 0);
    }
    if (t.syncer) {
      const hcCost = { 64: 0, 256: 8, 1024: 20, 2048: 36 }[c.syncer.historyCacheMb] ?? 8;
      const vcCost = { 16: 0, 64: 6, 256: 14, 1024: 28 }[c.syncer.valueCacheMb] ?? 14;
      cost += hcCost + vcCost + (c.syncer.dbSyncers >= 16 ? 12 : 0);
    }
    if (t.db) {
      const bpCost = { 1: 0, 4: 12, 8: 26, 16: 48 }[c.db.bufferPoolGb] ?? 12;
      const engCost = c.db.engine === 'clickhouse' ? 42 : (c.db.engine === 'timescaledb' ? 18 : 0);
      cost += c.db.iopsTier * 30 + bpCost + engCost + (c.db.multiHostHa ? 22 : 0);
    }
    return cost;
  }

  triggerChaos(kind) {
    if (!this.scenario?.sandbox) return;
    if (kind === 'clear') {
      for (const k of Object.keys(this.manualChaos)) this.manualChaos[k] = 0;
      this.limits.wanDrop = false;
      this.limits.housekeeperActive = false;
      this.limits.dbPrimaryDown = false;
      this.limits.addedDbLatencyMs = 0;
      this.labWorkload.alertStorm = false;
      this._pushAlert('ok', 'Zabbix sandbox chaos & DB faults cleared.');
      return;
    }
    this.manualChaos[kind] = 16;
    const labels = {
      unreachable: 'Injected 22% Unreachable Switch Flap (16s)',
      housekeeper: 'Injected Hourly Housekeeper DELETE Sweep (16s)',
      wanDrop: 'Injected Branch WAN Link Drop (16s)',
      lldSpike: 'Injected K8s LLD Discovery Explosion x7 (16s)',
      dbFailover: 'Injected PostgreSQL Primary Crash (16s)',
      alertStorm: 'Injected Core Router Outage Alert Storm (16s)',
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

    this.simAcc += dt;
    const STEP = 0.1;
    let guard = 0;
    while (this.simAcc >= STEP && guard < 5) {
      this.simAcc -= STEP;
      this._simTick(STEP);
      guard++;
    }
  }

  _activeWorkload() {
    const w = this.labWorkload;
    let mult = 1.0;
    let otlpMult = 1.0;
    let unreachablePct = w.unreachablePct;
    let depJsonKb = w.depJsonKb;
    let lldMult = w.lldMult;
    let triggerWindowH = w.triggerWindowH;
    let alertStorm = !!w.alertStorm;
    let wanDrop = !!this.limits.wanDrop;
    let housekeeperActive = !!this.limits.housekeeperActive;
    let dbPrimaryDown = !!this.limits.dbPrimaryDown;
    const activeLabels = [];

    for (const ev of (w.events || [])) {
      if (this.time >= ev.at && this.time <= ev.at + ev.dur) {
        if (ev.mult) mult *= ev.mult;
        if (ev.otlpMult) otlpMult *= ev.otlpMult;
        if (ev.unreachablePct !== undefined) unreachablePct = Math.max(unreachablePct, ev.unreachablePct);
        if (ev.depJsonKb) depJsonKb = Math.max(depJsonKb, ev.depJsonKb);
        if (ev.lldMult) lldMult = Math.max(lldMult, ev.lldMult);
        if (ev.triggerWindowH) triggerWindowH = Math.max(triggerWindowH, ev.triggerWindowH);
        if (ev.alertStorm) alertStorm = true;
        if (ev.wanDrop) wanDrop = true;
        if (ev.housekeeperActive) housekeeperActive = true;
        if (ev.dbPrimaryDown) dbPrimaryDown = true;
        if (ev.label) activeLabels.push(ev.label);
      }
    }

    if (this.manualChaos.unreachable > 0) { unreachablePct = Math.max(unreachablePct, 0.22); activeLabels.push('Unreachable Flap (22%)'); }
    if (this.manualChaos.housekeeper > 0) { housekeeperActive = true; activeLabels.push('Housekeeper DELETE Sweep'); }
    if (this.manualChaos.wanDrop > 0) { wanDrop = true; activeLabels.push('WAN Link Drop'); }
    if (this.manualChaos.lldSpike > 0) { lldMult = Math.max(lldMult, 7.5); activeLabels.push('LLD Explosion (x7.5)'); }
    if (this.manualChaos.dbFailover > 0) { dbPrimaryDown = true; activeLabels.push('PG Primary Crash'); }
    if (this.manualChaos.alertStorm > 0) { alertStorm = true; activeLabels.push('Core Router Alert Storm'); }

    if (this.endlessChaos && this.endlessChaos.left > 0) {
      const ec = this.endlessChaos;
      if (ec.mult) mult *= ec.mult;
      if (ec.unreachablePct) unreachablePct = Math.max(unreachablePct, ec.unreachablePct);
      if (ec.lldMult) lldMult = Math.max(lldMult, ec.lldMult);
      if (ec.wanDrop) wanDrop = true;
      if (ec.dbPrimaryDown) dbPrimaryDown = true;
      if (ec.alertStorm) alertStorm = true;
      if (ec.otlpMult) otlpMult *= ec.otlpMult;
      activeLabels.push(ec.label);
    }

    let wave = 1.0;
    if (w.pattern === 'sine') wave = 1 + Math.sin(this.time * 0.7) * 0.10;
    else if (w.pattern === 'burst') wave = (this.time % 9) < 2.4 ? 1.45 : 0.90;
    else if (w.pattern === 'flash') wave = (this.time % 14) < 4.0 ? 1.85 : 0.92;

    const baseNvps = ((w.hosts * w.itemsPerHost) / Math.max(5, w.avgIntervalS)) * mult * wave;
    const inOtlp = (w.otlpRate || 0) * otlpMult * wave;

    return {
      hosts: w.hosts,
      itemsPerHost: w.itemsPerHost,
      avgIntervalS: w.avgIntervalS,
      nvps: baseNvps,
      agentNvps: baseNvps * (w.agentRatio ?? 0.55),
      snmpNvps: baseNvps * (w.snmpRatio ?? 0.25),
      httpDepNvps: baseNvps * (w.httpDepRatio ?? 0.20),
      agentRatio: w.agentRatio ?? 0.55,
      snmpRatio: w.snmpRatio ?? 0.25,
      httpDepRatio: w.httpDepRatio ?? 0.20,
      unreachablePct,
      snmpBulk: !!w.snmpBulk,
      activeAgents: !!w.activeAgents,
      depJsonKb,
      lldMult,
      triggerWindowH,
      inOtlp,
      alertStorm,
      wanDrop,
      housekeeperActive,
      dbPrimaryDown,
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
          { label: 'Branch Switch Flap (22% Unreachable)', unreachablePct: 0.22, left: 14 },
          { label: 'WAN Link Drop (Proxy Buffer Test)', wanDrop: true, left: 12 },
          { label: 'K8s LLD Discovery Surge (x7.0)', lldMult: 7.0, left: 15 },
          { label: 'PostgreSQL Primary Crash', dbPrimaryDown: true, left: 12 },
          { label: 'Core Router Outage Alert Storm', alertStorm: true, left: 15 },
          { label: 'Zabbix 8.0 OTLP Surge (x3.5)', otlpMult: 3.5, mult: 1.35, left: 14 },
        ];
        this.endlessChaos = { ...pool[(this.endlessWave - 1) % pool.length] };
        this._pushAlert('warn', `WAVE ${this.endlessWave}: ${this.endlessChaos.label}`);
        this.endlessWave++;
      }
    }

    const w = this._activeWorkload();
    const c = this.cfg;
    const topo = this.topology;
    const nd = this.nodes;
    const cost = this.computeCost();
    const overBudget = !this.scenario.sandbox && cost > this.scenario.budget;

    for (const k of Object.keys(nd)) {
      nd[k].errCode = '';
      nd[k].diag = '';
    }

    // =========================================================================
    // TIER 0: MONITORED ESTATE (Hosts, NVPS & OTLP)
    // =========================================================================
    nd.workload.load = Math.min(1, (w.nvps + w.inOtlp * 0.4) / 18000);
    nd.workload.diag = w.activeLabel || `${w.hosts} hosts · ${Math.round(w.nvps).toLocaleString()} NVPS · ${Math.round(w.inOtlp).toLocaleString()} OTLP/s`;

    // =========================================================================
    // TIER 1: ZABBIX PROXY GROUP (7.0 Async Pollers & Hybrid Buffer + 8.0 APM OTLP)
    // =========================================================================
    const px = c.proxy;
    let nvpsAfterProxy = w.nvps;
    let otlpAfterProxy = 0;
    let proxyDroppedNvps = 0;
    let proxyDroppedOtlp = 0;
    let pollerDelayedItems = 0;
    let pollerBusyFrac = 0;

    // Require APM in ZBX-10 / ZBX-12 (any non-sandbox incident with high OTLP!)
    const requireApm = !this.scenario.sandbox && w.inOtlp > 500;
    const apmDisabledIntentionally = topo.proxy && !px.apmCollector && !requireApm;

    // Scheduled item share eligible for Zabbix Queue (Dependent & Trapper items never enter Queue!)
    const activeAgentShare = w.activeAgents ? (w.agentRatio ?? 0.55) : 0;
    const polledItemShare = (w.activeAgents ? 0 : (w.agentRatio ?? 0.55)) + (w.snmpRatio ?? 0.25) + (w.httpDepRatio ?? 0.20) * 0.25;
    const scheduledItemsTotal = Math.round(w.hosts * w.itemsPerHost * Math.min(1, activeAgentShare + polledItemShare));
    // Active Agents that are down/unreachable do NOT occupy pollers - their checks go straight to Zabbix Queue!
    const downActiveAgentItems = w.activeAgents
      ? Math.round(w.hosts * Math.max(0, w.unreachablePct - 0.02) * w.itemsPerHost * (w.agentRatio ?? 0.55) * 0.55)
      : 0;

    if (!topo.proxy) {
      nd.proxy.load = 0;
      nd.proxy.pollerBusy = 0;
      nd.proxy.bufFrac = 0;
      nd.proxy.bufUsedMb = 0;
      nd.proxy.bufLimitMb = px.bufferMb;
      nd.proxy.bufQueue = 0;
      nd.proxy.diag = 'Proxy tier BYPASSED - Zabbix Server polls all hosts directly (no remote WAN buffer).';
      // Direct server polling suffers extra load when estate is large!
      const directCap = c.preproc.trappers * 160 + c.preproc.preprocessors * 180;
      pollerBusyFrac = Math.min(1.4, (w.nvps * (1 + w.unreachablePct * 2.5)) / Math.max(1, directCap));
      if (pollerBusyFrac > 1.0) {
        const pass = 1 / pollerBusyFrac;
        proxyDroppedNvps = w.nvps * (1 - pass) * 0.45;
        nvpsAfterProxy = w.nvps - proxyDroppedNvps;
        pollerDelayedItems = Math.round(w.hosts * w.itemsPerHost * polledItemShare * (1 - pass));
      }
      otlpAfterProxy = w.inOtlp * (c.db.engine === 'clickhouse' ? 1.0 : 0.75);
    } else {
      // Only hosts with passive/SNMP/HTTP polled interfaces tie up StartPollers / StartPollersUnreachable!
      const polledUnreachableHosts = w.hosts * w.unreachablePct * Math.min(1, polledItemShare * 1.45);
      const syncTimeoutFactor = px.asyncPollers ? 1.0 : Math.pow(px.timeoutS / 3.0, 1.35);
      const unreachCap = px.replicas * px.unreachablePollers * (px.asyncPollers ? 45 : 8);
      const unreachSpill = Math.max(0, (polledUnreachableHosts * syncTimeoutFactor) - unreachCap);

      const snmpPenalty = (!w.snmpBulk && !px.asyncPollers) ? 3.2 : (!w.snmpBulk ? 1.35 : 1.0);
      const passiveNvps = (w.activeAgents ? 0 : w.agentNvps) + w.snmpNvps * snmpPenalty + w.httpDepNvps * 0.8;
      const pollerCap = px.replicas * px.pollers * (px.asyncPollers ? 420 : 72);
      const pollerDemand = passiveNvps + unreachSpill * 240 * syncTimeoutFactor;
      pollerBusyFrac = Math.min(1.45, pollerDemand / Math.max(1, pollerCap));
      nd.proxy.pollerBusy = pollerBusyFrac;

      let pollPass = 1.0;
      if (pollerBusyFrac > 1.0) {
        pollPass = Math.max(0.22, 1 / pollerBusyFrac);
        pollerDelayedItems = Math.round(w.hosts * w.itemsPerHost * polledItemShare * (1 - pollPass));
        nd.proxy.errCode = unreachSpill > 5 ? 'POLL_100' : 'SYNC_SAT';
        nd.proxy.diag = unreachSpill > 5
          ? `StartPollers blocked 100% by ${Math.round(polledUnreachableHosts)} unreachable polled hosts (Timeout=${px.timeoutS}s)! Enable 7.0+ Async Pollers, lower Timeout=3s, or raise StartPollersUnreachable.`
          : `Proxy Pollers saturated (${Math.round(pollerBusyFrac * 100)}%) - enable 7.0+ Async Pollers, SNMP Bulk, or add Proxy replicas.`;
      }

      const polledNvps = w.nvps * pollPass;
      proxyDroppedNvps += (w.nvps - polledNvps) * 0.6;

      // Proxy 7.0+ Buffer (memory vs hybrid vs disk) during WAN drop
      const ramCapItems = px.bufferMb * 120 * px.replicas;
      const diskCapItems = px.bufferMode === 'memory' ? 0 : (180000 * px.replicas);
      nd.proxy.bufCap = ramCapItems + diskCapItems;
      nd.proxy.bufLimitMb = px.bufferMb;

      const diskIopsTax = px.bufferMode === 'disk' ? 0.24 : 0;
      if (w.wanDrop) {
        let nextBuf = nd.proxy.bufQueue + polledNvps * dt;
        if (nextBuf > nd.proxy.bufCap) {
          const ovf = (nextBuf - nd.proxy.bufCap) / dt;
          nextBuf = nd.proxy.bufCap;
          proxyDroppedNvps += ovf;
          nd.proxy.errCode = 'BUF_DROP';
          nd.proxy.diag = px.bufferMode === 'memory'
            ? `WAN drop: ProxyBufferMode=memory (${px.bufferMb}M) overflowed and dropped ${Math.round(ovf)} NVPS! Switch to Zabbix 7.0+ HYBRID mode & larger buffer.`
            : `WAN drop: Proxy buffer full! Add Proxy Group replicas or raise ProxyMemoryBufferSize.`;
          this._pushAlert('crit', `Proxy buffer overflow during WAN drop (${px.bufferMode} mode)!`);
          if (Math.random() < 0.4) this._spawnDropSparks('proxy', 5);
        } else if (!nd.proxy.diag) {
          nd.proxy.diag = `WAN isolated - Zabbix 7.0 ${px.bufferMode.toUpperCase()} buffer holding ${Math.round(nextBuf).toLocaleString()} items safely!`;
        }
        nd.proxy.bufQueue = nextBuf;
        nvpsAfterProxy = 0; // Isolated from server while WAN is down (buffered safely if no overflow!)
      } else {
        const drainRate = px.replicas * 12000 * (px.bufferMode === 'disk' ? 0.72 : 1.0);
        const drain = Math.min(nd.proxy.bufQueue, drainRate * dt);
        nd.proxy.bufQueue = Math.max(0, nd.proxy.bufQueue - drain);
        nvpsAfterProxy = polledNvps + drain / dt;
      }

      nd.proxy.bufFrac = Math.min(1.0, nd.proxy.bufQueue / Math.max(1, ramCapItems));
      nd.proxy.bufUsedMb = Math.min(px.bufferMb, Math.round(nd.proxy.bufFrac * px.bufferMb));

      // Zabbix 8.0 APM OTLP Collector on Proxy
      if (w.inOtlp > 50) {
        if (!px.apmCollector) {
          otlpAfterProxy = 0;
          if (requireApm) {
            proxyDroppedOtlp = w.inOtlp;
            nd.proxy.errCode = 'NO_APM';
            nd.proxy.diag = 'Zabbix 8.0 OTLP/gRPC traffic dropped! Standard proxy lacks zabbix-proxy-apm (StartAPMCollector=1, :4317). Enable APM Collector on Proxy.';
          }
        } else {
          const apmCap = px.replicas * 9500 * (px.telemetryQueryPollers >= 2 ? 1.0 : 0.45);
          otlpAfterProxy = Math.min(w.inOtlp, apmCap);
          proxyDroppedOtlp = Math.max(0, w.inOtlp - otlpAfterProxy);
          if (px.telemetryQueryPollers < 2 && !nd.proxy.errCode) {
            nd.proxy.errCode = 'NO_TQP';
            nd.proxy.diag = 'StartTelemetryQueryPollers=0: Zabbix 8.0 APM cannot query stored OTLP telemetry for triggers/graphs! Set >= 2.';
          }
        }
      }

      nd.proxy.load = Math.min(1.4, Math.max(pollerBusyFrac, nd.proxy.bufFrac * 0.85, diskIopsTax + (w.nvps / (px.replicas * 14000))));
    }

    // =========================================================================
    // TIER 2: SERVER INGRESS (Trappers, Config Cache, Config Syncer & Preprocessing)
    // =========================================================================
    const pr = c.preproc;
    // Config Cache (CacheSize) calculation
    const cfgDemandMb = Math.round(w.hosts * w.itemsPerHost * 0.00034 * w.lldMult + (topo.proxy ? px.replicas * 8 : 0) + 18);
    nd.preproc.cfgLimitMb = pr.configCacheMb;
    nd.preproc.cfgUsedMb = Math.min(Math.round(pr.configCacheMb * 1.2), cfgDemandMb);
    nd.preproc.cfgFrac = Math.min(1.25, cfgDemandMb / Math.max(32, pr.configCacheMb));

    let preprocDropNvps = 0;
    let cfgFactor = 1.0;
    if (cfgDemandMb > pr.configCacheMb) {
      cfgFactor = Math.max(0.30, pr.configCacheMb / cfgDemandMb);
      nd.preproc.errCode = 'CFG_100%';
      nd.preproc.diag = `Configuration Cache 100% FULL (${cfgDemandMb}M > CacheSize=${pr.configCacheMb}M)! LLD churn stalled config sync - raise CacheSize.`;
      this._pushAlert('crit', `Zabbix Configuration Cache FULL (${cfgDemandMb}M / ${pr.configCacheMb}M)!`);
      if (Math.random() < 0.35) this._spawnDropSparks('preproc', 4);
    }

    // Trappers: Active Proxy pushes hit Server StartTrappers; Passive Proxy is pulled by ProxyPollers.
    // Without Proxy, Active Agents push straight to Server StartTrappers.
    const trapperDemand = topo.proxy
      ? (px.mode === 'active' ? nvpsAfterProxy : nvpsAfterProxy * 0.15)
      : (w.activeAgents ? nvpsAfterProxy : nvpsAfterProxy * 0.12);
    const trapperCap = pr.trappers * 920;
    nd.preproc.trapBusy = Math.min(1.4, trapperDemand / Math.max(1, trapperCap));
    let trapPass = 1.0;
    if (nd.preproc.trapBusy > 1.0) {
      trapPass = Math.max(0.25, 1 / nd.preproc.trapBusy);
      if (!nd.preproc.errCode) {
        nd.preproc.errCode = 'TRAP_100';
        nd.preproc.diag = `StartTrappers=${pr.trappers} saturated (${Math.round(nd.preproc.trapBusy * 100)}%) by Active Agents/Proxies! Raise StartTrappers (>=25).`;
      }
    }

    // Preprocessing Manager (Dependent JSON/Regex/JS - sublinear per-KB master JSON parse cache)
    const edgeOffload = (topo.proxy && px.edgePreproc) ? 0.45 : 1.0;
    const jsonWeight = 1 + Math.sqrt(Math.max(0, w.depJsonKb - 16) / 24) * 1.35;
    const depShare = w.httpDepNvps / Math.max(1, w.nvps);
    const prepDemandOps = (nvpsAfterProxy * trapPass) * ((1 - depShare) * 0.35 + depShare * jsonWeight * 1.2) * edgeOffload;
    const prepCapOps = pr.preprocessors * 1150;
    nd.preproc.prepBusy = Math.min(1.45, prepDemandOps / Math.max(1, prepCapOps));

    let prepPass = 1.0;
    if (nd.preproc.prepBusy > 1.0) {
      const backlogDelta = (prepDemandOps - prepCapOps) * 0.55;
      nd.preproc.prepQueue = Math.min(120000, nd.preproc.prepQueue + backlogDelta * dt);
      prepPass = Math.max(0.28, 1 / nd.preproc.prepBusy);
      if (!nd.preproc.errCode) {
        nd.preproc.errCode = 'PREP_Q';
        nd.preproc.diag = `Preprocessing queue building (${Math.round(nd.preproc.prepQueue).toLocaleString()} items, ${w.depJsonKb}KB JSON)! Enable Discard Unchanged, raise StartPreprocessors, or enable Edge Proxy Preproc.`;
      }
    } else {
      nd.preproc.prepQueue = Math.max(0, nd.preproc.prepQueue - (prepCapOps - prepDemandOps) * 1.4 * dt);
    }

    const totalPreprocPass = cfgFactor * trapPass * prepPass;
    preprocDropNvps = nvpsAfterProxy * (1 - totalPreprocPass);
    const nvpsPreThrottled = nvpsAfterProxy * totalPreprocPass;
    // Discard unchanged with heartbeat cuts redundant history DB writes by ~58%!
    const throttleKeepRatio = pr.discardUnchanged ? 0.42 : 1.0;
    const nvpsToSyncer = nvpsPreThrottled * throttleKeepRatio;
    const expectedWriteTarget = (w.nvps * (w.wanDrop ? 0 : 1)) * throttleKeepRatio;

    nd.preproc.load = Math.min(1.4, Math.max(nd.preproc.cfgFrac, nd.preproc.trapBusy, nd.preproc.prepBusy));

    // =========================================================================
    // TIER 3 & 4: VALUE CACHE, HISTORY CACHE, DB SYNCERS, DATABASE & CEP
    // =========================================================================
    const sy = c.syncer;
    const db = c.db;

    // Value Cache sizing & Low-Memory Mode physics
    const vcDemandMb = Math.round(w.hosts * w.itemsPerHost * 0.00022 * Math.sqrt(w.triggerWindowH) * (1 + (w.lldMult - 1) * 0.12) + 12);
    nd.syncer.vcLimitMb = sy.valueCacheMb;
    nd.syncer.vcUsedMb = Math.min(Math.round(sy.valueCacheMb * 1.15), vcDemandMb);
    nd.syncer.vcFrac = Math.min(1.2, vcDemandMb / Math.max(8, sy.valueCacheMb));
    const vcLowMem = vcDemandMb > sy.valueCacheMb * 1.02;
    nd.syncer.vcLowMem = vcLowMem;
    const vcHitPct = vcLowMem ? Math.max(22, (sy.valueCacheMb / Math.max(1, vcDemandMb)) * 88) : 99.7;
    nd.valcache.hitPct = vcHitPct;
    nd.valcache.lowMem = vcLowMem;
    nd.valcache.load = Math.min(1.4, nd.syncer.vcFrac);
    if (vcLowMem) {
      nd.valcache.errCode = 'LOW_MEM';
      nd.valcache.diag = `Value Cache LOW-MEMORY MODE (${vcDemandMb}M > ${sy.valueCacheMb}M, hit ${vcHitPct.toFixed(0)}%)! Triggers hammering DB with SELECTs - raise ValueCacheSize.`;
      this._pushAlert('crit', `Zabbix Value Cache in LOW-MEMORY MODE (${vcDemandMb}M > ${sy.valueCacheMb}M)!`);
    } else {
      nd.valcache.diag = `Value Cache healthy (${vcDemandMb}M / ${sy.valueCacheMb}M, ${vcHitPct.toFixed(1)}% hits).`;
    }

    // Database Engine Capacity: PG without TimescaleDB vs PG + TimescaleDB vs PG + ClickHouse 8.0
    const bufferBoost = db.bufferPoolGb === 1 ? 0.65 : (db.bufferPoolGb === 4 ? 1.0 : (db.bufferPoolGb === 8 ? 1.28 : 1.50));
    const configSyncDbTax = pr.cacheUpdateFreqS <= 10 ? 0.90 : 1.0;
    const vcReadPenalty = vcLowMem ? 0.42 : 1.0; // Low-memory VC SELECT storm steals DB IOPS!
    const lockContention = sy.dbSyncers >= 24 && db.engine !== 'clickhouse';
    nd.syncer.lockContention = lockContention;
    const lockFactor = lockContention ? 0.30 : 1.0;

    let hkLock = false;
    let hkFactor = 1.0;
    if (db.engine === 'standard' && w.housekeeperActive) {
      hkLock = true;
      const delPenalty = db.housekeeperMaxDel >= 50000 ? 0.24 : (db.housekeeperMaxDel >= 5000 ? 0.38 : 0.55);
      const retPenalty = db.historyRetentionDays >= 90 ? 0.85 : 1.0;
      hkFactor = delPenalty * retPenalty;
    }
    nd.db.hkLock = hkLock;

    const primaryDownOutage = w.dbPrimaryDown && !db.multiHostHa;
    nd.db.primaryDown = primaryDownOutage;

    let dbWriteCap = 0;
    let chWriteCap = 0;
    if (primaryDownOutage) {
      dbWriteCap = 0;
      chWriteCap = 0;
    } else {
      const failoverDip = w.dbPrimaryDown && db.multiHostHa ? 0.92 : 1.0;
      if (db.engine === 'standard') {
        dbWriteCap = db.iopsTier * 3600 * bufferBoost * hkFactor * vcReadPenalty * lockFactor * configSyncDbTax * failoverDip;
      } else if (db.engine === 'timescaledb') {
        const compMult = db.timescaleCompress ? 1.25 : 0.90;
        dbWriteCap = db.iopsTier * 5400 * bufferBoost * compMult * vcReadPenalty * lockFactor * configSyncDbTax * failoverDip;
      } else {
        // PG Core + Zabbix 8.0 ClickHouse
        dbWriteCap = db.iopsTier * 7200 * bufferBoost * vcReadPenalty * configSyncDbTax * failoverDip;
        chWriteCap = this.limits.maxChRate * failoverDip;
      }
    }

    // OTLP APM writes: ClickHouse absorbs natively; Standard/TimescaleDB steals PG write IOPS!
    let outOtlp = 0;
    let dbOtlpDrop = 0;
    let pgRemainingCap = dbWriteCap;
    if (otlpAfterProxy > 0) {
      if (db.engine === 'clickhouse' && !primaryDownOutage) {
        outOtlp = Math.min(otlpAfterProxy, chWriteCap);
        dbOtlpDrop = Math.max(0, otlpAfterProxy - outOtlp);
      } else {
        // Without ClickHouse, OTLP hammers PostgreSQL!
        const otlpPgBudget = pgRemainingCap * 0.48;
        outOtlp = Math.min(otlpAfterProxy, otlpPgBudget);
        dbOtlpDrop = Math.max(0, otlpAfterProxy - outOtlp);
        pgRemainingCap = Math.max(0, pgRemainingCap - outOtlp * 0.95);
      }
    }

    // History Syncers + History Cache integration
    const syncerRawCap = sy.dbSyncers * 1350 * lockFactor;
    const effectiveWriteCap = Math.min(syncerRawCap, pgRemainingCap + (db.engine === 'clickhouse' ? chWriteCap * 0.35 : 0));
    const hcCapItems = sy.historyCacheMb * 110;
    nd.syncer.hcLimitMb = sy.historyCacheMb;

    const totalDemand = nvpsToSyncer * dt + nd.syncer.hcQueue;
    const writtenItems = Math.min(totalDemand, effectiveWriteCap * dt);
    let nextHcQ = totalDemand - writtenItems;
    let hcDroppedNvps = 0;
    if (nextHcQ > hcCapItems) {
      hcDroppedNvps = (nextHcQ - hcCapItems) / dt;
      nextHcQ = hcCapItems;
      nd.syncer.errCode = 'HC_100%';
      nd.syncer.diag = `History Cache 100% FULL (${sy.historyCacheMb}M)! Syncers stalled behind DB/locks - raise HistoryCacheSize, fix DB/Housekeeper, or tune StartDBSyncers.`;
      this._pushAlert('crit', `Zabbix History Cache FULL (${sy.historyCacheMb}M) - dropping values!`);
      if (Math.random() < 0.4) this._spawnDropSparks('syncer', 5);
    }
    nd.syncer.hcQueue = nextHcQ;
    nd.syncer.hcFrac = Math.min(1.0, nextHcQ / Math.max(1, hcCapItems));
    nd.syncer.hcUsedMb = Math.round(nd.syncer.hcFrac * sy.historyCacheMb);

    if (lockContention && !nd.syncer.errCode) {
      nd.syncer.errCode = 'DB_LOCK';
      nd.syncer.diag = `StartDBSyncers=${sy.dbSyncers} causes PostgreSQL lock contention! Dial down to 8-16 syncers & raise shared_buffers.`;
      if (Math.random() < 0.3) this._spawnLockArc();
    } else if (vcLowMem && !nd.syncer.errCode) {
      nd.syncer.errCode = 'VC_LOW';
      nd.syncer.diag = `ValueCacheSize=${sy.valueCacheMb}M exhausted (${vcDemandMb}M needed) - raise ValueCacheSize!`;
    }

    // Per-syncer mini-bar loads (visualizes lock contention or saturation!)
    const showSyncers = Math.min(6, Math.max(2, Math.round(sy.dbSyncers / 2)));
    const sLoadBase = nvpsToSyncer / Math.max(1, effectiveWriteCap);
    nd.syncer.syncerLoads = [];
    for (let i = 0; i < showSyncers; i++) {
      const jitter = 1 + (i % 2 === 0 ? 0.06 : -0.06);
      nd.syncer.syncerLoads.push(Math.min(1.3, (lockContention ? 1.15 : sLoadBase) * jitter));
    }
    nd.syncer.load = Math.min(1.4, Math.max(nd.syncer.hcFrac, sLoadBase, vcLowMem ? 1.05 : 0));

    const outNvps = writtenItems / dt;
    const dbTotalLoad = primaryDownOutage
      ? 1.4
      : Math.min(1.4, ((nvpsToSyncer + (db.engine !== 'clickhouse' ? otlpAfterProxy : 0)) / Math.max(1, dbWriteCap)) + (hkLock ? 0.45 : 0));
    nd.db.load = dbTotalLoad;
    nd.db.iopsPct = Math.min(140, Math.round(dbTotalLoad * 100));

    if (primaryDownOutage) {
      nd.db.errCode = 'PG_DOWN';
      nd.db.diag = 'PostgreSQL primary crashed with single DBHost! Enable Zabbix 8.0 Native Multi-Host HA (DBHost=pg1,pg2,pg3).';
      this._pushAlert('crit', 'PostgreSQL primary unreachable - no Multi-Host DBHost failover!');
      if (Math.random() < 0.4) this._spawnDropSparks('db', 5);
    } else if (hkLock) {
      nd.db.errCode = 'HK_LOCK';
      nd.db.diag = `PG without TimescaleDB locked by Housekeeper DELETEs (MaxHousekeeperDelete=${db.housekeeperMaxDel})! Switch to PG + TimescaleDB or ClickHouse 8.0.`;
      if (Math.random() < 0.35) this._spawnLockArc();
    } else if (dbOtlpDrop > 200 && db.engine !== 'clickhouse') {
      nd.db.errCode = 'NO_CH!';
      nd.db.diag = `Zabbix 8.0 OTLP APM (${Math.round(otlpAfterProxy).toLocaleString()}/s) overwhelming PostgreSQL! Switch DB Engine to PG + ClickHouse 8.0.`;
      if (Math.random() < 0.35) this._spawnDropSparks('db', 4);
    } else if (dbTotalLoad > 0.98) {
      nd.db.errCode = 'IOPS!';
      nd.db.diag = `Database IOPS saturated (${nd.db.iopsPct}%) - upgrade IOPS tier, raise shared_buffers, enable TimescaleDB/ClickHouse, or enable Discard Unchanged.`;
    } else {
      nd.db.diag = db.engine === 'clickhouse'
        ? `PG Core + Zabbix 8.0 ClickHouse healthy (${nd.db.iopsPct}% load, Multi-Host HA: ${db.multiHostHa ? 'ON' : 'OFF'}).`
        : (db.engine === 'timescaledb'
          ? `PG + TimescaleDB hypertables healthy (compress: ${db.timescaleCompress ? 'ON' : 'OFF'}, drop_chunks active).`
          : `PG without TimescaleDB (${nd.db.iopsPct}% load - watch Housekeeper sweeps).`);
    }

    // =========================================================================
    // ALERTING & ZABBIX 8.0 CEP CAUSE/SYMPTOM CORRELATION
    // =========================================================================
    const rawEventsSec = w.alertStorm ? 4500 : (w.hosts * 0.04);
    const cepMult = sy.cepEnabled ? 0.04 : (sy.triggerDeps ? 0.35 : 1.0);
    const eventsAfterCep = rawEventsSec * cepMult;
    const alertCap = Math.min(sy.escalators * 140, sy.alerters * this.limits.maxAlertsPerSec);
    if (eventsAfterCep > alertCap) {
      nd.alerts.backlog = Math.min(50000, nd.alerts.backlog + (eventsAfterCep - alertCap) * dt);
      nd.alerts.errCode = 'STORM!';
      nd.alerts.diag = sy.cepEnabled
        ? `Escalators (${sy.escalators}) / Alerters (${sy.alerters}) saturated - raise worker counts.`
        : `Alert Storm (${Math.round(eventsAfterCep)}/s)! Enable Zabbix 8.0 CEP Cause/Symptom Correlation & raise Escalators/Alerters.`;
      if (Math.random() < 0.35) this._spawnDropSparks('alerts', 4);
    } else {
      nd.alerts.backlog = Math.max(0, nd.alerts.backlog - (alertCap - eventsAfterCep) * 2.2 * dt);
      nd.alerts.diag = sy.cepEnabled
        ? 'Zabbix 8.0 CEP actively correlating root-cause vs symptom events.'
        : 'Alert queue clear.';
    }
    nd.alerts.load = Math.min(1.4, eventsAfterCep / Math.max(1, alertCap) + (nd.alerts.backlog / 4000));

    // =========================================================================
    // OUTPUTS: HISTORY DB, ZABBIX QUEUE (OVERDUE SCHEDULED ITEMS ONLY!) & SLO
    // =========================================================================
    // Real Zabbix Administration -> Queue counts scheduled items whose nextcheck
    // passed without receiving a value from the Agent, Poller, or Proxy.
    // Dependent/Trapper items, Preprocessing Queue, and normal History Cache buffering
    // are separate internal queues and do NOT enter Zabbix Queue (unless HC hits 100%
    // and wedges Trappers so Active Agent/Proxy deliveries themselves time out).
    const trapperBlockedAgentItems = trapPass < 1.0
      ? Math.round(scheduledItemsTotal * (1 - trapPass) * 0.45)
      : 0;
    const hcWedgedAgentItems = nd.syncer.hcFrac >= 0.99
      ? Math.round(scheduledItemsTotal * 0.12)
      : 0;
    const qAgent = downActiveAgentItems + trapperBlockedAgentItems + hcWedgedAgentItems;
    const qPoller = pollerDelayedItems;
    const qProxyWan = (topo.proxy && w.wanDrop)
      ? Math.round(Math.min(scheduledItemsTotal, nd.proxy.bufQueue * 0.35 + w.nvps * 1.2))
      : 0;
    const totalQueue = qAgent + qPoller + qProxyWan;

    if (totalQueue > 0) {
      nd.queue.overdueSec = Math.min(900, nd.queue.overdueSec + dt * 4.5);
    } else {
      nd.queue.overdueSec = Math.max(0, nd.queue.overdueSec - dt * 12);
    }
    const age = nd.queue.overdueSec;
    const frac10m = age > 60 ? Math.min(0.45, (age - 60) / 140) : 0;
    const frac1m = age > 15 ? Math.min(0.65, (age - 15) / 55) * (1 - frac10m) : 0;
    const frac10s = Math.max(0, 1 - frac10m - frac1m);

    const q10m = Math.round(totalQueue * frac10m);
    const q1m = Math.round(totalQueue * frac1m);
    const q10s = Math.max(0, totalQueue - q1m - q10m);

    nd.queue.q10s = q10s;
    nd.queue.q1m = q1m;
    nd.queue.q10m = q10m;
    nd.queue.qAgent = qAgent;
    nd.queue.qPoller = qPoller;
    nd.queue.qProxyWan = qProxyWan;
    nd.queue.total = totalQueue;
    nd.queue.load = Math.min(1.4, totalQueue / 2500);
    if (totalQueue > 400) {
      nd.queue.errCode = 'QUEUE!';
      nd.queue.diag = `Overdue scheduled items not delivered (${totalQueue.toLocaleString()}): Agent=${qAgent}, Poller=${qPoller}, ProxyWAN=${qProxyWan} (>10s:${q10s}, >1m:${q1m}, >10m:${q10m}).`;
    } else {
      nd.queue.diag = `Zabbix Queue clean (Agent:${qAgent}, Poller:${qPoller}, ProxyWAN:${qProxyWan}). Separate from Preproc Q & History Cache.`;
    }

    nd.historydb.load = Math.min(1.4, dbTotalLoad);
    nd.historydb.diag = `${Math.round(outNvps).toLocaleString()} NVPS + ${Math.round(outOtlp).toLocaleString()} OTLP/s written.`;

    // Per-stream SLO calculation (NVPS + OTLP + Alerting + Cache health)
    const expOtlp = apmDisabledIntentionally ? 0 : w.inOtlp;
    const totalExpected = expectedWriteTarget + expOtlp;
    const totalDropped = proxyDroppedNvps * throttleKeepRatio + preprocDropNvps * throttleKeepRatio + hcDroppedNvps + (apmDisabledIntentionally ? 0 : (proxyDroppedOtlp + dbOtlpDrop));
    const dropPct = Math.min(100, (totalDropped / Math.max(1, w.nvps * throttleKeepRatio + expOtlp)) * 100);

    const deliveredNvps = w.wanDrop
      ? (proxyDroppedNvps <= 50 ? w.nvps * throttleKeepRatio : Math.max(0, w.nvps * throttleKeepRatio - proxyDroppedNvps * throttleKeepRatio))
      : Math.min(w.nvps * throttleKeepRatio, outNvps);
    const deliveredOtlp = Math.min(expOtlp, outOtlp);
    const deliveryFrac = (deliveredNvps + deliveredOtlp) / Math.max(1, w.nvps * throttleKeepRatio + expOtlp);

    const vcPenalty = vcLowMem ? 18 : 0;
    const cfgPenalty = cfgDemandMb > pr.configCacheMb ? 16 : 0;
    const lockPenalty = lockContention ? 14 : 0;
    const stormPenalty = nd.alerts.backlog > 500 ? Math.min(24, nd.alerts.backlog / 150) : 0;
    const tqpPenalty = (topo.proxy && px.apmCollector && w.inOtlp > 500 && px.telemetryQueryPollers < 2) ? 12 : 0;
    const budgetPenalty = overBudget ? Math.min(15, (cost - this.scenario.budget) * 0.12) : 0;
    const rawSlo = Math.max(0, Math.min(100, deliveryFrac * 100 - vcPenalty - cfgPenalty - lockPenalty - stormPenalty - tqpPenalty - budgetPenalty));
    this.metrics.slo += (rawSlo - this.metrics.slo) * Math.min(1, dt * 2.4);

    for (const k of ['proxy', 'preproc', 'syncer', 'db', 'historydb', 'valcache', 'queue', 'alerts']) {
      const n = nd[k];
      if ((k in topo) && !topo[k]) {
        n.health = 'ok';
        continue;
      }
      if (['BUF_DROP', 'NO_APM', 'CFG_100%', 'HC_100%', 'PG_DOWN', 'HK_LOCK', 'NO_CH!', 'LOW_MEM', 'STORM!', 'POLL_100', 'DB_LOCK'].includes(n.errCode)) {
        n.health = 'crit';
      } else if (n.errCode || n.load > 0.88) {
        n.health = 'warn';
      } else {
        n.health = 'ok';
      }
    }

    nd.webui.slo = this.metrics.slo;
    nd.webui.health = (this.metrics.slo >= 93 && !vcLowMem && !lockContention && !primaryDownOutage) ? 'ok' : (this.metrics.slo >= 78 ? 'warn' : 'crit');
    nd.webui.diag = overBudget
      ? `Over budget ($${cost} > $${this.scenario.budget}) - trim unused capacity or caches.`
      : (this.metrics.slo >= 95 ? 'Zabbix 7.0/8.0 monitoring & triggers healthy!' : 'Monitoring SLO degraded - inspect red/amber tiers.');

    const dbLatencyMs = Math.round(6 + this.limits.addedDbLatencyMs + dbTotalLoad * 42 + (hkLock ? 180 : 0) + (lockContention ? 120 : 0) + (vcLowMem ? 85 : 0));

    Object.assign(this.metrics, {
      inNvps: Math.round(w.nvps),
      outNvps: Math.round(outNvps),
      inOtlp: Math.round(w.inOtlp),
      outOtlp: Math.round(outOtlp),
      dropPct,
      pollerBusyPct: Math.round(pollerBusyFrac * 100),
      hcPct: Math.round(nd.syncer.hcFrac * 100),
      vcHitPct,
      preprocQueue: Math.round(nd.preproc.prepQueue),
      queueItems: totalQueue,
      queue10s: q10s,
      queue1m: q1m,
      queue10m: q10m,
      queueAgent: qAgent,
      queuePoller: qPoller,
      queueProxyWan: qProxyWan,
      alertBacklog: Math.round(nd.alerts.backlog),
      dbIopsPct: nd.db.iopsPct,
      dbLatencyMs,
      cost,
      budget: this.scenario.budget,
      activeEventLabel: w.activeLabel,
    });

    this.histAcc += dt;
    if (this.histAcc >= 0.5) {
      this.histAcc -= 0.5;
      const pushH = (arr, v) => { arr.push(v); if (arr.length > HISTORY_LEN) arr.shift(); };
      pushH(this.history.nvps, Math.round(outNvps + outOtlp));
      pushH(this.history.hcPct, Math.round(nd.syncer.hcFrac * 100));
      pushH(this.history.queue, totalQueue);
      pushH(this.history.dbIops, nd.db.iopsPct);
      pushH(this.history.slo, Math.round(this.metrics.slo));
    }

    this._emitFlowPackets(dt, {
      agent: w.agentNvps,
      snmp: w.snmpNvps,
      dep: w.httpDepNvps,
      srcOtlp: w.inOtlp,
      otlp: otlpAfterProxy,
      outNvps,
      outOtlp,
      wanDrop: w.wanDrop,
      alertRate: eventsAfterCep,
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
      const targetOk = this.metrics.slo >= this.scenario.targetSlo &&
        dropPct <= this.scenario.targetDropMax &&
        !overBudget && !vcLowMem && !lockContention && !primaryDownOutage && !hkLock &&
        cfgDemandMb <= pr.configCacheMb &&
        nd.proxy.errCode !== 'NO_APM' && nd.proxy.errCode !== 'NO_TQP' &&
        nd.alerts.backlog < 350;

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
    if (this.packets.length > 160) return;
    const tryAdd = (from, to, kind, rate) => {
      if (rate < 60) return;
      const prob = Math.min(0.62, (rate / 5000) * dt * 16);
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
      const from = chain[i];
      const to = chain[i + 1];
      if (from === 'proxy' && f.wanDrop) continue; // WAN cut visually pauses proxy -> server link!
      tryAdd(from, to, 'a', f.agent);
      tryAdd(from, to, 's', f.snmp);
      tryAdd(from, to, 'd', f.dep);
      const oRate = (from === 'workload' && to === 'proxy') ? f.srcOtlp : f.otlp;
      tryAdd(from, to, 'o', oRate);
    }

    const lastStage = chain[chain.length - 1];
    tryAdd(lastStage, 'historydb', 'a', f.outNvps);
    tryAdd(lastStage, 'historydb', 'o', f.outOtlp);
    tryAdd(lastStage, 'valcache', 's', f.outNvps * 0.6);
    tryAdd(lastStage, 'alerts', 'e', Math.max(120, f.alertRate * 4));
    if (f.outNvps + f.outOtlp > 100 && Math.random() < dt * 6) {
      const pool = ['historydb', 'valcache', 'queue', 'alerts'];
      const src = pool[Math.floor(Math.random() * pool.length)];
      tryAdd(src, 'webui', src === 'alerts' ? 'e' : 'a', 4000);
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
    if (this.sparks.length > 90) this.sparks.splice(0, this.sparks.length - 90);
  }

  _spawnLockArc() {
    this.lockArcs.push({ t: 0, life: 0.75, maxLife: 0.75 });
    if (this.lockArcs.length > 10) this.lockArcs.shift();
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
    for (let i = this.lockArcs.length - 1; i >= 0; i--) {
      const a = this.lockArcs[i];
      a.t = Math.min(1, a.t + dt * 1.45);
      a.life -= dt;
      if (a.life <= 0) this.lockArcs.splice(i, 1);
    }
  }

  generateConfigSnippet(nodeId, standard = 'zbx_80') {
    return genCfg(this, nodeId, standard);
  }

  generateWirePayload(signal = 'agent') {
    return genWire(this, signal);
  }
}
