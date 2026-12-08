// Shared 2D Cutaway Contraption Simulation Engine for Boilerworks (Phone & Desktop).
// Full multi-directional hydraulic pressure propagation, one-way pumps, strict fluid mass
// conservation, open-flame burners, coal backdrafts, copper boilers, cryo condensers,
// paddle mixers, lopende banden (conveyor belts), steam turbines, and 10 epic visual failures!

export const SUBSTANCES = {
  water:      { id: 'water',      name: 'Cold Water',        color: '#38bdf8', glow: '#7dd3fc', gas: false, desc: 'Fresh workshop tap water.' },
  brine:      { id: 'brine',      name: 'Muddy Brine',       color: '#5f9ea0', glow: '#99c2a2', gas: false, desc: 'Salty murky water — boil & condense to purify.' },
  extract:    { id: 'extract',    name: 'Amber Extract',     color: '#f59e0b', glow: '#fcd34d', gas: false, desc: 'Rich botanical concentrate for blending.' },
  steam:      { id: 'steam',      name: 'Live Steam',        color: '#e2e8f0', glow: '#ffffff', gas: true,  desc: 'Rises upward, spins Turbines, condenses to pure water.' },
  supersteam: { id: 'supersteam', name: 'Superheated Steam', color: '#fb7185', glow: '#fda4af', gas: true,  desc: 'Blazing high-pressure vapor (>145°C). Beware Turbine overspeed!' },
  distilled:  { id: 'distilled',  name: 'Distilled Water',   color: '#67e8f9', glow: '#cffafe', gas: false, desc: 'Ultra-pure water condensed from steam.' },
  syrup:      { id: 'syrup',      name: 'Golden Syrup',      color: '#fbbf24', glow: '#fef08a', gas: false, desc: 'Warm water + Sugar cubes dissolved in a Mixer/Vat.' },
  elixir:     { id: 'elixir',     name: 'Emerald Elixir',    color: '#34d399', glow: '#a7f3d0', gas: false, desc: 'Water + Amber Extract blended in a Paddle Mixer.' },
  fizz:       { id: 'fizz',       name: 'Neon Fizz Soda',    color: '#f472b6', glow: '#fbcfe8', gas: false, desc: 'Chilled Syrup/Elixir (≤42°C) + Fizz Berries in Mixer.' },
  coolant:    { id: 'coolant',    name: 'Cryo Coolant',      color: '#22d3ee', glow: '#a5f3fc', gas: false, desc: 'Distilled Water + Cryo Ore mixed cool (≤48°C).' },
  caramel:    { id: 'caramel',    name: 'Molten Caramel',    color: '#ea580c', glow: '#fdba74', gas: false, desc: 'Golden Syrup cooked hot (≥88°C). Don’t burn past 125°C!' },
  tar:        { id: 'tar',        name: 'Burnt Tar Goo',     color: '#3b1f14', glow: '#9a3412', gas: false, viscous: true, desc: 'Scorched Syrup/Caramel (>125°C) — clogs pipes & jams Mixers!' },
};

export const SOLIDS = {
  coal:  { id: 'coal',  name: 'Coal',       color: '#475569', accent: '#fb923c', desc: 'Drop into a Fire Burner to supercharge flames (watch for Backdraft!).' },
  sugar: { id: 'sugar', name: 'Sugar Cube', color: '#fef9c3', accent: '#facc15', desc: 'Drop into warm Water in a Mixer/Vat for Syrup.' },
  herb:  { id: 'herb',  name: 'Fizz Berry', color: '#e879f9', accent: '#f472b6', desc: 'Drop into chilled Syrup/Elixir for Neon Fizz Soda.' },
  ore:   { id: 'ore',   name: 'Cryo Ore',   color: '#06b6d4', accent: '#a5f3fc', desc: 'Drop into Distilled Water in a Mixer for Coolant.' },
};

export const TOOLS = [
  { id: 'pipe',      name: 'Pipe',      short: 'Pipe',   cost: 5,  key: '1', icon: '╋', color: '#94a3b8', desc: 'Drag to draw seamless cutaway pipes. Downward ends pour like faucets.' },
  { id: 'burner',    name: 'Fire',      short: 'Fire',   cost: 20, key: '2', icon: '🔥', color: '#fb923c', desc: 'Open flame heater. Place under Boilers, Vats, or Pipes. Coal boosts heat!' },
  { id: 'boiler',    name: 'Boiler',    short: 'Boiler', cost: 30, key: '3', icon: '♨️', color: '#d97706', desc: 'Copper pressure vessel. Boils liquids to rising Steam (needs top vent!).' },
  { id: 'condenser', name: 'Condenser', short: 'Cooler', cost: 28, key: '4', icon: '❄️', color: '#22d3ee', desc: 'Cryo cooling coil. Chills hot fluids & condenses Steam to Distilled Water.' },
  { id: 'pump',      name: 'Pump',      short: 'Pump',   cost: 22, key: '5', icon: '⚙️', color: '#38bdf8', desc: 'One-way high-pressure impeller. Pushes fluid around elbows & uphill! [R] rotates.' },
  { id: 'vat',       name: 'Vat',       short: 'Vat',    cost: 22, key: '6', icon: '🧪', color: '#60a5fa', desc: 'Open-top glass tank. Catches overhead pours & conveyor solids (can overflow!).' },
  { id: 'mixer',     name: 'Mixer',     short: 'Mixer',  cost: 34, key: '7', icon: '🌀', color: '#34d399', desc: 'Open tank with spinning paddle. Blends fluids & dissolves conveyor solids.' },
  { id: 'belt',      name: 'Belt',      short: 'Belt',   cost: 10, key: '8', icon: '➡️', color: '#eab308', desc: 'Lopende band (conveyor). Drag left/right to move coal, sugar & crystals.' },
  { id: 'turbine',   name: 'Turbine',   short: 'Turb',   cost: 35, key: '9', icon: '⚡', color: '#e879f9', desc: 'Steam-driven wheel. Spins on steam to power Pumps, Mixers & Belts!' },
  { id: 'valve',     name: 'Valve',     short: 'Valve',  cost: 12, key: '0', icon: '⊗', color: '#f43f5e', desc: 'Throttle or pressure-relief valve. Tap to cycle Open / Half / Shut / Relief.' },
  { id: 'erase',     name: 'Erase',     short: 'Erase',  cost: 0,  key: 'X', icon: '✕', color: '#94a3b8', desc: 'Remove placed components and refund 100% of their budget cost.' },
];

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

export const FLUID_CELL_TYPES = new Set([
  'pipe', 'valve', 'pump', 'boiler', 'condenser', 'vat', 'mixer', 'turbine', 'source', 'drain',
]);

export const OPEN_TOP_TYPES = new Set(['vat', 'mixer', 'drain']);

const DIRS = [
  { dx: 1, dy: 0 },  // 0: East
  { dx: 0, dy: 1 },  // 1: South
  { dx: -1, dy: 0 }, // 2: West
  { dx: 0, dy: -1 }, // 3: North
];

const SKETCHBOOK_KEY = 'traceflow-boilerworks:discovered:v1';

export function loadDiscoveredRecipes() {
  try {
    const arr = JSON.parse(localStorage.getItem(SKETCHBOOK_KEY) || '[]');
    if (Array.isArray(arr)) return new Set(['water', ...arr]);
  } catch { /* ignore */ }
  return new Set(['water']);
}

export function saveDiscoveredRecipes(set) {
  try {
    localStorage.setItem(SKETCHBOOK_KEY, JSON.stringify(Array.from(set)));
  } catch { /* ignore */ }
}

