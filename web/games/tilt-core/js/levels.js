// 10 Hand-Crafted Neon Labyrinth Sectors + Procedural Endless Generator for Tilt Core.
// Board coordinate space: 480 x 720 (portrait phone ratio).

export const BOARD_W = 480;
export const BOARD_H = 720;

export const LEVELS = [
  {
    name: 'Calibration Deck',
    start: { x: 80, y: 80 },
    goal: { x: 400, y: 635 },
    walls: [
      [20, 185, 340, 22],
      [120, 360, 340, 22],
      [20, 535, 340, 22],
    ],
    pits: [
      { x: 405, y: 270, r: 24 },
      { x: 75, y: 450, r: 24 },
    ],
    shards: [{ x: 390, y: 115 }, { x: 85, y: 280 }, { x: 390, y: 455 }],
    bumpers: [],
    switches: [],
    gates: [],
    boosts: [],
  },
  {
    name: 'Twin Channels',
    start: { x: 75, y: 80 },
    goal: { x: 405, y: 640 },
    walls: [
      [145, 20, 22, 460],
      [315, 220, 22, 480],
    ],
    pits: [
      { x: 78, y: 310, r: 22 },
      { x: 240, y: 140, r: 24 },
      { x: 240, y: 520, r: 24 },
      { x: 405, y: 390, r: 22 },
    ],
    shards: [{ x: 82, y: 590 }, { x: 240, y: 325 }, { x: 405, y: 140 }],
    bumpers: [{ x: 240, y: 630, r: 22 }],
    switches: [],
    gates: [],
    boosts: [{ x: 205, y: 200, w: 70, h: 48, fx: 0, fy: -620 }],
  },
  {
    name: 'Laser Lock',
    start: { x: 80, y: 640 },
    goal: { x: 400, y: 95 },
    walls: [
      [20, 515, 260, 22],
      [200, 355, 260, 22],
      [20, 200, 260, 22],
      [280, 20, 22, 200],
    ],
    pits: [
      { x: 380, y: 590, r: 25 },
      { x: 100, y: 430, r: 24 },
      { x: 390, y: 275, r: 24 },
    ],
    shards: [{ x: 75, y: 285 }, { x: 410, y: 445 }, { x: 110, y: 105 }],
    bumpers: [{ x: 240, y: 278, r: 20 }],
    switches: [{ id: 'g1', x: 95, y: 105, r: 24 }],
    gates: [{ id: 'g1', x: 302, y: 185, w: 158, h: 18 }],
    boosts: [],
  },
  {
    name: 'Pinball Trench',
    start: { x: 240, y: 78 },
    goal: { x: 240, y: 645 },
    walls: [
      [20, 200, 150, 22],
      [310, 200, 150, 22],
      [140, 375, 200, 22],
      [20, 530, 165, 22],
      [295, 530, 165, 22],
    ],
    pits: [
      { x: 90, y: 310, r: 24 },
      { x: 390, y: 310, r: 24 },
      { x: 95, y: 460, r: 24 },
      { x: 385, y: 460, r: 24 },
      { x: 240, y: 540, r: 22 },
    ],
    shards: [{ x: 90, y: 135 }, { x: 390, y: 135 }, { x: 240, y: 300 }, { x: 240, y: 455 }],
    bumpers: [{ x: 165, y: 285, r: 22 }, { x: 315, y: 285, r: 22 }, { x: 240, y: 170, r: 19 }],
    switches: [],
    gates: [],
    boosts: [],
  },
  {
    name: 'Spiral Reactor',
    start: { x: 75, y: 75 },
    goal: { x: 240, y: 360 },
    walls: [
      [20, 165, 355, 20],
      [355, 165, 20, 440],
      [105, 585, 270, 20],
      [105, 265, 20, 340],
      [105, 265, 190, 20],
      [275, 265, 20, 210],
    ],
    pits: [
      { x: 418, y: 115, r: 22 },
      { x: 418, y: 410, r: 22 },
      { x: 62, y: 520, r: 22 },
      { x: 200, y: 520, r: 22 },
    ],
    shards: [{ x: 418, y: 260 }, { x: 62, y: 320 }, { x: 200, y: 455 }],
    bumpers: [{ x: 418, y: 650, r: 22 }],
    switches: [{ id: 'g1', x: 62, y: 650, r: 24 }],
    gates: [{ id: 'g1', x: 125, y: 455, w: 150, h: 18 }],
    boosts: [],
  },
  {
    name: 'Void Gauntlet',
    start: { x: 75, y: 645 },
    goal: { x: 405, y: 78 },
    walls: [
      [145, 540, 315, 20],
      [20, 390, 315, 20],
      [145, 240, 315, 20],
    ],
    pits: [
      { x: 240, y: 635, r: 25 },
      { x: 350, y: 620, r: 22 },
      { x: 145, y: 468, r: 23 },
      { x: 295, y: 468, r: 23 },
      { x: 185, y: 318, r: 23 },
      { x: 345, y: 318, r: 23 },
      { x: 220, y: 130, r: 25 },
    ],
    shards: [{ x: 405, y: 635 }, { x: 75, y: 470 }, { x: 405, y: 315 }, { x: 75, y: 130 }],
    bumpers: [{ x: 75, y: 315, r: 20 }, { x: 405, y: 470, r: 20 }],
    switches: [],
    gates: [],
    boosts: [{ x: 140, y: 58, w: 72, h: 48, fx: 580, fy: 0 }],
  },
  {
    name: 'Dual Vault',
    start: { x: 240, y: 645 },
    goal: { x: 240, y: 80 },
    walls: [
      [229, 200, 22, 340],
      [20, 180, 170, 20],
      [290, 180, 170, 20],
      [90, 370, 140, 20],
      [250, 370, 140, 20],
    ],
    pits: [
      { x: 120, y: 560, r: 24 },
      { x: 360, y: 560, r: 24 },
      { x: 140, y: 280, r: 22 },
      { x: 340, y: 280, r: 22 },
    ],
    shards: [{ x: 72, y: 280 }, { x: 408, y: 280 }, { x: 72, y: 475 }, { x: 408, y: 475 }],
    bumpers: [{ x: 240, y: 575, r: 20 }],
    switches: [{ id: 'g1', x: 72, y: 280, r: 22 }, { id: 'g2', x: 408, y: 280, r: 22 }],
    gates: [{ id: 'g1', x: 190, y: 180, w: 50, h: 20 }, { id: 'g2', x: 240, y: 180, w: 50, h: 20 }],
    boosts: [],
  },
  {
    name: 'Accelerator Grid',
    start: { x: 72, y: 80 },
    goal: { x: 408, y: 642 },
    walls: [
      [155, 20, 20, 260],
      [305, 160, 20, 290],
      [155, 430, 20, 270],
    ],
    pits: [
      { x: 84, y: 260, r: 23 },
      { x: 240, y: 80, r: 23 },
      { x: 240, y: 360, r: 24 },
      { x: 240, y: 640, r: 23 },
      { x: 396, y: 470, r: 23 },
    ],
    shards: [{ x: 84, y: 475 }, { x: 240, y: 220 }, { x: 396, y: 220 }, { x: 396, y: 360 }],
    bumpers: [{ x: 84, y: 620, r: 22 }, { x: 396, y: 88, r: 22 }],
    switches: [],
    gates: [],
    boosts: [
      { x: 48, y: 335, w: 72, h: 52, fx: 0, fy: 620 },
      { x: 204, y: 465, w: 72, h: 52, fx: 0, fy: -650 },
    ],
  },
  {
    name: 'Cyber Pinball Maze',
    start: { x: 405, y: 645 },
    goal: { x: 75, y: 78 },
    walls: [
      [20, 520, 320, 20],
      [140, 355, 320, 20],
      [20, 195, 320, 20],
    ],
    pits: [
      { x: 240, y: 625, r: 25 },
      { x: 105, y: 615, r: 24 },
      { x: 350, y: 440, r: 24 },
      { x: 190, y: 440, r: 23 },
      { x: 130, y: 275, r: 24 },
      { x: 295, y: 275, r: 23 },
      { x: 255, y: 105, r: 25 },
    ],
    shards: [{ x: 65, y: 640 }, { x: 410, y: 440 }, { x: 65, y: 275 }, { x: 405, y: 105 }],
    bumpers: [{ x: 270, y: 440, r: 20 }, { x: 215, y: 275, r: 20 }, { x: 350, y: 105, r: 20 }],
    switches: [{ id: 'g1', x: 405, y: 105, r: 22 }],
    gates: [{ id: 'g1', x: 155, y: 20, w: 18, h: 175 }],
    boosts: [],
  },
  {
    name: 'Singularity Core',
    start: { x: 240, y: 648 },
    goal: { x: 240, y: 76 },
    walls: [
      [20, 550, 165, 20],
      [295, 550, 165, 20],
      [110, 410, 260, 20],
      [20, 280, 150, 20],
      [310, 280, 150, 20],
      [120, 160, 240, 20],
    ],
    pits: [
      { x: 88, y: 482, r: 24 },
      { x: 392, y: 482, r: 24 },
      { x: 240, y: 482, r: 24 },
      { x: 240, y: 345, r: 26 },
      { x: 88, y: 218, r: 24 },
      { x: 392, y: 218, r: 24 },
      { x: 150, y: 92, r: 22 },
      { x: 330, y: 92, r: 22 },
    ],
    shards: [{ x: 68, y: 345 }, { x: 412, y: 345 }, { x: 240, y: 220 }, { x: 68, y: 92 }, { x: 412, y: 92 }],
    bumpers: [{ x: 165, y: 345, r: 19 }, { x: 315, y: 345, r: 19 }, { x: 240, y: 550, r: 18 }],
    switches: [{ id: 'g1', x: 68, y: 92, r: 22 }],
    gates: [{ id: 'g1', x: 190, y: 120, w: 100, h: 16 }],
    boosts: [],
  },
];

// Deterministic procedural generator for Sector 11+ Endless Mode!
export function getLevel(index) {
  if (index < LEVELS.length) return LEVELS[index];
  let seed = (index + 1) * 7919;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  const walls = [];
  const pits = [];
  const shards = [];
  const bumpers = [];
  for (let row = 0; row < 3; row++) {
    const y = 175 + row * 170;
    const fromLeft = (row + index) % 2 === 0;
    const len = 270 + Math.floor(rnd() * 75);
    walls.push(fromLeft ? [20, y, len, 20] : [BOARD_W - 20 - len, y, len, 20]);
    pits.push({ x: 95 + rnd() * 290, y: y - 78, r: 23 });
    pits.push({ x: 95 + rnd() * 290, y: y + 84, r: 23 });
    shards.push({ x: fromLeft ? 395 : 85, y: y - 75 });
    bumpers.push({ x: 130 + rnd() * 220, y: y + 80, r: 20 });
  }
  return {
    name: `Deep Sector ${index + 1}`,
    start: { x: 80, y: 645 },
    goal: { x: 400, y: 78 },
    walls,
    pits,
    shards,
    bumpers,
    switches: [],
    gates: [],
    boosts: [],
  };
}
