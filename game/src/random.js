// Seeded randomness: mulberry32. Every maze, placement and warden step in the game
// runs off one seeded stream, so a seed always builds the same five depths and the
// same autopilot playthrough — the property the screenshot scenes rely on.

/** A mulberry32 generator over `seed`: next() in [0,1), int(n) in [0,n), pick(list). */
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(n) { return Math.floor(next() * n); },
    range(lo, hi) { return lo + next() * (hi - lo); },
    pick(list) { return list[Math.floor(next() * list.length)]; },
    chance(p) { return next() < p; },
    shuffle(list) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    },
  };
}

/** The run seed: ?seed=N when given, else a fixed friendly default (7) for shared scenes. */
export function seedFromUrl(params) {
  const raw = params.get('seed');
  const n = raw === null ? 7 : Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : 7;
}
