// Click-Free 4-Station 1984 FM Synthwave Stereo, Stereo Doppler Whooshes, Tunnel Echo Filter,
// Turbo Blow-Off Valve, Drift Screech, Countdown Lights & Live EQ Analyser for Turbo 84 Deluxe!

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export const RADIO_STATIONS = [
  {
    id: 'miami',
    label: '84.1 MIAMI',
    stepMs: 121, // ~124 BPM classic OutRun
    bassRoots: [110, 110, 110, 110, 87.31, 87.31, 87.31, 87.31, 130.81, 130.81, 130.81, 130.81, 98, 98, 98, 98],
    arps: [
      [440, 523.25, 659.25, 880, 659.25, 523.25, 659.25, 783.99],
      [349.23, 440, 523.25, 698.46, 523.25, 440, 523.25, 659.25],
      [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 783.99, 987.77],
      [392, 493.88, 587.33, 783.99, 587.33, 493.88, 587.33, 659.25],
    ],
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    filterHz: 2200,
  },
  {
    id: 'tokyo',
    label: '91.5 TOKYO',
    stepMs: 112, // ~134 BPM Darksynth
    bassRoots: [82.41, 82.41, 82.41, 82.41, 98, 98, 98, 98, 110, 110, 110, 110, 73.42, 73.42, 82.41, 98],
    arps: [
      [329.63, 392, 493.88, 659.25, 493.88, 392, 587.33, 493.88],
      [392, 493.88, 587.33, 783.99, 587.33, 493.88, 659.25, 587.33],
      [440, 523.25, 659.25, 880, 783.99, 659.25, 523.25, 493.88],
      [293.66, 369.99, 440, 587.33, 493.88, 440, 392, 329.63],
    ],
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    filterHz: 1950,
  },
  {
    id: 'palm',
    label: '101.9 PALM',
    stepMs: 134, // ~112 BPM breezy slap-bass Sunset Cruise
    bassRoots: [130.81, 130.81, 146.83, 146.83, 164.81, 164.81, 130.81, 130.81, 110, 110, 110, 110, 98, 98, 110, 123.47],
    arps: [
      [523.25, 659.25, 783.99, 987.77, 783.99, 659.25, 587.33, 659.25],
      [587.33, 659.25, 783.99, 1046.5, 987.77, 783.99, 659.25, 587.33],
      [440, 523.25, 659.25, 783.99, 659.25, 523.25, 440, 523.25],
      [392, 493.88, 587.33, 783.99, 659.25, 587.33, 493.88, 587.33],
    ],
    leadWave: 'sine',
    bassWave: 'triangle',
    filterHz: 2600,
  },
  {
    id: 'laser',
    label: '107.7 LASER',
    stepMs: 105, // ~142 BPM Overdrive Euro-Synth!
    bassRoots: [146.83, 146.83, 146.83, 146.83, 116.54, 116.54, 116.54, 116.54, 130.81, 130.81, 130.81, 130.81, 110, 110, 130.81, 146.83],
    arps: [
      [587.33, 698.46, 880, 1174.66, 880, 698.46, 880, 1046.5],
      [466.16, 587.33, 698.46, 932.33, 698.46, 587.33, 698.46, 880],
      [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 783.99, 987.77],
      [440, 554.37, 659.25, 880, 659.25, 554.37, 659.25, 783.99],
    ],
    leadWave: 'square',
    bassWave: 'sawtooth',
    filterHz: 2500,
  },
];

