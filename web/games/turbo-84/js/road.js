// Endless Procedural Pseudo-3D Highway Generator, Seamless Biome Morphing, Neon Tunnels,
// Jump Ramps, Rival Boss AI, Blinking Turn-Signal Traffic, 5 Selectable 1984 Rides & 3 Speed Classes!

export const SEG_LEN = 200;
export const RUMBLE_LEN = 3;
export const ROAD_W = 2000;
export const CAMERA_H = 1050;
export const DRAW_DIST = 175;
export const CHECKPOINT_SEGS = 860; // ~18–22s per biome zone at balanced OutRun pace!

export const SPEED_CLASSES = {
  cruise: { id: 'cruise', name: 'CRUISE', mph: 165, topSpeed: 7900,  nitroSpeed: 11200, scoreMult: 0.85, trafficScale: 0.82, timeStart: 36, timeExtBase: 24, desc: 'Chill 165 MPH sunset flow' },
  arcade: { id: 'arcade', name: 'ARCADE', mph: 195, topSpeed: 9400,  nitroSpeed: 13400, scoreMult: 1.00, trafficScale: 1.00, timeStart: 32, timeExtBase: 21, desc: 'Balanced OutRun 195 MPH' },
  turbo:  { id: 'turbo',  name: 'TURBO',  mph: 225, topSpeed: 10900, nitroSpeed: 15200, scoreMult: 1.35, trafficScale: 1.16, timeStart: 28, timeExtBase: 18, desc: 'Pro 225 MPH · 1.35× Score' },
};

export const CARS = [
  {
    id: 'testarossa',
    name: 'Testarossa 84',
    tag: 'DRIFT KING',
    speedMult: 1.00,
    accelMult: 1.00,
    gripMult: 1.04,
    nitroCharge: 1.00,
    hitbox: 0.14,
    bodyTop: '#be123c',
    bodyMid: '#881337',
    bodyBot: '#310a1a',
    trim: '#f472b6',
    glow: 'rgba(244, 63, 142, 0.58)',
    plate: '84',
  },
  {
    id: 'countach',
    name: 'Countach Wedge',
    tag: 'TOP SPEED',
    speedMult: 1.06,
    accelMult: 0.96,
    gripMult: 0.95,
    nitroCharge: 0.96,
    hitbox: 0.15,
    bodyTop: '#f8fafc',
    bodyMid: '#cbd5e1',
    bodyBot: '#475569',
    trim: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.56)',
    plate: 'LP5',
  },
  {
    id: 'delorean',
    name: 'DeLorean Flux',
    tag: 'FAST NITRO',
    speedMult: 0.99,
    accelMult: 1.04,
    gripMult: 1.02,
    nitroCharge: 1.28,
    hitbox: 0.14,
    bodyTop: '#94a3b8',
    bodyMid: '#64748b',
    bodyBot: '#1e293b',
    trim: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.65)',
    plate: '88M',
  },
  {
    id: 'f40',
    name: 'F40 Twin-Turbo',
    tag: 'RAZOR GRIP',
    speedMult: 1.03,
    accelMult: 1.08,
    gripMult: 1.12,
    nitroCharge: 1.02,
    hitbox: 0.14,
    bodyTop: '#312e81',
    bodyMid: '#1e1b4b',
    bodyBot: '#0f172a',
    trim: '#facc15',
    glow: 'rgba(250, 204, 21, 0.55)',
    plate: 'F40',
  },
  {
    id: 'cyberbike',
    name: 'Neo Cyber Bike',
    tag: 'SLIM HITBOX',
    speedMult: 1.02,
    accelMult: 1.12,
    gripMult: 1.10,
    nitroCharge: 1.10,
    hitbox: 0.08,
    bodyTop: '#dc2626',
    bodyMid: '#991b1b',
    bodyBot: '#1f0912',
    trim: '#a3e635',
    glow: 'rgba(163, 230, 53, 0.62)',
    plate: 'AKR',
  },
];

