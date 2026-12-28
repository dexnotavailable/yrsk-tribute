// REQ-015: Survey timing telemetry, 7 quality flags, staff quality filters/overrides,
// and same-device referral self-farming prevention.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshDb, refused, DbError, type Caller, type TestDb, type TestUser } from './db.ts';

/** Call a public RPC with simulated PostgREST request.headers (e.g. cf-connecting-ip). */
async function callWithHeaders<T = any>(
  db: TestDb,
  who: Caller,
  headers: Record<string, string>,
  fn: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const client = await db.pool.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(headers)]);
    if (who === 'service') {
      await client.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
      await client.query('set local role service_role');
    } else if (who) {
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: who.id, role: 'authenticated', email: who.email }),
      ]);
      await client.query('set local role authenticated');
    } else {
      await client.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
      await client.query('set local role anon');
    }
    const names = Object.keys(args);
    const values = names.map((n) => {
      const v = args[n];
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    });
    const r = await client.query(
      `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`,
      values,
    );
    await client.query('commit');
    return r.rows[0]?.r;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw new DbError(e);
  } finally {
    client.release();
  }
}

const GOOD_HANOI = {
  location: 'hanoi',
  hanoi_area: ['central', 'tay_ho'],
  venue_vibe: 'standing_livehouse',
  date_fit: ['2027-04-11'],
  time_slot: 'evening',
  group_size: 'pair',
  price_comfort: '250k',
  purchase_intent: 'first_week',
  gift_bundle_budget: '400k_600k',
  merch_interest: ['tshirt', 'charm'],
  other_acts: ['j_pop_rock'],
  staff_note: 'Đống Đa, Hà Nội — ヨルシカ大好き！',
};

const GOOD_REMOTE = {
  location: 'remote',
  remote_note: 'online_merch',
  merch_interest: ['tshirt'],
  other_acts: ['j_pop_rock'],
};

const GOOD_TELEMETRY = {
  durationMs: 32000,
  questionMs: {
    location: 2500,
    hanoi_area: 2800,
    venue_vibe: 3200,
    date_fit: 3500,
    time_slot: 1900,
    group_size: 2100,
    price_comfort: 3100,
    purchase_intent: 2400,
    gift_bundle_budget: 3400,
  },
  fastCount: 0,
  nudgeShownCount: 0,
};

