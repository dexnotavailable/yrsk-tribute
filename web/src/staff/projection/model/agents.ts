/*
  Builds the simulated audience: one entry per person, stored as flat typed
  arrays (struct of arrays) so 50,000 people fit in a few MB.

  Order in the arrays: real Wave 2 answers first (each one a person, pinned to
  its own buckets), then Wave 1-only fans, then everyone else by segment.
  People who never answered copy the date, venue, merch and price answers of a
  random real respondent (weighted by answer quality), so the joint pattern of
  answers comes from data instead of independent guesses.
*/
import { SUBSCRIBE, VIP_CEILING_K, WAVE1, WAVE2_FALLBACK, WTP_BUCKETS } from './priors';
import { wave2Rate } from './pricing';
import { S, hash32, u01 } from './rng';
import {
  INTENT_COLD,
  INTENT_REMOTE,
  MERCH_ITEMS,
  SEG_BANDS,
  SEG_CASUAL,
  SEG_CORE,
  type Coupling,
  type DraftConfig,
  type Params,
  type PinnedSurvey,
} from './types';

/** Reference ticket for the visitor conversion knobs: "converts at a 200k ticket". */
export const REF_PRICE_K = 200;

export type Population = {
  n: number;
  seed: number;
  seg: Uint8Array;
  age: Uint8Array;
  /** Home area index (AREAS). */
  area: Uint8Array;
  /** Every area the person picked, as bits of AREAS (survey answers can be multi). */
  areaMask: Uint8Array;
  intent: Uint8Array;
  /** 0 none, 1 Wave 1 "yes", 2 Wave 1 "hesitating". */
  wave1: Uint8Array;
  pinnedOrd: Int32Array;
  trustW: Float32Array;
  couponPct: Uint8Array;
  /** 0 hanoi, 1 travel, 2 unsure, 3 remote. */
  loc: Uint8Array;
  wtpK: Float32Array;
  vipCeilK: Float32Array;
  fandom: Float32Array;
  firstTimer: Uint8Array;
  dates: Uint8Array;
  /** 0 seated, 1 standing, 2 either, 3 unknown. */
  vibe: Uint8Array;
  /** 0 afternoon, 1 evening, 2 either, 3 unknown. */
  slot: Uint8Array;
  merchWish: Uint8Array;
  bundle: Uint8Array;
  /** 0 solo, 1 with someone, 2 unknown. */
  group: Uint8Array;
  channels: Uint8Array;
  dyad: Int32Array;
  surveyDay: Int16Array;
  /** Subscriber lists per channel. */
  subscribers: Int32Array[];
  segStart: number[];
  segEnd: number[];
  pinnedCount: number;
  wave1Count: number;
  /** Mean acceptance at the 200k reference ticket, per segment (normalises the conversion knobs). */
  accRef: number[];
  /** Mean acceptance at the standard price over everyone (normalises referral attempts). */
  refAcc: number;
  /** Partner join chance, calibrated to the tickets-per-group target. */
  pJoin: number;
  /** Scale on referral attempts so realised referral groups per group match the knob. */
  refBoost: number;
  /** Mean of the merch wish factor, so attach rate means what it says. */
  meanWishF: number;
  sources: { pinned: number; wave1: number; cold: number };
  /** Partner-page-only fans sit at the end of the core block: [partnerOnlyStart, segEnd[0]). */
  partnerOnlyStart: number;
  /** Signed-in, non-remote survey row. The pinned API does not expose clean status. */
  matchable: Uint8Array;
  /**
   * A fixed uniform draw per person. The roster holds the largest crowd any
   * guess allows; a world switches on the people whose rank is under the share
   * its own pool guesses ask for, so a smaller pool is a subset of a larger one.
   */
  rank: Float32Array;
  /** For "150k or less" answers: the draw that splits under / over 150k (2 = not that answer). */
  u150: Float32Array;
  /** The price limit on the other side of that split, so a run can move the split without rebuilding. */
  wtpAltK: Float32Array;
  /** What the roster was built with, so a run can move these guesses without rebuilding. */
  built: {
    /** Roster size per crowd; the core figure leaves out partner-only fans. */
    sizes: number[];
    coldCore: number;
    w1: number;
    partnerOnly: number;
    partyTarget: number;
    wtpDeflator: number;
    below150: number;
    softK: number;
    stdK: number;
  };
  /** How the friend and referral strengths landed against their targets (set by the pilot runs). */
  coupling: Coupling | null;
};

