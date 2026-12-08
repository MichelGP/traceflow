// Neon Bastion (Phone-Optimized Overdrive Edition) — Procedural Portrait Maps,
// Full 6-Weapon Overdrive Arsenal, 7 Enemy Classes & Killstreak Announcer Ladder.

export const COLS = 11;
export const ROWS = 15;
export const CELL = 52;
export const WORLD_W = COLS * CELL; // 572
export const WORLD_H = ROWS * CELL; // 780

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function expandWaypoints(corners) {
  const cells = [];
  for (let i = 0; i < corners.length; i++) {
    const [cx, cy] = corners[i];
    if (i === 0) {
      cells.push([cx, cy]);
      continue;
    }
    const [px, py] = corners[i - 1];
    const dx = Math.sign(cx - px);
    const dy = Math.sign(cy - py);
    let x = px;
    let y = py;
    while (x !== cx || y !== cy) {
      x += dx;
      y += dy;
      cells.push([x, y]);
    }
  }
  return cells;
}

// Procedurally generates a fresh, balanced 11x15 portrait tactical map on every match!
export function generatePortraitMap() {
  const archetype = randInt(0, 2);

  if (archetype === 0) {
    // Archetype 1: Serpent Switchbacks (randomized horizontal sweeps & chokepoints)
    const flip = Math.random() < 0.5;
    const L = flip ? randInt(8, 9) : randInt(1, 2);
    const R = flip ? randInt(1, 2) : randInt(8, 9);
    const mid = randInt(4, 6);
    const r1 = randInt(2, 3);
    const r2 = r1 + randInt(3, 4);
    const r3 = r2 + randInt(3, 4);
    const r4 = Math.min(13, r3 + randInt(2, 3));
    const coreX = randInt(3, 7);

    return {
      name: 'Serpent Switchback',
      lanes: [
        expandWaypoints([
          [L, 0], [L, r1], [R, r1], [R, r2], [L, r2],
          [L, r3], [R, r3], [R, r4], [coreX, r4], [coreX, 14],
        ]),
      ],
    };
  }

  if (archetype === 1) {
    // Archetype 2: Dual-Front Portrait Flanks (two top portals converge around a central fortress island!)
    const lx = randInt(1, 2);
    const rx = randInt(8, 9);
    const coreX = randInt(4, 6);
    const rSplit = randInt(2, 3);
    const rMid = randInt(6, 7);
    const rMerge = randInt(10, 11);
    const innerL = Math.min(coreX - 1, lx + randInt(2, 3));
    const innerR = Math.max(coreX + 1, rx - randInt(2, 3));

    return {
      name: 'Twin Flanks',
      lanes: [
        expandWaypoints([
          [lx, 0], [lx, rSplit], [innerL, rSplit], [innerL, rMid],
          [lx, rMid], [lx, rMerge], [coreX, rMerge], [coreX, 14],
        ]),
        expandWaypoints([
          [rx, 0], [rx, rSplit], [innerR, rSplit], [innerR, rMid],
          [rx, rMid], [rx, rMerge], [coreX, rMerge], [coreX, 14],
        ]),
      ],
    };
  }

  // Archetype 3: Perimeter Coil (sweeps outer rim then twists through central killzone)
  const flip = Math.random() < 0.5;
  const startX = randInt(4, 6);
  const edgeA = flip ? 9 : 1;
  const edgeB = flip ? 1 : 9;
  const innerA = flip ? 7 : 3;
  const innerB = flip ? 3 : 7;
  const rTop = randInt(1, 2);
  const rLow = randInt(11, 12);
  const rMidHi = randInt(4, 5);
  const rMidLo = randInt(8, 9);

  return {
    name: 'Core Coil',
    lanes: [
      expandWaypoints([
        [startX, 0], [startX, rTop], [edgeA, rTop], [edgeA, rLow],
        [innerA, rLow], [innerA, rMidHi], [edgeB, rMidHi], [edgeB, rMidLo],
        [innerB, rMidLo], [innerB, 13], [startX, 13], [startX, 14],
      ]),
    ],
  };
}

export const PATH_CELLS = generatePortraitMap().lanes[0];

// Full 6-Weapon Overdrive Arsenal (simulation-balanced for 11x15 portrait grid)
export const TOWER_DEFS = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Flak',
    short: 'Pulse',
    color: '#38bdf8',
    cost: 45,
    upgradeBase: 55,
    damage: 16,
    range: 142,
    fireRate: 0.30,
    splash: 0, // Flak burst at Lv.3+
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma Cannon',
    short: 'Plasma',
    color: '#f43f5e',
    cost: 95,
    upgradeBase: 105,
    damage: 88, // Stretch-locked railgun piercing straight down road lanes!
    range: 312, // 6 tiles down its locked straightaway
    fireRate: 1.38,
    splash: 0,
    pierce: 7,
    pierceDecay: 0.88,
    beamWidth: 20,
  },
  rocket: {
    id: 'rocket',
    name: 'Valkyrie Rockets',
    short: 'Rocket',
    color: '#fb923c',
    cost: 115,
    upgradeBase: 120,
    damage: 42,
    range: 215,
    fireRate: 1.65,
    splash: 64,
    salvo: 2,
  },
  grenade: {
    id: 'grenade',
    name: 'Cluster Mortar',
    short: 'Mortar',
    color: '#a3e635',
    cost: 100,
    upgradeBase: 105,
    damage: 31,
    range: 174,
    fireRate: 1.62,
    splash: 54,
    clusters: 3,
  },
  drone: {
    id: 'drone',
    name: 'Drone Hangar',
    short: 'Drone',
    color: '#c084fc',
    cost: 125,
    upgradeBase: 120,
    damage: 26,
    range: 235,
    fireRate: 0.30,
    drones: 2,
  },
  cryo: {
    id: 'cryo',
    name: 'Cryo Spire',
    short: 'Cryo',
    color: '#22d3ee',
    cost: 70,
    upgradeBase: 78,
    damage: 14,
    range: 168,
    fireRate: 0.92,
    splash: 66,
    slow: 0.48,
    slowDur: 3.2,
    vuln: 1.22,
    shieldMult: 3.4,
  },
};