export class TurboAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.musicBus = null;
    this.tunnelFilter = null;
    this.analyser = null;
    this.eqBins = new Uint8Array(16);
    this.noiseBuf = null;

    this.muted = false;
    this.driving = false;
    this.nitroActive = false;
    this.feverActive = false;
    this.inTunnel = false;
    this.stationIdx = 0;

    this.engOsc1 = null;
    this.engOsc2 = null;
    this.engFilter = null;
    this.engGain = null;

    this._musicTimer = null;
    this._step = 0;
    this._lastPlay = Object.create(null);
    attachAudioUnlock(() => this.unlock());
  }

  getStation() {
    return RADIO_STATIONS[this.stationIdx % RADIO_STATIONS.length];
  }

  nextStation() {
    this.stationIdx = (this.stationIdx + 1) % RADIO_STATIONS.length;
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
      this._startSynthwaveLoop();
    }
    this.playRadioTune();
    return this.getStation();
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

      // Tunnel resonant low-pass filter on music & ambience!
      this.tunnelFilter = this.ctx.createBiquadFilter();
      this.tunnelFilter.type = 'lowpass';
      this.tunnelFilter.frequency.value = 18000;
      this.tunnelFilter.Q.value = 0.8;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 1.0;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.72;
      this.eqBins = new Uint8Array(this.analyser.frequencyBinCount);

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;

      this.musicBus.connect(this.tunnelFilter);
      this.tunnelFilter.connect(comp);
      comp.connect(this.analyser);
      this.analyser.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      const len = Math.floor(this.ctx.sampleRate * 1.4);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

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

  getEQBars(count = 8) {
    const out = new Array(count).fill(0.08);
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running' || this.muted) return out;
    this.analyser.getByteFrequencyData(this.eqBins);
    for (let i = 0; i < count; i++) {
      const idx = Math.min(this.eqBins.length - 1, 1 + i * 2);
      out[i] = Math.max(0.08, this.eqBins[idx] / 255);
    }
    return out;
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

  updateEngine(speedRatio, drifting, nitro, inTunnel = false, fever = false, offRoad = false) {
    this.nitroActive = !!nitro;
    this.inTunnel = !!inTunnel;
    this.feverActive = !!fever;
    if (!this.ctx || this.ctx.state !== 'running' || !this.engGain) return;
    const now = this.ctx.currentTime;

    // Smooth tunnel low-pass acoustic sweep!
    if (this.tunnelFilter) {
      this.tunnelFilter.frequency.setTargetAtTime(inTunnel ? 850 : 18000, now, 0.14);
      this.tunnelFilter.Q.setTargetAtTime(inTunnel ? 3.2 : 0.8, now, 0.14);
    }

    if (!this.driving || this.muted) {
      this.engGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }
    const rpm = 52 + speedRatio * 145 + (nitro ? 44 : 0);
    this.engOsc1.frequency.setTargetAtTime(rpm, now, 0.04);
    this.engOsc2.frequency.setTargetAtTime(rpm * 1.5, now, 0.04);
    this.engFilter.frequency.setTargetAtTime(220 + speedRatio * 560 + (nitro ? 380 : 0), now, 0.05);
    this.engGain.gain.setTargetAtTime(0.03 + speedRatio * 0.036 + (nitro ? 0.022 : 0), now, 0.05);

    if (drifting && speedRatio > 0.45 && this._cooldown('drift', 115)) {
      this._playNoiseBurst(0.11, 2100, 0.034, 'bandpass');
    }
    if (offRoad && speedRatio > 0.3 && this._cooldown('rumble', 75)) {
      this._playNoiseBurst(0.055, 280, 0.045, 'lowpass');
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

  _playNoiseBurst(dur, freq, peak, filterType = 'lowpass', pan = 0) {
    if (!this.ctx || !this.noiseBuf || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, now);
    const g = this.ctx.createGain();
    const stopT = this._env(g.gain, now, now, 0.006, peak, now + dur);
    n.connect(f);
    f.connect(g);
    if (pan !== 0 && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      g.connect(p);
      p.connect(this.bus);
    } else {
      g.connect(this.bus);
    }
    const maxOff = Math.max(0, this.noiseBuf.duration - dur - 0.05);
    n.start(now, Math.random() * maxOff);
    n.stop(stopT);
  }

  _startSynthwaveLoop() {
    if (this._musicTimer) return;
    const st = this.getStation();

    this._musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      const station = this.getStation();
      const now = this.ctx.currentTime + 0.015;
      const step = this._step % 64;
      this._step++;
      const bar = Math.floor(step / 16);
      const beatStep = step % 16;

      // 1. Pulsing Analog Synth Bassline
      if (step % 2 === 0) {
        const root = station.bassRoots[Math.floor(step / 4) % 16];
        const oct = (step % 4 === 2) ? 2 : 1;
        const o = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = station.bassWave;
        o.frequency.setValueAtTime(root * oct * 0.5, now);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(this.driving ? 660 : 380, now);
        lp.frequency.exponentialRampToValueAtTime(160, now + 0.15);
        const vol = this.driving ? 0.11 : 0.055;
        const stopT = this._env(g.gain, now, now, 0.005, vol, now + 0.17);
        o.connect(lp); lp.connect(g); g.connect(this.musicBus);
        o.start(now); o.stop(stopT);
      }

      // 2. Classic 80's Drum Machine (Kick, Gated Snare, Hat)
      if (this.driving) {
        if (beatStep % 4 === 0) {
          const k = this.ctx.createOscillator();
          const kg = this.ctx.createGain();
          k.type = 'sine';
          k.frequency.setValueAtTime(138, now);
          k.frequency.exponentialRampToValueAtTime(42, now + 0.11);
          const kStop = this._env(kg.gain, now, now, 0.004, 0.21, now + 0.14);
          k.connect(kg); kg.connect(this.musicBus);
          k.start(now); k.stop(kStop);
        }
        if (beatStep === 4 || beatStep === 12) {
          this._playNoiseBurst(0.13, 2400, 0.10, 'bandpass');
          const sn = this.ctx.createOscillator();
          const sng = this.ctx.createGain();
          sn.type = 'triangle';
          sn.frequency.setValueAtTime(210, now);
          sn.frequency.exponentialRampToValueAtTime(110, now + 0.07);
          const snStop = this._env(sng.gain, now, now, 0.004, 0.085, now + 0.08);
          sn.connect(sng); sng.connect(this.musicBus);
          sn.start(now); sn.stop(snStop);
        }
        if (beatStep % 2 === 1) {
          this._playNoiseBurst(0.032, 7200, this.feverActive ? 0.03 : 0.02, 'highpass');
        }
      }

      // 3. Shimmering Synthwave Arpeggio Lead (octaves lift during Nitro / Fever!)
      if (step % 2 === 0 || (this.feverActive && step % 2 === 1)) {
        const arp = station.arps[bar];
        const freq = arp[(step % arp.length)] * (this.nitroActive ? 1.5 : (this.feverActive ? 1.25 : 1));
        const o = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = station.leadWave;
        o.frequency.setValueAtTime(freq, now);
        lp.type = 'lowpass';
        lp.frequency.value = this.nitroActive ? 3600 : station.filterHz;
        const vol = (this.driving ? 0.045 : 0.025) * (station.leadWave === 'square' ? 0.65 : 1);
        const stopT = this._env(g.gain, now, now, 0.006, vol, now + 0.17);
        o.connect(lp); lp.connect(g); g.connect(this.musicBus);
        o.start(now); o.stop(stopT);
      }
    }, st.stepMs);
  }

  playRadioTune() {
    this._playNoiseBurst(0.09, 3200, 0.08, 'bandpass');
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, now);
    o.frequency.exponentialRampToValueAtTime(990, now + 0.08);
    const stopT = this._env(g.gain, now, now, 0.005, 0.09, now + 0.1);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  // Stereo-panned Doppler traffic whoosh!
  playPassWhoosh(side = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('whoosh', 95)) return;
    const pan = Math.max(-0.85, Math.min(0.85, side));
    this._playNoiseBurst(0.18, 950, 0.09, 'bandpass', pan);
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(240, now);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.16);
    const stopT = this._env(g.gain, now, now, 0.01, 0.06, now + 0.18);
    o.connect(g);
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.setValueAtTime(pan, now);
      g.connect(p); p.connect(this.bus);
    } else {
      g.connect(this.bus);
    }
    o.start(now); o.stop(stopT);
  }

  playCountdown(go = false) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = go ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(go ? 880 : 440, now);
    if (go) o.frequency.exponentialRampToValueAtTime(1174.66, now + 0.18);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2800;
    const stopT = this._env(g.gain, now, now, 0.006, go ? 0.2 : 0.14, now + (go ? 0.34 : 0.15));
    o.connect(lp); lp.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  playDriftBoost() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (!this._cooldown('driftboost', 180)) return;
    // Turbo blow-off valve chirp + rising synth surge!
    this._playNoiseBurst(0.14, 4200, 0.11, 'highpass');
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, now);
    o.frequency.exponentialRampToValueAtTime(980, now + 0.22);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    const stopT = this._env(g.gain, now, now, 0.006, 0.14, now + 0.25);
    o.connect(lp); lp.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  playJump() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, now);
    o.frequency.exponentialRampToValueAtTime(680, now + 0.22);
    const stopT = this._env(g.gain, now, now, 0.008, 0.16, now + 0.26);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
  }

  playShunt() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    this._playNoiseBurst(0.2, 2200, 0.22, 'bandpass');
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, now);
    o.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    const stopT = this._env(g.gain, now, now, 0.005, 0.18, now + 0.18);
    o.connect(g); g.connect(this.bus);
    o.start(now); o.stop(stopT);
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
    const subStop = this._env(sg.gain, now, now, 0.006, 0.42, now + 0.36);
    sub.connect(sg); sg.connect(this.bus);
    sub.start(now); sub.stop(subStop);
    this._playNoiseBurst(0.32, 1500, 0.32, 'lowpass');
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
