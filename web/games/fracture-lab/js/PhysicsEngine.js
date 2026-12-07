// PhysicsEngine: Fixed-60Hz Hybrid 2D Rigid-Body + Destructible Joints +
// Coupled Cellular Automata (Water, Fire, Smoke, Steam) with Object Pooling & Sleeping.

import { getMaterial, CELL_EMPTY, CELL_WATER, CELL_FIRE, CELL_SMOKE, CELL_STEAM } from './MaterialRegistry.js';

export const WORLD_W = 960;
export const WORLD_H = 540;
export const CA_CELL = 6;
export const CA_W = WORLD_W / CA_CELL; // 160
export const CA_H = WORLD_H / CA_CELL; // 90
export const FIXED_DT = 1 / 60;
const PX_PER_METER = 34;

let nextBodyId = 1;
let nextJointId = 1;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// Pre-allocated Object Pool for sparks & fractured micro-debris (zero hot-loop GC)
class ParticlePool {
  constructor(capacity = 220) {
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.items[i] = { active: false, x: 0, y: 0, vx: 0, vy: 0, size: 3, life: 0, decay: 2, color: '#fff' };
    }
    this.cursor = 0;
  }

  clear() {
    for (const p of this.items) p.active = false;
  }

  spawn(x, y, vx, vy, color, size = 3, decay = 2.1) {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    p.active = true;
    p.x = x; p.y = y;
    p.vx = vx; p.vy = vy;
    p.color = color;
    p.size = size;
    p.life = 1;
    p.decay = decay;
  }

  update(dt, gravPx) {
    for (const p of this.items) {
      if (!p.active) continue;
      p.vy += gravPx * 0.45 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.97;
      p.life -= p.decay * dt;
      if (p.life <= 0) p.active = false;
    }
  }
}

