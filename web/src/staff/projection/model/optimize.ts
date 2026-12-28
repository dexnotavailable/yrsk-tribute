/*
  Many worlds at once: P10 / P50 / P90 ranges, the cash runway against the
  bills, the "what moves the needle" comparison, the best-setup grid and the
  booth box-count calculator.

  Run r of a batch always uses the same people, the same per-person coin flips
  and the same big-picture draw (reach, conversion, rain...) whatever the
  settings. Comparing two settings therefore compares like with like.
*/
import { buildPopulation, rosterCaps, type Population } from './agents';
import { isoFromIndex } from './calendar';
import { scheduleFor, venueBillGap } from './cashflow';
import { KNOBS, knobValue, resolveParams } from './priors';
import { S, hash32, hashStr, normal } from './rng';
import { NEUTRAL_MACRO, macroFor, runWorld } from './step';
import {
  MERCH_ITEMS,
  SHOW_DATES,
  type BillOutlook,
  type Coupling,
  type DraftConfig,
  type KnobId,
  type McSummary,
  type MerchItem,
  type Params,
  type PinnedSurvey,
  type PriorPreset,
  type Quantiles,
  type Scenario,
  type ShowDateId,
  type SourceTag,
  type Spread,
  type VenueId,
  type WorldSummary,
} from './types';

export type RunSpec = {
  pinned: readonly PinnedSurvey[];
  /** Settings for this batch. */
  cfg: DraftConfig;
  /** Settings the people were built from (kept fixed across a comparison). */
  popCfg: DraftConfig;
  scenario: Scenario;
  preset: PriorPreset;
  overrides: Partial<Record<KnobId, number>>;
  masterSeed: number;
  runIndices: number[];
  /**
   * 'point' (default): every world uses this scenario's guesses.
   * 'range': every world draws each guess somewhere between its worst and best value.
   */
  spread?: Spread;
  /**
   * Data-derived multipliers on a guess (for example the referral rate scaled
   * by the share of survey referral credits that were clean). Applied on top of
   * whatever value the guess takes in a world, so the guess still varies and
   * still ranks. Skipped for a guess the team has set by hand in the draft.
   */
  scales?: Partial<Record<KnobId, number>>;
};

/** Applies RunSpec.scales to a set of guesses, in place. `teamSet` is the draft's own knob overrides. */
export function applyScales(params: Params, scales: RunSpec['scales'], teamSet: Partial<Record<KnobId, number>>): Params {
  if (!scales) return params;
  for (const [id, k] of Object.entries(scales) as [KnobId, number | undefined][]) {
    if (typeof k !== 'number' || !Number.isFinite(k) || k <= 0) continue;
    const own = teamSet[id];
    if (typeof own === 'number' && Number.isFinite(own)) continue;
    params[id] = params[id] * k;
  }
  return params;
}

export type Executor = (spec: RunSpec) => Promise<WorldSummary[]>;

const popCache = new Map<string, Population>();

const clone = (cfg: DraftConfig): DraftConfig => JSON.parse(JSON.stringify(cfg)) as DraftConfig;

/**
 * Everything in the base settings that shapes the crowd or the friend tuning.
 * Money-only fields (bills, float, merch, print costs, room size) are left
 * out, so editing them never rebuilds the crowd.
 */
function crowdKeyOf(cfg: DraftConfig): unknown {
  const v = cfg.venues[cfg.venue];
  return [
    cfg.venue,
    v.area,
    v.kind,
    v.chairs,
    cfg.showDate,
    cfg.slot,
    cfg.launchDate,
    cfg.vipOpenDate,
    cfg.lateStepDate,
    cfg.prices,
    cfg.ebCap,
    cfg.ebDays,
    cfg.vipCap,
    cfg.beats.filter((b) => b.enabled).map((b) => [b.id, b.date, b.channels, b.mult, b.effect ?? '']),
    cfg.toggles,
    cfg.poolSize,
    Object.entries(cfg.knobOverrides).sort(([a], [b]) => (a < b ? -1 : 1)),
  ];
}

function popKey(spec: RunSpec): string {
  return JSON.stringify([spec.scenario, spec.preset, crowdKeyOf(spec.popCfg), hashStr(JSON.stringify(spec.pinned)), spec.pinned.length, spec.masterSeed]);
}

