// Neon Pinball — 240 Hz Sub-Stepped Pinball Rigid-Body Physics Engine.
// Handles swept capsule flippers (with angular velocity impulse & cradling),
// segments, posts, reactive pop bumpers, slingshots, drop targets, spinner,
// one-way shooter gate, ball-vs-ball multiball collisions, and nudge/tilt.

import { TABLE_W, TABLE_H, BALL_R, PLUNGER, createCyberGridTable } from './table.js';

const GRAVITY = 940;
const MAX_SPEED = 1480;
const FLIPPER_UP_SPEED = 23;
const FLIPPER_DOWN_SPEED = 13.5;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function rotateVec(vx, vy, rad) {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: vx * c - vy * s, y: vx * s + vy * c };
}

function closestPointOnSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { x: x1, y: y1, t: 0 };
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return { x: x1 + dx * t, y: y1 + dy * t, t };
}

export class PinballPhysics {
  constructor(onEvent = () => {}) {
    this.onEvent = onEvent;
    this.table = createCyberGridTable();
    this.balls = [];
    this.plungerPull = 0; // 0..1
    this.plungerPulling = false;
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltDecay = 0;
  }

  resetTable(keepMultipliers = false) {
    const prevOpen = keepMultipliers ? this.table.vault.open : false;
    this.table = createCyberGridTable();
    this.table.vault.open = prevOpen;
    this.balls = [];
    this.plungerPull = 0;
    this.plungerPulling = false;
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltDecay = 0;
  }

  spawnBallInLane() {
    const ball = {
      x: PLUNGER.spawnX,
      y: PLUNGER.spawnY,
      vx: 0,
      vy: 0,
      r: BALL_R,
      inLane: true,
      trail: [],
      stuckTimer: 0,
      rapidHits: 0,
      rapidHitTimer: 0,
      lastHitId: '',
      color: '#e0f2fe',
    };
    this.balls.push(ball);
    return ball;
  }

  spawnMultiballFromVault(x, y, vx, vy, color = '#38bdf8') {
    const ball = {
      x,
      y,
      vx,
      vy,
      r: BALL_R,
      inLane: false,
      trail: [],
      stuckTimer: 0,
      rapidHits: 0,
      rapidHitTimer: 0,
      lastHitId: '',
      color,
    };
    this.balls.push(ball);
    return ball;
  }

  hasBallInLane() {
    return this.balls.some((b) => b.x > PLUNGER.laneLeft - 2 && b.y > 220);
  }

  setFlipper(side, pressed) {
    const f = this.table.flippers[side];
    if (!f) return;
    if (this.tilted) {
      f.pressed = false;
      return;
    }
    const changed = f.pressed !== pressed;
    f.pressed = pressed;
    if (changed && pressed) {
      this._cycleRollovers(side === 'right' ? 1 : -1);
      this.onEvent('flipper', { side });
    }
  }

  _cycleRollovers(dir) {
    const r = this.table.rollovers;
    const states = r.map((x) => x.lit);
    if (dir > 0) {
      r[0].lit = states[2];
      r[1].lit = states[0];
      r[2].lit = states[1];
    } else {
      r[0].lit = states[1];
      r[1].lit = states[2];
      r[2].lit = states[0];
    }
  }

  releasePlunger(pullRatio = null) {
    const p = clamp(pullRatio !== null ? pullRatio : this.plungerPull, 0.18, 1);
    this.plungerPull = 0;
    this.plungerPulling = false;
    let launched = false;
    for (const b of this.balls) {
      if (b.x >= PLUNGER.laneLeft && b.y > 560) {
        // Organic spring variance so every launch explores different top lanes & orbits
        const jitter = (Math.random() - 0.5) * 190;
        b.vy = -(1115 + p * 310 + jitter);
        b.vx = (Math.random() - 0.5) * 42;
        launched = true;
      }
    }
    if (launched) {
      this.onEvent('launch', { power: p });
    }
    return launched;
  }

  nudge(dx = 0, dy = -1) {
    if (this.tilted) return { tilted: true, warnings: this.tiltWarnings };
    this.tiltWarnings++;
    this.tiltDecay = 3.2;
    if (this.tiltWarnings >= 3) {
      this.tilted = true;
      this.table.flippers.left.pressed = false;
      this.table.flippers.right.pressed = false;
      this.onEvent('tilt', {});
      return { tilted: true, warnings: this.tiltWarnings };
    }
    for (const b of this.balls) {
      if (b.x < PLUNGER.laneLeft) {
        b.vx += dx * 135 + (Math.random() - 0.5) * 70;
        b.vy += dy * 145;
      }
    }
    this.onEvent('nudge', { warnings: this.tiltWarnings });
    return { tilted: false, warnings: this.tiltWarnings };
  }

