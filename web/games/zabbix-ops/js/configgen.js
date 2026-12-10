// Live Config Generator & Protocol Wire Probe for Zabbix Ops (Zabbix 7.0 LTS & 8.0 LTS).
// Generates real zabbix_proxy.conf (including 8.0 zabbix-proxy-apm OTLP collector & 7.0 Hybrid Buffer),
// zabbix_server.conf (7.0 Async Pollers & 8.0 CEP / PG Multi-Host DBHost / ClickHouse),
// PostgreSQL/TimescaleDB/ClickHouse DB config, and live Zabbix JSON / OTLP Wire envelopes.

function fmtConfMb(mb) {
  return mb >= 1024 ? `${Math.round(mb / 1024)}G` : `${mb}M`;
}

export function generateConfigSnippet(sim, nodeId, standard = 'zbx_80') {
  const c = sim.cfg;
  const w = sim.labWorkload;
  const m = sim.metrics;
  const is80 = standard === 'zbx_80';

  if (nodeId === 'workload') {
    const chain = sim.getActiveChain().join(' -> ');
    return `# Live Monitored Estate & NVPS Profile (${is80 ? 'Zabbix 8.0 LTS' : 'Zabbix 7.0 LTS'})
# Active Topology: ${chain} -> Outputs
hosts:                ${w.hosts}
items_per_host:       ${w.itemsPerHost}
avg_update_interval:  ${w.avgIntervalS}s
calculated_nvps:      ${Math.round(m.inNvps).toLocaleString()} values/s
unreachable_hosts:    ${Math.round(w.unreachablePct * 100)}% (${Math.round(w.hosts * w.unreachablePct)} hosts)
agent_mode:           ${w.activeAgents ? 'Active Agent 2 (-> StartTrappers)' : 'Passive Agent (-> StartPollers)'}
snmp_collection:      ${w.snmpBulk ? 'SNMPv2/v3 Bulk Walk' : 'Legacy Single-Get (slow!)'}
dependent_json_size:  ${w.depJsonKb} KB master payload
lld_churn_mult:       x${w.lldMult.toFixed(1)} (Config Cache pressure)
trigger_window:       ${w.triggerWindowH}h (Value Cache demand)
otlp_apm_rate:        ${Math.round(m.inOtlp).toLocaleString()} spans+metrics/s (Zabbix 8.0 APM)
alert_storm:          ${w.alertStorm ? 'ACTIVE (Core Router Down!)' : 'normal'}
waveform:             ${w.pattern}
infra_cost:           $${m.cost}/mo`;
  }

  if (nodeId === 'db' || standard === 'db_pg') {
    const db = c.db;
    const engineTitle = db.engine === 'clickhouse'
      ? 'PostgreSQL 17 (Core) + ClickHouse Cluster (Zabbix 8.0 History & OTLP APM)'
      : (db.engine === 'timescaledb'
        ? `PostgreSQL 17 + TimescaleDB 2.24 (${db.timescaleCompress ? 'Hypertables + Compression ON' : 'Hypertables, Compression OFF'})`
        : 'PostgreSQL 17 WITHOUT TimescaleDB (Standard Housekeeper DELETE sweeps)');
    return `# ${engineTitle}
# Storage IOPS Tier: ${db.iopsTier} (~${(db.iopsTier * sim.limits.maxDbIopsBase).toLocaleString()} writes/s)

# postgresql.conf
shared_buffers = ${db.bufferPoolGb}GB
effective_cache_size = ${db.bufferPoolGb * 3}GB
work_mem = ${db.bufferPoolGb >= 4 ? '64MB' : '16MB'}
max_connections = ${Math.max(150, (c.syncer.dbSyncers + c.preproc.trappers + 60))}
synchronous_commit = ${db.multiHostHa ? 'on  # PG Multi-Host HA sync' : 'local'}
${db.multiHostHa ? `
# Zabbix 8.0 Native Multi-Host PostgreSQL HA (no VIP required!)
# In zabbix_server.conf:
DBHost=pg-node1.internal:5432,pg-node2.internal:5432,pg-node3.internal:5432` : `
# Single PostgreSQL host (NO automatic multi-host failover!)
DBHost=pg-primary.internal`}

${db.engine === 'timescaledb' ? `# PostgreSQL + TimescaleDB Hypertables (replaces slow Housekeeper DELETEs)
SELECT create_hypertable('history', 'clock', chunk_time_interval => 86400);
SELECT create_hypertable('history_uint', 'clock', chunk_time_interval => 86400);
${db.timescaleCompress ? `ALTER TABLE history SET (timescaledb.compress, timescaledb.compress_segmentby = 'itemid');
SELECT add_compression_policy('history', INTERVAL '7 days'); # ~85% disk & IOPS reduction` : `# WARNING: TimescaleDB compression is OFF (higher disk & buffer pool pressure!)`}
# Zabbix drops expired chunks via drop_chunks() in <50ms instead of locking tables!
# History retention: ${db.historyRetentionDays}d` : (db.engine === 'clickhouse' ? `# Zabbix 8.0 ClickHouse Telemetry & History Backend
# clickhouse-cluster.xml / zabbix_server.conf
HistoryStorageURL=https://clickhouse.obs.internal:8443
HistoryStorageTypes=uint,dbl,str,log,text
TelemetryProvider=clickhouse
TelemetryStorageURL=https://clickhouse.obs.internal:8443
# Native ClickHouse TTL drops old partitions automatically (${db.historyRetentionDays}d) - zero Housekeeper lock!` : `# PostgreSQL WITHOUT TimescaleDB (WARNING: Housekeeper table-lock risk at high NVPS!)
# autovacuum_vacuum_cost_limit = 1000
# max_wal_size = 4GB
HousekeepingFrequency=1
MaxHousekeeperDelete=${db.housekeeperMaxDel}
# History retention: ${db.historyRetentionDays}d (enable TimescaleDB or 8.0 ClickHouse to remove DELETE locks!)`)}`;
  }

  if (nodeId === 'proxy') {
    if (!sim.topology.proxy) {
      return `# Zabbix Proxy tier is BYPASSED (Direct-to-Server topology).\n# Zabbix Server polls all ${w.hosts} hosts directly without remote WAN buffering.`;
    }
    const p = c.proxy;
    const verLbl = is80 ? 'Zabbix 8.0 LTS' : 'Zabbix 7.0 LTS';
    return `# /etc/zabbix/zabbix_proxy.conf [${verLbl}] (Proxy Group HA: ${p.replicas}x)
# Package: ${is80 && p.apmCollector ? 'zabbix-proxy-apm-pgsql (compiled --with-apm)' : 'zabbix-proxy-sqlite3 / zabbix-proxy-pgsql'}
ProxyMode=${p.mode === 'active' ? '0  # Active proxy' : '1  # Passive proxy'}
Server=zabbix-server.obs.internal
Hostname=zbx-proxy-group-01

# Zabbix 7.0+ Hybrid Memory/Disk Buffer
ProxyBufferMode=${p.bufferMode}${p.bufferMode === 'memory' ? '  # WARNING: memory-only drops data on WAN outage/restart!' : ''}
ProxyMemoryBufferSize=${fmtConfMb(p.bufferMb)}
ProxyMemoryBufferAge=600
ProxyOfflineBuffer=24
ProxyConfigFrequency=${p.proxyConfigFreqS || 60}  # Config sync interval from Server

# Pollers & Zabbix 7.0+ Async Concurrency
StartPollers=${p.pollers}
StartPollersUnreachable=${p.unreachablePollers}
Timeout=${p.timeoutS}${p.timeoutS >= 15 && !p.asyncPollers ? '  # WARNING: long Timeout blocks sync pollers!' : ''}${p.asyncPollers ? `
StartAgentPollers=${Math.max(2, Math.round(p.pollers / 4))}
StartSNMPPollers=${Math.max(2, Math.round(p.pollers / 5))}
StartHTTPPollers=${Math.max(2, Math.round(p.pollers / 5))}
MaxConcurrentChecksPerPoller=1000` : `
# Async pollers disabled (legacy synchronous polling)`}
StartPreprocessors=${p.edgePreproc ? Math.max(8, c.preproc.preprocessors) : 3}${p.edgePreproc ? '  # Edge Preprocessing ON (offloads Server!)' : ''}${is80 ? `

# Zabbix 8.0 LTS Native OpenTelemetry APM Collector
${p.apmCollector ? `StartAPMCollector=1
APMListenIP=0.0.0.0
APMListenPort=4317
TelemetryProvider=${c.db.engine === 'clickhouse' ? 'clickhouse' : 'postgresql'}
StartTelemetryQueryPollers=${p.telemetryQueryPollers}
APMTLSCAFile=/etc/zabbix/tls/ca.crt` : `# StartAPMCollector=0 (OTLP/gRPC ingestion DISABLED on Proxy)`}` : '\n# Note: Native OTLP APM Collector requires Zabbix 8.0 LTS (zabbix-proxy-apm)'}`;
  }

  if (nodeId === 'preproc' || nodeId === 'syncer') {
    const pr = c.preproc;
    const sy = c.syncer;
    const db = c.db;
    const verLbl = is80 ? 'Zabbix 8.0 LTS' : 'Zabbix 7.0 LTS';
    return `# /etc/zabbix/zabbix_server.conf [${verLbl}]${pr.haStandby ? ' (HA Active/Standby Cluster)' : ' (Single Server)'}
${pr.haStandby ? `HANodeName=zbx-srv-01
NodeAddress=zbx-srv-01.obs.internal:10051` : '# HANodeName not configured (single point of failure)'}

# Database Connection${is80 && db.multiHostHa ? ' (Zabbix 8.0 Native Multi-Host PG HA!)' : ''}
DBHost=${is80 && db.multiHostHa ? 'pg-node1:5432,pg-node2:5432,pg-node3:5432' : 'pg-primary.obs.internal'}
DBName=zabbix${is80 && db.engine === 'clickhouse' ? `
HistoryStorageURL=https://clickhouse.obs.internal:8443
TelemetryProvider=clickhouse` : ''}

# Ingress, Trappers & Preprocessing
StartTrappers=${pr.trappers}
StartPreprocessors=${pr.preprocessors}
CacheSize=${fmtConfMb(pr.configCacheMb)}  # Configuration Cache (hosts/items/LLD)
CacheUpdateFrequency=${pr.cacheUpdateFreqS || 60}  # Config syncer interval (seconds)
# Item Throttling: ${pr.discardUnchanged ? 'Discard unchanged with heartbeat (ENABLED, -68% duplicate writes)' : 'OFF (all duplicate values written to History)'}

# Caches & History Syncers
HistoryCacheSize=${fmtConfMb(sy.historyCacheMb)}
HistoryIndexCacheSize=${fmtConfMb(Math.max(32, Math.round(sy.historyCacheMb / 4)))}
TrendCacheSize=${fmtConfMb(sy.trendCacheMb)}
ValueCacheSize=${fmtConfMb(sy.valueCacheMb)}${sy.valueCacheMb <= 16 ? '  # WARNING: Low-Memory Mode risk!' : ''}
StartDBSyncers=${sy.dbSyncers}${sy.dbSyncers >= 24 ? '  # WARNING: >16 syncers risks DB lock contention!' : ''}

# Event Correlation, CEP & Alerting
StartEscalators=${sy.escalators}
StartAlerters=${sy.alerters}${is80 ? `
# Zabbix 8.0 Complex Event Processing (CEP): ${sy.cepEnabled ? 'ENABLED (sliding window Cause/Symptom auto-suppression)' : 'DISABLED'}` : `
# Trigger Dependencies (Zabbix 7.0): ${sy.triggerDeps ? 'ENABLED' : 'OFF'} (upgrade to 8.0 LTS for native CEP)`}
${db.engine === 'standard' ? `HousekeepingFrequency=1\nMaxHousekeeperDelete=${db.housekeeperMaxDel}` : 'HousekeepingFrequency=1  # TimescaleDB drop_chunks() / ClickHouse TTL active'}`;
  }

  // Outputs summary
  return `# Zabbix Self-Monitoring Live Snapshot (${is80 ? 'Zabbix 8.0 LTS' : 'Zabbix 7.0 LTS'})
NVPS Incoming:       ${Math.round(m.inNvps).toLocaleString()} /s
NVPS Written to DB:  ${Math.round(m.outNvps).toLocaleString()} /s
OTLP APM Rate:       ${Math.round(m.outOtlp).toLocaleString()} / ${Math.round(m.inOtlp).toLocaleString()} /s
History Cache Used:  ${sim.nodes.syncer.hcUsedMb}M / ${c.syncer.historyCacheMb}M (${Math.round(sim.nodes.syncer.hcFrac * 100)}%)
Value Cache Used:    ${sim.nodes.syncer.vcUsedMb}M / ${c.syncer.valueCacheMb}M (Hit: ${m.vcHitPct.toFixed(1)}%)
Config Cache Used:   ${sim.nodes.preproc.cfgUsedMb}M / ${c.preproc.configCacheMb}M (Sync: ${c.preproc.cacheUpdateFreqS}s)
Preproc Queue:       ${Math.round(m.preprocQueue).toLocaleString()} items (internal server buffer, NOT Zabbix Queue)
Zabbix Queue:        ${Math.round(m.queueItems).toLocaleString()} overdue scheduled items (>10s: ${Math.round(m.queue10s)}, >1m: ${Math.round(m.queue1m)}, >10m: ${Math.round(m.queue10m)})
  Queue Breakdown:   Active Agent=${Math.round(m.queueAgent)}, Poller Lag=${Math.round(m.queuePoller)}, Proxy WAN=${Math.round(m.queueProxyWan)}
Database Engine:     ${c.db.engine === 'clickhouse' ? 'PG + ClickHouse 8.0' : (c.db.engine === 'timescaledb' ? `PG + TimescaleDB (compress=${c.db.timescaleCompress ? 'ON' : 'OFF'})` : 'PG without TimescaleDB (Housekeeper)')}
Alert Storm Backlog: ${Math.round(m.alertBacklog)} events (CEP: ${c.syncer.cepEnabled ? 'ON' : 'OFF'})
Monitoring SLO:      ${m.slo.toFixed(1)}%`;
}

export function generateWirePayload(sim, signal = 'agent') {
  const c = sim.cfg;
  const w = sim.labWorkload;
  const m = sim.metrics;

  if (signal === 'agent') {
    const mode = w.activeAgents ? 'Active Agent 2 -> Server/Proxy Trapper (:10051)' : 'Passive Poller -> Agent (:10050)';
    return `ZBXD\\x01  # Zabbix Protocol (${mode})
# Hosts: ${w.hosts} | Unreachable: ${Math.round(w.unreachablePct * 100)}% | Discard Unchanged: ${c.preproc.discardUnchanged ? 'ON' : 'OFF'}

{
  "request": "${w.activeAgents ? 'agent data' : 'passive check'}",
  "session": "7c94f8a21e0b41d0a81c",
  "host": "k8s-worker-04.prod",
  "data": [
    { "key": "system.cpu.util[,user]", "value": "34.2", "clock": 1796937600 },
    { "key": "vm.memory.size[pavailable]", "value": "41.8", "clock": 1796937600 },
    { "key": "vfs.fs.dependent.size[/var,pused]", "value": "62.1", "clock": 1796937600 }
  ]
}`;
  }

  if (signal === 'proxy') {
    const p = c.proxy;
    return `ZBXD\\x01  # Zabbix Proxy -> Server Batch (:10051)
# ProxyBufferMode=${p.bufferMode} (${sim.nodes.proxy.bufUsedMb}M / ${p.bufferMb}M) | Mode: ${p.mode} | Edge Preproc: ${p.edgePreproc ? 'ON' : 'OFF'}

{
  "request": "proxy data",
  "host": "zbx-proxy-group-01",
  "version": "8.0.1",
  "clock": 1796937600,
  "history data": [
    { "itemid": 48291, "clock": 1796937598, "value": "148209120" },
    { "itemid": 48292, "clock": 1796937599, "value": "0.014" }
  ],
  "discovery data": [
    { "lld_objects": ${Math.round(w.hosts * w.lldMult * 4)}, "config_cache_mb": ${sim.nodes.preproc.cfgUsedMb} }
  ]
}`;
  }

  if (signal === 'otlp') {
    if (sim.topology.proxy && !c.proxy.apmCollector) {
      return `# Zabbix 8.0 APM OTLP/gRPC Collector is DISABLED on Proxy (StartAPMCollector=0)
# 0 OTLP spans/metrics forwarded to ClickHouse / Telemetry Query Pollers.
# Enable "Zabbix 8.0 APM Collector (OTLP :4317)" on 1·Proxy to ingest OTLP.`;
    }
    return `POST /opentelemetry.proto.collector.trace.v1.TraceService/Export HTTP/2
# Zabbix 8.0 LTS zabbix-proxy-apm (:4317) -> TelemetryProvider=${c.db.engine === 'clickhouse' ? 'clickhouse' : 'postgresql'}
# Rate: ${Math.round(m.inOtlp).toLocaleString()} -> ${Math.round(m.outOtlp).toLocaleString()} /s | Query Pollers: ${c.proxy.telemetryQueryPollers}

{
  "resourceSpans": [{
    "resource": {
      "attributes": [
        { "key": "service.name", "value": { "stringValue": "billing-api" } },
        { "key": "host.name", "value": { "stringValue": "k8s-worker-04.prod" } }
      ]
    },
    "scopeSpans": [{
      "spans": [{
        "traceId": "9a1c3f88d42041bb9a1e33802f71c0a2",
        "name": "POST /v1/invoices",
        "status": { "code": "STATUS_CODE_OK" },
        "durationMs": 42
      }]
    }]
  }]
}`;
  }

  // alerts / CEP
  return `POST /zabbix/webhook/pagerduty HTTP/1.1
# Zabbix 8.0 CEP Cause/Symptom Correlation: ${c.syncer.cepEnabled ? 'ENABLED (-94% storm noise)' : 'OFF'}
# Escalators: ${c.syncer.escalators} | Alerters: ${c.syncer.alerters} | Backlog: ${Math.round(m.alertBacklog)}

{
  "eventid": "99812041",
  "classification": "${c.syncer.cepEnabled ? 'ROOT_CAUSE (4,210 symptoms auto-suppressed by CEP window)' : (c.syncer.triggerDeps ? 'TRIGGER_DEPENDENCY' : 'UNSUPPRESSED_SYMPTOM_FLOOD')}",
  "host": "core-rtr-ams-01",
  "severity": "DISASTER",
  "trigger": "Core uplink unreachable (ICMP loss 100%)",
  "cep_window": "tumbling_30s"
}`;
}
