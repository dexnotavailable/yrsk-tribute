// Phase 2 Standing-Show Checkout & Wave 2 Survey Coupon Redemption (REQ-018) PG17 tests.
// Uses clear placeholder prices (zero unreleased public-repo prices) to verify every invariant:
// - Standing capacity cap (300) without seat selection
// - Split Early Bird pools (70 total: Standard <= 50, VIP <= 15, TRIBUTE <= 5; no rollover) & hard close (07/02 23:59)
// - Partial EB spillover inside a single multi-ticket order when a tier's EB pool runs out mid-order
// - TRIBUTE hard total cap (20), monotonic collector serials 01/20..20/20 assigned on payment, hard close (16/03 23:59)
// - Wave 2 survey coupon (10%-25%): 1 ticket/account (highest-priced eligible ticket), stacks on EB,
//   uniform 150,000 VND cap, exact integer đồng (NO 1,000đ rounding), 21-day window (10/01-31/01),
//   standalone merch exclusion, safe rollback on cancel/replace/expiry sweep, and no double redemption.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';

/** Configure a fresh DB into Phase 2 standing mode with placeholder prices (never real launch prices). */
async function setupStandingMode(db: TestDb, opts: {
  standingCapacity?: number;
  ebPoolCap?: number;
  standardEbCap?: number;
  vipEbCap?: number;
  tributeEbCap?: number;
  tributeTotalCap?: number;
} = {}) {
  const standingCap = opts.standingCapacity ?? 300;
  const ebPoolCap = opts.ebPoolCap ?? 70;
  const standardEbCap = opts.standardEbCap ?? 50;
  const vipEbCap = opts.vipEbCap ?? 15;
  const tributeEbCap = opts.tributeEbCap ?? 5;
  const tributeTotalCap = opts.tributeTotalCap ?? 20;

  await db.sql(`
    update public.settings set
      standing_mode = true,
      standing_capacity = $1,
      eb_pool_cap = $2,
      eb_ends_at = timestamptz '2027-02-07T23:59:59+07:00',
      sales_open_at = timestamptz '2027-01-10T20:00:00+07:00',
      coupon_ends_at = timestamptz '2027-01-31T23:59:59+07:00',
      coupon_max_discount_vnd = 150000,
      show_date = date '2027-04-04',
      bank_name = 'MBBank',
      bank_code = 'MB',
      bank_account = '0000000000',
      bank_account_name = 'TEST ACCOUNT',
      survey_ends_at = null
    where id = true
  `, [standingCap, ebPoolCap]);

  // Deactivate legacy separate early-bird tier and configure the 3 standing tiers + 1 standalone merch tier.
  await db.sql(`update public.tiers set active = false where id = 'early-bird'`);
  await db.sql(`delete from public.tier_prices where tier_id in ('standard', 'vip', 'tribute', 'merch-tee')`);

  await db.sql(`
    insert into public.tiers (id, sort, name, perks, vip, quantity, eb_price_vnd, eb_cap, numbered_cap, tier_kind, sale_starts_at, sale_ends_at, opens_after, active)
    values
      ('standard', 0, '{"vi":"Standard","en":"Standard"}'::jsonb, '{"vi":["Vé đứng"],"en":["Standing entry"]}'::jsonb,
        false, null, 150000, $4, null, 'ticket', '2027-01-10T20:00:00+07:00', null, null, true),
      ('vip', 1, '{"vi":"VIP","en":"VIP"}'::jsonb, '{"vi":["Vé đứng + quà VIP"],"en":["Standing + VIP pack"]}'::jsonb,
        true, null, 350000, $1, null, 'ticket', '2027-01-10T20:00:00+07:00', null, null, true),
      ('tribute', 2, '{"vi":"TRIBUTE","en":"TRIBUTE"}'::jsonb, '{"vi":["Đánh số 01/20 - 20/20"],"en":["Numbered 01/20 - 20/20"]}'::jsonb,
        true, $3, 800000, $2, $3, 'ticket', '2027-01-10T20:00:00+07:00', '2027-03-16T23:59:59+07:00', null, true),
      ('merch-tee', 3, '{"vi":"Áo thun Pre-order","en":"Pre-order T-Shirt"}'::jsonb, '{"vi":["Merch bán lẻ"],"en":["Standalone merch"]}'::jsonb,
        false, null, null, null, null, 'merch', '2027-01-10T20:00:00+07:00', '2027-03-16T23:59:59+07:00', null, true)
    on conflict (id) do update set
      sort = excluded.sort, name = excluded.name, perks = excluded.perks, vip = excluded.vip,
      quantity = excluded.quantity, eb_price_vnd = excluded.eb_price_vnd, eb_cap = excluded.eb_cap,
      numbered_cap = excluded.numbered_cap, tier_kind = excluded.tier_kind,
      sale_starts_at = excluded.sale_starts_at, sale_ends_at = excluded.sale_ends_at,
      opens_after = excluded.opens_after, active = true
  `, [vipEbCap, tributeEbCap, tributeTotalCap, standardEbCap]);

  // Placeholder base prices (zero overlap with unreleased real launch prices).
  await db.sql(`
    insert into public.tier_prices (tier_id, starts_at, price_vnd) values
      ('standard', '2027-01-10T20:00:00+07:00', 200000),
      ('vip', '2027-01-10T20:00:00+07:00', 500000),
      ('tribute', '2027-01-10T20:00:00+07:00', 950000),
      ('merch-tee', '2027-01-10T20:00:00+07:00', 210000)
  `);
}