export const ENEMY_DEFS = {
  swarmer:    { name: 'Swarmer',     color: '#38bdf8', hp: 46,   shield: 0,   speed: 104, reward: 4,  radius: 8,    armor: 0,    regen: 0,  coreDmg: 1, split: 0 },
  striker:    { name: 'Striker',     color: '#60a5fa', hp: 90,   shield: 0,   speed: 82,  reward: 6,  radius: 10,   armor: 0.14, regen: 0,  coreDmg: 1, split: 0 },
  sprinter:   { name: 'Phase Dart',  color: '#f472b6', hp: 64,   shield: 0,   speed: 126, reward: 7,  radius: 9,    armor: 0,    regen: 0,  coreDmg: 1, split: 0, dash: true },
  shielder:   { name: 'Aegis Core',  color: '#22d3ee', hp: 125,  shield: 150, speed: 70,  reward: 10, radius: 12,   armor: 0.18, regen: 8,  coreDmg: 2, split: 0 },
  splitter:   { name: 'Hydra Pod',   color: '#a3e635', hp: 170,  shield: 0,   speed: 66,  reward: 11, radius: 13,   armor: 0.14, regen: 0,  coreDmg: 2, split: 3 },
  juggernaut: { name: 'Juggernaut',  color: '#fb923c', hp: 375,  shield: 90,  speed: 52,  reward: 16, radius: 15,   armor: 0.45, regen: 0,  coreDmg: 3, split: 0 },
  boss:       { name: 'Dreadnought', color: '#f43f5e', hp: 2200, shield: 700, speed: 42,  reward: 72, radius: 20,   armor: 0.42, regen: 22, coreDmg: 6, split: 0 },
};

export const STREAK_TIERS = [
  { count: 2,  label: 'DOUBLE KILL',   color: '#38bdf8', nukeGain: 2,   bonusPts: 60 },
  { count: 4,  label: 'MULTI KILL',    color: '#a3e635', nukeGain: 4.5, bonusPts: 150 },
  { count: 7,  label: 'MEGA KILL',     color: '#facc15', nukeGain: 7.5, bonusPts: 320 },
  { count: 10, label: 'ULTRA KILL',    color: '#fb923c', nukeGain: 11,  bonusPts: 600 },
  { count: 14, label: 'MONSTER KILL',  color: '#f43f5e', nukeGain: 15,  bonusPts: 1000 },
  { count: 18, label: 'OVERDRIVE!',    color: '#e879f9', nukeGain: 20,  bonusPts: 1600 },
  { count: 24, label: 'ANNIHILATION!', color: '#f97316', nukeGain: 26,  bonusPts: 2500 },
  { count: 32, label: 'CATACLYSM!!',   color: '#22d3ee', nukeGain: 36,  bonusPts: 4000 },
];

export function waveClearBonus(waveNum) {
  return 16 + waveNum * 3;
}

export function buildWaveQueue(waveNum, laneCount = 1) {
  const scale = Math.pow(1.19, waveNum - 1)
    * (waveNum >= 10 ? 1.12 : 1)
    * (waveNum >= 15 ? 1.14 : 1)
    * (waveNum >= 20 ? 1.06 : 1);

  const q = [];
  let alt = waveNum % Math.max(1, laneCount);
  const push = (kind, count, spacing) => {
    for (let i = 0; i < count; i++) {
      const lane = laneCount > 1 ? (alt++ % laneCount) : 0;
      q.push({ kind, scale, delay: spacing, lane });
    }
  };

  if (waveNum === 1) {
    push('swarmer', 10, 0.52);
    push('striker', 5, 0.65);
  } else if (waveNum === 2) {
    push('striker', 8, 0.52);
    push('swarmer', 14, 0.3);
    push('sprinter', 5, 0.4);
  } else if (waveNum === 3) {
    push('sprinter', 10, 0.32);
    push('shielder', 5, 0.72);
    push('swarmer', 12, 0.25);
  } else if (waveNum === 4) {
    push('splitter', 6, 0.68);
    push('juggernaut', 3, 1.0);
    push('sprinter', 10, 0.3);
  } else if (waveNum % 5 === 0) {
    const bossCount = 1 + Math.floor((waveNum - 1) / 10);
    push('swarmer', 18 + waveNum * 2, 0.19);
    push('shielder', 4 + Math.floor(waveNum / 3), 0.55);
    push('juggernaut', 3 + Math.floor(waveNum / 3), 0.78);
    push('boss', bossCount, 2.0);
    push('splitter', 5 + Math.floor(waveNum / 4), 0.58);
    push('sprinter', 10 + waveNum, 0.24);
  } else {
    const swarmN = 14 + Math.min(28, waveNum * 2);
    push('swarmer', Math.floor(swarmN * 0.55), 0.2);
    push('shielder', 3 + Math.floor(waveNum / 2), 0.55);
    push('splitter', 3 + Math.floor(waveNum / 2), 0.58);
    push('juggernaut', 2 + Math.floor(waveNum / 3), 0.85);
    push('sprinter', Math.floor(swarmN * 0.45), 0.24);
  }
  return q;
}
