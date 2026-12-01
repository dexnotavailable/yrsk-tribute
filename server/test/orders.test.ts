import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { startServer, hold, BUYER, type TestServer } from './helpers.ts';
import { openDb } from '../src/db.ts';

describe('orders and seat holds', () => {
  let s: TestServer;
  before(async () => { s = await startServer(); });
  after(async () => { await s.close(); });

  test('holding seats gives a 15-minute order with payment details', async () => {
    const a = await s.user('hold@example.test');
    const r = await hold(s, a.token, [{ seatId: 'A1', tierId: 'vip' }, { seatId: 'A2', tierId: 'early-bird' }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const o = r.body.order;
    assert.match(o.code, /^YT\d{6}$/);
    assert.equal(o.status, 'held');
    assert.equal(o.totalVnd, 550000);
    assert.equal(Date.parse(o.holdExpiresAt) - Date.parse(o.createdAt), 15 * 60_000);
    assert.equal(o.payment.note, o.code);
    assert.equal(o.payment.amountVnd, 550000);
    assert.equal(o.payment.testPay, true);
    assert.match(o.payment.qrImageUrl, /amount=550000&des=YT\d{6}/);
    assert.deepEqual(o.tickets.map((t: any) => [t.seat.id, t.status, t.holderName, t.code]),
      [['A1', 'held', BUYER.name, null], ['A2', 'held', BUYER.name, null]]);

    const mine = await s.api('GET', '/hall', { token: a.token });
    const other = await s.api('GET', '/hall');
    assert.equal(mine.body.seats.find((x: any) => x.id === 'A1').state, 'mine');
    assert.equal(other.body.seats.find((x: any) => x.id === 'A1').state, 'held');
    assert.equal(other.body.seats.length, 400);
    assert.equal(other.body.layout.standIn, true);
    assert.deepEqual([other.body.layout.width, other.body.layout.height], [240, 256]);

    const me = await s.api('GET', '/me', { token: a.token });
    assert.equal(me.body.user.name, BUYER.name, 'first booking fills in the account name');
  });

  test('one seat can never be in two live orders: two database connections racing', async () => {
    const [u1, u2] = await Promise.all([s.user('worker1@example.test'), s.user('worker2@example.test')]);
    const shared = new SharedArrayBuffer(4);
    const flag = new Int32Array(shared);
    const start = (userId: number, email: string) => new Worker(new URL('./hold-worker.ts', import.meta.url), {
      workerData: { dbPath: s.settings.DATABASE_PATH, settings: s.settings, user: { id: userId, email }, seatId: 'D5', tierId: 'early-bird', now: s.clock.now().toISOString(), shared },
    });
    const workers = [start(u1.id, 'worker1@example.test'), start(u2.id, 'worker2@example.test')];
    const ready = workers.map((w) => new Promise((res) => w.once('message', res)));
    const results = workers.map((w) => new Promise<any>((res, rej) => { w.on('message', (m) => m !== 'ready' && res(m)); w.once('error', rej); }));
    await Promise.all(ready);
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0); // both go at once
    const out = await Promise.all(results);
    assert.deepEqual(out.map((o) => o.ok).sort(), [false, true], JSON.stringify(out));
    assert.equal(out.find((o) => !o.ok).code, 'seat_taken');
    const live = s.app.core.db.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE seat_id = 'D5' AND status IN ('held','valid')`).get() as { n: number };
    assert.equal(live.n, 1);
  });

  test('one seat can never be in two live orders: the database itself refuses', async () => {
    const db = openDb(s.settings.DATABASE_PATH); // a second, separate connection that skips all app checks
    try {
      const t = db.prepare(`SELECT order_id, seat_id, tier_id FROM tickets WHERE status = 'held' LIMIT 1`).get() as any;
      assert.throws(() => db.prepare(`INSERT INTO tickets (order_id, seat_id, tier_id, price_vnd, status, holder_name, created_at)
        VALUES (?, ?, ?, 0, 'valid', 'x', 'x')`).run(t.order_id, t.seat_id, t.tier_id), /UNIQUE constraint failed: tickets.seat_id/);
    } finally { db.close(); }
  });

  test('a hold that runs out frees its seats', async () => {
    const a = await s.user('expire-a@example.test');
    const b = await s.user('expire-b@example.test');
    const r = await hold(s, a.token, [{ seatId: 'E1', tierId: 'vip' }]);
    assert.equal(r.status, 201);
    assert.equal((await s.api('GET', '/tiers')).body.tiers.find((t: any) => t.id === 'vip').left, 0, 'two VIP held now: A1 and E1');

    s.clock.advanceMinutes(14);
    assert.equal((await hold(s, b.token, [{ seatId: 'E1', tierId: 'early-bird' }])).status, 409, 'still held at 14 minutes');

    s.clock.advanceMinutes(1);
    const seat = (await s.api('GET', '/hall')).body.seats.find((x: any) => x.id === 'E1');
    assert.equal(seat.state, 'free');
    const order = await s.api('GET', `/orders/${r.body.order.code}`, { token: a.token });
    assert.equal(order.body.order.status, 'expired');
    assert.equal(order.body.order.tickets[0].status, 'released');
    assert.ok((await s.api('GET', '/tiers')).body.tiers.find((t: any) => t.id === 'vip').left >= 1, 'the VIP ticket came back');
    const again = await hold(s, b.token, [{ seatId: 'E1', tierId: 'early-bird' }]);
    assert.equal(again.status, 201, 'someone else can now take it');
  });

  test('limits: 10 seats, real seats, open tiers, caps', async () => {
    const a = await s.user('limits@example.test');
    const eleven = Array.from({ length: 11 }, (_, i) => ({ seatId: `K${i + 1}`, tierId: 'early-bird' }));
    let r = await hold(s, a.token, eleven);
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'too_many_seats');
    assert.equal(r.body.error.details.max, 10);

    r = await hold(s, a.token, [{ seatId: 'Z99', tierId: 'early-bird' }]);
    assert.equal(r.body.error.code, 'bad_request');

    r = await hold(s, a.token, [{ seatId: 'K1', tierId: 'standard' }]);
    assert.equal(r.body.error.code, 'tier_not_on_sale', 'standard waits for early bird');
    assert.equal(r.body.error.details.status, 'not_yet');

    r = await hold(s, a.token, [{ seatId: 'K1', tierId: 'early-bird' }, { seatId: 'K2', tierId: 'early-bird' }, { seatId: 'K3', tierId: 'early-bird' }]);
    assert.equal(r.body.error.code, 'tier_sold_out');

    r = await s.api('POST', '/orders', { token: a.token, body: { buyer: { ...BUYER, phone: 'abc' }, items: [{ seatId: 'K1', tierId: 'early-bird' }] } });
    assert.equal(r.body.error.details.field, 'buyer.phone');
    r = await s.api('POST', '/orders', { body: { buyer: BUYER, items: [{ seatId: 'K1', tierId: 'early-bird' }] } });
    assert.equal(r.status, 401, 'booking needs a login');
  });

  test('a new order replaces your old waiting one; cancelling frees seats', async () => {
    const a = await s.user('replace@example.test');
    const first = await hold(s, a.token, [{ seatId: 'F1', tierId: 'early-bird' }]);
    const second = await hold(s, a.token, [{ seatId: 'F2', tierId: 'early-bird' }]);
    assert.equal(second.status, 201);
    const old = await s.api('GET', `/orders/${first.body.order.code}`, { token: a.token });
    assert.equal(old.body.order.status, 'cancelled');
    const c = await s.api('POST', `/orders/${second.body.order.code}/cancel`, { token: a.token });
    assert.equal(c.body.order.status, 'cancelled');
    const hall = (await s.api('GET', '/hall')).body.seats;
    assert.equal(hall.find((x: any) => x.id === 'F1').state, 'free');
    assert.equal(hall.find((x: any) => x.id === 'F2').state, 'free');
    const other = await s.user('nosy@example.test');
    assert.equal((await s.api('GET', `/orders/${second.body.order.code}`, { token: other.token })).status, 403);
  });
});

describe('the seat race over HTTP', () => {
  test('one seat can never be in two live orders: two requests at the same instant, 25 rounds', async () => {
    const open = { id: 'open', name: { vi: 'Open', en: 'Open' }, perks: { vi: [], en: [] }, vip: false, quantity: null,
      saleStartsAt: '2027-01-01T00:00:00.000Z', saleEndsAt: null, opensAfter: null, priceSteps: [{ from: '2027-01-01T00:00:00.000Z', priceVnd: 200000 }] };
    const s = await startServer({ tiers: [open] });
    try {
      for (let round = 0; round < 25; round++) {
        const seat = `L${(round % 22) + 1}`;
        if (round === 22) s.clock.advanceMinutes(16); // let the first holds run out, then race again for the same seats
        const [u1, u2] = await Promise.all([s.user(`race${round}a@example.test`), s.user(`race${round}b@example.test`)]);
        const results = await Promise.all([
          hold(s, u1.token, [{ seatId: seat, tierId: 'open' }]),
          hold(s, u2.token, [{ seatId: seat, tierId: 'open' }]),
        ]);
        const statuses = results.map((r) => r.status).sort();
        assert.deepEqual(statuses, [201, 409], `round ${round}`);
        assert.equal(results.find((r) => r.status === 409)!.body.error.code, 'seat_taken');
        const live = s.app.core.db.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE seat_id = ? AND status IN ('held','valid')`).get(seat) as { n: number };
        assert.equal(live.n, 1);
      }
    } finally { await s.close(); }
  });
});

