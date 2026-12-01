import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, refused, type TestDb, type TestUser } from './db.ts';

describe('tickets and check-in', () => {
  let db: TestDb;
  let owner: TestUser, doorA: TestUser, doorB: TestUser;
  let tickets: any[];
  before(async () => {
    db = await freshDb();
    await db.setClock('2027-02-08T14:00:00.000Z');
    owner = await db.user('owner@example.test');
    doorA = await db.user('kylain@example.test', 'door');
    doorB = await db.user('volunteer@example.test', 'door');
    await db.call(doorA, 'update_me', { p_name: 'Kylain' });
    const o = (await db.call(owner, 'place_order', {
      p_buyer: { name: 'Minh', phone: '0987654321', email: 'owner@example.test' },
      p_items: [{ seatId: 'A5', tierId: 'vip' }, { seatId: 'A6', tierId: 'early-bird' }, { seatId: 'A7', tierId: 'early-bird' }],
    })).order;
    await db.call(owner, 'test_pay', { p_code: o.code });
    tickets = (await db.call(owner, 'my_tickets')).tickets;
  });
  after(async () => { await db.close(); });

  test('each ticket has its own random code, and the code holds no personal data', () => {
    assert.equal(tickets.length, 3);
    assert.equal(new Set(tickets.map((t) => t.code)).size, 3);
    for (const t of tickets) assert.match(t.code, /^[0-9A-HJKMNP-TV-Z]{16}$/);
  });

  test('a ticket can be renamed until check-in, by its owner only', async () => {
    const t = tickets.find((x) => x.seat.id === 'A6');
    assert.equal((await db.call(owner, 'rename_ticket', { p_ticket_id: t.id, p_holder_name: 'Lan' })).ticket.holderName, 'Lan');
    const stranger = await db.user('stranger@example.test');
    await refused(db.call(stranger, 'rename_ticket', { p_ticket_id: t.id, p_holder_name: 'Me' }), 'not_allowed');
  });

  test('the first scan wins; a second scan is refused and says when and by whom', async () => {
    const vip = tickets.find((x) => x.seat.id === 'A5');
    const first = await db.call(doorA, 'check_in', { p_code: vip.code.toLowerCase() });
    assert.equal(first.result, 'ok');
    assert.equal(first.ticket.holderName, 'Minh');
    assert.equal(first.ticket.seat.id, 'A5');
    assert.equal(first.ticket.tier.vip, true, 'door screen says hand over the VIP pack');
    assert.equal(first.checkedInBy.name, 'Kylain');

    await db.advanceMinutes(3);
    const second = await db.call(doorB, 'check_in', { p_code: vip.code });
    assert.equal(second.result, 'already_used');
    assert.equal(second.checkedInBy.name, 'Kylain', 'reports who scanned it first');
    assert.equal(Date.parse(second.checkedInAt), Date.parse(first.checkedInAt), 'reports when it was first scanned');

    await refused(db.call(owner, 'rename_ticket', { p_ticket_id: vip.id, p_holder_name: 'Too late' }), 'checked_in');
    const scans = await db.sql(`select result from public.scans where ticket_id = $1 order by id`, [vip.id]);
    assert.deepEqual(scans.map((r) => r.result), ['ok', 'already_used']);
  });

  test('four phones scanning the same ticket at the same moment: exactly one gets green', async () => {
    const t = tickets.find((x) => x.seat.id === 'A7');
    const results = await Promise.all([doorA, doorB, doorA, doorB].map((u) => db.call(u, 'check_in', { p_code: t.code })));
    assert.deepEqual(results.map((r) => r.result).sort(), ['already_used', 'already_used', 'already_used', 'ok']);
  });

  test('not a ticket: unknown codes and unpaid seats', async () => {
    assert.deepEqual(await db.call(doorA, 'check_in', { p_code: 'NOTAREALCODE0000' }), { result: 'invalid' });
    const buyer = await db.user('unpaid@example.test');
    const held = (await db.call(buyer, 'place_order', { p_buyer: { name: 'U', phone: '0911111111', email: 'u@example.test' }, p_items: [{ seatId: 'B9', tierId: 'vip' }] })).order;
    assert.equal((await db.call(doorA, 'check_in', { p_ticket_id: held.tickets[0].id })).result, 'invalid');
    await refused(db.call(doorA, 'check_in', {}), 'bad_request');
  });

  test('search for people with dead phones, then check in by ticket id', async () => {
    const byName = (await db.call(doorB, 'search_tickets', { p_q: 'lan' })).tickets;
    assert.deepEqual(byName.map((t: any) => t.seat.id), ['A6']);
    const byPhone = (await db.call(doorB, 'search_tickets', { p_q: '098 765' })).tickets;
    assert.equal(byPhone.length, 3);
    assert.equal(byPhone[0].buyerPhone, '0987654321');
    assert.equal((await db.call(doorB, 'search_tickets', { p_q: tickets[0].orderCode })).tickets.length, 3);
    assert.equal((await db.call(doorB, 'check_in', { p_ticket_id: byName[0].id })).result, 'ok');
    await refused(db.call(doorB, 'search_tickets', { p_q: 'x' }), 'bad_request');
  });

  test('stats count what was sold', async () => {
    const admin = await db.user('admin@example.test', 'admin');
    const st = await db.call(admin, 'stats');
    assert.equal(st.ticketsSold, 3);
    assert.equal(st.ticketsHeld, 1);
    assert.equal(st.moneyInVnd, 700000);
    assert.equal(st.seatsTotal, 400);
    assert.equal(st.targetTickets, 400);
    assert.equal(Date.parse(st.salesOpen), Date.parse('2027-01-09T13:00:00Z'));
    assert.deepEqual(st.byTier, [{ id: 'early-bird', sold: 2, valueVnd: 300000 }, { id: 'vip', sold: 1, valueVnd: 400000 }]);
    assert.deepEqual(st.byDay, [{ date: '2027-02-08', sold: 3, valueVnd: 700000 }]);
    assert.deepEqual(st.bySource, [{ source: null, sold: 3 }]);
    assert.equal((await db.call(null, 'progress')).ticketsSold, 3);
    const bot = await db.user('bot@example.test', 'stats');
    assert.equal((await db.call(bot, 'stats')).ticketsSold, 3, "the bot's account reads stats");
  });
});
