// Admin account ledger, role manager, live-tier ticket grant/edit/revoke, staff coupon manager,
// and site-wide emergency banner tests against local Postgres 17.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';

describe('admin account ledger, roles, live-tier tickets, coupons, and emergency banner', () => {
  let db: TestDb;
  let admin: TestUser;
  let door: TestUser;
  let marketing: TestUser;
  let bot: TestUser;
  let fan1: TestUser;
  let fan2: TestUser;

  before(async () => {
    db = await freshDb();
    await db.sql(`update public.settings set survey_ends_at = null where id = true`);
    await db.setClock('2027-02-08T14:00:00.000Z');
    admin = await db.user('admin@example.test', 'admin');
    door = await db.user('door@example.test', 'door');
    marketing = await db.user('marketing@example.test', 'marketing');
    bot = await db.user('bot@example.test', 'stats');
    fan1 = await db.user('fan1@example.test');
    fan2 = await db.user('fan2@example.test');

    await db.sql(
      `update auth.users set raw_app_meta_data = '{"provider":"google","providers":["google"]}'::jsonb, last_sign_in_at = '2026-12-04T11:00:00Z' where id = $1`,
      [fan1.id],
    );
    await db.sql(
      `update auth.users set raw_app_meta_data = '{"provider":"email"}'::jsonb where id = $1`,
      [fan2.id],
    );

    const link = (await db.call(marketing, 'staff_create_link', { p_custom_code: 'k7m9x2' })).link;
    await db.call(fan1, 'update_me', { p_name: 'Nguyen A', p_phone: '0912345678' });
    await db.call(fan1, 'submit_survey', {
      p_answers: { budget: '200k' }, p_visitor_id: 'vis-fan1-ledger', p_link_code: link.code,
    });
  });
  after(async () => { await db.close(); });

  test('staff_list_accounts & staff_account_detail search, filter, and extract providers/survey/coupons/tickets', async () => {
    const all = await db.call(admin, 'staff_list_accounts');
    assert.equal(all.total, 6);
    assert.equal(all.accounts.length, 6);

    // Filter by role & search by name, phone, email
    const adminsOnly = await db.call(admin, 'staff_list_accounts', { p_role: 'admin' });
    assert.deepEqual(adminsOnly.accounts.map((a: any) => a.email), ['admin@example.test']);
    assert.equal((await refused(db.call(admin, 'staff_list_accounts', { p_role: 'super' }), 'bad_request')).details.field, 'role');

    const byPhone = await db.call(admin, 'staff_list_accounts', { p_q: '0912345' });
    assert.equal(byPhone.total, 1);
    const f1 = byPhone.accounts[0];
    assert.equal(f1.id, fan1.id);
    assert.equal(f1.name, 'Nguyen A');
    assert.equal(f1.phone, '0912345678');
    assert.equal(f1.role, 'buyer');
    assert.deepEqual(f1.providers, ['google']);
    assert.equal(f1.firstSource, 'k7m9x2');
    assert.equal(f1.lastSource, 'k7m9x2');
    assert.equal(f1.surveyCompleted, true);
    assert.equal(f1.activeCoupons, 1);
    assert.ok(f1.lastSignInAt !== null);

    // Fallback provider array extraction when only single "provider" exists
    const f2 = (await db.call(admin, 'staff_list_accounts', { p_q: 'fan2@example.test' })).accounts[0];
    assert.deepEqual(f2.providers, ['email']);
    assert.equal(f2.surveyCompleted, false);

    // Limit clamp (1..500)
    const lim = await db.call(admin, 'staff_list_accounts', { p_limit: 2 });
    assert.equal(lim.total, 6);
    assert.equal(lim.accounts.length, 2);

    // Detail view
    const detail = await db.call(admin, 'staff_account_detail', { p_user_id: fan1.id });
    assert.equal(detail.account.id, fan1.id);
    assert.equal(detail.coupons.length, 1);
    assert.equal(detail.survey.version, 'wave2');
    assert.equal(detail.survey.linkCode, 'k7m9x2');
    assert.deepEqual(detail.orders, []);
    assert.deepEqual(detail.tickets, []);
    assert.equal((await refused(db.call(admin, 'staff_account_detail', { p_user_id: '00000000-0000-0000-0000-000000000000' }), 'not_found')).status, 404);
  });

  test('staff_update_account promotes/demotes roles, updates/clears profile, blocks self-demote, and audits to staff_log', async () => {
    // Self-demote guard
    const selfErr = await refused(db.call(admin, 'staff_update_account', { p_user_id: admin.id, p_role: 'buyer' }), 'cannot_demote_self');
    assert.equal(selfErr.status, 409);
    // Keeping admin role on self is fine
    assert.equal((await db.call(admin, 'staff_update_account', { p_user_id: admin.id, p_role: 'admin', p_name: 'Dex' })).account.name, 'Dex');

    // Promote fan2 to marketing + set profile, then clear phone, then demote back to buyer
    const promoted = (await db.call(admin, 'staff_update_account', {
      p_user_id: fan2.id, p_name: 'Fan Two', p_phone: '0987654321', p_role: 'marketing',
    })).account;
    assert.deepEqual([promoted.name, promoted.phone, promoted.role], ['Fan Two', '0987654321', 'marketing']);
    assert.equal((await db.call(fan2, 'me')).user.role, 'marketing');

    const cleared = (await db.call(admin, 'staff_update_account', { p_user_id: fan2.id, p_phone: '' })).account;
    assert.equal(cleared.name, 'Fan Two', 'null p_name preserves existing name');
    assert.equal(cleared.phone, null, 'empty p_phone clears phone');

    const demoted = (await db.call(admin, 'staff_update_account', { p_user_id: fan2.id, p_role: 'buyer' })).account;
    assert.equal(demoted.role, 'buyer');
    assert.equal((await db.call(fan2, 'me')).user.role, 'buyer');

    const logs = await db.sql(`select action, details from public.staff_log where action = 'update_account' order by id`);
    assert.equal(logs.length, 4);
    assert.equal(logs[1].details.before.role, 'buyer');
    assert.equal(logs[1].details.after.role, 'marketing');
  });

  test('staff_grant_ticket enforces live tiers & seats, syncs seats.state, supports comp 0 VND, and allows order/ticket search', async () => {
    // Block a seat to verify seat_blocked
    await db.sql(`update public.seats set blocked = true where id = 'A10'`);
    await refused(db.call(admin, 'staff_grant_ticket', { p_user_id: fan1.id, p_tier_id: 'vip', p_seat_id: 'A10' }), 'seat_blocked');

    // Grant a live-priced VIP ticket (price auto-resolved from tier_prices = 400000)
    const g1 = await db.call(admin, 'staff_grant_ticket', {
      p_user_id: fan1.id, p_tier_id: 'vip', p_seat_id: 'A1', p_reason: 'cash_sale',
    });
    assert.equal(g1.order.status, 'paid');
    assert.equal(g1.order.totalVnd, 400000);
    assert.equal(g1.ticket.seatId, 'A1');
    assert.equal(g1.ticket.tierId, 'vip');
    assert.equal(g1.ticket.priceVnd, 400000);
    assert.equal(g1.ticket.holderName, 'Nguyen A');
    assert.equal(g1.ticket.status, 'valid');
    assert.match(g1.ticket.code, /^[0-9A-HJKMNP-TV-Z]{16}$/);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'A1'`))[0].state, 'sold');

    // Granting the same seat again fails seat_taken
    await refused(db.call(admin, 'staff_grant_ticket', { p_user_id: fan2.id, p_tier_id: 'vip', p_seat_id: 'A1' }), 'seat_taken');

    // Grant a 0 VND comp ticket with custom holder name
    const g2 = await db.call(admin, 'staff_grant_ticket', {
      p_user_id: fan1.id, p_tier_id: 'early-bird', p_seat_id: 'A2', p_holder_name: 'Guest Singer', p_price_vnd: 0, p_reason: 'comp',
    });
    assert.equal(g2.ticket.priceVnd, 0);
    assert.equal(g2.ticket.holderName, 'Guest Singer');
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'A2'`))[0].state, 'sold');

    // Enforce live tier cap (tier_sold_out)
    await db.sql(`update public.tiers set quantity = 1 where id = 'vip'`);
    const capErr = await refused(db.call(admin, 'staff_grant_ticket', { p_user_id: fan2.id, p_tier_id: 'vip', p_seat_id: 'A3' }), 'tier_sold_out');
    assert.deepEqual(capErr.details, { tierId: 'vip', left: 0 });
    await db.sql(`update public.tiers set quantity = 40 where id = 'vip'`);

    // Search account by granted order code and ticket code
    assert.equal((await db.call(admin, 'staff_list_accounts', { p_q: g1.order.code })).accounts[0].id, fan1.id);
    assert.equal((await db.call(admin, 'staff_list_accounts', { p_q: g1.ticket.code })).accounts[0].id, fan1.id);
    const detail = await db.call(admin, 'staff_account_detail', { p_user_id: fan1.id });
    assert.equal(detail.account.ticketsValid, 2);
    assert.equal(detail.account.totalPaidVnd, 400000);
    assert.equal(detail.tickets.length, 2);
  });

  test('staff_update_ticket moves seat cleanly (freeing old seat), changes tier respecting cap, and blocks edits after check-in', async () => {
    const g = await db.call(admin, 'staff_grant_ticket', {
      p_user_id: fan2.id, p_tier_id: 'early-bird', p_seat_id: 'B1', p_holder_name: 'Old Holder', p_price_vnd: 150000,
    });
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'B1'`))[0].state, 'sold');

    // Move B1 -> B2, rename holder, upgrade tier early-bird -> vip
    const moved = (await db.call(admin, 'staff_update_ticket', {
      p_ticket_id: g.ticket.id, p_holder_name: 'New Holder', p_seat_id: 'B2', p_tier_id: 'vip',
    })).ticket;
    assert.deepEqual([moved.holderName, moved.seatId, moved.tierId], ['New Holder', 'B2', 'vip']);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'B1'`))[0].state, 'free', 'old seat freed');
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'B2'`))[0].state, 'sold', 'new seat marked sold');

    // Refuses moving to occupied or blocked seat
    await refused(db.call(admin, 'staff_update_ticket', { p_ticket_id: g.ticket.id, p_seat_id: 'A1' }), 'seat_taken');
    await refused(db.call(admin, 'staff_update_ticket', { p_ticket_id: g.ticket.id, p_seat_id: 'A10' }), 'seat_blocked');

    // Refuses tier move when target tier is sold out
    await db.sql(`update public.tiers set quantity = 1 where id = 'early-bird'`);
    await refused(db.call(admin, 'staff_update_ticket', { p_ticket_id: g.ticket.id, p_tier_id: 'early-bird' }), 'tier_sold_out');
    await db.sql(`update public.tiers set quantity = 100 where id = 'early-bird'`);

    // Check in ticket at door -> subsequent edits refused with checked_in
    assert.equal((await db.call(door, 'check_in', { p_code: moved.code })).result, 'ok');
    await refused(db.call(admin, 'staff_update_ticket', { p_ticket_id: g.ticket.id, p_seat_id: 'B3' }), 'checked_in');
    await refused(db.call(admin, 'staff_update_ticket', { p_ticket_id: g.ticket.id, p_holder_name: 'Too Late' }), 'checked_in');
  });

  test('staff_revoke_ticket frees seat, refuses check-in, cancels parent order when last ticket revoked, and prevents double revoke', async () => {
    // 2-seat order: revoking 1 leaves order paid; revoking 2nd cancels the order
    const ord = (await db.call(fan2, 'place_order', {
      p_buyer: BUYER, p_items: [{ seatId: 'C1', tierId: 'vip' }, { seatId: 'C2', tierId: 'vip' }],
    })).order;
    const paid = (await db.call(fan2, 'test_pay', { p_code: ord.code })).order;
    const [t1, t2] = paid.tickets;

    // Missing reason refused
    assert.equal((await refused(db.call(admin, 'staff_revoke_ticket', { p_ticket_id: t1.id, p_reason: '   ' }), 'bad_request')).details.field, 'reason');

    const r1 = await db.call(admin, 'staff_revoke_ticket', { p_ticket_id: t1.id, p_reason: 'refunded seat 1' });
    assert.equal(r1.ticket.status, 'cancelled');
    assert.equal(r1.order.status, 'paid', 'one valid ticket still remains on the order');
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'C1'`))[0].state, 'free');
    assert.equal((await db.call(door, 'check_in', { p_code: t1.code })).result, 'invalid', 'revoked QR refused at door');
    await refused(db.call(admin, 'staff_revoke_ticket', { p_ticket_id: t1.id, p_reason: 'again' }), 'already_cancelled');

    const r2 = await db.call(admin, 'staff_revoke_ticket', { p_ticket_id: t2.id, p_reason: 'refunded seat 2' });
    assert.equal(r2.ticket.status, 'cancelled');
    assert.equal(r2.order.status, 'cancelled', 'order cancels once all its tickets are revoked');
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'C2'`))[0].state, 'free');
  });

  test('staff_manage_coupon grants multiple ST- coupons, updates values, revokes, and writes staff_log', async () => {
    const c1 = (await db.call(admin, 'staff_manage_coupon', {
      p_action: 'grant', p_user_id: fan1.id, p_discount_pct: 15, p_max_uses: 3, p_reason: 'sponsor perk',
    })).coupon;
    assert.match(c1.code, /^ST-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    assert.equal(c1.discountPct, 15);
    assert.equal(c1.maxUses, 3);
    assert.equal(c1.shareable, true);
    assert.equal(c1.status, 'active');

    // Second staff grant for same account works (no unique(user_id, source) collision)
    const c2 = (await db.call(admin, 'staff_manage_coupon', {
      p_action: 'grant', p_user_id: fan1.id, p_discount_vnd: 50000, p_reason: 'friend bonus',
    })).coupon;
    assert.notEqual(c2.code, c1.code);
    assert.equal(c2.discountVnd, 50000);
    assert.equal(c2.maxUses, 2);

    // Update & revoke
    const updated = (await db.call(admin, 'staff_manage_coupon', {
      p_action: 'update', p_coupon_code: c1.code, p_discount_pct: 20, p_reason: 'bump to 20%',
    })).coupon;
    assert.equal(updated.discountPct, 20);
    assert.equal(updated.maxUses, 3);

    const revoked = (await db.call(admin, 'staff_manage_coupon', {
      p_action: 'revoke', p_coupon_code: c2.code, p_reason: 'issued in error',
    })).coupon;
    assert.equal(revoked.status, 'revoked');

    assert.equal((await refused(db.call(admin, 'staff_manage_coupon', { p_action: 'grant', p_user_id: fan1.id, p_discount_pct: 101 }), 'bad_request')).details.field, 'discountPct');
    const logs = await db.sql(`select action from public.staff_log where action = 'manage_coupon'`);
    assert.equal(logs.length, 4);
  });

  test('emergency site banner: public read hides disabled drafts, admin sees drafts and toggles warning/critical', async () => {
    // Initially disabled & empty
    assert.deepEqual(await db.call(null, 'site_banner'), {
      enabled: false, level: 'warning', message: { vi: '', en: '' }, updatedAt: null,
    });

    // Non-admins cannot set banner (anon = 42501, others = 403 not_allowed)
    await refused(db.call(null, 'staff_set_banner', { p_enabled: true, p_message_vi: 'hi' }), '42501');
    for (const u of [fan1, door, marketing, bot]) {
      await refused(db.call(u, 'staff_set_banner', { p_enabled: true, p_message_vi: 'hi' }), 'not_allowed');
    }

    // Enabling with empty message refused; invalid level refused
    assert.equal((await refused(db.call(admin, 'staff_set_banner', { p_enabled: true, p_level: 'warning' }), 'bad_request')).details.field, 'message');
    assert.equal((await refused(db.call(admin, 'staff_set_banner', { p_enabled: false, p_level: 'info' }), 'bad_request')).details.field, 'level');

    // Save draft while disabled -> hidden from anon/buyer/marketing, visible to admin
    await db.call(admin, 'staff_set_banner', {
      p_enabled: false, p_level: 'warning', p_message_vi: 'Nháp bảo trì', p_message_en: 'Draft notice',
    });
    const pubDisabled = await db.call(null, 'site_banner');
    assert.deepEqual(pubDisabled, { enabled: false, level: 'warning', message: { vi: '', en: '' }, updatedAt: null });
    assert.deepEqual((await db.call(marketing, 'site_banner')).message, { vi: '', en: '' });
    const adminDraft = await db.call(admin, 'site_banner');
    assert.equal(adminDraft.enabled, false);
    assert.deepEqual(adminDraft.message, { vi: 'Nháp bảo trì', en: 'Draft notice' });
    assert.ok(adminDraft.updatedAt !== null);

    // Enable critical banner preserving existing EN when p_message_en is null
    const live = await db.call(admin, 'staff_set_banner', {
      p_enabled: true, p_level: 'critical', p_message_vi: 'Đổi giờ mở bán',
    });
    assert.equal(live.enabled, true);
    assert.equal(live.level, 'critical');
    assert.deepEqual(live.message, { vi: 'Đổi giờ mở bán', en: 'Draft notice' });

    // Public sees live banner immediately
    const pubLive = await db.call(null, 'site_banner');
    assert.deepEqual(pubLive, live);

    // Toggle off without wiping messages: public hides text again, admin still sees saved text
    await db.call(admin, 'staff_set_banner', { p_enabled: false, p_level: 'critical' });
    assert.deepEqual((await db.call(null, 'site_banner')).message, { vi: '', en: '' });
    assert.deepEqual((await db.call(admin, 'site_banner')).message, { vi: 'Đổi giờ mở bán', en: 'Draft notice' });

    const logs = await db.sql(`select action from public.staff_log where action = 'set_banner'`);
    assert.equal(logs.length, 3);
  });

  test('staff_reset_survey clears response/coupon/referrals cleanly so an account can redo Wave 2 and referrer discounts step back down', async () => {
    const clean = await freshDb();
    try {
      await clean.sql(`update public.settings set survey_ends_at = null where id = true`);
      const a = await clean.user('admin-rst@example.test', 'admin');
      const host = await clean.user('host-rst@example.test');
      const friend = await clean.user('friend-rst@example.test');

      // 1. Host & friend complete Wave 2 (friend referred by host -> host climbs 10% -> 15%)
      const hSub = await clean.call(host, 'submit_survey', {
        p_answers: { q1: 'yes' }, p_visitor_id: 'vis-host-rst-01',
      });
      const hostCode = hSub.reward.referralCode as string;
      const fSub = await clean.call(friend, 'submit_survey', {
        p_answers: { q1: 'yes' }, p_visitor_id: 'vis-frnd-rst-01', p_referrer_code: hostCode,
      });
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 15);
      assert.equal((await clean.call(host, 'my_survey_reward')).referralCount, 1);

      // 2. Admin resets friend's Wave 2 survey -> friend returns to uncompleted 0% AND host drops 15% -> 10%
      const r1 = await clean.call(a, 'staff_reset_survey', {
        p_user_id: friend.id, p_reason: 'test redo',
      });
      assert.equal(r1.ok, true);
      assert.equal(r1.responsesDeleted, 1);
      assert.equal(r1.couponCleared, true);
      assert.equal(r1.incomingReferralCleared, true);
      assert.equal(r1.earnedReferralsCleared, 0);
      assert.equal(r1.account.surveyCompleted, false);

      assert.equal((await clean.call(friend, 'my_survey_reward')).completed, false);
      assert.equal((await clean.call(friend, 'my_survey_reward')).discountPct, 0);
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 10, 'referrer discount steps back down');
      assert.equal((await clean.call(host, 'my_survey_reward')).referralCount, 0);

      // 3. Friend cleanly redoes submit_survey with host's referral code -> fresh active coupon + host climbs back 10% -> 15%!
      const fRedo = await clean.call(friend, 'submit_survey', {
        p_answers: { q1: 'redo' }, p_visitor_id: 'vis-frnd-rst-02', p_referrer_code: hostCode,
      });
      assert.notEqual(fRedo.coupon.code, fSub.coupon.code, 'mints a fresh coupon code');
      assert.equal(fRedo.reward.completed, true);
      assert.equal(fRedo.reward.discountPct, 10);
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 15);
      assert.equal((await clean.call(host, 'my_survey_reward')).referralCount, 1);

      // 4. Clearing host's earned referrals (keeping coupon) drops host's discount back to 10%
      const rHost = await clean.call(a, 'staff_reset_survey', {
        p_user_id: host.id, p_reason: 'clear referrals', p_revoke_coupon: false, p_clear_earned_referrals: true,
      });
      assert.equal(rHost.responsesDeleted, 1);
      assert.equal(rHost.couponCleared, false);
      assert.equal(rHost.earnedReferralsCleared, 1);
      assert.equal((await clean.call(host, 'my_survey_reward')).discountPct, 10);
      assert.equal((await clean.call(host, 'my_survey_reward')).referralCount, 0);

      // 5. Used coupon (uses_count > 0) is revoked rather than deleted to preserve audit history
      await clean.sql(`update public.coupons set uses_count = 1 where user_id = $1 and source = 'wave2_survey'`, [friend.id]);
      const rUsed = await clean.call(a, 'staff_reset_survey', { p_user_id: friend.id, p_reason: 'revoke used' });
      assert.equal(rUsed.couponCleared, true);
      const [usedRow] = await clean.sql(`select status, uses_count from public.coupons where user_id = $1 and source = 'wave2_survey'`, [friend.id]);
      assert.deepEqual(usedRow, { status: 'revoked', uses_count: 1 });

      // 6. Missing account returns 404 and staff_log records every reset
      assert.equal((await refused(clean.call(a, 'staff_reset_survey', { p_user_id: '00000000-0000-0000-0000-000000000000' }), 'not_found')).status, 404);
      const logs = await clean.sql(`select action from public.staff_log where action = 'reset_survey'`);
      assert.equal(logs.length, 3);
    } finally { await clean.close(); }
  });

  test('pg-safeupdate guard: every public/private runtime function uses WHERE on every UPDATE/DELETE', async () => {
    const fns = await db.sql<{ schema: string; name: string; src: string }>(`
      select n.nspname schema, p.proname name, p.prosrc src
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
    `);
    const bad: string[] = [];
    for (const f of fns) {
      const clean = f.src.replace(/--[^\n]*/g, '').replace(/'(?:''|[^'])*'/g, "''");
      const re = /\b(update|delete\s+from)\s+([a-z0-9_.]+)\b([\s\S]*?);/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(clean))) {
        const before = clean.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
        if (/(do\s+|of\s+|after\s+|before\s+|or\s+)$/.test(before)) continue;
        if (!/\bwhere\b/i.test(m[0])) bad.push(`${f.schema}.${f.name}: ${m[0].trim().slice(0, 80)}`);
      }
    }
    assert.deepEqual(bad, [], 'hosted Supabase pg-safeupdate requires WHERE on every runtime UPDATE/DELETE');
  });
});