const AREA_KEYS = ['tay_ho', 'central', 'cau_giay', 'other'];
const DATE_KEYS = ['2027-04-03', '2027-04-04', '2027-04-10', '2027-04-11'];
const VIBE_KEYS = ['seated_theater', 'standing_livehouse', 'either'];
const SLOT_KEYS = ['afternoon', 'evening', 'either'];
const INTENT_KEYS = ['first_week', 'closer_to_date', 'depends', 'just_looking'];
const BUNDLE_KEYS = ['standard_only', '400k_600k', '800k_1000k', '1200k_1500k', 'depends'];
const PRICE_KEYS = ['150k', '200k', '250k', '350k', '450k_plus'];
/** Survey merch keys in MERCH_ITEMS order ("lightstick" was asked as lightstick / wristband). */
const MERCH_KEYS = ['charm', 'tshirt', 'lightstick', 'postcard', 'tote'];

export function acceptance(wtpK: number, priceK: number, softK: number): number {
  return 1 / (1 + Math.exp(-(wtpK - priceK) / Math.max(1, softK)));
}

function maskOf(values: readonly string[], keys: readonly string[]): number {
  let m = 0;
  for (const v of values) {
    const i = keys.indexOf(v);
    if (i >= 0) m |= 1 << i;
  }
  return m;
}

function idx(value: string | null, keys: readonly string[], fallback: number): number {
  if (value === null) return fallback;
  const i = keys.indexOf(value);
  return i >= 0 ? i : fallback;
}

/** Ceiling inside a price button's range; the lowest button is left-censored. */
export function sampleWtp(bucket: number, below150: number, u1: number, u2: number): number {
  const key = PRICE_KEYS[bucket] ?? '200k';
  const b = WTP_BUCKETS[key] ?? { lo: 200, hi: 250 };
  let lo = b.lo;
  let hi = b.hi;
  if (key === '150k') {
    if (u1 < below150) {
      lo = 90;
      hi = 150;
    } else {
      lo = 150;
      hi = 200;
    }
  }
  if (key === '450k_plus') return 450 * Math.exp(Math.abs(Math.log(1 - u2 * 0.999)) * 0.25);
  return Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * u2);
}

/** Sizes of the five crowds for one set of guesses. Partner-page-only fans are extra, on top of the core. */
export function segmentSizes(cfg: DraftConfig, params: Params, minCore: number): number[] {
  const base = [params.poolCore, params.poolAdj, params.poolJcult, params.poolBands, params.poolCasual].map((x) =>
    Math.max(0, Math.round(x)),
  );
  const target = cfg.poolSize ?? null;
  const sum = base.reduce((a, b) => a + b, 0) || 1;
  const scaled = target ? base.map((x) => Math.round((x * target) / sum)) : base;
  scaled[SEG_CORE] = Math.max(scaled[SEG_CORE] ?? 0, minCore);
  return scaled;
}

/** Wave 1-only fans for one set of guesses (aggregate count; x 0.85 for being in Hanoi). */
export function wave1OnlyCount(params: Params): number {
  return Math.max(0, Math.round(WAVE1.n * (1 - params.w1Overlap) * 0.85));
}

/** How many people the roster must hold. */
export type RosterCaps = { coldCore: number; w1: number; partnerOnly: number; others: number[] };

