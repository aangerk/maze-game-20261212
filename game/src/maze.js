// Maze generation: a seeded recursive-backtracker labyrinth, lightly braided with
// loops, then locked with key doors that genuinely block the way out. Placement is
// verified by a full state-space search (position + keys held + doors open) before
// the level is handed back — an unsolvable or door-bypassable maze is regenerated
// from the same seeded stream, so a seed always yields the same solvable depths.

import { KEY_COLORS } from './config.js';

export const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4 },   // north
  { dx: 1, dy: 0, bit: 2, opp: 8 },    // east
  { dx: 0, dy: 1, bit: 4, opp: 1 },    // south (its opposite side is north)
  { dx: -1, dy: 0, bit: 8, opp: 2 },   // west (its opposite side is east)
];

export const idxOf = (cols, x, y) => y * cols + x;
export const xyOf = (cols, i) => ({ x: i % cols, y: Math.floor(i / cols) });

/** Canonical id for the edge between two adjacent cell indices (either direction). */
export const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Cells reachable from `from` through open passages, optionally treating `closedEdges`
 *  (edgeKey strings) as walls. Returns a Map of cell index -> step distance. */
export function bfsDistances(level, from, closedEdges) {
  const { cols, rows, walls } = level;
  const dist = new Map([[from, 0]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const { x, y } = xyOf(cols, cur);
    const d = dist.get(cur);
    for (const dir of DIRS) {
      if (walls[cur] & dir.bit) continue;
      const nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = idxOf(cols, nx, ny);
      if (closedEdges && closedEdges.has(edgeKey(cur, ni))) continue;
      if (!dist.has(ni)) { dist.set(ni, d + 1); queue.push(ni); }
    }
  }
  return dist;
}

/** One shortest path (list of cell indices, start..goal inclusive) or null. */
export function bfsPath(level, from, goal, closedEdges) {
  const { cols, rows, walls } = level;
  const parent = new Map([[from, -1]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === goal) break;
    const { x, y } = xyOf(cols, cur);
    for (const dir of DIRS) {
      if (walls[cur] & dir.bit) continue;
      const nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = idxOf(cols, nx, ny);
      if (closedEdges && closedEdges.has(edgeKey(cur, ni))) continue;
      if (!parent.has(ni)) { parent.set(ni, cur); queue.push(ni); }
    }
  }
  if (!parent.has(goal)) return null;
  const path = [];
  for (let cur = goal; cur !== -1; cur = parent.get(cur)) path.push(cur);
  return path.reverse();
}

/** Carve a perfect maze with an iterative backtracker driven by `rng`. */
function carvePerfectMaze(rng, cols, rows) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const seen = new Uint8Array(cols * rows);
  const stack = [0];
  seen[0] = 1;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const { x, y } = xyOf(cols, cur);
    const options = [];
    for (const dir of DIRS) {
      const nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = idxOf(cols, nx, ny);
      if (!seen[ni]) options.push({ dir, ni });
    }
    if (!options.length) { stack.pop(); continue; }
    const { dir, ni } = rng.pick(options);
    walls[cur] &= ~dir.bit;
    walls[ni] &= ~dir.opp;
    seen[ni] = 1;
    stack.push(ni);
  }
  return walls;
}

/** Knock out a few extra walls so the labyrinth has loops — routes to choose, wrong
 *  turns that cost time but never a dead certainty. Kept light so doors still matter. */
function braidLoops(rng, walls, cols, rows, fraction) {
  const candidates = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = idxOf(cols, x, y);
    if (x + 1 < cols && (walls[i] & 2)) candidates.push([i, idxOf(cols, x + 1, y), 2, 8]);
    if (y + 1 < rows && (walls[i] & 4)) candidates.push([i, idxOf(cols, x, y + 1), 4, 1]);
  }
  rng.shuffle(candidates);
  const count = Math.floor(candidates.length * fraction);
  for (let k = 0; k < count; k++) {
    const [a, b, bit, opp] = candidates[k];
    walls[a] &= ~bit;
    walls[b] &= ~opp;
  }
}

/** Full solvability proof: BFS over (cell, keys held, doors open). Also returns
 *  whether the exit is reachable with no keys at all (it must not be, when the
 *  level has doors — a door the player can walk around locks nothing). */
function proveSolvable(level) {
  const { cols, rows, walls, start, exit, doors } = level;
  const doorByEdge = new Map(doors.map((d, i) => [edgeKey(d.a, d.b), i]));
  const keyAt = new Map(doors.map((d) => [`${d.key.x},${d.key.y}`, d.color]));
  const startI = idxOf(cols, start.x, start.y);
  const exitI = idxOf(cols, exit.x, exit.y);
  // Reachable with no keys at all? Every door shut: a plain flood from the start.
  const allClosed = new Set(doors.map((d) => d.edge));
  const noKeyReachable = bfsDistances(level, startI, allClosed).has(exitI);
  const seen = new Set([`${startI}|0|0`]);
  const queue = [{ cell: startI, keys: 0, open: 0, parent: null }];
  for (let head = 0; head < queue.length; head++) {
    const s = queue[head];
    if (s.cell === exitI) {
      const solutionCells = new Set();
      for (let cur = s; cur; cur = cur.parent) solutionCells.add(cur.cell);
      return { solvable: true, noKeyReachable, solutionCells };
    }
    const { x, y } = xyOf(cols, s.cell);
    for (const dir of DIRS) {
      if (walls[s.cell] & dir.bit) continue;
      const nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = idxOf(cols, nx, ny);
      let { keys, open } = s;
      const di = doorByEdge.get(edgeKey(s.cell, ni));
      if (di !== undefined && !(open & (1 << di))) {
        const bit = 1 << KEY_COLORS.indexOf(doors[di].color);
        if (!(keys & bit)) continue;
        keys &= ~bit;
        open |= 1 << di;
      }
      const kColor = keyAt.get(`${nx},${ny}`);
      if (kColor) keys |= 1 << KEY_COLORS.indexOf(kColor);
      const id = `${ni}|${keys}|${open}`;
      if (!seen.has(id)) { seen.add(id); queue.push({ cell: ni, keys, open, parent: s }); }
    }
  }
  return { solvable: false, noKeyReachable };
}

