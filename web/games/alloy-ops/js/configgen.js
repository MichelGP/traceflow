// Multi-Standard OpenTelemetry Collector YAML (v0.120+ Latest & v0.100 Classic),
// Grafana Alloy (v1.9+ Multi-Signal WAL & v1.2 Classic), NGINX L4/L7 + Host-Header X-Scope-OrgID,
// and Live OTLP Wire JSON Payload Generator.

export function generateConfigSnippet(sim, nodeId, standard = 'otel_120') {
  if (nodeId === 'nginx') {
    return generateNginxConfig(sim);
  }
  if (nodeId === 'workload') {
    return generateWorkloadSummary(sim);
  }
  if (['mimir', 'loki', 'tempo', 'pyroscope', 'grafana'].includes(nodeId)) {
    return generateBackendsSummary(sim);
  }
  if (standard === 'alloy_19' || standard === 'alloy_12') {
    return generateAlloyRiver(sim, nodeId, standard);
  }
  return generateOTelYAML(sim, nodeId, standard);
}

function generateWorkloadSummary(sim) {
  const w = sim.labWorkload;
  const m = sim.metrics;
  const t = sim.topology;
  const chain = [
    'Workloads',
    t.collector ? 'Collector' : null,
    t.nginx ? 'NGINX' : null,
    t.gateway ? 'Gateway' : null,
    t.ingester ? 'Ingester' : null,
    'LGTM+P',
  ].filter(Boolean).join(' -> ');
  return `# Live OTel Workload & Topology Snapshot
# Active Chain : ${chain}
# Waveform     : ${w.pattern.toUpperCase()}
# Services     : ${w.services} services x ${w.metricsPerSvc} base metrics
# Histograms   : ${w.histogramMode === 'explicit_15' ? 'Explicit (15 buckets -> ~4.8x series!)' : 'Exponential Native (compact buckets)'}
# Temporality  : ${w.temporality}
# Metrics      : ${Math.round(m.inMetrics).toLocaleString()} pts/s (card x${w.cardMult.toFixed(1)}, active series ${(m.activeSeries / 1000).toFixed(1)}k)
# Logs         : ${Math.round(m.inLogs).toLocaleString()} lines/s (${Math.round(w.debugRatio * 100)}% DEBUG, ${w.avgLogBytes}B, structured_metadata=${w.structuredMetadata})
# Traces       : ${Math.round(m.inTraces).toLocaleString()} spans/s (${w.spansPerTrace} sp/tr, ${(w.errorTraceRatio * 100).toFixed(0)}% ERR, ${(w.slowTraceRatio * 100).toFixed(0)}% >500ms)
# Profiles     : ${Math.round(m.inProfiles).toLocaleString()} samples/s (eBPF OTLP Profiles -> Pyroscope)
# Multi-Tenant : ${sim.cfg.nginx.tenantHostHeader && t.nginx ? 'X-Scope-OrgID mapped from NGINX $host' : 'Single tenant (anonymous)'}`;
}

function generateBackendsSummary(sim) {
  const l = sim.lgtm;
  const m = sim.metrics;
  return `# LGTM + Pyroscope Backend Quotas & Live Health
mimir:
  max_ingestion_rate: ${l.mimirMaxRate}        # live: ${m.outMetrics}/s
  max_global_series_per_user: ${l.mimirMaxSeries} # live: ${m.activeSeries}
  multi_tenant_isolation: ${sim.cfg.nginx.tenantHostHeader && sim.topology.nginx}
  status: ${l.mimirBrownout ? '503_BROWNOUT' : 'healthy'}
loki:
  ingestion_rate_mb: ${l.lokiMaxMbSec}         # live: ${m.lokiMbSec.toFixed(1)} MB/s
  max_streams_per_user: ${l.lokiMaxStreams}     # live: ${m.activeStreams}
  allow_structured_metadata: ${sim.labWorkload.structuredMetadata}
  status: ${l.lokiBrownout ? '503_BROWNOUT' : 'healthy'}
tempo:
  max_spans_per_sec: ${l.tempoMaxSpans}        # live: ${m.outTraces}/s
  error_trace_visibility: "${m.errVis.toFixed(1)}%"
  status: ${l.tempoBrownout ? '503_BROWNOUT' : 'healthy'}
pyroscope:
  max_profile_samples_per_sec: ${l.pyroscopeMaxSamples} # live: ${m.outProfiles}/s
  status: ${l.pyroscopeBrownout ? '503_BROWNOUT' : 'healthy'}
grafana:
  slo: "${m.slo.toFixed(1)}%"
  end_to_end_p99_ms: ${m.latencyMs}
  pii_compliance: "${m.piiLeaked ? 'VIOLATION' : 'clean'}"`;
}

