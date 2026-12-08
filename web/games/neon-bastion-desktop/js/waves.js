// Grand zoomed-out 28x16 dual-front tactical grid, 6 heavy weapon specs,
// tougher compounding 20-wave enemy roster, and Killstreak Announcer ladder
// for Neon Bastion: Overdrive (Desktop Command Edition).

export const COLS = 28;
export const ROWS = 16;
export const CELL = 48;
export const WORLD_W = COLS * CELL; // 1344
export const WORLD_H = ROWS * CELL; // 768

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

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

// Procedurally generates a fresh, balanced 28x16 dual-front battlefield on every run!
// Cycles across 3 tactical macro-archetypes with randomized portals, chicanes, and core location.
export function generateDualFrontMap() {
  const archetype = randInt(0, 2);
  const coreY = randInt(5, 10);

  if (archetype === 0) {
    // Archetype 1: Twin Chicanes & Central Fortress Island
    const n0 = randInt(1, 3);
    const n1 = randInt(5, 7);
    const n2 = randInt(1, 3);
    const s0 = randInt(12, 14);
    const s1 = randInt(9, 11);
    const s2 = randInt(12, 14);
    const c1 = randInt(5, 7);
    const c2 = randInt(10, 12);
    const c3 = randInt(17, 20);
    const c4 = randInt(22, 24);
    const nExit = Math.max(2, coreY - randInt(2, 3));
    const sExit = Math.min(13, coreY + randInt(2, 3));

    return {
      name: 'Twin Chicanes',
      lanes: [
        expandWaypoints([
          [0, n0], [c1, n0], [c1, n1], [c1 - 3, n1], [c1 - 3, Math.min(8, n1 + 2)],
          [c2, Math.min(8, n1 + 2)], [c2, n2], [c3, n2], [c3, coreY],
          [c4 - 1, coreY], [c4 - 1, nExit], [25, nExit], [25, coreY], [27, coreY],
        ]),
        expandWaypoints([
          [0, s0], [c1, s0], [c1, s1], [c2, s1], [c2, s2],
          [c3, s2], [c3, coreY], [c4 - 1, coreY], [c4 - 1, sExit], [25, sExit], [25, coreY], [27, coreY],
        ]),
      ],
    };
  }

  if (archetype === 1) {
    // Archetype 2: Cross-Over Killbox Interlock (lanes weave across each other's choke zones)
    const n0 = randInt(1, 3);
    const s0 = randInt(12, 14);
    const c1 = randInt(4, 6);
    const c2 = randInt(9, 11);
    const c3 = randInt(14, 16);
    const c4 = randInt(20, 22);
    const midHi = randInt(2, 4);
    const midLo = randInt(11, 13);

    return {
      name: 'Cross-Over Interlock',
      lanes: [
        expandWaypoints([
          [0, n0], [c1, n0], [c1, midLo], [c2, midLo], [c2, midHi],
          [c3, midHi], [c3, midLo - 1], [c4, midLo - 1], [c4, coreY], [27, coreY],
        ]),
        expandWaypoints([
          [0, s0], [c1 + 2, s0], [c1 + 2, midHi + 1], [c3 - 1, midHi + 1], [c3 - 1, s0],
          [c4 + 2, s0], [c4 + 2, midHi], [25, midHi], [25, coreY], [27, coreY],
        ]),
      ],
    };
  }

  // Archetype 3: Converging Spiral Gauntlet (early merge into massive eastern switchback canyon)
  const n0 = randInt(1, 3);
  const s0 = randInt(12, 14);
  const joinX = randInt(7, 10);
  const joinY = randInt(6, 9);
  const b1 = joinX + randInt(4, 5);
  const b2 = b1 + randInt(4, 5);
  const b3 = Math.min(25, b2 + randInt(4, 5));
  const hiY = randInt(1, 3);
  const loY = randInt(12, 14);

  const tail = [
    [joinX, joinY], [b1, joinY], [b1, hiY], [b2, hiY],
    [b2, loY], [b3, loY], [b3, hiY + 2], [26, hiY + 2], [26, coreY], [27, coreY],
  ];
  return {
    name: 'Spiral Gauntlet',
    lanes: [
      expandWaypoints([[0, n0], [joinX - 3, n0], [joinX - 3, n0 + 3], [joinX, n0 + 3], ...tail]),
      expandWaypoints([[0, s0], [joinX - 3, s0], [joinX - 3, s0 - 3], [joinX, s0 - 3], ...tail]),
    ],
  };
}

