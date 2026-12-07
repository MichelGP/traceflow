// MaterialRegistry: physical, thermal, and structural properties for Fracture Lab.

export const CELL_EMPTY = 0;
export const CELL_WATER = 1;
export const CELL_FIRE = 2;
export const CELL_SMOKE = 3;
export const CELL_STEAM = 4;

export const MaterialRegistry = {
  wood: {
    id: 'wood',
    name: 'Wood',
    density: 0.72,        // Floats slightly in water!
    friction: 0.52,
    restitution: 0.25,
    durability: 100,      // Structural integrity before snapping
    flammability: 0.85,   // Ignites quickly & weakens under burn
    conductivity: 0.12,
    weldable: true,
    shatterThreshold: 560,
    fill: '#5c3b1e',
    stroke: '#d97706',
    accent: '#fbbf24',
  },
  stone: {
    id: 'stone',
    name: 'Stone',
    density: 2.2,         // Heavy, sinks & dams water cleanly
    friction: 0.68,
    restitution: 0.12,
    durability: 210,
    flammability: 0,
    conductivity: 0.08,
    weldable: false,
    shatterThreshold: 360, // Brittle under sharp impact or explosives
    fill: '#2b3446',
    stroke: '#94a3b8',
    accent: '#cbd5e1',
  },
  metal: {
    id: 'metal',
    name: 'Metal',
    density: 2.9,
    friction: 0.34,
    restitution: 0.32,
    durability: 420,
    flammability: 0,
    conductivity: 0.92,   // Conducts heat rapidly across welded chains!
    weldable: true,
    shatterThreshold: 1200,
    fill: '#1e293b',
    stroke: '#38bdf8',
    accent: '#7dd3fc',
  },
  water: {
    id: 'water',
    name: 'Water',
    density: 1.0,
    friction: 0.05,
    restitution: 0.05,
    durability: 0,
    flammability: 0,
    conductivity: 0.4,
    color: 'rgba(56, 189, 248, 0.78)',
  },
  explosive: {
    id: 'explosive',
    name: 'Explosive',
    density: 1.15,
    friction: 0.48,
    restitution: 0.28,
    durability: 60,
    flammability: 1.0,
    conductivity: 0.25,
    weldable: true,
    shatterThreshold: 215, // Detonates on strong impact or fire contact!
    fill: '#4c0d1f',
    stroke: '#fb7185',
    accent: '#fde047',
  },
  target: {
    id: 'target',
    name: 'Vault Crate',
    density: 1.25,
    friction: 0.5,
    restitution: 0.22,
    durability: 360,
    flammability: 0,
    conductivity: 0.2,
    weldable: true,
    shatterThreshold: 1400,
    fill: '#3b2e07',
    stroke: '#facc15',
    accent: '#fef08a',
  },
  ground: {
    id: 'ground',
    name: 'Bedrock',
    density: 0,
    friction: 0.72,
    restitution: 0.15,
    durability: 99999,
    flammability: 0,
    conductivity: 0.05,
    weldable: true,
    shatterThreshold: 99999,
    fill: '#0e172a',
    stroke: '#334155',
    accent: '#475569',
  },
};

export function getMaterial(id) {
  return MaterialRegistry[id] || MaterialRegistry.wood;
}