function makeCell(col, row, type = 'empty', opts = {}) {
  const cap = type === 'vat' || type === 'mixer' ? 4.0 : (type === 'boiler' ? 3.2 : (type === 'drain' ? 5.0 : 1.5));
  return {
    col,
    row,
    type,
    fixed: !!opts.fixed,
    dir: opts.dir ?? (type === 'pump' ? 3 : 0), // Pump defaults UP, Belt defaults RIGHT
    throttle: opts.throttle ?? 1.0,
    valveMode: opts.valveMode || 'open', // 'open' | 'half' | 'shut' | 'relief'
    // Fluid state
    fluid: opts.fluid || null,
    amount: opts.amount || 0,
    visFluid: null,
    visFlow: 0,
    faucetAcc: 0,
    cap,
    temp: opts.temp ?? 20,
    secondary: null,
    pressure: 0,
    head: 0,
    flowX: 0,
    flowY: 0,
    // Machine & Failure state (10 epic failure modes!)
    solids: [],
    coalTimer: 0,
    backdraft: 0,     // Failure #6: Coal furnace backdraft flare!
    extinguished: 0,  // Failure #3: Water doused fire!
    rpm: 0,
    tripTimer: 0,     // Failure #8: Turbine overspeed electric trip!
    rattle: 0,
    stress: 0,        // Builds toward Failure #2 Pipe Burst!
    crack: 0,         // Visible spiderweb crack overlay (Pipe Burst & Thermal Shock)
    burstTimer: 0,    // Active pressurized spray jet!
    burstAngle: -Math.PI / 2,
    overflow: 0,      // Failure #4: Vat / Mixer rim waterfall overflow!
    frozen: 0,        // Failure #5: Cryo freeze-plug ice block!
    coldHold: 0,
    shockCooldown: 0, // Failure #10: Thermal shock cooldown
    mixPhase: Math.random() * 6.28,
    // Source / Hopper / Drain specs
    sourceFluid: opts.sourceFluid || 'water',
    sourceTemp: opts.sourceTemp ?? 18,
    sourceRate: opts.sourceRate ?? 3.2,
    hopperSolid: opts.hopperSolid || 'sugar',
    hopperRate: opts.hopperRate ?? 2.3,
    hopperTimer: 0.4,
    // Drain target spec
    targetFluid: opts.targetFluid || null,
    targetSolid: opts.targetSolid || null,
    targetAmount: opts.targetAmount ?? 14,
    minTemp: opts.minTemp ?? null,
    maxTemp: opts.maxTemp ?? null,
    requirePower: !!opts.requirePower,
    delivered: 0,
    statusHint: '',
    label: opts.label || '',
    cost: opts.fixed ? 0 : (TOOL_BY_ID[type]?.cost || 0),
  };
}

export class BoilerSim {
  constructor(cols, rows, callbacks = {}) {
    this.cols = cols;
    this.rows = rows;
    this.callbacks = callbacks;
    this.grid = [];
    this.solids = [];     // Physical falling/rolling chunks
    this.droplets = [];   // Falling liquid pours & burst-pipe spray jets
    this.bubbles = [];    // Steam puffs, bubbles, smoke, splash FX
    this.sparks = [];     // High-velocity incandescent sparks!
    this.shards = [];     // Flying ice crystals / copper rivets / glass splinters!
    this.arcs = [];       // Jagged electric lightning arcs!
    this.rings = [];      // Expanding shockwave rings!
    this.corks = [];      // Spinning flying boiler brass corks!
    this.popups = [];     // Floating callout alerts
    this.shake = 0;
    this.running = false;
    this.time = 0;
    this._simAcc = 0;
    this.simElapsed = 0;
    this.spent = 0;
    this.budget = 250;
    this.blowouts = 0;
    this.failures = 0;
    this.spills = 0;
    this.mechPower = 0;
    this.contractComplete = false;
    this.sandbox = false;
    this.contract = null;
    this.discovered = loadDiscoveredRecipes();
    this.clearGrid();
  }

  clearGrid() {
    this.grid = [];
    for (let r = 0; r < this.rows; r++) {
      const row = [];
      for (let c = 0; c < this.cols; c++) row.push(makeCell(c, r, 'empty'));
      this.grid.push(row);
    }
    this.resetDynamicState();
    this.spent = 0;
  }

