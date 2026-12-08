// Endless Procedural Pseudo-3D Highway Generator, 4 Synthwave Biomes & Traffic AI for Turbo 84.
// Classic 1986 Sega Super-Scaler / OutRun segment architecture with hills, sweeping curves,
// roadside neon palms, overhead light arches, billboards, boost pads, and Checkpoint Gates!

export const SEG_LEN = 200;
export const RUMBLE_LEN = 3;
export const ROAD_W = 2000;
export const CAMERA_H = 1050;
export const DRAW_DIST = 175;
export const CHECKPOINT_SEGS = 280; // ~2.2 km per zone checkpoint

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
    gridLine: 'rgba(244, 114, 182, 0.28)',
    roadA: '#13162a',
    roadB: '#181c34',
    rumbleA: '#f43f8e',
    rumbleB: '#22d3ee',
    laneCol: 'rgba(56, 189, 248, 0.85)',
    edgeCol: '#f472b6',
    propStyle: 'palm',
    archCol: '#22d3ee',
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
    gridLine: 'rgba(56, 189, 248, 0.3)',
    roadA: '#0f172a',
    roadB: '#141f38',
    rumbleA: '#38bdf8',
    rumbleB: '#e879f9',
    laneCol: 'rgba(232, 121, 249, 0.88)',
    edgeCol: '#38bdf8',
    propStyle: 'city',
    archCol: '#e879f9',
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
    gridLine: 'rgba(251, 146, 60, 0.3)',
    roadA: '#1c121e',
    roadB: '#241726',
    rumbleA: '#facc15',
    rumbleB: '#f43f5e',
    laneCol: 'rgba(250, 204, 21, 0.9)',
    edgeCol: '#fb923c',
    propStyle: 'desert',
    archCol: '#facc15',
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
    gridLine: 'rgba(34, 211, 238, 0.34)',
    roadA: '#11112b',
    roadB: '#17173a',
    rumbleA: '#22d3ee',
    rumbleB: '#a3e635',
    laneCol: 'rgba(163, 230, 53, 0.9)',
    edgeCol: '#22d3ee',
    propStyle: 'laser',
    archCol: '#a3e635',
  },
];

const BILLBOARD_TEXTS = ['TURBO 84', 'OUTRUN', 'NITRO', 'SYNTHWAVE', '1984', 'OVERDRIVE', 'TRACEFLOW', 'MIAMI'];

function easeIn(a, b, pct) { return a + (b - a) * pct * pct; }
function easeInOut(a, b, pct) { return a + (b - a) * (-Math.cos(pct * Math.PI) / 2 + 0.5); }

export class EndlessRoad {
  constructor() {
    this.reset();
  }

  reset() {
    this.baseIndex = 0;
    this.segments = [];
    this.lastY = 0;
    this.nextCheckpointIndex = CHECKPOINT_SEGS;
    this.zoneCount = 0;
    this.cars = [];
    this._carId = 1;

    // Smooth opening runway so the player launches cleanly
    this._addSection(26, 20, 14, 0, 0, 0);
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

    // Trim far-behind segments to keep memory constant forever
    const trimTo = curSeg - 32;
    if (trimTo > this.baseIndex + 60) {
      const drop = trimTo - this.baseIndex;
      this.segments.splice(0, drop);
      this.baseIndex = trimTo;
    }

    // Generate sculpted highway chunks well ahead of the draw horizon
    while (this.totalGeneratedIndex() < curSeg + DRAW_DIST + 160) {
      this._appendProceduralChunk();
    }

    // Maintain lively retro traffic ahead of the player
    this._maintainTraffic(playerZ);
  }

