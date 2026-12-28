/*
  Counter-based randomness: every draw is a pure function of
  (seed, a, b, stream), so the same person gets the same coin flips in two
  runs that differ only in one setting (common random numbers). That is what
  makes the "what moves the needle" comparisons fair, and lets a run be
  replayed exactly from its seed.
*/

export function hash32(seed: number, a: number, b: number, stream: number): number {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (a | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h ^ (b | 0), 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h ^ (stream | 0), 0x165667b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform in [0, 1). */
export function u01(seed: number, a: number, b: number, stream: number): number {
  return hash32(seed, a, b, stream) / 4294967296;
}

/** Standard normal via Box-Muller on two counter draws. */
export function normal(seed: number, a: number, b: number, stream: number): number {
  const u1 = Math.max(1e-12, u01(seed, a, b, stream));
  const u2 = u01(seed, a, b, stream ^ 0x5bd1e995);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Lognormal multiplier with mean 1 and the given log-sd. */
export function meanOneLognormal(sigma: number, z: number): number {
  return Math.exp(sigma * z - (sigma * sigma) / 2);
}

/** Geometric day offset for a response that halves every `halfLifeDays`. */
export function decayOffset(halfLifeDays: number, u: number): number {
  const q = Math.pow(2, -1 / Math.max(0.05, halfLifeDays));
  // P(offset >= k) = q^k
  if (q <= 0) return 0;
  return Math.floor(Math.log(Math.max(1e-12, 1 - u)) / Math.log(q));
}

/** Poisson draw from a counter stream (small means only). */
export function poisson(mean: number, seed: number, a: number, b: number, stream: number): number {
  if (mean <= 0) return 0;
  const l = Math.exp(-mean);
  let k = 0;
  let p = 1;
  for (let i = 0; i < 64; i++) {
    p *= u01(seed, a, b, stream + i * 7919);
    if (p <= l) return k;
    k++;
  }
  return k;
}

/** A stable 32-bit number for a text id (FNV-1a), so a draw can be keyed by a name instead of a position. */
export function hashStr(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/** Stream ids, so two uses never share draws. */
export const S = {
  segment: 1,
  age: 2,
  area: 3,
  boot: 4,
  wtpBucket: 5,
  wtpInside: 6,
  fandom: 7,
  firstTimer: 8,
  share: 9,
  channels: 10,
  dyadShuffle: 11,
  dyadPick: 12,
  pinnedAge: 13,
  noShowBase: 14,
  intentRoll: 20,
  timingRoll: 21,
  timingShape: 22,
  acceptRoll: 23,
  exposeRoll: 24,
  exposeDay: 25,
  visitRoll: 26,
  coldIntent: 27,
  coldDefer: 28,
  coldDeferDay: 29,
  joinRoll: 30,
  shareRoll: 31,
  refCount: 32,
  refTarget: 33,
  refDay: 34,
  refAccept: 35,
  vipRoll: 36,
  upgradeRoll: 37,
  doorRoll: 38,
  noShowRoll: 39,
  arrival: 40,
  merchBuyer: 41,
  merchCount: 42,
  merchPick: 43,
  merchPreorder: 44,
  visitShare: 45,
  visitShareTarget: 46,
  chairRoll: 47,
  refSameSeg: 48,
  visitShareDay: 49,
  poolRank: 50,
  pilot: 77,
  rangeDraw: 80,
  rangeCommon: 81,
  macro: 60,
  persona: 70,
} as const;