/** Place `count` locked doors on the start-to-exit route and a matching key for each
 *  in territory reachable before that door. Returns door records or null on failure. */
function placeDoors(rng, level, count) {
  const { cols, rows, start, exit } = level;
  const startI = idxOf(cols, start.x, start.y);
  const exitI = idxOf(cols, exit.x, exit.y);
  const route = bfsPath(level, startI, exitI, null);
  if (!route || route.length < 10) return null;
  const doors = [];
  const closed = new Set();
  const usedKeyCells = new Set([startI, exitI]);
  for (let i = 0; i < count; i++) {
    // Door i sits near its share of the route, never in the first or last few cells.
    const at = Math.floor(route.length * ((i + 1) / (count + 1)));
    let placed = null;
    for (let step = 0; step < route.length && !placed; step++) {
      const probe = (at + step) % route.length;
      const a = route[probe];
      const b = route[probe + 1];
      if (b === undefined) continue;
      if (probe < 3 || probe > route.length - 5) continue;
      const ek = edgeKey(a, b);
      if (closed.has(ek)) continue;
      // The key must be reachable with every door placed so far (plus this one) shut.
      const trial = new Set(closed);
      trial.add(ek);
      const reach = bfsDistances(level, startI, trial);
      const candidates = [...reach.entries()]
        .filter(([cell, d]) => d >= 5 && !usedKeyCells.has(cell))
        .sort((p, q) => q[1] - p[1]);
      if (!candidates.length) continue;
      const top = candidates.slice(0, Math.max(1, Math.floor(candidates.length / 3)));
      const [keyCell] = rng.pick(top);
      const { x: kx, y: ky } = xyOf(cols, keyCell);
      usedKeyCells.add(keyCell);
      placed = { a, b, edge: ek, color: KEY_COLORS[i % KEY_COLORS.length], key: { x: kx, y: ky } };
      closed.add(ek);
    }
    if (!placed) return null;
    doors.push(placed);
  }
  return doors;
}

/** Scatter `count` tokens on far-enough cells, avoiding `avoid` indices. */
function scatter(rng, level, count, minDist, avoid) {
  const { cols, start } = level;
  const dist = bfsDistances(level, idxOf(cols, start.x, start.y), null);
  const pool = [...dist.entries()]
    .filter(([cell, d]) => d >= minDist && !avoid.has(cell))
    .map(([cell]) => cell);
  rng.shuffle(pool);
  const taken = new Set(avoid);
  const out = [];
  for (const cell of pool) {
    if (out.length >= count) break;
    if (taken.has(cell)) continue;
    taken.add(cell);
    const { x, y } = xyOf(cols, cell);
    out.push({ x, y });
  }
  return out;
}

/** Build one depth: maze, braided loops, doors+keys (proven), gems, traps, oil,
 *  a heart, and warden spawn cells. Retries from the same stream until proven. */
export function generateLevel(rng, spec) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const walls = carvePerfectMaze(rng, spec.cols, spec.rows);
    braidLoops(rng, walls, spec.cols, spec.rows, 0.05);
    const level = {
      spec, cols: spec.cols, rows: spec.rows, walls,
      start: { x: 0, y: 0 }, exit: null, doors: [],
      gems: [], traps: new Set(), oils: [], hearts: [], wardenSpawns: [],
    };
    const dist = bfsDistances(level, 0, null);
    let exitI = 0;
    for (const [cell, d] of dist) if (d > dist.get(exitI)) exitI = cell;
    level.exit = xyOf(spec.cols, exitI);

    const doors = spec.doors > 0 ? placeDoors(rng, level, spec.doors) : [];
    if (!doors) continue;
    level.doors = doors;
    const proof = proveSolvable(level);
    if (!proof.solvable) continue;
    if (spec.doors > 0 && proof.noKeyReachable) continue; // a door that locks nothing

    const avoid = new Set([0, exitI, ...doors.map((d) => idxOf(spec.cols, d.key.x, d.key.y))]);
    level.gems = scatter(rng, level, spec.gems, 2, avoid).map((p) => ({ ...p, taken: false }));
    // Spike plates guard side corridors and gem alcoves only — never the proven
    // solution route, so a careful run is never forced to bleed hearts.
    const trapAvoid = new Set([...avoid, ...(proof.solutionCells ?? [])]);
    const trapCells = scatter(rng, level, spec.traps, 3, trapAvoid);
    level.traps = new Set(trapCells.map((p) => idxOf(spec.cols, p.x, p.y)));
    level.oils = scatter(rng, level, 2, 4, avoid);
    level.hearts = scatter(rng, level, spec.wardens > 0 ? 1 : 0, 6, avoid);
    level.wardenSpawns = scatter(rng, level, spec.wardens, Math.floor(dist.get(exitI) * 0.55), avoid);
    return level;
  }
  throw new Error('generateLevel: no solvable maze found in 60 attempts');
}
