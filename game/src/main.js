// Boot and the one loop for Lanternbound. Wires the canvas, input, sound and
// particles to the pure rules in world.js; animates the cartographer's glide
// between cells and click-to-walk; and honours ?shot= scenes for screenshots
// and ?seed=N for a fixed maze. Rendering lives in render.js, rules in world.js.

import { VIEW_W, VIEW_H, TUNING } from './config.js';
import { seedFromUrl } from './random.js';
import {
  SCREEN, newRun, startLevel, restartDepth, tick, tryMove,
  setWalkTarget, updateWalk, useEcho,
} from './world.js';
import { drawFrame, spawnBurstCell, updateParticles } from './render.js';
import { Input } from './input.js';
import { stageShot } from './shots.js';
import { unlockAudio, playEvent, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(location.search);
const seed = seedFromUrl(params);
let run = newRun(seed);
run.screen = SCREEN.TITLE;
run.px = run.player.x;
run.py = run.player.y;

let shake = 0;
let heldAcc = 0;
let lastMsg = '';

function snapPlayerToCell() {
  run.px = run.player.x;
  run.py = run.player.y;
}

/** React to the event the last world action produced: sound, sparks, shake. */
function consumeEvent() {
  const ev = run.lastEvent;
  if (!ev) return;
  run.lastEvent = null;
  const type = ev.type === 'exit' ? 'exit' : ev.type;
  playEvent(type === 'exit' && run.screen === SCREEN.WIN ? 'win' : type);
  const { x, y } = run.player;
  if (type === 'gem') spawnBurstCell(run, x, y, '#39d0c4', 12);
  else if (type === 'key') spawnBurstCell(run, x, y, '#f2c14e', 16);
  else if (type === 'door') spawnBurstCell(run, x, y, '#c9a35c', 18);
  else if (type === 'oil') spawnBurstCell(run, x, y, '#f2a541', 14);
  else if (type === 'heart') spawnBurstCell(run, x, y, '#f0566b', 14);
  else if (type === 'trap') { spawnBurstCell(run, x, y, '#e0576b', 18); shake = 7; }
  else if (type === 'caught') { spawnBurstCell(run, x, y, '#a78bfa', 20); shake = 9; }
  else if (type === 'exit') spawnBurstCell(run, x, y, '#43e8d8', 30);
  else if (type === 'echo') spawnBurstCell(run, x, y, '#7ee8fa', 10);
}

function descend() {
  unlockAudio();
  if (run.screen === SCREEN.TITLE) {
    startLevel(run);
    snapPlayerToCell();
    playEvent('ui');
  } else if (run.screen === SCREEN.CLEAR) {
    run.screen = SCREEN.PLAY;
    snapPlayerToCell();
    playEvent('ui');
  } else if (run.screen === SCREEN.WIN || run.screen === SCREEN.LOSE) {
    replay(true);
  }
}

function replay(sameSeed) {
  unlockAudio();
  const nextSeed = sameSeed ? run.seed : (Math.floor(Math.random() * 1e9) >>> 0);
  run = newRun(nextSeed);
  run.screen = SCREEN.PLAY;
  snapPlayerToCell();
  playEvent('ui');
}

const input = new Input(canvas, run, {
  onGesture: () => unlockAudio(),
  onDirectionKey: (dir) => {
    if (run.screen === SCREEN.PLAY) {
      run.walkPath = null;
      heldAcc = 0;
      tryMove(run, dir[0], dir[1]);
      consumeEvent();
    }
  },
  onConfirm: () => descend(),
  onEcho: () => { if (useEcho(run)) consumeEvent(); },
  onTogglePause: () => {
    if (run.screen === SCREEN.PLAY) run.screen = SCREEN.PAUSED;
    else if (run.screen === SCREEN.PAUSED) run.screen = SCREEN.PLAY;
    playEvent('ui');
  },
  onRestart: () => {
    if (run.screen === SCREEN.WIN || run.screen === SCREEN.LOSE) replay(false);
    else if (run.screen === SCREEN.PLAY || run.screen === SCREEN.PAUSED || run.screen === SCREEN.CLEAR) {
      restartDepth(run);
      snapPlayerToCell();
      playEvent('ui');
    }
  },
  onToggleMute: () => {
    setMuted(!isMuted());
    run.msg = isMuted() ? 'Sound off.' : 'Sound on.';
  },
  onWait: () => {
    if (run.screen === SCREEN.PLAY) tick(run, 0.25);
    consumeEvent();
  },
  onPointerDown: (cell) => {
    if (run.screen === SCREEN.TITLE || run.screen === SCREEN.CLEAR
      || run.screen === SCREEN.WIN || run.screen === SCREEN.LOSE) {
      descend();
    } else if (run.screen === SCREEN.PLAY && cell) {
      setWalkTarget(run, cell.x, cell.y);
    }
  },
});
// Input captured the first run object; keep it pointed at the live one.
Object.defineProperty(input, 'run', {
  get: () => run,
  set: () => {},
});

function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, frame._last ? (nowMs - frame._last) / 1000 : 0.016);
  frame._last = nowMs;

  if (run.screen === SCREEN.PLAY) {
    tick(run, dt);
    consumeEvent();
    updateWalk(run, dt);
    consumeEvent();
    const held = input.heldDirection();
    if (held) {
      heldAcc += dt;
      while (heldAcc >= TUNING.moveAnimSeconds && run.screen === SCREEN.PLAY) {
        heldAcc -= TUNING.moveAnimSeconds;
        if (!tryMove(run, held[0], held[1])) { heldAcc = 0; break; }
        consumeEvent();
      }
    } else {
      heldAcc = 0;
    }
  }

  // Glide the drawn cartographer toward its cell; snap when close.
  const ease = 1 - Math.exp(-dt * 16);
  run.px += (run.player.x - run.px) * ease;
  run.py += (run.player.y - run.py) * ease;
  if (Math.abs(run.px - run.player.x) < 0.01) run.px = run.player.x;
  if (Math.abs(run.py - run.player.y) < 0.01) run.py = run.player.y;

  updateParticles(dt);
  if (shake > 0.3) shake *= Math.exp(-dt * 9); else shake = 0;

  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  drawFrame(ctx, run, nowMs);
  ctx.restore();

  if (run.msg !== lastMsg) {
    lastMsg = run.msg;
    if (status) status.textContent = run.msg;
  }
}

// Screenshot staging: ?shot=cover|title|play|end — pose the real rules, snap the
// cartographer to its cell, and draw the same frame the loop would.
const shotName = params.get('shot');
if (shotName) {
  const shotLevel = Number.parseInt(params.get('level') ?? '1', 10);
  stageShot(shotName, run, Number.isFinite(shotLevel) ? shotLevel : 1);
  snapPlayerToCell();
  run.lastEvent = null;
}
requestAnimationFrame(frame);
