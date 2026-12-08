// Cutaway Living Technical Drawing Renderer for Boilerworks (Phone & Desktop).
// Seamless 3-pass cutaway glass pipes, visible pump fluid, heated pipe °C badges & shimmer,
// 10 epic failure visuals (cracks, geysers, twin vat waterfalls, ice plugs, 3-tile backdraft
// flames, burnt tar, electric turbine arcs, flying brass corks, shockwave rings & screen shake),
// and switchable Blueprint Neon / Childhood Graph Paper themes!

import { SUBSTANCES, SOLIDS } from './sim.js';

const THEMES = {
  blueprint: {
    bg: '#061124',
    bgGrad: '#0b1e3d',
    gridMinor: 'rgba(56, 189, 248, 0.08)',
    gridMajor: 'rgba(56, 189, 248, 0.19)',
    border: 'rgba(56, 189, 248, 0.35)',
    ink: '#cbd5e1',
    inkDim: '#64748b',
    pipeShell: '#1e293b',
    pipeStroke: '#64748b',
    pipeInner: '#091426',
    copper: '#b45309',
    copperHi: '#f59e0b',
    glass: 'rgba(15, 28, 52, 0.72)',
    glassStroke: '#7dd3fc',
    wallFill: '#1e293b',
    wallHatch: 'rgba(148, 163, 184, 0.22)',
    labelBg: 'rgba(5, 11, 24, 0.88)',
    labelText: '#f8fafc',
  },
  paper: {
    bg: '#f6f1e4',
    bgGrad: '#ece4d0',
    gridMinor: 'rgba(59, 130, 246, 0.13)',
    gridMajor: 'rgba(37, 99, 235, 0.26)',
    border: 'rgba(30, 41, 59, 0.45)',
    ink: '#1e293b',
    inkDim: '#64748b',
    pipeShell: '#cbd5e1',
    pipeStroke: '#334155',
    pipeInner: '#f8fafc',
    copper: '#c2410c',
    copperHi: '#fb923c',
    glass: 'rgba(255, 255, 255, 0.68)',
    glassStroke: '#334155',
    wallFill: '#cbd5e1',
    wallHatch: 'rgba(30, 41, 59, 0.28)',
    labelBg: 'rgba(30, 41, 59, 0.92)',
    labelText: '#f8fafc',
  },
};

