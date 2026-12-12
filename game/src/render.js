// All drawing for Lanternbound: the lamplit maze, fog of war, tokens, doors,
// wardens, the cartographer, HUD, the filling minimap, and every screen (title,
// pause, depth cleared, victory, darkness). render.js only reads world state —
// it never changes a rule — so screenshots and play show the same game.

import { VIEW_W, VIEW_H, COLORS, KEY_HEX, LEVELS, TUNING } from './config.js';
import { DIRS, idxOf, xyOf, edgeKey, bfsDistances } from './maze.js';
import { SCREEN, lightRadius, closedDoorEdges, currentObjective } from './world.js';

const MAZE_AREA = { x: 20, y: 20, w: 884, h: 616 };
const PANEL = { x: 920, y: 20, w: 340, h: 680 };
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, "Segoe UI", Arial, sans-serif';

/** Pixel geometry of the maze inside its area: cell size and origin. */
export function mazeTransform(level) {
  const cell = Math.floor(Math.min(MAZE_AREA.w / level.cols, MAZE_AREA.h / level.rows));
  const w = cell * level.cols, h = cell * level.rows;
  return {
    cell,
    ox: MAZE_AREA.x + Math.floor((MAZE_AREA.w - w) / 2),
    oy: MAZE_AREA.y + Math.floor((MAZE_AREA.h - h) / 2),
    w, h,
  };
}

/** Pixel centre of a cell (fractional cell coords allowed, for animation). */
export function cellCenter(t, cx, cy) {
  return { x: t.ox + (cx + 0.5) * t.cell, y: t.oy + (cy + 0.5) * t.cell };
}

