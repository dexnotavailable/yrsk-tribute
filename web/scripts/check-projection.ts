/*
  Checks the /staff/projection simulator's promises, so a change that breaks
  one fails loudly. Runs on synthetic survey rows built from Wave 2 aggregate
  shares (no real rows are stored in the repo).

  Run from the repo root:   node web/scripts/check-projection.ts
  Add --report to print a short scenario table at the end.
*/
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw err;
    }
  },
});

const T = await import('../src/staff/projection/model/types.ts');
const { KNOBS, FIXED_ASSUMPTIONS, resolveParams, defaultDraftConfig, mergeDraft, newBill, knobValue } = await import('../src/staff/projection/model/priors.ts');
const { buildPopulation, acceptance } = await import('../src/staff/projection/model/agents.ts');
const { runWorld, macroFor, setReferralLog, NEUTRAL_MACRO } = await import('../src/staff/projection/model/step.ts');
const { runSpecSync, summarize, runTornado, syncExecutor, sweetSpot, defaultLevers, runSeedFor, populationFor, paramsForRun, variedKnobs } = await import('../src/staff/projection/model/optimize.ts');
const { buildCalendar, resolveDay } = await import('../src/staff/projection/model/calendar.ts');
const { scheduleFor, buildCashflow, venueBillGap, PRINT_BILL_ID, BUDGET_BILL_ID } = await import('../src/staff/projection/model/cashflow.ts');
const { quoteTickets } = await import('../src/staff/projection/model/pricing.ts');
const N = await import('../src/staff/projection/calib/nowcast.ts');
const P = await import('../src/staff/projection/calib/posterior.ts');
const { personaFor, realAlias } = await import('../src/staff/projection/model/personas.ts');
const { hash32 } = await import('../src/staff/projection/model/rng.ts');
const { scoreSnapshot } = await import('../src/staff/projection/calib/accuracy.ts');

type Pinned = import('../src/staff/projection/model/types.ts').PinnedSurvey;
type Draft = import('../src/staff/projection/model/types.ts').DraftConfig;
type World = import('../src/staff/projection/model/types.ts').WorldSummary;

/** Synthetic rows with the Wave 2 clean-Hanoi shares (aggregates, DATA). */
function syntheticRows(count: number, seed = 7): Pinned[] {
  const pick = (u: number, entries: [string, number][]) => {
    const tot = entries.reduce((a, [, w]) => a + w, 0);
    let r = u * tot;
    for (const [k, w] of entries) {
      r -= w;
      if (r <= 0) return k;
    }
    return entries[entries.length - 1]![0];
  };
  const u = (i: number, k: number) => hash32(seed, i, k, 5) / 4294967296;
  const rows: Pinned[] = [];
  for (let i = 0; i < count; i++) {
    const remote = u(i, 1) < 0.04;
    const loc = remote ? 'remote' : (pick(u(i, 2), [['hanoi', 177], ['travel', 14], ['unsure', 10]]) as Pinned['loc']);
    const multi = (k: number, shares: [string, number][]) => shares.filter(([, s], j) => u(i, k + j) < s).map(([v]) => v);
    rows.push({
      ord: i + 1,
      day: i < count * 0.88 ? '2026-12-10' : '2026-12-11',
      isRemote: remote,
      loc,
      area: remote ? [] : multi(10, [['tay_ho', 0.318], ['central', 0.507], ['cau_giay', 0.527], ['other', 0.124]]),
      vibe: remote ? null : pick(u(i, 3), [['seated_theater', 41], ['standing_livehouse', 69], ['either', 91]]),
      dates: remote ? [] : multi(20, [['2027-04-03', 0.577], ['2027-04-04', 0.607], ['2027-04-10', 0.502], ['2027-04-11', 0.493]]),
      slot: remote ? null : pick(u(i, 4), [['afternoon', 31], ['evening', 103], ['either', 67]]),
      group: remote ? null : pick(u(i, 5), [['solo', 76], ['pair', 84], ['small_group', 36], ['big_group', 5]]),
      price: remote ? null : pick(u(i, 6), [['150k', 51], ['200k', 60], ['250k', 45], ['350k', 24], ['450k_plus', 21]]),
      intent: remote ? null : pick(u(i, 7), [['first_week', 80], ['closer_to_date', 28], ['depends', 84], ['just_looking', 9]]),
      bundle: remote ? null : pick(u(i, 8), [['standard_only', 57], ['400k_600k', 58], ['800k_1000k', 13], ['1200k_1500k', 5], ['depends', 68]]),
      merch: multi(30, [['charm', 0.67], ['tshirt', 0.563], ['lightstick', 0.544], ['postcard', 0.485], ['tote', 0.408]]),
      acts: ['j_pop_rock'],
      trustW: u(i, 9) < 0.1 ? 0.5 : 1,
      couponPct: u(i, 11) < 0.85 ? (u(i, 12) < 0.8 ? 10 : 15) : 0,
      isAuth: true,
      hasRef: false,
      platform: 'facebook',
    });
  }
  return rows;
}

let step = 0;
let failed = 0;
async function check(name: string, body: () => void | Promise<void>): Promise<void> {
  step++;
  try {
    await body();
    console.log(`ok   ${String(step).padStart(2)}  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${String(step).padStart(2)}  ${name}`);
    console.log(err instanceof Error ? err.message : err);
  }
}

const rows = syntheticRows(223);
const cfg = defaultDraftConfig();
const likely = resolveParams('likely', 'blended');
const pop = buildPopulation(cfg, likely, rows, 42);
const copy = (c: Draft): Draft => JSON.parse(JSON.stringify(c)) as Draft;
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const spec = (c: Draft, extra: Record<string, unknown> = {}) => ({ pinned: rows, cfg: c, popCfg: cfg, scenario: 'likely' as const, preset: 'blended' as const, overrides: {}, masterSeed: 42, ...extra });
const runs = (k: number) => Array.from({ length: k }, (_, r) => r);

await check('every knob carries a source tag and a basis; decay half-lives are DATA 0.30 / 0.45 / 0.75 d', () => {
  for (const k of KNOBS) {
    assert.ok(['DATA', 'BENCHMARK', 'ASSUMPTION'].includes(k.tag), k.id);
    assert.ok(k.basis.length > 5, `${k.id} basis`);
    assert.equal(k.values.length, 3);
  }
  const hl = KNOBS.find((k) => k.id === 'halfLifeSocial')!;
  assert.equal(hl.tag, 'DATA');
  assert.deepEqual([...hl.values], [0.3, 0.45, 0.75]);
  assert.equal(resolveParams('likely', 'opus_conservative').halfLifeSocial, 0.45);
});

