// Ship Battle — 5-Starship Fleet Definitions, Placement Validation & Tactical Hunt/Target AI

export const GRID_SIZE = 10;

export const FLEET_DEFS = [
  { id: 'dreadnought', name: 'Dreadnought', short: 'DREAD', len: 5, accent: '#38bdf8' },
  { id: 'cruiser',     name: 'Cruiser',     short: 'CRUIS', len: 4, accent: '#818cf8' },
  { id: 'destroyer',   name: 'Destroyer',   short: 'DESTR', len: 3, accent: '#34d399' },
  { id: 'corvette',    name: 'Corvette',    short: 'CORV',  len: 3, accent: '#22d3ee' },
  { id: 'scout',       name: 'Scout',       short: 'SCOUT', len: 2, accent: '#facc15' },
];

export const FLEET_BY_ID = Object.fromEntries(FLEET_DEFS.map((d) => [d.id, d]));

export function shipCells(sh) {
  const cells = [];
  for (let i = 0; i < sh.len; i++) {
    cells.push({
      x: sh.dir === 'h' ? sh.x + i : sh.x,
      y: sh.dir === 'v' ? sh.y + i : sh.y,
    });
  }
  return cells;
}

export function shipContains(sh, x, y) {
  if (sh.dir === 'h') return y === sh.y && x >= sh.x && x < sh.x + sh.len;
  return x === sh.x && y >= sh.y && y < sh.y + sh.len;
}

export function isValidPlacement(fleet, candidate, ignoreId = '') {
  const cells = shipCells(candidate);
  for (const c of cells) {
    if (c.x < 0 || c.x >= GRID_SIZE || c.y < 0 || c.y >= GRID_SIZE) return false;
  }
  for (const other of fleet) {
    if (other.id === ignoreId) continue;
    for (const oc of shipCells(other)) {
      for (const c of cells) {
        if (oc.x === c.x && oc.y === c.y) return false;
      }
    }
  }
  return true;
}

export function tryPlaceShip(fleet, shipId, rawX, rawY, dir) {
  const spec = FLEET_BY_ID[shipId];
  if (!spec) return null;
  const maxX = dir === 'h' ? GRID_SIZE - spec.len : GRID_SIZE - 1;
  const maxY = dir === 'v' ? GRID_SIZE - spec.len : GRID_SIZE - 1;
  const x = Math.max(0, Math.min(maxX, rawX));
  const y = Math.max(0, Math.min(maxY, rawY));
  const cand = { id: spec.id, x, y, dir, len: spec.len, hits: 0, sunk: false };
  if (isValidPlacement(fleet, cand, shipId)) return cand;
  return null;
}

export function randomFleet() {
  for (let attempt = 0; attempt < 60; attempt++) {
    const fleet = [];
    let ok = true;
    for (const spec of FLEET_DEFS) {
      let placed = null;
      for (let t = 0; t < 120; t++) {
        const dir = Math.random() < 0.5 ? 'h' : 'v';
        const maxX = dir === 'h' ? GRID_SIZE - spec.len : GRID_SIZE - 1;
        const maxY = dir === 'v' ? GRID_SIZE - spec.len : GRID_SIZE - 1;
        const x = Math.floor(Math.random() * (maxX + 1));
        const y = Math.floor(Math.random() * (maxY + 1));
        const cand = { id: spec.id, x, y, dir, len: spec.len, hits: 0, sunk: false };
        if (isValidPlacement(fleet, cand)) {
          placed = cand;
          break;
        }
      }
      if (!placed) {
        ok = false;
        break;
      }
      fleet.push(placed);
    }
    if (ok) return fleet;
  }
  // Deterministic safe fallback
  return FLEET_DEFS.map((spec, idx) => ({
    id: spec.id,
    x: 0,
    y: idx * 2,
    dir: 'h',
    len: spec.len,
    hits: 0,
    sunk: false,
  }));
}

export function cloneFleet(fleet) {
  return fleet.map((s) => ({ ...s }));
}

export function serializeFleetForAPI(fleet) {
  return fleet.map((s) => ({
    id: s.id,
    x: s.x,
    y: s.y,
    dir: s.dir,
    len: s.len,
  }));
}

// Smart Hunt/Target Space Admiral AI
// - 'cadet': random hunt + orthogonal target follow-up (occasionally misses a beat)
// - 'admiral': density probability heatmap over remaining unsunk ship lengths + sharp axis locking!
export class ShipBattleAI {
  constructor(tier = 'admiral') {
    this.tier = tier === 'cadet' ? 'cadet' : 'admiral';
  }

