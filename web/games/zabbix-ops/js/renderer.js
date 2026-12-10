// Interactive 6-Column Zabbix 7.0 LTS / 8.0 LTS Architecture Canvas Renderer & Self-Monitoring Sparklines.
// Displays 10 clickable nodes, real MiB/GiB cache bars, per-syncer load bars, lock-contention arcs,
// WAN-drop cut markers, bypassed Proxy curve, and 4 Zabbix self-monitoring sparklines.

const SIG_COLORS = {
  a: '#38bdf8', // Agent checks (cyan)
  s: '#f97316', // SNMP checks (orange)
  d: '#a78bfa', // Dependent JSON / HTTP / LLD (purple)
  o: '#ec4899', // Zabbix 8.0 APM OTLP (pink)
  e: '#facc15', // Events / CEP Alerts (gold)
};

const HEALTH_COLORS = {
  ok: '#22c55e',
  warn: '#f59e0b',
  crit: '#f43f5e',
};

function fmtMbPair(usedMb, limitMb) {
  const limNum = Math.max(16, Math.round(limitMb || 256));
  const usedNum = Math.max(0, Math.round(usedMb || 0));
  const lim = limNum >= 1024 ? `${(limNum / 1024).toFixed(0)}G` : `${limNum}M`;
  const used = usedNum >= 1024 ? `${(usedNum / 1024).toFixed(1)}G` : `${usedNum}M`;
  return `${used}/${lim}`;
}

