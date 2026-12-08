// Procedural Web Audio engine for Mobile Neon Bastion (Overdrive-aligned + Global iOS Unlock).

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class BastionAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.voices = 0;
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 6;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 1.2);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    }
  }

  _can(dur, priority = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    if (!priority && this.voices > 18) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 25);
    return true;
  }

  playShot(kind) {
    if (!this._can(kind === 'plasma' ? 0.24 : 0.16)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'pulse') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.06);
      g.gain.setValueAtTime(0.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    } else if (kind === 'plasma') {
      // Heavy corridor-locked railgun crack + sub-thump + electric snap!
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1140, now);
      osc.frequency.exponentialRampToValueAtTime(78, now + 0.23);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(185, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.22);
      sg.gain.setValueAtTime(0.3, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      sub.connect(sg);
      sg.connect(this.bus);
      sub.start(now);
      sub.stop(now + 0.24);
      if (this.noiseBuf) {
        const cr = this.ctx.createBufferSource();
        cr.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3300, now);
        const cg = this.ctx.createGain();
        cg.gain.setValueAtTime(0.18, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        cr.connect(bp);
        bp.connect(cg);
        cg.connect(this.bus);
        cr.start(now);
        cr.stop(now + 0.14);
      }
    } else if (kind === 'rocket') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(600, now + 0.13);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else if (kind === 'grenade') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.13);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === 'cryo' || kind === 'emp') {
      // Crystalline frost shimmer + chill drop
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1380, now);
      osc.frequency.exponentialRampToValueAtTime(460, now + 0.14);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1280, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.06);
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    }
    osc.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + (kind === 'plasma' ? 0.23 : 0.17));
  }

  playExplosion(size = 'med') {
    const dur = size === 'huge' ? 0.58 : (size === 'med' ? 0.3 : 0.17);
    if (!this._can(dur, size === 'huge')) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(size === 'huge' ? 138 : (size === 'med' ? 164 : 225), now);
    sub.frequency.exponentialRampToValueAtTime(26, now + dur * 0.86);
    sg.gain.setValueAtTime(size === 'huge' ? 0.58 : (size === 'med' ? 0.31 : 0.17), now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(now);
    sub.stop(now + dur + 0.02);

    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(size === 'huge' ? 2500 : 1650, now);
      lp.frequency.exponentialRampToValueAtTime(150, now + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(size === 'huge' ? 0.45 : (size === 'med' ? 0.23 : 0.13), now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(now);
      n.stop(now + dur + 0.02);

      if (size !== 'small') {
        const sp = this.ctx.createBufferSource();
        sp.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(3000, now);
        const spg = this.ctx.createGain();
        spg.gain.setValueAtTime(size === 'huge' ? 0.19 : 0.1, now + 0.015);
        spg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.8);
        sp.connect(hp);
        hp.connect(spg);
        spg.connect(this.bus);
        sp.start(now + 0.015);
        sp.stop(now + dur * 0.82);
      }
    }
  }

  playShieldBreak() {
    if (!this._can(0.18, false)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1700, now);
    o.frequency.exponentialRampToValueAtTime(250, now + 0.15);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.17);
  }

  playStreak(tierIndex) {
    if (!this._can(0.45, true)) return;
    const now = this.ctx.currentTime;
    const base = 330 * Math.pow(2, Math.min(14, tierIndex * 2) / 12);
    [base, base * 1.25, base * 1.5, base * 2].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = tierIndex >= 4 ? 'sawtooth' : 'triangle';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const t = now + i * 0.045;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.32);
    });
  }

  playNukeReady() {
    if (!this._can(0.55, true)) return;
    const now = this.ctx.currentTime;
    [520, 780, 520, 1040].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      const t = now + i * 0.1;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.1);
    });
  }

  playNeonNuke() {
    if (!this._can(1.4, true)) return;
    const now = this.ctx.currentTime;
    const sweep = this.ctx.createOscillator();
    const swG = this.ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(1350, now);
    sweep.frequency.exponentialRampToValueAtTime(95, now + 0.25);
    swG.gain.setValueAtTime(0.2, now);
    swG.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    sweep.connect(swG);
    swG.connect(this.bus);
    sweep.start(now);
    sweep.stop(now + 0.28);

    const t0 = now + 0.24;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(112, t0);
    sub.frequency.exponentialRampToValueAtTime(24, t0 + 1.05);
    sg.gain.setValueAtTime(0.68, t0);
    sg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.15);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(t0);
    sub.stop(t0 + 1.18);

    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3200, t0);
      lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.1);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.55, t0);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + 1.15);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(t0);
      n.stop(t0 + 1.18);
    }
  }

  playPlace(upgrade = false) {
    if (!this._can(0.2, true)) return;
    const now = this.ctx.currentTime;
    const freqs = upgrade ? [440, 660, 880] : [360, 540];
    freqs.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.04;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.14);
    });
  }

  playCoreHit() {
    if (!this._can(0.32, true)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.3);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.33);
  }
}
