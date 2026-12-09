// Pure Client-Side Config Importer & Compatibility Linter.
// Accepts real OpenTelemetry Collector YAML (v0.95 - v0.120+), Grafana Alloy (.alloy / River v1.0 - v1.9+),
// and NGINX (nginx.conf L4/L7 + X-Scope-OrgID) configs, maps detected directives live into the simulator,
// and emits actionable version/lint diagnostics. Zero external dependencies, zero network calls.

function snapOption(val, opts) {
  let best = opts[0];
  let bestDist = Infinity;
  for (const o of opts) {
    const d = Math.abs(o - val);
    if (d < bestDist) { bestDist = d; best = o; }
  }
  return best;
}

export function detectConfigFormat(raw) {
  const txt = String(raw || '');
  const isNginx = /\b(worker_processes|client_max_body_size|proxy_pass|grpc_pass|limit_req_zone|upstream\s+\w+)\b/i.test(txt);
  if (isNginx) return 'nginx';
  const isAlloy = /\b(otelcol\.(receiver|processor|exporter|connector|storage)|prometheus\.(scrape|remote_write|relabel)|loki\.(write|process)|pyroscope\.write)\b/i.test(txt);
  if (isAlloy) return 'alloy';
  if (/\b(receivers|processors|exporters|connectors|service)\s*:/i.test(txt)) return 'otel';
  return 'unknown';
}