function generateNginxConfig(sim) {
  const c = sim.cfg;
  const ngx = c.nginx;
  if (!sim.topology.nginx) {
    return '# NGINX Proxy tier is BYPASSED in the current topology.\n# Re-enable 2·Prx under Pipeline Topology in 0·Src to route through NGINX.';
  }
  const isGrpc = c.collector.protocol === 'otlp_grpc';
  const port = isGrpc ? 4317 : 4318;
  if (ngx.proxyMode === 'l4_tcp') {
    return `# /etc/nginx/nginx.conf (L4 TCP stream proxy)
# WARNING: L4 TCP pins HTTP/2 OTLP/gRPC connections to ONE Gateway pod!${ngx.tenantHostHeader ? '\n# WARNING: L4 TCP cannot inspect HTTP Host headers for X-Scope-OrgID! Switch to L7.' : ''}
worker_processes ${ngx.workers};

stream {
  upstream otel_gateway_tcp {
    server otel-gw-0:${port};
    server otel-gw-1:${port};
  }
  server {
    listen ${port};
    proxy_pass otel_gateway_tcp;
    proxy_timeout ${ngx.proxyReadTimeoutS}s;
  }
}`;
  }
  const lbLine = ngx.lbAlgo === 'consistent_hash'
    ? 'hash $http_x_trace_id consistent;'
    : (ngx.lbAlgo === 'least_conn' ? 'least_conn;' : '# round_robin');

  const tenantMap = ngx.tenantHostHeader ? `
# Optional Multi-Tenant X-Scope-OrgID derived from Host header
map $host $scope_org_id {
  default "";
  ~^(?<tenant>[a-z0-9-]+)\\.otlp\\.example\\.com$ $tenant;
}
` : '';

  const tenantGuard = ngx.tenantHostHeader
    ? `${ngx.strictTenantHost ? '    if ($scope_org_id = "") { return 403; } # Block unmapped tenants\n' : ''}    ${isGrpc ? 'grpc_set_header' : 'proxy_set_header'} X-Scope-OrgID $scope_org_id;\n`
    : '';

  return `# /etc/nginx/conf.d/otel-gateway.conf (L7 ${isGrpc ? 'HTTP/2 gRPC' : 'OTLP/HTTP'})
worker_processes ${ngx.workers};
${tenantMap}
upstream otel_gateway {
  ${lbLine}
  server otel-gw-0:${port};
  server otel-gw-1:${port};
  ${ngx.keepalive ? 'keepalive 128;' : '# WARNING: keepalive disabled (502 port exhaustion risk!)'}
}
${ngx.rateLimitRps > 0 ? `limit_req_zone $binary_remote_addr zone=otlp:10m rate=${ngx.rateLimitRps}r/s;\n` : ''}
server {
  listen 443 ssl;
  http2 on;
  server_name ${ngx.tenantHostHeader ? '~^[a-z0-9-]+\\.otlp\\.example\\.com$' : 'otlp.example.com'};
  client_max_body_size ${isGrpc ? ngx.grpcMaxRecvMb : ngx.clientMaxBodyMb}m;

  location / {
${tenantGuard}    ${ngx.rateLimitRps > 0 ? `limit_req zone=otlp burst=${ngx.burst} nodelay;` : '# rate limit disabled'}
    ${isGrpc
      ? `grpc_read_timeout ${ngx.proxyReadTimeoutS}s;\n    grpc_pass grpc://otel_gateway;`
      : `proxy_http_version 1.1;\n    proxy_set_header Connection "";\n    proxy_read_timeout ${ngx.proxyReadTimeoutS}s;\n    proxy_pass http://otel_gateway;`}
  }
}`;
}

function generateOTelYAML(sim, nodeId, standard = 'otel_120') {
  const c = sim.cfg;
  const isLatest = standard === 'otel_120';
  const verLabel = isLatest ? 'v0.120+ (Latest)' : 'v0.100 (Classic)';

  if (nodeId === 'collector') {
    if (!sim.topology.collector) {
      return '# Edge Collector tier is BYPASSED in the current topology.\n# Workloads push directly downstream without DaemonSet edge filtering.';
    }
    const col = c.collector;
    const isGrpc = col.protocol === 'otlp_grpc';
    const expName = col.loadBalanceExporter ? 'loadbalancing' : (isGrpc ? 'otlp' : 'otlphttp');
    const cardProcName = isLatest ? 'transform/card_guard' : 'attributes/card_guard';

    const orderProcs = (list) => {
      const filtered = list.filter(Boolean);
      if (col.memoryLimiter && !col.memLimiterFirst) {
        return [...filtered.filter((p) => p !== 'memory_limiter'), 'memory_limiter'];
      }
      return filtered;
    };

    const batchInProcs = isLatest ? null : 'batch';
    const traceProcs = orderProcs([col.memoryLimiter ? 'memory_limiter' : null, col.k8sAttributes ? 'k8sattributes' : null, col.headSamplePct < 100 ? 'probabilistic_sampler' : null, col.redactPii ? 'redaction' : null, col.dropHighCard ? cardProcName : null, batchInProcs]);
    const metricProcs = orderProcs([col.memoryLimiter ? 'memory_limiter' : null, col.k8sAttributes ? 'k8sattributes' : null, col.dropHighCard ? cardProcName : null, batchInProcs]);
    const logProcs = orderProcs([col.memoryLimiter ? 'memory_limiter' : null, col.k8sAttributes ? 'k8sattributes' : null, col.dropDebugLogs ? 'filter/drop_debug' : null, col.redactPii ? 'redaction' : null, col.dropHighCard ? cardProcName : null, batchInProcs]);
    const profileProcs = orderProcs([col.memoryLimiter ? 'memory_limiter' : null, col.k8sAttributes ? 'k8sattributes' : null, batchInProcs]);

    return `# otel-collector-agent.yaml [${verLabel}] (replicas: ${col.replicas})
