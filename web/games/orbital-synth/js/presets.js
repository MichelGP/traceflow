// Curated starter contraptions for Orbital Synth Sandbox mode.

export const PRESETS = [
  {
    id: 'solar-polyrhythm',
    name: 'Solar Polyrhythm',
    subtitle: '2:3 harmonic waterfall curving around a central gravity sun with portal loop',
    scale: 'pentatonicMinor',
    root: 0, // C
    state: {
      bpm: 118,
      worldGravity: 185,
      wallBounce: false,
      elements: [
        // Twin polyrhythmic emitters (2 beats vs 3 beats)
        { type: 'emitter', x: 195, y: 100, angle: 0.25, speed: 285, rateBeats: 2, phaseBeats: 0, orbLife: 20, color: '#38bdf8' },
        { type: 'emitter', x: 1005, y: 100, angle: Math.PI - 0.25, speed: 285, rateBeats: 3, phaseBeats: 0.5, orbLife: 20, color: '#c084fc' },

        // Central gravity sun bending trajectories inward
        { type: 'well', x: 600, y: 310, strength: 72000, radius: 27, repulse: false },

        // Upper harmonic wings (Glass Marimba)
        { type: 'bar', x1: 295, y1: 275, x2: 445, y2: 325, instrument: 'marimba', autoPitch: true, restitution: 0.94 },
        { type: 'bar', x1: 905, y1: 275, x2: 755, y2: 325, instrument: 'marimba', autoPitch: true, restitution: 0.94 },

        // Mid melodic catchers (Analog Synth & Pluck Harp)
        { type: 'bar', x1: 195, y1: 465, x2: 385, y2: 535, instrument: 'synth', autoPitch: true, restitution: 0.96 },
        { type: 'bar', x1: 1005, y1: 465, x2: 815, y2: 535, instrument: 'harp', autoPitch: true, restitution: 0.96 },

        // Deep bass funnel
        { type: 'bar', x1: 365, y1: 595, x2: 565, y2: 668, instrument: 'bass', autoPitch: true, restitution: 0.9 },
        { type: 'bar', x1: 835, y1: 595, x2: 635, y2: 668, instrument: 'bass', autoPitch: true, restitution: 0.9 },

        // Cosmic drum bumpers
        { type: 'drum', x: 475, y: 445, radius: 26, drumIndex: 2, restitution: 1.04 },
        { type: 'drum', x: 725, y: 445, radius: 26, drumIndex: 1, restitution: 1.04 },
        { type: 'drum', x: 600, y: 535, radius: 29, drumIndex: 0, restitution: 1.06 },

        // Recycling wormhole pair: catch -> top drop
        { type: 'portal', x: 470, y: 580, pairId: 'A', exitAngle: null, radius: 30, color: '#22d3ee' },
        { type: 'portal', x: 600, y: 95, pairId: 'A', exitAngle: Math.PI / 2 + 0.32, radius: 26, color: '#22d3ee' },
      ],
    },
  },
  {
    id: 'neon-pinball',
    name: 'Neon Pinball Groove',
    subtitle: 'Prism-split streams ricocheting across a synthwave drum & bass pinball table',
    scale: 'dorian',
    root: 2, // D
    state: {
      bpm: 124,
      worldGravity: 255,
      wallBounce: true,
      elements: [
        { type: 'emitter', x: 160, y: 105, angle: 0.25, speed: 360, rateBeats: 2, phaseBeats: 0, orbLife: 16, color: '#f472b6' },
        { type: 'splitter', x: 385, y: 185, spreadDeg: 25, radius: 23, instrument: 'harp', degree: 10 },

        // Pinball bumper triangle
        { type: 'drum', x: 600, y: 235, radius: 30, drumIndex: 0, restitution: 1.12 },
        { type: 'drum', x: 485, y: 360, radius: 26, drumIndex: 1, restitution: 1.1 },
        { type: 'drum', x: 715, y: 360, radius: 26, drumIndex: 2, restitution: 1.1 },

        // Side kickers
        { type: 'bar', x1: 145, y1: 310, x2: 245, y2: 430, instrument: 'synth', autoPitch: true, restitution: 1.02 },
        { type: 'bar', x1: 1055, y1: 310, x2: 955, y2: 430, instrument: 'synth', autoPitch: true, restitution: 1.02 },

        // Flipper bars
        { type: 'bar', x1: 270, y1: 590, x2: 530, y2: 655, instrument: 'bass', autoPitch: true, restitution: 1.05 },
        { type: 'bar', x1: 930, y1: 590, x2: 670, y2: 655, instrument: 'bass', autoPitch: true, restitution: 1.05 },

        // High melody chimes
        { type: 'bar', x1: 775, y1: 145, x2: 880, y2: 195, instrument: 'marimba', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 870, y1: 240, x2: 960, y2: 290, instrument: 'marimba', autoPitch: true, restitution: 0.98 },

        // Center repulsor to keep the rally alive
        { type: 'well', x: 600, y: 650, strength: 88000, radius: 24, repulse: true },
      ],
    },
  },
  {
    id: 'portal-cascade',
    name: 'Portal Cascade',
    subtitle: 'Infinite wormhole staircase cycling through shimmering Lydian harp chords',
    scale: 'lydian',
    root: 5, // F
    state: {
      bpm: 112,
      worldGravity: 215,
      wallBounce: false,
      elements: [
        { type: 'emitter', x: 120, y: 145, angle: 0.06, speed: 265, rateBeats: 2, phaseBeats: 0, orbLife: 24, color: '#34d399' },
        { type: 'emitter', x: 120, y: 230, angle: 0.04, speed: 255, rateBeats: 3, phaseBeats: 1, orbLife: 24, color: '#38bdf8' },

        // Ascending pitch staircase (progressively shorter bars)
        { type: 'bar', x1: 180, y1: 315, x2: 365, y2: 340, instrument: 'bass', autoPitch: true, restitution: 0.94 },
        { type: 'bar', x1: 405, y1: 405, x2: 580, y2: 430, instrument: 'harp', autoPitch: true, restitution: 0.94 },
        { type: 'bar', x1: 625, y1: 495, x2: 790, y2: 518, instrument: 'marimba', autoPitch: true, restitution: 0.94 },
        { type: 'bar', x1: 825, y1: 585, x2: 975, y2: 605, instrument: 'synth', autoPitch: true, restitution: 0.92 },

        // Upper return melodies
        { type: 'bar', x1: 465, y1: 190, x2: 620, y2: 215, instrument: 'marimba', autoPitch: true, restitution: 0.94 },
        { type: 'bar', x1: 710, y1: 275, x2: 865, y2: 300, instrument: 'harp', autoPitch: true, restitution: 0.94 },

        // Hi-hat accent & wormhole loop back to top
        { type: 'drum', x: 965, y: 385, radius: 24, drumIndex: 2, restitution: 1.02 },
        { type: 'portal', x: 1030, y: 530, pairId: 'A', exitAngle: null, radius: 32, color: '#22d3ee' },
        { type: 'portal', x: 360, y: 95, pairId: 'A', exitAngle: 0.16, radius: 25, color: '#22d3ee' },
      ],
    },
  },
  {
    id: 'euclidean-clockwork',
    name: 'Euclidean Clockwork',
    subtitle: 'Zero-G hexagonal chamber with twin gravity wells weaving Hirajoshi polyrhythms',
    scale: 'hirajoshi',
    root: 9, // A
    state: {
      bpm: 126,
      worldGravity: 0,
      wallBounce: true,
      elements: [
        { type: 'emitter', x: 250, y: 245, angle: 0.26, speed: 325, rateBeats: 2, phaseBeats: 0, orbLife: 20, color: '#c084fc' },
        { type: 'emitter', x: 950, y: 495, angle: Math.PI + 0.26, speed: 325, rateBeats: 3, phaseBeats: 0.5, orbLife: 20, color: '#38bdf8' },

        // Twin binary star attractors + center prism
        { type: 'well', x: 475, y: 370, strength: 105000, radius: 26, repulse: false },
        { type: 'well', x: 725, y: 370, strength: 105000, radius: 26, repulse: false },
        { type: 'splitter', x: 600, y: 370, spreadDeg: 22, radius: 24, instrument: 'marimba', degree: 11 },

        // Hexagonal resonator ring
        { type: 'bar', x1: 400, y1: 105, x2: 800, y2: 105, instrument: 'harp', autoPitch: false, degree: 6, restitution: 0.99 },
        { type: 'bar', x1: 400, y1: 635, x2: 800, y2: 635, instrument: 'bass', autoPitch: false, degree: 2, restitution: 0.99 },
        { type: 'bar', x1: 185, y1: 235, x2: 345, y2: 120, instrument: 'marimba', autoPitch: true, restitution: 0.99 },
        { type: 'bar', x1: 1015, y1: 235, x2: 855, y2: 120, instrument: 'synth', autoPitch: true, restitution: 0.99 },
        { type: 'bar', x1: 185, y1: 505, x2: 345, y2: 620, instrument: 'synth', autoPitch: true, restitution: 0.99 },
        { type: 'bar', x1: 1015, y1: 505, x2: 855, y2: 620, instrument: 'marimba', autoPitch: true, restitution: 0.99 },

        { type: 'drum', x: 175, y: 370, radius: 24, drumIndex: 3, restitution: 1.02 },
        { type: 'drum', x: 1025, y: 370, radius: 24, drumIndex: 2, restitution: 1.02 },
      ],
    },
  },
  {
    id: 'ambient-drift',
    name: 'Ambient Constellations',
    subtitle: 'Slow zero-G orbital sculpture for meditative generative soundscapes',
    scale: 'lydian',
    root: 0, // C
    state: {
      bpm: 92,
      worldGravity: 0,
      wallBounce: true,
      elements: [
        { type: 'emitter', x: 170, y: 370, angle: -0.32, speed: 245, rateBeats: 3, phaseBeats: 0, orbLife: 28, color: '#38bdf8' },
        { type: 'emitter', x: 1030, y: 370, angle: Math.PI - 0.32, speed: 245, rateBeats: 4, phaseBeats: 1.5, orbLife: 28, color: '#34d399' },

        { type: 'well', x: 430, y: 275, strength: 82000, radius: 28, repulse: false },
        { type: 'well', x: 770, y: 465, strength: 82000, radius: 28, repulse: false },
        { type: 'well', x: 600, y: 370, strength: 48000, radius: 22, repulse: true },

        { type: 'bar', x1: 310, y1: 575, x2: 560, y2: 605, instrument: 'harp', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 640, y1: 135, x2: 890, y2: 165, instrument: 'harp', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 900, y1: 245, x2: 975, y2: 455, instrument: 'marimba', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 225, y1: 285, x2: 300, y2: 495, instrument: 'marimba', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 490, y1: 215, x2: 625, y2: 185, instrument: 'synth', autoPitch: true, restitution: 0.98 },
        { type: 'bar', x1: 575, y1: 555, x2: 710, y2: 525, instrument: 'synth', autoPitch: true, restitution: 0.98 },
      ],
    },
  },
];
