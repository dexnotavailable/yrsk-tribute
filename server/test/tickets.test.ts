import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, hold, type TestServer } from './helpers.ts';

describe('tickets and check-in', () => {
  let s: TestServer;
  let owner: string, doorA: string, doorB: string;
  let tickets: any[];
  before(async () => {
    s = await startServer();
    owner = (await s.user('owner@example.test')).token;
    doorA = (await s.user('kylain@example.test', 'door')).token;
    doorB = (await s.user('volunteer@example.test', 'door')).token;
    await s.api('PATCH', '/me', { token: doorA, body: { name: 'Kylain' } });
    const r = await hold(s, owner, [{ seatId: 'A5', tierId: 'vip' }, { seatId: 'A6', tierId: 'early-bird' }, { seatId: 'A7', tierId: 'early-bird' }],
      { name: 'Minh', phone: '0987654321', email: 'owner@example.test' });
    await s.api('POST', `/orders/${r.body.order.code}/test-pay`, { token: owner });
    tickets = (await s.api('GET', '/me/tickets', { token: owner })).body.tickets;
  });
  after(async () => { await s.close(); });

  test('each ticket has its own random code and a QR holding only that code', () => {
    assert.equal(tickets.length, 3);
    assert.equal(new Set(tickets.map((t) => t.code)).size, 3);
    for (const t of tickets) {
      assert.match(t.code, /^[0-9A-HJKMNP-TV-Z]{16}$/);
      assert.match(t.qrSvg, /^<svg[\s\S]*<\/svg>\s*$/);
      assert.ok(!t.qrSvg.includes('Minh'), 'no personal data in the QR');
    }
  });

  test('a ticket can be renamed until check-in', async () => {
    const t = tickets.find((x) => x.seat.id === 'A6');
    const r = await s.api('PATCH', `/tickets/${t.id}`, { token: owner, body: { holderName: 'Lan' } });
    assert.equal(r.body.ticket.holderName, 'Lan');
    const stranger = await s.user('stranger@example.test');
    assert.equal((await s.api('PATCH', `/tickets/${t.id}`, { token: stranger.token, body: { holderName: 'Me' } })).status, 403);
  });

  test('the first scan wins; a second scan is refused and says when and by whom', async () => {
    const vip = tickets.find((x) => x.seat.id === 'A5');
    const first = await s.api('POST', '/staff/checkin', { token: doorA, body: { code: vip.code.toLowerCase() } });
    assert.equal(first.status, 200);
    assert.equal(first.body.result, 'ok');
    assert.equal(first.body.ticket.holderName, 'Minh');
    assert.equal(first.body.ticket.seat.id, 'A5');
    assert.equal(first.body.ticket.tier.vip, true, 'door screen says hand over the VIP pack');
    assert.equal(first.body.checkedInBy.name, 'Kylain');

    s.clock.advanceMinutes(3);
    const second = await s.api('POST', '/staff/checkin', { token: doorB, body: { code: vip.code } });
    assert.equal(second.status, 409);
    assert.equal(second.body.result, 'already_used');
    assert.equal(second.body.checkedInBy.name, 'Kylain', 'reports who scanned it first');
    assert.equal(second.body.checkedInAt, first.body.checkedInAt, 'reports when it was first scanned');

    const rename = await s.api('PATCH', `/tickets/${vip.id}`, { token: owner, body: { holderName: 'Too late' } });
    assert.equal(rename.body.error.code, 'checked_in');
    const scans = s.app.core.db.prepare('SELECT result FROM scans WHERE ticket_id = ? ORDER BY id').all(vip.id).map((r: any) => r.result);
    assert.deepEqual(scans, ['ok', 'already_used']);
  });

  test('two phones scanning the same ticket at the same moment: exactly one gets green', async () => {
    const t = tickets.find((x) => x.seat.id === 'A7');
    const results = await Promise.all([doorA, doorB, doorA, doorB].map((tok) => s.api('POST', '/staff/checkin', { token: tok, body: { code: t.code } })));
    assert.deepEqual(results.map((r) => r.body.result).sort(), ['already_used', 'already_used', 'already_used', 'ok']);
  });

  test('not a ticket: unknown codes and unpaid seats', async () => {
    const r = await s.api('POST', '/staff/checkin', { token: doorA, body: { code: 'NOTAREALCODE0000' } });
    assert.equal(r.status, 404);
    assert.deepEqual(r.body, { result: 'invalid' });
    const buyer = await s.user('unpaid@example.test');
    const held = await hold(s, buyer.token, [{ seatId: 'B9', tierId: 'standard' }].map((x) => ({ ...x, tierId: 'vip' })));
    const heldId = held.body.order.tickets[0].id;
    assert.equal((await s.api('POST', '/staff/checkin', { token: doorA, body: { ticketId: heldId } })).body.result, 'invalid');
  });

  test('search for people with dead phones, then check in by ticket id', async () => {
    const byName = (await s.api('GET', '/staff/tickets/search?q=lan', { token: doorB })).body.tickets;
    assert.deepEqual(byName.map((t: any) => t.seat.id), ['A6']);
    const byPhone = (await s.api('GET', '/staff/tickets/search?q=098%20765', { token: doorB })).body.tickets;
    assert.equal(byPhone.length, 3);
    assert.equal(byPhone[0].buyerPhone, '0987654321');
    const byCode = (await s.api('GET', `/staff/tickets/search?q=${tickets[0].orderCode}`, { token: doorB })).body.tickets;
    assert.equal(byCode.length, 3);
    const r = await s.api('POST', '/staff/checkin', { token: doorB, body: { ticketId: byName[0].id } });
    assert.equal(r.body.result, 'ok');
    assert.equal((await s.api('GET', '/staff/tickets/search?q=x', { token: doorB })).status, 400);
  });

  test('stats count what was sold', async () => {
    const admin = (await s.user('admin@example.test', 'admin')).token;
    const st = (await s.api('GET', '/stats', { token: admin })).body;
    assert.equal(st.ticketsSold, 3);
    assert.equal(st.ticketsHeld, 1);
    assert.equal(st.moneyInVnd, 700000);
    assert.equal(st.seatsTotal, 400);
    assert.equal(st.targetTickets, 400);
    assert.deepEqual(st.byTier, [{ id: 'early-bird', sold: 2, valueVnd: 300000 }, { id: 'vip', sold: 1, valueVnd: 400000 }]);
    assert.deepEqual(st.byDay, [{ date: '2027-02-08', sold: 3, valueVnd: 700000 }]);
    assert.equal((await s.api('GET', '/progress')).body.ticketsSold, 3);
  });
});
