// 12 Realistic OpenTelemetry & Grafana Alloy SRE Incidents + Endless On-Call + Live OTel Simulation Lab.
// Supports multiple config standards (OTel v0.120+, OTel v0.100, Alloy v1.9+ Multi-Signal WAL, Alloy v1.2),
// swappable pipeline topologies, all 4 OTel signals (Metrics, Logs, Traces, Profiles),
// combinatorial cardinality, Explicit vs Exponential histograms, OTLP/gRPC HTTP/2 pinning,
// NGINX host-header X-Scope-OrgID multi-tenancy, spanmetrics/servicegraph, and PII redaction.

export const CONFIG_STANDARDS = [
  { id: 'otel_120', label: 'OTel v0.120+ (Latest)', family: 'otel' },
  { id: 'otel_100', label: 'OTel v0.100 (Classic)', family: 'otel' },
  { id: 'alloy_19', label: 'Alloy v1.9+ (Multi-WAL)', family: 'alloy' },
  { id: 'alloy_12', label: 'Alloy v1.2 (Classic)', family: 'alloy' },
];

export const DEFAULT_TOPOLOGY = {
  collector: true,
  nginx: true,
  gateway: true,
  ingester: true,
};

export const TOPOLOGY_PRESETS = [
  {
    id: 'enterprise_5',
    label: '5-Tier Enterprise',
    desc: 'Collector -> NGINX Proxy -> Gateway Pool -> Ingester/WAL -> Backends.',
    topology: { collector: true, nginx: true, gateway: true, ingester: true },
  },
  {
    id: 'otel_ref_2',
    label: '2-Tier OTel Ref',
    desc: 'Collector (loadbalancing) -> Gateway Pool -> Backends (bypasses Proxy & Ingester).',
    topology: { collector: true, nginx: false, gateway: true, ingester: false },
    config: { collector: { loadBalanceExporter: true, protocol: 'otlp_grpc' }, gateway: { clustering: true } },
  },
  {
    id: 'gateway_only',
    label: 'Gateway-Only',
    desc: 'Workloads -> NGINX Proxy -> Gateway Pool -> Backends (no Edge DaemonSet).',
    topology: { collector: false, nginx: true, gateway: true, ingester: false },
  },
  {
    id: 'direct_agent',
    label: 'Direct Agent',
    desc: 'Workloads -> Edge Collector -> Backends directly (no Proxy, Gateway, or Ingester).',
    topology: { collector: true, nginx: false, gateway: false, ingester: false },
  },
];

export const DEFAULT_CONFIG = {
  collector: {
    replicas: 2,
    protocol: 'otlp_http',      // 'otlp_http' | 'otlp_grpc'
    scrapeInterval: 15,         // 5 | 15 | 30 | 60 seconds
    batchSize: 4096,            // 256 | 1024 | 4096 | 16384
    batchMaxSize: 4096,         // 0 (unbounded) | 2048 | 4096 | 8192
    batchTimeoutMs: 1000,       // 200 | 1000 | 2000 | 5000
    compression: 'gzip',        // 'none' | 'gzip' | 'zstd' | 'snappy'
    memoryLimiter: true,
    memLimiterFirst: true,      // Must run first in processors list!
    memLimitMb: 512,            // Per-pod memory_limiter limit_mib (512 | 1024 | 2048 | 4096)
    profilesEnabled: true,      // 4th OTel signal (Profiles -> Pyroscope); toggle OFF for 3-signal LGTM
    k8sAttributes: true,
    headSamplePct: 100,         // 100 | 50 | 20 | 10 (probabilistic_sampler at edge)
    dropHighCard: false,
    dropDebugLogs: false,
    redactPii: false,
    walEnabled: true,
    queueSize: 4000,            // 500 | 2000 | 4000 | 12000
    loadBalanceExporter: false, // OTel loadbalancing exporter by traceID
  },
  nginx: {
    workers: 2,
    proxyMode: 'l7',            // 'l7' (HTTP/gRPC aware) | 'l4_tcp' (pins HTTP/2 gRPC streams!)
    keepalive: true,
    clientMaxBodyMb: 4,         // 1 | 4 | 16 | 64
    grpcMaxRecvMb: 4,           // 4 | 16 | 32 (gRPC max_recv_msg_size_mib)
    rateLimitRps: 0,            // 0 (off) | 80 | 200 | 450 | 900
    burst: 100,                 // 20 | 100 | 300
    proxyReadTimeoutS: 15,      // 5 | 15 | 30 | 60
    lbAlgo: 'least_conn',       // 'round_robin' | 'least_conn' | 'consistent_hash'
    tenantHostHeader: false,    // Optional: map $host -> X-Scope-OrgID
    strictTenantHost: true,     // Return 403 on unknown $host when tenantHostHeader is ON
  },
  gateway: {
    replicas: 2,
    clustering: true,
    memoryLimiter: true,
    memLimitMb: 1024,           // Per-pod memory_limiter limit_mib (512 | 1024 | 2048 | 4096)
    dropHighCard: false,
    dropDebugLogs: false,
    redactPii: false,
    spanMetrics: false,
    spanMetricsOrder: 'before_tail', // 'before_tail' | 'after_tail'
    serviceGraph: false,        // servicegraph connector
    tenantRouting: false,       // headers_setter / routing connector preserving X-Scope-OrgID
    tailSampling: false,
    decisionWaitS: 5,           // 2 | 5 | 10 seconds
    samplePct: 20,              // 10 | 20 | 50 | 100
    batchSize: 4096,            // 512 | 2048 | 8192 | 16384
    compression: 'zstd',        // 'none' | 'gzip' | 'zstd'
  },
  ingester: {
    replicas: 2,
    walBuffer: 15000,           // 1500 | 5000 | 15000 | 50000
    lokiWal: true,              // Grafana Alloy v1.8+/1.9+ native loki.write WAL
    otlpFileWal: true,          // otelcol.storage.file / file_storage WAL
    maxShards: 16,              // 2 | 8 | 16 | 48
    retryEnabled: true,
    retryBackoff: 'exponential', // 'aggressive' | 'exponential'
    retryJitter: true,
    memoryLimiter: true,
    memLimitMb: 1024,           // Per-pod memory_limiter limit_mib (512 | 1024 | 2048 | 4096)
    temporality: 'cumulative',  // 'cumulative' | 'delta'
  },
};

