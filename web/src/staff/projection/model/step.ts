/*
  Runs one simulated campaign, day by day, from the day sales open to the show.

  Each person gets at most one considered purchase from their survey answer
  (real respondents) or one per site visit (everyone else). The price check is
  separate from the "would they" roll, so raising a price really costs sales.
  Every ticket sold is one person in the arrays: there is no multiplier
  anywhere, so paidTickets always equals the number of people marked bought.

  A world depends only on the roster, the settings and the guesses it is given.
  Guesses that shape the crowd (pool sizes, price limits, friends per group)
  are applied here, per world, so changing one for a single run does what
  changing it in the editor does.
*/
import { REF_PRICE_K, acceptance, segmentSizes, wave1OnlyCount, type Population } from './agents';
import { buildCalendar, launchShiftDays, type Calendar } from './calendar';
import { buildCashflow, scheduleFor } from './cashflow';
import { CHANNEL_REACH, TRAVEL } from './priors';
import { quoteTickets } from './pricing';
import { S, decayOffset, hashStr, poisson, u01 } from './rng';
import { runShowDay, type ShowDayState } from './showday';
import {
  CH_PARTNERS,
  CH_SURVEY,
  CH_TIKTOK,
  F_BOUGHT,
  F_SAW,
  F_SHARED,
  F_SURVEYED,
  F_VISITED,
  F_WAITLIST,
  INTENT_REMOTE,
  NEVER,
  TIER_DOOR,
  TIER_EB,
  TIER_LATE,
  TIER_STD,
  TIER_VIP,
  VIA_DIRECT,
  VIA_DOOR,
  VIA_PARTNER,
  VIA_REFERRAL,
  type DraftConfig,
  type MacroDraw,
  type Params,
  type WorldSummary,
} from './types';

/** Pseudo-channel for a friend sharing a link without buying. */
export const CH_FRIEND = 8;

const K_EXPOSE = 0;
const K_DECIDE = 1;
const K_REFERRAL = 2;

export type WorldState = {
  flags: Uint8Array;
  /** 1 = this person is part of this world's crowd (the roster can hold more people than one world uses). */
  inWorld: Uint8Array;
  daySurveyed: Int16Array;
  daySaw: Int16Array;
  dayVisited: Int16Array;
  dayShared: Int16Array;
  dayBought: Int16Array;
  dayWaitlist: Int16Array;
  firstChannel: Uint8Array;
  exposures: Uint8Array;
  tier: Uint8Array;
  via: Uint8Array;
  paidK: Float64Array;
  /** Partner who brought this person in, or who this person brought (for the story card). */
  joinedWith: Int32Array;
  /** Buy-propensity meter 0..1 before purchase (for the tile fill). */
  meter: Float32Array;
  show: ShowDayState;
};

export type WorldResult = { summary: WorldSummary; state: WorldState | null; calendar: Calendar };