  step(frameDt) {
    const clampedDt = Math.min(frameDt, 1 / 30);
    const subSteps = 4;
    const dt = clampedDt / subSteps;

    // Cooldowns & timers (frame rate)
    if (this.tiltDecay > 0 && !this.tilted) {
      this.tiltDecay -= clampedDt;
      if (this.tiltDecay <= 0) this.tiltWarnings = Math.max(0, this.tiltWarnings - 1);
    }

    for (const bm of this.table.bumpers) {
      if (bm.hitTimer > 0) bm.hitTimer = Math.max(0, bm.hitTimer - clampedDt);
    }
    for (const sl of this.table.slingshots) {
      if (sl.flash > 0) sl.flash = Math.max(0, sl.flash - clampedDt);
    }
    for (const dtg of this.table.dropTargets) {
      if (dtg.flash > 0) dtg.flash = Math.max(0, dtg.flash - clampedDt);
    }
    for (const ro of this.table.rollovers) {
      if (ro.cooldown > 0) ro.cooldown = Math.max(0, ro.cooldown - clampedDt);
    }
    if (this.table.kickback.flash > 0) {
      this.table.kickback.flash = Math.max(0, this.table.kickback.flash - clampedDt);
    }
    if (this.table.spinner.cooldown > 0) {
      this.table.spinner.cooldown = Math.max(0, this.table.spinner.cooldown - clampedDt);
    }
    if (this.table.vault.cooldown > 0) {
      this.table.vault.cooldown = Math.max(0, this.table.vault.cooldown - clampedDt);
    }

    // Update spinner inertia & score ticks per half-revolution
    const sp = this.table.spinner;
    if (Math.abs(sp.spinSpeed) > 0.2) {
      sp.angle += sp.spinSpeed * clampedDt;
      sp.spinSpeed *= Math.pow(0.28, clampedDt);
      const halfTurn = Math.floor(Math.abs(sp.angle) / Math.PI);
      if (halfTurn > sp.lastTickHalfTurn) {
        sp.lastTickHalfTurn = halfTurn;
        this.onEvent('spinner_tick', { x: sp.cx, y: sp.cy });
      }
    } else {
      sp.spinSpeed = 0;
      sp.lastTickHalfTurn = 0;
      sp.angle = 0;
    }

    // Handle held ball in Cyber Vault
    const v = this.table.vault;
    if (v.capturedBall) {
      v.captureTimer -= clampedDt;
      v.capturedBall.x = v.x;
      v.capturedBall.y = v.y;
      v.capturedBall.vx = 0;
      v.capturedBall.vy = 0;
      if (v.captureTimer <= 0) {
        const released = v.capturedBall;
        v.capturedBall = null;
        v.cooldown = 0.75;
        const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * 0.7;
        released.vx = Math.cos(ang) * 520;
        released.vy = Math.sin(ang) * 520;
        if (v.open) {
          v.open = false;
          // Reset right drop targets after Multiball launch
          for (const t of this.table.dropTargets) {
            if (t.bank === 'right') t.down = false;
          }
          this.spawnMultiballFromVault(v.x - 16, v.y - 12, -260, -560, '#facc15');
          this.spawnMultiballFromVault(v.x + 16, v.y - 12, 260, -560, '#f472b6');
          this.onEvent('multiball', { x: v.x, y: v.y });
        } else {
          this.onEvent('vault_eject', { x: v.x, y: v.y });
        }
      }
    }

    for (let s = 0; s < subSteps; s++) {
      this._subStep(dt);
    }

    // Record smooth neon trails & check drains
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 10) b.trail.shift();

