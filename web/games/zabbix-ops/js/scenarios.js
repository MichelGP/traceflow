// 12 Realistic Zabbix 7.0 LTS & Zabbix 8.0 LTS SRE Incidents + Endless On-Call + Live Zabbix Lab.
// Covers Zabbix 7.0 LTS (Async Pollers, Proxy Groups HA, ProxyBufferMode=hybrid) and
// Zabbix 8.0 LTS (Native APM OTLP/gRPC Proxy Collector, ClickHouse Telemetry/History Backend,
// Complex Event Processing CEP cause/symptom suppression, and PostgreSQL native multi-host DBHost HA).

export const CONFIG_STANDARDS = [
  { id: 'zbx_80', label: 'Zabbix 8.0 LTS (APM + CH + CEP)', family: 'zbx8' },
  { id: 'zbx_70', label: 'Zabbix 7.0 LTS (Async + Hybrid)', family: 'zbx7' },
  { id: 'db_pg',  label: 'PostgreSQL / TimescaleDB / CH',   family: 'db' },
];

export const DEFAULT_TOPOLOGY = {
  proxy: true,
  preproc: true,
  syncer: true,
  db: true,
};

export const TOPOLOGY_PRESETS = [
  {
    id: 'enterprise_ha',
    label: 'Enterprise Proxy Group HA',
    desc: 'Estate -> Proxy Group (Hybrid Buffer) -> Server Preproc -> History Syncers -> DB.',
    topology: { proxy: true, preproc: true, syncer: true, db: true },
    config: { proxy: { replicas: 2, bufferMode: 'hybrid', asyncPollers: true }, preproc: { haStandby: true } },
  },
  {
    id: 'direct_server',
    label: 'Direct Server (No Proxy)',
    desc: 'Estate -> Zabbix Server directly (bypasses Proxy Group; Server handles all polling & traps).',
    topology: { proxy: false, preproc: true, syncer: true, db: true },
    config: { preproc: { trappers: 25, preprocessors: 16 } },
  },
  {
    id: 'edge_apm_80',
    label: 'Zabbix 8.0 APM + ClickHouse',
    desc: 'Estate + OTLP -> APM Proxy Group (Edge Preproc) -> Server CEP -> PG + ClickHouse.',
    topology: { proxy: true, preproc: true, syncer: true, db: true },
    config: {
      proxy: { replicas: 2, bufferMode: 'hybrid', asyncPollers: true, apmCollector: true, telemetryQueryPollers: 4, edgePreproc: true },
      syncer: { cepEnabled: true },
      db: { engine: 'clickhouse', multiHostHa: true },
    },
  },
  {
    id: 'single_node',
    label: 'Small Single-Node',
    desc: 'Direct to single Zabbix Server + Standard PostgreSQL (low cost, low ceiling).',
    topology: { proxy: false, preproc: true, syncer: true, db: true },
    config: {
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256, haStandby: false },
      syncer: { historyCacheMb: 256, valueCacheMb: 128, dbSyncers: 4 },
      db: { engine: 'standard', multiHostHa: false, bufferPoolGb: 1, iopsTier: 1 },
    },
  },
];

