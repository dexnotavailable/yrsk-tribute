/*
  Reality check. Once tickets sell, this lines the real count up against the
  simulated worlds on the same sales day and re-reads the rest of the campaign
  from the worlds that look like what actually happened.

  Two questions, in order:
    1. Where does today's real number sit among the worlds? (which world are we in)
    2. Given that, what do the show-day count and the cash position look like?

  Worlds are weighted by how close their ticket count was to the real one on
  the same day. If too few worlds are close (reality is outside what the model
  thought possible), it falls back to scaling every world's remaining sales by
  the pace so far, and says so.
*/
import { quantile } from '../model/optimize';
import { dayIndex } from '../model/calendar';
import type { McSummary, Quantiles, WorldSummary } from '../model/types';

export type ActualPoint = {
  /** Sales day (0 = the day sales opened). */
  day: number;
  cumTickets: number;
  /** Ticket money banked by the end of that day. null = not known for that day. */
  cumCashVnd: number | null;
};

type Bands = { p10: number[]; p50: number[]; p90: number[] };

export function observedTickets(
  rows: readonly { day: string; paidTickets: number }[],
  launchDate: string,
  today: number,
  preview: boolean | null,
): ActualPoint[] {
  if (preview !== false || today < 0) return [];
  let cumTickets = 0;
  const points: ActualPoint[] = [];
  for (const row of [...rows].sort((left, right) => left.day.localeCompare(right.day))) {
    const day = dayIndex(row.day, launchDate);
    if (!Number.isInteger(day) || day < 0 || day > today) return [];
    cumTickets += row.paidTickets;
    points.push({ day, cumTickets, cumCashVnd: null });
  }
  return points;
}

export function finishedDays(points: readonly ActualPoint[], today: number, showDay: number): ActualPoint[] {
  const byDay = new Map(points.map(point => [point.day, point]));
  if (!points.length || points.some(point => point.day < 0)) return [];
  let current = { cumTickets: 0, cumCashVnd: null as number | null };
  const days: ActualPoint[] = [];
  for (let day = 0; day < today && day <= showDay; day++) {
    current = byDay.get(day) ?? current;
    days.push({ ...current, day });
  }
  return days;
}

export type Nowcast = {
  status: 'not_on_sale' | 'ok';
  /** Sales day the comparison is made on. */
  day: number;
  actualTickets: number;
  actualCashVnd: number | null;
  /** Model range for that same day, before looking at reality. */
  modelTickets: Quantiles;
  /** Share of worlds that had sold fewer tickets than reality by that day (0..1). */
  percentile: number;
  verdict: 'below' | 'inside' | 'above';
  /** Real tickets / model median on that day. null when the median is 0. */
  paceVsMedian: number | null;
  method: 'matched_worlds' | 'pace_scaled';
  /** How many worlds effectively carry the re-read (out of `worlds`). */
  matched: number;
  worlds: number;
  /** Re-read outcomes for the show. */
  finalTickets: Quantiles;
  finalTicketCashVnd: Quantiles;
  /** Re-read curves from the comparison day on; earlier days hold the real path's value at that day. */
  curve: Bands;
  /** Ticket money, same shape as `curve`. */
  cashCurve: Bands;
  /** Cash position by slot with the float left out (same slots as McSummary.netCashCurve). */
  netCashCurve: Bands;
  /** Lowest point of the balance from today on, float included, and the chance it goes below zero. */
  lowestBalance: Quantiles;
  shortOdds: number;
  endBalance: Quantiles;
};