export class ZabbixOpsRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 1100;
    this.height = 700;
    this.dpr = 1;
    this.boxes = {};
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.width = Math.max(560, Math.floor(rect.width));
    this.height = Math.max(400, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this._computeLayout();
  }

  _computeLayout() {
    const W = this.width;
    const H = this.height;
    const topH = Math.floor(H * 0.72);
    const cy = Math.floor(topH * 0.54);
    const mainW = Math.max(106, Math.min(144, Math.floor(W * 0.14)));
    const mainH = Math.max(154, Math.min(182, Math.floor(topH * 0.45)));
    const outW = Math.max(114, Math.min(146, Math.floor(W * 0.145)));
    const outH = Math.max(42, Math.min(54, Math.floor((topH - 70) / 5.4)));
    const outGap = 6;
    const totalOutH = outH * 5 + outGap * 4;
    const outTopY = Math.max(48, Math.floor((topH - totalOutH) * 0.54));

    this.topH = topH;
    this.boxes = {
      workload:  { x: W * 0.088, y: cy, w: mainW, h: mainH, title: '0 · ESTATE',    sub: 'Hosts · NVPS · OTLP', accent: '#38bdf8' },
      proxy:     { x: W * 0.258, y: cy, w: mainW, h: mainH, title: '1 · PROXY',     sub: '7.0 Hybrid · 8.0 APM', accent: '#f97316' },
      preproc:   { x: W * 0.428, y: cy, w: mainW, h: mainH, title: '2 · PREPROC',   sub: 'Trappers · ConfigCache', accent: '#a78bfa' },
      syncer:    { x: W * 0.598, y: cy, w: mainW, h: mainH, title: '3 · SYNCERS',   sub: 'HistCache · VC · CEP', accent: '#ef4444' },
      db:        { x: W * 0.768, y: cy, w: mainW, h: mainH, title: '4 · DATABASE',  sub: 'PG · TSDB · CH 8.0', accent: '#22c55e' },
      historydb: { x: W * 0.918, y: outTopY + outH * 0.5,                       w: outW, h: outH, title: 'HISTORY / CH', sub: 'NVPS', accent: '#38bdf8', compact: true },
      valcache:  { x: W * 0.918, y: outTopY + (outH + outGap) * 1 + outH * 0.5, w: outW, h: outH, title: 'VALUE CACHE',  sub: 'Hits', accent: '#f97316', compact: true },
      queue:     { x: W * 0.918, y: outTopY + (outH + outGap) * 2 + outH * 0.5, w: outW, h: outH, title: 'ZBX QUEUE',    sub: '>10s', accent: '#a78bfa', compact: true },
      alerts:    { x: W * 0.918, y: outTopY + (outH + outGap) * 3 + outH * 0.5, w: outW, h: outH, title: 'ALERTS / CEP', sub: 'Esc',  accent: '#ec4899', compact: true },
      webui:     { x: W * 0.918, y: outTopY + (outH + outGap) * 4 + outH * 0.5, w: outW, h: outH, title: 'ZABBIX UI',    sub: 'SLO',  accent: '#facc15', compact: true },
    };
  }

  hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    for (const [id, b] of Object.entries(this.boxes)) {
      if (mx >= b.x - b.w / 2 && mx <= b.x + b.w / 2 && my >= b.y - b.h / 2 && my <= b.y + b.h / 2) {
        return id;
      }
    }
    return null;
  }

  render(sim, ui) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const topH = this.topH;
    const boxes = this.boxes;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. NOC Grid Background
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.05)';
    ctx.lineWidth = 1;
    const gridStep = 28;
    ctx.beginPath();
    for (let x = 0; x < W; x += gridStep) { ctx.moveTo(x, 0); ctx.lineTo(x, topH); }
    for (let y = 0; y < topH; y += gridStep) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();

    // Top Column Labels
    ctx.font = '800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.fillText('ESTATE', boxes.workload.x, 16);
    ctx.fillText('PROXY GROUP', boxes.proxy.x, 16);
    ctx.fillText('SERVER INGRESS', boxes.preproc.x, 16);
    ctx.fillText('CACHES / SYNCERS', boxes.syncer.x, 16);
    ctx.fillText('DATABASE', boxes.db.x, 16);
    ctx.fillText('SELF-MONITORING', boxes.historydb.x, 16);

    // Active Chaos / Stability Banner
    if (sim.metrics.activeEventLabel) {
      const txt = `ACTIVE EVENT: ${sim.metrics.activeEventLabel}`;
      ctx.font = '800 10.5px ui-monospace, monospace';
      const bw = Math.min(W - 40, ctx.measureText(txt).width + 26);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(W / 2 - bw / 2, 24, bw, 21, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.fillText(txt, W / 2, 38);
    } else if (!sim.scenario?.sandbox && !sim.scenario?.endless && sim.greenHoldSec > 0.2) {
      const pct = Math.min(1, sim.greenHoldSec / Math.max(1, sim.scenario.holdSec));
      const txt = `ZABBIX SLO HEALTHY - HOLDING ${(pct * 100).toFixed(0)}% (${sim.greenHoldSec.toFixed(1)}s / ${sim.scenario.holdSec}s)`;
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

    this._drawLegend(ctx, 14, topH - 10);

    // 2. Dynamic Pipes
    const activeChain = sim.getActiveChain();
    const dynLinks = [];
    for (let i = 0; i < activeChain.length - 1; i++) {
      dynLinks.push([activeChain[i], activeChain[i + 1]]);
    }
    const lastStage = activeChain[activeChain.length - 1];
    for (const oId of ['historydb', 'valcache', 'queue', 'alerts']) {
      dynLinks.push([lastStage, oId]);
      dynLinks.push([oId, 'webui']);
    }

    const wanDown = sim.metrics.activeEventLabel.includes('WAN') || sim.limits.wanDrop || sim.manualChaos.wanDrop > 0;
    for (const [aId, bId] of dynLinks) {
      const a = boxes[aId];
      const b = boxes[bId];
      const isQueryLink = bId === 'webui';
      const ax = isQueryLink ? a.x : a.x + a.w / 2;
      const ay = isQueryLink ? a.y + a.h / 2 : a.y;
      const bx = isQueryLink ? b.x : b.x - b.w / 2;
      const by = isQueryLink ? b.y - b.h / 2 : b.y;
      const isWanCut = aId === 'proxy' && bId === 'preproc' && wanDown;
      const bad = isWanCut || sim.nodes[aId]?.health === 'crit' || sim.nodes[bId]?.health === 'crit';
      const isJump = !isQueryLink && (bx - ax) > (W * 0.14);

      ctx.save();
      ctx.strokeStyle = isWanCut
        ? 'rgba(244, 63, 94, 0.85)'
        : (isQueryLink
          ? 'rgba(250, 204, 21, 0.20)'
          : (bad ? 'rgba(244, 63, 94, 0.36)' : (isJump ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 163, 184, 0.24)')));
      ctx.lineWidth = isQueryLink ? 1.3 : (isJump ? 2.6 : 3.0);
      if (isQueryLink || isJump || isWanCut) ctx.setLineDash(isWanCut ? [5, 5] : (isQueryLink ? [4, 4] : [7, 4]));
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

      if (isWanCut) {
        ctx.setLineDash([]);
        ctx.fillStyle = '#9f1239';
        ctx.fillRect((ax + bx) / 2 - 26, (ay + by) / 2 - 9, 52, 16);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 8.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('WAN CUT', (ax + bx) / 2, (ay + by) / 2 + 2);
      }
      ctx.restore();
    }

    // 3. DB Lock / Housekeeper Feedback Arcs (DB -> Syncers)
    for (const arc of sim.lockArcs) {
      const sy = boxes.syncer;
      const db = boxes.db;
      const alpha = Math.max(0, arc.life / arc.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${alpha * 0.85})`;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -sim.time * 55;
      ctx.beginPath();
      ctx.moveTo(db.x - db.w / 2, db.y);
      ctx.quadraticCurveTo((sy.x + db.x) / 2, Math.min(sy.y, db.y) - 62, sy.x + sy.w * 0.25, sy.y - sy.h / 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Animated Telemetry Packets
    for (const p of sim.packets) {
      const a = boxes[p.from];
      const b = boxes[p.to];
      if (!a || !b) continue;
      let px, py;
      if (p.to === 'webui') {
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
      ctx.fillStyle = SIG_COLORS[p.kind] || '#38bdf8';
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

    // 5. Render All 10 Nodes
    for (const [id, box] of Object.entries(boxes)) {
      const node = sim.nodes[id];
      const selected = ui.selectedNode === id;
      const hovered = ui.hoverNode === id;
      if (box.compact) this._drawCompactNode(ctx, sim, id, box, node, selected, hovered);
      else this._drawMainNode(ctx, sim, id, box, node, selected, hovered);
    }

    // 6. Drop Sparks
    for (const sp of sim.sparks) {
      const box = boxes[sp.nodeId];
      if (!box) continue;
      const a = Math.max(0, sp.life / sp.maxLife);
      ctx.fillStyle = `rgba(244, 63, 94, ${a})`;
      ctx.beginPath();
      ctx.arc(box.x + sp.ox, box.y + sp.oy, 2.5 * a + 1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Bottom 4 Self-Monitoring Sparklines
    this._drawSparklinePanelBar(ctx, sim, 0, topH + 4, W, H - topH - 6);
    ctx.restore();
  }

  _drawLegend(ctx, x, y) {
    const items = [
      { col: SIG_COLORS.a, label: 'Agent' },
      { col: SIG_COLORS.s, label: 'SNMP' },
      { col: SIG_COLORS.d, label: 'HTTP/JSON/LLD' },
      { col: SIG_COLORS.o, label: '8.0 OTLP APM' },
      { col: SIG_COLORS.e, label: 'Alerts/Locks' },
      { col: '#f43f5e',    label: 'Drops/Full' },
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
      cx += ctx.measureText(it.label).width + 18;
    }
    ctx.restore();
  }

  _drawMainNode(ctx, sim, id, box, node, selected, hovered) {
    const x = box.x - box.w / 2;
    const y = box.y - box.h / 2;
    const isBypassed = (id in sim.topology) && !sim.topology[id];
    const hCol = isBypassed ? '#475569' : (HEALTH_COLORS[node.health] || '#22c55e');

    ctx.save();
    if (isBypassed) ctx.globalAlpha = 0.44;
    if (selected || (!isBypassed && node.health === 'crit')) {
      ctx.shadowColor = selected ? '#38bdf8' : '#f43f5e';
      ctx.shadowBlur = selected ? 18 : 14;
    }
    ctx.fillStyle = hovered ? '#192338' : '#131a2a';
    ctx.strokeStyle = selected ? '#38bdf8' : (!isBypassed && node.health === 'crit' ? '#f43f5e' : (!isBypassed && node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.30)'));
    ctx.lineWidth = selected ? 2.6 : 1.5;
    if (isBypassed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 11);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    ctx.fillStyle = box.accent;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, box.w - 2, 5, [10, 10, 0, 0]);
    ctx.fill();

    ctx.fillStyle = hCol;
    ctx.beginPath();
    ctx.arc(x + 13, y + 19, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 22, y + 22);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 8.5px ui-monospace, monospace';
    let sub = box.sub;
    if (id === 'proxy') sub = `${sim.cfg.proxy.replicas}x ${sim.cfg.proxy.mode.toUpperCase()} · ${sim.cfg.proxy.bufferMode.toUpperCase()}`;
    else if (id === 'preproc') sub = `T:${sim.cfg.preproc.trappers} · P:${sim.cfg.preproc.preprocessors}`;
    else if (id === 'syncer') sub = `${sim.cfg.syncer.dbSyncers} Sync · ${sim.cfg.syncer.cepEnabled ? '8.0 CEP' : 'NO-CEP'}`;
    else if (id === 'db') sub = sim.cfg.db.engine === 'clickhouse' ? 'PG + ClickHouse 8.0' : (sim.cfg.db.engine === 'timescaledb' ? 'PG + TimescaleDB' : 'PG (No TSDB)');
    ctx.fillText(sub, x + 10, y + 36);

    const bx = x + 10;
    const bw = box.w - 20;
    let cy = y + 48;

    if (id === 'workload') {
      const rows = [
        ['NVPS', `${(sim.metrics.inNvps / 1000).toFixed(1)}k/s`, '#38bdf8'],
        ['HOSTS', `${sim.labWorkload.hosts}`, '#f97316'],
        ['UNRCH', `${Math.round(sim.labWorkload.unreachablePct * 100)}%`, sim.labWorkload.unreachablePct > 0.1 ? '#fb7185' : '#cbd5e1'],
        ['OTLP', `${(sim.metrics.inOtlp / 1000).toFixed(1)}k/s`, '#ec4899'],
      ];
      ctx.font = '800 9px ui-monospace, monospace';
      for (const [lbl, val, col] of rows) {
        ctx.fillStyle = '#94a3b8';
        ctx.textAlign = 'left';
        ctx.fillText(lbl, bx, cy + 8);
        ctx.fillStyle = col;
        ctx.textAlign = 'right';
        ctx.fillText(val, bx + bw, cy + 8);
        cy += 15;
      }
      const wChips = [
        sim.labWorkload.activeAgents ? 'ACTV' : 'PASS',
        `LLD x${sim.labWorkload.lldMult.toFixed(0)}`,
        sim.labWorkload.alertStorm ? 'STRM!' : `${sim.labWorkload.depJsonKb}K`,
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, wChips);
    } else if (id === 'proxy') {
      this._drawBar(ctx, bx, cy, bw, 'POLL', node.pollerBusy, node.pollerBusy > 0.9 ? '#f43f5e' : '#f97316');
      cy += 22;
      this._drawBar(ctx, bx, cy, bw, 'BUF', node.bufFrac, node.bufFrac > 0.85 ? '#f43f5e' : '#38bdf8', fmtMbPair(node.bufUsedMb, node.bufLimitMb));
      cy += 22;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`TO:${sim.cfg.proxy.timeoutS}s · UNR:${sim.cfg.proxy.unreachablePollers}`, bx, cy + 8);
      const chips = [
        sim.cfg.proxy.asyncPollers ? 'ASYNC' : 'SYNC!',
        sim.cfg.proxy.apmCollector ? 'APM' : 'NO-APM',
        sim.cfg.proxy.edgePreproc ? 'PRE' : '',
      ].filter(Boolean);
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else if (id === 'preproc') {
      this._drawBar(ctx, bx, cy, bw, 'CFG', node.cfgFrac, node.cfgFrac > 0.9 ? '#f43f5e' : '#a78bfa', fmtMbPair(node.cfgUsedMb, node.cfgLimitMb));
      cy += 22;
      this._drawBar(ctx, bx, cy, bw, 'PREP', node.prepBusy, node.prepBusy > 0.9 ? '#f43f5e' : '#22d3ee');
      cy += 22;
      ctx.fillStyle = node.trapBusy > 0.9 ? '#fb7185' : '#94a3b8';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`TRAP ${Math.round(node.trapBusy * 100)}% · S:${sim.cfg.preproc.cacheUpdateFreqS}s`, bx, cy + 8);
      const chips = [
        sim.cfg.preproc.discardUnchanged ? 'DISC' : 'ALL',
        sim.cfg.preproc.haStandby ? 'HA' : '1SRV',
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else if (id === 'syncer') {
      this._drawBar(ctx, bx, cy, bw, 'HC', node.hcFrac, node.hcFrac > 0.85 ? '#f43f5e' : '#facc15', fmtMbPair(node.hcUsedMb, node.hcLimitMb));
      cy += 22;
      this._drawBar(ctx, bx, cy, bw, 'VC', node.vcFrac, node.vcLowMem ? '#f43f5e' : '#38bdf8', fmtMbPair(node.vcUsedMb, node.vcLimitMb));
      cy += 21;
      const loads = node.syncerLoads || [];
      ctx.fillStyle = node.lockContention ? '#fda4af' : '#94a3b8';
      ctx.font = '700 8px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(node.lockContention ? 'DB LOCK CONTENTION!' : 'DB SYNCER BUSY', bx, cy + 6);
      const barTop = cy + 9;
      const barH = 13;
      const gap = 3;
      const pw = Math.max(8, (bw - gap * (loads.length - 1)) / Math.max(1, loads.length));
      for (let i = 0; i < loads.length; i++) {
        const px = bx + i * (pw + gap);
        const f = Math.max(0.06, Math.min(1, loads[i]));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.fillRect(px, barTop, pw, barH);
        ctx.fillStyle = node.lockContention || loads[i] > 0.9 ? '#f43f5e' : (loads[i] > 0.65 ? '#f59e0b' : '#ef4444');
        ctx.fillRect(px, barTop + barH - Math.max(2, barH * f), pw, Math.max(2, barH * f));
      }
      const chips = [
        sim.cfg.syncer.cepEnabled ? 'CEP' : (sim.cfg.syncer.triggerDeps ? 'DEPS' : '!CEP'),
        node.vcLowMem ? 'LOWVC!' : 'VC-OK',
      ];
      this._drawChips(ctx, bx, y + box.h - 19, bw, chips);
    } else if (id === 'db') {
      this._drawBar(ctx, bx, cy, bw, 'IOPS', node.load, node.load > 0.9 ? '#f43f5e' : '#22c55e');
      cy += 22;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`BUF ${sim.cfg.db.bufferPoolGb}G · TIER ${sim.cfg.db.iopsTier}`, bx, cy + 8);
      cy += 15;
      ctx.fillStyle = node.hkLock ? '#fda4af' : '#7dd3fc';
      ctx.fillText(node.hkLock ? 'HOUSEKEEPER LOCK!' : `LAT ${sim.metrics.dbLatencyMs}ms · ${sim.cfg.db.historyRetentionDays}d`, bx, cy + 8);
      const chips = [
        sim.cfg.db.engine === 'clickhouse' ? 'CH8' : (sim.cfg.db.engine === 'timescaledb' ? (sim.cfg.db.timescaleCompress ? 'TS+C' : 'TSDB') : 'NO-TS'),
        sim.cfg.db.multiHostHa ? 'PG-HA' : '1PG!',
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

    if (node.errCode && !isBypassed) {
      ctx.font = '900 9.5px ui-monospace, monospace';
      const tw = ctx.measureText(node.errCode).width + 14;
      ctx.fillStyle = '#9f1239';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(box.x - tw / 2, y - 21, tw, 17, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(node.errCode, box.x, y - 9);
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
    ctx.fillStyle = hovered ? '#182135' : '#131a2a';
    ctx.strokeStyle = selected ? '#38bdf8' : (node.health === 'crit' ? '#f43f5e' : (node.health === 'warn' ? '#f59e0b' : 'rgba(148, 163, 184, 0.32)'));
    ctx.lineWidth = selected ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, box.w, box.h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = box.accent;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, 4, box.h - 2, [7, 0, 0, 7]);
    ctx.fill();

    ctx.fillStyle = hCol;
    ctx.beginPath();
    ctx.arc(x + 13, y + 14, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 9.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(box.title, x + 21, y + 17);

    ctx.font = '800 8.5px ui-monospace, monospace';
    if (id === 'historydb') {
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`${(sim.metrics.outNvps / 1000).toFixed(1)}k NVPS · ${(sim.metrics.outOtlp / 1000).toFixed(1)}k OT`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.load > 0.9 ? '#f43f5e' : '#38bdf8');
    } else if (id === 'valcache') {
      ctx.fillStyle = node.lowMem ? '#fb7185' : '#fdba74';
      ctx.fillText(node.lowMem ? `LOW MEM! ${node.hitPct.toFixed(0)}%` : `HIT ${node.hitPct.toFixed(1)}%`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.lowMem ? '#f43f5e' : '#f97316');
    } else if (id === 'queue') {
      ctx.fillStyle = node.total > 400 ? '#fb7185' : '#c4b5fd';
      ctx.fillText(`A:${node.qAgent} P:${node.qPoller} W:${node.qProxyWan}`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.total > 400 ? '#f43f5e' : '#a78bfa');
    } else if (id === 'alerts') {
      ctx.fillStyle = node.backlog > 300 ? '#fb7185' : '#f9a8d4';
      ctx.fillText(`BKLG ${Math.round(node.backlog)} · ${sim.cfg.syncer.cepEnabled ? 'CEP' : 'RAW'}`, x + 11, y + 31);
      this._drawSlimBar(ctx, x + 11, y + box.h - 9, box.w - 18, node.load, node.backlog > 300 ? '#f43f5e' : '#ec4899');
    } else if (id === 'webui') {
      ctx.fillStyle = sim.metrics.slo >= 95 ? '#4ade80' : (sim.metrics.slo >= 82 ? '#facc15' : '#fb7185');
      ctx.font = '900 10px ui-monospace, monospace';
      ctx.fillText(`SLO ${sim.metrics.slo.toFixed(1)}%`, x + 11, y + 31);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 8px ui-monospace, monospace';
      ctx.fillText(`DROP ${sim.metrics.dropPct.toFixed(1)}%`, x + 11, y + box.h - 6);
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
    ctx.roundRect(x, y, w, 4.5, 2);
    ctx.fill();
    if (f > 0.01) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(3, w * f), 4.5, 2);
      ctx.fill();
    }
  }

  _drawChips(ctx, x, y, w, chips) {
    ctx.font = '800 8px ui-monospace, monospace';
    let cx = x;
    for (const ch of chips) {
      const warn = ch.includes('!');
      const tw = ctx.measureText(ch).width + 8;
      if (cx + tw > x + w + 2) break;
      ctx.fillStyle = warn ? 'rgba(244, 63, 94, 0.28)' : 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = warn ? 'rgba(244, 63, 94, 0.7)' : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx, y, tw, 13, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = warn ? '#fda4af' : '#bae6fd';
      ctx.textAlign = 'left';
      ctx.fillText(ch, cx + 4, y + 9.2);
      cx += tw + 3;
    }
  }

  _drawSparklinePanelBar(ctx, sim, x, y, w, h) {
    const pad = 10;
    const gap = 8;
    const cw = (w - pad * 2 - gap * 3) / 4;
    const ch = Math.max(66, h - 8);
    const panels = [
      {
        title: 'NVPS + OTLP WRITTEN',
        val: `${((sim.metrics.outNvps + sim.metrics.outOtlp) / 1000).toFixed(1)}k/s`,
        data: sim.history.nvps,
        color: '#38bdf8',
        maxVal: Math.max(4000, ...sim.history.nvps, 1),
      },
      {
        title: 'HISTORY CACHE %',
        val: `${sim.metrics.hcPct}% (${sim.nodes.syncer.hcUsedMb}M/${sim.cfg.syncer.historyCacheMb}M)`,
        data: sim.history.hcPct,
        color: sim.metrics.hcPct > 80 ? '#f43f5e' : '#f97316',
        maxVal: 100,
      },
      {
        title: 'ZABBIX QUEUE (UNDELIVERED)',
        val: `${sim.metrics.queueItems} (A:${sim.metrics.queueAgent} P:${sim.metrics.queuePoller})`,
        data: sim.history.queue,
        color: sim.metrics.queueItems > 400 ? '#f43f5e' : '#a78bfa',
        maxVal: Math.max(1000, ...sim.history.queue, 1),
      },
      {
        title: 'DATABASE IOPS / LAT',
        val: `${sim.metrics.dbIopsPct}% · ${sim.metrics.dbLatencyMs}ms`,
        data: sim.history.dbIops,
        color: sim.metrics.dbIopsPct > 95 ? '#f43f5e' : '#22c55e',
        maxVal: 140,
      },
    ];

    panels.forEach((p, idx) => {
      const px = x + pad + idx * (cw + gap);
      ctx.save();
      ctx.fillStyle = '#0f1420';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, y, cw, ch, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 8.5px ui-monospace, monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(p.title, px + 8, y + 14);
      ctx.fillStyle = p.color;
      ctx.textAlign = 'right';
      ctx.fillText(p.val, px + cw - 8, y + 14);

      const gx = px + 8;
      const gy = y + 22;
      const gw = cw - 16;
      const gh = ch - 28;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.beginPath();
      ctx.moveTo(gx, gy + gh * 0.5);
      ctx.lineTo(gx + gw, gy + gh * 0.5);
      ctx.stroke();

      const arr = p.data;
      if (arr.length > 1) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const sx = gx + (i / (arr.length - 1)) * gw;
          const sy = gy + gh - Math.min(1, Math.max(0, arr[i] / p.maxVal)) * gh;
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
      ctx.restore();
    });
  }
}
