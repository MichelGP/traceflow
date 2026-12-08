// Interactive 5-Tier Grafana Alloy / NGINX / LGTM NOC Topology & Live Sparkline Renderer.

const SIG_COLORS = {
  m: '#f97316', // Metrics (Prometheus / Mimir Orange)
  l: '#34d399', // Logs (Loki Emerald)
  t: '#a78bfa', // Traces (Tempo Violet)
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
  ['mimir', 'grafana'],
  ['loki', 'grafana'],
  ['tempo', 'grafana'],
];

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
    const cy = Math.floor(topH * 0.52);

    const nw = Math.max(96, Math.min(134, Math.floor(W * 0.125)));
    const nh = Math.max(118, Math.min(156, Math.floor(topH * 0.38)));
    const lgtmW = Math.max(96, Math.min(126, Math.floor(W * 0.118)));
    const lgtmH = Math.max(54, Math.min(72, Math.floor((topH - 76) / 4)));
    const lgtmGap = Math.max(8, Math.floor((topH - 52 - lgtmH * 4) / 3));

    const colX = [
      W * 0.085,
      W * 0.245,
      W * 0.405,
      W * 0.565,
      W * 0.725,
      W * 0.905,
    ];

    const stackStartY = Math.floor((topH - (lgtmH * 4 + lgtmGap * 3)) / 2) + 12;

    this.layout = {
      topH,
      nodes: {
        workload:  { x: colX[0], y: cy, w: nw * 0.92, h: nh * 0.92, title: 'WORKLOADS', sub: 'K8s · OTLP · Prom', accent: '#38bdf8' },
        collector: { x: colX[1], y: cy, w: nw,        h: nh,        title: 'COLLECTOR', sub: 'alloy-collector',   accent: '#f97316' },
        nginx:     { x: colX[2], y: cy, w: nw * 0.94, h: nh * 0.96, title: 'NGINX',     sub: 'Edge Ingress',      accent: '#22c55e' },
        gateway:   { x: colX[3], y: cy, w: nw,        h: nh,        title: 'GATEWAY',   sub: 'alloy-gateway',     accent: '#a78bfa' },
        ingester:  { x: colX[4], y: cy, w: nw * 1.02, h: nh * 1.02, title: 'INGESTER',  sub: 'alloy-ingester',    accent: '#38bdf8' },
        mimir:     { x: colX[5], y: stackStartY + lgtmH * 0.5,                       w: lgtmW, h: lgtmH, title: 'MIMIR',   sub: 'Metrics',    accent: '#f97316', compact: true },
        loki:      { x: colX[5], y: stackStartY + lgtmH * 1.5 + lgtmGap,             w: lgtmW, h: lgtmH, title: 'LOKI',    sub: 'Logs',       accent: '#34d399', compact: true },
        tempo:     { x: colX[5], y: stackStartY + lgtmH * 2.5 + lgtmGap * 2,         w: lgtmW, h: lgtmH, title: 'TEMPO',   sub: 'Traces',     accent: '#a78bfa', compact: true },
        grafana:   { x: colX[5], y: stackStartY + lgtmH * 3.5 + lgtmGap * 3,         w: lgtmW, h: lgtmH, title: 'GRAFANA', sub: 'Dash / SLO', accent: '#facc15', compact: true },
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

    // 1. Grafana Dark NOC Canvas Background + Subtle Engineering Grid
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

    // Tier Column Labels along top
    const tierTags = [
      { x: boxes.workload.x,  t: '1 · WORKLOADS' },
      { x: boxes.collector.x, t: '2 · COLLECTOR ALLOY' },
      { x: boxes.nginx.x,     t: '3 · NGINX PROXY' },
      { x: boxes.gateway.x,   t: '4 · GATEWAY ALLOY' },
      { x: boxes.ingester.x,  t: '5 · INGESTING ALLOY' },
      { x: boxes.mimir.x,     t: '6 · LGTM STACK' },
    ];
    ctx.font = '800 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    for (const tg of tierTags) {
      ctx.fillText(tg.t, tg.x, 18);
    }

    // Active Chaos / Incident Event Banner in top-center
    if (sim.metrics.activeEventLabel) {
      const pulse = 0.72 + 0.28 * Math.sin(sim.time * 7);
      const txt = `⚠ ACTIVE ANOMALY: ${sim.metrics.activeEventLabel}`;
      ctx.font = '800 11px ui-monospace, monospace';
      const bw = Math.min(W - 40, ctx.measureText(txt).width + 26);
      ctx.fillStyle = `rgba(244, 63, 94, ${0.18 * pulse})`;
      ctx.strokeStyle = `rgba(244, 63, 94, ${0.78 * pulse})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(W / 2 - bw / 2, 26, bw, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.fillText(txt, W / 2, 41);
    } else if (!sim.scenario?.sandbox && !sim.scenario?.endless && sim.greenHoldSec > 0.2) {
      const pct = Math.min(1, sim.greenHoldSec / Math.max(1, sim.scenario.holdSec));
      const txt = `✓ SLO HEALTHY — HOLDING STABILITY ${(pct * 100).toFixed(0)}% (${sim.greenHoldSec.toFixed(1)}s / ${sim.scenario.holdSec}s)`;
      ctx.font = '800 11px ui-monospace, monospace';
      const bw = Math.min(W - 40, ctx.measureText(txt).width + 26);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(W / 2 - bw / 2, 26, bw, 22, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#86efac';
      ctx.fillText(txt, W / 2, 41);
    }

    // Signal Legend (bottom-left of topology area)
    this._drawLegend(ctx, 14, topH - 12);

    // 2. Pipeline Connection Pipes (Bezier curves)
    for (const [aId, bId] of LINKS) {
      const a = boxes[aId];
      const b = boxes[bId];
      const isQueryLink = bId === 'grafana';
      const ax = isQueryLink ? a.x : a.x + a.w / 2;
      const ay = isQueryLink ? a.y + a.h / 2 : a.y;
      const bx = isQueryLink ? b.x : b.x - b.w / 2;
      const by = isQueryLink ? b.y - b.h / 2 : b.y;

      const nodeB = sim.nodes[bId];
      const nodeA = sim.nodes[aId];
      const bad = nodeA?.health === 'crit' || nodeB?.health === 'crit';

      ctx.save();
      ctx.strokeStyle = isQueryLink
        ? 'rgba(250, 204, 21, 0.24)'
        : (bad ? 'rgba(244, 63, 94, 0.36)' : 'rgba(148, 163, 184, 0.22)');
      ctx.lineWidth = isQueryLink ? 1.5 : 3.2;
      if (isQueryLink) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      if (isQueryLink) {
        ctx.moveTo(a.x + a.w * 0.36, a.y + a.h * 0.5);
        ctx.lineTo(b.x + b.w * 0.36, b.y - b.h * 0.5);
      } else {
        const mx = (ax + bx) / 2;
        ctx.moveTo(ax, ay);
        ctx.bezierCurveTo(mx, ay, mx, by, bx, by);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Retry-Storm Feedback Loop Arcs (LGTM -> Ingester)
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
      ctx.quadraticCurveTo((ing.x + mim.x) / 2, Math.min(ing.y, mim.y) - 68, ing.x + ing.w * 0.25, ing.y - ing.h / 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Animated Color-Coded Telemetry Packets (Metrics / Logs / Traces)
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
        px = u * u * u * ax + 3 * u * u * p.t * mx + 3 * u * p.t * p.t * mx + p.t * p.t * p.t * bx;
        py = u * u * u * ay + 3 * u * u * p.t * ay + 3 * u * p.t * p.t * by + p.t * p.t * p.t * by;
      }
      const col = SIG_COLORS[p.kind] || '#38bdf8';
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(px, py, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 5. Render All 9 Interactive Nodes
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

    // 7. Bottom Grafana-Style Live Sparklines Bar
    this._drawSparklinePanelBar(ctx, sim, 0, topH + 4, W, H - topH - 6);

    ctx.restore();
  }

  _drawLegend(ctx, x, y) {
    const items = [
      { col: SIG_COLORS.m, label: 'Metrics (Prom/Mimir)' },
      { col: SIG_COLORS.l, label: 'Logs (Loki)' },
      { col: SIG_COLORS.t, label: 'Traces (Tempo)' },
      { col: '#facc15',    label: 'Retries' },
      { col: '#f43f5e',    label: 'Drops / OOM' },
    ];
    ctx.save();
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    let cx = x;
    for (const it of items) {
      ctx.fillStyle = it.col;
      ctx.beginPath();
      ctx.arc(cx + 4, y - 3, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(it.label, cx + 12, y);
      cx += ctx.measureText(it.label).width + 24;
    }
    ctx.restore();
  }

  _drawMainNode(ctx, sim, id, box, node, selected, hovered) {
    const x = box.x - box.w / 2;
    const y = box.y - box.h / 2;
    const hCol = HEALTH_COLORS[node.health] || '#22c55e';
    const isOom = node.oomTimer > 0;

    ctx.save();

    // Selection / Critical Pulse Glow
    if (selected || node.health === 'crit') {
      ctx.shadowColor = selected ? '#38bdf8' : '#f43f5e';
      ctx.shadowBlur = selected ? 18 : (12 + Math.sin(sim.time * 9) * 6);
    }

    // Card Shell
    ctx.fillStyle = isOom ? 'rgba(127, 29, 29, 0.85)' : (hovered ? '#182135' : '#131a2a');
    ctx.strokeStyle = selected ? '#38bdf8' : (node.health === 'crit' ? '#f43f5e' : (node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.3)'));
    ctx.lineWidth = selected ? 2.6 : (node.health === 'ok' ? 1.5 : 2.2);
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 11);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Top Colored Accent Strip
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
    ctx.font = '900 11px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 22, y + 23);

    ctx.fillStyle = '#64748b';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.fillText(box.sub, x + 10, y + 35);

    // Replica / Worker pill top-right
    let repTxt = '';
    if (id === 'collector') repTxt = `×${sim.cfg.collector.replicas}`;
    else if (id === 'nginx') repTxt = `${sim.cfg.nginx.workers}w`;
    else if (id === 'gateway') repTxt = `×${sim.cfg.gateway.replicas}`;
    else if (id === 'ingester') repTxt = `×${sim.cfg.ingester.replicas}`;
    if (repTxt) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.roundRect(x + box.w - 30, y + 11, 24, 15, 4);
      ctx.fill();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(repTxt, x + box.w - 18, y + 22);
    }

    // Node-Specific Live Bars & Metrics
    const bx = x + 10;
    const bw = box.w - 20;
    let cy = y + 48;

    if (id === 'workload') {
      const rows = [
        ['MTR', `${(sim.metrics.inMetrics / 1000).toFixed(1)}k/s`, SIG_COLORS.m],
        ['LOG', `${(sim.metrics.inLogs / 1000).toFixed(1)}k/s`, SIG_COLORS.l],
        ['TRC', `${(sim.metrics.inTraces / 1000).toFixed(1)}k/s`, SIG_COLORS.t],
      ];
      for (const [lbl, val, col] of rows) {
        ctx.fillStyle = col;
        ctx.font = '800 9.5px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(lbl, bx, cy + 8);
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'right';
        ctx.fillText(val, bx + bw, cy + 8);
        cy += 17;
      }
      ctx.fillStyle = '#64748b';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`Scrape: ${sim.cfg.collector.scrapeInterval}s`, bx, y + box.h - 10);
    } else if (id === 'nginx') {
      this._drawBar(ctx, bx, cy, bw, 'LOAD', node.load, node.load > 0.9 ? '#f43f5e' : '#22c55e');
      cy += 22;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 9.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`RPS`, bx, cy + 8);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'right';
      ctx.fillText(`${sim.metrics.nginxRps}/s`, bx + bw, cy + 8);
      cy += 15;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(`BATCH`, bx, cy + 8);
      ctx.fillStyle = sim.metrics.batchPayloadMb > sim.cfg.nginx.clientMaxBodyMb ? '#f43f5e' : '#7dd3fc';
      ctx.textAlign = 'right';
      ctx.fillText(`${sim.metrics.batchPayloadMb.toFixed(1)}/${sim.cfg.nginx.clientMaxBodyMb}M`, bx + bw, cy + 8);

      const chips = [
        sim.cfg.nginx.keepalive ? 'KA' : 'NO-KA',
        sim.cfg.nginx.lbAlgo === 'consistent_hash' ? 'HASH' : (sim.cfg.nginx.lbAlgo === 'least_conn' ? 'LC' : 'RR'),
        `${sim.cfg.nginx.proxyReadTimeoutS}s`,
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else {
      // Alloy Tiers (Collector / Gateway / Ingester): RAM + WAL/Queue Bars + Config Chips!
      this._drawBar(ctx, bx, cy, bw, 'RAM', node.mem, node.mem > 0.9 ? '#f43f5e' : (node.mem > 0.72 ? '#f59e0b' : '#38bdf8'));
      cy += 22;
      const qFrac = node.queue / Math.max(1, node.queueCap);
      const qLabel = id === 'ingester' ? 'WAL' : (id === 'collector' && sim.cfg.collector.walEnabled ? 'WAL' : 'QUE');
      this._drawBar(ctx, bx, cy, bw, qLabel, qFrac, qFrac > 0.8 ? '#f43f5e' : (qFrac > 0.45 ? '#facc15' : '#22d3ee'));
      cy += 22;

      if (id === 'ingester' && node.retryAmp > 1.15) {
        ctx.fillStyle = node.retryAmp > 1.7 ? '#fb7185' : '#fde047';
        ctx.font = '800 9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`RETRY ×${node.retryAmp.toFixed(1)}`, bx, cy + 7);
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(id === 'collector' ? `COMP: ${sim.cfg.collector.compression.toUpperCase()}` : (id === 'gateway' ? (sim.cfg.gateway.tailSampling ? `TAIL ${sim.cfg.gateway.samplePct}%` : 'ALL SPANS') : `SHARDS: ${sim.cfg.ingester.maxShards}`), bx, cy + 7);
      }

      const chips = id === 'collector'
        ? [sim.cfg.collector.memoryLimiter ? 'MEM' : '!MEM', sim.cfg.collector.dropHighCard ? 'CARD' : '', sim.cfg.collector.dropDebugLogs ? '-DBG' : ''].filter(Boolean)
        : id === 'gateway'
          ? [sim.cfg.gateway.clustering ? 'CLUST' : 'SOLO', sim.cfg.gateway.dropHighCard ? 'CARD' : '', sim.cfg.gateway.tailSampling ? 'TAIL' : ''].filter(Boolean)
          : [sim.cfg.ingester.retryBackoff === 'exponential' ? 'EXP' : 'AGG!', sim.cfg.ingester.retryJitter ? 'JIT' : '!JIT', sim.cfg.ingester.memoryLimiter ? 'MEM' : '!MEM'];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    }

    // Floating Error / OOM Badge above Node
    if (node.errCode) {
      const badge = isOom ? `💀 OOM (${node.oomTimer.toFixed(1)}s)` : `⚠ ${node.errCode}`;
      ctx.font = '900 10px ui-monospace, monospace';
      const tw = ctx.measureText(badge).width + 14;
      ctx.fillStyle = '#9f1239';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(box.x - tw / 2, y - 22, tw, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(badge, box.x, y - 9.5);
    }

    ctx.restore();
  }

  _drawCompactNode(ctx, sim, id, box, node, selected, hovered) {
    const x = box.x - box.w / 2;
    const y = box.y - box.h / 2;
    const hCol = HEALTH_COLORS[node.health] || '#22c55e';

    ctx.save();
    if (selected || node.health === 'crit') {
      ctx.shadowColor = selected ? '#38bdf8' : '#f43f5e';
      ctx.shadowBlur = selected ? 14 : 10;
    }
    ctx.fillStyle = node.brownout ? 'rgba(127, 29, 29, 0.85)' : (hovered ? '#182135' : '#131a2a');
    ctx.strokeStyle = selected ? '#38bdf8' : (node.health === 'crit' ? '#f43f5e' : (node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.32)'));
    ctx.lineWidth = selected ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 9);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Left accent bar
    ctx.fillStyle = box.accent;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, 4.5, box.h - 2, [8, 0, 0, 8]);
    ctx.fill();

    // Title + Dot
    ctx.fillStyle = hCol;
    ctx.beginPath();
    ctx.arc(x + 15, y + 16, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 23, y + 19);

    // Key live telemetry value inside compact card
    ctx.font = '800 9.5px ui-monospace, monospace';
    if (id === 'mimir') {
      const serK = (sim.metrics.activeSeries / 1000).toFixed(0);
      const maxK = (sim.lgtm.mimirMaxSeries / 1000).toFixed(0);
      ctx.fillStyle = sim.metrics.activeSeries > sim.lgtm.mimirMaxSeries ? '#fb7185' : '#fdba74';
      ctx.fillText(`SER ${serK}k/${maxK}k`, x + 12, y + 35);
      this._drawSlimBar(ctx, x + 12, y + box.h - 11, box.w - 20, node.load, node.load > 0.92 ? '#f43f5e' : '#f97316');
    } else if (id === 'loki') {
      const strK = (sim.metrics.activeStreams / 1000).toFixed(1);
      ctx.fillStyle = sim.metrics.activeStreams > sim.lgtm.lokiMaxStreams ? '#fb7185' : '#6ee7b7';
      ctx.fillText(`STR ${strK}k · ${(sim.metrics.outLogs / 1000).toFixed(1)}k/s`, x + 12, y + 35);
      this._drawSlimBar(ctx, x + 12, y + box.h - 11, box.w - 20, node.load, node.load > 0.92 ? '#f43f5e' : '#34d399');
    } else if (id === 'tempo') {
      ctx.fillStyle = node.load > 0.95 ? '#fb7185' : '#c4b5fd';
      ctx.fillText(`${(sim.metrics.outTraces / 1000).toFixed(1)}k / ${(sim.lgtm.tempoMaxSpans / 1000).toFixed(0)}k sp/s`, x + 12, y + 35);
      this._drawSlimBar(ctx, x + 12, y + box.h - 11, box.w - 20, node.load, node.load > 0.92 ? '#f43f5e' : '#a78bfa');
    } else if (id === 'grafana') {
      ctx.fillStyle = sim.metrics.slo >= 95 ? '#4ade80' : (sim.metrics.slo >= 82 ? '#facc15' : '#fb7185');
      ctx.font = '900 11px ui-monospace, monospace';
      ctx.fillText(`SLO ${sim.metrics.slo.toFixed(1)}%`, x + 12, y + 36);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillText(`ERR VIS ${sim.metrics.errVis.toFixed(0)}%`, x + 12, y + box.h - 8);
    }

    if (node.errCode) {
      ctx.font = '900 9px ui-monospace, monospace';
      const tw = ctx.measureText(node.errCode).width + 10;
      ctx.fillStyle = '#9f1239';
      ctx.beginPath();
      ctx.roundRect(x + box.w - tw - 4, y + 6, tw, 14, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(node.errCode, x + box.w - tw / 2 - 4, y + 16);
    }

    ctx.restore();
  }

  _drawBar(ctx, x, y, w, label, frac, color) {
    const f = Math.max(0, Math.min(1, frac));
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 8.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x, y + 7);
    ctx.textAlign = 'right';
    ctx.fillStyle = f > 0.85 ? '#fb7185' : '#cbd5e1';
    ctx.fillText(`${Math.round(frac * 100)}%`, x + w, y + 7);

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
    ctx.roundRect(x, y, w, 5, 2.5);
    ctx.fill();
    if (f > 0.01) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(4, w * f), 5, 2.5);
      ctx.fill();
    }
  }

  _drawChips(ctx, x, y, w, chips) {
    let cx = x;
    ctx.font = '800 8px ui-monospace, monospace';
    for (const ch of chips) {
      const bad = ch.startsWith('!') || ch.startsWith('NO') || ch.endsWith('!');
      const tw = ctx.measureText(ch).width + 8;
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
        sub: `DROP ${sim.metrics.dropPct.toFixed(1)}%`,
        subCol: sim.metrics.dropPct > 2 ? '#fb7185' : '#4ade80',
        series: [
          { data: sim.history.ingest, col: '#38bdf8', fill: 'rgba(56, 189, 248, 0.16)' },
          { data: sim.history.drops,  col: '#f43f5e', fill: 'rgba(244, 63, 94, 0.28)' },
        ],
        maxY: Math.max(25000, ...sim.history.ingest, ...sim.history.drops),
      },
      {
        title: 'MIMIR ACTIVE SERIES',
        val: `${(sim.metrics.activeSeries / 1000).toFixed(0)}k`,
        sub: `LIMIT ${(sim.lgtm.mimirMaxSeries / 1000).toFixed(0)}k`,
        subCol: sim.metrics.activeSeries > sim.lgtm.mimirMaxSeries ? '#fb7185' : '#fdba74',
        series: [
          { data: sim.history.series, col: '#f97316', fill: 'rgba(249, 115, 22, 0.18)' },
        ],
        threshold: sim.lgtm.mimirMaxSeries,
        maxY: Math.max(sim.lgtm.mimirMaxSeries * 1.25, ...sim.history.series),
      },
      {
        title: 'INGESTER WAL BUFFER',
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
        sub: `${sim.metrics.latencyMs} ms`,
        subCol: sim.metrics.latencyMs > 2500 ? '#facc15' : '#a78bfa',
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

      // Header
      ctx.fillStyle = '#94a3b8';
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(p.title, px + 8, py + 14);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 11px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(p.val, px + panelW - 8, py + 15);

      ctx.fillStyle = p.subCol;
      ctx.font = '800 9px ui-monospace, monospace';
      ctx.fillText(p.sub, px + panelW - 8, py + 26);

      // Plot area
      const gx = px + 6;
      const gy = py + 30;
      const gw = panelW - 12;
      const gh = panelH - 36;

      // Subtle horizontal grid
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
