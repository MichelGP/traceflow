// Ship Battle — Procedural Sci-Fi Radar & Plasma Sound Synthesizer (iOS-Safe)

import { attachAudioUnlock, unlockIOSAudio } from '../../../js/ios-audio.js';

export class ShipAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx) unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  _ready() {
    if (this.muted) return false;
    this.unlock();
    return Boolean(this.ctx && this.ctx.state !== 'closed');
  }

  _tone(freq, endFreq, dur, type = 'sine', gainVal = 0.14, delay = 0) {
    if (!this._ready()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gainVal, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(dur, gainVal = 0.14, filterFreq = 900, delay = 0) {
    if (!this._ready()) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(filterFreq, t0);
    flt.Q.value = 1.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(this.ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  select() {
    this._tone(620, 880, 0.06, 'triangle', 0.08);
  }

  deploy() {
    this._tone(330, 520, 0.12, 'triangle', 0.11, 0);
    this._tone(520, 780, 0.14, 'triangle', 0.11, 0.08);
    this._tone(780, 1040, 0.18, 'sine', 0.1, 0.17);
  }

  torpedo() {
    this._tone(960, 220, 0.16, 'sawtooth', 0.08);
  }

  miss() {
    // Deep space sonar void ping
    this._tone(420, 240, 0.22, 'sine', 0.09);
    this._tone(190, 140, 0.16, 'triangle', 0.05, 0.08);
  }

  hit() {
    // Crisp plasma detonation
    this._noise(0.22, 0.18, 720);
    this._tone(210, 54, 0.24, 'sawtooth', 0.15);
    this._tone(880, 1320, 0.09, 'sine', 0.07, 0.04);
  }

  sunk() {
    // Cascading starship hull breakup
    this._noise(0.36, 0.22, 520, 0);
    this._tone(180, 38, 0.42, 'sawtooth', 0.18, 0);
    this._noise(0.28, 0.16, 980, 0.14);
    this._tone(360, 720, 0.14, 'triangle', 0.1, 0.2);
    this._tone(540, 1080, 0.18, 'triangle', 0.1, 0.3);
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this._tone(f, f * 1.01, 0.24, 'triangle', 0.11, i * 0.11));
  }

  lose() {
    const notes = [440, 392, 349.23, 261.63];
    notes.forEach((f, i) => this._tone(f, f * 0.96, 0.28, 'sawtooth', 0.09, i * 0.14));
  }
}