export function parseAndApplyConfig(rawText, sim) {
  const txt = String(rawText || '').trim();
  const format = detectConfigFormat(txt);
  const applied = [];
  const warnings = [];
  let detectedStandard = null;

  if (!txt || format === 'unknown') {
    return {
      ok: false,
      format: 'unknown',
      detectedStandard: null,
      applied,
      warnings: ['Could not recognize config format. Paste an OpenTelemetry Collector YAML, Grafana Alloy (.alloy) file, or NGINX conf block.'],
    };
  }

  const c = sim.cfg;

  // ===========================================================================
  // 1. NGINX CONFIG PARSER (L4/L7, body limit, keepalive, timeout, LB, X-Scope-OrgID)
  // ===========================================================================
  if (format === 'nginx') {
    sim.topology.nginx = true;
    const workersM = txt.match(/worker_processes\s+(\d+)/i);
    if (workersM) {
      c.nginx.workers = Math.max(1, Math.min(8, Number(workersM[1])));
      applied.push(`nginx.workers = ${c.nginx.workers}`);
    }

    if (/\bstream\s*\{/i.test(txt) && !/\bhttp\s*\{/i.test(txt) && !/\bgrpc_pass\b/i.test(txt)) {
      c.nginx.proxyMode = 'l4_tcp';
      applied.push('nginx.proxyMode = l4_tcp (stream block)');
      warnings.push('L4 TCP stream proxy detected: HTTP/2 OTLP/gRPC streams will pin to a single Gateway pod unless loadbalancing exporter is used.');
    } else {
      c.nginx.proxyMode = 'l7';
      applied.push('nginx.proxyMode = l7');
      if (/\bgrpc_pass\b/i.test(txt)) {
        c.collector.protocol = 'otlp_grpc';
        applied.push('collector.protocol = otlp_grpc (matched grpc_pass)');
      }
    }

    const bodyM = txt.match(/client_max_body_size\s+(\d+)\s*([mk])?/i);
    if (bodyM) {
      let mb = Number(bodyM[1]);
      if ((bodyM[2] || '').toLowerCase() === 'k') mb = Math.max(1, Math.round(mb / 1024));
      c.nginx.clientMaxBodyMb = snapOption(mb, [1, 4, 16, 64]);
      c.nginx.grpcMaxRecvMb = snapOption(mb, [4, 16, 32]);
      applied.push(`client_max_body_size = ${c.nginx.clientMaxBodyMb} MB`);
      if (mb <= 1) warnings.push('client_max_body_size is <= 1 MB (high HTTP 413 risk on OTLP batches).');
    }

    if (/^\s*keepalive\s+\d+/im.test(txt)) {
      c.nginx.keepalive = true;
      applied.push('nginx.keepalive = ON');
    } else if (c.nginx.proxyMode === 'l7') {
      c.nginx.keepalive = false;
      applied.push('nginx.keepalive = OFF (not found in upstream)');
      warnings.push('No upstream keepalive directive found (502 ephemeral port exhaustion risk on OTLP/HTTP).');
    }

    const timeoutM = txt.match(/(?:proxy_read_timeout|grpc_read_timeout|proxy_timeout)\s+(\d+)s?/i);
    if (timeoutM) {
      c.nginx.proxyReadTimeoutS = snapOption(Number(timeoutM[1]), [5, 15, 30, 60]);
      applied.push(`proxy_read_timeout = ${c.nginx.proxyReadTimeoutS}s`);
    }

    if (/hash\s+[^\n;]*consistent/i.test(txt)) {
      c.nginx.lbAlgo = 'consistent_hash';
      applied.push('nginx.lbAlgo = consistent_hash');
    } else if (/\bleast_conn\s*;/i.test(txt)) {
      c.nginx.lbAlgo = 'least_conn';
      applied.push('nginx.lbAlgo = least_conn');
    } else if (/upstream\s+/i.test(txt)) {
      c.nginx.lbAlgo = 'round_robin';
      applied.push('nginx.lbAlgo = round_robin');
    }

    const rlM = txt.match(/rate=(\d+)r\/s/i);
    if (rlM) {
      c.nginx.rateLimitRps = snapOption(Number(rlM[1]), [80, 200, 450, 900]);
      applied.push(`nginx.limit_req = ${c.nginx.rateLimitRps} r/s`);
    } else {
      c.nginx.rateLimitRps = 0;
    }

    if (/X-Scope-OrgID/i.test(txt)) {
      c.nginx.tenantHostHeader = true;
      c.nginx.strictTenantHost = /return\s+403/i.test(txt);
      applied.push(`nginx.tenantHostHeader = ON (strict 403: ${c.nginx.strictTenantHost ? 'ON' : 'OFF'})`);
      if (c.nginx.proxyMode === 'l4_tcp') {
        warnings.push('X-Scope-OrgID header mapping requires L7 HTTP/gRPC mode, not L4 TCP stream.');
      }
    }

    return { ok: true, format: 'nginx', detectedStandard: null, applied, warnings };
  }

  // ===========================================================================
  // 2. GRAFANA ALLOY (.alloy / River) PARSER (v1.2 Classic & v1.9+ Multi-WAL)
  // ===========================================================================
  if (format === 'alloy') {
    const hasLokiWal = /loki\.write[\s\S]*?\bwal\s*\{[\s\S]*?enabled\s*=\s*true/i.test(txt);
    const hasOtelWal = /otelcol\.storage\.file/i.test(txt);
    const hasPyro = /pyroscope\.write/i.test(txt);
    detectedStandard = (hasLokiWal || hasOtelWal || hasPyro) ? 'alloy_19' : 'alloy_12';

    const scrapeM = txt.match(/scrape_interval\s*=\s*"(\d+)s"/i);
    if (scrapeM) {
      c.collector.scrapeInterval = snapOption(Number(scrapeM[1]), [5, 15, 30, 60]);
      applied.push(`scrape_interval = ${c.collector.scrapeInterval}s`);
    }

    const protoGrpc = /otelcol\.exporter\.otlp\b(?!http)/i.test(txt) || /otelcol\.exporter\.loadbalancing/i.test(txt);
    const protoHttp = /otelcol\.exporter\.otlphttp\b/i.test(txt);
    if (protoGrpc && !protoHttp) {
      c.collector.protocol = 'otlp_grpc';
      applied.push('protocol = otlp_grpc');
    } else if (protoHttp) {
      c.collector.protocol = 'otlp_http';
      applied.push('protocol = otlp_http');
    }

    if (/otelcol\.exporter\.loadbalancing/i.test(txt)) {
      c.collector.loadBalanceExporter = true;
      applied.push('collector.loadBalanceExporter = ON');
    }

    const compM = txt.match(/compression\s*=\s*"(none|gzip|zstd|snappy)"/i);
    if (compM) {
      c.collector.compression = compM[1].toLowerCase();
      c.gateway.compression = compM[1].toLowerCase() === 'snappy' ? 'zstd' : compM[1].toLowerCase();
      applied.push(`compression = ${c.collector.compression}`);
    }

    const batchM = txt.match(/send_batch_size\s*=\s*(\d+)/i);
    if (batchM) {
      c.collector.batchSize = snapOption(Number(batchM[1]), [256, 1024, 4096, 16384]);
      applied.push(`send_batch_size = ${c.collector.batchSize}`);
    }
    const maxBatchM = txt.match(/send_batch_max_size\s*=\s*(\d+)/i);
    if (maxBatchM) {
      const v = Number(maxBatchM[1]);
      c.collector.batchMaxSize = v === 0 ? 0 : snapOption(v, [2048, 4096, 8192]);
      applied.push(`send_batch_max_size = ${c.collector.batchMaxSize}`);
      if (v === 0) warnings.push('send_batch_max_size = 0 (unbounded): bursts may trigger HTTP 413 or gRPC 4 MiB errors.');
    }

    const hasMemLim = /otelcol\.processor\.memory_limiter/i.test(txt);
    c.collector.memoryLimiter = hasMemLim;
    c.gateway.memoryLimiter = hasMemLim;
    applied.push(`memory_limiter = ${hasMemLim ? 'ON' : 'OFF'}`);
    if (!hasMemLim) warnings.push('Missing otelcol.processor.memory_limiter (OOMKill risk under spikes!).');
    const alloyMemM = txt.match(/\blimit\s*=\s*"(\d+)\s*(MiB|GiB|MB|GB)"/i);
    if (alloyMemM) {
      let mb = Number(alloyMemM[1]);
      if (/^g/i.test(alloyMemM[2])) mb *= 1024;
      const snapped = snapOption(mb, [512, 1024, 2048, 4096]);
      c.collector.memLimitMb = snapped;
      c.gateway.memLimitMb = snapped;
      c.ingester.memLimitMb = snapped;
      applied.push(`pod limit_mib = ${snapped} MiB`);
      if (mb < 512) warnings.push(`memory_limiter limit (${mb} MiB) is very tight (<512 MiB) - high OOM risk.`);
    }

    if (/labeldrop|delete_key/i.test(txt)) {
      c.collector.dropHighCard = true;
      applied.push('cardinality guard = ON (labeldrop/delete_key)');
    }
    if (/otelcol\.processor\.filter|loki\.process[\s\S]*drop/i.test(txt) && /DEBUG|SEVERITY_NUMBER_INFO/i.test(txt)) {
      c.collector.dropDebugLogs = true;
      applied.push('drop DEBUG logs = ON');
    }
    if (/replace_pattern|redaction/i.test(txt)) {
      c.collector.redactPii = true;
      applied.push('PII redaction = ON');
    }
    if (/otelcol\.processor\.tail_sampling/i.test(txt)) {
      c.gateway.tailSampling = true;
      const pctM = txt.match(/sampling_percentage\s*=\s*(\d+)/i);
      if (pctM) c.gateway.samplePct = snapOption(Number(pctM[1]), [10, 20, 50, 100]);
      const waitM = txt.match(/decision_wait\s*=\s*"(\d+)s"/i);
      if (waitM) c.gateway.decisionWaitS = snapOption(Number(waitM[1]), [2, 5, 10]);
      applied.push(`tail_sampling = ON (${c.gateway.samplePct}%, wait ${c.gateway.decisionWaitS}s)`);
    }
    if (/otelcol\.connector\.spanmetrics/i.test(txt)) {
      c.gateway.spanMetrics = true;
      applied.push('connector.spanmetrics = ON');
    }
    if (/otelcol\.connector\.servicegraph/i.test(txt)) {
      c.gateway.serviceGraph = true;
      applied.push('connector.servicegraph = ON');
    }

    // Alloy Multi-Signal WAL detection
    if (hasOtelWal) {
      c.collector.walEnabled = true;
      c.ingester.otlpFileWal = true;
      applied.push('otelcol.storage.file WAL = ON');
    }
    if (/loki\.write/i.test(txt)) {
      c.ingester.lokiWal = hasLokiWal;
      applied.push(`loki.write Disk WAL = ${hasLokiWal ? 'ON (Alloy v1.8+/1.9+)' : 'OFF (RAM only)'}`);
      if (!hasLokiWal) {
        warnings.push('loki.write block has no wal { enabled = true } - upgrade to Alloy v1.8+ WAL to protect logs across restarts/503s.');
      }
    }
    const capM = txt.match(/capacity\s*=\s*(\d+)/i);
    if (capM) {
      c.ingester.walBuffer = snapOption(Number(capM[1]), [1500, 5000, 15000, 50000]);
      applied.push(`ingester.walBuffer = ${c.ingester.walBuffer}`);
    }
    const shardM = txt.match(/max_shards\s*=\s*(\d+)/i);
    if (shardM) {
      c.ingester.maxShards = snapOption(Number(shardM[1]), [2, 8, 16, 48]);
      applied.push(`ingester.maxShards = ${c.ingester.maxShards}`);
    }
    if (hasPyro) {
      c.collector.profilesEnabled = true;
      applied.push('profiles pipeline (P) = ON (pyroscope.write)');
    } else if (/loki\.write|prometheus\.remote_write/i.test(txt)) {
      c.collector.profilesEnabled = false;
      applied.push('profiles pipeline (P) = OFF (no pyroscope.write)');
    }
    if (/X-Scope-OrgID|tenant_id/i.test(txt)) {
      c.gateway.tenantRouting = true;
      applied.push('tenant X-Scope-OrgID routing = ON');
    }

    return { ok: true, format: 'alloy', detectedStandard, applied, warnings };
  }

  // ===========================================================================
  // 3. OPENTELEMETRY COLLECTOR YAML PARSER (v0.95 - v0.120+ Latest)
  // ===========================================================================
  const hasExporterBatch = /sending_queue:[\s\S]{0,240}\bbatch:/i.test(txt);
  const hasProfiles = /^\s*profiles\s*:/im.test(txt);
  const hasLegacyAttrs = /^\s*attributes(\/\w+)?\s*:/im.test(txt);
  detectedStandard = (hasExporterBatch || hasProfiles || (!hasLegacyAttrs && /transform(\/\w+)?:/i.test(txt))) ? 'otel_120' : 'otel_100';

  if (hasLegacyAttrs) {
    warnings.push('Legacy "attributes" processor detected (OTel v0.100 style). Modern OTel v0.120+ recommends OTTL "transform" processor.');
  }
  if (/^\s*spanmetrics\s*:/im.test(txt) && !/connectors\s*:/i.test(txt)) {
    warnings.push('Legacy spanmetrics processor detected - migrated to "connectors: spanmetrics" in modern OTel Collector.');
  }

  // Protocol & loadbalancing
  if (/^\s*loadbalancing(\/\w+)?\s*:/im.test(txt)) {
    c.collector.loadBalanceExporter = true;
    c.collector.protocol = 'otlp_grpc';
    applied.push('exporter.loadbalancing = ON (traceID routing)');
  } else if (/^\s*otlphttp(\/\w+)?\s*:/im.test(txt) && !/^\s*otlp(\/\w+)?\s*:/im.test(txt)) {
    c.collector.protocol = 'otlp_http';
    applied.push('protocol = otlp_http');
  } else if (/^\s*otlp(\/\w+)?\s*:/im.test(txt)) {
    c.collector.protocol = 'otlp_grpc';
    applied.push('protocol = otlp_grpc');
  }

  const compM = txt.match(/compression\s*:\s*["']?(none|gzip|zstd|snappy)["']?/i);
  if (compM) {
    c.collector.compression = compM[1].toLowerCase();
    applied.push(`compression = ${c.collector.compression}`);
  }

  // Batch sizing (classic processors.batch OR v0.120+ sending_queue.batch)
  const batchSzM = txt.match(/(?:send_batch_size|min_size)\s*:\s*(\d+)/i);
  if (batchSzM) {
    c.collector.batchSize = snapOption(Number(batchSzM[1]), [256, 1024, 4096, 16384]);
    applied.push(`batch size = ${c.collector.batchSize}`);
  }
  const batchMaxM = txt.match(/(?:send_batch_max_size|max_size)\s*:\s*(\d+)/i);
  if (batchMaxM) {
    const v = Number(batchMaxM[1]);
    c.collector.batchMaxSize = v === 0 ? 0 : snapOption(v, [2048, 4096, 8192]);
    applied.push(`batch max_size = ${c.collector.batchMaxSize}`);
    if (v === 0) warnings.push('send_batch_max_size is 0 (unbounded) - bursts can exceed HTTP 413 or gRPC 4 MiB limit.');
  } else if (/\bbatch\s*:/i.test(txt)) {
    c.collector.batchMaxSize = 0;
    warnings.push('No send_batch_max_size / max_size specified on batch config (defaults to unbounded!).');
  }

  const grpcRecvM = txt.match(/max_recv_msg_size_mib\s*:\s*(\d+)/i);
  if (grpcRecvM) {
    c.nginx.grpcMaxRecvMb = snapOption(Number(grpcRecvM[1]), [4, 16, 32]);
    applied.push(`max_recv_msg_size_mib = ${c.nginx.grpcMaxRecvMb} MiB`);
  }

  // memory_limiter presence & pipeline ordering check!
  const hasMemLim = /\bmemory_limiter\b/i.test(txt);
  c.collector.memoryLimiter = hasMemLim;
  c.gateway.memoryLimiter = hasMemLim;
  if (hasMemLim) {
    const procListM = txt.match(/processors\s*:\s*\[([^\]]+)\]/i);
    if (procListM) {
      const items = procListM[1].split(',').map((s) => s.trim().toLowerCase());
      const memIdx = items.findIndex((p) => p.includes('memory_limiter'));
      c.collector.memLimiterFirst = memIdx <= 0;
      if (memIdx > 0) {
        warnings.push(`memory_limiter is #${memIdx + 1} in processors list [${items.join(', ')}] - OTel requires memory_limiter FIRST before batch/sampling!`);
      }
    } else {
      c.collector.memLimiterFirst = true;
    }
    applied.push(`memory_limiter = ON (first: ${c.collector.memLimiterFirst ? 'yes' : 'NO - MISORDERED'})`);
    const otelMemM = txt.match(/\blimit_mib\s*:\s*(\d+)/i);
    if (otelMemM) {
      const mb = Number(otelMemM[1]);
      const snapped = snapOption(mb, [512, 1024, 2048, 4096]);
      c.collector.memLimitMb = snapped;
      c.gateway.memLimitMb = snapped;
      c.ingester.memLimitMb = snapped;
      applied.push(`pod limit_mib = ${snapped} MiB`);
      if (mb < 512) warnings.push(`memory_limiter limit_mib (${mb} MiB) is very tight (<512 MiB) - high OOM risk.`);
    }
  } else {
    applied.push('memory_limiter = OFF');
    warnings.push('memory_limiter not found - Collector pods risk OOMKill under bursts.');
  }

  if (/\bk8sattributes\b/i.test(txt)) {
    c.collector.k8sAttributes = true;
    applied.push('k8sattributes = ON');
  }

  const headM = txt.match(/probabilistic_sampler[\s\S]{0,120}sampling_percentage\s*:\s*(\d+)/i);
  if (headM) {
    c.collector.headSamplePct = snapOption(Number(headM[1]), [10, 20, 50, 100]);
    applied.push(`head probabilistic_sampler = ${c.collector.headSamplePct}%`);
    if (c.collector.headSamplePct < 100) {
      warnings.push(`Edge probabilistic_sampler (${c.collector.headSamplePct}%) drops ERROR traces too! Prefer Gateway tail_sampling.`);
    }
  }

  if (/delete_key|action\s*:\s*delete/i.test(txt)) {
    c.collector.dropHighCard = true;
    applied.push('OTTL cardinality guard = ON');
  }
  if (/filter\/?\w*[\s\S]{0,160}(?:DEBUG|SEVERITY_NUMBER_INFO)/i.test(txt)) {
    c.collector.dropDebugLogs = true;
    applied.push('OTTL drop DEBUG logs = ON');
  }
  if (/\bredaction\b/i.test(txt)) {
    c.collector.redactPii = true;
    applied.push('PII redaction = ON');
  }

  if (/\btail_sampling\b/i.test(txt)) {
    c.gateway.tailSampling = true;
    const waitM = txt.match(/decision_wait\s*:\s*(\d+)s/i);
    if (waitM) c.gateway.decisionWaitS = snapOption(Number(waitM[1]), [2, 5, 10]);
    const tailPctM = txt.match(/tail_sampling[\s\S]{0,360}sampling_percentage\s*:\s*(\d+)/i);
    if (tailPctM) c.gateway.samplePct = snapOption(Number(tailPctM[1]), [10, 20, 50, 100]);
    applied.push(`tail_sampling = ON (${c.gateway.samplePct}%, wait ${c.gateway.decisionWaitS}s)`);
  }

  if (/\bspanmetrics\b/i.test(txt)) {
    c.gateway.spanMetrics = true;
    // Detect whether traces pipeline has BOTH tail_sampling in processors AND spanmetrics in exporters on the same pipeline!
    const badOrder = /traces\s*:[\s\S]{0,240}tail_sampling[\s\S]{0,240}exporters\s*:[^\n]*spanmetrics/i.test(txt);
    c.gateway.spanMetricsOrder = badOrder ? 'after_tail' : 'before_tail';
    applied.push(`connector.spanmetrics = ON (${c.gateway.spanMetricsOrder})`);
    if (badOrder) {
      warnings.push('spanmetrics is wired on the same traces pipeline AFTER tail_sampling! Split traces/fanout before tail_sampling to avoid RED metric sampling bias.');
    }
  }

  if (/\bpipelines\s*:/i.test(txt)) {
    if (hasProfiles) {
      c.collector.profilesEnabled = true;
      applied.push('profiles pipeline (P) = ON');
    } else {
      c.collector.profilesEnabled = false;
      applied.push('profiles pipeline (P) = OFF (omitted in service.pipelines)');
    }
  }

  if (/\bservicegraph\b/i.test(txt)) {
    c.gateway.serviceGraph = true;
    applied.push('connector.servicegraph = ON');
  }

  if (/file_storage/i.test(txt)) {
    c.collector.walEnabled = true;
    c.ingester.otlpFileWal = true;
    c.ingester.lokiWal = true;
    applied.push('file_storage WAL = ON');
  }

  if (/cumulativetodelta/i.test(txt)) {
    c.ingester.temporality = 'delta';
    applied.push('cumulativetodelta = ON (delta temporality)');
  }

  if (/X-Scope-OrgID|headers_setter/i.test(txt)) {
    c.gateway.tenantRouting = true;
    applied.push('X-Scope-OrgID headers_setter = ON');
  }

  if (/retry_on_failure[\s\S]{0,120}enabled\s*:\s*false/i.test(txt)) {
    c.ingester.retryEnabled = false;
    applied.push('retry_on_failure = OFF');
    warnings.push('retry_on_failure is disabled - transient 503/429 responses will drop immediately.');
  } else if (/retry_on_failure/i.test(txt)) {
    c.ingester.retryEnabled = true;
    const initM = txt.match(/initial_interval\s*:\s*(\d+)ms/i);
    if (initM && Number(initM[1]) < 600) {
      c.ingester.retryBackoff = 'aggressive';
      warnings.push(`Aggressive retry initial_interval (${initM[1]}ms) risks Retry Storms during brownouts.`);
    }
    if (/randomization_factor\s*:\s*0(\.0)?\b/i.test(txt)) {
      c.ingester.retryJitter = false;
      warnings.push('retry randomization_factor is 0 (no jitter) - thundering herd risk.');
    }
  }

  return { ok: true, format: 'otel', detectedStandard, applied, warnings };
}

export const SAMPLE_IMPORT_CONFIGS = {
  otel_broken: `# Sample OTel Collector YAML (with classic footguns!)
receivers:
  otlp:
    protocols:
      grpc: { endpoint: 0.0.0.0:4317 }
processors:
  batch:
    send_batch_size: 16384
    send_batch_max_size: 0
  memory_limiter:
    limit_mib: 512
  attributes/card:
    actions:
      - { key: user.id, action: delete }
  tail_sampling:
    decision_wait: 5s
    policies:
      - { name: ok, type: probabilistic, probabilistic: { sampling_percentage: 20 } }
connectors:
  spanmetrics: {}
exporters:
  otlp:
    endpoint: otel-proxy:4317
    compression: none
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch, memory_limiter, tail_sampling]
      exporters: [spanmetrics, otlp]`,
  alloy_wal: `// Sample Grafana Alloy v1.9+ with Multi-Signal WAL
otelcol.storage.file "wal" {
  directory = "/var/lib/alloy/wal"
}
otelcol.processor.memory_limiter "edge" {
  limit = "512MiB"
}
otelcol.processor.batch "edge" {
  send_batch_size = 4096
  send_batch_max_size = 4096
}
otelcol.exporter.loadbalancing "gw" {
  routing_key = "traceID"
  protocol { otlp { client { compression = "zstd" } } }
}
loki.write "loki" {
  endpoint { url = "http://loki-gateway/loki/api/v1/push" }
  wal {
    enabled = true
    max_segment_age = "1h"
  }
}`,
  nginx_tenant: `# Sample NGINX L7 gRPC + Host-Header X-Scope-OrgID
worker_processes 4;
map $host $scope_org_id {
  default "";
  ~^(?<tenant>[a-z0-9-]+)\\.otlp\\.example\\.com$ $tenant;
}
upstream otel_gateway {
  hash $http_x_trace_id consistent;
  keepalive 128;
  server otel-gw-0:4317;
}
server {
  client_max_body_size 16m;
  location / {
    if ($scope_org_id = "") { return 403; }
    grpc_set_header X-Scope-OrgID $scope_org_id;
    grpc_read_timeout 30s;
    grpc_pass grpc://otel_gateway;
  }
}`,
};
