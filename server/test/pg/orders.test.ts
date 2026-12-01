import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, smallTiers, BUYER, type TestDb, type TestUser } from './db.ts';

const hold = (db: TestDb, u: TestUser, items: { seatId: string; tierId: string }[], buyer = BUYER) =>
  db.call(u, 'place_order', { p_buyer: buyer, p_items: items });

describe('orders and seat holds', () => {
  let db: TestDb;
  before(async () => { db = await freshDb(); await smallTiers(db); });
  after(async () => { await db.close(); });

  test('holding seats gives a 15-minute order with payment details', async () => {
    await db.sql(`update public.settings set bank_account = '000000000', bank_account_name = 'TEST ACCOUNT'`);
    const a = await db.user('hold@example.test');
    const o = (await hold(db, a, [{ seatId: 'A1', tierId: 'vip' }, { seatId: 'A2', tierId: 'early-bird' }])).order;
    assert.match(o.code, /^YT\d{6}$/);
    assert.equal(o.status, 'held');
    assert.equal(o.totalVnd, 550000);
    assert.equal(Date.parse(o.holdExpiresAt) - Date.parse(o.createdAt), 15 * 60_000);
    assert.equal(o.payment.note, o.code);
    assert.equal(o.payment.testPay, true);
    assert.match(o.payment.qrImageUrl, /amount=550000&des=YT\d{6}/);
    assert.deepEqual(o.tickets.map((t: any) => [t.seat.id, t.status, t.holderName, t.code]),
      [['A1', 'held', BUYER.name, null], ['A2', 'held', BUYER.name, null]]);

    const mine = await db.call(a, 'hall');
    const anon = await db.call(null, 'hall');
    assert.equal(mine.seats.find((x: any) => x.id === 'A1').state, 'mine');
    assert.equal(anon.seats.find((x: any) => x.id === 'A1').state, 'held');
    const live = await db.asRole(null, `select state, hold_expires_at from public.seats where id = 'A1'`);
    assert.equal(live[0].state, 'held', 'the live seat table follows the hold');
    assert.ok(live[0].hold_expires_at);
    assert.equal((await db.call(a, 'me')).user.name, BUYER.name, 'first booking fills in the account name');
  });

  test('one seat can never be in two live orders: the database refuses a second live ticket, even from two connections at once', async () => {
    const a = await db.user('raw-a@example.test');
    const b = await db.user('raw-b@example.test');
    const oa = (await hold(db, a, [{ seatId: 'J1', tierId: 'early-bird' }])).order;
    const ob = (await hold(db, b, [{ seatId: 'J2', tierId: 'vip' }])).order;
    const [ida] = await db.sql(`select id from public.orders where code = $1`, [oa.code]);
    const [idb] = await db.sql(`select id from public.orders where code = $1`, [ob.code]);
    // Two raw connections skip every function and lock: only the unique index stands in the way.
    const c1 = await db.pool.connect();
    const c2 = await db.pool.connect();
    try {
      await c1.query('begin');
      await c2.query('begin');
      const ins = `insert into public.tickets (order_id, seat_id, tier_id, price_vnd, status, holder_name, created_at) values ($1, 'J9', 'standard', 0, 'valid', 'x', now())`;
      await c1.query(ins, [ida.id]);
      const second = c2.query(ins, [idb.id]).then(() => 'inserted', (e) => e.message);
      await new Promise((r) => setTimeout(r, 200)); // c2 is now waiting on c1
      await c1.query('commit');
      assert.match(await second, /one_live_ticket_per_seat/);
      await c2.query('rollback');
    } finally { c1.release(); c2.release(); }
    const [n] = await db.sql(`select count(*)::int n from public.tickets where seat_id = 'J9' and status in ('held','valid')`);
    assert.equal(n.n, 1);
  });

  test('a hold that runs out frees its seats', async () => {
    const a = await db.user('expire-a@example.test');
    const b = await db.user('expire-b@example.test');
    const o = (await hold(db, a, [{ seatId: 'E1', tierId: 'early-bird' }])).order;
    const ebLeft = async () => (await db.call(null, 'list_tiers')).tiers.find((t: any) => t.id === 'early-bird').left;
    assert.equal(await ebLeft(), 0, 'all three early-bird tickets held now: A2, J1 and E1');

    await db.advanceMinutes(14);
    await refused(hold(db, b, [{ seatId: 'E1', tierId: 'early-bird' }]), 'seat_taken');

    await db.advanceMinutes(1);
    assert.equal((await db.call(null, 'hall')).seats.find((x: any) => x.id === 'E1').state, 'free');
    const after = (await db.call(a, 'get_order', { p_code: o.code })).order;
    assert.equal(after.status, 'expired');
    assert.equal(after.tickets[0].status, 'released');
    assert.ok(await ebLeft() >= 1, 'the early-bird ticket came back');
    assert.equal((await hold(db, b, [{ seatId: 'E1', tierId: 'early-bird' }])).order.status, 'held', 'someone else can now take it');
  });

  test('the scheduled sweep frees seats on the live seat table too', async () => {
    const a = await db.user('sweep@example.test');
    await hold(db, a, [{ seatId: 'E5', tierId: 'early-bird' }]);
    await db.advanceMinutes(16);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'E5'`))[0].state, 'held', 'until something sweeps');
    assert.ok(await db.call('service', 'release_expired_holds') >= 1);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'E5'`))[0].state, 'free');
  });

  test('limits: 10 seats, real seats, open tiers, caps, details', async () => {
    const a = await db.user('limits@example.test');
    const eleven = Array.from({ length: 11 }, (_, i) => ({ seatId: `K${i + 1}`, tierId: 'early-bird' }));
    assert.equal((await refused(hold(db, a, eleven), 'too_many_seats')).details.max, 10);
    assert.deepEqual((await refused(hold(db, a, [{ seatId: 'Z99', tierId: 'early-bird' }]), 'bad_request')).details.seats, ['Z99']);
    const ns = await refused(hold(db, a, [{ seatId: 'K1', tierId: 'standard' }]), 'tier_not_on_sale');
    assert.equal(ns.details.status, 'not_yet', 'standard waits for early bird');
    assert.equal(ns.status, 409);
    const four = ['K1', 'K2', 'K3', 'K4'].map((seatId) => ({ seatId, tierId: 'early-bird' }));
    assert.equal((await refused(hold(db, a, four), 'tier_sold_out')).details.left, 3);
    assert.equal((await refused(hold(db, a, [{ seatId: 'K1', tierId: 'early-bird' }], { ...BUYER, phone: 'abc' }), 'bad_request')).details.field, 'buyer.phone');
    assert.equal((await refused(hold(db, a, [{ seatId: 'K1', tierId: 'early-bird' }, { seatId: 'K1', tierId: 'vip' }]), 'bad_request')).details.field, 'items');
    const anon = await refused(db.call(null, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'K1', tierId: 'early-bird' }] }), '42501');
    assert.equal(anon.status, null, 'anonymous callers cannot even reach it');
    await db.sql(`update public.seats set blocked = true, blocked_reason = 'camera' where id = 'K5'`);
    assert.deepEqual((await refused(hold(db, a, [{ seatId: 'K5', tierId: 'vip' }]), 'seat_blocked')).details.seats, ['K5']);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'K5'`))[0].state, 'blocked');
  });

  test('a new order replaces your old waiting one; cancelling frees seats; others cannot see it', async () => {
    const a = await db.user('replace@example.test');
    const first = (await hold(db, a, [{ seatId: 'F1', tierId: 'early-bird' }])).order;
    const second = (await hold(db, a, [{ seatId: 'F2', tierId: 'early-bird' }])).order;
    assert.equal((await db.call(a, 'get_order', { p_code: first.code })).order.status, 'cancelled');
    assert.equal((await db.call(a, 'cancel_order', { p_code: second.code })).order.status, 'cancelled');
    const hall = (await db.call(null, 'hall')).seats;
    assert.equal(hall.find((x: any) => x.id === 'F1').state, 'free');
    assert.equal(hall.find((x: any) => x.id === 'F2').state, 'free');
    await refused(db.call(a, 'cancel_order', { p_code: second.code }), 'order_not_held');
    const other = await db.user('nosy@example.test');
    assert.equal((await refused(db.call(other, 'get_order', { p_code: second.code }), 'not_allowed')).status, 403);
    assert.equal((await db.call(a, 'my_orders')).orders.length, 2);
  });
});

describe('the seat race', () => {
  test('one seat can never be in two live orders: two requests at the same instant, 25 rounds', async () => {
    const db = await freshDb();
    try {
      await db.setClock('2027-02-08T14:00:00.000Z');
      for (let round = 0; round < 25; round++) {
        const seat = `L${(round % 22) + 1}`;
        if (round === 22) await db.advanceMinutes(16); // let the first holds run out, then race for the same seats again
        const [u1, u2] = await Promise.all([db.user(`race${round}a@example.test`), db.user(`race${round}b@example.test`)]);
        const results = await Promise.allSettled([
          hold(db, u1, [{ seatId: seat, tierId: 'early-bird' }]),
          hold(db, u2, [{ seatId: seat, tierId: 'vip' }]),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected'], `round ${round}`);
        assert.equal((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code, 'seat_taken');
        const [n] = await db.sql(`select count(*)::int n from public.tickets where seat_id = $1 and status in ('held','valid')`, [seat]);
        assert.equal(n.n, 1);
      }
    } finally { await db.close(); }
  });

  test('the last early-bird ticket goes to one of two buyers pressing pay at once', async () => {
    const db = await freshDb();
    try {
      await smallTiers(db);
      await db.sql(`update public.tiers set quantity = 1 where id = 'early-bird'`);
      const [u1, u2] = await Promise.all([db.user('last1@example.test'), db.user('last2@example.test')]);
      const results = await Promise.allSettled([
        hold(db, u1, [{ seatId: 'M1', tierId: 'early-bird' }]),
        hold(db, u2, [{ seatId: 'M2', tierId: 'early-bird' }]),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      const loser = (results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason;
      assert.equal(loser.code, 'tier_not_on_sale');
      assert.equal(loser.details.status, 'sold_out');
    } finally { await db.close(); }
  });
});

describe('tier rules', () => {
  test('standard opens when early bird sells out, and its price steps up by date', async () => {
    const db = await freshDb();
    try {
      await smallTiers(db);
      const a = await db.user('tiers@example.test');
      let tiers = (await db.call(null, 'list_tiers')).tiers;
      assert.deepEqual(tiers.map((t: any) => [t.id, t.status, t.priceVnd]), [['early-bird', 'on_sale', 150000], ['standard', 'not_yet', 200000], ['vip', 'on_sale', 400000]]);
      assert.equal(tiers[1].nextPrice.priceVnd, 250000);
      assert.equal(Date.parse(tiers[1].nextPrice.from), Date.parse('2027-03-28T17:00:00.000Z'));

      await hold(db, a, [{ seatId: 'G1', tierId: 'early-bird' }, { seatId: 'G2', tierId: 'early-bird' }, { seatId: 'G3', tierId: 'early-bird' }]);
      tiers = (await db.call(null, 'list_tiers')).tiers;
      assert.deepEqual(tiers.map((t: any) => t.status), ['sold_out', 'on_sale', 'on_sale']);

      await db.setClock('2027-03-29T00:00:00.000Z');
      const a2 = await db.user('tiers-a2@example.test');
      await hold(db, a2, [{ seatId: 'G1', tierId: 'early-bird' }, { seatId: 'G2', tierId: 'early-bird' }, { seatId: 'G3', tierId: 'early-bird' }]);
      const st = (await db.call(null, 'list_tiers')).tiers[1];
      assert.equal(st.status, 'on_sale');
      assert.equal(st.priceVnd, 250000);
      assert.equal(st.nextPrice, null);
      const b = await db.user('tiers-b@example.test'); // a2's own new order would cancel a2's early-bird hold
      assert.equal((await hold(db, b, [{ seatId: 'H1', tierId: 'standard' }])).order.totalVnd, 250000, 'price fixed at the step in force');
    } finally { await db.close(); }
  });

  test('nothing is on sale before the opening time', async () => {
    const db = await freshDb();
    try {
      await db.setClock('2027-01-09T12:59:00.000Z');
      const a = await db.user('early@example.test');
      await refused(hold(db, a, [{ seatId: 'A1', tierId: 'early-bird' }]), 'tier_not_on_sale');
      await db.setClock('2027-01-09T13:01:00.000Z');
      assert.equal((await hold(db, a, [{ seatId: 'A1', tierId: 'early-bird' }])).order.status, 'held', 'Early Bird opens 9 Jan 20:00');
      await refused(hold(db, a, [{ seatId: 'A2', tierId: 'vip' }]), 'tier_not_on_sale');
    } finally { await db.close(); }
  });
});
