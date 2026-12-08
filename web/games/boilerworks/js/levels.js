// 10 Portrait Drafting Contracts + Free Sketch Sandbox for Boilerworks (Phone Edition, 9x12 grid).

export const PHONE_COLS = 9;
export const PHONE_ROWS = 12;

export const PHONE_LEVELS = [
  {
    id: 1,
    name: '01 · Warm Tap',
    budget: 140,
    goalText: 'Deliver 10L of Hot Water (≥55°C)',
    hint: 'Drag Pipes from the spigot to the tank, then place 🔥 Fire directly under a pipe or Vat.',
    fixed: [
      { c: 1, r: 2, type: 'source', sourceFluid: 'water', sourceTemp: 18, label: 'WATER' },
      { c: 7, r: 8, type: 'drain', targetFluid: 'water', minTemp: 55, targetAmount: 10, label: 'HOT H2O' },
    ],
  },
  {
    id: 2,
    name: '02 · Over the Wall',
    budget: 170,
    goalText: 'Pump 12L of Water over the steel wall',
    hint: 'Place a ⚙️ Pump pointing UP (tap it to rotate) and pipe water cleanly over the bulkhead.',
    fixed: [
      { c: 1, r: 8, type: 'source', sourceFluid: 'water', sourceTemp: 18, label: 'WATER' },
      { c: 4, r: 5, type: 'wall' }, { c: 4, r: 6, type: 'wall' }, { c: 4, r: 7, type: 'wall' },
      { c: 4, r: 8, type: 'wall' }, { c: 4, r: 9, type: 'wall' }, { c: 4, r: 10, type: 'wall' }, { c: 4, r: 11, type: 'wall' },
      { c: 7, r: 8, type: 'drain', targetFluid: 'water', targetAmount: 12, label: 'WATER' },
    ],
  },
  {
    id: 3,
    name: '03 · Copper Still',
    budget: 200,
    goalText: 'Distill 10L of Pure Water from Muddy Brine',
    hint: 'Pipe Brine into a ♨️ Boiler above 🔥 Fire. Rising Steam enters a ❄️ Condenser → Pure Water!',
    fixed: [
      { c: 1, r: 7, type: 'source', sourceFluid: 'brine', sourceTemp: 20, label: 'BRINE' },
      { c: 7, r: 7, type: 'drain', targetFluid: 'distilled', targetAmount: 10, label: 'PURE' },
    ],
  },
  {
    id: 4,
    name: '04 · Sweet Belt',
    budget: 220,
    goalText: 'Brew 10L of Golden Syrup using a Lopende Band',
    hint: 'Drag a ➡️ Belt under the Sugar Hopper to drop cubes into a warm 🌀 Mixer (put 🔥 below it!).',
    fixed: [
      { c: 1, r: 2, type: 'hopper', hopperSolid: 'sugar' },
      { c: 1, r: 6, type: 'source', sourceFluid: 'water', sourceTemp: 20, label: 'WATER' },
      { c: 7, r: 10, type: 'drain', targetFluid: 'syrup', minTemp: 40, targetAmount: 10, label: 'SYRUP' },
    ],
  },
  {
    id: 5,
    name: '05 · Emerald Blend',
    budget: 210,
    goalText: 'Mix 12L of Emerald Elixir',
    hint: 'Route both Cold Water and Amber Extract into a 🌀 Paddle Mixer, then drain to the tank.',
    fixed: [
      { c: 1, r: 2, type: 'source', sourceFluid: 'water', sourceTemp: 18, label: 'WATER' },
      { c: 7, r: 2, type: 'source', sourceFluid: 'extract', sourceTemp: 22, label: 'EXTR' },
      { c: 4, r: 10, type: 'drain', targetFluid: 'elixir', targetAmount: 12, label: 'ELIXIR' },
    ],
  },
  {
    id: 6,
    name: '06 · Steam Turbine',
    budget: 260,
    goalText: 'Deliver 10L Pure Water while spinning a ⚡ Turbine',
    hint: 'Boil Water (boost Fire with Coal on a ➡️ Belt!) → route Steam through ⚡ Turbine → ❄️ Condenser!',
    fixed: [
      { c: 7, r: 1, type: 'hopper', hopperSolid: 'coal' },
      { c: 1, r: 8, type: 'source', sourceFluid: 'water', sourceTemp: 18, label: 'WATER' },
      { c: 7, r: 10, type: 'drain', targetFluid: 'distilled', requirePower: true, targetAmount: 10, label: 'PURE⚡' },
    ],
  },
  {
    id: 7,
    name: '07 · Molten Caramel',
    budget: 250,
    goalText: 'Cook 10L of Molten Caramel (≥85°C)',
    hint: 'Drop Sugar into a warm 🌀 Mixer to create Syrup, then heat it past 88°C over 🔥 Fire!',
    fixed: [
      { c: 1, r: 1, type: 'hopper', hopperSolid: 'sugar' },
      { c: 1, r: 5, type: 'source', sourceFluid: 'water', sourceTemp: 20, label: 'WATER' },
      { c: 7, r: 10, type: 'drain', targetFluid: 'caramel', minTemp: 85, targetAmount: 10, label: 'CARML' },
    ],
  },
  {
    id: 8,
    name: '08 · Neon Fizz Lab',
    budget: 295,
    goalText: 'Bottle 10L of Chilled Neon Fizz Soda (≤40°C)',
    hint: 'Warm Syrup (Water+Sugar) → cool via ❄️ Condenser → mix with Fizz Berries in a 2nd cool 🌀 Mixer!',
    fixed: [
      { c: 1, r: 0, type: 'hopper', hopperSolid: 'sugar' },
      { c: 1, r: 3, type: 'source', sourceFluid: 'water', sourceTemp: 20, label: 'WATER' },
      { c: 7, r: 4, type: 'hopper', hopperSolid: 'herb' },
      { c: 4, r: 11, type: 'drain', targetFluid: 'fizz', maxTemp: 40, targetAmount: 10, label: 'FIZZ' },
    ],
  },
  {
    id: 9,
    name: '09 · Cryo Coolant',
    budget: 300,
    goalText: 'Synthesize 10L of Cryo Coolant (≤45°C)',
    hint: 'Distill Brine into pure Water (♨️ Boiler + ❄️ Condenser), then drop Cryo Ore into a cool 🌀 Mixer!',
    fixed: [
      { c: 1, r: 8, type: 'source', sourceFluid: 'brine', sourceTemp: 20, label: 'BRINE' },
      { c: 7, r: 1, type: 'hopper', hopperSolid: 'ore' },
      { c: 4, r: 7, type: 'wall' }, { c: 4, r: 8, type: 'wall' }, { c: 4, r: 9, type: 'wall' }, { c: 4, r: 10, type: 'wall' }, { c: 4, r: 11, type: 'wall' },
      { c: 7, r: 10, type: 'drain', targetFluid: 'coolant', maxTemp: 45, targetAmount: 10, label: 'COOL' },
    ],
  },
  {
    id: 10,
    name: '10 · Grand Contraption',
    budget: 350,
    goalText: 'Deliver 12L Turbine-Powered Cryo Coolant (≤42°C)',
    hint: 'Coal-fired Boiler → ⚡ Turbine → ❄️ Condenser → Cryo Ore Belt → 🌀 Mixer → Output Tank!',
    fixed: [
      { c: 1, r: 1, type: 'hopper', hopperSolid: 'coal' },
      { c: 7, r: 1, type: 'hopper', hopperSolid: 'ore' },
      { c: 1, r: 8, type: 'source', sourceFluid: 'brine', sourceTemp: 20, label: 'BRINE' },
      { c: 7, r: 10, type: 'drain', targetFluid: 'coolant', maxTemp: 42, requirePower: true, targetAmount: 12, label: 'COOL⚡' },
    ],
  },
  {
    id: 99,
    name: 'Free Sketch Sandbox',
    sandbox: true,
    budget: 9999,
    goalText: 'Unlimited drafting board — tap spigots/hoppers to cycle inputs & discover all 11 recipes!',
    hint: 'Experiment freely with fire, boilers, steam turbines, condensers, mixers & lopende banden.',
    fixed: [],
    starter: [
      { c: 1, r: 1, type: 'source', sourceFluid: 'water', sourceTemp: 18 },
      { c: 4, r: 1, type: 'hopper', hopperSolid: 'sugar' },
      { c: 7, r: 1, type: 'hopper', hopperSolid: 'coal' },
    ],
  },
];
