// Teaser Wave 2 backend tests: marketing role, opaque tracking links & atomic claim race,
// unique-visitor event dedupe, profile attribution, Survey Wave 2 (logged-in coupon vs anonymous
// + post-signup coupon rescue), duplicate coupon prevention, and paid-order attribution roll-ups.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';

describe('teaser link tracking, survey wave 2, and coupons', () => {
  let db: TestDb;
  let mkt1: TestUser;
  let mkt2: TestUser;
  let admin: TestUser;
  let fan1: TestUser;
  let fan2: TestUser;
  let fan3: TestUser;

  before(async () => {
    db = await freshDb();
    await db.sql(`update public.settings set survey_ends_at = null where id = true`);
    await db.setClock('2027-02-08T14:00:00.000Z');
    mkt1 = await db.user('mkt1@example.test', 'marketing');
    mkt2 = await db.user('mkt2@example.test', 'marketing');
    admin = await db.user('admin@example.test', 'admin');
    fan1 = await db.user('fan1@example.test');
    fan2 = await db.user('fan2@example.test');
    fan3 = await db.user('fan3@example.test');
    await db.call(mkt1, 'update_me', { p_name: 'Kylain' });
    await db.call(mkt2, 'update_me', { p_name: 'dwmaanx' });
  });
  after(async () => { await db.close(); });

  test('staff role check accepts marketing and rejects unknown roles; fund_account_label default is neutral', async () => {
    assert.equal((await db.call(mkt1, 'me')).user.role, 'marketing');
    await assert.rejects(
      () => db.sql(`insert into public.staff (user_id, role) values ($1, 'bogus')`, [fan1.id]),
      /staff_role_check/,
    );
    const [col] = await db.sql<{ column_default: string }>(`
      select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'settings' and column_name = 'fund_account_label'
    `);
    assert.match(col.column_default, /Quỹ sự kiện/);
  });

  test('creates opaque 6-char codes and custom slugs, rejects taken slugs and open redirects', async () => {
    const auto = (await db.call(mkt1, 'staff_create_link', { p_label: 'First auto post' })).link;
    assert.match(auto.code, /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/, 'opaque 6-char safe alphabet');
    assert.equal(auto.seq, 1);
    assert.equal(auto.targetPath, '/');
    assert.equal(auto.platform, 'other');
    assert.equal(auto.claimedBy, null);
    assert.equal(auto.archived, false);

    const custom = (await db.call(mkt1, 'staff_create_link', {
      p_custom_code: 'vnrock_p1', p_label: 'VNRock pinned', p_target_path: '/survey',
    })).link;
    assert.equal(custom.code, 'vnrock_p1');
    assert.equal(custom.seq, 2);
    assert.equal(custom.targetPath, '/survey');

    const dup = await refused(db.call(mkt2, 'staff_create_link', { p_custom_code: 'VNROCK_P1' }), 'code_taken');
    assert.equal(dup.status, 409);
    assert.equal(dup.details.code, 'vnrock_p1');

    assert.equal((await refused(db.call(mkt1, 'staff_create_link', { p_custom_code: 'ab' }), 'bad_request')).details.field, 'customCode');
    assert.equal((await refused(db.call(mkt1, 'staff_create_link', { p_target_path: 'https://evil.test' }), 'bad_request')).details.field, 'targetPath');
    assert.equal((await refused(db.call(mkt1, 'staff_create_link', { p_target_path: '//evil.test' }), 'bad_request')).details.field, 'targetPath');
  });

  test('atomic link claim: concurrent race gives one winner and PT409 already_claimed with claimedBy hint', async () => {
    const link = (await db.call(mkt1, 'staff_create_link', { p_label: 'Race link' })).link;
    const results = await Promise.allSettled([
      db.call(mkt1, 'staff_claim_link', { p_code: link.code }),
      db.call(mkt2, 'staff_claim_link', { p_code: link.code }),
    ]);
    const won = results.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled');
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    assert.equal(won.length, 1, 'exactly one concurrent claimer wins');
    assert.equal(lost.length, 1, 'second claimer gets refused');

    const winner = won[0].value.link.claimedBy;
    assert.ok(winner.id === mkt1.id || winner.id === mkt2.id);
    assert.equal(lost[0].reason.code, 'already_claimed');
    assert.equal(lost[0].reason.status, 409);
    assert.deepEqual(lost[0].reason.details.claimedBy, winner);

    // Same user re-claiming their own link succeeds idempotently without changing claimedAt
    const winnerUser = winner.id === mkt1.id ? mkt1 : mkt2;
    const again = (await db.call(winnerUser, 'staff_claim_link', { p_code: link.code })).link;
    assert.equal(again.claimedAt, won[0].value.link.claimedAt);
    assert.equal((await refused(db.call(mkt1, 'staff_claim_link', { p_code: 'nope99' }), 'not_found')).status, 404);
  });

  test('partial link updates auto-detect platform, clear empty strings, and filter archived links', async () => {
    const link = (await db.call(mkt1, 'staff_create_link', { p_label: 'Initial' })).link;

    const fb = (await db.call(mkt1, 'staff_update_link', {
      p_code: link.code, p_post_url: 'https://www.facebook.com/groups/yrsk/posts/123',
    })).link;
    assert.equal(fb.platform, 'facebook');
    assert.equal(fb.label, 'Initial', 'null p_label preserves existing label');

    const tt = (await db.call(mkt1, 'staff_update_link', {
      p_code: link.code, p_post_url: 'https://vt.tiktok.com/ZS2xyz/', p_label: '',
    })).link;
    assert.equal(tt.platform, 'tiktok');
    assert.equal(tt.label, null, 'empty string clears label');

    // Explicit platform overrides auto-detect; empty string clears postUrl
    const flyer = (await db.call(mkt1, 'staff_update_link', {
      p_code: link.code, p_post_url: 'https://youtu.be/abc', p_platform: 'flyer',
    })).link;
    assert.equal(flyer.platform, 'flyer');
    const cleared = (await db.call(mkt1, 'staff_update_link', { p_code: link.code, p_post_url: '' })).link;
    assert.equal(cleared.postUrl, null);
    assert.equal(cleared.platform, 'flyer');

    // Bad URL / platform refused
    assert.equal((await refused(db.call(mkt1, 'staff_update_link', { p_code: link.code, p_post_url: 'javascript:alert(1)' }), 'bad_request')).details.field, 'postUrl');
    assert.equal((await refused(db.call(mkt1, 'staff_update_link', { p_code: link.code, p_platform: 'myspace' }), 'bad_request')).details.field, 'platform');

    // Archive hides by default, shows when p_include_archived = true
    await db.call(mkt1, 'staff_update_link', { p_code: link.code, p_archived: true });
    const active = (await db.call(mkt1, 'staff_list_links')).links;
    const all = (await db.call(mkt1, 'staff_list_links', { p_include_archived: true })).links;
    assert.equal(active.some((l: any) => l.code === link.code), false);
    assert.equal(all.some((l: any) => l.code === link.code && l.archived === true), true);
  });

  test('record_link_event dedupes refreshes, hides unknown codes quietly, and tracks first/last source on profile', async () => {
    const l1 = (await db.call(mkt1, 'staff_create_link', { p_custom_code: 'camp_one', p_target_path: '/teaser' })).link;
    const l2 = (await db.call(mkt1, 'staff_create_link', { p_custom_code: 'camp_two' })).link;

    // Unknown code returns { recorded: false } without error
    assert.deepEqual(
      await db.call(null, 'record_link_event', { p_code: 'doesnotexist', p_visitor_id: 'vis-anon-0001', p_event_type: 'visit' }),
      { recorded: false },
    );

    // Same visitor refreshing 4 times counts as 1 visit
    for (let i = 0; i < 4; i++) {
      assert.deepEqual(
        await db.call(null, 'record_link_event', { p_code: l1.code, p_visitor_id: 'vis-anon-0001', p_event_type: 'visit' }),
        { recorded: true, targetPath: '/teaser' },
      );
    }
    await db.call(null, 'record_link_event', { p_code: l1.code, p_visitor_id: 'vis-anon-0001', p_event_type: 'survey_start' });

    // Logged-in visitor sets first_source once and updates last_source on subsequent links
    await db.call(fan1, 'record_link_event', { p_code: l1.code, p_visitor_id: 'vis-fan1-0001', p_event_type: 'visit' });
    await db.call(fan1, 'record_link_event', { p_code: l2.code, p_visitor_id: 'vis-fan1-0001', p_event_type: 'visit' });
    const [prof] = await db.sql(`select first_source, last_source from public.profiles where user_id = $1`, [fan1.id]);
    assert.deepEqual(prof, { first_source: 'camp_one', last_source: 'camp_two' });

    // Validation errors
    assert.equal((await refused(db.call(null, 'record_link_event', { p_code: l1.code, p_visitor_id: 'short', p_event_type: 'visit' }), 'bad_request')).details.field, 'visitorId');
    assert.equal((await refused(db.call(null, 'record_link_event', { p_code: l1.code, p_visitor_id: 'vis-anon-0001', p_event_type: 'click' }), 'bad_request')).details.field, 'eventType');

    const row = (await db.call(mkt1, 'staff_list_links')).links.find((x: any) => x.code === 'camp_one');
    assert.equal(row.metrics.visits, 2);
    assert.equal(row.metrics.surveyStarts, 1);
  });

  test('Survey Wave 2: logged-in coupon, anonymous + rescue claim, duplicate prevention, and funnel + ticket attribution', async () => {
    const link = (await db.call(mkt1, 'staff_create_link', { p_custom_code: 'wave2_fb' })).link;

    // 4 unique visitors land on /p/wave2_fb
    for (const v of ['vis-f1-00001', 'vis-f2-00002', 'vis-anon-003', 'vis-anon-004']) {
      await db.call(null, 'record_link_event', { p_code: link.code, p_visitor_id: v, p_event_type: 'visit' });
    }
    await db.call(null, 'record_link_event', { p_code: link.code, p_visitor_id: 'vis-f1-00001', p_event_type: 'survey_start' });
    await db.call(null, 'record_link_event', { p_code: link.code, p_visitor_id: 'vis-f2-00002', p_event_type: 'survey_start' });

    // 1. Logged-in submission auto-issues 1 account-bound W2- coupon; resubmitting updates answers & returns the SAME coupon
    const sub1 = await db.call(fan1, 'submit_survey', {
      p_answers: { budget: '200k', songs: ['Say It'] }, p_visitor_id: 'vis-f1-00001', p_link_code: link.code,
    });
    assert.ok(sub1.responseId > 0);
    assert.match(sub1.coupon.code, /^W2-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.equal(sub1.coupon.source, 'wave2_survey');
    assert.equal(sub1.coupon.discountVnd, null);
    assert.equal(sub1.coupon.discountPct, 10);
    assert.equal(sub1.coupon.shareable, false);
    assert.equal(sub1.coupon.maxUses, 1);
    assert.equal(sub1.coupon.usesCount, 0);
    assert.equal(sub1.coupon.status, 'active');
    assert.equal(sub1.reward.completed, true);
    assert.equal(sub1.reward.discountPct, 10);
    assert.match(sub1.reward.referralCode, /^[abcdefghjkmnpqrstuvwxyz23456789]{7}$/);

    // Percentage bounds check on coupons.discount_pct (1..100) and idempotent 10% backfill
    await assert.rejects(
      () => db.sql(`update public.coupons set discount_pct = 0 where code = $1`, [sub1.coupon.code]),
      /discount_pct/,
    );
    await assert.rejects(
      () => db.sql(`update public.coupons set discount_pct = 101 where code = $1`, [sub1.coupon.code]),
      /discount_pct/,
    );
    await db.sql(`update public.coupons set discount_pct = null, shareable = true, max_uses = 2 where code = $1`, [sub1.coupon.code]);
    const refSql = readFileSync(new URL('../../supabase/migrations/20261205010000_survey_referrals_and_account_discount.sql', import.meta.url), 'utf8');
    const latestSql = readFileSync(new URL('../../supabase/migrations/20261206010000_survey_quality_and_antifarm.sql', import.meta.url), 'utf8');
    await db.sql(refSql);
    await db.sql(refSql);
    // Restore latest submit_survey / credit_survey_referral definitions after replaying historical migration
    await db.sql(latestSql);
    const afterNorm = (await db.call(fan1, 'my_coupons')).coupons[0];
    assert.deepEqual([afterNorm.discountPct, afterNorm.shareable, afterNorm.maxUses], [10, false, 1], 'migration normalizes existing Wave 2 coupons idempotently');

    // Non-wave2 survey versions keep discountPct null until explicitly configured
    const w3 = await db.call(fan3, 'submit_survey', {
      p_answers: { q: 'hi' }, p_visitor_id: 'vis-f3-wave3', p_survey_version: 'wave3',
    });
    assert.equal(w3.coupon.source, 'wave3_survey');
    assert.equal(w3.coupon.discountPct, null);
    await db.sql(`delete from public.coupons where code = $1`, [w3.coupon.code]);
    await db.sql(`delete from public.survey_responses where id = $1`, [w3.responseId]);

    // Resubmitting from a second device updates the same response and never duplicates coupon or metrics
    const sub1Again = await db.call(fan1, 'submit_survey', {
      p_answers: { budget: '250k', songs: ['Say It', 'Hitchcock'] }, p_visitor_id: 'vis-f1-device2', p_link_code: link.code,
    });
    assert.equal(sub1Again.responseId, sub1.responseId);
    assert.equal(sub1Again.coupon.code, sub1.coupon.code);

    // 2. Anonymous submission returns coupon: null and reward: null, then gets rescued via claim_survey_coupon after signup
    const anon1 = await db.call(null, 'submit_survey', {
      p_answers: { budget: '150k' }, p_visitor_id: 'vis-f2-00002', p_link_code: link.code,
    });
    assert.equal(anon1.coupon, null);
    assert.equal(anon1.reward, null);

    // Wrong visitorId is 404
    assert.equal((await refused(db.call(fan2, 'claim_survey_coupon', { p_response_id: anon1.responseId, p_visitor_id: 'wrong-visitor' }), 'not_found')).status, 404);

    // Concurrent rescue race for fan2 produces exactly one coupon
    const [claimA, claimB] = await Promise.all([
      db.call(fan2, 'claim_survey_coupon', { p_response_id: anon1.responseId, p_visitor_id: 'vis-f2-00002' }),
      db.call(fan2, 'claim_survey_coupon', { p_response_id: anon1.responseId, p_visitor_id: 'vis-f2-00002' }),
    ]);
    assert.equal(claimA.responseId, anon1.responseId);
    assert.equal(claimA.coupon.code, claimB.coupon.code);
    assert.match(claimA.coupon.code, /^W2-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.equal(claimA.coupon.discountVnd, null);
    assert.equal(claimA.coupon.discountPct, 10);
    assert.equal(claimA.coupon.shareable, false);
    assert.equal(claimA.coupon.maxUses, 1);
    assert.equal(claimA.coupon.usesCount, 0);
    assert.equal(claimA.reward.completed, true);
    assert.equal(claimA.reward.discountPct, 10);
    assert.notEqual(claimA.coupon.code, sub1.coupon.code);

    // Another account trying to claim fan2's already-attached response gets 403 not_allowed
    assert.equal((await refused(db.call(fan3, 'claim_survey_coupon', { p_response_id: anon1.responseId, p_visitor_id: 'vis-f2-00002' }), 'not_allowed')).status, 403);

    // 3. Another anonymous submission stays anonymous (and unknown link code does not block submission)
    const anon2 = await db.call(null, 'submit_survey', {
      p_answers: { budget: '200k' }, p_visitor_id: 'vis-anon-003', p_link_code: link.code,
    });
    assert.equal(anon2.coupon, null);

    // If fan1 (who already has a wave2 response & coupon) tries to rescue an anonymous wave2 response,
    // it cleanly returns their existing coupon without duplicating coupons
    const anonExtra = await db.call(null, 'submit_survey', {
      p_answers: { budget: '200k' }, p_visitor_id: 'vis-extra-005', p_link_code: 'stale_unknown_code',
    });
    const fan1Rescue = await db.call(fan1, 'claim_survey_coupon', { p_response_id: anonExtra.responseId, p_visitor_id: 'vis-extra-005' });
    assert.equal(fan1Rescue.coupon.code, sub1.coupon.code, 'returns existing coupon cleanly without duplicating');

    // my_coupons returns only caller's coupons
    const fan1Coupons = (await db.call(fan1, 'my_coupons')).coupons;
    const fan2Coupons = (await db.call(fan2, 'my_coupons')).coupons;
    const fan3Coupons = (await db.call(fan3, 'my_coupons')).coupons;
    assert.deepEqual(fan1Coupons.map((c: any) => c.code), [sub1.coupon.code]);
    assert.deepEqual(fan2Coupons.map((c: any) => c.code), [claimA.coupon.code]);
    assert.deepEqual(fan3Coupons, []);

    // Bad survey payloads refused
    assert.equal((await refused(db.call(null, 'submit_survey', { p_answers: {}, p_visitor_id: 'vis-anon-003' }), 'bad_request')).details.field, 'answers');
    assert.equal((await refused(db.call(null, 'submit_survey', { p_answers: [1, 2], p_visitor_id: 'vis-anon-003' }), 'bad_request')).details.field, 'answers');

    // 4. Paid order attributed to wave2_fb rolls up into staff_list_links ticketsSold & revenueVnd
    const ord = (await db.call(fan1, 'place_order', {
      p_buyer: BUYER,
      p_items: [{ seatId: 'E1', tierId: 'vip' }, { seatId: 'E2', tierId: 'early-bird' }],
      p_source: link.code,
    })).order;
    await db.call(fan1, 'test_pay', { p_code: ord.code });

    const linkRow = (await db.call(mkt1, 'staff_list_links')).links.find((l: any) => l.code === link.code);
    assert.deepEqual(linkRow.metrics, {
      visits: 4,
      surveyStarts: 2,
      surveyCompletedAuth: 2, // fan1 + rescued fan2
      surveyCompletedAnon: 1, // vis-anon-003
      signups: 2,
      conversionPct: 75, // 3 / 4 = 75.0%
      ticketsSold: 2,
      revenueVnd: 550000,
    });

    // 5. staff_survey_summary rolls up totals, byDay, and privacy-safe recent responses
    const summary = await db.call(admin, 'staff_survey_summary');
    assert.equal(summary.version, 'wave2');
    assert.equal(summary.totalResponses, 4); // fan1, fan2 (rescued), anon2, anonExtra
    assert.equal(summary.signedUpResponses, 2);
    assert.equal(summary.anonymousResponses, 2);
    assert.equal(summary.couponsIssued, 2);
    assert.equal(summary.byDay.length, 1);
    assert.deepEqual([summary.byDay[0].auth, summary.byDay[0].anon], [2, 2]);
    assert.equal(summary.recent.length, 4);
    assert.equal('userId' in summary.recent[0], false, 'no userId leaked in summary');
    assert.equal('visitorId' in summary.recent[0], false, 'no visitorId leaked in summary');
    assert.equal('email' in summary.recent[0], false, 'no email leaked in summary');
  });

  test('viral survey referral boost: 10 -> 15 -> 20 -> 25 -> 25 cap, anon rescue credit, anti-self & anti-duplicate', async () => {
    const clean = await freshDb();
    try {
      await clean.sql(`update public.settings set survey_ends_at = null where id = true`);
      const host = await clean.user('host@example.test');
      const f1 = await clean.user('ref1@example.test');
      const f2 = await clean.user('ref2@example.test');
      const f3 = await clean.user('ref3@example.test');
      const f4 = await clean.user('ref4@example.test');
      const a = await clean.user('admin-ref@example.test', 'admin');

      // Before completing survey, my_survey_reward reports uncompleted 0%
      assert.deepEqual(await clean.call(host, 'my_survey_reward'), {
        completed: false, discountPct: 0, basePct: 10, bonusPerReferralPct: 5,
        maxPct: 25, referralCount: 0, maxReferrals: 3, referralCode: null, couponStatus: null,
      });
      await refused(clean.call(null, 'my_survey_reward'), '42501');

      // Host completes survey (even with an unknown/invalid referral code -> never blocks!)
      const hostSub = await clean.call(host, 'submit_survey', {
        p_answers: { hype: 'max' }, p_visitor_id: 'vis-host-0001', p_referrer_code: 'nope999',
      });
      const hostCode = hostSub.reward.referralCode as string;
      assert.match(hostCode, /^[abcdefghjkmnpqrstuvwxyz23456789]{7}$/);
      assert.deepEqual(hostSub.reward, {
        completed: true, discountPct: 10, basePct: 10, bonusPerReferralPct: 5,
        maxPct: 25, referralCount: 0, maxReferrals: 3, referralCode: hostCode, couponStatus: 'active',
      });

      // Self-referral attempt gives ZERO bonus
      await clean.call(host, 'submit_survey', {
        p_answers: { hype: 'still max' }, p_visitor_id: 'vis-host-0002', p_referrer_code: hostCode,
      });
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 10);
      assert.equal((await clean.call(host, 'my_survey_reward')).referralCount, 0);

      // Friend #1 completes directly logged in with host's code -> host climbs 10% -> 15%
      const s1 = await clean.call(f1, 'submit_survey', {
        p_answers: { hype: 'yes' }, p_visitor_id: 'vis-ref1-0001', p_referrer_code: hostCode.toUpperCase(),
      });
      assert.equal(s1.reward.discountPct, 10);
      assert.notEqual(s1.reward.referralCode, hostCode);
      let hr = await clean.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [15, 1]);

      // Duplicate submission from Friend #1 does NOT credit again
      await clean.call(f1, 'submit_survey', {
        p_answers: { hype: 'updated' }, p_visitor_id: 'vis-ref1-0002', p_referrer_code: hostCode,
      });
      hr = await clean.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [15, 1]);

      // Friend #2 submits anonymously with p_referrer_code -> no credit yet, then rescues via claim_survey_coupon -> 15% -> 20%!
      const anon2 = await clean.call(null, 'submit_survey', {
        p_answers: { hype: 'anon first' }, p_visitor_id: 'vis-ref2-0001', p_referrer_code: hostCode,
      });
      assert.equal(anon2.reward, null);
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 15, 'anon response does not credit until signed up');
      const rescue2 = await clean.call(f2, 'claim_survey_coupon', { p_response_id: anon2.responseId, p_visitor_id: 'vis-ref2-0001' });
      assert.equal(rescue2.reward.discountPct, 10);
      assert.match(rescue2.reward.referralCode, /^[abcdefghjkmnpqrstuvwxyz23456789]{7}$/);
      hr = await clean.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [20, 2]);

      // Friend #3 -> 20% -> 25% (MAX)
      await clean.call(f3, 'submit_survey', {
        p_answers: { hype: '3' }, p_visitor_id: 'vis-ref3-0001', p_referrer_code: hostCode,
      });
      hr = await clean.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [25, 3]);

      // Friend #4 -> referralCount reaches 4, discountPct stays HARD CAPPED at 25%
      await clean.call(f4, 'submit_survey', {
        p_answers: { hype: '4' }, p_visitor_id: 'vis-ref4-0001', p_referrer_code: hostCode,
      });
      hr = await clean.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [25, 4]);
      assert.equal((await clean.call(host, 'my_coupons')).coupons[0].discountPct, 25);

      // Admin /staff/accounts exposes referralCode and referralCount cleanly
      const acct = (await clean.call(a, 'staff_list_accounts', { p_q: 'host@example.test' })).accounts[0];
      assert.equal(acct.referralCode, hostCode);
      assert.equal(acct.referralCount, 4);
    } finally { await clean.close(); }
  });
});
