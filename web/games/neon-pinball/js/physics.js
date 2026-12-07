// Neon Pinball v2 — 480 Hz Sub-Stepped Rigid-Body + Overhead Wireform Ramp Physics Engine.
// Features collinear flipper cradles/aiming, organic bounce scatter, ping-pong loop breaker,
// elevated spline ramps (delivering balls smoothly onto flippers for combos), Skill Shot,
// and Center Cyber Core -> 3-Ball Multiball + Jackpots.

import { TABLE_W, TABLE_H, BALL_R, PLUNGER, createCyberGridTable } from './table.js';

const GRAVITY = 740;
const MAX_SPEED = 1380;
const FLIPPER_UP_SPEED = 24;
const FLIPPER_DOWN_SPEED = 14;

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
    this.plungerPull = 0;
    this.plungerPulling = false;
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltDecay = 0;
    this.skillShotLaneIdx = 1; // flashing rollover lane on launch
    this.skillShotActive = false;
  }

  resetTable() {
    this.table = createCyberGridTable();
    this.balls = [];
    this.plungerPull = 0;
    this.plungerPulling = false;
    this.tilted = false;
    this.tiltWarnings = 0;
    this.tiltDecay = 0;
    this.skillShotLaneIdx = Math.floor(Math.random() * 3);
    this.skillShotActive = false;
  }

  spawnBallInLane() {
    this.skillShotLaneIdx = Math.floor(Math.random() * 3);
    this.skillShotActive = true;
    const ball = {
      x: PLUNGER.spawnX,
      y: PLUNGER.spawnY,
      vx: 0,
      vy: 0,
      r: BALL_R,
      inLane: true,
      onRamp: null, // { ramp, segIdx, segT, speed }
      trail: [],
      rapidHits: 0,
      rapidHitTimer: 0,
      lastHitId: '',
      color: '#e0f2fe',
    };
    this.balls.push(ball);
    return ball;
  }

  spawnMultiballFromCore(x, y, vx, vy, color = '#38bdf8') {
    const ball = {
      x,
      y,
      vx,
      vy,
      r: BALL_R,
      inLane: false,
      onRamp: null,
      trail: [],
      rapidHits: 0,
      rapidHitTimer: 0,
      lastHitId: '',
      color,
    };
    this.balls.push(ball);
    return ball;
  }

  hasBallInLane() {
    return this.balls.some((b) => !b.onRamp && b.x > PLUNGER.laneLeft - 2 && b.y > 220);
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
      if (this.skillShotActive && this.hasBallInLane()) {
        // Flipper lets player cycle which top lane is the Skill Shot before launching!
        this.skillShotLaneIdx = (this.skillShotLaneIdx + (side === 'right' ? 1 : 2)) % 3;
      } else {
        this._cycleRollovers(side === 'right' ? 1 : -1);
      }
      this.onEvent('flipper', { side });
    }
  }

  _cycleRollovers(dir) {
    const r = this.table.rollovers;
    const st = r.map((x) => x.lit);
    if (dir > 0) {
      r[0].lit = st[2]; r[1].lit = st[0]; r[2].lit = st[1];
    } else {
      r[0].lit = st[1]; r[1].lit = st[2]; r[2].lit = st[0];
    }
  }

  releasePlunger(pullRatio = null) {
    const p = clamp(pullRatio !== null ? pullRatio : this.plungerPull, 0.18, 1);
    this.plungerPull = 0;
    this.plungerPulling = false;
    let launched = false;
    for (const b of this.balls) {
      if (!b.onRamp && b.x >= PLUNGER.laneLeft && b.y > 560) {
        // Calibrated for GRAVITY=740: soft plunge hits B/Y lanes, full plunge sweeps full top arch!
        const jitter = (Math.random() - 0.5) * 120;
        b.vy = -(960 + p * 340 + jitter);
        b.vx = (Math.random() - 0.5) * 32;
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
      if (!b.onRamp && b.x < PLUNGER.laneLeft) {
        b.vx += dx * 125 + (Math.random() - 0.5) * 65;
        b.vy += dy * 135;
      }
    }
    this.onEvent('nudge', { warnings: this.tiltWarnings });
    return { tilted: false, warnings: this.tiltWarnings };
  }

  step(frameDt) {
    const clampedDt = Math.min(frameDt, 1 / 30);
    const subSteps = 8; // 480 Hz rigid-body precision for crisp cradling & zero tunneling!
    const dt = clampedDt / subSteps;

    // Frame-level timers & cooldowns
    if (this.tiltDecay > 0 && !this.tilted) {
      this.tiltDecay -= clampedDt;
      if (this.tiltDecay <= 0) this.tiltWarnings = Math.max(0, this.tiltWarnings - 1);
    }
    for (const bm of this.table.bumpers) if (bm.hitTimer > 0) bm.hitTimer = Math.max(0, bm.hitTimer - clampedDt);
    for (const sl of this.table.slingshots) if (sl.flash > 0) sl.flash = Math.max(0, sl.flash - clampedDt);
    for (const tg of this.table.dropTargets) if (tg.flash > 0) tg.flash = Math.max(0, tg.flash - clampedDt);
    for (const ro of this.table.rollovers) if (ro.cooldown > 0) ro.cooldown = Math.max(0, ro.cooldown - clampedDt);
    for (const rm of this.table.ramps) {
      if (rm.cooldown > 0) rm.cooldown = Math.max(0, rm.cooldown - clampedDt);
      if (rm.flash > 0) rm.flash = Math.max(0, rm.flash - clampedDt);
    }
    if (this.table.kickback.flash > 0) this.table.kickback.flash = Math.max(0, this.table.kickback.flash - clampedDt);
    if (this.table.spinner.cooldown > 0) this.table.spinner.cooldown = Math.max(0, this.table.spinner.cooldown - clampedDt);
    if (this.table.core.cooldown > 0) this.table.core.cooldown = Math.max(0, this.table.core.cooldown - clampedDt);

    // Spinner angular momentum
    const sp = this.table.spinner;
    if (Math.abs(sp.spinSpeed) > 0.2) {
      sp.angle += sp.spinSpeed * clampedDt;
      sp.spinSpeed *= Math.pow(0.3, clampedDt);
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

    // Held ball inside Center Cyber Core
    const core = this.table.core;
    if (core.capturedBall) {
      core.captureTimer -= clampedDt;
      core.capturedBall.x = core.x;
      core.capturedBall.y = core.y;
      core.capturedBall.vx = 0;
      core.capturedBall.vy = 0;
      if (core.captureTimer <= 0) {
        const released = core.capturedBall;
        core.capturedBall = null;
        core.cooldown = 0.7;
        // Eject smoothly down-left or down-right toward flippers (never straight SDTM!)
        const side = Math.random() < 0.5 ? -1 : 1;
        released.vx = side * (165 + Math.random() * 80);
        released.vy = 320 + Math.random() * 60;

        if (core.exposed && core.locks >= core.locksNeeded) {
          core.locks = 0;
          core.exposed = false;
          for (const t of this.table.dropTargets) {
            if (t.bank === 'core') t.down = false;
          }
          // Launch 2 extra glowing multiballs!
          this.spawnMultiballFromCore(core.x - 16, core.y + 8, -240, 220, '#facc15');
          this.spawnMultiballFromCore(core.x + 16, core.y + 8, 240, 220, '#f472b6');
          this.onEvent('multiball', { x: core.x, y: core.y });
        } else {
          this.onEvent('core_eject', { x: core.x, y: core.y, locks: core.locks });
        }
      }
    }

    // Advance elevated wireform ramp balls smoothly along their overhead splines!
    for (const b of this.balls) {
      if (!b.onRamp) continue;
      this._stepRampBall(b, clampedDt);
    }

    for (let s = 0; s < subSteps; s++) {
      this._subStep(dt);
    }

    // Trails & drains
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.trail.push({ x: b.x, y: b.y, onRamp: Boolean(b.onRamp) });
      if (b.trail.length > 10) b.trail.shift();

      if (!b.onRamp && b.y - b.r > TABLE_H + 14) {
        this.balls.splice(i, 1);
        this.onEvent('drain', { remaining: this.balls.length });
      }
    }
  }

  _stepRampBall(b, dt) {
    const st = b.onRamp;
    const pts = st.ramp.path;
    let remaining = st.speed * dt;
    while (remaining > 0 && st.segIdx < pts.length - 1) {
      const a = pts[st.segIdx];
      const c = pts[st.segIdx + 1];
      const segLen = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      const leftOnSeg = (1 - st.segT) * segLen;
      if (remaining < leftOnSeg) {
        st.segT += remaining / segLen;
        remaining = 0;
      } else {
        remaining -= leftOnSeg;
        st.segIdx++;
        st.segT = 0;
      }
    }

    if (st.segIdx >= pts.length - 1) {
      // Drop smoothly out of overhead wireform right into the inlane!
      const end = pts[pts.length - 1];
      b.x = end.x;
      b.y = end.y;
      b.vx = st.ramp.exitVx;
      b.vy = st.ramp.exitVy;
      b.onRamp = null;
      this.onEvent('ramp_complete', { ramp: st.ramp, x: end.x, y: end.y });
      return;
    }

    const a = pts[st.segIdx];
    const c = pts[st.segIdx + 1];
    b.x = a.x + (c.x - a.x) * st.segT;
    b.y = a.y + (c.y - a.y) * st.segT;
    b.vx = 0;
    b.vy = 0;
  }

  _subStep(dt) {
    // 1. Update Flippers smoothly
    for (const f of [this.table.flippers.left, this.table.flippers.right]) {
      f.prevAngle = f.angle;
      const target = f.pressed ? f.upAngle : f.restAngle;
      const diff = target - f.angle;
      const rate = f.pressed ? FLIPPER_UP_SPEED : FLIPPER_DOWN_SPEED;
      const maxDelta = rate * dt;
      if (Math.abs(diff) <= maxDelta) f.angle = target;
      else f.angle += Math.sign(diff) * maxDelta;
      f.angVel = (f.angle - f.prevAngle) / dt;
    }

    // 2. Integrate free playfield balls
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.onRamp || b === this.table.core.capturedBall) continue;

      b.vy += GRAVITY * dt;
      b.vx *= 1 - 0.05 * dt;
      b.vy *= 1 - 0.05 * dt;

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

      if (b.inLane && b.x < PLUNGER.laneLeft - b.r) {
        b.inLane = false;
      }

      // Plunger floor
      if (b.x >= PLUNGER.laneLeft - 1 && b.y > 550) {
        const plungerTop = PLUNGER.restY + this.plungerPull * PLUNGER.maxPull;
        if (b.y + b.r > plungerTop) {
          b.y = plungerTop - b.r;
          if (b.vy > 0) b.vy = -b.vy * 0.1;
          b.vx *= 0.9;
        }
      }

      // Static walls & rails
      for (let w = 0; w < this.table.walls.length; w++) {
        const seg = this.table.walls[w];
        this._collideSegment(b, seg.x1, seg.y1, seg.x2, seg.y2, seg.restitution, 0, 0, 0, 0.02);
      }

      // One-way shooter gate
      const gate = this.table.oneWayGate;
      if (!b.inLane) {
        const hit = this._collideSegment(b, gate.x1, gate.y1, gate.x2, gate.y2, 0.45, gate.blockNx, gate.blockNy, 0, 0.02);
        if (hit && b.vx > 0) b.vx = -Math.abs(b.vx) * 0.55;
      }

      // Rubber posts (subtle scatter)
      for (let p = 0; p < this.table.posts.length; p++) {
        const post = this.table.posts[p];
        this._collideCircle(b, post.x, post.y, post.r, 0.62, 0, 0.08);
      }

      // Upper-Right Tri-Core Jet Bumpers (organic scatter + loop breaker)
      for (let k = 0; k < this.table.bumpers.length; k++) {
        const bm = this.table.bumpers[k];
        const kick = bm.kickSpeed * (0.86 + Math.random() * 0.28);
        if (this._collideCircle(b, bm.x, bm.y, bm.r, 0.85, kick, 0.22)) {
          bm.hitTimer = 0.18;
          this._applyLoopBreaker(b, bm.id);
          this.onEvent('bumper', { bumper: bm, x: bm.x, y: bm.y });
        }
      }

      // Active Slingshots
      for (let k = 0; k < this.table.slingshots.length; k++) {
        const sl = this.table.slingshots[k];
        const kick = sl.kickSpeed * (0.88 + Math.random() * 0.24);
        if (this._collideSegment(b, sl.x1, sl.y1, sl.x2, sl.y2, 0.9, 0, 0, kick, 0.16)) {
          sl.flash = 0.18;
          this._applyLoopBreaker(b, sl.id);
          this.onEvent('slingshot', { sling: sl, x: (sl.x1 + sl.x2) * 0.5, y: (sl.y1 + sl.y2) * 0.5 });
        }
      }

      // Drop Targets (Core Shields & Side Kickback Targets)
      for (let k = 0; k < this.table.dropTargets.length; k++) {
        const tg = this.table.dropTargets[k];
        if (tg.down) continue;
        if (this._collideSegment(b, tg.x1, tg.y1, tg.x2, tg.y2, 0.68, 0, 0, 0, 0.06)) {
          tg.down = true;
          tg.flash = 0.28;
          const bankDone = this.table.dropTargets
            .filter((t) => t.bank === tg.bank)
            .every((t) => t.down);
          if (bankDone) {
            if (tg.bank === 'core') {
              this.table.core.exposed = true;
            } else if (tg.bank === 'kick') {
              this.table.kickback.armed = true;
              this.table.kickback.flash = 0.45;
              for (const t of this.table.dropTargets) {
                if (t.bank === 'kick') t.down = false;
              }
            }
          }
          this.onEvent('drop_target', {
            target: tg,
            bankCompleted: bankDone,
            x: (tg.x1 + tg.x2) * 0.5,
            y: (tg.y1 + tg.y2) * 0.5,
          });
        }
      }

      // Swept Capsule Flippers (with crisp cradling + aimable lever strike)
      this._collideFlipper(b, this.table.flippers.left);
      this._collideFlipper(b, this.table.flippers.right);

      // Sensors: Ramps, Rollovers/Skill Shot, Spinner, Kickback, Cyber Core
      this._checkSensors(b);

      // Hard outer safety clamp
      if (b.x < 16 + b.r) { b.x = 16 + b.r; if (b.vx < 0) b.vx *= -0.5; }
      if (b.x > TABLE_W - 14 - b.r) { b.x = TABLE_W - 14 - b.r; if (b.vx > 0) b.vx *= -0.5; }
      if (b.y < 16 + b.r) { b.y = 16 + b.r; if (b.vy < 0) b.vy *= -0.5; }
    }

    // 3. Ball-vs-Ball collisions (3-Ball Multiball)
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i];
        const b = this.balls[j];
        if (a.onRamp || b.onRamp || a === this.table.core.capturedBall || b === this.table.core.capturedBall) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.r + b.r;
        const distSq = dx * dx + dy * dy;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap; a.y -= ny * overlap;
          b.x += nx * overlap; b.y += ny * overlap;
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vn < 0) {
            const imp = -0.9 * vn;
            a.vx -= nx * imp; a.vy -= ny * imp;
            b.vx += nx * imp; b.vy += ny * imp;
          }
        }
      }
    }
  }

  _applyLoopBreaker(b, hitId) {
    b.rapidHits = (b.rapidHitTimer > 0) ? (b.rapidHits + 1) : 1;
    b.rapidHitTimer = 1.65;
    if (b.rapidHits >= 4) {
      const deflect = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.35);
      const r = rotateVec(b.vx, b.vy, deflect);
      b.vx = r.x;
      b.vy = r.y + (Math.random() < 0.65 ? 130 : -95);
      b.rapidHits = 0;
    } else if (hitId === b.lastHitId) {
      const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 0.34);
      b.vx = r.x;
      b.vy = r.y;
    }
    b.lastHitId = hitId;
  }

  _collideSegment(b, x1, y1, x2, y2, restitution, oneWayNx = 0, oneWayNy = 0, minKick = 0, scatterRad = 0.02) {
    const cp = closestPointOnSegment(b.x, b.y, x1, y1, x2, y2);
    const dx = b.x - cp.x;
    const dy = b.y - cp.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= b.r * b.r) return false;

    const dist = Math.sqrt(distSq) || 0.0001;
    const nx = dx / dist;
    const ny = dy / dist;
    if ((oneWayNx !== 0 || oneWayNy !== 0) && nx * oneWayNx + ny * oneWayNy < 0) return false;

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
        const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 2 * scatterRad);
        b.vx = r.x;
        b.vy = r.y;
      }
      return true;
    }
    return false;
  }

  _collideCircle(b, cx, cy, cr, restitution, minKick = 0, scatterRad = 0.04) {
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
        const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 2 * scatterRad);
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
    b.x = cp.x + nx * minDist;
    b.y = cp.y + ny * minDist;

    // Exact surface velocity v = omega × r
    const rx = cp.x - f.px;
    const ry = cp.y - f.py;
    const surfVx = -f.angVel * ry;
    const surfVy = f.angVel * rx;
    const relVn = (b.vx - surfVx) * nx + (b.vy - surfVy) * ny;

    if (relVn < 0) {
      const isSwingingUp = (f.side === 'left' && f.angVel < -0.5) || (f.side === 'right' && f.angVel > 0.5);
      // Soft cushion when stationary so live catches & cradles feel authentic!
      const rest = isSwingingUp ? 0.58 : 0.24;
      b.vx -= (1 + rest) * relVn * nx;
      b.vy -= (1 + rest) * relVn * ny;

      if (isSwingingUp) {
        const leverage = 0.48 + 0.52 * cp.t;
        const boost = 250 * leverage * (0.95 + Math.random() * 0.1);
        b.vx += nx * boost;
        b.vy += ny * boost;
        // Tiny organic spin
        const r = rotateVec(b.vx, b.vy, (Math.random() - 0.5) * 0.05);
        b.vx = r.x;
        b.vy = r.y;
      }
    }
  }

  _checkSensors(b) {
    // 1. Overhead Sweeping Return Ramps (Left & Right)
    for (const rm of this.table.ramps) {
      if (rm.cooldown > 0) continue;
      if (b.vy < rm.minVy && Math.hypot(b.x - rm.entryX, b.y - rm.entryY) < rm.entryR) {
        rm.cooldown = 0.85;
        rm.flash = 0.7;
        b.onRamp = {
          ramp: rm,
          segIdx: 0,
          segT: 0,
          speed: clamp(Math.hypot(b.vx, b.vy) * 0.92, 540, 760),
        };
        this.skillShotActive = false;
        this.onEvent('ramp_enter', { ramp: rm, x: rm.entryX, y: rm.entryY });
        return;
      }
    }

    // 2. Top C-Y-B Rollover Lanes + Plunger Skill Shot!
    for (let idx = 0; idx < this.table.rollovers.length; idx++) {
      const ro = this.table.rollovers[idx];
      if (ro.cooldown > 0) continue;
      if (Math.hypot(b.x - ro.x, b.y - ro.y) < ro.r + b.r * 0.45) {
        ro.cooldown = 0.5;
        const isSkill = this.skillShotActive && idx === this.skillShotLaneIdx;
        this.skillShotActive = false;
        ro.lit = true;
        const allLit = this.table.rollovers.every((x) => x.lit);
        if (allLit) {
          for (const x of this.table.rollovers) x.lit = false;
        }
        this.onEvent('rollover', { lane: ro, allLit, isSkill, x: ro.x, y: ro.y });
      }
    }

    // 3. Left Orbit Spinner
    const sp = this.table.spinner;
    if (sp.cooldown <= 0 && b.x > sp.x1 - 4 && b.x < sp.x2 + 4 && Math.abs(b.y - sp.cy) < 12) {
      const speed = Math.abs(b.vy);
      if (speed > 120) {
        sp.cooldown = 0.3;
        sp.spinSpeed = Math.sign(-b.vy || 1) * clamp(speed * 0.065, 18, 66);
        this.skillShotActive = false;
        this.onEvent('spinner_hit', { x: sp.cx, y: sp.cy });
      }
    }

    // 4. Left Outlane Laser Kickback
    const kb = this.table.kickback;
    if (kb.armed && b.y > kb.y - 10 && b.y < kb.y + 24 && b.x < 48 && b.vy > 0) {
      kb.armed = false;
      kb.flash = 0.45;
      b.vy = -820;
      b.vx = 35;
      this.onEvent('kickback', { x: kb.x, y: kb.y });
    }

    // 5. Center Cyber Core Hole (behind the 3 Shield Targets)
    const core = this.table.core;
    if (core.cooldown <= 0 && !core.capturedBall && Math.hypot(b.x - core.x, b.y - core.y) < core.r) {
      core.capturedBall = b;
      this.skillShotActive = false;
      if (core.exposed) {
        core.locks++;
        core.captureTimer = core.locks >= core.locksNeeded ? 0.5 : 0.3;
        this.onEvent('core_lock', { locks: core.locks, needed: core.locksNeeded, x: core.x, y: core.y });
      } else {
        core.captureTimer = 0.22;
        this.onEvent('core_bounce', { x: core.x, y: core.y });
      }
    }
  }
}
