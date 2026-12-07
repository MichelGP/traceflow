// 8 handcrafted concentric circular sectors for Core Breaker.
// Each ring defines radial radius band, brick count, rotation speed (rad/s),
// and a clean layout generator returning normal, armor, bomb, or shield bricks.

export const RING_COLORS = [
  '#f472b6', // Ring 0 (innermost - hot pink)
  '#fb923c', // Ring 1 (amber)
  '#34d399', // Ring 2 (emerald)
  '#c084fc', // Ring 3 (violet)
  '#38bdf8', // Ring 4 (outer - neon cyan)
];

const RING_BANDS = [
  { rInner: 48, rOuter: 73 },
  { rInner: 79, rOuter: 104 },
  { rInner: 110, rOuter: 135 },
  { rInner: 141, rOuter: 166 },
  { rInner: 172, rOuter: 197 },
];

function buildRings(ringSpecs) {
  const rings = [];
  for (const spec of ringSpecs) {
    const band = RING_BANDS[spec.ring];
    const count = spec.count;
    const step = (Math.PI * 2) / count;
    const gap = spec.gap ?? 0.055;
    const bricks = [];

    for (let i = 0; i < count; i++) {
      const cell = spec.pattern ? spec.pattern(i, count) : 'N';
      if (!cell || cell === '.') continue;

      let kind = 'normal';
      let hp = 1;
      let color = RING_COLORS[spec.ring % RING_COLORS.length];

      if (cell === 'A') {
        kind = 'armor';
        hp = 2;
        color = '#e2e8f0';
      } else if (cell === 'H') {
        kind = 'armor';
        hp = 3;
        color = '#facc15';
      } else if (cell === 'B') {
        kind = 'bomb';
        hp = 1;
        color = '#fb7185';
      } else if (cell === 'S') {
        kind = 'shield';
        hp = 999;
        color = '#64748b';
      }

      bricks.push({
        id: `r${spec.ring}_b${i}`,
        ring: spec.ring,
        rInner: band.rInner,
        rOuter: band.rOuter,
        baseStart: i * step + gap / 2,
        baseEnd: (i + 1) * step - gap / 2,
        hp,
        maxHp: hp,
        kind,
        color,
        hitFlash: 0,
      });
    }

    rings.push({
      ring: spec.ring,
      angle: spec.initialAngle || 0,
      rotSpeed: spec.rotSpeed || 0,
      bricks,
    });
  }
  return rings;
}

