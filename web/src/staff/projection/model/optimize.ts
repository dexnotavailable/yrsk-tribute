/*
  Many worlds at once: P10 / P50 / P90 ranges, the "what moves the needle"
  comparison, the best-setup grid and the booth box-count calculator.

  Run r of a batch always uses the same people, the same per-person coin flips
  and the same big-picture draw (reach, conversion, rain...) whatever the
  settings. Comparing two settings therefore compares like with like.
*/
import { buildPopulation, type Population } from './agents';
import { resolveParams } from './priors';
import { hash32 } from './rng';
import { NEUTRAL_MACRO, macroFor, runWorld } from './step';
import {
  MERCH_ITEMS,
  SHOW_DATES,
  type DraftConfig,
  type KnobId,
  type McSummary,
  type MerchItem,
  type PinnedSurvey,
  type PriorPreset,
  type Quantiles,
  type Scenario,
  type ShowDateId,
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
};

export type Executor = (spec: RunSpec) => Promise<WorldSummary[]>;

const popCache = new Map<string, Population>();

function popKey(spec: RunSpec): string {
  let h = spec.pinned.length;
  for (const r of spec.pinned) h = (Math.imul(h, 31) + r.ord * 7 + Math.round(r.trustW * 100)) | 0;
  return JSON.stringify([
    spec.scenario,
    spec.preset,
    spec.popCfg.knobOverrides,
    spec.popCfg.poolSize,
    spec.popCfg.prices.standardK,
    spec.popCfg.showDate,
    spec.popCfg.launchDate,
    h,
    spec.masterSeed,
  ]);
}

export function populationFor(spec: RunSpec): Population {
  const key = popKey(spec);
  const hit = popCache.get(key);
  if (hit) return hit;
  // People are built from the batch's base settings only, so a lever never reshuffles the crowd.
  const params = resolveParams(spec.scenario, spec.preset, spec.popCfg.knobOverrides);
  const pop = buildPopulation(spec.popCfg, params, spec.scenario, spec.pinned, spec.masterSeed);
  calibrateCoupling(pop, spec.popCfg, params);
  if (popCache.size > 6) popCache.clear();
  popCache.set(key, pop);
  return pop;
}

/**
 * Pilot runs on this exact crowd (room for everyone, neutral big-picture draw)
 * tune the partner join chance and the referral scale until the realised
 * tickets per group and referral groups per group match their knobs. The rule
 * stays the same; only its strength is tuned.
 */
export function calibrateCoupling(pop: Population, cfg: DraftConfig, params: ReturnType<typeof resolveParams>): { ratio: number; k: number; capped: boolean } {
  const roomy: DraftConfig = JSON.parse(JSON.stringify(cfg)) as DraftConfig;
  roomy.venues[roomy.venue].capacity = 100000;
  let ratio = 0;
  let k = 0;
  for (let iter = 0; iter < 4; iter++) {
    let sold = 0;
    let orig = 0;
    let ref = 0;
    for (let r = 0; r < 3; r++) {
      const s = runWorld(pop, roomy, params, hash32(pop.seed, iter, r, 77) | 0, NEUTRAL_MACRO, false).summary;
      sold += s.paidTickets;
      orig += s.originatingParties;
      ref += s.referralParties;
    }
    ratio = orig ? sold / orig : 1;
    k = orig - ref > 0 ? ref / (orig - ref) : 0;
    if (ratio > 1.005) pop.pJoin = Math.max(0, Math.min(1, pop.pJoin * ((params.partyTarget - 1) / (ratio - 1))));
    else pop.pJoin = Math.min(1, pop.pJoin + 0.2);
    if (k > 0) pop.refBoost = Math.max(0.2, Math.min(6, pop.refBoost * (params.kReferral / k)));
    else pop.refBoost = Math.min(6, pop.refBoost * 1.5);
  }
  return { ratio, k, capped: pop.pJoin >= 1 };
}

export function runSeedFor(masterSeed: number, run: number): number {
  return hash32(masterSeed, run, 0, 99) | 0;
}

