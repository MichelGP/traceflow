// Pure Client-Side Zabbix 7.0 LTS / 8.0 LTS & PostgreSQL Config Importer & Linter.
// Parses real zabbix_server.conf, zabbix_proxy.conf, and postgresql.conf snippets locally
// with zero network requests and zero eval. Auto-detects Zabbix 8.0 LTS vs 7.0 LTS.

function snapOption(val, opts) {
  let best = opts[0];
  let bestDist = Infinity;
  for (const o of opts) {
    const d = Math.abs(o - val);
    if (d < bestDist) { bestDist = d; best = o; }
  }
  return best;
}

function parseSizeMb(raw) {
  const m = String(raw || '').trim().match(/^(\d+)\s*([kmg])?/i);
  if (!m) return null;
  let n = Number(m[1]);
  const u = (m[2] || 'm').toLowerCase();
  if (u === 'g') n *= 1024;
  else if (u === 'k') n = Math.max(1, Math.round(n / 1024));
  return n;
}

export function detectConfigFormat(raw) {
  const txt = String(raw || '');
  if (/\b(shared_buffers|effective_cache_size|create_hypertable)\b/i.test(txt)) {
    return 'db_pg';
  }
  if (/\b(ProxyMode|ProxyBufferMode|ProxyMemoryBufferSize|ProxyOfflineBuffer|StartAPMCollector|APMListenPort)\s*=/i.test(txt)) {
    return 'zabbix_proxy';
  }
  if (/\b(StartDBSyncers|HistoryCacheSize|ValueCacheSize|CacheSize|StartPreprocessors|StartTrappers|StartPollers|HousekeepingFrequency|TelemetryProvider)\s*=/i.test(txt)) {
    return 'zabbix_server';
  }
  if (/\b(max_connections|HistoryStorageURL)\b/i.test(txt)) {
    return 'db_pg';
  }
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
      warnings: ['Unrecognized format. Paste a Zabbix 7.0/8.0 zabbix_server.conf, zabbix_proxy.conf, or postgresql.conf snippet.'],
    };
  }

  const c = sim.cfg;
  const readKey = (key) => {
    const re = new RegExp(`^\\s*${key}\\s*=\\s*([^#\\r\\n]+)`, 'im');
    const m = txt.match(re);
    return m ? m[1].trim() : null;
  };

  if (format === 'db_pg') {
    detectedStandard = 'db_pg';
    const sb = readKey('shared_buffers');
    if (sb) {
      const mb = parseSizeMb(sb);
      if (mb !== null) {
        c.db.bufferPoolGb = snapOption(Math.max(1, Math.round(mb / 1024)), [1, 4, 8, 16]);
        applied.push(`db.shared_buffers = ${c.db.bufferPoolGb}G`);
        if (c.db.bufferPoolGb <= 1) warnings.push('shared_buffers <= 1GB is very small for high-NVPS Zabbix history workloads.');
      }
    }
    if (/clickhouse/i.test(txt)) {
      c.db.engine = 'clickhouse';
      applied.push('db.engine = clickhouse (Zabbix 8.0)');
    } else if (/timescaledb|create_hypertable/i.test(txt)) {
      c.db.engine = 'timescaledb';
      c.db.timescaleCompress = /timescaledb\.compress|add_compression_policy/i.test(txt);
      applied.push(`db.engine = PG + TimescaleDB (compress: ${c.db.timescaleCompress ? 'ON' : 'OFF'})`);
    } else {
      c.db.engine = 'standard';
      applied.push('db.engine = PG without TimescaleDB (Housekeeper)');
      warnings.push('PostgreSQL without TimescaleDB detected - large history tables risk Housekeeper DELETE lock cliffs.');
    }
    const dbHost = readKey('DBHost');
    if (dbHost && dbHost.includes(',')) {
      c.db.multiHostHa = true;
      applied.push('db.multiHostHa = ON (Zabbix 8.0 multi-host DBHost)');
    }
    return { ok: true, format, detectedStandard, applied, warnings };
  }

  const has80Signals = /\b(StartAPMCollector|APMListenPort|TelemetryProvider|StartTelemetryQueryPollers|clickhouse)\b/i.test(txt) ||
    (/^\s*DBHost\s*=[^\r\n#]*,/im.test(txt));
  detectedStandard = has80Signals ? 'zbx_80' : 'zbx_70';

  if (format === 'zabbix_proxy') {
    sim.topology.proxy = true;
    const pMode = readKey('ProxyMode');
    if (pMode !== null) {
      c.proxy.mode = Number(pMode) === 1 ? 'passive' : 'active';
      applied.push(`proxy.mode = ${c.proxy.mode}`);
    }
    const bufMode = readKey('ProxyBufferMode');
    if (bufMode) {
      const bm = bufMode.toLowerCase();
      if (['memory', 'hybrid', 'disk'].includes(bm)) {
        c.proxy.bufferMode = bm;
        applied.push(`ProxyBufferMode = ${bm}`);
        if (bm === 'memory') warnings.push('ProxyBufferMode=memory drops collected data if WAN fails or Proxy restarts. Prefer Zabbix 7.0+ hybrid mode.');
      }
    }
    const bufSz = readKey('ProxyMemoryBufferSize');
    if (bufSz) {
      const mb = parseSizeMb(bufSz);
      if (mb !== null) {
        c.proxy.bufferMb = snapOption(mb, [64, 256, 1024, 2048]);
        applied.push(`ProxyMemoryBufferSize = ${c.proxy.bufferMb}M`);
      }
    }
    const poll = readKey('StartPollers');
    if (poll) {
      c.proxy.pollers = snapOption(Number(poll), [5, 20, 50, 100]);
      applied.push(`StartPollers = ${c.proxy.pollers}`);
    }
    const unreach = readKey('StartPollersUnreachable');
    if (unreach) {
      c.proxy.unreachablePollers = snapOption(Number(unreach), [1, 5, 15, 30]);
      applied.push(`StartPollersUnreachable = ${c.proxy.unreachablePollers}`);
      if (Number(unreach) <= 1) warnings.push('StartPollersUnreachable=1 risks unreachable poller starvation during branch outages.');
    }
    const hasAsync = /^\s*Start(Agent|SNMP|HTTP)Pollers\s*=\s*[1-9]/im.test(txt);
    c.proxy.asyncPollers = hasAsync;
    applied.push(`Zabbix 7.0+ Async Pollers = ${hasAsync ? 'ON' : 'OFF'}`);
    if (!hasAsync) warnings.push('No async pollers (StartAgentPollers / StartSNMPPollers / StartHTTPPollers) configured - consider enabling Zabbix 7.0+ async polling.');

    const timeout = readKey('Timeout');
    if (timeout) {
      c.proxy.timeoutS = snapOption(Number(timeout), [3, 10, 30]);
      applied.push(`Timeout = ${c.proxy.timeoutS}s`);
      if (c.proxy.timeoutS >= 15 && !hasAsync) {
        warnings.push(`Timeout=${c.proxy.timeoutS}s with synchronous pollers will lock up StartPollers when hosts go unreachable.`);
      }
    }
    const pcfg = readKey('ProxyConfigFrequency');
    if (pcfg) {
      c.proxy.proxyConfigFreqS = snapOption(Number(pcfg), [10, 60, 300]);
      applied.push(`ProxyConfigFrequency = ${c.proxy.proxyConfigFreqS}s`);
      if (Number(pcfg) <= 10) warnings.push('ProxyConfigFrequency <= 10s puts extra config sync load on Zabbix Server CacheSize.');
    }
    const apm = readKey('StartAPMCollector');
    if (apm !== null) {
      c.proxy.apmCollector = Number(apm) > 0;
      applied.push(`Zabbix 8.0 StartAPMCollector = ${c.proxy.apmCollector ? 'ON' : 'OFF'}`);
    }
    const tqp = readKey('StartTelemetryQueryPollers');
    if (tqp !== null) {
      c.proxy.telemetryQueryPollers = snapOption(Number(tqp), [0, 2, 4, 8]);
      applied.push(`StartTelemetryQueryPollers = ${c.proxy.telemetryQueryPollers}`);
    }
    const prep = readKey('StartPreprocessors');
    if (prep && Number(prep) >= 8) {
      c.proxy.edgePreproc = true;
      applied.push('proxy.edgePreproc = ON (StartPreprocessors >= 8)');
    }
    return { ok: true, format, detectedStandard, applied, warnings };
  }

  // Zabbix Server conf (7.0 LTS or 8.0 LTS)
  const dbHost = readKey('DBHost');
  if (dbHost) {
    c.db.multiHostHa = dbHost.includes(',');
    applied.push(`DBHost Multi-Host HA = ${c.db.multiHostHa ? 'ON (8.0 PG HA)' : 'OFF (single host)'}`);
    if (!c.db.multiHostHa) warnings.push('Single DBHost configured - Zabbix 8.0 supports comma-separated PostgreSQL hosts (DBHost=pg1:5432,pg2:5432) for native failover.');
  }
  if (/clickhouse/i.test(txt)) {
    c.db.engine = 'clickhouse';
    applied.push('Telemetry/History Backend = ClickHouse (Zabbix 8.0)');
  }
  const trappers = readKey('StartTrappers');
  if (trappers) {
    c.preproc.trappers = snapOption(Number(trappers), [2, 10, 25, 50]);
    applied.push(`StartTrappers = ${c.preproc.trappers}`);
    if (Number(trappers) <= 5) warnings.push('StartTrappers <= 5 can starve Active Agents and Active Proxies.');
  }
  const preprocs = readKey('StartPreprocessors');
  if (preprocs) {
    c.preproc.preprocessors = snapOption(Number(preprocs), [2, 8, 16, 32]);
    applied.push(`StartPreprocessors = ${c.preproc.preprocessors}`);
  }
  const cfgMb = parseSizeMb(readKey('CacheSize'));
  if (cfgMb !== null) {
    c.preproc.configCacheMb = snapOption(cfgMb, [64, 256, 1024, 2048]);
    applied.push(`CacheSize = ${c.preproc.configCacheMb}M`);
    if (cfgMb <= 64) warnings.push('CacheSize <= 64M risks Configuration Cache 100% full under LLD discovery.');
  }
  const cuf = readKey('CacheUpdateFrequency');
  if (cuf) {
    c.preproc.cacheUpdateFreqS = snapOption(Number(cuf), [10, 60, 300]);
    applied.push(`CacheUpdateFrequency = ${c.preproc.cacheUpdateFreqS}s`);
    if (Number(cuf) <= 10) warnings.push('CacheUpdateFrequency=10s causes heavy Configuration Syncer DB reads on large estates.');
  }
  const hcMb = parseSizeMb(readKey('HistoryCacheSize'));
  if (hcMb !== null) {
    c.syncer.historyCacheMb = snapOption(hcMb, [64, 256, 1024, 2048]);
    applied.push(`HistoryCacheSize = ${c.syncer.historyCacheMb}M`);
  }
  const vcMb = parseSizeMb(readKey('ValueCacheSize'));
  if (vcMb !== null) {
    c.syncer.valueCacheMb = snapOption(vcMb, [16, 64, 256, 1024]);
    applied.push(`ValueCacheSize = ${c.syncer.valueCacheMb}M`);
    if (vcMb <= 16) warnings.push('ValueCacheSize <= 16M will trigger Low-Memory Mode under long trigger windows!');
  }
  const syncers = readKey('StartDBSyncers');
  if (syncers) {
    const n = Number(syncers);
    c.syncer.dbSyncers = snapOption(n, [2, 4, 8, 16, 32]);
    applied.push(`StartDBSyncers = ${c.syncer.dbSyncers}`);
    if (n >= 24) warnings.push(`StartDBSyncers=${n} is very high (>16) - risks PostgreSQL/MySQL lock contention! Prefer 4-16.`);
    if (n <= 2) warnings.push('StartDBSyncers <= 2 will bottleneck History Cache at moderate NVPS.');
  }
  const esc = readKey('StartEscalators');
  if (esc) {
    c.syncer.escalators = snapOption(Number(esc), [1, 2, 4, 8]);
    applied.push(`StartEscalators = ${c.syncer.escalators}`);
  }
  const alr = readKey('StartAlerters');
  if (alr) {
    c.syncer.alerters = snapOption(Number(alr), [1, 4, 8, 16]);
    applied.push(`StartAlerters = ${c.syncer.alerters}`);
  }
  if (/^\s*HANodeName\s*=/im.test(txt)) {
    c.preproc.haStandby = true;
    applied.push('HANodeName = ON (Server HA Cluster)');
  }
  const hkDel = readKey('MaxHousekeeperDelete');
  if (hkDel) {
    c.db.housekeeperMaxDel = snapOption(Number(hkDel), [500, 5000, 50000]);
    applied.push(`MaxHousekeeperDelete = ${c.db.housekeeperMaxDel}`);
    if (Number(hkDel) >= 50000) warnings.push('MaxHousekeeperDelete >= 50000 causes heavy table locks on non-partitioned databases.');
  }

  return { ok: true, format, detectedStandard, applied, warnings };
}

export const SAMPLE_IMPORT_CONFIGS = {
  zbx_broken: `# Sample Zabbix 7.0 zabbix_server.conf (with classic tuning footguns!)
DBHost=pg-single.internal
StartTrappers=2
StartPreprocessors=2
CacheSize=64M
HistoryCacheSize=64M
ValueCacheSize=16M
StartDBSyncers=32
StartEscalators=1
StartAlerters=1
HousekeepingFrequency=1
MaxHousekeeperDelete=50000`,
  zbx8_apm: `# Sample Zabbix 8.0 LTS zabbix_proxy.conf (APM OTLP + Hybrid Buffer)
ProxyMode=0
ProxyBufferMode=hybrid
ProxyMemoryBufferSize=1G
StartPollers=20
StartPollersUnreachable=15
StartAgentPollers=8
StartSNMPPollers=8
StartHTTPPollers=6
StartPreprocessors=16
Timeout=3
StartAPMCollector=1
APMListenPort=4317
TelemetryProvider=clickhouse
StartTelemetryQueryPollers=4`,
  zbx8_server_ha: `# Sample Zabbix 8.0 LTS zabbix_server.conf (Multi-Host PG HA + ClickHouse)
HANodeName=zbx-srv-01
DBHost=pg-node1:5432,pg-node2:5432,pg-node3:5432
HistoryStorageURL=https://clickhouse.obs.internal:8443
TelemetryProvider=clickhouse
StartTrappers=25
StartPreprocessors=16
CacheSize=1G
HistoryCacheSize=1G
ValueCacheSize=256M
StartDBSyncers=8
StartEscalators=4
StartAlerters=8`,
};
