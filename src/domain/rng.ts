// Deterministic PRNG. Same seed + same state => same simulation result.

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] inclusive. */
export function randInt(rng: Rng, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

/** Poisson-like count around `mean` using a small number of uniform draws. */
export function randAround(rng: Rng, mean: number, spread = 0.5): number {
  if (mean <= 0) return 0;
  const factor = 1 - spread / 2 + rng() * spread;
  return Math.max(0, Math.round(mean * factor));
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}