export const ZONES = [
  {
    name: 'MIAMI SUNSET',
    skyTop: '#08041c',
    skyMid: '#240b4c',
    skyBot: '#f43f8e',
    sunTop: '#fef08a',
    sunMid: '#fb923c',
    sunBot: '#f43f5e',
    mtnBack: '#1b0b38',
    mtnFront: '#120629',
    mtnEdge: '#f472b6',
    groundA: '#0b061d',
    groundB: '#120a2e',
    gridLine: '#f472b6',
    roadA: '#13162a',
    roadB: '#181c34',
    rumbleA: '#f43f8e',
    rumbleB: '#22d3ee',
    laneCol: '#38bdf8',
    edgeCol: '#f472b6',
    propStyle: 'palm',
    archCol: '#22d3ee',
    rain: false,
    night: false,
  },
  {
    name: 'MIDNIGHT TOKYO',
    skyTop: '#030716',
    skyMid: '#0e1742',
    skyBot: '#7c3aed',
    sunTop: '#e0f2fe',
    sunMid: '#38bdf8',
    sunBot: '#a855f7',
    mtnBack: '#0a102b',
    mtnFront: '#060a1e',
    mtnEdge: '#38bdf8',
    groundA: '#060918',
    groundB: '#0c122b',
    gridLine: '#38bdf8',
    roadA: '#0d1426',
    roadB: '#131d36',
    rumbleA: '#38bdf8',
    rumbleB: '#e879f9',
    laneCol: '#e879f9',
    edgeCol: '#38bdf8',
    propStyle: 'city',
    archCol: '#e879f9',
    rain: true,
    night: true,
  },
  {
    name: 'CYBER DESERT',
    skyTop: '#160514',
    skyMid: '#4c1028',
    skyBot: '#f97316',
    sunTop: '#ffffff',
    sunMid: '#facc15',
    sunBot: '#ef4444',
    mtnBack: '#2b0a18',
    mtnFront: '#1d0710',
    mtnEdge: '#fb923c',
    groundA: '#180710',
    groundB: '#240b18',
    gridLine: '#fb923c',
    roadA: '#1c121e',
    roadB: '#241726',
    rumbleA: '#facc15',
    rumbleB: '#f43f5e',
    laneCol: '#facc15',
    edgeCol: '#fb923c',
    propStyle: 'desert',
    archCol: '#facc15',
    rain: false,
    night: false,
  },
  {
    name: 'LASER OVERDRIVE',
    skyTop: '#040314',
    skyMid: '#180b45',
    skyBot: '#06b6d4',
    sunTop: '#ffffff',
    sunMid: '#22d3ee',
    sunBot: '#ec4899',
    mtnBack: '#120836',
    mtnFront: '#090421',
    mtnEdge: '#22d3ee',
    groundA: '#07041c',
    groundB: '#0e0830',
    gridLine: '#22d3ee',
    roadA: '#11112b',
    roadB: '#17173a',
    rumbleA: '#22d3ee',
    rumbleB: '#a3e635',
    laneCol: '#a3e635',
    edgeCol: '#22d3ee',
    propStyle: 'laser',
    archCol: '#a3e635',
    rain: false,
    night: true,
  },
];

const RIVAL_NAMES = ['VIPER-X', 'MIDNIGHT DIABLO', 'CYBER COUNTACH', 'MIAMI PHANTOM', 'TOKYO WRAITH'];
const BILLBOARD_TEXTS = ['TURBO 84', 'OUTRUN', 'NITRO', 'SYNTHWAVE', '1984', 'OVERDRIVE', 'TRACEFLOW', 'DRIFT!'];