function weightedQuantiles(values: readonly number[], weights: readonly number[]): Quantiles {
  const order = values.map((_, k) => k).sort((a, b) => (values[a] ?? 0) - (values[b] ?? 0));
  let total = 0;
  for (const w of weights) total += w;
  if (total <= 0 || order.length === 0) return { p10: 0, p50: 0, p90: 0 };
  const at = (q: number) => {
    let acc = 0;
    for (const k of order) {
      acc += weights[k] ?? 0;
      if (acc >= q * total) return values[k] ?? 0;
    }
    return values[order[order.length - 1] ?? 0] ?? 0;
  };
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

function plainQuantiles(values: readonly number[]): Quantiles {
  const s = [...values].sort((a, b) => a - b);
  return { p10: quantile(s, 0.1), p50: quantile(s, 0.5), p90: quantile(s, 0.9) };
}

/** Fewer matching worlds than this and the re-read switches to pace scaling. */
export const MIN_MATCHED_WORLDS = 8;

/**
 * `today` is the sales day to compare on (days since sales opened, can be past
 * the last sale). Pass the last FINISHED day: every world's count for a day is
 * its end-of-day count, so a day still in progress would always read low.
 * `actual` holds the real cumulative path, any days missing; points after the
 * comparison day are ignored.
 */
export function nowcast(
  results: readonly WorldSummary[],
  actual: readonly ActualPoint[],
  today: number,
  floatVnd: number,
): Nowcast | null {
  const first = results[0];
  if (!first) return null;
  const showDay = first.cumTickets.length - 1;
  const slots = first.cumNetCashVnd.length;
  const sorted = [...actual].filter((a) => a.day >= 0).sort((a, b) => a.day - b.day);
  const day = Math.max(0, Math.min(showDay, today));
  const latest = sorted.findLast(point => point.day <= day);
  const modelAtDay = results.map((r) => r.cumTickets[day] ?? 0);
  const modelTickets = plainQuantiles(modelAtDay);
  const blank: Bands = { p10: [], p50: [], p90: [] };
  if (today < 0) {
    return {
      status: 'not_on_sale',
      day: 0,
      actualTickets: 0,
      actualCashVnd: null,
      modelTickets,
      percentile: 0,
      verdict: 'inside',
      paceVsMedian: null,
      method: 'matched_worlds',
      matched: results.length,
      worlds: results.length,
      finalTickets: plainQuantiles(results.map((r) => r.paidTickets)),
      finalTicketCashVnd: plainQuantiles(results.map((r) => r.ticketReceiptsVnd)),
      curve: blank,
      cashCurve: blank,
      netCashCurve: blank,
      lowestBalance: plainQuantiles(results.map((r) => floatVnd + r.minNetCashVnd)),
      shortOdds: results.filter((r) => floatVnd + r.minNetCashVnd < 0).length / results.length,
      endBalance: plainQuantiles(results.map((r) => floatVnd + (r.cumNetCashVnd[slots - 1] ?? 0))),
    };
  }

  const actualTickets = latest?.cumTickets ?? 0;
  const actualCashVnd = latest?.cumCashVnd ?? null;
  const percentile = modelAtDay.filter((x) => x < actualTickets).length / results.length;
  const verdict: Nowcast['verdict'] = actualTickets < modelTickets.p10 ? 'below' : actualTickets > modelTickets.p90 ? 'above' : 'inside';

  // Kernel weights: a world counts for more the closer its count was on the same day.
  const band = Math.max(2, 0.12 * Math.max(actualTickets, modelTickets.p50));
  const weights = modelAtDay.map((x) => Math.exp(-0.5 * ((x - actualTickets) / band) ** 2));
  let sum = 0;
  let sumSq = 0;
  for (const w of weights) {
    sum += w;
    sumSq += w * w;
  }
  const ess = sumSq > 0 ? (sum * sum) / sumSq : 0;
  const matchedOk = ess >= MIN_MATCHED_WORLDS && modelAtDay.some(count => Math.abs(count - actualTickets) <= band);

  // Pace fallback: keep every world, scale what it sells from today on by real / median so far.
  const k = 5; // prior strength: five tickets' worth of "the model's pace is right"
  const pace = (k + actualTickets) / (k + modelTickets.p50);

  // One re-anchored path per world: real up to today, the world's own (scaled) increments after.
  const w = matchedOk ? weights : results.map(() => 1);
  const scale = matchedOk ? 1 : pace;
  const tix: number[][] = [];
  const cash: number[][] = [];
  const net: number[][] = [];
  const lowest: number[] = [];
  results.forEach((r) => {
    let tickets = actualTickets;
    let receipts = actualCashVnd ?? 0;
    let preorderDelta = 0;
    const preorderChanges: number[] = [];
    const tPath: number[] = [];
    const cPath: number[] = [];
    for (let d = 0; d <= showDay; d++) {
      if (d > day) {
        const simulated = r.cumTickets[d]! - r.cumTickets[d - 1]!;
        const added = Math.min(Math.max(0, r.sellableCap - tickets), simulated * scale);
        const soldFraction = simulated > 0 ? added / simulated : 0;
        const upgrades = r.upgradesByDayVnd?.[d] ?? 0;
        const upgradeShare = Math.min(1, tickets / Math.max(1, r.cumTickets[d - 1]!));
        tickets += added;
        const dailyCash = r.cumCashVnd[d]! - r.cumCashVnd[d - 1]!;
        receipts += (dailyCash - upgrades) * soldFraction + upgrades * upgradeShare;
        if (actualCashVnd !== null) preorderDelta += (r.preordersByDayVnd?.[d] ?? 0) * (soldFraction - 1);
      }
      preorderChanges.push(Math.round(preorderDelta));
      tPath.push(tickets);
      cPath.push(actualCashVnd === null ? r.cumCashVnd[d]! : Math.round(receipts));
    }
    // Cash position: the world's own bills and merch money, with ticket money swapped for the re-anchored path.
    const nPath: number[] = [];
    let low = Infinity;
    for (let s = 0; s < slots; s++) {
      const d = Math.min(s, showDay);
      const v = (r.cumNetCashVnd[s] ?? 0) - (r.cumCashVnd[d] ?? 0) + (cPath[d] ?? 0) + preorderChanges[d]!;
      nPath.push(v);
      if (s === day) low = v;
      if (s > day) {
        const due = r.cumInflowVnd[s]! - r.cumInflowVnd[s - 1]! - (r.cumNetCashVnd[s]! - r.cumNetCashVnd[s - 1]!);
        low = Math.min(low, nPath[s - 1]! - due, v);
      }
    }
    tix.push(tPath);
    cash.push(cPath);
    net.push(nPath);
    lowest.push(floatVnd + (Number.isFinite(low) ? low : 0));
  });

  const bandsOf = (paths: readonly number[][], len: number): Bands => {
    const out: Bands = { p10: [], p50: [], p90: [] };
    for (let d = 0; d < len; d++) {
      const q = weightedQuantiles(paths.map((p) => p[d] ?? 0), w);
      out.p10.push(q.p10);
      out.p50.push(q.p50);
      out.p90.push(q.p90);
    }
    return out;
  };
  let wSum = 0;
  let wShort = 0;
  lowest.forEach((v, i) => {
    wSum += w[i] ?? 0;
    if (v < 0) wShort += w[i] ?? 0;
  });

  return {
    status: 'ok',
    day,
    actualTickets,
    actualCashVnd,
    modelTickets,
    percentile,
    verdict,
    paceVsMedian: modelTickets.p50 > 0 ? actualTickets / modelTickets.p50 : null,
    method: matchedOk ? 'matched_worlds' : 'pace_scaled',
    matched: matchedOk ? Math.round(ess) : results.length,
    worlds: results.length,
    finalTickets: weightedQuantiles(tix.map((p) => p[showDay] ?? 0), w),
    finalTicketCashVnd: weightedQuantiles(cash.map((p) => p[showDay] ?? 0), w),
    curve: bandsOf(tix, showDay + 1),
    cashCurve: bandsOf(cash, showDay + 1),
    netCashCurve: bandsOf(net, slots),
    lowestBalance: weightedQuantiles(lowest, w),
    shortOdds: wSum > 0 ? wShort / wSum : 0,
    endBalance: weightedQuantiles(net.map((p) => floatVnd + (p[slots - 1] ?? 0)), w),
  };
}

export type Checkpoint = {
  /** Sales day (0 = launch day). */
  day: number;
  kind: 'day1' | 'week1' | 'week3' | 'day45' | 'day77' | 'eve' | 'show';
  tickets: Quantiles;
  ticketCashVnd: Quantiles;
  /** Real count at the end of that day, once that day is over. */
  actualTickets: number | null;
  verdict: 'below' | 'inside' | 'above' | null;
};

/**
 * The dates to hold the forecast to: end of day 1, week 1, week 3, day 45,
 * day 77, the eve of the show and show day. `today` is today's sales day; a
 * row is filled with the real count only once its day is over (the model's
 * number is an end-of-day count, so a day in progress is not judged).
 * `actual` is the cumulative order count by day: a day with no row sold nothing.
 */
export function checkpoints(mc: McSummary, actual: readonly ActualPoint[], today: number): Checkpoint[] {
  const showDay = mc.salesDays - 1;
  if (showDay < 1) return [];
  const want: [Checkpoint['kind'], number][] = [
    ['day1', 0],
    ['week1', 6],
    ['week3', 20],
    ['day45', 44],
    ['day77', 76],
    ['eve', showDay - 1],
    ['show', showDay],
  ];
  const sorted = [...actual].filter((a) => a.day >= 0).sort((a, b) => a.day - b.day);
  const seen = new Set<number>();
  const out: Checkpoint[] = [];
  for (const [kind, raw] of want) {
    const day = Math.min(showDay, raw);
    if (seen.has(day) || (raw > showDay - 1 && kind !== 'eve' && kind !== 'show')) continue;
    seen.add(day);
    const tickets = { p10: mc.curve.p10[day] ?? 0, p50: mc.curve.p50[day] ?? 0, p90: mc.curve.p90[day] ?? 0 };
    let real: number | null = null;
    if (today > day) {
      real = 0;
      for (const a of sorted) {
        if (a.day > day) break;
        real = a.cumTickets;
      }
    }
    out.push({
      day,
      kind,
      tickets,
      ticketCashVnd: { p10: mc.cashCurve.p10[day] ?? 0, p50: mc.cashCurve.p50[day] ?? 0, p90: mc.cashCurve.p90[day] ?? 0 },
      actualTickets: real,
      verdict: real === null ? null : real < tickets.p10 ? 'below' : real > tickets.p90 ? 'above' : 'inside',
    });
  }
  return out;
}

/**
 * How many site visits a real push drew, to hold the model's launch against.
 * Tracked links give visits and finished answers; the same finish rate is
 * applied to every answer in the wave. null when the links are too thin to say.
 */
export function impliedPushVisits(totalAnswers: number, trackedVisits: number, trackedCompletes: number): number | null {
  if (trackedVisits < 30 || trackedCompletes < 10 || totalAnswers <= 0) return null;
  return Math.round(totalAnswers / (trackedCompletes / trackedVisits));
}