export const DEFAULT_CONFIG = {
  proxy: {
    replicas: 2,                // 1..6 Proxy Group HA nodes ($25/ea)
    mode: 'active',             // 'active' | 'passive'
    bufferMode: 'hybrid',       // 'memory' | 'hybrid' | 'disk' (Zabbix 7.0+)
    bufferMb: 256,              // 64 | 256 | 1024 | 2048 (ProxyMemoryBufferSize)
    pollers: 20,                // 5 | 20 | 50 | 100 (StartPollers)
    unreachablePollers: 5,      // 1 | 5 | 15 | 30 (StartPollersUnreachable)
    asyncPollers: true,         // Zabbix 7.0+ StartAgentPollers / StartSNMPPollers / StartHTTPPollers
    timeoutS: 3,                // 3 | 10 | 30 (Timeout)
    proxyConfigFreqS: 60,       // 10 | 60 | 300 (ProxyConfigFrequency)
    apmCollector: true,         // Zabbix 8.0 zabbix-proxy-apm (StartAPMCollector=1, :4317)
    telemetryQueryPollers: 4,   // 0 | 2 | 4 | 8 (Zabbix 8.0 StartTelemetryQueryPollers)
    edgePreproc: false,         // Offload heavy JSON/Regex preprocessing to Proxy ($15)
  },
  preproc: {
    trappers: 10,               // 2 | 10 | 25 | 50 (StartTrappers)
    preprocessors: 8,           // 2 | 8 | 16 | 32 (StartPreprocessors)
    configCacheMb: 256,         // 64 | 256 | 1024 | 2048 (CacheSize)
    cacheUpdateFreqS: 60,       // 10 | 60 | 300 (CacheUpdateFrequency)
    discardUnchanged: false,    // Discard unchanged with heartbeat throttling
    haStandby: false,           // Zabbix Server HA Standby node ($30)
  },
  syncer: {
    historyCacheMb: 256,        // 64 | 256 | 1024 | 2048 (HistoryCacheSize)
    trendCacheMb: 128,          // 32 | 128 | 512 (TrendCacheSize)
    valueCacheMb: 256,          // 16 | 64 | 256 | 1024 (ValueCacheSize)
    dbSyncers: 8,               // 2 | 4 | 8 | 16 | 32 (StartDBSyncers)
    escalators: 2,              // 1 | 2 | 4 | 8 (StartEscalators)
    alerters: 4,                // 1 | 4 | 8 | 16 (StartAlerters)
    cepEnabled: true,           // Zabbix 8.0 Complex Event Processing (cause/symptom suppression)
    triggerDeps: false,         // Classic Trigger Dependencies
  },
  db: {
    engine: 'timescaledb',      // 'standard' (PG without TimescaleDB) | 'timescaledb' (PG + TimescaleDB) | 'clickhouse' (PG + 8.0 ClickHouse)
    timescaleCompress: true,    // TimescaleDB chunk compression (saves ~80% history disk & IOPS)
    multiHostHa: true,          // Zabbix 8.0 native DBHost=pg1:5432,pg2:5432,pg3:5432
    bufferPoolGb: 4,            // 1 | 4 | 8 | 16 (shared_buffers / innodb_buffer_pool)
    iopsTier: 2,                // 1..5 storage IOPS tier ($30/tier)
    housekeeperMaxDel: 5000,    // 500 | 5000 | 50000 (MaxHousekeeperDelete)
    historyRetentionDays: 30,   // 7 | 30 | 90
  },
};

export const DEFAULT_LIMITS = {
  maxDbIopsBase: 4200,          // Base writes/s per iopsTier
  maxChRate: 35000,             // ClickHouse telemetry + history writes/s
  maxAlertsPerSec: 120,         // Alert delivery capacity per alerter
  wanDrop: false,
  housekeeperActive: false,
  dbPrimaryDown: false,
  addedDbLatencyMs: 0,
};

export const DEFAULT_WORKLOAD = {
  hosts: 500,                   // 50..5000
  itemsPerHost: 120,            // 20..400
  avgIntervalS: 30,             // 10 | 30 | 60 -> base NVPS = hosts * itemsPerHost / avgIntervalS
  agentRatio: 0.55,
  snmpRatio: 0.25,
  httpDepRatio: 0.20,
  unreachablePct: 0.02,         // 0..0.35
  snmpBulk: true,
  activeAgents: true,
  depJsonKb: 24,                // 4..512 KB master dependent payload
  lldMult: 1.0,                 // 1.0..12.0 LLD object discovery churn
  triggerWindowH: 2,            // 1..24 hours (drives ValueCache demand)
  otlpRate: 1200,               // 0..25000 Zabbix 8.0 OTLP/gRPC APM items/s
  alertStorm: false,            // Core outage triggering thousands of symptom alerts
  pattern: 'steady',            // 'steady' | 'sine' | 'burst' | 'flash'
  events: [],
};

