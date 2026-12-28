import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, BUYER, DbError, type TestDb, type TestUser } from './db.ts';

// Who may call each database function. Every function in the public schema must be listed: a new
// one fails this test until someone decides who may call it.
const ACCESS: Record<string, 'everyone' | 'user' | 'door' | 'marketing' | 'admin' | 'stats' | 'service'> = {
  list_tiers: 'everyone', hall: 'everyone', progress: 'everyone', server_time: 'everyone',
  record_link_event: 'everyone', record_referral_event: 'everyone', submit_survey: 'everyone', site_banner: 'everyone',
  me: 'user', update_me: 'user', place_order: 'user', get_order: 'user', cancel_order: 'user', test_pay: 'user',
  my_orders: 'user', my_tickets: 'user', rename_ticket: 'user', request_payment_check: 'user',
  claim_survey_coupon: 'user', my_coupons: 'user', my_survey_reward: 'user',
  check_in: 'door', search_tickets: 'door',
  staff_list_links: 'marketing', staff_create_link: 'marketing', staff_claim_link: 'marketing',
  staff_update_link: 'marketing', staff_survey_summary: 'marketing', staff_set_survey_quality: 'marketing', staff_referral_stats: 'marketing',
  staff_orders: 'admin', staff_payments: 'admin', resolve_payment: 'admin', fake_payment: 'admin',
  staff_bank_transactions: 'admin', classify_bank_tx: 'admin',
  staff_list_accounts: 'admin', staff_account_detail: 'admin', staff_update_account: 'admin',
  staff_grant_ticket: 'admin', staff_update_ticket: 'admin', staff_revoke_ticket: 'admin', staff_manage_coupon: 'admin',
  staff_set_banner: 'admin', staff_reset_survey: 'admin',
  staff_get_projection_config: 'marketing', staff_list_projection_snapshots: 'marketing',
  staff_save_projection_snapshot: 'marketing', staff_projection_inputs: 'marketing',
  staff_save_projection_config: 'admin', staff_delete_projection_snapshot: 'admin',
  staff_projection_receipts: 'admin',
  stats: 'stats', fund_status: 'stats',
  record_payment: 'service', record_bank_tx: 'service', release_expired_holds: 'service', sepay_pull_begin: 'service', sepay_pull_done: 'service',
};

// Sample arguments, so each call reaches its own checks.
const ARGS: Record<string, Record<string, unknown>> = {
  record_link_event: { p_code: 'missing', p_visitor_id: 'visitor-12345678', p_event_type: 'visit' },
  record_referral_event: { p_code: 'missing', p_visitor_id: 'visitor-12345678', p_event_type: 'visit' },
  submit_survey: { p_answers: { q1: 'yes' }, p_visitor_id: 'visitor-12345678', p_survey_version: 'access_probe' },
  claim_survey_coupon: { p_response_id: 1, p_visitor_id: 'visitor-12345678' },
  place_order: { p_buyer: BUYER, p_items: [{ seatId: 'S1', tierId: 'vip' }] }, get_order: { p_code: 'YT000000' },
  cancel_order: { p_code: 'YT000000' }, test_pay: { p_code: 'YT000000' }, rename_ticket: { p_ticket_id: 1, p_holder_name: 'x' },
  check_in: { p_code: 'NOTACODE' }, search_tickets: { p_q: 'xx' },
  staff_claim_link: { p_code: 'missing' }, staff_update_link: { p_code: 'missing' },
  staff_set_survey_quality: { p_response_id: 1, p_override: 'clean' },
  resolve_payment: { p_payment_id: 1, p_action: 'dismiss', p_note: 'x' },
  fake_payment: { p_amount_vnd: 1000 }, classify_bank_tx: { p_tx_id: 1, p_category: 'fund' },
  staff_account_detail: { p_user_id: '00000000-0000-0000-0000-000000000000' },
  staff_update_account: { p_user_id: '00000000-0000-0000-0000-000000000000', p_name: 'x' },
  staff_grant_ticket: { p_user_id: '00000000-0000-0000-0000-000000000000', p_tier_id: 'vip', p_seat_id: 'S1' },
  staff_update_ticket: { p_ticket_id: 1, p_holder_name: 'x' },
  staff_revoke_ticket: { p_ticket_id: 1, p_reason: 'test' },
  staff_manage_coupon: { p_action: 'revoke', p_coupon_code: 'W2-XXXXXX' },
  staff_set_banner: { p_enabled: false, p_level: 'warning' },
  staff_reset_survey: { p_user_id: '00000000-0000-0000-0000-000000000000', p_reason: 'test' },
  staff_save_projection_config: { p_key: 'default', p_config: {} },
  staff_save_projection_snapshot: { p_label: 'x', p_scenario: 'likely', p_prior_preset: 'blended', p_seed: 1, p_payload: {} },
  staff_delete_projection_snapshot: { p_id: 1 },
  record_payment: { p_sepay_id: 'x', p_source: 'poll', p_amount_vnd: 1, p_content: '' },
  record_bank_tx: { p_sepay_id: 'x', p_source: 'poll', p_direction: 'in', p_amount_vnd: 1 },
  sepay_pull_done: { p_cursor: null }, sepay_pull_begin: { p_secret: 'x' },
};

