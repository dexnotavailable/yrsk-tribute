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
import type { KnobId, SourceTag } from '../model/types';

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

export type IntentParityRow = {
  bucket: string;
  /** Guess that carries this answer into a purchase. */
  knob: KnobId;
  surveyedClean: number;
  /** Real respondents with this answer who hold a ticket. null = hidden small cell, or not on sale. */
  observed: number | null;
  /** What the model expected for the same people on the same day. */
  predictedMean: number;
  predictedLo: number;
  predictedHi: number;
  verdict: 'not_on_sale' | 'suppressed' | 'below' | 'inside' | 'above';
  /** Real / expected, pulled toward 1 while the counts are small. */
  multiplier: number | null;
  /** The guess scaled by that multiplier: what to try if the gap holds. */
  suggested: number | null;
  status: Honesty;
};

export const INTENT_KNOB: Record<string, KnobId> = {
  first_week: 'pFirstWeek',
  closer_to_date: 'pCloser',
  depends: 'pDepends',
  just_looking: 'pJustLooking',
};

/**
 * Survey answer -> ticket, per answer, like for like. The database counts the
 * respondents (clean, signed in, not remote) who hold a paid ticket; the model
 * counts the same people in every simulated world on the same sales day. Both
 * are counts after the price check and after timing, so they can be compared
 * directly. (The guess itself is "would buy at all, before price": comparing
 * that to a paid share would always read low.)
 *
 * Before sales open "0 paid" means "not on sale yet", not "nobody buys".
 * Hidden small cells are skipped, never guessed back.
 */
export function intentParity(
  rows: readonly IntentRow[],
  predicted: Record<string, { mean: number; lo: number; hi: number }>,
  knobs: Record<string, number>,
  salesOpen: boolean,
  strength = 5,
): IntentParityRow[] {
  return rows.map((r) => {
    const pred = predicted[r.bucket] ?? { mean: 0, lo: 0, hi: 0 };
    const base = {
      bucket: r.bucket,
      knob: INTENT_KNOB[r.bucket] ?? 'pDepends',
      surveyedClean: r.surveyedClean,
      predictedMean: pred.mean,
      predictedLo: pred.lo,
      predictedHi: pred.hi,
    };
    if (!salesOpen) return { ...base, observed: null, verdict: 'not_on_sale' as const, multiplier: null, suggested: null, status: 'unobserved' as const };
    if (r.suppressed || r.paidBuyers === null) return { ...base, observed: null, verdict: 'suppressed' as const, multiplier: null, suggested: null, status: 'unobserved' as const };
    const obs = Math.max(0, r.paidBuyers);
    const post = velocityUpdate(strength, obs, pred.mean, 1);
    const knobNow = knobs[r.bucket] ?? 0;
    return {
      ...base,
      observed: obs,
      verdict: obs < Math.floor(pred.lo) ? ('below' as const) : obs > Math.ceil(pred.hi) ? ('above' as const) : ('inside' as const),
      multiplier: post.mean,
      suggested: Math.max(0, Math.min(1, knobNow * post.mean)),
      status: honesty(obs),
    };
  });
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