export const LAB_PRESETS = [
  {
    id: 'baseline',
    label: 'Healthy 8.0 LTS Baseline',
    desc: '2,000 NVPS + 1.2k OTLP/s across Proxy Group HA, Async Pollers, and TimescaleDB.',
    topology: { proxy: true, preproc: true, syncer: true, db: true },
    workload: {
      hosts: 500, itemsPerHost: 120, avgIntervalS: 30, unreachablePct: 0.02,
      snmpBulk: true, activeAgents: true, depJsonKb: 24, lldMult: 1.0,
      triggerWindowH: 2, otlpRate: 1200, alertStorm: false, pattern: 'steady',
    },
    limits: { ...DEFAULT_LIMITS },
    config: {
      proxy: { replicas: 2, mode: 'active', bufferMode: 'hybrid', bufferMb: 256, pollers: 20, unreachablePollers: 5, asyncPollers: true, timeoutS: 3, apmCollector: true, telemetryQueryPollers: 4, edgePreproc: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256, discardUnchanged: false, haStandby: true },
      syncer: { historyCacheMb: 256, trendCacheMb: 128, valueCacheMb: 256, dbSyncers: 8, escalators: 2, alerters: 4, cepEnabled: true, triggerDeps: false },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2, housekeeperMaxDel: 5000, historyRetentionDays: 30 },
    },
  },
  {
    id: 'unreachable_lockup',
    label: 'Unreachable Poller Lockup',
    desc: '18% dead SNMP switches + Timeout=30s + sync pollers lock up StartPollers at 100% busy.',
    workload: { hosts: 900, itemsPerHost: 100, avgIntervalS: 30, unreachablePct: 0.18, snmpBulk: false, activeAgents: false, depJsonKb: 16, lldMult: 1.0, otlpRate: 0, alertStorm: false, pattern: 'steady' },
    config: { proxy: { asyncPollers: false, pollers: 10, unreachablePollers: 1, timeoutS: 30 } },
  },
  {
    id: 'housekeeper_cliff',
    label: 'Housekeeper Lock Cliff',
    desc: 'Standard DB running heavy DELETE sweeps locks history table and pegs History Cache 100%.',
    workload: { hosts: 1400, itemsPerHost: 140, avgIntervalS: 30, unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.0, otlpRate: 0, alertStorm: false, pattern: 'steady' },
    limits: { ...DEFAULT_LIMITS, housekeeperActive: true },
    config: { db: { engine: 'standard', iopsTier: 1, bufferPoolGb: 1, housekeeperMaxDel: 50000, historyRetentionDays: 90 }, syncer: { dbSyncers: 4, historyCacheMb: 64 } },
  },
  {
    id: 'json_preproc_storm',
    label: 'Dependent JSON Storm',
    desc: 'Huge 384 KB K8s/API master JSON items saturate Preprocessors without Discard Unchanged.',
    workload: { hosts: 1200, itemsPerHost: 180, avgIntervalS: 30, depJsonKb: 384, httpDepRatio: 0.55, agentRatio: 0.30, snmpRatio: 0.15, lldMult: 2.0, otlpRate: 500, pattern: 'burst' },
    config: { preproc: { preprocessors: 4, discardUnchanged: false }, proxy: { edgePreproc: false } },
  },
  {
    id: 'vc_collapse',
    label: 'Value Cache Low-Mem Mode',
    desc: '24h trigger windows exhaust ValueCacheSize=16M, dropping into low-memory DB thrashing.',
    workload: { hosts: 1600, itemsPerHost: 150, avgIntervalS: 30, triggerWindowH: 24, lldMult: 1.5, otlpRate: 500, pattern: 'steady' },
    config: { syncer: { valueCacheMb: 16, dbSyncers: 8 }, db: { iopsTier: 2, bufferPoolGb: 4 } },
  },
  {
    id: 'apm_otlp_surge',
    label: 'Zabbix 8.0 APM OTLP Surge',
    desc: '14k OTLP/gRPC spans & metrics/s hitting standard PG without ClickHouse or APM Proxy.',
    workload: { hosts: 800, itemsPerHost: 120, avgIntervalS: 30, otlpRate: 14000, depJsonKb: 32, lldMult: 1.5, pattern: 'burst' },
    config: { proxy: { apmCollector: true, telemetryQueryPollers: 2 }, db: { engine: 'standard', iopsTier: 2 } },
  },
  {
    id: 'cep_storm',
    label: 'Core Outage Alert Storm',
    desc: 'Core router down fires 4,500 symptom alerts/s; compare no suppression vs Zabbix 8.0 CEP.',
    workload: { hosts: 1200, itemsPerHost: 120, avgIntervalS: 30, unreachablePct: 0.12, alertStorm: true, otlpRate: 1000, pattern: 'steady' },
    config: { syncer: { cepEnabled: false, triggerDeps: false, escalators: 1, alerters: 1 } },
  },
];