await check('half-lives re-derive from the raw counts: Wave 2 0.36 d, Wave 1 0.41 d and 0.76 d', () => {
  assert.ok(Math.abs(P.halfLifeFromDrop(210, 28, 21.5)! - 0.36) < 0.01);
  assert.ok(Math.abs(P.halfLifeFromDrop(44, 8)! - 0.41) < 0.01);
  assert.ok(Math.abs(P.halfLifeFromDrop(110, 44)! - 0.76) < 0.01);
});

await check('pool sizes sum to exactly 12,000 / 25,000 / 46,000', () => {
  for (const [s, total] of [['worst', 12000], ['likely', 25000], ['hyper', 46000]] as const) {
    const p = resolveParams(s, 'blended');
    assert.equal(p.poolCore + p.poolAdj + p.poolJcult + p.poolBands + p.poolCasual, total, s);
  }
  // Partner-page-only fans are extra people on top of the pool, reachable only through a partner post.
  assert.equal(pop.n, 25000 + Math.round(likely.poolPartnerOnly));
  for (let i = pop.partnerOnlyStart; i < pop.segEnd[0]!; i++) assert.equal(pop.channels[i], 1 << 4, 'partner-only fan follows only partner pages');
});

await check('"150k" answers are left-censored: a share rejects even a 150k ticket, overall > 5%', () => {
  let n150 = 0;
  let below = 0;
  let rejectAll = 0;
  let nHanoi = 0;
  for (let i = 0; i < pop.pinnedCount; i++) {
    if (pop.loc[i] === 3) continue;
    nHanoi++;
    if (acceptance(pop.wtpK[i]!, 150, likely.wtpSoftK) < 0.5) rejectAll++;
    if (rows.filter((r) => r.trustW > 0)[i]?.price === '150k') {
      n150++;
      if (pop.wtpK[i]! < 150) below++;
    }
  }
  assert.ok(n150 > 20, 'enough 150k answers');
  assert.ok(below / n150 > 0.15 && below / n150 < 0.5, `below150 share ${(below / n150).toFixed(2)}`);
  assert.ok(rejectAll / nHanoi > 0.05, `reject-150k share ${(rejectAll / nHanoi).toFixed(3)}`);
});

await check('partners are disjoint and mutual; some real answers are paired with each other', () => {
  let pinnedPairs = 0;
  for (let i = 0; i < pop.n; i++) {
    const j = pop.dyad[i]!;
    if (j < 0) continue;
    assert.notEqual(j, i);
    assert.equal(pop.dyad[j], i, `dyad ${i}<->${j}`);
    if (i < pop.pinnedCount && j < pop.pinnedCount) pinnedPairs++;
  }
  assert.ok(pinnedPairs > 0);
});

const visual = runWorld(pop, cfg, likely, runSeedFor(42, 0), macroFor(42, 0, likely, true), true);

await check('one ticket = one person: paidTickets equals people marked bought (and not comp)', () => {
  const st = visual.state!;
  let bought = 0;
  for (let i = 0; i < pop.n; i++) if (st.flags[i]! & T.F_BOUGHT && !(st.flags[i]! & T.F_COMP)) bought++;
  assert.equal(visual.summary.paidTickets, bought);
  const s = visual.summary;
  assert.equal(s.pinnedBuyers + s.wave1Buyers + s.coldBuyers + s.partnerJoins + s.referralParties + s.doorBuyers, s.paidTickets, 'source buckets add up');
  const tiers = s.ticketsByTier;
  assert.equal(tiers.early_bird + tiers.standard + tiers.late + tiers.door + tiers.vip, s.paidTickets, 'tier counts add up');
  assert.ok(s.paidTickets <= s.sellableCap);
});

await check('referrals never target the sharer\'s own partner', () => {
  const log: number[] = [];
  setReferralLog(log);
  const hyper = resolveParams('hyper', 'gemini_active');
  for (let r = 0; r < 6; r++) runWorld(pop, cfg, hyper, runSeedFor(9, r), macroFor(9, r, hyper, true), false);
  setReferralLog(null);
  assert.ok(log.length > 10, `referrals seen: ${log.length / 2}`);
  for (let k = 0; k < log.length; k += 2) assert.notEqual(pop.dyad[log[k]!], log[k + 1]!, 'referral hit partner');
});

await check('tickets per buying group land near the calibrated target (1.32 likely, or capped partner ceiling), with no multiplier anywhere', () => {
  const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 42, runIndices: [0, 1, 2, 3, 4, 5, 6, 7] });
  const ratio = res.reduce((a, r) => a + r.partyRatio, 0) / res.length;
  const coupling = res[0]!.coupling!;
  if (coupling.capped) {
    assert.ok(ratio > 1.15 && ratio <= coupling.targetRatio + 0.02, `likely ratio ${ratio.toFixed(3)}`);
    assert.ok(Math.abs(ratio - coupling.achievedRatio) < 0.06, `likely ratio ${ratio.toFixed(3)} vs calibrated ${coupling.achievedRatio.toFixed(3)}`);
  } else {
    assert.ok(Math.abs(ratio - 1.32) < 0.12, `likely ratio ${ratio.toFixed(3)}`);
  }
  const big = { ...cfg, venues: { ...cfg.venues, hub: { ...cfg.venues.hub, capacity: 5000 } } };
  const resH = runSpecSync({ pinned: rows, cfg: big, popCfg: big, scenario: 'worst', preset: 'blended', overrides: {}, masterSeed: 42, runIndices: [0, 1, 2, 3, 4, 5] });
  const ratioW = resH.reduce((a, r) => a + r.partyRatio, 0) / resH.length;
  assert.ok(Math.abs(ratioW - 1.15) < 0.12, `worst ratio ${ratioW.toFixed(3)}`);
});

await check('no budget -> no break-even odds and no net; a budget turns both on', () => {
  const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 3, runIndices: [0, 1, 2, 3] });
  const s = summarize(res, { scenario: 'likely', preset: 'blended', seed: 3 }, cfg);
  assert.equal(s.breakEvenOdds, null);
  assert.equal(s.netProfitVnd, null);
  for (const r of res) assert.equal(r.netProfitVnd, null);
  assert.ok(s.contributionVnd.p50 !== 0);
  const withBudget = { ...cfg, venues: { ...cfg.venues, hub: { ...cfg.venues.hub, fixedBudgetVnd: 1_000_000 } } };
  const s2 = summarize(
    runSpecSync({ pinned: rows, cfg: withBudget, popCfg: withBudget, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 3, runIndices: [0, 1, 2, 3] }),
    { scenario: 'likely', preset: 'blended', seed: 3 },
    withBudget,
  );
  assert.notEqual(s2.breakEvenOdds, null);
  assert.ok(s2.netProfitVnd !== null);
  // A dated bill turns them on as well, with no budget figure at all.
  const withBill = copy(cfg);
  withBill.cash.bills = [newBill('t1', 'Test bill', 1_000_000)];
  const s3 = summarize(runSpecSync({ ...spec(withBill), masterSeed: 3, runIndices: runs(4) }), { scenario: 'likely', preset: 'blended', seed: 3 }, withBill);
  assert.ok(s3.netProfitVnd !== null && s3.breakEvenOdds !== null);
});