export const SECTORS = [
  {
    index: 1,
    name: 'Ring Zero',
    subtitle: 'Three calm harmonic rings — aim off the edges of your arc to snipe inward.',
    ballSpeed: 315,
    gravity: 0,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: 0.22, pattern: () => 'N' },
      { ring: 1, count: 10, rotSpeed: -0.16, pattern: (i) => (i % 5 === 0 ? 'B' : 'N') },
      { ring: 2, count: 12, rotSpeed: 0.12, pattern: () => 'N' },
    ]),
  },
  {
    index: 2,
    name: 'Twin Spokes',
    subtitle: 'Counter-rotating wings with reinforced armor plates.',
    ballSpeed: 330,
    gravity: 0,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: 0.3, pattern: (i) => (i % 2 === 0 ? 'A' : 'B') },
      { ring: 1, count: 10, rotSpeed: -0.25, pattern: (i) => (i % 5 === 0 ? '.' : 'N') },
      { ring: 2, count: 12, rotSpeed: 0.22, pattern: (i) => (i % 3 === 0 ? 'A' : 'N') },
      { ring: 3, count: 16, rotSpeed: -0.15, pattern: (i) => (i % 4 === 0 ? '.' : 'N') },
    ]),
  },
  {
    index: 3,
    name: 'Solar Gate',
    subtitle: 'Thread the ball through rotating armored apertures into the explosive core!',
    ballSpeed: 342,
    gravity: 0,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: 0.25, pattern: () => 'B' },
      { ring: 1, count: 10, rotSpeed: -0.22, pattern: () => 'N' },
      { ring: 2, count: 12, rotSpeed: 0.34, pattern: (i) => (i % 4 === 0 ? '.' : (i % 4 === 2 ? 'S' : 'N')) },
      { ring: 3, count: 16, rotSpeed: -0.18, pattern: (i) => (i % 2 === 0 ? 'N' : 'A') },
    ]),
  },
  {
    index: 4,
    name: 'Chain Reaction',
    subtitle: 'Detonate pulsing coral bomb cells to shatter entire arcs at once.',
    ballSpeed: 350,
    gravity: 0,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: -0.32, pattern: (i) => (i % 2 === 0 ? 'H' : 'B') },
      { ring: 1, count: 10, rotSpeed: 0.26, pattern: (i) => (i % 2 === 0 ? 'N' : 'B') },
      { ring: 2, count: 14, rotSpeed: -0.22, pattern: (i) => (i % 7 === 0 ? 'B' : 'N') },
      { ring: 3, count: 16, rotSpeed: 0.16, pattern: (i) => (i % 4 === 0 ? 'A' : 'N') },
    ]),
  },
  {
    index: 5,
    name: 'Gravity Well',
    subtitle: 'Orbital Synth crossover — a central gravity sun bends every shot mid-flight!',
    ballSpeed: 345,
    gravity: 4400000,
    build: () => buildRings([
      { ring: 1, count: 8, rotSpeed: 0.28, pattern: (i) => (i % 4 === 0 ? 'B' : 'A') },
      { ring: 2, count: 12, rotSpeed: -0.24, pattern: () => 'N' },
      { ring: 3, count: 16, rotSpeed: 0.18, pattern: (i) => (i % 4 === 1 ? '.' : 'N') },
      { ring: 4, count: 18, rotSpeed: -0.14, pattern: (i) => (i % 3 === 0 ? 'A' : 'N') },
    ]),
  },
  {
    index: 6,
    name: 'Pinwheel Fortress',
    subtitle: 'Four interlocking spiral arms guarded by rotating steel baffles.',
    ballSpeed: 362,
    gravity: 0,
    build: () => buildRings([
      { ring: 0, count: 8, rotSpeed: 0.36, pattern: (i) => (i % 2 === 0 ? 'H' : 'B') },
      { ring: 1, count: 12, rotSpeed: 0.36, pattern: (i) => (i % 3 === 0 ? 'A' : (i % 3 === 1 ? 'N' : '.')) },
      { ring: 2, count: 12, rotSpeed: 0.36, pattern: (i) => (i % 3 === 1 ? 'N' : (i % 3 === 2 ? 'A' : '.')) },
      { ring: 3, count: 16, rotSpeed: -0.26, pattern: (i) => (i % 4 === 0 ? 'S' : (i % 4 === 2 ? 'B' : 'N')) },
      { ring: 4, count: 18, rotSpeed: 0.2, pattern: (i) => (i % 3 === 0 ? '.' : 'N') },
    ]),
  },
  {
    index: 7,
    name: 'Harmonic Pulse',
    subtitle: 'High-speed alternating rings — grab MULTI and PLASMA power-ups to dominate!',
    ballSpeed: 375,
    gravity: 2400000,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: -0.45, pattern: () => 'H' },
      { ring: 1, count: 10, rotSpeed: 0.38, pattern: (i) => (i % 2 === 0 ? 'B' : 'A') },
      { ring: 2, count: 14, rotSpeed: -0.32, pattern: () => 'N' },
      { ring: 3, count: 16, rotSpeed: 0.28, pattern: (i) => (i % 2 === 0 ? 'A' : 'N') },
      { ring: 4, count: 20, rotSpeed: -0.22, pattern: (i) => (i % 5 === 0 ? 'B' : 'N') },
    ]),
  },
  {
    index: 8,
    name: 'Supernova Nexus',
    subtitle: 'Final Sector — break through the rotating steel citadel and shatter the golden core!',
    ballSpeed: 388,
    gravity: 3600000,
    build: () => buildRings([
      { ring: 0, count: 6, rotSpeed: 0.5, pattern: () => 'H' },
      { ring: 1, count: 10, rotSpeed: -0.4, pattern: (i) => (i % 2 === 0 ? 'B' : 'H') },
      { ring: 2, count: 12, rotSpeed: 0.35, pattern: (i) => (i % 3 === 0 ? 'S' : 'A') },
      { ring: 3, count: 16, rotSpeed: -0.3, pattern: (i) => (i % 4 === 0 ? 'B' : 'N') },
      { ring: 4, count: 20, rotSpeed: 0.24, pattern: (i) => (i % 4 === 0 ? '.' : 'A') },
    ]),
  },
];
