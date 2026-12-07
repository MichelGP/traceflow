// Neon Pinball v2 — Procedural Web Audio Pinball Soundboard with Global iOS Unlock.

import { unlockIOSAudio } from '../../../js/ios-audio.js';

export class PinballAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    unlockIOSAudio(this.ctx);
  }

  _tone(f0, f1, dur, type = 'triangle', peak = 0.14, delay = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  flipper() {
    this._tone(175, 72, 0.05, 'square', 0.12);
    this._tone(520, 260, 0.03, 'triangle', 0.07);
  }

  launch(power = 0.8) {
    this._tone(120, 420 + power * 280, 0.18, 'sawtooth', 0.13);
    this._tone(240, 680, 0.12, 'triangle', 0.09, 0.03);
  }

  bumper(combo = 1) {
    const pitch = Math.min(2.1, 1 + (combo - 1) * 0.07);
    this._tone(240 * pitch, 90, 0.09, 'triangle', 0.17);
    this._tone(520 * pitch, 820 * pitch, 0.08, 'sine', 0.11, 0.005);
  }

  slingshot() {
    this._tone(340, 140, 0.08, 'sawtooth', 0.13);
    this._tone(720, 390, 0.055, 'square', 0.07);
  }

  ramp(combo = 1) {
    const base = 360 * Math.pow(1.12, Math.min(8, combo - 1));
    this._tone(base, base * 1.9, 0.24, 'sawtooth', 0.1);
    this._tone(base * 1.5, base * 2.4, 0.2, 'triangle', 0.11, 0.06);
  }

  jackpot() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, i) => {
      this._tone(n, n * 1.02, 0.22, 'sawtooth', 0.11, i * 0.05);
    });
  }

  skillShot() {
    [659.25, 880, 1318.5].forEach((n, i) => this._tone(n, n, 0.18, 'triangle', 0.14, i * 0.055));
  }

  target(bankDone = false) {
    this._tone(620, 940, 0.09, 'triangle', 0.13);
    if (bankDone) {
      [523.25, 659.25, 783.99, 1046.5].forEach((n, i) => {
        this._tone(n, n * 1.01, 0.16, 'triangle', 0.13, i * 0.055);
      });
    }
  }

  rollover(allLit = false) {
    this._tone(780, 1080, 0.07, 'sine', 0.1);
    if (allLit) {
      [587.33, 739.99, 880, 1174.66].forEach((n, i) => {
        this._tone(n, n, 0.18, 'triangle', 0.14, i * 0.05);
      });
    }
  }

  spinnerTick() {
    this._tone(1120, 840, 0.025, 'square', 0.05);
  }

  kickback() {
    this._tone(160, 920, 0.2, 'sawtooth', 0.15);
    this._tone(480, 1180, 0.16, 'triangle', 0.11, 0.02);
  }

  multiball() {
    [330, 440, 554.37, 659.25, 880, 1108.73].forEach((n, i) => {
      this._tone(n, n * 1.04, 0.22, 'sawtooth', 0.11, i * 0.065);
    });
  }

  ballSave() {
    this._tone(440, 880, 0.16, 'triangle', 0.14);
    this._tone(659.25, 1318.5, 0.18, 'sine', 0.11, 0.07);
  }

  nudge() { this._tone(95, 48, 0.09, 'triangle', 0.15); }
  tilt() {
    this._tone(180, 95, 0.35, 'sawtooth', 0.16);
    this._tone(120, 62, 0.38, 'square', 0.12, 0.08);
  }
  drain() {
    this._tone(310, 110, 0.28, 'sawtooth', 0.12);
    this._tone(210, 72, 0.32, 'triangle', 0.11, 0.12);
  }
}