  chooseShot(shotsFired, remainingEnemyLens) {
    const tried = new Set(shotsFired.map((s) => `${s.x},${s.y}`));
    const unresolvedHits = [];
    const sunkIds = new Set(shotsFired.filter((s) => s.sunkId).map((s) => s.sunkId));

    // Track cells belonging to unsunk hits
    const hitGrid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
    for (const s of shotsFired) {
      hitGrid[s.y][s.x] = s.hit ? 2 : 1; // 1 = miss, 2 = hit
    }

    // Mark hits that are part of already-sunk ships if caller tracks shipId, or simply focus on
    // hits adjacent to unshot cells (works even with pure fog-of-war shot history!).
    for (const s of shotsFired) {
      if (s.hit && !s._resolved) {
        unresolvedHits.push(s);
      }
    }

    const inBounds = (x, y) => x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
    const avail = (x, y) => inBounds(x, y) && !tried.has(`${x},${y}`);

    // 1. TARGET MODE: follow up active unsunk hits
    if (unresolvedHits.length > 0) {
      // Check if 2+ unresolved hits form a horizontal or vertical line
      const lineCandidates = [];
      if (unresolvedHits.length >= 2) {
        for (let i = 0; i < unresolvedHits.length; i++) {
          for (let j = i + 1; j < unresolvedHits.length; j++) {
            const a = unresolvedHits[i];
            const b = unresolvedHits[j];
            if (a.y === b.y && Math.abs(a.x - b.x) === 1) {
              // Horizontal streak — walk both ends
              let lx = Math.min(a.x, b.x) - 1;
              while (inBounds(lx, a.y) && hitGrid[a.y][lx] === 2) lx--;
              if (avail(lx, a.y)) lineCandidates.push({ x: lx, y: a.y });
              let rx = Math.max(a.x, b.x) + 1;
              while (inBounds(rx, a.y) && hitGrid[a.y][rx] === 2) rx++;
              if (avail(rx, a.y)) lineCandidates.push({ x: rx, y: a.y });
            } else if (a.x === b.x && Math.abs(a.y - b.y) === 1) {
              // Vertical streak — walk both ends
              let ty = Math.min(a.y, b.y) - 1;
              while (inBounds(a.x, ty) && hitGrid[ty][a.x] === 2) ty--;
              if (avail(a.x, ty)) lineCandidates.push({ x: a.x, y: ty });
              let by = Math.max(a.y, b.y) + 1;
              while (inBounds(a.x, by) && hitGrid[by][a.x] === 2) by++;
              if (avail(a.x, by)) lineCandidates.push({ x: a.x, y: by });
            }
          }
        }
      }
      if (lineCandidates.length > 0) {
        return lineCandidates[Math.floor(Math.random() * lineCandidates.length)];
      }

      // Otherwise try orthogonal neighbors of unresolved hits
      const orth = [];
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const h of unresolvedHits) {
        for (const [dx, dy] of dirs) {
          const nx = h.x + dx;
          const ny = h.y + dy;
          if (avail(nx, ny)) orth.push({ x: nx, y: ny });
        }
      }
      if (orth.length > 0) {
        return orth[Math.floor(Math.random() * orth.length)];
      }
    }

    // 2. HUNT MODE
    if (this.tier === 'cadet') {
      const open = [];
      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          if (!tried.has(`${x},${y}`)) open.push({ x, y });
        }
      }
      return open[Math.floor(Math.random() * open.length)] || { x: 0, y: 0 };
    }

    // ADMIRAL: Probability density map over all valid placements of remaining enemy ships
    const lens = remainingEnemyLens && remainingEnemyLens.length
      ? remainingEnemyLens
      : [5, 4, 3, 3, 2];
    const minLen = Math.min(...lens);
    const heat = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));

    for (const L of lens) {
      // Horizontal placements
      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x <= GRID_SIZE - L; x++) {
          let blocked = false;
          for (let k = 0; k < L; k++) {
            if (tried.has(`${x + k},${y}`)) { blocked = true; break; }
          }
          if (!blocked) {
            for (let k = 0; k < L; k++) heat[y][x + k] += 1;
          }
        }
      }
      // Vertical placements
      for (let y = 0; y <= GRID_SIZE - L; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          let blocked = false;
          for (let k = 0; k < L; k++) {
            if (tried.has(`${x},${y + k}`)) { blocked = true; break; }
          }
          if (!blocked) {
            for (let k = 0; k < L; k++) heat[y + k][x] += 1;
          }
        }
      }
    }

    let bestScore = -1;
    let bestCells = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (tried.has(`${x},${y}`)) continue;
        // Checkerboard parity boost matching smallest surviving ship
        const parityBoost = ((x + y) % Math.max(2, minLen) === 0) ? 1.18 : 1.0;
        const val = heat[y][x] * parityBoost;
        if (val > bestScore + 0.01) {
          bestScore = val;
          bestCells = [{ x, y }];
        } else if (Math.abs(val - bestScore) <= 0.01) {
          bestCells.push({ x, y });
        }
      }
    }
    if (bestCells.length > 0) {
      return bestCells[Math.floor(Math.random() * bestCells.length)];
    }

    // Fallback
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (!tried.has(`${x},${y}`)) return { x, y };
      }
    }
    return { x: 0, y: 0 };
  }
}

// Helper for AI mode to mark cells of a newly sunk ship as resolved
export function markSunkShotsResolved(shotsFired, sunkShip) {
  if (!sunkShip) return;
  const cells = new Set(shipCells(sunkShip).map((c) => `${c.x},${c.y}`));
  for (const s of shotsFired) {
    if (s.hit && cells.has(`${s.x},${s.y}`)) {
      s._resolved = true;
    }
  }
}
