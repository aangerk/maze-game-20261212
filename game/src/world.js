// The rules of Lanternbound, with no drawing and no DOM: a run across five seeded
// depths. The cartographer walks cell to cell by lantern light; keys open the doors
// that block the way out, gems and spare time build the score, spike plates and
// patrolling warden wisps cost hearts, and the run ends in victory or darkness.

import { LEVELS, TUNING, KEY_COLORS } from './config.js';
import { makeRng } from './random.js';
import { DIRS, idxOf, xyOf, edgeKey, generateLevel, bfsDistances } from './maze.js';

export const SCREEN = { TITLE: 'title', PLAY: 'play', PAUSED: 'paused', CLEAR: 'clear', WIN: 'win', LOSE: 'lose' };

const keyBit = (color) => 1 << KEY_COLORS.indexOf(color);

/** A fresh run over `seed`: score, tallies, and the first depth loaded. */
export function newRun(seed) {
  const run = {
    seed,
    levelIndex: 0,
    score: 0,
    gems: 0,
    moves: 0,
    doorsOpened: 0,
    echoes: 0,
    screen: SCREEN.TITLE,
    lastEvent: null,
    level: null,
  };
  startLevel(run);
  return run;
}

/** Load depth `run.levelIndex`: generate its maze from the run seed, place the
 *  cartographer at the entrance with full hearts and the par clock running. */
export function startLevel(run) {
  const spec = LEVELS[run.levelIndex];
  const genRng = makeRng((run.seed * 31 + run.levelIndex * 7919 + 1013904223) >>> 0);
  const level = generateLevel(genRng, spec);
  const startI = idxOf(level.cols, level.start.x, level.start.y);
  run.level = level;
  run.player = { x: level.start.x, y: level.start.y };
  run.facing = 1;
  run.hearts = TUNING.maxHearts;
  run.timeLeft = spec.par * 1.8;
  run.levelMoves = 0;
  run.keysHeld = 0;
  run.explored = new Set();
  run.oilTimer = 0;
  run.echoCooldown = 0;
  run.echoArrow = null;
  run.invulnTimer = 0;
  run.walkPath = null;
  run.walkAcc = 0;
  run.rng = makeRng((run.seed * 131 + run.levelIndex * 17 + 5) >>> 0);
  run.wardens = level.wardenSpawns.map((s) => ({ x: s.x, y: s.y, sx: s.x, sy: s.y, acc: 0 }));
  run.trapsArmed = new Set(level.traps);
  run.msg = `Depth ${run.levelIndex + 1} — ${spec.name}. Find the way out.`;
  run.levelStart = {
    score: run.score, gems: run.gems, moves: run.moves,
    doorsOpened: run.doorsOpened, echoes: run.echoes,
  };
  revealAround(run);
  run.screen = SCREEN.PLAY;
}

/** Restart the current depth from the entrance: tallies roll back to the depth's
 *  starting values and the same seeded maze is rebuilt. */
export function restartDepth(run) {
  const snap = run.levelStart;
  if (snap) {
    run.score = snap.score;
    run.gems = snap.gems;
    run.moves = snap.moves;
    run.doorsOpened = snap.doorsOpened;
    run.echoes = snap.echoes;
  }
  startLevel(run);
}

/** The cartographer's current light radius in cells (oil flares it wider). */
export function lightRadius(run) {
  return run.oilTimer > 0 ? TUNING.oilRadius : TUNING.lightRadius;
}

/** Mark every cell within lantern reach as explored. Light travels corridors:
 *  distance is maze steps, and shut doors block it. */
export function revealAround(run) {
  const level = run.level;
  const closed = closedDoorEdges(run);
  const dist = bfsDistances(level, idxOf(level.cols, run.player.x, run.player.y), closed);
  const radius = lightRadius(run);
  for (const [cell, d] of dist) if (d <= radius) run.explored.add(cell);
}

/** Edge keys of the doors still shut on this depth. */
export function closedDoorEdges(run) {
  const closed = new Set();
  for (const door of run.level.doors) if (!door.open) closed.add(door.edge);
  return closed;
}

/** The door record on the edge between cells a and b, if any. */
function doorBetween(run, a, b) {
  return run.level.doors.find((d) => d.edge === edgeKey(a, b)) ?? null;
}