  resetDynamicState() {
    this.solids = [];
    this.droplets = [];
    this.bubbles = [];
    this.sparks = [];
    this.shards = [];
    this.arcs = [];
    this.rings = [];
    this.corks = [];
    this.popups = [];
    this.shake = 0;
    this._simAcc = 0;
    this.simElapsed = 0;
    this.blowouts = 0;
    this.failures = 0;
    this.spills = 0;
    this.mechPower = 0;
    this.contractComplete = false;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        cell.fluid = null;
        cell.amount = 0;
        cell.visFluid = null;
        cell.visFlow = 0;
        cell.faucetAcc = 0;
        cell.temp = 20;
        cell.secondary = null;
        cell.pressure = 0;
        cell.head = 0;
        cell.flowX = 0;
        cell.flowY = 0;
        cell.solids = [];
        cell.coalTimer = 0;
        cell.backdraft = 0;
        cell.extinguished = 0;
        cell.rpm = 0;
        cell.tripTimer = 0;
        cell.rattle = 0;
        cell.stress = 0;
        cell.crack = 0;
        cell.burstTimer = 0;
        cell.overflow = 0;
        cell.frozen = 0;
        cell.coldHold = 0;
        cell.shockCooldown = 0;
        cell.delivered = 0;
        cell.statusHint = '';
        cell.hopperTimer = 0.45;
      }
    }
  }

  loadLevel(level) {
    this.running = false;
    this.contract = level;
    this.sandbox = !!level.sandbox;
    this.budget = level.budget ?? 9999;
    this.clearGrid();

    for (const item of (level.fixed || [])) {
      if (item.c < 0 || item.c >= this.cols || item.r < 0 || item.r >= this.rows) continue;
      this.grid[item.r][item.c] = makeCell(item.c, item.r, item.type, { ...item, fixed: true });
    }
    for (const item of (level.starter || [])) {
      if (item.c < 0 || item.c >= this.cols || item.r < 0 || item.r >= this.rows) continue;
      const cell = makeCell(item.c, item.r, item.type, { ...item, fixed: false });
      this.grid[item.r][item.c] = cell;
      this.spent += cell.cost;
    }
    this._recalcSpent();
  }

  exportBlueprint() {
    const items = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type !== 'empty' && !cell.fixed) {
          items.push({
            c, r, type: cell.type, dir: cell.dir,
            throttle: cell.throttle, valveMode: cell.valveMode,
            sourceFluid: cell.sourceFluid, hopperSolid: cell.hopperSolid,
          });
        }
      }
    }
    return { cols: this.cols, rows: this.rows, items };
  }

  importBlueprint(bp) {
    if (!bp || !Array.isArray(bp.items)) return false;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (!this.grid[r][c].fixed) this.grid[r][c] = makeCell(c, r, 'empty');
      }
    }
    for (const it of bp.items) {
      if (it.c < 0 || it.c >= this.cols || it.r < 0 || it.r >= this.rows) continue;
      if (this.grid[it.r][it.c].fixed) continue;
      this.grid[it.r][it.c] = makeCell(it.c, it.r, it.type, it);
    }
    this._recalcSpent();
    this.resetDynamicState();
    return true;
  }

  _recalcSpent() {
    let s = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (!this.grid[r][c].fixed) s += this.grid[r][c].cost || 0;
      }
    }
    this.spent = s;
  }

  cellAt(c, r) {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return null;
    return this.grid[r][c];
  }

  placeTool(c, r, toolId, opts = {}) {
    const cur = this.cellAt(c, r);
    if (!cur) return { ok: false, reason: 'bounds' };
    if (cur.fixed) return { ok: false, reason: 'fixed' };

    if (toolId === 'erase') {
      if (cur.type === 'empty') return { ok: false, reason: 'empty' };
      this.grid[r][c] = makeCell(c, r, 'empty');
      this._recalcSpent();
      return { ok: true, action: 'erase' };
    }

    // Protect spigots & hoppers from accidental overwrite (only Erase removes them in Sandbox!)
    if ((cur.type === 'source' || cur.type === 'hopper') && toolId !== cur.type) {
      return { ok: false, reason: 'protected' };
    }

    // Never let dragging a pipe or belt accidentally overwrite existing machines!
    if (opts.drag && cur.type !== 'empty' && cur.type !== toolId) {
      return { ok: false, reason: 'occupied' };
    }

    if (cur.type === toolId && !opts.drag) {
      return this.interactCell(c, r);
    }
    if (cur.type === toolId && opts.drag) {
      if (toolId === 'belt' && opts.dir != null && cur.dir !== opts.dir) {
        cur.dir = opts.dir;
        return { ok: true, action: 'rotate' };
      }
      return { ok: false, reason: 'same' };
    }

    const def = TOOL_BY_ID[toolId];
    const extraCost = (def?.cost || 0) - (cur.cost || 0);
    if (!this.sandbox && this.spent + extraCost > this.budget) {
      return { ok: false, reason: 'budget', need: this.spent + extraCost - this.budget };
    }

    const next = makeCell(c, r, toolId, { ...opts, fixed: false });
    this.grid[r][c] = next;
    this._recalcSpent();
    return { ok: true, action: 'place', cell: next };
  }

  interactCell(c, r) {
    const cell = this.cellAt(c, r);
    if (!cell || cell.type === 'empty') return { ok: false };
    if (cell.type === 'pump') {
      cell.dir = (cell.dir + 1) % 4;
      return { ok: true, action: 'rotate', msg: `Pump → ${['EAST →', 'SOUTH ↓', '← WEST', '↑ NORTH'][cell.dir]}` };
    }
    if (cell.type === 'belt') {
      cell.dir = cell.dir === 0 ? 2 : 0;
      return { ok: true, action: 'rotate', msg: `Conveyor → ${cell.dir === 0 ? 'RIGHT →' : '← LEFT'}` };
    }
    if (cell.type === 'burner') {
      cell.throttle = cell.throttle < 0.8 ? 1.0 : (cell.throttle < 1.3 ? 1.5 : 0.55);
      const lbl = cell.throttle > 1.2 ? 'HIGH FLAME' : (cell.throttle > 0.8 ? 'MED FLAME' : 'LOW FLAME');
      return { ok: true, action: 'tune', msg: `Burner: ${lbl}` };
    }
    if (cell.type === 'valve') {
      const order = ['open', 'half', 'shut', 'relief'];
      cell.valveMode = order[(order.indexOf(cell.valveMode) + 1) % order.length];
      cell.throttle = cell.valveMode === 'open' ? 1 : (cell.valveMode === 'half' ? 0.45 : (cell.valveMode === 'relief' ? 0.85 : 0));
      return { ok: true, action: 'tune', msg: `Valve: ${cell.valveMode.toUpperCase()}` };
    }
    if (cell.type === 'source' && !cell.fixed) {
      const cycle = ['water', 'brine', 'extract'];
      cell.sourceFluid = cycle[(cycle.indexOf(cell.sourceFluid) + 1) % cycle.length];
      return { ok: true, action: 'tune', msg: `Spigot: ${SUBSTANCES[cell.sourceFluid].name}` };
    }
    if (cell.type === 'hopper' && !cell.fixed) {
      const cycle = ['sugar', 'coal', 'herb', 'ore'];
      cell.hopperSolid = cycle[(cycle.indexOf(cell.hopperSolid) + 1) % cycle.length];
      return { ok: true, action: 'tune', msg: `Hopper: ${SOLIDS[cell.hopperSolid].name}` };
    }
    return { ok: false };
  }

  canFluidConnect(a, b) {
    if (!a || !b) return false;
    return FLUID_CELL_TYPES.has(a.type) && FLUID_CELL_TYPES.has(b.type);
  }

  _isBlocked(cell) {
    return !cell || cell.valveMode === 'shut' || cell.frozen > 0.45;
  }

  _discover(subId, c, r) {
    if (!subId || !SUBSTANCES[subId] || this.discovered.has(subId)) return;
    this.discovered.add(subId);
    saveDiscoveredRecipes(this.discovered);
    this._popup(c + 0.5, r + 0.1, `✨ ${SUBSTANCES[subId].name.toUpperCase()}!`, SUBSTANCES[subId].glow);
    this.callbacks.onDiscovery?.(subId);
  }

  _popup(gx, gy, text, color = '#facc15') {
    this.popups.push({ x: gx, y: gy, text, color, life: 1.75, maxLife: 1.75 });
    if (this.popups.length > 30) this.popups.shift();
  }

  _spawnFx(kind, gx, gy, vx, vy, color, size = 3, life = 0.7) {
    this.bubbles.push({ kind, x: gx, y: gy, vx, vy, color, size, life, maxLife: life });
    if (this.bubbles.length > 320) this.bubbles.splice(0, this.bubbles.length - 320);
  }

  _emitSparks(gx, gy, color, count, speed = 4.2, baseAngle = null, spread = Math.PI * 2, life = 0.48) {
    for (let i = 0; i < count; i++) {
      const a = baseAngle == null ? Math.random() * Math.PI * 2 : baseAngle + (Math.random() - 0.5) * spread;
      const sp = speed * (0.45 + Math.random() * 0.85);
      const lf = life * (0.55 + Math.random() * 0.65);
      this.sparks.push({ x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, color, life: lf, maxLife: lf, width: 1.6 + Math.random() * 1.3 });
    }
    if (this.sparks.length > 260) this.sparks.splice(0, this.sparks.length - 260);
  }

  _emitShards(gx, gy, color, count, speed = 4.5, size = 5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.9);
      this.shards.push({
        x: gx, y: gy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2,
        rot: Math.random() * 6.28, vrot: (Math.random() - 0.5) * 14,
        size: size * (0.7 + Math.random() * 0.6), color, life: 0.9, maxLife: 0.9,
      });
    }
    if (this.shards.length > 140) this.shards.splice(0, this.shards.length - 140);
  }

  _emitRing(gx, gy, color, maxR = 1.6) {
    this.rings.push({ x: gx, y: gy, r: 0.12, maxR, color, life: 1, decay: 2.6 });
    if (this.rings.length > 36) this.rings.shift();
  }

  _emitArc(x1, y1, x2, y2, color = '#e879f9', life = 0.25) {
    const pts = [{ x: x1, y: y1 }];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const segs = 5;
    for (let i = 1; i < segs; i++) {
      const u = i / segs;
      const off = (Math.random() - 0.5) * 0.42;
      pts.push({ x: x1 + dx * u + nx * off, y: y1 + dy * u + ny * off });
    }
    pts.push({ x: x2, y: y2 });
    this.arcs.push({ pts, color, life, maxLife: life });
    if (this.arcs.length > 32) this.arcs.shift();
  }

  _addFluidTo(cell, type, amount, temp) {
    if (!type || amount <= 0.00005) return 0;
    if (cell.frozen > 0.45) return 0;
    const room = Math.max(0, cell.cap - cell.amount);
    const take = Math.min(amount, room);
    if (take <= 0.00005) return 0;

    // Failure #10: Thermal Shock! Blazing hot fluid (>130°C) slams into a cold Condenser!
    if (cell.type === 'condenser' && temp >= 130 && cell.temp <= 35 && cell.shockCooldown <= 0) {
      cell.shockCooldown = 3.2;
      cell.crack = Math.min(1, cell.crack + 0.55);
      cell.rattle = 1.3;
      this.failures++;
      this.shake = Math.max(this.shake, 8.5);
      this._popup(cell.col + 0.5, cell.row, '❄️🔥 THERMAL SHOCK!', '#67e8f9');
      this._emitRing(cell.col + 0.5, cell.row + 0.5, '#22d3ee', 1.85);
      this._emitRing(cell.col + 0.5, cell.row + 0.5, '#fb923c', 1.25);
      this._emitShards(cell.col + 0.5, cell.row + 0.5, '#bae6fd', 14, 4.8, 5);
      this._emitSparks(cell.col + 0.5, cell.row + 0.5, '#fb923c', 14, 5.2, null, Math.PI * 2, 0.52);
      for (let k = 0; k < 10; k++) {
        this._spawnFx('steam', cell.col + 0.5, cell.row + 0.4, (Math.random() - 0.5) * 3.0, -1.6 - Math.random() * 1.6, '#e2e8f0', 5.2, 0.85);
      }
      this.callbacks.onThermalShock?.();
    }

    // Cryo Condenser immediately condenses incoming steam / supersteam into pure Distilled Water
    // so incoming vapor merges seamlessly with liquid already inside the cooling coils!
    if (cell.type === 'condenser' && (type === 'steam' || type === 'supersteam')) {
      type = 'distilled';
      temp = 24;
      cell.coldHold = 0;
      this._discover('distilled', cell.col, cell.row);
      if (Math.random() < 0.25) {
        this._spawnFx('drop', cell.col + 0.3 + Math.random() * 0.4, cell.row + 0.5, 0, 0.9, '#67e8f9', 2.4, 0.35);
      }
    }

    if (!cell.fluid || cell.amount <= 0.0002) {
      cell.fluid = type;
      cell.amount = take;
      cell.temp = temp;
      cell.visFluid = type;
      cell.visFlow = 1.0;
      return take;
    }

    if (cell.fluid === type) {
      const total = cell.amount + take;
      cell.temp = (cell.temp * cell.amount + temp * take) / total;
      cell.amount = total;
      cell.visFluid = type;
      cell.visFlow = 1.0;
      return take;
    }

    // Dual-fluid mixing inside Mixers & Vats (Water/Distilled + Amber Extract -> Emerald Elixir!)
    if ((cell.type === 'mixer' || cell.type === 'vat') && !SUBSTANCES[type]?.gas && !SUBSTANCES[cell.fluid]?.gas) {
      const pair = new Set([cell.fluid, type]);
      if ((pair.has('water') || pair.has('distilled')) && pair.has('extract')) {
        const total = cell.amount + take;
        cell.temp = (cell.temp * cell.amount + temp * take) / total;
        cell.amount = total;
        if (cell.type === 'mixer') {
          cell.fluid = 'elixir';
          this._discover('elixir', cell.col, cell.row);
        } else {
          cell.secondary = { type, amount: (cell.secondary?.amount || 0) + take };
        }
        cell.visFluid = cell.fluid;
        cell.visFlow = 1.0;
        return take;
      }
      if (pair.has('elixir') && (pair.has('water') || pair.has('distilled') || pair.has('extract'))) {
        const total = cell.amount + take;
        cell.temp = (cell.temp * cell.amount + temp * take) / total;
        cell.amount = total;
        cell.fluid = 'elixir';
        cell.visFluid = 'elixir';
        cell.visFlow = 1.0;
        return take;
      }
    }

    if (cell.amount <= 0.025) {
      cell.fluid = type;
      cell.amount = take;
      cell.temp = temp;
      cell.visFluid = type;
      cell.visFlow = 1.0;
      return take;
    }

    if (cell.type === 'drain') {
      cell.fluid = type;
      cell.amount = Math.min(cell.cap, cell.amount + take);
      cell.temp = temp;
      cell.visFluid = type;
      cell.visFlow = 1.0;
      return take;
    }

    return 0;
  }

  step(dt) {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 22);
    this._stepParticles(dt);
    if (!this.running) return;

    this.simElapsed += dt;
    // Fixed 180 Hz hydraulic physics accumulator so water flows identically on 60/120/144/240 Hz displays!
    const FIXED_DT = 1 / 180;
    this._simAcc = Math.min(0.05, this._simAcc + dt);
    let steps = 0;
    while (this._simAcc >= FIXED_DT && steps < 10) {
      this._simSubStep(FIXED_DT);
      this._simAcc -= FIXED_DT;
      steps++;
    }
    this._stepDroplets(dt);
    this._stepSolids(dt);
    this._checkContractGoal();
  }

  _simSubStep(dt) {
    let activeBoilers = 0;
    let activePumps = 0;
    let activeBelts = 0;
    let activeFire = 0;
    let totalRpm = 0;

    // 1. Update machines, thermal transfer, & check failures
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        cell.flowX *= 0.88;
        cell.flowY *= 0.88;
        cell.head = 0; // Recalculated cleanly via multi-pass hydraulic propagation below!
        cell.rattle = Math.max(0, cell.rattle - dt * 2.0);
        cell.overflow = Math.max(0, cell.overflow - dt * 2.4);
        if (cell.shockCooldown > 0) cell.shockCooldown = Math.max(0, cell.shockCooldown - dt);
        if (cell.tripTimer > 0) cell.tripTimer = Math.max(0, cell.tripTimer - dt);

        if (cell.type === 'source') {
          this._addFluidTo(cell, cell.sourceFluid, cell.sourceRate * dt, cell.sourceTemp);
          cell.temp = cell.sourceTemp;
          cell.pressure = 1.6;
          this._discover(cell.sourceFluid, c, r);
        }

        if (cell.type === 'hopper') {
          cell.hopperTimer -= dt;
          if (cell.hopperTimer <= 0 && this.solids.length < 36) {
            cell.hopperTimer = cell.hopperRate;
            this.solids.push({
              x: c + 0.5,
              y: r + 0.78,
              vx: 0,
              vy: 0.4,
              kind: cell.hopperSolid,
              rot: Math.random() * 6.28,
              jamTime: 0,
              life: 24,
            });
          }
        }

        if (cell.type === 'burner') {
          if (cell.extinguished > 0) {
            cell.extinguished = Math.max(0, cell.extinguished - dt);
            cell.backdraft = 0;
            if (Math.random() < 0.08) {
              this._spawnFx('steam', c + 0.5, r + 0.35, (Math.random() - 0.5) * 0.4, -0.8, '#94a3b8', 3.4, 0.7);
            }
          } else {
            activeFire++;
            if (cell.coalTimer > 0) cell.coalTimer = Math.max(0, cell.coalTimer - dt);
            if (cell.backdraft > 0) cell.backdraft = Math.max(0, cell.backdraft - dt);

            const isBackdraft = cell.backdraft > 0;
            const coalMult = isBackdraft ? 2.6 : (cell.coalTimer > 0 ? 1.85 : 1.0);
            const heatPower = 72 * cell.throttle * coalMult;
            const reach = isBackdraft ? 3 : 2;
            for (let up = 1; up <= reach; up++) {
              const target = this.cellAt(c, r - up);
              if (!target || target.type === 'wall') break;
              if (FLUID_CELL_TYPES.has(target.type)) {
                const factor = up === 1 ? 1.0 : (up === 2 ? 0.38 : 0.22);
                if (target.frozen > 0) {
                  target.frozen = Math.max(0, target.frozen - dt * 1.4 * factor);
                  if (target.frozen <= 0) this._popup(c + 0.5, r - up, '💧 THAWED!', '#7dd3fc');
                }
                if (target.amount > 0.005) {
                  target.temp = Math.min(isBackdraft ? 220 : 185, target.temp + heatPower * factor * dt);
                }
              }
            }
            if (Math.random() < (isBackdraft ? 0.65 : (cell.coalTimer > 0 ? 0.38 : 0.18))) {
              this._spawnFx(
                'ember',
                c + 0.2 + Math.random() * 0.6,
                r + 0.22,
                (Math.random() - 0.5) * (isBackdraft ? 1.6 : 0.65),
                (isBackdraft ? -3.4 : -1.35) - Math.random() * 1.1,
                isBackdraft ? '#ffffff' : (cell.coalTimer > 0 ? '#fef08a' : '#fb923c'),
                isBackdraft ? 3.2 : 2.4,
                isBackdraft ? 0.8 : 0.55
              );
            }
          }
        }

        // Failure #1: Copper Boiler Boiling & Overpressure Cork-Pop Geyser!
        if (cell.type === 'boiler') {
          cell.temp += (20 - cell.temp) * 0.035 * dt;
          if (cell.fluid && !SUBSTANCES[cell.fluid]?.gas && cell.amount > 0.04 && cell.temp >= 94) {
            activeBoilers++;
            const boilAmt = Math.min(cell.amount, (1.1 + (cell.temp - 94) * 0.03) * dt);
            const top = this.cellAt(c, r - 1);
            const steamType = cell.temp >= 145 ? 'supersteam' : 'steam';
            if (top && this.canFluidConnect(cell, top) && !this._isBlocked(top)) {
              const pushed = this._addFluidTo(top, steamType, boilAmt * 1.4, Math.max(108, cell.temp));
              if (pushed > 0) {
                cell.amount = Math.max(0, cell.amount - (pushed / 1.4) * 0.85);
                cell.flowY = -1;
                top.flowY = -1;
                cell.pressure = Math.min(3.5, cell.pressure + dt * 0.45);
                this._discover(steamType, c, r - 1);
              } else {
                cell.pressure += dt * 1.3;
              }
            } else {
              cell.pressure += dt * 1.65;
            }
            if (Math.random() < 0.42) {
              this._spawnFx('bubble', c + 0.2 + Math.random() * 0.6, r + 0.72, (Math.random() - 0.5) * 0.25, -1.1, '#fef08a', 2.8, 0.48);
            }
          } else {
            cell.pressure = Math.max(0, cell.pressure - dt * 0.75);
          }

          if (cell.pressure > 3.1) {
            cell.rattle = Math.min(1.2, (cell.pressure - 2.9) / 1.4);
          }
          if (cell.pressure >= 4.4) {
            cell.pressure = 1.0;
            cell.amount = Math.max(0, cell.amount - 0.9);
            cell.rattle = 1.6;
            this.blowouts++;
            this.failures++;
            this.shake = Math.max(this.shake, 12);
            this._popup(c + 0.5, r - 0.2, '💥 CORK POP GEYSER!', '#fb7185');
            this._emitRing(c + 0.5, r + 0.2, '#facc15', 2.2);
            this._emitRing(c + 0.5, r + 0.2, '#ffffff', 1.4);
            this._emitSparks(c + 0.5, r + 0.15, '#fde047', 24, 6.2, -Math.PI / 2, 1.5, 0.65);
            this._emitShards(c + 0.5, r + 0.15, '#f59e0b', 10, 4.8, 4.5);
            // Spinning flying brass cork!
            this.corks.push({ x: c + 0.5, y: r + 0.05, vx: (Math.random() - 0.5) * 2.2, vy: -8.5, rot: 0, vrot: 18, life: 1.8 });
            // 3-tile tall vertical pressurized steam geyser!
            for (let k = 0; k < 22; k++) {
              this._spawnFx('steam', c + 0.35 + Math.random() * 0.3, r + 0.1, (Math.random() - 0.5) * 1.4, -3.2 - Math.random() * 4.5, '#ffffff', 6.4, 1.05);
            }
            this.callbacks.onBlowout?.();
          }
        }

        // Failure #5: Cryo Condenser Cooling & Freeze-Plug Ice Block!
        if (cell.type === 'condenser') {
          if (cell.amount > 0.0005) {
            const targetChill = cell.fluid === 'steam' || cell.fluid === 'supersteam' ? 22 : 0;
            if (cell.fluid === 'steam' || cell.fluid === 'supersteam') {
              cell.fluid = 'distilled';
              cell.temp = 24;
              cell.coldHold = 0;
              this._discover('distilled', c, r);
              if (Math.random() < 0.28) {
                this._spawnFx('drop', c + 0.3 + Math.random() * 0.4, r + 0.5, 0, 0.9, '#67e8f9', 2.4, 0.35);
              }
            } else {
              cell.temp = Math.max(targetChill, cell.temp - 48 * dt);
              // Stagnant or double-chilled water/distilled below 2°C freezes into a solid ice block!
              if ((cell.fluid === 'water' || cell.fluid === 'distilled') && cell.temp <= 2.5 && cell.amount > 0.65 && Math.abs(cell.flowX) + Math.abs(cell.flowY) < 0.35) {
                cell.coldHold += dt;
                if (cell.coldHold >= 2.2 && cell.frozen <= 0) {
                  cell.frozen = 1.0;
                  this.failures++;
                  this._popup(c + 0.5, r, '🧊 FROZEN SOLID!', '#67e8f9');
                  this._emitRing(c + 0.5, r + 0.5, '#bae6fd', 1.3);
                  this._emitSparks(c + 0.5, r + 0.5, '#e0f2fe', 12, 3.4, null, Math.PI * 2, 0.4);
                  this.callbacks.onIceFreeze?.();
                }
              } else {
                cell.coldHold = Math.max(0, cell.coldHold - dt * 0.8);
              }
            }
          } else {
            cell.temp += (12 - cell.temp) * 0.5 * dt;
            cell.coldHold = 0;
          }
        }

        // Failure #8: Steam Turbine Overspeed Electric Arc Meltdown!
        if (cell.type === 'turbine') {
          if (cell.tripTimer > 0) {
            cell.rpm = Math.max(0, cell.rpm - dt * 1.4);
          } else if (cell.amount > 0.03 && (cell.fluid === 'steam' || cell.fluid === 'supersteam')) {
            const isSuper = cell.fluid === 'supersteam';
            const targetRpm = isSuper ? 1.48 : 0.88;
            cell.rpm = Math.min(1.5, cell.rpm + (targetRpm - cell.rpm) * dt * (isSuper ? 1.3 : 3.8));
            if (cell.rpm > 1.05) {
              cell.rattle = (cell.rpm - 1.0) * 2.2;
              if (Math.random() < 0.35) {
                this._emitSparks(c + 0.5, r + 0.5, '#f0abfc', 3, 5.0, null, Math.PI * 2, 0.3);
              }
            }
            if (cell.rpm >= 1.36) {
              // Overspeed electric overload trip!
              cell.tripTimer = 2.8;
              cell.rpm = 0;
              this.failures++;
              this.shake = Math.max(this.shake, 9);
              this._popup(c + 0.5, r - 0.1, '⚡ TURBINE OVERLOAD!', '#f0abfc');
              this._emitRing(c + 0.5, r + 0.5, '#e879f9', 2.0);
              this._emitSparks(c + 0.5, r + 0.5, '#fde047', 22, 6.0, null, Math.PI * 2, 0.55);
              for (let a = 0; a < 5; a++) {
                const ang = (Math.PI * 2 * a) / 5 + Math.random() * 0.5;
                this._emitArc(c + 0.5, r + 0.5, c + 0.5 + Math.cos(ang) * 1.9, r + 0.5 + Math.sin(ang) * 1.9, a % 2 === 0 ? '#f0abfc' : '#38bdf8', 0.32);
              }
              this.callbacks.onElectricZap?.();
            }
            const top = this.cellAt(c, r - 1);
            const lt = this.cellAt(c - 1, r);
            const rt = this.cellAt(c + 1, r);
            const hasSideExit = (lt && this.canFluidConnect(cell, lt)) || (rt && this.canFluidConnect(cell, rt));
            if ((!top || top.type === 'empty') && !hasSideExit) {
              cell.amount = Math.max(0, cell.amount - 0.75 * dt);
              if (Math.random() < 0.28) {
                this._spawnFx('steam', c + 0.5, r + 0.05, (Math.random() - 0.5) * 0.8, -1.6, '#e2e8f0', 4.6, 0.75);
              }
            }
          } else {
            cell.rpm = Math.max(0, cell.rpm - dt * 0.45);
          }
          totalRpm += Math.min(1, cell.rpm);
        }

        if (cell.type === 'valve' && cell.valveMode === 'relief' && cell.amount > 0.2) {
          if (SUBSTANCES[cell.fluid]?.gas && cell.amount > 0.6) {
            cell.amount -= 0.85 * dt;
            if (Math.random() < 0.26) {
              this._spawnFx('steam', c + 0.5, r + 0.1, (Math.random() - 0.5) * 0.7, -1.5, '#e2e8f0', 4.0, 0.65);
            }
          }
        }

        // Mixers & Vats (plus Failure #7 Tar Goo slows Mixer paddles with sparks!)
        if (cell.type === 'mixer' || cell.type === 'vat') {
          const isTar = cell.fluid === 'tar';
          const spinBoost = isTar ? 0.16 : (1 + this.mechPower * 0.9);
          cell.mixPhase += dt * (cell.type === 'mixer' ? 6.5 * spinBoost : 1.2);
          if (isTar && cell.type === 'mixer' && Math.random() < 0.18) {
            this._emitSparks(c + 0.5, r + 0.2, '#fb923c', 2, 2.8, -Math.PI / 2, 1.4, 0.26);
          }
          this._processMixing(cell, dt);
        }

        if (cell.type === 'pump') activePumps++;
        if (cell.type === 'belt') activeBelts++;

        // Phase / Thermal transitions inside pipes & tanks
        if (cell.type === 'pipe' && cell.fluid === 'steam' && cell.temp >= 145) {
          cell.fluid = 'supersteam';
          this._discover('supersteam', c, r);
        }
        if (cell.fluid === 'syrup' && cell.temp >= 88 && cell.amount > 0.05) {
          cell.fluid = 'caramel';
          this._discover('caramel', c, r);
        }
        // Failure #7: Overcooking Syrup / Caramel > 125°C -> Burnt Tar Goo Clog!
        if ((cell.fluid === 'caramel' || cell.fluid === 'syrup') && cell.temp >= 125 && cell.amount > 0.05) {
          cell.fluid = 'tar';
          this.failures++;
          this._discover('tar', c, r);
          this._popup(c + 0.5, r, '🖤 SCORCHED TAR CLOG!', '#fdba74');
          this._spawnFx('smoke', c + 0.5, r + 0.2, (Math.random() - 0.5) * 0.8, -1.4, '#334155', 6.0, 1.0);
          this.callbacks.onTarClog?.();
        }
        if (cell.fluid === 'tar' && Math.random() < 0.12) {
          this._spawnFx('smoke', c + 0.5, r + 0.25, (Math.random() - 0.5) * 0.5, -1.0, '#1e293b', 4.8, 0.85);
        }

        // Failure #2: Active Pipe Burst spray jet (sprays pressurized droplets that can douse nearby fires!)
        if (cell.burstTimer > 0) {
          cell.burstTimer = Math.max(0, cell.burstTimer - dt);
          cell.rattle = Math.max(cell.rattle, 0.45);
          if (cell.amount > 0.05 && Math.random() < 0.52 && this.droplets.length < 95) {
            const spray = Math.min(cell.amount, 0.16);
            cell.amount -= spray;
            const ang = cell.burstAngle + (Math.random() - 0.5) * 0.35;
            const spd = 4.6 + Math.random() * 2.2;
            this.droplets.push({
              x: c + 0.5,
              y: r + 0.45,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              fluid: cell.fluid,
              amount: spray,
              temp: cell.temp,
            });
          }
          if (cell.burstTimer <= 0) {
            cell.crack = Math.max(0.35, cell.crack * 0.5);
            cell.stress = 0;
          }
        }

        // Gentle thermal drift toward 20°C (low heat loss in pipes so heated water reaches far tanks!)
        if (cell.amount > 0.005 && cell.type !== 'source' && cell.type !== 'condenser' && cell.type !== 'boiler') {
          cell.temp += (20 - cell.temp) * 0.012 * dt;
        }
        // Strict mass conservation — never evaporate tiny fluid traces; smooth visual flow persistence!
        if (cell.amount > 0.004 && cell.fluid) {
          cell.visFluid = cell.fluid;
          cell.visFlow = 1.0;
        } else {
          cell.visFlow = Math.max(0, cell.visFlow - dt * 4.5);
          if (cell.visFlow <= 0.01) cell.visFluid = null;
        }
        if (cell.amount <= 0.00001) {
          cell.amount = 0;
          cell.fluid = null;
        }
      }
    }

    this.mechPower = Math.min(1, totalRpm);

    // 2. Multi-Directional Hydraulic Pressure (Head) Propagation!
    // Sources give natural head (4.5) so water easily flows across long runs & U-bends.
    // Pumps in ANY direction (N/E/S/W) inject strong head (14..18) out their output port!
    const pumpPower = 1.0 + this.mechPower * 0.75;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type === 'source') {
          cell.head = Math.max(cell.head, 4.5);
        } else if (cell.type === 'pump') {
          const d = DIRS[cell.dir];
          const out = this.cellAt(c + d.dx, r + d.dy);
          // Pull from any non-output connected intake neighbor
          for (let k = 0; k < 4; k++) {
            if (k === cell.dir) continue;
            const nb = this.cellAt(c + DIRS[k].dx, r + DIRS[k].dy);
            if (!nb || !this.canFluidConnect(cell, nb) || nb.amount <= 0.002 || this._isBlocked(nb)) continue;
            const pull = Math.min(nb.amount, 3.6 * pumpPower * dt);
            const taken = this._addFluidTo(cell, nb.fluid, pull, nb.temp);
            if (taken > 0) {
              nb.amount -= taken;
              nb.flowX = c - nb.col;
              nb.flowY = r - nb.row;
            }
          }
          // Push strongly out the Pump's arrow direction & pressurize the output pipe!
          if (out && this.canFluidConnect(cell, out)) {
            if (out.frozen > 0.45) {
              // Failure #5 payoff: Pump pressure SHATTERS an ice plug into flying diamond shards!
              out.stress += dt * 1.45 * pumpPower;
              out.rattle = Math.min(1, out.stress);
              if (out.stress >= 1.0) {
                out.frozen = 0;
                out.coldHold = 0;
                out.stress = 0;
                this.shake = Math.max(this.shake, 7);
                this._popup(out.col + 0.5, out.row, '💎 ICE SHATTERED!', '#bae6fd');
                this._emitRing(out.col + 0.5, out.row + 0.5, '#67e8f9', 1.7);
                this._emitShards(out.col + 0.5, out.row + 0.5, '#bae6fd', 22, 5.8, 5.5);
                this._emitSparks(out.col + 0.5, out.row + 0.5, '#ffffff', 14, 5.0, null, Math.PI * 2, 0.42);
                this.callbacks.onIceShatter?.();
              }
            } else if (!this._isBlocked(out) && cell.amount > 0.001) {
              const push = Math.min(cell.amount, 4.4 * pumpPower * dt);
              const sent = this._addFluidTo(out, cell.fluid, push, cell.temp);
              if (sent > 0) {
                cell.amount -= sent;
                cell.flowX = d.dx;
                cell.flowY = d.dy;
                out.flowX = d.dx;
                out.flowY = d.dy;
              }
              out.head = Math.max(out.head, 14.5 * pumpPower);
            }
          }
        }
      }
    }

    // Propagate hydraulic head across the entire connected pipe network (horizontal, around elbows, AND up tall risers!)
    for (let iter = 0; iter < 24; iter++) {
      let changed = false;
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const cell = this.grid[r][c];
          if (cell.head <= 0.4 || this._isBlocked(cell) || cell.type === 'pump') continue;
          for (let k = 0; k < 4; k++) {
            // Never push liquid hydraulic head up through a Boiler's top steam dome (steam only!)
            if (cell.type === 'boiler' && DIRS[k].dy === -1) continue;
            const nb = this.cellAt(c + DIRS[k].dx, r + DIRS[k].dy);
            if (!nb || !this.canFluidConnect(cell, nb) || this._isBlocked(nb) || nb.type === 'source' || nb.type === 'pump') continue;
            const loss = DIRS[k].dy === -1 ? 0.95 : (DIRS[k].dy === 1 ? 0.15 : 0.28);
            const nextHead = cell.head - loss;
            if (nextHead > nb.head + 0.01) {
              nb.head = nextHead;
              changed = true;
            }
          }
        }
      }
      if (!changed) break;
    }

    // 3. Pressure + Gravity + Buoyancy Fluid Flow Pass (strict one-way pump protection!)
    for (let r = this.rows - 1; r >= 0; r--) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (!FLUID_CELL_TYPES.has(cell.type) || cell.type === 'drain' || cell.type === 'pump' || cell.amount <= 0.001 || !cell.fluid) continue;
        if (this._isBlocked(cell)) continue;
        const sub = SUBSTANCES[cell.fluid] || SUBSTANCES.water;
        const rateMult = (cell.type === 'valve' ? cell.throttle : 1.0) * (sub.viscous ? 0.22 : 1.0);
        const isGas = !!sub.gas;

        const canReceiveFrom = (nb, dirIdx) => {
          if (!nb || !this.canFluidConnect(cell, nb) || this._isBlocked(nb) || nb.type === 'source') return false;
          // Never push back into a Pump's OUTPUT side!
          if (nb.type === 'pump') {
            const pd = DIRS[nb.dir];
            if (nb.col + pd.dx === c && nb.row + pd.dy === r) return false;
          }
          return true;
        };

        let movedAny = 0;

        if (isGas) {
          // Steam rises UP first!
          const up = this.cellAt(c, r - 1);
          if (canReceiveFrom(up, 3)) {
            const want = Math.min(cell.amount, 4.0 * rateMult * dt);
            const moved = this._addFluidTo(up, cell.fluid, want, cell.temp);
            if (moved > 0) {
              cell.amount -= moved;
              cell.flowY = -1;
              up.flowY = -1;
              movedAny += moved;
            }
          }
        } else {
          // Liquids: (A) Climb UP when pressurized by Pump/Source hydraulic head (never raw liquid out a Boiler's steam vent!)
          const up = this.cellAt(c, r - 1);
          if (cell.type !== 'boiler' && canReceiveFrom(up, 3) && cell.head > up.head + 0.25 && cell.amount > 0.01) {
            const liftRate = Math.min(4.2, 1.8 + (cell.head - up.head) * 0.45);
            const want = Math.min(cell.amount * 0.65, liftRate * rateMult * dt);
            const moved = this._addFluidTo(up, cell.fluid, want, cell.temp);
            if (moved > 0) {
              cell.amount -= moved;
              cell.flowY = -1;
              up.flowY = -1;
              movedAny += moved;
            }
          }

          // Liquids: (B) Fall DOWN under gravity (only when below isn't pushing upward with higher hydraulic head!)
          const down = this.cellAt(c, r + 1);
          if (canReceiveFrom(down, 1) && down.head <= cell.head + 0.25) {
            const reserve = cell.type === 'boiler' && cell.temp > 60 ? 0.4 : 0;
            const avail = Math.max(0, cell.amount - reserve);
            if (avail > 0.002) {
              const want = Math.min(avail, 4.2 * rateMult * dt);
              const moved = this._addFluidTo(down, cell.fluid, want, cell.temp);
              if (moved > 0) {
                cell.amount -= moved;
                cell.flowY = 1;
                down.flowY = 1;
                movedAny += moved;
              }
            }
          } else if (cell.type === 'pipe' && (!down || !FLUID_CELL_TYPES.has(down.type))) {
            // Open downward faucet spout check
            const upN = this.cellAt(c, r - 1);
            const left = this.cellAt(c - 1, r);
            const right = this.cellAt(c + 1, r);
            const hasUp = upN && this.canFluidConnect(cell, upN);
            const hasSide = (left && this.canFluidConnect(cell, left)) || (right && this.canFluidConnect(cell, right));
            if (hasUp && !hasSide && cell.amount > 0.04 && this.droplets.length < 95) {
              cell.faucetAcc += dt;
              if (cell.faucetAcc >= 0.085) {
                cell.faucetAcc = 0;
                const pour = Math.min(cell.amount, 0.24);
                cell.amount -= pour;
                cell.flowY = 1;
                movedAny += pour;
                this.droplets.push({
                  x: c + 0.5 + (Math.random() - 0.5) * 0.1,
                  y: r + 0.92,
                  vx: 0,
                  vy: 1.9,
                  fluid: cell.fluid,
                  amount: pour,
                  temp: cell.temp,
                  srcRow: r,
                  srcCol: c,
                });
              }
            }
          }
        }

        // (C) Horizontal flow driven by hydraulic head difference + level equalization!
        if (cell.amount > 0.002) {
          const left = this.cellAt(c - 1, r);
          const right = this.cellAt(c + 1, r);
          const sides = ((c + r) % 2 === 0) ? [right, left] : [left, right];
          for (const nb of sides) {
            if (!canReceiveFrom(nb, nb === right ? 0 : 2)) continue;
            if (cell.type === 'boiler' && !isGas && cell.amount < 0.75) continue;
            const myFill = cell.amount / cell.cap;
            const nbFill = nb.amount / nb.cap;
            const headPush = Math.max(0, (cell.head - nb.head) * 0.22);
            const diff = isGas ? Math.max(0.18, myFill - nbFill) : (myFill - nbFill + headPush);
            if (diff > 0.015 || nb.type === 'drain' || cell.type === 'source') {
              const speed = cell.type === 'source' ? 3.2 : (1.8 + diff * 3.4);
              const transfer = Math.min(cell.amount * 0.55, speed * rateMult * dt);
              const moved = this._addFluidTo(nb, cell.fluid, transfer, cell.temp);
              if (moved > 0) {
                cell.amount -= moved;
                const dirX = Math.sign(nb.col - c);
                cell.flowX = dirX;
                nb.flowX = dirX;
                movedAny += moved;
              }
            }
          }
        }

        // Failure #2 Check: Pipe overpressure (dead-end pumped full) OR trapped boiling liquid (>116°C) -> PIPE BURST!
        if (cell.type === 'pipe' && cell.burstTimer <= 0) {
          const overheatedLiquid = !isGas && cell.temp >= 116 && cell.amount > 0.25;
          const deadEndPressure = cell.head >= 7.5 && cell.amount >= cell.cap * 0.92 && movedAny < 0.003;
          if (overheatedLiquid || deadEndPressure) {
            cell.stress += dt * (overheatedLiquid ? 0.85 : 0.6);
            cell.crack = Math.min(1, cell.stress);
            cell.rattle = Math.min(0.9, cell.stress);
            if (cell.stress >= 1.0) {
              cell.burstTimer = 3.2;
              cell.crack = 1.0;
              cell.burstAngle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
              this.failures++;
              this.shake = Math.max(this.shake, 9);
              this._popup(c + 0.5, r - 0.1, overheatedLiquid ? '💥 STEAM PIPE BURST!' : '💦 HIGH-PRESSURE BURST!', '#fb7185');
              this._emitRing(c + 0.5, r + 0.5, '#fb7185', 1.7);
              this._emitSparks(c + 0.5, r + 0.5, '#fde047', 18, 5.2, cell.burstAngle, 1.3, 0.5);
              this._emitShards(c + 0.5, r + 0.5, '#94a3b8', 8, 4.4, 4);
              this.callbacks.onPipeBurst?.();
            }
          } else {
            cell.stress = Math.max(0, cell.stress - dt * 0.4);
            cell.crack = Math.max(0, cell.crack - dt * 0.18);
          }
        }

        // Failure #4 Check: Open-Top Vat / Mixer Waterfall Overflow!
        if ((cell.type === 'vat' || cell.type === 'mixer') && cell.amount >= cell.cap * 0.96 && movedAny < 0.01) {
          cell.overflow = 1.0;
          if (Math.random() < 0.42 && this.droplets.length < 95) {
            const side = Math.random() < 0.5 ? -1 : 1;
            const spillAmt = Math.min(cell.amount, 0.18);
            cell.amount -= spillAmt;
            this.spills++;
            this.droplets.push({
              x: c + 0.5 + side * 0.56,
              y: r + 0.22,
              vx: side * (0.9 + Math.random() * 0.6),
              vy: 0.4,
              fluid: cell.fluid,
              amount: spillAmt,
              temp: cell.temp,
            });
            if (Math.random() < 0.08) {
              this._popup(c + 0.5, r - 0.1, '🌊 VAT OVERFLOW!', '#38bdf8');
            }
          }
        }
      }
    }

    // 4. Process Drain targets (Contract scoring & live diagnostics!)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type !== 'drain') continue;
        if (cell.targetFluid && cell.amount > 0.01 && cell.fluid) {
          const drainAmt = Math.min(cell.amount, 2.6 * dt);
          const fluidOk = cell.fluid === cell.targetFluid;
          const minOk = cell.minTemp == null || cell.temp >= cell.minTemp - 1.5;
          const maxOk = cell.maxTemp == null || cell.temp <= cell.maxTemp + 1.5;
          const pwrOk = !cell.requirePower || this.mechPower >= 0.35;

          if (fluidOk && minOk && maxOk && pwrOk) {
            cell.delivered = Math.min(cell.targetAmount, cell.delivered + drainAmt * 1.45);
            cell.statusHint = 'FLOWING ✓';
            if (Math.random() < 0.32) {
              this._emitSparks(c + 0.5, r + 0.28, '#34d399', 2, 2.5, -Math.PI / 2, 1.5, 0.35);
            }
          } else if (!fluidOk) {
            cell.statusHint = `NEED ${(SUBSTANCES[cell.targetFluid]?.name || cell.targetFluid).toUpperCase()}`;
          } else if (!minOk) {
            cell.statusHint = `TOO COLD (${Math.round(cell.temp)}°C < ${cell.minTemp}°C)`;
          } else if (!maxOk) {
            cell.statusHint = `TOO HOT (${Math.round(cell.temp)}°C > ${cell.maxTemp}°C)`;
          } else if (!pwrOk) {
            cell.statusHint = 'SPIN A TURBINE ⚡';
          }
          cell.amount = Math.max(0, cell.amount - drainAmt);
        } else if (cell.amount <= 0.01 && cell.delivered < cell.targetAmount) {
          cell.statusHint = '';
        }
      }
    }

    this.callbacks.onAmbient?.({
      boiling: activeBoilers,
      pumps: activePumps,
      belts: activeBelts,
      fire: activeFire,
    });
  }

  _processMixing(cell, dt) {
    if (!cell.fluid || cell.amount < 0.12) return;
    if (cell.solids.length > 0) {
      const solidKind = cell.solids[0];
      const isMixer = cell.type === 'mixer';
      if (solidKind === 'sugar' && (cell.fluid === 'water' || cell.fluid === 'distilled') && cell.temp >= (isMixer ? 44 : 62)) {
        cell.solids.shift();
        cell.fluid = 'syrup';
        this._discover('syrup', cell.col, cell.row);
        this._emitSparks(cell.col + 0.5, cell.row + 0.4, '#fef08a', 10, 3.2, null, Math.PI * 2, 0.45);
      } else if (solidKind === 'herb' && (cell.fluid === 'syrup' || cell.fluid === 'elixir') && cell.temp <= 44 && isMixer) {
        cell.solids.shift();
        cell.fluid = 'fizz';
        this._discover('fizz', cell.col, cell.row);
        this._emitSparks(cell.col + 0.5, cell.row + 0.4, '#f472b6', 12, 3.6, null, Math.PI * 2, 0.5);
      } else if (solidKind === 'ore' && cell.fluid === 'distilled' && cell.temp <= 50 && isMixer) {
        cell.solids.shift();
        cell.fluid = 'coolant';
        this._discover('coolant', cell.col, cell.row);
        this._emitSparks(cell.col + 0.5, cell.row + 0.4, '#22d3ee', 12, 3.6, null, Math.PI * 2, 0.5);
      }
    }

    if (cell.secondary && cell.temp >= 60) {
      cell.secondary.amount -= dt;
      if (cell.secondary.amount <= 0) {
        cell.fluid = 'elixir';
        cell.secondary = null;
        this._discover('elixir', cell.col, cell.row);
      }
    }
  }

  _stepDroplets(dt) {
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.vy = Math.min(9.5, d.vy + 11.5 * dt);
      d.x += (d.vx || 0) * dt;
      d.y += d.vy * dt;
      const c = Math.floor(d.x);
      const r = Math.floor(d.y);
      if (r >= this.rows || r < 0 || c < 0 || c >= this.cols) {
        this.spills++;
        this.droplets.splice(i, 1);
        continue;
      }
      const cell = this.grid[r][c];
      if (OPEN_TOP_TYPES.has(cell.type)) {
        const added = this._addFluidTo(cell, d.fluid, d.amount, d.temp);
        if (added <= 0 && (cell.type === 'vat' || cell.type === 'mixer')) {
          cell.overflow = 1.0;
        }
        this._spawnFx('drop', d.x, r + 0.35, (Math.random() - 0.5) * 1.4, -1.3, SUBSTANCES[d.fluid]?.color || '#38bdf8', 2.4, 0.36);
        this.droplets.splice(i, 1);
      } else if (cell.type === 'burner') {
        // Failure #3: Dramatic Flash-Steam Fire Douse!
        if (cell.extinguished <= 0) {
          this.failures++;
          this.shake = Math.max(this.shake, 4.5);
          this._popup(c + 0.5, r, '💨 FLASH STEAM DOUSE!', '#bae6fd');
          this._emitRing(c + 0.5, r + 0.35, '#e2e8f0', 1.6);
          this._emitSparks(c + 0.5, r + 0.35, '#ffffff', 14, 4.4, -Math.PI / 2, 2.2, 0.45);
          this.callbacks.onHiss?.();
        }
        cell.extinguished = 3.5;
        cell.backdraft = 0;
        for (let k = 0; k < 12; k++) {
          this._spawnFx('steam', d.x + (Math.random() - 0.5) * 0.4, r + 0.25, (Math.random() - 0.5) * 2.6, -1.8 - Math.random() * 1.8, '#e2e8f0', 5.8, 0.9);
        }
        this.spills++;
        this.droplets.splice(i, 1);
      } else if (cell.type === 'wall' || cell.type === 'belt') {
        this.spills++;
        this._spawnFx('drop', d.x, d.y, (Math.random() - 0.5) * 1.6, -1.0, SUBSTANCES[d.fluid]?.color || '#38bdf8', 2.2, 0.32);
        this.droplets.splice(i, 1);
      } else if ((cell.type === 'pipe' || cell.type === 'boiler' || cell.type === 'condenser' || cell.type === 'pump') && (c !== d.srcCol || r !== d.srcRow)) {
        // Droplets landing on closed pipe/machine roofs splash visibly instead of ghosting through!
        this.spills++;
        this._spawnFx('drop', d.x, r + 0.18, (Math.random() - 0.5) * 2.0, -1.2, SUBSTANCES[d.fluid]?.color || '#38bdf8', 2.4, 0.36);
        this.droplets.splice(i, 1);
      }
    }
  }

  _stepSolids(dt) {
    const beltSpd = 1.95 + this.mechPower * 1.15;
    for (let i = this.solids.length - 1; i >= 0; i--) {
      const s = this.solids[i];
      s.life -= dt;
      if (s.life <= 0) { this.solids.splice(i, 1); continue; }

      const c = Math.floor(s.x);
      const r = Math.floor(s.y);
      const cur = this.cellAt(c, r);

      if (cur && cur.type === 'belt') {
        const surfaceY = r + 0.36;
        if (s.y >= surfaceY && s.vy >= 0) {
          s.y = surfaceY;
          s.vy = 0;
          const dirX = cur.dir === 0 ? 1 : -1;
          s.vx = dirX * beltSpd;
          s.rot += dirX * dt * 4.8;

          // Failure #9 Check: Head-on belt collision or wall jam -> Popcorn Launch!
          const ahead = this.cellAt(c + dirX, r);
          const headOn = ahead && ((ahead.type === 'belt' && ahead.dir !== cur.dir) || ahead.type === 'wall');
          const crowded = this.solids.filter((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < 0.38).length >= 2;
          if (headOn || crowded) {
            s.jamTime = (s.jamTime || 0) + dt;
            s.x += (Math.random() - 0.5) * 0.04;
            if (s.jamTime >= 0.45) {
              s.jamTime = 0;
              s.vy = -5.8 - Math.random() * 2.2;
              s.vx = (Math.random() - 0.5) * 4.5 - dirX * 1.2;
              this.failures++;
              this._popup(s.x, s.y - 0.3, '📦 BELT POPCORN!', '#facc15');
              this._emitSparks(s.x, s.y, '#facc15', 8, 3.8, -Math.PI / 2, 1.8, 0.32);
              this.callbacks.onBeltPop?.();
            }
          } else {
            s.jamTime = 0;
          }
        } else {
          s.vy += 12.5 * dt;
        }
      } else {
        s.vy = Math.min(9.0, s.vy + 12.5 * dt);
        s.vx *= 0.988;
        s.rot += s.vx * dt * 2.6;
      }

      const nx = s.x + s.vx * dt;
      const ny = s.y + s.vy * dt;
      const nc = Math.floor(nx);
      const nr = Math.floor(ny);

      if (nr >= this.rows || nr < 0 || nc < 0 || nc >= this.cols) {
        this.spills++;
        this.solids.splice(i, 1);
        continue;
      }

      const nextCell = this.grid[nr][nc];
      if (nextCell.type === 'wall') {
        s.vx = -s.vx * 0.55;
        s.vy = Math.min(s.vy, -2.2);
        this._emitSparks(s.x, s.y, '#94a3b8', 4, 2.8, null, Math.PI * 2, 0.22);
        continue;
      }

      if ((nextCell.type === 'vat' || nextCell.type === 'mixer') && ny >= nr + 0.28) {
        if (nextCell.solids.length < 6) nextCell.solids.push(s.kind);
        this.callbacks.onSplash?.();
        for (let k = 0; k < 6; k++) {
          this._spawnFx('drop', nx, nr + 0.3, (Math.random() - 0.5) * 2.0, -1.6 - Math.random() * 0.9, SOLIDS[s.kind]?.accent || '#fef08a', 2.5, 0.44);
        }
        this.solids.splice(i, 1);
        continue;
      }

      // Drop into Fire Burner -> Coal Boost OR Failure #6 Backdraft Flare!
      if (nextCell.type === 'burner' && ny >= nr + 0.22) {
        if (s.kind === 'coal') {
          nextCell.coalTimer = Math.min(20, nextCell.coalTimer + 8.5);
          nextCell.extinguished = 0;
          if (nextCell.coalTimer >= 13.5 && nextCell.throttle >= 1.2) {
            nextCell.backdraft = 4.6;
            this.failures++;
            this.shake = Math.max(this.shake, 8.5);
            this._popup(nc + 0.5, nr - 0.2, '🔥 BACKDRAFT FLARE!', '#fef08a');
            this._emitRing(nc + 0.5, nr + 0.3, '#f97316', 2.1);
            this._emitSparks(nc + 0.5, nr + 0.3, '#fef08a', 28, 6.4, -Math.PI / 2, 1.3, 0.65);
            this.callbacks.onBackdraft?.();
          } else {
            this._popup(nc + 0.5, nr, '🔥 COAL BOOST!', '#facc15');
            this._emitSparks(nc + 0.5, nr + 0.35, '#fef08a', 12, 4.2, -Math.PI / 2, 1.4, 0.45);
            this.callbacks.onCoalBoost?.();
          }
        } else {
          this._spawnFx('steam', nx, nr + 0.25, 0, -1.3, '#94a3b8', 3.8, 0.55);
        }
        this.solids.splice(i, 1);
        continue;
      }

      if (nextCell.type === 'drain' && nextCell.targetSolid && ny >= nr + 0.35) {
        if (s.kind === nextCell.targetSolid) {
          nextCell.delivered = Math.min(nextCell.targetAmount, nextCell.delivered + 1);
          nextCell.statusHint = 'CRATED ✓';
          this.callbacks.onSplash?.();
        }
        this.solids.splice(i, 1);
        continue;
      }

      s.x = nx;
      s.y = ny;
    }
  }

  _stepParticles(dt) {
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.kind === 'drop') b.vy += 6.5 * dt;
      b.life -= dt;
      if (b.life <= 0) this.bubbles.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 5.5 * dt;
      sp.vx *= 0.96;
      sp.life -= dt;
      if (sp.life <= 0) this.sparks.splice(i, 1);
    }
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 9.5 * dt;
      sh.rot += sh.vrot * dt;
      sh.life -= dt;
      if (sh.life <= 0) this.shards.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i];
      rg.r += (rg.maxR - rg.r) * Math.min(1, dt * 10);
      rg.life -= rg.decay * dt;
      if (rg.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life -= dt;
      if (this.arcs[i].life <= 0) this.arcs.splice(i, 1);
    }
    for (let i = this.corks.length - 1; i >= 0; i--) {
      const ck = this.corks[i];
      ck.x += ck.vx * dt;
      ck.y += ck.vy * dt;
      ck.vy += 12.5 * dt;
      ck.rot += ck.vrot * dt;
      ck.life -= dt;
      if (ck.life <= 0) this.corks.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.y -= 0.45 * dt;
      p.life -= dt;
      if (p.life <= 0) this.popups.splice(i, 1);
    }
  }

  _checkContractGoal() {
    if (this.sandbox || this.contractComplete) return;
    let drains = 0;
    let done = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type === 'drain') {
          drains++;
          if (cell.delivered >= cell.targetAmount - 0.05) done++;
        }
      }
    }
    if (drains > 0 && done === drains) {
      this.contractComplete = true;
      const savedRatio = Math.max(0, (this.budget - this.spent) / Math.max(1, this.budget));
      const stars = 1 + (this.blowouts === 0 ? 1 : 0) + (savedRatio >= 0.15 && this.simElapsed <= 45 ? 1 : 0);
      const score = Math.max(250, Math.round(
        1000
        + (this.budget - this.spent) * 6
        + Math.max(0, 60 - this.simElapsed) * 14
        - this.blowouts * 180
        - Math.min(200, this.spills * 8)
        + stars * 220
      ));
      this.callbacks.onContractComplete?.({ stars, score, spent: this.spent, budget: this.budget, elapsed: this.simElapsed, blowouts: this.blowouts });
    }
  }

  getOverallProgress() {
    let cur = 0;
    let max = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type === 'drain') {
          cur += cell.delivered;
          max += cell.targetAmount;
        }
      }
    }
    return { cur, max, pct: max > 0 ? Math.min(100, (cur / max) * 100) : 0 };
  }
}