export const LANE_PATHS = generateDualFrontMap().lanes;

export const TOWER_DEFS = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Flak',
    color: '#38bdf8',
    cost: 45,
    upgradeBase: 55,
    damage: 15,
    range: 142,
    fireRate: 0.30,
    splash: 0, // gains flak burst at Lv.3+
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma Cannon',
    color: '#f43f5e',
    cost: 95,
    upgradeBase: 105,
    damage: 88, // Stretch-locked heavy rail-cannon piercing straight down a road corridor!
    range: 312, // 6.5 tiles down its locked straightaway
    fireRate: 1.38,
    splash: 0,
    pierce: 7,
    pierceDecay: 0.88,
    beamWidth: 20,
  },
  rocket: {
    id: 'rocket',
    name: 'Valkyrie Rockets',
    color: '#fb923c',
    cost: 120,
    upgradeBase: 125,
    damage: 40,
    range: 230,
    fireRate: 1.72,
    splash: 68,
    salvo: 2,
  },
  grenade: {
    id: 'grenade',
    name: 'Cluster Mortar',
    color: '#a3e635',
    cost: 105,
    upgradeBase: 110,
    damage: 31,
    range: 180,
    fireRate: 1.66,
    splash: 56,
    clusters: 3,
  },
  drone: {
    id: 'drone',
    name: 'Drone Hangar',
    color: '#c084fc',
    cost: 125,
    upgradeBase: 120,
    damage: 25,
    range: 250,
    fireRate: 0.30,
    drones: 2,
  },
  cryo: {
    id: 'cryo',
    name: 'Cryo Spire',
    color: '#22d3ee',
    cost: 70,
    upgradeBase: 78,
    damage: 14,
    range: 175,
    fireRate: 0.92,
    splash: 72,
    slow: 0.48,
    slowDur: 3.2,
    vuln: 1.22,
    shieldMult: 3.4,
  },
};

export const ENEMY_DEFS = {
  swarmer:    { name: 'Swarmer',     color: '#38bdf8', hp: 46,   shield: 0,   speed: 108, reward: 3,  radius: 7.5,  armor: 0,    regen: 0,  coreDmg: 1, split: 0 },
  striker:    { name: 'Striker',     color: '#60a5fa', hp: 90,   shield: 0,   speed: 84,  reward: 6,  radius: 9.5,  armor: 0.14, regen: 0,  coreDmg: 1, split: 0 },
  sprinter:   { name: 'Phase Dart',  color: '#f472b6', hp: 64,   shield: 0,   speed: 130, reward: 7,  radius: 8.5,  armor: 0,    regen: 0,  coreDmg: 1, split: 0, dash: true },
  shielder:   { name: 'Aegis Core',  color: '#22d3ee', hp: 125,  shield: 150, speed: 72,  reward: 10, radius: 11.5, armor: 0.18, regen: 8,  coreDmg: 2, split: 0 },
  splitter:   { name: 'Hydra Pod',   color: '#a3e635', hp: 170,  shield: 0,   speed: 68,  reward: 11, radius: 12.5, armor: 0.14, regen: 0,  coreDmg: 2, split: 3 },
  juggernaut: { name: 'Juggernaut',  color: '#fb923c', hp: 375,  shield: 90,  speed: 54,  reward: 16, radius: 14.5, armor: 0.45, regen: 0,  coreDmg: 3, split: 0 },
  boss:       { name: 'Dreadnought', color: '#f43f5e', hp: 2200, shield: 700, speed: 44,  reward: 72, radius: 20.5, armor: 0.42, regen: 22, coreDmg: 8, split: 0 },
};