export class PhysicsEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.bodies = [];
    this.joints = [];
    this.pool = new ParticlePool(220);

    // Typed-array Cellular Automata grids
    this.ca = new Uint8Array(CA_W * CA_H);
    this.caLife = new Uint8Array(CA_W * CA_H);
    this.solidMask = new Uint8Array(CA_W * CA_H);
    this.caTick = 0;

    // Configurable real-time physics sliders
    this.gravityMps2 = 9.8; // -20 .. +20 m/s^2
    this.timeScale = 1.0;   // 0.1 .. 2.0
    this.elasticity = 0.35; // 0.0 .. 1.0
    this.paused = false;
    this.acc = 0;

    // Active Gravity Tether spring state (set by ToolController)
    this.tether = null; // { body, localX, localY, targetX, targetY }

    // Continuous water emitters (e.g., river levels!)
    this.fluidSources = [];

    // Metrics for scoring
    this.destructionScore = 0;
    this.simTime = 0;
    this.shake = 0;
  }

  reset() {
    this.bodies = [];
    this.joints = [];
    this.fluidSources = [];
    this.tether = null;
    this.pool.clear();
    this.ca.fill(CELL_EMPTY);
    this.caLife.fill(0);
    this.solidMask.fill(0);
    this.destructionScore = 0;
    this.simTime = 0;
    this.shake = 0;
    this.acc = 0;
  }

  clearFluids() {
    this.ca.fill(CELL_EMPTY);
    this.caLife.fill(0);
  }

  wakeAll() {
    for (const b of this.bodies) {
      if (!b.isStatic) {
        b.sleeping = false;
        b.sleepTimer = 0;
      }
    }
  }

  setGravity(g) {
    this.gravityMps2 = clamp(g, -20, 20);
    this.wakeAll();
  }

  addBody({ x, y, w, h, angle = 0, material = 'wood', isStatic = false, isTarget = false, fuseTimer = 0, burning = false }) {
    const mat = getMaterial(isStatic && material === 'stone' ? 'ground' : material);
    const area = (w * h) / 1000;
    const mass = isStatic ? 0 : Math.max(0.5, area * mat.density);
    const inertia = isStatic ? 0 : (mass * (w * w + h * h)) / 12;

    const body = {
      id: nextBodyId++,
      x, y, w, h, angle,
      vx: 0, vy: 0, av: 0,
      mass,
      invMass: isStatic ? 0 : 1 / mass,
      inertia,
      invInertia: isStatic ? 0 : 1 / inertia,
      material,
      mat,
      isStatic: !!isStatic,
      isTarget: !!isTarget || material === 'target',
      integrity: mat.durability,
      maxIntegrity: mat.durability,
      heat: burning ? 90 : 0,
      burning: !!burning,
      fuseTimer,
      sleeping: false,
      sleepTimer: 0,
      destroyed: false,
    };
    this.bodies.push(body);
    return body;
  }

  addJoint(bodyA, bodyB, type = 'weld', worldAx, worldAy, worldBx, worldBy) {
    if (!bodyA || !bodyB || bodyA === bodyB) return null;
    const a1 = this.worldToLocal(bodyA, worldAx, worldAy);
    const a2 = this.worldToLocal(bodyB, worldBx ?? worldAx, worldBy ?? worldAy);
    const restLen = type === 'spring'
      ? Math.max(18, Math.hypot((worldBx ?? worldAx) - worldAx, (worldBy ?? worldAy) - worldAy))
      : 0;
    const joint = {
      id: nextJointId++,
      bodyA,
      bodyB,
      type, // 'weld' | 'hinge' | 'spring'
      localA: a1,
      localB: a2,
      relAngle: bodyB.angle - bodyA.angle,
      restLen,
      breakStress: type === 'weld' ? 240 : 320,
      broken: false,
    };
    bodyA.sleeping = false;
    bodyB.sleeping = false;
    this.joints.push(joint);
    return joint;
  }

  localToWorld(b, lx, ly) {
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    return { x: b.x + lx * c - ly * s, y: b.y + lx * s + ly * c };
  }

  worldToLocal(b, wx, wy) {
    const dx = wx - b.x;
    const dy = wy - b.y;
    const c = Math.cos(-b.angle);
    const s = Math.sin(-b.angle);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }

  bodyAtPoint(wx, wy, pad = 6) {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      if (b.destroyed) continue;
      const loc = this.worldToLocal(b, wx, wy);
      if (Math.abs(loc.x) <= b.w / 2 + pad && Math.abs(loc.y) <= b.h / 2 + pad) {
        return b;
      }
    }
    return null;
  }

  paintElement(wx, wy, elemType, radiusCells = 2) {
    const cx = Math.floor(wx / CA_CELL);
    const cy = Math.floor(wy / CA_CELL);
    for (let dy = -radiusCells; dy <= radiusCells; dy++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        if (dx * dx + dy * dy > radiusCells * radiusCells + 1) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 1 || x >= CA_W - 1 || y < 1 || y >= CA_H - 1) continue;
        const idx = y * CA_W + x;
        if (this.solidMask[idx]) continue;
        if (elemType === 'water') {
          this.ca[idx] = CELL_WATER;
          this.caLife[idx] = 255;
        } else if (elemType === 'fire') {
          this.ca[idx] = CELL_FIRE;
          this.caLife[idx] = 35 + Math.floor(Math.random() * 28);
        }
      }
    }
    // Direct fire contact ignites wood / heats metal / triggers explosives
    if (elemType === 'fire') {
      const b = this.bodyAtPoint(wx, wy, 14);
      if (b && !b.isStatic) {
        b.heat = Math.min(120, b.heat + 22);
        b.sleeping = false;
        if (b.mat.flammability > 0.4 && b.heat >= 45) b.burning = true;
      }
    } else if (elemType === 'water') {
      const b = this.bodyAtPoint(wx, wy, 14);
      if (b && b.burning) {
        b.burning = false;
        b.heat = Math.max(0, b.heat - 35);
      }
    }
  }

  // Cutter / Drill tool: sever intersecting joints or slice beams in half!
  cutSegment(x1, y1, x2, y2) {
    let didCut = false;

    // 1. Cut joints intersecting the laser line
    for (let i = this.joints.length - 1; i >= 0; i--) {
      const j = this.joints[i];
      const pa = this.localToWorld(j.bodyA, j.localA.x, j.localA.y);
      const pb = this.localToWorld(j.bodyB, j.localB.x, j.localB.y);
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2;
      if (this._ptSegDist(mx, my, x1, y1, x2, y2) < 16) {
        j.bodyA.sleeping = false;
        j.bodyB.sleeping = false;
        this.joints.splice(i, 1);
        this._spawnSparks(mx, my, '#38bdf8', 8);
        didCut = true;
      }
    }

    // 2. Slice long wood/stone/metal beams in half if cut near middle
    const toSplit = [];
    for (const b of this.bodies) {
      if (b.isStatic || b.isTarget || b.destroyed) continue;
      if (Math.max(b.w, b.h) < 52) continue;
      if (this._ptSegDist(b.x, b.y, x1, y1, x2, y2) < Math.min(b.w, b.h) * 0.65 + 8) {
        toSplit.push(b);
      }
    }

    for (const b of toSplit) {
      this._splitBody(b);
      didCut = true;
    }

    if (didCut) {
      this.destructionScore += 60;
      this.wakeAll();
      if (this.callbacks.onSnap) this.callbacks.onSnap(false);
    }
    return didCut;
  }

  _splitBody(b) {
    if (b.destroyed) return;
    b.destroyed = true;
    // Drop joints attached to original beam
    this.joints = this.joints.filter((j) => j.bodyA !== b && j.bodyB !== b);
    const horizontal = b.w >= b.h;
    const nw = horizontal ? b.w * 0.46 : b.w;
    const nh = horizontal ? b.h : b.h * 0.46;
    const offset = (horizontal ? b.w : b.h) * 0.25;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    const dx = horizontal ? c * offset : -s * offset;
    const dy = horizontal ? s * offset : c * offset;

    for (const dir of [-1, 1]) {
      const piece = this.addBody({
        x: b.x + dx * dir,
        y: b.y + dy * dir,
        w: nw,
        h: nh,
        angle: b.angle,
        material: b.material,
        burning: b.burning,
      });
      piece.vx = b.vx + dir * 24;
      piece.vy = b.vy - 12;
      piece.integrity = b.integrity * 0.8;
    }
    this._spawnSparks(b.x, b.y, b.mat.stroke, 12);
    this.bodies = this.bodies.filter((x) => !x.destroyed);
  }

  detonate(ex, ey, radius = 148, power = 520) {
    this.shake = Math.max(this.shake, 14);
    this.destructionScore += 220;
    this.wakeAll();

    // Break nearby structural joints
    for (let i = this.joints.length - 1; i >= 0; i--) {
      const j = this.joints[i];
      const pa = this.localToWorld(j.bodyA, j.localA.x, j.localA.y);
      if (Math.hypot(pa.x - ex, pa.y - ey) < radius * 0.92) {
        this.joints.splice(i, 1);
      }
    }

    // Apply radial impulse, shatter stone, ignite wood, chain-detonate explosives
    const chainBombs = [];
    const shatterList = [];
    for (const b of this.bodies) {
      if (b.isStatic || b.destroyed) continue;
      const dx = b.x - ex;
      const dy = b.y - ey;
      const d = Math.hypot(dx, dy) || 1;
      if (d > radius) continue;
      const falloff = 1 - d / radius;
      const impulse = power * falloff;
      b.vx += (dx / d) * impulse * Math.min(1.5, b.invMass * 1.6);
      b.vy += (dy / d) * impulse * Math.min(1.5, b.invMass * 1.6) - 90 * falloff;
      b.av += (Math.random() - 0.5) * 6 * falloff;
      b.heat = Math.min(120, b.heat + 85 * falloff);
      b.integrity -= 130 * falloff;

      if (b.material === 'explosive' && d < radius * 0.85) {
        chainBombs.push(b);
      } else if (b.material === 'wood' && falloff > 0.25) {
        b.burning = true;
      } else if (b.material === 'stone' && b.integrity <= 0) {
        shatterList.push(b);
      }
    }

    for (const st of shatterList) this._shatterBody(st);
    for (const cb of chainBombs) {
      if (!cb.destroyed) {
        cb.destroyed = true;
        this.detonate(cb.x, cb.y, radius * 0.9, power * 0.9);
      }
    }

    // Blast fire & smoke into the cellular automata layer
    this.paintElement(ex, ey, 'fire', 5);
    this._spawnSparks(ex, ey, '#fb923c', 26);
    this._spawnSparks(ex, ey, '#fde047', 16);
    this.bodies = this.bodies.filter((x) => !x.destroyed);

    if (this.callbacks.onExplosion) this.callbacks.onExplosion(ex, ey);
  }

  _shatterBody(b) {
    if (b.destroyed || b.isTarget) return;
    b.destroyed = true;
    this.joints = this.joints.filter((j) => j.bodyA !== b && j.bodyB !== b);
    this.destructionScore += 110;
    this._spawnSparks(b.x, b.y, b.mat.stroke, 14);
    // Spawn 2 small debris chunks if body was large enough
    if (b.w * b.h > 900 && this.bodies.length < 48) {
      for (const dir of [-1, 1]) {
        const chunk = this.addBody({
          x: b.x + dir * 10,
          y: b.y - 4,
          w: Math.max(16, b.w * 0.38),
          h: Math.max(14, b.h * 0.42),
          angle: b.angle + dir * 0.3,
          material: b.material,
        });
        chunk.vx = b.vx + dir * (60 + Math.random() * 80);
        chunk.vy = b.vy - 60 - Math.random() * 60;
        chunk.integrity = 45;
      }
    }
    if (this.callbacks.onSnap) this.callbacks.onSnap(b.material === 'stone');
  }

  _spawnSparks(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 55 + Math.random() * 210;
      this.pool.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, color, 2.5 + Math.random() * 2.5, 1.5 + Math.random() * 1.4);
    }
  }

  // Decoupled fixed 60 Hz step driver
  update(frameDt) {
    const clamped = Math.min(0.05, Math.max(0, frameDt));
    if (this.shake > 0) this.shake = Math.max(0, this.shake - clamped * 28);
    if (this.paused) return;

    this.acc += clamped * this.timeScale;
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < 4) {
      this._fixedStep(FIXED_DT);
      this.acc -= FIXED_DT;
      steps++;
    }
  }

  _fixedStep(dt) {
    this.simTime += dt;
    const gravPx = this.gravityMps2 * PX_PER_METER;

    // 1. Emit continuous fluid sources (e.g., river levels)
    for (const src of this.fluidSources) {
      this.paintElement(src.x, src.y, src.type, src.radius || 2);
    }

    // 2. Rasterize rigid bodies into cellular automata solidMask + couple water/fire/heat
    this._updateSolidMaskAndCoupling(dt, gravPx);

    // 3. Step cellular automata (Water, Fire, Smoke, Steam)
    this._stepCellularAutomata();

    // 4. Integrate rigid-body velocities & thermal/burn/fuse timers
    const toExplode = [];
    for (const b of this.bodies) {
      if (b.isStatic || b.destroyed) continue;

      if (b.fuseTimer > 0) {
        b.fuseTimer -= dt;
        b.sleeping = false;
        if (b.fuseTimer <= 0) {
          b.destroyed = true;
          toExplode.push({ x: b.x, y: b.y });
          continue;
        }
      }

      // Burning wood emits fire/smoke & loses structural integrity until it snaps!
      if (b.burning) {
        b.sleeping = false;
        b.integrity -= 15 * dt;
        if (Math.random() < 0.45) {
          this.paintElement(b.x + (Math.random() - 0.5) * b.w * 0.7, b.y - b.h * 0.4, 'fire', 1);
        }
        if (b.integrity < b.maxIntegrity * 0.3) {
          // Break weakened wooden joints under load!
          this.joints = this.joints.filter((j) => j.bodyA !== b && j.bodyB !== b);
        }
        if (b.integrity <= 0) {
          this._shatterBody(b);
          continue;
        }
      } else if (b.heat > 0) {
        b.heat = Math.max(0, b.heat - 7 * dt);
      }

      if (b.material === 'explosive' && b.heat >= 58) {
        b.destroyed = true;
        toExplode.push({ x: b.x, y: b.y });
        continue;
      }

      if (b.sleeping) continue;

      b.vy += gravPx * dt;

      // Gravity Tether interactive spring
      if (this.tether && this.tether.body === b) {
        const p = this.localToWorld(b, this.tether.localX, this.tether.localY);
        const dx = this.tether.targetX - p.x;
        const dy = this.tether.targetY - p.y;
        const fx = dx * 22 - b.vx * 2.4;
        const fy = dy * 22 - b.vy * 2.4;
        b.vx += fx * dt;
        b.vy += fy * dt;
        const rx = p.x - b.x;
        const ry = p.y - b.y;
        b.av += ((rx * fy - ry * fx) * 0.0025 - b.av * 3.5) * dt;
      }

      // Mild air damping
      b.vx *= 0.996;
      b.vy *= 0.996;
      b.av *= 0.988;

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.av * dt;

      // World boundary floor/walls
      const halfSpan = Math.hypot(b.w, b.h) * 0.42;
      if (b.x < halfSpan) { b.x = halfSpan; b.vx = Math.abs(b.vx) * this.elasticity; }
      if (b.x > WORLD_W - halfSpan) { b.x = WORLD_W - halfSpan; b.vx = -Math.abs(b.vx) * this.elasticity; }
      if (b.y > WORLD_H - 12 - b.h / 2) {
        b.y = WORLD_H - 12 - b.h / 2;
        if (b.vy > 0) b.vy = -b.vy * this.elasticity * 0.5;
        b.vx *= 0.85;
        b.av *= 0.85;
      }
      if (b.y < 14) { b.y = 14; if (b.vy < 0) b.vy = Math.abs(b.vy) * 0.4; }
    }

    for (const ex of toExplode) {
      this.detonate(ex.x, ex.y);
    }

    // 5. Heat conduction across metal joints + Iterative Contact & Joint Solver (4 passes)
    for (const j of this.joints) {
      if (j.bodyA.mat.conductivity > 0.5 || j.bodyB.mat.conductivity > 0.5) {
        const diff = (j.bodyA.heat - j.bodyB.heat) * 0.14;
        j.bodyA.heat -= diff;
        j.bodyB.heat += diff;
        if (j.bodyA.mat.flammability > 0.4 && j.bodyA.heat > 50) j.bodyA.burning = true;
        if (j.bodyB.mat.flammability > 0.4 && j.bodyB.heat > 50) j.bodyB.burning = true;
      }
    }

    for (let iter = 0; iter < 4; iter++) {
      this._solveJoints(dt, iter === 0);
      this._solveCollisions(iter === 0);
    }

    // 6. Update sleeping states for resting bodies
    for (const b of this.bodies) {
      if (b.isStatic || b.destroyed || b.burning || b.fuseTimer > 0) continue;
      if (this.tether && this.tether.body === b) {
        b.sleeping = false;
        b.sleepTimer = 0;
        continue;
      }
      if (Math.hypot(b.vx, b.vy) < 10 && Math.abs(b.av) < 0.08) {
        b.sleepTimer += dt;
        if (b.sleepTimer > 0.6) {
          b.sleeping = true;
          b.vx = 0; b.vy = 0; b.av = 0;
        }
      } else {
        b.sleepTimer = 0;
        b.sleeping = false;
      }
    }

    this.bodies = this.bodies.filter((x) => !x.destroyed);
    this.joints = this.joints.filter((j) => !j.broken && !j.bodyA.destroyed && !j.bodyB.destroyed);
    this.pool.update(dt, gravPx);
  }

  _updateSolidMaskAndCoupling(dt, gravPx) {
    this.solidMask.fill(0);
    for (const b of this.bodies) {
      if (b.destroyed) continue;
      const boundR = Math.hypot(b.w, b.h) * 0.5;
      const minX = clamp(Math.floor((b.x - boundR) / CA_CELL), 0, CA_W - 1);
      const maxX = clamp(Math.ceil((b.x + boundR) / CA_CELL), 0, CA_W - 1);
      const minY = clamp(Math.floor((b.y - boundR) / CA_CELL), 0, CA_H - 1);
      const maxY = clamp(Math.ceil((b.y + boundR) / CA_CELL), 0, CA_H - 1);

      let waterHits = 0;
      let fireHits = 0;
      const hw = b.w * 0.5;
      const hh = b.h * 0.5;
      const cos = Math.cos(-b.angle);
      const sin = Math.sin(-b.angle);

      for (let cy = minY; cy <= maxY; cy++) {
        const wy = cy * CA_CELL + CA_CELL * 0.5 - b.y;
        for (let cx = minX; cx <= maxX; cx++) {
          const wx = cx * CA_CELL + CA_CELL * 0.5 - b.x;
          const lx = wx * cos - wy * sin;
          const ly = wx * sin + wy * cos;
          if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
            const idx = cy * CA_W + cx;
            const prevCell = this.ca[idx];
            if (prevCell === CELL_WATER) {
              waterHits++;
              // Displace water slightly upward so solids don't destroy water volume
              if (cy > 1 && this.ca[(cy - 1) * CA_W + cx] === CELL_EMPTY) {
                this.ca[(cy - 1) * CA_W + cx] = CELL_WATER;
              }
              this.ca[idx] = CELL_EMPTY;
            } else if (prevCell === CELL_FIRE) {
              fireHits++;
            }
            this.solidMask[idx] = 1;
          }
        }
      }

      if (!b.isStatic) {
        if (waterHits > 0) {
          // Buoyancy + water drag + fire extinguishing into steam!
          const buoy = (1.15 / Math.max(0.4, b.mat.density)) * Math.min(1.6, waterHits * 0.14);
          b.vy -= gravPx * buoy * dt;
          b.vx *= 0.94;
          b.vy *= 0.94;
          b.av *= 0.92;
          b.sleeping = false;
          if (b.burning) {
            b.burning = false;
            b.heat = 0;
            const sx = clamp(Math.floor(b.x / CA_CELL), 1, CA_W - 2);
            const sy = clamp(Math.floor((b.y - b.h * 0.5) / CA_CELL), 1, CA_H - 2);
            this.ca[sy * CA_W + sx] = CELL_STEAM;
            this.caLife[sy * CA_W + sx] = 45;
          }
        }
        if (fireHits > 0) {
          b.heat = Math.min(120, b.heat + fireHits * 45 * dt);
          b.sleeping = false;
          if (b.mat.flammability > 0.4 && b.heat >= 40) b.burning = true;
        }
      }
    }
  }

  _stepCellularAutomata() {
    this.caTick++;
    const leftToRight = (this.caTick & 1) === 0;
    const gravDown = this.gravityMps2 >= 0;
    const ca = this.ca;
    const life = this.caLife;
    const solid = this.solidMask;

    const tryMove = (from, to) => {
      if (solid[to] || ca[to] !== CELL_EMPTY) return false;
      ca[to] = ca[from];
      life[to] = life[from];
      ca[from] = CELL_EMPTY;
      life[from] = 0;
      return true;
    };

    // Bottom-to-top pass for falling Water (flipped if negative gravity!)
    for (let stepY = 0; stepY < CA_H; stepY++) {
      const y = gravDown ? (CA_H - 2 - stepY) : (1 + stepY);
      if (y < 1 || y >= CA_H - 1) continue;
      const dy = gravDown ? 1 : -1;

      for (let stepX = 0; stepX < CA_W - 2; stepX++) {
        const x = leftToRight ? (1 + stepX) : (CA_W - 2 - stepX);
        const idx = y * CA_W + x;
        const cell = ca[idx];
        if (cell !== CELL_WATER) continue;

        const below = (y + dy) * CA_W + x;
        // Water extinguishes fire into steam!
        if (ca[below] === CELL_FIRE) {
          ca[below] = CELL_STEAM;
          life[below] = 40;
          continue;
        }
        if (tryMove(idx, below)) continue;
        const dir = ((x + y + this.caTick) & 1) ? 1 : -1;
        if (tryMove(idx, (y + dy) * CA_W + (x + dir))) continue;
        if (tryMove(idx, (y + dy) * CA_W + (x - dir))) continue;
        if (tryMove(idx, y * CA_W + (x + dir))) continue;
        tryMove(idx, y * CA_W + (x - dir));
      }
    }

    // Top-to-bottom pass for rising Fire, Smoke, Steam
    for (let y = 1; y < CA_H - 1; y++) {
      for (let x = 1; x < CA_W - 1; x++) {
        const idx = y * CA_W + x;
        const cell = ca[idx];
        if (cell !== CELL_FIRE && cell !== CELL_SMOKE && cell !== CELL_STEAM) continue;

        if (life[idx] <= 1) {
          if (cell === CELL_FIRE && Math.random() < 0.35) {
            ca[idx] = CELL_SMOKE;
            life[idx] = 28 + Math.floor(Math.random() * 20);
          } else {
            ca[idx] = CELL_EMPTY;
            life[idx] = 0;
          }
          continue;
        }
        life[idx]--;

        const up = (y - 1) * CA_W + x;
        if (cell === CELL_FIRE && ca[up] === CELL_WATER) {
          ca[idx] = CELL_STEAM;
          life[idx] = 36;
          continue;
        }
        const drift = Math.floor(Math.random() * 3) - 1;
        if (!tryMove(idx, (y - 1) * CA_W + clamp(x + drift, 1, CA_W - 2))) {
          tryMove(idx, up);
        }
      }
    }
  }

  _solveJoints(dt, checkBreak) {
    for (const j of this.joints) {
      if (j.broken) continue;
      const a = j.bodyA;
      const b = j.bodyB;
      if (a.sleeping && b.sleeping) continue;

      const pa = this.localToWorld(a, j.localA.x, j.localA.y);
      const pb = this.localToWorld(b, j.localB.x, j.localB.y);
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const d = Math.hypot(dx, dy);

      if (j.type === 'spring') {
        if (d > 1e-3) {
          const stretch = d - j.restLen;
          const f = stretch * 14;
          const fx = (dx / d) * f;
          const fy = (dy / d) * f;
          if (!a.isStatic) { a.vx += fx * a.invMass * dt; a.vy += fy * a.invMass * dt; }
          if (!b.isStatic) { b.vx -= fx * b.invMass * dt; b.vy -= fy * b.invMass * dt; }
        }
        continue;
      }

      // Weld or Hinge positional constraint
      if (checkBreak && d > 26) {
        j.broken = true;
        this.destructionScore += 35;
        if (this.callbacks.onSnap) this.callbacks.onSnap(false);
        continue;
      }

      const invSum = a.invMass + b.invMass;
      if (invSum <= 0) continue;
      const corr = 0.42;
      if (!a.isStatic) {
        a.x += dx * (a.invMass / invSum) * corr;
        a.y += dy * (a.invMass / invSum) * corr;
        a.vx += dx * (a.invMass / invSum) * 4.5;
        a.vy += dy * (a.invMass / invSum) * 4.5;
      }
      if (!b.isStatic) {
        b.x -= dx * (b.invMass / invSum) * corr;
        b.y -= dy * (b.invMass / invSum) * corr;
        b.vx -= dx * (b.invMass / invSum) * 4.5;
        b.vy -= dy * (b.invMass / invSum) * 4.5;
      }

      if (j.type === 'weld') {
        const angErr = (b.angle - a.angle) - j.relAngle;
        const iSum = a.invInertia + b.invInertia;
        if (iSum > 0) {
          if (!a.isStatic) { a.angle += angErr * (a.invInertia / iSum) * 0.45; a.av *= 0.85; }
          if (!b.isStatic) { b.angle -= angErr * (b.invInertia / iSum) * 0.45; b.av *= 0.85; }
        }
      }
    }
  }

  _getCorners(b) {
    const hw = b.w * 0.5;
    const hh = b.h * 0.5;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    return [
      { x: b.x + (-hw * c - -hh * s), y: b.y + (-hw * s + -hh * c) },
      { x: b.x + (hw * c - -hh * s), y: b.y + (hw * s + -hh * c) },
      { x: b.x + (hw * c - hh * s), y: b.y + (hw * s + hh * c) },
      { x: b.x + (-hw * c - hh * s), y: b.y + (-hw * s + hh * c) },
    ];
  }

  _satOBB(a, b) {
    const cA = this._getCorners(a);
    const cB = this._getCorners(b);
    const axes = [
      { x: Math.cos(a.angle), y: Math.sin(a.angle) },
      { x: -Math.sin(a.angle), y: Math.cos(a.angle) },
      { x: Math.cos(b.angle), y: Math.sin(b.angle) },
      { x: -Math.sin(b.angle), y: Math.cos(b.angle) },
    ];

    let minOverlap = Infinity;
    let bestAxis = null;

    for (const ax of axes) {
      let minA = Infinity, maxA = -Infinity;
      for (const p of cA) {
        const proj = p.x * ax.x + p.y * ax.y;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      let minB = Infinity, maxB = -Infinity;
      for (const p of cB) {
        const proj = p.x * ax.x + p.y * ax.y;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return null;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        bestAxis = ax;
      }
    }

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    let nx = bestAxis.x;
    let ny = bestAxis.y;
    if (dx * nx + dy * ny < 0) { nx = -nx; ny = -ny; }
    return { nx, ny, depth: minOverlap };
  }

  _solveCollisions(checkDamage) {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const a = this.bodies[i];
      if (a.destroyed) continue;
      for (let j = i + 1; j < n; j++) {
        const b = this.bodies[j];
        if (b.destroyed) continue;
        if (a.isStatic && b.isStatic) continue;
        if ((a.sleeping || a.isStatic) && (b.sleeping || b.isStatic)) continue;

        // Broad-phase circle check
        const maxR = (Math.hypot(a.w, a.h) + Math.hypot(b.w, b.h)) * 0.52;
        if (Math.abs(a.x - b.x) > maxR || Math.abs(a.y - b.y) > maxR) continue;

        const m = this._satOBB(a, b);
        if (!m) continue;

        const invSum = a.invMass + b.invMass;
        if (invSum <= 0) continue;

        // Wake resting neighbor if hit hard
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relNorm = rvx * m.nx + rvy * m.ny;
        if (Math.abs(relNorm) > 18) {
          if (!a.isStatic) { a.sleeping = false; a.sleepTimer = 0; }
          if (!b.isStatic) { b.sleeping = false; b.sleepTimer = 0; }
        }

        // Positional correction (with slop)
        const corr = (Math.max(0, m.depth - 0.35) / invSum) * 0.65;
        if (!a.isStatic) { a.x -= m.nx * corr * a.invMass; a.y -= m.ny * corr * a.invMass; }
        if (!b.isStatic) { b.x += m.nx * corr * b.invMass; b.y += m.ny * corr * b.invMass; }

        if (relNorm < 0) {
          const e = Math.min(1, ((a.mat.restitution + b.mat.restitution) * 0.5) * (0.4 + this.elasticity * 1.4));
          const jImp = (-(1 + e) * relNorm) / invSum;
          const ix = jImp * m.nx;
          const iy = jImp * m.ny;
          if (!a.isStatic) { a.vx -= ix * a.invMass; a.vy -= iy * a.invMass; }
          if (!b.isStatic) { b.vx += ix * b.invMass; b.vy += iy * b.invMass; }

          // Tangent Coulomb friction + gentle angular torque
          const tx = -m.ny;
          const ty = m.nx;
          const relTan = rvx * tx + rvy * ty;
          const mu = Math.sqrt(a.mat.friction * b.mat.friction);
          const jt = clamp(-relTan / invSum, -jImp * mu, jImp * mu);
          if (!a.isStatic) { a.vx -= jt * tx * a.invMass; a.vy -= jt * ty * a.invMass; a.av += jt * 0.0005; }
          if (!b.isStatic) { b.vx += jt * tx * b.invMass; b.vy += jt * ty * b.invMass; b.av -= jt * 0.0005; }

          // Thermal contact transfer (fire/heat across metal or wood!)
          if (Math.abs(a.heat - b.heat) > 5) {
            const cond = Math.max(a.mat.conductivity, b.mat.conductivity) * 0.12;
            const dH = (a.heat - b.heat) * cond;
            a.heat -= dH;
            b.heat += dH;
          }

          // High-impact shatter / explosive detonation!
          if (checkDamage) {
            const impactSpeed = -relNorm;
            if (!a.isStatic && impactSpeed > a.mat.shatterThreshold) {
              if (a.material === 'explosive') { a.destroyed = true; this.detonate(a.x, a.y); }
              else this._shatterBody(a);
            }
            if (!b.isStatic && impactSpeed > b.mat.shatterThreshold) {
              if (b.material === 'explosive') { b.destroyed = true; this.detonate(b.x, b.y); }
              else this._shatterBody(b);
            }
          }
        }
      }
    }
  }

  _ptSegDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-5) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
}