await check('the shipped defaults hold no budget and badge prices as the public selling.md proposal', () => {
  const d = defaultDraftConfig();
  assert.equal(d.venues.hub.fixedBudgetVnd, null);
  assert.equal(d.venues.dai_nam.fixedBudgetVnd, null);
  assert.equal(d.priceSource, 'proposal');
  assert.equal(d.venues.hub.capacityTag, 'ASSUMPTION');
  // Float and bills are private team numbers: the shipped defaults hold none.
  assert.equal(d.cash.floatVnd, null);
  assert.equal(d.cash.bills.length, 0);
});

await check('REQ-018: single highest ticket, rounded after EB, capped for every tier, days 0 through 20 only', () => {
  assert.deepEqual(quoteTickets([190, 190], 25, 0).paidVnd, [142_000, 190_000]);
  assert.deepEqual(quoteTickets([190, 400, 200], 25, 20).paidVnd, [190_000, 300_000, 200_000]);
  assert.equal(quoteTickets([800], 25, 0).couponVnd, 150_000);
  assert.equal(quoteTickets([900, 1200], 25, 20).couponVnd, 150_000);
  assert.equal(quoteTickets([190], 25, 21).couponVnd, 0);
  assert.equal(quoteTickets([190], 25, -1).couponVnd, 0);
  assert.equal(quoteTickets([190], 30, 0).couponVnd, 0);
  assert.deepEqual(quoteTickets([190, 190], 25, 1, 10), { paidVnd: [127_800, 171_000], couponVnd: 48_000, pairDiscountVnd: 33_200 });
});

await check('two linked coupon holders pay as one account; discounted tickets and full-price preorders reconcile', () => {
  const draft = copy(cfg);
  draft.prices.ebK = 190;
  draft.vipCap = 0;
  draft.venues.hub.capacity = 2;
  draft.venues.hub.comps = 0;
  draft.beats = [];
  for (const item of T.MERCH_ITEMS) draft.merch[item].mode = item === 'charm' ? 'preorder' : 'off';
  const pair = syntheticRows(2).map(row => ({
    ...row, isRemote: false, loc: 'hanoi' as const, area: ['tay_ho'], isAuth: true, couponPct: 25, trustW: 1,
    intent: 'first_week', slot: 'either', vibe: 'either', dates: [], group: 'pair', merch: ['charm'],
  }));
  const params = { ...likely, firstWeekSpeed: 1, pFirstWeek: 1, pWave1Only: 0, attachRate: 1, preorderShareSmall: 1 };
  const roster = buildPopulation(draft, params, pair, 42);
  roster.dyad[0] = 1;
  roster.dyad[1] = 0;
  roster.pJoin = 1;
  roster.wtpK.fill(1_000, 0, 2);
  const result = runWorld(roster, draft, params, 42, NEUTRAL_MACRO, false).summary;
  assert.equal(result.partnerJoins, 1);
  assert.equal(result.couponRedemptions, 1);
  assert.equal(result.ebDiscountVnd, 20_000);
  assert.equal(result.couponDiscountVnd, 48_000);
  assert.equal(result.ticketReceiptsVnd, 332_000);
  assert.equal(result.merchRevenueVnd, 2 * draft.merch.charm.priceK * 1000);
  assert.equal(result.cumInflowVnd[6], 332_000 + result.merchRevenueVnd);
});

await check('coupons: only in the first 21 days, never more than 150k off, one ticket per order', () => {
  const st = visual.state!;
  const p = cfg.prices;
  for (let i = 0; i < pop.n; i++) {
    if (!(st.flags[i]! & T.F_BOUGHT)) continue;
    const d = st.dayBought[i]!;
    const list = [0, p.ebK, p.standardK, p.lateK, p.doorK, p.vipK][st.tier[i]!]!;
    const paid = st.paidK[i]!;
    if (st.tier[i] === T.TIER_VIP && paid > p.vipK - 1) continue; // upgrade adds the VIP step on top of what was paid
    const payer = st.via[i] === T.VIA_PARTNER ? st.joinedWith[i]! : i;
    if (pop.couponPct[payer]! === 0 || d >= cfg.couponDays) assert.ok(paid >= list - 1e-6 || st.tier[i] === T.TIER_VIP, `no coupon expected for ${i}`);
    else assert.ok(list - paid <= cfg.couponCapK + 1e-6, 'coupon cap');
  }
});

await check('pre-orders leave no dead stock; booth leftovers and sales add up to the stock', () => {
  for (const item of T.MERCH_ITEMS) {
    const m = visual.summary.merch[item];
    const d = cfg.merch[item];
    const stock = d.mode === 'booth' || d.mode === 'both' ? d.boothStock : 0;
    assert.equal(m.boothSold + m.leftover, stock, `${item} stock`);
    assert.equal(m.boothSold + m.stockouts, m.boothDemand, `${item} demand`);
    if (d.mode === 'preorder') assert.equal(m.leftover, 0, `${item} preorder dead stock`);
    assert.equal(m.cogsVnd, (m.preorderUnits + stock) * d.costK * 1000, `${item} cogs`);
  }
});

await check('same seed, same world; a "lever" that changes nothing moves nothing (common random numbers)', async () => {
  const a = runWorld(pop, cfg, likely, 1234, NEUTRAL_MACRO, false).summary;
  const b = runWorld(pop, cfg, likely, 1234, NEUTRAL_MACRO, false).summary;
  assert.deepEqual(a, b);
  const base = { pinned: rows, cfg, popCfg: cfg, scenario: 'likely' as const, preset: 'blended' as const, overrides: {}, masterSeed: 5 };
  const t = await runTornado(syncExecutor, base, [{ id: 'noop', label: { en: 'x', vi: 'x' }, apply: (c, o) => ({ cfg: c, overrides: o }) }], 6);
  assert.equal(t.levers[0]!.dTickets, 0);
  assert.equal(t.levers[0]!.dContributionVnd, 0);
});

await check('referral farm prior: Beta(3,2) + live 26/43 -> Beta(29,19), mean 0.604, scale 1.0 today', () => {
  const post = P.farmPosterior(26, 43);
  assert.equal(post.alpha, 29);
  assert.equal(post.beta, 19);
  assert.ok(Math.abs(post.mean - 0.604) < 0.001);
  assert.equal(P.farmScale(26, 43), 1);
  assert.ok(P.farmScale(26, 60) < 1);
});

