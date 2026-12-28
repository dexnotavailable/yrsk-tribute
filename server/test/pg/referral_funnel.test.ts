// REQ-013: Staff-only /r/<code> personal referral funnel tracking tests against local Postgres 17.
// Verifies strict separation from /p/ marketing links, self-click rejection, anon->rescue linking,
// role gates, deduplicated totals vs per-referrer ticket/VND attribution, staff_reset_survey cleanup,
// account_summary_json.referralMetrics, and idempotent backfill.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';

describe('referral funnel tracking (/r/<code>)', () => {
  let db: TestDb;
  let admin: TestUser;
  let marketing: TestUser;
  let door: TestUser;
  let bot: TestUser;
  let hostA: TestUser;
  let hostB: TestUser;
  let fan1: TestUser;
  let fan2: TestUser;
  let fan3: TestUser;
  let codeA = '';
  let codeB = '';

  before(async () => {
    db = await freshDb();
    await db.sql(`update public.settings set survey_ends_at = null where id = true`);
    await db.setClock('2027-02-08T14:00:00.000Z');
    admin = await db.user('admin-rf@example.test', 'admin');
    marketing = await db.user('mkt-rf@example.test', 'marketing');
    door = await db.user('door-rf@example.test', 'door');
    bot = await db.user('bot-rf@example.test', 'stats');
    hostA = await db.user('hosta-rf@example.test');
    hostB = await db.user('hostb-rf@example.test');
    fan1 = await db.user('fan1-rf@example.test');
    fan2 = await db.user('fan2-rf@example.test');
    fan3 = await db.user('fan3-rf@example.test');
    await db.call(hostA, 'update_me', { p_name: 'Host Alpha' });
    await db.call(hostB, 'update_me', { p_name: 'Host Beta' });

    codeA = (await db.call(hostA, 'submit_survey', {
      p_answers: { q: 'a' }, p_visitor_id: 'vis-hosta-0001',
    })).reward.referralCode;
    codeB = (await db.call(hostB, 'submit_survey', {
      p_answers: { q: 'b' }, p_visitor_id: 'vis-hostb-0001',
    })).reward.referralCode;
  });
  after(async () => { await db.close(); });

  test('record_referral_event validates input, dedupes refreshes, blocks self-clicks, and never pollutes /p/ attribution', async () => {
    // Unknown code returns { recorded: false } quietly
    assert.deepEqual(
      await db.call(null, 'record_referral_event', { p_code: 'nope999', p_visitor_id: 'vis-rf-00001', p_event_type: 'visit' }),
      { recorded: false },
    );

    // Self-click while logged in as hostA is rejected quietly
    assert.deepEqual(
      await db.call(hostA, 'record_referral_event', { p_code: codeA, p_visitor_id: 'vis-hosta-self', p_event_type: 'visit' }),
      { recorded: false },
    );

    // Validation errors -> 400 bad_request
    assert.equal(
      (await refused(db.call(null, 'record_referral_event', { p_code: codeA, p_visitor_id: 'short', p_event_type: 'visit' }), 'bad_request')).details.field,
      'visitorId',
    );
    assert.equal(
      (await refused(db.call(null, 'record_referral_event', { p_code: codeA, p_visitor_id: 'vis-rf-00001', p_event_type: 'click' }), 'bad_request')).details.field,
      'eventType',
    );

    // Page refreshes dedupe cleanly (4 refreshes = 1 unique visit), case-insensitive code
    for (let i = 0; i < 4; i++) {
      assert.deepEqual(
        await db.call(null, 'record_referral_event', { p_code: codeA.toUpperCase(), p_visitor_id: 'vis-fan1-rf01', p_event_type: 'visit' }),
        { recorded: true },
      );
    }
    await db.call(null, 'record_referral_event', { p_code: codeA, p_visitor_id: 'vis-fan1-rf01', p_event_type: 'survey_start' });

    // Authenticated visit records cleanly and NEVER sets profiles.first_source / last_source (/p/ isolation)
    await db.call(fan1, 'record_referral_event', { p_code: codeA, p_visitor_id: 'vis-fan1-rf01', p_event_type: 'visit' });
    const [prof] = await db.sql(`select first_source, last_source from public.profiles where user_id = $1`, [fan1.id]);
    assert.equal(prof, undefined, 'record_referral_event does not touch /p/ profile attribution');
    const [teCount] = await db.sql(`select count(*)::int n from public.tracking_events`);
    assert.equal(teCount.n, 0, '/r/ events never enter /p/ tracking_events');
  });

  test('submit_survey, claim_survey_coupon, ticket revenue dedupe, staff_referral_stats role gates, and account_summary.referralMetrics', async () => {
    // Role gates on staff_referral_stats: anon 42501, buyer/door/bot 403, marketing & admin 200
    await refused(db.call(null, 'staff_referral_stats'), '42501');
    for (const u of [fan1, door, bot]) {
      assert.equal((await refused(db.call(u, 'staff_referral_stats'), 'not_allowed')).status, 403);
    }

    // Add 3 more unique visitors to codeA (total 4 visits on codeA)
    for (const v of ['vis-fan2-rf02', 'vis-anon-rf03', 'vis-bounc-04']) {
      await db.call(null, 'record_referral_event', { p_code: codeA, p_visitor_id: v, p_event_type: 'visit' });
    }
    await db.call(null, 'record_referral_event', { p_code: codeA, p_visitor_id: 'vis-fan2-rf02', p_event_type: 'survey_start' });

    // fan1 submits signed-in via codeA (twice from 2 devices -> counts once!)
    await db.call(fan1, 'submit_survey', {
      p_answers: { q: '1' }, p_visitor_id: 'vis-fan1-rf01', p_referrer_code: codeA,
    });
    await db.call(fan1, 'submit_survey', {
      p_answers: { q: '1-edit' }, p_visitor_id: 'vis-fan1-dev2', p_referrer_code: codeA,
    });

    // fan2 submits anonymously via codeA -> counted under surveyCompletedAnon first, then rescued via claim_survey_coupon -> moves to Auth + signup!
    const anon2 = await db.call(null, 'submit_survey', {
      p_answers: { q: '2' }, p_visitor_id: 'vis-fan2-rf02', p_referrer_code: codeA,
    });
    let stats = await db.call(marketing, 'staff_referral_stats');
    let rowA = stats.referrers.find((r: any) => r.referralCode === codeA);
    assert.deepEqual([rowA.metrics.surveyCompletedAuth, rowA.metrics.surveyCompletedAnon], [1, 1]);

    await db.call(fan2, 'claim_survey_coupon', { p_response_id: anon2.responseId, p_visitor_id: 'vis-fan2-rf02' });

    // One anonymous visitor completes and stays anonymous
    await db.call(null, 'submit_survey', {
      p_answers: { q: '3' }, p_visitor_id: 'vis-anon-rf03', p_referrer_code: codeA,
    });

    // fan1 ALSO clicks hostB's referral link (cross-referrer touch) before buying 2 tickets (550,000 VND)
    await db.call(fan1, 'record_referral_event', { p_code: codeB, p_visitor_id: 'vis-fan1-rfb1', p_event_type: 'visit' });
    const ord = (await db.call(fan1, 'place_order', {
      p_buyer: BUYER,
      p_items: [{ seatId: 'G1', tierId: 'vip' }, { seatId: 'G2', tierId: 'early-bird' }],
    })).order;
    await db.call(fan1, 'test_pay', { p_code: ord.code });

    // hostA buying their own ticket must NEVER count as referred sales
    const selfOrd = (await db.call(hostA, 'place_order', {
      p_buyer: BUYER, p_items: [{ seatId: 'G3', tierId: 'vip' }],
    })).order;
    await db.call(hostA, 'test_pay', { p_code: selfOrd.code });

    stats = await db.call(admin, 'staff_referral_stats');
    rowA = stats.referrers.find((r: any) => r.referralCode === codeA);
    const rowB = stats.referrers.find((r: any) => r.referralCode === codeB);

    // Ordering: hostA (4 visits) before hostB (1 visit) before fan1/fan2 (0 visits)
    assert.equal(stats.referrers[0].referralCode, codeA);
    assert.equal(stats.referrers[1].referralCode, codeB);

    assert.equal(rowA.userId, hostA.id);
    assert.equal(rowA.email, 'hosta-rf@example.test');
    assert.equal(rowA.name, 'Host Alpha');
    assert.equal(rowA.discountPct, 20, '10% base + 2 credited referrals = 20%');
    assert.equal(rowA.creditedReferrals, 2);
    assert.ok(rowA.lastActivityAt !== null);
    assert.deepEqual(rowA.metrics, {
      visits: 4,
      surveyStarts: 2,
      surveyCompletedAuth: 2, // fan1 + rescued fan2
      surveyCompletedAnon: 1, // vis-anon-rf03
      signups: 2,
      conversionPct: 75, // 3 / 4 = 75.0%
      ticketsSold: 2,
      revenueVnd: 550000,
    });

    // hostB also sees fan1's tickets in per-referrer attribution, while totals deduplicate ticketsSold & revenueVnd!
    assert.equal(rowB.metrics.visits, 1);
    assert.equal(rowB.metrics.ticketsSold, 2);
    assert.equal(rowB.metrics.revenueVnd, 550000);
    assert.deepEqual(stats.totals, {
      activeReferrers: 4, // hostA, hostB, fan1, fan2
      sharersWithClicks: 2, // hostA, hostB
      visits: 5,
      surveyStarts: 2,
      signups: 2,
      surveyCompletedAuth: 2,
      surveyCompletedAnon: 1,
      creditedReferrals: 2,
      conversionPct: 60, // 3 / 5 = 60.0%
      ticketsSold: 2, // deduplicated (not 4!)
      revenueVnd: 550000, // deduplicated (not 1,100,000!)
    });

    // Limit clamp works cleanly
    const limited = await db.call(marketing, 'staff_referral_stats', { p_limit: 1 });
    assert.equal(limited.referrers.length, 1);
    assert.equal(limited.totals.activeReferrers, 4);

    // account_summary_json exposes referralMetrics when referralCode exists, and null when absent
    const acctHostA = (await db.call(admin, 'staff_list_accounts', { p_q: 'hosta-rf@example.test' })).accounts[0];
    assert.deepEqual(acctHostA.referralMetrics, rowA.metrics);
    const acctFan3 = (await db.call(admin, 'staff_list_accounts', { p_q: 'fan3-rf@example.test' })).accounts[0];
    assert.equal(acctFan3.referralCode, null);
    assert.equal(acctFan3.referralMetrics, null);
  });

  test('staff_reset_survey removes survey_complete referral event and backfill migration is idempotent', async () => {
    // Reset fan2 -> fan2's survey_complete event on codeA is removed and hostA's auth completions drop 2 -> 1
    await db.call(admin, 'staff_reset_survey', { p_user_id: fan2.id, p_reason: 'cleanup test friend' });
    const afterReset = await db.call(admin, 'staff_referral_stats');
    const rowA = afterReset.referrers.find((r: any) => r.referralCode === codeA);
    assert.equal(rowA.metrics.surveyCompletedAuth, 1);
    assert.equal(rowA.creditedReferrals, 1);
    assert.equal(rowA.discountPct, 15);

    // Simulate pre-migration survey_responses row (auth + anon) missing from referral_events, then re-run migration twice
    await db.sql(`
      insert into public.survey_responses (survey_version, user_id, visitor_id, referrer_code, answers)
      values
        ('wave2', $1, 'vis-backfill-auth', $2, '{"q":"bf"}'::jsonb),
        ('wave2', null, 'vis-backfill-anon', $2, '{"q":"bf2"}'::jsonb),
        ('wave2', $3, 'vis-backfill-self', $2, '{"q":"self"}'::jsonb)
      on conflict do nothing
    `, [fan3.id, codeB, hostB.id]);

    const sql = readFileSync(new URL('../../supabase/migrations/20261206000000_referral_funnel_tracking.sql', import.meta.url), 'utf8');
    await db.sql(sql);
    await db.sql(sql);

    const afterBackfill = await db.call(admin, 'staff_referral_stats');
    const rowB = afterBackfill.referrers.find((r: any) => r.referralCode === codeB);
    assert.equal(rowB.metrics.surveyCompletedAuth, 1, 'backfilled auth completion (self-referral excluded)');
    assert.equal(rowB.metrics.surveyCompletedAnon, 1, 'backfilled anon completion');
    assert.equal(rowB.metrics.signups, 1, 'backfilled signup for auth response only');
  });
});
