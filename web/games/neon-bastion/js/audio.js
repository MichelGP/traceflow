// Click-free procedural Web Audio engine for Mobile Neon Bastion (Overdrive-aligned + Global iOS Unlock).
// Smooth attack/zero-tail envelopes, warm low-pass filtering, per-sound cooldowns & pitch jitter.

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export class BastionAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.voices = 0;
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
      this.master.gain.value = this.muted ? 0 : 0.7;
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
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    }
  }

  _cooldown(key, minMs) {
    const nowMs = performance.now();
    const prev = this._lastPlay[key] || 0;
    if (nowMs - prev < minMs) return false;
    this._lastPlay[key] = nowMs;
    return true;
  }

  _can(dur, priority = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return false;
    if (!priority && this.voices > 14) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 30);
    return true;
  }

  _env(param, now, startT, attack, peak, endT) {
    const safeAtk = Math.max(0.004, attack);
    const peakT = startT + safeAtk;
    const tailT = Math.max(peakT + 0.016, endT);
    param.setValueAtTime(0, now);
    if (startT > now) param.setValueAtTime(0.0001, startT);
    else param.setValueAtTime(0.0001, now);
    param.linearRampToValueAtTime(peak, peakT);
    param.exponentialRampToValueAtTime(0.0008, tailT);
    param.linearRampToValueAtTime(0, tailT + 0.009);
    return tailT + 0.015;
  }

  _jitter(amount = 0.045) {
    return 1 + (Math.random() - 0.5) * 2 * amount;
  }

  _noiseOffset(dur) {
    if (!this.noiseBuf) return 0;
    const maxOff = Math.max(0, this.noiseBuf.duration - dur - 0.05);
    return Math.random() * maxOff;
  }

  playShot(kind) {
    const cdMs = kind === 'pulse' ? 48 : (kind === 'drone' ? 58 : (kind === 'plasma' ? 72 : 52));
    if (!this._cooldown(`shot:${kind}`, cdMs)) return;
    if (!this._can(kind === 'plasma' ? 0.27 : 0.18)) return;

    const now = this.ctx.currentTime;
    const j = this._jitter(0.045);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    let stopT = now + 0.16;

    if (kind === 'pulse') {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2300, now);
      lp.frequency.exponentialRampToValueAtTime(600, now + 0.065);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(670 * j, now);
      osc.frequency.exponentialRampToValueAtTime(210 * j, now + 0.065);
      stopT = this._env(g.gain, now, now, 0.004, 0.09, now + 0.07);
      osc.connect(lp);
      lp.connect(g);
    } else if (kind === 'plasma') {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3000, now);
      lp.frequency.exponentialRampToValueAtTime(420, now + 0.23);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(960 * j, now);
      osc.frequency.exponentialRampToValueAtTime(84 * j, now + 0.22);
      stopT = this._env(g.gain, now, now, 0.006, 0.2, now + 0.24);
      osc.connect(lp);
      lp.connect(g);

      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(180, now);
      sub.frequency.exponentialRampToValueAtTime(38, now + 0.22);
      const subStop = this._env(sg.gain, now, now, 0.006, 0.28, now + 0.23);
      sub.connect(sg);
      sg.connect(this.bus);
      sub.start(now);
      sub.stop(subStop);

      if (this.noiseBuf) {
        const cr = this.ctx.createBufferSource();
        cr.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2500, now);
        bp.Q.value = 1.2;
        const cg = this.ctx.createGain();
        const crStop = this._env(cg.gain, now, now + 0.004, 0.006, 0.13, now + 0.13);
        cr.connect(bp);
        bp.connect(cg);
        cg.connect(this.bus);
        cr.start(now + 0.004, this._noiseOffset(0.15));
        cr.stop(crStop);
      }
    } else if (kind === 'rocket') {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1850, now);
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260 * j, now);
      osc.frequency.exponentialRampToValueAtTime(550 * j, now + 0.13);
      stopT = this._env(g.gain, now, now, 0.008, 0.095, now + 0.15);
      osc.connect(lp);
      lp.connect(g);
    } else if (kind === 'grenade') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(235 * j, now);
      osc.frequency.exponentialRampToValueAtTime(84 * j, now + 0.13);
      stopT = this._env(g.gain, now, now, 0.005, 0.13, now + 0.14);
      osc.connect(g);
    } else if (kind === 'cryo' || kind === 'emp') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1320 * j, now);
      osc.frequency.exponentialRampToValueAtTime(450 * j, now + 0.14);
      stopT = this._env(g.gain, now, now, 0.006, 0.1, now + 0.15);
      osc.connect(g);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1220 * j, now);
      osc.frequency.exponentialRampToValueAtTime(510 * j, now + 0.06);
      stopT = this._env(g.gain, now, now, 0.004, 0.055, now + 0.065);
      osc.connect(g);
    }

    g.connect(this.bus);
    osc.start(now);
    osc.stop(stopT);
  }

  playExplosion(size = 'med') {
    const cdMs = size === 'huge' ? 0 : (size === 'med' ? 68 : 50);
    if (cdMs > 0 && !this._cooldown(`exp:${size}`, cdMs)) return;
    const dur = size === 'huge' ? 0.58 : (size === 'med' ? 0.3 : 0.17);
    if (!this._can(dur, size === 'huge')) return;

    const now = this.ctx.currentTime;
    const j = this._jitter(0.06);

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime((size === 'huge' ? 134 : (size === 'med' ? 160 : 212)) * j, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + dur * 0.86);
    const subPeak = size === 'huge' ? 0.52 : (size === 'med' ? 0.28 : 0.15);
    const subStop = this._env(sg.gain, now, now, 0.007, subPeak, now + dur);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(now);
    sub.stop(subStop);

    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(size === 'huge' ? 2250 : 1550, now);
      lp.frequency.exponentialRampToValueAtTime(145, now + dur);
      const ng = this.ctx.createGain();
      const nPeak = size === 'huge' ? 0.4 : (size === 'med' ? 0.21 : 0.11);
      const nStop = this._env(ng.gain, now, now, 0.006, nPeak, now + dur);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(now, this._noiseOffset(dur + 0.04));
      n.stop(nStop);

      if (size !== 'small') {
        const sp = this.ctx.createBufferSource();
        sp.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2500, now + 0.015);
        bp.Q.value = 0.85;
        const spg = this.ctx.createGain();
        const spStart = now + 0.015;
        const spStop = this._env(spg.gain, now, spStart, 0.012, size === 'huge' ? 0.14 : 0.075, now + dur * 0.8);
        sp.connect(bp);
        bp.connect(spg);
        spg.connect(this.bus);
        sp.start(spStart, this._noiseOffset(dur));
        sp.stop(spStop);
      }
    }
  }

  playShieldBreak() {
    if (!this._cooldown('shield', 78)) return;
    if (!this._can(0.18, false)) return;
    const now = this.ctx.currentTime;
    const j = this._jitter(0.05);
    const o = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1380 * j, now);
    o.frequency.exponentialRampToValueAtTime(250 * j, now + 0.15);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, now);
    lp.frequency.exponentialRampToValueAtTime(520, now + 0.15);
    const stopT = this._env(g.gain, now, now, 0.005, 0.11, now + 0.16);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(stopT);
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
      lp.frequency.value = 2300;
      const t = now + i * 0.045;
      o.frequency.setValueAtTime(f, t);
      const stopT = this._env(g.gain, now, t, 0.007, 0.14, t + 0.3);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(stopT);
    });
  }

  playNukeReady() {
    if (!this._can(0.55, true)) return;
    const now = this.ctx.currentTime;
    [520, 780, 520, 1040].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      lp.type = 'lowpass';
      lp.frequency.value = 1700;
      const t = now + i * 0.1;
      o.frequency.setValueAtTime(f, t);
      const stopT = this._env(g.gain, now, t, 0.006, 0.15, t + 0.09);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(stopT);
    });
  }

  playNeonNuke() {
    if (!this._can(1.4, true)) return;
    const now = this.ctx.currentTime;
    const sweep = this.ctx.createOscillator();
    const swLp = this.ctx.createBiquadFilter();
    const swG = this.ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(1280, now);
    sweep.frequency.exponentialRampToValueAtTime(95, now + 0.25);
    swLp.type = 'lowpass';
    swLp.frequency.setValueAtTime(2600, now);
    swLp.frequency.exponentialRampToValueAtTime(480, now + 0.25);
    const swStop = this._env(swG.gain, now, now, 0.008, 0.18, now + 0.27);
    sweep.connect(swLp);
    swLp.connect(swG);
    swG.connect(this.bus);
    sweep.start(now);
    sweep.stop(swStop);

    const t0 = now + 0.24;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(112, t0);
    sub.frequency.exponentialRampToValueAtTime(24, t0 + 1.05);
    const subStop = this._env(sg.gain, now, t0, 0.012, 0.6, t0 + 1.15);
    sub.connect(sg);
    sg.connect(this.bus);
    sub.start(t0);
    sub.stop(subStop);

    if (this.noiseBuf) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2800, t0);
      lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.1);
      const ng = this.ctx.createGain();
      const nStop = this._env(ng.gain, now, t0, 0.012, 0.48, t0 + 1.15);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.bus);
      n.start(t0, this._noiseOffset(1.2));
      n.stop(nStop);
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
      const stopT = this._env(g.gain, now, t, 0.005, 0.13, t + 0.13);
      o.connect(g);
      g.connect(this.bus);
      o.start(t);
      o.stop(stopT);
    });
  }

  playCoreHit() {
    if (!this._cooldown('core', 90)) return;
    if (!this._can(0.32, true)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.3);
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const stopT = this._env(g.gain, now, now, 0.008, 0.26, now + 0.31);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(stopT);
  }
}
