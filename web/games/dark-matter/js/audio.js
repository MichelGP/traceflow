// Procedural cosmic Web Audio synth for Dark Matter.
// Deep breathing sub-bass gravity drone + Lydian absorption chimes + supernova booms.

const LYDIAN = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19];

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export class DarkMatterAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.droneGain = null;
    this.droneOsc = null;
    this.muted = false;
    this.voices = 0;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.72;
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.bus = comp;

      // Subtle continuous dark-matter gravity hum
      const drone = this.ctx.createOscillator();
      const droneLp = this.ctx.createBiquadFilter();
      const dg = this.ctx.createGain();
      drone.type = 'triangle';
      drone.frequency.value = 55;
      droneLp.type = 'lowpass';
      droneLp.frequency.value = 135;
      dg.gain.value = 0.0001;
      drone.connect(droneLp);
      droneLp.connect(dg);
      dg.connect(this.bus);
      drone.start();
      this.droneOsc = drone;
      this.droneGain = dg;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      const b = this.ctx.createBuffer(1, 1, 22050);
      const s = this.ctx.createBufferSource();
      s.buffer = b;
      s.connect(this.ctx.destination);
      s.start(0);
    } catch { /* ignore */ }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  setPullIntensity(intensity) {
    if (!this.ctx || !this.droneGain || this.ctx.state !== 'running') return;
    const clamped = Math.max(0, Math.min(1, intensity));
    const now = this.ctx.currentTime;
    this.droneGain.gain.setTargetAtTime(0.015 + clamped * 0.14, now, 0.08);
    this.droneOsc.frequency.setTargetAtTime(52 + clamped * 26, now, 0.1);
  }

  _can(dur) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.voices > 20) return false;
    this.voices++;
    setTimeout(() => { this.voices = Math.max(0, this.voices - 1); }, Math.ceil(dur * 1000) + 30);
    return true;
  }

  playAbsorb(step = 0, supernova = false) {
    if (!this._can(0.6)) return;
    const now = this.ctx.currentTime;
    const freq = midiToFreq((supernova ? 64 : 58) + LYDIAN[step % LYDIAN.length]);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = supernova ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(freq, now);
    o.frequency.exponentialRampToValueAtTime(freq * (supernova ? 1.5 : 1.01), now + 0.35);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(supernova ? 0.3 : 0.2, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + (supernova ? 0.55 : 0.38));
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.58);
  }

  playShockwave() {
    if (!this._can(0.45)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(220, now);
    o.frequency.exponentialRampToValueAtTime(42, now + 0.38);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.44);
  }

  playAnnihilate() {
    if (!this._can(0.55)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, now);
    lp.frequency.exponentialRampToValueAtTime(140, now + 0.45);
    o.frequency.setValueAtTime(160, now);
    o.frequency.exponentialRampToValueAtTime(34, now + 0.48);
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.52);
  }

  playHit() {
    if (!this._can(0.4)) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.35);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.37);
    o.connect(g);
    g.connect(this.bus);
    o.start(now);
    o.stop(now + 0.39);
  }
}