  _appendProceduralChunk() {
    const startIdx = this.totalGeneratedIndex();
    const zoneIdx = Math.floor(startIdx / CHECKPOINT_SEGS) % ZONES.length;
    const difficulty = Math.min(1, startIdx / (CHECKPOINT_SEGS * 5));

    const pattern = Math.random();
    if (pattern < 0.22) {
      // Sweeping high-speed curve with rolling hill
      const dir = Math.random() < 0.5 ? -1 : 1;
      const curve = dir * (2.2 + Math.random() * (2.2 + difficulty * 1.8));
      const hill = (Math.random() - 0.5) * 42;
      this._addSection(14, 34 + Math.floor(Math.random() * 24), 16, curve, hill, zoneIdx);
    } else if (pattern < 0.44) {
      // Classic OutRun S-bend chicane!
      const dir = Math.random() < 0.5 ? -1 : 1;
      const c1 = dir * (2.8 + Math.random() * (1.8 + difficulty * 1.4));
      this._addSection(10, 22, 10, c1, 20, zoneIdx);
      this._addSection(10, 24, 12, -c1 * 1.05, -24, zoneIdx);
    } else if (pattern < 0.66) {
      // Roller-coaster hills straightaway with boost pads & neon light tunnel!
      const h1 = 26 + Math.random() * 22;
      this._addSection(12, 20, 12, (Math.random() - 0.5) * 1.4, h1, zoneIdx, true);
      this._addSection(12, 20, 12, (Math.random() - 0.5) * 1.4, -h1 * 0.9, zoneIdx, false);
    } else if (pattern < 0.84) {
      // Hairpin drift sweeper (with glowing curve chevron signs!)
      const dir = Math.random() < 0.5 ? -1 : 1;
      const curve = dir * (4.0 + Math.random() * (1.6 + difficulty * 1.5));
      this._addSection(12, 30, 14, curve, (Math.random() - 0.5) * 20, zoneIdx);
    } else {
      // High-speed neon turbo straight!
      this._addSection(10, 32, 10, 0, (Math.random() - 0.5) * 14, zoneIdx, true);
    }
  }

