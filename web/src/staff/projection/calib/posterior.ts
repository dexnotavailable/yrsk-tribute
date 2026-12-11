/*
  Updates the starting guesses with what has actually happened, without
  jumping on tiny samples. Each readout says how many real observations sit
  behind it:
    unobserved  n = 0
    early       1 to 29
    calibrated  30 or more
  Suppressed small cells from the database (fewer than 5 people) are skipped,
  never guessed back.
*/
import type { SourceTag } from '../model/types';

export type Honesty = 'unobserved' | 'early' | 'calibrated';

export function honesty(n: number): Honesty {
  if (n <= 0) return 'unobserved';
  if (n < 30) return 'early';
  return 'calibrated';
}

export type BetaPost = {
  alpha: number;
  beta: number;
  mean: number;
  lo: number;
  hi: number;
  n: number;
  status: Honesty;
};

/** Normal approximation of the 80% interval of a Beta. */
function betaInterval(a: number, b: number): [number, number] {
  const m = a / (a + b);
  const v = (a * b) / ((a + b) * (a + b) * (a + b + 1));
  const sd = Math.sqrt(v);
  return [Math.max(0, m - 1.2816 * sd), Math.min(1, m + 1.2816 * sd)];
}

export function betaUpdate(priorAlpha: number, priorBeta: number, successes: number, failures: number): BetaPost {
  const s = Math.max(0, successes);
  const f = Math.max(0, failures);
  const a = priorAlpha + s;
  const b = priorBeta + f;
  const [lo, hi] = betaInterval(a, b);
  return { alpha: a, beta: b, mean: a / (a + b), lo, hi, n: s + f, status: honesty(s + f) };
}

/** Prior centred on `mean` with `ess` pseudo-observations. */
export function betaFromMean(mean: number, ess: number): { alpha: number; beta: number } {
  const m = Math.max(0.001, Math.min(0.999, mean));
  return { alpha: m * ess, beta: (1 - m) * ess };
}

export type GammaPost = { shape: number; rate: number; mean: number; n: number; status: Honesty };

/**
 * Sales pace. Prior: the model's pace is right (multiplier 1) with strength k.
 * Each day adds what sold against what the model expected for that day.
 */
export function velocityUpdate(k: number, observedTotal: number, expectedTotal: number, days: number): GammaPost {
  const shape = k + Math.max(0, observedTotal);
  const rate = k + Math.max(0, expectedTotal);
  return { shape, rate, mean: shape / rate, n: days, status: honesty(observedTotal) };
}

export type Dirichlet = { counts: Record<string, number>; shares: Record<string, number>; n: number; status: Honesty };

export function dirichletUpdate(prior: Record<string, number>, observed: Record<string, number>, priorStrength: number): Dirichlet {
  const keys = Array.from(new Set([...Object.keys(prior), ...Object.keys(observed)]));
  const priorSum = keys.reduce((a, k) => a + (prior[k] ?? 0), 0) || 1;
  const counts: Record<string, number> = {};
  let n = 0;
  for (const k of keys) {
    const o = Math.max(0, observed[k] ?? 0);
    n += o;
    counts[k] = ((prior[k] ?? 0) / priorSum) * priorStrength + o;
  }
  const tot = keys.reduce((a, k) => a + (counts[k] ?? 0), 0) || 1;
  const shares: Record<string, number> = {};
  for (const k of keys) shares[k] = (counts[k] ?? 0) / tot;
  return { counts, shares, n, status: honesty(n) };
}

/**
 * Tier mix: only learn from sales while both tiers could be bought. If Early
 * Bird sold out, its count is capped by stock, not by demand, so the update is
 * skipped and the prior is kept.
 */
export function tierMixUpdate(
  prior: Record<string, number>,
  observed: Record<string, number>,
  censored: boolean,
  priorStrength = 20,
): Dirichlet & { skippedBecauseCensored: boolean } {
  if (censored) return { ...dirichletUpdate(prior, {}, priorStrength), skippedBecauseCensored: true };
  return { ...dirichletUpdate(prior, observed, priorStrength), skippedBecauseCensored: false };
}

/**
 * Referral farming. Weak prior Beta(3, 2); the live counts enter once:
 * clean, different-network credits vs the rest. With 26 of 43 that gives
 * Beta(29, 19), mean 0.604. The referral knob was set with today's data in
 * mind, so the simulator scales it by (posterior mean / today's mean): 1.0
 * today, and it moves only when new credits arrive.
 */
export const FARM_PRIOR = { alpha: 3, beta: 2 } as const;
export const FARM_BASELINE = { clean: 26, total: 43 } as const;

export function farmPosterior(cleanDistinctIp: number, totalCredits: number): BetaPost {
  return betaUpdate(FARM_PRIOR.alpha, FARM_PRIOR.beta, cleanDistinctIp, Math.max(0, totalCredits - cleanDistinctIp));
}

export function farmScale(cleanDistinctIp: number, totalCredits: number): number {
  const now = farmPosterior(cleanDistinctIp, totalCredits).mean;
  const base = farmPosterior(FARM_BASELINE.clean, FARM_BASELINE.total).mean;
  return base > 0 ? now / base : 1;
}

export type IntentRow = { bucket: string; surveyedClean: number; paidBuyers: number | null; suppressed: boolean };

/**
 * Survey answer -> paid, per intent bucket. Only once sales are open; before
 * that "0 paid" means "not on sale yet", not "nobody buys". Suppressed cells
 * are skipped.
 */
export function intentPosteriors(
  rows: readonly IntentRow[],
  priors: Record<string, number>,
  salesOpen: boolean,
  ess = 20,
): Record<string, BetaPost & { skipped: 'not_on_sale' | 'suppressed' | null }> {
  const out: Record<string, BetaPost & { skipped: 'not_on_sale' | 'suppressed' | null }> = {};
  for (const r of rows) {
    const p = betaFromMean(priors[r.bucket] ?? 0.1, ess);
    if (!salesOpen) {
      out[r.bucket] = { ...betaUpdate(p.alpha, p.beta, 0, 0), skipped: 'not_on_sale' };
      continue;
    }
    if (r.suppressed || r.paidBuyers === null) {
      out[r.bucket] = { ...betaUpdate(p.alpha, p.beta, 0, 0), skipped: 'suppressed' };
      continue;
    }
    out[r.bucket] = {
      ...betaUpdate(p.alpha, p.beta, r.paidBuyers, Math.max(0, r.surveyedClean - r.paidBuyers)),
      skipped: null,
    };
  }
  return out;
}

export type CalibrationRow = {
  id: string;
  label: string;
  tag: SourceTag;
  prior: string;
  posterior: string;
  n: number;
  status: Honesty;
  note: string;
};

/** Post response half-life from two consecutive counts (rate-adjusted for a shorter second window). */
export function halfLifeFromDrop(first: number, second: number, secondWindowHours = 24): number | null {
  if (first <= 0 || second <= 0) return null;
  const ratio = (second * (24 / secondWindowHours)) / first;
  if (ratio >= 1) return null;
  return Math.log(0.5) / Math.log(ratio);
}
