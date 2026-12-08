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
    this.musicEnabled = true;
    this.running = false;
    this.voices = 0;
    this._ambientAcc = 0;
    this._musicTimer = null;
    this._stepIdx = 0;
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
    this._startMusicLoop();
  }

  setRunning(isRunning) {
    this.running = !!isRunning;
  }

  _startMusicLoop() {
    if (this._musicTimer) return;
    // Playful 116 BPM clockwork workshop tune (D-Major / Lydian tinkering groove!)
    // 32 eighth-note steps (4 bars) with marimba lead, warm bassoon bass & gentle steam tick
    const melody = [
      587.33, 0, 739.99, 880.00, 783.99, 0, 739.99, 659.25,
      587.33, 0, 659.25, 739.99, 659.25, 0, 440.00, 0,
      493.88, 0, 587.33, 739.99, 880.00, 0, 987.77, 880.00,
      783.99, 739.99, 659.25, 0, 587.33, 0, 440.00, 0,
    ];
    const harmony = [
      0, 0, 440.00, 0, 0, 0, 440.00, 0,
      0, 0, 493.88, 0, 0, 0, 329.63, 0,
      0, 0, 369.99, 0, 0, 0, 587.33, 0,
      0, 0, 493.88, 0, 0, 0, 369.99, 0,
    ];
    const bass = [
      146.83, 0, 220.00, 0, 146.83, 0, 220.00, 0,
      138.59, 0, 220.00, 0, 110.00, 0, 164.81, 0,
      123.47, 0, 185.00, 0, 196.00, 0, 246.94, 0,
      164.81, 0, 220.00, 0, 146.83, 0, 220.00, 0,
    ];

    this._musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.musicEnabled) return;
      const now = this.ctx.currentTime + 0.02;
      const idx = this._stepIdx % 32;
      this._stepIdx++;

      const mFreq = melody[idx];
      if (mFreq > 0) {
        const o = this.ctx.createOscillator();
        const o2 = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        o2.type = 'triangle';
        o.frequency.setValueAtTime(mFreq, now);
        o2.frequency.setValueAtTime(mFreq * 2, now);
        const vol = this.running ? 0.055 : 0.04;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(vol, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
        const g2 = this.ctx.createGain();
        g2.gain.value = 0.22;
        o.connect(g);
        o2.connect(g2); g2.connect(g);
        g.connect(this.bus);
        o.start(now); o2.start(now);
        o.stop(now + 0.26); o2.stop(now + 0.26);
      }

      const hFreq = harmony[idx];
      if (hFreq > 0 && this.running) {
        const ho = this.ctx.createOscillator();
        const hg = this.ctx.createGain();
        ho.type = 'triangle';
        ho.frequency.setValueAtTime(hFreq, now);
        hg.gain.setValueAtTime(0.025, now);
        hg.gain.exponentialRampToValueAtTime(0.0008, now + 0.2);
        ho.connect(hg); hg.connect(this.bus);
        ho.start(now); ho.stop(now + 0.22);
      }

      const bFreq = bass[idx];
      if (bFreq > 0) {
        const bo = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const bg = this.ctx.createGain();
        bo.type = 'triangle';
        bo.frequency.setValueAtTime(bFreq, now);
        lp.type = 'lowpass';
        lp.frequency.value = this.running ? 520 : 380;
        bg.gain.setValueAtTime(this.running ? 0.085 : 0.055, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        bo.connect(lp); lp.connect(bg); bg.connect(this.bus);
        bo.start(now); bo.stop(now + 0.28);
      }

      // Light clockwork brass tick & steam brush when machine is IGNITED!
      if (this.running && this.noiseBuf && (idx % 2 === 1)) {
        const n = this.ctx.createBufferSource();
        n.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = idx % 4 === 3 ? 4200 : 6500;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(idx % 4 === 3 ? 0.028 : 0.014, now);
        ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
        n.connect(hp); hp.connect(ng); ng.connect(this.bus);
        n.start(now); n.stop(now + 0.065);
      }
    }, 258);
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

  playPipeBurst() {
    if (!this._can(0.48, true)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(340, now);
    o.frequency.exponentialRampToValueAtTime(65, now + 0.22);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.28);
    this.playHiss(0.42, 0.28);
  }

  playIceFreeze() {
    if (!this._can(0.28)) return;
    const now = this.ctx.currentTime;
    [1320, 1760, 2349].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      const t = now + idx * 0.035;
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.2);
    });
  }

  playIceShatter() {
    if (!this._can(0.35, true)) return;
    const now = this.ctx.currentTime;
    [2400, 1850, 3100, 1450].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.025;
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.14);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(t + 0.17);
    });
    this.playHiss(0.18, 0.16);
  }

  playElectricZap() {
    if (!this._can(0.36, true)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1680, now);
    o.frequency.setValueAtTime(520, now + 0.05);
    o.frequency.setValueAtTime(2100, now + 0.1);
    o.frequency.exponentialRampToValueAtTime(180, now + 0.28);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.32);
  }

  playBackdraft() {
    if (!this._can(0.5, true)) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.42);
    sg.gain.setValueAtTime(0.42, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    sub.connect(sg); sg.connect(this.bus);
    sub.start(now); sub.stop(now + 0.46);
    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(740, now);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.42);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.34, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      n.connect(bp); bp.connect(ng); ng.connect(this.bus);
      n.start(now); n.stop(now + 0.46);
    }
  }

  playTarClog() {
    if (!this._can(0.24)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, now);
    o.frequency.exponentialRampToValueAtTime(75, now + 0.16);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.2);
  }

  playThermalShock() {
    if (!this._can(0.42, true)) return;
    this.playIceShatter();
    this.playHiss(0.38, 0.26);
  }

  playBeltPop() {
    if (!this._can(0.14)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(240, now);
    o.frequency.exponentialRampToValueAtTime(680, now + 0.08);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(now + 0.11);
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
