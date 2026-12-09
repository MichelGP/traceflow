// Interactive 6-Column OpenTelemetry / Grafana Alloy / Proxy / LGTM+P Topology & Live Sparkline Renderer.
// Renders all 4 OTel signals (Metrics, Logs, Traces, Profiles), Gateway per-pod HTTP/2 skew mini-bars,
// spanmetrics & PII indicators, retry-storm feedback arcs, and 4 Grafana-style live sparklines.

const SIG_COLORS = {
  m: '#f97316', // Metrics (Mimir Orange)
  l: '#34d399', // Logs (Loki Emerald)
  t: '#a78bfa', // Traces (Tempo Violet)
  p: '#ec4899', // Profiles (Pyroscope Pink - 4th OTel Signal)
};

const HEALTH_COLORS = {
  ok:   '#22c55e',
  warn: '#f59e0b',
  crit: '#f43f5e',
};

const LINKS = [
  ['workload', 'collector'],
  ['collector', 'nginx'],
  ['nginx', 'gateway'],
  ['gateway', 'ingester'],
  ['ingester', 'mimir'],
  ['ingester', 'loki'],
  ['ingester', 'tempo'],
  ['ingester', 'pyroscope'],
  ['mimir', 'grafana'],
  ['loki', 'grafana'],
  ['tempo', 'grafana'],
  ['pyroscope', 'grafana'],
];

function fmtRamPair(usedMb, limitMb) {
  const limNum = Math.max(256, Math.round(limitMb || 512));
  const usedNum = Math.max(0, Math.round(usedMb || 0));
  const lim = limNum >= 1024 ? `${(limNum / 1024).toFixed(0)}G` : `${limNum}M`;
  const used = usedNum >= 1024 ? `${(usedNum / 1024).toFixed(1)}G` : `${usedNum}M`;
  return `${used}/${lim}`;
}