await check('honesty: unobserved / early / calibrated; suppressed cells and pre-launch zeros are skipped', () => {
  assert.equal(P.honesty(0), 'unobserved');
  assert.equal(P.honesty(12), 'early');
  assert.equal(P.honesty(30), 'calibrated');
  const rowsIn = [
    { bucket: 'first_week', surveyedClean: 80, paidBuyers: 0, suppressed: false },
    { bucket: 'depends', surveyedClean: 84, paidBuyers: null, suppressed: true },
  ];
  const predicted = { first_week: { mean: 12, lo: 7, hi: 17 }, depends: { mean: 3, lo: 1, hi: 6 } };
  const knobs = { first_week: 0.4, depends: 0.12 };
  const before = P.intentParity(rowsIn, predicted, knobs, false);
  assert.equal(before[0]!.verdict, 'not_on_sale');
  assert.equal(before[0]!.suggested, null);
  const after = P.intentParity([{ ...rowsIn[0]!, paidBuyers: 30 }, rowsIn[1]!], predicted, knobs, true);
  assert.equal(after[1]!.verdict, 'suppressed');
  assert.equal(after[1]!.multiplier, null);
  assert.equal(after[0]!.verdict, 'above');
  assert.equal(after[0]!.status, 'calibrated');
  // 30 real vs 12 expected, pulled toward 1 by five tickets' worth of prior: (5 + 30) / (5 + 12).
  assert.ok(Math.abs(after[0]!.multiplier! - 35 / 17) < 1e-9);
  assert.ok(after[0]!.suggested! > 0.4 && after[0]!.suggested! <= 1);
  assert.equal(P.intentParity([{ ...rowsIn[0]!, paidBuyers: 11 }], predicted, knobs, true)[0]!.verdict, 'inside');
  const tier = P.tierMixUpdate({ eb: 0.3, std: 0.7 }, { eb: 100, std: 3 }, true);
  assert.equal(tier.skippedBecauseCensored, true);
  assert.ok(Math.abs(tier.shares.eb! - 0.3) < 1e-9);
});

await check('Opus and Gemini presets differ where the advisors disagree; blended sits between', () => {
  const o = resolveParams('likely', 'opus_conservative');
  const g = resolveParams('likely', 'gemini_active');
  const b = resolveParams('likely', 'blended');
  assert.ok(o.partnerActivation < b.partnerActivation && b.partnerActivation < g.partnerActivation);
  assert.ok(o.tetReach < g.tetReach);
});

await check('example personas are deterministic; real answers only get an alias', () => {
  const a = personaFor(42, 100, 1, 'cau_giay');
  const b = personaFor(42, 100, 1, 'cau_giay');
  assert.deepEqual(a, b);
  assert.ok(a.age >= 18 && a.age <= 25);
  assert.equal(realAlias(41), 'REAL SURVEY #R-041');
});

await check('newsvendor box count sits at the critical ratio and beats a too-big order', () => {
  const demand = Array.from({ length: 100 }, (_, i) => 20 + (i % 21));
  const s = sweetSpot('charm', demand, 30, 10, 200);
  assert.ok(s.bestStock >= 30 && s.bestStock <= 40, `best ${s.bestStock}`);
  assert.ok(s.expectedProfitAtBestVnd > s.expectedProfitAtCurrentVnd);
});

await check('snapshots score only later Vietnam days and distinguish unobserved cash from a real zero', () => {
  const curve = {
    createdAt: '2027-01-16T17:00:00Z', launchDate: '2027-01-16',
    p10: [1, 2, 3], p50: [2, 4, 6], p90: [3, 6, 9],
    cashP10: [100, 200, 300], cashP50: [200, 400, 600], cashP90: [300, 600, 900],
  };
  const known = [{ day: 0, cumTickets: 1, cumCashVnd: 0 }, { day: 1, cumTickets: 2, cumCashVnd: 150 }];
  assert.equal(scoreSnapshot(curve, known).daysCompared, 0);
  const future = scoreSnapshot(curve, [...known, { day: 2, cumTickets: 5, cumCashVnd: null }]);
  assert.equal(future.daysCompared, 1);
  assert.equal(future.mape, 0.2);
  assert.equal(future.coverage80, 1);
  assert.equal(future.cashCoverage80, null);
  assert.equal(scoreSnapshot(curve, [{ day: 2, cumTickets: 0, cumCashVnd: 0 }]).cashCoverage80, 0);
});

await check('accuracy: no sales yet reads as no_sales_yet', () => {
  const sc = scoreSnapshot({ createdAt: '', launchDate: '2027-01-09', p10: [0, 1], p50: [0, 2], p90: [1, 3] }, []);
  assert.equal(sc.verdict, 'no_sales_yet');
});

await check('VIP is an add-on: offering the pack never costs a ticket, in any paired world', () => {
  const noVip = copy(cfg);
  noVip.vipCap = 0;
  const a = runSpecSync({ ...spec(cfg), runIndices: runs(24) });
  const b = runSpecSync({ ...spec(noVip), runIndices: runs(24) });
  a.forEach((w, k) => assert.ok(w.paidTickets >= b[k]!.paidTickets, 'run ' + k + ': ' + w.paidTickets + ' with VIP vs ' + b[k]!.paidTickets + ' without'));
  assert.ok(avg(a.map((w) => w.ticketsByTier.vip)) > 1, 'some VIP packs sell');
  assert.ok(avg(a.map((w) => w.grossTicketVnd)) > avg(b.map((w) => w.grossTicketVnd)), 'VIP adds money');
});

await check('door buyers are at the door: none of them is a no-show', () => {
  const st = visual.state!;
  let door = 0;
  for (let i = 0; i < pop.n; i++) {
    if (st.tier[i] !== T.TIER_DOOR) continue;
    door++;
    assert.ok(st.flags[i]! & T.F_CHECKED_IN, 'door buyer ' + i + ' checked in');
  }
  assert.equal(door, visual.summary.doorBuyers);
});

await check('Early Bird can end on a day as well as on a ticket count', () => {
  const boxed = copy(cfg);
  boxed.ebDays = 7;
  const w = runWorld(pop, boxed, likely, runSeedFor(42, 1), NEUTRAL_MACRO, true);
  const st = w.state!;
  let late = 0;
  for (let i = 0; i < pop.n; i++) if (st.tier[i] === T.TIER_EB && st.dayBought[i]! >= 7) late++;
  assert.equal(late, 0);
  assert.ok(w.summary.ticketsByTier.standard > visual.summary.ticketsByTier.standard, 'more full-price tickets once Early Bird is boxed');
});

