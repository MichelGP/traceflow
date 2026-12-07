// LevelManager: 5 open-ended Heist/Puzzle levels + open Sandbox mode for Fracture Lab.
// Zero scripted solutions — collapse, weld, douse, blast, or fling however you want!

import { WORLD_W, WORLD_H } from './PhysicsEngine.js';

export const HEIST_LEVELS = [
  {
    index: 1,
    short: 'L1 · Bridge',
    title: 'Bridge Heist',
    objective: 'Deliver the Golden Vault Crate into the green Extraction Zone.',
    setup(engine) {
      // Ground banks + canyon gap
      const leftBank = engine.addBody({ x: 165, y: 465, w: 330, h: 150, material: 'stone', isStatic: true });
      const rightBank = engine.addBody({ x: 795, y: 465, w: 330, h: 150, material: 'stone', isStatic: true });

      // Wooden trestle bridge welded across the gap
      const deck1 = engine.addBody({ x: 405, y: 382, w: 165, h: 20, material: 'wood' });
      const deck2 = engine.addBody({ x: 565, y: 382, w: 165, h: 20, material: 'wood' });
      const pillar = engine.addBody({ x: 485, y: 455, w: 22, h: 125, material: 'wood' });
      engine.addJoint(leftBank, deck1, 'weld', 325, 385, 325, 385);
      engine.addJoint(deck1, deck2, 'weld', 485, 382, 485, 382);
      engine.addJoint(deck2, rightBank, 'weld', 640, 385, 640, 385);
      engine.addJoint(pillar, deck1, 'weld', 485, 392, 485, 392);

      // Guarding stone block & explosive barrel
      engine.addBody({ x: 255, y: 350, w: 36, h: 78, material: 'stone' });
      engine.addBody({ x: 385, y: 352, w: 34, h: 36, material: 'explosive' });

      // Target Vault Crate on left platform
      const target = engine.addBody({ x: 135, y: 358, w: 46, h: 46, material: 'target', isTarget: true });

      return {
        target,
        zone: { x: 745, y: 295, w: 150, h: 92, label: 'EXTRACTION' },
      };
    },
  },
  {
    index: 2,
    short: 'L2 · Dam',
    title: 'River Dam Collapse',
    objective: 'Collapse the tower into the river basin and drop the Vault Crate into Extraction.',
    setup(engine) {
      // Left cliff + lower river bed + right lip
      engine.addBody({ x: 180, y: 440, w: 360, h: 200, material: 'stone', isStatic: true });
      engine.addBody({ x: 640, y: 515, w: 580, h: 50, material: 'stone', isStatic: true });
      engine.addBody({ x: 925, y: 440, w: 70, h: 160, material: 'stone', isStatic: true });

      // River water source flowing into the lower basin
      engine.fluidSources.push({ x: 410, y: 375, type: 'water', radius: 2 });
      for (let x = 420; x < 840; x += 12) {
        engine.paintElement(x, 470, 'water', 2);
      }

      // Tall wood & stone tower perched on the cliff edge holding the Vault Crate!
      const p1 = engine.addBody({ x: 265, y: 280, w: 22, h: 115, material: 'wood' });
      const p2 = engine.addBody({ x: 340, y: 280, w: 22, h: 115, material: 'wood' });
      const top = engine.addBody({ x: 302, y: 212, w: 118, h: 20, material: 'stone' });
      engine.addJoint(p1, top, 'weld', 265, 222, 265, 222);
      engine.addJoint(p2, top, 'weld', 340, 222, 340, 222);

      engine.addBody({ x: 235, y: 315, w: 34, h: 34, material: 'explosive' });
      const target = engine.addBody({ x: 308, y: 174, w: 46, h: 46, material: 'target', isTarget: true });

      return {
        target,
        zone: { x: 525, y: 390, w: 200, h: 98, label: 'RIVER DROP' },
      };
    },
  },
  {
    index: 3,
    short: 'L3 · Fire',
    title: 'Firebreak Rescue',
    objective: 'Save the Vault Crate from the burning gantry & deliver it to Extraction!',
    setup(engine) {
      engine.addBody({ x: 480, y: 516, w: 960, h: 48, material: 'stone', isStatic: true });

      // Burning wooden scaffold on the left with TNT right underneath!
      const leg1 = engine.addBody({ x: 215, y: 425, w: 22, h: 130, material: 'wood', burning: true });
      const leg2 = engine.addBody({ x: 335, y: 425, w: 22, h: 130, material: 'wood' });
      const beam = engine.addBody({ x: 275, y: 348, w: 170, h: 20, material: 'wood' });
      engine.addJoint(leg1, beam, 'weld', 215, 358, 215, 358);
      engine.addJoint(leg2, beam, 'weld', 335, 358, 335, 358);

      engine.addBody({ x: 275, y: 470, w: 38, h: 38, material: 'explosive' });
      const target = engine.addBody({ x: 275, y: 312, w: 46, h: 46, material: 'target', isTarget: true });

      // Elevated extraction platform on the right
      engine.addBody({ x: 780, y: 390, w: 240, h: 22, material: 'metal', isStatic: true });
      return {
        target,
        zone: { x: 705, y: 282, w: 155, h: 96, label: 'SAFE ZONE' },
      };
    },
  },
  {
    index: 4,
    short: 'L4 · Metal',
    title: 'Thermal Conduit',
    objective: 'Heat the metal pipe to trigger the bunker TNT (or blast/drill in) and extract the Vault Crate!',
    setup(engine) {
      engine.addBody({ x: 480, y: 516, w: 960, h: 48, material: 'stone', isStatic: true });

      // Stone concrete bunker enclosing the Vault Crate & an interior Explosive!
      const wallL = engine.addBody({ x: 220, y: 410, w: 28, h: 160, material: 'stone' });
      const wallR = engine.addBody({ x: 430, y: 410, w: 28, h: 160, material: 'stone' });
      const roof = engine.addBody({ x: 325, y: 320, w: 248, h: 26, material: 'stone' });
      engine.addJoint(wallL, roof, 'weld', 220, 330, 220, 330);
      engine.addJoint(wallR, roof, 'weld', 430, 330, 430, 330);

      // Conductive metal girder protruding out of the bunker straight into the TNT!
      const pipe = engine.addBody({ x: 485, y: 448, w: 185, h: 18, material: 'metal' });
      const bomb = engine.addBody({ x: 390, y: 466, w: 34, h: 34, material: 'explosive' });
      engine.addJoint(pipe, bomb, 'weld', 402, 452, 402, 452);

      const target = engine.addBody({ x: 300, y: 464, w: 46, h: 46, material: 'target', isTarget: true });

      return {
        target,
        zone: { x: 715, y: 392, w: 160, h: 98, label: 'EXTRACTION' },
      };
    },
  },
  {
    index: 5,
    short: 'L5 · Vault',
    title: 'Grand Demolition',
    objective: 'Bring down the 2-story fortress and land the Vault Crate in the lower Extraction Zone!',
    setup(engine) {
      engine.addBody({ x: 480, y: 518, w: 960, h: 44, material: 'stone', isStatic: true });
      // Water moat on left
      for (let x = 50; x < 260; x += 12) engine.paintElement(x, 476, 'water', 2);

      // Story 1
      const c1 = engine.addBody({ x: 390, y: 430, w: 24, h: 130, material: 'wood' });
      const c2 = engine.addBody({ x: 570, y: 430, w: 24, h: 130, material: 'wood' });
      const fl1 = engine.addBody({ x: 480, y: 354, w: 230, h: 22, material: 'metal' });
      engine.addJoint(c1, fl1, 'weld', 390, 364, 390, 364);
      engine.addJoint(c2, fl1, 'weld', 570, 364, 570, 364);

      // Story 2
      const c3 = engine.addBody({ x: 420, y: 280, w: 24, h: 120, material: 'stone' });
      const c4 = engine.addBody({ x: 540, y: 280, w: 24, h: 120, material: 'stone' });
      const fl2 = engine.addBody({ x: 480, y: 208, w: 180, h: 22, material: 'wood' });
      engine.addJoint(c3, fl2, 'weld', 420, 218, 420, 218);
      engine.addJoint(c4, fl2, 'weld', 540, 218, 540, 218);

      engine.addBody({ x: 480, y: 472, w: 36, h: 36, material: 'explosive' });
      engine.addBody({ x: 480, y: 322, w: 36, h: 36, material: 'explosive' });
      const target = engine.addBody({ x: 480, y: 170, w: 46, h: 46, material: 'target', isTarget: true });

      return {
        target,
        zone: { x: 730, y: 394, w: 165, h: 100, label: 'EXTRACTION' },
      };
    },
  },
];

