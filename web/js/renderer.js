// HiDPI Canvas 2D renderer for Orbital Synth.
// Renders deep-space nebula, twinkling starfield, gravity fields, vibrating strings,
// luminous orb trails, particle bursts, ripples, live trajectory preview, and audio spectrum.

import { WORLD_W, WORLD_H, DRUM_LABELS, dist } from './physics.js';
import { INSTRUMENTS, barLengthToDegree } from './audio.js';

export class OrbitalRenderer {
  constructor(canvas, audio) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audio = audio;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = 1200;
    this.height = 740;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.particles = [];
    this.ripples = [];
    this.freqData = new Uint8Array(64);
    this.stars = this._generateStars(130);
    this.time = 0;
  }

  _generateStars(count) {
    const stars = [];
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      stars.push({
        x: rand(),
        y: rand(),
        size: 0.6 + rand() * 1.6,
        alpha: 0.16 + rand() * 0.55,
        speed: 0.6 + rand() * 2.2,
        phase: rand() * Math.PI * 2,
      });
    }
    return stars;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.width = Math.max(320, rect.width);
    this.height = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);

    const pad = 18;
    const scaleX = (this.width - pad * 2) / WORLD_W;
    const scaleY = (this.height - pad * 2) / WORLD_H;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (this.width - WORLD_W * this.scale) / 2;
    this.offsetY = (this.height - WORLD_H * this.scale) / 2;
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.offsetX) / this.scale,
      y: (sy - this.offsetY) / this.scale,
    };
  }

  emitBurst(x, y, color = '#38bdf8', count = 14, speed = 170) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const sp = speed * (0.4 + Math.random() * 0.85);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 1,
        decay: 1.5 + Math.random() * 1.4,
        size: 1.8 + Math.random() * 2.4,
        color,
      });
    }
    if (this.particles.length > 420) {
      this.particles.splice(0, this.particles.length - 420);
    }
  }

  emitRipple(x, y, color = '#38bdf8', maxRadius = 68) {
    this.ripples.push({
      x,
      y,
      radius: 8,
      maxRadius,
      life: 1,
      color,
    });
    if (this.ripples.length > 48) this.ripples.shift();
  }

  updateEffects(dt) {
    this.time += dt;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.life -= dt * 2.2;
      r.radius += (r.maxRadius - r.radius) * Math.min(1, dt * 8);
      if (r.life <= 0) this.ripples.splice(i, 1);
    }
  }

  render(world, uiState = {}) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    this._drawBackdrop(ctx);

    // Transform into logical world coordinates
    ctx.save();
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    this._drawArenaFrame(ctx, world);
    this._drawSpectrumFloor(ctx);
    this._drawPortalLinks(ctx, world);

    // Optional live trajectory previews
    if (uiState.showTrajectories) {
      for (const el of world.elements) {
        if (el.type === 'emitter') {
          const pts = world.predictTrajectory(el, 185);
          this._drawTrajectory(ctx, pts, el.color || '#38bdf8');
        }
      }
    }

    // Draw wells first (ambient fields underneath)
    for (const el of world.elements) {
      if (el.type === 'well') this._drawWell(ctx, el, el.id === uiState.selectedId);
    }

    // Ripples
    this._drawRipples(ctx);

    // Bars, portals, splitters, drums, chimes, emitters
    for (const el of world.elements) {
      const selected = el.id === uiState.selectedId;
      switch (el.type) {
        case 'bar':
          this._drawBar(ctx, el, selected);
          break;
        case 'portal':
          this._drawPortal(ctx, el, selected);
          break;
        case 'splitter':
          this._drawSplitter(ctx, el, selected);
          break;
        case 'drum':
          this._drawDrum(ctx, el, selected);
          break;
        case 'chime':
          this._drawChime(ctx, el, world);
          break;
        case 'emitter':
          this._drawEmitter(ctx, el, world, selected);
          break;
      }
    }

    // Orbs & additive trails
    this._drawOrbs(ctx, world);
    this._drawParticles(ctx);

    // Active drag / drawing ghost preview
    if (uiState.ghost) {
      this._drawGhost(ctx, uiState.ghost);
    }

    ctx.restore();
    ctx.restore();
  }

  _drawBackdrop(ctx) {
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.42,
      40,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.78
    );
    grad.addColorStop(0, '#0e172a');
    grad.addColorStop(0.55, '#070b16');
    grad.addColorStop(1, '#04060d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle colored nebula clouds
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const neb1 = ctx.createRadialGradient(
      this.width * 0.24,
      this.height * 0.28,
      10,
      this.width * 0.24,
      this.height * 0.28,
      this.width * 0.34
    );
    neb1.addColorStop(0, 'rgba(56, 189, 248, 0.075)');
    neb1.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = neb1;
    ctx.fillRect(0, 0, this.width, this.height);

    const neb2 = ctx.createRadialGradient(
      this.width * 0.78,
      this.height * 0.72,
      10,
      this.width * 0.78,
      this.height * 0.72,
      this.width * 0.38
    );
    neb2.addColorStop(0, 'rgba(192, 132, 252, 0.08)');
    neb2.addColorStop(1, 'rgba(192, 132, 252, 0)');
    ctx.fillStyle = neb2;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();

    // Twinkling stars
    for (const s of this.stars) {
      const twinkle = 0.65 + 0.35 * Math.sin(this.time * s.speed + s.phase);
      ctx.fillStyle = `rgba(219, 234, 254, ${s.alpha * twinkle})`;
      ctx.beginPath();
      ctx.arc(s.x * this.width, s.y * this.height, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawArenaFrame(ctx, world) {
    // Subtle dot grid inside world bounds
    ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
    const step = 60;
    for (let x = step; x < WORLD_W; x += step) {
      for (let y = step; y < WORLD_H; y += step) {
        ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
      }
    }

    // Arena border
    ctx.save();
    ctx.strokeStyle = world.wallBounce
      ? 'rgba(56, 189, 248, 0.36)'
      : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = world.wallBounce ? 2 : 1;
    if (!world.wallBounce) ctx.setLineDash([8, 8]);
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);
    ctx.restore();
  }

  _drawSpectrumFloor(ctx) {
    if (!this.audio) return;
    this.audio.getFrequencyData(this.freqData);
    const bars = 40;
    const barW = WORLD_W / bars;
    ctx.save();
    for (let i = 0; i < bars; i++) {
      const v = this.freqData[i] / 255;
      if (v < 0.02) continue;
      const h = v * 58;
      const hue = 195 + (i / bars) * 95;
      ctx.fillStyle = `hsla(${hue}, 90%, 66%, ${0.06 + v * 0.18})`;
      ctx.fillRect(i * barW + 4, WORLD_H - h, barW - 8, h);
    }
    ctx.restore();
  }

  _drawTrajectory(ctx, pts, color) {
    if (pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 7]);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].break) {
        ctx.moveTo(pts[i].x, pts[i].y);
      } else {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawPortalLinks(ctx, world) {
    const portals = world.elements.filter((e) => e.type === 'portal');
    const seen = new Set();
    for (const p of portals) {
      if (seen.has(p.pairId)) continue;
      const match = portals.find((o) => o.id !== p.id && o.pairId === p.pairId);
      if (!match) continue;
      seen.add(p.pairId);
      ctx.save();
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(match.x, match.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawWell(ctx, well, selected) {
    const isRep = well.repulse;
    const baseColor = isRep ? '251, 146, 60' : '56, 189, 248';
    const accentHex = isRep ? '#fb923c' : '#38bdf8';
    const reach = 70 + (well.strength / 140000) * 85;

    ctx.save();
    // Soft ambient radial field
    const g = ctx.createRadialGradient(well.x, well.y, 4, well.x, well.y, reach);
    g.addColorStop(0, `rgba(${baseColor}, ${0.32 + well.pulse * 0.25})`);
    g.addColorStop(0.45, `rgba(${baseColor}, 0.11)`);
    g.addColorStop(1, `rgba(${baseColor}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(well.x, well.y, reach, 0, Math.PI * 2);
    ctx.fill();

    // Animated inward/outward concentric gravity rings
    for (let i = 0; i < 3; i++) {
      const cycle = ((this.time * (isRep ? 0.55 : -0.55) + i / 3) % 1 + 1) % 1;
      const r = well.radius * 0.8 + cycle * (reach - well.radius);
      const alpha = Math.sin(cycle * Math.PI) * 0.28;
      ctx.strokeStyle = `rgba(${baseColor}, ${alpha})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(well.x, well.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Core planet sphere
    const coreR = well.radius * (0.72 + well.pulse * 0.12);
    ctx.fillStyle = '#090f1d';
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = selected ? 3 : 2;
    ctx.beginPath();
    ctx.arc(well.x, well.y, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner glyph (+ for attractor, - for repulsor)
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(well.x - 6, well.y);
    ctx.lineTo(well.x + 6, well.y);
    if (!isRep) {
      ctx.moveTo(well.x, well.y - 6);
      ctx.lineTo(well.x, well.y + 6);
    }
    ctx.stroke();

    if (selected) {
      this._drawSelectionRing(ctx, well.x, well.y, well.radius + 9);
    }
    if (well.locked) {
      this._drawLockDot(ctx, well.x, well.y + well.radius + 8);
    }
    ctx.restore();
  }

  _drawBar(ctx, bar, selected) {
    const inst = INSTRUMENTS[bar.instrument] || INSTRUMENTS.marimba;
    const color = inst.color;
    const dx = bar.x2 - bar.x1;
    const dy = bar.y2 - bar.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (bar.x1 + bar.x2) / 2;
    const my = (bar.y1 + bar.y2) / 2;

    const vibAmp = bar.vibrate * 11 * Math.sin(bar.vibratePhase);

    ctx.save();
    // Glow halo
    ctx.shadowColor = color;
    ctx.shadowBlur = 10 + bar.vibrate * 18;
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? 5.5 : 4 + bar.vibrate * 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bar.x1, bar.y1);
    ctx.quadraticCurveTo(mx + nx * vibAmp, my + ny * vibAmp, bar.x2, bar.y2);
    ctx.stroke();

    // Crisp hot inner core
    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.42 + bar.vibrate * 0.52})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bar.x1, bar.y1);
    ctx.quadraticCurveTo(mx + nx * vibAmp, my + ny * vibAmp, bar.x2, bar.y2);
    ctx.stroke();

    // Endpoints
    for (const [ex, ey] of [[bar.x1, bar.y1], [bar.x2, bar.y2]]) {
      ctx.fillStyle = selected ? '#ffffff' : color;
      ctx.beginPath();
      ctx.arc(ex, ey, selected ? 5.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Note label badge
    const degree = bar.autoPitch ? barLengthToDegree(len) : bar.degree;
    const label = bar.instrument === 'percussion'
      ? DRUM_LABELS[Math.abs(degree) % 4]
      : this.audio.getNoteInfo(degree, bar.instrument === 'bass' ? -1 : 0).name;

    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lx = mx + nx * 17;
    const ly = my + ny * 17;
    ctx.fillStyle = 'rgba(7, 11, 22, 0.78)';
    ctx.beginPath();
    ctx.roundRect(lx - 18, ly - 9, 36, 18, 5);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(label, lx, ly + 0.5);

    ctx.restore();
  }

  _drawPortal(ctx, p, selected) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // Outer swirling halo
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 14 + p.pulse * 16;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius + p.pulse * 4, 0, Math.PI * 2);
    ctx.stroke();

    // Spinning vortex arcs
    ctx.shadowBlur = 0;
    ctx.rotate(this.time * 2.1);
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius * 0.64, 0, 1.35);
      ctx.stroke();
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Exit arrow if exitAngle is explicitly set
    if (p.exitAngle !== null && p.exitAngle !== undefined) {
      const ex = p.x + Math.cos(p.exitAngle) * (p.radius + 14);
      const ey = p.y + Math.sin(p.exitAngle) * (p.radius + 14);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(p.exitAngle) * p.radius, p.y + Math.sin(p.exitAngle) * p.radius);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pair label
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.pairId, p.x, p.y + 0.5);

    if (selected) this._drawSelectionRing(ctx, p.x, p.y, p.radius + 9);
    ctx.restore();
  }

  _drawSplitter(ctx, sp, selected) {
    ctx.save();
    ctx.translate(sp.x, sp.y);
    const scale = 1 + sp.pulse * 0.25;
    ctx.scale(scale, scale);
    ctx.rotate(this.time * 0.85);

    ctx.shadowColor = '#34d399';
    ctx.shadowBlur = 12 + sp.pulse * 18;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.4;

    const r = sp.radius;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner sparkle core
    ctx.fillStyle = '#ecfdf5';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    if (selected) this._drawSelectionRing(ctx, sp.x, sp.y, sp.radius + 9);
  }

  _drawDrum(ctx, drum, selected) {
    ctx.save();
    const r = drum.radius * (1 + drum.pulse * 0.18);
    ctx.shadowColor = '#f472b6';
    ctx.shadowBlur = 10 + drum.pulse * 22;

    const g = ctx.createRadialGradient(drum.x, drum.y, 4, drum.x, drum.y, r);
    g.addColorStop(0, `rgba(244, 114, 182, ${0.38 + drum.pulse * 0.45})`);
    g.addColorStop(1, 'rgba(190, 24, 93, 0.14)');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(drum.x, drum.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fdf2f8';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(DRUM_LABELS[drum.drumIndex % 4], drum.x, drum.y + 0.5);

    if (selected) this._drawSelectionRing(ctx, drum.x, drum.y, drum.radius + 9);
    ctx.restore();
  }

  _drawChime(ctx, chime, world) {
    const chimes = world.elements.filter((e) => e.type === 'chime');
    const sequential = chimes.some((c) => c.order > 0);
    let isNext = !chime.hit;
    if (sequential && !chime.hit) {
      const unlit = chimes.filter((c) => !c.hit && c.order > 0).map((c) => c.order);
      isNext = unlit.length > 0 && chime.order === Math.min(...unlit);
    }

    const color = chime.hit ? '#4ade80' : (isNext ? '#facc15' : '#94a3b8');
    ctx.save();

    if (isNext && !chime.hit) {
      const beaconR = chime.radius + 7 + Math.sin(this.time * 5) * 4;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(chime.x, chime.y, beaconR, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = color;
    ctx.shadowBlur = chime.hit ? 22 : (isNext ? 14 : 4);
    ctx.fillStyle = chime.hit ? 'rgba(74, 222, 128, 0.25)' : 'rgba(250, 204, 21, 0.1)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(chime.x, chime.y, chime.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = chime.hit ? '#dcfce7' : color;
    ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = chime.hit ? '✓' : (chime.order > 0 ? String(chime.order) : '★');
    ctx.fillText(text, chime.x, chime.y + 1);

    ctx.restore();
  }

  _drawEmitter(ctx, em, world, selected) {
    const color = em.color || '#38bdf8';
    const period = Math.max(0.25, em.rateBeats || 2);
    const shifted = Math.max(0, world.beatTime - (em.phaseBeats || 0));
    const progress = (shifted % period) / period;

    ctx.save();
    // Base housing
    ctx.fillStyle = '#0b1224';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Live beat countdown arc
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8 + em.pulse * 14;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 19, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();

    // Aim cannon nozzle
    const nx = em.x + Math.cos(em.angle) * 32;
    const ny = em.y + Math.sin(em.angle) * 32;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(em.x + Math.cos(em.angle) * 14, em.y + Math.sin(em.angle) * 14);
    ctx.lineTo(nx, ny);
    ctx.stroke();

    // Inner bright core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(em.x, em.y, 5.5 + em.pulse * 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Draggable aim handle when selected
    if (selected) {
      const hx = em.x + Math.cos(em.angle) * 44;
      const hy = em.y + Math.sin(em.angle) * 44;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(hx, hy, 5, 0, Math.PI * 2);
      ctx.fill();
      this._drawSelectionRing(ctx, em.x, em.y, 28);
    }

    ctx.restore();
  }

  _drawOrbs(ctx, world) {
    ctx.save();
    for (const orb of world.orbs) {
      const fade = Math.min(1, (orb.maxAge - orb.age) / 1.4);
      const t = orb.trail;
      if (t.length > 1) {
        for (let i = 1; i < t.length; i++) {
          const frac = i / t.length;
          ctx.strokeStyle = orb.color;
          ctx.globalAlpha = frac * frac * 0.55 * fade;
          ctx.lineWidth = Math.max(1.2, orb.radius * 1.45 * frac);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(t[i - 1].x, t[i - 1].y);
          ctx.lineTo(t[i].x, t[i].y);
          ctx.stroke();
        }
      }

      // Luminous orb core
      ctx.globalAlpha = fade;
      ctx.shadowColor = orb.color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = orb.color;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawRipples(ctx) {
    ctx.save();
    for (const r of this.ripples) {
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.65);
      ctx.lineWidth = 2.2 * r.life;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawParticles(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawGhost(ctx, ghost) {
    ctx.save();
    if (ghost.type === 'bar') {
      const color = (INSTRUMENTS[ghost.instrument] || INSTRUMENTS.marimba).color;
      const len = dist(ghost.x1, ghost.y1, ghost.x2, ghost.y2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = 4;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(ghost.x1, ghost.y1);
      ctx.lineTo(ghost.x2, ghost.y2);
      ctx.stroke();
      ctx.setLineDash([]);

      if (len >= 28) {
        const deg = barLengthToDegree(len);
        const note = ghost.instrument === 'percussion'
          ? DRUM_LABELS[deg % 4]
          : this.audio.getNoteInfo(deg, ghost.instrument === 'bass' ? -1 : 0).name;
        ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(note, (ghost.x1 + ghost.x2) / 2, (ghost.y1 + ghost.y2) / 2 - 14);
      }
    } else if (ghost.type === 'emitter') {
      ctx.strokeStyle = '#38bdf8';
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, 19, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ghost.x, ghost.y);
      ctx.lineTo(ghost.x2, ghost.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawSelectionRing(ctx, x, y, r) {
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawLockDot(ctx, x, y) {
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LOCKED', x, y + 6);
    ctx.restore();
  }
}
