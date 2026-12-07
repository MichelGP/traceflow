// Tower definitions, tactical grid path, and wave generator for Neon Bastion.

export const COLS = 9;
export const ROWS = 12;
export const CELL = 64;
export const WORLD_W = COLS * CELL; // 576
export const WORLD_H = ROWS * CELL; // 768

// Winding portrait lane with rich multi-lane chokepoints in rows 3-4 and 6-7.
export const PATH_CELLS = [
  [1, 0], [1, 1], [1, 2],
  [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2],
  [7, 3], [7, 4], [7, 5],
  [6, 5], [5, 5], [4, 5], [3, 5], [2, 5], [1, 5],
  [1, 6], [1, 7], [1, 8],
  [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8],
  [7, 9], [7, 10],
  [6, 10], [5, 10], [4, 10],
];

export const TOWER_DEFS = {
  pulse: {
    id: 'pulse',
    name: 'Pulse',
    color: '#38bdf8',
    cost: 40,
    upgradeBase: 45,
    damage: 16,
    range: 142,
    fireRate: 0.42,
    splash: 0,
    slow: 0,
    pierceArmor: false,
  },
  frost: {
    id: 'frost',
    name: 'Frost',
    color: '#a78bfa',
    cost: 55,
    upgradeBase: 55,
    damage: 10,
    range: 138,
    fireRate: 0.78,
    splash: 48,
    slow: 0.48,
    pierceArmor: false,
  },
  nova: {
    id: 'nova',
    name: 'Nova',
    color: '#fb923c',
    cost: 75,
    upgradeBase: 75,
    damage: 30,
    range: 150,
    fireRate: 1.22,
    splash: 76,
    slow: 0,
    pierceArmor: false,
  },
  prism: {
    id: 'prism',
    name: 'Prism',
    color: '#34d399',
    cost: 95,
    upgradeBase: 90,
    damage: 62,
    range: 225,
    fireRate: 1.42,
    splash: 0,
    slow: 0,
    pierceArmor: true,
  },
};

export const ENEMY_DEFS = {
  drone:    { name: 'Drone',       color: '#38bdf8', hp: 50,  speed: 75,  reward: 7,  radius: 13, armor: 0,    regen: 0,  coreDmg: 1 },
  dasher:   { name: 'Dasher',      color: '#f472b6', hp: 35,  speed: 126, reward: 8,  radius: 11, armor: 0,    regen: 0,  coreDmg: 1 },
  tank:     { name: 'Tank',        color: '#fb923c', hp: 158, speed: 50,  reward: 14, radius: 17, armor: 0.42, regen: 0,  coreDmg: 2 },
  shielder: { name: 'Shielder',    color: '#c084fc', hp: 105, speed: 66,  reward: 12, radius: 15, armor: 0.22, regen: 8,  coreDmg: 2 },
  boss:     { name: 'Sector Boss', color: '#fb7185', hp: 690, speed: 42,  reward: 55, radius: 22, armor: 0.38, regen: 14, coreDmg: 5 },
};

export function waveClearBonus(waveNum) {
  return 12 + waveNum * 2;
}

export function buildWaveQueue(waveNum) {
  const scale = Math.pow(1.18, waveNum - 1) + (waveNum > 10 ? (waveNum - 10) * 0.26 : 0);
  const list = [];

  const pushGroup = (kind, count, spacing) => {
    for (let i = 0; i < count; i++) {
      list.push({ kind, scale, delay: spacing });
    }
  };

  if (waveNum === 1) {
    pushGroup('drone', 8, 0.85);
  } else if (waveNum === 2) {
    pushGroup('drone', 8, 0.72);
    pushGroup('dasher', 4, 0.55);
  } else if (waveNum === 3) {
    pushGroup('drone', 6, 0.65);
    pushGroup('tank', 3, 1.15);
    pushGroup('drone', 5, 0.6);
  } else if (waveNum === 4) {
    pushGroup('dasher', 12, 0.42);
    pushGroup('shielder', 4, 0.85);
  } else if (waveNum % 5 === 0) {
    pushGroup('shielder', 4 + Math.floor(waveNum / 5), 0.7);
    pushGroup('tank', 3 + Math.floor(waveNum / 5), 0.95);
    pushGroup('boss', 1 + Math.floor((waveNum - 1) / 15), 1.8);
    pushGroup('dasher', 6, 0.4);
  } else {
    const baseCount = 8 + Math.min(18, waveNum * 2);
    for (let i = 0; i < baseCount; i++) {
      const r = (i + waveNum) % 4;
      const kind = r === 0 ? 'drone' : r === 1 ? 'dasher' : r === 2 ? 'tank' : 'shielder';
      list.push({ kind, scale, delay: kind === 'dasher' ? 0.38 : 0.62 });
    }
  }
  return list;
}
