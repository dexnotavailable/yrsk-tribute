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
const { KNOBS, resolveParams, defaultDraftConfig } = await import('../src/staff/projection/model/priors.ts');
const { buildPopulation, acceptance } = await import('../src/staff/projection/model/agents.ts');
const { runWorld, macroFor, setReferralLog, NEUTRAL_MACRO } = await import('../src/staff/projection/model/step.ts');
const { runSpecSync, summarize, runTornado, syncExecutor, sweetSpot, defaultLevers, runSeedFor } = await import('../src/staff/projection/model/optimize.ts');
const P = await import('../src/staff/projection/calib/posterior.ts');
const { personaFor, realAlias } = await import('../src/staff/projection/model/personas.ts');
const { hash32 } = await import('../src/staff/projection/model/rng.ts');
const { scoreSnapshot } = await import('../src/staff/projection/calib/accuracy.ts');

type Pinned = import('../src/staff/projection/model/types.ts').PinnedSurvey;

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
const pop = buildPopulation(cfg, likely, 'likely', rows, 42);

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
  assert.equal(pop.n, 25000);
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

await check('tickets per buying group land near the target (1.32 likely), with no multiplier anywhere', () => {
  const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 42, runIndices: [0, 1, 2, 3, 4, 5, 6, 7] });
  const ratio = res.reduce((a, r) => a + r.partyRatio, 0) / res.length;
  assert.ok(Math.abs(ratio - 1.32) < 0.12, `likely ratio ${ratio.toFixed(3)}`);
  const big = { ...cfg, venues: { ...cfg.venues, hub: { ...cfg.venues.hub, capacity: 5000 } } };
  const resH = runSpecSync({ pinned: rows, cfg: big, popCfg: big, scenario: 'worst', preset: 'blended', overrides: {}, masterSeed: 42, runIndices: [0, 1, 2, 3, 4, 5] });
  const ratioW = resH.reduce((a, r) => a + r.partyRatio, 0) / resH.length;
  assert.ok(Math.abs(ratioW - 1.15) < 0.12, `worst ratio ${ratioW.toFixed(3)}`);
});

await check('no budget -> no break-even odds and no net; a budget turns both on', () => {
  const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 3, runIndices: [0, 1, 2, 3] });
  const s = summarize(res, { scenario: 'likely', preset: 'blended', seed: 3 });
  assert.equal(s.breakEvenOdds, null);
  assert.equal(s.netProfitVnd, null);
  for (const r of res) assert.equal(r.netProfitVnd, null);
  assert.ok(s.contributionVnd.p50 !== 0);
  const withBudget = { ...cfg, venues: { ...cfg.venues, hub: { ...cfg.venues.hub, fixedBudgetVnd: 1_000_000 } } };
  const s2 = summarize(
    runSpecSync({ pinned: rows, cfg: withBudget, popCfg: withBudget, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 3, runIndices: [0, 1, 2, 3] }),
    { scenario: 'likely', preset: 'blended', seed: 3 },
  );
  assert.notEqual(s2.breakEvenOdds, null);
  assert.ok(s2.netProfitVnd !== null);
});

await check('the shipped defaults hold no budget and badge prices as the public selling.md proposal', () => {
  const d = defaultDraftConfig();
  assert.equal(d.venues.hub.fixedBudgetVnd, null);
  assert.equal(d.venues.dai_nam.fixedBudgetVnd, null);
  assert.equal(d.priceSource, 'proposal');
  assert.equal(d.venues.hub.capacityTag, 'ASSUMPTION');
});

await check('coupons: only in the first 21 days, never more than 150k off, one ticket per person', () => {
  const st = visual.state!;
  const p = cfg.prices;
  for (let i = 0; i < pop.n; i++) {
    if (!(st.flags[i]! & T.F_BOUGHT)) continue;
    const d = st.dayBought[i]!;
    const list = [0, p.ebK, p.standardK, p.lateK, p.doorK, p.vipK][st.tier[i]!]!;
    const paid = st.paidK[i]!;
    if (st.tier[i] === T.TIER_VIP && paid > p.vipK - 1) continue; // upgrade adds the VIP step on top of what was paid
    if (pop.couponPct[i]! === 0 || d >= cfg.couponDays) assert.ok(paid >= list - 1e-6 || st.tier[i] === T.TIER_VIP, `no coupon expected for ${i}`);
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
  const before = P.intentPosteriors(rowsIn, { first_week: 0.4, depends: 0.12 }, false);
  assert.equal(before.first_week!.skipped, 'not_on_sale');
  assert.ok(Math.abs(before.first_week!.mean - 0.4) < 1e-9);
  const after = P.intentPosteriors([{ ...rowsIn[0]!, paidBuyers: 30 }, rowsIn[1]!], { first_week: 0.4, depends: 0.12 }, true);
  assert.equal(after.depends!.skipped, 'suppressed');
  assert.ok(Math.abs(after.depends!.mean - 0.12) < 1e-9);
  assert.equal(after.first_week!.status, 'calibrated');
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

await check('accuracy: no sales yet reads as no_sales_yet', () => {
  const sc = scoreSnapshot({ createdAt: '', launchDate: '2027-01-09', p10: [0, 1], p50: [0, 2], p90: [1, 3] }, []);
  assert.equal(sc.verdict, 'no_sales_yet');
});

const t0 = performance.now();
const many = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: 'likely', preset: 'blended', overrides: {}, masterSeed: 11, runIndices: Array.from({ length: 40 }, (_, r) => r) });
const ms = performance.now() - t0;
await check(`speed: 40 worlds of 25,000 people in ${(ms / 1000).toFixed(2)} s (one thread)`, () => {
  assert.ok(ms < 40_000);
  assert.equal(many.length, 40);
});

if (process.argv.includes('--report')) {
  const levers = defaultLevers(cfg);
  void levers;
  for (const scen of ['worst', 'likely', 'hyper'] as const) {
    for (const preset of ['opus_conservative', 'blended', 'gemini_active'] as const) {
      const res = runSpecSync({ pinned: rows, cfg, popCfg: cfg, scenario: scen, preset, overrides: {}, masterSeed: 21, runIndices: Array.from({ length: 30 }, (_, r) => r) });
      const s = summarize(res, { scenario: scen, preset, seed: 21 });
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