/** Can the cartographer step from cell `fromI` in direction `dir`? Returns
 *  { ok, door, toI } — a shut door is passable only while its key is held. */
function stepTarget(run, fromI, dir) {
  const level = run.level;
  if (level.walls[fromI] & dir.bit) return { ok: false };
  const { x, y } = xyOf(level.cols, fromI);
  const nx = x + dir.dx, ny = y + dir.dy;
  if (nx < 0 || ny < 0 || nx >= level.cols || ny >= level.rows) return { ok: false };
  const toI = idxOf(level.cols, nx, ny);
  const door = doorBetween(run, fromI, toI);
  if (door && !door.open && !(run.keysHeld & keyBit(door.color))) return { ok: false, door, locked: true };
  return { ok: true, door, toI, nx, ny };
}

/** Try to walk one cell in direction (dx,dy). Resolves pickups, traps, doors and
 *  the exit; sets run.lastEvent for sound and effects. Returns true if moved. */
export function tryMove(run, dx, dy) {
  if (run.screen !== SCREEN.PLAY) return false;
  const level = run.level;
  const dir = DIRS.find((d) => d.dx === dx && d.dy === dy);
  if (!dir) return false;
  run.facing = dx < 0 ? -1 : dx > 0 ? 1 : run.facing;
  const fromI = idxOf(level.cols, run.player.x, run.player.y);
  const step = stepTarget(run, fromI, dir);
  if (!step.ok) {
    run.lastEvent = { type: step.locked ? 'locked' : 'bump', door: step.door ?? null };
    if (step.locked) run.msg = `Locked — you need the ${step.door.color} key.`;
    return false;
  }
  run.walkPath = null;
  run.player.x = step.nx;
  run.player.y = step.ny;
  run.moves += 1;
  run.levelMoves += 1;
  let event = 'step';

  if (step.door && !step.door.open) {
    step.door.open = true;
    run.keysHeld &= ~keyBit(step.door.color);
    run.score += TUNING.doorScore;
    run.doorsOpened += 1;
    run.msg = `The ${step.door.color} door swings open.`;
    event = 'door';
  }

  const here = idxOf(level.cols, step.nx, step.ny);
  for (const gem of level.gems) {
    if (!gem.taken && gem.x === step.nx && gem.y === step.ny) {
      gem.taken = true;
      run.gems += 1;
      run.score += TUNING.gemScore;
      run.msg = `Gem shard +${TUNING.gemScore}.`;
      event = 'gem';
    }
  }
  for (const door of level.doors) {
    if (door.key.x === step.nx && door.key.y === step.ny && !door.collected) {
      door.collected = true;
      run.keysHeld |= keyBit(door.color);
      run.score += TUNING.keyScore;
      run.msg = `${cap(door.color)} key taken.`;
      event = 'key';
    }
  }
  for (let i = level.oils.length - 1; i >= 0; i--) {
    if (level.oils[i].x === step.nx && level.oils[i].y === step.ny) {
      level.oils.splice(i, 1);
      run.oilTimer = TUNING.oilSeconds;
      run.msg = 'Lantern oil — the light blooms wider.';
      event = 'oil';
    }
  }
  for (let i = level.hearts.length - 1; i >= 0; i--) {
    if (level.hearts[i].x === step.nx && level.hearts[i].y === step.ny) {
      level.hearts.splice(i, 1);
      run.hearts = Math.min(TUNING.maxHearts, run.hearts + 1);
      run.score += TUNING.heartScore;
      run.msg = `Bandage +${TUNING.heartScore} — hearts restored.`;
      event = 'heart';
    }
  }
  if (run.trapsArmed.has(here)) {
    run.trapsArmed.delete(here);
    run.hearts -= 1;
    run.score -= TUNING.trapPenalty;
    run.msg = `Spike plate! A heart lost (${TUNING.trapPenalty} pts).`;
    event = 'trap';
    if (run.hearts <= 0) return loseRun(run, event);
  }
  const warden = run.wardens.find((w) => w.x === step.nx && w.y === step.ny);
  if (warden && run.invulnTimer <= 0) {
    caughtByWarden(run, warden);
    event = 'caught';
    if (run.hearts <= 0) return loseRun(run, event);
  }

  revealAround(run);
  if (step.nx === level.exit.x && step.ny === level.exit.y) {
    run.lastEvent = { type: 'exit', prev: event };
    clearLevel(run);
    return true;
  }
  run.lastEvent = { type: event };
  return true;
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }

