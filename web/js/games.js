// Declarative 16-slot (4x4) game registry for Traceflow Arcade.
// To add a new game to an open slot, drop its folder under web/games/<id>/
// and add an entry below.

export const TOTAL_SLOTS = 16;

export const GAMES = [
  {
    slot: 1,
    id: 'orbital-synth',
    title: 'Orbital Synth',
    tag: 'MUSIC · SANDBOX',
    href: '/games/orbital-synth/',
    accent: '#38bdf8',
    preview: 'orbital',
  },
  {
    slot: 2,
    id: 'core-breaker',
    title: 'Core Breaker',
    tag: '360° ARKANOID',
    href: '/games/core-breaker/',
    accent: '#f472b6',
    preview: 'breaker',
  },
];
