import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { startServer, hold, fakeSepay, sepayTx, TEST_TIERS, type TestServer } from './helpers.ts';
import { findOrderCode } from '../src/payments.ts';

const WEBHOOK_KEY = 'test-webhook-secret';

describe('payments', () => {
  let s: TestServer;
  let sepay: ReturnType<typeof fakeSepay>;
  let admin: string;
  before(async () => {
    sepay = fakeSepay();
    // Roomy tiers here: this suite is about money, not sell-outs.
    const tiers = TEST_TIERS.map((t) => ({ ...t, quantity: t.quantity === null ? null : 100 }));
    s = await startServer({ tiers, fetch: sepay.fn, secrets: { 'wincred://yrsk-tribute-sepay-api': 'fake-token', 'wincred://test-webhook-key': WEBHOOK_KEY } });
    admin = (await s.user('admin@example.test', 'admin')).token;
  });
  after(async () => { await s.close(); });

  const order = async (email: string, seats: string[], tierId = 'vip') => {
    const u = await s.user(email);
    const r = await hold(s, u.token, seats.map((seatId) => ({ seatId, tierId })));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return { token: u.token, code: r.body.order.code as string, total: r.body.order.totalVnd as number };
  };
  const poll = async (...txs: any[]) => { sepay.state.list = txs; await s.app.poller.pollOnce(); };
  const get = async (token: string, code: string) => (await s.api('GET', `/orders/${code}`, { token })).body.order;
  const money = async () => (await s.api('GET', '/stats', { token: admin })).body.moneyInVnd;
  const queue = async () => (await s.api('GET', '/staff/payments', { token: admin })).body.payments;

  test('reads the order code out of messy transfer notes', () => {
    assert.equal(findOrderCode('YT', null, 'NGUYEN VAN A chuyen tien YT482913 FT2604'), 'YT482913');
    assert.equal(findOrderCode('YT', null, 'yt-482913'), 'YT482913');
    assert.equal(findOrderCode('YT', 'DH1234', 'ck YT 000123'), 'YT000123');
    assert.equal(findOrderCode('YT', null, 'YT4829130 too many digits'), null);
    assert.equal(findOrderCode('YT', null, 'tien an trua'), null);
  });

  test('a matching transfer pulled from SePay pays the order and issues tickets', async () => {
    const o = await order('pay1@example.test', ['B1']);
    await poll(sepayTx(1001, o.total, `CK ${o.code} cam on`));
    assert.equal(sepay.calls.at(-1)!.searchParams.get('transaction_date_min')?.length, 19, 'first pull looks back by date');
    assert.equal(sepay.calls.at(-1)!.pathname, '/userapi/transactions/list');
    const after = await get(o.token, o.code);
    assert.equal(after.status, 'paid');
    assert.equal(after.payment, null);
    assert.match(after.tickets[0].code, /^[0-9A-HJKMNP-TV-Z]{16}$/);
    const mine = (await s.api('GET', '/me/tickets', { token: o.token })).body.tickets;
    assert.equal(mine.length, 1);
    assert.match(mine[0].qrSvg, /^<svg/);
    assert.equal(await money(), 400000);
  });

  test('the same payment arriving twice is counted once', async () => {
    const o = await order('dup@example.test', ['B2']);
    const tx = sepayTx(1002, o.total, o.code);
    await poll(tx);
    assert.equal(sepay.calls.at(-1)!.searchParams.get('since_id'), '1001', 'later pulls start from the last id seen');
    await poll(tx, tx);                       // SePay's since_id includes the last one; the list may repeat it
    const body = JSON.stringify({ id: 1002, gateway: 'VPBank', transactionDate: '2027-02-08 21:10:00', accountNumber: '000000000',
      subAccount: '', code: null, content: o.code, transferType: 'in', description: '', transferAmount: o.total, accumulated: 0, referenceCode: 'REF1002' });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = 'sha256=' + createHmac('sha256', WEBHOOK_KEY).update(`${ts}.${body}`).digest('hex');
    const hook = await s.api('POST', '/webhooks/sepay', { raw: body, headers: { 'Content-Type': 'application/json', 'X-SePay-Timestamp': ts, 'X-SePay-Signature': sig } });
    assert.equal(hook.status, 200);
    assert.deepEqual(hook.body, { success: true }, 'a repeat still gets the success answer SePay needs');

    const rows = s.app.core.db.prepare(`SELECT COUNT(*) AS n FROM payments WHERE sepay_id = '1002'`).get() as { n: number };
    assert.equal(rows.n, 1);
    assert.equal(await money(), 800000, 'two orders, each counted once');
    assert.equal((await queue()).length, 0, 'repeats do not land in the queue');
    assert.equal((await get(o.token, o.code)).tickets.length, 1);
  });

  test('wrong amount, no code or an unknown code lands in the queue and issues no ticket', async () => {
    const o = await order('wrong@example.test', ['B3']);
    await poll(sepayTx(1003, o.total - 50000, `${o.code}`), sepayTx(1004, o.total, 'chuyen tien'), sepayTx(1005, o.total, 'YT999999'),
      sepayTx(1006, 0, 'money out', { amount_out: '90000.00' }));
    const after = await get(o.token, o.code);
    assert.equal(after.status, 'held');
    assert.deepEqual(after.tickets.map((t: any) => [t.status, t.code]), [['held', null]]);
    const q = await queue();
    assert.deepEqual(q.map((p: any) => [p.sepayId, p.reason, p.orderCode]).sort(),
      [['1003', 'wrong_amount', o.code], ['1004', 'no_code', null], ['1005', 'unknown_code', null]]);
    assert.equal(s.app.core.db.prepare(`SELECT COUNT(*) AS n FROM payments WHERE sepay_id = '1006'`).get()!.n, 0, 'money going out is not stored');
    assert.equal((await s.api('GET', '/stats', { token: admin })).body.queuedPayments, 3);
    assert.equal(await money(), 800000, 'queued money is not counted');

    // Staff sort it out: attach the short payment, dismiss the stranger's transfer.
    const wrong = q.find((p: any) => p.sepayId === '1003');
    const attached = await s.api('POST', `/staff/payments/${wrong.id}/resolve`, { token: admin, body: { action: 'attach', orderCode: o.code, note: 'rest paid in cash' } });
    assert.equal(attached.status, 200, JSON.stringify(attached.body));
    assert.equal(attached.body.order.status, 'paid');
    assert.equal(attached.body.payment.resolvedBy.name, 'admin@example.test');
    const stranger = q.find((p: any) => p.sepayId === '1004');
    assert.equal((await s.api('POST', `/staff/payments/${stranger.id}/resolve`, { token: admin, body: { action: 'dismiss' } })).body.error.details.field, 'note');
    assert.equal((await s.api('POST', `/staff/payments/${stranger.id}/resolve`, { token: admin, body: { action: 'dismiss', note: 'not a ticket payment' } })).body.payment.status, 'dismissed');
    const log = s.app.core.db.prepare(`SELECT action FROM staff_log ORDER BY id`).all().map((r: any) => r.action);
    assert.deepEqual(log, ['payment.attach', 'payment.dismiss']);
  });

  test('paying after the hold ran out: completes if the seats are free, queues if not', async () => {
    const late = await order('late@example.test', ['B4'], 'early-bird');
    const lost = await order('lost@example.test', ['B5'], 'early-bird');
    s.clock.advanceMinutes(16);
    const thief = await s.user('thief@example.test');
    assert.equal((await hold(s, thief.token, [{ seatId: 'B5', tierId: 'early-bird' }])).status, 201);
    await poll(sepayTx(1010, late.total, late.code), sepayTx(1011, lost.total, lost.code));
    assert.equal((await get(late.token, late.code)).status, 'paid', 'seat was still free');
    assert.equal((await get(lost.token, lost.code)).status, 'expired');
    assert.equal((await queue()).find((p: any) => p.sepayId === '1011').reason, 'seats_taken');
    const b5 = (await s.api('GET', '/hall')).body.seats.find((x: any) => x.id === 'B5');
    assert.equal(b5.state, 'held', 'the new holder keeps the seat');
  });

  test('a second payment for a paid order is queued to give back', async () => {
    const o = await order('twice@example.test', ['B6'], 'early-bird');
    await poll(sepayTx(1020, o.total, o.code), sepayTx(1021, o.total, o.code));
    assert.equal((await queue()).find((p: any) => p.sepayId === '1021').reason, 'already_paid');
  });

  test('test-pay works on your own waiting order, through the same matching', async () => {
    const o = await order('testpay@example.test', ['B7'], 'early-bird');
    const other = await s.user('other@example.test');
    assert.equal((await s.api('POST', `/orders/${o.code}/test-pay`, { token: other.token })).status, 403);
    const r = await s.api('POST', `/orders/${o.code}/test-pay`, { token: o.token });
    assert.equal(r.body.order.status, 'paid');
    assert.equal((await s.api('POST', `/orders/${o.code}/test-pay`, { token: o.token })).body.error.code, 'order_not_held');
    const p = s.app.core.db.prepare(`SELECT source, preview FROM payments WHERE order_id = (SELECT id FROM orders WHERE code = ?)`).get(o.code) as any;
    assert.deepEqual([p.source, p.preview], ['test', 1], 'tagged as preview data');
  });

  test('SePay errors are reported, not hidden', async () => {
    sepay.state.status = 429;
    sepay.state.headers = { 'x-sepay-userapi-retry-after': '7' };
    assert.equal(await s.app.poller.pollOnce(), 7000);
    assert.match(s.app.poller.status.lastError!, /429/);
    sepay.state.status = 401;
    sepay.state.headers = {};
    await s.app.poller.pollOnce();
    assert.match((await s.api('GET', '/health')).body.sepay.lastError, /401/);
    sepay.state.status = 200;
    await s.app.poller.pollOnce();
    assert.equal(s.app.poller.status.lastError, null);
  });

  test('the webhook refuses bad signatures and old timestamps', async () => {
    const body = JSON.stringify({ id: 2001, transferType: 'in', transferAmount: 1000, content: 'x', code: null, transactionDate: '2027-02-08 21:10:00' });
    const ts = String(Math.floor(Date.now() / 1000));
    const bad = await s.api('POST', '/webhooks/sepay', { raw: body, headers: { 'X-SePay-Timestamp': ts, 'X-SePay-Signature': 'sha256=' + '0'.repeat(64) } });
    assert.equal(bad.status, 401);
    const old = String(Math.floor(Date.now() / 1000) - 600);
    const oldSig = 'sha256=' + createHmac('sha256', WEBHOOK_KEY).update(`${old}.${body}`).digest('hex');
    assert.equal((await s.api('POST', '/webhooks/sepay', { raw: body, headers: { 'X-SePay-Timestamp': old, 'X-SePay-Signature': oldSig } })).status, 401);
    assert.equal(s.app.core.db.prepare(`SELECT COUNT(*) AS n FROM payments WHERE sepay_id = '2001'`).get()!.n, 0);
  });

  test('the webhook says not configured until its key exists', async () => {
    const bare = await startServer({ settings: { SEPAY_WEBHOOK_KEY_REF: null } });
    try {
      assert.equal((await bare.api('POST', '/webhooks/sepay', { raw: '{}' })).status, 503);
    } finally { await bare.close(); }
  });
});
