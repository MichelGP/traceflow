// Cyber Chess — Procedural Web Audio Synthesizer with Global iOS Mute-Switch Unlock.

import { unlockIOSAudio } from '../../../js/ios-audio.js';

export class ChessAudio {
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

  _tone(freq, endFreq, dur, type = 'triangle', gainPeak = 0.14, delay = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + dur);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  select() {
    this._tone(680, 920, 0.055, 'sine', 0.07);
  }

  move() {
    this._tone(210, 95, 0.075, 'triangle', 0.16);
    this._tone(540, 420, 0.045, 'sine', 0.06, 0.01);
  }

  capture() {
    this._tone(160, 52, 0.13, 'sawtooth', 0.16);
    this._tone(480, 190, 0.09, 'square', 0.09, 0.012);
    this._tone(880, 320, 0.06, 'triangle', 0.07, 0.02);
  }

  castle() {
    this._tone(230, 120, 0.065, 'triangle', 0.14);
    this._tone(340, 175, 0.075, 'triangle', 0.15, 0.075);
  }

  check() {
    this._tone(520, 740, 0.12, 'sawtooth', 0.11);
    this._tone(740, 520, 0.14, 'sawtooth', 0.1, 0.11);
  }

  win() {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((n, i) => this._tone(n, n, 0.22, 'triangle', 0.12, i * 0.075));
  }

  lose() {
    const notes = [392, 349.23, 293.66, 220];
    notes.forEach((n, i) => this._tone(n, n * 0.96, 0.24, 'sawtooth', 0.08, i * 0.09));
  }

  draw() {
    this._tone(440, 440, 0.2, 'sine', 0.09, 0);
    this._tone(554.37, 554.37, 0.24, 'sine', 0.08, 0.09);
  }

  tick() {
    this._tone(960, 760, 0.035, 'square', 0.05);
  }
}