async function giveWave2Coupon(db: TestDb, user: TestUser, pct: number): Promise<string> {
  const sub = await db.call(user, 'submit_survey', {
    p_answers: { location: 'hanoi', price_comfort: '250k' },
    p_visitor_id: 'vis-' + user.id.slice(0, 12),
  });
  const code = sub.coupon.code as string;
  if (pct !== 10) {
    await db.sql(`update public.coupons set discount_pct = $1 where code = $2`, [pct, code]);
  }
  return code;
}

describe('Phase 2 standing-show checkout & Wave 2 coupon redemption (REQ-018)', () => {
  let db: TestDb;
  before(async () => {
    db = await freshDb();
    await setupStandingMode(db);
    await db.setClock('2027-01-10T13:05:00.000Z'); // 20:05 VN on launch night (10/01/2027)
  });
  after(async () => { await db.close(); });

  test('lists standing tiers, split 50/15/5 EB pools (70 total), and global 300 capacity', async () => {
    const t = await db.call(null, 'list_tiers');
    assert.equal(t.standingMode, true);
    assert.equal(t.standingCapacity, 300);
    assert.equal(t.standingLeft, 300);
    assert.equal(t.ebPoolCap, 70);
    assert.equal(t.ebPoolLeft, 70);

    const byId = Object.fromEntries(t.tiers.map((x: any) => [x.id, x]));
    assert.equal(byId.standard.priceVnd, 150000);
    assert.equal(byId.standard.basePriceVnd, 200000);
    assert.equal(byId.standard.ebCap, 50);
    assert.equal(byId.standard.ebLeft, 50);
    assert.equal(byId.standard.quantity, null);
    assert.equal(byId.standard.left, 300);

    assert.equal(byId.vip.priceVnd, 350000);
    assert.equal(byId.vip.ebCap, 15);
    assert.equal(byId.vip.ebLeft, 15);
    assert.equal(byId.vip.quantity, null);

    assert.equal(byId.tribute.priceVnd, 800000);
    assert.equal(byId.tribute.ebCap, 5);
    assert.equal(byId.tribute.ebLeft, 5);
    assert.equal(byId.tribute.quantity, 20);
    assert.equal(byId.tribute.numberedCap, 20);
    assert.equal(byId.tribute.left, 20);

    const prog = await db.call(null, 'progress');
    assert.equal(prog.seatsTotal, 300);
  });

  test('REQ-018: 1-ticket Wave 2 coupon on highest-priced ticket, stacks on EB, 150k cap, NO rounding, exact VietQR', async () => {
    const clean = await freshDb();
    try {
      await setupStandingMode(clean);
      // Set Standard EB to 145,000 so 25% = 36,250 -> exact 108,750đ (proves NO 1,000đ rounding!)
      await clean.sql(`update public.tiers set eb_price_vnd = 145000 where id = 'standard'`);
      await clean.setClock('2027-01-10T13:05:00.000Z'); // 20:05 VN on 10/01/2027

      const fanExact = await clean.user('fan-exact@example.test');
      const codeExact = await giveWave2Coupon(clean, fanExact, 25);

      // Single Standard EB ticket with 25% coupon: 145,000 - 36,250 = 108,750 (exact, no rounding!)
      const o1 = (await clean.call(fanExact, 'place_order', {
        p_buyer: BUYER,
        p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(o1.standing, true);
      assert.equal(o1.subtotalVnd, 200000);
      assert.equal(o1.ebDiscountVnd, 55000);
      assert.equal(o1.couponCode, codeExact);
      assert.equal(o1.couponDiscountVnd, 36250);
      assert.equal(o1.totalVnd, 108750);
      assert.match(o1.payment.qrImageUrl, /amount=108750&des=YT\d{6}/);
      assert.equal(o1.tickets[0].isEarlyBird, true);
      assert.equal(o1.tickets[0].standing, true);

      // Multi-ticket mixed order (2x Standard EB + 1x VIP EB) with 25% coupon:
      // applies ONLY to the single highest-priced ticket (VIP EB 350,000 * 25% = 87,500), never all 3!
      const fanMulti = await clean.user('fan-multi@example.test');
      await giveWave2Coupon(clean, fanMulti, 25);
      const o2 = (await clean.call(fanMulti, 'place_order', {
        p_buyer: BUYER,
        p_items: [{ tierId: 'standard', quantity: 2 }, { tierId: 'vip', quantity: 1 }],
      })).order;
      assert.equal(o2.tickets.length, 3);
      assert.equal(o2.subtotalVnd, 200000 * 2 + 500000); // 900,000
      assert.equal(o2.ebDiscountVnd, 55000 * 2 + 150000); // 260,000
      assert.equal(o2.couponDiscountVnd, 87500); // 25% of single VIP EB 350k
      assert.equal(o2.totalVnd, 900000 - 260000 - 87500); // 552,500 exact!
      const vipTicket = o2.tickets.find((t: any) => t.tier.id === 'vip');
      assert.equal(o2.couponTicketId, vipTicket.id);

      // High-tier TRIBUTE EB (800,000) with 25% coupon (raw 200,000) hits uniform 150,000 cap!
      const fanTribute = await clean.user('fan-tribute@example.test');
      await giveWave2Coupon(clean, fanTribute, 25);
      const o3 = (await clean.call(fanTribute, 'place_order', {
        p_buyer: BUYER,
        p_items: [{ tierId: 'tribute', quantity: 1 }],
      })).order;
      assert.equal(o3.subtotalVnd, 950000);
      assert.equal(o3.ebDiscountVnd, 150000);
      assert.equal(o3.couponDiscountVnd, 150000); // capped at 150k!
      assert.equal(o3.totalVnd, 650000);

      // Standalone merch order: Wave 2 coupon MUST NOT apply or be consumed!
      const fanMerch = await clean.user('fan-merch@example.test');
      const merchCoupon = await giveWave2Coupon(clean, fanMerch, 20);
      const oMerch = (await clean.call(fanMerch, 'place_order', {
        p_buyer: BUYER,
        p_items: [{ tierId: 'merch-tee', quantity: 2 }],
      })).order;
      assert.equal(oMerch.couponCode, null);
      assert.equal(oMerch.couponDiscountVnd, 0);
      assert.equal(oMerch.totalVnd, 420000);
      const myCoupons = (await clean.call(fanMerch, 'my_coupons')).coupons;
      assert.equal(myCoupons.find((c: any) => c.code === merchCoupon).status, 'active');
    } finally {
      await clean.close();
    }
  });

  test('coupon lifecycle: rollback on cancel, replace, and hold expiry sweep; consumed permanently on pay', async () => {
    const clean = await freshDb();
    try {
      await setupStandingMode(clean);
      await clean.setClock('2027-01-12T12:00:00.000Z');
      const fan = await clean.user('fan-life@example.test');
      const code = await giveWave2Coupon(clean, fan, 20);

      // Hold order #1 -> coupon reserved (used while held)
      const o1 = (await clean.call(fan, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(o1.couponCode, code);
      assert.equal((await clean.call(fan, 'my_coupons')).coupons[0].status, 'used');

      // Cancel order #1 -> coupon cleanly restored to active
      await clean.call(fan, 'cancel_order', { p_code: o1.code });
      const afterCancel = (await clean.call(fan, 'my_coupons')).coupons[0];
      assert.equal(afterCancel.status, 'active');
      assert.equal(afterCancel.usesCount, 0);

      // Hold order #2 and let 15-min hold expire -> sweep restores coupon to active
      const o2 = (await clean.call(fan, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(o2.couponCode, code);
      await clean.advanceMinutes(16);
      await clean.call('service', 'release_expired_holds');
      const afterExpire = (await clean.call(fan, 'my_coupons')).coupons[0];
      assert.equal(afterExpire.status, 'active');
      assert.equal(afterExpire.usesCount, 0);

      // Hold order #3, then replace it immediately with order #4 -> coupon transfers cleanly to order #4
      await clean.call(fan, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      });
      const o4 = (await clean.call(fan, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'vip', quantity: 1 }],
      })).order;
      assert.equal(o4.couponCode, code);
      assert.equal(o4.couponDiscountVnd, 70000); // 20% of 350k

      // Pay order #4 -> coupon permanently used; next order gets no coupon
      await clean.call(fan, 'test_pay', { p_code: o4.code });
      assert.equal((await clean.call(fan, 'my_coupons')).coupons[0].status, 'used');
      const o5 = (await clean.call(fan, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(o5.couponCode, null);
      assert.equal(o5.couponDiscountVnd, 0);
    } finally {
      await clean.close();
    }
  });

  test('21-day coupon validity window (10/01 20:00 -> 31/01 23:59 VN) and EB hard close (07/02 23:59 VN)', async () => {
    const clean = await freshDb();
    try {
      await setupStandingMode(clean);
      const fanA = await clean.user('fan-win-a@example.test');
      const fanB = await clean.user('fan-win-b@example.test');
      const codeA = await giveWave2Coupon(clean, fanA, 20);
      const codeB = await giveWave2Coupon(clean, fanB, 20);

      // Inside 21-day window (2027-01-31 23:59:50 VN = 16:59:50Z): eligible
      await clean.setClock('2027-01-31T16:59:50.000Z');
      assert.equal((await clean.call(fanA, 'my_coupons')).coupons[0].eligibleNow, true);
      const oIn = (await clean.call(fanA, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(oIn.couponCode, codeA);
      assert.equal(oIn.couponDiscountVnd, 30000);

      // 1 second past 31/01 23:59:59 VN (01/02 00:00:00 VN = 17:00:00Z): coupon expired, EB still open!
      await clean.setClock('2027-01-31T17:00:00.000Z');
      const cB = (await clean.call(fanB, 'my_coupons')).coupons[0];
      assert.equal(cB.eligibleNow, false);
      assert.equal(cB.ineligibleReason, 'expired');
      // Explicit expired code refused with 409 coupon_expired
      await refused(clean.call(fanB, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }], p_coupon_code: codeB,
      }), 'coupon_expired');
      // Auto checkout ignores expired coupon, still receives Early Bird price!
      const oAfterCoupon = (await clean.call(fanB, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(oAfterCoupon.couponCode, null);
      assert.equal(oAfterCoupon.ebDiscountVnd, 50000);
      assert.equal(oAfterCoupon.totalVnd, 150000);

      // Past EB hard close (08/02 00:00:00 VN = 2027-02-07T17:00:00Z): regular base price applies
      await clean.setClock('2027-02-07T17:00:00.000Z');
      const tiersAfterEb = await clean.call(null, 'list_tiers');
      assert.equal(tiersAfterEb.ebPoolLeft, 0);
      const oAfterEb = (await clean.call(fanB, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
      })).order;
      assert.equal(oAfterEb.ebDiscountVnd, 0);
      assert.equal(oAfterEb.totalVnd, 200000);
      assert.equal(oAfterEb.tickets[0].isEarlyBird, false);

      // Past TRIBUTE hard close (17/03 00:00:00 VN = 2027-03-16T17:00:00Z): TRIBUTE status = ended
      await clean.setClock('2027-03-16T17:00:00.000Z');
      await refused(clean.call(fanB, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'tribute', quantity: 1 }],
      }), 'tier_not_on_sale');
    } finally {
      await clean.close();
    }
  });

  test('split EB pools (no rollover), per-tier caps, global standing cap, and TRIBUTE 01/N..N/N serials', async () => {
    const clean = await freshDb();
    try {
      // Small deterministic caps to test strict split EB pools (no rollover) + partial spillover:
      // standing = 8, total EB = 4 (Standard EB = 1, VIP EB = 2, TRIBUTE EB = 1), TRIBUTE total cap = 3
      await setupStandingMode(clean, {
        standingCapacity: 8, ebPoolCap: 4, standardEbCap: 1, vipEbCap: 2, tributeEbCap: 1, tributeTotalCap: 3,
      });
      await clean.setClock('2027-01-10T13:05:00.000Z');

      const u1 = await clean.user('pool1@example.test');
      const u2 = await clean.user('pool2@example.test');
      const u3 = await clean.user('pool3@example.test');
      const u4 = await clean.user('pool4@example.test');

      // u3 buys 2x Standard FIRST while VIP (2) & TRIBUTE (1) EB are still untouched:
      // Standard strictly gets ONLY 1 EB (150k) + 1 base (200k) — ZERO rollover from VIP/TRIBUTE!
      const o3 = (await clean.call(u3, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 2 }],
      })).order;
      assert.equal(o3.tickets.filter((t: any) => t.isEarlyBird).length, 1);
      assert.equal(o3.ebDiscountVnd, 50000);
      assert.equal(o3.totalVnd, 350000);
      const afterStd = await clean.call(null, 'list_tiers');
      const afterStdById = Object.fromEntries(afterStd.tiers.map((x: any) => [x.id, x]));
      assert.equal(afterStdById.standard.ebLeft, 0);
      assert.equal(afterStdById.standard.priceVnd, 200000); // Standard flipped to base price
      assert.equal(afterStdById.vip.ebLeft, 2); // VIP EB untouched
      assert.equal(afterStdById.tribute.ebLeft, 1); // TRIBUTE EB untouched

      // u1 buys 2x TRIBUTE: only 1 gets TRIBUTE EB cap (800k), 2nd pays base (950k); total EB 3 -> 2!
      const o1 = (await clean.call(u1, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'tribute', quantity: 2 }],
      })).order;
      assert.equal(o1.tickets.filter((t: any) => t.isEarlyBird).length, 1);
      assert.equal(o1.subtotalVnd, 1_900_000);
      assert.equal(o1.ebDiscountVnd, 150000);
      assert.equal(o1.totalVnd, 1750000);
      // Before paying, editionNumber is null (cancelled holds never burn 01/03)
      assert.equal(o1.tickets[0].editionNumber, null);

      // u2 buys 3x VIP: VIP EB cap is 2 (gets 2 EB @ 350k, 1 base @ 500k); total EB 2 -> 0!
      const o2 = (await clean.call(u2, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'vip', quantity: 3 }],
      })).order;
      assert.equal(o2.tickets.filter((t: any) => t.isEarlyBird).length, 2);
      assert.equal(o2.ebDiscountVnd, 300000);
      assert.equal(o2.totalVnd, 350000 * 2 + 500000);

      // Live standing count is now 2 + 3 + 2 = 7 out of 8 (1 standing slot left, 1 TRIBUTE slot left, 0 EB left)
      const midTiers = await clean.call(null, 'list_tiers');
      assert.equal(midTiers.standingLeft, 1);
      assert.equal(midTiers.ebPoolLeft, 0);

      // u4 tries to buy 2x Standard -> blocked by global standing cap (only 1 left)
      await refused(clean.call(u4, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 2 }],
      }), 'tier_sold_out');

      // u4 buys the final 1x TRIBUTE (regular price 950k, 0 EB left) and pays FIRST -> gets 01/03!
      const o4 = (await clean.call(u4, 'place_order', {
        p_buyer: BUYER, p_items: [{ tierId: 'tribute', quantity: 1 }],
      })).order;
      assert.equal(o4.tickets[0].isEarlyBird, false);
      const paid4 = (await clean.call(u4, 'test_pay', { p_code: o4.code })).order;
      assert.equal(paid4.tickets[0].editionNumber, 1);
      assert.equal(paid4.tickets[0].editionTotal, 3);
      assert.equal(paid4.tickets[0].seat.id, '01/03');

      // Now u1 pays their 2x TRIBUTE -> gets 02/03 and 03/03 monotonically, zero gaps!
      const paid1 = (await clean.call(u1, 'test_pay', { p_code: o1.code })).order;
      assert.deepEqual(paid1.tickets.map((t: any) => t.editionNumber), [2, 3]);
      assert.deepEqual(paid1.tickets.map((t: any) => t.seat.id), ['02/03', '03/03']);

      // Door check-in & search_tickets work seamlessly on standing tickets with seat_id IS NULL!
      const door = await clean.user('door-stand@example.test', 'door');
      const search = await clean.call(door, 'search_tickets', { p_q: paid4.code });
      assert.equal(search.tickets.length, 1);
      assert.equal(search.tickets[0].seat.id, '01/03');
      const scan = await clean.call(door, 'check_in', { p_code: paid4.tickets[0].code });
      assert.equal(scan.result, 'ok');
      assert.equal(scan.ticket.seat.id, '01/03');

      // Admin staff_grant_ticket works with null seat_id in standing mode once a slot frees up
      const admin = await clean.user('admin-stand@example.test', 'admin');
      await clean.call(u3, 'cancel_order', { p_code: o3.code });
      const granted = await clean.call(admin, 'staff_grant_ticket', {
        p_user_id: u3.id, p_tier_id: 'vip', p_seat_id: null, p_reason: 'comp-standing',
      });
      assert.equal(granted.ticket.seatId, 'GA');
      assert.equal(granted.ticket.standing, true);
    } finally {
      await clean.close();
    }
  });

  test('concurrency race: 6 simultaneous buyers racing for 1 last standing/EB slot produce exactly 1 winner', async () => {
    const clean = await freshDb();
    try {
      await setupStandingMode(clean, { standingCapacity: 1, ebPoolCap: 1 });
      await clean.setClock('2027-01-10T13:05:00.000Z');
      const buyers = await Promise.all(Array.from({ length: 6 }, (_, i) => clean.user(`race${i}@example.test`)));

      const outcomes = await Promise.allSettled(
        buyers.map((u) => clean.call(u, 'place_order', {
          p_buyer: BUYER, p_items: [{ tierId: 'standard', quantity: 1 }],
        })),
      );
      const winners = outcomes.filter((o) => o.status === 'fulfilled');
      const losers = outcomes.filter((o) => o.status === 'rejected');
      assert.equal(winners.length, 1);
      assert.equal(losers.length, 5);
    } finally {
      await clean.close();
    }
  });
});
