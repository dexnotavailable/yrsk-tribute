/*
  Walks the stand-in back (web/src/api/standin.ts) through the real booking
  flow and checks every answer, so the booking screens can trust it.

  Run from the repo root:   node web/scripts/check-standin.ts
  Node 24 runs TypeScript directly. Prints one line per check and exits
  non-zero on the first failure.
*/
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The site's own imports leave off ".ts", as Vite and the TypeScript settings
// want. Plain Node needs the ending, so add it for relative imports here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw err;
    }
  },
});

const { standIn: api, resetStandIn, setStandInDelay, setStandInHoldSeconds, setStandInFailure } = await import('../src/api/standin.ts');
const { isApiError } = await import('../src/api/errors.ts');
const { ticketQrSvg } = await import('../src/api/qr.ts');
const { shapes } = await import('../src/api/shapes.ts');

const asDex = () => api.login({ email: 'dex@example.vn', password: 'longenough' });
const asLan = () => api.login({ email: 'lan@example.vn', password: 'longenough' });

let step = 0;
async function check(name: string, body: () => Promise<void>): Promise<void> {
  step++;
  try {
    await body();
    console.log(`ok   ${String(step).padStart(2)}  ${name}`);
  } catch (err) {
    console.log(`FAIL ${String(step).padStart(2)}  ${name}`);
    console.error(err);
    process.exit(1);
  }
}

/** Runs `call` and insists it rejects with this ApiError code; gives the error back. */
async function rejects(call: () => Promise<unknown>, code: string) {
  try {
    await call();
  } catch (err) {
    assert.ok(isApiError(err), `expected an ApiError, got ${String(err)}`);
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return err;
  }
  assert.fail(`expected ${code}, but the call succeeded`);
}

resetStandIn();
setStandInDelay(0);

const buyer = { name: 'Dex', phone: '0912345678', email: 'dex@example.vn' };
let freeSeats: string[] = [];
let firstCode = '';
let secondCode = '';
let secondSeats: string[] = [];
let ticketId = 0;

await check('serverTime: the pretend clock (8 Feb 2027, 20:05 Vietnam time) with preview on', async () => {
  const clock = shapes.serverTime(await api.serverTime(), 'serverTime');
  assert.equal(clock.preview, true);
  const drift = Date.parse(clock.now) - Date.parse('2027-02-08T13:05:00.000Z');
  assert.ok(drift >= 0 && drift < 60_000, `clock is ${clock.now}`);
});