await check('the launch post follows the launch date; posts outside the sales window are reported, not silently lost', () => {
  assert.equal(cfg.launchDate, '2027-01-10');
  const moved = copy(cfg);
  moved.launchDate = '2027-01-16';
  const cal = buildCalendar(moved, { tetReach: 1, tetWallet: 1, examDampener: 1 });
  assert.equal(cal.beats.find((b) => b.id === 'launch')!.day, 0);
  assert.ok(cal.droppedBeats.some((b) => b.id === 'color_fiesta'), 'a 10 Jan post falls before a 16 Jan opening');
  assert.equal(resolveDay('show-7', moved), cal.showDay - 7);
  assert.equal(resolveDay('launch+3', moved), 3);
  assert.equal(resolveDay('2027-01-20', moved), 4);
  const saved = mergeDraft({ ...cfg, launchDate: '2027-01-09' });
  assert.equal(saved.launchDate, '2027-01-09');
  const base = buildCalendar(saved, { tetReach: 1, tetWallet: 1, examDampener: 1 });
  assert.equal(base.droppedBeats.length, 0);
});

await check('an old saved draft opens: launch post becomes "launch day", cash starts empty, junk is dropped', () => {
  const v1 = copy(cfg) as unknown as Record<string, unknown>;
  v1.version = 1;
  delete v1.cash;
  delete v1.ebDays;
  (v1.beats as { id: string; date: string }[]).find((b) => b.id === 'launch')!.date = '2027-01-09';
  const up = mergeDraft(v1);
  assert.equal(up.version, 2);
  assert.equal(up.beats.find((b) => b.id === 'launch')!.date, 'launch+0');
  assert.equal(up.ebDays, null);
  assert.deepEqual(up.cash, { floatVnd: null, bills: [], autoPrintBill: true });
  const messy = mergeDraft({ version: 2, cash: { floatVnd: -5, bills: [null, 7, { label: 'ok', amountVnd: 100.4, depositVnd: 999 }], autoPrintBill: false } });
  assert.equal(messy.cash.floatVnd, 0);
  assert.equal(messy.cash.bills.length, 1);
  assert.equal(messy.cash.bills[0]!.depositVnd, 100, 'up-front part cannot exceed the bill');
  assert.equal(messy.cash.autoPrintBill, false);
  assert.equal(mergeDraft('nonsense').version, 2);
});

const billed = copy(cfg);
billed.cash.floatVnd = 1_000_000;
billed.cash.bills = [
  { id: 'hall', label: 'Test hall', amountVnd: 6_000_000, depositVnd: 1_000_000, depositDue: 'launch-4', balanceDue: 'show+0', venue: 'hub', enabled: true, source: 'test' },
  { id: 'kit', label: 'Test kit', amountVnd: 2_000_000, depositVnd: 1_000_000, depositDue: 'launch+7', balanceDue: 'show+3', venue: 'any', enabled: true, source: 'test' },
  { id: 'other_hall', label: 'Other hall', amountVnd: 9_000_000, depositVnd: 0, depositDue: 'launch+0', balanceDue: 'show+0', venue: 'dai_nam', enabled: true, source: 'test' },
  { id: 'off', label: 'Switched off', amountVnd: 4_000_000, depositVnd: 0, depositDue: 'launch+0', balanceDue: 'show+0', venue: 'any', enabled: false, source: 'test' },
];

await check('bills: deposit and balance on their own dates, other-venue and switched-off bills left out', () => {
  const sched = scheduleFor(billed);
  const showDay = buildCalendar(billed, { tetReach: 1, tetWallet: 1, examDampener: 1 }).showDay;
  assert.deepEqual(
    sched.map((p) => [p.billId, p.part, p.amountVnd, p.day]),
    [
      ['hall', 'deposit', 1_000_000, -1],
      ['kit', 'deposit', 1_000_000, 7],
      [PRINT_BILL_ID, 'print', 0, showDay - billed.merchLockDays],
      ['hall', 'balance', 5_000_000, showDay],
      ['kit', 'balance', 1_000_000, showDay + 1],
    ],
  );
  const old = copy(cfg);
  old.venues.hub.fixedBudgetVnd = 3_000_000;
  assert.ok(scheduleFor(old).some((p) => p.billId === BUDGET_BILL_ID && p.day === showDay), 'the old single budget is one bill on show day');
  // A move to a venue with no bill of its own would look free: the comparison has to say so.
  const moved = copy(billed);
  moved.venue = 'dai_nam';
  assert.equal(venueBillGap(billed, moved), false, 'both venues carry a hall bill: like for like');
  const oneSided = copy(billed);
  oneSided.cash.bills = oneSided.cash.bills.filter((b) => b.id !== 'other_hall');
  const oneSidedMoved = copy(oneSided);
  oneSidedMoved.venue = 'dai_nam';
  assert.equal(venueBillGap(oneSided, oneSidedMoved), true, 'only one venue has a hall bill: not like for like');
  assert.equal(venueBillGap(oneSidedMoved, oneSided), true);
  assert.equal(venueBillGap(oneSided, oneSided), false, 'same venue: nothing to flag');
  const over = copy(billed);
  over.cash.bills = [{ ...over.cash.bills[0]!, depositVnd: 99_000_000 }];
  assert.deepEqual(scheduleFor(over).filter((p) => p.billId === 'hall').map((p) => [p.part, p.amountVnd]), [['deposit', 6_000_000]], 'an up-front part above the bill is counted as the whole bill, once');
});