describe('tier rules', () => {
  test('standard opens when early bird sells out, and its price steps up by date', async () => {
    const s = await startServer();
    try {
      const a = await s.user('tiers@example.test');
      let tiers = (await s.api('GET', '/tiers')).body.tiers;
      assert.deepEqual(tiers.map((t: any) => [t.id, t.status, t.priceVnd]), [['early-bird', 'on_sale', 150000], ['standard', 'not_yet', 200000], ['vip', 'on_sale', 400000]]);
      assert.deepEqual(tiers[1].nextPrice, { priceVnd: 250000, from: '2027-03-28T17:00:00.000Z' });

      await hold(s, a.token, [{ seatId: 'G1', tierId: 'early-bird' }, { seatId: 'G2', tierId: 'early-bird' }, { seatId: 'G3', tierId: 'early-bird' }]);
      tiers = (await s.api('GET', '/tiers')).body.tiers;
      assert.deepEqual(tiers.map((t: any) => t.status), ['sold_out', 'on_sale', 'on_sale']);

      s.clock.set('2027-03-29T00:00:00.000Z'); // a's hold ran out, and a's 30-day login with it
      assert.equal((await s.api('GET', '/me', { token: a.token })).status, 401, 'login tokens last 30 days');
      const a2 = await s.user('tiers-a2@example.test');
      const again = await hold(s, a2.token, [{ seatId: 'G1', tierId: 'early-bird' }, { seatId: 'G2', tierId: 'early-bird' }, { seatId: 'G3', tierId: 'early-bird' }]);
      assert.equal(again.status, 201, JSON.stringify(again.body));
      const st = (await s.api('GET', '/tiers')).body.tiers[1];
      assert.equal(st.status, 'on_sale');
      assert.equal(st.priceVnd, 250000);
      assert.equal(st.nextPrice, null);
      const b = await s.user('tiers-b@example.test'); // a's own new order would cancel a's early-bird hold
      const r = await hold(s, b.token, [{ seatId: 'H1', tierId: 'standard' }]);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.order.totalVnd, 250000, 'price fixed at the step in force');
    } finally { await s.close(); }
  });

  test('nothing is on sale before the opening time', async () => {
    const s = await startServer({ now: '2027-02-08T12:59:00.000Z' });
    try {
      const a = await s.user('early@example.test');
      const r = await hold(s, a.token, [{ seatId: 'A1', tierId: 'vip' }]);
      assert.equal(r.body.error.code, 'tier_not_on_sale');
    } finally { await s.close(); }
  });
});