/**
 * The roster for a batch. People are built from the batch's base settings
 * only, so a lever never reshuffles the crowd. The roster holds the largest
 * crowd any scenario allows; each world switches on its own share.
 *
 * Pass `coupling` (from an earlier batch on the same roster) to skip the pilot
 * runs: the screen does this so the pilots only ever run in a worker.
 */
export function populationFor(spec: RunSpec, opts: { coupling?: Coupling | null } = {}): Population {
  const key = popKey(spec);
  const hit = popCache.get(key);
  if (hit) return hit;
  const params = resolveParams(spec.scenario, spec.preset, spec.popCfg.knobOverrides);
  const capSets = (['worst', 'likely', 'hyper'] as const).map((s) => resolveParams(s, spec.preset, spec.popCfg.knobOverrides));
  const pinnedLive = spec.pinned.filter((r) => r.trustW > 0).length;
  const pop = buildPopulation(spec.popCfg, params, spec.pinned, spec.masterSeed, rosterCaps(spec.popCfg, [params, ...capSets], pinnedLive));
  if (opts.coupling) {
    pop.pJoin = opts.coupling.pJoin;
    pop.refBoost = opts.coupling.refBoost;
    pop.coupling = opts.coupling;
  } else calibrateCoupling(pop, spec.popCfg, params);
  if (popCache.size > 6) popCache.clear();
  popCache.set(key, pop);
  return pop;
}

const PILOT_WORLDS = 16;
const PILOT_ROUNDS = 5;

/**
 * Pilot runs on this exact crowd (room for everyone, neutral big-picture draw)
 * tune the partner join chance and the referral scale until the realised
 * tickets per group and referral groups per group match their knobs. The rule
 * stays the same; only its strength is tuned.
 *
 * Every round replays the same pilot worlds, so the tuning settles instead of
 * chasing fresh noise. When every friend already joins and the group size is
 * still under its target, the result says so (`capped`).
 */
export function calibrateCoupling(pop: Population, cfg: DraftConfig, params: Params): Coupling {
  const roomy = clone(cfg);
  roomy.venues[roomy.venue].capacity = 100000;
  const seeds = Array.from({ length: PILOT_WORLDS }, (_, r) => hash32(pop.seed, r, 0, S.pilot) | 0);
  const measure = () => {
    let sold = 0;
    let orig = 0;
    let ref = 0;
    let door = 0;
    for (const seed of seeds) {
      const s = runWorld(pop, roomy, params, seed, NEUTRAL_MACRO, false).summary;
      sold += s.paidTickets;
      orig += s.originatingParties;
      ref += s.referralParties;
      door += s.doorBuyers;
    }
    // Referral groups per group that could have shared a link: door buyers on the night cannot.
    const sharers = orig - ref - door;
    return { ratio: orig ? sold / orig : 1, k: sharers > 0 ? ref / sharers : 0 };
  };
  const targetGap = Math.max(0, params.partyTarget - 1);
  let m = measure();
  for (let round = 0; round < PILOT_ROUNDS; round++) {
    const ratioOff = Math.abs(m.ratio - params.partyTarget);
    const kOff = Math.abs(m.k - params.kReferral);
    if ((ratioOff < 0.004 || (pop.pJoin >= 1 && m.ratio < params.partyTarget)) && kOff < params.kReferral * 0.03) break;
    const got = m.ratio - 1;
    if (got > 0.002) pop.pJoin = Math.max(0, Math.min(1, pop.pJoin * (1 + 0.85 * (targetGap / got - 1))));
    else pop.pJoin = Math.min(1, pop.pJoin + 0.2);
    if (m.k > 0) pop.refBoost = Math.max(0.2, Math.min(6, pop.refBoost * (1 + 0.85 * (params.kReferral / m.k - 1))));
    else pop.refBoost = Math.min(6, pop.refBoost * 1.5);
    m = measure();
  }
  const coupling: Coupling = {
    pJoin: pop.pJoin,
    refBoost: pop.refBoost,
    targetRatio: params.partyTarget,
    achievedRatio: m.ratio,
    targetK: params.kReferral,
    achievedK: m.k,
    // Capped = every friend already joins and the group size is still clearly short (not a rounding gap).
    capped: pop.pJoin >= 0.999 && m.ratio < params.partyTarget - Math.max(0.015, 0.05 * targetGap),
  };
  pop.coupling = coupling;
  return coupling;
}