/** The largest crowd any of the given sets of guesses asks for, part by part. */
export function rosterCaps(cfg: DraftConfig, paramSets: readonly Params[], pinnedCount: number): RosterCaps {
  const caps: RosterCaps = { coldCore: 1, w1: 0, partnerOnly: 0, others: [0, 0, 0, 0] };
  for (const ps of paramSets) {
    const w1 = wave1OnlyCount(ps);
    const sizes = segmentSizes(cfg, ps, pinnedCount + w1 + 1);
    caps.w1 = Math.max(caps.w1, w1);
    caps.coldCore = Math.max(caps.coldCore, (sizes[SEG_CORE] ?? 0) - pinnedCount - w1);
    caps.partnerOnly = Math.max(caps.partnerOnly, Math.max(0, Math.round(ps.poolPartnerOnly)));
    for (let s = 1; s < 5; s++) caps.others[s - 1] = Math.max(caps.others[s - 1] ?? 0, sizes[s] ?? 0);
  }
  return caps;
}

type Source = { dates: number; vibe: number; slot: number; group: number; merch: number; bundle: number; price: number; areaMask: number };

function fallbackSource(seed: number, i: number): Source {
  const u = (s: number) => u01(seed, i, 7, s);
  const priceW = Object.values(WAVE2_FALLBACK.priceCeiling);
  const tot = priceW.reduce((a, b) => a + b, 0);
  let r = u(1) * tot;
  let price = 0;
  for (let k = 0; k < priceW.length; k++) {
    r -= priceW[k] ?? 0;
    if (r <= 0) {
      price = k;
      break;
    }
  }
  let dates = 0;
  [0.577, 0.607, 0.502, 0.493].forEach((p, k) => (u(10 + k) < p ? (dates |= 1 << k) : 0));
  let merch = 0;
  [0.67, 0.563, 0.544, 0.485, 0.408].forEach((p, k) => (u(20 + k) < p ? (merch |= 1 << k) : 0));
  return {
    dates: dates || 8,
    vibe: u(2) < 0.2 ? 0 : u(2) < 0.54 ? 1 : 2,
    slot: u(3) < 0.15 ? 0 : u(3) < 0.67 ? 1 : 2,
    group: u(4) < 0.378 ? 0 : 1,
    merch,
    bundle: u(5) < 0.284 ? 0 : u(5) < 0.573 ? 1 : u(5) < 0.638 ? 2 : u(5) < 0.663 ? 3 : 4,
    price,
    areaMask: 1 << Math.floor(u(6) * 4),
  };
}

/**
 * `caps` sizes the roster. Left out, the roster is exactly the crowd these
 * guesses describe; the batch runner passes the largest crowd any scenario
 * allows, and each world then switches on its own share (see `rank`).
 */