// Escalated killstreak tiers -> supercharges Neon Nuke!
export const STREAK_TIERS = [
  { count: 2,  label: 'DOUBLE KILL',   color: '#38bdf8', nukeGain: 1.5, bonusPts: 60 },
  { count: 4,  label: 'MULTI KILL',    color: '#a3e635', nukeGain: 3.5, bonusPts: 150 },
  { count: 7,  label: 'MEGA KILL',     color: '#facc15', nukeGain: 6,   bonusPts: 320 },
  { count: 10, label: 'ULTRA KILL',    color: '#fb923c', nukeGain: 9,   bonusPts: 600 },
  { count: 14, label: 'MONSTER KILL',  color: '#f43f5e', nukeGain: 13,  bonusPts: 1000 },
  { count: 18, label: 'OVERDRIVE!',    color: '#e879f9', nukeGain: 18,  bonusPts: 1600 },
  { count: 24, label: 'ANNIHILATION!', color: '#f97316', nukeGain: 24,  bonusPts: 2500 },
  { count: 32, label: 'CATACLYSM!!',   color: '#22d3ee', nukeGain: 34,  bonusPts: 4000 },
];

export function waveClearBonus(waveNum) {
  return 18 + waveNum * 3;
}

export function buildWaveQueue(waveNum) {
  // Simulation-tuned smooth exponential difficulty curve demanding combined-arms synergy!
  const scale = Math.pow(1.195, waveNum - 1)
    * (waveNum >= 10 ? 1.12 : 1)
    * (waveNum >= 15 ? 1.14 : 1)
    * (waveNum >= 20 ? 1.06 : 1);

  const q = [];
  let alt = waveNum % 2;
  const push = (kind, count, spacing, forcedLane = -1) => {
    for (let i = 0; i < count; i++) {
      const lane = forcedLane >= 0 ? forcedLane : (alt++ % 2);
      q.push({ kind, scale, delay: spacing, lane });
    }
  };

  if (waveNum === 1) {
    push('swarmer', 12, 0.44);
    push('striker', 8, 0.56);
  } else if (waveNum === 2) {
    push('striker', 10, 0.48);
    push('swarmer', 18, 0.26);
    push('sprinter', 6, 0.36);
  } else if (waveNum === 3) {
    push('sprinter', 14, 0.28);
    push('shielder', 6, 0.68);
    push('swarmer', 16, 0.22);
  } else if (waveNum === 4) {
    push('splitter', 8, 0.62);
    push('juggernaut', 4, 0.92);
    push('sprinter', 12, 0.26);
  } else if (waveNum % 5 === 0) {
    const bossCount = 1 + Math.floor((waveNum - 1) / 10);
    push('swarmer', 24 + waveNum * 2, 0.16);
    push('shielder', 6 + Math.floor(waveNum / 3), 0.48);
    push('juggernaut', 4 + Math.floor(waveNum / 3), 0.7);
    push('boss', bossCount, 2.0);
    push('splitter', 6 + Math.floor(waveNum / 4), 0.52);
    push('sprinter', 12 + waveNum, 0.2);
  } else {
    // High-pressure dual-front assault waves
    const swarmN = 18 + Math.min(34, waveNum * 2);
    push('swarmer', Math.floor(swarmN * 0.55), 0.17);
    push('shielder', 4 + Math.floor(waveNum / 2), 0.5);
    push('splitter', 4 + Math.floor(waveNum / 2), 0.52);
    push('juggernaut', 3 + Math.floor(waveNum / 2), 0.68);
    push('sprinter', 10 + Math.floor(waveNum * 0.7), 0.22);
    push('swarmer', Math.ceil(swarmN * 0.45), 0.14);
  }

  return q;
}