function parseHex(h) {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const PARSED_ZONES = ZONES.map((z) => {
  const out = {};
  for (const k of ['skyTop', 'skyMid', 'skyBot', 'sunTop', 'sunMid', 'sunBot', 'mtnBack', 'mtnFront', 'mtnEdge', 'groundA', 'groundB', 'gridLine', 'roadA', 'roadB', 'rumbleA', 'rumbleB', 'laneCol', 'edgeCol', 'archCol']) {
    out[k] = parseHex(z[k]);
  }
  return out;
});

function lerpHex(a, b, t) {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

const STATIC_ZONES = ZONES.map((z, idx) => ({ ...z, isCity: idx === 1 }));
const BLEND_LEN = 70;
const TRANSITION_PAL_CACHE = new Array(ZONES.length * BLEND_LEN);

export function getBlendedPalette(absSegIdx) {
  const safeIdx = Math.max(0, absSegIdx | 0);
  const rawZone = Math.floor(safeIdx / CHECKPOINT_SEGS);
  const inZone = safeIdx % CHECKPOINT_SEGS;
  const zA = rawZone % ZONES.length;
  if (inZone < CHECKPOINT_SEGS - BLEND_LEN) {
    return STATIC_ZONES[zA];
  }
  const step = inZone - (CHECKPOINT_SEGS - BLEND_LEN);
  const cacheKey = zA * BLEND_LEN + step;
  const cached = TRANSITION_PAL_CACHE[cacheKey];
  if (cached) return cached;

  const t = step / BLEND_LEN;
  const zB = (rawZone + 1) % ZONES.length;
  const a = PARSED_ZONES[zA];
  const b = PARSED_ZONES[zB];
  const pal = {
    name: ZONES[zA].name,
    rain: ZONES[zA].rain || (t > 0.5 && ZONES[zB].rain),
    night: ZONES[zA].night || (t > 0.5 && ZONES[zB].night),
    isCity: zA === 1 || (t > 0.5 && zB === 1),
  };
  for (const k of Object.keys(a)) pal[k] = lerpHex(a[k], b[k], t);
  TRANSITION_PAL_CACHE[cacheKey] = pal;
  return pal;
}

function easeIn(a, b, pct) { return a + (b - a) * pct * pct; }
function easeInOut(a, b, pct) { return a + (b - a) * (-Math.cos(pct * Math.PI) / 2 + 0.5); }

export class EndlessRoad {
  constructor() {
    this.championTag = 'TURBO 84';
    this.trafficScale = 1.0;
    this.reset();
  }

  setChampionTag(tag) {
    if (tag && typeof tag === 'string') {
      this.championTag = `#1 ${tag.slice(0, 10).toUpperCase()}`;
    }
  }

  setTrafficScale(sc) {
    this.trafficScale = sc || 1.0;
  }

  reset() {
    this.baseIndex = 0;
    this.segments = [];
    this.lastY = 0;
    this.nextCheckpointIndex = CHECKPOINT_SEGS;
    this.cars = [];
    this.rival = null;
    this._carId = 1;
    this._tunnelCooldown = 0;

    // Clean starting grid straightaway with iconic overhead START gantry!
    this._addSection(24, 26, 16, 0, 0, 0, { startRunway: true });
    this.ensureAhead(0);
  }

  totalGeneratedIndex() {
    return this.baseIndex + this.segments.length;
  }

  segmentAt(absIdx) {
    const local = absIdx - this.baseIndex;
    if (local < 0 || local >= this.segments.length) return null;
    return this.segments[local];
  }

  segmentByZ(z) {
    const absIdx = Math.floor(z / SEG_LEN);
    return this.segmentAt(absIdx) || this.segments[0];
  }

  ensureAhead(playerZ) {
    const curSeg = Math.floor(playerZ / SEG_LEN);

    const trimTo = curSeg - 32;
    if (trimTo > this.baseIndex + 60) {
      const drop = trimTo - this.baseIndex;
      this.segments.splice(0, drop);
      this.baseIndex = trimTo;
    }

    while (this.totalGeneratedIndex() < curSeg + DRAW_DIST + 180) {
      this._appendProceduralChunk();
    }

    this._maintainTraffic(playerZ);
  }

  spawnRival(playerZ, zoneNum, baseTopSpeed) {
    const name = RIVAL_NAMES[(zoneNum - 1) % RIVAL_NAMES.length];
    const lane = Math.random() < 0.5 ? -0.52 : 0.52;
    this.rival = {
      name,
      x: lane,
      targetX: lane,
      z: playerZ + SEG_LEN * 26,
      speed: baseTopSpeed * 0.94,
      color: '#facc15',
      trim: '#f43f8e',
      w: 0.30,
      laneTimer: 1.4,
      targetCheckpointZ: Math.ceil((playerZ + SEG_LEN * 60) / (CHECKPOINT_SEGS * SEG_LEN)) * CHECKPOINT_SEGS * SEG_LEN,
      active: true,
      overtaken: false,
    };
    return this.rival;
  }

  _appendProceduralChunk() {
    const startIdx = this.totalGeneratedIndex();
    const zoneIdx = Math.floor(startIdx / CHECKPOINT_SEGS) % ZONES.length;
    const difficulty = Math.min(1, startIdx / (CHECKPOINT_SEGS * 5));
    if (this._tunnelCooldown > 0) this._tunnelCooldown--;

    const pattern = Math.random();
    if (pattern < 0.14 && this._tunnelCooldown <= 0 && startIdx > 90) {
      // Glowing rib-vaulted Synthwave Neon Tunnel!
      this._tunnelCooldown = 3;
      const curve = (Math.random() - 0.5) * 2.2;
      this._addSection(12, 46, 12, curve, 0, zoneIdx, { tunnel: true, addBoost: true });
    } else if (pattern < 0.34) {
      // Sweeping OutRun curve + rolling hill (perfect for Drift-Boosts!)
      const dir = Math.random() < 0.5 ? -1 : 1;
      const curve = dir * (2.4 + Math.random() * (2.1 + difficulty * 1.4));
      const hill = (Math.random() - 0.5) * 44;
      this._addSection(16, 40 + Math.floor(Math.random() * 24), 18, curve, hill, zoneIdx, {});
    } else if (pattern < 0.54) {
      // Classic OutRun S-bend chicane
      const dir = Math.random() < 0.5 ? -1 : 1;
      const c1 = dir * (2.8 + Math.random() * (1.7 + difficulty * 1.2));
      this._addSection(12, 26, 12, c1, 22, zoneIdx, {});
      this._addSection(12, 28, 14, -c1 * 1.04, -24, zoneIdx, {});
    } else if (pattern < 0.74) {
      // Roller-coaster hill straight with Jump Ramp & Boost Pad!
      const h1 = 26 + Math.random() * 20;
      this._addSection(14, 24, 14, (Math.random() - 0.5) * 1.1, h1, zoneIdx, { addBoost: true, addRamp: true });
      this._addSection(14, 24, 14, (Math.random() - 0.5) * 1.1, -h1 * 0.9, zoneIdx, {});
    } else if (pattern < 0.88) {
      // Sweeping Hairpin Drift Corner with glowing chevrons
      const dir = Math.random() < 0.5 ? -1 : 1;
      const curve = dir * (3.9 + Math.random() * (1.5 + difficulty * 1.2));
      this._addSection(14, 34, 16, curve, (Math.random() - 0.5) * 18, zoneIdx, {});
    } else {
      // High-speed Neon Turbo Straightaway with Jump Ramp
      this._addSection(10, 36, 12, 0, (Math.random() - 0.5) * 12, zoneIdx, { addBoost: true, addRamp: Math.random() < 0.65 });
    }
  }

  _addSection(enter, hold, leave, curve, yDeltaSegs, zoneIdx, opts = {}) {
    const startY = this.lastY;
    const endY = Math.max(-1800, Math.min(2600, startY + yDeltaSegs * SEG_LEN * 0.25));
    const total = enter + hold + leave;
    const boostAt = opts.addBoost ? Math.floor(total * 0.42) : -1;
    const boostLane = (Math.floor(Math.random() * 3) - 1) * 0.58;
    const rampAt = opts.addRamp ? Math.floor(total * 0.68) : -1;
    const rampLane = boostLane === 0 ? (Math.random() < 0.5 ? -0.58 : 0.58) : 0;

    for (let n = 0; n < total; n++) {
      let c = 0;
      if (n < enter) c = easeIn(0, curve, n / Math.max(1, enter));
      else if (n < enter + hold) c = curve;
      else c = easeInOut(curve, 0, (n - enter - hold) / Math.max(1, leave));

      const y1 = n === 0 ? startY : this.lastY;
      const y2 = easeInOut(startY, endY, (n + 1) / total);
      this.lastY = y2;

      const absIdx = this.totalGeneratedIndex();
      const segZone = Math.floor(absIdx / CHECKPOINT_SEGS) % ZONES.length;
      const z = ZONES[segZone];
      const inTunnel = !!opts.tunnel && n >= 4 && n < total - 4;
      const sprites = [];

      let isCheckpoint = false;
      if (absIdx === this.nextCheckpointIndex) {
        isCheckpoint = true;
        this.nextCheckpointIndex += CHECKPOINT_SEGS;
        sprites.push({ kind: 'checkpoint', offset: 0, zoneNum: Math.floor(absIdx / CHECKPOINT_SEGS) });
      } else if (opts.startRunway && absIdx === 12) {
        sprites.push({ kind: 'startgate', offset: 0 });
      } else if (inTunnel) {
        if (absIdx % 4 === 0) {
          sprites.push({ kind: 'tunnelrib', offset: 0, color: z.archCol });
        }
      } else {
        // Roadside synthwave props
        if (absIdx % 6 === 0) {
          sprites.push({ kind: z.propStyle, offset: -1.38 - Math.random() * 0.45, scale: 0.9 + Math.random() * 0.35 });
          sprites.push({ kind: z.propStyle, offset: 1.38 + Math.random() * 0.45, scale: 0.9 + Math.random() * 0.35 });
        }
        const archMod = (segZone === 1 || segZone === 3) ? 18 : 30;
        if (absIdx > 22 && absIdx % archMod === 0) {
          sprites.push({ kind: 'arch', offset: 0, color: z.archCol });
        }
        if (absIdx > 28 && absIdx % 25 === 0) {
          const side = absIdx % 50 === 0 ? -1.62 : 1.62;
          const isChamp = absIdx % 75 === 0;
          sprites.push({
            kind: 'billboard',
            offset: side,
            text: isChamp ? this.championTag : BILLBOARD_TEXTS[absIdx % BILLBOARD_TEXTS.length],
            color: isChamp ? '#facc15' : (side < 0 ? '#22d3ee' : '#f472b6'),
          });
        }
        if (Math.abs(c) >= 3.1 && absIdx % 5 === 0) {
          const outer = c > 0 ? -1.24 : 1.24;
          sprites.push({ kind: 'chevron', offset: outer, dir: Math.sign(c) });
        }
      }

      const boostPad = (!inTunnel && n === boostAt) ? { x: boostLane, hit: false } : null;
      const jumpRamp = (!inTunnel && n === rampAt) ? { x: rampLane, hit: false } : null;

      this.segments.push({
        index: absIdx,
        zoneIdx: segZone,
        p1: { world: { x: 0, y: y1, z: absIdx * SEG_LEN }, camera: {}, screen: {} },
        p2: { world: { x: 0, y: y2, z: (absIdx + 1) * SEG_LEN }, camera: {}, screen: {} },
        curve: c,
        sprites,
        boostPad,
        jumpRamp,
        tunnel: inTunnel,
        isCheckpoint,
        checkpointHit: false,
        dark: Math.floor(absIdx / RUMBLE_LEN) % 2 === 1,
        clip: 0,
      });
    }
  }

  _maintainTraffic(playerZ) {
    const minZ = playerZ - SEG_LEN * 12;
    const maxZ = playerZ + SEG_LEN * (DRAW_DIST - 8);

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.z < minZ || car.z > maxZ + SEG_LEN * 42) {
        this.cars.splice(i, 1);
      }
    }

    const zoneNum = Math.floor(playerZ / (CHECKPOINT_SEGS * SEG_LEN));
    const desiredCount = Math.min(20, Math.round((9 + zoneNum * 1.6) * this.trafficScale));
    const lanes = [-0.62, 0, 0.62];

    let guard = 0;
    while (this.cars.length < desiredCount && guard++ < 25) {
      const z = playerZ + SEG_LEN * (40 + Math.random() * (DRAW_DIST - 48));
      const lane = lanes[Math.floor(Math.random() * lanes.length)];
      // Never spawn an impassable 3-wide wall!
      const tooClose = this.cars.some((o) => Math.abs(o.z - z) < SEG_LEN * 14);
      if (tooClose) continue;

      const roll = Math.random();
      const kind = roll < 0.44 ? 'coupe' : (roll < 0.72 ? 'van' : (roll < 0.88 ? 'truck' : 'interceptor'));
      const palette = kind === 'coupe'
        ? ['#22d3ee', '#f472b6', '#facc15', '#34d399'][Math.floor(Math.random() * 4)]
        : kind === 'van'
          ? ['#a78bfa', '#fb923c', '#38bdf8'][Math.floor(Math.random() * 3)]
          : kind === 'truck'
            ? '#f43f5e'
            : '#facc15';

      // Proportional to balanced 9400 Arcade speed so traffic closes smoothly & readably!
      const baseSpeed = kind === 'truck' ? 3200 : (kind === 'van' ? 4000 : (kind === 'interceptor' ? 5600 : 4700));
      this.cars.push({
        id: this._carId++,
        kind,
        color: palette,
        x: lane,
        targetX: lane,
        z,
        speed: (baseSpeed + Math.random() * 750) * Math.max(0.82, Math.min(1.18, this.trafficScale)),
        w: kind === 'truck' ? 0.34 : 0.27,
        nearMissed: false,
        passedSound: false,
        bumpedTimer: 0,
        shuntedVx: 0,
        laneTimer: 2.0 + Math.random() * 3.2,
        blinkTimer: 0, // Blinks amber turn signal 1.1s BEFORE changing lanes!
        pendingLane: lane,
      });
    }
  }

  updateTraffic(dt, playerZ = 0, playerSpeed = 9000) {
    const lanes = [-0.62, 0, 0.62];
    for (const car of this.cars) {
      car.z += car.speed * dt;
      if (car.bumpedTimer > 0) car.bumpedTimer = Math.max(0, car.bumpedTimer - dt);
      if (car.shuntedVx) {
        car.x += car.shuntedVx * dt;
        car.shuntedVx *= Math.pow(0.18, dt);
        if (Math.abs(car.shuntedVx) < 0.05) car.shuntedVx = 0;
      }

      // Interceptors telegraph lane changes with blinking amber turn signals!
      if (car.kind === 'interceptor' && !car.shuntedVx) {
        if (car.blinkTimer > 0) {
          car.blinkTimer -= dt;
          if (car.blinkTimer <= 0) {
            car.targetX = car.pendingLane;
          }
        } else {
          car.laneTimer -= dt;
          if (car.laneTimer <= 0) {
            car.laneTimer = 2.8 + Math.random() * 2.8;
            const choices = lanes.filter((l) => Math.abs(l - car.x) > 0.2);
            car.pendingLane = choices[Math.floor(Math.random() * choices.length)];
            car.blinkTimer = 1.1; // 1.1s amber blinker warning before sliding!
          }
        }
        car.x += (car.targetX - car.x) * Math.min(1, dt * 2.4);
      }
    }

    // Update Rival Boss Supercar!
    if (this.rival && this.rival.active) {
      const rv = this.rival;
      // Rubber-band gently so the duel stays super exciting without being unfair!
      const leadDist = rv.z - playerZ;
      const rubber = leadDist > SEG_LEN * 42 ? 0.88 : (leadDist < -SEG_LEN * 18 ? 1.07 : 0.99);
      rv.z += Math.max(4500, playerSpeed * 0.95 * rubber) * dt;
      rv.laneTimer -= dt;
      if (rv.laneTimer <= 0) {
        rv.laneTimer = 1.6 + Math.random() * 1.4;
        // Weave around traffic
        const aheadCar = this.cars.find((c) => c.z > rv.z && c.z - rv.z < SEG_LEN * 22 && Math.abs(c.x - rv.x) < 0.45);
        if (aheadCar) {
          rv.targetX = aheadCar.x <= 0 ? 0.56 : -0.56;
        } else {
          rv.targetX = lanes[Math.floor(Math.random() * lanes.length)] * 0.85;
        }
      }
      rv.x += (rv.targetX - rv.x) * Math.min(1, dt * 3.0);
    }
  }
}