describe('survey quality filter and referral anti-farming (REQ-015)', () => {
  let db: TestDb;
  let admin: TestUser, mkt: TestUser, door: TestUser, bot: TestUser, buyer: TestUser;

  before(async () => {
    db = await freshDb();
    await db.sql(`update public.settings set survey_ends_at = null where id = true`);
    admin = await db.user('admin-sq@example.test', 'admin');
    mkt = await db.user('mkt-sq@example.test', 'marketing');
    door = await db.user('door-sq@example.test', 'door');
    bot = await db.user('bot-sq@example.test', 'stats');
    buyer = await db.user('buyer-sq@example.test');
  });
  after(async () => { await db.close(); });

  test('single unambiguous RPC overloads and telemetry validation', async () => {
    const procs = await db.sql<{ proname: string; nargs: number }>(`
      select p.proname, p.pronargs::int as nargs
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('submit_survey', 'staff_survey_summary', 'staff_set_survey_quality')
      order by p.proname
    `);
    assert.deepEqual(procs, [
      { proname: 'staff_set_survey_quality', nargs: 2 },
      { proname: 'staff_survey_summary', nargs: 2 },
      { proname: 'submit_survey', nargs: 6 },
    ]);

    assert.equal(
      (await refused(db.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-bad-tele-1', p_telemetry: JSON.stringify('not-an-object'),
      }), 'bad_request')).details.field,
      'telemetry',
    );
    assert.equal(
      (await refused(db.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-bad-tele-2', p_telemetry: [1, 2, 3],
      }), 'bad_request')).details.field,
      'telemetry',
    );
    assert.equal(
      (await refused(db.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-bad-tele-3', p_telemetry: '123',
      }), 'bad_request')).details.field,
      'telemetry',
    );
  });

  test('evaluates all 7 quality flags accurately without false positives on thoughtful/UTF-8 responses', async () => {
    const cleanDb = await freshDb();
    try {
      await cleanDb.sql(`update public.settings set survey_ends_at = null where id = true`);
      const mkt1 = await cleanDb.user('mkt-q@example.test', 'marketing');
      const uClean = await cleanDb.user('clean1@example.test');
      const uDup = await cleanDb.user('dup1@example.test');
      const uRescue = await cleanDb.user('rescue1@example.test');

      const getRow = async (id: number) => {
        const s = await cleanDb.call(mkt1, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'all' });
        return s.recent.find((r: any) => Number(r.id) === Number(id));
      };

      // 1. Clean Hanoi response with Vietnamese + Japanese UTF-8 text & normal telemetry
      const rClean = await cleanDb.call(uClean, 'submit_survey', {
        p_answers: GOOD_HANOI,
        p_visitor_id: 'vis-clean-0001',
        p_telemetry: { ...GOOD_TELEMETRY, nudgeShownCount: 1 },
      });
      let row = await getRow(rClean.responseId);
      assert.equal(row.qualityStatus, 'clean');
      assert.deepEqual(row.qualityFlags, []);
      assert.equal(row.durationMs, 32000);
      assert.equal(row.fastQuestionCount, 0);
      assert.equal(row.nudgeShownCount, 1);
      assert.equal(row.deviceResponseCount, 1);
      assert.equal(row.ipClusterCount, 0);

      // 2. duplicate_device: anon->claim self-upgrade stays CLEAN, while 2nd account on same visitor_id flags!
      const rAnonUpgrade = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-upgrade-01', p_telemetry: GOOD_TELEMETRY,
      });
      await cleanDb.call(uRescue, 'claim_survey_coupon', {
        p_response_id: rAnonUpgrade.responseId, p_visitor_id: 'vis-upgrade-01',
      });
      row = await getRow(rAnonUpgrade.responseId);
      assert.equal(row.qualityStatus, 'clean', 'self-upgrade via claim_survey_coupon must never flag duplicate_device');
      assert.deepEqual(row.qualityFlags, []);

      // 2nd account on vis-clean-0001 -> duplicate_device
      const rDup = await cleanDb.call(uDup, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-clean-0001', p_telemetry: GOOD_TELEMETRY,
      });
      row = await getRow(rDup.responseId);
      assert.equal(row.qualityStatus, 'flagged');
      assert.deepEqual(row.qualityFlags, ['duplicate_device']);
      assert.equal(row.deviceResponseCount, 2);
      assert.equal((await getRow(rClean.responseId)).deviceResponseCount, 2, 'cluster count reflects all rows of version');

      // 3. too_fast: total duration floor (Hanoi 10s, Remote 2.5s), 60%+ fast choice ratio, and client fastCount >= 4
      const rFastHanoi = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-fast-hn-01', p_telemetry: { durationMs: 9999 },
      });
      assert.deepEqual((await getRow(rFastHanoi.responseId)).qualityFlags, ['too_fast']);

      const rOkRemote = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_REMOTE, p_visitor_id: 'vis-ok-rem-01',
        p_telemetry: { durationMs: 3200, questionMs: { location: 1600, remote_note: 1600 } },
      });
      assert.deepEqual((await getRow(rOkRemote.responseId)).qualityFlags, [], 'remote >=2.5s with normal timings is clean');

      const rFastRemote = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_REMOTE, p_visitor_id: 'vis-fast-rem-1', p_telemetry: { durationMs: 2499 },
      });
      assert.deepEqual((await getRow(rFastRemote.responseId)).qualityFlags, ['too_fast']);

      // 3 of 5 timed choice questions under floor = 60% -> too_fast even when total duration is 25s
      const rFastRatio = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-fast-rat-1',
        p_telemetry: {
          durationMs: 25000,
          questionMs: { location: 900, hanoi_area: 1000, venue_vibe: 1400, date_fit: 3000, group_size: 2500 },
        },
      });
      assert.deepEqual((await getRow(rFastRatio.responseId)).qualityFlags, ['too_fast']);

      // 2 of 5 under floor = 40% -> clean
      const rOkRatio = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ok-rat-001',
        p_telemetry: {
          durationMs: 25000,
          questionMs: { location: 900, hanoi_area: 1000, venue_vibe: 2000, date_fit: 3000, group_size: 2500 },
        },
      });
      assert.deepEqual((await getRow(rOkRatio.responseId)).qualityFlags, []);

      // No questionMs, fastCount >= 4 -> too_fast
      const rFastCount = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-fast-cnt-1',
        p_telemetry: { durationMs: 25000, fastCount: 4 },
      });
      assert.deepEqual((await getRow(rFastCount.responseId)).qualityFlags, ['too_fast']);

      // 4. all_options_mash: Hanoi (all 3 maxed) vs Remote (only when <15s)
      const rMashHn = await cleanDb.call(null, 'submit_survey', {
        p_answers: {
          ...GOOD_HANOI,
          date_fit: ['2027-04-10', '2027-04-11', '2027-04-03', '2027-04-04'],
          merch_interest: ['tshirt', 'lightstick', 'charm', 'postcard', 'tote'],
          other_acts: ['v_rock', 'j_pop_rock', 'other_genres', 'other'],
        },
        p_visitor_id: 'vis-mash-hn-01',
        p_telemetry: GOOD_TELEMETRY,
      });
      assert.deepEqual((await getRow(rMashHn.responseId)).qualityFlags, ['all_options_mash']);

      const remoteMashAns = {
        ...GOOD_REMOTE,
        merch_interest: ['tshirt', 'lightstick', 'charm', 'postcard', 'tote'],
        other_acts: ['v_rock', 'j_pop_rock', 'other_genres', 'other'],
      };
      const rMashRemFast = await cleanDb.call(null, 'submit_survey', {
        p_answers: remoteMashAns, p_visitor_id: 'vis-mash-rm-01', p_telemetry: { durationMs: 14000 },
      });
      assert.deepEqual((await getRow(rMashRemFast.responseId)).qualityFlags, ['all_options_mash']);
      const rMashRemSlow = await cleanDb.call(null, 'submit_survey', {
        p_answers: remoteMashAns, p_visitor_id: 'vis-mash-rm-02', p_telemetry: { durationMs: 20000 },
      });
      assert.deepEqual((await getRow(rMashRemSlow.responseId)).qualityFlags, [], 'remote all-options stays clean when >=15s');

      // 5. straight_line: Hanoi fast (<22s) flagged (supports array hanoi_area + new ceiling keys), slow (>=22s) stays clean, remote stays clean!
      const straightFirstHn = {
        location: 'hanoi', hanoi_area: ['tay_ho'], venue_vibe: 'seated_theater',
        date_fit: ['2027-04-03'], time_slot: 'afternoon', group_size: 'solo',
        price_comfort: '150k', purchase_intent: 'first_week', gift_bundle_budget: 'standard_only',
      };
      const rSlFast = await cleanDb.call(null, 'submit_survey', {
        p_answers: straightFirstHn, p_visitor_id: 'vis-sl-fast-01', p_telemetry: { durationMs: 18000 },
      });
      assert.deepEqual((await getRow(rSlFast.responseId)).qualityFlags, ['straight_line']);

      const rSlSlow = await cleanDb.call(null, 'submit_survey', {
        p_answers: straightFirstHn, p_visitor_id: 'vis-sl-slow-01', p_telemetry: { durationMs: 22000 },
      });
      assert.deepEqual((await getRow(rSlSlow.responseId)).qualityFlags, [], 'thoughtful >=22s first-slot picks stay clean');

      const straightLastHn = {
        location: 'unsure', hanoi_area: ['other'], venue_vibe: 'either',
        time_slot: 'either', group_size: 'big_group', price_comfort: '450k_plus',
        purchase_intent: 'just_looking', gift_bundle_budget: 'depends',
      };
      const rSlHnLast = await cleanDb.call(null, 'submit_survey', {
        p_answers: straightLastHn, p_visitor_id: 'vis-sl-hn-last1', p_telemetry: { durationMs: 14000 },
      });
      assert.deepEqual((await getRow(rSlHnLast.responseId)).qualityFlags, ['straight_line']);

      const shortRemote = { location: 'remote', remote_note: 'cheering' };
      const rSlRem = await cleanDb.call(null, 'submit_survey', {
        p_answers: shortRemote, p_visitor_id: 'vis-sl-rem-001', p_telemetry: { durationMs: 6000 },
      });
      assert.deepEqual((await getRow(rSlRem.responseId)).qualityFlags, [], '2-choice remote branch does not false-flag straight_line');

      // 6. budget_mismatch (works for both new 150k ceiling and legacy 150k_200k)
      const rBudget = await cleanDb.call(null, 'submit_survey', {
        p_answers: { ...GOOD_HANOI, price_comfort: '150k', gift_bundle_budget: '1200k_1500k' },
        p_visitor_id: 'vis-budget-001', p_telemetry: GOOD_TELEMETRY,
      });
      assert.deepEqual((await getRow(rBudget.responseId)).qualityFlags, ['budget_mismatch']);
      const rBudgetLegacy = await cleanDb.call(null, 'submit_survey', {
        p_answers: { ...GOOD_HANOI, price_comfort: '150k_200k', gift_bundle_budget: '1200k_1500k' },
        p_visitor_id: 'vis-budget-002', p_telemetry: GOOD_TELEMETRY,
      });
      assert.deepEqual((await getRow(rBudgetLegacy.responseId)).qualityFlags, ['budget_mismatch']);

      // 7. gibberish_text: repeated char, pure digits/symbols, keyboard mash, 8+ consonants
      const gibCases = [
        { staff_note: 'aaaaaa' },
        { hanoi_area_other: '123456' },
        { other_acts_other: 'asdfqwer' },
        { staff_note: 'bcdfghjklm' },
      ];
      for (let i = 0; i < gibCases.length; i++) {
        const rg = await cleanDb.call(null, 'submit_survey', {
          p_answers: { ...GOOD_HANOI, ...gibCases[i] },
          p_visitor_id: `vis-gib-0000${i}`,
          p_telemetry: GOOD_TELEMETRY,
        });
        assert.deepEqual((await getRow(rg.responseId)).qualityFlags, ['gibberish_text'], `gibberish case ${i}`);
      }

      // 8. ip_burst: 2 normal friends on same IP stay CLEAN, 3rd flags ip_burst; fast 2nd (<18s) also flags ip_burst
      const rIp1 = await callWithHeaders(cleanDb, null, { 'cf-connecting-ip': '198.51.100.10' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipA-00001', p_telemetry: GOOD_TELEMETRY,
      });
      const rIp2 = await callWithHeaders(cleanDb, null, { 'x-forwarded-for': '198.51.100.10, 10.0.0.1' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipA-00002', p_telemetry: GOOD_TELEMETRY,
      });
      const rIp3 = await callWithHeaders(cleanDb, null, { 'X-Real-IP': '198.51.100.10' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipA-00003', p_telemetry: GOOD_TELEMETRY,
      });

      assert.deepEqual((await getRow(rIp1.responseId)).qualityFlags, [], '1st from IP A clean');
      assert.deepEqual((await getRow(rIp2.responseId)).qualityFlags, [], '2nd thoughtful friend from IP A stays clean');
      assert.deepEqual((await getRow(rIp3.responseId)).qualityFlags, ['ip_burst'], '3rd from IP A flags ip_burst');
      assert.equal((await getRow(rIp1.responseId)).ipClusterCount, 3);
      assert.equal((await getRow(rIp3.responseId)).ipClusterCount, 3);

      // Verify raw IP is NEVER stored in DB, only 64-char sha256 hex
      const [ipRow] = await cleanDb.sql<{ ip_hash: string }>(`select ip_hash from public.survey_responses where id = $1`, [rIp1.responseId]);
      assert.match(ipRow.ip_hash, /^[0-9a-f]{64}$/);
      assert.equal(ipRow.ip_hash.includes('198.51.100.10'), false);

      // Fast 2nd (<18s) from IP B flags ip_burst
      const rIpB1 = await callWithHeaders(cleanDb, null, { 'cf-connecting-ip': '198.51.100.20' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipB-00001', p_telemetry: GOOD_TELEMETRY,
      });
      const rIpB2 = await callWithHeaders(cleanDb, null, { 'cf-connecting-ip': '198.51.100.20' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipB-00002', p_telemetry: { durationMs: 15000 },
      });
      assert.deepEqual((await getRow(rIpB1.responseId)).qualityFlags, []);
      assert.deepEqual((await getRow(rIpB2.responseId)).qualityFlags, ['ip_burst']);

      // 2nd slow response from IP C carrying another flag also flags ip_burst
      await callWithHeaders(cleanDb, null, { 'cf-connecting-ip': '198.51.100.30' }, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-ipC-00001', p_telemetry: GOOD_TELEMETRY,
      });
      const rIpC2 = await callWithHeaders(cleanDb, null, { 'cf-connecting-ip': '198.51.100.30' }, 'submit_survey', {
        p_answers: { ...GOOD_HANOI, price_comfort: '150k_200k', gift_bundle_budget: '1200k_1500k' },
        p_visitor_id: 'vis-ipC-00002', p_telemetry: GOOD_TELEMETRY,
      });
      assert.deepEqual((await getRow(rIpC2.responseId)).qualityFlags, ['budget_mismatch', 'ip_burst']);

      // Verify summary qualityCounts & clean/flagged/all filters + privacy
      const sumClean = await cleanDb.call(mkt1, 'staff_survey_summary');
      const sumFlagged = await cleanDb.call(mkt1, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'flagged' });
      const sumAll = await cleanDb.call(mkt1, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'all' });

      assert.equal(sumClean.qualityFilter, 'clean');
      assert.equal(sumFlagged.qualityFilter, 'flagged');
      assert.equal(sumAll.qualityFilter, 'all');
      assert.equal(sumClean.totalResponses + sumFlagged.totalResponses, sumAll.totalResponses);
      assert.equal(sumClean.qualityCounts.total, sumAll.totalResponses);
      assert.equal(sumClean.qualityCounts.clean, sumClean.totalResponses);
      assert.equal(sumClean.qualityCounts.flagged, sumFlagged.totalResponses);
      assert.ok(sumClean.qualityCounts.byFlag.duplicate_device >= 1);
      assert.ok(sumClean.qualityCounts.byFlag.too_fast >= 4);
      assert.ok(sumClean.qualityCounts.byFlag.all_options_mash >= 2);
      assert.ok(sumClean.qualityCounts.byFlag.straight_line >= 2);
      assert.ok(sumClean.qualityCounts.byFlag.budget_mismatch >= 2);
      assert.ok(sumClean.qualityCounts.byFlag.gibberish_text >= 4);
      assert.ok(sumClean.qualityCounts.byFlag.ip_burst >= 3);

      // Privacy check: no raw IP, ipHash, userId, visitorId, email leaked on recent
      for (const field of ['userId', 'visitorId', 'email', 'ipHash', 'ip']) {
        assert.equal(field in sumAll.recent[0], false, `must not leak ${field}`);
      }
    } finally {
      await cleanDb.close();
    }
  });

  test('blocks same-device referral self-farming while preserving anonymous-to-login rescue', async () => {
    const cleanDb = await freshDb();
    try {
      await cleanDb.sql(`update public.settings set survey_ends_at = null where id = true`);
      const mkt1 = await cleanDb.user('mkt-farm@example.test', 'marketing');
      const host = await cleanDb.user('host-farm@example.test');
      const otherHost = await cleanDb.user('other-host@example.test');
      const altOwnSurvey = await cleanDb.user('alt1@example.test');
      const altOwnTrack = await cleanDb.user('alt2@example.test');
      const altOwnRef = await cleanDb.user('alt3@example.test');
      const friend1 = await cleanDb.user('friend1@example.test');
      const altOnFriend1 = await cleanDb.user('alt-f1@example.test');
      const friend2 = await cleanDb.user('friend2@example.test');

      // Setup host & otherHost referral codes + a /p/ tracking link
      const hostSub = await cleanDb.call(host, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-host-own-1', p_telemetry: GOOD_TELEMETRY,
      });
      const hostCode = hostSub.reward.referralCode as string;
      const otherSub = await cleanDb.call(otherHost, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-other-host', p_telemetry: GOOD_TELEMETRY,
      });
      const otherCode = otherSub.reward.referralCode as string;
      const link = (await cleanDb.call(mkt1, 'staff_create_link', { p_custom_code: 'farmtest' })).link;

      // Host also touches vis-host-trk via tracking_events and vis-host-ref via referral_events
      await cleanDb.call(host, 'record_link_event', { p_code: link.code, p_visitor_id: 'vis-host-trk-1', p_event_type: 'visit' });
      await cleanDb.call(host, 'record_referral_event', { p_code: otherCode, p_visitor_id: 'vis-host-ref-1', p_event_type: 'visit' });

      // 1. Alt #1 uses host's survey device -> alt gets own 10% coupon, host gets ZERO referral credit
      const a1 = await cleanDb.call(altOwnSurvey, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-host-own-1', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      assert.equal(a1.reward.discountPct, 10);
      assert.deepEqual(
        [(await cleanDb.call(host, 'my_survey_reward')).discountPct, (await cleanDb.call(host, 'my_survey_reward')).referralCount],
        [10, 0],
        'blocked self-farming from referrer survey device',
      );

      // 2. Alt #2 uses host's tracking_events device -> BLOCKED
      await cleanDb.call(altOwnTrack, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-host-trk-1', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      assert.equal((await cleanDb.call(host, 'my_survey_reward')).referralCount, 0, 'blocked via tracking_events device');

      // 3. Alt #3 uses host's referral_events device -> BLOCKED
      await cleanDb.call(altOwnRef, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-host-ref-1', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      assert.equal((await cleanDb.call(host, 'my_survey_reward')).referralCount, 0, 'blocked via referral_events device');

      // 4. Legitimate Friend #1 submits anonymously on a fresh device, then rescues via claim_survey_coupon -> CREDITED (+5%)!
      const anonF1 = await cleanDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-friend-001', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      assert.equal((await cleanDb.call(host, 'my_survey_reward')).referralCount, 0);
      const sumBeforeClaim = await cleanDb.call(mkt1, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'all' });
      const beforeClaimRow = sumBeforeClaim.recent.find((r: any) => Number(r.id) === Number(anonF1.responseId));
      assert.equal(beforeClaimRow.referrerCode, hostCode);
      assert.equal(beforeClaimRow.referrerEmail, 'host-farm@example.test');
      assert.equal(beforeClaimRow.referralCreditStatus, 'anonymous');
      assert.equal(beforeClaimRow.referralSameIp, false);
      await cleanDb.call(friend1, 'claim_survey_coupon', { p_response_id: anonF1.responseId, p_visitor_id: 'vis-friend-001' });
      let hr = await cleanDb.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [15, 1], 'legitimate anon-to-login rescue credits referrer');

      // 5. 2nd alt account on Friend #1's device -> BLOCKED!
      const altF1 = await cleanDb.call(altOnFriend1, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-friend-001', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      hr = await cleanDb.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [15, 1], 'blocked 2nd account farming from friend device');

      // 6. Legitimate Friend #2 on fresh device -> CREDITED (+5% -> 20%)!
      await cleanDb.call(friend2, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-friend-002', p_referrer_code: hostCode, p_telemetry: GOOD_TELEMETRY,
      });
      hr = await cleanDb.call(host, 'my_survey_reward');
      assert.deepEqual([hr.discountPct, hr.referralCount], [20, 2]);

      // 7. staff_survey_summary retroactively surfaces referrerCode, referrerEmail, and credit/block reasons
      const sumAll = await cleanDb.call(mkt1, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'all' });
      const byId = (id: number | string) => sumAll.recent.find((r: any) => Number(r.id) === Number(id));
      assert.equal(byId(hostSub.responseId).referrerCode, null);
      assert.equal(byId(hostSub.responseId).referralCreditStatus, null);
      assert.equal(byId(a1.responseId).referrerCode, hostCode);
      assert.equal(byId(a1.responseId).referrerEmail, 'host-farm@example.test');
      assert.equal(byId(a1.responseId).referralCreditStatus, 'same_device');
      assert.equal(byId(anonF1.responseId).referralCreditStatus, 'credited');
      assert.equal(byId(altF1.responseId).referrerCode, hostCode);
      assert.equal(byId(altF1.responseId).referralCreditStatus, 'same_device');
    } finally {
      await cleanDb.close();
    }
  });

  test('staff_set_survey_quality overrides, role gates, validation, and migration idempotency', async () => {
    const rClean = await db.call(null, 'submit_survey', {
      p_answers: GOOD_HANOI, p_visitor_id: 'vis-ov-clean-1', p_telemetry: GOOD_TELEMETRY,
    });
    const rFast = await db.call(null, 'submit_survey', {
      p_answers: GOOD_HANOI, p_visitor_id: 'vis-ov-fast-01', p_telemetry: { durationMs: 4000 },
    });

    // Role gates: anon 42501; buyer/door/bot 403 not_allowed; marketing & admin 200
    await refused(db.call(null, 'staff_set_survey_quality', { p_response_id: rFast.responseId, p_override: 'clean' }), '42501');
    for (const denied of [buyer, door, bot]) {
      assert.equal(
        (await refused(db.call(denied, 'staff_set_survey_quality', { p_response_id: rFast.responseId, p_override: 'clean' }), 'not_allowed')).status,
        403,
      );
    }

    // Input validation
    assert.equal(
      (await refused(db.call(mkt, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'bogus' }), 'bad_request')).details.field,
      'quality',
    );
    assert.equal(
      (await refused(db.call(mkt, 'staff_set_survey_quality', { p_response_id: rFast.responseId, p_override: 'bogus' }), 'bad_request')).details.field,
      'override',
    );
    assert.equal(
      (await refused(db.call(mkt, 'staff_set_survey_quality', { p_response_id: 99999999, p_override: 'clean' }), 'not_found')).status,
      404,
    );

    // Marketing overrides auto-flagged response to 'clean'
    const ov1 = await db.call(mkt, 'staff_set_survey_quality', { p_response_id: rFast.responseId, p_override: 'clean' });
    assert.deepEqual(ov1, {
      id: rFast.responseId,
      qualityStatus: 'clean',
      qualityAutoStatus: 'flagged',
      qualityOverride: 'clean',
      qualityFlags: ['too_fast'],
    });
    let sumClean = await db.call(mkt, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'clean' });
    assert.equal(sumClean.qualityCounts.clean, 2);
    assert.equal(sumClean.qualityCounts.flagged, 0);
    assert.equal(sumClean.recent.length, 2);

    // Admin overrides auto-clean response to 'flagged'
    const ov2 = await db.call(admin, 'staff_set_survey_quality', { p_response_id: rClean.responseId, p_override: 'flagged' });
    assert.equal(ov2.qualityStatus, 'flagged');
    assert.equal(ov2.qualityAutoStatus, 'clean');
    assert.equal(ov2.qualityOverride, 'flagged');

    // Re-running migration SQL twice is idempotent and preserves manual overrides
    const migSql = readFileSync(new URL('../../supabase/migrations/20261206010000_survey_quality_and_antifarm.sql', import.meta.url), 'utf8');
    await db.sql(migSql);
    await db.sql(migSql);

    const sumFlagged = await db.call(admin, 'staff_survey_summary', { p_survey_version: 'wave2', p_quality: 'flagged' });
    assert.deepEqual(sumFlagged.recent.map((r: any) => Number(r.id)), [Number(rClean.responseId)]);

    // Clearing override (null) reverts to auto status
    const ovRevert = await db.call(mkt, 'staff_set_survey_quality', { p_response_id: rFast.responseId, p_override: null });
    assert.equal(ovRevert.qualityStatus, 'flagged');
    assert.equal(ovRevert.qualityOverride, null);
    assert.equal(ovRevert.qualityAutoStatus, 'flagged');
  });

  test('enforces survey_ends_at (2027-01-07 23:59:59+07) on submit_survey and claim_survey_coupon using real clock while keeping existing rewards visible', async () => {
    const gateDb = await freshDb();
    try {
      const earlyFan = await gateDb.user('early-cutoff@example.test');
      const lateFan = await gateDb.user('late-cutoff@example.test');
      const anonLateClaim = await gateDb.user('anon-late-claim@example.test');

      // Default cutoff stored in settings is 2027-01-07 23:59:59+07 (16:59:59Z)
      const [row] = await gateDb.sql<{ survey_ends_at: Date }>(`select survey_ends_at from public.settings limit 1`);
      assert.equal(row!.survey_ends_at.toISOString(), '2027-01-07T16:59:59.000Z');

      // Even when ticketing preview_mode clock is way past Jan 7 (2027-03-07), a future survey_ends_at stays open
      await gateDb.setClock('2027-03-07T12:00:00.000Z');
      await gateDb.sql(`update public.settings set survey_ends_at = now() + interval '1 hour' where id = true`);
      const tBefore = await gateDb.call(null, 'server_time');
      assert.equal(tBefore.preview, true);
      assert.equal(tBefore.surveyClosed, false);
      assert.ok(tBefore.surveyEndsAt);

      const earlyRes = await gateDb.call(earlyFan, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-cutoff-early', p_telemetry: GOOD_TELEMETRY,
      });
      assert.equal(earlyRes.reward.discountPct, 10);

      const anonBefore = await gateDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-cutoff-anon1', p_telemetry: GOOD_TELEMETRY,
      });

      // Once real wall-clock now() passes survey_ends_at: closed (410 survey_closed)
      await gateDb.sql(`update public.settings set survey_ends_at = now() - interval '1 second' where id = true`);
      const tAfter = await gateDb.call(null, 'server_time');
      assert.equal(tAfter.surveyClosed, true);

      const errAnon = await refused(gateDb.call(null, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-cutoff-late1', p_telemetry: GOOD_TELEMETRY,
      }), 'survey_closed');
      assert.equal(errAnon.status, 410);

      const errAuth = await refused(gateDb.call(lateFan, 'submit_survey', {
        p_answers: GOOD_HANOI, p_visitor_id: 'vis-cutoff-late2', p_telemetry: GOOD_TELEMETRY,
      }), 'survey_closed');
      assert.equal(errAuth.status, 410);

      const errClaim = await refused(gateDb.call(anonLateClaim, 'claim_survey_coupon', {
        p_response_id: anonBefore.responseId, p_visitor_id: 'vis-cutoff-anon1',
      }), 'survey_closed');
      assert.equal(errClaim.status, 410);

      // Existing pre-cutoff coupon stays readable via my_survey_reward()
      const existing = await gateDb.call(earlyFan, 'my_survey_reward');
      assert.equal(existing.completed, true);
      assert.equal(existing.discountPct, 10);
      assert.equal(existing.couponStatus, 'active');
    } finally {
      await gateDb.close();
    }
  });
});
