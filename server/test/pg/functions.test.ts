// The two hosted functions, run end to end against the local database: the same handler code that
// Supabase runs, with the service-role database call pointed at the test database and SePay faked.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { freshDb, BUYER, type TestDb, type TestUser } from './db.ts';
import { webhookHandler, pullHandler, type Deps } from '../../supabase/functions/_shared/handlers.ts';

const KEY = 'test-webhook-secret';

describe('hosted functions', () => {
  let db: TestDb;
  let buyer: TestUser;
  const sepay = { status: 200, headers: {} as Record<string, string>, list: [] as any[], calls: [] as URL[] };
  const deps = (env: Record<string, string>): Deps => ({
    env: (n) => env[n],
    rpc: (fn, args) => db.call('service', fn, args),
    fetch: async (input) => {
      sepay.calls.push(new URL(String(input)));
      return new Response(JSON.stringify({ status: 200, transactions: sepay.list }), { status: sepay.status, headers: sepay.headers });
    },
  });
  const webhook = webhookHandler(deps({ SEPAY_WEBHOOK_KEY: KEY }));
  const pull = pullHandler(deps({ SEPAY_API_TOKEN: 'fake-token' }));
  const sendHook = (body: string, ts = String(Math.floor(Date.now() / 1000)), sig?: string) => webhook(new Request('http://local/sepay-webhook', {
    method: 'POST', body,
    headers: { 'Content-Type': 'application/json', 'X-SePay-Timestamp': ts, 'X-SePay-Signature': sig ?? 'sha256=' + createHmac('sha256', KEY).update(`${ts}.${body}`).digest('hex') },
  }));
  let secret = '';
  const pullReq = (s: string | null = secret) => new Request('http://local/sepay-pull', { method: 'POST', headers: s ? { 'x-pull-secret': s } : {} });
  const doPull = async () => {
    await db.sql(`delete from private.meta where key = 'sepay_last_pull_at'`); // skip the 5-second throttle between test pulls
    const res = await pull(pullReq());
    return { status: res.status, body: await res.json() };
  };
  const newOrder = async (seat: string) =>
    (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: seat, tierId: 'vip' }] })).order;

  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    buyer = await db.user('buyer@example.test');
    secret = (await db.sql(`select value from private.meta where key = 'sepay_pull_secret'`))[0].value;
  });
  after(async () => { await db.close(); });

  test('the webhook pays an order, answers success, and counts a repeat once', async () => {
    const o = await newOrder('C1');
    const body = JSON.stringify({ id: 5001, gateway: 'VPBank', transactionDate: '2027-02-08 21:10:00', accountNumber: '000000000',
      subAccount: '', code: null, content: `CK ${o.code}`, transferType: 'in', description: '', transferAmount: o.totalVnd, accumulated: 0, referenceCode: 'FT1' });
    for (let i = 0; i < 2; i++) {
      const res = await sendHook(body);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { success: true }, 'exactly what SePay needs');
    }
    assert.equal((await db.call(buyer, 'get_order', { p_code: o.code })).order.status, 'paid');
    assert.equal((await db.sql(`select count(*)::int n from public.payments where sepay_id = '5001'`))[0].n, 1);
  });

  test('the webhook refuses bad signatures and old timestamps, ignores money going out, and says when it is not set up', async () => {
    const body = JSON.stringify({ id: 5002, transferType: 'in', transferAmount: 1000, content: 'x' });
    assert.equal((await sendHook(body, undefined, 'sha256=' + '0'.repeat(64))).status, 401);
    const old = String(Math.floor(Date.now() / 1000) - 600);
    assert.equal((await sendHook(body, old)).status, 401);
    assert.equal((await db.sql(`select count(*)::int n from public.payments where sepay_id = '5002'`))[0].n, 0);
    const out = await sendHook(JSON.stringify({ id: 5003, transferType: 'out', transferAmount: 90000 }));
    assert.equal(out.status, 200);
    assert.equal((await db.sql(`select count(*)::int n from public.payments where sepay_id = '5003'`))[0].n, 0);
    const bare = webhookHandler(deps({}));
    assert.equal((await bare(new Request('http://local', { method: 'POST', body: '{}' }))).status, 503);
  });

  test('the pull records new transfers, starts from the last id next time, and repeats change nothing', async () => {
    const o = await newOrder('C2');
    sepay.list = [{ id: '6001', transaction_date: '2027-02-08 21:12:00', amount_in: `${o.totalVnd}.00`, amount_out: '0.00', transaction_content: o.code, reference_number: 'R1', code: null },
      { id: '6002', transaction_date: '2027-02-08 21:13:00', amount_in: '0.00', amount_out: '50000.00', transaction_content: 'out', reference_number: 'R2', code: null }];
    let r = await doPull();
    assert.deepEqual([r.status, r.body.ok, r.body.fresh], [200, true, 1]);
    assert.equal(sepay.calls.at(-1)!.searchParams.get('transaction_date_min')?.length, 19, 'first pull looks back by date');
    assert.equal((await db.call(buyer, 'get_order', { p_code: o.code })).order.status, 'paid');
    r = await doPull();
    assert.equal(r.body.fresh, 0, 'the same list again records nothing');
    assert.equal(sepay.calls.at(-1)!.searchParams.get('since_id'), '6002', 'starts from the last id seen');
    const throttled = await pull(pullReq());
    assert.equal((await throttled.json()).skipped, true, 'a second pull within 5 seconds is skipped');
  });

  test("the pull refuses callers without the database's secret, before touching SePay", async () => {
    assert.match(secret, /^[0-9a-f]{64}$/, 'a 256-bit secret made inside the database');
    const calls = sepay.calls.length;
    await db.sql(`delete from private.meta where key = 'sepay_last_pull_at'`);
    for (const s of [null, 'wrong', secret.slice(0, -1) + (secret.endsWith('0') ? '1' : '0')]) {
      assert.equal((await pull(pullReq(s))).status, 401);
    }
    assert.equal(sepay.calls.length, calls, 'SePay was not asked');
    assert.equal((await db.sql(`select count(*)::int n from private.meta where key = 'sepay_last_pull_at'`))[0].n, 0, 'refused calls do not use up the 5-second slot');
  });

  test('the pull reports SePay errors instead of hiding them', async () => {
    sepay.status = 429;
    sepay.headers = { 'x-sepay-userapi-retry-after': '7' };
    let r = await doPull();
    assert.equal(r.status, 502);
    assert.match(r.body.error, /429/);
    sepay.status = 401;
    sepay.headers = {};
    r = await doPull();
    assert.match(r.body.error, /401/);
    const [last] = await db.sql(`select value from private.meta where key = 'sepay_last_result'`);
    assert.match(JSON.parse(last.value).error, /401/, 'the last result is kept for staff to see');
    sepay.status = 200;
    assert.equal((await doPull()).body.ok, true);
    const bare = pullHandler(deps({}));
    assert.equal((await bare(pullReq())).status, 503);
  });

  test('the pay page nudge: only with a waiting order, at most once every 5 seconds', async () => {
    const lone = await db.user('lone@example.test');
    assert.deepEqual(await db.call(lone, 'request_payment_check'), { requested: false, reason: 'no_waiting_order' });
    await db.call(lone, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'C9', tierId: 'vip' }] });
    assert.deepEqual(await db.call(lone, 'request_payment_check'), { requested: false }, 'let through; nothing to send on a local Postgres without pg_net');
    assert.deepEqual(await db.call(lone, 'request_payment_check'), { requested: false, reason: 'too_soon' });
  });
});
