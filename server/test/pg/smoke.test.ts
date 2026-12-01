import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './db.ts';

test('migrations apply; tiers, hall and progress answer', async () => {
  const db = await freshDb();
  try {
    const r = await db.call(null, 'list_tiers');
    assert.deepEqual(r.tiers.map((t: any) => [t.id, t.status, t.priceVnd]),
      [['early-bird', 'on_sale', 150000], ['standard', 'not_yet', 200000], ['vip', 'on_sale', 400000]]);
    const h = await db.call(null, 'hall');
    assert.equal(h.seats.length, 400);
    assert.equal(h.layout.standIn, true);
    assert.deepEqual([h.layout.width, h.layout.height], [240, 256]);
    assert.deepEqual(await db.call(null, 'progress'), { seatsTotal: 400, ticketsSold: 0, preview: true });
  } finally { await db.close(); }
});