extensions:
  health_check: {}
  zpages: { endpoint: 127.0.0.1:55679 }${col.walEnabled ? '\n  file_storage/wal:\n    directory: /var/lib/otelcol/wal' : ''}

receivers:
  otlp:
    protocols:
      grpc: { endpoint: 0.0.0.0:4317 }
      http: { endpoint: 0.0.0.0:4318 }
  prometheus:
    config:
      scrape_configs:
        - job_name: k8s-pods
          scrape_interval: ${col.scrapeInterval}s

processors:${col.memoryLimiter ? `
  memory_limiter: # ${col.memLimiterFirst ? '1st processor (recommended)' : 'WARNING: MISORDERED AFTER BATCH!'} (K8s limit ~${Math.round((col.memLimitMb || 512) * 1.25)}MiB, GOMEMLIMIT=80%)
    check_interval: 1s
    limit_mib: ${col.memLimitMb || 512}
    spike_limit_mib: ${Math.round((col.memLimitMb || 512) * 0.25)}` : `\n  # WARNING: memory_limiter DISABLED! (Pod RAM limit: ${col.memLimitMb || 512} MiB - OOMKill risk!)`}${col.k8sAttributes ? `
  k8sattributes:
    extract:
      metadata: [k8s.pod.name, k8s.namespace.name, k8s.deployment.name]` : ''}${col.headSamplePct < 100 ? `
  probabilistic_sampler:
    sampling_percentage: ${col.headSamplePct} # CAUTION: drops ERROR traces too!` : ''}${col.dropHighCard ? (isLatest ? `
  transform/card_guard:
    error_mode: ignore
    metric_statements:
      - delete_key(datapoint.attributes, "user.id")
      - delete_key(datapoint.attributes, "request.uuid")
      - delete_key(datapoint.attributes, "http.target")` : `
  attributes/card_guard:
    actions:
      - { key: user.id, action: delete }
      - { key: request.uuid, action: delete }
      - { key: http.target, action: delete }`) : ''}${col.dropDebugLogs ? `
  filter/drop_debug:
    logs:
      log_record: ['severity_number < SEVERITY_NUMBER_INFO']` : ''}${col.redactPii ? `
  redaction:
    blocked_values: ['[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', 'Bearer\\s+[A-Za-z0-9._-]+']` : ''}${!isLatest ? `
  batch:
    send_batch_size: ${col.batchSize}
    send_batch_max_size: ${col.batchMaxSize}${col.batchMaxSize === 0 ? ' # UNBOUNDED!' : ''}
    timeout: ${col.batchTimeoutMs}ms` : ''}

exporters:
  ${expName}:${col.loadBalanceExporter ? `
    routing_key: traceID
    protocol:
      otlp:
        compression: ${col.compression}
    resolver:
      dns: { hostname: otel-gateway-headless.obs.svc, port: 4317 }` : `
    endpoint: ${isGrpc ? 'otel-proxy.internal:4317' : 'https://otel-proxy.internal:443'}
    compression: ${col.compression}`}
    sending_queue:
      enabled: true
      queue_size: ${col.queueSize}${col.walEnabled ? '\n      storage: file_storage/wal' : ''}${isLatest ? `
      batch: # v0.120+ exporter-level batching
        flush_timeout: ${col.batchTimeoutMs}ms
        min_size: ${col.batchSize}
        max_size: ${col.batchMaxSize}` : ''}

service:
  extensions: [${col.walEnabled ? 'health_check, zpages, file_storage/wal' : 'health_check, zpages'}]
  pipelines:
    traces:   { receivers: [otlp], processors: [${traceProcs.join(', ')}], exporters: [${expName}] }
    metrics:  { receivers: [otlp, prometheus], processors: [${metricProcs.join(', ')}], exporters: [${expName}] }
    logs:     { receivers: [otlp], processors: [${logProcs.join(', ')}], exporters: [${expName}] }${!col.profilesEnabled ? '\n    # profiles pipeline disabled at Collector (3-signal LGTM mode)' : (isLatest ? `\n    profiles: { receivers: [otlp], processors: [${profileProcs.join(', ')}], exporters: [${expName}] }` : '\n    # profiles signal requires OTel Collector v0.115+')}`;
  }

  if (nodeId === 'gateway') {
    if (!sim.topology.gateway) {
      return '# Gateway Pool tier is BYPASSED in the current topology.\n# Tail sampling & spanmetrics require a centralized Gateway Pool.';
    }
    const gw = c.gateway;
    const isGrpc = c.collector.protocol === 'otlp_grpc';
    const traceConnectors = [
      gw.spanMetrics ? 'spanmetrics' : null,
      gw.serviceGraph ? 'servicegraph' : null,
    ].filter(Boolean);
    const metricReceivers = ['otlp', ...traceConnectors];

    return `# otel-collector-gateway.yaml [${verLabel}] (replicas: ${gw.replicas})${gw.tenantRouting ? `
extensions:
  headers_setter/tenant:
    headers:
      - action: upsert
        key: X-Scope-OrgID
        from_context: X-Scope-OrgID # Preserves NGINX $host tenant header` : ''}

receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
        max_recv_msg_size_mib: ${c.nginx.grpcMaxRecvMb}
        include_metadata: ${gw.tenantRouting}
      http:
        endpoint: 0.0.0.0:4318
        include_metadata: ${gw.tenantRouting}

processors:${gw.memoryLimiter ? `
  memory_limiter: # K8s limit ~${Math.round((gw.memLimitMb || 1024) * 1.25)}MiB, GOMEMLIMIT=80%
    check_interval: 1s
    limit_mib: ${gw.memLimitMb || 1024}
    spike_limit_mib: ${Math.round((gw.memLimitMb || 1024) * 0.25)}` : `\n  # WARNING: memory_limiter DISABLED! (Pod RAM limit: ${gw.memLimitMb || 1024} MiB)`}${gw.dropHighCard ? `
  transform/card_guard:
    metric_statements:
      - delete_key(datapoint.attributes, "user.id")
      - delete_key(datapoint.attributes, "request.uuid")` : ''}${gw.redactPii ? `
  redaction:
    blocked_values: ['email', 'authorization']` : ''}${gw.tailSampling ? `
  tail_sampling:
    decision_wait: ${gw.decisionWaitS}s
    num_traces: 100000
    policies:
      - { name: errors, type: status_code, status_code: { status_codes: [ERROR] } }
      - { name: slow,   type: latency,     latency: { threshold_ms: 500 } }
      - { name: ok_2xx, type: probabilistic, probabilistic: { sampling_percentage: ${gw.samplePct} } }` : '\n  # tail_sampling disabled (100% spans)'}
  batch:
    send_batch_size: ${gw.batchSize}
${traceConnectors.length ? `
connectors:${gw.spanMetrics ? `
  spanmetrics:
    histogram:
      ${sim.labWorkload.histogramMode === 'exponential' ? 'exponential: {}' : 'explicit: { buckets: [2ms, 6ms, 10ms, 50ms, 100ms, 500ms, 1s, 5s] }'}
    exemplars: { enabled: true }` : ''}${gw.serviceGraph ? `
  servicegraph:
    latency_histogram_buckets: [10ms, 50ms, 100ms, 500ms, 1s]` : ''}
` : ''}
exporters:
  otlp/downstream:
    endpoint: ${sim.topology.ingester ? `otel-ingester.obs.svc:${isGrpc ? 4317 : 4318}` : 'lgtm-gateway.obs.svc:4317'}
    compression: ${gw.compression}${gw.tenantRouting ? '\n    auth: { authenticator: headers_setter/tenant }' : ''}

service:${gw.tenantRouting ? '\n  extensions: [headers_setter/tenant]' : ''}
  pipelines:${gw.spanMetrics && gw.spanMetricsOrder === 'before_tail' ? `
    traces/fanout:
      receivers: [otlp]
      processors: [${[gw.memoryLimiter ? 'memory_limiter' : null, gw.dropHighCard ? 'transform/card_guard' : null, gw.redactPii ? 'redaction' : null].filter(Boolean).join(', ')}]
      exporters: [${[...traceConnectors, 'forward/to_tail'].join(', ')}] # Accurate RED before tail sampling
    traces/sampled:
      receivers: [forward/to_tail]
      processors: [${[gw.tailSampling ? 'tail_sampling' : null, 'batch'].filter(Boolean).join(', ')}]
      exporters: [otlp/downstream]` : `
    traces:
      receivers: [otlp]
      processors: [${[gw.memoryLimiter ? 'memory_limiter' : null, gw.dropHighCard ? 'transform/card_guard' : null, gw.redactPii ? 'redaction' : null, gw.tailSampling ? 'tail_sampling' : null, 'batch'].filter(Boolean).join(', ')}]
      exporters: [${[...traceConnectors, 'otlp/downstream'].join(', ')}]${gw.spanMetrics && gw.tailSampling ? ' # WARNING: BIAS! spanmetrics after tail_sampling' : ''}`}
    metrics:
      receivers: [${metricReceivers.join(', ')}]
      processors: [${[gw.memoryLimiter ? 'memory_limiter' : null, gw.dropHighCard ? 'transform/card_guard' : null, 'batch'].filter(Boolean).join(', ')}]
      exporters: [otlp/downstream]
    logs:
      receivers: [otlp]
      processors: [${[gw.memoryLimiter ? 'memory_limiter' : null, gw.dropDebugLogs ? 'filter/drop_debug' : null, gw.redactPii ? 'redaction' : null, 'batch'].filter(Boolean).join(', ')}]
      exporters: [otlp/downstream]${(sim.topology.collector && !c.collector.profilesEnabled) ? '\n    # profiles pipeline disabled at Edge Collector' : (isLatest ? `\n    profiles:\n      receivers: [otlp]\n      processors: [${[gw.memoryLimiter ? 'memory_limiter' : null, 'batch'].filter(Boolean).join(', ')}]\n      exporters: [otlp/downstream]` : '')}`;
  }

  // Ingester / Exporter tier
  if (!sim.topology.ingester) {
    return '# Ingester / WAL tier is BYPASSED in the current topology.\n# Upstream Collector/Gateway exports directly into Mimir, Loki, Tempo, and Pyroscope.';
  }
  const ing = c.ingester;
  return `# otel-collector-ingester.yaml [${verLabel}] (replicas: ${ing.replicas})
