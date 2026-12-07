// Declarative 16-slot (4x4) Mobile Arcade registry + Desktop Studio & Command Suite.
// To add a new mobile game to an open slot, drop its folder under web/games/<id>/
// and claim an open slot in GAMES below.

export const TOTAL_SLOTS = 16;

export const GAMES = [
  {
    slot: 1,
    id: 'core-breaker',
    title: 'Core Breaker',
    tag: '360° ARKANOID',
    href: '/games/core-breaker/',
    accent: '#f472b6',
    preview: 'breaker',
    scored: true,
    stagePrefix: 'SEC ',
  },
  {
    slot: 2,
    id: 'neon-bastion',
    title: 'Neon Bastion',
    tag: 'TOWER DEFENSE',
    href: '/games/neon-bastion/',
    accent: '#a78bfa',
    preview: 'bastion',
    scored: true,
    stagePrefix: 'W',
  },
  {
    slot: 3,
    id: 'pulse-snake',
    title: 'Pulse Snake',
    tag: 'ARCADE · SWIPE',
    href: '/games/pulse-snake/',
    accent: '#34d399',
    preview: 'snake',
    scored: true,
    stagePrefix: 'LV ',
  },
  {
    slot: 4,
    id: 'out-of-the-box',
    title: 'Out of the Box',
    tag: 'CAT · CHAOS',
    href: '/games/out-of-the-box/',
    accent: '#fbbf24',
    preview: 'catbox',
    scored: true,
    stagePrefix: 'W',
  },
  {
    slot: 5,
    id: 'dark-matter',
    title: 'Dark Matter',
    tag: 'BLACKMATTER',
    href: '/games/dark-matter/',
    accent: '#8b5cf6',
    preview: 'darkmatter',
    scored: true,
    stagePrefix: 'Z',
  },
  {
    slot: 6,
    id: 'neon-sling',
    title: 'Neon Sling',
    tag: 'GRAPPLE RUN',
    href: '/games/neon-sling/',
    accent: '#22d3ee',
    preview: 'sling',
    scored: true,
    stagePrefix: 'G',
  },
  {
    slot: 7,
    id: 'saucer-zap',
    title: 'Saucer Zap',
    tag: 'LASER · UFO HUNT',
    href: '/games/saucer-zap/',
    accent: '#a3e635',
    preview: 'saucer',
    scored: true,
    stagePrefix: 'R',
  },
];

export const DESKTOP_GAMES = [
  {
    id: 'orbital-synth',
    title: 'Orbital Synth',
    tag: 'DESKTOP STUDIO · MUSIC SANDBOX',
    desc: 'Gravity-driven generative synth studio with 5 procedural voices, 8 Harmony Puzzles, saved patch library, keyboard shortcuts, and stereo WAV export.',
    href: '/games/orbital-synth/',
    accent: '#38bdf8',
    preview: 'orbital',
    scored: false,
  },
  {
    id: 'neon-bastion-desktop',
    title: 'Neon Bastion: Overdrive',
    tag: 'DESKTOP COMMAND · TD + NEON NUKE',
    desc: 'Widescreen high-intensity tower defense: Pulse Flak, Helios Lasers, Homing Rockets, Cluster Grenades, Gunship Drones, Killstreak Announcer & ☢ Neon Nuke.',
    href: '/games/neon-bastion-desktop/',
    accent: '#f97316',
    preview: 'overdrive',
    scored: true,
    stagePrefix: 'W',
  },
];

export const ALL_SCORED_GAMES = [...GAMES, ...DESKTOP_GAMES].filter((g) => g.scored);