export class BoilerRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.themeName = 'blueprint';
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 600;
    this.viewH = 600;
    this.cellSize = 48;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  setTheme(name) {
    this.themeName = name === 'paper' ? 'paper' : 'blueprint';
  }

  resize(cols, rows) {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: 600, height: 600 };
    this.viewW = Math.max(240, rect.width);
    this.viewH = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);

    const pad = 12;
    this.cellSize = Math.floor(Math.min((this.viewW - pad * 2) / cols, (this.viewH - pad * 2) / rows));
    this.cellSize = Math.max(24, this.cellSize);
    this.offsetX = Math.floor((this.viewW - this.cellSize * cols) / 2);
    this.offsetY = Math.floor((this.viewH - this.cellSize * rows) / 2);
  }

  clientToGrid(clientX, clientY, cols, rows) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left - this.offsetX;
    const y = clientY - rect.top - this.offsetY;
    const c = Math.floor(x / this.cellSize);
    const r = Math.floor(y / this.cellSize);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
    return { c, r };
  }

  render(sim, uiState = {}) {
    const ctx = this.ctx;
    const th = THEMES[this.themeName];
    const cs = this.cellSize;
    const boardW = sim.cols * cs;
    const boardH = sim.rows * cs;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Drafting Paper / Cyanotype Background
    const bgG = ctx.createRadialGradient(this.viewW * 0.5, this.viewH * 0.45, 20, this.viewW * 0.5, this.viewH * 0.5, Math.max(this.viewW, this.viewH) * 0.72);
    bgG.addColorStop(0, th.bgGrad);
    bgG.addColorStop(1, th.bg);
    ctx.fillStyle = bgG;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Dramatic micro-camera shake on explosions, bursts, ice shatters & backdrafts!
    const sx = sim.shake > 0 ? (Math.random() - 0.5) * sim.shake : 0;
    const sy = sim.shake > 0 ? (Math.random() - 0.5) * sim.shake : 0;
    ctx.translate(this.offsetX + sx, this.offsetY + sy);

    // Drafting Board Grid & Blueprint Frame
    ctx.strokeStyle = th.gridMinor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= sim.cols; c++) {
      const x = c * cs + 0.5;
      ctx.moveTo(x, 0); ctx.lineTo(x, boardH);
    }
    for (let r = 0; r <= sim.rows; r++) {
      const y = r * cs + 0.5;
      ctx.moveTo(0, y); ctx.lineTo(boardW, y);
    }
    ctx.stroke();

    ctx.strokeStyle = th.gridMajor;
    ctx.beginPath();
    for (let c = 0; c <= sim.cols; c += 3) {
      const x = c * cs + 0.5;
      ctx.moveTo(x, 0); ctx.lineTo(x, boardH);
    }
    for (let r = 0; r <= sim.rows; r += 3) {
      const y = r * cs + 0.5;
      ctx.moveTo(0, y); ctx.lineTo(boardW, y);
    }
    ctx.stroke();

    ctx.strokeStyle = th.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, boardW, boardH);

    // Mechanical Power Link Pulses
    if (sim.mechPower > 0.08 && sim.running) {
      this._drawPowerAura(ctx, sim, cs);
    }

    // PASS 1 (3-LAYER SEAMLESS CUTAWAY PIPES — ZERO TILE SEAMS!)
    this._drawAllPipesSeamless(ctx, sim, cs, th);

    // PASS 2: Machines, Burners, Boilers, Vats, Mixers, Belts, Sources, Drains
    for (let r = 0; r < sim.rows; r++) {
      for (let c = 0; c < sim.cols; c++) {
        const cell = sim.grid[r][c];
        if (cell.type === 'empty' || cell.type === 'pipe' || cell.type === 'valve') continue;
        this._drawMachineCell(ctx, sim, cell, cs, th);
      }
    }

    // PASS 3: Falling Liquid Pours, Vat Waterfalls & Burst Spray Jets
    for (const d of sim.droplets) {
      const sub = SUBSTANCES[d.fluid] || SUBSTANCES.water;
      ctx.fillStyle = sub.color;
      ctx.beginPath();
      ctx.ellipse(d.x * cs, d.y * cs, cs * 0.095, cs * 0.16, Math.atan2(d.vy, d.vx || 0.001) - Math.PI / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(d.x * cs - cs * 0.02, d.y * cs - cs * 0.03, cs * 0.032, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // PASS 4: Rolling / Flying Solid Chunks on Lopende Banden!
    for (const s of sim.solids) {
      this._drawSolidChunk(ctx, s, cs);
    }

    // PASS 5: Flying Spinning Brass Boiler Corks!
    for (const ck of sim.corks) {
      ctx.save();
      ctx.translate(ck.x * cs, ck.y * cs);
      ctx.rotate(ck.rot);
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-6, -5); ctx.lineTo(6, -5); ctx.lineTo(4, 6); ctx.lineTo(-4, 6);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // PASS 6: Steam Puffs, Smoke, Bubbles, Splash Drops
    for (const b of sim.bubbles) {
      const a = Math.max(0, b.life / b.maxLife);
      ctx.save();
      ctx.globalAlpha = b.kind === 'steam' || b.kind === 'smoke' ? a * 0.68 : a;
      const px = b.x * cs;
      const py = b.y * cs;
      const rad = b.kind === 'steam' || b.kind === 'smoke' ? b.size * (2.0 - a * 0.8) : b.size * (0.45 + 0.55 * a);
      if (b.kind === 'bubble') {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // PASS 7: Flying Shards (Ice Crystals, Copper Rivets, Glass Splinters)
    for (const sh of sim.shards) {
      const a = Math.max(0, sh.life / sh.maxLife);
      ctx.save();
      ctx.translate(sh.x * cs, sh.y * cs);
      ctx.rotate(sh.rot);
      ctx.globalAlpha = a;
      ctx.fillStyle = a > 0.72 ? '#ffffff' : sh.color;
      ctx.beginPath();
      ctx.moveTo(sh.size, 0);
      ctx.lineTo(-sh.size * 0.65, -sh.size * 0.55);
      ctx.lineTo(-sh.size * 0.35, sh.size * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // PASS 8: Additive Sparks, Shockwave Rings & Electric Lightning Arcs!
    ctx.save();
    if (this.themeName === 'blueprint') ctx.globalCompositeOperation = 'lighter';

    for (const rg of sim.rings) {
      const a = Math.max(0, rg.life);
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 3.2 * a;
      ctx.beginPath();
      ctx.arc(rg.x * cs, rg.y * cs, rg.r * cs, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.lineCap = 'round';
    for (const sp of sim.sparks) {
      const a = Math.max(0, sp.life / sp.maxLife);
      const tail = 0.045 + 0.025 * a;
      ctx.globalAlpha = Math.min(1, a * 1.15);
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = sp.width * (0.55 + 0.65 * a);
      ctx.beginPath();
      ctx.moveTo((sp.x - sp.vx * tail) * cs, (sp.y - sp.vy * tail) * cs);
      ctx.lineTo(sp.x * cs, sp.y * cs);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, sp.width * 0.45 * a);
      ctx.beginPath();
      ctx.moveTo((sp.x - sp.vx * tail * 0.35) * cs, (sp.y - sp.vy * tail * 0.35) * cs);
      ctx.lineTo(sp.x * cs, sp.y * cs);
      ctx.stroke();
    }

    for (const arc of sim.arcs) {
      const a = Math.max(0, arc.life / arc.maxLife);
      ctx.globalAlpha = a;
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 3.2 * a;
      ctx.beginPath();
      arc.pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x * cs, p.y * cs) : ctx.lineTo(p.x * cs, p.y * cs)));
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3 * a;
      ctx.stroke();
    }
    ctx.restore();

    // PASS 9: Hover Preview & Selected Cell Highlight
    if (uiState.hoverCell) {
      const { c, r } = uiState.hoverCell;
      const target = sim.cellAt(c, r);
      if (target) {
        ctx.save();
        const blocked = target.fixed && uiState.activeTool !== 'inspect';
        ctx.strokeStyle = blocked ? '#f43f5e' : (this.themeName === 'paper' ? '#2563eb' : '#38bdf8');
        ctx.fillStyle = blocked ? 'rgba(244, 63, 94, 0.14)' : 'rgba(56, 189, 248, 0.14)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(c * cs + 2, r * cs + 2, cs - 4, cs - 4);
        ctx.strokeRect(c * cs + 2, r * cs + 2, cs - 4, cs - 4);
        ctx.restore();
      }
    }
    if (uiState.selectedCell) {
      const { c, r } = uiState.selectedCell;
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(c * cs + 1.5, r * cs + 1.5, cs - 3, cs - 3);
      ctx.restore();
    }

    // PASS 10: Floating Callout Popups
    ctx.font = `800 ${Math.max(10, Math.round(cs * 0.24))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    for (const p of sim.popups) {
      const a = Math.min(1, p.life / (p.maxLife * 0.5));
      ctx.save();
      ctx.globalAlpha = Math.max(0, a);
      const px = Math.max(48, Math.min(boardW - 48, p.x * cs));
      const py = Math.max(16, p.y * cs);
      const tw = ctx.measureText(p.text).width + 12;
      ctx.fillStyle = th.labelBg;
      ctx.beginPath();
      ctx.roundRect(px - tw / 2, py - 10, tw, 18, 6);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, px, py + 3);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawAllPipesSeamless(ctx, sim, cs, th) {
    const pipes = [];
    for (let r = 0; r < sim.rows; r++) {
      for (let c = 0; c < sim.cols; c++) {
        const cell = sim.grid[r][c];
        if (cell.type !== 'pipe' && cell.type !== 'valve') continue;
        const up = sim.canFluidConnect(cell, sim.cellAt(c, r - 1));
        const dn = sim.canFluidConnect(cell, sim.cellAt(c, r + 1));
        const lt = sim.canFluidConnect(cell, sim.cellAt(c - 1, r));
        const rt = sim.canFluidConnect(cell, sim.cellAt(c + 1, r));
        const isFaucet = cell.type === 'pipe' && up && !dn && !lt && !rt;
        const rx = cell.rattle > 0 ? (Math.random() - 0.5) * cell.rattle * 3.5 : 0;
        const ry = cell.rattle > 0 ? (Math.random() - 0.5) * cell.rattle * 3.5 : 0;
        pipes.push({
          cell,
          cx: c * cs + cs / 2 + rx,
          cy: r * cs + cs / 2 + ry,
          up,
          dn: dn || isFaucet,
          lt,
          rt,
          isFaucet,
        });
      }
    }
    if (!pipes.length) return;

    const pw = cs * 0.42;
    const iw = cs * 0.25;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Layer 1A: Outer continuous steel/drafted casing (NO internal tile seams!)
    for (const p of pipes) {
      const stressed = p.cell.crack > 0.2 || p.cell.burstTimer > 0;
      ctx.strokeStyle = stressed ? '#f43f5e' : th.pipeStroke;
      ctx.lineWidth = pw + (stressed ? 4.5 : 3);
      this._tracePipeArms(ctx, p.cx, p.cy, cs, p.up, p.dn, p.lt, p.rt);
      ctx.stroke();
    }

    // Layer 1B: Inner hollow cutaway glass channel (erases ALL joint seams!)
    ctx.strokeStyle = th.pipeInner;
    ctx.lineWidth = iw;
    for (const p of pipes) {
      this._tracePipeArms(ctx, p.cx, p.cy, cs, p.up, p.dn, p.lt, p.rt);
      ctx.stroke();
    }

    // Layer 1C: Cutaway flowing fluid streams, animated dashes, heat glow, ice plugs & cracks!
    for (const p of pipes) {
      const { cell, cx, cy, up, dn, lt, rt, isFaucet } = p;
      const activeFluid = (cell.fluid && cell.amount > 0.004) ? cell.fluid : (cell.visFlow > 0.12 ? cell.visFluid : null);
      if (activeFluid) {
        const sub = SUBSTANCES[activeFluid] || SUBSTANCES.water;
        const fillFrac = Math.min(1, Math.max(0.45, Math.max(cell.amount / (cell.cap * 0.55), cell.visFlow * 0.78)));
        ctx.strokeStyle = sub.color;
        ctx.globalAlpha = (sub.gas ? 0.65 : 0.94) * (cell.amount > 0.004 ? 1 : Math.min(1, cell.visFlow * 1.4));
        ctx.lineWidth = Math.max(3.8, iw * fillFrac);
        this._tracePipeArms(ctx, cx, cy, cs, up, dn, lt, rt);
        ctx.stroke();

        // Warm thermal tint & animated flow streaks!
        const hotTint = !sub.gas && cell.temp >= 55 ? (cell.temp >= 90 ? '#fb7185' : '#fef08a') : sub.glow;
        ctx.strokeStyle = hotTint;
        ctx.globalAlpha = 0.78;
        ctx.lineWidth = Math.max(1.8, iw * 0.36);
        ctx.setLineDash([5, 7]);
        const dirSign = (cell.flowX + cell.flowY) >= 0 ? -1 : 1;
        ctx.lineDashOffset = dirSign * sim.time * (sub.viscous ? 12 : 44);
        this._tracePipeArms(ctx, cx, cy, cs, up, dn, lt, rt);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Faucet brass nozzle lip
      if (isFaucet) {
        ctx.fillStyle = th.copperHi;
        ctx.fillRect(cx - pw * 0.45, cell.row * cs + cs - 5, pw * 0.9, 5);
      }

      // Failure #5: Frozen ice block inside pipe
      if (cell.frozen > 0.45) {
        this._drawIceOverlay(ctx, cx, cy, cs * 0.32);
      }

      // Failure #2: Glowing red spiderweb cracks & active spray flare!
      if (cell.crack > 0.15) {
        this._drawCrackOverlay(ctx, cx, cy, cs * 0.28, cell.crack, cell.burstTimer > 0);
      }

      // Valve hand-wheel overlay
      if (cell.type === 'valve') {
        const vCol = cell.valveMode === 'shut' ? '#f43f5e' : (cell.valveMode === 'relief' ? '#facc15' : (cell.valveMode === 'half' ? '#fb923c' : '#34d399'));
        ctx.fillStyle = th.labelBg;
        ctx.strokeStyle = vCol;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(cx, cy, cs * 0.24, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - cs * 0.16, cy); ctx.lineTo(cx + cs * 0.16, cy);
        ctx.moveTo(cx, cy - cs * 0.16); ctx.lineTo(cx, cy + cs * 0.16);
        ctx.stroke();
        ctx.fillStyle = vCol;
        ctx.font = `800 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(cell.valveMode === 'relief' ? 'REL' : (cell.valveMode === 'shut' ? 'OFF' : (cell.valveMode === 'half' ? '50%' : 'ON')), cx, cell.row * cs + cs - 3);
      }

      // Live temperature badge on heated pipes (>= 40°C) so you SEE the fire heating flowing water!
      if (cell.type === 'pipe' && cell.amount > 0.02 && cell.temp >= 40) {
        const yPill = cell.row * cs + 9;
        ctx.fillStyle = th.labelBg;
        ctx.beginPath(); ctx.roundRect(cx - 14, yPill - 7, 28, 12, 4); ctx.fill();
        ctx.fillStyle = cell.temp >= 95 ? '#fb7185' : (cell.temp >= 60 ? '#fde047' : '#fdba74');
        ctx.font = `800 ${Math.max(8, Math.round(cs * 0.17))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(cell.temp)}°`, cx, yPill + 2);
      }
    }

    ctx.restore();
  }

  _drawIceOverlay(ctx, cx, cy, r) {
    ctx.save();
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.85, cy - r * 0.35);
    ctx.lineTo(cx + r * 0.7, cy + r * 0.85);
    ctx.lineTo(cx - r * 0.75, cy + r * 0.75);
    ctx.lineTo(cx - r * 0.9, cy - r * 0.25);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawCrackOverlay(ctx, cx, cy, r, intensity, bursting) {
    ctx.save();
    ctx.strokeStyle = bursting ? '#ffffff' : '#f43f5e';
    ctx.lineWidth = bursting ? 2.2 : 1.6;
    ctx.globalAlpha = Math.min(1, intensity + 0.2);
    ctx.beginPath();
    ctx.moveTo(cx - r, cy - r * 0.4); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx + r * 0.8, cy - r * 0.7);
    ctx.moveTo(cx - r * 0.2, cy); ctx.lineTo(cx + r * 0.5, cy + r * 0.8);
    ctx.moveTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.6, cy + r * 0.7);
    ctx.stroke();
    if (bursting) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.75)';
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  _drawPowerAura(ctx, sim, cs) {
    const turbines = [];
    const consumers = [];
    for (let r = 0; r < sim.rows; r++) {
      for (let c = 0; c < sim.cols; c++) {
        const cell = sim.grid[r][c];
        if (cell.type === 'turbine' && cell.rpm > 0.15) turbines.push(cell);
        else if (cell.type === 'pump' || cell.type === 'mixer' || cell.type === 'belt') consumers.push(cell);
      }
    }
    if (!turbines.length || !consumers.length) return;
    ctx.save();
    ctx.strokeStyle = `rgba(232, 121, 249, ${0.24 * sim.mechPower})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -sim.time * 48;
    for (const tb of turbines) {
      const tx = (tb.col + 0.5) * cs;
      const ty = (tb.row + 0.5) * cs;
      for (const cn of consumers) {
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo((cn.col + 0.5) * cs, (cn.row + 0.5) * cs);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _tracePipeArms(ctx, cx, cy, cs, up, dn, lt, rt) {
    const h = cs / 2;
    ctx.beginPath();
    if (!up && !dn && !lt && !rt) {
      ctx.moveTo(cx - 2, cy); ctx.lineTo(cx + 2, cy);
      return;
    }
    if (up) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - h); }
    if (dn) { ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + h); }
    if (lt) { ctx.moveTo(cx, cy); ctx.lineTo(cx - h, cy); }
    if (rt) { ctx.moveTo(cx, cy); ctx.lineTo(cx + h, cy); }
  }

  _drawMachineCell(ctx, sim, cell, cs, th) {
    const rattleX = cell.rattle > 0 ? (Math.random() - 0.5) * cell.rattle * 5.0 : 0;
    const rattleY = cell.rattle > 0 ? (Math.random() - 0.5) * cell.rattle * 4.0 : 0;
    const x = cell.col * cs + rattleX;
    const y = cell.row * cs + rattleY;
    const cx = x + cs / 2;
    const cy = y + cs / 2;
    const pad = cs * 0.08;

    ctx.save();

    if (cell.type === 'wall') {
      ctx.fillStyle = th.wallFill;
      ctx.strokeStyle = th.pipeStroke;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.roundRect(x + 2, y + 2, cs - 4, cs - 4, 4); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = th.wallHatch;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x + 5, y + cs - 5); ctx.lineTo(x + cs - 5, y + 5);
      ctx.moveTo(x + 5, y + cs * 0.45); ctx.lineTo(x + cs * 0.45, y + 5);
      ctx.moveTo(x + cs * 0.55, y + cs - 5); ctx.lineTo(x + cs - 5, y + cs * 0.55);
      ctx.stroke();
    } else if (cell.type === 'burner') {
      const isBackdraft = cell.backdraft > 0;
      ctx.fillStyle = isBackdraft ? '#7f1d1d' : '#1e293b';
      ctx.strokeStyle = isBackdraft ? '#ffffff' : (cell.coalTimer > 0 ? '#facc15' : '#fb923c');
      ctx.lineWidth = isBackdraft ? 2.8 : 2;
      ctx.beginPath(); ctx.roundRect(x + pad, y + cs * 0.56, cs - pad * 2, cs * 0.38, 5); ctx.fill(); ctx.stroke();

      if (cell.coalTimer > 0) {
        ctx.fillStyle = isBackdraft ? '#fef08a' : '#f97316';
        for (let k = 0; k < 4; k++) {
          ctx.beginPath(); ctx.arc(x + cs * (0.24 + k * 0.17), y + cs * 0.57, cs * 0.095, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (cell.extinguished <= 0) {
        // Rising heat shimmer waves above lit fire!
        if (sim.running) {
          ctx.strokeStyle = isBackdraft ? 'rgba(254, 240, 138, 0.35)' : 'rgba(251, 146, 60, 0.22)';
          ctx.lineWidth = 1.4;
          for (let w = 0; w < 2; w++) {
            const wx = x + cs * (0.34 + w * 0.32);
            ctx.beginPath();
            for (let dy = 0; dy < cs * 0.8; dy += 6) {
              const ox = Math.sin(sim.time * 12 + dy * 0.2 + w * 2) * 3;
              if (dy === 0) ctx.moveTo(wx + ox, y + cs * 0.2 - dy);
              else ctx.lineTo(wx + ox, y + cs * 0.2 - dy);
            }
            ctx.stroke();
          }
        }

        const amp = (sim.running ? 1.0 : 0.45) * cell.throttle * (isBackdraft ? 3.2 : (cell.coalTimer > 0 ? 1.45 : 1.0));
        const tongues = isBackdraft ? 5 : 4;
        for (let i = 0; i < tongues; i++) {
          const fx = x + cs * (0.18 + (i / (tongues - 1)) * 0.64);
          const flick = Math.sin(sim.time * (isBackdraft ? 28 : 16) + i * 2.1 + cell.col) * cs * (isBackdraft ? 0.15 : 0.08);
          const maxH = isBackdraft ? cs * 2.4 : cs * 0.66;
          const fh = Math.min(maxH, cs * (0.28 + 0.18 * amp) + flick);
          ctx.fillStyle = isBackdraft ? '#fb923c' : (cell.coalTimer > 0 ? '#f43f5e' : '#f97316');
          ctx.beginPath();
          ctx.moveTo(fx - cs * 0.12, y + cs * 0.58);
          ctx.quadraticCurveTo(fx - cs * 0.04, y + cs * 0.58 - fh * 0.7, fx + flick * 0.4, y + cs * 0.58 - fh);
          ctx.quadraticCurveTo(fx + cs * 0.06, y + cs * 0.58 - fh * 0.65, fx + cs * 0.12, y + cs * 0.58);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = isBackdraft || cell.coalTimer > 0 ? '#ffffff' : '#fef08a';
          ctx.beginPath();
          ctx.moveTo(fx - cs * 0.06, y + cs * 0.58);
          ctx.lineTo(fx + flick * 0.2, y + cs * 0.58 - fh * 0.62);
          ctx.lineTo(fx + cs * 0.06, y + cs * 0.58);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        ctx.fillStyle = '#94a3b8';
        ctx.font = `800 ${Math.max(8, Math.round(cs * 0.19))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('DOUSED', cx, y + cs * 0.42);
      }
      ctx.fillStyle = isBackdraft ? '#ffffff' : '#fed7aa';
      ctx.font = `800 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(isBackdraft ? 'FLARE!!' : (cell.coalTimer > 0 ? 'COAL++' : (cell.throttle > 1.2 ? 'HI' : (cell.throttle > 0.8 ? 'MED' : 'LOW'))), cx, y + cs * 0.83);
    } else if (cell.type === 'boiler') {
      // Failure #1 visual: Copper boiler swells visibly when overpressured!
      const swell = cell.pressure > 3.0 ? (cell.pressure - 3.0) * 2.2 : 0;
      const bx = x + pad - swell;
      const by = y + pad - swell;
      const bw = cs - pad * 2 + swell * 2;
      const bh = cs - pad * 2 + swell * 2;

      ctx.fillStyle = th.glass;
      ctx.strokeStyle = cell.pressure > 3.2 ? '#f43f5e' : th.copperHi;
      ctx.lineWidth = cell.pressure > 3.2 ? 3.5 : 2.8;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, cs * 0.22); ctx.fill(); ctx.stroke();

      if (cell.fluid && cell.amount > 0.01) {
        const sub = SUBSTANCES[cell.fluid] || SUBSTANCES.water;
        const fillH = Math.min(1, cell.amount / cell.cap) * (bh - 4);
        ctx.save();
        ctx.beginPath(); ctx.roundRect(bx + 2, by + 2, bw - 4, bh - 4, cs * 0.16); ctx.clip();
        ctx.fillStyle = sub.color;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(bx, by + bh - fillH, bw, fillH);
        ctx.restore();
      }

      // Rivets glow molten orange near blowout!
      ctx.fillStyle = cell.pressure > 3.2 ? '#fef08a' : th.copperHi;
      for (const [rx, ry] of [[bx + 4, by + 4], [bx + bw - 4, by + 4], [bx + 4, by + bh - 4], [bx + bw - 4, by + bh - 4]]) {
        ctx.beginPath(); ctx.arc(rx, ry, 2, 0, Math.PI * 2); ctx.fill();
      }

      // Analog pressure gauge top-right
      const gx = bx + bw - cs * 0.18;
      const gy = by + cs * 0.18;
      const gr = cs * 0.15;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = cell.pressure > 3.2 ? '#f43f5e' : '#e2e8f0';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const needleAng = -Math.PI * 0.8 + Math.min(1.05, cell.pressure / 4.4) * Math.PI * 1.6;
      ctx.strokeStyle = cell.pressure > 3.2 ? '#f43f5e' : '#facc15';
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(needleAng) * gr * 0.82, gy + Math.sin(needleAng) * gr * 0.82); ctx.stroke();

      ctx.fillStyle = th.labelBg;
      ctx.beginPath(); ctx.roundRect(bx + 3, by + bh - 15, cs * 0.56, 13, 3); ctx.fill();
      ctx.fillStyle = cell.temp >= 95 ? '#fb7185' : '#fef08a';
      ctx.font = `800 ${Math.max(8, Math.round(cs * 0.2))}px ui-monospace, monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.round(cell.temp)}°`, bx + 6, by + bh - 5);
    } else if (cell.type === 'condenser') {
      ctx.fillStyle = th.glass;
      ctx.strokeStyle = cell.frozen > 0.45 ? '#ffffff' : '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.roundRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2, 7); ctx.fill(); ctx.stroke();

      const condFluid = (cell.fluid && cell.amount > 0.004) ? cell.fluid : (cell.visFlow > 0.15 ? cell.visFluid : null);
      if (condFluid) {
        const cSub = SUBSTANCES[condFluid] || SUBSTANCES.water;
        ctx.fillStyle = cSub.color;
        ctx.globalAlpha = 0.28;
        ctx.beginPath(); ctx.roundRect(x + pad + 2, y + pad + 2, cs - pad * 2 - 4, cs - pad * 2 - 4, 5); ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = condFluid ? (SUBSTANCES[condFluid]?.glow || '#67e8f9') : '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + cs * 0.24, y + cs * 0.22);
      ctx.lineTo(x + cs * 0.76, y + cs * 0.34);
      ctx.lineTo(x + cs * 0.24, y + cs * 0.5);
      ctx.lineTo(x + cs * 0.76, y + cs * 0.66);
      ctx.lineTo(x + cs * 0.24, y + cs * 0.78);
      ctx.stroke();

      if (cell.frozen > 0.45) {
        this._drawIceOverlay(ctx, cx, cy, cs * 0.36);
      }
      if (cell.crack > 0.15) {
        this._drawCrackOverlay(ctx, cx, cy, cs * 0.32, cell.crack, false);
      }
      ctx.fillStyle = '#bae6fd';
      ctx.font = `800 ${Math.max(8, Math.round(cs * 0.2))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('❄', x + cs - pad - 7, y + pad + 11);
    } else if (cell.type === 'pump') {
      // Visible fluid tint inside cutaway pump chamber!
      ctx.fillStyle = th.pipeShell;
      ctx.strokeStyle = sim.mechPower > 0.2 ? '#e879f9' : '#38bdf8';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, cs * 0.39, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const pumpFluid = (cell.fluid && cell.amount > 0.004) ? cell.fluid : (cell.visFlow > 0.12 ? cell.visFluid : null);
      if (pumpFluid) {
        const sub = SUBSTANCES[pumpFluid] || SUBSTANCES.water;
        ctx.fillStyle = sub.color;
        ctx.globalAlpha = 0.62;
        ctx.beginPath(); ctx.arc(cx, cy, cs * 0.33, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sim.running ? sim.time * (6 + sim.mechPower * 7) : 0);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.6;
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI * k) / 2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * cs * 0.25, Math.sin(a) * cs * 0.25); ctx.stroke();
      }
      ctx.restore();

      const ang = cell.dir * (Math.PI / 2);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(cs * 0.4, 0);
      ctx.lineTo(cs * 0.14, -cs * 0.17);
      ctx.lineTo(cs * 0.14, cs * 0.17);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (cell.type === 'vat' || cell.type === 'mixer') {
      const topY = y + cs * 0.14;
      const botY = y + cs - pad;
      const w = cs - pad * 2;
      const h = botY - topY;

      ctx.fillStyle = th.glass;
      ctx.beginPath(); ctx.roundRect(x + pad, topY, w, h, [2, 2, 8, 8]); ctx.fill();

      if (cell.fluid && cell.amount > 0.01) {
        const sub = SUBSTANCES[cell.fluid] || SUBSTANCES.water;
        const fillH = Math.min(0.96, Math.max(0.14, cell.amount / cell.cap)) * h;
        const surfY = botY - fillH;
        ctx.save();
        ctx.beginPath(); ctx.roundRect(x + pad + 1.5, topY, w - 3, h - 1.5, [0, 0, 7, 7]); ctx.clip();
        ctx.fillStyle = sub.color;
        ctx.globalAlpha = 0.88;
        ctx.beginPath();
        ctx.moveTo(x + pad, botY);
        for (let sx = 0; sx <= w; sx += 4) {
          const wave = Math.sin(sim.time * (cell.type === 'mixer' ? 9 : 4) + sx * 0.25 + cell.col) * (cell.type === 'mixer' ? 2.8 : 1.5);
          ctx.lineTo(x + pad + sx, surfY + wave);
        }
        ctx.lineTo(x + pad + w, botY);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Failure #4 Visual: Twin cascading waterfalls pouring over both glass rims!
        if (cell.overflow > 0.1) {
          ctx.strokeStyle = sub.color;
          ctx.lineWidth = 4;
          ctx.globalAlpha = 0.85 * Math.min(1, cell.overflow);
          ctx.setLineDash([5, 5]);
          ctx.lineDashOffset = -sim.time * 42;
          ctx.beginPath();
          ctx.moveTo(x + pad, topY + 2); ctx.quadraticCurveTo(x - 4, topY + 6, x - 3, botY + 8);
          ctx.moveTo(x + cs - pad, topY + 2); ctx.quadraticCurveTo(x + cs + 4, topY + 6, x + cs + 3, botY + 8);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }
      }

      for (let i = 0; i < Math.min(3, cell.solids.length); i++) {
        const sk = SOLIDS[cell.solids[i]] || SOLIDS.sugar;
        ctx.fillStyle = sk.color;
        ctx.strokeStyle = sk.accent;
        ctx.lineWidth = 1.2;
        const sx = x + cs * (0.3 + i * 0.2);
        const sy = botY - cs * 0.16 + Math.sin(sim.time * 5 + i) * 2;
        ctx.fillRect(sx - 3.5, sy - 3.5, 7, 7);
        ctx.strokeRect(sx - 3.5, sy - 3.5, 7, 7);
      }

      if (cell.type === 'mixer') {
        ctx.strokeStyle = cell.fluid === 'tar' ? '#fb923c' : '#34d399';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(cx, topY - 2); ctx.lineTo(cx, botY - cs * 0.16); ctx.stroke();
        const bladeW = Math.cos(cell.mixPhase) * cs * 0.26;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - bladeW, botY - cs * 0.26); ctx.lineTo(cx + bladeW, botY - cs * 0.26);
        ctx.moveTo(cx - bladeW * 0.7, botY - cs * 0.44); ctx.lineTo(cx + bladeW * 0.7, botY - cs * 0.44);
        ctx.stroke();
      }

      ctx.strokeStyle = cell.type === 'mixer' ? '#34d399' : th.glassStroke;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x + pad - 2, topY);
      ctx.lineTo(x + pad, topY + 3);
      ctx.lineTo(x + pad, botY - 6);
      ctx.quadraticCurveTo(x + pad, botY, x + pad + 6, botY);
      ctx.lineTo(x + cs - pad - 6, botY);
      ctx.quadraticCurveTo(x + cs - pad, botY, x + cs - pad, botY - 6);
      ctx.lineTo(x + cs - pad, topY + 3);
      ctx.lineTo(x + cs - pad + 2, topY);
      ctx.stroke();

      if (cell.amount > 0.05 && cell.temp >= 30) {
        ctx.fillStyle = cell.temp >= 85 ? '#fb7185' : '#fef08a';
        ctx.font = `800 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.round(cell.temp)}°`, cx, topY + 10);
      }
    } else if (cell.type === 'belt') {
      const by = y + cs * 0.42;
      const bh = cs * 0.26;
      const dirX = cell.dir === 0 ? 1 : -1;

      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x + 1, by, cs - 2, bh, bh / 2); ctx.fill(); ctx.stroke();

      ctx.save();
      ctx.beginPath(); ctx.roundRect(x + 2, by, cs - 4, bh, bh / 2); ctx.clip();
      const step = cs * 0.24;
      const off = ((sim.running ? sim.time * (30 + sim.mechPower * 20) * dirX : 0) % step + step) % step;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      for (let gx = x - step + off; gx <= x + cs + step; gx += step) {
        ctx.beginPath(); ctx.moveTo(gx, by + 2); ctx.lineTo(gx, by + bh - 2); ctx.stroke();
      }
      ctx.restore();

      for (const rx of [x + bh * 0.55, x + cs - bh * 0.55]) {
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath(); ctx.arc(rx, by + bh / 2, bh * 0.34, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#facc15';
      ctx.font = `900 ${Math.max(9, Math.round(cs * 0.22))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(dirX > 0 ? '→' : '←', cx, by + bh + cs * 0.22);
    } else if (cell.type === 'turbine') {
      const over = cell.rpm > 1.02;
      const tripped = cell.tripTimer > 0;
      ctx.fillStyle = tripped ? '#3b0764' : th.pipeShell;
      ctx.strokeStyle = tripped ? '#f43f5e' : (over ? '#ffffff' : (cell.rpm > 0.2 ? '#e879f9' : '#a855f7'));
      ctx.lineWidth = over ? 3.4 : 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, cs * 0.41, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sim.time * (1.2 + cell.rpm * 20));
      ctx.strokeStyle = tripped ? '#fb7185' : (over ? '#fef08a' : (cell.rpm > 0.2 ? '#f0abfc' : '#c084fc'));
      ctx.lineWidth = 2.6;
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * cs * 0.32, Math.sin(a) * cs * 0.32); ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, cs * 0.09, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      ctx.fillStyle = tripped ? '#fb7185' : (over ? '#fef08a' : '#f0abfc');
      ctx.font = `800 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(tripped ? 'TRIP!' : `${Math.round(cell.rpm * 100)}%⚡`, cx, y + cs - 2);
    } else if (cell.type === 'source') {
      const sub = SUBSTANCES[cell.sourceFluid] || SUBSTANCES.water;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = sub.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.roundRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = sub.color;
      ctx.beginPath(); ctx.arc(cx, cy - cs * 0.06, cs * 0.2 + (sim.running ? Math.sin(sim.time * 6) * 1.2 : 0), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(7.5, Math.round(cs * 0.17))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(cell.label || sub.id.slice(0, 5).toUpperCase(), cx, y + cs - pad - 2);
    } else if (cell.type === 'hopper') {
      const sol = SOLIDS[cell.hopperSolid] || SOLIDS.sugar;
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = sol.accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x + pad, y + pad);
      ctx.lineTo(x + cs - pad, y + pad);
      ctx.lineTo(x + cs * 0.68, y + cs - pad);
      ctx.lineTo(x + cs * 0.32, y + cs - pad);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = sol.color;
      ctx.fillRect(cx - cs * 0.11, cy - cs * 0.15, cs * 0.22, cs * 0.22);
      ctx.fillStyle = sol.accent;
      ctx.font = `900 ${Math.max(7.5, Math.round(cs * 0.17))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(sol.id.toUpperCase(), cx, y + cs * 0.27);
    } else if (cell.type === 'drain') {
      const targetSub = cell.targetFluid ? (SUBSTANCES[cell.targetFluid] || SUBSTANCES.water) : null;
      const targetSol = cell.targetSolid ? (SOLIDS[cell.targetSolid] || SOLIDS.sugar) : null;
      const col = targetSub ? targetSub.color : (targetSol ? targetSol.accent : '#34d399');
      const pct = Math.min(1, cell.delivered / Math.max(1, cell.targetAmount));

      ctx.fillStyle = th.glass;
      ctx.strokeStyle = pct >= 1 ? '#34d399' : col;
      ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.roundRect(x + pad, y + pad, cs - pad * 2, cs - pad * 2, 8); ctx.fill(); ctx.stroke();

      const fh = (cs - pad * 2 - 4) * pct;
      if (fh > 1) {
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.74;
        ctx.fillRect(x + pad + 2, y + cs - pad - 2 - fh, cs - pad * 2 - 4, fh);
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = th.labelBg;
      ctx.beginPath(); ctx.roundRect(x + pad + 2, y + pad + 2, cs - pad * 2 - 4, cs * 0.42, 4); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.floor(cell.delivered)}/${cell.targetAmount}`, cx, y + pad + cs * 0.23);

      const tag = cell.minTemp != null && cell.maxTemp != null
        ? `${cell.minTemp}-${cell.maxTemp}°`
        : (cell.minTemp != null ? `≥${cell.minTemp}°` : (cell.maxTemp != null ? `≤${cell.maxTemp}°` : (cell.label || 'GOAL')));
      ctx.fillStyle = col;
      ctx.font = `800 ${Math.max(7.5, Math.round(cs * 0.16))}px ui-monospace, monospace`;
      ctx.fillText(tag, cx, y + pad + cs * 0.39);

      if (cell.statusHint) {
        const isGood = cell.statusHint.includes('✓');
        ctx.font = `800 ${Math.max(8, Math.round(cs * 0.18))}px ui-monospace, monospace`;
        const hw = ctx.measureText(cell.statusHint).width + 10;
        const hx = Math.max(hw / 2 + 2, Math.min(sim.cols * cs - hw / 2 - 2, cx));
        const hy = y - 8;
        ctx.fillStyle = th.labelBg;
        ctx.beginPath(); ctx.roundRect(hx - hw / 2, hy - 9, hw, 15, 5); ctx.fill();
        ctx.fillStyle = isGood ? '#34d399' : '#fb7185';
        ctx.fillText(cell.statusHint, hx, hy + 2);
      }
    }

    ctx.restore();
  }

  _drawSolidChunk(ctx, s, cs) {
    const def = SOLIDS[s.kind] || SOLIDS.sugar;
    const px = s.x * cs;
    const py = s.y * cs;
    const sz = cs * 0.145;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(s.rot);
    ctx.fillStyle = def.color;
    ctx.strokeStyle = def.accent;
    ctx.lineWidth = 1.6;
    if (s.kind === 'sugar') {
      ctx.fillRect(-sz, -sz, sz * 2, sz * 2);
      ctx.strokeRect(-sz, -sz, sz * 2, sz * 2);
    } else if (s.kind === 'coal') {
      ctx.beginPath();
      ctx.moveTo(-sz * 1.1, -sz * 0.4); ctx.lineTo(-sz * 0.2, -sz * 1.1);
      ctx.lineTo(sz * 1.1, -sz * 0.5); ctx.lineTo(sz * 0.8, sz * 0.9); ctx.lineTo(-sz * 0.9, sz * 0.8);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI * 2 * k) / 6;
        const rx = Math.cos(a) * sz * 1.1;
        const ry = Math.sin(a) * sz * 1.1;
        if (k === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
}