describe('who may do what', () => {
  let db: TestDb;
  let buyer: TestUser, other: TestUser, door: TestUser, marketing: TestUser, admin: TestUser, bot: TestUser;
  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    buyer = await db.user('buyer@example.test');
    other = await db.user('other@example.test');
    door = await db.user('door@example.test', 'door');
    marketing = await db.user('marketing@example.test', 'marketing');
    admin = await db.user('admin@example.test', 'admin');
    bot = await db.user('bot@example.test', 'stats');
    const o = (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'A1', tierId: 'vip' }] })).order;
    await db.call(buyer, 'test_pay', { p_code: o.code });
    await db.call(other, 'place_order', { p_buyer: { ...BUYER, name: 'Other' }, p_items: [{ seatId: 'A2', tierId: 'vip' }] });
  });
  after(async () => { await db.close(); });

  test('every function is listed, and its grants match the list', async () => {
    const fns = await db.sql<{ name: string; oid: number; anon: boolean; authed: boolean; service: boolean }>(`
      select p.proname name, p.oid, has_function_privilege('anon', p.oid, 'execute') anon,
        has_function_privilege('authenticated', p.oid, 'execute') authed, has_function_privilege('service_role', p.oid, 'execute') service
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
    assert.deepEqual(fns.map((f) => f.name).sort(), Object.keys(ACCESS).sort());
    for (const f of fns) {
      const a = ACCESS[f.name];
      assert.equal(f.anon, a === 'everyone', `${f.name}: anon`);
      assert.equal(f.authed, a !== 'service', `${f.name}: authenticated`);
      assert.equal(f.service, true, `${f.name}: service_role`);
    }
    const priv = await db.sql(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    assert.equal(priv[0].n, 0, 'no client can call the private helpers');
  });

  test('every staff-only call refuses a buyer', async () => {
    for (const [fn, a] of Object.entries(ACCESS)) {
      if (!['door', 'marketing', 'admin', 'stats'].includes(a)) continue;
      const e = await refused(db.call(buyer, fn, ARGS[fn]), 'not_allowed');
      assert.equal(e.status, 403, fn);
    }
  });

  test('role boundaries: door, marketing, bot and admin stay in their lanes', async () => {
    for (const [fn, a] of Object.entries(ACCESS)) {
      if (a === 'admin' || a === 'marketing' || a === 'stats') await refused(db.call(door, fn, ARGS[fn]), 'not_allowed');
      if (a === 'admin' || a === 'door' || a === 'stats') await refused(db.call(marketing, fn, ARGS[fn]), 'not_allowed');
      if (a === 'admin' || a === 'door' || a === 'marketing') await refused(db.call(bot, fn, ARGS[fn]), 'not_allowed');
    }
    assert.equal((await db.call(bot, 'stats')).ticketsSold, 1);
    assert.equal((await db.call(bot, 'fund_status')).currency, 'VND');
    assert.equal((await db.call(door, 'search_tickets', { p_q: 'Test' })).tickets.length, 1);
    assert.deepEqual((await db.call(marketing, 'staff_list_links')).links, []);
    assert.equal((await db.call(marketing, 'staff_survey_summary')).totalResponses, 0);
    assert.deepEqual((await db.call(admin, 'staff_list_links')).links, []);
  });

  test('nobody logged in: only the public calls', async () => {
    for (const [fn, a] of Object.entries(ACCESS)) {
      if (a === 'everyone') { await db.call(null, fn, ARGS[fn]); continue; }
      await refused(db.call(null, fn, ARGS[fn]), '42501');
    }
    for (const fn of ['record_payment', 'record_bank_tx', 'release_expired_holds', 'sepay_pull_begin', 'sepay_pull_done']) await refused(db.call(buyer, fn, ARGS[fn]), '42501');
  });

  test('row-level security: a buyer reads only their own orders and tickets', async () => {
    const orders = await db.asRole(buyer, 'select code, buyer_name from public.orders');
    assert.deepEqual(orders.map((o) => o.buyer_name), ['Test Buyer']);
    const tickets = await db.asRole(buyer, 'select seat_id from public.tickets');
    assert.deepEqual(tickets.map((t) => t.seat_id), ['A1']);
    assert.deepEqual((await db.asRole(other, 'select seat_id from public.tickets')).map((t) => t.seat_id), ['A2']);
    for (const t of ['payments', 'bank_transactions', 'tracking_links', 'tracking_events', 'survey_responses', 'survey_referrals', 'referral_events', 'coupons']) {
      await refused(db.asRole(buyer, `select * from public.${t}`), '42501');
      await refused(db.asRole(marketing, `select * from public.${t}`), '42501');
      await refused(db.asRole(admin, `select * from public.${t}`), '42501');
    }
    await refused(db.asRole(bot, 'select * from public.bank_transactions'), '42501');
    assert.equal((await db.asRole(buyer, 'select * from public.profiles')).length, 1);
    assert.equal((await db.asRole(admin, 'select * from public.orders')).length, 0, 'staff read through functions, not tables');
  });

  test('row-level security: the public reads the seat map and nothing personal', async () => {
    const seats = await db.asRole(null, `select id, state from public.seats where id in ('A1', 'A2', 'A3') order by id`);
    assert.deepEqual(seats.map((s) => s.state), ['sold', 'held', 'free']);
    await refused(db.asRole(null, 'select blocked_reason from public.seats'), '42501');
    for (const t of ['orders', 'tickets', 'payments', 'bank_transactions', 'tracking_links', 'tracking_events', 'survey_responses', 'survey_referrals', 'referral_events', 'coupons', 'profiles', 'staff', 'scans', 'staff_log', 'settings']) {
      await refused(db.asRole(null, `select * from public.${t}`), '42501');
    }
    assert.equal((await db.asRole(null, 'select * from public.tiers')).length, 3);
  });

  test('no client writes to any table directly', async () => {
    const writes = [
      `insert into public.orders (code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd, created_at, hold_expires_at) values ('YT000001', '${buyer.id}', 'paid', 'x', 'x', 'x', 0, now(), now())`,
      `update public.tickets set status = 'valid'`,
      `update public.seats set state = 'free'`,
      `delete from public.payments`,
      `insert into public.staff (user_id, role) values ('${buyer.id}', 'admin')`,
      `update public.settings set preview_mode = true`,
      `insert into public.payments (sepay_id, source, amount_vnd, received_at, status) values ('x', 'test', 1, now(), 'matched')`,
      `insert into public.bank_transactions (sepay_id, source, direction, amount_vnd, received_at, category) values ('x', 'test', 'in', 1, now(), 'fund')`,
      `insert into public.tracking_links (code) values ('abc123')`,
      `insert into public.tracking_events (link_code, visitor_id, event_type) values ('abc123', 'visitor-12345678', 'visit')`,
      `insert into public.survey_responses (visitor_id, answers) values ('visitor-12345678', '{"a":1}')`,
      `insert into public.survey_referrals (referrer_user_id, referred_user_id) values ('${buyer.id}', '${other.id}')`,
      `insert into public.referral_events (referrer_user_id, referral_code, visitor_id, event_type) values ('${buyer.id}', 'abc1234', 'visitor-12345678', 'visit')`,
      `insert into public.coupons (code, user_id) values ('W2-ABCDEF', '${buyer.id}')`,
    ];
    for (const sql of writes) {
      for (const who of [null, buyer, marketing, admin]) {
        try {
          await db.asRole(who, sql);
          assert.fail(`allowed: ${sql.slice(0, 50)}`);
        } catch (e) {
          assert.ok(e instanceof DbError && e.code === '42501', `${sql.slice(0, 40)}: ${(e as Error).message}`);
        }
      }
    }
  });
});
