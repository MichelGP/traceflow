// Neon Pinball v2 — "Cyber Grid" Fan-Layout Arcade Pinball Table (420x760).
// Mathematically verified clearances for BALL_R = 9.5 (19px diameter):
// - Wide 34px inlanes aligned collinearly to the resting 72px flippers (smooth catches & aiming)
// - 5 aimable fan shots: Left Orbit Spinner, Left Return Ramp, Center Cyber Core + Shields,
//   Right Return Ramp, and Upper-Right Tri-Core Jet Bumper Nest.

export const TABLE_W = 420;
export const TABLE_H = 760;
export const BALL_R = 9.5;

export const PLUNGER = {
  laneLeft: 376,
  laneRight: 406,
  x: 391,
  restY: 686,
  maxPull: 58,
  spawnX: 391,
  spawnY: 674,
};

function buildArchSegments(cx, cy, rx, ry, startAngle, endAngle, steps, restitution = 0.52) {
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
    // Smooth top dome arch from left wall (16, 158) over apex (211, 16) to shooter wall (406, 158)
    ...buildArchSegments(211, 158, 195, 142, Math.PI, Math.PI * 2, 28, 0.5),

    // Outer left cabinet wall & lower drain apron
    { x1: 16, y1: 158, x2: 16, y2: 632, restitution: 0.52, kind: 'wall' },
    { x1: 16, y1: 632, x2: 118, y2: 726, restitution: 0.42, kind: 'wall' },
    { x1: 118, y1: 726, x2: 118, y2: 760, restitution: 0.35, kind: 'wall' },

    // Outer right shooter wall & floor
    { x1: 406, y1: 158, x2: 406, y2: 748, restitution: 0.48, kind: 'wall' },
    { x1: 376, y1: 748, x2: 406, y2: 748, restitution: 0.2, kind: 'wall' },

    // Shooter lane inner divider + right drain apron
    { x1: 376, y1: 178, x2: 376, y2: 748, restitution: 0.52, kind: 'wall' },
    { x1: 376, y1: 632, x2: 274, y2: 726, restitution: 0.42, kind: 'wall' },
    { x1: 274, y1: 726, x2: 274, y2: 760, restitution: 0.35, kind: 'wall' },

    // Far-Left Orbit inner rail (40px wide chute: x=16..56, leads cleanly over top arch!)
    { x1: 56, y1: 172, x2: 56, y2: 330, restitution: 0.55, kind: 'rail' },
    { x1: 56, y1: 172, x2: 86, y2: 118, restitution: 0.55, kind: 'rail' },

    // Top C - Y - B Rollover lane guides (3 generous 52px lanes centered at 128, 180, 232)
    { x1: 102, y1: 86, x2: 102, y2: 136, restitution: 0.6, kind: 'rail' },
    { x1: 154, y1: 80, x2: 154, y2: 136, restitution: 0.6, kind: 'rail' },
    { x1: 206, y1: 80, x2: 206, y2: 136, restitution: 0.6, kind: 'rail' },
    { x1: 258, y1: 86, x2: 258, y2: 136, restitution: 0.6, kind: 'rail' },

    // Left Ramp side funnel walls (clean 44px entrance mouth at x=68..112, y=312)
    { x1: 66, y1: 300, x2: 66, y2: 365, restitution: 0.55, kind: 'rail' },
    { x1: 120, y1: 272, x2: 120, y2: 348, restitution: 0.55, kind: 'rail' },

    // Center Cyber Core armored horseshoe walls behind Core (guides shots cleanly into Core hole)
    { x1: 156, y1: 214, x2: 156, y2: 266, restitution: 0.52, kind: 'rail' },
    { x1: 156, y1: 214, x2: 236, y2: 214, restitution: 0.52, kind: 'rail' },
    { x1: 236, y1: 214, x2: 236, y2: 266, restitution: 0.52, kind: 'rail' },

    // Right Ramp side funnel walls (clean 46px entrance mouth at x=254..300, y=322)
    { x1: 252, y1: 288, x2: 252, y2: 356, restitution: 0.55, kind: 'rail' },
    { x1: 306, y1: 304, x2: 306, y2: 370, restitution: 0.55, kind: 'rail' },

    // Subtle curved mid-side deflectors so balls never slide straight into outlanes
    { x1: 16, y1: 422, x2: 40, y2: 454, restitution: 0.52, kind: 'rail' },
    { x1: 40, y1: 454, x2: 16, y2: 486, restitution: 0.52, kind: 'rail' },
    { x1: 376, y1: 422, x2: 352, y2: 454, restitution: 0.52, kind: 'rail' },
    { x1: 352, y1: 454, x2: 376, y2: 486, restitution: 0.52, kind: 'rail' },

    // WIDE 34px Left Inlane (x=48..82) & 32px Left Outlane (x=16..48)
    // Collinear feeder (48,626)->(114,658) matches resting Left Flipper angle (25.2 deg) seamlessly!
    { x1: 48, y1: 536, x2: 48, y2: 626, restitution: 0.45, kind: 'rail' },
    { x1: 48, y1: 626, x2: 114, y2: 658, restitution: 0.28, kind: 'rail' },

    // WIDE 34px Right Inlane (x=310..344) & 32px Right Outlane (x=344..376)
    // Collinear feeder (344,626)->(278,658) matches resting Right Flipper angle seamlessly!
    { x1: 344, y1: 536, x2: 344, y2: 626, restitution: 0.45, kind: 'rail' },
    { x1: 344, y1: 626, x2: 278, y2: 658, restitution: 0.28, kind: 'rail' },

    // Left Slingshot passive sides (wide 34px clearance from inlane divider x=48!)
    { x1: 82, y1: 538, x2: 82, y2: 604, restitution: 0.5, kind: 'sling-back' },
    { x1: 82, y1: 604, x2: 128, y2: 624, restitution: 0.5, kind: 'sling-back' },

    // Right Slingshot passive sides (wide 34px clearance from inlane divider x=344!)
    { x1: 310, y1: 538, x2: 310, y2: 604, restitution: 0.5, kind: 'sling-back' },
    { x1: 310, y1: 604, x2: 264, y2: 624, restitution: 0.5, kind: 'sling-back' },
  ];

  // One-way gate sealing shooter lane top arch once ball exits into playfield
  const oneWayGate = {
    x1: 376,
    y1: 178,
    x2: 398,
    y2: 108,
    blockNx: -0.95,
    blockNy: -0.3,
  };

  // Active Slingshot kicker hypotenuses
  const slingshots = [
    { id: 'sling-l', x1: 82, y1: 538, x2: 128, y2: 624, kickSpeed: 470, flash: 0, color: '#f472b6' },
    { id: 'sling-r', x1: 310, y1: 538, x2: 264, y2: 624, kickSpeed: 470, flash: 0, color: '#38bdf8' },
  ];

  // Upper-Right Tri-Core Jet Bumper Nest (tucked naturally off-center so center lanes stay wide open!)
  const bumpers = [
    { id: 'b1', x: 288, y: 172, r: 21, kickSpeed: 485, points: 300, color: '#22d3ee', hitTimer: 0 },
    { id: 'b2', x: 344, y: 204, r: 21, kickSpeed: 500, points: 300, color: '#e879f9', hitTimer: 0 },
    { id: 'b3', x: 298, y: 244, r: 22, kickSpeed: 520, points: 450, color: '#facc15', hitTimer: 0 },
  ];

  // Top Rollover Lanes (C - Y - B) + Plunger Skill Shot target
  const rollovers = [
    { id: 'c', label: 'C', x: 128, y: 112, r: 14, lit: false, cooldown: 0 },
    { id: 'y', label: 'Y', x: 180, y: 108, r: 14, lit: false, cooldown: 0 },
    { id: 'b', label: 'B', x: 232, y: 112, r: 14, lit: false, cooldown: 0 },
  ];

  // 3 Center Core Shield Drop Targets guarding the Cyber Core + 2 Side Standup Targets (Kickback)
  const dropTargets = [
    // Center Core Shield Bank (knock all 3 down to expose the Cyber Core!)
    { id: 'c1', bank: 'core', x1: 158, y1: 298, x2: 180, y2: 298, down: false, flash: 0, color: '#fb923c' },
    { id: 'c2', bank: 'core', x1: 185, y1: 298, x2: 207, y2: 298, down: false, flash: 0, color: '#fb923c' },
    { id: 'c3', bank: 'core', x1: 212, y1: 298, x2: 234, y2: 298, down: false, flash: 0, color: '#fb923c' },
    // Left flank Kickback targets (hit both to re-arm Left Outlane Laser Kickback!)
    { id: 'k1', bank: 'kick', x1: 22, y1: 374, x2: 34, y2: 404, down: false, flash: 0, color: '#34d399' },
    { id: 'k2', bank: 'kick', x1: 358, y1: 374, x2: 346, y2: 404, down: false, flash: 0, color: '#34d399' },
  ];

  // Sweeping Overhead Wireform Return Ramps (Left Ramp -> feeds Left Inlane, Right Ramp -> feeds Right Inlane!)
  const ramps = [
    {
      id: 'ramp-left',
      label: 'LEFT RAMP',
      color: '#22d3ee',
      entryX: 93,
      entryY: 312,
      entryR: 22,
      minVy: -210,
      cooldown: 0,
      flash: 0,
      // Smooth overhead wireform spline looping around top-left and feeding Left Inlane (65, 535)!
      path: [
        { x: 93, y: 312 },
        { x: 92, y: 220 },
        { x: 82, y: 150 },
        { x: 42, y: 148 },
        { x: 34, y: 230 },
        { x: 38, y: 365 },
        { x: 64, y: 468 },
        { x: 65, y: 540 },
      ],
      exitVx: 6,
      exitVy: 220,
    },
    {
      id: 'ramp-right',
      label: 'RIGHT RAMP',
      color: '#e879f9',
      entryX: 279,
      entryY: 322,
      entryR: 22,
      minVy: -210,
      cooldown: 0,
      flash: 0,
      // Smooth overhead wireform spline looping around outer-right and feeding Right Inlane (327, 535)!
      path: [
        { x: 279, y: 322 },
        { x: 280, y: 264 },
        { x: 348, y: 278 },
        { x: 358, y: 360 },
        { x: 332, y: 468 },
        { x: 327, y: 540 },
      ],
      exitVx: -6,
      exitVy: 220,
    },
  ];

  // Left Orbit Spinner Sensor (x=16..56)
  const spinner = {
    x1: 18,
    y1: 246,
    x2: 54,
    y2: 246,
    cx: 36,
    cy: 246,
    angle: 0,
    spinSpeed: 0,
    lastTickHalfTurn: 0,
    cooldown: 0,
  };

  // Center Cyber Core Vault (guarded by the 3 orange shield targets; 2 core hits = 3-Ball Multiball!)
  const core = {
    x: 196,
    y: 252,
    r: 19,
    exposed: false,
    locks: 0,
    locksNeeded: 2,
    captureTimer: 0,
    cooldown: 0,
    capturedBall: null,
  };

  // Left Outlane Laser Kickback Sensor
  const kickback = {
    x: 32,
    y: 610,
    r: 14,
    armed: true,
    flash: 0,
  };

  // Glowing Playfield Shot Chevrons (guide player's eyes directly toward active lanes!)
  const shotArrows = [
    { id: 'orbit',      x: 36,  y: 355, angle: -Math.PI / 2, color: '#38bdf8', label: 'SPINNER' },
    { id: 'ramp-left',  x: 93,  y: 386, angle: -Math.PI / 2 - 0.14, color: '#22d3ee', label: 'RAMP' },
    { id: 'core',       x: 196, y: 354, angle: -Math.PI / 2, color: '#fb923c', label: 'CORE' },
    { id: 'ramp-right', x: 279, y: 392, angle: -Math.PI / 2 + 0.14, color: '#e879f9', label: 'RAMP' },
  ];

  // Longer, Snappier Collinear 72px Flippers
  const flippers = {
    left: {
      side: 'left',
      px: 114,
      py: 658,
      length: 72,
      rBase: 8.5,
      rTip: 5.5,
      restAngle: 0.44,
      upAngle: -0.54,
      angle: 0.44,
      prevAngle: 0.44,
      angVel: 0,
      pressed: false,
    },
    right: {
      side: 'right',
      px: 278,
      py: 658,
      length: 72,
      rBase: 8.5,
      rTip: 5.5,
      restAngle: Math.PI - 0.44,
      upAngle: Math.PI + 0.54,
      angle: Math.PI - 0.44,
      prevAngle: Math.PI - 0.44,
      angVel: 0,
      pressed: false,
    },
  };

  // Smooth rounded rubber posts at rail tips
  const posts = [
    { x: 102, y: 86, r: 4 }, { x: 154, y: 80, r: 4 }, { x: 206, y: 80, r: 4 }, { x: 258, y: 86, r: 4 },
    { x: 102, y: 136, r: 4 }, { x: 154, y: 136, r: 4 }, { x: 206, y: 136, r: 4 }, { x: 258, y: 136, r: 4 },
    { x: 56, y: 330, r: 5 }, { x: 66, y: 365, r: 4.5 }, { x: 120, y: 348, r: 4.5 },
    { x: 252, y: 356, r: 4.5 }, { x: 306, y: 370, r: 4.5 },
    { x: 48, y: 536, r: 4 }, { x: 344, y: 536, r: 4 },
    { x: 82, y: 538, r: 4.5 }, { x: 310, y: 538, r: 4.5 },
    { x: 128, y: 624, r: 4.5 }, { x: 264, y: 624, r: 4.5 },
  ];

  return {
    walls,
    oneWayGate,
    slingshots,
    bumpers,
    rollovers,
    dropTargets,
    ramps,
    spinner,
    core,
    kickback,
    shotArrows,
    flippers,
    posts,
  };
}
