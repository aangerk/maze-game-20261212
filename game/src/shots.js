// Screenshot scenes (?shot=cover|title|play|end&seed=N&level=L) and the run
// solver the self-tests share. Each scene plays the real rules forward with the
// autopilot — walking, keys, doors, traps, wardens and all — so a screenshot is
// exactly what a short honest game looks like, and a seed always gives the
// same frame.

import { SCREEN, startLevel, tick, autopilotStep, useEcho } from './world.js';

/** Play the current depth with the autopilot until it clears, the run ends, or
 *  `maxSteps` decisions are spent. Returns true when the depth was cleared. */
export function solveCurrentLevel(run, maxSteps = 3000) {
  let steps = 0;
  while (run.screen === SCREEN.PLAY && steps < maxSteps) {
    const before = run.levelIndex;
    autopilotStep(run);
    tick(run, 0.08);
    steps += 1;
    if (run.screen === SCREEN.CLEAR) return true;
    if (run.levelIndex !== before) return true;
  }
  return run.screen === SCREEN.WIN || run.screen === SCREEN.CLEAR;
}

/** Solve every remaining depth from the current one. True only on a full win. */
export function solveRun(run, maxStepsPerLevel = 3000) {
  while (run.screen === SCREEN.PLAY) {
    if (!solveCurrentLevel(run, maxStepsPerLevel)) return false;
    if (run.screen === SCREEN.CLEAR) run.screen = SCREEN.PLAY; // descend at once
  }
  return run.screen === SCREEN.WIN;
}

/** Advance `steps` autopilot decisions (with a breath of clock time each), the
 *  way a cautious player would pace a depth. */
function playSteps(run, steps) {
  for (let i = 0; i < steps && run.screen === SCREEN.PLAY; i++) {
    autopilotStep(run);
    tick(run, 0.1);
  }
}

/**
 * Stage the named scene on `run` (already built by newRun(seed)) and leave it in
 * the screen the renderer should draw. `level` is 1-based, clamped to 1..5.
 */
export function stageShot(name, run, level = 1) {
  const depth = Math.min(5, Math.max(1, level | 0));
  run.levelIndex = depth - 1;
  startLevel(run);

  switch (name) {
    case 'title':
    case 'start':
      run.screen = SCREEN.TITLE;
      return run;
    case 'end':
      // Play the whole run honestly to its victory screen.
      solveRun(run);
      if (run.screen === SCREEN.PLAY) run.screen = SCREEN.WIN;
      return run;
    case 'cover': {
      // Deep into the chosen depth: play until a door has been opened (or the
      // budget runs out), then pulse an Echo so the frame shows the way onward.
      let steps = 0;
      while (run.screen === SCREEN.PLAY && run.doorsOpened === 0 && steps < 600) {
        autopilotStep(run);
        tick(run, 0.1);
        steps += 1;
      }
      // A few honest steps onward past the door, so the cover shows the run
      // in motion with the charted map growing behind the cartographer.
      playSteps(run, 24);
      if (run.screen === SCREEN.PLAY && run.score >= 25) useEcho(run);
      if (run.screen === SCREEN.CLEAR) run.screen = SCREEN.PLAY;
      return run;
    }
    case 'play':
    default:
      playSteps(run, 46);
      if (run.screen === SCREEN.CLEAR) run.screen = SCREEN.PLAY;
      return run;
  }
}
