// ToolController: Touch & desktop interaction for Fracture Lab.
// Supports 4 tools (Gravity Tether, Weld/Hinge/Spring Joint, Cutter/Drill, Elemental Emitter),
// two-finger pinch-zoom & pan camera, double-tap pause/resume, and subtle haptics.

import { WORLD_W, WORLD_H } from './PhysicsEngine.js';

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

export function triggerHaptic(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch { /* ignore unsupported browsers */ }
}

export class ToolController {
  constructor(canvas, engine, audio, callbacks = {}) {
    this.canvas = canvas;
    this.engine = engine;
    this.audio = audio;
    this.callbacks = callbacks;

    this.tool = 'tether';    // 'tether' | 'joint' | 'cutter' | 'emitter'
    this.jointType = 'weld'; // 'weld' | 'hinge' | 'spring'
    this.element = 'water';  // 'water' | 'fire' | 'bomb'

    // Viewport & pinch-zoom camera transform
    this.viewW = WORLD_W;
    this.viewH = WORLD_H;
    this.baseScale = 1;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;

    // Multi-touch pointer tracking
    this.pointers = new Map();
    this.pinchBaseDist = 0;
    this.pinchBaseZoom = 1;
    this.pinchLastCenter = null;

    // Active drag overlays for renderer
    this.jointDrag = null; // { bodyA, x1, y1, x2, y2 }
    this.cutDrag = null;   // { x1, y1, x2, y2 }
    this.emitterActive = null; // { x, y }
    this.lastTapTime = 0;
    this.lastTapPos = { x: 0, y: 0 };

    this._bind();
  }

  setViewport(viewW, viewH) {
    this.viewW = Math.max(240, viewW);
    this.viewH = Math.max(180, viewH);
    this.baseScale = Math.min((this.viewW - 12) / WORLD_W, (this.viewH - 12) / WORLD_H);
  }

  resetCamera() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
  }

  getTransform() {
    const s = this.baseScale * this.zoom;
    const ox = (this.viewW - WORLD_W * s) / 2 + this.panX;
    const oy = (this.viewH - WORLD_H * s) / 2 + this.panY;
    return { scale: s, offsetX: ox, offsetY: oy };
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const { scale, offsetX, offsetY } = this.getTransform();
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale,
    };
  }

  _bind() {
    this.canvas.addEventListener('pointerdown', (e) => this._onDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onMove(e));
    const end = (e) => this._onUp(e);
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);

    // Mouse wheel zoom on desktop
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      this.zoom = clamp(this.zoom * factor, 0.7, 2.3);
      if (this.zoom <= 1.02) { this.panX *= 0.8; this.panY *= 0.8; }
    }, { passive: false });
  }

  _onDown(e) {
    this.audio.unlock();
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch/pan camera gesture!
    if (this.pointers.size === 2) {
      this._cancelActiveTool();
      const pts = Array.from(this.pointers.values());
      this.pinchBaseDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      this.pinchBaseZoom = this.zoom;
      this.pinchLastCenter = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      return;
    }
    if (this.pointers.size > 2) return;

    // Double-tap empty area or quick double-tap to Pause / Resume simulation
    const now = performance.now();
    const distTap = Math.hypot(e.clientX - this.lastTapPos.x, e.clientY - this.lastTapPos.y);
    if (now - this.lastTapTime < 280 && distTap < 36) {
      this.lastTapTime = 0;
      if (this.callbacks.onTogglePause) this.callbacks.onTogglePause();
      triggerHaptic(10);
      return;
    }
    this.lastTapTime = now;
    this.lastTapPos = { x: e.clientX, y: e.clientY };

    const pt = this.screenToWorld(e.clientX, e.clientY);
    const pad = e.pointerType === 'touch' ? 14 : 6;

    if (this.tool === 'tether') {
      const body = this.engine.bodyAtPoint(pt.x, pt.y, pad);
      if (body && !body.isStatic) {
        body.sleeping = false;
        const loc = this.engine.worldToLocal(body, pt.x, pt.y);
        this.engine.tether = { body, localX: loc.x, localY: loc.y, targetX: pt.x, targetY: pt.y };
        triggerHaptic(8);
      }
    } else if (this.tool === 'joint') {
      const bodyA = this.engine.bodyAtPoint(pt.x, pt.y, pad);
      if (bodyA) {
        this.jointDrag = { bodyA, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      }
    } else if (this.tool === 'cutter') {
      this.cutDrag = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    } else if (this.tool === 'emitter') {
      if (this.element === 'bomb') {
        const b = this.engine.addBody({
          x: clamp(pt.x, 30, WORLD_W - 30),
          y: clamp(pt.y, 30, WORLD_H - 30),
          w: 30,
          h: 30,
          material: 'explosive',
          fuseTimer: 2.6,
        });
        b.vy = 20;
        this.audio.playWeld();
        triggerHaptic(12);
      } else {
        this.emitterActive = { x: pt.x, y: pt.y };
        this.engine.paintElement(pt.x, pt.y, this.element, 2);
      }
    }
  }

  _onMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch zoom + pan
    if (this.pointers.size === 2) {
      const pts = Array.from(this.pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const center = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      this.zoom = clamp(this.pinchBaseZoom * (dist / this.pinchBaseDist), 0.7, 2.3);
      if (this.pinchLastCenter) {
        this.panX = clamp(this.panX + (center.x - this.pinchLastCenter.x), -360, 360);
        this.panY = clamp(this.panY + (center.y - this.pinchLastCenter.y), -260, 260);
      }
      this.pinchLastCenter = center;
      return;
    }

    const pt = this.screenToWorld(e.clientX, e.clientY);
    if (this.engine.tether) {
      this.engine.tether.targetX = pt.x;
      this.engine.tether.targetY = pt.y;
    } else if (this.jointDrag) {
      this.jointDrag.x2 = pt.x;
      this.jointDrag.y2 = pt.y;
    } else if (this.cutDrag) {
      const prevX = this.cutDrag.x2;
      const prevY = this.cutDrag.y2;
      this.cutDrag.x2 = pt.x;
      this.cutDrag.y2 = pt.y;
      if (Math.hypot(pt.x - prevX, pt.y - prevY) > 10) {
        this.engine.cutSegment(prevX, prevY, pt.x, pt.y);
      }
    } else if (this.emitterActive) {
      this.emitterActive = { x: pt.x, y: pt.y };
    }
  }

  _onUp(e) {
    this.pointers.delete(e.pointerId);
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }

    if (this.jointDrag) {
      const pt = this.screenToWorld(e.clientX, e.clientY);
      const bodyB = this.engine.bodyAtPoint(pt.x, pt.y, 14);
      if (bodyB && bodyB !== this.jointDrag.bodyA) {
        this.engine.addJoint(
          this.jointDrag.bodyA,
          bodyB,
          this.jointType,
          this.jointDrag.x1,
          this.jointDrag.y1,
          pt.x,
          pt.y
        );
        this.audio.playWeld();
        triggerHaptic(12);
      }
    }

    this._cancelActiveTool();
  }

  _cancelActiveTool() {
    this.engine.tether = null;
    this.jointDrag = null;
    this.cutDrag = null;
    this.emitterActive = null;
  }

  // Called every frame while emitter is held down for continuous water/fire spray
  tickContinuous() {
    if (this.emitterActive && (this.element === 'water' || this.element === 'fire')) {
      this.engine.paintElement(this.emitterActive.x, this.emitterActive.y, this.element, 2);
    }
  }
}