extensions:${ing.otlpFileWal ? '\n  file_storage/wal:\n    directory: /var/lib/otelcol/ingester-wal' : '\n  # WARNING: file_storage WAL disabled (in-flight queues lost on OOM!)'}

processors:${ing.memoryLimiter ? `
  memory_limiter: # K8s limit ~${Math.round((ing.memLimitMb || 1024) * 1.25)}MiB, GOMEMLIMIT=80%
    limit_mib: ${ing.memLimitMb || 1024}
    spike_limit_mib: ${Math.round((ing.memLimitMb || 1024) * 0.25)}` : `\n  # WARNING: memory_limiter DISABLED! (Pod RAM limit: ${ing.memLimitMb || 1024} MiB)`}${ing.temporality === 'delta' ? '\n  cumulativetodelta: {}' : ''}

exporters:
  prometheusremotewrite/mimir:
    endpoint: http://mimir-distributor:8080/api/v1/push
    remote_write_queue:
      num_consumers: ${ing.maxShards}
      queue_size: ${ing.walBuffer}${ing.otlpFileWal ? '\n      storage: file_storage/wal' : ''}
    retry_on_failure:
      enabled: ${ing.retryEnabled}
      initial_interval: ${ing.retryBackoff === 'aggressive' ? '250ms' : '2s'}
      max_interval: ${ing.retryBackoff === 'aggressive' ? '500ms' : '30s'}
      randomization_factor: ${ing.retryJitter ? '0.5' : '0.0'}
  otlphttp/loki:
    endpoint: http://loki-gateway/otlp${ing.lokiWal ? '\n    sending_queue: { enabled: true, storage: file_storage/wal }' : '\n    # WARNING: Loki disk WAL disabled (logs dropped on OOM/restart)'}
  otlp/tempo:
    endpoint: tempo-distributor:4317${(sim.topology.collector && !c.collector.profilesEnabled) ? '\n  # otlphttp/pyroscope omitted (Profiles pipeline OFF at Collector)' : '\n  otlphttp/pyroscope:\n    endpoint: http://pyroscope-distributor:4040/otlp'}`;
}

function generateAlloyRiver(sim, nodeId, standard = 'alloy_19') {
  const c = sim.cfg;
  const isNewAlloy = standard === 'alloy_19';
  const verLabel = isNewAlloy ? 'Grafana Alloy v1.9+ (Multi-Signal WAL)' : 'Grafana Alloy v1.2 (Classic)';

  if (nodeId === 'collector') {
    if (!sim.topology.collector) {
      return '// Edge Collector Alloy is BYPASSED in the current topology.';
    }
    const col = c.collector;
    const isGrpc = col.protocol === 'otlp_grpc';
    return `// alloy-collector.alloy [${verLabel}] (replicas: ${col.replicas}, profiles=${col.profilesEnabled ? 'ON' : 'OFF'})${col.walEnabled ? `
otelcol.storage.file "wal" {
  directory = "/var/lib/alloy/wal"
}` : ''}

prometheus.scrape "k8s_pods" {
  scrape_interval = "${col.scrapeInterval}s"
  forward_to      = [${col.dropHighCard ? 'prometheus.relabel.card_guard.receiver' : 'otelcol.receiver.prometheus.edge.receiver'}]
}${col.dropHighCard ? `

prometheus.relabel "card_guard" {
  rule {
    action = "labeldrop"
    regex  = "(user_id|request_uuid|pod_ip|http_target)"
  }
  forward_to = [otelcol.receiver.prometheus.edge.receiver]
}` : ''}${col.dropDebugLogs ? `

otelcol.processor.filter "drop_debug" {
  logs { log_record = ["severity_number < SEVERITY_NUMBER_INFO"] }
  output { logs = [otelcol.processor.batch.edge.input] }
}` : ''}${col.redactPii ? `

otelcol.processor.transform "redact_pii" {
  log_statements {
    context = "log"
    statements = ["replace_pattern(attributes[\\"email\\"], \\".+\\", \\"[REDACTED]\\")"]
  }
  output { logs = [otelcol.processor.batch.edge.input] }
}` : ''}${col.memoryLimiter ? `

otelcol.processor.memory_limiter "edge" { // ${col.memLimiterFirst ? '1st processor' : 'WARNING: MISORDERED!'}
  check_interval = "1s"
  limit          = "${col.memLimitMb || 512}MiB"
  spike_limit    = "${Math.round((col.memLimitMb || 512) * 0.25)}MiB"
}` : `\n// WARNING: memory_limiter DISABLED! (Pod RAM: ${col.memLimitMb || 512}MiB)`}

