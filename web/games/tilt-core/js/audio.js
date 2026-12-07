// Tactile metallic marble & synth labyrinth Web Audio engine for Tilt Core.

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

export class TiltAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.lastClank = 0;
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.ctx.destination);
    }
    unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    }
  }

  _ok() {
    return this.ctx && this.ctx.state === 'running' && !this.muted;
  }

  playClank(intensity = 0.5) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClank < 0.045) return;
    this.lastClank = now;
    const gain = Math.min(0.26, Math.max(0.05, intensity * 0.24));
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220 + intensity * 280, now);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.075);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    o.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + 0.09);
  }

  playBumper() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(320, now);
    o.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    o.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + 0.16);
  }

  playShard(idx = 0) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const f = SCALE[idx % SCALE.length];
    [f, f * 1.5].forEach((freq, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      const t = now + i * 0.035;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 0.26);
    });
  }

  playSwitch() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [440, 660, 880].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.04;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 0.18);
    });
  }

  playPitFall() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    o.frequency.setValueAtTime(420, now);
    o.frequency.exponentialRampToValueAtTime(62, now + 0.42);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + 0.46);
  }

  playWarpClear() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + i * 0.06;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 0.3);
    });
  }
}