      if (b.y - b.r > TABLE_H + 14) {
        this.balls.splice(i, 1);
        this.onEvent('drain', { remaining: this.balls.length });
      }
    }
  }

  _subStep(dt) {
    // 1. Update Flippers smoothly
    for (const f of [this.table.flippers.left, this.table.flippers.right]) {
      f.prevAngle = f.angle;
      const target = f.pressed ? f.upAngle : f.restAngle;
      const diff = target - f.angle;
      const rate = f.pressed ? FLIPPER_UP_SPEED : FLIPPER_DOWN_SPEED;
      const maxDelta = rate * dt;
      if (Math.abs(diff) <= maxDelta) {
        f.angle = target;
      } else {
        f.angle += Math.sign(diff) * maxDelta;
      }
      f.angVel = (f.angle - f.prevAngle) / dt;
    }

    // 2. Integrate balls & resolve collisions
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b === this.table.vault.capturedBall) continue;

      b.vy += GRAVITY * dt;
      // Gentle air drag
      b.vx *= 1 - 0.06 * dt;
      b.vy *= 1 - 0.06 * dt;

      // Speed cap & ping-pong decay
      if (b.rapidHitTimer > 0) {
        b.rapidHitTimer -= dt;
        if (b.rapidHitTimer <= 0) b.rapidHits = 0;
      }
      const spdSq = b.vx * b.vx + b.vy * b.vy;
      if (spdSq > MAX_SPEED * MAX_SPEED) {
        const s = MAX_SPEED / Math.sqrt(spdSq);
        b.vx *= s;
        b.vy *= s;
      }

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Track shooter lane exit
      if (b.inLane && b.x < PLUNGER.laneLeft - b.r) {
        b.inLane = false;
      }

      // Plunger floor when in shooter lane
      if (b.x >= PLUNGER.laneLeft - 1 && b.y > 550) {
        const plungerTop = PLUNGER.restY + this.plungerPull * PLUNGER.maxPull;
        if (b.y + b.r > plungerTop) {
          b.y = plungerTop - b.r;
          if (b.vy > 0) b.vy = -b.vy * 0.12;
          b.vx *= 0.9;
        }
      }

      // Static walls & rails
      for (let w = 0; w < this.table.walls.length; w++) {
        const seg = this.table.walls[w];
        this._collideSegment(b, seg.x1, seg.y1, seg.x2, seg.y2, seg.restitution);
      }

      // One-way shooter gate: block balls coming from main playfield heading right
      const gate = this.table.oneWayGate;
      if (!b.inLane) {
        const hit = this._collideSegment(b, gate.x1, gate.y1, gate.x2, gate.y2, 0.5, gate.blockNx, gate.blockNy);
        if (hit && b.vx > 0) b.vx = -Math.abs(b.vx) * 0.6;
      }

      // Rounded bumper posts (subtle organic angular scatter)
      for (let p = 0; p < this.table.posts.length; p++) {
        const post = this.table.posts[p];
        this._collideCircle(b, post.x, post.y, post.r, 0.65, 0, 0.09);
      }

      // Reactive Pop Bumpers (angular scatter + power jitter + ping-pong loop breaker!)
      for (let k = 0; k < this.table.bumpers.length; k++) {
        const bm = this.table.bumpers[k];
        const kick = bm.kickSpeed * (0.86 + Math.random() * 0.28);
        if (this._collideCircle(b, bm.x, bm.y, bm.r, 0.88, kick, 0.24)) {
          bm.hitTimer = 0.18;
          this._applyLoopBreaker(b, bm.id);
          this.onEvent('bumper', { bumper: bm, x: bm.x, y: bm.y });
        }
      }

      // Active Slingshots (angular scatter + power jitter + loop breaker)
      for (let k = 0; k < this.table.slingshots.length; k++) {
        const sl = this.table.slingshots[k];
        const kick = sl.kickSpeed * (0.88 + Math.random() * 0.24);
        if (this._collideSegment(b, sl.x1, sl.y1, sl.x2, sl.y2, 0.92, 0, 0, kick, 0.19)) {
          sl.flash = 0.18;
          this._applyLoopBreaker(b, sl.id);
          this.onEvent('slingshot', { sling: sl, x: (sl.x1 + sl.x2) * 0.5, y: (sl.y1 + sl.y2) * 0.5 });
        }
      }

      // Drop Targets (left & right banks)
      for (let k = 0; k < this.table.dropTargets.length; k++) {
        const tg = this.table.dropTargets[k];
        if (tg.down) continue;
        if (this._collideSegment(b, tg.x1, tg.y1, tg.x2, tg.y2, 0.72)) {
          tg.down = true;
          tg.flash = 0.25;
          const bankAllDown = this.table.dropTargets
            .filter((t) => t.bank === tg.bank)
            .every((t) => t.down);
          if (bankAllDown) {
            if (tg.bank === 'left') {
              this.table.kickback.armed = true;
              this.table.kickback.flash = 0.4;
              // Reset left targets after short celebration
              for (const t of this.table.dropTargets) {
                if (t.bank === 'left') t.down = false;
              }
            } else if (tg.bank === 'right') {
              this.table.vault.open = true;
            }
          }
          this.onEvent('drop_target', {
            target: tg,
            bankCompleted: bankAllDown,
            x: (tg.x1 + tg.x2) * 0.5,
            y: (tg.y1 + tg.y2) * 0.5,
          });
        }
      }

      // Swept Capsule Flippers (with true angular velocity kick!)
      this._collideFlipper(b, this.table.flippers.left);
      this._collideFlipper(b, this.table.flippers.right);

      // Sensors: Rollovers, Spinner, Left Kickback, Center Vault
      this._checkSensors(b);

      // Safety table bounds clamp
      if (b.x < 18 + b.r) { b.x = 18 + b.r; if (b.vx < 0) b.vx *= -0.5; }
      if (b.x > TABLE_W - 14 - b.r) { b.x = TABLE_W - 14 - b.r; if (b.vx > 0) b.vx *= -0.5; }
      if (b.y < 18 + b.r) { b.y = 18 + b.r; if (b.vy < 0) b.vy *= -0.5; }
    }

    // 3. Ball-vs-Ball collisions (3-Ball Multiball!)
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i];
        const b = this.balls[j];
        if (a === this.table.vault.capturedBall || b === this.table.vault.capturedBall) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.r + b.r;
        const distSq = dx * dx + dy * dy;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const imp = -0.92 * vn;
            a.vx -= nx * imp;
            a.vy -= ny * imp;
            b.vx += nx * imp;
            b.vy += ny * imp;
          }
        }
      }
    }
  }

  _applyLoopBreaker(b, hitId) {
    // Breaks any symmetric bumper-to-bumper or slingshot-to-slingshot ping-pong cycle!
    b.rapidHits = (b.rapidHitTimer > 0) ? (b.rapidHits + 1) : 1;
    b.rapidHitTimer = 1.65;
    if (b.rapidHits >= 4) {
      const deflect = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.35);
      const r = rotateVec(b.vx, b.vy, deflect);
      b.vx = r.x;
      b.vy = r.y + (Math.random() < 0.65 ? 140 : -110);
      b.rapidHits = 0;
    } else if (hitId === b.lastHitId) {
      const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 0.38);
      b.vx = r.x;
      b.vy = r.y;
    }
    b.lastHitId = hitId;
  }

  _collideSegment(b, x1, y1, x2, y2, restitution, oneWayNx = 0, oneWayNy = 0, minKick = 0, scatterRad = 0.03) {
    const cp = closestPointOnSegment(b.x, b.y, x1, y1, x2, y2);
    const dx = b.x - cp.x;
    const dy = b.y - cp.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= b.r * b.r) return false;

    const dist = Math.sqrt(distSq) || 0.0001;
    const nx = dx / dist;
    const ny = dy / dist;

    // Optional one-way check
    if (oneWayNx !== 0 || oneWayNy !== 0) {
      if (nx * oneWayNx + ny * oneWayNy < 0) return false;
    }

    b.x = cp.x + nx * b.r;
    b.y = cp.y + ny * b.r;

    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      const bounce = -(1 + restitution) * vn;
      b.vx += nx * bounce;
      b.vy += ny * bounce;
      if (minKick > 0) {
        const afterVn = b.vx * nx + b.vy * ny;
        if (afterVn < minKick) {
          b.vx += nx * (minKick - afterVn);
          b.vy += ny * (minKick - afterVn);
        }
      }
      if (scatterRad > 0 && Math.hypot(b.vx, b.vy) > 90) {
        const jitter = (Math.random() - 0.5) * 2 * scatterRad;
        const r = rotateVec(b.vx, b.vy, jitter);
        b.vx = r.x;
        b.vy = r.y;
      }
      return true;
    }
    return false;
  }

  _collideCircle(b, cx, cy, cr, restitution, minKick = 0, scatterRad = 0.05) {
    const dx = b.x - cx;
    const dy = b.y - cy;
    const minDist = b.r + cr;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq < 1e-6) return false;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    b.x = cx + nx * minDist;
    b.y = cy + ny * minDist;

    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0 || minKick > 0) {
      const bounce = vn < 0 ? -(1 + restitution) * vn : 0;
      b.vx += nx * bounce;
      b.vy += ny * bounce;
      if (minKick > 0) {
        const curOut = b.vx * nx + b.vy * ny;
        if (curOut < minKick) {
          b.vx += nx * (minKick - curOut);
          b.vy += ny * (minKick - curOut);
        }
      }
      if (scatterRad > 0 && Math.hypot(b.vx, b.vy) > 90) {
        const jitter = (Math.random() - 0.5) * 2 * scatterRad;
        const r = rotateVec(b.vx, b.vy, jitter);
        b.vx = r.x;
        b.vy = r.y;
      }
      return true;
    }
    return false;
  }

  _collideFlipper(b, f) {
    const tipX = f.px + Math.cos(f.angle) * f.length;
    const tipY = f.py + Math.sin(f.angle) * f.length;
    const cp = closestPointOnSegment(b.x, b.y, f.px, f.py, tipX, tipY);
    const capR = f.rBase + (f.rTip - f.rBase) * cp.t;
    const minDist = b.r + capR;
    const dx = b.x - cp.x;
    const dy = b.y - cp.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) return;

    const dist = Math.sqrt(distSq) || 0.0001;
    const nx = dx / dist;
    const ny = dy / dist;

    // Push ball outside capsule surface
    b.x = cp.x + nx * minDist;
    b.y = cp.y + ny * minDist;

    // Compute exact surface linear velocity at contact point: v = omega × r
    const rx = cp.x - f.px;
    const ry = cp.y - f.py;
    const surfVx = -f.angVel * ry;
    const surfVy = f.angVel * rx;

    const relVx = b.vx - surfVx;
    const relVy = b.vy - surfVy;
    const relVn = relVx * nx + relVy * ny;

    if (relVn < 0) {
      // Lower restitution when flipper is stationary so player can cradle/catch cleanly!
      const isSwingingUp = (f.side === 'left' && f.angVel < -0.5) || (f.side === 'right' && f.angVel > 0.5);
      const rest = isSwingingUp ? 0.62 : 0.34;
      b.vx -= (1 + rest) * relVn * nx;
      b.vy -= (1 + rest) * relVn * ny;

      if (isSwingingUp) {
        // Extra crisp solenoid pop scaled by leverage along flipper arm + subtle spin variance
        const leverage = 0.45 + 0.55 * cp.t;
        const boost = 240 * leverage * (0.94 + Math.random() * 0.12);
        b.vx += nx * boost;
        b.vy += ny * boost;
        const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 0.08);
        b.vx = r.x;
        b.vy = r.y;
      }
    }
  }

  _checkSensors(b) {
    // 1. Top Rollover Lanes (C - Y - B)
    for (const ro of this.table.rollovers) {
      if (ro.cooldown > 0) continue;
      if (Math.hypot(b.x - ro.x, b.y - ro.y) < ro.r + b.r * 0.5) {
        ro.cooldown = 0.45;
        ro.lit = true;
        const allLit = this.table.rollovers.every((x) => x.lit);
        if (allLit) {
          for (const x of this.table.rollovers) x.lit = false;
        }
        this.onEvent('rollover', { lane: ro, allLit, x: ro.x, y: ro.y });
      }
    }

    // 2. Left Orbit Spinner
    const sp = this.table.spinner;
    if (sp.cooldown <= 0 && b.x > sp.x1 - 4 && b.x < sp.x2 + 4 && Math.abs(b.y - sp.cy) < 12) {
      const speed = Math.abs(b.vy);
      if (speed > 120) {
        sp.cooldown = 0.28;
        sp.spinSpeed = Math.sign(-b.vy || 1) * clamp(speed * 0.065, 16, 62);
        this.onEvent('spinner_hit', { x: sp.cx, y: sp.cy });
      }
    }

    // 3. Left Outlane Laser Kickback
    const kb = this.table.kickback;
    if (kb.armed && b.y > kb.y - 10 && b.y < kb.y + 24 && b.x < 54 && b.vy > 0) {
      kb.armed = false;
      kb.flash = 0.4;
      b.vy = -860;
      b.vx = 40;
      this.onEvent('kickback', { x: kb.x, y: kb.y });
    }

    // 4. Center Cyber Vault
    const v = this.table.vault;
    if (v.cooldown <= 0 && !v.capturedBall && Math.hypot(b.x - v.x, b.y - v.y) < v.r) {
      v.capturedBall = b;
      v.captureTimer = v.open ? 0.42 : 0.22;
      this.onEvent('vault_enter', { open: v.open, x: v.x, y: v.y });
    }
  }
}