otelcol.processor.batch "edge" {
  send_batch_size     = ${col.batchSize}
  send_batch_max_size = ${col.batchMaxSize}
  timeout             = "${col.batchTimeoutMs}ms"
  output {
    metrics = [${col.loadBalanceExporter ? 'otelcol.exporter.loadbalancing.gw.input' : `otelcol.exporter.${isGrpc ? 'otlp' : 'otlphttp'}.proxy.input`}]
    logs    = [${col.loadBalanceExporter ? 'otelcol.exporter.loadbalancing.gw.input' : `otelcol.exporter.${isGrpc ? 'otlp' : 'otlphttp'}.proxy.input`}]
    traces  = [${col.loadBalanceExporter ? 'otelcol.exporter.loadbalancing.gw.input' : `otelcol.exporter.${isGrpc ? 'otlp' : 'otlphttp'}.proxy.input`}]
  }
}

${col.loadBalanceExporter ? `otelcol.exporter.loadbalancing "gw" {
  routing_key = "traceID"
  protocol { otlp { client { compression = "${col.compression}" } } }
  resolver { kubernetes { service = "alloy-gateway-headless" } }
}` : `otelcol.exporter.${isGrpc ? 'otlp' : 'otlphttp'} "proxy" {
  client {
    endpoint    = "${isGrpc ? 'otel-proxy.internal:4317' : 'https://otel-proxy.internal:443'}"
    compression = "${col.compression}"
  }
  sending_queue {
    enabled    = true
    queue_size = ${col.queueSize}${col.walEnabled ? '\n    storage    = otelcol.storage.file.wal.handler' : ''}
  }
}`}`;
  }

  if (nodeId === 'gateway') {
    if (!sim.topology.gateway) {
      return '// Gateway Alloy is BYPASSED in the current topology.';
    }
    const gw = c.gateway;
    return `// alloy-gateway.alloy [${verLabel}] (replicas: ${gw.replicas}, cluster=${gw.clustering})
${gw.memoryLimiter ? `otelcol.processor.memory_limiter "gw" {
  limit       = "${gw.memLimitMb || 1024}MiB"
  spike_limit = "${Math.round((gw.memLimitMb || 1024) * 0.25)}MiB"
}` : `// WARNING: memory_limiter DISABLED! (Pod RAM: ${gw.memLimitMb || 1024}MiB)`}${gw.spanMetrics ? `

otelcol.connector.spanmetrics "red" {
  // order: ${gw.spanMetricsOrder === 'before_tail' ? 'BEFORE tail_sampling (accurate RED)' : 'AFTER tail_sampling (SAMPLING BIAS!)'}
  histogram { ${sim.labWorkload.histogramMode === 'exponential' ? 'exponential {}' : 'explicit { buckets = ["2ms", "10ms", "100ms", "500ms", "1s"] }'} }
  output { metrics = [otelcol.exporter.otlp.downstream.input] }
}` : ''}${gw.serviceGraph ? `

otelcol.connector.servicegraph "deps" {
  output { metrics = [otelcol.exporter.otlp.downstream.input] }
}` : ''}${gw.tailSampling ? `

otelcol.processor.tail_sampling "tempo_guard" {
  decision_wait = "${gw.decisionWaitS}s"
  policy { name = "errors", type = "status_code", status_code { status_codes = ["ERROR"] } }
  policy { name = "slow",   type = "latency",     latency { threshold_ms = 500 } }
  policy { name = "ok_2xx", type = "probabilistic", probabilistic { sampling_percentage = ${gw.samplePct} } }
}` : '\n// tail_sampling disabled (forwarding 100% spans)'}

otelcol.processor.batch "gw" {
  send_batch_size = ${gw.batchSize}
}

otelcol.exporter.otlp "downstream" {
  client {
    compression = "${gw.compression}"${gw.tenantRouting ? '\n    headers = { "X-Scope-OrgID" = env("TENANT_ORG_ID") }' : ''}
  }
}`;
  }

  if (!sim.topology.ingester) {
    return '// Ingester Alloy is BYPASSED in the current topology.';
  }
  const ing = c.ingester;
  return `// alloy-ingester.alloy [${verLabel}] (replicas: ${ing.replicas})${ing.otlpFileWal ? `
otelcol.storage.file "otlp_wal" {
  directory = "/var/lib/alloy/otlp-wal"
}` : ''}

prometheus.remote_write "mimir" {
  endpoint {
    url = "http://mimir-distributor:8080/api/v1/push"${c.nginx.tenantHostHeader ? '\n    headers = { "X-Scope-OrgID" = "acme-prod" }' : ''}
    queue_config {
      capacity          = ${ing.walBuffer}
      max_shards        = ${ing.maxShards}
      min_backoff       = "${ing.retryBackoff === 'aggressive' ? '250ms' : '1s'}"
      max_backoff       = "${ing.retryBackoff === 'aggressive' ? '500ms' : '30s'}"
      retry_on_http_429 = ${ing.retryEnabled}
    }
  }
  wal {
    truncate_frequency = "30m"
    min_keepalive_time = "5m"
    max_keepalive_time = "8h"
  }
}

loki.write "loki" {
  endpoint {
    url = "http://loki-gateway/loki/api/v1/push"${c.nginx.tenantHostHeader ? '\n    tenant_id = "acme-prod"' : ''}
  }${isNewAlloy && ing.lokiWal ? `
  wal { // Alloy v1.8+/v1.9+ native Loki Disk WAL!
    enabled            = true
    max_segment_age    = "1h"
    min_read_frequency = "10s"
    max_read_frequency = "1m"
  }` : (isNewAlloy ? '\n  // WARNING: loki.write wal disabled (logs buffered in RAM only!)' : '\n  // Alloy v1.2 Classic: loki.write disk WAL not available (upgrade to Alloy v1.8+!)')}
}

otelcol.exporter.otlp "tempo" {
  client { endpoint = "tempo-distributor:4317" }
  sending_queue {
    enabled = true${ing.otlpFileWal ? '\n    storage = otelcol.storage.file.otlp_wal.handler' : ''}
  }
  retry_on_failure {
    enabled              = ${ing.retryEnabled}
    initial_interval     = "${ing.retryBackoff === 'aggressive' ? '0.3s' : '2s'}"
    max_interval         = "${ing.retryBackoff === 'aggressive' ? '0.6s' : '30s'}"
    randomization_factor = ${ing.retryJitter ? '0.5' : '0.0'}
  }
}${(sim.topology.collector && !c.collector.profilesEnabled) ? '\n\n// pyroscope.write disabled (Profiles pipeline OFF at Collector)' : (isNewAlloy ? `