export function buildPopulation(
  cfg: DraftConfig,
  params: Params,
  pinnedRows: readonly PinnedSurvey[],
  seed: number,
  caps?: RosterCaps,
): Population {
  const pinned = pinnedRows.filter((r) => r.trustW > 0);
  const cap = caps ?? rosterCaps(cfg, [params], pinned.length);
  const w1Count = cap.w1;
  const coldCore = Math.max(1, cap.coldCore);
  const nPartnerOnly = cap.partnerOnly;
  const coreBuilt = pinned.length + w1Count + coldCore;
  const sizes = [coreBuilt + nPartnerOnly, ...cap.others];
  const n = sizes.reduce((a, b) => a + b, 0);

  const pop: Population = {
    n,
    seed,
    seg: new Uint8Array(n),
    age: new Uint8Array(n),
    area: new Uint8Array(n),
    areaMask: new Uint8Array(n),
    intent: new Uint8Array(n).fill(INTENT_COLD),
    wave1: new Uint8Array(n),
    pinnedOrd: new Int32Array(n).fill(-1),
    trustW: new Float32Array(n),
    couponPct: new Uint8Array(n),
    loc: new Uint8Array(n),
    wtpK: new Float32Array(n),
    vipCeilK: new Float32Array(n),
    fandom: new Float32Array(n),
    firstTimer: new Uint8Array(n),
    dates: new Uint8Array(n),
    vibe: new Uint8Array(n).fill(3),
    slot: new Uint8Array(n).fill(3),
    merchWish: new Uint8Array(n),
    bundle: new Uint8Array(n),
    group: new Uint8Array(n).fill(2),
    channels: new Uint8Array(n),
    dyad: new Int32Array(n).fill(-1),
    surveyDay: new Int16Array(n).fill(32767),
    subscribers: [],
    segStart: [],
    segEnd: [],
    pinnedCount: pinned.length,
    wave1Count: w1Count,
    accRef: [0, 0, 0, 0, 0],
    refAcc: 0.6,
    pJoin: 0,
    refBoost: 1,
    meanWishF: 1,
    sources: { pinned: pinned.length, wave1: w1Count, cold: n - pinned.length - w1Count },
    partnerOnlyStart: 0,
    matchable: new Uint8Array(n),
    rank: new Float32Array(n),
    u150: new Float32Array(n).fill(2),
    wtpAltK: new Float32Array(n),
    built: {
      sizes: [coreBuilt, ...cap.others],
      coldCore,
      w1: w1Count,
      partnerOnly: nPartnerOnly,
      partyTarget: params.partyTarget,
      wtpDeflator: params.wtpDeflator,
      below150: params.below150Share,
      softK: params.wtpSoftK,
      stdK: cfg.prices.standardK,
    },
    coupling: null,
  };

  let cursor = 0;
  for (let s = 0; s < 5; s++) {
    pop.segStart.push(cursor);
    cursor += sizes[s] ?? 0;
    pop.segEnd.push(cursor);
    for (let i = pop.segStart[s] ?? 0; i < cursor; i++) pop.seg[i] = s;
  }
  pop.partnerOnlyStart = (pop.segEnd[SEG_CORE] ?? 0) - nPartnerOnly;

  // Bootstrap table: real non-remote answers, weighted by answer quality.
  const sources: Source[] = [];
  const cum: number[] = [];
  let wsum = 0;
  for (const r of pinned) {
    if (r.isRemote) continue;
    sources.push({
      dates: maskOf(r.dates, DATE_KEYS),
      vibe: idx(r.vibe, VIBE_KEYS, 2),
      slot: idx(r.slot, SLOT_KEYS, 2),
      group: r.group === 'solo' ? 0 : 1,
      merch: maskOf(r.merch, MERCH_KEYS),
      bundle: idx(r.bundle, BUNDLE_KEYS, 0),
      price: idx(r.price, PRICE_KEYS, 1),
      areaMask: maskOf(r.area, AREA_KEYS),
    });
    wsum += Math.max(0.05, r.trustW);
    cum.push(wsum);
  }
  const pickSource = (i: number): Source => {
    if (sources.length < 20) return fallbackSource(seed, i);
    const x = u01(seed, i, 0, S.boot) * wsum;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cum[mid] ?? 0) < x) lo = mid + 1;
      else hi = mid;
    }
    return sources[lo] ?? fallbackSource(seed, i);
  };

  const ageCum = [WAVE1.age['<18'], WAVE1.age['<18'] + WAVE1.age['18-25'], 100 - WAVE1.age['31+'], 100];
  const drawAge = (i: number, seg: number): number => {
    const u = u01(seed, i, 0, S.age) * 100;
    if (seg === SEG_CASUAL) return u < 8 ? 0 : u < 98 ? 1 : 2;
    if (seg === SEG_BANDS) return u < 10 ? 0 : u < 75 ? 1 : u < 93 ? 2 : 3;
    return u < (ageCum[0] ?? 15.8) ? 0 : u < (ageCum[1] ?? 91.5) ? 1 : u < (ageCum[2] ?? 98.8) ? 2 : 3;
  };
  const AGE_WTP = [0.9, 1.0, 1.15, 1.1];
  const firstAreaBit = (mask: number) => (mask & 1 ? 0 : mask & 2 ? 1 : mask & 4 ? 2 : mask & 8 ? 3 : 1);

  const setWallet = (i: number, priceBucket: number) => {
    const u1 = u01(seed, i, 0, S.wtpBucket);
    const u2 = u01(seed, i, 0, S.wtpInside);
    const scale = (AGE_WTP[pop.age[i]!] ?? 1) * params.wtpDeflator;
    pop.wtpK[i] = sampleWtp(priceBucket, params.below150Share, u1, u2) * scale;
    if (PRICE_KEYS[priceBucket] === '150k') {
      // Keep the limit from the other side of the under / over 150k split too.
      pop.u150[i] = u1;
      pop.wtpAltK[i] = sampleWtp(priceBucket, u1 < params.below150Share ? 0 : 1, u1, u2) * scale;
    }
    pop.vipCeilK[i] = (VIP_CEILING_K[BUNDLE_KEYS[pop.bundle[i]!] ?? 'standard_only'] ?? 0) * params.wtpDeflator;
    pop.rank[i] = u01(seed, i, 0, S.poolRank);
  };

  // 1. Real Wave 2 answers.
  let i = 0;
  for (const r of pinned) {
    pop.seg[i] = SEG_CORE;
    pop.pinnedOrd[i] = r.ord;
    pop.trustW[i] = Math.max(0, Math.min(1, r.trustW));
    pop.couponPct[i] = r.isAuth ? wave2Rate(r.couponPct) : 0;
    pop.loc[i] = r.isRemote ? 3 : r.loc === 'travel' ? 1 : r.loc === 'unsure' ? 2 : 0;
    pop.intent[i] = r.isRemote ? INTENT_REMOTE : idx(r.intent, INTENT_KEYS, 2);
    pop.areaMask[i] = maskOf(r.area, AREA_KEYS);
    pop.area[i] = pop.loc[i] === 1 ? 4 : firstAreaBit(pop.areaMask[i]!);
    pop.dates[i] = maskOf(r.dates, DATE_KEYS);
    pop.vibe[i] = idx(r.vibe, VIBE_KEYS, 3);
    pop.slot[i] = idx(r.slot, SLOT_KEYS, 3);
    pop.merchWish[i] = maskOf(r.merch, MERCH_KEYS);
    pop.bundle[i] = idx(r.bundle, BUNDLE_KEYS, 0);
    pop.group[i] = r.group === null ? 2 : r.group === 'solo' ? 0 : 1;
    pop.age[i] = drawAge(i, SEG_CORE);
    pop.fandom[i] = 0.75 + 0.25 * u01(seed, i, 0, S.fandom);
    pop.firstTimer[i] = u01(seed, i, 0, S.firstTimer) * 100 < WAVE1.firstTimerPct ? 1 : 0;
    pop.surveyDay[i] = surveyDayIndex(r.day, cfg.launchDate);
    pop.matchable[i] = !r.isRemote && r.isAuth ? 1 : 0;
    setWallet(i, idx(r.price, PRICE_KEYS, 1));
    i++;
  }

  // 2. Wave 1-only fans (no Wave 2 row): aggregate shares only.
  const w1Days = [-42, -41, -40, -39, -37, -35, -34, -32];
  for (let k = 0; k < w1Count; k++, i++) {
    const u = u01(seed, i, 0, S.segment);
    const yesShare = WAVE1.register.yes / (WAVE1.register.yes + WAVE1.register.hesitating);
    pop.seg[i] = SEG_CORE;
    pop.wave1[i] = u < yesShare ? 1 : 2;
    pop.intent[i] = pop.wave1[i] === 1 ? 1 : 2;
    pop.trustW[i] = 1;
    const src = pickSource(i);
    applySource(pop, i, src);
    pop.group[i] = 2;
    pop.age[i] = drawAge(i, SEG_CORE);
    pop.area[i] = firstAreaBit(pop.areaMask[i]!);
    pop.fandom[i] = 0.6 + 0.35 * u01(seed, i, 0, S.fandom);
    pop.firstTimer[i] = u01(seed, i, 0, S.firstTimer) * 100 < WAVE1.firstTimerPct ? 1 : 0;
    const dayU = u01(seed, i, 0, S.pinnedAge);
    pop.surveyDay[i] = (w1Days[dayU < 0.62 ? 0 : dayU < 0.87 ? 1 : dayU < 0.92 ? 2 : Math.min(7, 3 + Math.floor((dayU - 0.92) * 60))] ?? -42) + dayIndexOffset(cfg.launchDate);
    setWallet(i, src.price);
  }

  // 3. Everyone else.
  for (; i < n; i++) {
    const seg = pop.seg[i]!;
    const src = pickSource(i);
    applySource(pop, i, src);
    pop.age[i] = drawAge(i, seg);
    const travelling = u01(seed, i, 0, S.area) < 0.067;
    pop.loc[i] = travelling ? 1 : 0;
    pop.area[i] = travelling ? 4 : firstAreaBit(pop.areaMask[i]!);
    const fandomBase = [0.7, 0.3, 0.4, 0.25, 0.15][seg] ?? 0.2;
    pop.fandom[i] = Math.min(1, fandomBase + 0.3 * u01(seed, i, 0, S.fandom));
    pop.firstTimer[i] = u01(seed, i, 0, S.firstTimer) * 100 < WAVE1.firstTimerPct ? 1 : 0;
    let price = src.price;
    if (seg === SEG_CASUAL && u01(seed, i, 1, S.wtpBucket) < 0.3) price = Math.max(0, price - 1);
    setWallet(i, price);
  }

  // Channels.
  const lists: number[][] = [[], [], [], [], [], [], [], []];
  for (let a = 0; a < n; a++) {
    let mask = 0;
    const row = SUBSCRIBE[pop.seg[a]!] ?? SUBSCRIBE[0]!;
    // Partner-page-only fans follow nothing of ours: only a partner post reaches them.
    if (a >= pop.partnerOnlyStart && a < (pop.segEnd[SEG_CORE] ?? 0)) mask = 1 << 4;
    else for (let c = 0; c < 7; c++) if (u01(seed, a, c, S.channels) < (row[c] ?? 0)) mask |= 1 << c;
    if (pop.pinnedOrd[a]! >= 0 || pop.wave1[a]! > 0) mask |= 1 << 7;
    pop.channels[a] = mask;
    for (let c = 0; c < 8; c++) if (mask & (1 << c)) lists[c]!.push(a);
  }
  pop.subscribers = lists.map((l) => Int32Array.from(l));

  linkPartners(pop, params, seed);
  calibrate(pop, cfg, params);
  return pop;
}

