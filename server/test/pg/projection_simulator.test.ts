// Projection simulator backend tests: RBAC, 64 KB limits, 10/hr snapshot rate limit,
// exact referral clean_distinct_ip inclusion-exclusion, zero-PII output, duplicate quarantine,
// and k >= 5 primary + secondary small-cell suppression on surveyToOrder cross-tabs.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, type TestDb, type TestUser } from './db.ts';

describe('projection simulator migration (20261211000000)', () => {
  let db: TestDb;
  let admin: TestUser;
  let mkt: TestUser;
  let door: TestUser;
  let buyer: TestUser;

  before(async () => {
    db = await freshDb();
    await db.setClock('2027-01-12T10:00:00.000Z');
    admin = await db.user('proj-admin@example.test', 'admin');
    mkt = await db.user('proj-mkt@example.test', 'marketing');
    door = await db.user('proj-door@example.test', 'door');
    buyer = await db.user('proj-buyer@example.test');
    await db.call(admin, 'update_me', { p_name: 'Dex' });
    await db.call(mkt, 'update_me', { p_name: 'dwmaanx' });
  });
  after(async () => { await db.close(); });

  test('refuses anon, buyer, and door on all projection RPCs; marketing is read+snapshot only', async () => {
    for (const u of [buyer, door]) {
      await refused(db.call(u, 'staff_get_projection_config', { p_key: 'default' }), 'not_allowed');
      await refused(db.call(u, 'staff_save_projection_config', { p_key: 'default', p_config: { a: 1 } }), 'not_allowed');
      await refused(db.call(u, 'staff_list_projection_snapshots', { p_limit: 10 }), 'not_allowed');
      await refused(db.call(u, 'staff_save_projection_snapshot', {
        p_label: 'x', p_scenario: 'likely', p_prior_preset: 'blended', p_seed: 1, p_payload: {},
      }), 'not_allowed');
      await refused(db.call(u, 'staff_delete_projection_snapshot', { p_id: 1 }), 'not_allowed');
      await refused(db.call(u, 'staff_projection_inputs', {}), 'not_allowed');
    }
    assert.equal(await db.call(mkt, 'staff_get_projection_config', { p_key: 'default' }), null);
    await refused(db.call(mkt, 'staff_save_projection_config', { p_key: 'default', p_config: { a: 1 } }), 'not_allowed');
    await refused(db.call(mkt, 'staff_delete_projection_snapshot', { p_id: 1 }), 'not_allowed');
  });

  test('admin saves/updates config without leaking email and rejects >64 KB payloads', async () => {
    const saved = await db.call(admin, 'staff_save_projection_config', {
      p_key: 'default',
      p_config: { venue: 'hub_cong_noi', totalCap: 300 },
    });
    assert.equal(saved.key, 'default');
    assert.equal(saved.config.totalCap, 300);
    assert.equal(saved.updatedByLabel, 'Dex');
    assert.ok(!JSON.stringify(saved).includes('@'));

    const updated = await db.call(admin, 'staff_save_projection_config', {
      p_key: 'default',
      p_config: { venue: 'hub_cong_noi', totalCap: 320 },
    });
    assert.equal(updated.config.totalCap, 320);

    const readByMkt = await db.call(mkt, 'staff_get_projection_config', { p_key: 'default' });
    assert.equal(readByMkt.config.totalCap, 320);

    await refused(db.call(admin, 'staff_save_projection_config', {
      p_key: 'default',
      p_config: { blob: 'x'.repeat(70000) },
    }), 'bad_request');
  });

  test('snapshots save, list, enforce 10/hr per-user rate limit, and admin delete works', async () => {
    let firstId = 0;
    for (let i = 0; i < 10; i++) {
      const row = await db.call(mkt, 'staff_save_projection_snapshot', {
        p_label: `Snap ${i}`,
        p_scenario: 'likely',
        p_prior_preset: 'blended',
        p_seed: 100 + i,
        p_payload: { p50: 150 + i },
      });
      if (i === 0) firstId = row.id;
      assert.equal(row.createdByLabel, 'dwmaanx');
    }
    const limited = await refused(db.call(mkt, 'staff_save_projection_snapshot', {
      p_label: 'Snap 11',
      p_scenario: 'likely',
      p_prior_preset: 'blended',
      p_seed: 111,
      p_payload: {},
    }), 'rate_limited');
    assert.equal(limited.status, 429);

    const list = await db.call(mkt, 'staff_list_projection_snapshots', { p_limit: 5 });
    assert.equal(list.length, 5);
    assert.equal(list[0].label, 'Snap 9');

    const del = await db.call(admin, 'staff_delete_projection_snapshot', { p_id: firstId });
    assert.equal(del.deleted, true);
  });

  test('staff_projection_inputs suppresses k < 5 cells (primary + secondary), drops PII, and computes exact referral overlap', async () => {
    // Seed 7 fans: 5 first_week paid buyers (exposed), 2 closer_to_date paid buyers (suppressed -> secondary hides first_week too if only 1 suppressed)
    // Add 1 depends paid buyer so primary suppresses 2 buckets (closer_to_date=2, depends=1, sum=3 -> suppressedPaidTotal also null!)
    const fans: TestUser[] = [];
    for (let i = 0; i < 10; i++) {
      fans.push(await db.user(`secret-fan-${i}@private.test`));
    }
    const ansBase = (intent: string, area: string[]) => ({
      location: 'hanoi',
      hanoi_area: area,
      venue_vibe: 'standing_livehouse',
      date_fit: ['2027-04-04'],
      time_slot: 'evening',
      group_size: 'pair',
      price_comfort: '200k',
      purchase_intent: intent,
      gift_bundle_budget: '400k_600k',
      merch_interest: ['charm'],
      other_acts: ['j_pop_rock'],
      staff_note: 'SUPER_SECRET_FREE_TEXT_DO_NOT_LEAK',
    });
    const timings = {
      location: 4000, hanoi_area: 6000, venue_vibe: 5000, date_fit: 8000,
      time_slot: 4000, group_size: 4000, price_comfort: 6000, purchase_intent: 6000,
      gift_bundle_budget: 7000, merch_interest: 7000, other_acts: 7000, staff_note: 5000,
    };

    const respIds: number[] = [];
    for (let i = 0; i < 10; i++) {
      const intent = i < 6 ? 'first_week' : i < 8 ? 'closer_to_date' : 'depends';
      const area = i < 6 ? ['tay_ho', 'cau_giay'] : ['central'];
      const flags = i === 1 ? ['duplicate_device'] : i === 2 ? ['ip_burst'] : [];
      const qStatus = flags.length > 0 ? 'flagged' : 'clean';
      const ipHash = (i === 0 || i === 2 || i === 3) ? 'shared_ip_hash_1' : `uniq_ip_${i}`;
      const [row] = await db.sql<{ id: number }>(`
        insert into public.survey_responses
          (survey_version, user_id, visitor_id, ip_hash, answers, duration_ms, question_timings, quality_flags, quality_status, created_at)
        values ('wave2', $1, $2, $3, $4::jsonb, 69000, $5::jsonb, $6::text[], $7, '2026-12-10T10:00:00Z'::timestamptz + ($8 * interval '1 minute'))
        returning id
      `, [fans[i].id, i === 1 ? 'visitor-dup-0000' : `visitor-fan-000${i}`, ipHash, JSON.stringify(ansBase(intent, area)), JSON.stringify(timings), flags, qStatus, i]);
      respIds.push(row.id);
    }

    // Seed 3 referral credits referencing fan[0]:
    //  fan[2]: flagged + same_ip (both)
    //  fan[3]: clean + same_ip
    //  fan[4]: clean + distinct_ip  => total=3, flagged=1, sameIp=2, both=1, cleanDistinctIp=1
    for (const idx of [2, 3, 4]) {
      await db.sql(`
        insert into public.survey_referrals (referrer_user_id, referred_user_id, survey_response_id, created_at)
        values ($1, $2, $3, '2026-12-10T12:00:00Z')
      `, [fans[0].id, fans[idx].id, respIds[idx]]);
    }

    // Seed paid orders for fans 0,3,4,5 (4? add 1 more clean first_week fan) -> fans 0,3,4,5 + fan[10] = 5 clean first_week paid
    const extraFan = await db.user('secret-fan-extra@private.test');
    await db.sql(`
      insert into public.survey_responses
        (survey_version, user_id, visitor_id, ip_hash, answers, duration_ms, question_timings, quality_flags, quality_status, created_at)
      values ('wave2', $1, 'visitor-extra-0001', 'uniq_ip_extra', $2::jsonb, 70000, $3::jsonb, '{}', 'clean', '2026-12-10T10:20:00Z')
    `, [extraFan.id, JSON.stringify(ansBase('first_week', ['tay_ho'])), JSON.stringify(timings)]);

    const paidList = [fans[0], fans[3], fans[4], fans[5], extraFan, fans[6], fans[7], fans[8]];
    for (let k = 0; k < paidList.length; k++) {
      await db.sql(`
        insert into public.orders (code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd, preview, created_at, hold_expires_at, paid_at)
        values ($1, $2, 'paid', 'Buyer', '0900000000', $3, 200000, true, '2027-01-10T10:00:00Z', '2027-01-10T10:15:00Z', '2027-01-10T10:05:00Z')
      `, [`YT99000${k}`, paidList[k].id, paidList[k].email]);
    }

    const inp = await db.call(mkt, 'staff_projection_inputs', { p_version: 'wave2' });
    const serialized = JSON.stringify(inp);
    assert.ok(!serialized.includes('secret-fan-'), 'must not leak email');
    assert.ok(!serialized.includes('SUPER_SECRET_FREE_TEXT'), 'must not leak free text');
    assert.ok(!serialized.includes('shared_ip_hash_1'), 'must not leak ip_hash');
    assert.ok(!serialized.includes('visitor-extra-0001'), 'must not leak visitor_id');
    assert.ok(!serialized.includes('visitor-fan-'), 'must not leak any visitor_id');
    assert.ok(!serialized.includes('uniq_ip_'), 'must not leak any ip_hash');

    // Exact inclusion-exclusion on referrals
    assert.equal(inp.referrals.totalCredits, 3);
    assert.equal(inp.referrals.flaggedCredits, 1);
    assert.equal(inp.referrals.sameIpCredits, 2);
    assert.equal(inp.referrals.bothFlaggedAndSameIp, 1);
    assert.equal(inp.referrals.cleanDistinctIpCredits, 1);

    // duplicate_device (fan[1]) excluded from pinnedSurveys
    assert.equal(inp.pinnedSurveys.length, 10); // 11 total - 1 duplicate_device
    assert.equal(inp.pinnedSurveys[0].ord, 1);
    assert.equal('id' in inp.pinnedSurveys[0], false);

    // Small-cell suppression: first_week=5 (exposed), closer_to_date=2 (suppressed), depends=1 (suppressed), sum=3 (suppressed -> null)
    const fw = inp.surveyToOrder.byIntent.find((r: { bucket: string }) => r.bucket === 'first_week');
    const ctd = inp.surveyToOrder.byIntent.find((r: { bucket: string }) => r.bucket === 'closer_to_date');
    const dep = inp.surveyToOrder.byIntent.find((r: { bucket: string }) => r.bucket === 'depends');
    assert.equal(fw.paidBuyers, 5);
    assert.equal(fw.suppressed, false);
    assert.equal(ctd.paidBuyers, null);
    assert.equal(ctd.suppressed, true);
    assert.equal(dep.paidBuyers, null);
    assert.equal(dep.suppressed, true);
    assert.equal(inp.surveyToOrder.suppressedIntentPaidTotal, null);
  });
});
