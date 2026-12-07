// Fixed-timestep 2D orbital physics & contraption engine for Orbital Synth.

import { barLengthToDegree, INSTRUMENTS } from './audio.js';

export const WORLD_W = 1200;
export const WORLD_H = 740;
export const FIXED_DT = 1 / 120;
export const MAX_ORBS = 52;
export const GRAVITY_G = 140;
export const GRAVITY_SOFTENING = 42;

let nextUid = 1;
export function makeId(prefix = 'el') {
  return `${prefix}_${nextUid++}_${Math.random().toString(36).slice(2, 6)}`;
}

export const PORTAL_COLORS = {
  A: '#22d3ee',
  B: '#f472b6',
  C: '#facc15',
  D: '#a78bfa',
};

export const DRUM_LABELS = ['KICK', 'SNR', 'HAT', 'TOM'];

export function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function pointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { x: x1, y: y1, t: 0, dist: Math.hypot(px - x1, py - y1) };
  }
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return { x: cx, y: cy, t, dist: Math.hypot(px - cx, py - cy) };
}

export class OrbitalWorld {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.elements = [];
    this.orbs = [];
    this.bpm = 116;
    this.worldGravity = 220; // px/s^2 downward; 0 = pure zero-G space
    this.wallBounce = false;
    this.playing = true;
    this.simTime = 0;
    this.beatTime = 0;
    this.accumulator = 0;

