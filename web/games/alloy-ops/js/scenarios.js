// 7 Realistic SRE Incident Scenarios + Endless On-Call Chaos + Free Lab Sandbox for Alloy Ops.
// Every incident starts with an authentic misconfiguration + live traffic anomaly so the player
// diagnoses drops, 413/429/502/504 errors, cardinality explosions, OOMKills, and retry storms!

export const DEFAULT_CONFIG = {
  collector: {
    replicas: 2,
    scrapeInterval: 15,     // 5 | 15 | 30 | 60 seconds
    batchSize: 4096,        // 256 | 1024 | 4096 | 16384
    batchTimeoutMs: 1000,   // 200 | 1000 | 2000 | 5000
    compression: 'gzip',    // 'none' | 'gzip' | 'zstd'
    memoryLimiter: true,
    dropHighCard: false,
    dropDebugLogs: false,
    walEnabled: true,
    queueSize: 4000,        // 500 | 2000 | 4000 | 12000
  },
  nginx: {
    workers: 2,
    keepalive: true,
    clientMaxBodyMb: 4,     // 1 | 4 | 16 | 64
    rateLimitRps: 0,        // 0 (off) | 80 | 200 | 450 | 900
    burst: 100,             // 20 | 100 | 300
    proxyReadTimeoutS: 15,  // 5 | 15 | 30 | 60
    lbAlgo: 'least_conn',   // 'round_robin' | 'least_conn' | 'consistent_hash'
  },
  gateway: {
    replicas: 2,
    clustering: true,
    memoryLimiter: true,
    dropHighCard: false,
    dropDebugLogs: false,
    tailSampling: false,
    samplePct: 20,          // 10 | 20 | 50 | 100
    batchSize: 4096,        // 512 | 2048 | 8192 | 16384
    compression: 'zstd',    // 'none' | 'gzip' | 'zstd'
  },
  ingester: {
    replicas: 2,
    walBuffer: 15000,       // 1500 | 5000 | 15000 | 50000
    maxShards: 16,          // 2 | 8 | 16 | 48
    retryEnabled: true,
    retryBackoff: 'exponential', // 'aggressive' | 'exponential'
    retryJitter: true,
    memoryLimiter: true,
  },
};

export const DEFAULT_LGTM = {
  mimirMaxRate: 28000,      // samples/sec
  mimirMaxSeries: 45000,    // max_global_series_per_user
  lokiMaxMbSec: 18,         // MB/sec
  lokiMaxStreams: 12000,    // max active log streams
  tempoMaxSpans: 14000,     // spans/sec
};

