// Procedural retro-laser & UFO synth Web Audio engine for Saucer Zap.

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
      comp.threshold.value = -12;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 0.45);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  _ok() {
    return this.ctx && this.ctx.state === 'running' && !this.muted;
  }

  playLaser() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.14);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3600, now);
    lp.frequency.exponentialRampToValueAtTime(520, now + 0.14);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playEmpty() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(150, now);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.07);
  }

  playShieldCrack() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [980, 1420].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.03);
      o.frequency.exponentialRampToValueAtTime(f * 0.5, now + i * 0.03 + 0.12);
      g.gain.setValueAtTime(0.22, now + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.14);
      o.connect(g);
      g.connect(this.bus);
      o.start(now + i * 0.03);
      o.stop(now + i * 0.03 + 0.15);
    });
  }

  playExplode(streak = 1, golden = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;

    // Punchy sub explosion
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(golden ? 220 : 165, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.34);
    sg.gain.setValueAtTime(0.46, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(now);
    sub.stop(now + 0.4);

    // Filtered noise burst
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1200, now);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.32);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.bus);
      n.start(now);
      n.stop(now + 0.36);
    }

    // Streak reward chime
    const base = 440 * Math.pow(2, Math.min(12, streak) / 12);
    const notes = golden ? [base, base * 1.25, base * 1.5, base * 2] : [base, base * 1.25];
    notes.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + 0.04 + idx * 0.055;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.24);
    });
  }

  playLaunch(golden = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(golden ? 680 : 380, now);
    o.frequency.exponentialRampToValueAtTime(golden ? 1040 : 540, now + 0.24);
    lfo.frequency.value = 18;
    lfoG.gain.value = 42;
    lfo.connect(lfoG);
    lfoG.connect(o.frequency);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    lfo.start(now);
    o.stop(now + 0.28);
    lfo.stop(now + 0.28);
  }

  playHound(happy = true) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const seq = happy ? [523, 659, 784, 1046] : [420, 340, 420, 310];
    seq.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = happy ? 'triangle' : 'square';
      const t = now + i * 0.085;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(happy ? 0.16 : 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.13);
    });
  }

  playRoundClear(perfect = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const seq = perfect ? [523, 659, 784, 1046, 1318, 1568] : [440, 554, 659, 880];
    seq.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.075;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.3);
    });
  }
}
