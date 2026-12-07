// Procedural Web Audio FX for Neon Bastion tower defense.

export class BastionAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.voices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.65;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.ctx.destination);
      s.start(0);
    } catch { /* ignore */ }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.65, this.ctx.currentTime, 0.02);
    }
  }

  _can(dur) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.voices > 18) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 25);
    return true;
  }

  playShot(kind) {
    if (!this._can(0.14)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'pulse') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.08);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    } else if (kind === 'frost') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.12);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    } else if (kind === 'nova') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.13);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else {
      // Prism sniper zap
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.13);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    }
    osc.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playPop(big = false) {
    if (!this._can(0.24)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = big ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(big ? 140 : 480 + Math.random() * 180, now);
    osc.frequency.exponentialRampToValueAtTime(big ? 38 : 220, now + (big ? 0.22 : 0.12));
    g.gain.setValueAtTime(big ? 0.28 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.23 : 0.13));
    osc.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playPlace(upgrade = false) {
    if (!this._can(0.22)) return;
    const now = this.ctx.currentTime;
    const freqs = upgrade ? [440, 660, 880] : [360, 540];
    freqs.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + idx * 0.045);
      g.gain.setValueAtTime(0.16, now + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.14);
      o.connect(g);
      g.connect(this.bus);
      o.start(now + idx * 0.045);
      o.stop(now + idx * 0.045 + 0.15);
    });
  }

  playCoreHit() {
    if (!this._can(0.32)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, now);
    o.frequency.exponentialRampToValueAtTime(55, now + 0.28);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.31);
  }
}