export const SCENARIOS = [
  {
    id: 'zbx-1',
    code: 'ZBX-01',
    name: '01 · Unreachable SNMP Poller Lockup',
    severity: 'SEV-1',
    budget: 260,
    durationSec: 44,
    holdSec: 14,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'A branch VPN flap left 18% of SNMP switches unreachable. Sync pollers with Timeout=30s and StartPollersUnreachable=1 are blocked at 100% busy, starving healthy hosts.',
    hint: 'Click Proxy -> enable Zabbix 7.0+ Async Pollers, lower Timeout to 3s, and raise StartPollersUnreachable (>=15).',
    configOverrides: {
      proxy: { replicas: 2, mode: 'active', bufferMode: 'hybrid', bufferMb: 256, pollers: 10, unreachablePollers: 1, asyncPollers: false, timeoutS: 30, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 850, itemsPerHost: 110, avgIntervalS: 30,
      agentRatio: 0.45, snmpRatio: 0.40, httpDepRatio: 0.15,
      unreachablePct: 0.18, snmpBulk: true, activeAgents: false,
      depJsonKb: 16, lldMult: 1.0, triggerWindowH: 2, otlpRate: 0,
      events: [{ at: 10, dur: 20, label: 'Branch Switch Flap (24% Unreachable)', unreachablePct: 0.24 }],
    },
  },
  {
    id: 'zbx-2',
    code: 'ZBX-02',
    name: '02 · Housekeeper Table-Lock Meltdown',
    severity: 'SEV-1',
    budget: 330,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'Hourly Zabbix Housekeeper DELETE sweeps on 90d standard PostgreSQL history tables saturate disk IOPS, stall History Syncers, and fill History Cache to 100%!',
    hint: 'Click Database -> switch to PostgreSQL + TimescaleDB (drop_chunks partitioning) & raise shared_buffers (>=4G). Click Syncer -> raise HistoryCacheSize (>=256M) & StartDBSyncers (8).',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 64, valueCacheMb: 256, dbSyncers: 4 },
      db: { engine: 'standard', multiHostHa: true, bufferPoolGb: 1, iopsTier: 1, housekeeperMaxDel: 50000, historyRetentionDays: 90 },
    },
    limits: { ...DEFAULT_LIMITS, housekeeperActive: true },
    workload: {
      hosts: 1400, itemsPerHost: 150, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.0, triggerWindowH: 2, otlpRate: 0,
      events: [{ at: 6, dur: 28, label: 'Hourly Housekeeper DELETE Lock Sweep', housekeeperActive: true }],
    },
  },
  {
    id: 'zbx-3',
    code: 'ZBX-03',
    name: '03 · Dependent JSON Preprocessing Storm',
    severity: 'SEV-2',
    budget: 330,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Kubernetes & storage API templates pull 384 KB JSON master payloads every 30s with hundreds of dependent items and no throttling, saturating Preprocessing workers & History Cache.',
    hint: 'Click Preproc -> enable Discard Unchanged with Heartbeat and raise StartPreprocessors (>=16). Optional: enable Edge Proxy Preproc on Proxy.',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', asyncPollers: true, edgePreproc: false, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 2, configCacheMb: 256, discardUnchanged: false },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1100, itemsPerHost: 180, avgIntervalS: 30,
      agentRatio: 0.30, snmpRatio: 0.15, httpDepRatio: 0.55,
      unreachablePct: 0.01, depJsonKb: 384, lldMult: 1.5, triggerWindowH: 2, otlpRate: 0,
      events: [{ at: 9, dur: 22, label: 'API JSON Payload Surge (512 KB)', depJsonKb: 512 }],
    },
  },
  {
    id: 'zbx-4',
    code: 'ZBX-04',
    name: '04 · Value Cache Low-Memory Collapse',
    severity: 'SEV-1',
    budget: 340,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Heavy 24h baseline trigger functions (avg/percentile) exhausted ValueCacheSize=16M! Zabbix dropped into Low-Memory Mode, hammering the DB with SELECTs and blocking Syncers.',
    hint: 'Click Syncer -> raise ValueCacheSize (>=256M or 1G) to restore 99%+ cache hits and lift DB read pressure.',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', asyncPollers: true, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 16, dbSyncers: 8 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1500, itemsPerHost: 150, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.4, triggerWindowH: 24, otlpRate: 0,
      events: [{ at: 8, dur: 24, label: 'Long-Window Anomaly Trigger Eval', triggerWindowH: 24 }],
    },
  },
  {
    id: 'zbx-5',
    code: 'ZBX-05',
    name: '05 · WAN Outage & Proxy Hybrid Buffer',
    severity: 'SEV-1',
    budget: 350,
    durationSec: 50,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'A 14s branch WAN outage isolates your Zabbix Proxy. ProxyBufferMode=memory with a tiny 64M buffer drops collected metrics immediately instead of spilling to disk!',
    hint: 'Click Proxy -> switch ProxyBufferMode to HYBRID (Zabbix 7.0+), raise ProxyMemoryBufferSize (>=256M), and add Proxy Group replicas (>=2).',
    configOverrides: {
      proxy: { replicas: 1, mode: 'active', bufferMode: 'memory', bufferMb: 64, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1100, itemsPerHost: 130, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.0, triggerWindowH: 2, otlpRate: 0,
      events: [
        { at: 6, dur: 14, label: 'Branch WAN Link Drop (Proxy Isolated)', wanDrop: true },
        { at: 26, dur: 10, label: 'Secondary WAN Flap', wanDrop: true },
      ],
    },
  },
  {
    id: 'zbx-6',
    code: 'ZBX-06',
    name: '06 · LLD Explosion & Config Cache 100%',
    severity: 'SEV-1',
    budget: 340,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Ephemeral Kubernetes pod and interface Low-Level Discovery (LLD x8) ballooned monitored items, hitting CacheSize=64M (100% Configuration Cache full) and stalling Proxy config syncs.',
    hint: 'Click Preproc -> raise Configuration CacheSize (>=1G) and enable Discard Unchanged with Heartbeat.',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 64, discardUnchanged: false },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1200, itemsPerHost: 140, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 32, lldMult: 7.5, triggerWindowH: 4, otlpRate: 0,
      events: [{ at: 9, dur: 24, label: 'K8s Cluster Rollout LLD Spike (x9.5)', lldMult: 9.5 }],
    },
  },
  {
    id: 'zbx-7',
    code: 'ZBX-07',
    name: '07 · Active Agent Migration & Trapper Starvation',
    severity: 'SEV-2',
    budget: 320,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'You migrated 1,800 hosts to Zabbix Agent 2 Active checks and Active Proxies, but StartTrappers=2 cannot accept incoming batches and HistoryCacheSize=64M overflows.',
    hint: 'Click Preproc -> raise StartTrappers (>=25). Click Syncer -> raise HistoryCacheSize (>=256M) & StartDBSyncers (8).',
    configOverrides: {
      proxy: { replicas: 2, mode: 'active', bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 2, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 64, valueCacheMb: 256, dbSyncers: 4 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1800, itemsPerHost: 120, avgIntervalS: 30,
      agentRatio: 0.80, snmpRatio: 0.10, httpDepRatio: 0.10,
      activeAgents: true, unreachablePct: 0.01, depJsonKb: 20, lldMult: 1.2, triggerWindowH: 2, otlpRate: 0,
      events: [{ at: 10, dur: 20, label: 'Active Agent Batch Sync Burst (+35%)', mult: 1.35 }],
    },
  },
  {
    id: 'zbx-8',
    code: 'ZBX-08',
    name: '08 · DB Syncer Over-Provisioning & Lock Contention',
    severity: 'SEV-2',
    budget: 340,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Someone cranked StartDBSyncers=32 trying to speed up writes, causing massive PostgreSQL row/index lock contention and starving shared_buffers=1G!',
    hint: 'Click Syncer -> dial StartDBSyncers DOWN to the sweet spot (8 or 16) to end lock contention. Click Database -> raise shared_buffers (>=4G or 8G).',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 25, preprocessors: 16, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 32 },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 1, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1600, itemsPerHost: 140, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.2, triggerWindowH: 3, otlpRate: 0,
      events: [{ at: 10, dur: 20, label: 'Peak Write Contention Window (+25%)', mult: 1.25 }],
    },
  },
  {
    id: 'zbx-9',
    code: 'ZBX-09',
    name: '09 · Zabbix 8.0 CEP Alert Storm Suppression',
    severity: 'SEV-1',
    budget: 330,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'A core datacenter router outage fires 4,500 downstream symptom triggers per second! Without Zabbix 8.0 Complex Event Processing (CEP), Escalators & Alerters drown in noise.',
    hint: 'Click Syncer -> enable Zabbix 8.0 CEP (Cause/Symptom Correlation) and raise StartEscalators (>=2) & StartAlerters (>=4).',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, unreachablePollers: 15, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8, escalators: 1, alerters: 1, cepEnabled: false, triggerDeps: false },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1000, itemsPerHost: 120, avgIntervalS: 30,
      unreachablePct: 0.10, depJsonKb: 24, lldMult: 1.0, triggerWindowH: 2, otlpRate: 0,
      alertStorm: true,
      events: [{ at: 7, dur: 26, label: 'Core Router Down (4,500 Symptom Alerts/s)', alertStorm: true }],
    },
  },
  {
    id: 'zbx-10',
    code: 'ZBX-10',
    name: '10 · Zabbix 8.0 APM OTLP & ClickHouse Offload',
    severity: 'SEV-1',
    budget: 380,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'App teams pointed 14,000 OTLP/gRPC spans & metrics/s at Zabbix 8.0, but Standard Proxy lacks zabbix-proxy-apm (StartAPMCollector=0) and plain PostgreSQL cannot absorb APM volume.',
    hint: 'Click Proxy -> enable Zabbix 8.0 APM Collector (StartAPMCollector) + Telemetry Query Pollers (>=4). Click Database -> switch to PG + ClickHouse 8.0 Backend.',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false, telemetryQueryPollers: 0 },
      preproc: { trappers: 25, preprocessors: 16, configCacheMb: 256 },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8, cepEnabled: true },
      db: { engine: 'standard', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 900, itemsPerHost: 120, avgIntervalS: 30,
      unreachablePct: 0.02, depJsonKb: 24, lldMult: 1.2, triggerWindowH: 2,
      otlpRate: 14000,
      events: [{ at: 10, dur: 22, label: 'Checkout Microservice OTLP Burst (18k/s)', otlpMult: 1.3 }],
    },
  },
  {
    id: 'zbx-11',
    code: 'ZBX-11',
    name: '11 · PG Multi-Host Failover & Proxy Offload',
    severity: 'SEV-1',
    budget: 370,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'Direct-to-Server (no Proxy) setup suffers a PostgreSQL primary node failure without Zabbix 8.0 multi-host DBHost failover, while 2,200 hosts overwhelm single-server pollers.',
    hint: 'Click Database -> enable Zabbix 8.0 PG Native Multi-Host HA (DBHost=pg1,pg2,pg3) & TimescaleDB/ClickHouse. Enable Proxy tier (or scale Preproc Trappers/Preprocessors + HistoryCache).',
    topology: { proxy: false, preproc: true, syncer: true, db: true },
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, apmCollector: false },
      preproc: { trappers: 10, preprocessors: 8, configCacheMb: 256, haStandby: false },
      syncer: { historyCacheMb: 64, valueCacheMb: 256, dbSyncers: 4, cepEnabled: true },
      db: { engine: 'timescaledb', multiHostHa: false, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 2000, itemsPerHost: 110, avgIntervalS: 30,
      agentRatio: 0.65, snmpRatio: 0.20, httpDepRatio: 0.15,
      unreachablePct: 0.04, activeAgents: true, depJsonKb: 24, lldMult: 1.5, triggerWindowH: 2, otlpRate: 0,
      events: [
        { at: 7, dur: 16, label: 'PostgreSQL Primary Node Crash!', dbPrimaryDown: true },
        { at: 26, dur: 12, label: 'Reconnect Surge (+25%)', mult: 1.25 },
      ],
    },
  },
  {
    id: 'zbx-12',
    code: 'ZBX-12',
    name: '12 · 20k NVPS + OTLP Enterprise 8.0 Meltdown',
    severity: 'SEV-0',
    budget: 620,
    durationSec: 60,
    holdSec: 16,
    targetSlo: 95,
    targetDropMax: 3.0,
    summary: 'Full enterprise Zabbix 8.0 stress test: 16k+ NVPS, 14k OTLP/s, unreachable switches, 256KB JSON items, LLD x6, 16h Value Cache, WAN flap, PG failover, and core alert storm!',
    hint: 'Proxy: 3x HA + Hybrid 1G + Async + Unreachable>=15 + APM + Edge Preproc. Preproc: Trappers>=25 + Preproc>=16 + Config 1G + Discard Unchanged. Syncer: HC 1G + VC 1G + 8-16 Syncers + CEP. DB: ClickHouse + Multi-Host HA + 8G + IOPS 3.',
    configOverrides: {
      proxy: { replicas: 1, mode: 'active', bufferMode: 'memory', bufferMb: 64, pollers: 10, unreachablePollers: 1, asyncPollers: false, timeoutS: 30, apmCollector: false, telemetryQueryPollers: 0, edgePreproc: false },
      preproc: { trappers: 2, preprocessors: 4, configCacheMb: 64, discardUnchanged: false, haStandby: false },
      syncer: { historyCacheMb: 64, valueCacheMb: 16, dbSyncers: 32, escalators: 1, alerters: 1, cepEnabled: false, triggerDeps: false },
      db: { engine: 'standard', multiHostHa: false, bufferPoolGb: 1, iopsTier: 1, housekeeperMaxDel: 50000, historyRetentionDays: 90 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 2600, itemsPerHost: 180, avgIntervalS: 30,
      agentRatio: 0.45, snmpRatio: 0.25, httpDepRatio: 0.30,
      unreachablePct: 0.12, snmpBulk: true, activeAgents: true,
      depJsonKb: 256, lldMult: 6.0, triggerWindowH: 16, otlpRate: 14000,
      alertStorm: true,
      events: [
        { at: 7, dur: 12, label: 'WAN Flap + Housekeeper Sweep', wanDrop: true, housekeeperActive: true },
        { at: 22, dur: 12, label: 'PG Primary Failover + Core Alert Storm', dbPrimaryDown: true, alertStorm: true },
        { at: 38, dur: 14, label: 'Peak Enterprise Burst (+25%)', mult: 1.25 },
      ],
    },
  },
  {
    id: 'endless',
    code: 'ON-CALL',
    name: '13 · Endless Zabbix On-Call Chaos (Ranked)',
    severity: 'LIVE',
    endless: true,
    budget: 580,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 92,
    targetDropMax: 5.0,
    summary: 'Endless Zabbix 8.0 on-call shift with escalating waves of real monitoring chaos (unreachable floods, WAN drops, LLD spikes, PG failovers, OTLP bursts, alert storms).',
    hint: 'Build a resilient Zabbix 8.0 HA architecture early and adapt as chaos alerts roll in.',
    configOverrides: {
      proxy: { replicas: 2, bufferMode: 'hybrid', bufferMb: 256, asyncPollers: true, unreachablePollers: 15, apmCollector: true, telemetryQueryPollers: 4 },
      preproc: { trappers: 25, preprocessors: 16, configCacheMb: 256, discardUnchanged: true },
      syncer: { historyCacheMb: 256, valueCacheMb: 256, dbSyncers: 8, cepEnabled: true },
      db: { engine: 'timescaledb', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: {
      hosts: 1100, itemsPerHost: 130, avgIntervalS: 30,
      unreachablePct: 0.03, depJsonKb: 32, lldMult: 1.5, triggerWindowH: 4, otlpRate: 2500, events: [],
    },
  },
  {
    id: 'sandbox',
    code: 'LAB',
    name: '14 · Live Zabbix 7/8 Simulation Lab (Full Control)',
    severity: 'SANDBOX',
    sandbox: true,
    budget: 9999,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 95,
    targetDropMax: 2.0,
    summary: 'Full Zabbix 7.0 LTS & 8.0 LTS sandbox: dial Hosts, NVPS, Unreachable %, LLD, JSON payloads, 8.0 OTLP APM, ClickHouse, CEP, Proxy Hybrid Buffer, and paste your own zabbix_server.conf / zabbix_proxy.conf.',
    hint: 'Use 0·Estate for NVPS sliders & topologies, Config -> Import to paste your own Zabbix 7/8 conf, or Wire to inspect live Zabbix JSON / OTLP frames.',
    configOverrides: {
      proxy: { replicas: 2, mode: 'active', bufferMode: 'hybrid', bufferMb: 256, pollers: 20, unreachablePollers: 15, asyncPollers: true, timeoutS: 3, apmCollector: true, telemetryQueryPollers: 4, edgePreproc: false },
      preproc: { trappers: 25, preprocessors: 16, configCacheMb: 256, discardUnchanged: false, haStandby: true },
      syncer: { historyCacheMb: 256, trendCacheMb: 128, valueCacheMb: 256, dbSyncers: 8, escalators: 2, alerters: 4, cepEnabled: true, triggerDeps: false },
      db: { engine: 'clickhouse', multiHostHa: true, bufferPoolGb: 4, iopsTier: 2, housekeeperMaxDel: 5000, historyRetentionDays: 30 },
    },
    limits: { ...DEFAULT_LIMITS },
    workload: { ...DEFAULT_WORKLOAD },
  },
];

export function cloneConfig(overrides = {}) {
  return {
    proxy:   { ...DEFAULT_CONFIG.proxy,   ...(overrides.proxy || {}) },
    preproc: { ...DEFAULT_CONFIG.preproc, ...(overrides.preproc || {}) },
    syncer:  { ...DEFAULT_CONFIG.syncer,  ...(overrides.syncer || {}) },
    db:      { ...DEFAULT_CONFIG.db,      ...(overrides.db || {}) },
  };
}

export function cloneWorkload(overrides = {}) {
  return {
    ...DEFAULT_WORKLOAD,
    ...overrides,
    events: Array.isArray(overrides.events) ? overrides.events.map((e) => ({ ...e })) : [],
  };
}

export function cloneTopology(overrides = {}) {
  return { ...DEFAULT_TOPOLOGY, ...(overrides || {}) };
}
