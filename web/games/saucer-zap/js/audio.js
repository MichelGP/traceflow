// Heavy Plasma Rail-Cannon & Dramatic UFO Invasion Web Audio synth for Saucer Zap.

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class SaucerAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = false;
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.76;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 0.9);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.76, this.ctx.currentTime, 0.02);
    }
  }

  _ok() {
    return this.ctx && this.ctx.state === 'running' && !this.muted;
  }

  // Thunderous twin-layer plasma rail-cannon crack + sub punch!
  playRailgun(hyper = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;

    // 1. Sub kick punch
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(hyper ? 185 : 150, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + (hyper ? 0.2 : 0.13));
    sg.gain.setValueAtTime(hyper ? 0.45 : 0.3, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + (hyper ? 0.22 : 0.14));
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(now);
    sub.stop(now + 0.24);

    // 2. High-energy plasma discharge sweep
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(hyper ? 2200 : 1750, now);
    osc.frequency.exponentialRampToValueAtTime(hyper ? 140 : 185, now + (hyper ? 0.22 : 0.15));
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(hyper ? 5400 : 3800, now);
    lp.frequency.exponentialRampToValueAtTime(420, now + 0.18);
    g.gain.setValueAtTime(hyper ? 0.3 : 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (hyper ? 0.23 : 0.16));
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + 0.24);

    // 3. Crisp snap noise transient
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(hyper ? 3000 : 2200, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(hyper ? 0.26 : 0.16, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      n.connect(hp);
      hp.connect(ng);
      ng.connect(this.bus);
      n.start(now);
      n.stop(now + 0.1);
    }
  }

  playEmpty() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(140, now);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.06);
  }

  playShieldCrack() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [1180, 1680, 880].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.025;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.12);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.15);
    });
  }

  playExplode(streak = 1, kind = 'scout') {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const isBoss = kind === 'mothership';
    const isGolden = kind === 'golden';
    const dur = isBoss ? 0.78 : (kind === 'cruiser' ? 0.46 : 0.34);

    // Deep sub detonation rumble
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isBoss ? 125 : (isGolden ? 210 : 155), now);
    sub.frequency.exponentialRampToValueAtTime(26, now + dur);
    sg.gain.setValueAtTime(isBoss ? 0.65 : 0.45, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(now);
    sub.stop(now + dur + 0.06);

    // Explosive debris roar
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(isBoss ? 2600 : 1500, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(isBoss ? 0.5 : 0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(now);
      n.stop(now + dur + 0.03);
    }

    // Harmonic rising streak chord
    const semi = Math.min(14, streak);
    const base = 392 * Math.pow(2, semi / 12);
    const notes = isBoss || isGolden ? [base, base * 1.25, base * 1.5, base * 2] : [base, base * 1.5];
    notes.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + 0.035 + idx * 0.045;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.24);
    });
  }

  playOverdriveStart() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [330, 440, 554, 659, 880].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;
      const t = now + i * 0.045;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.32);
    });
  }

  playMothershipAlert() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [110, 146, 110].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 620;
      const t = now + i * 0.22;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.26, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.21);
    });
  }

  playWaveClear(perfect = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const seq = perfect ? [523, 659, 784, 1046, 1318, 1568] : [440, 554, 659, 880];
    seq.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.065;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.28);
    });
  }
}