/** A warden wisp catches the cartographer: a heart and score lost, the wisp drifts
 *  home, and the player is uncatchable for a breath (no chain captures). */
function caughtByWarden(run, warden) {
  run.hearts -= 1;
  run.score -= TUNING.wardenPenalty;
  warden.x = warden.sx;
  warden.y = warden.sy;
  warden.acc = 0;
  run.invulnTimer = 2;
  run.walkPath = null;
  run.msg = `Caught by a warden wisp! ${TUNING.wardenPenalty} pts lost.`;
  run.lastEvent = { type: 'caught' };
}

/** Hearts gone or the clock spent: the run ends in darkness. */
function loseRun(run, event) {
  run.screen = SCREEN.LOSE;
  run.lastEvent = { type: event ?? 'lose' };
  run.msg = 'The lantern gutters out.';
  return false;
}

/** Stepping through the exit portal: bank the time and hearts bonus, descend. */
function clearLevel(run) {
  const spec = LEVELS[run.levelIndex];
  const timeBonus = Math.max(0, Math.round(run.timeLeft)) * 2;
  const heartBonus = run.hearts * 50;
  run.score += timeBonus + heartBonus;
  run.lastClear = { timeBonus, heartBonus, moves: run.levelMoves };
  if (run.levelIndex >= LEVELS.length - 1) {
    run.screen = SCREEN.WIN;
    run.msg = 'Through the Cartographer\u2019s Heart — the way out is mapped.';
  } else {
    run.levelIndex += 1;
    startLevel(run);
    run.screen = SCREEN.CLEAR;
    run.msg = `Depth ${run.levelIndex} cleared.`;
  }
}

/** Advance the world by `dt` seconds of play: clock, lantern oil, Echo cooldown,
 *  invulnerability, and the warden wisps' patrol (or chase, when one has sighted
 *  the cartographer down a corridor). */
export function tick(run, dt) {
  if (run.screen !== SCREEN.PLAY) return;
  run.timeLeft -= dt;
  if (run.oilTimer > 0) { run.oilTimer -= dt; if (run.oilTimer <= 0) revealAround(run); }
  if (run.echoCooldown > 0) run.echoCooldown -= dt;
  if (run.invulnTimer > 0) run.invulnTimer -= dt;
  if (run.timeLeft <= 0) { run.timeLeft = 0; loseRun(run, 'time'); return; }
  for (const warden of run.wardens) {
    warden.acc += dt;
    const chasing = wardenSeesPlayer(run, warden);
    const interval = chasing ? TUNING.wardenChaseStepSeconds : TUNING.wardenStepSeconds;
    while (warden.acc >= interval && run.screen === SCREEN.PLAY) {
      warden.acc -= interval;
      stepWarden(run, warden, chasing);
      if (warden.x === run.player.x && warden.y === run.player.y && run.invulnTimer <= 0) {
        caughtByWarden(run, warden);
        if (run.hearts <= 0) { loseRun(run, 'caught'); return; }
        break;
      }
    }
  }
}

/** Is the player within a warden's sight down the corridors (doors shut block sight)? */
function wardenSeesPlayer(run, warden) {
  const level = run.level;
  const dist = bfsDistances(level, idxOf(level.cols, warden.x, warden.y), closedDoorEdges(run));
  return (dist.get(idxOf(level.cols, run.player.x, run.player.y)) ?? Infinity) <= TUNING.wardenSight;
}

/** One warden step: toward the player along the shortest corridor when chasing,
 *  else a random open neighbour (seeded, so playtests reproduce). */