await check('cash ledger: every dong in and out is counted once; the lowest point and each bill line up', () => {
  const res = runSpecSync({ ...spec(billed), runIndices: runs(12) });
  const sched = scheduleFor(billed);
  for (const w of res as World[]) {
    const last = w.cumNetCashVnd.length - 1;
    assert.equal(w.cumNetCashVnd.length, w.cumTickets.length + 1, 'one extra slot: settled after the show');
    assert.equal(w.grossTicketVnd - w.ebDiscountVnd - w.couponDiscountVnd - w.pairDiscountVnd, w.ticketReceiptsVnd);
    assert.equal(w.ticketReceiptsVnd, w.cumCashVnd.at(-1));
    assert.equal(w.cumInflowVnd[last], w.ticketReceiptsVnd + w.merchRevenueVnd, 'money in = discounted tickets + undiscounted merch');
    assert.equal(w.printBillVnd, w.merchCogsVnd + w.vipPackCogsVnd + w.giftCardCogsVnd, 'print run = what this world has to print');
    assert.equal(w.billsTotalVnd, 8_000_000);
    assert.equal(w.cumNetCashVnd[last], w.cumInflowVnd[last]! - w.billsTotalVnd - w.printBillVnd, 'end position');
    assert.equal(w.netProfitVnd, w.cumNetCashVnd[last], 'net = where the money ends up');
    assert.equal(w.preLaunchNetVnd, -1_000_000, 'the hall deposit is due before any ticket sells');
    assert.equal(w.minNetCashVnd, Math.min(w.preLaunchNetVnd, ...w.cumNetCashVnd.map((close, day) => close - w.cumInflowVnd[day]! + (w.cumInflowVnd[day - 1] ?? 0))), 'low before same-day receipts');
    assert.equal(w.billCashBeforeVnd.length, sched.length);
    assert.equal(w.billCashBeforeVnd[0], 0, 'nothing in the account before the first bill (float left out)');
    assert.equal(w.contributionBeforeFixedVnd, w.cumInflowVnd[last]! - w.printBillVnd, 'contribution is the same money before the entered bills');
  }
  const s = summarize(res, { scenario: 'likely', preset: 'blended', seed: 42 }, billed);
  assert.equal(s.runway.floatVnd, 1_000_000);
  assert.equal(s.runway.payments.length, sched.length);
  assert.equal(s.runway.payments[0]!.coveredShare, 1, 'the float covers the pre-launch deposit exactly');
  assert.equal(s.netCashCurve.p50.length, s.salesDays + 1);
  assert.equal(s.runway.shortOdds, res.filter((w) => 1_000_000 + w.minNetCashVnd < 0).length / res.length);
  // Printing counted by the team's own bills instead: the model's print run drops out of the ledger.
  const own = copy(billed);
  own.cash.autoPrintBill = false;
  const w2 = runSpecSync({ ...spec(own), runIndices: [0] })[0]!;
  assert.equal(w2.printBillVnd, 0);
  assert.equal(w2.cumNetCashVnd[w2.cumNetCashVnd.length - 1], w2.cumInflowVnd[w2.cumInflowVnd.length - 1]! - 8_000_000);
  assert.equal(w2.paidTickets, res[0]!.paidTickets, 'bills never change who buys');
});

await check('one roster, nested crowds: a smaller pool guess switches people off, it never reshuffles them', () => {
  const big = populationFor({ ...spec(cfg), runIndices: [] });
  assert.ok(big.n >= 46000, 'the roster holds the largest scenario crowd');
  const world = (scen: 'worst' | 'likely' | 'hyper') => runWorld(big, cfg, resolveParams(scen, 'blended'), 77, NEUTRAL_MACRO, true);
  const w = world('worst');
  const l = world('likely');
  const h = world('hyper');
  assert.ok(Math.abs(w.summary.crowdSize - (12000 + 500)) < 400, 'worst crowd ' + w.summary.crowdSize);
  assert.ok(Math.abs(l.summary.crowdSize - (25000 + 1500)) < 500, 'likely crowd ' + l.summary.crowdSize);
  assert.equal(h.summary.crowdSize, big.n, 'hyper uses the whole roster');
  for (let i = 0; i < big.n; i++) {
    if (w.state!.inWorld[i]) assert.ok(l.state!.inWorld[i], 'worst crowd sits inside likely');
    if (l.state!.inWorld[i]) assert.ok(h.state!.inWorld[i], 'likely crowd sits inside hyper');
  }
});

await check('a guess changed for one run does what it does in the editor: pools, price limits and group size all bite', () => {
  const base = runSpecSync({ ...spec(cfg), runIndices: runs(16) });
  const withKnob = (o: Record<string, number>) => runSpecSync({ ...spec(cfg), overrides: o, runIndices: runs(16) });
  const smallCore = withKnob({ poolCore: 1200, poolAdj: 5000 });
  assert.ok(avg(smallCore.map((w) => w.crowdSize)) < avg(base.map((w) => w.crowdSize)) - 3500, 'crowd shrinks');
  assert.ok(avg(smallCore.map((w) => w.paidTickets)) < avg(base.map((w) => w.paidTickets)), 'fewer tickets from a smaller pool');
  const tight = withKnob({ wtpDeflator: 0.8 });
  assert.ok(avg(tight.map((w) => w.paidTickets)) < avg(base.map((w) => w.paidTickets)), 'tighter wallets sell less');
  const solo = withKnob({ partyTarget: 1.1 });
  assert.ok(avg(solo.map((w) => w.partyRatio)) < avg(base.map((w) => w.partyRatio)) - 0.08, 'smaller groups');
  const split = withKnob({ below150Share: 0.6 });
  assert.ok(avg(split.map((w) => w.paidTickets)) <= avg(base.map((w) => w.paidTickets)), 'more "150k" answers under 150k never sells more');
});

await check('"all guesses varied": every free guess stays inside its range, pinned guesses do not move, the spread widens', () => {
  const pinnedCfg = copy(cfg);
  pinnedCfg.knobOverrides = { cvrWarm: 0.05 };
  const base = { ...spec(pinnedCfg), popCfg: pinnedCfg, spread: 'range' as const };
  const free = variedKnobs('blended', pinnedCfg.knobOverrides);
  assert.ok(free.length > 40 && !free.includes('cvrWarm') && !free.includes('pairLinkShare'));
  const draws = runs(400).map((r) => paramsForRun(base, r));
  for (const id of free) {
    const def = KNOBS.find((k) => k.id === id)!;
    const lo = Math.min(knobValue(def, 'worst', 'blended'), knobValue(def, 'hyper', 'blended'));
    const hi = Math.max(knobValue(def, 'worst', 'blended'), knobValue(def, 'hyper', 'blended'));
    const mid = knobValue(def, 'likely', 'blended');
    const xs = draws.map((p) => p[id]);
    for (const x of xs) assert.ok(x >= lo - 1e-9 && x <= hi + 1e-9, id + ' out of range: ' + x);
    const cautious = xs.filter((x) => (knobValue(def, 'worst', 'blended') < mid ? x < mid : x > mid)).length / xs.length;
    assert.ok(cautious > 0.38 && cautious < 0.62, id + ': about half the worlds sit on the cautious side of likely (' + cautious.toFixed(2) + ')');
  }
  for (const p of draws) assert.equal(p.cvrWarm, 0.05);
  // A data-derived multiplier (the referral-credit correction) scales a guess without freezing it.
  assert.ok(free.includes('kReferral'));
  const scaled = runs(60).map((r) => paramsForRun({ ...base, scales: { kReferral: 0.5 } }, r));
  scaled.forEach((p, r) => assert.ok(Math.abs(p.kReferral - draws[r]!.kReferral * 0.5) < 1e-12, 'run ' + r + ': scaled referral guess'));
  assert.ok(new Set(scaled.map((p) => p.kReferral)).size > 50, 'the scaled guess still varies from world to world');
  const own = copy(pinnedCfg);
  own.knobOverrides = { ...own.knobOverrides, kReferral: 0.05 };
  assert.equal(paramsForRun({ ...spec(own), popCfg: own, spread: 'range' as const, scales: { kReferral: 0.5 } }, 3).kReferral, 0.05, 'a guess the team set by hand is left alone');
  assert.equal(paramsForRun({ ...spec(cfg), scales: { kReferral: 0.5 } }, 0).kReferral, paramsForRun(spec(cfg), 0).kReferral * 0.5);
  const point = runSpecSync({ ...spec(cfg), runIndices: runs(60) });
  const range = runSpecSync({ ...spec(cfg), spread: 'range', runIndices: runs(60) });
  const width = (xs: World[]) => {
    const t = xs.map((w) => w.paidTickets).sort((a, b) => a - b);
    return t[Math.floor(t.length * 0.9)]! - t[Math.floor(t.length * 0.1)]!;
  };
  assert.ok(width(range) > width(point), 'range ' + width(range) + ' vs point ' + width(point));
});

