// Cyber Chess — Bespoke Neon Geometric Piece Renderer with Offscreen Sprite Caching.
// Zero per-frame shadowBlur; razor-sharp classic chess silhouettes in cyberpunk neon styling.

import { P, N, B, R, Q, K } from './engine.js';

const PALETTES = {
  white: {
    fill: '#0b2239',
    inner: '#153b5e',
    stroke: '#7dd3fc',
    glow: 'rgba(56, 189, 248, 0.34)',
    accent: '#e0f2fe',
    core: '#38bdf8',
  },
  black: {
    fill: '#23081a',
    inner: '#3f0e2c',
    stroke: '#fb7185',
    glow: 'rgba(244, 63, 94, 0.34)',
    accent: '#fde047',
    core: '#f43f5e',
  },
};

export function drawPieceVector(ctx, pc, size) {
  if (!pc) return;
  const pal = pc > 0 ? PALETTES.white : PALETTES.black;
  const type = Math.abs(pc);

  ctx.save();
  // Normalize drawing onto 100x100 virtual canvas
  const scale = size / 100;
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const drawShape = () => {
    ctx.beginPath();
    if (type === P) {
      // Base
      ctx.moveTo(26, 86);
      ctx.lineTo(74, 86);
      ctx.lineTo(70, 76);
      ctx.lineTo(59, 68);
      ctx.lineTo(57, 48);
      ctx.lineTo(64, 44);
      ctx.lineTo(56, 39);
      ctx.arc(50, 27, 13, 0.55, Math.PI - 0.55, true);
      ctx.lineTo(36, 44);
      ctx.lineTo(43, 48);
      ctx.lineTo(41, 68);
      ctx.lineTo(30, 76);
      ctx.closePath();
    } else if (type === R) {
      // Heavy armored fortress tower with 3 battlements
      ctx.moveTo(22, 86);
      ctx.lineTo(78, 86);
      ctx.lineTo(74, 74);
      ctx.lineTo(66, 68);
      ctx.lineTo(66, 36);
      ctx.lineTo(74, 30);
      ctx.lineTo(74, 16);
      ctx.lineTo(62, 16);
      ctx.lineTo(62, 24);
      ctx.lineTo(56, 24);
      ctx.lineTo(56, 16);
      ctx.lineTo(44, 16);
      ctx.lineTo(44, 24);
      ctx.lineTo(38, 24);
      ctx.lineTo(38, 16);
      ctx.lineTo(26, 16);
      ctx.lineTo(26, 30);
      ctx.lineTo(34, 36);
      ctx.lineTo(34, 68);
      ctx.lineTo(26, 74);
      ctx.closePath();
    } else if (type === N) {
      // Angular Cyber Charger Horse Silhouette
      ctx.moveTo(22, 86);
      ctx.lineTo(78, 86);
      ctx.lineTo(75, 74);
      ctx.lineTo(68, 66);
      ctx.lineTo(73, 42);
      ctx.lineTo(66, 22);
      ctx.lineTo(54, 14);
      ctx.lineTo(48, 21);
      ctx.lineTo(40, 15);
      ctx.lineTo(38, 25);
      ctx.lineTo(22, 42);
      ctx.lineTo(26, 51);
      ctx.lineTo(39, 47);
      ctx.lineTo(48, 44);
      ctx.lineTo(42, 56);
      ctx.lineTo(31, 68);
      ctx.lineTo(25, 74);
      ctx.closePath();
    } else if (type === B) {
      // Tall pointed Cyber-Mitre with apex orb
      ctx.moveTo(24, 86);
      ctx.lineTo(76, 86);
      ctx.lineTo(72, 75);
      ctx.lineTo(60, 68);
      ctx.lineTo(65, 48);
      ctx.quadraticCurveTo(66, 30, 50, 19);
      ctx.quadraticCurveTo(34, 30, 35, 48);
      ctx.lineTo(40, 68);
      ctx.lineTo(28, 75);
      ctx.closePath();
    } else if (type === Q) {
      // Sweeping 5-Spire Laser Crown
      ctx.moveTo(22, 86);
      ctx.lineTo(78, 86);
      ctx.lineTo(73, 74);
      ctx.lineTo(67, 66);
      ctx.lineTo(80, 28);
      ctx.lineTo(64, 46);
      ctx.lineTo(63, 21);
      ctx.lineTo(54, 44);
      ctx.lineTo(50, 17);
      ctx.lineTo(46, 44);
      ctx.lineTo(37, 21);
      ctx.lineTo(36, 46);
      ctx.lineTo(20, 28);
      ctx.lineTo(33, 66);
      ctx.lineTo(27, 74);
      ctx.closePath();
    } else if (type === K) {
      // Grand Cyber Sovereign Crown + Pedestal
      ctx.moveTo(22, 86);
      ctx.lineTo(78, 86);
      ctx.lineTo(73, 74);
      ctx.lineTo(66, 66);
      ctx.lineTo(76, 40);
      ctx.quadraticCurveTo(76, 27, 62, 28);
      ctx.lineTo(54, 38);
      ctx.lineTo(50, 29);
      ctx.lineTo(46, 38);
      ctx.lineTo(38, 28);
      ctx.quadraticCurveTo(24, 27, 24, 40);
      ctx.lineTo(34, 66);
      ctx.lineTo(27, 74);
      ctx.closePath();
    }
  };

  // Soft outer aura pass (replaces expensive shadowBlur)
  drawShape();
  ctx.strokeStyle = pal.glow;
  ctx.lineWidth = 10;
  ctx.stroke();

  // Main chassis fill & razor outline
  drawShape();
  ctx.fillStyle = pal.fill;
  ctx.fill();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 3.8;
  ctx.stroke();

  // Inner cyber-circuit details & glowing visor accents
  ctx.strokeStyle = pal.accent;
  ctx.fillStyle = pal.accent;

  if (type === P) {
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(35, 76); ctx.lineTo(65, 76);
    ctx.stroke();
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.arc(50, 27, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === R) {
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(34, 36); ctx.lineTo(66, 36);
    ctx.moveTo(34, 68); ctx.lineTo(66, 68);
    ctx.stroke();
    // Vertical energy core slit
    ctx.fillStyle = pal.core;
    ctx.fillRect(46.5, 43, 7, 19);
  } else if (type === N) {
    // Glowing optical visor & mane circuit line
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.moveTo(34, 34); ctx.lineTo(44, 30); ctx.lineTo(41, 36); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.core;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(61, 25); ctx.lineTo(66, 44); ctx.lineTo(61, 63);
    ctx.moveTo(32, 76); ctx.lineTo(68, 76);
    ctx.stroke();
  } else if (type === B) {
    // Apex beacon orb
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(50, 14, 5, 0, Math.PI * 2);
    ctx.fill();
    // Classic diagonal mitre slash in neon plasma
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(43, 47); ctx.lineTo(58, 33);
    ctx.stroke();
    ctx.strokeStyle = pal.core;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(34, 75); ctx.lineTo(66, 75);
    ctx.stroke();
  } else if (type === Q) {
    // Glowing crown tips
    const tips = [[20, 26], [37, 19], [50, 15], [63, 19], [80, 26]];
    for (const [tx, ty] of tips) {
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Center core diamond
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.moveTo(50, 50); ctx.lineTo(57, 58); ctx.lineTo(50, 66); ctx.lineTo(43, 58); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(33, 74); ctx.lineTo(67, 74);
    ctx.stroke();
  } else if (type === K) {
    // Glowing royal cross beacon at top
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(50, 8); ctx.lineTo(50, 27);
    ctx.moveTo(41, 16); ctx.lineTo(59, 16);
    ctx.stroke();

    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(50, 8); ctx.lineTo(50, 27);
    ctx.moveTo(41, 16); ctx.lineTo(59, 16);
    ctx.stroke();

    // Inner core chevron
    ctx.strokeStyle = pal.core;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(35, 58); ctx.lineTo(50, 48); ctx.lineTo(65, 58);
    ctx.moveTo(33, 74); ctx.lineTo(67, 74);
    ctx.stroke();
  }

  ctx.restore();
}

export class PieceSpriteCache {
  constructor() {
    this.size = 0;
    this.sprites = new Map();
  }

  ensureSize(pxSize) {
    const target = Math.max(24, Math.round(pxSize));
    if (Math.abs(target - this.size) < 2 && this.sprites.size > 0) return;
    this.size = target;
    this.sprites.clear();
    const codes = [P, N, B, R, Q, K, -P, -N, -B, -R, -Q, -K];
    for (const pc of codes) {
      const c = document.createElement('canvas');
      c.width = target;
      c.height = target;
      const g = c.getContext('2d');
      drawPieceVector(g, pc, target);
      this.sprites.set(pc, c);
    }
  }

  get(pc) {
    return this.sprites.get(pc) || null;
  }
}