export function runSeedFor(masterSeed: number, run: number): number {
  return hash32(masterSeed, run, 0, 99) | 0;
}

/* ------------------------------------------------------------ guess ranges */

/** How much the guesses lean the same way in one world (priors.ts FIXED_ASSUMPTIONS.guessCorrelation). */
export const GUESS_CORRELATION = 0.3;

/** Guesses a single world cannot move: they are wired into who is friends with whom, or are the spread itself. */
const NOT_VARIED: ReadonlySet<KnobId> = new Set<KnobId>([
  'pairLinkShare',
  'dualRespondentShare',
  'macroSigmaReach',
  'macroSigmaCvr',
  'macroSigmaIntent',
  'macroSigmaK',
]);

function phi(z: number): number {
  // Standard normal CDF (Abramowitz-Stegun 26.2.17).
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const tail = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/** Guesses that vary in "all guesses varied" for this batch (the team's own overrides stay fixed). */
export function variedKnobs(preset: PriorPreset, pinnedKnobs: Partial<Record<KnobId, number>>): KnobId[] {
  return KNOBS.filter((def) => {
    if (NOT_VARIED.has(def.id)) return false;
    const o = pinnedKnobs[def.id];
    if (typeof o === 'number' && Number.isFinite(o)) return false;
    return knobValue(def, 'worst', preset) !== knobValue(def, 'hyper', preset);
  }).map((def) => def.id);
}

/**
 * The guesses for run r. In 'range' each free guess is drawn between its
 * worst and best value, peaked at the likely one (half the worlds land on the
 * cautious side of likely, half on the good side), and the draws lean the same
 * way by GUESS_CORRELATION.
 */
export function paramsForRun(spec: Omit<RunSpec, 'runIndices'>, run: number): Params {
  const pinnedKnobs = { ...spec.cfg.knobOverrides, ...spec.overrides };
  const out = resolveParams(spec.scenario, spec.preset, pinnedKnobs);
  if (spec.spread !== 'range') return applyScales(out, spec.scales, spec.cfg.knobOverrides);
  const common = normal(spec.masterSeed, run, 0, S.rangeCommon);
  const a = Math.sqrt(GUESS_CORRELATION);
  const b = Math.sqrt(1 - GUESS_CORRELATION);
  for (const def of KNOBS) {
    if (NOT_VARIED.has(def.id)) continue;
    const o = pinnedKnobs[def.id];
    if (typeof o === 'number' && Number.isFinite(o)) continue;
    const lo = knobValue(def, 'worst', spec.preset);
    const mid = knobValue(def, 'likely', spec.preset);
    const hi = knobValue(def, 'hyper', spec.preset);
    if (lo === hi) continue;
    const u = phi(a * common + b * normal(spec.masterSeed, run, hashStr(def.id), S.rangeDraw));
    const t = u < 0.5 ? Math.sqrt(u / 2) : 1 - Math.sqrt((1 - u) / 2);
    out[def.id] = t < 0.5 ? lo + (mid - lo) * (t / 0.5) : mid + (hi - mid) * ((t - 0.5) / 0.5);
  }
  return applyScales(out, spec.scales, spec.cfg.knobOverrides);
}

/** Synchronous batch: used inside workers and by the Node check script. */
export function runSpecSync(spec: RunSpec): WorldSummary[] {
  const pop = populationFor(spec);
  const fixed = spec.spread === 'range' ? null : paramsForRun(spec, 0);
  return spec.runIndices.map((r) => {
    const params = fixed ?? paramsForRun(spec, r);
    const macro = macroFor(spec.masterSeed, r, params, spec.cfg.toggles.rainShock);
    return runWorld(pop, spec.cfg, params, runSeedFor(spec.masterSeed, r), macro, false).summary;
  });
}

export const syncExecutor: Executor = async (spec) => runSpecSync(spec);

export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}

