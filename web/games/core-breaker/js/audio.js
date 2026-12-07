// Zero-dependency procedural Web Audio synth for Core Breaker.
// Shares Orbital Synth's musical harmonic DNA: scale-climbing combo notes,
// punchy sub-bass bounces, bomb detonations, and shimmering power-up arpeggios.

const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27, 29, 31];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class ArcadeAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.dry = null;
    this.delayWet = null;
    this.noiseBuf = null;
    this.muted = false;
    this.activeVoices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this._build();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    // iOS Safari synchronous audio unlock
    try {
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.ctx.destination);
      s.start(0);
    } catch {
      // ignore
    }
  }

  _build() {
    const ctx = this.ctx;
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.9;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.75;

    // Warm stereo ping-pong echo
    const dL = ctx.createDelay(1.0);
    const dR = ctx.createDelay(1.0);
    dL.delayTime.value = 0.21;
    dR.delayTime.value = 0.16;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = 0.22;

    this.dry.connect(dL);
    dL.connect(lp);
    lp.connect(dR);
    dR.connect(fb);
    fb.connect(dL);
    lp.connect(this.delayWet);
    dR.connect(this.delayWet);

    this.dry.connect(comp);
    this.delayWet.connect(comp);
    comp.connect(this.master);
    this.master.connect(ctx.destination);

    // Reusable noise buffer
    const len = Math.floor(ctx.sampleRate * 0.45);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.02);
    }
  }

  _panOut(pan) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    p.connect(this.dry);
    return p;
  }

  _canPlay(dur) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.activeVoices > 22) {
      return false;
    }
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(dur * 1000) + 30);
    return true;
  }

  playPaddle(pan = 0) {
    if (!this._canPlay(0.2)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(pan);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playBrick(combo = 1, pan = 0, ring = 2) {
    if (!this._canPlay(0.45)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(pan);
    const idx = Math.min(SCALE.length - 1, Math.max(0, (combo - 1) + (4 - ring)));
    const freq = midiToFreq(57 + SCALE[idx]);

    const osc = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modG = this.ctx.createGain();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 3, now);
    modG.gain.setValueAtTime(freq * 1.1, now);
    modG.gain.exponentialRampToValueAtTime(0.5, now + 0.11);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    mod.connect(modG);
    modG.connect(osc.frequency);
    osc.connect(g);
    g.connect(out);

    osc.start(now);
    mod.start(now);
    osc.stop(now + 0.44);
    mod.stop(now + 0.14);
  }

  playArmor(pan = 0) {
    if (!this._canPlay(0.18)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(pan);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playBomb(pan = 0) {
    if (!this._canPlay(0.52)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(pan * 0.5);

    // Sub boom
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.48);

    // Filtered burst
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.35);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(out);
    n.start(now);
    n.stop(now + 0.4);
  }

  playPowerup() {
    [0, 2, 4, 5].forEach((deg, idx) => {
      setTimeout(() => this.playBrick(deg + 4, -0.3 + idx * 0.2, 2), idx * 55);
    });
  }

  playShieldBounce(pan = 0) {
    if (!this._canPlay(0.32)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(pan);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.22);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playLifeLost() {
    if (!this._canPlay(0.55)) return;
    const now = this.ctx.currentTime;
    const out = this._panOut(0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.48);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(lp);
    lp.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  playSectorClear() {
    [1, 3, 5, 6, 8, 10].forEach((deg, idx) => {
      setTimeout(() => this.playBrick(deg, -0.5 + idx * 0.2, 1), idx * 70);
    });
  }
}
