// Widescreen tactical grid, 6 heavy weapon specs, harder 20-wave enemy roster,
// and Killstreak Announcer ladder for Neon Bastion: Overdrive (Desktop Edition).

export const COLS = 16;
export const ROWS = 10;
export const CELL = 64;
export const WORLD_W = COLS * CELL; // 1024
export const WORLD_H = ROWS * CELL; // 640

// Sweeping desktop S-switchback highway with dense overlapping kill-box chokepoints!
export const PATH_CELLS = [
  [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1],
  [5, 2], [5, 3], [5, 4],
  [4, 4], [3, 4], [2, 4],
  [2, 5], [2, 6], [2, 7], [2, 8],
  [3, 8], [4, 8], [5, 8], [6, 8], [7, 8], [8, 8],
  [8, 7], [8, 6], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1],
  [9, 1], [10, 1], [11, 1], [12, 1], [13, 1],
  [13, 2], [13, 3], [13, 4], [13, 5],
  [12, 5], [11, 5],
  [11, 6], [11, 7], [11, 8],
  [12, 8], [13, 8], [14, 8], [15, 8],
];

export const TOWER_DEFS = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Flak',
    color: '#38bdf8',
    cost: 45,
    upgradeBase: 50,
    damage: 18,
    range: 158,
    fireRate: 0.28,
    splash: 0, // gains 46px flak splash at Lv.3+
  },
  laser: {
    id: 'laser',
    name: 'Helios Laser',
    color: '#f43f5e',
    cost: 90,
    upgradeBase: 95,
    damage: 44, // DPS base, ramps up to 2.6x while locked!
    range: 195,
    fireRate: 0.05,
    splash: 0,
  },
  rocket: {
    id: 'rocket',
    name: 'Valkyrie Rockets',
    color: '#fb923c',
    cost: 115,
    upgradeBase: 115,
    damage: 56,
    range: 255,
    fireRate: 1.55,
    splash: 86,
    salvo: 2,
  },
  grenade: {
    id: 'grenade',
    name: 'Cluster Mortar',
    color: '#a3e635',
    cost: 100,
    upgradeBase: 105,
    damage: 46,
    range: 205,
    fireRate: 1.42,
    splash: 72,
    clusters: 3,
  },
  drone: {
    id: 'drone',
    name: 'Drone Hangar',
    color: '#c084fc',
    cost: 135,
    upgradeBase: 130,
    damage: 20,
    range: 265,
    fireRate: 0.34,
    drones: 2,
  },
  emp: {
    id: 'emp',
    name: 'Cryo-EMP Coil',
    color: '#22d3ee',
    cost: 80,
    upgradeBase: 85,
    damage: 18,
    range: 152,
    fireRate: 1.15,
    splash: 152,
    slow: 0.44,
    vuln: 1.25,
  },
};

export const ENEMY_DEFS = {
  swarmer:    { name: 'Swarmer',     color: '#38bdf8', hp: 38,  shield: 0,   speed: 102, reward: 6,   radius: 10, armor: 0,    regen: 0,  coreDmg: 1, split: 0 },
  striker:    { name: 'Striker',     color: '#60a5fa', hp: 72,  shield: 0,   speed: 78,  reward: 10,  radius: 13, armor: 0.1,  regen: 0,  coreDmg: 1, split: 0 },
  sprinter:   { name: 'Phase Dart',  color: '#f472b6', hp: 56,  shield: 0,   speed: 134, reward: 12,  radius: 11, armor: 0,    regen: 0,  coreDmg: 1, split: 0, dash: true },
  shielder:   { name: 'Aegis Core',  color: '#22d3ee', hp: 96,  shield: 110, speed: 68,  reward: 18,  radius: 15, armor: 0.15, regen: 6,  coreDmg: 2, split: 0 },
  splitter:   { name: 'Hydra Pod',   color: '#a3e635', hp: 135, shield: 0,   speed: 64,  reward: 19,  radius: 16, armor: 0.1,  regen: 0,  coreDmg: 2, split: 3 },
  juggernaut: { name: 'Juggernaut',  color: '#fb923c', hp: 290, shield: 45,  speed: 48,  reward: 28,  radius: 19, armor: 0.42, regen: 0,  coreDmg: 3, split: 0 },
  boss:       { name: 'Dreadnought', color: '#f43f5e', hp: 1650, shield: 480, speed: 38, reward: 140, radius: 26, armor: 0.35, regen: 18, coreDmg: 8, split: 0 },
};