await check('friend and referral tuning lands on target on any crowd, and says so when it cannot', () => {
  for (const seed of [101, 202, 303]) {
    const c = populationFor({ ...spec(cfg), masterSeed: seed, runIndices: [] }).coupling!;
    assert.ok(Math.abs(c.achievedK - c.targetK) < 0.012, 'seed ' + seed + ': referral groups per group ' + c.achievedK.toFixed(3) + ' vs ' + c.targetK);
    assert.ok(c.achievedRatio <= c.targetRatio + 0.02, 'seed ' + seed + ': tickets per group ' + c.achievedRatio.toFixed(3));
    if (!c.capped) assert.ok(Math.abs(c.achievedRatio - c.targetRatio) < 0.02);
  }
  const hyper = populationFor({ ...spec(cfg), scenario: 'hyper', runIndices: [] }).coupling!;
  assert.equal(hyper.capped, true, 'one friend each cannot reach 1.55 tickets per group, and the readout admits it');
  assert.equal(hyper.pJoin, 1);
});

await check('reality check: not on sale reads as not on sale; real counts pick out the worlds that look like them', () => {
  const res = runSpecSync({ ...spec(billed), runIndices: runs(80) }) as World[];
  const s = summarize(res, { scenario: 'likely', preset: 'blended', seed: 42 }, billed);
  const pre = N.nowcast(res, [], -5, 1_000_000)!;
  assert.equal(pre.status, 'not_on_sale');
  assert.deepEqual(pre.finalTickets, s.paidTickets, 'before sales the re-read is the forecast itself');
  // Reality tracks the median world for three weeks.
  const d = 20;
  const real = Math.round(s.curve.p50[d]!);
  const mid = N.nowcast(res, [{ day: 3, cumTickets: Math.round(s.curve.p50[3]!), cumCashVnd: null }, { day: d, cumTickets: real, cumCashVnd: null }], d, 1_000_000)!;
  assert.equal(mid.status, 'ok');
  assert.equal(mid.verdict, 'inside');
  assert.equal(mid.method, 'matched_worlds');
  assert.ok(mid.percentile > 0.3 && mid.percentile < 0.7, 'percentile ' + mid.percentile);
  assert.equal(mid.curve.p50[d], real, 'the re-read starts from the real count');
  assert.ok(mid.finalTickets.p50 >= real);
  assert.ok(mid.finalTickets.p90 - mid.finalTickets.p10 < s.paidTickets.p90 - s.paidTickets.p10, 'knowing three weeks of sales narrows the range');
  // Reality runs far below every world: say so, and scale the rest of the campaign down.
  const cold = N.nowcast(res, [{ day: d, cumTickets: 2, cumCashVnd: 300_000 }], d, 1_000_000)!;
  assert.equal(cold.verdict, 'below');
  assert.equal(cold.method, 'pace_scaled');
  assert.equal(cold.actualCashVnd, 300_000);
  assert.equal(cold.cashCurve.p50[d], 300_000, 'the ticket-money re-read starts from the real money');
  assert.equal(mid.cashCurve.p50.length, mid.curve.p50.length);
  assert.ok(mid.cashCurve.p50[mid.cashCurve.p50.length - 1]! >= mid.cashCurve.p50[d]!);
  assert.ok(cold.finalTickets.p50 < s.paidTickets.p10, 'a cold start pulls the show-day read down');
  assert.ok(cold.shortOdds >= mid.shortOdds);
  // Day d is only judged once it is over: every world's number for a day is its end-of-day count.
  const running = N.checkpoints(s, [{ day: d, cumTickets: real, cumCashVnd: null }], d);
  assert.equal(running[2]!.actualTickets, null, 'a day still in progress is not judged');
  assert.equal(running[1]!.actualTickets, 0, 'a finished day with no order row sold nothing');
  const cps = N.checkpoints(s, [{ day: d, cumTickets: real, cumCashVnd: null }], d + 1);
  assert.deepEqual(cps.map((c) => c.kind), ['day1', 'week1', 'week3', 'day45', 'day77', 'eve', 'show']);
  assert.equal(cps[2]!.actualTickets, real);
  assert.equal(cps[2]!.verdict, 'inside');
  assert.equal(cps[3]!.actualTickets, null, 'a date still ahead has no real count');
  assert.equal(N.impliedPushVisits(246, 256, 107), 589);
  assert.equal(N.impliedPushVisits(246, 10, 4), null);
});

await check('survey intent curves count simulated signed-in buyers, not sold tickets or a clean-status proxy', () => {
  const res = runSpecSync({ ...spec(cfg), runIndices: runs(20) }) as World[];
  for (const w of res) {
    assert.equal(w.intentPaidCum.length, 4);
    for (const row of w.intentPaidCum) {
      assert.equal(row.length, w.cumTickets.length);
      for (let d = 1; d < row.length; d++) assert.ok(row[d]! >= row[d - 1]!, 'cumulative');
    }
    const held = w.intentPaidCum.reduce((a, row) => a + row[row.length - 1]!, 0);
    assert.ok(held <= w.paidTickets);
  }
  const s = summarize(res, { scenario: 'likely', preset: 'blended', seed: 42 }, cfg);
  const lastDay = s.salesDays - 1;
  assert.ok(s.intentPaidCurve[0]!.mean[lastDay]! > s.intentPaidCurve[3]!.mean[lastDay]!, '"first week" answers buy more than "just looking"');
  assert.ok(s.intentPaidCurve[0]!.mean[6]! > 0.5 * s.intentPaidCurve[0]!.mean[lastDay]!, 'and most of them in the first week');
  assert.ok(s.launchVisitors.p50 > 0);
});