await check('register makes an account with a uuid and logs in; auth listeners hear it', async () => {
  let heard = 0;
  const stop = api.subscribeAuth(() => heard++);
  assert.equal(api.isLoggedIn(), false);
  const user = await api.register({ email: 'Dex@Example.vn', password: 'longenough' });
  stop();
  shapes.user({ user }, 'register');
  assert.match(user.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(user.email, 'dex@example.vn');
  assert.equal(user.role, 'buyer');
  assert.equal(user.name, null);
  assert.equal(user.phone, null);
  assert.equal(api.isLoggedIn(), true);
  assert.equal(heard, 1);
});

await check('register again with the same email gives email_taken', async () => {
  await rejects(() => api.register({ email: 'dex@example.vn', password: 'longenough' }), 'email_taken');
});

await check('a 7-character password gives bad_request on field password', async () => {
  const err = await rejects(() => api.register({ email: 'x@example.vn', password: 'short12' }), 'bad_request');
  assert.equal(err.details.field, 'password');
});

await check('login with a wrong password gives wrong_login', async () => {
  const err = await rejects(() => api.login({ email: 'dex@example.vn', password: 'wrongpass' }), 'wrong_login');
  assert.equal(err.status, 400);
});

await check('login with the right password works', async () => {
  const user = await asDex();
  assert.equal(user.email, 'dex@example.vn');
  assert.equal((await api.me()).id, user.id);
});

await check('tiers: Early Bird and VIP on sale, Standard not_yet waiting for Early Bird', async () => {
  const tiers = await api.tiers();
  shapes.tiers({ tiers }, 'tiers');
  assert.deepEqual(tiers.map((t) => t.id), ['early-bird', 'standard', 'vip']);
  const [eb, std, vip] = tiers;
  assert.equal(eb?.status, 'on_sale');
  assert.equal(eb?.priceVnd, 150000);
  assert.ok(eb?.left !== null && eb!.left > 0 && eb!.left < 100);
  assert.equal(std?.status, 'not_yet');
  assert.equal(std?.opensAfter, 'early-bird');
  assert.equal(std?.left, null);
  assert.deepEqual(std?.nextPrice, { priceVnd: 250000, from: '2027-03-28T17:00:00.000Z' });
  assert.equal(vip?.status, 'on_sale');
  assert.equal(vip?.priceVnd, 400000);
  assert.deepEqual(eb?.perks, { vi: ['[copy needed]'], en: ['[copy needed]'] });
});

await check('hall: 400 seats, stand-in, about 18% sold, 4 blocked, some held; progress agrees', async () => {
  const hall = shapes.hall(await api.hall(), 'hall');
  assert.equal(hall.layout.standIn, true);
  assert.deepEqual([hall.layout.width, hall.layout.height], [240, 256]);
  assert.ok(hall.seats.every((s) => s.x - 5 >= 0 && s.x + 5 <= 240 && s.y - 5 >= 0 && s.y + 5 <= 256), 'width and height frame every seat');
  assert.ok(hall.seats.every((s) => (s.state === 'held') === (s.holdExpiresAt !== null)), 'holdExpiresAt exactly on held seats');
  assert.equal(hall.seats.length, 400);
  const count = (s: string) => hall.seats.filter((x) => x.state === s).length;
  assert.equal(count('sold'), 72);
  assert.equal(count('blocked'), 4);
  assert.equal(count('held'), 5);
  assert.equal(count('mine'), 0);
  const a1 = hall.seats.find((s) => s.id === 'A1');
  assert.deepEqual([a1?.x, a1?.y, a1?.block], [5, 5, 'left']);
  const again = await api.hall();
  assert.deepEqual(again.seats.map((s) => s.state), hall.seats.map((s) => s.state), 'same seats every load');
  freeSeats = hall.seats.filter((s) => s.state === 'free').map((s) => s.id);
  const progress = await api.progress();
  assert.deepEqual(progress, { seatsTotal: 400, ticketsSold: 72, preview: true });
});

await check('order for 2 seats in 2 tiers is held 15 minutes with VPBank details and nulls', async () => {
  const [s1, s2] = freeSeats;
  const order = await api.createOrder({
    buyer,
    items: [{ tierId: 'early-bird', seatId: s1! }, { tierId: 'vip', seatId: s2! }],
    source: 'VNRock',
  });
  firstCode = order.code;
  assert.match(order.code, /^YT\d{6}$/);
  assert.equal(order.status, 'held');
  assert.equal(order.totalVnd, 550000);
  assert.equal(Date.parse(order.holdExpiresAt) - Date.parse(order.createdAt), 15 * 60_000);
  assert.deepEqual(order.payment, {
    bankName: 'VPBank', bankCode: 'VPB', accountNumber: null, accountName: null,
    amountVnd: 550000, note: order.code, qrImageUrl: null, testPay: true,
  });
  assert.equal(order.tickets.length, 2);
  shapes.order({ order }, 'createOrder');
  assert.ok(order.tickets.every((t) => t.status === 'held' && t.code === null && !('qrSvg' in t)));
  const me = await api.me();
  assert.equal(me.name, 'Dex', 'first order fills in the name');
  assert.equal(me.phone, '0912345678');
});

await check('both seats show as mine', async () => {
  const hall = await api.hall();
  const mine = hall.seats.filter((s) => s.state === 'mine');
  assert.deepEqual(mine.map((s) => s.id).sort(), freeSeats.slice(0, 2).sort());
  const order = await api.getOrder(firstCode);
  assert.ok(mine.every((s) => s.holdExpiresAt === order.holdExpiresAt), 'my held seats carry the hold time');
});

await check('requestPaymentCheck: requested, then too_soon within 5 seconds', async () => {
  assert.deepEqual(shapes.paymentCheck(await api.requestPaymentCheck(), 'requestPaymentCheck'), { requested: true });
  assert.deepEqual(await api.requestPaymentCheck(), { requested: false, reason: 'too_soon' });
});

await check('another account gets seat_taken with details.seats', async () => {
  await api.register({ email: 'lan@example.vn', password: 'longenough' });
  assert.deepEqual(await api.requestPaymentCheck(), { requested: false, reason: 'no_waiting_order' });
  const hall = await api.hall();
  assert.equal(hall.seats.find((s) => s.id === freeSeats[0])?.state, 'held', 'A\'s seat is held for B');
  const err = await rejects(
    () => api.createOrder({ buyer: { ...buyer, name: 'Lan' }, items: [{ tierId: 'early-bird', seatId: freeSeats[0]! }, { tierId: 'early-bird', seatId: freeSeats[5]! }] }),
    'seat_taken',
  );
  assert.deepEqual(err.details.seats, [freeSeats[0]]);
});

await check('more than 10 seats gives too_many_seats with details.max', async () => {
  const items = freeSeats.slice(10, 21).map((seatId) => ({ tierId: 'early-bird', seatId }));
  const err = await rejects(() => api.createOrder({ buyer, items }), 'too_many_seats');
  assert.equal(err.details.max, 10);
});

await check('a tier not on sale, a blocked seat and a missing phone give their errors', async () => {
  const hall = await api.hall();
  const blocked = hall.seats.find((s) => s.state === 'blocked')!.id;
  const notOnSale = await rejects(() => api.createOrder({ buyer, items: [{ tierId: 'standard', seatId: freeSeats[30]! }] }), 'tier_not_on_sale');
  assert.deepEqual(notOnSale.details, { tierId: 'standard', status: 'not_yet' });
  const b = await rejects(() => api.createOrder({ buyer, items: [{ tierId: 'vip', seatId: blocked }] }), 'seat_blocked');
  assert.deepEqual(b.details.seats, [blocked]);
  const bad = await rejects(() => api.createOrder({ buyer: { ...buyer, phone: '' }, items: [{ tierId: 'vip', seatId: freeSeats[30]! }] }), 'bad_request');
  assert.equal(bad.details.field, 'buyer.phone');
});

await check('a second order by the same account cancels the first and frees its seats', async () => {
  await asDex();
  secondSeats = freeSeats.slice(2, 4);
  const order = await api.createOrder({ buyer, items: secondSeats.map((seatId) => ({ tierId: 'early-bird', seatId })) });
  secondCode = order.code;
  const first = await api.getOrder(firstCode);
  assert.equal(first.status, 'cancelled');
  assert.equal(first.payment, null);
  assert.ok(first.tickets.every((t) => t.status === 'released'));
  const hall = await api.hall();
  const state = (id: string) => hall.seats.find((s) => s.id === id)?.state;
  assert.equal(state(freeSeats[0]!), 'free');
  assert.equal(state(freeSeats[1]!), 'free');
  assert.equal(state(secondSeats[0]!), 'mine');
  const orders = await api.myOrders();
  assert.deepEqual(orders.map((o) => o.code), [secondCode, firstCode], 'newest first');
});

await check('test-pay makes the order paid', async () => {
  const order = await api.testPay(secondCode);
  assert.equal(order.status, 'paid');
  assert.ok(order.paidAt);
  assert.equal(order.payment, null);
  assert.ok(order.tickets.every((t) => t.status === 'valid' && /^[0-9A-HJKMNP-TV-Z]{16}$/.test(t.code ?? '')));
});

await check('tickets are valid with a 16-character code, no qrSvg; ticketQrSvg draws the code', async () => {
  const tickets = await api.myTickets();
  shapes.tickets({ tickets }, 'myTickets');
  assert.equal(tickets.length, 2);
  for (const t of tickets) {
    assert.equal(t.status, 'valid');
    assert.equal(t.code?.length, 16);
    assert.ok(!('qrSvg' in t), 'no qrSvg any more');
    assert.equal(t.holderName, 'Dex');
  }
  const svg = await ticketQrSvg(tickets[0]!.code!);
  assert.ok(svg.startsWith('<svg') && svg.includes('<path'), 'a real QR svg');
  ticketId = tickets[0]!.id;
});

await check('rename a ticket; empty and 61-character names are refused', async () => {
  const t = await api.renameTicket(ticketId, '  Lan  ');
  assert.equal(t.holderName, 'Lan');
  await rejects(() => api.renameTicket(ticketId, '   '), 'bad_request');
  await rejects(() => api.renameTicket(ticketId, 'x'.repeat(61)), 'bad_request');
  await asLan();
  await rejects(() => api.renameTicket(ticketId, 'Mai'), 'not_allowed');
  await asDex();
});

await check('cancelling a paid order gives order_not_held', async () => {
  await rejects(() => api.cancelOrder(secondCode), 'order_not_held');
});

await check('watchSeats hears a hold, its run-out and a cancel, as the seats table holds them (no mine); stops when asked', async () => {
  await asLan();
  setStandInHoldSeconds(2);
  const heard: [string, string, string | null][] = [];
  const stop = api.watchSeats((id, state, expires) => heard.push([id, state, expires]));
  const seat = freeSeats[50]!;
  const order = await api.createOrder({ buyer: { ...buyer, name: 'Lan' }, items: [{ tierId: 'vip', seatId: seat }] });
  assert.deepEqual(heard, [[seat, 'held', order.holdExpiresAt]], 'one change: my own seat is plain held on the feed');
  await new Promise((r) => setTimeout(r, 3200)); // the hold runs out with no call made; the feed notices by itself
  assert.deepEqual(heard[1], [seat, 'free', null], 'the run-out hold comes free on the feed');
  setStandInHoldSeconds(null);
  const second = await api.createOrder({ buyer: { ...buyer, name: 'Lan' }, items: [{ tierId: 'vip', seatId: seat }] });
  await api.cancelOrder(second.code);
  assert.deepEqual(heard.slice(2).map(([, state]) => state), ['held', 'free']);
  stop();
  await api.createOrder({ buyer: { ...buyer, name: 'Lan' }, items: [{ tierId: 'vip', seatId: seat }] });
  assert.equal(heard.length, 4, 'nothing heard after stopping');
  await api.cancelOrder((await api.myOrders())[0]!.code);
});

await check('a 1-second hold expires and frees the seats', async () => {
  setStandInHoldSeconds(1);
  const seats = freeSeats.slice(6, 8);
  const order = await api.createOrder({ buyer: { ...buyer, name: 'Lan' }, items: seats.map((seatId) => ({ tierId: 'vip', seatId })) });
  assert.equal(order.status, 'held');
  await new Promise((r) => setTimeout(r, 1200));
  const after = await api.getOrder(order.code);
  assert.equal(after.status, 'expired');
  assert.ok(after.payment, 'payment details stay on an expired order');
  assert.ok(after.tickets.every((t) => t.status === 'released'));
  const hall = await api.hall();
  assert.ok(seats.every((id) => hall.seats.find((s) => s.id === id)?.state === 'free'));
  await rejects(() => api.testPay(order.code), 'order_not_held');
  setStandInHoldSeconds(null);
});

await check('progress counts the 2 paid tickets on top of the 72', async () => {
  assert.equal((await api.progress()).ticketsSold, 74);
});

await check('someone else\'s order is not_allowed; logging out makes calls answer login_needed', async () => {
  await rejects(() => api.getOrder(secondCode), 'not_allowed');
  await api.logout();
  assert.equal(api.isLoggedIn(), false);
  await rejects(() => api.myTickets(), 'login_needed');
});

await check('a failure asked for on purpose arrives once, then calls work again', async () => {
  setStandInFailure('tiers', 'network');
  const err = await rejects(() => api.tiers(), 'network');
  assert.equal(err.status, 0);
  assert.equal((await api.tiers()).length, 3);
  setStandInFailure('createOrder', 'seat_taken');
  await asDex();
  const taken = await rejects(() => api.createOrder({ buyer, items: [{ tierId: 'vip', seatId: freeSeats[40]! }] }), 'seat_taken');
  assert.ok(Array.isArray(taken.details.seats));
});

console.log(`All ${step} checks passed.`);