/** Synchronous batch: used inside workers and by the Node check script. */
export function runSpecSync(spec: RunSpec): WorldSummary[] {
  const pop = populationFor(spec);
  const params = resolveParams(spec.scenario, spec.preset, { ...spec.cfg.knobOverrides, ...spec.overrides });
  return spec.runIndices.map((r) => {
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

export function summarize(
  results: readonly WorldSummary[],
  meta: { scenario: Scenario; preset: PriorPreset; seed: number },
): McSummary {
  const tickets = results.map((r) => r.paidTickets);
  const contrib = results.map((r) => r.contributionBeforeFixedVnd);
  const nets = results.map((r) => r.netProfitVnd);
  const hasBudget = nets.length > 0 && nets.every((x) => x !== null);
  const days = results[0]?.cumTickets.length ?? 0;
  const curve = { p10: [] as number[], p50: [] as number[], p90: [] as number[] };
  const cash = { p10: [] as number[], p50: [] as number[], p90: [] as number[] };
  for (let d = 0; d < days; d++) {
    const t = q3(results.map((r) => r.cumTickets[d] ?? 0));
    curve.p10.push(t.p10);
    curve.p50.push(t.p50);
    curve.p90.push(t.p90);
    const c = q3(results.map((r) => r.cumCashVnd[d] ?? 0));
    cash.p10.push(c.p10);
    cash.p50.push(c.p50);
    cash.p90.push(c.p90);
  }
  const boothDemand = {} as Record<MerchItem, number[]>;
  for (const item of MERCH_ITEMS) boothDemand[item] = results.map((r) => r.merch[item].boothDemand);
  const med = medoidIndex(results);
  return {
    runs: results.length,
    seed: meta.seed,
    scenario: meta.scenario,
    preset: meta.preset,
    paidTickets: q3(tickets),
    contributionVnd: q3(contrib),
    netProfitVnd: hasBudget ? q3(nets as number[]) : null,
    breakEvenOdds: hasBudget ? (nets as number[]).filter((x) => x >= 0).length / nets.length : null,
    waitlist: q3(results.map((r) => r.waitlist)),
    partyRatio: q3(results.map((r) => r.partyRatio)),
    curve,
    cashCurve: cash,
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

export async function runMonteCarlo(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  runs: number,
): Promise<{ summary: McSummary; results: WorldSummary[] }> {
  const results = await exec({ ...base, runIndices: Array.from({ length: runs }, (_, r) => r) });
  return { summary: summarize(results, { scenario: base.scenario, preset: base.preset, seed: base.masterSeed }), results };
}

/* ------------------------------------------------------------------ levers */

export type Lever = {
  id: string;
  label: { en: string; vi: string };
  apply: (cfg: DraftConfig, overrides: Partial<Record<KnobId, number>>) => { cfg: DraftConfig; overrides: Partial<Record<KnobId, number>> };
};

const clone = (cfg: DraftConfig): DraftConfig => JSON.parse(JSON.stringify(cfg)) as DraftConfig;

const setBeats = (cfg: DraftConfig, ids: string[], enabled: boolean): DraftConfig => {
  const c = clone(cfg);
  c.beats = c.beats.map((b) => (ids.includes(b.id) ? { ...b, enabled } : b));
  return c;
};

export function defaultLevers(cfg: DraftConfig): Lever[] {
  const otherVenue: VenueId = cfg.venue === 'hub' ? 'dai_nam' : 'hub';
  const otherDate: ShowDateId = cfg.showDate === '2027-04-11' ? '2027-04-04' : '2027-04-11';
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
      id: 'eb_half',
      label: { en: 'Half as many Early Bird tickets', vi: 'Giảm một nửa vé Early Bird' },
      apply: (c, o) => {
        const x = clone(c);
        x.ebCap = Math.round(c.ebCap / 2);
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'pair_promo',
      label: { en: '10% off a pair on Valentine / White Day', vi: 'Giảm 10% vé đôi dịp Valentine / White Day' },
      apply: (c, o) => {
        const x = clone(c);
        x.prices.pairDiscountPct = 10;
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'price_up',
      label: { en: 'Standard and late +25k', vi: 'Standard và giá sau +25k' },
      apply: (c, o) => {
        const x = clone(c);
        x.prices.standardK += 25;
        x.prices.lateK += 25;
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'price_down',
      label: { en: 'Standard and late -25k', vi: 'Standard và giá sau -25k' },
      apply: (c, o) => {
        const x = clone(c);
        x.prices.standardK = Math.max(50, x.prices.standardK - 25);
        x.prices.lateK = Math.max(50, x.prices.lateK - 25);
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'switch_date',
      label: { en: `Show on ${otherDate.slice(8)}/04 instead`, vi: `Diễn ngày ${otherDate.slice(8)}/04` },
      apply: (c, o) => {
        const x = clone(c);
        x.showDate = otherDate;
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'switch_venue',
      label: { en: `Move to ${cfg.venues[otherVenue].label}`, vi: `Chuyển sang ${cfg.venues[otherVenue].label}` },
      apply: (c, o) => {
        const x = clone(c);
        x.venue = otherVenue;
        return { cfg: x, overrides: o };
      },
    },
    {
      id: 'tee_booth_too',
      label: { en: 'Sell tees at the booth too', vi: 'Bán áo cả ở quầy' },
      apply: (c, o) => {
        const x = clone(c);
        x.merch.tshirt.mode = 'both';
        x.merch.tshirt.boothStock = Math.max(x.merch.tshirt.boothStock, 30);
        return { cfg: x, overrides: o };
      },
    },
  ];
}

export type LeverResult = {
  id: string;
  label: { en: string; vi: string };
  dTickets: number;
  dContributionVnd: number;
  dNetVnd: number | null;
  /** Share of paired runs where the lever sold more tickets. */
  winShare: number;
};

export async function runTornado(
  exec: Executor,
  base: Omit<RunSpec, 'runIndices'>,
  levers: readonly Lever[],
  runs: number,
): Promise<{ baseline: McSummary; levers: LeverResult[] }> {
  const idx = Array.from({ length: runs }, (_, r) => r);
  const baseRes = await exec({ ...base, runIndices: idx });
  const baseline = summarize(baseRes, { scenario: base.scenario, preset: base.preset, seed: base.masterSeed });
  const out: LeverResult[] = [];
  for (const lever of levers) {
    const { cfg, overrides } = lever.apply(base.cfg, base.overrides);
    const res = await exec({ ...base, cfg, overrides, popCfg: base.popCfg, runIndices: idx });
    const dT = res.map((r, k) => r.paidTickets - (baseRes[k]?.paidTickets ?? 0));
    const dC = res.map((r, k) => r.contributionBeforeFixedVnd - (baseRes[k]?.contributionBeforeFixedVnd ?? 0));
    const nets = res.map((r) => r.netProfitVnd);
    const baseNets = baseRes.map((r) => r.netProfitVnd);
    const netOk = nets.every((x) => x !== null) && baseNets.every((x) => x !== null);
    out.push({
      id: lever.id,
      label: lever.label,
      dTickets: q3(dT).p50,
      dContributionVnd: q3(dC).p50,
      dNetVnd: netOk ? q3(nets.map((x, k) => (x as number) - (baseNets[k] as number))).p50 : null,
      winShare: dT.filter((x) => x > 0).length / Math.max(1, dT.length),
    });
  }
  out.sort((a, b) => Math.abs(b.dTickets) - Math.abs(a.dTickets));
  return { baseline, levers: out };
}

/* ------------------------------------------------------------- decision lab */

export type SetupOption = { venue: VenueId; showDate: ShowDateId; priceShiftK: number };
export type SetupResult = SetupOption & {
  tickets: Quantiles;
  contributionVnd: Quantiles;
  netVnd: Quantiles | null;
  breakEvenOdds: number | null;
  soldOutShare: number;
  waitlist: number;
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
    const s = summarize(res, { scenario: base.scenario, preset: base.preset, seed: base.masterSeed });
    out.push({
      ...opt,
      tickets: s.paidTickets,
      contributionVnd: s.contributionVnd,
      netVnd: s.netProfitVnd,
      breakEvenOdds: s.breakEvenOdds,
      soldOutShare: s.soldOutShare,
      waitlist: s.waitlist.p50,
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