await check('bills and refunds precede revenue; calendar ordering survives grouping, legacy budget never stacks', () => {
  const draft = copy(cfg);
  draft.cash.autoPrintBill = false;
  draft.venues.hub.fixedBudgetVnd = 9_000_000;
  const payment = (id: string, amount: number, due: string) =>
    ({ ...newBill(id, id, amount), depositVnd: 0, balanceDue: due, venue: 'hub' as const });
  draft.cash.bills = [
    payment('later', 20_000, 'launch-1'),
    payment('earlier', 10_000, 'launch-4'),
    payment('deposit', 250_000, 'launch+0'),
    { ...payment('refund', 50_000, 'launch+1'), refund: true },
    payment('balance', 500_000, 'launch+2'),
  ];
  const payments = scheduleFor(mergeDraft(draft));
  assert.deepEqual(payments.map(payment => payment.billId), ['earlier', 'later', 'deposit', 'refund', 'balance']);
  const flow = buildCashflow(payments, 0, 2, [300_000, 400_000, 700_000], [100_000, 0, 0], 500_000);
  assert.deepEqual(flow.billCashBeforeVnd, [0, -10_000, -30_000, 120_000, 170_000]);
  assert.equal(flow.refundsVnd, 50_000);
  assert.equal(flow.billsTotalVnd, 780_000);
  assert.equal(flow.minNetCashVnd, -330_000);
  assert.equal(flow.minNetCashDay, 2);
  assert.deepEqual(flow.cumNetCashVnd, [120_000, 170_000, 470_000, 470_000]);
  const world = runWorld(pop, draft, likely, 42, NEUTRAL_MACRO, false).summary;
  assert.equal(world.netProfitVnd, world.ticketReceiptsVnd + world.merchRevenueVnd - 830_000);
});

await check('finished-day comparison drops previews and partial days, carries gaps without inventing cash', () => {
  const sample = [{ day: cfg.launchDate, paidTickets: 1 }, { day: '2027-01-12', paidTickets: 4 }];
  for (const mode of [true, null]) assert.deepEqual(N.observedTickets(sample, cfg.launchDate, 2, mode), []);
  const days = N.observedTickets(sample, cfg.launchDate, 2, false);
  assert.deepEqual(N.finishedDays(days, 2, 10), [
    { day: 0, cumTickets: 1, cumCashVnd: null },
    { day: 1, cumTickets: 1, cumCashVnd: null },
  ]);
  assert.deepEqual(N.finishedDays([{ ...days[0]!, cumCashVnd: 123 }], 2, 10).map(point => point.cumCashVnd), [123, 123]);
});

await check('sold out: do not invent new tickets or preorders; retain upgrades and test bill coverage', () => {
  const example = {
    ...visual.summary,
    sellableCap: 10,
    cumTickets: [8, 10, 10],
    cumCashVnd: [800_000, 1_000_000, 1_000_000],
    upgradesByDayVnd: [0, 0, 0],
    preordersByDayVnd: [0, 200_000, 0],
    cumInflowVnd: [800_000, 1_200_000, 1_200_000, 1_200_000],
    cumNetCashVnd: [800_000, 1_200_000, 100_000, 100_000],
  };
  const read = (world: World, cumTickets: number, cumCashVnd: number) =>
    N.nowcast(Array.from({ length: 20 }, () => world), [{ day: 0, cumTickets, cumCashVnd }], 0, 0)!;
  const full = read(example, 10, 1_000_000);
  assert.equal(full.finalTicketCashVnd.p50, 1_000_000);
  assert.equal(full.endBalance.p50, -100_000);
  assert.equal(full.shortOdds, 1);
  const almost = read(example, 9, 900_000);
  assert.equal(almost.finalTicketCashVnd.p50, 1_000_000);
  assert.equal(almost.endBalance.p50, 0);
  const upgraded = read({
    ...example, sellableCap: 2, cumTickets: [2, 2, 2], cumCashVnd: [332_000, 532_000, 532_000],
    upgradesByDayVnd: [0, 200_000, 0], preordersByDayVnd: [0, 0, 0],
    cumInflowVnd: [332_000, 532_000, 532_000, 532_000], cumNetCashVnd: [332_000, 532_000, 532_000, 532_000],
  }, 2, 332_000);
  assert.equal(upgraded.finalTicketCashVnd.p50, 532_000);
  assert.equal(upgraded.endBalance.p50, 532_000);
  assert.equal(read({ ...example, sellableCap: 120, cumTickets: [100, 120, 120] }, 1, 100_000).method, 'pace_scaled');
});

await check('every number the engine uses without a slider is listed with a tag', () => {
  assert.ok(FIXED_ASSUMPTIONS.length >= 10);
  for (const f of FIXED_ASSUMPTIONS) {
    assert.ok(['DATA', 'BENCHMARK', 'ASSUMPTION'].includes(f.tag), f.id);
    assert.ok(f.value.length > 0 && f.basis.length > 5, f.id);
  }
});

const t0 = performance.now();
const many = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 11, runIndices: Array.from({ length: 40 }, (_, r) => r) });
const ms = performance.now() - t0;
await check(`speed: 40 worlds on a roster of ${populationFor({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 11, runIndices: [] }).n.toLocaleString('en-US')} people in ${(ms / 1000).toFixed(2)} s (one thread)`, () => {
  assert.ok(ms < 40_000);
  assert.equal(many.length, 40);
});

if (process.argv.includes('--report')) {
  const levers = defaultLevers(cfg);
  void levers;
  for (const scen of ['worst', 'likely', 'hyper'] as const) {
    for (const preset of ['opus_conservative', 'blended', 'gemini_active'] as const) {
      const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: scen, preset, overrides: {}, masterSeed: 21, runIndices: Array.from({ length: 30 }, (_, r) => r) });
      const s = summarize(res, { scenario: scen, preset, seed: 21 }, cfg);
      console.log(
        `${scen.padEnd(6)} ${preset.padEnd(17)} tickets ${s.paidTickets.p10.toFixed(0)}/${s.paidTickets.p50.toFixed(0)}/${s.paidTickets.p90.toFixed(0)}  ratio ${s.partyRatio.p50.toFixed(2)}  ` +
          `mix pinned ${s.mix.pinned.p50} w1 ${s.mix.wave1.p50} cold ${s.mix.cold.p50} partner ${s.mix.partner.p50} ref ${s.mix.referral.p50} door ${s.mix.door.p50}  soldOut ${(s.soldOutShare * 100).toFixed(0)}%`,
      );
    }
  }
}

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log(`\nall ${step} checks passed`);
