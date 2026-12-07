// Procedural Web Audio synthesizer for Orbital Synth.
// Zero external dependencies: 5 studio-voiced instruments, stereo ping-pong delay,
// algorithmic hall reverb, master compressor, live analyser, and WAV export.

import { unlockIOSAudio, attachAudioUnlock } from '../../../js/ios-audio.js';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALES = {
  pentatonicMinor: {
    name: 'Minor Pentatonic',
    intervals: [0, 3, 5, 7, 10],
  },
  pentatonicMajor: {
    name: 'Major Pentatonic',
    intervals: [0, 2, 4, 7, 9],
  },
  lydian: {
    name: 'Lydian Dream',
    intervals: [0, 2, 4, 6, 7, 9, 11],
  },
  dorian: {
    name: 'Dorian Groove',
    intervals: [0, 2, 3, 5, 7, 9, 10],
  },
  hirajoshi: {
    name: 'Hirajoshi',
    intervals: [0, 2, 3, 7, 8],
  },
  harmonicMinor: {
    name: 'Harmonic Minor',
    intervals: [0, 2, 3, 5, 7, 8, 11],
  },
};

export const INSTRUMENTS = {
  marimba: { id: 'marimba', name: 'Glass Marimba', color: '#38bdf8' },
  synth: { id: 'synth', name: 'Analog Synth', color: '#c084fc' },
  harp: { id: 'harp', name: 'Pluck Harp', color: '#34d399' },
  bass: { id: 'bass', name: 'Sub Bass', color: '#fb923c' },
  percussion: { id: 'percussion', name: 'Cosmic Drums', color: '#f472b6' },
};

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi) {
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

export function degreeToMidi(degree, rootIndex = 0, scaleKey = 'pentatonicMinor', baseOctave = 3) {
  const scale = SCALES[scaleKey] || SCALES.pentatonicMinor;
  const len = scale.intervals.length;
  const clamped = Math.max(0, Math.min(24, Math.round(degree)));
  const octaveOffset = Math.floor(clamped / len);
  const idx = clamped % len;
  return (baseOctave + 1) * 12 + rootIndex + octaveOffset * 12 + scale.intervals[idx];
}

// Maps bar length (px) to a scale degree: shorter bars = higher pitch, longer bars = lower pitch.
export function barLengthToDegree(length) {
  const minLen = 45;
  const maxLen = 280;
  const t = Math.max(0, Math.min(1, (length - minLen) / (maxLen - minLen)));
  return Math.round((1 - t) * 14);
}

// Static worklet file path (CSP-safe: no blob: script needed).
const RECORDER_WORKLET_URL = './js/tap-worklet.js';

function encodeWav(leftChunks, rightChunks, sampleRate) {
  let totalFrames = 0;
  for (const c of leftChunks) totalFrames += c.length;

  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = totalFrames * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < leftChunks.length; i++) {
    const l = leftChunks[i];
    const r = rightChunks[i];
    for (let j = 0; j < l.length; j++) {
      const sl = Math.max(-1, Math.min(1, l[j]));
      const sr = Math.max(-1, Math.min(1, r[j]));
      view.setInt16(offset, sl < 0 ? sl * 0x8000 : sl * 0x7fff, true);
      offset += 2;
      view.setInt16(offset, sr < 0 ? sr * 0x8000 : sr * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class SynthEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
    this.dryBus = null;
    this.delayLeft = null;
    this.delayRight = null;
    this.delayWet = null;
    this.reverbWet = null;
    this.noiseBuffer = null;

    this.rootIndex = 0; // C
    this.scaleKey = 'pentatonicMinor';
    this.bpm = 116;
    this.volume = 0.78;
    this.delayMix = 0.28;
    this.reverbMix = 0.26;
    this.muted = false;

    this.activeVoices = 0;
    this.maxVoices = 28;

    // Recording state
    this.recording = false;
    this.recLeft = [];
    this.recRight = [];
    this.tapNode = null;
    this.workletReady = false;
    attachAudioUnlock(() => this.ensureStarted());
  }

  async ensureStarted() {
    let created = false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._buildGraph();
      created = true;
    }
    // Synchronously unlock iOS audio BEFORE any await so Safari keeps user activation!
    unlockIOSAudio(this.ctx);
    if (created) {
      await this._setupRecorderTap();
    }
    if (this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => {});
    }
  }

  _buildGraph() {
    const ctx = this.ctx;

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.92;

    // Master dynamics + gain + analyser
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.16;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.8;

    // Stereo ping-pong tape delay
    this.delayInput = ctx.createGain();
    this.delayLeft = ctx.createDelay(2.0);
    this.delayRight = ctx.createDelay(2.0);
    const delayFilterL = ctx.createBiquadFilter();
    const delayFilterR = ctx.createBiquadFilter();
    delayFilterL.type = 'lowpass';
    delayFilterL.frequency.value = 2800;
    delayFilterR.type = 'lowpass';
    delayFilterR.frequency.value = 2400;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.36;
    fbR.gain.value = 0.36;

    const panL = ctx.createStereoPanner();
    const panR = ctx.createStereoPanner();
    panL.pan.value = -0.62;
    panR.pan.value = 0.62;

    this.delayWet = ctx.createGain();
    this.delayWet.gain.value = this.delayMix;

    this.delayInput.connect(this.delayLeft);
    this.delayLeft.connect(delayFilterL);
    delayFilterL.connect(panL);
    panL.connect(this.delayWet);
    delayFilterL.connect(fbL);
    fbL.connect(this.delayRight);

    this.delayRight.connect(delayFilterR);
    delayFilterR.connect(panR);
    panR.connect(this.delayWet);
    delayFilterR.connect(fbR);
    fbR.connect(this.delayLeft);

    // Algorithmic shimmering hall reverb
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = this._createReverbImpulse(2.1, 2.7);
    this.reverbWet = ctx.createGain();
    this.reverbWet.gain.value = this.reverbMix;
    this.dryBus.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbWet);

    // Connect buses -> compressor -> master -> analyser -> destination
    this.dryBus.connect(this.delayInput);
    this.dryBus.connect(this.compressor);
    this.delayWet.connect(this.compressor);
    this.reverbWet.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    // Reusable noise buffer for percussion & harp pluck transients
    this.noiseBuffer = this._createNoiseBuffer(0.6);
    this._syncDelayTimes();
  }

  async _setupRecorderTap() {
    if (!this.ctx) return;
    if (this.ctx.audioWorklet) {
      try {
        await this.ctx.audioWorklet.addModule(RECORDER_WORKLET_URL);
        this.tapNode = new AudioWorkletNode(this.ctx, 'orbital-tap-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this.tapNode.port.onmessage = (e) => {
          if (this.recording && e.data) {
            this.recLeft.push(e.data.left);
            this.recRight.push(e.data.right);
          }
        };
        this.masterGain.connect(this.tapNode);
        // Connect silently to keep worklet scheduled without doubling output.
        const silent = this.ctx.createGain();
        silent.gain.value = 0;
        this.tapNode.connect(silent);
        silent.connect(this.ctx.destination);
        this.workletReady = true;
        return;
      } catch {
        // Fall through to ScriptProcessor fallback.
      }
    }

    // Fallback for browsers without AudioWorklet support
    if (typeof this.ctx.createScriptProcessor === 'function') {
      const sp = this.ctx.createScriptProcessor(2048, 2, 2);
      sp.onaudioprocess = (e) => {
        if (!this.recording) return;
        const l = e.inputBuffer.getChannelData(0);
        const r = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : l;
        this.recLeft.push(new Float32Array(l));
        this.recRight.push(new Float32Array(r));
      };
      this.masterGain.connect(sp);
      const silent = this.ctx.createGain();
      silent.gain.value = 0;
      sp.connect(silent);
      silent.connect(this.ctx.destination);
      this.tapNode = sp;
    }
  }

  _createReverbImpulse(durationSec, decay) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const buffer = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const white = Math.random() * 2 - 1;
        // Gentle low-pass smoothing for warm atmospheric tail
        lp = lp * 0.68 + white * 0.32;
        data[i] = lp * env;
      }
    }
    return buffer;
  }

  _createNoiseBuffer(durationSec) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const buffer = this.ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _syncDelayTimes() {
    if (!this.ctx || !this.delayLeft || !this.delayRight) return;
    const beat = 60 / Math.max(40, Math.min(240, this.bpm));
    const now = this.ctx.currentTime;
    this.delayLeft.delayTime.setTargetAtTime(Math.min(1.5, beat * 0.75), now, 0.05);
    this.delayRight.delayTime.setTargetAtTime(Math.min(1.5, beat * 0.5), now, 0.05);
  }

  setBpm(bpm) {
    this.bpm = bpm;
    this._syncDelayTimes();
  }

  setScale(scaleKey, rootIndex = this.rootIndex) {
    if (SCALES[scaleKey]) this.scaleKey = scaleKey;
    this.rootIndex = ((rootIndex % 12) + 12) % 12;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setDelayMix(val) {
    this.delayMix = Math.max(0, Math.min(0.85, val));
    if (this.delayWet) {
      this.delayWet.gain.setTargetAtTime(this.delayMix, this.ctx.currentTime, 0.03);
    }
  }

  setReverbMix(val) {
    this.reverbMix = Math.max(0, Math.min(0.85, val));
    if (this.reverbWet) {
      this.reverbWet.gain.setTargetAtTime(this.reverbMix, this.ctx.currentTime, 0.03);
    }
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  getNoteInfo(degree, octaveShift = 0) {
    const midi = degreeToMidi(degree, this.rootIndex, this.scaleKey, 3 + octaveShift);
    return {
      midi,
      freq: midiToFreq(midi),
      name: midiToName(midi),
    };
  }

  getFrequencyData(targetArray) {
    if (!this.analyser) {
      targetArray.fill(0);
      return;
    }
    this.analyser.getByteFrequencyData(targetArray);
  }

  async startRecording() {
    await this.ensureStarted();
    this.recLeft = [];
    this.recRight = [];
    this.recording = true;
    if (this.workletReady && this.tapNode) {
      this.tapNode.port.postMessage('start');
    }
  }

  stopRecording() {
    this.recording = false;
    if (this.workletReady && this.tapNode) {
      this.tapNode.port.postMessage('stop');
    }
    if (!this.ctx || this.recLeft.length === 0) return null;
    const blob = encodeWav(this.recLeft, this.recRight, this.ctx.sampleRate);
    this.recLeft = [];
    this.recRight = [];
    return blob;
  }

  playNote({ instrument = 'marimba', degree = 4, velocity = 0.7, pan = 0, octaveShift = 0 } = {}) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (this.activeVoices >= this.maxVoices) return;

    const vel = Math.max(0.12, Math.min(1, velocity));
    const clampedPan = Math.max(-0.88, Math.min(0.88, pan));
    const now = this.ctx.currentTime;

    if (instrument === 'percussion') {
      this._playPercussion(degree, vel, clampedPan, now);
      return;
    }

    const effectiveOctave = instrument === 'bass' ? octaveShift - 1 : octaveShift;
    const { freq } = this.getNoteInfo(degree, effectiveOctave);

    switch (instrument) {
      case 'synth':
        this._playAnalogSynth(freq, vel, clampedPan, now);
        break;
      case 'harp':
        this._playPluckHarp(freq, vel, clampedPan, now);
        break;
      case 'bass':
        this._playSubBass(freq, vel, clampedPan, now);
        break;
      case 'marimba':
      default:
        this._playGlassMarimba(freq, vel, clampedPan, now);
        break;
    }
  }

  _createPanner(pan) {
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.dryBus);
    return panner;
  }

  _trackVoice(durationSec) {
    this.activeVoices++;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(durationSec * 1000) + 40);
  }

  _playGlassMarimba(freq, vel, pan, now) {
    const ctx = this.ctx;
    const dur = 0.95;
    this._trackVoice(dur);

    const out = this._createPanner(pan);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.32 * vel, now + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    amp.connect(out);

    // Warm sine carrier
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    // Bell-like FM transient modulator
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 3.0, now);
    modGain.gain.setValueAtTime(freq * 1.4 * vel, now);
    modGain.gain.exponentialRampToValueAtTime(0.1, now + 0.14);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);

    // Subtle octave shimmer overtone
    const shimmer = ctx.createOscillator();
    const shimmerGain = ctx.createGain();
    shimmer.type = 'triangle';
    shimmer.frequency.setValueAtTime(freq * 2, now);
    shimmerGain.gain.setValueAtTime(0.08 * vel, now);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(amp);

    carrier.start(now);
    mod.start(now);
    shimmer.start(now);
    carrier.stop(now + dur + 0.03);
    mod.stop(now + 0.18);
    shimmer.stop(now + 0.32);
  }

  _playAnalogSynth(freq, vel, pan, now) {
    const ctx = this.ctx;
    const dur = 0.85;
    this._trackVoice(dur);

    const out = this._createPanner(pan);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(Math.min(9000, freq * 6.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, freq * 1.6), now + 0.35);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.22 * vel, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.08 * vel, now + 0.25);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    filter.connect(amp);
    amp.connect(out);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq * 1.0035, now);
    osc2.frequency.setValueAtTime(freq * 0.9965, now);

    osc1.connect(filter);
    osc2.connect(filter);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.04);
    osc2.stop(now + dur + 0.04);
  }

  _playPluckHarp(freq, vel, pan, now) {
    const ctx = this.ctx;
    const dur = 1.35;
    this._trackVoice(dur);

    const out = this._createPanner(pan);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(7500, freq * 5.2), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.3), now + 0.6);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.28 * vel, now + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0006, now + dur);

    filter.connect(amp);
    amp.connect(out);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.connect(filter);

    // Soft pluck noise burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(6000, freq * 2.5);
    bp.Q.value = 2.0;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.14 * vel, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(amp);

    osc.start(now);
    noise.start(now);
    osc.stop(now + dur + 0.04);
    noise.stop(now + 0.04);
  }

  _playSubBass(freq, vel, pan, now) {
    const ctx = this.ctx;
    const dur = 0.65;
    this._trackVoice(dur);

    const clampedFreq = Math.max(46, Math.min(260, freq));
    const out = this._createPanner(pan * 0.45);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(clampedFreq * 4.2, now);
    filter.frequency.exponentialRampToValueAtTime(clampedFreq * 1.5, now + 0.22);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.42 * vel, now + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    filter.connect(amp);
    amp.connect(out);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(clampedFreq, now);

    const warmth = ctx.createOscillator();
    const warmthGain = ctx.createGain();
    warmth.type = 'triangle';
    warmth.frequency.setValueAtTime(clampedFreq * 2, now);
    warmthGain.gain.value = 0.22;

    sub.connect(filter);
    warmth.connect(warmthGain);
    warmthGain.connect(filter);

    sub.start(now);
    warmth.start(now);
    sub.stop(now + dur + 0.03);
    warmth.stop(now + dur + 0.03);
  }

  _playPercussion(degree, vel, pan, now) {
    const ctx = this.ctx;
    const mode = Math.abs(Math.round(degree)) % 4;

    if (mode === 0) {
      // Punchy 808 kick
      this._trackVoice(0.36);
      const out = this._createPanner(pan * 0.25);
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      amp.gain.setValueAtTime(0.001, now);
      amp.gain.linearRampToValueAtTime(0.55 * vel, now + 0.004);
      amp.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(amp);
      amp.connect(out);
      osc.start(now);
      osc.stop(now + 0.36);
      return;
    }

    if (mode === 1) {
      // Crisp synth snare
      this._trackVoice(0.24);
      const out = this._createPanner(pan);
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1200;
      const nAmp = ctx.createGain();
      nAmp.gain.setValueAtTime(0.28 * vel, now);
      nAmp.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      noise.connect(hp);
      hp.connect(nAmp);
      nAmp.connect(out);

      const body = ctx.createOscillator();
      const bAmp = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(210, now);
      body.frequency.exponentialRampToValueAtTime(115, now + 0.08);
      bAmp.gain.setValueAtTime(0.25 * vel, now);
      bAmp.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      body.connect(bAmp);
      bAmp.connect(out);

      noise.start(now);
      body.start(now);
      noise.stop(now + 0.21);
      body.stop(now + 0.14);
      return;
    }

    if (mode === 2) {
      // Crisp hi-hat
      this._trackVoice(0.11);
      const out = this._createPanner(pan);
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6800;
      const amp = ctx.createGain();
      amp.gain.setValueAtTime(0.22 * vel, now);
      amp.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      noise.connect(hp);
      hp.connect(amp);
      amp.connect(out);
      noise.start(now);
      noise.stop(now + 0.1);
      return;
    }

    // Tuned cosmic tom / rim
    this._trackVoice(0.26);
    const out = this._createPanner(pan);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.16);
    amp.gain.setValueAtTime(0.32 * vel, now);
    amp.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(amp);
    amp.connect(out);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playPortalWarp(pan = 0) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    if (this.activeVoices >= this.maxVoices) return;
    const now = this.ctx.currentTime;
    this._trackVoice(0.24);
    const out = this._createPanner(pan);
    const osc = ctxOsc(this.ctx, 'sine');
    const amp = this.ctx.createGain();
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.16);
    amp.gain.setValueAtTime(0.001, now);
    amp.gain.linearRampToValueAtTime(0.09, now + 0.03);
    amp.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
    osc.connect(amp);
    amp.connect(out);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playVictoryFanfare() {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const chordDegrees = [0, 2, 4, 5, 7, 9];
    chordDegrees.forEach((deg, idx) => {
      setTimeout(() => {
        this.playNote({
          instrument: 'marimba',
          degree: deg + 2,
          velocity: 0.72,
          pan: -0.4 + idx * 0.16,
        });
      }, idx * 75);
    });
  }
}

function ctxOsc(ctx, type) {
  const o = ctx.createOscillator();
  o.type = type;
  return o;
}