function stepWarden(run, warden, chasing) {
  const level = run.level;
  const fromI = idxOf(level.cols, warden.x, warden.y);
  const options = [];
  for (const dir of DIRS) {
    const s = stepTarget(run, fromI, dir);
    if (s.ok && !s.door) options.push({ x: s.nx, y: s.ny });
    else if (s.ok && s.door?.open) options.push({ x: s.nx, y: s.ny });
  }
  if (!options.length) return;
  if (chasing) {
    const dist = bfsDistances(level, idxOf(level.cols, run.player.x, run.player.y), closedDoorEdges(run));
    options.sort((a, b) => (dist.get(idxOf(level.cols, a.x, a.y)) ?? 1e9) - (dist.get(idxOf(level.cols, b.x, b.y)) ?? 1e9));
    const next = options[0];
    warden.x = next.x; warden.y = next.y;
  } else {
    const next = run.rng.pick(options);
    warden.x = next.x; warden.y = next.y;
  }
}

/** Dijkstra over the maze with shut-but-keyed doors passable and armed spike
 *  plates costly, so routes prefer safety. Returns cell indices start..goal. */
export function findPath(run, goalI, trapCost = 6) {
  const level = run.level;
  const startI = idxOf(level.cols, run.player.x, run.player.y);
  const passable = (fromI, dir) => {
    const s = stepTarget(run, fromI, dir);
    return s.ok ? s : null;
  };
  const dist = new Map([[startI, 0]]);
  const parent = new Map([[startI, -1]]);
  const done = new Set();
  for (;;) {
    let cur = -1, best = Infinity;
    for (const [cell, d] of dist) if (!done.has(cell) && d < best) { best = d; cur = cell; }
    if (cur === -1) break;
    done.add(cur);
    if (cur === goalI) break;
    const { x, y } = xyOf(level.cols, cur);
    for (const dir of DIRS) {
      const s = passable(cur, dir);
      if (!s) continue;
      const cost = best + 1 + (run.trapsArmed.has(s.toI) ? trapCost : 0);
      if (cost < (dist.get(s.toI) ?? Infinity)) {
        dist.set(s.toI, cost);
        parent.set(s.toI, cur);
      }
    }
  }
  if (!parent.has(goalI)) return null;
  const path = [];
  for (let cur = goalI; cur !== -1; cur = parent.get(cur)) path.push(cur);
  return path.reverse();
}

/** What the cartographer should head for next: the exit when it is honestly
 *  reachable with the keys in hand, else the nearest reachable uncollected key. */
export function currentObjective(run) {
  const level = run.level;
  const exitI = idxOf(level.cols, level.exit.x, level.exit.y);
  if (findPath(run, exitI)) return { kind: 'exit', x: level.exit.x, y: level.exit.y };
  let best = null;
  for (const door of level.doors) {
    if (door.open || door.collected) continue;
    const ki = idxOf(level.cols, door.key.x, door.key.y);
    const path = findPath(run, ki);
    if (path && (!best || path.length < best.path.length)) {
      best = { kind: 'key', x: door.key.x, y: door.key.y, color: door.color, path };
    }
  }
  return best ?? { kind: 'exit', x: level.exit.x, y: level.exit.y };
}

/** The Echo: a lantern-pulse that costs score, flares the light, and points the
 *  way — the first step toward the current objective. Wrong turns made cheap to undo. */
export function useEcho(run) {
  if (run.screen !== SCREEN.PLAY || run.echoCooldown > 0) return false;
  if (run.score < TUNING.echoCost) { run.msg = 'Not enough score for an Echo.'; return false; }
  run.score -= TUNING.echoCost;
  run.echoes += 1;
  run.echoCooldown = TUNING.echoCooldown;
  const objective = currentObjective(run);
  const path = objective.path ?? findPath(run, idxOf(run.level.cols, objective.x, objective.y));
  run.echoArrow = path && path.length > 1 ? xyOf(run.level.cols, path[1]) : null;
  run.oilTimer = Math.max(run.oilTimer, 3);
  revealAround(run);
  run.msg = 'The Echo rings down the corridors…';
  run.lastEvent = { type: 'echo' };
  return true;
}

/** Click/tap-to-walk: queue a route to a cell and walk it cell by cell. */
export function setWalkTarget(run, x, y) {
  if (run.screen !== SCREEN.PLAY) return;
  const path = findPath(run, idxOf(run.level.cols, x, y));
  run.walkPath = path && path.length > 1 ? path.slice(1) : null;
  run.walkAcc = 0;
}

