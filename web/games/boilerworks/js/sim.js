// Shared 2D Cutaway Contraption Simulation Engine for Boilerworks (Phone & Desktop).
// Simulates gravity-fed & pumped fluids, temperature, open-flame burners, coal-fired boosts,
// copper boilers & pressurized rising steam, cooling condensers, paddle mixers,
// conveyor belts (lopende banden) carrying solid chunks, steam turbines & contract drains.

export const SUBSTANCES = {
  water:      { id: 'water',      name: 'Cold Water',       color: '#38bdf8', glow: '#7dd3fc', gas: false, desc: 'Fresh workshop tap water.' },
  brine:      { id: 'brine',      name: 'Muddy Brine',      color: '#5f9ea0', glow: '#99c2a2', gas: false, desc: 'Salty murky water — boil & condense to purify.' },
  extract:    { id: 'extract',    name: 'Amber Extract',    color: '#f59e0b', glow: '#fcd34d', gas: false, desc: 'Rich botanical concentrate for blending.' },
  steam:      { id: 'steam',      name: 'Live Steam',       color: '#e2e8f0', glow: '#ffffff', gas: true,  desc: 'Rises upward, spins Turbines, condenses to pure water.' },
  supersteam: { id: 'supersteam', name: 'Superheated Steam',color: '#fb7185', glow: '#fda4af', gas: true,  desc: 'Blazing high-pressure vapor (>145°C). Max turbine RPM!' },
  distilled:  { id: 'distilled',  name: 'Distilled Water',  color: '#67e8f9', glow: '#cffafe', gas: false, desc: 'Ultra-pure water condensed from steam.' },
  syrup:      { id: 'syrup',      name: 'Golden Syrup',     color: '#fbbf24', glow: '#fef08a', gas: false, desc: 'Warm water + Sugar cubes dissolved in a Mixer/Vat.' },
  elixir:     { id: 'elixir',     name: 'Emerald Elixir',   color: '#34d399', glow: '#a7f3d0', gas: false, desc: 'Water + Amber Extract blended in a Paddle Mixer.' },
  fizz:       { id: 'fizz',       name: 'Neon Fizz Soda',   color: '#f472b6', glow: '#fbcfe8', gas: false, desc: 'Chilled Syrup/Elixir (≤42°C) + Fizz Berries in Mixer.' },
  coolant:    { id: 'coolant',    name: 'Cryo Coolant',     color: '#22d3ee', glow: '#a5f3fc', gas: false, desc: 'Distilled Water + Cryo Ore mixed cool (≤48°C).' },
  caramel:    { id: 'caramel',    name: 'Molten Caramel',   color: '#ea580c', glow: '#fdba74', gas: false, desc: 'Golden Syrup cooked hot (≥88°C) over a burner.' },
};

export const SOLIDS = {
  coal:  { id: 'coal',  name: 'Coal',       color: '#475569', accent: '#fb923c', desc: 'Drop into a Fire Burner to supercharge flames!' },
  sugar: { id: 'sugar', name: 'Sugar Cube', color: '#fef9c3', accent: '#facc15', desc: 'Drop into warm Water in a Mixer/Vat for Syrup.' },
  herb:  { id: 'herb',  name: 'Fizz Berry', color: '#e879f9', accent: '#f472b6', desc: 'Drop into chilled Syrup/Elixir for Neon Fizz Soda.' },
  ore:   { id: 'ore',   name: 'Cryo Ore',   color: '#06b6d4', accent: '#a5f3fc', desc: 'Drop into Distilled Water in a Mixer for Coolant.' },
};

