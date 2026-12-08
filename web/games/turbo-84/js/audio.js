// Click-free Procedural 80's Synthwave Driving Soundtrack & Engine Audio for Turbo 84.
// 124 BPM OutRun bassline, gated-reverb snare, lush retro synth chords, arpeggio lead,
// live RPM engine purr, nitro afterburner roar, near-miss chimes, crash crunch & checkpoint fanfare!

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class TurboAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.driving = false;
    this.nitroActive = false;

    // Continuous smooth engine synth
    this.engOsc1 = null;
    this.engOsc2 = null;
    this.engFilter = null;
    this.engGain = null;

    this._musicTimer = null;
    this._step = 0;
    this._lastPlay = Object.create(null);
    attachAudioUnlock(() => this.unlock());
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 8;
      comp.attack.value = 0.005;
      comp.release.value = 0.12;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 1.4);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // Smooth persistent engine oscillator (stays silent at 0 when not driving)
      this.engOsc1 = this.ctx.createOscillator();
      this.engOsc2 = this.ctx.createOscillator();
      this.engFilter = this.ctx.createBiquadFilter();
      this.engGain = this.ctx.createGain();
      this.engOsc1.type = 'sawtooth';
      this.engOsc2.type = 'triangle';
      this.engOsc1.frequency.value = 55;
      this.engOsc2.frequency.value = 110;
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 260;
      this.engGain.gain.value = 0;
      this.engOsc1.connect(this.engFilter);
      this.engOsc2.connect(this.engFilter);
      this.engFilter.connect(this.engGain);
      this.engGain.connect(this.bus);
      this.engOsc1.start();
      this.engOsc2.start();
    }
    unlockIOSAudio(this.ctx);
    this._startSynthwaveLoop();
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.025);
    }
  }

  setDriving(active) {
    this.driving = !!active;
    if (!active && this.engGain && this.ctx) {
      this.engGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
    }
  }

  updateEngine(speedRatio, drifting, nitro) {
    this.nitroActive = !!nitro;
    if (!this.ctx || this.ctx.state !== 'running' || !this.engGain) return;
    const now = this.ctx.currentTime;
    if (!this.driving || this.muted) {
      this.engGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const rpm = 52 + speedRatio * 145 + (nitro ? 42 : 0);
    this.engOsc1.frequency.setTargetAtTime(rpm, now, 0.04);
    this.engOsc2.frequency.setTargetAtTime(rpm * 1.5, now, 0.04);
    this.engFilter.frequency.setTargetAtTime(220 + speedRatio * 560 + (nitro ? 380 : 0), now, 0.05);
    this.engGain.gain.setTargetAtTime(0.032 + speedRatio * 0.038 + (nitro ? 0.024 : 0), now, 0.05);

    if (drifting && speedRatio > 0.45 && this._cooldown('drift', 110)) {
      this._playNoiseBurst(0.11, 1800, 0.032, 'bandpass');
    }
  }

  _cooldown(key, minMs) {
    const nowMs = performance.now();
    if (nowMs - (this._lastPlay[key] || 0) < minMs) return false;
    this._lastPlay[key] = nowMs;
    return true;
  }

  _env(param, now, startT, attack, peak, endT) {
    const safeAtk = Math.max(0.004, attack);
    const peakT = startT + safeAtk;
    const tailT = Math.max(peakT + 0.014, endT);
    param.setValueAtTime(0, now);
    param.setValueAtTime(0.0001, startT > now ? startT : now);
    param.linearRampToValueAtTime(peak, peakT);
    param.exponentialRampToValueAtTime(0.0008, tailT);
    param.linearRampToValueAtTime(0, tailT + 0.008);
    return tailT + 0.014;
  }

  _playNoiseBurst(dur, freq, peak, filterType = 'lowpass') {
    if (!this.ctx || !this.noiseBuf || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, now);
    const g = this.ctx.createGain();
    const stopT = this._env(g.gain, now, now, 0.006, peak, now + dur);
    n.connect(f); f.connect(g); g.connect(this.bus);
    const maxOff = Math.max(0, this.noiseBuf.duration - dur - 0.05);
    n.start(now, Math.random() * maxOff);
    n.stop(stopT);
  }

  // Driving 124 BPM 80's OutRun Synthwave Soundtrack (A-minor -> F -> C -> G!)
  _startSynthwaveLoop() {
    if (this._musicTimer) return;
    // 16th-note step = 121ms (~124 BPM)
    const bassRoots = [
      110.00, 110.00, 110.00, 110.00, // Am
      87.31,  87.31,  87.31,  87.31,  // F
      130.81, 130.81, 130.81, 130.81, // C
      98.00,  98.00,  98.00,  98.00,  // G
    ];
    const arpPatterns = [
      [440.00, 523.25, 659.25, 880.00, 659.25, 523.25, 659.25, 783.99], // Am7
      [349.23, 440.00, 523.25, 698.46, 523.25, 440.00, 523.25, 659.25], // Fmaj7
      [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 783.99, 987.77], // Cmaj7
      [392.00, 493.88, 587.33, 783.99, 587.33, 493.88, 587.33, 659.25], // G6
    ];

    this._musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      const now = this.ctx.currentTime + 0.015;
      const step = this._step % 64;
      this._step++;
      const bar = Math.floor(step / 16); // 0..3
      const beatStep = step % 16;

      // 1. Pulsing 8th-note Juno Analog Bassline
      if (step % 2 === 0) {
        const root = bassRoots[Math.floor(step / 4) % 16];
        const oct = (step % 4 === 2) ? 2 : 1;
        const o = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(root * oct * 0.5, now);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(this.driving ? 640 : 380, now);
        lp.frequency.exponentialRampToValueAtTime(160, now + 0.16);
        const vol = this.driving ? 0.11 : 0.055;
        const stopT = this._env(g.gain, now, now, 0.005, vol, now + 0.18);
        o.connect(lp); lp.connect(g); g.connect(this.bus);
        o.start(now); o.stop(stopT);
      }

      // 2. Classic 80's Four-on-the-Floor Kick + Gated Reverb Snare (when driving!)
      if (this.driving) {
        if (beatStep % 4 === 0) {
          const k = this.ctx.createOscillator();
          const kg = this.ctx.createGain();
          k.type = 'sine';
          k.frequency.setValueAtTime(135, now);
          k.frequency.exponentialRampToValueAtTime(42, now + 0.11);
          const kStop = this._env(kg.gain, now, now, 0.004, 0.22, now + 0.14);
          k.connect(kg); kg.connect(this.bus);
          k.start(now); k.stop(kStop);
        }
        if (beatStep === 4 || beatStep === 12) {
          // Gated 80's snare punch!
          this._playNoiseBurst(0.14, 2400, 0.11, 'bandpass');
          const sn = this.ctx.createOscillator();
          const sng = this.ctx.createGain();
          sn.type = 'triangle';
          sn.frequency.setValueAtTime(210, now);
          sn.frequency.exponentialRampToValueAtTime(110, now + 0.07);
          const snStop = this._env(sng.gain, now, now, 0.004, 0.09, now + 0.08);
          sn.connect(sng); sng.connect(this.bus);
          sn.start(now); sn.stop(snStop);
        }
        if (beatStep % 2 === 1) {
          this._playNoiseBurst(0.035, 7200, 0.022, 'highpass');
        }
      }

      // 3. Shimmering 80's Synthwave Arpeggio Lead
      if (step % 2 === 0) {
        const arp = arpPatterns[bar];
        const freq = arp[(step / 2) % arp.length] * (this.nitroActive ? 1.5 : 1);
        const o = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, now);
        lp.type = 'lowpass';
        lp.frequency.value = this.nitroActive ? 3400 : 2200;
        const vol = this.driving ? 0.05 : 0.028;
        const stopT = this._env(g.gain, now, now, 0.006, vol, now + 0.19);
        o.connect(lp); lp.connect(g); g.connect(this.bus);
        o.start(now); o.stop(stopT);
      }
    }, 121);
  }

  playNearMiss(combo = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('near', 65)) return;
    const now = this.ctx.currentTime;
    const base = 523.25 * Math.pow(2, Math.min(12, combo - 1) / 12);
    [base, base * 1.5].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      const t = now + idx * 0.04;
      o.frequency.setValueAtTime(f, t);
      const stopT = this._env(g.gain, now, t, 0.005, 0.14, t + 0.16);
      o.connect(g); g.connect(this.bus);
      o.start(t); o.stop(stopT);
    });
  }

  playBoostPad() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('boost', 140)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(280, now);
    o.frequency.exponentialRampToValueAtTime(1120, now + 0.24);
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const stopT = this._env(g.gain, now, now, 0.008, 0.16, now + 0.28);
    o.connect(lp); lp.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  playNitroIgnite() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('nitro', 220)) return;
    this._playNoiseBurst(0.32, 1600, 0.22, 'bandpass');
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, now);
    o.frequency.exponentialRampToValueAtTime(640, now + 0.22);
    const stopT = this._env(g.gain, now, now, 0.008, 0.18, now + 0.26);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  playCrash() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('crash', 160)) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(155, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.34);
    const subStop = this._env(sg.gain, now, now, 0.006, 0.44, now + 0.36);
    sub.connect(sg); sg.connect(this.bus);
    sub.start(now); sub.stop(subStop);
    this._playNoiseBurst(0.34, 1500, 0.34, 'lowpass');
  }

  playCheckpoint() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      const o = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const t = now + idx * 0.065;
      o.frequency.setValueAtTime(f, t);
      const stopT = this._env(g.gain, now, t, 0.006, 0.15, t + 0.26);
      o.connect(lp); lp.connect(g); g.connect(this.bus);
      o.start(t); o.stop(stopT);
    });
  }

  playLowTimeBeep() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(880, now);
    const stopT = this._env(g.gain, now, now, 0.005, 0.1, now + 0.09);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }
}