  _addSection(enter, hold, leave, curve, yDeltaSegs, zoneIdx, addBoost = false) {
    const startY = this.lastY;
    const endY = Math.max(-1800, Math.min(2600, startY + yDeltaSegs * SEG_LEN * 0.25));
    const total = enter + hold + leave;
    const boostAt = addBoost ? Math.floor(total * 0.48) : -1;
    const boostLane = (Math.floor(Math.random() * 3) - 1) * 0.58; // -0.58, 0, +0.58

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
      const sprites = [];

      // Checkpoint Gate exactly every CHECKPOINT_SEGS!
      let isCheckpoint = false;
      if (absIdx === this.nextCheckpointIndex) {
        isCheckpoint = true;
        this.nextCheckpointIndex += CHECKPOINT_SEGS;
        sprites.push({ kind: 'checkpoint', offset: 0, zoneNum: Math.floor(absIdx / CHECKPOINT_SEGS) });
      } else {
        // Roadside synthwave props
        if (absIdx % 6 === 0) {
          sprites.push({ kind: z.propStyle, offset: -1.38 - Math.random() * 0.45, scale: 0.9 + Math.random() * 0.35 });
          sprites.push({ kind: z.propStyle, offset: 1.38 + Math.random() * 0.45, scale: 0.9 + Math.random() * 0.35 });
        }
        // Overhead neon light arches on intervals (more frequent in Tokyo / Laser zones!)
        const archMod = (segZone === 1 || segZone === 3) ? 16 : 28;
        if (absIdx > 18 && absIdx % archMod === 0) {
          sprites.push({ kind: 'arch', offset: 0, color: z.archCol });
        }
        // Glowing retro billboards
        if (absIdx > 24 && absIdx % 23 === 0) {
          const side = absIdx % 46 === 0 ? -1.62 : 1.62;
          sprites.push({
            kind: 'billboard',
            offset: side,
            text: BILLBOARD_TEXTS[absIdx % BILLBOARD_TEXTS.length],
            color: side < 0 ? '#22d3ee' : '#f472b6',
          });
        }
        // Curve warning chevrons on sharp bends!
        if (Math.abs(c) >= 3.2 && absIdx % 5 === 0) {
          const outer = c > 0 ? -1.24 : 1.24;
          sprites.push({ kind: 'chevron', offset: outer, dir: Math.sign(c) });
        }
      }

      const boostPad = n === boostAt ? { x: boostLane, hit: false } : null;

      this.segments.push({
        index: absIdx,
        zoneIdx: segZone,
        p1: { world: { x: 0, y: y1, z: absIdx * SEG_LEN }, camera: {}, screen: {} },
        p2: { world: { x: 0, y: y2, z: (absIdx + 1) * SEG_LEN }, camera: {}, screen: {} },
        curve: c,
        sprites,
        boostPad,
        isCheckpoint,
        checkpointHit: false,
        dark: Math.floor(absIdx / RUMBLE_LEN) % 2 === 1,
        clip: 0,
      });
    }
  }

  _maintainTraffic(playerZ) {
    const minZ = playerZ - SEG_LEN * 12;
    const maxZ = playerZ + SEG_LEN * (DRAW_DIST - 10);

    // Despawn cars behind or way too far ahead
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.z < minZ || car.z > maxZ + SEG_LEN * 40) {
        this.cars.splice(i, 1);
      }
    }

    const zoneNum = Math.floor(playerZ / (CHECKPOINT_SEGS * SEG_LEN));
    const desiredCount = Math.min(22, 11 + zoneNum * 2);
    const lanes = [-0.62, 0, 0.62];

    let guard = 0;
    while (this.cars.length < desiredCount && guard++ < 25) {
      const z = playerZ + SEG_LEN * (36 + Math.random() * (DRAW_DIST - 45));
      const lane = lanes[Math.floor(Math.random() * lanes.length)];
      // Keep safe spacing so traffic never spawns in an impassable 3-wide wall!
      const tooClose = this.cars.some((o) => Math.abs(o.z - z) < SEG_LEN * 12);
      if (tooClose) continue;

      const roll = Math.random();
      const kind = roll < 0.44 ? 'coupe' : (roll < 0.72 ? 'van' : (roll < 0.9 ? 'truck' : 'interceptor'));
      const palette = kind === 'coupe'
        ? ['#22d3ee', '#f472b6', '#facc15', '#34d399'][Math.floor(Math.random() * 4)]
        : kind === 'van'
          ? ['#a78bfa', '#fb923c', '#38bdf8'][Math.floor(Math.random() * 3)]
          : kind === 'truck'
            ? '#f43f5e'
            : '#facc15';

      const baseSpeed = kind === 'truck' ? 4600 : (kind === 'van' ? 5800 : (kind === 'interceptor' ? 8400 : 7000));
      this.cars.push({
        id: this._carId++,
        kind,
        color: palette,
        x: lane,
        targetX: lane,
        z,
        speed: baseSpeed + Math.random() * 1400,
        w: kind === 'truck' ? 0.34 : 0.28,
        nearMissed: false,
        bumpedTimer: 0,
        laneTimer: 1.5 + Math.random() * 3.0,
      });
    }
  }

  updateTraffic(dt) {
    const lanes = [-0.62, 0, 0.62];
    for (const car of this.cars) {
      car.z += car.speed * dt;
      if (car.bumpedTimer > 0) car.bumpedTimer = Math.max(0, car.bumpedTimer - dt);

      // Interceptors weave smoothly between lanes
      if (car.kind === 'interceptor') {
        car.laneTimer -= dt;
        if (car.laneTimer <= 0) {
          car.laneTimer = 2.4 + Math.random() * 2.5;
          car.targetX = lanes[Math.floor(Math.random() * lanes.length)];
        }
        car.x += (car.targetX - car.x) * Math.min(1, dt * 2.2);
      }
    }
  }
}