pyroscope.write "pyroscope" {
  endpoint { url = "http://pyroscope-distributor:4040" }
}` : '')}`;
}

export function generateWirePayload(sim, signal = 'metrics') {
  const c = sim.cfg;
  const w = sim.labWorkload;
  const m = sim.metrics;
  const cardScrubbed = (sim.topology.collector && c.collector.dropHighCard) || (sim.topology.gateway && c.gateway.dropHighCard);
  const piiScrubbed = (sim.topology.collector && c.collector.redactPii) || (sim.topology.gateway && c.gateway.redactPii);
  const hasOrgId = sim.topology.nginx && c.nginx.tenantHostHeader && c.nginx.proxyMode === 'l7';
  const tenantHdr = hasOrgId
    ? `\nhost: acme-prod.otlp.example.com\nx-scope-orgid: acme-prod  # Mapped by NGINX $host`
    : '';
  const protoHdr = (c.collector.protocol === 'otlp_grpc'
    ? `POST /opentelemetry.proto.collector.${signal}.v1.${signal[0].toUpperCase() + signal.slice(1)}Service/Export HTTP/2\ncontent-type: application/grpc\ngrpc-encoding: ${c.collector.compression}`
    : `POST /v1/${signal} HTTP/1.1\ncontent-type: application/x-protobuf\ncontent-encoding: ${c.collector.compression}`) + tenantHdr;

  const resourceAttrs = [
    `{ "key": "service.name", "value": { "stringValue": "checkout-api" } }`,
    ...(sim.topology.collector && c.collector.k8sAttributes ? [
      `{ "key": "k8s.namespace.name", "value": { "stringValue": "prod" } }`,
      `{ "key": "k8s.pod.name", "value": { "stringValue": "checkout-7f9b4c" } }`,
    ] : [`// k8sattributes OFF or Edge Collector bypassed`]),
  ].join(',\n      ');

  if (signal === 'metrics') {
    const isExp = w.histogramMode === 'exponential';
    const cardAttr = w.cardMult > 1.2
      ? (cardScrubbed
        ? `// SCRUBBED BY OTTL: user.id, http.target (cardinality safe!)`
        : `{ "key": "user.id", "value": { "stringValue": "usr_984217" } }, // CARDINALITY BOMB x${w.cardMult.toFixed(1)}!`)
      : `{ "key": "http.route", "value": { "stringValue": "/v1/checkout" } }`;
    const body = isExp
      ? `"exponentialHistogram": {
      "aggregationTemporality": "${w.temporality === 'delta' ? 'AGGREGATION_TEMPORALITY_DELTA' : 'AGGREGATION_TEMPORALITY_CUMULATIVE'}",
      "dataPoints": [{
        "scale": 3, "count": "412", "sum": 38.4,
        "positive": { "offset": -2, "bucketCounts": ["14","82","190","94","32"] },
        "attributes": [ ${cardAttr} ]${sim.topology.gateway && c.gateway.spanMetrics ? ',\n        "exemplars": [{ "asDouble": 0.612, "traceId": "4bf92f3577b34da6a3ce929d0e0e4736", "spanId": "00f067aa0ba902b7" }]' : ''}
      }]
    }`
      : `"histogram": {
      "aggregationTemporality": "${w.temporality === 'delta' ? 'AGGREGATION_TEMPORALITY_DELTA' : 'AGGREGATION_TEMPORALITY_CUMULATIVE'}",
      "dataPoints": [{
        "explicitBounds": [0.005,0.01,0.025,0.05,0.1,0.25,0.5,1,2.5,5,10,20,30,60,120],
        "bucketCounts": ["2","11","48","120","135","52","28","9","4","2","1","0","0","0","0","0"], // 15 explicit buckets -> ~4.8x series!
        "attributes": [ ${cardAttr} ]
      }]
    }`;
    return `${protoHdr}
# Batch: ${m.batchPayloadMb.toFixed(2)} MB | Active series: ${m.activeSeries.toLocaleString()}${sim.topology.gateway && c.gateway.serviceGraph ? ' | servicegraph: ON' : ''}

{
  "resourceMetrics": [{
    "resource": { "attributes": [
      ${resourceAttrs}
    ]},
    "scopeMetrics": [{
      "scope": { "name": "io.opentelemetry.http", "version": "1.28.0" },
      "metrics": [{
        "name": "http.server.request.duration",
        "unit": "s",
        ${body}
      }]
    }]
  }]
}`;
  }

  if (signal === 'logs') {
    const debugFiltered = (sim.topology.collector && c.collector.dropDebugLogs) || (sim.topology.gateway && c.gateway.dropDebugLogs);
    const piiLine = w.piiEnabled
      ? (piiScrubbed
        ? `{ "key": "customer.email", "value": { "stringValue": "[REDACTED]" } }`
        : `{ "key": "customer.email", "value": { "stringValue": "alice@example.com" } } // PII LEAK!`)
      : `{ "key": "http.response.status_code", "value": { "intValue": 200 } }`;
    return `${protoHdr}
# Avg size: ${w.avgLogBytes}B | Structured metadata: ${w.structuredMetadata ? 'ON' : 'OFF'} | Loki WAL: ${sim.cfg.ingester.lokiWal ? 'DISK WAL' : 'RAM-ONLY'}
# ${debugFiltered ? `FILTERED: ${Math.round(w.debugRatio * 100)}% DEBUG dropped` : `FORWARDING ${Math.round(w.debugRatio * 100)}% DEBUG (${m.lokiMbSec.toFixed(1)} MB/s)`}

{
  "resourceLogs": [{
    "resource": { "attributes": [
      ${resourceAttrs}
    ]},
    "scopeLogs": [{
      "logRecords": [{
        "severityText": "${w.debugRatio > 0.5 && !debugFiltered ? 'DEBUG' : 'ERROR'}",
        "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
        "spanId": "00f067aa0ba902b7",
        "body": { "stringValue": "payment_intent timeout on upstream" },
        "attributes": [
          ${piiLine}${w.logStreamMult > 1.5 && !cardScrubbed ? ',\n          { "key": "request.uuid", "value": { "stringValue": "e2f4-99a1-..." } } // STREAM EXPLOSION!' : ''}
        ]
      }]
    }]
  }]
}`;
  }

  if (signal === 'traces') {
    const samplingNote = sim.topology.collector && c.collector.headSamplePct < 100
      ? `# HEAD SAMPLING ${c.collector.headSamplePct}% at edge -> drops ${100 - c.collector.headSamplePct}% of ERROR traces!`
      : (sim.topology.gateway && c.gateway.tailSampling
        ? `# TAIL SAMPLING: 100% ERROR + >500ms kept, ${c.gateway.samplePct}% 2xx (wait=${c.gateway.decisionWaitS}s)`
        : `# SAMPLING OFF: forwarding 100% spans (${m.inTraces.toLocaleString()} sp/s)`);
    return `${protoHdr}
${samplingNote}
# Fan-out: ${w.spansPerTrace} spans/trace | Error Visibility: ${m.errVis.toFixed(0)}%

{
  "resourceSpans": [{
    "resource": { "attributes": [
      ${resourceAttrs}
    ]},
    "scopeSpans": [{
      "spans": [{
        "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
        "spanId": "00f067aa0ba902b7",
        "parentSpanId": "a2fb4a1d1a96d312",
        "name": "POST /v1/checkout",
        "kind": "SPAN_KIND_SERVER",
        "status": { "code": "STATUS_CODE_ERROR" },
        "attributes": [
          { "key": "http.request.method", "value": { "stringValue": "POST" } },
          { "key": "http.response.status_code", "value": { "intValue": 500 } }${w.piiEnabled ? `,\n          { "key": "auth.token", "value": { "stringValue": "${piiScrubbed ? '[REDACTED]' : 'Bearer eyJhbGci...'}" } }` : ''}
        ]
      }]
    }]
  }]
}`;
  }

  if (sim.topology.collector && !c.collector.profilesEnabled) {
    return `${protoHdr}
# OTel 4th Signal: Profiles (P) pipeline is DISABLED at Edge Collector
# 0 samples/s forwarded downstream to Pyroscope (3-signal LGTM mode).
# Re-enable "Profiles Pipeline (P -> Pyroscope)" on 1·Col to resume eBPF profiling.`;
  }

  return `${protoHdr}
# OTel 4th Signal: OTLP Continuous Profiling (eBPF -> Pyroscope)
# Rate: ${Math.round(m.inProfiles).toLocaleString()} samples/s -> ${Math.round(m.outProfiles).toLocaleString()} delivered/s

{
  "resourceProfiles": [{
    "resource": { "attributes": [
      ${resourceAttrs}
    ]},
    "scopeProfiles": [{
      "scope": { "name": "io.opentelemetry.ebpf-profiler", "version": "0.1.0" },
      "profiles": [{
        "profileId": "9f1c2e77ab34d102",
        "sampleType": [{ "type": "cpu", "unit": "nanoseconds" }],
        "period": 10000000,
        "link": { "traceId": "4bf92f3577b34da6a3ce929d0e0e4736", "spanId": "00f067aa0ba902b7" },
        "stack": ["runtime.mallocgc", "encoding/json.Marshal", "checkout.(*Handler).Charge"]
      }]
    }]
  }]
}`;
}