/** Advance the queued click-to-walk route by `dt` seconds (one cell per glide). */
export function updateWalk(run, dt) {
  if (!run.walkPath || !run.walkPath.length || run.screen !== SCREEN.PLAY) return;
  run.walkAcc += dt;
  while (run.walkAcc >= TUNING.moveAnimSeconds && run.walkPath.length && run.screen === SCREEN.PLAY) {
    run.walkAcc -= TUNING.moveAnimSeconds;
    const nextI = run.walkPath.shift();
    const { x, y } = xyOf(run.level.cols, nextI);
    const moved = tryMove(run, Math.sign(x - run.player.x), Math.sign(y - run.player.y));
    if (!moved) { run.walkPath = null; break; }
  }
}

/** Distance field to a goal cell over every edge the cartographer could walk
 *  (shut doors with the key in hand count as open, warden-occupied cells count
 *  as blocked). Used by the autopilot. */
function objectiveField(run, goalI) {
  const level = run.level;
  const wardenCells = new Set(run.wardens.map((w) => idxOf(level.cols, w.x, w.y)));
  const dist = new Map([[goalI, 0]]);
  const queue = [goalI];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const { x, y } = xyOf(level.cols, cur);
    for (const dir of DIRS) {
      if (level.walls[cur] & dir.bit) continue;
      const nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= level.cols || ny >= level.rows) continue;
      const ni = idxOf(level.cols, nx, ny);
      if (ni !== goalI && wardenCells.has(ni)) continue;
      const door = doorBetween(run, cur, ni);
      if (door && !door.open && !(run.keysHeld & keyBit(door.color))) continue;
      if (!dist.has(ni)) { dist.set(ni, dist.get(cur) + 1); queue.push(ni); }
    }
  }
  return dist;
}

/** One autopilot decision for screenshot scenes and self-tests: pick the step
 *  that closes on the current objective while keeping clear of warden wisps and
 *  spike plates, and never pacing the same two cells back and forth. */
export function autopilotStep(run) {
  if (run.screen !== SCREEN.PLAY) return false;
  const level = run.level;
  const objective = currentObjective(run);
  const field = objectiveField(run, idxOf(level.cols, objective.x, objective.y));
  const closed = closedDoorEdges(run);
  const dangerFields = run.wardens.map((w) => bfsDistances(level, idxOf(level.cols, w.x, w.y), closed));
  const dangerAt = (cell) => Math.min(...dangerFields.map((f) => f.get(cell) ?? Infinity), Infinity);
  const dangerPenalty = (d) => (run.invulnTimer > 0 ? 0 : d <= 1 ? 60 : d === 2 ? 20 : d === 3 ? 6 : 0);
  if (run._visitLevel !== run.levelIndex) {
    run._visits = new Map();
    run._visitLevel = run.levelIndex;
  }
  const hereI = idxOf(level.cols, run.player.x, run.player.y);
  // A warden is standing in the only way onward: hold position (unless it is
  // about to strike) and let it drift off the route, as a player would.
  if (!field.has(hereI) && dangerAt(hereI) > 1) {
    tick(run, TUNING.wardenStepSeconds);
    return true;
  }

  const candidates = [{ x: run.player.x, y: run.player.y, cell: hereI, wait: true }];
  for (const dir of DIRS) {
    const s = stepTarget(run, hereI, dir);
    if (s.ok) candidates.push({ x: s.nx, y: s.ny, cell: s.toI, wait: false });
  }
  let best = null;
  for (const cand of candidates) {
    let score = (field.get(cand.cell) ?? 1000);
    if (run.trapsArmed.has(cand.cell)) score += 6;
    score += dangerPenalty(dangerAt(cand.cell));
    if (cand.wait) score += 4;
    // Visit penalty (capped): a cell paced back and forth grows dearer, so the
    // pilot always eventually pushes onward instead of looping — but the cap
    // keeps a long detour from becoming pricier than stepping on a spike plate.
    score += Math.min(run._visits.get(cand.cell) ?? 0, 6) * 0.8;
    if (!best || score < best.score) best = { ...cand, score };
  }
  run._visits.set(best.cell, (run._visits.get(best.cell) ?? 0) + 1);
  if (best.wait) { tick(run, 0.3); return true; }
  const moved = tryMove(run, Math.sign(best.x - run.player.x), Math.sign(best.y - run.player.y));
  if (!moved) tick(run, 0.1);
  return true;
}
