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

// Dual-front converging & island-splitting highway!
// North-West & South-West portals flank a central fortress island, converge at [19,8],
// and split through twin final chicanes into the East Command Core [27,8].
export const LANE_PATHS = [
  expandWaypoints([
    [0, 2], [7, 2], [7, 5], [4, 5], [4, 8], [11, 8],
    [11, 3], [19, 3], [19, 8], [22, 8], [22, 5], [25, 5], [25, 8], [27, 8],
  ]),
  expandWaypoints([
    [0, 13], [7, 13], [7, 10], [11, 10], [11, 13],
    [19, 13], [19, 8], [22, 8], [22, 11], [25, 11], [25, 8], [27, 8],
  ]),
];

export const TOWER_DEFS = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Flak',
    color: '#38bdf8',
    cost: 45,
    upgradeBase: 55,
    damage: 15,
    range: 136,
    fireRate: 0.30,
    splash: 0, // gains 42px flak burst at Lv.3+
  },
  laser: {
    id: 'laser',
    name: 'Helios Laser',
    color: '#f43f5e',
    cost: 95,
    upgradeBase: 105,
    damage: 38, // DPS base, ramps up to 2.5x while locked!
    range: 168,
    fireRate: 0.05,
    splash: 0,
  },
  rocket: {
    id: 'rocket',
    name: 'Valkyrie Rockets',
    color: '#fb923c',
    cost: 120,
    upgradeBase: 125,
    damage: 48,
    range: 230,
    fireRate: 1.65,
    splash: 74,
    salvo: 2,
  },
  grenade: {
    id: 'grenade',
    name: 'Cluster Mortar',
    color: '#a3e635',
    cost: 105,
    upgradeBase: 110,
    damage: 40,
    range: 180,
    fireRate: 1.52,
    splash: 62,
    clusters: 3,
  },
  drone: {
    id: 'drone',
    name: 'Drone Hangar',
    color: '#c084fc',
    cost: 140,
    upgradeBase: 135,
    damage: 17,
    range: 245,
    fireRate: 0.36,
    drones: 2,
  },
  emp: {
    id: 'emp',
    name: 'Cryo-EMP Coil',
    color: '#22d3ee',
    cost: 85,
    upgradeBase: 90,
    damage: 14,
    range: 134,
    fireRate: 1.22,
    splash: 134,
    slow: 0.42,
    vuln: 1.24,
  },
};

export const ENEMY_DEFS = {
  swarmer:    { name: 'Swarmer',     color: '#38bdf8', hp: 46,   shield: 0,   speed: 112, reward: 4,  radius: 7.5,  armor: 0,    regen: 0,  coreDmg: 1, split: 0 },
  striker:    { name: 'Striker',     color: '#60a5fa', hp: 92,   shield: 0,   speed: 86,  reward: 7,  radius: 9.5,  armor: 0.14, regen: 0,  coreDmg: 1, split: 0 },
  sprinter:   { name: 'Phase Dart',  color: '#f472b6', hp: 72,   shield: 0,   speed: 142, reward: 9,  radius: 8.5,  armor: 0,    regen: 0,  coreDmg: 1, split: 0, dash: true },
  shielder:   { name: 'Aegis Core',  color: '#22d3ee', hp: 128,  shield: 155, speed: 74,  reward: 13, radius: 11.5, armor: 0.18, regen: 8,  coreDmg: 2, split: 0 },
  splitter:   { name: 'Hydra Pod',   color: '#a3e635', hp: 178,  shield: 0,   speed: 70,  reward: 14, radius: 12.5, armor: 0.14, regen: 0,  coreDmg: 2, split: 3 },
  juggernaut: { name: 'Juggernaut',  color: '#fb923c', hp: 380,  shield: 85,  speed: 55,  reward: 20, radius: 14.5, armor: 0.46, regen: 0,  coreDmg: 3, split: 0 },
  boss:       { name: 'Dreadnought', color: '#f43f5e', hp: 2350, shield: 760, speed: 44,  reward: 95, radius: 20.5, armor: 0.42, regen: 26, coreDmg: 8, split: 0 },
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
  // Compounding exponential difficulty curve so mid & late waves demand true multi-front synergy!
  const scale = Math.pow(1.19, waveNum - 1)
    * (waveNum >= 10 ? 1.15 : 1)
    * (waveNum >= 15 ? 1.22 : 1)
    * (waveNum >= 20 ? 1.25 : 1);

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