export class AlloyOpsRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 1000;
    this.viewH = 640;
    this.layout = {};
  }

  resize() {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: 1000, height: 640 };
    this.viewW = Math.max(640, rect.width);
    this.viewH = Math.max(420, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this._computeLayout();
  }

  _computeLayout() {
    const W = this.viewW;
    const H = this.viewH;
    const topH = Math.floor(H * 0.72);
    const cy = Math.floor(topH * 0.53);

    const nw = Math.max(100, Math.min(138, Math.floor(W * 0.128)));
    const nh = Math.max(132, Math.min(168, Math.floor(topH * 0.42)));
    const lgtmW = Math.max(100, Math.min(132, Math.floor(W * 0.122)));
    const backendCount = 5;
    const lgtmH = Math.max(44, Math.min(58, Math.floor((topH - 72) / backendCount)));
    const lgtmGap = Math.max(6, Math.floor((topH - 54 - lgtmH * backendCount) / (backendCount - 1)));

    const colX = [
      W * 0.085,
      W * 0.245,
      W * 0.405,
      W * 0.565,
      W * 0.725,
      W * 0.905,
    ];

    const stackStartY = Math.floor((topH - (lgtmH * backendCount + lgtmGap * (backendCount - 1))) / 2) + 14;
    const rowY = (idx) => stackStartY + lgtmH * (idx + 0.5) + lgtmGap * idx;

    this.layout = {
      topH,
      nodes: {
        workload:  { x: colX[0], y: cy, w: nw * 0.94, h: nh * 0.96, title: 'WORKLOADS', sub: '4 OTel Signals',    accent: '#38bdf8' },
        collector: { x: colX[1], y: cy, w: nw,        h: nh,        title: 'COLLECTOR', sub: 'otelcol-agent',     accent: '#f97316' },
        nginx:     { x: colX[2], y: cy, w: nw * 0.95, h: nh * 0.96, title: 'PROXY / LB', sub: 'NGINX Edge',       accent: '#22c55e' },
        gateway:   { x: colX[3], y: cy, w: nw * 1.04, h: nh * 1.04, title: 'GATEWAY',   sub: 'otelcol-gateway',   accent: '#a78bfa' },
        ingester:  { x: colX[4], y: cy, w: nw * 1.02, h: nh * 1.02, title: 'INGESTER',  sub: 'Exporter / WAL',    accent: '#38bdf8' },
        mimir:     { x: colX[5], y: rowY(0), w: lgtmW, h: lgtmH, title: 'MIMIR',     sub: 'Metrics',    accent: '#f97316', compact: true },
        loki:      { x: colX[5], y: rowY(1), w: lgtmW, h: lgtmH, title: 'LOKI',      sub: 'Logs',       accent: '#34d399', compact: true },
        tempo:     { x: colX[5], y: rowY(2), w: lgtmW, h: lgtmH, title: 'TEMPO',     sub: 'Traces',     accent: '#a78bfa', compact: true },
        pyroscope: { x: colX[5], y: rowY(3), w: lgtmW, h: lgtmH, title: 'PYROSCOPE', sub: 'Profiles',   accent: '#ec4899', compact: true },
        grafana:   { x: colX[5], y: rowY(4), w: lgtmW, h: lgtmH, title: 'GRAFANA',   sub: 'Dash / SLO', accent: '#facc15', compact: true },
      },
    };
  }

  hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    for (const [id, box] of Object.entries(this.layout.nodes || {})) {
      if (px >= box.x - box.w / 2 - 4 && px <= box.x + box.w / 2 + 4 &&
          py >= box.y - box.h / 2 - 4 && py <= box.y + box.h / 2 + 4) {
        return id;
      }
    }
    return null;
  }

  render(sim, ui = {}) {
    const ctx = this.ctx;
    const W = this.viewW;
    const H = this.viewH;
    const topH = this.layout.topH;
    const boxes = this.layout.nodes;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Dark NOC Canvas + Engineering Grid
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0b0e14');
    bg.addColorStop(1, '#111622');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < W; x += 28) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, topH); }
    for (let y = 0; y < topH; y += 28) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();

    // Tier Column Headers
    const tierTags = [
      { x: boxes.workload.x,  t: '0 · WORKLOADS' },
      { x: boxes.collector.x, t: '1 · EDGE COLLECTOR' },
      { x: boxes.nginx.x,     t: '2 · PROXY / LB' },
      { x: boxes.gateway.x,   t: '3 · GATEWAY POOL' },
      { x: boxes.ingester.x,  t: '4 · EXPORTER / WAL' },
      { x: boxes.mimir.x,     t: '5 · LGTM + PYROSCOPE' },
    ];
    ctx.font = '800 9.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    for (const tg of tierTags) {
      ctx.fillText(tg.t, tg.x, 17);
    }

    // Active Chaos / Incident Event Banner (or Stability Hold Banner)
    if (sim.metrics.activeEventLabel) {
      const pulse = 0.72 + 0.28 * Math.sin(sim.time * 7);
      const txt = `ACTIVE ANOMALY: ${sim.metrics.activeEventLabel}`;
      ctx.font = '800 10.5px ui-monospace, monospace';
      const bw = Math.min(W - 40, ctx.measureText(txt).width + 26);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.18 * pulse})`;
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.78 * pulse})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(W / 2 - bw / 2, 24, bw, 21, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.fillText(txt, W / 2, 38);
    } else if (!sim.scenario?.sandbox && !sim.scenario?.endless && sim.greenHoldSec > 0.2) {
      const pct = Math.min(1, sim.greenHoldSec / Math.max(1, sim.scenario.holdSec));
      const txt = `SLO HEALTHY - HOLDING STABILITY ${(pct * 100).toFixed(0)}% (${sim.greenHoldSec.toFixed(1)}s / ${sim.scenario.holdSec}s)`;
      ctx.font = '800 10.5px ui-monospace, monospace';
      const bw = Math.min(W - 40, ctx.measureText(txt).width + 26);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(W / 2 - bw / 2, 24, bw, 21, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#86efac';
      ctx.fillText(txt, W / 2, 38);
    }

    // Signal Legend
    this._drawLegend(ctx, 14, topH - 10);

    // 2. Dynamic Connection Pipes (follows active non-bypassed topology chain!)
    const activeChain = sim.getActiveChain ? sim.getActiveChain() : ['workload', 'collector', 'nginx', 'gateway', 'ingester'];
    const dynLinks = [];
    for (let i = 0; i < activeChain.length - 1; i++) {
      dynLinks.push([activeChain[i], activeChain[i + 1]]);
    }
    const lastStage = activeChain[activeChain.length - 1];
    for (const bId of ['mimir', 'loki', 'tempo', 'pyroscope']) {
      dynLinks.push([lastStage, bId]);
      dynLinks.push([bId, 'grafana']);
    }

    for (const [aId, bId] of dynLinks) {
      const a = boxes[aId];
      const b = boxes[bId];
      const isQueryLink = bId === 'grafana';
      const ax = isQueryLink ? a.x : a.x + a.w / 2;
      const ay = isQueryLink ? a.y + a.h / 2 : a.y;
      const bx = isQueryLink ? b.x : b.x - b.w / 2;
      const by = isQueryLink ? b.y - b.h / 2 : b.y;

      const nodeB = sim.nodes[bId];
      const nodeA = sim.nodes[aId];
      const isPyroDisabled = (aId === 'pyroscope' || bId === 'pyroscope') && sim.topology.collector && !sim.cfg.collector.profilesEnabled;
      const bad = !isPyroDisabled && (nodeA?.health === 'crit' || nodeB?.health === 'crit');
      const isJump = !isQueryLink && (bx - ax) > (W * 0.14);

      ctx.save();
      ctx.strokeStyle = isPyroDisabled
        ? 'rgba(100, 116, 139, 0.16)'
        : (isQueryLink
          ? 'rgba(250, 204, 21, 0.20)'
          : (bad ? 'rgba(244, 63, 94, 0.36)' : (isJump ? 'rgba(56, 189, 248, 0.42)' : 'rgba(148, 163, 184, 0.22)')));
      ctx.lineWidth = isPyroDisabled ? 1.2 : (isQueryLink ? 1.3 : (isJump ? 2.6 : 3.0));
      if (isQueryLink || isJump || isPyroDisabled) ctx.setLineDash(isQueryLink || isPyroDisabled ? [4, 4] : [7, 4]);
      ctx.beginPath();
      if (isQueryLink) {
        ctx.moveTo(a.x + a.w * 0.36, a.y + a.h * 0.5);
        ctx.lineTo(b.x + b.w * 0.36, b.y - b.h * 0.5);
      } else if (isJump) {
        const mx = (ax + bx) / 2;
        const lift = Math.min(a.y, b.y) - a.h * 0.68;
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(mx, lift, bx, by);
      } else {
        const mx = (ax + bx) / 2;
        ctx.moveTo(ax, ay);
        ctx.bezierCurveTo(mx, ay, mx, by, bx, by);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Retry-Storm Feedback Arcs (LGTM -> Ingester)
    for (const arc of sim.retryArcs) {
      const ing = boxes.ingester;
      const mim = boxes.mimir;
      const alpha = Math.max(0, arc.life / arc.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${alpha * 0.85})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -sim.time * 55;
      ctx.beginPath();
      ctx.moveTo(mim.x - mim.w / 2, mim.y);
      ctx.quadraticCurveTo((ing.x + mim.x) / 2, Math.min(ing.y, mim.y) - 62, ing.x + ing.w * 0.25, ing.y - ing.h / 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Animated 4-Signal Telemetry Packets
    for (const p of sim.packets) {
      const a = boxes[p.from];
      const b = boxes[p.to];
      if (!a || !b) continue;
      let px, py;
      if (p.to === 'grafana') {
        px = a.x + a.w * 0.36;
        py = a.y + a.h * 0.5 + (b.y - b.h * 0.5 - (a.y + a.h * 0.5)) * p.t;
      } else {
        const ax = a.x + a.w / 2;
        const ay = a.y + p.lane;
        const bx = b.x - b.w / 2;
        const by = b.y + p.lane * 0.35;
        const mx = (ax + bx) / 2;
        const u = 1 - p.t;
        if ((bx - ax) > (W * 0.14)) {
          const lift = Math.min(a.y, b.y) - a.h * 0.68 + p.lane * 0.4;
          px = u * u * ax + 2 * u * p.t * mx + p.t * p.t * bx;
          py = u * u * ay + 2 * u * p.t * lift + p.t * p.t * by;
        } else {
          px = u * u * u * ax + 3 * u * u * p.t * mx + 3 * u * p.t * p.t * mx + p.t * p.t * p.t * bx;
          py = u * u * u * ay + 3 * u * u * p.t * ay + 3 * u * p.t * p.t * by + p.t * p.t * p.t * by;
        }
      }
      const col = SIG_COLORS[p.kind] || '#38bdf8';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(px, py, 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 5. Render All 10 Interactive Nodes
    for (const [id, box] of Object.entries(boxes)) {
      const node = sim.nodes[id];
      const selected = ui.selectedNode === id;
      const hovered = ui.hoverNode === id;
      if (box.compact) {
        this._drawCompactNode(ctx, sim, id, box, node, selected, hovered);
      } else {
        this._drawMainNode(ctx, sim, id, box, node, selected, hovered);
      }
    }

    // 6. Drop / OOM Red Burst Sparks
    for (const sp of sim.sparks) {
      const box = boxes[sp.nodeId];
      if (!box) continue;
      const a = Math.max(0, sp.life / sp.maxLife);
      ctx.fillStyle = `rgba(244, 63, 94, ${a})`;
      ctx.beginPath();
      ctx.arc(box.x + sp.ox, box.y + sp.oy, 2.5 * a + 1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Bottom Grafana-Style Live Sparklines
    this._drawSparklinePanelBar(ctx, sim, 0, topH + 4, W, H - topH - 6);

    ctx.restore();
  }

  _drawLegend(ctx, x, y) {
    const items = [
      { col: SIG_COLORS.m, label: 'Metrics' },
      { col: SIG_COLORS.l, label: 'Logs' },
      { col: SIG_COLORS.t, label: 'Traces' },
      { col: SIG_COLORS.p, label: 'Profiles' },
      { col: '#facc15',    label: 'Retries' },
      { col: '#f43f5e',    label: 'Drops / OOM' },
    ];
    ctx.save();
    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    let cx = x;
    for (const it of items) {
      ctx.fillStyle = it.col;
      ctx.beginPath();
      ctx.arc(cx + 4, y - 3, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(it.label, cx + 11, y);
      cx += ctx.measureText(it.label).width + 20;
    }
    ctx.restore();
  }

  _drawMainNode(ctx, sim, id, box, node, selected, hovered) {
    const x = box.x - box.w / 2;
    const y = box.y - box.h / 2;
    const hCol = HEALTH_COLORS[node.health] || '#22c55e';
    const isOom = node.oomTimer > 0;
    const isGrpc = sim.cfg.collector.protocol === 'otlp_grpc';
    const isBypassed = (id in (sim.topology || {})) && !sim.topology[id];

    ctx.save();
    if (isBypassed) {
      ctx.globalAlpha = selected ? 0.65 : 0.30;
    }
    if (!isBypassed && (selected || node.health === 'crit')) {
      ctx.shadowColor = selected ? '#38bdf8' : '#f43f5e';
      ctx.shadowBlur = selected ? 18 : (12 + Math.sin(sim.time * 9) * 6);
    }

    ctx.fillStyle = isOom ? 'rgba(127, 29, 29, 0.85)' : (hovered ? '#182135' : '#131a2a');
    ctx.strokeStyle = selected ? '#38bdf8' : (node.health === 'crit' ? '#f43f5e' : (node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.3)'));
    ctx.lineWidth = selected ? 2.6 : (node.health === 'ok' ? 1.5 : 2.2);
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 11);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Top Accent Strip
    ctx.fillStyle = box.accent;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, box.w - 2, 5, [10, 10, 0, 0]);
    ctx.fill();

    // Header Title + Status Dot
    ctx.fillStyle = hCol;
    ctx.beginPath();
    ctx.arc(x + 13, y + 20, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 22, y + 23);

    ctx.fillStyle = '#64748b';
    ctx.font = '700 8.5px ui-monospace, monospace';
    const dynSub = id === 'nginx'
      ? (sim.cfg.nginx.proxyMode === 'l4_tcp' ? 'L4 TCP Stream' : (isGrpc ? 'L7 HTTP/2 gRPC' : 'L7 OTLP/HTTP'))
      : (id === 'collector' ? (isGrpc ? 'OTLP/gRPC :4317' : 'OTLP/HTTP :4318') : box.sub);
    ctx.fillText(dynSub, x + 10, y + 35);

    // Replica / Worker Pill Top-Right
    let repTxt = '';
    if (id === 'collector') repTxt = `x${sim.cfg.collector.replicas}`;
    else if (id === 'nginx') repTxt = `${sim.cfg.nginx.workers}w`;
    else if (id === 'gateway') repTxt = `x${sim.cfg.gateway.replicas}`;
    else if (id === 'ingester') repTxt = `x${sim.cfg.ingester.replicas}`;
    else if (id === 'workload') repTxt = `${sim.labWorkload.services}s`;
    if (repTxt) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.roundRect(x + box.w - 31, y + 11, 25, 15, 4);
      ctx.fill();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(repTxt, x + box.w - 18.5, y + 22);
    }

    const bx = x + 10;
    const bw = box.w - 20;
    let cy = y + 46;

    if (id === 'workload') {
      const rows = [
        ['MTR', `${(sim.metrics.inMetrics / 1000).toFixed(1)}k/s`, SIG_COLORS.m],
        ['LOG', `${(sim.metrics.inLogs / 1000).toFixed(1)}k/s`, SIG_COLORS.l],
        ['TRC', `${(sim.metrics.inTraces / 1000).toFixed(1)}k/s`, SIG_COLORS.t],
        ['PRF', `${(sim.metrics.inProfiles / 1000).toFixed(1)}k/s`, SIG_COLORS.p],
      ];
      for (const [lbl, val, col] of rows) {
        ctx.fillStyle = col;
        ctx.font = '800 9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(lbl, bx, cy + 8);
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'right';
        ctx.fillText(val, bx + bw, cy + 8);
        cy += 15;
      }
      const wChips = [
        sim.labWorkload.histogramMode === 'explicit_15' ? '15-BKT!' : 'EXP-H',
        `x${sim.labWorkload.cardMult.toFixed(1)}`,
        sim.labWorkload.piiEnabled ? 'PII!' : sim.labWorkload.pattern.slice(0, 4).toUpperCase(),
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, wChips);
    } else if (id === 'nginx') {
      this._drawBar(ctx, bx, cy, bw, 'LOAD', node.load, node.load > 0.9 ? '#f43f5e' : '#22c55e');
      cy += 22;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('RPS', bx, cy + 8);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'right';
      ctx.fillText(`${sim.metrics.nginxRps}/s`, bx + bw, cy + 8);
      cy += 15;
      const maxMb = isGrpc ? sim.cfg.nginx.grpcMaxRecvMb : sim.cfg.nginx.clientMaxBodyMb;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(isGrpc ? 'MSG' : 'BATCH', bx, cy + 8);
      ctx.fillStyle = sim.metrics.batchPayloadMb > maxMb ? '#f43f5e' : '#7dd3fc';
      ctx.textAlign = 'right';
      ctx.fillText(`${sim.metrics.batchPayloadMb.toFixed(1)}/${maxMb}M`, bx + bw, cy + 8);

      const chips = [
        sim.cfg.nginx.proxyMode === 'l4_tcp' ? (isGrpc ? 'L4-PIN!' : 'L4') : 'L7',
        sim.cfg.nginx.keepalive ? 'KA' : 'NO-KA',
        sim.cfg.nginx.tenantHostHeader ? (sim.cfg.nginx.proxyMode === 'l4_tcp' ? 'ORG!' : 'ORG') : (sim.cfg.nginx.lbAlgo === 'consistent_hash' ? 'HASH' : (sim.cfg.nginx.lbAlgo === 'least_conn' ? 'LC' : 'RR')),
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else if (id === 'gateway') {
      // Gateway shows RAM (exact MiB/GiB) + Queue + LIVE Per-Pod Load Distribution Bars
      const gwLim = node.memLimitMb || sim.cfg.gateway.memLimitMb || 1024;
      this._drawBar(ctx, bx, cy, bw, 'RAM', node.mem, node.mem > 0.9 ? '#f43f5e' : (node.mem > 0.72 ? '#f59e0b' : '#38bdf8'), fmtRamPair(node.memMb, gwLim));
      cy += 22;
      this._drawBar(ctx, bx, cy, bw, 'QUE', node.queue / Math.max(1, node.queueCap), (node.queue / Math.max(1, node.queueCap)) > 0.8 ? '#f43f5e' : '#22d3ee');
      cy += 22;

      // Per-Pod Skew Mini-Bars
      const pods = node.podLoads || [];
      if (pods.length > 0) {
        ctx.fillStyle = node.pinned ? '#fda4af' : '#94a3b8';
        ctx.font = '700 8px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(node.pinned ? 'POD SKEW (H2 PIN!)' : 'POD LOAD BALANCE', bx, cy + 7);
        const barTop = cy + 10;
        const barH = 14;
        const gap = 3;
        const pw = Math.max(8, (bw - gap * (pods.length - 1)) / pods.length);
        for (let i = 0; i < pods.length; i++) {
          const px = bx + i * (pw + gap);
          const frac = Math.max(0.06, Math.min(1, pods[i]));
          ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
          ctx.fillRect(px, barTop, pw, barH);
          ctx.fillStyle = pods[i] > 0.9 ? '#f43f5e' : (pods[i] > 0.65 ? '#f59e0b' : '#a78bfa');
          const fh = Math.max(2, barH * frac);
          ctx.fillRect(px, barTop + barH - fh, pw, fh);
        }
      }

      const chips = [
        sim.cfg.gateway.clustering ? 'CLUST' : 'SOLO',
        sim.cfg.gateway.tailSampling ? 'TAIL' : '',
        sim.cfg.gateway.spanMetrics ? (node.spanMetricsBias ? 'BIAS!' : '+RED') : '',
        sim.cfg.gateway.serviceGraph ? '+SG' : '',
        sim.cfg.gateway.redactPii ? 'PII' : '',
      ].filter(Boolean);
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else {
      // Collector / Ingester: RAM (exact MiB/GiB) + WAL/Queue + Detail + Chips
      const defLim = id === 'collector' ? (sim.cfg.collector.memLimitMb || 512) : (sim.cfg.ingester.memLimitMb || 1024);
      const limMb = node.memLimitMb || defLim;
      this._drawBar(ctx, bx, cy, bw, 'RAM', node.mem, node.mem > 0.9 ? '#f43f5e' : (node.mem > 0.72 ? '#f59e0b' : '#38bdf8'), fmtRamPair(node.memMb, limMb));
      cy += 22;
      const qFrac = node.queue / Math.max(1, node.queueCap);
      const qLabel = id === 'ingester' ? 'WAL' : (id === 'collector' && sim.cfg.collector.walEnabled ? 'WAL' : 'QUE');
      this._drawBar(ctx, bx, cy, bw, qLabel, qFrac, qFrac > 0.8 ? '#f43f5e' : (qFrac > 0.45 ? '#facc15' : '#22d3ee'));
      cy += 22;

      if (id === 'ingester' && node.retryAmp > 1.15) {
        ctx.fillStyle = node.retryAmp > 1.7 ? '#fb7185' : '#fde047';
        ctx.font = '800 9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`RETRY x${node.retryAmp.toFixed(1)}`, bx, cy + 8);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 8.5px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          id === 'collector'
            ? `${sim.cfg.collector.compression.toUpperCase()} · MAX ${sim.cfg.collector.batchMaxSize || 'INF'}`
            : `SHARDS: ${sim.cfg.ingester.maxShards} · ${sim.cfg.ingester.temporality.slice(0, 3).toUpperCase()}`,
          bx, cy + 8
        );
      }

      const chips = id === 'collector'
        ? [
            sim.cfg.collector.memoryLimiter ? (sim.cfg.collector.memLimiterFirst ? 'MEM' : '!ORD') : '!MEM',
            !sim.cfg.collector.profilesEnabled ? 'NO-P' : '',
            sim.cfg.collector.headSamplePct < 100 ? `HS${sim.cfg.collector.headSamplePct}!` : '',
            sim.cfg.collector.loadBalanceExporter ? 'LB' : '',
            sim.cfg.collector.dropHighCard ? 'CARD' : '',
            sim.cfg.collector.redactPii ? 'PII' : '',
          ].filter(Boolean)
        : [
            sim.cfg.ingester.retryBackoff === 'exponential' ? 'EXP' : 'AGG!',
            sim.cfg.ingester.lokiWal ? 'LWAL' : '!LWAL',
            sim.cfg.ingester.retryJitter ? 'JIT' : '!JIT',
          ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    }

    if (isBypassed) {
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(box.x - 36, box.y - 10, 72, 20, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '900 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('BYPASSED', box.x, box.y + 3.5);
    }

    // Floating Error / OOM Badge
    if (node.errCode) {
      const badge = isOom ? `OOM (${node.oomTimer.toFixed(1)}s)` : node.errCode;
      ctx.font = '900 9.5px ui-monospace, monospace';
      const tw = ctx.measureText(badge).width + 14;
      ctx.fillStyle = '#9f1239';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(box.x - tw / 2, y - 21, tw, 17, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(badge, box.x, y - 9);
    }

    ctx.restore();
  }

  _drawCompactNode(ctx, sim, id, box, node, selected, hovered) {
    const x = box.x - box.w / 2;
    const y = box.y - box.h / 2;
    const hCol = HEALTH_COLORS[node.health] || '#22c55e';

    ctx.save();
    const isPyroOff = id === 'pyroscope' && sim.topology.collector && !sim.cfg.collector.profilesEnabled;
    if (isPyroOff) ctx.globalAlpha = 0.52;
    if (selected || (!isPyroOff && node.health === 'crit')) {
      ctx.shadowColor = selected ? '#38bdf8' : '#f43f5e';
      ctx.shadowBlur = selected ? 14 : 10;
    }
    ctx.fillStyle = node.brownout ? 'rgba(127, 29, 29, 0.85)' : (hovered ? '#182135' : '#131a2a');
    ctx.strokeStyle = selected ? '#38bdf8' : (node.health === 'crit' ? '#f43f5e' : (node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.32)'));
    ctx.lineWidth = selected ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Left accent bar
    ctx.fillStyle = box.accent;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, 4, box.h - 2, [7, 0, 0, 7]);
    ctx.fill();

    // Title + Dot
    ctx.fillStyle = hCol;
    ctx.beginPath();
    ctx.arc(x + 13, y + 14, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 9.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 21, y + 17);

    ctx.font = '800 8.8px ui-monospace, monospace';
    if (id === 'mimir') {
      const serK = (sim.metrics.activeSeries / 1000).toFixed(0);
      const maxK = (sim.lgtm.mimirMaxSeries / 1000).toFixed(0);
      ctx.fillStyle = sim.metrics.activeSeries > sim.lgtm.mimirMaxSeries ? '#fb7185' : '#fdba74';
      ctx.fillText(`SER ${serK}k/${maxK}k`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.load > 0.92 ? '#f43f5e' : '#f97316');
    } else if (id === 'loki') {
      const strK = (sim.metrics.activeStreams / 1000).toFixed(1);
      ctx.fillStyle = sim.metrics.activeStreams > sim.lgtm.lokiMaxStreams ? '#fb7185' : '#6ee7b7';
      ctx.fillText(`${strK}k str · ${sim.metrics.lokiMbSec.toFixed(1)}M/s`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.load > 0.92 ? '#f43f5e' : '#34d399');
    } else if (id === 'tempo') {
      ctx.fillStyle = node.load > 0.95 ? '#fb7185' : '#c4b5fd';
      ctx.fillText(`${(sim.metrics.outTraces / 1000).toFixed(1)}k/${(sim.lgtm.tempoMaxSpans / 1000).toFixed(0)}k sp/s`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.load > 0.92 ? '#f43f5e' : '#a78bfa');
    } else if (id === 'pyroscope') {
      if (isPyroOff) {
        ctx.fillStyle = '#94a3b8';
        ctx.fillText('OFF (AT COL)', x + 11, y + 31);
        this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, 0, '#64748b');
      } else {
        ctx.fillStyle = node.load > 0.95 ? '#fb7185' : '#f9a8d4';
        ctx.fillText(`${(sim.metrics.outProfiles / 1000).toFixed(1)}k/${(sim.lgtm.pyroscopeMaxSamples / 1000).toFixed(0)}k sm/s`, x + 11, y + 31);
        this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.load > 0.92 ? '#f43f5e' : '#ec4899');
      }
    } else if (id === 'grafana') {
      ctx.fillStyle = sim.metrics.slo >= 95 ? '#4ade80' : (sim.metrics.slo >= 82 ? '#facc15' : '#fb7185');
      ctx.font = '900 10px ui-monospace, monospace';
      ctx.fillText(`SLO ${sim.metrics.slo.toFixed(1)}%`, x + 11, y + 31);
      ctx.fillStyle = sim.metrics.piiLeaked ? '#fb7185' : '#94a3b8';
      ctx.font = '700 8px ui-monospace, monospace';
      ctx.fillText(sim.metrics.piiLeaked ? 'PII LEAK!' : `ERR VIS ${sim.metrics.errVis.toFixed(0)}%`, x + 11, y + box.h - 6);
    }

    if (node.errCode) {
      ctx.font = '900 8.5px ui-monospace, monospace';
      const tw = ctx.measureText(node.errCode).width + 9;
      ctx.fillStyle = '#9f1239';
      ctx.beginPath();
      ctx.roundRect(x + box.w - tw - 4, y + 5, tw, 13, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(node.errCode, x + box.w - tw / 2 - 4, y + 14.5);
    }

    ctx.restore();
  }

  _drawBar(ctx, x, y, w, label, frac, color, valueText = null) {
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 8.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x, y + 7);
    ctx.textAlign = 'right';
    ctx.fillStyle = f > 0.85 ? '#fb7185' : '#cbd5e1';
    ctx.fillText(valueText ?? `${Math.round(frac * 100)}%`, x + w, y + 7);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.beginPath();
    ctx.roundRect(x, y + 10, w, 6, 3);
    ctx.fill();
    if (f > 0.01) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y + 10, Math.max(4, w * f), 6, 3);
      ctx.fill();
    }
  }

  _drawSlimBar(ctx, x, y, w, frac, color) {
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, 4.5, 2.5);
    ctx.fill();
    if (f > 0.01) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(4, w * f), 4.5, 2.5);
      ctx.fill();
    }
  }

  _drawChips(ctx, x, y, w, chips) {
    let cx = x;
    ctx.font = '800 7.8px ui-monospace, monospace';
    for (const ch of chips) {
      const bad = ch.startsWith('!') || ch.startsWith('NO') || ch.endsWith('!');
      const tw = ctx.measureText(ch).width + 7;
      if (cx + tw > x + w + 2) break;
      ctx.fillStyle = bad ? 'rgba(244, 63, 94, 0.22)' : 'rgba(56, 189, 248, 0.14)';
      ctx.beginPath();
      ctx.roundRect(cx, y, tw, 13, 3);
      ctx.fill();
      ctx.fillStyle = bad ? '#fda4af' : '#bae6fd';
      ctx.textAlign = 'center';
      ctx.fillText(ch, cx + tw / 2, y + 9.5);
      cx += tw + 3;
    }
  }

  _drawSparklinePanelBar(ctx, sim, x, y, w, h) {
    const pad = 10;
    const gap = 8;
    const panelW = Math.floor((w - pad * 2 - gap * 3) / 4);
    const panelH = Math.max(76, h - 8);

    const panels = [
      {
        title: 'INGEST vs DROPS',
        val: `${(sim.metrics.usefulOut / 1000).toFixed(1)}k/s`,
        sub: sim.metrics.permDrops > 50 ? `PERM DROP ${(sim.metrics.permDrops / 1000).toFixed(1)}k` : `DROP ${sim.metrics.dropPct.toFixed(1)}%`,
        subCol: sim.metrics.dropPct > 2 || sim.metrics.permDrops > 50 ? '#fb7185' : '#4ade80',
        series: [
          { data: sim.history.ingest, col: '#38bdf8', fill: 'rgba(56, 189, 248, 0.16)' },
          { data: sim.history.drops,  col: '#f43f5e', fill: 'rgba(244, 63, 94, 0.28)' },
        ],
        maxY: Math.max(25000, ...sim.history.ingest, ...sim.history.drops),
      },
      {
        title: 'MIMIR ACTIVE SERIES',
        val: `${(sim.metrics.activeSeries / 1000).toFixed(0)}k`,
        sub: `LIMIT ${(sim.lgtm.mimirMaxSeries / 1000).toFixed(0)}k${sim.labWorkload.histogramMode === 'explicit_15' ? ' · 15-BKT' : ''}`,
        subCol: sim.metrics.activeSeries > sim.lgtm.mimirMaxSeries ? '#fb7185' : '#fdba74',
        series: [
          { data: sim.history.series, col: '#f97316', fill: 'rgba(249, 115, 22, 0.18)' },
        ],
        threshold: sim.lgtm.mimirMaxSeries,
        maxY: Math.max(sim.lgtm.mimirMaxSeries * 1.25, ...sim.history.series),
      },
      {
        title: 'INGESTER WAL & RETRIES',
        val: `${Math.round((sim.nodes.ingester.queue / Math.max(1, sim.nodes.ingester.queueCap)) * 100)}%`,
        sub: `RETRY ${sim.metrics.retryRps}/s`,
        subCol: sim.nodes.ingester.retryAmp > 1.6 ? '#fb7185' : '#facc15',
        series: [
          { data: sim.history.walPct, col: '#22d3ee', fill: 'rgba(34, 211, 238, 0.18)' },
        ],
        threshold: 85,
        maxY: 100,
      },
      {
        title: 'GRAFANA SLO & p99',
        val: `${sim.metrics.slo.toFixed(1)}%`,
        sub: `ERR ${sim.metrics.errVis.toFixed(0)}% · ${sim.metrics.latencyMs}ms`,
        subCol: sim.metrics.errVis < 95 || sim.metrics.latencyMs > 2500 ? '#facc15' : '#a78bfa',
        series: [
          { data: sim.history.slo, col: '#22c55e', fill: 'rgba(34, 197, 94, 0.16)' },
        ],
        threshold: sim.scenario?.targetSlo || 95,
        thresholdCol: 'rgba(34, 197, 94, 0.45)',
        maxY: 100,
      },
    ];

    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      const px = x + pad + i * (panelW + gap);
      const py = y + 2;

      ctx.fillStyle = '#0f1420';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, panelW, panelH, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(p.title, px + 8, py + 14);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 11px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(p.val, px + panelW - 8, py + 15);

      ctx.fillStyle = p.subCol;
      ctx.font = '800 8.5px ui-monospace, monospace';
      ctx.fillText(p.sub, px + panelW - 8, py + 26);

      const gx = px + 6;
      const gy = py + 30;
      const gw = panelW - 12;
      const gh = panelH - 36;

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.beginPath();
      ctx.moveTo(gx, gy + gh * 0.5); ctx.lineTo(gx + gw, gy + gh * 0.5);
      ctx.stroke();

      if (p.threshold != null && p.maxY > 0) {
        const ty = gy + gh - Math.min(1, p.threshold / p.maxY) * gh;
        ctx.save();
        ctx.strokeStyle = p.thresholdCol || 'rgba(244, 63, 94, 0.55)';
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(gx, ty); ctx.lineTo(gx + gw, ty);
        ctx.stroke();
        ctx.restore();
      }

      for (const s of p.series) {
        const arr = s.data;
        if (!arr || arr.length < 2) continue;
        ctx.save();
        ctx.beginPath();
        for (let k = 0; k < arr.length; k++) {
          const sx = gx + (k / (arr.length - 1)) * gw;
          const sy = gy + gh - Math.min(1, Math.max(0, arr[k] / Math.max(1, p.maxY))) * gh;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle = s.col;
        ctx.lineWidth = 1.7;
        ctx.stroke();

        ctx.lineTo(gx + gw, gy + gh);
        ctx.lineTo(gx, gy + gh);
        ctx.closePath();
        ctx.fillStyle = s.fill;
        ctx.fill();
        ctx.restore();
      }
    }
  }
}
