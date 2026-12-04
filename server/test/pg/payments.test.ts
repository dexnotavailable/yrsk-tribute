import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';
import { fromListItem, fromWebhook, verifySepaySignature, listUrl, maxId } from '../../supabase/functions/_shared/sepay.ts';

const listTx = (id: number, amountIn: number, content: string, extra: Record<string, unknown> = {}) => ({
  id: String(id), bank_brand_name: 'VPBank', account_number: '000000000', transaction_date: '2027-02-08 21:10:00',
  amount_in: `${amountIn}.00`, amount_out: '0.00', accumulated: '0.00', transaction_content: content,
  reference_number: `REF${id}`, code: null, sub_account: null, bank_account_id: '1', ...extra,
});

describe('payments', () => {
  let db: TestDb;
  let admin: TestUser;
  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    admin = await db.user('admin@example.test', 'admin');
  });
  after(async () => { await db.close(); });

  const order = async (email: string, seats: string[], tierId = 'vip') => {
    const u = await db.user(email);
    const o = (await db.call(u, 'place_order', { p_buyer: BUYER, p_items: seats.map((seatId) => ({ seatId, tierId })) })).order;
    return { u, code: o.code as string, total: o.totalVnd as number };
  };
  /** What the sepay-pull function does with each transaction in SePay's list. */
  const pull = async (...txs: any[]) => {
    for (const t of txs) { const a = fromListItem(t); if (a) await db.call('service', 'record_payment', { ...a }); }
  };
  const get = async (u: TestUser, code: string) => (await db.call(u, 'get_order', { p_code: code })).order;
  const money = async () => (await db.call(admin, 'stats')).moneyInVnd;
  const queue = async () => (await db.call(admin, 'staff_payments')).payments;

  test('reads the order code out of messy transfer notes', async () => {
    const find = async (code: string | null, content: string) =>
      (await db.sql(`select private.find_order_code('YT', $1, $2) c`, [code, content]))[0].c;
    assert.equal(await find(null, 'NGUYEN VAN A chuyen tien YT482913 FT2604'), 'YT482913');
    assert.equal(await find(null, 'yt-482913'), 'YT482913');
    assert.equal(await find('DH1234', 'ck YT 000123'), 'YT000123');
    assert.equal(await find(null, 'YT4829130 too many digits'), null);
    assert.equal(await find(null, 'tien an trua'), null);
  });

  test('a matching transfer pulled from SePay pays the order and issues tickets', async () => {
    const o = await order('pay1@example.test', ['B1']);
    await pull(listTx(1001, o.total, `CK ${o.code} cam on`));
    const after = await get(o.u, o.code);
    assert.equal(after.status, 'paid');
    assert.equal(after.payment, null);
    assert.match(after.tickets[0].code, /^[0-9A-HJKMNP-TV-Z]{16}$/);
    const mine = (await db.call(o.u, 'my_tickets')).tickets;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].code, after.tickets[0].code);
    assert.equal((await db.asRole(null, `select state from public.seats where id = 'B1'`))[0].state, 'sold');
    assert.equal(await money(), 400000);
  });

  test('the same payment arriving twice is counted once: list repeats, webhook repeat, and both at the same instant', async () => {
    const o = await order('dup@example.test', ['B2']);
    const tx = listTx(1002, o.total, o.code);
    await pull(tx);
    await pull(tx, tx); // SePay's since_id includes the last one, so the list repeats it
    const hook = fromWebhook({ id: 1002, gateway: 'VPBank', transactionDate: '2027-02-08 21:10:00', accountNumber: '000000000',
      subAccount: '', code: null, content: o.code, transferType: 'in', description: '', transferAmount: o.total, accumulated: 0, referenceCode: 'REF1002' })!;
    assert.equal((await db.call('service', 'record_payment', { ...hook })).duplicate, true);

    const o2 = await order('dup2@example.test', ['B12']);
    const same = fromListItem(listTx(1003, o2.total, o2.code))!;
    const both = await Promise.all([db.call('service', 'record_payment', { ...same }), db.call('service', 'record_payment', { ...same, p_source: 'webhook' })]);
    assert.deepEqual(both.map((r) => r.duplicate).sort(), [false, true]);

    const [n] = await db.sql(`select count(*)::int n from public.payments where sepay_id in ('1002', '1003')`);
    assert.equal(n.n, 2);
    assert.equal(await money(), 1200000, 'three orders, each counted once');
    assert.equal((await queue()).length, 0, 'repeats do not land in the queue');
  });

  test('wrong amount, no code or an unknown code lands in the queue and issues no ticket', async () => {
    const o = await order('wrong@example.test', ['B3']);
    await pull(listTx(1004, o.total - 50000, o.code), listTx(1005, o.total, 'chuyen tien'), listTx(1006, o.total, 'YT999999'),
      listTx(1007, 0, 'money out', { amount_out: '90000.00' }));
    const after = await get(o.u, o.code);
    assert.equal(after.status, 'held');
    assert.deepEqual(after.tickets.map((t: any) => [t.status, t.code]), [['held', null]]);
    const q = await queue();
    assert.deepEqual(q.map((p: any) => [p.sepayId, p.reason, p.orderCode]).sort(),
      [['1004', 'wrong_amount', o.code], ['1005', 'no_code', null], ['1006', 'unknown_code', null]]);
    assert.equal((await db.sql(`select count(*)::int n from public.payments where sepay_id = '1007'`))[0].n, 0, 'money going out is not stored');
    assert.equal((await db.call(admin, 'stats')).queuedPayments, 3);
    assert.equal(await money(), 1200000, 'queued money is not counted');

    // Staff sort it out: attach the short payment, dismiss the stranger's transfer.
    const short = q.find((p: any) => p.sepayId === '1004');
    const attached = await db.call(admin, 'resolve_payment', { p_payment_id: short.id, p_action: 'attach', p_order_code: o.code, p_note: 'rest paid in cash' });
    assert.equal(attached.order.status, 'paid');
    assert.equal(attached.payment.resolvedBy.name, 'admin@example.test');
    const stranger = q.find((p: any) => p.sepayId === '1005');
    assert.equal((await refused(db.call(admin, 'resolve_payment', { p_payment_id: stranger.id, p_action: 'dismiss' }), 'bad_request')).details.field, 'note');
    assert.equal((await db.call(admin, 'resolve_payment', { p_payment_id: stranger.id, p_action: 'dismiss', p_note: 'not a ticket payment' })).payment.status, 'dismissed');
    await refused(db.call(admin, 'resolve_payment', { p_payment_id: stranger.id, p_action: 'dismiss', p_note: 'again' }), 'not_queued');
    const log = await db.sql(`select action from public.staff_log order by id`);
    assert.deepEqual(log.map((r) => r.action), ['payment.attach', 'payment.dismiss']);
  });

  test('paying after the hold ran out: completes if the seats are free, queues if not', async () => {
    const late = await order('late@example.test', ['B4'], 'early-bird');
    const lost = await order('lost@example.test', ['B5'], 'early-bird');
    await db.advanceMinutes(16);
    const thief = await db.user('thief@example.test');
    await db.call(thief, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'B5', tierId: 'early-bird' }] });
    await pull(listTx(1010, late.total, late.code), listTx(1011, lost.total, lost.code));
    assert.equal((await get(late.u, late.code)).status, 'paid', 'seat was still free');
    assert.equal((await get(lost.u, lost.code)).status, 'expired');
    assert.equal((await queue()).find((p: any) => p.sepayId === '1011').reason, 'seats_taken');
    assert.equal((await db.call(null, 'hall')).seats.find((x: any) => x.id === 'B5').state, 'held', 'the new holder keeps the seat');
  });

  test('a second payment for a paid order is queued to give back', async () => {
    const o = await order('twice@example.test', ['B6'], 'early-bird');
    await pull(listTx(1020, o.total, o.code), listTx(1021, o.total, o.code));
    assert.equal((await queue()).find((p: any) => p.sepayId === '1021').reason, 'already_paid');
  });

  test('test-pay works on your own waiting order, through the same matching', async () => {
    const o = await order('testpay@example.test', ['B7'], 'early-bird');
    const other = await db.user('other@example.test');
    await refused(db.call(other, 'test_pay', { p_code: o.code }), 'not_allowed');
    assert.equal((await db.call(o.u, 'test_pay', { p_code: o.code })).order.status, 'paid');
    await refused(db.call(o.u, 'test_pay', { p_code: o.code }), 'order_not_held');
    const [p] = await db.sql(`select source, preview from public.payments where order_id = (select id from public.orders where code = $1)`, [o.code]);
    assert.deepEqual([p.source, p.preview], ['test', true], 'tagged as preview data');
    const fake = await db.call(admin, 'fake_payment', { p_amount_vnd: 123000, p_content: 'hello' });
    assert.equal(fake.payment.reason, 'no_code');
  });

  test('preview-only calls do not exist outside preview', async () => {
    const o = await order('live@example.test', ['B8'], 'early-bird');
    await db.sql(`update public.settings set preview_mode = false`);
    try {
      assert.equal((await refused(db.call(o.u, 'test_pay', { p_code: o.code }), 'not_found')).status, 404);
      await refused(db.call(admin, 'fake_payment', { p_amount_vnd: 1000 }), 'not_found');
      assert.equal((await db.call(null, 'progress')).preview, false);
    } finally { await db.sql(`update public.settings set preview_mode = true`); }
  });

  test('no-code inflows auto-file to project fund when no open or recent (<2h) ticket hold exists, and queue when one does', async () => {
    const clean = await freshDb();
    try {
      await clean.setClock('2027-02-08T14:00:00.000Z');
      const a = await clean.user('a@example.test', 'admin');
      const b = await clean.user('b@example.test', 'stats');
      const u = await clean.user('u@example.test');

      // 1. Dedicated account + zero open/recent holds -> no_code auto-dismisses and syncs directly to BTC fund ledger
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980001', p_source: 'poll', p_amount_vnd: 858000,
        p_content: 'Chuyen khoan gop quy', p_bank_time: '2026-12-01T18:42:00+07:00',
      });
      assert.equal((await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments.length, 0, 'no nag in payment queue');
      const dismissed = (await clean.call(a, 'staff_payments', { p_status: 'dismissed' })).payments;
      assert.equal(dismissed.length, 1);
      assert.equal(dismissed[0].sepayId, '980001');
      assert.equal(dismissed[0].reason, 'no_code');
      assert.match(dismissed[0].resolutionNote, /Auto-filed to project fund/);

      const fund = await clean.call(b, 'fund_status');
      assert.equal(fund.balanceVnd, 858000);
      assert.equal(fund.totalInVnd, 858000);
      assert.equal(fund.txCount, 1);
      assert.equal(fund.latestTx.id, '980001');
      assert.equal(fund.latestTx.category, 'fund');

      // Coded mismatch (unknown_code) STILL queues even when no ticket hold exists
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980002', p_source: 'poll', p_amount_vnd: 200000, p_content: 'CK YT999999',
      });
      assert.equal((await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments[0].reason, 'unknown_code');

      // 2. Active held order -> no_code stays queued so staff can catch a buyer who forgot YTxxxxxx
      const o = (await clean.call(u, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'F1', tierId: 'vip' }] })).order;
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980003', p_source: 'poll', p_amount_vnd: o.totalVnd, p_content: 'quen ghi ma',
      });
      let q = (await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments;
      assert.equal(q.some((p: any) => p.sepayId === '980003' && p.reason === 'no_code'), true);

      // 3. Recently-expired (<2h) order -> no_code STILL queues
      await clean.advanceMinutes(30); // hold was 15m -> expired 15m ago (<2h)
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980004', p_source: 'poll', p_amount_vnd: o.totalVnd, p_content: 'chuyen tre quen ma',
      });
      q = (await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments;
      assert.equal(q.some((p: any) => p.sepayId === '980004' && p.reason === 'no_code'), true);

      // 4. Once expired hold is >2h old -> no_code auto-files again
      await clean.advanceMinutes(120); // now expired 2h15m ago (>2h)
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980005', p_source: 'poll', p_amount_vnd: 500000, p_content: 'gop quy dot 2',
      });
      q = (await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments;
      assert.equal(q.some((p: any) => p.sepayId === '980005'), false);

      // 5. Shared-account mode (fund_dedicated_account = false) ALWAYS queues no_code even with zero open holds
      await clean.sql(`update public.settings set fund_dedicated_account = false`);
      await clean.call('service', 'record_payment', {
        p_sepay_id: '980006', p_source: 'poll', p_amount_vnd: 100000, p_content: 'personal transfer',
      });
      q = (await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments;
      assert.equal(q.some((p: any) => p.sepayId === '980006' && p.reason === 'no_code'), true);

      // 6. Preview test_pay / fake_payment (source = 'test') never pollutes bank_transactions
      const o2 = (await clean.call(u, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'F2', tierId: 'vip' }] })).order;
      await clean.call(u, 'test_pay', { p_code: o2.code });
      const testBt = await clean.sql(`select count(*)::int n from public.bank_transactions where source = 'test'`);
      assert.equal(testBt[0].n, 0, 'preview test payments stay out of real BTC fund ledger');
    } finally { await clean.close(); }
  });

  test('20261204160000 backfill is idempotent and converts legacy queued no_code rows into BTC fund entries cleanly', async () => {
    const clean = await freshDb();
    try {
      await clean.setClock('2027-02-08T14:00:00.000Z');
      const a = await clean.user('a@example.test', 'admin');
      const b = await clean.user('b@example.test', 'stats');

      // Simulate pre-migration state: legacy transfer queued in payments with future preview received_at, absent from bank_transactions
      await clean.sql(`
        insert into public.payments (sepay_id, source, amount_vnd, content, code, bank_time, received_at, status, reason, preview)
        values ('980099', 'poll', 858000, 'Legacy 01 Dec transfer', null, '2026-12-01T18:42:00+07:00', '2027-02-08T14:00:00+00:00', 'queued', 'no_code', true)
      `);
      assert.equal((await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments.length, 1);
      assert.equal((await clean.call(b, 'fund_status')).balanceVnd, 0);

      // Re-run migration SQL twice to prove full idempotency
      const sql = readFileSync(new URL('../../supabase/migrations/20261204160000_auto_fund_and_backfill.sql', import.meta.url), 'utf8');
      await clean.sql(sql);
      await clean.sql(sql);

      assert.equal((await clean.call(a, 'staff_payments', { p_status: 'queued' })).payments.length, 0);
      const dismissed = (await clean.call(a, 'staff_payments', { p_status: 'dismissed' })).payments;
      assert.equal(dismissed.length, 1);
      assert.equal(dismissed[0].sepayId, '980099');
      assert.match(dismissed[0].resolutionNote, /Auto-filed to project fund/);

      const fund = await clean.call(b, 'fund_status');
      assert.equal(fund.balanceVnd, 858000);
      assert.equal(fund.txCount, 1);
      assert.equal(fund.latestTx.id, '980099');
      assert.equal(fund.latestTx.category, 'fund');
      assert.ok(Date.parse(fund.lastSyncedAt) <= Date.now() + 5000, 'backfilled received_at clamped out of preview future clock');
    } finally { await clean.close(); }
  });
});