export const SCENARIOS = [
  {
    id: 'inc-1',
    code: 'INC-01',
    name: '01 · NGINX 413 Payload Storm',
    severity: 'SEV-2',
    budget: 340,
    durationSec: 42,
    holdSec: 14,
    targetSlo: 97,
    targetDropMax: 2.0,
    summary: 'Collectors are sending huge uncompressed OTLP batches straight into NGINX’s default 1 MB body limit, causing massive HTTP 413 drops and keepalive port exhaustion (502).',
    hint: 'Click NGINX → raise client_max_body_size (≥4–16 MB) & enable upstream keepalive. Click Collector → enable zstd/gzip compression and right-size send_batch_size.',
    configOverrides: {
      collector: { batchSize: 16384, compression: 'none', walEnabled: false, queueSize: 2000 },
      nginx: { workers: 1, keepalive: false, clientMaxBodyMb: 1, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, compression: 'none' },
      ingester: { replicas: 2, maxShards: 16 },
    },
    lgtm: { ...DEFAULT_LGTM },
    workload: {
      baseMetrics: 11000,
      baseSeries: 18000,
      baseLogs: 3200,
      debugRatio: 0.15,
      baseTraces: 4500,
      errorTraceRatio: 0.08,
      cardMult: 1.0,
      logStreamMult: 1.0,
      events: [
        { at: 14, dur: 12, label: 'Batch Burst (+45% Traffic)', mult: 1.45 },
      ],
    },
  },
  {
    id: 'inc-2',
    code: 'INC-02',
    name: '02 · Cardinality Bomb (user_id)',
    severity: 'SEV-1',
    budget: 360,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'A bad checkout deploy attached high-cardinality `user_id` and `request_uuid` labels to Prometheus metrics and Loki logs. Active series exploded past Mimir’s 45k ceiling!',
    hint: 'Click Collector or Gateway Alloy → enable Cardinality Guard (`prometheus.relabel` drop rules). Scaling replicas alone cannot beat Mimir’s per-tenant series limit!',
    configOverrides: {
      collector: { replicas: 2, dropHighCard: false, memoryLimiter: true, compression: 'gzip' },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 8 },
      gateway: { replicas: 2, dropHighCard: false, memoryLimiter: false },
      ingester: { replicas: 2, maxShards: 16 },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxSeries: 45000, lokiMaxStreams: 12000 },
    workload: {
      baseMetrics: 14000,
      baseSeries: 22000,
      baseLogs: 4000,
      debugRatio: 0.12,
      baseTraces: 4000,
      errorTraceRatio: 0.07,
      cardMult: 5.2,
      logStreamMult: 4.5,
      events: [
        { at: 10, dur: 28, label: 'Deploy v4.18: user_id + request_uuid Explosion (×7.5)', cardMult: 7.5, logStreamMult: 6.0 },
      ],
    },
  },
  {
    id: 'inc-3',
    code: 'INC-03',
    name: '03 · Retry Storm Death Spiral',
    severity: 'SEV-1',
    budget: 390,
    durationSec: 52,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 3.0,
    summary: 'Mimir & Loki suffer a rolling 14-second 503 distributor brownout. Aggressive retries with zero jitter and a tiny WAL are amplifying traffic ×3 and timing out NGINX (504)!',
    hint: 'Click Ingester Alloy → increase WAL Disk Buffer (15k–50k), switch Retry Backoff to Exponential + enable Jitter. Click NGINX → raise proxy_read_timeout (≥30s).',
    configOverrides: {
      collector: { replicas: 2, walEnabled: false, queueSize: 1000, memoryLimiter: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 16, proxyReadTimeoutS: 5 },
      gateway: { replicas: 2, memoryLimiter: false },
      ingester: { replicas: 2, walBuffer: 1500, maxShards: 8, retryEnabled: true, retryBackoff: 'aggressive', retryJitter: false, memoryLimiter: false },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 30000, lokiMaxMbSec: 20 },
    workload: {
      baseMetrics: 13000,
      baseSeries: 21000,
      baseLogs: 3600,
      debugRatio: 0.1,
      baseTraces: 4800,
      errorTraceRatio: 0.09,
      cardMult: 1.0,
      logStreamMult: 1.0,
      events: [
        { at: 6, dur: 14, label: 'LGTM Distributor Brownout (HTTP 503)', mimirBrownout: true, lokiBrownout: true },
        { at: 28, dur: 10, label: 'Secondary Mimir Compactor Stall (503)', mimirBrownout: true },
      ],
    },
  },
  {
    id: 'inc-4',
    code: 'INC-04',
    name: '04 · OOMKill Cascade & Backpressure',
    severity: 'SEV-1',
    budget: 410,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 3.0,
    summary: 'A 3× traffic flash-crowd is hitting unguarded Gateway & Collector pods with `memory_limiter` disabled, triggering continuous OOMKill restarts that wipe every in-flight buffer!',
    hint: 'Enable `memory_limiter` across Collector, Gateway & Ingester! Enable Collector WAL, scale Gateway/Ingester replicas within budget, and set NGINX least_conn.',
    configOverrides: {
      collector: { replicas: 2, memoryLimiter: false, walEnabled: false, batchSize: 1024, compression: 'none' },
      nginx: { workers: 2, keepalive: false, clientMaxBodyMb: 16, lbAlgo: 'round_robin', rateLimitRps: 0 },
      gateway: { replicas: 1, clustering: false, memoryLimiter: false, batchSize: 512 },
      ingester: { replicas: 1, walBuffer: 5000, maxShards: 8, memoryLimiter: false },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 42000, lokiMaxMbSec: 26, tempoMaxSpans: 22000 },
    workload: {
      baseMetrics: 14000,
      baseSeries: 24000,
      baseLogs: 4200,
      debugRatio: 0.15,
      baseTraces: 5500,
      errorTraceRatio: 0.08,
      cardMult: 1.2,
      logStreamMult: 1.2,
      events: [
        { at: 5, dur: 18, label: 'Flash Crowd Spike (×2.8 Load)', mult: 2.8 },
        { at: 28, dur: 14, label: 'Aftershock Traffic Wave (×2.4 Load)', mult: 2.4 },
      ],
    },
  },
  {
    id: 'inc-5',
    code: 'INC-05',
    name: '05 · Trace Tsunami (Tail Sampling)',
    severity: 'SEV-2',
    budget: 380,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'A noisy gRPC healthcheck loop floods Tempo with 36k spans/sec (94% healthy 2xx noise, 6% critical 500 error traces). Tempo is dropping everything — including real errors!',
    hint: 'Click Gateway Alloy → enable Tail Sampling (10–20% healthy traces, 100% errors kept!) AND enable Gateway Clustering + NGINX consistent_hash for full trace-ID assembly!',
    configOverrides: {
      collector: { replicas: 3, batchSize: 4096, compression: 'zstd', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 3, keepalive: true, clientMaxBodyMb: 16, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, clustering: false, tailSampling: false, samplePct: 100, memoryLimiter: true },
      ingester: { replicas: 2, maxShards: 16, walBuffer: 15000 },
    },
    lgtm: { ...DEFAULT_LGTM, tempoMaxSpans: 10000 },
    workload: {
      baseMetrics: 10000,
      baseSeries: 18000,
      baseLogs: 3000,
      debugRatio: 0.1,
      baseTraces: 28000,
      errorTraceRatio: 0.06,
      cardMult: 1.0,
      logStreamMult: 1.0,
      events: [
        { at: 8, dur: 26, label: 'Healthcheck Span Flood (38k spans/s)', traceMult: 1.45 },
      ],
    },
  },
  {
    id: 'inc-6',
    code: 'INC-06',
    name: '06 · Debug Log Flood & Loki 429',
    severity: 'SEV-2',
    budget: 360,
    durationSec: 45,
    holdSec: 14,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Someone accidentally left `LOG_LEVEL=DEBUG` on in production! 80% verbose JSON debug chatter is pegging Loki’s MB/s quota and causing critical ERROR logs to drop with 429.',
    hint: 'Click Collector Alloy → enable Drop DEBUG Logs (`loki.process` / filter) right at the edge! Also enable zstd compression and check Ingester shards.',
    configOverrides: {
      collector: { replicas: 2, dropDebugLogs: false, compression: 'none', batchSize: 2048, memoryLimiter: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 16 },
      gateway: { replicas: 2, dropDebugLogs: false, memoryLimiter: true },
      ingester: { replicas: 2, maxShards: 8, walBuffer: 15000 },
    },
    lgtm: { ...DEFAULT_LGTM, lokiMaxMbSec: 12, lokiMaxStreams: 10000 },
    workload: {
      baseMetrics: 11000,
      baseSeries: 19000,
      baseLogs: 24000,
      debugRatio: 0.80,
      baseTraces: 4500,
      errorTraceRatio: 0.08,
      cardMult: 1.0,
      logStreamMult: 1.8,
      events: [
        { at: 10, dur: 24, label: 'DEBUG SQL Dump Surge (+50% Logs)', logMult: 1.5, debugRatio: 0.84 },
      ],
    },
  },
  {
    id: 'inc-7',
    code: 'INC-07',
    name: '07 · Black Friday Full LGTM Meltdown',
    severity: 'SEV-0',
    budget: 560,
    durationSec: 60,
    holdSec: 18,
    targetSlo: 95,
    targetDropMax: 3.0,
    summary: 'Peak Black Friday! Simultaneous cardinality spike, trace tsunami, verbose DEBUG logs, NGINX keepalive saturation, AND a 10-second Mimir brownout. Keep Grafana green!',
    hint: 'Full SRE playbook: Edge dropHighCard + dropDebugLogs + zstd + WAL; NGINX keepalive + 16MB body + 30s timeout + consistent_hash; Gateway cluster + Tail Sampling; Ingester large WAL + Exp Backoff + Jitter!',
    configOverrides: {
      collector: { replicas: 2, scrapeInterval: 5, batchSize: 16384, compression: 'none', memoryLimiter: false, dropHighCard: false, dropDebugLogs: false, walEnabled: false, queueSize: 2000 },
      nginx: { workers: 2, keepalive: false, clientMaxBodyMb: 1, proxyReadTimeoutS: 5, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, clustering: false, memoryLimiter: false, dropHighCard: false, tailSampling: false, samplePct: 100 },
      ingester: { replicas: 2, walBuffer: 5000, maxShards: 8, retryEnabled: true, retryBackoff: 'aggressive', retryJitter: false, memoryLimiter: false },
    },
    lgtm: { mimirMaxRate: 36000, mimirMaxSeries: 50000, lokiMaxMbSec: 18, lokiMaxStreams: 14000, tempoMaxSpans: 12000 },
    workload: {
      baseMetrics: 16000,
      baseSeries: 24000,
      baseLogs: 19000,
      debugRatio: 0.72,
      baseTraces: 26000,
      errorTraceRatio: 0.07,
      cardMult: 4.5,
      logStreamMult: 4.0,
      events: [
        { at: 8, dur: 16, label: 'Black Friday Surge (×1.6) + Label Bomb', mult: 1.6, cardMult: 6.5 },
        { at: 26, dur: 11, label: 'Mimir Ingester Rolling Restart (503)', mimirBrownout: true, mult: 1.35 },
        { at: 40, dur: 14, label: 'Checkout Retry Trace Surge', traceMult: 1.6, logMult: 1.4 },
      ],
    },
  },
  {
    id: 'endless',
    code: 'ON-CALL',
    name: '08 · Endless On-Call Chaos (Ranked)',
    severity: 'LIVE',
    endless: true,
    budget: 580,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 92,
    targetDropMax: 5.0,
    summary: 'Endless on-call shift with escalating waves of real production chaos (cardinality bombs, LGTM brownouts, traffic surges, trace floods). Keep SLO above 75% to stay on shift and set a Top 10 score!',
    hint: 'Build a resilient architecture early, adapt dynamically as chaos alerts roll in, and avoid blowing your infra budget or SLO error budget!',
    configOverrides: {
      collector: { replicas: 2, compression: 'gzip', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 8, proxyReadTimeoutS: 15 },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true },
      ingester: { replicas: 2, walBuffer: 15000, maxShards: 16, retryEnabled: true, retryBackoff: 'exponential', retryJitter: true, memoryLimiter: true },
    },
    lgtm: { mimirMaxRate: 38000, mimirMaxSeries: 52000, lokiMaxMbSec: 20, lokiMaxStreams: 15000, tempoMaxSpans: 14000 },
    workload: {
      baseMetrics: 13000,
      baseSeries: 21000,
      baseLogs: 6000,
      debugRatio: 0.25,
      baseTraces: 7500,
      errorTraceRatio: 0.08,
      cardMult: 1.0,
      logStreamMult: 1.0,
      events: [],
    },
  },
  {
    id: 'sandbox',
    code: 'LAB',
    name: '09 · Free Architecture Sandbox',
    severity: 'SANDBOX',
    sandbox: true,
    budget: 9999,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 95,
    targetDropMax: 2.0,
    summary: 'Unlimited budget observability lab! Inject Cardinality Bombs, LGTM 503 Brownouts, Trace Storms, or Debug Log Floods on demand and watch real-time Alloy / NGINX / LGTM River configs respond.',
    hint: 'Click any tier to tune settings & inspect its generated Alloy River / nginx.conf config. Use the Chaos Injector buttons below to stress-test your stack!',
    configOverrides: {},
    lgtm: { ...DEFAULT_LGTM },
    workload: {
      baseMetrics: 12000,
      baseSeries: 20000,
      baseLogs: 5000,
      debugRatio: 0.2,
      baseTraces: 6000,
      errorTraceRatio: 0.08,
      cardMult: 1.0,
      logStreamMult: 1.0,
      events: [],
    },
  },
];

export function cloneConfig(overrides = {}) {
  return {
    collector: { ...DEFAULT_CONFIG.collector, ...(overrides.collector || {}) },
    nginx: { ...DEFAULT_CONFIG.nginx, ...(overrides.nginx || {}) },
    gateway: { ...DEFAULT_CONFIG.gateway, ...(overrides.gateway || {}) },
    ingester: { ...DEFAULT_CONFIG.ingester, ...(overrides.ingester || {}) },
  };
}
