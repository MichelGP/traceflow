// Click-Free Procedural NOC / Observability Audio Engine for Alloy Ops.
// Subtle tactile config-switch clicks, pager warning pings, critical OOM/storm alerts,
// and crisp incident-resolved chords using smooth zero-cross envelopes.

import { unlockIOSAudio } from '../../../js/ios-audio.js';

export class AlloyAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this._lastAlertMs = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.36;
      this.master.connect(this.ctx.destination);
    }
    unlockIOSAudio(this.ctx);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.master.gain.value, t);
      this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.36, t + 0.04);
    }
  }

  _env(gainNode, t, peak, attack, dur) {
    const a = Math.max(0.005, attack);
    const tail = Math.min(0.015, Math.max(0.005, dur * 0.14));
    const end = t + Math.max(a + tail + 0.01, dur);
    gainNode.gain.setValueAtTime(0, t);
    gainNode.gain.linearRampToValueAtTime(peak, t + a);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0005, peak * 0.018), end - tail);
    gainNode.gain.linearRampToValueAtTime(0, end);
    return end;
  }

  _tone(freq, type, peak, dur, endFreq = null, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur * 0.9);
    const end = this._env(g, t, peak, 0.006, dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(end + 0.01);
  }

  playToggle(on = true) {
    this._tone(on ? 540 : 390, 'triangle', 0.16, 0.08, on ? 720 : 310);
  }

  playSelect() {
    this._tone(460, 'sine', 0.11, 0.06, 560);
  }

  playAlert(level = 'warn') {
    const now = performance.now();
    if (now - this._lastAlertMs < 1800) return;
    this._lastAlertMs = now;
    if (level === 'crit') {
      this._tone(680, 'triangle', 0.22, 0.11, 520, 0);
      this._tone(680, 'triangle', 0.22, 0.13, 440, 0.13);
    } else {
      this._tone(580, 'sine', 0.14, 0.12, 620, 0);
    }
  }

  playResolved() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, 'triangle', 0.18, 0.22, null, i * 0.085);
    });
  }

  playPagedOut() {
    [420, 350, 260].forEach((f, i) => {
      this._tone(f, 'sawtooth', 0.14, 0.22, f * 0.85, i * 0.14);
    });
  }
}
