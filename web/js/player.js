// Shared persistent player callsign & 1-tap random name generator for Traceflow Arcade.

const PLAYER_KEY = 'traceflow-arcade:player-name:v1';

const ADJECTIVES = [
  'Neon', 'Orbit', 'Laser', 'Hyper', 'Turbo', 'Pulse',
  'Pixel', 'Nova', 'Astro', 'Cyber', 'Solar', 'Synth',
  'Sonic', 'Prism', 'Flux', 'Void', 'Spark', 'Lunar',
  'Warp', 'Apex', 'Echo', 'Volt', 'Hex', 'Zero',
];

const NOUNS = [
  'Otter', 'Cat', 'Fox', 'Lynx', 'Owl', 'Duck', 'Mochi', 'Pug',
  'Frog', 'Panda', 'Wolf', 'Hawk', 'Koala', 'Tiger', 'Ferret',
  'Squid', 'Gecko', 'Raven', 'Corgi', 'Shark', 'Sloth', 'Viper',
];

export function randomPlayerName() {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)];
  const num = Math.floor(10 + Math.random() * 89);
  return `${adj}${noun}${num}`.slice(0, 14);
}

export function getPlayerName() {
  try {
    const saved = (localStorage.getItem(PLAYER_KEY) || '').trim();
    if (saved) return saved.slice(0, 14);
  } catch { /* ignore */ }
  const generated = randomPlayerName();
  setPlayerName(generated);
  return generated;
}

export function setPlayerName(name) {
  const clean = String(name || '').trim().slice(0, 14);
  if (!clean) return '';
  try {
    localStorage.setItem(PLAYER_KEY, clean);
  } catch { /* ignore */ }
  return clean;
}

// Enhances any game's score-form with persisted player tag + 1-tap 🎲 randomizer button.
export function wireScoreForm(formEl, inputEl) {
  if (!formEl || !inputEl) return;
  inputEl.value = getPlayerName();

  if (!formEl.querySelector('.dice-btn')) {
    const dice = document.createElement('button');
    dice.type = 'button';
    dice.className = 'dice-btn';
    dice.title = 'Roll random arcade name';
    dice.setAttribute('aria-label', 'Roll random arcade name');
    dice.textContent = '🎲';
    dice.style.cssText = [
      'border:1px solid rgba(148,163,184,0.28)',
      'background:rgba(15,23,42,0.9)',
      'color:#f8fafc',
      'border-radius:10px',
      'padding:0 10px',
      'font-size:16px',
      'cursor:pointer',
      'flex-shrink:0',
    ].join(';');
    dice.addEventListener('click', () => {
      const next = randomPlayerName();
      inputEl.value = next;
      setPlayerName(next);
    });
    inputEl.insertAdjacentElement('afterend', dice);
  }

  inputEl.addEventListener('change', () => {
    if (inputEl.value.trim()) setPlayerName(inputEl.value);
  });

  formEl.addEventListener('submit', () => {
    const v = inputEl.value.trim() || randomPlayerName();
    inputEl.value = v;
    setPlayerName(v);
  }, true);
}