export const TOOLS = [
  { id: 'pipe',      name: 'Pipe',      short: 'Pipe',   cost: 5,  key: '1', icon: '╋', color: '#94a3b8', desc: 'Drag to draw cutaway pipes. Downward ends pour like faucets.' },
  { id: 'burner',    name: 'Fire',      short: 'Fire',   cost: 20, key: '2', icon: '🔥', color: '#fb923c', desc: 'Open flame heater. Place under Boilers, Vats, or Pipes. Coal boosts heat!' },
  { id: 'boiler',    name: 'Boiler',    short: 'Boiler', cost: 30, key: '3', icon: '♨️', color: '#d97706', desc: 'Copper vessel. Heats liquids to 100°C and vents rising Steam out the top.' },
  { id: 'condenser', name: 'Condenser', short: 'Cooler', cost: 28, key: '4', icon: '❄️', color: '#22d3ee', desc: 'Cryo cooling coil. Chills hot fluids & condenses Steam into Distilled Water.' },
  { id: 'pump',      name: 'Pump',      short: 'Pump',   cost: 22, key: '5', icon: '⚙️', color: '#38bdf8', desc: 'Pushes fluids uphill or sideways. Tap/[R] to rotate arrow.' },
  { id: 'vat',       name: 'Vat',       short: 'Vat',    cost: 22, key: '6', icon: '🧪', color: '#60a5fa', desc: 'Open-top glass tank. Catches overhead pours & falling solid chunks.' },
  { id: 'mixer',     name: 'Mixer',     short: 'Mixer',  cost: 34, key: '7', icon: '🌀', color: '#34d399', desc: 'Open tank with spinning paddle. Blends fluids & dissolves conveyor solids.' },
  { id: 'belt',      name: 'Belt',      short: 'Belt',   cost: 10, key: '8', icon: '➡️', color: '#eab308', desc: 'Lopende band (conveyor). Drag left/right to move coal, sugar & crystals.' },
  { id: 'turbine',   name: 'Turbine',   short: 'Turb',   cost: 35, key: '9', icon: '⚡', color: '#e879f9', desc: 'Steam-driven wheel. Spins on rising steam to power Pumps, Mixers & Belts!' },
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
    throttle: opts.throttle ?? 1.0, // Burners (0.5/1.0/1.5) & Valves (1/0.5/0/'relief')
    valveMode: opts.valveMode || 'open', // 'open' | 'half' | 'shut' | 'relief'
    // Fluid state
    fluid: opts.fluid || null,
    amount: opts.amount || 0,
    cap,
    temp: opts.temp ?? 20,
    secondary: null, // { type, amount } for dual-fluid mixing in mixers/vats
    pressure: 0,
    head: 0, // upward hydraulic pump pressure
    flowX: 0,
    flowY: 0,
    // Machine-specific state
    solids: [], // solid chunk kinds dissolved/queued inside vat/mixer
    coalTimer: 0,
    extinguished: 0,
    rpm: 0,
    rattle: 0,
    mixPhase: Math.random() * 6.28,
    // Source / Hopper / Drain specs
    sourceFluid: opts.sourceFluid || 'water',
    sourceTemp: opts.sourceTemp ?? 18,
    sourceRate: opts.sourceRate ?? 1.65,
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
    this.droplets = [];   // Falling liquid pours from open pipe spouts
    this.bubbles = [];    // Steam puffs, sparks, splash FX
    this.popups = [];     // Floating alerts ("BLOWOUT!", "DISCOVERED!", "+COAL!")
    this.running = false;
    this.time = 0;
    this.simElapsed = 0;
    this.spent = 0;
    this.budget = 250;
    this.blowouts = 0;
    this.spills = 0;
    this.mechPower = 0;   // 0..1 aggregated turbine mechanical power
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
    this.popups = [];
    this.simElapsed = 0;
    this.blowouts = 0;
    this.spills = 0;
    this.mechPower = 0;
    this.contractComplete = false;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        cell.fluid = null;
        cell.amount = 0;
        cell.temp = 20;
        cell.secondary = null;
        cell.pressure = 0;
        cell.head = 0;
        cell.flowX = 0;
        cell.flowY = 0;
        cell.solids = [];
        cell.coalTimer = 0;
        cell.extinguished = 0;
        cell.rpm = 0;
        cell.rattle = 0;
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

    // If tapping same tile of a rotatable/tunable component, cycle its orientation/mode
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
      return { ok: true, action: 'rotate', msg: `Pump → ${['EAST', 'SOUTH', 'WEST', 'NORTH'][cell.dir]}` };
    }
    if (cell.type === 'belt') {
      cell.dir = cell.dir === 0 ? 2 : 0;
      return { ok: true, action: 'rotate', msg: `Conveyor → ${cell.dir === 0 ? 'RIGHT →' : '← LEFT'}` };
    }
    if (cell.type === 'burner') {
      cell.throttle = cell.throttle < 0.8 ? 1.0 : (cell.throttle < 1.3 ? 1.45 : 0.55);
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

  _discover(subId, c, r) {
    if (!subId || !SUBSTANCES[subId] || this.discovered.has(subId)) return;
    this.discovered.add(subId);
    saveDiscoveredRecipes(this.discovered);
    this._popup(c + 0.5, r + 0.2, `✨ ${SUBSTANCES[subId].name.toUpperCase()}!`, SUBSTANCES[subId].glow);
    this.callbacks.onDiscovery?.(subId);
  }

  _popup(gx, gy, text, color = '#facc15') {
    this.popups.push({ x: gx, y: gy, text, color, life: 1.5, maxLife: 1.5 });
    if (this.popups.length > 26) this.popups.shift();
  }

  _spawnFx(kind, gx, gy, vx, vy, color, size = 3, life = 0.7) {
    this.bubbles.push({ kind, x: gx, y: gy, vx, vy, color, size, life, maxLife: life });
    if (this.bubbles.length > 260) this.bubbles.splice(0, this.bubbles.length - 260);
  }

  _addFluidTo(cell, type, amount, temp) {
    if (!type || amount <= 0.0005) return 0;
    const room = Math.max(0, cell.cap - cell.amount);
    const take = Math.min(amount, room);
    if (take <= 0.0005) return 0;

    if (!cell.fluid || cell.amount <= 0.01) {
      cell.fluid = type;
      cell.amount = take;
      cell.temp = temp;
      return take;
    }

    if (cell.fluid === type) {
      const total = cell.amount + take;
      cell.temp = (cell.temp * cell.amount + temp * take) / total;
      cell.amount = total;
      return take;
    }

    // Dual-fluid mixing inside Mixers & Vats (e.g. Water + Amber Extract -> Emerald Elixir!)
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
        return take;
      }
      // If mixing already-made elixir with one of its inputs, keep elixir
      if (pair.has('elixir') && (pair.has('water') || pair.has('distilled') || pair.has('extract'))) {
        const total = cell.amount + take;
        cell.temp = (cell.temp * cell.amount + temp * take) / total;
        cell.amount = total;
        cell.fluid = 'elixir';
        return take;
      }
    }

    // If destination is nearly empty (< 0.12L), replace fluid cleanly so switching recipes never jams
    if (cell.amount < 0.12) {
      cell.fluid = type;
      cell.amount = take;
      cell.temp = temp;
      return take;
    }

    // Inside a Drain, always accept incoming liquid so wrong fluids pass through & show live feedback
    if (cell.type === 'drain') {
      cell.fluid = type;
      cell.amount = Math.min(cell.cap, cell.amount + take);
      cell.temp = temp;
      return take;
    }

    return 0;
  }

  step(dt) {
    this.time += dt;
    // Always animate visual particles softly even while paused
    this._stepParticles(dt);
    if (!this.running) return;

    this.simElapsed += dt;
    const subSteps = 3;
    const sdt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this._simSubStep(sdt);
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

    // 1. Decay head/flow & update machines (sources, burners, boilers, condensers, mixers, turbines)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        cell.flowX *= 0.85;
        cell.flowY *= 0.85;
        cell.head *= 0.65;
        cell.rattle = Math.max(0, cell.rattle - dt * 2.2);

        if (cell.type === 'source') {
          const added = this._addFluidTo(cell, cell.sourceFluid, cell.sourceRate * dt, cell.sourceTemp);
          if (added > 0) cell.pressure = Math.min(2.2, cell.pressure + dt * 1.4);
          cell.temp = cell.sourceTemp;
          this._discover(cell.sourceFluid, c, r);
        }

        if (cell.type === 'hopper') {
          cell.hopperTimer -= dt;
          if (cell.hopperTimer <= 0 && this.solids.length < 34) {
            cell.hopperTimer = cell.hopperRate;
            this.solids.push({
              x: c + 0.5,
              y: r + 0.78,
              vx: 0,
              vy: 0.4,
              kind: cell.hopperSolid,
              rot: Math.random() * 6.28,
              life: 24,
            });
          }
        }

        if (cell.type === 'burner') {
          if (cell.extinguished > 0) {
            cell.extinguished = Math.max(0, cell.extinguished - dt);
          } else {
            activeFire++;
            if (cell.coalTimer > 0) cell.coalTimer = Math.max(0, cell.coalTimer - dt);
            const coalMult = cell.coalTimer > 0 ? 1.85 : 1.0;
            const heatPower = 48 * cell.throttle * coalMult;
            const above1 = this.cellAt(c, r - 1);
            if (above1 && FLUID_CELL_TYPES.has(above1.type) && above1.amount > 0.02) {
              above1.temp = Math.min(180, above1.temp + heatPower * dt);
            }
            const above2 = this.cellAt(c, r - 2);
            if (above2 && FLUID_CELL_TYPES.has(above2.type) && above2.amount > 0.02 && above1?.type !== 'wall') {
              above2.temp = Math.min(155, above2.temp + heatPower * 0.32 * dt);
            }
            if (Math.random() < (cell.coalTimer > 0 ? 0.35 : 0.16)) {
              this._spawnFx('ember', c + 0.25 + Math.random() * 0.5, r + 0.25, (Math.random() - 0.5) * 0.6, -1.2 - Math.random() * 1.1, cell.coalTimer > 0 ? '#fef08a' : '#fb923c', 2.4, 0.55);
            }
          }
        }

        if (cell.type === 'boiler') {
          // Ambient cooling slightly when unheated
          cell.temp += (20 - cell.temp) * 0.05 * dt;
          if (cell.fluid && !SUBSTANCES[cell.fluid]?.gas && cell.amount > 0.05 && cell.temp >= 94) {
            activeBoilers++;
            const boilAmt = Math.min(cell.amount, (0.95 + (cell.temp - 94) * 0.03) * dt);
            const top = this.cellAt(c, r - 1);
            const steamType = cell.temp >= 145 ? 'supersteam' : 'steam';
            if (top && this.canFluidConnect(cell, top) && top.valveMode !== 'shut') {
              const pushed = this._addFluidTo(top, steamType, boilAmt * 1.35, Math.max(106, cell.temp));
              if (pushed > 0) {
                cell.amount = Math.max(0, cell.amount - boilAmt * 0.88);
                cell.flowY = -1;
                top.flowY = -1;
                cell.pressure = Math.min(3.4, cell.pressure + dt * 0.5);
                this._discover(steamType, c, r - 1);
              } else {
                cell.pressure += dt * 1.25;
              }
            } else {
              // No top outlet -> pressure builds rapidly!
              cell.pressure += dt * 1.55;
            }
            if (Math.random() < 0.35) {
              this._spawnFx('bubble', c + 0.2 + Math.random() * 0.6, r + 0.7, (Math.random() - 0.5) * 0.2, -1.0, '#fef08a', 2.6, 0.45);
            }
          } else {
            cell.pressure = Math.max(0, cell.pressure - dt * 0.7);
          }

          if (cell.pressure > 3.2) {
            cell.rattle = Math.min(1, (cell.pressure - 3.0) / 1.4);
          }
          if (cell.pressure >= 4.4) {
            // Dramatic cork-pop steam blowout!
            cell.pressure = 1.1;
            cell.amount = Math.max(0, cell.amount - 0.8);
            cell.rattle = 1.4;
            this.blowouts++;
            this._popup(c + 0.5, r, '💥 STEAM BLOWOUT!', '#fb7185');
            for (let k = 0; k < 14; k++) {
              this._spawnFx('steam', c + 0.5, r + 0.15, (Math.random() - 0.5) * 3.4, -1.6 - Math.random() * 2.2, '#ffffff', 5.5, 0.9);
            }
            this.callbacks.onBlowout?.();
          }
        }

        if (cell.type === 'condenser' && cell.amount > 0.01) {
          cell.temp = Math.max(15, cell.temp - 55 * dt);
          if (cell.fluid === 'steam' || cell.fluid === 'supersteam') {
            cell.fluid = 'distilled';
            cell.temp = 24;
            this._discover('distilled', c, r);
            if (Math.random() < 0.25) {
              this._spawnFx('drop', c + 0.3 + Math.random() * 0.4, r + 0.5, 0, 0.8, '#67e8f9', 2.4, 0.35);
            }
          }
        }

        if (cell.type === 'turbine') {
          if (cell.amount > 0.04 && (cell.fluid === 'steam' || cell.fluid === 'supersteam')) {
            const targetRpm = cell.fluid === 'supersteam' ? 1.0 : 0.82;
            cell.rpm = Math.min(1, cell.rpm + (targetRpm - cell.rpm) * dt * 4.5);
            // Steam exhausts softly if top is open air so turbine loops never back up!
            const top = this.cellAt(c, r - 1);
            if (!top || top.type === 'empty') {
              cell.amount = Math.max(0, cell.amount - 0.75 * dt);
              if (Math.random() < 0.26) {
                this._spawnFx('steam', c + 0.5, r + 0.05, (Math.random() - 0.5) * 0.8, -1.5, '#e2e8f0', 4.4, 0.75);
              }
            }
          } else {
            cell.rpm = Math.max(0, cell.rpm - dt * 0.45);
          }
          totalRpm += cell.rpm;
        }

        if (cell.type === 'valve' && cell.valveMode === 'relief' && cell.amount > 0.2) {
          // Relief valve vents excess steam/pressure safely into air
          if (SUBSTANCES[cell.fluid]?.gas && cell.amount > 0.7) {
            cell.amount -= 0.7 * dt;
            if (Math.random() < 0.22) {
              this._spawnFx('steam', c + 0.5, r + 0.1, (Math.random() - 0.5) * 0.7, -1.4, '#e2e8f0', 3.8, 0.65);
            }
          }
        }

        if (cell.type === 'mixer' || cell.type === 'vat') {
          const spinBoost = 1 + this.mechPower * 0.9;
          cell.mixPhase += dt * (cell.type === 'mixer' ? 6.5 * spinBoost : 1.2);
          this._processMixing(cell, dt);
        }

        if (cell.type === 'pump') activePumps++;
        if (cell.type === 'belt') activeBelts++;

        if (cell.type === 'pipe' && cell.fluid === 'steam' && cell.temp >= 145) {
          cell.fluid = 'supersteam';
          this._discover('supersteam', c, r);
        }
        if (cell.fluid === 'syrup' && cell.temp >= 88 && cell.amount > 0.1) {
          cell.fluid = 'caramel';
          this._discover('caramel', c, r);
        }

        // Gentle ambient thermal drift toward 20°C in non-burner pipes
        if (cell.amount > 0.01 && cell.type !== 'source' && cell.type !== 'condenser' && cell.type !== 'boiler') {
          cell.temp += (20 - cell.temp) * 0.045 * dt;
        }
        if (cell.amount <= 0.005) {
          cell.amount = 0;
          cell.fluid = null;
        }
      }
    }

    this.mechPower = Math.min(1, totalRpm);

    // 2. Pump hydraulic head propagation (allows pumping straight up tall pipe shafts!)
    const pumpPower = 1.0 + this.mechPower * 0.75;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.type !== 'pump') continue;
        const d = DIRS[cell.dir];
        const out = this.cellAt(c + d.dx, r + d.dy);
        // Pull from non-output neighbors into pump
        for (let k = 0; k < 4; k++) {
          if (k === cell.dir) continue;
          const nb = this.cellAt(c + DIRS[k].dx, r + DIRS[k].dy);
          if (!nb || !this.canFluidConnect(cell, nb) || nb.amount <= 0.02 || nb.valveMode === 'shut') continue;
          const pull = Math.min(nb.amount, 2.2 * pumpPower * dt);
          const taken = this._addFluidTo(cell, nb.fluid, pull, nb.temp);
          if (taken > 0) {
            nb.amount -= taken;
            nb.flowX = (c - nb.col);
            nb.flowY = (r - nb.row);
          }
        }
        // Push strongly out the pump direction!
        if (out && this.canFluidConnect(cell, out) && cell.amount > 0.01 && out.valveMode !== 'shut') {
          const push = Math.min(cell.amount, 3.0 * pumpPower * dt);
          const sent = this._addFluidTo(out, cell.fluid, push, cell.temp);
          if (sent > 0) {
            cell.amount -= sent;
            cell.flowX = d.dx;
            cell.flowY = d.dy;
            out.flowX = d.dx;
            out.flowY = d.dy;
          }
          if (cell.dir === 3) {
            out.head = Math.max(out.head, 8.5 * pumpPower);
          }
        }
      }
    }

    // Propagate vertical head upward through vertical pipe shafts
    for (let r = this.rows - 1; r >= 1; r--) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (cell.head > 0.8 && cell.amount > 0.02 && !SUBSTANCES[cell.fluid]?.gas) {
          const up = this.cellAt(c, r - 1);
          if (up && this.canFluidConnect(cell, up) && up.valveMode !== 'shut' && up.type !== 'source') {
            up.head = Math.max(up.head, cell.head - 1.0);
            const lift = Math.min(cell.amount, 2.8 * dt);
            const moved = this._addFluidTo(up, cell.fluid, lift, cell.temp);
            if (moved > 0) {
              cell.amount -= moved;
              cell.flowY = -1;
              up.flowY = -1;
            }
          }
        }
      }
    }

    // 3. Gravity & Buoyancy fluid flow pass
    for (let r = this.rows - 1; r >= 0; r--) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.grid[r][c];
        if (!FLUID_CELL_TYPES.has(cell.type) || cell.type === 'drain' || cell.amount <= 0.01 || !cell.fluid) continue;
        if (cell.type === 'valve' && cell.valveMode === 'shut') continue;
        const rateMult = cell.type === 'valve' ? cell.throttle : 1.0;
        const isGas = !!SUBSTANCES[cell.fluid]?.gas;

        if (isGas) {
          // Gases rise UP first!
          const up = this.cellAt(c, r - 1);
          if (up && this.canFluidConnect(cell, up) && up.valveMode !== 'shut' && up.type !== 'source') {
            const want = Math.min(cell.amount, 3.2 * rateMult * dt);
            const moved = this._addFluidTo(up, cell.fluid, want, cell.temp);
            if (moved > 0) {
              cell.amount -= moved;
              cell.flowY = -1;
              up.flowY = -1;
            }
          }
        } else {
          // Liquids fall DOWN first!
          const down = this.cellAt(c, r + 1);
          if (down && this.canFluidConnect(cell, down) && down.valveMode !== 'shut' && down.type !== 'source') {
            // Keep a small boiling pool inside a heated boiler unless cooled
            const reserve = cell.type === 'boiler' && cell.temp > 60 ? 0.35 : 0;
            const avail = Math.max(0, cell.amount - reserve);
            if (avail > 0.01) {
              const want = Math.min(avail, 3.5 * rateMult * dt);
              const moved = this._addFluidTo(down, cell.fluid, want, cell.temp);
              if (moved > 0) {
                cell.amount -= moved;
                cell.flowY = 1;
                down.flowY = 1;
              }
            }
          } else if (cell.type === 'pipe' && (!down || !FLUID_CELL_TYPES.has(down.type))) {
            // Open downward faucet spout check: pipe with ONLY an upper neighbor pours droplets down!
            const up = this.cellAt(c, r - 1);
            const left = this.cellAt(c - 1, r);
            const right = this.cellAt(c + 1, r);
            const hasUp = up && this.canFluidConnect(cell, up);
            const hasSide = (left && this.canFluidConnect(cell, left)) || (right && this.canFluidConnect(cell, right));
            if (hasUp && !hasSide && cell.amount > 0.14 && this.droplets.length < 70) {
              const pour = Math.min(cell.amount, 0.24);
              cell.amount -= pour;
              cell.flowY = 1;
              this.droplets.push({
                x: c + 0.5 + (Math.random() - 0.5) * 0.12,
                y: r + 0.92,
                vy: 1.8,
                fluid: cell.fluid,
                amount: pour,
                temp: cell.temp,
              });
            }
          }
        }

        // Horizontal equalization across connected pipes/vats/machines
        if (cell.amount > 0.02) {
          const left = this.cellAt(c - 1, r);
          const right = this.cellAt(c + 1, r);
          const sides = ((c + r) % 2 === 0) ? [right, left] : [left, right];
          for (const nb of sides) {
            if (!nb || !this.canFluidConnect(cell, nb) || nb.valveMode === 'shut' || nb.type === 'source') continue;
            // Don't drain out of a boiler sideways if it's actively boiling unless level is high
            if (cell.type === 'boiler' && !isGas && cell.amount < 0.7) continue;
            const myFill = cell.amount / cell.cap;
            const nbFill = nb.amount / nb.cap;
            const diff = isGas ? Math.max(0.15, myFill - nbFill) : (myFill - nbFill);
            if (diff > 0.02 || nb.type === 'drain' || cell.type === 'source') {
              const transfer = Math.min(cell.amount * 0.45, (cell.type === 'source' ? 2.4 : (1.5 + diff * 3.0)) * rateMult * dt);
              const moved = this._addFluidTo(nb, cell.fluid, transfer, cell.temp);
              if (moved > 0) {
                cell.amount -= moved;
                const dirX = Math.sign(nb.col - c);
                cell.flowX = dirX;
                nb.flowX = dirX;
              }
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
        if (cell.targetFluid && cell.amount > 0.02 && cell.fluid) {
          const drainAmt = Math.min(cell.amount, 2.2 * dt);
          const fluidOk = cell.fluid === cell.targetFluid;
          const minOk = cell.minTemp == null || cell.temp >= cell.minTemp - 1.5;
          const maxOk = cell.maxTemp == null || cell.temp <= cell.maxTemp + 1.5;
          const pwrOk = !cell.requirePower || this.mechPower >= 0.35;

          if (fluidOk && minOk && maxOk && pwrOk) {
            cell.delivered = Math.min(cell.targetAmount, cell.delivered + drainAmt * 1.35);
            cell.statusHint = 'FLOWING ✓';
            if (Math.random() < 0.25) {
              this._spawnFx('spark', c + 0.5, r + 0.3, (Math.random() - 0.5) * 1.4, -1.2, '#34d399', 2.4, 0.45);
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
        } else if (cell.amount <= 0.02 && cell.delivered < cell.targetAmount) {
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
    if (!cell.fluid || cell.amount < 0.15) return;
    // Check solid dissolution recipes!
    if (cell.solids.length > 0) {
      const solidKind = cell.solids[0];
      const isMixer = cell.type === 'mixer';
      // 1) Water/Distilled + Sugar (warm) -> Golden Syrup
      if (solidKind === 'sugar' && (cell.fluid === 'water' || cell.fluid === 'distilled') && cell.temp >= (isMixer ? 45 : 64)) {
        cell.solids.shift();
        cell.fluid = 'syrup';
        this._discover('syrup', cell.col, cell.row);
        this._spawnFx('spark', cell.col + 0.5, cell.row + 0.4, (Math.random() - 0.5) * 1.6, -1.4, '#fef08a', 3, 0.55);
      }
      // 2) Syrup/Elixir + Fizz Berry (cool) -> Neon Fizz Soda
      else if (solidKind === 'herb' && (cell.fluid === 'syrup' || cell.fluid === 'elixir') && cell.temp <= 44 && isMixer) {
        cell.solids.shift();
        cell.fluid = 'fizz';
        this._discover('fizz', cell.col, cell.row);
        this._spawnFx('spark', cell.col + 0.5, cell.row + 0.4, (Math.random() - 0.5) * 2.0, -1.6, '#f472b6', 3.2, 0.6);
      }
      // 3) Distilled Water + Cryo Ore (cool) -> Cryo Coolant
      else if (solidKind === 'ore' && cell.fluid === 'distilled' && cell.temp <= 50 && isMixer) {
        cell.solids.shift();
        cell.fluid = 'coolant';
        this._discover('coolant', cell.col, cell.row);
        this._spawnFx('spark', cell.col + 0.5, cell.row + 0.4, (Math.random() - 0.5) * 2.0, -1.6, '#22d3ee', 3.2, 0.6);
      }
    }

    // If a vat somehow got dual fluids without a mixer paddle, blend slowly if hot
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
      d.vy = Math.min(8.5, d.vy + 11 * dt);
      d.y += d.vy * dt;
      const c = Math.floor(d.x);
      const r = Math.floor(d.y);
      if (r >= this.rows || c < 0 || c >= this.cols) {
        this.spills++;
        this.droplets.splice(i, 1);
        continue;
      }
      const cell = this.grid[r][c];
      if (OPEN_TOP_TYPES.has(cell.type)) {
        this._addFluidTo(cell, d.fluid, d.amount, d.temp);
        this._spawnFx('drop', d.x, r + 0.35, (Math.random() - 0.5) * 1.2, -1.2, SUBSTANCES[d.fluid]?.color || '#38bdf8', 2.2, 0.35);
        this.droplets.splice(i, 1);
      } else if (cell.type === 'burner') {
        // Water splashes onto fire -> extinguishes with a huge hiss of steam!
        if (cell.extinguished <= 0) {
          this._popup(c + 0.5, r, '💨 FIRE DOUSED!', '#bae6fd');
          this.callbacks.onHiss?.();
        }
        cell.extinguished = 2.6;
        for (let k = 0; k < 5; k++) {
          this._spawnFx('steam', d.x, r + 0.25, (Math.random() - 0.5) * 1.8, -1.6 - Math.random(), '#e2e8f0', 4.5, 0.7);
        }
        this.spills++;
        this.droplets.splice(i, 1);
      } else if (cell.type === 'wall' || cell.type === 'belt') {
        this.spills++;
        this._spawnFx('drop', d.x, d.y, (Math.random() - 0.5) * 1.4, -0.8, SUBSTANCES[d.fluid]?.color || '#38bdf8', 2, 0.3);
        this.droplets.splice(i, 1);
      }
    }
  }

  _stepSolids(dt) {
    const beltSpd = 1.9 + this.mechPower * 1.05;
    for (let i = this.solids.length - 1; i >= 0; i--) {
      const s = this.solids[i];
      s.life -= dt;
      if (s.life <= 0) { this.solids.splice(i, 1); continue; }

      const c = Math.floor(s.x);
      const r = Math.floor(s.y);
      const cur = this.cellAt(c, r);

      if (cur && cur.type === 'belt') {
        // Ride cleanly on the conveyor belt rollers!
        const surfaceY = r + 0.36;
        if (s.y >= surfaceY) {
          s.y = surfaceY;
          s.vy = 0;
          const dirX = cur.dir === 0 ? 1 : -1;
          s.vx = dirX * beltSpd;
          s.rot += dirX * dt * 4.5;
        } else {
          s.vy += 12 * dt;
        }
      } else {
        s.vy = Math.min(8.5, s.vy + 12.5 * dt);
        s.vx *= 0.985;
        s.rot += s.vx * dt * 2.5;
      }

      const nx = s.x + s.vx * dt;
      const ny = s.y + s.vy * dt;
      const nc = Math.floor(nx);
      const nr = Math.floor(ny);

      if (nr >= this.rows || nc < 0 || nc >= this.cols) {
        this.spills++;
        this.solids.splice(i, 1);
        continue;
      }

      const nextCell = this.grid[nr][nc];
      if (nextCell.type === 'wall') {
        s.vx *= -0.35;
        s.y = ny;
        continue;
      }

      // Splash into Vat or Mixer!
      if ((nextCell.type === 'vat' || nextCell.type === 'mixer') && ny >= nr + 0.3) {
        if (nextCell.solids.length < 6) {
          nextCell.solids.push(s.kind);
        }
        this.callbacks.onSplash?.();
        for (let k = 0; k < 5; k++) {
          this._spawnFx('drop', nx, nr + 0.3, (Math.random() - 0.5) * 1.8, -1.5 - Math.random() * 0.8, SOLIDS[s.kind]?.accent || '#fef08a', 2.4, 0.42);
        }
        this.solids.splice(i, 1);
        continue;
      }

      // Drop into Fire Burner -> Coal Supercharge!
      if (nextCell.type === 'burner' && ny >= nr + 0.25) {
        if (s.kind === 'coal') {
          nextCell.coalTimer = 9.5;
          nextCell.extinguished = 0;
          this._popup(nc + 0.5, nr, '🔥 COAL BOOST!', '#facc15');
          this.callbacks.onCoalBoost?.();
          for (let k = 0; k < 10; k++) {
            this._spawnFx('ember', nc + 0.5, nr + 0.35, (Math.random() - 0.5) * 2.4, -2.0 - Math.random() * 1.4, '#fef08a', 2.8, 0.65);
          }
        } else {
          this._spawnFx('steam', nx, nr + 0.25, 0, -1.2, '#94a3b8', 3.5, 0.5);
        }
        this.solids.splice(i, 1);
        continue;
      }

      // Solid shipping crate drain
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
