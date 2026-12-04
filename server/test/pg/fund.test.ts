// SePay fund ledger ("sao kê") tests: parser coverage for amount_in / amount_out / accumulated,
// privacy-first personal-transfer filtering, ticket payment sync, admin reclassification, and
// end-to-end pull/webhook integration against local Postgres 17.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { freshDb, refused, BUYER, type TestDb, type TestUser } from './db.ts';
import { bankTxFromListItem, bankTxFromWebhook } from '../../supabase/functions/_shared/sepay.ts';
import { webhookHandler, pullHandler, type Deps } from '../../supabase/functions/_shared/handlers.ts';

describe('SePay bank transaction parsers (in, out, accumulated)', () => {
  test('reads both in and out webhook payloads with accumulated balance', () => {
    assert.deepEqual(
      bankTxFromWebhook({
        id: 92710, transferType: 'in', transferAmount: 2000000, accumulated: 15450000,
        content: 'Gop quy BTC', code: '', transactionDate: '2026-12-04 15:40:00', referenceCode: 'FT2612',
      }),
      {
        p_sepay_id: '92710', p_source: 'webhook', p_direction: 'in', p_amount_vnd: 2000000,
        p_accumulated_vnd: 15450000, p_content: 'Gop quy BTC', p_code: null,
        p_bank_time: '2026-12-04T15:40:00+07:00', p_reference: 'FT2612',
      },
    );
    assert.deepEqual(
      bankTxFromWebhook({
        id: 92711, transferType: 'out', transferAmount: 500000, accumulated: 0,
        content: 'Chi BTC dat coc', code: null, transactionDate: '2026-12-04 15:45:00', referenceCode: '',
      }),
      {
        p_sepay_id: '92711', p_source: 'webhook', p_direction: 'out', p_amount_vnd: 500000,
        p_accumulated_vnd: 0, p_content: 'Chi BTC dat coc', p_code: null,
        p_bank_time: '2026-12-04T15:45:00+07:00', p_reference: null,
      },
    );
    assert.equal(bankTxFromWebhook({ id: 1, transferType: 'other', transferAmount: 100 }), null);
    assert.equal(bankTxFromWebhook({ id: 1, transferType: 'in', transferAmount: 0 }), null);
  });

  test('reads SePay payment list rows for amount_in, amount_out, and string accumulated', () => {
    assert.deepEqual(
      bankTxFromListItem({
        id: '92720', transaction_date: '2026-12-04 15:40:00',
        amount_in: '2500000.00', amount_out: '0.00', accumulated: '28500000.00',
        transaction_content: 'YRSK gop quy', reference_number: 'R92720', code: null,
      }),
      {
        p_sepay_id: '92720', p_source: 'poll', p_direction: 'in', p_amount_vnd: 2500000,
        p_accumulated_vnd: 28500000, p_content: 'YRSK gop quy', p_code: null,
        p_bank_time: '2026-12-04T15:40:00+07:00', p_reference: 'R92720',
      },
    );
    assert.deepEqual(
      bankTxFromListItem({
        id: '92721', transaction_date: '2026-12-04 15:42:00',
        amount_in: '0.00', amount_out: '500000.00', accumulated: '28000000.00',
        transaction_content: 'CHI QUY BTC in an', reference_number: 'R92721', code: '',
      }),
      {
        p_sepay_id: '92721', p_source: 'poll', p_direction: 'out', p_amount_vnd: 500000,
        p_accumulated_vnd: 28000000, p_content: 'CHI QUY BTC in an', p_code: null,
        p_bank_time: '2026-12-04T15:42:00+07:00', p_reference: 'R92721',
      },
    );
    assert.equal(
      bankTxFromListItem({ id: '92722', amount_in: '1000.00', amount_out: '0.00', accumulated: '', transaction_content: 'x' })!.p_accumulated_vnd,
      null,
      'missing accumulated becomes null',
    );
    assert.equal(bankTxFromListItem({ id: '92723', amount_in: '0.00', amount_out: '0.00' }), null);
  });
});

