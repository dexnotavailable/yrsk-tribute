import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused } from './db.ts';

test('projection receipts count only matched live payments by VN bank day, regardless of ticket value or revocation', async () => {
  const db = await freshDb();
  try {
    const admin = await db.user('cash-admin@example.test', 'admin');
    const marketing = await db.user('cash-marketing@example.test', 'marketing');
    const buyer = await db.user('cash-buyer@example.test');
    const read = () => db.call(admin, 'staff_projection_receipts');
    await refused(db.call(marketing, 'staff_projection_receipts'), 'not_allowed');
    await db.sql(`
      insert into public.orders (code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd,
                                 preview, created_at, hold_expires_at, paid_at)
      select code, $1, 'paid', 'Fixture', '', '', 380000, code = 'DEMO', now(), now(),
             case when code = 'GRANT' then '2027-01-10T13:00Z' else '2027-01-18T13:00Z' end::timestamptz
      from unnest(array['PAIR', 'OTHER', 'EXTRA', 'GRANT', 'DEMO']) as code
    `, [buyer.id]);
    await db.sql(`
      insert into public.tickets (order_id, seat_id, tier_id, price_vnd, status, holder_name, created_at)
      select id, seat, 'vip', 190000, 'valid', 'Fixture', now()
      from public.orders cross join unnest(array['A1','A2']) as seat where code = 'PAIR'
      union all
      select id, 'A3', 'vip', 0, 'valid', 'Fixture', now() from public.orders where code = 'GRANT'
    `);
    await db.sql('update public.settings set preview_mode = false');
    assert.deepEqual(await read(), { preview: false, byDay: [] });
    await db.sql('update public.settings set preview_mode = true');
    await db.sql(`
      insert into public.payments (sepay_id, source, amount_vnd, status, bank_time, received_at, preview, order_id)
      select 'fixture-' || payments.idx, payments.source, payments.amount, payments.status,
             payments.bank_time::timestamptz, '2027-01-16T21:00Z', payments.preview, orders.id
      from (values
        (1, 'PAIR',  'poll',    332000, 'matched',   '2027-01-16T16:59Z', false),
        (2, 'OTHER', 'webhook', 100000, 'matched',   '2027-01-16T17:00Z', false),
        (3, 'EXTRA', 'poll',     75000, 'matched',   null, false),
        (4, 'PAIR',  'poll',    380000, 'queued',    null, false),
        (5, 'PAIR',  'poll',    380000, 'dismissed', null, false),
        (6, 'PAIR',  'test',    380000, 'matched',   null, false),
        (7, 'PAIR',  'webhook', 380000, 'matched',   null, true),
        (8, 'DEMO',  'poll',    380000, 'matched',   null, false)
      ) as payments(idx, code, source, amount, status, bank_time, preview)
      join public.orders orders on orders.code = payments.code
    `);
    assert.deepEqual(await read(), { preview: true, byDay: [] });
    await db.sql('update public.settings set preview_mode = false');
    const expected = {
      preview: false,
      byDay: [{ day: '2027-01-16', matchedVnd: 332000, paidTickets: 0 }, { day: '2027-01-17', matchedVnd: 175000, paidTickets: 0 }],
    };
    const withTickets = (paidTickets: number) => ({
      preview: false,
      byDay: [...expected.byDay, { day: '2027-01-18', matchedVnd: 0, paidTickets }],
    });
    assert.deepEqual(await read(), withTickets(2));
    await db.sql("update public.tickets set status = 'cancelled' where seat_id = 'A1'");
    assert.deepEqual(await read(), withTickets(1));
    await db.sql("update public.tickets set status = 'cancelled' where seat_id = 'A2'");
    await db.sql("update public.orders set status = 'cancelled' where code = 'PAIR'");
    assert.deepEqual(await read(), expected);
  } finally {
    await db.close();
  }
});
