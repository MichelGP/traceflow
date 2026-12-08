// Procedural Web Audio engine for Boilerworks (Phone & Desktop Editions).
// Fire crackles, bubbling boilers, rhythmic pump chugs, conveyor clicks,
// steam hisses, liquid splashes, blowout whistles, and contract chimes!

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class BoilerAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.voices = 0;
    this._ambientAcc = 0;
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 5;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.65;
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
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.65, this.ctx.currentTime, 0.02);
    }
  }

  _can(dur, priority = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    if (!priority && this.voices > 16) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 25);
    return true;
  }

  playPlace(kind = 'pipe') {
    if (!this._can(0.12)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = kind === 'pipe' || kind === 'belt' ? 'triangle' : 'sine';
    const f0 = kind === 'burner' ? 210 : (kind === 'boiler' ? 290 : (kind === 'belt' ? 380 : 440));
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.38, now + 0.07);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.1);
  }

  playErase() {
    if (!this._can(0.1)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(340, now);
    o.frequency.exponentialRampToValueAtTime(140, now + 0.075);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.09);
  }

  playIgnite(running) {
    if (!this._can(0.28, true)) return;
    const now = this.ctx.currentTime;
    if (running) {
      // Gas burner whoosh + ignition click
      if (this.noiseBuf) {
        const n = this.ctx.createBufferSource();
        n.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900, now);
        bp.frequency.exponentialRampToValueAtTime(320, now + 0.24);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.26, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        n.connect(bp); bp.connect(g); g.connect(this.bus);
        n.start(now); n.stop(now + 0.27);
      }
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(260, now);
      o.frequency.exponentialRampToValueAtTime(520, now + 0.12);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      o.connect(g); g.connect(this.bus);
      o.start(now); o.stop(now + 0.15);
    } else {
      // Steam shutoff hiss
      this.playHiss(0.18, 0.16);
    }
  }

  playBubble() {
    if (!this._can(0.1)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    const base = 260 + Math.random() * 240;
    o.frequency.setValueAtTime(base, now);
    o.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.065);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.08);
  }

  playSplash() {
    if (!this._can(0.14)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(480, now);
    o.frequency.exponentialRampToValueAtTime(920, now + 0.05);
    o.frequency.exponentialRampToValueAtTime(280, now + 0.11);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.13);
  }

  playHiss(dur = 0.28, gain = 0.22) {
    if (!this.noiseBuf || !this._can(dur)) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    n.connect(hp); hp.connect(g); g.connect(this.bus);
    n.start(now); n.stop(now + dur + 0.02);
  }

  playCoalBoost() {
    if (!this._can(0.22)) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(680, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      n.connect(bp); bp.connect(g); g.connect(this.bus);
      n.start(now); n.stop(now + 0.21);
    }
  }

  playBlowout() {
    if (!this._can(0.55, true)) return;
    const now = this.ctx.currentTime;
    // Kettle whistle -> cork POP + steam roar!
    const w = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    w.type = 'sine';
    w.frequency.setValueAtTime(1180, now);
    w.frequency.exponentialRampToValueAtTime(1640, now + 0.14);
    wg.gain.setValueAtTime(0.16, now);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    w.connect(wg); wg.connect(this.bus);
    w.start(now); w.stop(now + 0.17);

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(190, now + 0.12);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.42);
    sg.gain.setValueAtTime(0.38, now + 0.12);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    sub.connect(sg); sg.connect(this.bus);
    sub.start(now + 0.12); sub.stop(now + 0.48);

    this.playHiss(0.45, 0.3);
  }

  playDiscovery() {
    if (!this._can(0.45, true)) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.06;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.28);
    });
  }

  playContractComplete() {
    if (!this._can(0.7, true)) return;
    const now = this.ctx.currentTime;
    [392, 493.88, 587.33, 783.99, 987.77].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.075;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.36);
    });
  }

  // Soft rhythmic ambient machine pulse while running (called from game loop)
  tickAmbient(dt, { boiling = 0, pumps = 0, belts = 0, fire = 0 }) {
    this._ambientAcc += dt;
    if (this._ambientAcc < 0.22) return;
    this._ambientAcc = 0;
    if (boiling > 0 && Math.random() < 0.6) this.playBubble();
    if (pumps > 0 && Math.random() < 0.45 && this._can(0.09)) {
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(115, now);
      o.frequency.exponentialRampToValueAtTime(68, now + 0.07);
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      o.connect(g); g.connect(this.bus);
      o.start(now); o.stop(now + 0.09);
    }
    if (belts > 0 && Math.random() < 0.3 && this._can(0.05)) {
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(210, now);
      g.gain.setValueAtTime(0.018, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      o.connect(g); g.connect(this.bus);
      o.start(now); o.stop(now + 0.035);
    }
    if (fire > 0 && Math.random() < 0.32) {
      this.playHiss(0.07, 0.03);
    }
  }
}