describe('fund ledger and privacy filtering', () => {
  let db: TestDb;
  let admin: TestUser;
  let bot: TestUser;
  let buyer: TestUser;

  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    admin = await db.user('admin@example.test', 'admin');
    bot = await db.user('bot@example.test', 'stats');
    buyer = await db.user('buyer@example.test');
  });
  after(async () => { await db.close(); });

  test('starts empty with the exact Bot #finance widget shape (dedicated mode & neutral label)', async () => {
    const s = await db.call(bot, 'fund_status');
    assert.deepEqual(s, {
      preview: true,
      accountLabel: 'Quỹ sự kiện',
      currency: 'VND',
      balanceVnd: 0,
      totalInVnd: 0,
      totalOutVnd: 0,
      targetVnd: 34000000,
      txCount: 0,
      lastSyncedAt: null,
      latestTx: null,
      recent: [],
    });
    assert.equal((await refused(db.call(bot, 'fund_status', { p_limit: 0 }), 'bad_request')).details.field, 'limit');
    assert.equal((await refused(db.call(bot, 'fund_status', { p_limit: 51 }), 'bad_request')).details.field, 'limit');
  });

  test('shared account mode (when toggled off) keeps personal transfers private while auto-tagging explicit BTC/project rows', async () => {
    await db.sql(`update public.settings set fund_dedicated_account = false`);
    // Explicit BTC fund inflow + explicit BTC expense + ambiguous personal inflow & outflow
    const r1 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92708', p_source: 'poll', p_direction: 'in', p_amount_vnd: 2500000, p_accumulated_vnd: 50000000,
      p_content: 'Góp Quỹ BTC dot 1', p_bank_time: '2026-12-04T08:10:00+00:00',
    });
    const r2 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92709', p_source: 'poll', p_direction: 'out', p_amount_vnd: 500000, p_accumulated_vnd: 49500000,
      p_content: 'CHI QUỸ BTC dat coc', p_bank_time: '2026-12-04T08:20:00+00:00',
    });
    const r3 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92710', p_source: 'poll', p_direction: 'in', p_amount_vnd: 2000000, p_accumulated_vnd: 51500000,
      p_content: 'Gop quy BTC', p_bank_time: '2026-12-04T08:40:00+00:00',
    });
    // Personal transfers that must NEVER leak to fund_status()
    const pIn = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92711', p_source: 'poll', p_direction: 'in', p_amount_vnd: 858000, p_accumulated_vnd: 52358000,
      p_content: 'gop quy lop an trua', p_bank_time: '2026-12-04T08:41:00+00:00',
    });
    const pOut = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92712', p_source: 'poll', p_direction: 'out', p_amount_vnd: 120000, p_accumulated_vnd: 52238000,
      p_content: 'Grab food', p_bank_time: '2026-12-04T08:42:00+00:00',
    });

    assert.deepEqual([r1.category, r2.category, r3.category], ['fund', 'expense', 'fund']);
    assert.deepEqual([pIn.category, pOut.category], ['personal_ignored', 'personal_ignored']);

    const s = await db.call(bot, 'fund_status');
    assert.equal(s.balanceVnd, 4000000);
    assert.equal(s.totalInVnd, 4500000);
    assert.equal(s.totalOutVnd, 500000);
    assert.equal(s.txCount, 3);
    assert.equal(s.latestTx.id, '92710');
    assert.equal(s.latestTx.direction, 'in');
    assert.equal(s.latestTx.amountVnd, 2000000);
    assert.equal(s.latestTx.note, 'Gop quy BTC');
    assert.equal(s.latestTx.category, 'fund');
    assert.deepEqual(s.recent.map((x: any) => x.id), ['92710', '92709', '92708']);
    assert.equal('accumulatedVnd' in s.latestTx, false, 'raw personal bank balance is never exposed in fund_status');

    // Admin can still inspect personal_ignored rows and accumulated balance for reconciliation
    const ignored = (await db.call(admin, 'staff_bank_transactions', { p_category: 'personal_ignored', p_only_unreviewed: true })).transactions;
    assert.deepEqual(ignored.map((x: any) => [x.sepayId, x.accumulatedVnd]), [['92712', 52238000], ['92711', 52358000]]);
  });

  test('admin can promote or hide a transaction, set a clean displayNote, and duplicates never overwrite it', async () => {
    const ignored = (await db.call(admin, 'staff_bank_transactions', { p_category: 'personal_ignored' })).transactions;
    const tx = ignored.find((x: any) => x.sepayId === '92711');

    const promoted = (await db.call(admin, 'classify_bank_tx', {
      p_tx_id: tx.id, p_category: 'fund', p_note: 'Confirmed late BTC transfer', p_display_note: 'Góp quỹ BTC (bổ sung)',
    })).transaction;
    assert.equal(promoted.category, 'fund');
    assert.equal(promoted.displayNote, 'Góp quỹ BTC (bổ sung)');
    assert.equal(promoted.classifiedBy.name, 'admin@example.test');

    // A repeat poll for 92711 must not touch the admin classification
    const dup = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92711', p_source: 'poll', p_direction: 'in', p_amount_vnd: 858000, p_content: 'gop quy lop an trua',
    });
    assert.deepEqual([dup.duplicate, dup.category], [true, 'fund']);

    let s = await db.call(bot, 'fund_status');
    assert.equal(s.txCount, 4);
    assert.equal(s.balanceVnd, 4858000);
    assert.equal(s.latestTx.id, '92711');
    assert.equal(s.latestTx.note, 'Góp quỹ BTC (bổ sung)');

    // Hide it again; null display_note preserves it, empty string clears it
    const kept = (await db.call(admin, 'classify_bank_tx', { p_tx_id: tx.id, p_category: 'personal_ignored', p_note: 'False alarm' })).transaction;
    assert.equal(kept.displayNote, 'Góp quỹ BTC (bổ sung)');
    const cleared = (await db.call(admin, 'classify_bank_tx', { p_tx_id: tx.id, p_category: 'personal_ignored', p_display_note: '' })).transaction;
    assert.equal(cleared.displayNote, null);
    s = await db.call(bot, 'fund_status');
    assert.equal(s.txCount, 3);
    assert.equal(s.balanceVnd, 4000000);

    // Invalid category and missing id are refused cleanly
    assert.equal((await refused(db.call(admin, 'classify_bank_tx', { p_tx_id: tx.id, p_category: 'nope' }), 'bad_request')).details.field, 'category');
    assert.equal((await refused(db.call(admin, 'classify_bank_tx', { p_tx_id: 999999, p_category: 'fund' }), 'not_found')).status, 404);
    const logs = await db.sql(`select action from public.staff_log where action = 'bank_tx.classify'`);
    assert.equal(logs.length, 3);
  });

  test('ticket payments auto-tag as ticket with masked note, including reverse order and queued payments attached later', async () => {
    const o1 = (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'D1', tierId: 'vip' }] })).order;
    await db.call('service', 'record_payment', {
      p_sepay_id: '92730', p_source: 'poll', p_amount_vnd: o1.totalVnd,
      p_content: `NGUYEN VAN A ${o1.code} mua ve`, p_bank_time: '2026-12-04T09:00:00+00:00',
    });
    const bt1 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92730', p_source: 'poll', p_direction: 'in', p_amount_vnd: o1.totalVnd,
      p_content: `NGUYEN VAN A ${o1.code} mua ve`, p_bank_time: '2026-12-04T09:00:00+00:00',
    });
    assert.equal(bt1.category, 'ticket');

    let s = await db.call(bot, 'fund_status');
    assert.equal(s.latestTx.id, '92730');
    assert.equal(s.latestTx.category, 'ticket');
    assert.equal(s.latestTx.note, `Ticket ${o1.code}`, 'buyer raw bank memo is masked in #finance');

    // Queued payment (missing code) starts as personal_ignored, then auto-promotes when staff attaches it
    const o2 = (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'D2', tierId: 'early-bird' }] })).order;
    const payRes = await db.call('service', 'record_payment', {
      p_sepay_id: '92731', p_source: 'poll', p_amount_vnd: o2.totalVnd,
      p_content: 'TRAN B quen ghi ma', p_bank_time: '2026-12-04T09:05:00+00:00',
    });
    const bt2 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92731', p_source: 'poll', p_direction: 'in', p_amount_vnd: o2.totalVnd,
      p_content: 'TRAN B quen ghi ma', p_bank_time: '2026-12-04T09:05:00+00:00',
    });
    assert.equal(bt2.category, 'personal_ignored', 'unmatched no-code transfer stays private until attached');
    assert.equal((await db.call(bot, 'fund_status')).latestTx.id, '92730');

    await db.call(admin, 'resolve_payment', {
      p_payment_id: payRes.paymentId, p_action: 'attach', p_order_code: o2.code, p_note: 'matched via inbox',
    });
    s = await db.call(bot, 'fund_status');
    assert.equal(s.latestTx.id, '92731');
    assert.equal(s.latestTx.category, 'ticket');
    assert.equal(s.latestTx.note, `Ticket ${o2.code}`);

    // Reverse order (bank tx arrives before payment) still syncs via trigger, while manual admin classification sticks
    const o3 = (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'D3', tierId: 'early-bird' }] })).order;
    await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92732', p_source: 'webhook', p_direction: 'in', p_amount_vnd: o3.totalVnd,
      p_content: `CK ${o3.code}`, p_bank_time: '2026-12-04T09:10:00+00:00',
    });
    await db.call('service', 'record_payment', {
      p_sepay_id: '92732', p_source: 'webhook', p_amount_vnd: o3.totalVnd,
      p_content: `CK ${o3.code}`, p_bank_time: '2026-12-04T09:10:00+00:00',
    });
    assert.equal((await db.call(bot, 'fund_status')).latestTx.id, '92732');

    const o4 = (await db.call(buyer, 'place_order', { p_buyer: BUYER, p_items: [{ seatId: 'D4', tierId: 'early-bird' }] })).order;
    const bt4 = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92733', p_source: 'poll', p_direction: 'in', p_amount_vnd: o4.totalVnd,
      p_content: 'special override', p_bank_time: '2026-12-04T09:15:00+00:00',
    });
    await db.call(admin, 'classify_bank_tx', { p_tx_id: bt4.txId, p_category: 'other', p_note: 'keep as other' });
    const pay4 = await db.call('service', 'record_payment', {
      p_sepay_id: '92733', p_source: 'poll', p_amount_vnd: o4.totalVnd,
      p_content: 'special override', p_bank_time: '2026-12-04T09:15:00+00:00',
    });
    await db.call(admin, 'resolve_payment', {
      p_payment_id: pay4.paymentId, p_action: 'attach', p_order_code: o4.code, p_note: 'attach after manual classify',
    });
    assert.equal((await db.call(bot, 'fund_status')).latestTx.category, 'other', 'manual admin category is not overwritten by trigger');
  });

  test('dedicated account mode (default) includes untagged inflows as fund and outflows as expense', async () => {
    await db.sql(`update public.settings set fund_dedicated_account = true`);
    const i = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92740', p_source: 'poll', p_direction: 'in', p_amount_vnd: 100000, p_content: 'plain transfer',
    });
    const o = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '92741', p_source: 'poll', p_direction: 'out', p_amount_vnd: 50000, p_content: 'plain spend',
    });
    assert.deepEqual([i.category, o.category], ['fund', 'expense']);
  });
});