describe('SePay messages (the hosted functions\' shared code)', () => {
  const KEY = 'test-webhook-secret';
  const sign = (ts: string, body: string) => 'sha256=' + createHmac('sha256', KEY).update(`${ts}.${body}`).digest('hex');

  test('accepts a correct signature and refuses bad signatures and old timestamps', async () => {
    const body = JSON.stringify({ id: 2001, transferType: 'in', transferAmount: 1000, content: 'x' });
    const raw = new TextEncoder().encode(body);
    const ts = String(Math.floor(Date.now() / 1000));
    assert.equal(await verifySepaySignature(KEY, ts, sign(ts, body), raw), true);
    assert.equal(await verifySepaySignature(KEY, ts, 'sha256=' + '0'.repeat(64), raw), false);
    assert.equal(await verifySepaySignature('other-key', ts, sign(ts, body), raw), false);
    const old = String(Math.floor(Date.now() / 1000) - 600);
    assert.equal(await verifySepaySignature(KEY, old, sign(old, body), raw), false);
    assert.equal(await verifySepaySignature(KEY, null, sign(ts, body), raw), false);
    assert.equal(await verifySepaySignature(KEY, ts, sign(ts, body), new TextEncoder().encode(body + ' ')), false, 'the exact bytes count');
  });

  test('reads SePay\'s two shapes, and ignores money going out', () => {
    assert.deepEqual(fromWebhook({ id: 92704, transferType: 'in', transferAmount: 500000, content: 'CK YT482913', code: null,
      transactionDate: '2027-02-08 21:10:00', referenceCode: 'FT1' }),
      { p_sepay_id: '92704', p_source: 'webhook', p_amount_vnd: 500000, p_content: 'CK YT482913', p_code: null, p_bank_time: '2027-02-08T21:10:00+07:00', p_reference: 'FT1' });
    assert.equal(fromWebhook({ id: 1, transferType: 'out', transferAmount: 5 }), null);
    assert.equal(fromListItem(listTx(5, 2000, 'x'))!.p_amount_vnd, 2000, 'amounts come as text such as "2000.00"');
    assert.equal(fromListItem(listTx(6, 0, 'x', { amount_out: '10.00' })), null);
    const u = new URL(listUrl('https://my.sepay.vn/userapi', null, 60, Date.parse('2026-12-01T03:00:00Z')));
    assert.equal(u.pathname, '/userapi/transactions/list');
    assert.equal(u.searchParams.get('transaction_date_min'), '2026-12-01 09:00:00', 'Vietnam time, an hour back');
    assert.equal(new URL(listUrl('https://my.sepay.vn/userapi', '1001', 60)).searchParams.get('since_id'), '1001');
    assert.equal(maxId([{ id: '7' }, { id: '12' }, { id: '9' }], '10'), '12');
  });

  test('the pull throttle: at most one pull every 5 seconds', async () => {
    const db = await freshDb();
    try {
      const p_secret = (await db.sql(`select value from private.meta where key = 'sepay_pull_secret'`))[0].value;
      assert.deepEqual(await db.call('service', 'sepay_pull_begin', { p_secret: 'wrong' }), { go: false, refused: true });
      const first = await db.call('service', 'sepay_pull_begin', { p_secret });
      assert.equal(first.go, true);
      assert.equal(first.cursor, null);
      assert.equal((await db.call('service', 'sepay_pull_begin', { p_secret })).go, false);
      await db.call('service', 'sepay_pull_done', { p_cursor: '1234', p_error: null });
      await db.sql(`update private.meta set value = (now() - interval '6 seconds')::text where key = 'sepay_last_pull_at'`);
      const again = await db.call('service', 'sepay_pull_begin', { p_secret });
      assert.deepEqual([again.go, again.cursor], [true, '1234']);
    } finally { await db.close(); }
  });
});