export function q3(values: readonly number[]): Quantiles {
  const s = [...values].sort((a, b) => a - b);
  return { p10: quantile(s, 0.1), p50: quantile(s, 0.5), p90: quantile(s, 0.9) };
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

type Bands = { p10: number[]; p50: number[]; p90: number[] };

function bandsOf(results: readonly WorldSummary[], len: number, pick: (r: WorldSummary, d: number) => number): Bands {
  const out: Bands = { p10: [], p50: [], p90: [] };
  for (let d = 0; d < len; d++) {
    const q = q3(results.map((r) => pick(r, d)));
    out.p10.push(q.p10);
    out.p50.push(q.p50);
    out.p90.push(q.p90);
  }
  return out;
}

/** The value that turns up most often (ties: the earliest). */
function modeOf(values: readonly number[]): number {
  const seen = new Map<number, number>();
  let best = values[0] ?? 0;
  let bestN = 0;
  for (const v of values) {
    const c = (seen.get(v) ?? 0) + 1;
    seen.set(v, c);
    if (c > bestN || (c === bestN && v < best)) {
      best = v;
      bestN = c;
    }
  }
  return best;
}

/**
 * The cash runway: float plus money in, minus bills as they fall due.
 * A payment is "covered" in a world when the balance just before it is at
 * least the amount before that day's sales.
 */
export function runwayOf(results: readonly WorldSummary[], cfg: DraftConfig): McSummary['runway'] {
  const floatVnd = cfg.cash.floatVnd ?? 0;
  const schedule = scheduleFor(cfg);
  const total = Math.max(1, results.length);
  const payments: BillOutlook[] = schedule.map((pmt, k) => {
    const isPrint = pmt.part === 'print';
    const before = results.map((r) => floatVnd + (r.billCashBeforeVnd[k] ?? 0));
    const covered = results.filter((r, w) => (before[w] ?? 0) >= (isPrint ? r.printBillVnd : pmt.amountVnd)).length;
    return {
      ...pmt,
      amountVnd: isPrint ? q3(results.map((r) => r.printBillVnd)).p50 : pmt.amountVnd,
      cashBefore: q3(before),
      coveredShare: covered / total,
    };
  });
  return {
    floatVnd,
    floatEntered: cfg.cash.floatVnd !== null,
    shortOdds: results.filter((r) => floatVnd + r.minNetCashVnd < 0).length / total,
    lowestBalance: q3(results.map((r) => floatVnd + r.minNetCashVnd)),
    lowestDay: modeOf(results.map((r) => r.minNetCashDay)),
    endBalance: q3(results.map((r) => floatVnd + (r.cumNetCashVnd[r.cumNetCashVnd.length - 1] ?? 0))),
    payments,
  };
}

export function summarize(
  results: readonly WorldSummary[],
  meta: { scenario: Scenario; preset: PriorPreset; seed: number; spread?: Spread },
  cfg: DraftConfig,
): McSummary {
  const tickets = results.map((r) => r.paidTickets);
  const contrib = results.map((r) => r.contributionBeforeFixedVnd);
  const nets = results.map((r) => r.netProfitVnd);
  const hasCosts = nets.length > 0 && nets.every((x) => x !== null);
  const days = results[0]?.cumTickets.length ?? 0;
  const boothDemand = {} as Record<MerchItem, number[]>;
  for (const item of MERCH_ITEMS) boothDemand[item] = results.map((r) => r.merch[item].boothDemand);
  const med = medoidIndex(results);
  const intentPaidCurve = [0, 1, 2, 3].map((bucket) => {
    const bands = bandsOf(results, days, (r, d) => r.intentPaidCum[bucket]?.[d] ?? 0);
    const avg: number[] = [];
    for (let d = 0; d < days; d++) avg.push(mean(results.map((r) => r.intentPaidCum[bucket]?.[d] ?? 0)));
    return { ...bands, mean: avg };
  });
  return {
    runs: results.length,
    seed: meta.seed,
    scenario: meta.scenario,
    preset: meta.preset,
    spread: meta.spread ?? 'point',
    paidTickets: q3(tickets),
    meanTickets: mean(tickets),
    crowdSize: q3(results.map((r) => r.crowdSize)),
    contributionVnd: q3(contrib),
    netProfitVnd: hasCosts ? q3(nets as number[]) : null,
    breakEvenOdds: hasCosts ? (nets as number[]).filter((x) => x >= 0).length / nets.length : null,
    waitlist: q3(results.map((r) => r.waitlist)),
    partyRatio: q3(results.map((r) => r.partyRatio)),
    curve: bandsOf(results, days, (r, d) => r.cumTickets[d] ?? 0),
    cashCurve: bandsOf(results, days, (r, d) => r.cumCashVnd[d] ?? 0),
    netCashCurve: bandsOf(results, days + (days > 0 ? 1 : 0), (r, d) => r.cumNetCashVnd[d] ?? 0),
    preLaunchNetVnd: q3(results.map(result => result.preLaunchNetVnd)).p50,
    runway: runwayOf(results, cfg),
    intentPaidCurve,
    launchVisitors: q3(results.map((r) => r.launchVisitors)),
    coupling: results[0]?.coupling ?? null,
    medoidRun: med,
    boothDemand,
    mix: {
      pinned: q3(results.map((r) => r.pinnedBuyers)),
      wave1: q3(results.map((r) => r.wave1Buyers)),
      cold: q3(results.map((r) => r.coldBuyers)),
      partner: q3(results.map((r) => r.partnerJoins)),
      referral: q3(results.map((r) => r.referralParties)),
      door: q3(results.map((r) => r.doorBuyers)),
    },
    soldOutShare: results.filter((r) => r.paidTickets >= r.sellableCap).length / Math.max(1, results.length),
    salesDays: days,
  };
}

/** Index (run number) of the world closest to the median on tickets, then on money. */
export function medoidIndex(results: readonly WorldSummary[]): number {
  if (results.length === 0) return 0;
  const t = q3(results.map((r) => r.paidTickets)).p50;
  const c = q3(results.map((r) => r.contributionBeforeFixedVnd)).p50;
  const ct = Math.max(1, Math.abs(c));
  let best = 0;
  let bestScore = Infinity;
  results.forEach((r, k) => {
    const score = Math.abs(r.paidTickets - t) / Math.max(1, t) + (0.25 * Math.abs(r.contributionBeforeFixedVnd - c)) / ct;
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  });
  return best;
}

const metaOf = (base: Omit<RunSpec, 'runIndices'>) => ({ scenario: base.scenario, preset: base.preset, seed: base.masterSeed, spread: base.spread });

export async function runMonteCarlo(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  runs: number,
): Promise<{ summary: McSummary; results: WorldSummary[] }> {
  const results = await exec({ ...base, runIndices: Array.from({ length: runs }, (_, r) => r) });
  return { summary: summarize(results, metaOf(base), base.cfg), results };
}

/* ------------------------------------------------------------------ levers */

export type Lever = {
  id: string;
  label: { en: string; vi: string };
  /**
   * A lever changes settings, or pins a guess for the comparison. It cannot
   * grow a pool past the largest scenario value: the roster stops there.
   */
  apply: (cfg: DraftConfig, overrides: Partial<Record<KnobId, number>>) => { cfg: DraftConfig; overrides: Partial<Record<KnobId, number>> };
};

const setBeats = (cfg: DraftConfig, ids: string[], enabled: boolean): DraftConfig => {
  const c = clone(cfg);
  c.beats = c.beats.map((b) => (ids.includes(b.id) ? { ...b, enabled } : b));
  return c;
};

const shiftIso = (iso: string, days: number): string => isoFromIndex(days, iso);

export function defaultLevers(cfg: DraftConfig): Lever[] {
  const otherVenue: VenueId = cfg.venue === 'hub' ? 'dai_nam' : 'hub';
  const otherDate: ShowDateId = cfg.showDate === '2027-04-11' ? '2027-04-04' : '2027-04-11';
  const edit = (fn: (x: DraftConfig) => void): Lever['apply'] => (c, o) => {
    const x = clone(c);
    fn(x);
    return { cfg: x, overrides: o };
  };
  return [
    {
      id: 'partners_on',
      label: { en: 'Partner pages (YRSKVN etc.) post at launch', vi: 'Fanpage đối tác đăng bài lúc mở bán' },
      apply: (c, o) => ({ cfg: setBeats(c, ['partner_push'], true), overrides: { ...o, partnerActivation: 1.0 } }),
    },
    {
      id: 'no_guest_bands',
      label: { en: 'No guest-band reveals', vi: 'Không có band khách' },
      apply: (c, o) => ({ cfg: setBeats(c, ['guest_band_1', 'white_day_band_2'], false), overrides: o }),
    },
    {
      id: 'no_color_fiesta',
      label: { en: 'Skip Color Fiesta flyers', vi: 'Bỏ phát tờ rơi Color Fiesta' },
      apply: (c, o) => ({ cfg: setBeats(c, ['color_fiesta'], false), overrides: o }),
    },
    {
      id: 'tiktok_push',
      label: { en: 'Extra TikTok reels after students return', vi: 'Thêm reels TikTok khi sinh viên quay lại' },
      apply: (c, o) => ({ cfg: setBeats(c, ['tiktok_push'], true), overrides: o }),
    },
    {
      id: 'launch_week_later',
      label: { en: 'Open sales one week later', vi: 'Mở bán muộn hơn một tuần' },
      apply: edit((x) => {
        x.launchDate = shiftIso(x.launchDate, 7);
      }),
    },
    {
      id: 'launch_week_earlier',
      label: { en: 'Open sales one week earlier', vi: 'Mở bán sớm hơn một tuần' },
      apply: edit((x) => {
        x.launchDate = shiftIso(x.launchDate, -7);
      }),
    },
    {
      id: 'eb_one_week',
      label: { en: 'Early Bird ends after 7 days', vi: 'Early Bird kết thúc sau 7 ngày' },
      apply: edit((x) => {
        x.ebDays = 7;
      }),
    },
    {
      id: 'eb_half',
      label: { en: 'Half as many Early Bird tickets', vi: 'Giảm một nửa vé Early Bird' },
      apply: edit((x) => {
        x.ebCap = Math.round(x.ebCap / 2);
      }),
    },
    {
      id: 'no_vip',
      label: { en: 'No VIP pack', vi: 'Không bán gói VIP' },
      apply: edit((x) => {
        x.vipCap = 0;
      }),
    },
    {
      id: 'pair_promo',
      label: { en: '10% off a pair on Valentine / White Day', vi: 'Giảm 10% vé đôi dịp Valentine / White Day' },
      apply: edit((x) => {
        x.prices.pairDiscountPct = 10;
      }),
    },
    {
      id: 'price_up',
      label: { en: 'Standard and late +25k', vi: 'Standard và giá sau +25k' },
      apply: edit((x) => {
        x.prices.standardK += 25;
        x.prices.lateK += 25;
      }),
    },
    {
      id: 'price_down',
      label: { en: 'Standard and late -25k', vi: 'Standard và giá sau -25k' },
      apply: edit((x) => {
        x.prices.standardK = Math.max(50, x.prices.standardK - 25);
        x.prices.lateK = Math.max(50, x.prices.lateK - 25);
      }),
    },
    {
      id: 'switch_date',
      label: { en: `Show on ${otherDate.slice(8)}/04 instead`, vi: `Diễn ngày ${otherDate.slice(8)}/04` },
      apply: edit((x) => {
        x.showDate = otherDate;
      }),
    },
    {
      id: 'switch_venue',
      label: { en: `Move to ${cfg.venues[otherVenue].label}`, vi: `Chuyển sang ${cfg.venues[otherVenue].label}` },
      apply: edit((x) => {
        x.venue = otherVenue;
      }),
    },
    {
      id: 'tee_booth_too',
      label: { en: 'Sell tees at the booth too', vi: 'Bán áo cả ở quầy' },
      apply: edit((x) => {
        x.merch.tshirt.mode = 'both';
        x.merch.tshirt.boothStock = Math.max(x.merch.tshirt.boothStock, 30);
      }),
    },
  ];
}

export type LeverResult = {
  id: string;
  label: { en: string; vi: string };
  /** Average change across the paired worlds (same people, same luck, one setting changed). */
  dTickets: number;
  dContributionVnd: number;
  dNetVnd: number | null;
  /** Change in ticket cash banked by the end of the first week on sale. */
  dWeek1CashVnd: number;
  /** Change in the lowest point of the cash position. */
  dLowestCashVnd: number;
  /** Share of paired runs where the lever sold more tickets. */
  winShare: number;
  /** The change moves venue and only one of the two venues has bills of its own: the cash deltas are not like for like. */
  venueBillGap: boolean;
};

const settled = (r: WorldSummary): number => r.cumNetCashVnd[r.cumNetCashVnd.length - 1] ?? 0;

export async function runTornado(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  levers: readonly Lever[],
  runs: number,
  onProgress?: (done: number, total: number) => void,
): Promise<{ baseline: McSummary; levers: LeverResult[] }> {
  const idx = Array.from({ length: runs }, (_, r) => r);
  const baseRes = await exec({ ...base, runIndices: idx });
  const baseline = summarize(baseRes, metaOf(base), base.cfg);
  const out: LeverResult[] = [];
  let done = 0;
  for (const lever of levers) {
    const { cfg, overrides } = lever.apply(base.cfg, base.overrides);
    const res = await exec({ ...base, cfg, overrides, popCfg: base.popCfg, runIndices: idx });
    const dT = res.map((r, k) => r.paidTickets - (baseRes[k]?.paidTickets ?? 0));
    const netOk = res.every((r) => r.netProfitVnd !== null) && baseRes.every((r) => r.netProfitVnd !== null);
    out.push({
      id: lever.id,
      label: lever.label,
      dTickets: mean(dT),
      dContributionVnd: mean(res.map((r, k) => r.contributionBeforeFixedVnd - (baseRes[k]?.contributionBeforeFixedVnd ?? 0))),
      dNetVnd: netOk ? mean(res.map((r, k) => settled(r) - settled(baseRes[k] ?? r))) : null,
      dWeek1CashVnd: mean(res.map((r, k) => (r.cumCashVnd[6] ?? 0) - (baseRes[k]?.cumCashVnd[6] ?? 0))),
      dLowestCashVnd: mean(res.map((r, k) => r.minNetCashVnd - (baseRes[k]?.minNetCashVnd ?? 0))),
      winShare: dT.filter((x) => x > 0).length / Math.max(1, dT.length),
      venueBillGap: venueBillGap(base.cfg, cfg),
    });
    onProgress?.(++done, levers.length);
  }
  out.sort((a, b) => Math.abs(b.dTickets) - Math.abs(a.dTickets));
  return { baseline, levers: out };
}

/* ----------------------------------------------------------- guess ranking */

export type GuessSwing = {
  id: KnobId;
  tag: SourceTag;
  label: string;
  /** The guess at its cautious and its good value. */
  lowValue: number;
  highValue: number;
  /** Average tickets, money in, and lowest cash position (float left out, as in every world output) with only this guess moved. */
  ticketsLow: number;
  ticketsHigh: number;
  cashInLowVnd: number;
  cashInHighVnd: number;
  lowestCashLowVnd: number;
  lowestCashHighVnd: number;
};

/**
 * Which guesses the answer hangs on: each one alone is set to its cautious
 * value, then its good value, on the same worlds. The biggest swings are the
 * numbers most worth measuring.
 */
export async function runGuessRanking(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  runs: number,
  onProgress?: (done: number, total: number) => void,
): Promise<GuessSwing[]> {
  const idx = Array.from({ length: runs }, (_, r) => r);
  const point = { ...base, spread: 'point' as const };
  const ids = variedKnobs(base.preset, { ...base.cfg.knobOverrides, ...base.overrides });
  const out: GuessSwing[] = [];
  let done = 0;
  const moneyIn = (r: WorldSummary) => r.cumInflowVnd[r.cumInflowVnd.length - 1] ?? 0;
  for (const id of ids) {
    const def = KNOBS.find((k) => k.id === id);
    if (!def) continue;
    const lowValue = knobValue(def, 'worst', base.preset);
    const highValue = knobValue(def, 'hyper', base.preset);
    const lo = await exec({ ...point, overrides: { ...base.overrides, [id]: lowValue }, runIndices: idx });
    const hi = await exec({ ...point, overrides: { ...base.overrides, [id]: highValue }, runIndices: idx });
    out.push({
      id,
      tag: def.tag,
      label: def.label,
      lowValue,
      highValue,
      ticketsLow: mean(lo.map((r) => r.paidTickets)),
      ticketsHigh: mean(hi.map((r) => r.paidTickets)),
      cashInLowVnd: mean(lo.map(moneyIn)),
      cashInHighVnd: mean(hi.map(moneyIn)),
      lowestCashLowVnd: mean(lo.map((r) => r.minNetCashVnd)),
      lowestCashHighVnd: mean(hi.map((r) => r.minNetCashVnd)),
    });
    onProgress?.(++done, ids.length);
  }
  out.sort((a, b) => Math.abs(b.ticketsHigh - b.ticketsLow) - Math.abs(a.ticketsHigh - a.ticketsLow));
  return out;
}

/* ------------------------------------------------------------- decision lab */

export type SetupOption = { venue: VenueId; showDate: ShowDateId; priceShiftK: number };
export type SetupResult = SetupOption & {
  tickets: Quantiles;
  contributionVnd: Quantiles;
  netVnd: Quantiles | null;
  breakEvenOdds: number | null;
  /** Lowest point of the balance (float included) and the chance it dips below zero. */
  lowestBalanceVnd: Quantiles;
  shortOdds: number;
  soldOutShare: number;
  waitlist: number;
  /** This row is at another venue and only one of the two venues has bills of its own: its cash columns are not like for like. */
  venueBillGap: boolean;
};

export function defaultSetups(cfg: DraftConfig): SetupOption[] {
  const out: SetupOption[] = [];
  for (const venue of ['hub', 'dai_nam'] as const) for (const showDate of SHOW_DATES) out.push({ venue, showDate, priceShiftK: 0 });
  for (const shift of [-25, 25, 50]) out.push({ venue: cfg.venue, showDate: cfg.showDate, priceShiftK: shift });
  return out;
}

export async function runDecisionLab(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  options: readonly SetupOption[],
  runs: number,
  onProgress?: (done: number, total: number) => void,
): Promise<SetupResult[]> {
  const idx = Array.from({ length: runs }, (_, r) => r);
  const out: SetupResult[] = [];
  let done = 0;
  for (const opt of options) {
    const cfg = clone(base.cfg);
    cfg.venue = opt.venue;
    cfg.showDate = opt.showDate;
    cfg.prices.standardK += opt.priceShiftK;
    cfg.prices.lateK += opt.priceShiftK;
    cfg.prices.doorK += opt.priceShiftK;
    const res = await exec({ ...base, cfg, runIndices: idx });
    const s = summarize(res, metaOf(base), cfg);
    out.push({
      ...opt,
      tickets: s.paidTickets,
      contributionVnd: s.contributionVnd,
      netVnd: s.netProfitVnd,
      breakEvenOdds: s.breakEvenOdds,
      lowestBalanceVnd: s.runway.lowestBalance,
      shortOdds: s.runway.shortOdds,
      soldOutShare: s.soldOutShare,
      waitlist: s.waitlist.p50,
      venueBillGap: venueBillGap(base.cfg, cfg),
    });
    onProgress?.(++done, options.length);
  }
  return out;
}

/* ------------------------------------------------------------ merch booth */

export type SweetSpot = {
  item: MerchItem;
  /** Box count that maximises expected booth profit (newsvendor critical ratio, no resale of leftovers). */
  bestStock: number;
  criticalRatio: number;
  expectedProfitAtBestVnd: number;
  expectedProfitAtCurrentVnd: number;
  fillRateAtBest: number;
  demand: Quantiles;
};

export function sweetSpot(item: MerchItem, demand: readonly number[], priceK: number, costK: number, currentStock: number): SweetSpot {
  const sorted = [...demand].sort((a, b) => a - b);
  const cr = priceK > 0 ? Math.max(0, Math.min(1, (priceK - costK) / priceK)) : 0;
  const best = Math.max(0, Math.ceil(quantile(sorted, cr)));
  const profit = (q: number) => {
    if (sorted.length === 0) return -q * costK * 1000;
    const sold = sorted.reduce((a, d) => a + Math.min(d, q), 0) / sorted.length;
    return (sold * priceK - q * costK) * 1000;
  };
  const fill = (q: number) => {
    const dem = sorted.reduce((a, d) => a + d, 0);
    return dem > 0 ? sorted.reduce((a, d) => a + Math.min(d, q), 0) / dem : 1;
  };
  return {
    item,
    bestStock: best,
    criticalRatio: cr,
    expectedProfitAtBestVnd: profit(best),
    expectedProfitAtCurrentVnd: profit(currentStock),
    fillRateAtBest: fill(best),
    demand: q3(sorted),
  };
}
