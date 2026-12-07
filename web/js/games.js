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
  {
    slot: 3,
    id: 'neon-bastion',
    title: 'Neon Bastion',
    tag: 'TOWER DEFENSE',
    href: '/games/neon-bastion/',
    accent: '#a78bfa',
    preview: 'bastion',
  },
  {
    slot: 4,
    id: 'pulse-snake',
    title: 'Pulse Snake',
    tag: 'ARCADE · SWIPE',
    href: '/games/pulse-snake/',
    accent: '#34d399',
    preview: 'snake',
  },
  {
    slot: 5,
    id: 'out-of-the-box',
    title: 'Out of the Box',
    tag: 'CAT · CHAOS',
    href: '/games/out-of-the-box/',
    accent: '#fbbf24',
    preview: 'catbox',
  },
  {
    slot: 6,
    id: 'dark-matter',
    title: 'Dark Matter',
    tag: 'BLACKMATTER',
    href: '/games/dark-matter/',
    accent: '#8b5cf6',
    preview: 'darkmatter',
  },
];