export class LevelManager {
  constructor(engine) {
    this.engine = engine;
    this.mode = 'heist'; // 'heist' | 'sandbox'
    this.levelIdx = 0;
    this.target = null;
    this.zone = null;
    this.inZoneTimer = 0;
    this.completed = false;
  }

  loadHeist(idx) {
    this.mode = 'heist';
    this.levelIdx = ((idx % HEIST_LEVELS.length) + HEIST_LEVELS.length) % HEIST_LEVELS.length;
    this.engine.reset();
    this.engine.setGravity(9.8);
    this.engine.timeScale = 1.0;
    this.engine.elasticity = 0.35;
    this.inZoneTimer = 0;
    this.completed = false;

    const lvl = HEIST_LEVELS[this.levelIdx];
    const res = lvl.setup(this.engine);
    this.target = res.target;
    this.zone = res.zone;
    return lvl;
  }

  loadSandbox() {
    this.mode = 'sandbox';
    this.engine.reset();
    this.target = null;
    this.zone = null;
    this.inZoneTimer = 0;
    this.completed = false;

    // Ground floor + small water basin + playful starter wood/metal/TNT tower
    this.engine.addBody({ x: WORLD_W / 2, y: WORLD_H - 22, w: WORLD_W, h: 44, material: 'stone', isStatic: true });
    this.engine.addBody({ x: 265, y: 455, w: 18, h: 85, material: 'stone', isStatic: true });

    const b1 = this.engine.addBody({ x: 470, y: 430, w: 22, h: 120, material: 'wood' });
    const b2 = this.engine.addBody({ x: 610, y: 430, w: 22, h: 120, material: 'wood' });
    const top = this.engine.addBody({ x: 540, y: 358, w: 180, h: 20, material: 'metal' });
    this.engine.addJoint(b1, top, 'weld', 470, 368, 470, 368);
    this.engine.addJoint(b2, top, 'weld', 610, 368, 610, 368);

    this.engine.addBody({ x: 540, y: 324, w: 36, h: 36, material: 'explosive' });
    this.engine.addBody({ x: 540, y: 472, w: 46, h: 46, material: 'target', isTarget: true });

    for (let x = 40; x < 245; x += 12) {
      this.engine.paintElement(x, 465, 'water', 2);
    }
  }

  checkObjective(dt) {
    if (this.mode !== 'heist' || this.completed || !this.target || !this.zone) return false;
    const t = this.target;
    const z = this.zone;
    const inside = t.x >= z.x && t.x <= z.x + z.w && t.y >= z.y && t.y <= z.y + z.h;
    if (inside) {
      this.inZoneTimer += dt;
      if (this.inZoneTimer >= 0.75) {
        this.completed = true;
        return true;
      }
    } else {
      this.inZoneTimer = Math.max(0, this.inZoneTimer - dt * 2);
    }
    return false;
  }
}