    // Puzzle state
    this.mode = 'sandbox'; // 'sandbox' | 'puzzle'
    this.puzzleSolved = false;
    this.puzzleWrongFlash = 0;
  }

  clearOrbs() {
    this.orbs = [];
    for (const el of this.elements) {
      if (el.type === 'chime') {
        el.hit = false;
        el.hitTimer = 0;
      }
      if (el.type === 'emitter') {
        el._lastBeatIndex = -1;
      }
    }
    this.puzzleSolved = false;
  }

  clearAll() {
    this.elements = [];
    this.orbs = [];
    this.simTime = 0;
    this.beatTime = 0;
    this.puzzleSolved = false;
  }

  addElement(spec) {
    const el = this._normalizeElement(spec);
    this.elements.push(el);
    return el;
  }

  removeElement(id) {
    const idx = this.elements.findIndex((e) => e.id === id);
    if (idx !== -1) {
      const [removed] = this.elements.splice(idx, 1);
      return removed;
    }
    return null;
  }

  getElement(id) {
    return this.elements.find((e) => e.id === id) || null;
  }

  _normalizeElement(raw) {
    const id = raw.id || makeId(raw.type || 'el');
    const base = {
      id,
      type: raw.type,
      locked: !!raw.locked,
      pulse: 0,
    };

    switch (raw.type) {
      case 'emitter':
        return {
          ...base,
          x: raw.x ?? 200,
          y: raw.y ?? 200,
          angle: raw.angle ?? 0,
          speed: raw.speed ?? 320,
          rateBeats: raw.rateBeats ?? 2,
          phaseBeats: raw.phaseBeats ?? 0,
          orbLife: raw.orbLife ?? 16,
          color: raw.color || '#38bdf8',
          _lastBeatIndex: -1,
        };

      case 'bar': {
        const x1 = raw.x1 ?? 300;
        const y1 = raw.y1 ?? 400;
        const x2 = raw.x2 ?? 460;
        const y2 = raw.y2 ?? 420;
        const autoPitch = raw.autoPitch !== false;
        const len = dist(x1, y1, x2, y2);
        return {
          ...base,
          x1,
          y1,
          x2,
          y2,
          instrument: raw.instrument || 'marimba',
          autoPitch,
          degree: autoPitch ? barLengthToDegree(len) : (raw.degree ?? 5),
          restitution: raw.restitution ?? 0.96,
          vibrate: 0,
          vibratePhase: 0,
          lastHitTime: -1,
        };
      }

      case 'well':
        return {
          ...base,
          x: raw.x ?? 600,
          y: raw.y ?? 370,
          strength: raw.strength ?? 115000,
          radius: raw.radius ?? 26,
          repulse: !!raw.repulse,
        };

      case 'portal': {
        const pairId = raw.pairId || 'A';
        return {
          ...base,
          x: raw.x ?? 400,
          y: raw.y ?? 300,
          pairId,
          exitAngle: raw.exitAngle ?? null, // null = preserve incoming velocity angle
          radius: raw.radius ?? 24,
          color: raw.color || PORTAL_COLORS[pairId] || '#22d3ee',
        };
      }

      case 'splitter':
        return {
          ...base,
          x: raw.x ?? 600,
          y: raw.y ?? 320,
          spreadDeg: raw.spreadDeg ?? 24,
          radius: raw.radius ?? 22,
          instrument: raw.instrument || 'harp',
          degree: raw.degree ?? 9,
        };

      case 'drum':
        return {
          ...base,
          x: raw.x ?? 600,
          y: raw.y ?? 420,
          radius: raw.radius ?? 28,
          drumIndex: raw.drumIndex ?? 0,
          restitution: raw.restitution ?? 1.08,
          lastHitTime: -1,
        };

      case 'chime':
        return {
          ...base,
          x: raw.x ?? 900,
          y: raw.y ?? 360,
          radius: raw.radius ?? 26,
          order: raw.order ?? 0, // 0 = any order, 1..N = sequential
          degree: raw.degree ?? 7,
          hit: false,
          hitTimer: 0,
        };

      default:
        return { ...base, ...raw };
    }
  }

  exportState() {
    const cleanElements = this.elements.map((el) => {
      const copy = { ...el };
      delete copy.pulse;
      delete copy.vibrate;
      delete copy.vibratePhase;
      delete copy.lastHitTime;
      delete copy._lastBeatIndex;
      delete copy.hit;
      delete copy.hitTimer;
      return copy;
    });
    return {
      version: 1,
      bpm: this.bpm,
      worldGravity: this.worldGravity,
      wallBounce: this.wallBounce,
      elements: cleanElements,
    };
  }

  importState(state) {
    this.clearAll();
    this.bpm = state.bpm ?? 116;
    this.worldGravity = state.worldGravity ?? 220;
    this.wallBounce = !!state.wallBounce;
    if (Array.isArray(state.elements)) {
      for (const el of state.elements) {
        this.addElement(el);
      }
    }
    // Kick off first beat shortly after load so contraptions immediately come alive.
    this.simTime = 0;
    this.beatTime = 0;
  }

  spawnOrb(emitter) {
    if (this.orbs.length >= MAX_ORBS) {
      // Recycle oldest orb to keep motion flowing cleanly.
      this.orbs.shift();
    }
    const cos = Math.cos(emitter.angle);
    const sin = Math.sin(emitter.angle);
    const spawnDist = 20;
    const x = emitter.x + cos * spawnDist;
    const y = emitter.y + sin * spawnDist;
    const orb = {
      id: makeId('orb'),
      x,
      y,
      vx: cos * emitter.speed,
      vy: sin * emitter.speed,
      radius: 6.5,
      age: 0,
      maxAge: emitter.orbLife ?? 16,
      color: emitter.color || '#38bdf8',
      portalCooldown: 0,
      splitCooldown: 0,
      trail: [{ x, y }],
    };
    this.orbs.push(orb);
    emitter.pulse = 1;
    if (this.callbacks.onSpawn) {
      this.callbacks.onSpawn(x, y, orb.color);
    }
    return orb;
  }

  step(frameDt) {
    const clampedDt = Math.min(0.05, Math.max(0, frameDt));
    if (!this.playing) {
      // Still gently decay visual animations when paused so UI stays crisp.
      this._decayVisuals(clampedDt);
      return;
    }

    this.accumulator += clampedDt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 8) {
      this._fixedStep(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
  }

  _decayVisuals(dt) {
    for (const el of this.elements) {
      if (el.pulse > 0) el.pulse = Math.max(0, el.pulse - dt * 2.8);
      if (el.type === 'bar' && el.vibrate > 0) {
        el.vibrate = Math.max(0, el.vibrate - dt * 2.4);
        el.vibratePhase += dt * 58;
      }
      if (el.type === 'chime' && el.hitTimer > 0) {
        el.hitTimer = Math.max(0, el.hitTimer - dt * 1.8);
      }
    }
    if (this.puzzleWrongFlash > 0) {
      this.puzzleWrongFlash = Math.max(0, this.puzzleWrongFlash - dt * 2.5);
    }
  }

  _fixedStep(dt) {
    this.simTime += dt;
    const beatsPerSec = this.bpm / 60;
    this.beatTime += dt * beatsPerSec;

    this._decayVisuals(dt);

    // Trigger tempo-synced emitters
    for (const el of this.elements) {
      if (el.type !== 'emitter') continue;
      const period = Math.max(0.25, el.rateBeats || 2);
      const shifted = this.beatTime - (el.phaseBeats || 0);
      if (shifted < 0) continue;
      const beatIdx = Math.floor(shifted / period);
      if (beatIdx > el._lastBeatIndex) {
        el._lastBeatIndex = beatIdx;
        this.spawnOrb(el);
      }
    }

    const wells = [];
    const bars = [];
    const portals = [];
    const splitters = [];
    const drums = [];
    const chimes = [];

    for (const el of this.elements) {
      if (el.type === 'well') wells.push(el);
      else if (el.type === 'bar') bars.push(el);
      else if (el.type === 'portal') portals.push(el);
      else if (el.type === 'splitter') splitters.push(el);
      else if (el.type === 'drum') drums.push(el);
      else if (el.type === 'chime') chimes.push(el);
    }

    const spawnedSplits = [];

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      orb.age += dt;
      if (orb.portalCooldown > 0) orb.portalCooldown -= dt;
      if (orb.splitCooldown > 0) orb.splitCooldown -= dt;

      if (orb.age >= orb.maxAge) {
        this.orbs.splice(i, 1);
        continue;
      }

      // Compute acceleration: ambient gravity + gravity wells/repulsors
      let ax = 0;
      let ay = this.worldGravity;

      for (const w of wells) {
        const dx = w.x - orb.x;
        const dy = w.y - orb.y;
        const distSq = dx * dx + dy * dy;
        const d = Math.sqrt(distSq);
        const force = (GRAVITY_G * w.strength) / (distSq + GRAVITY_SOFTENING * GRAVITY_SOFTENING);
        const capped = Math.min(force, 2200);
        const sign = w.repulse ? -1 : 1;
        if (d > 1e-3) {
          ax += (dx / d) * capped * sign;
          ay += (dy / d) * capped * sign;
        }
        // Soft core deflection so orbs never get trapped dead-center
        const coreR = Math.max(12, w.radius * 0.52);
        if (d < coreR + orb.radius && d > 1e-3) {
          const nx = -dx / d;
          const ny = -dy / d;
          orb.x = w.x + nx * (coreR + orb.radius + 0.5);
          orb.y = w.y + ny * (coreR + orb.radius + 0.5);
          const vn = orb.vx * nx + orb.vy * ny;
          if (vn < 0) {
            orb.vx -= 1.85 * vn * nx;
            orb.vy -= 1.85 * vn * ny;
          }
          w.pulse = Math.max(w.pulse, 0.7);
        }
      }

      // Symplectic Euler integration
      orb.vx += ax * dt;
      orb.vy += ay * dt;

      // Mild speed clamp for stability
      const speedSq = orb.vx * orb.vx + orb.vy * orb.vy;
      if (speedSq > 1150 * 1150) {
        const scale = 1150 / Math.sqrt(speedSq);
        orb.vx *= scale;
        orb.vy *= scale;
      }

      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      // Collisions with musical bars
      for (const bar of bars) {
        const hit = pointToSegment(orb.x, orb.y, bar.x1, bar.y1, bar.x2, bar.y2);
        const minD = orb.radius + 4;
        if (hit.dist < minD) {
          let nx = orb.x - hit.x;
          let ny = orb.y - hit.y;
          const nLen = Math.hypot(nx, ny);
          if (nLen < 1e-4) {
            // Fall back to segment normal
            const sx = bar.x2 - bar.x1;
            const sy = bar.y2 - bar.y1;
            const sl = Math.hypot(sx, sy) || 1;
            nx = -sy / sl;
            ny = sx / sl;
          } else {
            nx /= nLen;
            ny /= nLen;
          }

          // Push orb outside bar
          orb.x = hit.x + nx * (minD + 0.5);
          orb.y = hit.y + ny * (minD + 0.5);

          const vn = orb.vx * nx + orb.vy * ny;
          if (vn < 0) {
            const e = bar.restitution ?? 0.96;
            orb.vx -= (1 + e) * vn * nx;
            orb.vy -= (1 + e) * vn * ny;

            // Ensure minimum liveliness so slow grazes still bounce cleanly
            const postSpeed = Math.hypot(orb.vx, orb.vy);
            if (postSpeed < 95) {
              orb.vx += nx * 70;
              orb.vy += ny * 70;
            }

            if (this.simTime - bar.lastHitTime > 0.045) {
              bar.lastHitTime = this.simTime;
              bar.vibrate = 1;
              bar.vibratePhase = 0;
              bar.pulse = 1;

              const impactSpeed = Math.abs(vn);
              const velocity = clamp(impactSpeed / 460, 0.22, 1);
              const pan = clamp((hit.x / WORLD_W) * 2 - 1, -0.88, 0.88);
              const degree = bar.autoPitch
                ? barLengthToDegree(dist(bar.x1, bar.y1, bar.x2, bar.y2))
                : bar.degree;
              bar.degree = degree;

              const color = (INSTRUMENTS[bar.instrument] || INSTRUMENTS.marimba).color;
              orb.color = color;

              if (this.callbacks.onNote) {
                this.callbacks.onNote({
                  instrument: bar.instrument,
                  degree,
                  velocity,
                  pan,
                  x: hit.x,
                  y: hit.y,
                  color,
                });
              }
            }
          }
        }
      }

      // Collisions with drum bumpers
      for (const drum of drums) {
        const dx = orb.x - drum.x;
        const dy = orb.y - drum.y;
        const d = Math.hypot(dx, dy);
        const minD = drum.radius + orb.radius;
        if (d < minD && d > 1e-4) {
          const nx = dx / d;
          const ny = dy / d;
          orb.x = drum.x + nx * (minD + 0.8);
          orb.y = drum.y + ny * (minD + 0.8);
          const vn = orb.vx * nx + orb.vy * ny;
          if (vn < 0) {
            const e = drum.restitution ?? 1.08;
            orb.vx -= (1 + e) * vn * nx;
            orb.vy -= (1 + e) * vn * ny;
            const sp = Math.hypot(orb.vx, orb.vy);
            if (sp < 240) {
              orb.vx += nx * (240 - sp);
              orb.vy += ny * (240 - sp);
            }
          }
          if (this.simTime - drum.lastHitTime > 0.055) {
            drum.lastHitTime = this.simTime;
            drum.pulse = 1;
            const pan = clamp((drum.x / WORLD_W) * 2 - 1, -0.88, 0.88);
            const velocity = clamp(Math.hypot(orb.vx, orb.vy) / 480, 0.35, 1);
            orb.color = '#f472b6';
            if (this.callbacks.onNote) {
              this.callbacks.onNote({
                instrument: 'percussion',
                degree: drum.drumIndex,
                velocity,
                pan,
                x: drum.x,
                y: drum.y,
                color: '#f472b6',
              });
            }
          }
        }
      }

      // Portals
      if (orb.portalCooldown <= 0 && portals.length >= 2) {
        for (const p of portals) {
          const d = dist(orb.x, orb.y, p.x, p.y);
          if (d < p.radius + orb.radius * 0.6) {
            const partner = portals.find((other) => other.id !== p.id && other.pairId === p.pairId);
            if (partner) {
              const speed = Math.max(180, Math.hypot(orb.vx, orb.vy));
              const outAngle = partner.exitAngle !== null && partner.exitAngle !== undefined
                ? partner.exitAngle
                : Math.atan2(orb.vy, orb.vx);
              orb.x = partner.x + Math.cos(outAngle) * (partner.radius + orb.radius + 4);
              orb.y = partner.y + Math.sin(outAngle) * (partner.radius + orb.radius + 4);
              orb.vx = Math.cos(outAngle) * speed;
              orb.vy = Math.sin(outAngle) * speed;
              orb.portalCooldown = 0.24;
              orb.color = partner.color;
              orb.trail = [{ x: orb.x, y: orb.y }];
              p.pulse = 1;
              partner.pulse = 1;
              if (this.callbacks.onWarp) {
                const pan = clamp((partner.x / WORLD_W) * 2 - 1, -0.85, 0.85);
                this.callbacks.onWarp(p.x, p.y, partner.x, partner.y, partner.color, pan);
              }
              break;
            }
          }
        }
      }

      // Prism splitters
      if (orb.splitCooldown <= 0) {
        for (const sp of splitters) {
          if (dist(orb.x, orb.y, sp.x, sp.y) < sp.radius + orb.radius * 0.5) {
            const rad = ((sp.spreadDeg ?? 24) * Math.PI) / 180;
            const baseAngle = Math.atan2(orb.vy, orb.vx);
            const speed = Math.hypot(orb.vx, orb.vy);

            orb.vx = Math.cos(baseAngle - rad) * speed;
            orb.vy = Math.sin(baseAngle - rad) * speed;
            orb.splitCooldown = 0.35;
            sp.pulse = 1;

            if (this.orbs.length + spawnedSplits.length < MAX_ORBS) {
              spawnedSplits.push({
                id: makeId('orb'),
                x: orb.x,
                y: orb.y,
                vx: Math.cos(baseAngle + rad) * speed,
                vy: Math.sin(baseAngle + rad) * speed,
                radius: orb.radius,
                age: orb.age,
                maxAge: orb.maxAge,
                color: '#34d399',
                portalCooldown: orb.portalCooldown,
                splitCooldown: 0.35,
                trail: [{ x: orb.x, y: orb.y }],
              });
            }

            if (this.callbacks.onNote) {
              const pan = clamp((sp.x / WORLD_W) * 2 - 1, -0.85, 0.85);
              this.callbacks.onNote({
                instrument: sp.instrument || 'harp',
                degree: sp.degree ?? 9,
                velocity: 0.62,
                pan,
                x: sp.x,
                y: sp.y,
                color: '#34d399',
              });
            }
            break;
          }
        }
      }

      // Puzzle Chime Targets
      if (chimes.length > 0 && !this.puzzleSolved) {
        this._checkChimes(orb, chimes);
      }

      // Arena bounds handling
      const margin = 90;
      if (this.wallBounce) {
        if (orb.x < orb.radius) {
          orb.x = orb.radius;
          orb.vx = Math.abs(orb.vx) * 0.92;
        } else if (orb.x > WORLD_W - orb.radius) {
          orb.x = WORLD_W - orb.radius;
          orb.vx = -Math.abs(orb.vx) * 0.92;
        }
        if (orb.y < orb.radius) {
          orb.y = orb.radius;
          orb.vy = Math.abs(orb.vy) * 0.92;
        } else if (orb.y > WORLD_H - orb.radius) {
          orb.y = WORLD_H - orb.radius;
          orb.vy = -Math.abs(orb.vy) * 0.92;
        }
      } else if (
        orb.x < -margin ||
        orb.x > WORLD_W + margin ||
        orb.y < -margin ||
        orb.y > WORLD_H + margin
      ) {
        this.orbs.splice(i, 1);
        continue;
      }

      // Append trail sample every other substep
      const lastPt = orb.trail[orb.trail.length - 1];
      if (!lastPt || Math.hypot(orb.x - lastPt.x, orb.y - lastPt.y) > 4.5) {
        orb.trail.push({ x: orb.x, y: orb.y });
        if (orb.trail.length > 28) orb.trail.shift();
      }
    }

    for (const s of spawnedSplits) {
      this.orbs.push(s);
    }
  }

  _checkChimes(orb, chimes) {
    // Determine next required sequential order (if any chime has order > 0)
    const sequential = chimes.some((c) => c.order > 0);
    let nextOrder = 0;
    if (sequential) {
      const unlitOrders = chimes.filter((c) => !c.hit && c.order > 0).map((c) => c.order);
      nextOrder = unlitOrders.length > 0 ? Math.min(...unlitOrders) : 0;
    }

    for (const chime of chimes) {
      if (dist(orb.x, orb.y, chime.x, chime.y) < chime.radius + orb.radius) {
        if (chime.hit) continue;
        if (sequential && chime.order > 0 && chime.order !== nextOrder) {
          // Out-of-order gentle feedback without punishingly clearing progress
          if (this.puzzleWrongFlash <= 0.1) {
            this.puzzleWrongFlash = 0.8;
          }
          continue;
        }

        chime.hit = true;
        chime.hitTimer = 1;
        chime.pulse = 1;
        const pan = clamp((chime.x / WORLD_W) * 2 - 1, -0.85, 0.85);
        if (this.callbacks.onNote) {
          this.callbacks.onNote({
            instrument: 'marimba',
            degree: chime.degree ?? 7,
            velocity: 0.9,
            pan,
            x: chime.x,
            y: chime.y,
            color: '#facc15',
          });
        }
        if (this.callbacks.onChime) {
          this.callbacks.onChime(chime);
        }

        if (chimes.every((c) => c.hit)) {
          this.puzzleSolved = true;
          if (this.callbacks.onPuzzleSolved) {
            this.callbacks.onPuzzleSolved();
          }
        }
      }
    }
  }

  // Predicts an emitter's path for live visual ghosting without mutating world state.
  predictTrajectory(emitter, maxSteps = 210) {
    const pts = [];
    const dt = 1 / 90;
    const cos = Math.cos(emitter.angle);
    const sin = Math.sin(emitter.angle);
    let x = emitter.x + cos * 20;
    let y = emitter.y + sin * 20;
    let vx = cos * emitter.speed;
    let vy = sin * emitter.speed;
    let portalCd = 0;

    const wells = this.elements.filter((e) => e.type === 'well');
    const bars = this.elements.filter((e) => e.type === 'bar');
    const portals = this.elements.filter((e) => e.type === 'portal');
    const drums = this.elements.filter((e) => e.type === 'drum');

    pts.push({ x, y, break: false });

    for (let s = 0; s < maxSteps; s++) {
      if (portalCd > 0) portalCd -= dt;
      let ax = 0;
      let ay = this.worldGravity;

      for (const w of wells) {
        const dx = w.x - x;
        const dy = w.y - y;
        const distSq = dx * dx + dy * dy;
        const d = Math.sqrt(distSq);
        const capped = Math.min(
          (GRAVITY_G * w.strength) / (distSq + GRAVITY_SOFTENING * GRAVITY_SOFTENING),
          2200
        );
        const sign = w.repulse ? -1 : 1;
        if (d > 1e-3) {
          ax += (dx / d) * capped * sign;
          ay += (dy / d) * capped * sign;
        }
      }

      vx += ax * dt;
      vy += ay * dt;
      x += vx * dt;
      y += vy * dt;

      for (const bar of bars) {
        const hit = pointToSegment(x, y, bar.x1, bar.y1, bar.x2, bar.y2);
        if (hit.dist < 10.5) {
          let nx = x - hit.x;
          let ny = y - hit.y;
          const nl = Math.hypot(nx, ny) || 1;
          nx /= nl;
          ny /= nl;
          x = hit.x + nx * 11;
          y = hit.y + ny * 11;
          const vn = vx * nx + vy * ny;
          if (vn < 0) {
            const e = bar.restitution ?? 0.96;
            vx -= (1 + e) * vn * nx;
            vy -= (1 + e) * vn * ny;
          }
        }
      }

      for (const drum of drums) {
        const dx = x - drum.x;
        const dy = y - drum.y;
        const d = Math.hypot(dx, dy);
        if (d < drum.radius + 6.5 && d > 1e-3) {
          const nx = dx / d;
          const ny = dy / d;
          x = drum.x + nx * (drum.radius + 7);
          y = drum.y + ny * (drum.radius + 7);
          const vn = vx * nx + vy * ny;
          if (vn < 0) {
            const e = drum.restitution ?? 1.08;
            vx -= (1 + e) * vn * nx;
            vy -= (1 + e) * vn * ny;
          }
        }
      }

      let warped = false;
      if (portalCd <= 0 && portals.length >= 2) {
        for (const p of portals) {
          if (dist(x, y, p.x, p.y) < p.radius + 4) {
            const partner = portals.find((o) => o.id !== p.id && o.pairId === p.pairId);
            if (partner) {
              const sp = Math.max(180, Math.hypot(vx, vy));
              const ang = partner.exitAngle !== null && partner.exitAngle !== undefined
                ? partner.exitAngle
                : Math.atan2(vy, vx);
              x = partner.x + Math.cos(ang) * (partner.radius + 10);
              y = partner.y + Math.sin(ang) * (partner.radius + 10);
              vx = Math.cos(ang) * sp;
              vy = Math.sin(ang) * sp;
              portalCd = 0.24;
              warped = true;
              break;
            }
          }
        }
      }

      if (x < -40 || x > WORLD_W + 40 || y < -40 || y > WORLD_H + 40) break;
      if (s % 2 === 0 || warped) {
        pts.push({ x, y, break: warped });
      }
    }
    return pts;
  }

  // Hit-testing in world coordinates for interactive selection/deletion.
  hitTest(wx, wy, touchPad = 0) {
    // Check point-like elements first (reverse order = top-most)
    for (let i = this.elements.length - 1; i >= 0; i--) {
      const el = this.elements[i];
      if (el.type === 'bar') continue;
      const r = (el.radius || 22) + 10 + touchPad;
      if (dist(wx, wy, el.x, el.y) <= r) {
        return { element: el, part: 'body' };
      }
      // Emitter aim handle
      if (el.type === 'emitter') {
        const hx = el.x + Math.cos(el.angle) * 44;
        const hy = el.y + Math.sin(el.angle) * 44;
        if (dist(wx, wy, hx, hy) <= 14 + touchPad) {
          return { element: el, part: 'handle' };
        }
      }
      // Portal exit handle
      if (el.type === 'portal' && el.exitAngle !== null && el.exitAngle !== undefined) {
        const hx = el.x + Math.cos(el.exitAngle) * 38;
        const hy = el.y + Math.sin(el.exitAngle) * 38;
        if (dist(wx, wy, hx, hy) <= 14 + touchPad) {
          return { element: el, part: 'handle' };
        }
      }
    }

    // Check bars (endpoints first, then body)
    for (let i = this.elements.length - 1; i >= 0; i--) {
      const el = this.elements[i];
      if (el.type !== 'bar') continue;
      if (dist(wx, wy, el.x1, el.y1) <= 14 + touchPad) return { element: el, part: 'p1' };
      if (dist(wx, wy, el.x2, el.y2) <= 14 + touchPad) return { element: el, part: 'p2' };
      const seg = pointToSegment(wx, wy, el.x1, el.y1, el.x2, el.y2);
      if (seg.dist <= 13 + touchPad) return { element: el, part: 'body' };
    }

    return null;
  }
}