export function macroFor(seed: number, run: number, p: Params, rainOn: boolean): MacroDraw {
  const z = (k: number) => {
    const u1 = Math.max(1e-9, u01(seed, run, k, S.macro));
    const u2 = u01(seed, run, k + 100, S.macro);
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const ln = (sigma: number, k: number) => Math.exp(sigma * z(k) - (sigma * sigma) / 2);
  return {
    reach: ln(p.macroSigmaReach, 1),
    ctr: ln(p.macroSigmaReach * 0.7, 2),
    cvr: ln(p.macroSigmaCvr, 3),
    intent: ln(p.macroSigmaIntent, 4),
    k: ln(p.macroSigmaK, 5),
    attach: ln(0.2, 6),
    rain: rainOn && u01(seed, run, 7, S.macro) < p.rainChance,
  };
}

export const NEUTRAL_MACRO: MacroDraw = { reach: 1, ctr: 1, cvr: 1, intent: 1, k: 1, attach: 1, rain: false };

/** The friend-join chance a world uses: the tuned strength, moved with this world's group-size guess. */
export function joinChance(pop: Population, p: Params): number {
  const built = pop.built.partyTarget;
  const scaled = built > 1 ? (pop.pJoin * (p.partyTarget - 1)) / (built - 1) : pop.pJoin;
  return Math.max(0, Math.min(1, scaled));
}

export function runWorld(
  pop: Population,
  cfg: DraftConfig,
  p: Params,
  runSeed: number,
  macro: MacroDraw,
  visual: boolean,
): WorldResult {
  const n = pop.n;
  const cal = buildCalendar(cfg, { tetReach: p.tetReach, tetWallet: p.tetWallet, examDampener: p.examDampener });
  const S_DAY = cal.showDay;
  const venue = cfg.venues[cfg.venue];
  const sellableCap = Math.max(0, venue.capacity - venue.comps);
  const travelRow = TRAVEL[venue.area];
  const prices = cfg.prices;
  const showBit = 1 << cal.showDateBit;
  const slotWanted = cfg.slot === 'afternoon' ? 0 : 1;
  const B = pop.built;

  // Who is in this world. Real answers always are; everyone else by this world's pool guesses.
  const w1Want = Math.min(pop.wave1Count, wave1OnlyCount(p));
  const want = segmentSizes(cfg, p, pop.pinnedCount + w1Want + 1);
  const share = (num: number, den: number) => (den > 0 ? Math.min(1, Math.max(0, num / den)) : 0);
  const actSeg = [
    share((want[0] ?? 0) - pop.pinnedCount - w1Want, B.coldCore),
    share(want[1] ?? 0, B.sizes[1] ?? 0),
    share(want[2] ?? 0, B.sizes[2] ?? 0),
    share(want[3] ?? 0, B.sizes[3] ?? 0),
    share(want[4] ?? 0, B.sizes[4] ?? 0),
  ];
  const actW1 = share(w1Want, pop.wave1Count);
  const actPartner = share(Math.round(p.poolPartnerOnly), B.partnerOnly);
  const w1End = pop.pinnedCount + pop.wave1Count;
  const coreEnd = pop.segEnd[0] ?? 0;
  const inWorld = new Uint8Array(n);
  let crowdSize = 0;
  for (let i = 0; i < n; i++) {
    let a: number;
    if (i < pop.pinnedCount) a = 1;
    else if (i < w1End) a = actW1;
    else if (i >= pop.partnerOnlyStart && i < coreEnd) a = actPartner;
    else a = actSeg[pop.seg[i]!] ?? 1;
    if (a >= 1 || pop.rank[i]! < a) {
      inWorld[i] = 1;
      crowdSize++;
    }
  }

  // Price limits as this world's guesses see them.
  const wtpScale = B.wtpDeflator > 0 ? p.wtpDeflator / B.wtpDeflator : 1;
  const splitMoved = p.below150Share !== B.below150;
  const walletOf = (i: number): number => {
    let w = pop.wtpK[i]!;
    if (splitMoved) {
      const u = pop.u150[i]!;
      if (u < 1.5 && (u < p.below150Share) !== (u < B.below150)) w = pop.wtpAltK[i]!;
    }
    return w * wtpScale;
  };
  // The conversion guesses mean "at a 200k ticket", so they are divided by how many would accept 200k.
  let accRef = pop.accRef;
  let refAcc = pop.refAcc;
  if (wtpScale !== 1 || splitMoved || p.wtpSoftK !== B.softK) {
    const sums = [0, 0, 0, 0, 0];
    const counts = [0, 0, 0, 0, 0];
    let all = 0;
    for (let i = 0; i < n; i++) {
      const s = pop.seg[i]!;
      const w = walletOf(i);
      sums[s]! += acceptance(w, REF_PRICE_K, p.wtpSoftK);
      counts[s]! += 1;
      all += acceptance(w, B.stdK, p.wtpSoftK);
    }
    accRef = sums.map((x, s) => (counts[s] ? Math.max(0.05, x / counts[s]!) : 0.6));
    refAcc = n ? Math.max(0.05, all / n) : 0.6;
  }
  const pJoinBase = joinChance(pop, p);

  const flags = new Uint8Array(n);
  const daySurveyed = new Int16Array(n).fill(NEVER);
  const daySaw = new Int16Array(n).fill(NEVER);
  const dayVisited = new Int16Array(n).fill(NEVER);
  const dayShared = new Int16Array(n).fill(NEVER);
  const dayBought = new Int16Array(n).fill(NEVER);
  const dayWaitlist = new Int16Array(n).fill(NEVER);
  const firstChannel = new Uint8Array(n).fill(255);
  const exposures = new Uint8Array(n);
  const visits = new Uint8Array(n);
  const tier = new Uint8Array(n);
  const via = new Uint8Array(n);
  const paidK = new Float64Array(n);
  const joinedWith = new Int32Array(n).fill(-1);
  const meter = new Float32Array(n);

  const events: number[][] = Array.from({ length: S_DAY + 1 }, () => []);
  const push = (day: number, agent: number, kind: number, channel = 0) => {
    if (day < 0 || day > S_DAY - 1) return;
    events[day]!.push(agent * 64 + channel * 4 + kind);
  };

  let sold = 0;
  let ebSold = 0;
  let vipSold = 0;
  let vipUpgrades = 0;
  let chairsTaken = 0;
  let waitlist = 0;
  let cashVnd = 0;
  let grossTicketVnd = 0;
  let ebDiscountVnd = 0;
  let couponDiscountVnd = 0;
  let couponRedemptions = 0;
  let pairDiscountVnd = 0;
  let originating = 0;
  let partnerJoins = 0;
  let referralParties = 0;
  let pinnedBuyers = 0;
  let wave1Buyers = 0;
  let coldBuyers = 0;
  let doorBuyers = 0;
  const byTier = { early_bird: 0, standard: 0, late: 0, door: 0, vip: 0 };
  const cumTickets: number[] = new Array(S_DAY + 1).fill(0);
  const cumCash: number[] = new Array(S_DAY + 1).fill(0);
  const upgradesByDayVnd: number[] = new Array(S_DAY + 1).fill(0);

  const isStudent = (i: number) => pop.age[i]! <= 1;
  const travelF = (i: number) => {
    if (pop.loc[i] === 1) return travelRow[4] ?? 0.95;
    const mask = pop.areaMask[i]!;
    let best = travelRow[pop.area[i]!] ?? 1;
    for (let a = 0; a < 4; a++) if (mask & (1 << a)) best = Math.max(best, travelRow[a] ?? 0);
    return best;
  };
  const dateF = (i: number) => (pop.dates[i]! === 0 || pop.dates[i]! & showBit ? 1 : p.dateMissFactor);
  const slotF = (i: number) => {
    const s = pop.slot[i]!;
    return s >= 2 || s === slotWanted ? 1 : p.slotMissFactor;
  };
  const fitF = (i: number) => dateF(i) * slotF(i) * travelF(i) * (cal.aprilExam && isStudent(i) ? 0.9 : 1);

  // Survey answers: who would buy at all (price is checked later, on the day).
  const intentP = [p.pFirstWeek, p.pCloser, p.pDepends, p.pJustLooking];
  const segPrior = 0.4 * p.pFirstWeek + 0.14 * p.pCloser + 0.42 * p.pDepends + 0.04 * p.pJustLooking;
  const cooling = Math.pow(Math.max(0.01, p.intentCooling), launchShiftDays(cfg) / 30);
  const timingDay = (i: number, bucket: number): number => {
    const u = u01(runSeed, i, 0, S.timingRoll);
    const v = u01(runSeed, i, 1, S.timingShape);
    const last = S_DAY - 1;
    const uni = (a: number, b: number) => Math.max(0, Math.min(last, Math.floor(a + (b - a + 1) * v)));
    switch (bucket) {
      case 0:
        return u < p.firstWeekSpeed ? Math.min(6, Math.floor(-Math.log(1 - v * 0.999) * 1.6)) : uni(7, last);
      case 1:
        return u < 0.6 ? uni(last - 13, last) : uni(Math.max(0, last - 34), last - 14);
      case 2:
        return u < 0.25 ? uni(0, 13) : u < 0.5 ? uni(14, Math.max(14, last - 21)) : uni(last - 20, last);
      default:
        return u < 0.3 ? uni(0, Math.max(0, last - 21)) : uni(last - 20, last);
    }
  };

  // Surveyed people sit at the front of the roster: real answers, then Wave 1-only fans.
  for (let i = 0; i < w1End; i++) {
    if (!inWorld[i]) continue;
    flags[i] = flags[i]! | F_SURVEYED;
    daySurveyed[i] = pop.surveyDay[i]!;
    const bucket = pop.intent[i]!;
    if (bucket === INTENT_REMOTE || pop.loc[i] === 3) continue;
    let prob: number;
    if (pop.wave1[i]! > 0) prob = (pop.wave1[i] === 1 ? p.pCloser : p.pDepends) * p.pWave1Only;
    else {
      const base = intentP[bucket] ?? p.pDepends;
      const tw = pop.trustW[i]!;
      prob = tw * base + (1 - tw) * segPrior;
      if (pop.loc[i] === 2) prob *= p.unsureFactor;
    }
    prob = Math.min(1, prob * cooling * macro.intent * fitF(i));
    meter[i] = prob;
    if (u01(runSeed, i, 0, S.intentRoll) < prob) push(timingDay(i, pop.wave1[i] === 1 ? 1 : pop.wave1[i] === 2 ? 2 : bucket), i, K_DECIDE);
  }

  const cvrSeg = [p.cvrWarm, p.cvrAdj, p.cvrAdj, p.cvrWarm, p.cvrCasual];
  const ctrSeg = [p.ctrCore, p.ctrAdj, p.ctrJcult, p.ctrBands, p.ctrCasual];
  const ageF = [0.68, 1.09, 0.67, 1.0]; // Wave 1 eager share by age / mean (DATA)
  const firstTimerF = [1.05, 0.96]; // Wave 1 eager share, experienced vs first-timer (DATA)

  const ebOpen = (d: number) => ebSold < cfg.ebCap && (cfg.ebDays === null || d < cfg.ebDays);
  const priceToday = (d: number): { tier: number; k: number } => {
    if (d >= S_DAY) return { tier: TIER_DOOR, k: prices.doorK };
    if (d >= cal.lateDay) return { tier: TIER_LATE, k: prices.lateK };
    if (ebOpen(d)) return { tier: TIER_EB, k: prices.ebK };
    return { tier: TIER_STD, k: prices.standardK };
  };

  const tierPrices = [0, prices.ebK, prices.standardK, prices.lateK, prices.doorK, prices.vipK];
  const record = (i: number, d: number, t: number, paymentVnd: number, how: number) => {
    flags[i] = flags[i]! | F_BOUGHT | F_VISITED | F_SAW;
    if (dayVisited[i]! > d) dayVisited[i] = d;
    if (daySaw[i]! > d) daySaw[i] = d;
    dayBought[i] = d;
    tier[i] = t;
    via[i] = how;
    paidK[i] = paymentVnd / 1000;
    sold++;
    cashVnd += paymentVnd;
    const baseVnd = Math.round(tierPrices[t]! * 1000);
    const markdown = t === TIER_EB ? Math.max(0, Math.round(prices.standardK * 1000) - baseVnd) : 0;
    grossTicketVnd += baseVnd + markdown;
    ebDiscountVnd += markdown;
    if (t === TIER_VIP) vipSold++;
    // Exclusive source buckets: partner / referral / door first, then who the buyer is.
    if (how === VIA_PARTNER || how === VIA_REFERRAL || how === VIA_DOOR) return;
    if (pop.pinnedOrd[i]! >= 0) pinnedBuyers++;
    else if (flags[i]! & F_SURVEYED) wave1Buyers++;
    else coldBuyers++;
  };

  const attempt = (i: number, d: number, how: number, pullK: number, extraF: number, payer = i): boolean => {
    if (flags[i]! & (F_BOUGHT | F_WAITLIST)) return false;
    if (pop.loc[i] === 3) return false;
    const base = how === VIA_DOOR ? { tier: TIER_DOOR, k: prices.doorK } : priceToday(d);
    const wallet = cal.walletMult[Math.min(d, S_DAY)] ?? 1;
    const pct = how === VIA_DOOR ? 0 : pop.couponPct[payer]!;
    const paired = payer !== i;
    const pairPct = cal.pairWindow[d] ? prices.pairDiscountPct : 0;
    const payerBaseK = tierPrices[tier[payer]!]!;
    const quote = (priceK: number) => quoteTickets(paired ? [payerBaseK, priceK] : [priceK], pct, d, pairPct);
    let t = base.tier;
    let order = quote(base.k);
    const payK = order.paidVnd[paired ? 1 : 0]! / 1000;
    let a = acceptance(walletOf(i) * wallet + pullK, payK, p.wtpSoftK) * extraF;
    // Seats: wants a seat at a standing venue.
    const vb = pop.vibe[i]!;
    let takesChair = false;
    if (venue.kind === 'standing' && vb === 0) {
      if (chairsTaken < venue.chairs) takesChair = true;
      else a *= p.seatedAtStanding;
    } else if (venue.kind === 'seated' && vb === 1) a *= p.standingAtSeated;
    if (u01(runSeed, i, d, S.acceptRoll) >= a) return false;
    if (sold >= sellableCap) {
      flags[i] = flags[i]! | F_WAITLIST;
      dayWaitlist[i] = d;
      waitlist++;
      return false;
    }
    // VIP is an add-on to a ticket they already decided to buy: saying no to the pack never loses the sale.
    if (how !== VIA_DOOR && d >= cal.vipDay && vipSold < cfg.vipCap && pop.vipCeilK[i]! > 0) {
      const vip = quote(prices.vipK);
      const pv = p.vipTake * acceptance(pop.vipCeilK[i]! * wtpScale * wallet, vip.paidVnd[paired ? 1 : 0]! / 1000, p.wtpSoftK * 3);
      if (u01(runSeed, i, d, S.vipRoll) < pv) {
        t = TIER_VIP;
        order = vip;
      }
    }
    if (takesChair) chairsTaken++;
    if (paired) {
      const priorVnd = Math.round(paidK[payer]! * 1000);
      const priorCoupon = Math.round(payerBaseK * 1000) - priorVnd;
      cashVnd += order.paidVnd[0]! - priorVnd;
      paidK[payer] = order.paidVnd[0]! / 1000;
      couponDiscountVnd -= priorCoupon;
      if (priorCoupon > 0) couponRedemptions--;
    }
    record(i, d, t, order.paidVnd[paired ? 1 : 0]!, how);
    if (base.tier === TIER_EB) ebSold++;
    couponDiscountVnd += order.couponVnd;
    if (order.couponVnd > 0) couponRedemptions++;
    pairDiscountVnd += order.pairDiscountVnd;
    if (t === TIER_EB) byTier.early_bird++;
    else if (t === TIER_STD) byTier.standard++;
    else if (t === TIER_LATE) byTier.late++;
    else if (t === TIER_DOOR) byTier.door++;
    else if (t === TIER_VIP) byTier.vip++;
    return true;
  };

  /** A new buying group: partner may join, buyer may share. */
  const afterOriginating = (i: number, d: number) => {
    originating++;
    const j = pop.dyad[i]!;
    if (j >= 0 && inWorld[j] && !(flags[j]! & (F_BOUGHT | F_WAITLIST)) && pop.loc[j] !== 3 && d < S_DAY) {
      const window = cal.pairWindow[d] === 1;
      const pj = Math.min(1, pJoinBase * (window ? 1.3 : 1));
      if (u01(runSeed, i, 0, S.joinRoll) < pj) {
        if (attempt(j, d, VIA_PARTNER, p.socialPullK, dateF(j), i)) {
          partnerJoins++;
          joinedWith[j] = i;
          joinedWith[i] = j;
        }
      }
    }
    if (u01(runSeed, i, 0, S.shareRoll) < p.shareRate) {
      flags[i] = flags[i]! | F_SHARED;
      if (dayShared[i]! > d) dayShared[i] = d;
      const lambda = (p.kReferral * macro.k * pop.refBoost) / Math.max(0.05, p.shareRate * refAcc);
      const count = poisson(lambda, runSeed, i, 0, S.refCount);
      const segLo = pop.segStart[pop.seg[i]!] ?? 0;
      const segHi = pop.segEnd[pop.seg[i]!] ?? n;
      for (let c = 0; c < count; c++) {
        for (let tries = 0; tries < 6; tries++) {
          const sameSeg = u01(runSeed, i, c * 8 + tries, S.refSameSeg) < 0.7;
          const lo = sameSeg ? segLo : 0;
          const hi = sameSeg ? segHi : n;
          const tgt = lo + Math.floor(u01(runSeed, i, c * 8 + tries, S.refTarget) * (hi - lo));
          // Referrals never reach the buyer's own partner (that tie is the partner rule).
          if (tgt === i || tgt === pop.dyad[i] || flags[tgt]! & (F_BOUGHT | F_WAITLIST)) continue;
          const arrive = d + 1 + decayOffset(p.halfLifeSocial, u01(runSeed, i, c, S.refDay));
          push(arrive, tgt, K_REFERRAL);
          REFERRAL_LOG?.push(i, tgt);
          break;
        }
      }
    }
  };

  const expose = (i: number, d: number, channel: number) => {
    if (exposures[i]! < 255) exposures[i]!++;
    flags[i] = flags[i]! | F_SAW;
    if (daySaw[i]! > d) {
      daySaw[i] = d;
      firstChannel[i] = channel;
    }
    const seg = pop.seg[i]!;
    const surveyed = (flags[i]! & F_SURVEYED) !== 0;
    const ctr =
      (channel === CH_SURVEY ? 0.6 : (ctrSeg[seg] ?? 0.05)) *
      macro.ctr *
      Math.pow(p.personalFatigue, Math.max(0, exposures[i]! - 1));
    if (u01(runSeed, i, exposures[i]!, S.visitRoll) >= ctr) return;
    if (dayVisited[i]! > d) dayVisited[i] = d;
    flags[i] = flags[i]! | F_VISITED;
    if (visits[i]! < 255) visits[i]!++;
    if (surveyed || flags[i]! & F_BOUGHT || pop.intent[i] === INTENT_REMOTE) return;
    const cvr =
      (cvrSeg[seg] ?? 0.01) *
      macro.cvr *
      (ageF[pop.age[i]!] ?? 1) *
      (firstTimerF[pop.firstTimer[i]!] ?? 1) *
      fitF(i);
    const pInt = Math.min(1, cvr / (accRef[seg] ?? 0.6));
    meter[i] = Math.max(meter[i]!, pInt);
    if (u01(runSeed, i, visits[i]!, S.coldIntent) < pInt) {
      const defer = u01(runSeed, i, visits[i]!, S.coldDefer) >= 1 - p.coldDeferShare;
      const last = S_DAY - 1;
      const when = defer ? d + Math.floor((last - d) * (0.5 + 0.5 * u01(runSeed, i, visits[i]!, S.coldDeferDay))) : d;
      push(Math.min(last, when), i, K_DECIDE);
    } else if (u01(runSeed, i, visits[i]!, S.visitShare) < 0.05) {
      // A visitor who does not buy may still pass the link on (exposure only, never a guaranteed sale).
      flags[i] = flags[i]! | F_SHARED;
      if (dayShared[i]! > d) dayShared[i] = d;
      const segLo = pop.segStart[seg] ?? 0;
      const segHi = pop.segEnd[seg] ?? n;
      for (let c = 0; c < 2; c++) {
        const tgt = segLo + Math.floor(u01(runSeed, i, c, S.visitShareTarget) * (segHi - segLo));
        if (tgt === i || tgt === pop.dyad[i]) continue;
        push(d + 1 + decayOffset(p.halfLifeSocial, u01(runSeed, i, c + visits[i]! * 4, S.visitShareDay)), tgt, K_EXPOSE, CH_FRIEND);
      }
    }
  };

  // Posts. A channel that just posted reaches fewer people; the loss fades as the channel rests.
  const chanLoad = new Float64Array(9);
  const chanLast = new Int32Array(9).fill(-1);
  const recovery = Math.max(1, p.fatigueRecoveryDays);
  const beatsByDay = new Map<number, typeof cal.beats>();
  for (const b of cal.beats) {
    const list = beatsByDay.get(b.day) ?? [];
    list.push(b);
    beatsByDay.set(b.day, list);
  }

  for (let d = 0; d < S_DAY; d++) {
    // VIP launch: earlier buyers with a 400k+ budget may upgrade (+ (VIP - Standard) each).
    if (d === cal.vipDay) {
      for (let i = 0; i < n; i++) {
        if (vipSold >= cfg.vipCap) break;
        if (!(flags[i]! & F_BOUGHT) || tier[i] === TIER_VIP || pop.vipCeilK[i]! <= 0) continue;
        const up = Math.max(0, prices.vipK - prices.standardK);
        const pu = p.vipUpgrade * acceptance(pop.vipCeilK[i]! * wtpScale * (cal.walletMult[d] ?? 1), prices.vipK, p.wtpSoftK * 3);
        if (u01(runSeed, i, d, S.upgradeRoll) < pu) {
          if (tier[i] === TIER_EB) byTier.early_bird--;
          else if (tier[i] === TIER_STD) byTier.standard--;
          else if (tier[i] === TIER_LATE) byTier.late--;
          tier[i] = TIER_VIP;
          byTier.vip++;
          vipSold++;
          vipUpgrades++;
          const upgradeVnd = Math.round(up * 1000);
          paidK[i] = paidK[i]! + upgradeVnd / 1000;
          cashVnd += upgradeVnd;
          upgradesByDayVnd[d]! += upgradeVnd;
          grossTicketVnd += upgradeVnd;
        }
      }
    }

    for (const b of beatsByDay.get(d) ?? []) {
      // Keyed by the post's name, so moving a post to another day keeps the same people in its audience.
      const beatHash = hashStr(b.id);
      for (const c of b.channels) {
        const subs = pop.subscribers[c];
        if (!subs) continue;
        const chanMult = c === CH_PARTNERS ? p.partnerActivation : 1;
        const rest = chanLast[c]! >= 0 ? d - chanLast[c]! : 0;
        const load = chanLoad[c]! * Math.exp(-rest / recovery);
        const reach =
          (CHANNEL_REACH[c] ?? 0.1) *
          b.mult *
          chanMult *
          Math.pow(p.repeatFatigue, load) *
          macro.reach *
          (c === CH_SURVEY ? 1 : (cal.reachMult[d] ?? 1));
        chanLoad[c] = load + 1;
        chanLast[c] = d;
        const half = c === CH_TIKTOK ? p.halfLifeTiktok : p.halfLifeSocial;
        const beatKey = (beatHash + Math.imul(c + 1, 0x9e3779b1)) | 0;
        for (let k = 0; k < subs.length; k++) {
          const i = subs[k]!;
          if (!inWorld[i]) continue;
          const r = isStudent(i) ? reach * (cal.studentReachMult[d] ?? 1) : reach;
          if (u01(runSeed, i, beatKey, S.exposeRoll) >= r) continue;
          const day = d + decayOffset(half, u01(runSeed, i, beatKey, S.exposeDay));
          push(day, i, K_EXPOSE, c);
        }
      }
    }

    const list = events[d]!;
    for (let k = 0; k < list.length; k++) {
      const e = list[k]!;
      const kind = e & 3;
      const channel = (e >> 2) & 15;
      const i = Math.floor(e / 64);
      if (!inWorld[i]) continue;
      if (kind === K_EXPOSE) expose(i, d, channel);
      else if (kind === K_DECIDE) {
        if (attempt(i, d, VIA_DIRECT, 0, 1)) afterOriginating(i, d);
      } else if (kind === K_REFERRAL) {
        flags[i] = flags[i]! | F_SAW | F_VISITED;
        if (daySaw[i]! > d) {
          daySaw[i] = d;
          firstChannel[i] = CH_FRIEND;
        }
        if (dayVisited[i]! > d) dayVisited[i] = d;
        if (attempt(i, d, VIA_REFERRAL, 0, fitF(i))) {
          referralParties++;
          afterOriginating(i, d);
        }
      }
    }
    cumTickets[d] = sold;
    cumCash[d] = cashVnd;
  }

  // Show day: walk-ups at the door, from people who visited and did not buy.
  for (let i = 0; i < n; i++) {
    if (!(flags[i]! & F_VISITED) || flags[i]! & (F_BOUGHT | F_WAITLIST) || pop.loc[i] === 3) continue;
    if (sold >= sellableCap) break;
    if (u01(runSeed, i, 0, S.doorRoll) < p.doorWalkup * dateF(i) * slotF(i)) {
      if (attempt(i, S_DAY, VIA_DOOR, 0, 1)) {
        doorBuyers++;
        originating++;
      }
    }
  }
  cumTickets[S_DAY] = sold;
  cumCash[S_DAY] = cashVnd;

  const show = runShowDay(pop, cfg, p, cal, runSeed, macro, { flags, dayBought, tier });

  let exposed = 0;
  let visited = 0;
  let shared = 0;
  let surveyed = 0;
  let launchVisitors = 0;
  for (let i = 0; i < n; i++) {
    const f = flags[i]!;
    if (f & F_SAW) exposed++;
    if (f & F_VISITED) visited++;
    if (f & F_SHARED) shared++;
    if (f & F_SURVEYED) surveyed++;
    if (dayVisited[i]! <= 2) launchVisitors++;
  }

  const intentPaidCum: number[][] = [0, 1, 2, 3].map(() => new Array<number>(S_DAY + 1).fill(0));
  for (let i = 0; i < pop.pinnedCount; i++) {
    if (!pop.matchable[i] || !(flags[i]! & F_BOUGHT) || via[i] === VIA_PARTNER || via[i] === VIA_DOOR) continue;
    const row = intentPaidCum[pop.intent[i]!];
    const day = Math.max(0, Math.min(S_DAY, dayBought[i]!));
    if (row) row[day] = (row[day] ?? 0) + 1;
  }
  for (const row of intentPaidCum) for (let d = 1; d <= S_DAY; d++) row[d] = (row[d] ?? 0) + (row[d - 1] ?? 0);

  const vipPackCogsVnd = byTier.vip * cfg.vipPackCostK * 1000;
  const giftCardCogsVnd = sold * cfg.giftCardCostK * 1000;
  const contribution = cashVnd + show.merchRevenueVnd - show.merchCogsVnd - vipPackCogsVnd - giftCardCogsVnd;

  // Money in against bills due. The print run is sized by what this world sold.
  const printBillVnd = cfg.cash.autoPrintBill ? show.merchCogsVnd + vipPackCogsVnd + giftCardCogsVnd : 0;
  const schedule = scheduleFor(cfg);
  const flow = buildCashflow(schedule, printBillVnd, S_DAY, cumCash, show.preorderCashByDay, show.boothCashVnd);
  const settled = flow.cumNetCashVnd[flow.cumNetCashVnd.length - 1] ?? 0;

  const summary: WorldSummary = {
    seed: runSeed,
    paidTickets: sold,
    ticketsByTier: byTier,
    vipUpgrades,
    waitlist,
    sellableCap,
    crowdSize,
    grossTicketVnd,
    ebDiscountVnd,
    couponDiscountVnd,
    couponRedemptions,
    pairDiscountVnd,
    ticketReceiptsVnd: cashVnd,
    refundsVnd: flow.refundsVnd,
    cumTickets,
    cumCashVnd: cumCash,
    upgradesByDayVnd,
    preordersByDayVnd: show.preorderCashByDay,
    cumNetCashVnd: flow.cumNetCashVnd,
    cumInflowVnd: flow.cumInflowVnd,
    preLaunchNetVnd: flow.preLaunchNetVnd,
    minNetCashVnd: flow.minNetCashVnd,
    minNetCashDay: flow.minNetCashDay,
    billCashBeforeVnd: flow.billCashBeforeVnd,
    billsTotalVnd: flow.billsTotalVnd,
    printBillVnd,
    intentPaidCum,
    launchVisitors,
    originatingParties: originating,
    partnerJoins,
    referralParties,
    pinnedBuyers,
    wave1Buyers,
    coldBuyers,
    doorBuyers,
    partyRatio: originating ? sold / originating : 0,
    checkedIn: show.checkedIn,
    noShows: show.noShows,
    rain: macro.rain,
    exposed,
    visited,
    shared,
    surveyed,
    merch: show.merch,
    merchRevenueVnd: show.merchRevenueVnd,
    merchCogsVnd: show.merchCogsVnd,
    vipPackCogsVnd,
    giftCardCogsVnd,
    contributionBeforeFixedVnd: contribution - flow.refundsVnd,
    // Where the money ends up once every bill is paid. Blank until the team enters a bill or a budget.
    netProfitVnd: flow.billsTotalVnd > 0 ? settled : null,
    coupling: pop.coupling,
  };

  const state: WorldState | null = visual
    ? {
        flags,
        inWorld,
        daySurveyed,
        daySaw,
        dayVisited,
        dayShared,
        dayBought,
        dayWaitlist,
        firstChannel,
        exposures,
        tier,
        via,
        paidK,
        joinedWith,
        meter,
        show,
      }
    : null;
  return { summary, state, calendar: cal };
}

/** Test hook: when set, every referral (sharer, target) pair is appended. */
export let REFERRAL_LOG: number[] | null = null;
export function setReferralLog(log: number[] | null): void {
  REFERRAL_LOG = log;
}
