// Neon Pinball — "Cyber Grid" 420x760 Portrait Arcade Pinball Table Geometry.
// Carefully tuned clearances (ball diameter = 22px) so balls flow crisply without jamming.

export const TABLE_W = 420;
export const TABLE_H = 760;
export const BALL_R = 11;

export const PLUNGER = {
  laneLeft: 374,
  laneRight: 406,
  x: 390,
  restY: 682,
  maxPull: 62,
  spawnX: 390,
  spawnY: 668,
};

function buildArchSegments(cx, cy, rx, ry, startAngle, endAngle, steps, restitution = 0.55) {
  const segs = [];
  for (let i = 0; i < steps; i++) {
    const a0 = startAngle + ((endAngle - startAngle) * i) / steps;
    const a1 = startAngle + ((endAngle - startAngle) * (i + 1)) / steps;
    segs.push({
      x1: cx + Math.cos(a0) * rx,
      y1: cy + Math.sin(a0) * ry,
      x2: cx + Math.cos(a1) * rx,
      y2: cy + Math.sin(a1) * ry,
      restitution,
      kind: 'wall',
    });
  }
  return segs;
}

export function createCyberGridTable() {
  const walls = [
    // Smooth top dome arch from left wall (18, 165) over top (212, 18) to shooter wall (406, 165)
    ...buildArchSegments(212, 165, 194, 147, Math.PI, Math.PI * 2, 26, 0.55),

    // Outer left boundary & drain funnel
    { x1: 18, y1: 165, x2: 18, y2: 622, restitution: 0.55, kind: 'wall' },
    { x1: 18, y1: 622, x2: 118, y2: 726, restitution: 0.45, kind: 'wall' },
    { x1: 118, y1: 726, x2: 118, y2: 760, restitution: 0.4, kind: 'wall' },

    // Outer right boundary (shooter lane outer wall)
    { x1: 406, y1: 165, x2: 406, y2: 748, restitution: 0.5, kind: 'wall' },
    { x1: 374, y1: 748, x2: 406, y2: 748, restitution: 0.25, kind: 'wall' },

    // Shooter lane inner divider + right drain funnel
    { x1: 374, y1: 196, x2: 374, y2: 748, restitution: 0.55, kind: 'wall' },
    { x1: 374, y1: 622, x2: 274, y2: 726, restitution: 0.45, kind: 'wall' },
    { x1: 274, y1: 726, x2: 274, y2: 760, restitution: 0.4, kind: 'wall' },

    // Left orbit inner guide rail (creates crisp left orbit chute with spinner)
    { x1: 62, y1: 174, x2: 62, y2: 332, restitution: 0.6, kind: 'rail' },
    { x1: 62, y1: 174, x2: 88, y2: 118, restitution: 0.6, kind: 'rail' },

    // Top rollover lane dividers (3 lanes: C, Y, B)
    { x1: 108, y1: 96, x2: 108, y2: 146, restitution: 0.65, kind: 'rail' },
    { x1: 166, y1: 90, x2: 166, y2: 146, restitution: 0.65, kind: 'rail' },
    { x1: 226, y1: 90, x2: 226, y2: 146, restitution: 0.65, kind: 'rail' },
    { x1: 284, y1: 96, x2: 284, y2: 146, restitution: 0.65, kind: 'rail' },

    // Right orbit inner guide rail (clean 40px orbit lane matching left orbit)
    { x1: 332, y1: 184, x2: 332, y2: 318, restitution: 0.6, kind: 'rail' },
    { x1: 332, y1: 184, x2: 306, y2: 126, restitution: 0.6, kind: 'rail' },

    // Sealed beveled side housings behind left & right drop-target banks (zero behind-target pinching)
    { x1: 18, y1: 364, x2: 34, y2: 382, restitution: 0.55, kind: 'rail' },
    { x1: 34, y1: 382, x2: 62, y2: 476, restitution: 0.5, kind: 'target-back' },
    { x1: 62, y1: 476, x2: 18, y2: 504, restitution: 0.55, kind: 'rail' },
    { x1: 374, y1: 364, x2: 358, y2: 382, restitution: 0.55, kind: 'rail' },
    { x1: 358, y1: 382, x2: 330, y2: 476, restitution: 0.5, kind: 'target-back' },
    { x1: 330, y1: 476, x2: 374, y2: 504, restitution: 0.55, kind: 'rail' },

    // Left inlane / outlane guide feeding directly onto Left Flipper pivot (116, 654)
    { x1: 54, y1: 518, x2: 54, y2: 604, restitution: 0.55, kind: 'rail' },
    { x1: 54, y1: 604, x2: 114, y2: 648, restitution: 0.42, kind: 'rail' },

    // Right inlane / outlane guide feeding directly onto Right Flipper pivot (276, 654)
    { x1: 338, y1: 518, x2: 338, y2: 604, restitution: 0.55, kind: 'rail' },
    { x1: 338, y1: 604, x2: 278, y2: 648, restitution: 0.42, kind: 'rail' },

    // Left slingshot passive back walls
    { x1: 76, y1: 520, x2: 76, y2: 594, restitution: 0.55, kind: 'sling-back' },
    { x1: 76, y1: 594, x2: 126, y2: 614, restitution: 0.55, kind: 'sling-back' },

    // Right slingshot passive back walls
    { x1: 316, y1: 520, x2: 316, y2: 594, restitution: 0.55, kind: 'sling-back' },
    { x1: 316, y1: 594, x2: 266, y2: 614, restitution: 0.55, kind: 'sling-back' },
  ];

  // One-way gate at top of shooter lane: blocks balls traveling RIGHT into the shooter lane
  const oneWayGate = {
    x1: 374,
    y1: 196,
    x2: 396,
    y2: 112,
    blockNx: -0.96, // blocks when ball approaches from left side moving right
    blockNy: -0.26,
  };

  // Active slingshot kicker hypotenuses
  const slingshots = [
    { id: 'sling-l', x1: 76, y1: 520, x2: 126, y2: 614, kickSpeed: 540, flash: 0, color: '#f472b6' },
    { id: 'sling-r', x1: 316, y1: 520, x2: 266, y2: 614, kickSpeed: 540, flash: 0, color: '#38bdf8' },
  ];

  // Tri-Core Reactive Pop Bumpers (asymmetrically staggered so rebounds never lock into symmetric horizontal loops)
  const bumpers = [
    { id: 'b1', x: 134, y: 212, r: 24, kickSpeed: 545, points: 250, color: '#22d3ee', hitTimer: 0 },
    { id: 'b2', x: 256, y: 236, r: 24, kickSpeed: 560, points: 250, color: '#e879f9', hitTimer: 0 },
    { id: 'b3', x: 190, y: 310, r: 26, kickSpeed: 585, points: 400, color: '#facc15', hitTimer: 0 },
  ];

  // Top rollover lanes C - Y - B
  const rollovers = [
    { id: 'c', label: 'C', x: 137, y: 118, r: 15, lit: false, cooldown: 0 },
    { id: 'y', label: 'Y', x: 196, y: 115, r: 15, lit: false, cooldown: 0 },
    { id: 'b', label: 'B', x: 255, y: 118, r: 15, lit: false, cooldown: 0 },
  ];

  // Left & Right 3-Target Drop Banks
  const dropTargets = [
    // Left bank -> lights Left Outlane Laser Kickback
    { id: 'l1', bank: 'left',  x1: 34, y1: 382, x2: 42, y2: 408, down: false, flash: 0, color: '#34d399' },
    { id: 'l2', bank: 'left',  x1: 44, y1: 416, x2: 52, y2: 442, down: false, flash: 0, color: '#34d399' },
    { id: 'l3', bank: 'left',  x1: 54, y1: 450, x2: 62, y2: 476, down: false, flash: 0, color: '#34d399' },
    // Right bank -> unlocks Center Cyber Vault for 3-Ball Multiball
    { id: 'r1', bank: 'right', x1: 358, y1: 382, x2: 350, y2: 408, down: false, flash: 0, color: '#fb923c' },
    { id: 'r2', bank: 'right', x1: 348, y1: 416, x2: 340, y2: 442, down: false, flash: 0, color: '#fb923c' },
    { id: 'r3', bank: 'right', x1: 338, y1: 450, x2: 330, y2: 476, down: false, flash: 0, color: '#fb923c' },
  ];

  // Left Orbit Spinner Sensor
  const spinner = {
    x1: 20,
    y1: 252,
    x2: 60,
    y2: 252,
    cx: 40,
    cy: 252,
    angle: 0,
    spinSpeed: 0,
    lastTickHalfTurn: 0,
    cooldown: 0,
  };

  // Center Cyber Vault Sensor (triggers 3-Ball Multiball when open!)
  const vault = {
    x: 196,
    y: 392,
    r: 19,
    open: false,
    captureTimer: 0,
    cooldown: 0,
    capturedBall: null,
  };

  // Left Outlane Laser Kickback Sensor
  const kickback = {
    x: 36,
    y: 602,
    r: 14,
    armed: true,
    flash: 0,
  };

  // Dual Flippers (swept capsules)
  const flippers = {
    left: {
      side: 'left',
      px: 116,
      py: 654,
      length: 66,
      rBase: 9.5,
      rTip: 6.5,
      restAngle: 0.43,
      upAngle: -0.52,
      angle: 0.43,
      prevAngle: 0.43,
      angVel: 0,
      pressed: false,
    },
    right: {
      side: 'right',
      px: 276,
      py: 654,
      length: 66,
      rBase: 9.5,
      rTip: 6.5,
      restAngle: Math.PI - 0.43,
      upAngle: Math.PI + 0.52,
      angle: Math.PI - 0.43,
      prevAngle: Math.PI - 0.43,
      angVel: 0,
      pressed: false,
    },
  };

  // Rounded bumper posts at key wall ends so ball glides smoothly around sharp tips
  const posts = [
    { x: 108, y: 96, r: 5 }, { x: 166, y: 90, r: 5 }, { x: 226, y: 90, r: 5 }, { x: 284, y: 96, r: 5 },
    { x: 108, y: 146, r: 5 }, { x: 166, y: 146, r: 5 }, { x: 226, y: 146, r: 5 }, { x: 284, y: 146, r: 5 },
    { x: 62, y: 332, r: 6 }, { x: 332, y: 318, r: 6 },
    { x: 54, y: 518, r: 5 }, { x: 338, y: 518, r: 5 },
    { x: 76, y: 520, r: 6 }, { x: 316, y: 520, r: 6 },
    { x: 126, y: 614, r: 6 }, { x: 266, y: 614, r: 6 },
  ];

  return {
    walls,
    oneWayGate,
    slingshots,
    bumpers,
    rollovers,
    dropTargets,
    spinner,
    vault,
    kickback,
    flippers,
    posts,
  };
}