// ---- particles (render-local juice: pickup sparks, trap dust, portal motes) ----
const particles = [];
export function spawnBurstCell(run, cx, cy, color, count = 14) {
  const t = mazeTransform(run.level);
  const c = cellCenter(t, cx, cy);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 30 + Math.random() * 90;
    particles.push({ x: c.x, y: c.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, life: 0.55 + Math.random() * 0.3, max: 0.8, color, r: 2 + Math.random() * 2.5 });
  }
}
export function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 140 * dt;
  }
}
function drawParticles(ctx) {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- small helpers ----
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function wrapLines(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}
function fmtTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- the maze itself ----
function drawFloors(ctx, run, t, seen, lit) {
  const level = run.level;
  ctx.fillStyle = COLORS.fog;
  ctx.fillRect(t.ox, t.oy, t.w, t.h);
  for (let y = 0; y < level.rows; y++) for (let x = 0; x < level.cols; x++) {
    const i = idxOf(level.cols, x, y);
    if (!seen.has(i)) continue;
    const isLit = lit.has(i);
    if (isLit) ctx.fillStyle = (x + y) % 2 === 0 ? COLORS.floorSeen : COLORS.floorA;
    else ctx.fillStyle = (x + y) % 2 === 0 ? '#182747' : '#141f38';
    ctx.fillRect(t.ox + x * t.cell, t.oy + y * t.cell, t.cell, t.cell);
  }
}

function drawWalls(ctx, run, t, seen, lit) {
  const level = run.level;
  const c = t.cell;
  const thick = Math.max(3, Math.round(c * 0.16));
  for (let y = 0; y < level.rows; y++) for (let x = 0; x < level.cols; x++) {
    const i = idxOf(level.cols, x, y);
    if (!seen.has(i)) continue;
    const px = t.ox + x * c, py = t.oy + y * c;
    const litHere = lit.has(i);
    ctx.fillStyle = litHere ? COLORS.wallFace : COLORS.wallDark;
    // A wall segment is drawn when either neighbouring cell has been seen.
    const seg = (dirBit, nx, ny, rx, ry, rw, rh) => {
      if (!(level.walls[i] & dirBit)) return;
      ctx.fillRect(px + rx, py + ry, rw, rh);
      ctx.fillStyle = litHere ? COLORS.wallTop : COLORS.wallSeen;
      ctx.fillRect(px + rx, py + ry, rw, Math.max(2, thick * 0.4));
      ctx.fillStyle = litHere ? COLORS.wallFace : COLORS.wallDark;
    };
    seg(1, x, y - 1, -thick / 2, -thick / 2, c + thick, thick);
    seg(4, x, y + 1, -thick / 2, c - thick / 2, c + thick, thick);
    seg(8, x - 1, y, -thick / 2, -thick / 2, thick, c + thick);
    seg(2, x + 1, y, c - thick / 2, -thick / 2, thick, c + thick);
  }
}

function drawPortal(ctx, run, t, now, bright) {
  const level = run.level;
  const c = cellCenter(t, level.exit.x, level.exit.y);
  const r = t.cell * 0.34;
  ctx.save();
  if (bright) {
    const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, r * 2.6);
    glow.addColorStop(0, 'rgba(67,232,216,0.55)');
    glow.addColorStop(1, 'rgba(67,232,216,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(c.x, c.y, r * 2.6, 0, Math.PI * 2); ctx.fill();
  }
  for (let ring = 0; ring < 3; ring++) {
    ctx.strokeStyle = COLORS.exit;
    ctx.globalAlpha = bright ? 0.95 - ring * 0.22 : 0.4;
    ctx.lineWidth = Math.max(2, t.cell * 0.07);
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * (1 - ring * 0.24) + Math.sin(now / 300 + ring) * 1.5, now / 700 + ring * 1.1, now / 700 + ring * 1.1 + Math.PI * 1.45);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.exit;
  ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(2, t.cell * 0.07), 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDoorToken(ctx, run, t, door, bright) {
  const level = run.level;
  const a = xyOf(level.cols, door.a), b = xyOf(level.cols, door.b);
  const horizontal = a.y === b.y;
  const mid = cellCenter(t, (a.x + b.x) / 2, (a.y + b.y) / 2);
  const len = t.cell * 0.92, thick = Math.max(4, t.cell * 0.2);
  ctx.save();
  ctx.translate(mid.x, mid.y);
  if (!horizontal) ctx.rotate(Math.PI / 2);
  ctx.globalAlpha = bright ? 1 : 0.55;
  if (door.open) {
    ctx.fillStyle = KEY_HEX[door.color];
    roundRect(ctx, -len / 2, -thick / 2, len * 0.3, thick, 2); ctx.fill();
  } else {
    ctx.fillStyle = '#3a2a18';
    roundRect(ctx, -len / 2, -thick, len, thick * 2, 3); ctx.fill();
    ctx.fillStyle = KEY_HEX[door.color];
    roundRect(ctx, -len / 2, -thick, len, thick * 0.55, 3); ctx.fill();
    ctx.fillStyle = '#0b0e16';
    ctx.beginPath(); ctx.arc(0, thick * 0.25, thick * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = KEY_HEX[door.color];
    ctx.beginPath(); ctx.arc(0, thick * 0.25, thick * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawKeyToken(ctx, t, x, y, color, now) {
  const c = cellCenter(t, x, y);
  const bob = Math.sin(now / 280 + x * 1.7 + y) * t.cell * 0.05;
  const s = t.cell * 0.16;
  ctx.save();
  ctx.translate(c.x, c.y + bob);
  ctx.strokeStyle = KEY_HEX[color];
  ctx.fillStyle = KEY_HEX[color];
  ctx.lineWidth = Math.max(2, t.cell * 0.08);
  ctx.beginPath(); ctx.arc(-s * 0.9, 0, s * 0.85, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-s * 0.1, 0); ctx.lineTo(s * 1.5, 0);
  ctx.moveTo(s * 1.05, 0); ctx.lineTo(s * 1.05, s * 0.85);
  ctx.moveTo(s * 1.5, 0); ctx.lineTo(s * 1.5, s * 0.7);
  ctx.stroke();
  ctx.restore();
}

function drawGemToken(ctx, t, x, y, now) {
  const c = cellCenter(t, x, y);
  const s = t.cell * 0.2;
  const tw = 0.75 + 0.25 * Math.sin(now / 240 + x * 2 + y * 3);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.globalAlpha = tw;
  ctx.fillStyle = '#39d0c4';
  ctx.beginPath();
  ctx.moveTo(0, -s); ctx.lineTo(s * 0.75, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.75, 0);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = '#c9fff8';
  ctx.beginPath();
  ctx.moveTo(0, -s); ctx.lineTo(s * 0.34, -s * 0.1); ctx.lineTo(0, s * 0.25); ctx.lineTo(-s * 0.34, -s * 0.1);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawTrapToken(ctx, t, x, y, armed) {
  const c = cellCenter(t, x, y);
  const s = t.cell * 0.42;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.fillStyle = armed ? '#5a2430' : '#333d52';
  roundRect(ctx, -s / 2, -s / 2, s, s, 3); ctx.fill();
  ctx.fillStyle = armed ? '#e0576b' : '#71809e';
  for (let k = -1; k <= 1; k++) {
    ctx.beginPath();
    ctx.moveTo(k * s * 0.28 - s * 0.11, s * 0.3);
    ctx.lineTo(k * s * 0.28, -s * 0.32);
    ctx.lineTo(k * s * 0.28 + s * 0.11, s * 0.3);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawOilToken(ctx, t, x, y, now) {
  const c = cellCenter(t, x, y);
  const bob = Math.sin(now / 320 + x + y) * 1.5;
  ctx.save();
  ctx.translate(c.x, c.y + bob);
  const s = t.cell * 0.2;
  ctx.fillStyle = '#f2a541';
  roundRect(ctx, -s * 0.55, -s * 0.2, s * 1.1, s * 1.15, s * 0.3); ctx.fill();
  ctx.fillRect(-s * 0.22, -s * 0.75, s * 0.44, s * 0.6);
  ctx.fillStyle = '#ffe3ae';
  ctx.fillRect(-s * 0.3, -s * 0.05, s * 0.6, s * 0.3);
  ctx.restore();
}

function drawHeartToken(ctx, t, x, y, now) {
  const c = cellCenter(t, x, y);
  const s = t.cell * 0.16;
  ctx.save();
  ctx.translate(c.x, c.y + Math.sin(now / 300 + x) * 1.5);
  ctx.fillStyle = '#f0566b';
  roundRect(ctx, -s * 1.1, -s * 1.1, s * 2.2, s * 2.2, s * 0.4); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-s * 0.22, -s * 0.7, s * 0.44, s * 1.4);
  ctx.fillRect(-s * 0.7, -s * 0.22, s * 1.4, s * 0.44);
  ctx.restore();
}

function drawWarden(ctx, t, warden, chasing, now) {
  const c = cellCenter(t, warden.x, warden.y);
  const hover = Math.sin(now / 260 + warden.x * 2) * t.cell * 0.05;
  const r = t.cell * 0.3;
  ctx.save();
  ctx.translate(c.x, c.y + hover);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 2.2);
  glow.addColorStop(0, chasing ? 'rgba(240,86,107,0.5)' : 'rgba(167,139,250,0.45)');
  glow.addColorStop(1, 'rgba(167,139,250,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = chasing ? '#7a2b3d' : '#4c3a78';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + now / 900;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
    ctx.lineTo(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25);
    ctx.strokeStyle = chasing ? '#f0566b' : '#a78bfa';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.fillStyle = chasing ? '#ff5d73' : '#cdb9ff';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0b0e16';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawPlayer(ctx, run, t, now) {
  const px = run.px ?? run.player.x;
  const py = run.py ?? run.player.y;
  const c = cellCenter(t, px, py);
  const s = t.cell;
  const blink = run.invulnTimer > 0 && Math.floor(now / 120) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.45;
  ctx.translate(c.x, c.y);
  // Lantern glow pool under the cartographer.
  const glowR = s * (lightRadius(run) + 0.6);
  const glow = ctx.createRadialGradient(0, 0, s * 0.3, 0, 0, glowR);
  glow.addColorStop(0, 'rgba(255,196,92,0.20)');
  glow.addColorStop(0.55, 'rgba(255,170,70,0.07)');
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, glowR, 0, Math.PI * 2); ctx.fill();
  // Cloak.
  ctx.fillStyle = '#7a4a21';
  ctx.beginPath();
  ctx.moveTo(-s * 0.3, s * 0.34);
  ctx.lineTo(-s * 0.2, -s * 0.12);
  ctx.quadraticCurveTo(0, -s * 0.3, s * 0.2, -s * 0.12);
  ctx.lineTo(s * 0.3, s * 0.34);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#96622c';
  ctx.beginPath();
  ctx.moveTo(-s * 0.3, s * 0.34);
  ctx.lineTo(-s * 0.2, -s * 0.12);
  ctx.quadraticCurveTo(-s * 0.06, -s * 0.2, 0, -s * 0.18);
  ctx.lineTo(0, s * 0.34);
  ctx.closePath(); ctx.fill();
  // Hood and face.
  ctx.fillStyle = '#e8b98a';
  ctx.beginPath(); ctx.arc(0, -s * 0.16, s * 0.17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5d3a17';
  ctx.beginPath(); ctx.arc(0, -s * 0.22, s * 0.19, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
  ctx.fillStyle = '#2c1c0c';
  const fx = run.facing * s * 0.05;
  ctx.beginPath(); ctx.arc(fx - s * 0.06, -s * 0.15, s * 0.028, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(fx + s * 0.06, -s * 0.15, s * 0.028, 0, Math.PI * 2); ctx.fill();
  // Scarf.
  ctx.fillStyle = '#c0392b';
  ctx.fillRect(-s * 0.17, -s * 0.04, s * 0.34, s * 0.09);
  // Lantern in the facing hand.
  const lx = run.facing * s * 0.34;
  const flicker = 0.85 + 0.15 * Math.sin(now / 90);
  ctx.strokeStyle = '#3a2c14';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(run.facing * s * 0.18, s * 0.1); ctx.lineTo(lx, s * 0.16); ctx.stroke();
  ctx.fillStyle = '#2c2110';
  roundRect(ctx, lx - s * 0.09, s * 0.14, s * 0.18, s * 0.24, 2); ctx.fill();
  ctx.fillStyle = `rgba(255,${Math.round(196 * flicker)},92,0.95)`;
  roundRect(ctx, lx - s * 0.05, s * 0.19, s * 0.1, s * 0.14, 2); ctx.fill();
  ctx.restore();
}

function drawLanternDarkness(ctx, run, t, seenAll) {
  if (seenAll) return; // title backdrop stays evenly dim instead
  const level = run.level;
  const px = run.px ?? run.player.x;
  const py = run.py ?? run.player.y;
  const c = cellCenter(t, px, py);
  const radiusPx = (lightRadius(run) + 1.1) * t.cell;
  ctx.save();
  ctx.beginPath(); ctx.rect(t.ox, t.oy, t.w, t.h); ctx.clip();
  const grad = ctx.createRadialGradient(c.x, c.y, radiusPx * 0.5, c.x, c.y, radiusPx);
  grad.addColorStop(0, 'rgba(4,6,12,0)');
  grad.addColorStop(0.75, 'rgba(4,6,12,0.16)');
  grad.addColorStop(1, 'rgba(4,6,12,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(t.ox, t.oy, t.w, t.h);
  ctx.restore();
}

function drawEchoArrow(ctx, run, t, now) {
  if (!run.echoArrow || run.echoCooldown <= 0) return;
  const c = cellCenter(t, run.px ?? run.player.x, run.py ?? run.player.y);
  const dx = Math.sign(run.echoArrow.x - run.player.x);
  const dy = Math.sign(run.echoArrow.y - run.player.y);
  const fade = Math.min(1, run.echoCooldown / 2);
  ctx.save();
  ctx.globalAlpha = 0.85 * fade;
  ctx.strokeStyle = '#7ee8fa';
  ctx.fillStyle = '#7ee8fa';
  ctx.lineWidth = 3;
  const ring = (t.cell * (lightRadius(run) + 0.4)) * (1 - (run.echoCooldown % 1));
  ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(8, ring * 0.4), 0, Math.PI * 2); ctx.stroke();
  ctx.translate(c.x + dx * t.cell * 0.55, c.y + dy * t.cell * 0.55);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.beginPath();
  ctx.moveTo(t.cell * 0.22, 0); ctx.lineTo(-t.cell * 0.14, -t.cell * 0.16); ctx.lineTo(-t.cell * 0.14, t.cell * 0.16);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** The whole maze view: floors, walls, tokens, doors, portal, wardens, player. */
function drawMazeView(ctx, run, now) {
  const level = run.level;
  const t = mazeTransform(level);
  const titleBackdrop = run.screen === SCREEN.TITLE;
  const seen = new Set();
  if (titleBackdrop) { for (let i = 0; i < level.cols * level.rows; i++) seen.add(i); }
  else for (const i of run.explored) seen.add(i);
  const dist = bfsDistances(level, idxOf(level.cols, run.player.x, run.player.y), closedDoorEdges(run));
  const lit = new Set();
  const radius = lightRadius(run);
  for (const [cell, d] of dist) if (d <= radius) lit.add(cell);

  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  roundRect(ctx, MAZE_AREA.x - 8, MAZE_AREA.y - 8, MAZE_AREA.w + 16, MAZE_AREA.h + 16, 10);
  ctx.fillStyle = '#0a101d'; ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 2; ctx.stroke();

  drawFloors(ctx, run, t, seen, lit);
  // Tokens first (under walls' top highlights reads better), then walls.
  for (const gem of level.gems) {
    const i = idxOf(level.cols, gem.x, gem.y);
    if (!gem.taken && seen.has(i)) drawGemToken(ctx, t, gem.x, gem.y, now);
  }
  for (const p of level.oils) if (seen.has(idxOf(level.cols, p.x, p.y))) drawOilToken(ctx, t, p.x, p.y, now);
  for (const p of level.hearts) if (seen.has(idxOf(level.cols, p.x, p.y))) drawHeartToken(ctx, t, p.x, p.y, now);
  for (const i of level.traps) {
    const { x, y } = xyOf(level.cols, i);
    if (seen.has(i)) drawTrapToken(ctx, t, x, y, run.trapsArmed.has(i));
  }
  drawWalls(ctx, run, t, seen, lit);
  const exitSeen = seen.has(idxOf(level.cols, level.exit.x, level.exit.y));
  if (exitSeen) drawPortal(ctx, run, t, now, lit.has(idxOf(level.cols, level.exit.x, level.exit.y)));
  for (const door of level.doors) {
    const aSeen = seen.has(door.a), bSeen = seen.has(door.b);
    if (aSeen || bSeen) drawDoorToken(ctx, run, t, door, lit.has(door.a) || lit.has(door.b));
    if (!door.collected && seen.has(idxOf(level.cols, door.key.x, door.key.y))) {
      drawKeyToken(ctx, t, door.key.x, door.key.y, door.color, now);
    }
  }
  for (const warden of run.wardens) {
    if (seen.has(idxOf(level.cols, warden.x, warden.y))) {
      const wd = bfsDistances(level, idxOf(level.cols, warden.x, warden.y), closedDoorEdges(run));
      const chasing = (wd.get(idxOf(level.cols, run.player.x, run.player.y)) ?? Infinity) <= TUNING.wardenSight;
      drawWarden(ctx, t, warden, chasing, now);
    }
  }
  if (!titleBackdrop) {
    drawPlayer(ctx, run, t, now);
    drawEchoArrow(ctx, run, t, now);
  }
  drawLanternDarkness(ctx, run, t, titleBackdrop);
  if (titleBackdrop) {
    ctx.fillStyle = 'rgba(5,8,15,0.45)';
    ctx.fillRect(t.ox, t.oy, t.w, t.h);
  }
  drawParticles(ctx);
  return t;
}

// ---- HUD and the filling minimap ----
function drawHeartShape(ctx, x, y, s, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = filled ? COLORS.heart : '#33415e';
  ctx.beginPath();
  ctx.moveTo(0, s * 0.55);
  ctx.bezierCurveTo(-s * 1.1, -s * 0.1, -s * 0.55, -s * 0.95, 0, -s * 0.35);
  ctx.bezierCurveTo(s * 0.55, -s * 0.95, s * 1.1, -s * 0.1, 0, s * 0.55);
  ctx.fill();
  ctx.restore();
}

function drawMinimap(ctx, run, x, y, w, h) {
  const level = run.level;
  const cellW = w / level.cols, cellH = h / level.rows;
  const cw = Math.floor(Math.min(cellW, cellH));
  const ox = x + Math.floor((w - cw * level.cols) / 2);
  const oy = y + Math.floor((h - cw * level.rows) / 2);
  ctx.fillStyle = '#0a1120';
  roundRect(ctx, x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 1.5; ctx.stroke();
  for (let yy = 0; yy < level.rows; yy++) for (let xx = 0; xx < level.cols; xx++) {
    const i = idxOf(level.cols, xx, yy);
    if (!run.explored.has(i)) continue;
    ctx.fillStyle = (xx + yy) % 2 === 0 ? '#22355c' : '#1c2c4d';
    ctx.fillRect(ox + xx * cw, oy + yy * cw, cw, cw);
    ctx.fillStyle = '#48629c';
    if (level.walls[i] & 1) ctx.fillRect(ox + xx * cw, oy + yy * cw, cw, 1.5);
    if (level.walls[i] & 8) ctx.fillRect(ox + xx * cw, oy + yy * cw, 1.5, cw);
    if (level.walls[i] & 4) ctx.fillRect(ox + xx * cw, oy + yy * cw + cw - 1.5, cw, 1.5);
    if (level.walls[i] & 2) ctx.fillRect(ox + xx * cw + cw - 1.5, oy + yy * cw, 1.5, cw);
  }
  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(ox + (cx + 0.5) * cw, oy + (cy + 0.5) * cw, Math.max(2, r), 0, Math.PI * 2); ctx.fill();
  };
  if (run.explored.has(idxOf(level.cols, level.exit.x, level.exit.y))) dot(level.exit.x, level.exit.y, COLORS.exit, cw * 0.32);
  for (const door of level.doors) {
    if (!door.collected && run.explored.has(idxOf(level.cols, door.key.x, door.key.y))) dot(door.key.x, door.key.y, KEY_HEX[door.color], cw * 0.26);
  }
  for (const warden of run.wardens) {
    if (run.explored.has(idxOf(level.cols, warden.x, warden.y))) dot(warden.x, warden.y, COLORS.violet, cw * 0.26);
  }
  dot(run.player.x, run.player.y, '#ffffff', cw * 0.34);
  ctx.fillStyle = '#ffb84d';
  ctx.beginPath(); ctx.arc(ox + (run.player.x + 0.5) * cw, oy + (run.player.y + 0.5) * cw, Math.max(1.5, cw * 0.16), 0, Math.PI * 2); ctx.fill();
}

function drawHud(ctx, run, now) {
  const level = run.level;
  const spec = LEVELS[run.levelIndex];
  const x = PANEL.x + 18, w = PANEL.w - 36;
  roundRect(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 12);
  ctx.fillStyle = COLORS.panel; ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 2; ctx.stroke();

  ctx.fillStyle = COLORS.text;
  ctx.font = `700 21px ${SERIF}`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText(`Depth ${run.levelIndex + 1} of 5`, x, PANEL.y + 16);
  ctx.font = `italic 15px ${SERIF}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(spec.name, x, PANEL.y + 44);

  // Clock with par bar: the run is timed, and beating par pays.
  let y = PANEL.y + 78;
  ctx.font = `600 15px ${SANS}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('TIME', x, y);
  ctx.fillStyle = run.timeLeft < 20 ? COLORS.ruby : COLORS.text;
  ctx.font = `700 26px ${SANS}`;
  ctx.textAlign = 'right';
  ctx.fillText(fmtTime(run.timeLeft), x + w, y - 6);
  ctx.textAlign = 'left';
  y += 34;
  const parFrac = Math.min(1, run.timeLeft / spec.par);
  roundRect(ctx, x, y, w, 9, 4); ctx.fillStyle = '#1b2947'; ctx.fill();
  ctx.fillStyle = parFrac > 0.35 ? COLORS.gold : COLORS.ruby;
  roundRect(ctx, x, y, Math.max(6, w * parFrac), 9, 4); ctx.fill();
  ctx.font = `12px ${SANS}`; ctx.fillStyle = COLORS.faint;
  ctx.fillText(`par ${fmtTime(spec.par)} — finishing under par banks double-time bonus`, x, y + 14);

  // Score, moves, gems.
  y += 52;
  const stats = [
    ['SCORE', `${run.score}`],
    ['MOVES', `${run.moves}`],
    ['GEMS', `${run.gems}`],
  ];
  stats.forEach(([label, value], i) => {
    const colX = x + i * (w / 3);
    ctx.font = `600 12px ${SANS}`; ctx.fillStyle = COLORS.faint;
    ctx.fillText(label, colX, y);
    ctx.font = `700 24px ${SANS}`; ctx.fillStyle = COLORS.text;
    ctx.fillText(value, colX, y + 16);
  });

  // Hearts and held keys.
  y += 58;
  for (let i = 0; i < TUNING.maxHearts; i++) drawHeartShape(ctx, x + 12 + i * 28, y + 10, 11, i < run.hearts);
  ctx.font = `600 12px ${SANS}`; ctx.fillStyle = COLORS.faint;
  ctx.fillText('KEYS', x + 104, y + 2);
  let kx = x + 104;
  for (const door of level.doors) {
    if (door.open || door.collected) continue;
    const held = (run.keysHeld & (1 << ['bronze', 'silver', 'gold'].indexOf(door.color))) !== 0;
    ctx.globalAlpha = held ? 1 : 0.3;
    const tFake = { ox: kx - 14, oy: y + 22, cell: 24, w: 24, h: 24 };
    drawKeyToken(ctx, tFake, 0, 0, door.color, now);
    ctx.globalAlpha = 1;
    kx += 34;
  }
  if (!level.doors.length) { ctx.font = `13px ${SANS}`; ctx.fillText('— none on this depth', x + 140, y + 16); }

  // Objective line.
  y += 46;
  const objective = currentObjective(run);
  ctx.font = `600 12px ${SANS}`; ctx.fillStyle = COLORS.faint;
  ctx.fillText('OBJECTIVE', x, y);
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = COLORS.exit;
  const objectiveText = objective.kind === 'exit'
    ? 'Reach the glowing portal'
    : `Find the ${objective.color} key`;
  ctx.fillText(objectiveText, x, y + 18);
  ctx.font = `13px ${SANS}`; ctx.fillStyle = COLORS.dim;
  const echoText = run.echoCooldown > 0
    ? `Echo ready in ${Math.ceil(run.echoCooldown)}s (E)`
    : `Echo: lantern-pulse toward the goal — ${TUNING.echoCost} pts (E)`;
  ctx.fillText(echoText, x, y + 42);

  // The map that fills as you go.
  y += 74;
  ctx.font = `600 12px ${SANS}`; ctx.fillStyle = COLORS.faint;
  const seenCount = run.explored.size;
  const totalCells = level.cols * level.rows;
  ctx.fillText(`CARTOGRAPHER\u2019S MAP — ${seenCount}/${totalCells} charted`, x, y);
  const mapH = Math.min(300, Math.floor(w * level.rows / level.cols) + 24);
  y += 20;
  drawMinimap(ctx, run, x, y, w, mapH);

  // Message log line.
  y += mapH + 14;
  ctx.fillStyle = '#0a1120';
  roundRect(ctx, x - 6, y, w + 12, 44, 8); ctx.fill();
  ctx.font = `14px ${SANS}`; ctx.fillStyle = COLORS.text;
  const lines = wrapLines(ctx, run.msg ?? '', w - 8).slice(0, 2);
  lines.forEach((line, i) => ctx.fillText(line, x, y + 7 + i * 18));
}

// ---- full screens ----
function dimMazeAndPanel(ctx) {
  ctx.fillStyle = 'rgba(4,6,12,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawTitleScreen(ctx, run, now) {
  dimMazeAndPanel(ctx);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffb84d';
  ctx.font = `700 64px ${SERIF}`;
  ctx.fillText('LANTERNBOUND', VIEW_W / 2, 118);
  ctx.fillStyle = COLORS.dim;
  ctx.font = `italic 22px ${SERIF}`;
  ctx.fillText('Five Depths of the Cartographer\u2019s Maze', VIEW_W / 2, 196);
  ctx.font = `16px ${SANS}`;
  ctx.fillStyle = COLORS.text;
  const blurb = 'Your lantern lights a few corridors at a time. Chart the maze as you go,';
  ctx.fillText(blurb, VIEW_W / 2, 240);
  ctx.fillText('find the keys, brave the spike plates and warden wisps, and step through the portal.', VIEW_W / 2, 262);
  const pulses = 0.6 + 0.4 * Math.sin(now / 420);
  ctx.globalAlpha = pulses;
  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 24px ${SANS}`;
  ctx.fillText('Press ENTER or click to descend', VIEW_W / 2, 316);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.dim;
  ctx.font = `15px ${SANS}`;
  const controls = [
    'Move: WASD / arrows / HJKL  ·  Click or tap a cell to walk there',
    'E — Echo pulse toward the goal (costs score)  ·  P — pause  ·  R — restart depth',
    'M — sound on/off  ·  Every depth is timed; wrong turns cost hearts and points',
  ];
  controls.forEach((line, i) => ctx.fillText(line, VIEW_W / 2, 366 + i * 26));
  ctx.fillStyle = COLORS.faint;
  ctx.font = `13px ${SANS}`;
  ctx.fillText('An original maze game — art, sounds and names all its own. Same seed, same maze: ?seed=N', VIEW_W / 2, 470);
  ctx.textAlign = 'left';
}

function centeredCard(ctx, w, h) {
  const x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  roundRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = 'rgba(10,16,29,0.96)'; ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge; ctx.lineWidth = 2; ctx.stroke();
  return { x, y, w, h };
}

function drawPauseOverlay(ctx) {
  dimMazeAndPanel(ctx);
  const card = centeredCard(ctx, 420, 170);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 34px ${SERIF}`;
  ctx.fillText('PAUSED', VIEW_W / 2, card.y + 34);
  ctx.font = `16px ${SANS}`; ctx.fillStyle = COLORS.dim;
  ctx.fillText('The lantern holds its breath.', VIEW_W / 2, card.y + 84);
  ctx.fillText('Press P to resume · R to restart the depth', VIEW_W / 2, card.y + 112);
  ctx.textAlign = 'left';
}

function drawClearOverlay(ctx, run) {
  dimMazeAndPanel(ctx);
  const card = centeredCard(ctx, 520, 250);
  const c = run.lastClear ?? { timeBonus: 0, heartBonus: 0, moves: 0 };
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.exit;
  ctx.font = `700 32px ${SERIF}`;
  ctx.fillText(`Depth ${run.levelIndex} cleared`, VIEW_W / 2, card.y + 30);
  ctx.font = `17px ${SANS}`; ctx.fillStyle = COLORS.text;
  ctx.fillText(`Time bonus +${c.timeBonus} · Hearts bonus +${c.heartBonus}`, VIEW_W / 2, card.y + 86);
  ctx.fillText(`Steps on this depth: ${c.moves} · Score: ${run.score}`, VIEW_W / 2, card.y + 116);
  ctx.fillStyle = COLORS.dim;
  ctx.font = `16px ${SANS}`;
  const next = LEVELS[run.levelIndex];
  if (next) ctx.fillText(`Next: Depth ${run.levelIndex + 1} — ${next.name}`, VIEW_W / 2, card.y + 156);
  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 19px ${SANS}`;
  ctx.fillText('Press ENTER or click to descend', VIEW_W / 2, card.y + 196);
  ctx.textAlign = 'left';
}

function drawEndScreen(ctx, run, won) {
  dimMazeAndPanel(ctx);
  const card = centeredCard(ctx, 560, 330);
  ctx.textAlign = 'center';
  ctx.fillStyle = won ? COLORS.exit : COLORS.ruby;
  ctx.font = `700 36px ${SERIF}`;
  ctx.fillText(won ? 'THE WAY OUT IS MAPPED' : 'THE LANTERN GOES DARK', VIEW_W / 2, card.y + 34);
  ctx.font = `italic 17px ${SERIF}`; ctx.fillStyle = COLORS.dim;
  ctx.fillText(won ? 'Every depth charted, every portal behind you.' : 'The maze keeps its secrets — this time.', VIEW_W / 2, card.y + 86);
  ctx.font = `18px ${SANS}`; ctx.fillStyle = COLORS.text;
  const rows = [
    ['Final score', `${run.score}`],
    ['Depths cleared', `${won ? 5 : run.levelIndex} of 5`],
    ['Moves', `${run.moves}`],
    ['Gems gathered', `${run.gems}`],
    ['Doors opened', `${run.doorsOpened}`],
    ['Echoes used', `${run.echoes}`],
  ];
  rows.forEach(([label, value], i) => {
    const yy = card.y + 124 + i * 28;
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(label, VIEW_W / 2 - 16, yy);
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 18px ${SANS}`;
    ctx.fillText(value, VIEW_W / 2 + 16, yy);
    ctx.font = `18px ${SANS}`;
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 19px ${SANS}`;
  ctx.fillText('Press R: new run · ENTER: replay this seed', VIEW_W / 2, card.y + 300);
  ctx.textAlign = 'left';
}

/** Frame entry point: maze + HUD always, screen overlays on top. */
export function drawFrame(ctx, run, now) {
  drawMazeView(ctx, run, now);
  drawHud(ctx, run, now);
  ctx.fillStyle = COLORS.faint;
  ctx.font = `12px ${SANS}`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('WASD/arrows/HJKL move · click to walk · E echo · P pause · R restart depth · M sound', 24, 656);
  if (run.screen === SCREEN.TITLE) drawTitleScreen(ctx, run, now);
  else if (run.screen === SCREEN.PAUSED) drawPauseOverlay(ctx);
  else if (run.screen === SCREEN.CLEAR) drawClearOverlay(ctx, run);
  else if (run.screen === SCREEN.WIN) drawEndScreen(ctx, run, true);
  else if (run.screen === SCREEN.LOSE) drawEndScreen(ctx, run, false);
}
