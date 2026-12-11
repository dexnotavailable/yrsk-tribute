/*
  Scores saved forecasts against what really sold. A snapshot stores the
  P10 / P50 / P90 curve the team saw on a given day; once sales come in we can
  say how far off the median was and how often reality fell inside the 80% band.
*/

export type SavedCurve = { createdAt: string; launchDate: string; p10: number[]; p50: number[]; p90: number[] };
export type ActualDay = { day: number; cumTickets: number };

export type AccuracyScore = {
  daysCompared: number;
  /** Mean absolute percentage error of the median, on days with at least 1 ticket sold. */
  mape: number | null;
  /** Share of compared days where the actual fell inside P10..P90. */
  coverage80: number | null;
  /** Brier score for "reaches the milestone by the show" for each milestone. */
  brier: { milestone: number; forecastProb: number; happened: boolean | null; score: number | null }[];
  verdict: 'no_sales_yet' | 'running_hot' | 'running_cold' | 'on_track';
};

export function scoreSnapshot(curve: SavedCurve, actual: readonly ActualDay[], milestones: readonly number[] = [100, 200, 270]): AccuracyScore {
  let n = 0;
  let apeSum = 0;
  let apeN = 0;
  let inside = 0;
  let bias = 0;
  for (const a of actual) {
    const p50 = curve.p50[a.day];
    const p10 = curve.p10[a.day];
    const p90 = curve.p90[a.day];
    if (p50 === undefined || p10 === undefined || p90 === undefined) continue;
    n++;
    if (a.cumTickets >= p10 && a.cumTickets <= p90) inside++;
    bias += a.cumTickets - p50;
    if (a.cumTickets > 0) {
      apeSum += Math.abs(a.cumTickets - p50) / a.cumTickets;
      apeN++;
    }
  }
  const last = curve.p50.length - 1;
  const finalP10 = curve.p10[last] ?? 0;
  const finalP90 = curve.p90[last] ?? 0;
  const finalActual = actual.length ? (actual[actual.length - 1]?.cumTickets ?? null) : null;
  const showReached = actual.some((a) => a.day >= last);
  const brier = milestones.map((m) => {
    // Rough probability of reaching m from the band, assuming a straight line between P10 and P90.
    const prob = finalP90 <= finalP10 ? (m <= finalP10 ? 1 : 0) : Math.max(0, Math.min(1, 0.9 - (0.8 * (m - finalP10)) / (finalP90 - finalP10)));
    const happened = showReached && finalActual !== null ? finalActual >= m : null;
    return { milestone: m, forecastProb: prob, happened, score: happened === null ? null : (prob - (happened ? 1 : 0)) ** 2 };
  });
  const sold = actual.some((a) => a.cumTickets > 0);
  let verdict: AccuracyScore['verdict'] = 'no_sales_yet';
  if (sold && n > 0) {
    const meanBias = bias / n;
    const scale = Math.max(5, (curve.p50[actual[actual.length - 1]?.day ?? 0] ?? 0) * 0.15);
    verdict = meanBias > scale ? 'running_hot' : meanBias < -scale ? 'running_cold' : 'on_track';
  }
  return {
    daysCompared: n,
    mape: apeN ? apeSum / apeN : null,
    coverage80: n ? inside / n : null,
    brier,
    verdict,
  };
}