describe('hosted functions feed the fund ledger cleanly', () => {
  const KEY = 'test-webhook-secret';
  let db: TestDb;
  let bot: TestUser;
  let admin: TestUser;
  let secret = '';
  const sepay = { status: 200, list: [] as any[] };

  const deps = (env: Record<string, string>): Deps => ({
    env: (n) => env[n],
    rpc: (fn, args) => db.call('service', fn, args),
    fetch: async () => new Response(JSON.stringify({ status: 200, transactions: sepay.list }), { status: sepay.status }),
  });

  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    bot = await db.user('bot@example.test', 'stats');
    admin = await db.user('admin@example.test', 'admin');
    secret = (await db.sql(`select value from private.meta where key = 'sepay_pull_secret'`))[0].value;
  });
  after(async () => { await db.close(); });

  test('sepay-pull and sepay-webhook record in/out/accumulated in default dedicated mode and advance lastSyncedAt only on ok pulls', async () => {
    const pull = pullHandler(deps({ SEPAY_API_TOKEN: 'fake-token' }));
    const webhook = webhookHandler(deps({ SEPAY_WEBHOOK_KEY: KEY }));
    const pullReq = () => new Request('http://local/sepay-pull', { method: 'POST', headers: { 'x-pull-secret': secret } });
    const sendHook = (body: string) => {
      const ts = String(Math.floor(Date.now() / 1000));
      return webhook(new Request('http://local/sepay-webhook', {
        method: 'POST', body,
        headers: { 'Content-Type': 'application/json', 'X-SePay-Timestamp': ts, 'X-SePay-Signature': 'sha256=' + createHmac('sha256', KEY).update(`${ts}.${body}`).digest('hex') },
      }));
    };

    // Failed pull must not advance lastSyncedAt
    sepay.status = 500;
    let res = await pull(pullReq());
    assert.equal(res.status, 502);
    assert.equal((await db.call(bot, 'fund_status')).lastSyncedAt, null);

    // Successful pull records all dedicated-account inflows as fund and outflows as expense
    sepay.status = 200;
    sepay.list = [
      { id: '95001', transaction_date: '2026-12-04 15:00:00', amount_in: '3000000.00', amount_out: '0.00', accumulated: '18000000.00', transaction_content: 'YRSK gop quy', reference_number: 'R1', code: null },
      { id: '95002', transaction_date: '2026-12-04 15:10:00', amount_in: '0.00', amount_out: '400000.00', accumulated: '17600000.00', transaction_content: 'Chi BTC in poster', reference_number: 'R2', code: null },
      { id: '95003', transaction_date: '2026-12-04 15:15:00', amount_in: '0.00', amount_out: '35000.00', accumulated: '17565000.00', transaction_content: 'nuoc uong tap', reference_number: 'R3', code: null },
    ];
    await db.sql(`delete from private.meta where key = 'sepay_last_pull_at'`);
    res = await pull(pullReq());
    const body = await res.json();
    assert.deepEqual([res.status, body.ok, body.fresh, body.freshBankTx], [200, true, 1, 3]);

    // Webhook outgoing expense is recorded in bank_transactions but never in public.payments
    const hookRes = await sendHook(JSON.stringify({
      id: 95004, gateway: 'VPBank', transactionDate: '2026-12-04 15:20:00',
      transferType: 'out', transferAmount: 100000, accumulated: 17465000, content: 'Kodomare ship do', referenceCode: 'FT4',
    }));
    assert.equal(hookRes.status, 200);
    assert.equal((await db.sql(`select count(*)::int n from public.payments where sepay_id = '95004'`))[0].n, 0);

    const status = await db.call(bot, 'fund_status');
    assert.ok(status.lastSyncedAt !== null, 'successful pull updates lastSyncedAt');
    assert.ok(Math.abs(Date.parse(status.lastSyncedAt) - Date.now()) < 60_000, 'lastSyncedAt uses real wall-clock time, not preview clock_offset');
    assert.equal(status.totalInVnd, 3000000);
    assert.equal(status.totalOutVnd, 535000);
    assert.equal(status.balanceVnd, 2465000);
    assert.equal(status.txCount, 4);
    assert.deepEqual(status.recent.map((x: any) => x.id), ['95004', '95003', '95002', '95001']);

    // Admin can still hide any accidental non-project transfer via personal_ignored
    const all = (await db.call(admin, 'staff_bank_transactions')).transactions;
    const mistake = all.find((x: any) => x.sepayId === '95003');
    assert.equal(mistake.accumulatedVnd, 17565000);
    await db.call(admin, 'classify_bank_tx', { p_tx_id: mistake.id, p_category: 'personal_ignored', p_note: 'accidental personal spend' });
    const afterHide = await db.call(bot, 'fund_status');
    assert.equal(afterHide.totalOutVnd, 500000);
    assert.equal(afterHide.balanceVnd, 2500000);
    assert.equal(afterHide.txCount, 3);
  });

  test('record_bank_tx backfills null accumulated_vnd on duplicate without overwriting manual category', async () => {
    // record_payment first (simulating legacy Edge Function) creates bank_transactions with accumulated_vnd = null
    await db.call('service', 'record_payment', {
      p_sepay_id: '96001', p_source: 'poll', p_amount_vnd: 858000,
      p_content: 'Chuyen khoan cu', p_bank_time: '2026-12-01T18:42:00+07:00',
    });
    const beforeRow = (await db.call(admin, 'staff_bank_transactions')).transactions.find((x: any) => x.sepayId === '96001');
    assert.equal(beforeRow.category, 'fund');
    assert.equal(beforeRow.accumulatedVnd, null);

    // Admin reclassifies to 'other' with a clean displayNote
    await db.call(admin, 'classify_bank_tx', {
      p_tx_id: beforeRow.id, p_category: 'other', p_note: 'keep as other', p_display_note: 'Góp quỹ ban đầu',
    });

    // Later record_bank_tx supplies accumulated_vnd -> fills it in while returning duplicate: true and keeping admin classification
    const dup = await db.call('service', 'record_bank_tx', {
      p_sepay_id: '96001', p_source: 'poll', p_direction: 'in', p_amount_vnd: 858000,
      p_accumulated_vnd: 9999000, p_content: 'Chuyen khoan cu', p_bank_time: '2026-12-01T18:42:00+07:00',
    });
    assert.deepEqual([dup.duplicate, dup.category], [true, 'other']);
    const afterRow = (await db.call(admin, 'staff_bank_transactions')).transactions.find((x: any) => x.sepayId === '96001');
    assert.equal(afterRow.accumulatedVnd, 9999000);
    assert.equal(afterRow.category, 'other');
    assert.equal(afterRow.displayNote, 'Góp quỹ ban đầu');
  });
});