export const DEFAULT_LGTM = {
  mimirMaxRate: 28000,
  mimirMaxSeries: 45000,
  lokiMaxMbSec: 18,
  lokiMaxStreams: 12000,
  tempoMaxSpans: 14000,
  pyroscopeMaxSamples: 12000,
  mimirBrownout: false,
  lokiBrownout: false,
  tempoBrownout: false,
  pyroscopeBrownout: false,
  addedLatencyMs: 0,
};

export const DEFAULT_WORKLOAD = {
  baseMetrics: 12000,
  services: 20,
  metricsPerSvc: 40,
  baseSeries: 20000,
  cardMult: 1.0,
  histogramMode: 'exponential', // 'exponential' | 'explicit_15'
  temporality: 'cumulative',    // 'cumulative' | 'delta'
  baseLogs: 5000,
  debugRatio: 0.20,
  avgLogBytes: 560,
  logStreamMult: 1.0,
  structuredMetadata: false,
  baseTraces: 6000,
  spansPerTrace: 12,
  errorTraceRatio: 0.08,
  slowTraceRatio: 0.05,
  baseProfiles: 3200,
  piiEnabled: false,
  pattern: 'sine',              // 'steady' | 'sine' | 'burst' | 'flash'
  events: [],
};

export const LAB_PRESETS = [
  {
    id: 'baseline',
    label: 'Healthy Baseline',
    desc: 'Balanced 4-signal OTLP workload (Metrics, Logs, Traces, Profiles) under default quotas.',
    topology: { collector: true, nginx: true, gateway: true, ingester: true },
    config: {
      collector: { replicas: 2, protocol: 'otlp_grpc', loadBalanceExporter: false, batchSize: 4096, batchMaxSize: 4096, compression: 'zstd', headSamplePct: 100, memoryLimiter: true, memLimiterFirst: true, walEnabled: true },
      nginx: { workers: 2, proxyMode: 'l7', keepalive: true, clientMaxBodyMb: 16, grpcMaxRecvMb: 16, lbAlgo: 'consistent_hash', rateLimitRps: 0, tenantHostHeader: true },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true, spanMetrics: true, spanMetricsOrder: 'before_tail', serviceGraph: false, tenantRouting: true, tailSampling: false },
      ingester: { replicas: 2, walBuffer: 15000, lokiWal: true, otlpFileWal: true, maxShards: 16, retryEnabled: true, retryBackoff: 'exponential', retryJitter: true, memoryLimiter: true },
    },
    workload: {
      baseMetrics: 12000, services: 20, metricsPerSvc: 40, cardMult: 1.0,
      histogramMode: 'exponential', temporality: 'cumulative',
      baseLogs: 5000, debugRatio: 0.20, avgLogBytes: 560, logStreamMult: 1.0, structuredMetadata: true,
      baseTraces: 6000, spansPerTrace: 12, errorTraceRatio: 0.08, slowTraceRatio: 0.05,
      baseProfiles: 3200, piiEnabled: false, pattern: 'sine',
    },
    lgtm: { mimirBrownout: false, lokiBrownout: false, tempoBrownout: false, pyroscopeBrownout: false, addedLatencyMs: 0 },
  },
  {
    id: 'card_bomb',
    label: 'Cardinality Bomb',
    desc: 'Unbounded user.id + request.uuid attributes explode Mimir active series & Loki streams.',
    workload: {
      baseMetrics: 16000, services: 28, metricsPerSvc: 45, cardMult: 8.5,
      histogramMode: 'exponential', temporality: 'cumulative',
      baseLogs: 7500, debugRatio: 0.20, avgLogBytes: 620, logStreamMult: 7.5, structuredMetadata: false,
      baseTraces: 7000, spansPerTrace: 14, errorTraceRatio: 0.08, slowTraceRatio: 0.06,
      baseProfiles: 3500, piiEnabled: false, pattern: 'sine',
    },
  },
  {
    id: 'hist_bomb',
    label: 'Explicit Histogram Storm',
    desc: '15-bucket explicit histograms multiply Prometheus series ~4.8x; switch to Exponential Histograms to crush it.',
    workload: {
      baseMetrics: 18000, services: 32, metricsPerSvc: 45, cardMult: 1.4,
      histogramMode: 'explicit_15', temporality: 'cumulative',
      baseLogs: 4500, debugRatio: 0.15, avgLogBytes: 520, logStreamMult: 1.0, structuredMetadata: true,
      baseTraces: 9000, spansPerTrace: 16, errorTraceRatio: 0.09, slowTraceRatio: 0.08,
      baseProfiles: 4000, piiEnabled: false, pattern: 'sine',
    },
  },
  {
    id: 'grpc_pin',
    label: 'gRPC HTTP/2 Pinning',
    desc: 'OTLP/gRPC over L4 TCP LB pins persistent HTTP/2 streams onto Gateway Pod 0!',
    topology: { collector: true, nginx: true, gateway: true, ingester: true },
    config: {
      collector: { protocol: 'otlp_grpc', loadBalanceExporter: false, batchSize: 8192, batchMaxSize: 0, compression: 'none' },
      nginx: { proxyMode: 'l4_tcp', grpcMaxRecvMb: 4, lbAlgo: 'round_robin' },
      gateway: { replicas: 4, clustering: false, memoryLimiter: true },
    },
    workload: {
      baseMetrics: 18000, services: 24, metricsPerSvc: 40, cardMult: 1.2,
      histogramMode: 'exponential', temporality: 'cumulative',
      baseLogs: 11000, debugRatio: 0.25, avgLogBytes: 640, logStreamMult: 1.2, structuredMetadata: true,
      baseTraces: 16000, spansPerTrace: 18, errorTraceRatio: 0.08, slowTraceRatio: 0.07,
      baseProfiles: 5500, piiEnabled: false, pattern: 'burst',
    },
  },
  {
    id: 'trace_tsunami',
    label: 'Trace Tsunami + Spanmetrics',
    desc: '40k spans/s with deep 24-span fan-out. Compare Head Sampling vs Tail Sampling + spanmetrics ordering.',
    workload: {
      baseMetrics: 10000, services: 22, metricsPerSvc: 35, cardMult: 1.0,
      histogramMode: 'exponential', temporality: 'cumulative',
      baseLogs: 4500, debugRatio: 0.15, avgLogBytes: 540, logStreamMult: 1.0, structuredMetadata: true,
      baseTraces: 40000, spansPerTrace: 24, errorTraceRatio: 0.06, slowTraceRatio: 0.04,
      baseProfiles: 4200, piiEnabled: false, pattern: 'burst',
    },
  },
  {
    id: 'pii_debug',
    label: 'DEBUG Flood + PII Leak',
    desc: 'Production DEBUG chatter (85%) with raw email/auth tokens in log and span attributes.',
    workload: {
      baseMetrics: 11000, services: 20, metricsPerSvc: 40, cardMult: 1.1,
      histogramMode: 'exponential', temporality: 'cumulative',
      baseLogs: 32000, debugRatio: 0.85, avgLogBytes: 1100, logStreamMult: 2.8, structuredMetadata: false,
      baseTraces: 8000, spansPerTrace: 14, errorTraceRatio: 0.09, slowTraceRatio: 0.06,
      baseProfiles: 3000, piiEnabled: true, pattern: 'sine',
    },
  },
  {
    id: 'black_friday',
    label: 'Black Friday Full Meltdown',
    desc: 'Extreme 4-signal surge, explicit histograms, cardinality explosion, PII leak, and Mimir 503 brownout.',
    workload: {
      baseMetrics: 32000, services: 45, metricsPerSvc: 50, cardMult: 6.5,
      histogramMode: 'explicit_15', temporality: 'cumulative',
      baseLogs: 28000, debugRatio: 0.78, avgLogBytes: 880, logStreamMult: 5.5, structuredMetadata: false,
      baseTraces: 38000, spansPerTrace: 22, errorTraceRatio: 0.10, slowTraceRatio: 0.10,
      baseProfiles: 14000, piiEnabled: true, pattern: 'flash',
    },
    lgtm: { mimirBrownout: true, lokiBrownout: false, tempoBrownout: false, pyroscopeBrownout: false, addedLatencyMs: 250 },
  },
];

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
    summary: 'Collectors send huge uncompressed OTLP/HTTP batches (unbounded send_batch_max_size) into NGINX 1 MB body limit, causing permanent HTTP 413 drops and keepalive port exhaustion (502).',
    hint: 'Click Proxy -> raise client_max_body_size (>=4-16 MB) & enable keepalive. Click Collector -> enable zstd/gzip compression and cap send_batch_size / send_batch_max_size.',
    configOverrides: {
      collector: { protocol: 'otlp_http', batchSize: 16384, batchMaxSize: 0, compression: 'none', walEnabled: false, queueSize: 2000 },
      nginx: { workers: 1, proxyMode: 'l7', keepalive: false, clientMaxBodyMb: 1, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, compression: 'none' },
      ingester: { replicas: 2, maxShards: 16 },
    },
    lgtm: { ...DEFAULT_LGTM },
    workload: {
      baseMetrics: 11000, services: 18, metricsPerSvc: 40, baseSeries: 18000,
      baseLogs: 3200, debugRatio: 0.15, baseTraces: 4500, errorTraceRatio: 0.08,
      baseProfiles: 1800, cardMult: 1.0, logStreamMult: 1.0,
      events: [{ at: 14, dur: 12, label: 'Batch Burst (+45% Traffic)', mult: 1.45 }],
    },
  },
  {
    id: 'inc-2',
    code: 'INC-02',
    name: '02 · Cardinality Bomb (user.id)',
    severity: 'SEV-1',
    budget: 360,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'A bad checkout deploy attached high-cardinality user.id and request.uuid attributes to metrics and logs. Active series exploded past Mimir 45k limit!',
    hint: 'Click Collector or Gateway -> enable OTTL Cardinality Guard (transform/relabel drop rules). Scaling replicas alone cannot beat Mimir per-tenant series quota.',
    configOverrides: {
      collector: { replicas: 2, dropHighCard: false, memoryLimiter: true, compression: 'gzip' },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 16 },
      gateway: { replicas: 2, dropHighCard: false, memoryLimiter: false },
      ingester: { replicas: 2, maxShards: 16 },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxSeries: 45000, lokiMaxStreams: 12000 },
    workload: {
      baseMetrics: 14000, services: 22, metricsPerSvc: 40, baseSeries: 22000,
      baseLogs: 4000, debugRatio: 0.12, baseTraces: 4000, errorTraceRatio: 0.07,
      baseProfiles: 2000, cardMult: 5.2, logStreamMult: 4.5,
      events: [{ at: 10, dur: 28, label: 'Deploy v4.18: user.id + request.uuid Explosion (x7.5)', cardMult: 7.5, logStreamMult: 6.0 }],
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
    summary: 'Mimir & Loki suffer a rolling 14s HTTP 503 distributor brownout. Aggressive retries with zero jitter and a tiny WAL amplify traffic 3x and trigger NGINX 504 timeouts.',
    hint: 'Click Ingester -> raise WAL buffer (15k-50k), keep Loki Disk WAL ON, switch Retry Backoff to Exponential + Jitter. Click Proxy -> raise proxy_read_timeout (>=30s).',
    configOverrides: {
      collector: { replicas: 2, walEnabled: false, queueSize: 1000, memoryLimiter: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 16, proxyReadTimeoutS: 5 },
      gateway: { replicas: 2, memoryLimiter: false },
      ingester: { replicas: 2, walBuffer: 1500, lokiWal: false, maxShards: 8, retryEnabled: true, retryBackoff: 'aggressive', retryJitter: false, memoryLimiter: false },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 30000, lokiMaxMbSec: 20 },
    workload: {
      baseMetrics: 13000, services: 21, metricsPerSvc: 40, baseSeries: 21000,
      baseLogs: 3600, debugRatio: 0.1, baseTraces: 4800, errorTraceRatio: 0.09,
      baseProfiles: 1800, cardMult: 1.0, logStreamMult: 1.0,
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
    budget: 430,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 3.0,
    summary: 'A 2.8x flash-crowd hits unguarded Collector and Gateway pods with memory_limiter disabled, causing continuous OOMKill restarts that wipe in-flight RAM queues.',
    hint: 'Enable memory_limiter on Collector, Gateway & Ingester. Enable Collector WAL, scale Collector/Gateway/Ingester to 3x within budget, and enable Proxy keepalive + least_conn.',
    configOverrides: {
      collector: { replicas: 2, memoryLimiter: false, walEnabled: false, batchSize: 1024, compression: 'none' },
      nginx: { workers: 2, keepalive: false, clientMaxBodyMb: 16, lbAlgo: 'round_robin', rateLimitRps: 0 },
      gateway: { replicas: 1, clustering: false, memoryLimiter: false, batchSize: 512 },
      ingester: { replicas: 1, walBuffer: 5000, maxShards: 8, memoryLimiter: false },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 42000, lokiMaxMbSec: 26, tempoMaxSpans: 22000 },
    workload: {
      baseMetrics: 14000, services: 24, metricsPerSvc: 40, baseSeries: 24000,
      baseLogs: 4200, debugRatio: 0.15, baseTraces: 5500, errorTraceRatio: 0.08,
      baseProfiles: 2200, cardMult: 1.2, logStreamMult: 1.2,
      events: [
        { at: 5, dur: 18, label: 'Flash Crowd Spike (x2.8 Load)', mult: 2.8 },
        { at: 28, dur: 14, label: 'Aftershock Traffic Wave (x2.4 Load)', mult: 2.4 },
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
    summary: 'A noisy gRPC healthcheck loop floods Tempo with 36k spans/sec (94% healthy 2xx noise, 6% critical 500 error traces). Tempo is dropping everything, including real errors.',
    hint: 'Click Gateway -> enable Tail Sampling (10-20% 2xx, 100% errors kept) + Clustering (or Collector loadbalancing exporter / Proxy TRACE_HASH) for full traceID assembly.',
    configOverrides: {
      collector: { replicas: 3, batchSize: 4096, compression: 'zstd', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 3, keepalive: true, clientMaxBodyMb: 16, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, clustering: false, tailSampling: false, samplePct: 100, memoryLimiter: true },
      ingester: { replicas: 2, maxShards: 16, walBuffer: 15000 },
    },
    lgtm: { ...DEFAULT_LGTM, tempoMaxSpans: 10000 },
    workload: {
      baseMetrics: 10000, services: 18, metricsPerSvc: 40, baseSeries: 18000,
      baseLogs: 3000, debugRatio: 0.1, baseTraces: 28000, spansPerTrace: 16,
      errorTraceRatio: 0.06, baseProfiles: 1800, cardMult: 1.0, logStreamMult: 1.0,
      events: [{ at: 8, dur: 26, label: 'Healthcheck Span Flood (38k spans/s)', traceMult: 1.45 }],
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
    summary: 'Someone left LOG_LEVEL=DEBUG on in production. 80% verbose 1.4KB JSON SQL debug dumps are pegging Loki 12 MB/s quota and dropping critical ERROR logs with 429.',
    hint: 'Click Collector -> enable Drop DEBUG Logs (OTTL filter processor) + zstd compression. Click Gateway -> enable zstd compression.',
    configOverrides: {
      collector: { replicas: 2, dropDebugLogs: false, compression: 'none', batchSize: 2048, memoryLimiter: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 16 },
      gateway: { replicas: 2, dropDebugLogs: false, compression: 'none', memoryLimiter: true },
      ingester: { replicas: 2, maxShards: 8, walBuffer: 15000 },
    },
    lgtm: { ...DEFAULT_LGTM, lokiMaxMbSec: 12, lokiMaxStreams: 10000 },
    workload: {
      baseMetrics: 11000, services: 19, metricsPerSvc: 40, baseSeries: 19000,
      baseLogs: 24000, debugRatio: 0.80, avgLogBytes: 1400,
      baseTraces: 4500, errorTraceRatio: 0.08, baseProfiles: 1500,
      cardMult: 1.0, logStreamMult: 1.8,
      events: [{ at: 10, dur: 24, label: 'DEBUG SQL Dump Surge (+50% Logs)', logMult: 1.5, debugRatio: 0.84 }],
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
    summary: 'Peak Black Friday: simultaneous cardinality spike, trace tsunami, verbose DEBUG logs, keepalive saturation, and a 10s Mimir brownout.',
    hint: 'Edge dropHighCard + dropDebugLogs + zstd + WAL; Proxy keepalive + 16MB body + 30s timeout + TRACE_HASH; Gateway cluster + Tail Sampling; Ingester large WAL + Exp Backoff + Jitter.',
    configOverrides: {
      collector: { replicas: 2, scrapeInterval: 5, batchSize: 16384, batchMaxSize: 0, compression: 'none', memoryLimiter: false, dropHighCard: false, dropDebugLogs: false, walEnabled: false, queueSize: 2000 },
      nginx: { workers: 2, keepalive: false, clientMaxBodyMb: 1, proxyReadTimeoutS: 5, lbAlgo: 'round_robin' },
      gateway: { replicas: 2, clustering: false, memoryLimiter: false, dropHighCard: false, tailSampling: false, samplePct: 100 },
      ingester: { replicas: 2, walBuffer: 5000, maxShards: 8, retryEnabled: true, retryBackoff: 'aggressive', retryJitter: false, memoryLimiter: false },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 36000, mimirMaxSeries: 50000, lokiMaxMbSec: 18, lokiMaxStreams: 14000, tempoMaxSpans: 12000 },
    workload: {
      baseMetrics: 16000, services: 24, metricsPerSvc: 40, baseSeries: 24000,
      baseLogs: 19000, debugRatio: 0.72, avgLogBytes: 900,
      baseTraces: 26000, errorTraceRatio: 0.07, baseProfiles: 4500,
      cardMult: 4.5, logStreamMult: 4.0,
      events: [
        { at: 8, dur: 16, label: 'Black Friday Surge (x1.6) + Label Bomb', mult: 1.6, cardMult: 6.5 },
        { at: 26, dur: 11, label: 'Mimir Ingester Rolling Restart (503)', mimirBrownout: true, mult: 1.35 },
        { at: 40, dur: 14, label: 'Checkout Retry Trace Surge', traceMult: 1.6, logMult: 1.4 },
      ],
    },
  },
  {
    id: 'inc-8',
    code: 'INC-08',
    name: '08 · gRPC HTTP/2 Pinning & 4MiB Limit',
    severity: 'SEV-1',
    budget: 450,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Collectors use OTLP/gRPC over an L4 TCP load balancer! Long-lived HTTP/2 streams pin onto Gateway Pod 0 while unbounded batches exceed gRPC 4 MiB max_recv_msg_size.',
    hint: 'Fix HTTP/2 pinning via Proxy L7 gRPC mode or Collector loadbalancing exporter. Cap send_batch_max_size (<=4k) + enable zstd or raise gRPC max_recv_msg_size_mib.',
    configOverrides: {
      collector: { replicas: 3, protocol: 'otlp_grpc', loadBalanceExporter: false, batchSize: 16384, batchMaxSize: 0, compression: 'none', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 3, proxyMode: 'l4_tcp', grpcMaxRecvMb: 4, keepalive: true, lbAlgo: 'round_robin' },
      gateway: { replicas: 4, clustering: false, memoryLimiter: true, tailSampling: true, samplePct: 20 },
      ingester: { replicas: 2, maxShards: 16, walBuffer: 15000, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 36000, tempoMaxSpans: 14000, pyroscopeMaxSamples: 12000 },
    workload: {
      baseMetrics: 16000, services: 24, metricsPerSvc: 40, baseSeries: 24000,
      baseLogs: 8000, debugRatio: 0.15, baseTraces: 20000, spansPerTrace: 18,
      errorTraceRatio: 0.08, baseProfiles: 4500, cardMult: 1.0, logStreamMult: 1.0,
      events: [{ at: 10, dur: 22, label: 'gRPC Stream Burst (+40% Traffic)', mult: 1.4 }],
    },
  },
  {
    id: 'inc-9',
    code: 'INC-09',
    name: '09 · Spanmetrics Bias, PII & Head Sampling',
    severity: 'SEV-2',
    budget: 430,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'Edge Head Sampling (20%) drops 80% of critical error traces, spanmetrics is wired AFTER tail_sampling (distorting RED metrics), and raw PII leaks into logs and spans.',
    hint: 'Collector -> set Head Sampling to 100% & enable OTTL PII Redaction. Gateway -> move spanmetrics BEFORE tail_sampling.',
    configOverrides: {
      collector: { replicas: 2, protocol: 'otlp_grpc', loadBalanceExporter: true, headSamplePct: 20, redactPii: false, compression: 'zstd', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 2, proxyMode: 'l7', keepalive: true, grpcMaxRecvMb: 16, lbAlgo: 'consistent_hash' },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true, tailSampling: true, samplePct: 20, spanMetrics: true, spanMetricsOrder: 'after_tail', redactPii: false },
      ingester: { replicas: 2, maxShards: 16, walBuffer: 15000, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxSeries: 55000, tempoMaxSpans: 12000 },
    workload: {
      baseMetrics: 11000, services: 20, metricsPerSvc: 35, baseSeries: 18000,
      baseLogs: 6500, debugRatio: 0.15, baseTraces: 24000, spansPerTrace: 14,
      errorTraceRatio: 0.09, baseProfiles: 3000, piiEnabled: true, cardMult: 1.0, logStreamMult: 1.0,
      events: [{ at: 12, dur: 20, label: 'Checkout Error Spike (14% Errors + PII)', errorTraceRatio: 0.14 }],
    },
  },
  {
    id: 'inc-10',
    code: 'INC-10',
    name: '10 · Multi-Tenant X-Scope-OrgID & Loki WAL',
    severity: 'SEV-1',
    budget: 410,
    durationSec: 48,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'Shared tenants breach single-tenant Mimir & Loki limits because NGINX $host -> X-Scope-OrgID is misconfigured on L4 TCP (L4_ORG), while Alloy loki.write Disk WAL is OFF during a Loki 503 brownout.',
    hint: 'Proxy -> switch to L7 HTTP/gRPC, enable X-Scope-OrgID from $host + Strict 403, raise proxy_read_timeout (>=30s). Gateway -> enable Tenant Routing. Ingester -> enable Loki Disk WAL + 50k WAL buffer.',
    configOverrides: {
      collector: { replicas: 2, protocol: 'otlp_grpc', compression: 'zstd', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 2, proxyMode: 'l4_tcp', tenantHostHeader: true, strictTenantHost: false, grpcMaxRecvMb: 16, keepalive: true, proxyReadTimeoutS: 10 },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true, tenantRouting: false },
      ingester: { replicas: 2, walBuffer: 5000, lokiWal: false, otlpFileWal: true, maxShards: 16, retryEnabled: true, retryBackoff: 'exponential', retryJitter: true, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxSeries: 36000, lokiMaxStreams: 2200, lokiMaxMbSec: 22 },
    workload: {
      baseMetrics: 14000, services: 42, metricsPerSvc: 40, baseSeries: 42000,
      baseLogs: 5500, debugRatio: 0.12, baseTraces: 5000, errorTraceRatio: 0.08,
      baseProfiles: 2000, cardMult: 1.0, logStreamMult: 1.0,
      events: [
        { at: 6, dur: 12, label: 'Loki Distributor Brownout (HTTP 503)', lokiBrownout: true },
        { at: 24, dur: 10, label: 'Multi-Tenant Traffic Burst (+30%)', mult: 1.3 },
      ],
    },
  },
  {
    id: 'inc-11',
    code: 'INC-11',
    name: '11 · Misordered memory_limiter & Profiles Storm',
    severity: 'SEV-1',
    budget: 320,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 96,
    targetDropMax: 2.5,
    summary: 'Collector placed memory_limiter AFTER batch (causing burst OOMKills), while a runaway eBPF profiler floods Pyroscope 429 (18k > 5k samples/s) and starves Collector RAM on a tight budget.',
    hint: 'Click Collector -> turn memory_limiter First (Order) ON, and turn Profiles Pipeline (P -> Pyroscope) OFF to stop the 429 storm and protect Metrics, Logs, and Traces within budget.',
    configOverrides: {
      collector: { replicas: 2, protocol: 'otlp_grpc', compression: 'zstd', memoryLimiter: true, memLimiterFirst: false, profilesEnabled: true, walEnabled: true },
      nginx: { workers: 2, proxyMode: 'l7', grpcMaxRecvMb: 16, keepalive: true },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true },
      ingester: { replicas: 2, walBuffer: 15000, lokiWal: true, maxShards: 16, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM, pyroscopeMaxSamples: 5000, mimirMaxRate: 36000 },
    workload: {
      baseMetrics: 14000, services: 22, metricsPerSvc: 40, baseSeries: 22000,
      baseLogs: 5000, debugRatio: 0.15, baseTraces: 6000, errorTraceRatio: 0.08,
      baseProfiles: 18000, pattern: 'flash', cardMult: 1.0, logStreamMult: 1.0,
      events: [{ at: 7, dur: 22, label: 'eBPF Continuous Profiling Surge (24k sm/s)', mult: 1.25 }],
    },
  },
  {
    id: 'inc-12',
    code: 'INC-12',
    name: '12 · 2-Tier OTel Ref & Explicit Histogram Bloat',
    severity: 'SEV-1',
    budget: 250,
    durationSec: 46,
    holdSec: 15,
    targetSlo: 95,
    targetDropMax: 2.5,
    summary: 'Lean 2-Tier OTel Reference topology (NGINX & Ingester bypassed) hit by 15-bucket Explicit Histograms + unscrubbed user.id cardinality, gRPC pinning onto Gateway Pod 0, and spanmetrics bias.',
    hint: 'Collector -> enable loadbalancing Exporter + OTTL Cardinality Guard + zstd + WAL. Gateway -> enable Clustering + move spanmetrics BEFORE tail_sampling.',
    topology: { collector: true, nginx: false, gateway: true, ingester: false },
    configOverrides: {
      collector: { replicas: 2, protocol: 'otlp_grpc', loadBalanceExporter: false, compression: 'none', batchSize: 4096, batchMaxSize: 4096, memoryLimiter: true, dropHighCard: false, walEnabled: false },
      nginx: { workers: 2, proxyMode: 'l7', keepalive: true },
      gateway: { replicas: 3, clustering: false, memoryLimiter: true, spanMetrics: true, spanMetricsOrder: 'after_tail', tailSampling: true, samplePct: 20, dropHighCard: false },
      ingester: { replicas: 2, walBuffer: 15000 },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxSeries: 48000, tempoMaxSpans: 12000 },
    workload: {
      baseMetrics: 14000, services: 18, metricsPerSvc: 18, baseSeries: 38880,
      histogramMode: 'explicit_15', baseLogs: 5000, debugRatio: 0.2,
      baseTraces: 22000, spansPerTrace: 14, errorTraceRatio: 0.08,
      baseProfiles: 2500, cardMult: 2.8, logStreamMult: 2.5,
      events: [{ at: 10, dur: 20, label: 'K8s Explicit-Histogram Rollout (+30%)', mult: 1.3, cardMult: 3.6 }],
    },
  },
  {
    id: 'endless',
    code: 'ON-CALL',
    name: '13 · Endless On-Call Chaos (Ranked)',
    severity: 'LIVE',
    endless: true,
    budget: 580,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 92,
    targetDropMax: 5.0,
    summary: 'Endless on-call shift with escalating waves of real telemetry chaos (cardinality bombs, LGTM brownouts, traffic surges, trace floods). Hold SLO above 85% to stay on shift.',
    hint: 'Build a resilient OTel architecture early, adapt dynamically as chaos alerts roll in, and avoid exhausting your error budget.',
    configOverrides: {
      collector: { replicas: 2, compression: 'gzip', memoryLimiter: true, walEnabled: true },
      nginx: { workers: 2, keepalive: true, clientMaxBodyMb: 8, proxyReadTimeoutS: 15 },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true },
      ingester: { replicas: 2, walBuffer: 15000, lokiWal: true, maxShards: 16, retryEnabled: true, retryBackoff: 'exponential', retryJitter: true, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM, mimirMaxRate: 38000, mimirMaxSeries: 52000, lokiMaxMbSec: 20, lokiMaxStreams: 15000, tempoMaxSpans: 14000 },
    workload: {
      baseMetrics: 13000, services: 21, metricsPerSvc: 40, baseSeries: 21000,
      baseLogs: 6000, debugRatio: 0.25, baseTraces: 7500, errorTraceRatio: 0.08,
      baseProfiles: 3200, cardMult: 1.0, logStreamMult: 1.0, events: [],
    },
  },
  {
    id: 'sandbox',
    code: 'LAB',
    name: '14 · Live OTel Simulation Lab (Full Control)',
    severity: 'SANDBOX',
    sandbox: true,
    budget: 9999,
    durationSec: 0,
    holdSec: 0,
    targetSlo: 95,
    targetDropMax: 2.0,
    summary: 'Full OpenTelemetry & Grafana Alloy sandbox: control 4 signals, cardinality, topologies, multi-version config export (OTel v0.120+ / v0.100 / Alloy v1.9+ WAL / v1.2), NGINX X-Scope-OrgID, and paste your own live configs.',
    hint: 'Use 0·Src for signal/cardinality sliders & topology presets, Config -> Import to paste your own YAML/Alloy/NGINX config, or Wire to inspect live OTLP payloads.',
    configOverrides: {
      collector: { protocol: 'otlp_grpc', compression: 'zstd', memoryLimiter: true, memLimiterFirst: true, walEnabled: true, batchSize: 4096, batchMaxSize: 4096 },
      nginx: { proxyMode: 'l7', keepalive: true, clientMaxBodyMb: 16, grpcMaxRecvMb: 16, lbAlgo: 'consistent_hash', tenantHostHeader: true },
      gateway: { replicas: 2, clustering: true, memoryLimiter: true, spanMetrics: true, spanMetricsOrder: 'before_tail', tenantRouting: true, tailSampling: false },
      ingester: { replicas: 2, walBuffer: 15000, lokiWal: true, otlpFileWal: true, maxShards: 16, retryEnabled: true, retryBackoff: 'exponential', retryJitter: true, memoryLimiter: true },
    },
    lgtm: { ...DEFAULT_LGTM },
    workload: {
      ...DEFAULT_WORKLOAD,
      structuredMetadata: true,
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
