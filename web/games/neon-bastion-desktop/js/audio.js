// High-impact procedural Web Audio engine for Neon Bastion: Overdrive.
// Heavy sub-bass explosions, rocket whooshes, laser hums, cluster pops,
// escalating Killstreak announcer fanfares, and the earth-shaking NEON NUKE!

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class OverdriveAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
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
      this.master.gain.value = this.muted ? 0 : 0.72;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 1.4);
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

  _can(dur, priority = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    if (!priority && this.voices > 22) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 25);
    return true;
  }

  playShot(kind) {
    if (!this._can(kind === 'plasma' ? 0.25 : 0.18)) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (kind === 'pulse') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.06);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    } else if (kind === 'plasma') {
      // Heavy corridor-locked railgun discharge + sub-bass punch + crackle snap!
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1180, now);
      osc.frequency.exponentialRampToValueAtTime(76, now + 0.24);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(195, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
      sg.gain.setValueAtTime(0.34, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      sub.connect(sg);
      sg.connect(this.bus);
      sub.start(now);
      sub.stop(now + 0.26);
      if (this.noiseBuf) {
        const cr = this.ctx.createBufferSource();
        cr.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(3400, now);
        hp.Q.value = 1.4;
        const cg = this.ctx.createGain();
        cg.gain.setValueAtTime(0.22, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        cr.connect(hp);
        hp.connect(cg);
        cg.connect(this.bus);
        cr.start(now);
        cr.stop(now + 0.15);
      }
    } else if (kind === 'rocket') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.14);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else if (kind === 'grenade') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.14);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else if (kind === 'cryo' || kind === 'emp') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1420, now);
      osc.frequency.exponentialRampToValueAtTime(460, now + 0.15);
      g.gain.setValueAtTime(0.13, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else {
      // Drone laser pew
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1320, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.065);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    }
    osc.connect(g);
    g.connect(this.bus);
    osc.start(now);
    osc.stop(now + (kind === 'plasma' ? 0.24 : 0.18));
  }

  playExplosion(size = 'med') {
    const dur = size === 'huge' ? 0.65 : (size === 'med' ? 0.34 : 0.18);
    if (!this._can(dur, size === 'huge')) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    const startF = size === 'huge' ? 140 : (size === 'med' ? 168 : 230);
    sub.frequency.setValueAtTime(startF, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + dur * 0.88);
    sg.gain.setValueAtTime(size === 'huge' ? 0.65 : (size === 'med' ? 0.35 : 0.19), now);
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
      lp.frequency.setValueAtTime(size === 'huge' ? 2800 : (size === 'med' ? 1850 : 1400), now);
      lp.frequency.exponentialRampToValueAtTime(150, now + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(size === 'huge' ? 0.5 : (size === 'med' ? 0.26 : 0.14), now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(now);
      n.stop(now + dur + 0.02);

      // High-frequency incandescent spark crackle tail on med/huge blasts
      if (size !== 'small') {
        const sp = this.ctx.createBufferSource();
        sp.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(3200, now);
        const spg = this.ctx.createGain();
        spg.gain.setValueAtTime(size === 'huge' ? 0.22 : 0.11, now + 0.02);
        spg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.82);
        sp.connect(hp);
        hp.connect(spg);
        spg.connect(this.bus);
        sp.start(now + 0.015);
        sp.stop(now + dur * 0.85);
      }
    }
  }

  playShieldBreak() {
    if (!this._can(0.2, false)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1760, now);
    o.frequency.exponentialRampToValueAtTime(240, now + 0.16);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.19);
  }

  playStreak(tierIndex) {
    if (!this._can(0.5, true)) return;
    const now = this.ctx.currentTime;
    const base = 330 * Math.pow(2, Math.min(14, tierIndex * 2) / 12);
    const chord = [base, base * 1.25, base * 1.5, base * 2];
    chord.forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = tierIndex >= 4 ? 'sawtooth' : 'triangle';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2800;
      const t = now + i * 0.048;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.17, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.36);
    });
  }

  playNukeReady() {
    if (!this._can(0.6, true)) return;
    const now = this.ctx.currentTime;
    [520, 780, 520, 1040].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const t = now + i * 0.11;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.12);
    });
  }

  playNeonNuke() {
    if (!this._can(1.6, true)) return;
    const now = this.ctx.currentTime;

    // 1. Orbital drop sweep (0 -> 0.28s)
    const sweep = this.ctx.createOscillator();
    const swG = this.ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(1400, now);
    sweep.frequency.exponentialRampToValueAtTime(95, now + 0.28);
    swG.gain.setValueAtTime(0.22, now);
    swG.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    sweep.connect(swG);
    swG.connect(this.bus);
    sweep.start(now);
    sweep.stop(now + 0.31);

    // 2. Massive thermonuclear sub drop (0.26s -> 1.5s)
    const t0 = now + 0.26;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, t0);
    sub.frequency.exponentialRampToValueAtTime(24, t0 + 1.15);
    sg.gain.setValueAtTime(0.75, t0);
    sg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.25);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(t0);
    sub.stop(t0 + 1.28);

    // 3. Roaring plasma shockwave noise
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3600, t0);
      lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.25);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.62, t0);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + 1.3);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(t0);
      n.stop(t0 + 1.32);
    }
  }

  playPlace(upgrade = false) {
    if (!this._can(0.22, true)) return;
    const now = this.ctx.currentTime;
    const freqs = upgrade ? [440, 660, 880, 1100] : [360, 540];
    freqs.forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.04;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(t + 0.15);
    });
  }

  playCoreHit() {
    if (!this._can(0.36, true)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.32);
    g.gain.setValueAtTime(0.3, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.35);
  }
}