// Custom escalated killstreak tiers -> supercharges Neon Nuke!
export const STREAK_TIERS = [
  { count: 2,  label: 'DOUBLE KILL',   color: '#38bdf8', nukeGain: 2.5, bonusPts: 60 },
  { count: 4,  label: 'MULTI KILL',    color: '#a3e635', nukeGain: 5.5, bonusPts: 150 },
  { count: 7,  label: 'MEGA KILL',     color: '#facc15', nukeGain: 9,   bonusPts: 320 },
  { count: 10, label: 'ULTRA KILL',    color: '#fb923c', nukeGain: 13,  bonusPts: 600 },
  { count: 14, label: 'MONSTER KILL',  color: '#f43f5e', nukeGain: 18,  bonusPts: 1000 },
  { count: 18, label: 'OVERDRIVE!',    color: '#e879f9', nukeGain: 24,  bonusPts: 1600 },
  { count: 24, label: 'ANNIHILATION!', color: '#f97316', nukeGain: 32,  bonusPts: 2500 },
  { count: 32, label: 'CATACLYSM!!',   color: '#22d3ee', nukeGain: 45,  bonusPts: 4000 },
];

export function waveClearBonus(waveNum) {
  return 25 + waveNum * 5;
}

export function buildWaveQueue(waveNum) {
  const scale = 1 + (waveNum - 1) * 0.27 + Math.max(0, waveNum - 10) * 0.24 + Math.max(0, waveNum - 20) * 0.32;
  const q = [];
  const push = (kind, count, spacing) => {
    for (let i = 0; i < count; i++) q.push({ kind, scale, delay: spacing });
  };

  if (waveNum === 1) {
    push('swarmer', 10, 0.55);
    push('striker', 6, 0.72);
  } else if (waveNum === 2) {
    push('striker', 8, 0.6);
    push('swarmer', 14, 0.34);
  } else if (waveNum === 3) {
    push('sprinter', 10, 0.36);
    push('shielder', 4, 0.85);
    push('swarmer', 10, 0.3);
  } else if (waveNum === 4) {
    push('splitter', 6, 0.78);
    push('juggernaut', 3, 1.15);
    push('sprinter', 8, 0.34);
  } else if (waveNum % 5 === 0) {
    const bossCount = 1 + Math.floor((waveNum - 1) / 10);
    push('swarmer', 16 + waveNum, 0.22);
    push('shielder', 4 + Math.floor(waveNum / 4), 0.6);
    push('juggernaut', 3 + Math.floor(waveNum / 4), 0.85);
    push('boss', bossCount, 2.2);
    push('splitter', 4 + Math.floor(waveNum / 5), 0.65);
  } else {
    // High-action mixed assault waves built for explosive multi-kills!
    const swarmN = 12 + Math.min(24, waveNum * 2);
    push('swarmer', Math.floor(swarmN * 0.6), 0.22);
    push('splitter', 3 + Math.floor(waveNum / 3), 0.62);
    push('juggernaut', 2 + Math.floor(waveNum / 3), 0.82);
    push('shielder', 3 + Math.floor(waveNum / 3), 0.62);
    push('sprinter', 6 + Math.floor(waveNum / 2), 0.28);
    push('swarmer', Math.ceil(swarmN * 0.4), 0.18);
  }

  return q;
}
