// Tuning and flavour for Lanternbound: the five depths (size, keys, traps, wardens,
// par time), the palette, and every score value. One file, no logic — world.js and
// render.js read these numbers so the rules and the look stay separately tunable.

export const VIEW_W = 1280;
export const VIEW_H = 720;

export const COLORS = {
  ink: '#070b14',
  panel: '#0d1526',
  panelEdge: '#24365e',
  floorA: '#22345a',
  floorB: '#1b2a49',
  floorSeen: '#2c4472',
  wallTop: '#7ea4e8',
  wallFace: '#3d5c99',
  wallDark: '#2a4070',
  wallSeen: '#557fc4',
  fog: '#05070d',
  fogSeen: '#0a1220',
  text: '#e8eefc',
  dim: '#8fa3c8',
  faint: '#5b6f96',
  gold: '#f2c14e',
  bronze: '#e08a3c',
  silver: '#c9d6ea',
  emerald: '#37d99a',
  ruby: '#f0566b',
  violet: '#a78bfa',
  heart: '#f0566b',
  exit: '#43e8d8',
};

export const KEY_COLORS = ['bronze', 'silver', 'gold'];
export const KEY_HEX = { bronze: '#e08a3c', silver: '#c9d6ea', gold: '#f2c14e' };

/** The five depths. cols/rows are maze cells; doors = locked doors on the way out;
 *  traps = spike plates; wardens = patrolling wisps; par = seconds for full time bonus. */
export const LEVELS = [
  { name: 'The Ember Threshold', cols: 13, rows: 9, doors: 1, traps: 3, wardens: 0, gems: 6, par: 75 },
  { name: 'The Sunken Stair', cols: 17, rows: 11, doors: 1, traps: 5, wardens: 1, gems: 9, par: 105 },
  { name: 'The Mirror Vaults', cols: 21, rows: 13, doors: 2, traps: 7, wardens: 1, gems: 12, par: 140 },
  { name: 'The Howling Deep', cols: 25, rows: 15, doors: 2, traps: 9, wardens: 2, gems: 15, par: 175 },
  { name: 'The Cartographer\u2019s Heart', cols: 29, rows: 17, doors: 3, traps: 12, wardens: 2, gems: 18, par: 215 },
];

export const TUNING = {
  lightRadius: 4.0,          // cells of corridor-distance lit around the player
  oilRadius: 6.0,            // lit radius while a lantern-oil flask burns bright
  oilSeconds: 9,
  echoRadius: 4.6,           // brief reveal when the Echo lantern-pulse is used
  echoCost: 25,              // score paid per Echo
  echoCooldown: 6,           // seconds between Echoes
  gemScore: 50,
  heartScore: 75,
  doorScore: 100,
  keyScore: 40,
  trapPenalty: 40,           // score lost per spike plate
  wardenPenalty: 60,         // score lost per warden catch
  maxHearts: 3,
  wardenStepSeconds: 0.55,   // one cell per tick while patrolling
  wardenChaseStepSeconds: 0.45,
  wardenSight: 3,            // corridor distance at which a warden spots the player
  moveAnimSeconds: 0.09,     // pixel glide per cell step
};