function dayIndexOffset(launchIso: string): number {
  // Wave 1 days are relative to 9 Jan 2027; shift if launch moves.
  return 0 - (Math.round((Date.parse(`${launchIso}T00:00:00Z`) - Date.parse('2027-01-09T00:00:00Z')) / 86_400_000) || 0);
}

function surveyDayIndex(dayIso: string, launchIso: string): number {
  const d = Math.round((Date.parse(`${dayIso}T00:00:00Z`) - Date.parse(`${launchIso}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? Math.max(-300, Math.min(0, d)) : -30;
}

function applySource(pop: Population, i: number, src: Source): void {
  pop.dates[i] = src.dates;
  pop.vibe[i] = src.vibe;
  pop.slot[i] = src.slot;
  pop.merchWish[i] = src.merch;
  pop.bundle[i] = src.bundle;
  pop.areaMask[i] = src.areaMask || 2;
  pop.group[i] = src.group;
}

/**
 * One rule for friends: disjoint pairs. A buyer's partner may join; referrals
 * never target the partner. Some real respondents are paired with each other
 * (both answered), so a pair of answers is not counted as two separate groups.
 */
function linkPartners(pop: Population, params: Params, seed: number): void {
  const n = pop.n;
  const wants = new Uint8Array(n);
  const pinnedWanting: number[] = [];
  for (let i = 0; i < n; i++) {
    if (pop.loc[i] === 3) continue;
    const g = pop.group[i]!;
    // Unknown (Wave 1 has no group question): use the observed share of people who come with someone.
    wants[i] = g === 2 ? (u01(seed, i, 0, S.dyadPick) < params.pairLinkShare ? 1 : 0) : g;
    if (wants[i] && pop.pinnedOrd[i]! >= 0) pinnedWanting.push(i);
  }

  const shuffle = (arr: number[], stream: number) => {
    for (let k = arr.length - 1; k > 0; k--) {
      const j = hash32(seed, k, arr.length, stream) % (k + 1);
      const t = arr[k]!;
      arr[k] = arr[j]!;
      arr[j] = t;
    }
  };
  shuffle(pinnedWanting, S.dyadShuffle);
  const pairs = Math.floor((pinnedWanting.length * params.dualRespondentShare) / 2);
  const link = (a: number, b: number) => {
    pop.dyad[a] = b;
    pop.dyad[b] = a;
  };
  for (let k = 0; k < pairs; k++) link(pinnedWanting[2 * k]!, pinnedWanting[2 * k + 1]!);

  // Cold people wanting a partner, by segment.
  const bySeg: number[][] = [[], [], [], [], []];
  for (let i = pop.pinnedCount; i < n; i++) if (wants[i] && pop.dyad[i] === -1) bySeg[pop.seg[i]!]!.push(i);
  bySeg.forEach((l, s) => shuffle(l, S.dyadShuffle + 1 + s));

  // Remaining real respondents get a partner from the core, then adjacent, pool.
  const take = (): number => {
    for (const s of [0, 1, 2, 3, 4]) {
      const l = bySeg[s]!;
      while (l.length > 0) {
        const j = l.pop()!;
        if (pop.dyad[j] === -1) return j;
      }
    }
    return -1;
  };
  for (let k = 2 * pairs; k < pinnedWanting.length; k++) {
    const a = pinnedWanting[k]!;
    const b = take();
    if (b >= 0) link(a, b);
  }
  for (const l of bySeg) {
    const free = l.filter((j) => pop.dyad[j] === -1);
    for (let k = 0; k + 1 < free.length; k += 2) link(free[k]!, free[k + 1]!);
  }
}

function calibrate(pop: Population, cfg: DraftConfig, params: Params): void {
  const n = pop.n;
  const std = cfg.prices.standardK;
  const sums = [0, 0, 0, 0, 0];
  const counts = [0, 0, 0, 0, 0];
  let all = 0;
  let wishSum = 0;
  for (let i = 0; i < n; i++) {
    const s = pop.seg[i]!;
    sums[s]! += acceptance(pop.wtpK[i]!, REF_PRICE_K, params.wtpSoftK);
    counts[s]! += 1;
    all += acceptance(pop.wtpK[i]!, std, params.wtpSoftK);
    wishSum += pop.merchWish[i]! ? 1 : 0.3;
  }
  pop.accRef = sums.map((x, s) => (counts[s] ? Math.max(0.05, x / counts[s]!) : 0.6));
  pop.refAcc = n ? Math.max(0.05, all / n) : 0.6;
  pop.meanWishF = n ? wishSum / n : 1;

  // Partner join chance: tickets per group = 1 + (share of buyers with a partner) x join x partner's price fit.
  let linked = 0;
  let linkedBuyerish = 0;
  let accSum = 0;
  let accN = 0;
  const showBit = DATE_BITS_SIMPLE[cfg.showDate] ?? 3;
  for (let i = 0; i < n; i++) {
    const w = pop.pinnedOrd[i]! >= 0 || pop.wave1[i]! > 0 ? 3 : 1;
    linkedBuyerish += w;
    if (pop.dyad[i]! >= 0) {
      linked += w;
      const j = pop.dyad[i]!;
      const dateF = pop.dates[j]! & (1 << showBit) ? 1 : params.dateMissFactor;
      accSum += acceptance(pop.wtpK[j]! + params.socialPullK, std, params.wtpSoftK) * dateF;
      accN++;
    }
  }
  const f = linkedBuyerish ? linked / linkedBuyerish : 0.6;
  const accMean = accN ? accSum / accN : 0.7;
  // 1.12: partners who buy on their own first count as their own group, which lowers the realised ratio.
  pop.pJoin = Math.max(0, Math.min(1, ((params.partyTarget - 1) / Math.max(0.05, f * accMean)) * 1.12));
}

const DATE_BITS_SIMPLE: Record<string, number> = { '2027-04-03': 0, '2027-04-04': 1, '2027-04-10': 2, '2027-04-11': 3 };

export const MERCH_COUNT = MERCH_ITEMS.length;
