// Input for Lanternbound: keyboard (arrows, WASD, HJKL), mouse click-to-walk,
// and touch (tap to walk, swipe to step). This module only translates gestures
// into intents — held direction, discrete actions, cell picks — the rules in
// world.js decide what each intent does in the current screen.

import { mazeTransform } from './render.js';

const KEY_DIRS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
};

export class Input {
  constructor(canvas, run, handlers) {
    this.canvas = canvas;
    this.run = run;
    this.handlers = handlers;
    this.held = new Map(); // key -> [dx,dy], insertion order = recency
    this.touchStart = null;
    this.bindKeyboard();
    this.bindPointer();
  }

  /** The currently held movement direction (most recent key wins), or null. */
  heldDirection() {
    const last = [...this.held.values()].pop();
    return last ?? null;
  }

  bindKeyboard() {
    window.addEventListener('keydown', (ev) => {
      const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      this.handlers.onGesture?.();
      const dir = KEY_DIRS[key] ?? KEY_DIRS[ev.key];
      if (dir) {
        ev.preventDefault();
        this.held.set(ev.key, dir);
        this.handlers.onDirectionKey?.(dir);
        return;
      }
      if (ev.repeat) return;
      switch (key) {
        case 'Enter':
          this.handlers.onConfirm?.();
          break;
        case 'e':
          this.handlers.onEcho?.();
          break;
        case 'p':
          this.handlers.onTogglePause?.();
          break;
        case 'r':
          this.handlers.onRestart?.();
          break;
        case 'm':
          this.handlers.onToggleMute?.();
          break;
        case '.':
        case ' ':
          this.handlers.onWait?.();
          break;
        default:
          break;
      }
    });
    window.addEventListener('keyup', (ev) => {
      this.held.delete(ev.key);
    });
    window.addEventListener('blur', () => this.held.clear());
  }

  /** Canvas pixel coords -> maze cell, accounting for CSS scaling. */
  cellAt(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * this.canvas.width;
    const py = ((clientY - rect.top) / rect.height) * this.canvas.height;
    const t = mazeTransform(this.run.level);
    const cx = Math.floor((px - t.ox) / t.cell);
    const cy = Math.floor((py - t.oy) / t.cell);
    if (cx < 0 || cy < 0 || cx >= this.run.level.cols || cy >= this.run.level.rows) return null;
    return { x: cx, y: cy };
  }

  bindPointer() {
    this.canvas.addEventListener('pointerdown', (ev) => {
      this.handlers.onGesture?.();
      const cell = this.cellAt(ev.clientX, ev.clientY);
      this.touchStart = { x: ev.clientX, y: ev.clientY, t: performance.now() };
      this.handlers.onPointerDown?.(cell);
    });
    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.touchStart) return;
      const dx = ev.clientX - this.touchStart.x;
      const dy = ev.clientY - this.touchStart.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
      const dir = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
      this.touchStart = { x: ev.clientX, y: ev.clientY, t: performance.now() };
      this.handlers.onDirectionKey?.(dir);
    });
    this.canvas.addEventListener('pointerup', () => {
      this.touchStart = null;
    });
  }
}
