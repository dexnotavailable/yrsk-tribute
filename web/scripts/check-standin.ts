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

const { standIn: api, resetStandIn, setStandInDelay, setStandInHoldSeconds, setStandInFailure, setStandInRole } = await import('../src/api/standin.ts');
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

await check('order for 2 seats in 2 tiers is held 15 minutes with MBBank details and nulls', async () => {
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
    bankName: 'MBBank', bankCode: 'MB', accountNumber: null, accountName: null,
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

await check('OAuth providers, signInWithOAuth, and signInWithGoogleIdToken work in stand-in', async () => {
  const providers = await api.getEnabledAuthProviders();
  assert.deepEqual(providers, { google: true, discord: true, facebook: true, email: true });
  const oauthUser = await api.signInWithOAuth('google');
  assert.ok(oauthUser && oauthUser.email === 'google.fan@kodomare.preview');
  assert.equal(oauthUser.role, 'buyer');
  await api.logout();
  const gisUser = await api.signInWithGoogleIdToken('fake.jwt.credential', '0123456789abcdef0123456789abcdef');
  assert.equal(gisUser.email, 'google.fan@kodomare.preview');
  assert.equal(api.isLoggedIn(), true);
});

await check('opaque link attribution records visit, survey_start, and signup events', async () => {
  const vid = 'vid-test-visitor-1';
  const r1 = shapes.recordLinkEvent(await api.recordLinkEvent('k7m9x2', vid, 'visit'), 'recordLinkEvent');
  assert.equal(r1.recorded, true);
  assert.equal(r1.targetPath, '/');
  const r2 = await api.recordLinkEvent('k7m9x2', vid, 'survey_start');
  assert.equal(r2.recorded, true);
  const r3 = await api.recordLinkEvent('k7m9x2', vid, 'signup');
  assert.equal(r3.recorded, true);
  const unknown = await api.recordLinkEvent('nope99', vid, 'visit');
  assert.equal(unknown.recorded, false);
});

await check('anonymous survey submit returns null coupon; logging in rescues & claims W2 10% shareable coupon', async () => {
  await api.logout();
  const vid = 'vid-anon-rescue-1';
  const submitted = shapes.submitSurvey(
    await api.submitSurvey({
      answers: {
        location: 'hanoi',
        hanoi_area: 'central',
        venue_vibe: 'seated_theater',
        date_fit: ['2027-04-11'],
        group_size: 'pair',
        price_comfort: '250k_350k',
        gift_bundle_budget: '400k_600k',
        other_acts: ['j_pop_rock', 'other'],
        other_acts_other: 'ZUTOMAYO',
        staff_note: 'Looking forward to the show!',
      },
      visitorId: vid,
      linkCode: 'k7m9x2',
      surveyVersion: 'wave2',
    }),
    'submitSurvey(anon)',
  );
  assert.equal(submitted.coupon, null);
  await rejects(() => api.claimSurveyCoupon(submitted.responseId, vid), 'login_needed');
  await asDex();
  const claimed = shapes.claimCoupon(await api.claimSurveyCoupon(submitted.responseId, vid), 'claimSurveyCoupon');
  assert.match(claimed.coupon.code, /^W2-[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.equal(claimed.coupon.discountPct, 10);
  assert.equal(claimed.coupon.discountVnd, null);
  assert.equal(claimed.coupon.shareable, true);
  assert.equal(claimed.coupon.maxUses, 2);
  const mine = await api.myCoupons();
  shapes.coupons({ coupons: mine }, 'myCoupons');
  assert.ok(mine.some((c) => c.code === claimed.coupon.code));
});

await check('authenticated survey submit issues 10% coupon immediately and counts toward link funnel', async () => {
  await asLan();
  const res = shapes.submitSurvey(
    await api.submitSurvey({
      answers: {
        location: 'remote',
        remote_note: 'online_merch',
        other_acts: ['other_genres'],
        staff_note: 'Hope for a livestream!',
      },
      visitorId: 'vid-auth-lan',
      linkCode: 'k7m9x2',
      surveyVersion: 'wave2',
    }),
    'submitSurvey(auth)',
  );
  assert.ok(res.coupon !== null);
  assert.match(res.coupon.code, /^W2-[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.equal(res.coupon.discountPct, 10);
  assert.equal(res.coupon.discountVnd, null);
  assert.equal(res.coupon.shareable, true);
  assert.equal(res.coupon.maxUses, 2);
});

await check('buyer role is refused on staff RPCs', async () => {
  await asDex();
  await rejects(() => api.staffListLinks(), 'not_allowed');
  await rejects(() => api.staffSurveySummary(), 'not_allowed');
  await rejects(() => api.stats(), 'not_allowed');
  await rejects(() => api.fundStatus(), 'not_allowed');
  await rejects(() => api.staffPayments(), 'not_allowed');
  await rejects(() => api.checkIn({ code: 'YRSK2027VIP00001' }), 'not_allowed');
});

await check('marketing role manages links, auto-detects platform, reads survey summary, refused on finance', async () => {
  setStandInRole('marketing');
  const before = await api.staffListLinks();
  shapes.staffLinks({ links: before }, 'staffListLinks');
  const claimed = await api.staffClaimLink('k7m9x2');
  shapes.staffLink({ link: claimed }, 'staffClaimLink');
  assert.ok(claimed.claimedBy);
  assert.ok(claimed.metrics.visits >= 1);
  assert.ok(claimed.metrics.surveyCompletedAuth >= 1);

  const updated = await api.staffUpdateLink('k7m9x2', {
    postUrl: 'https://www.facebook.com/kodomare/posts/12345',
    label: 'Launch teaser post',
  });
  assert.equal(updated.platform, 'facebook');
  assert.equal(updated.label, 'Launch teaser post');

  const created = await api.staffCreateLink({ customCode: 'flyer-hn-1', label: 'Hanoi Flyer' });
  assert.equal(created.code, 'flyer-hn-1');

  const summary = shapes.staffSurveySummary(await api.staffSurveySummary(), 'staffSurveySummary');
  assert.ok(summary.totalResponses >= 9);
  assert.ok(summary.couponsIssued >= 7);

  await rejects(() => api.staffPayments(), 'not_allowed');
  await rejects(() => api.stats(), 'not_allowed');
});

await check('admin role reads stats, fund ledger, payments queue, resolves & classifies bank tx', async () => {
  setStandInRole('admin');
  const st = shapes.staffStats(await api.stats(), 'stats');
  assert.equal(st.ticketsSold, 74);

  const fundBefore = shapes.fundStatus(await api.fundStatus(), 'fundStatus');
  assert.equal(fundBefore.currency, 'VND');

  const orders = await api.staffOrders();
  shapes.orders({ orders }, 'staffOrders');
  assert.ok(orders.length >= 3);

  const queued = await api.staffPayments('queued');
  shapes.staffPayments({ payments: queued }, 'staffPayments');
  assert.ok(queued.length >= 1);
  await rejects(() => api.resolvePayment({ paymentId: queued[0]!.id, action: 'dismiss' }), 'bad_request');
  const resolved = shapes.resolvePayment(
    await api.resolvePayment({ paymentId: queued[0]!.id, action: 'dismiss', note: 'Duplicate check' }),
    'resolvePayment',
  );
  assert.equal(resolved.payment.status, 'dismissed');

  const txs = await api.staffBankTransactions();
  shapes.staffBankTransactions({ transactions: txs }, 'staffBankTransactions');
  const personal = txs.find((t) => t.category === 'personal_ignored');
  assert.ok(personal);
  const promoted = await api.classifyBankTx({
    txId: personal.id,
    category: 'fund',
    displayNote: 'Promoted BTC transfer',
  });
  assert.equal(promoted.category, 'fund');
  const fundAfter = await api.fundStatus();
  assert.equal(fundAfter.balanceVnd, fundBefore.balanceVnd + personal.amountVnd);
});

await check('door role searches tickets and checks in valid, already_used, and invalid codes', async () => {
  setStandInRole('door');
  const found = await api.searchTickets('YRSK2027');
  shapes.searchTickets({ tickets: found }, 'searchTickets');
  assert.equal(found.length, 3);

  const okScan = shapes.checkInResult(await api.checkIn({ code: 'YRSK2027VIP00001' }), 'checkIn(ok)');
  assert.equal(okScan.result, 'ok');
  if (okScan.result === 'ok') assert.equal(okScan.ticket.tier.vip, true);

  const repeatScan = shapes.checkInResult(await api.checkIn({ code: 'YRSK2027VIP00001' }), 'checkIn(already_used)');
  assert.equal(repeatScan.result, 'already_used');

  const badScan = shapes.checkInResult(await api.checkIn({ code: 'NOTAREALCODE1234' }), 'checkIn(invalid)');
  assert.equal(badScan.result, 'invalid');
});

await check('emergency banner: site_banner hides disabled drafts from anon/buyers, exposes to admin, and staff_set_banner publishes warning/critical', async () => {
  await api.logout();
  const initial = shapes.siteBanner(await api.siteBanner(), 'siteBanner(anon off)');
  assert.equal(initial.enabled, false);
  assert.deepEqual(initial.message, { vi: '', en: '' });

  await rejects(() => api.staffSetBanner({ enabled: true, level: 'warning', messageVi: 'Test' }), 'login_needed');
  await asLan();
  await rejects(() => api.staffSetBanner({ enabled: true, level: 'warning', messageVi: 'Test' }), 'not_allowed');

  await api.logout();
  setStandInRole('admin');
  await rejects(() => api.staffSetBanner({ enabled: true, level: 'warning', messageVi: '   ', messageEn: '' }), 'bad_request');

  const yellow = shapes.siteBanner(
    await api.staffSetBanner({
      enabled: true,
      level: 'warning',
      messageVi: 'Hệ thống đang bảo trì nhẹ 10 phút.',
      messageEn: 'Brief 10-minute maintenance window.',
    }),
    'staffSetBanner(warning)',
  );
  assert.equal(yellow.enabled, true);
  assert.equal(yellow.level, 'warning');
  assert.ok(yellow.updatedAt);

  const red = shapes.siteBanner(
    await api.staffSetBanner({
      enabled: true,
      level: 'critical',
      messageVi: 'Khẩn: Đổi giờ mở cổng 18:30.',
      messageEn: '',
    }),
    'staffSetBanner(critical)',
  );
  assert.equal(red.level, 'critical');
  assert.equal(red.message.en, '');

  // Disabling preserves draft for admin while hiding message from anon/non-admin
  const disabledAdmin = shapes.siteBanner(
    await api.staffSetBanner({ enabled: false }),
    'staffSetBanner(disable)',
  );
  assert.equal(disabledAdmin.enabled, false);
  assert.equal(disabledAdmin.message.vi, 'Khẩn: Đổi giờ mở cổng 18:30.');

  await api.logout();
  const disabledAnon = shapes.siteBanner(await api.siteBanner(), 'siteBanner(anon disabled)');
  assert.equal(disabledAnon.enabled, false);
  assert.deepEqual(disabledAnon.message, { vi: '', en: '' });
});

await check('admin accounts ledger: list, filter, detail, contact/role update, and self-demote guard', async () => {
  await asLan();
  await rejects(() => api.staffListAccounts(), 'not_allowed');

  await api.logout();
  setStandInRole('admin');
  const meAdmin = await api.me();
  const all = shapes.accountList(await api.staffListAccounts(), 'staffListAccounts(all)');
  assert.ok(all.total >= 7, 'seeded accounts + test accounts present');
  assert.equal(all.accounts.length, all.total);

  const mktgOnly = shapes.accountList(await api.staffListAccounts(null, 'marketing'), 'staffListAccounts(marketing)');
  assert.ok(mktgOnly.accounts.length >= 1 && mktgOnly.accounts.every((a) => a.role === 'marketing'));

  const searchMinh = shapes.accountList(await api.staffListAccounts('minh.anh'), 'staffListAccounts(q)');
  assert.equal(searchMinh.accounts.length, 1);
  const targetUser = searchMinh.accounts[0]!;

  const detail = shapes.accountDetail(await api.staffAccountDetail(targetUser.id), 'staffAccountDetail');
  assert.equal(detail.account.email, 'minh.anh@example.vn');
  assert.ok(detail.tickets.length >= 1);
  assert.ok(detail.coupons.length >= 1);
  assert.ok(detail.survey !== null);

  // Admin cannot demote themselves
  await rejects(
    () => api.staffUpdateAccount({ userId: meAdmin.id, role: 'buyer' }),
    'cannot_demote_self',
  );

  // Admin can update another user's contact & role
  const updated = shapes.staffUpdateAccount(
    await api.staffUpdateAccount({ userId: targetUser.id, name: 'Nguyễn Minh Anh (VIP)', phone: '0912345999', role: 'door' }),
    'staffUpdateAccount',
  );
  assert.equal(updated.account.name, 'Nguyễn Minh Anh (VIP)');
  assert.equal(updated.account.phone, '0912345999');
  assert.equal(updated.account.role, 'door');
  // Restore buyer role
  await api.staffUpdateAccount({ userId: targetUser.id, role: 'buyer' });
});

await check('admin live-tier ticket grant, edit (rename/move/tier), checked-in guard, and revoke update hall & tier caps', async () => {
  setStandInRole('admin');
  const accounts = await api.staffListAccounts('ngoc.mai');
  const target = accounts.accounts[0]!;
  const tiersBefore = await api.tiers();
  const hallBefore = await api.hall();
  const vipBefore = tiersBefore.find((t) => t.id === 'vip')!;
  const ebBefore = tiersBefore.find((t) => t.id === 'early-bird')!;
  const blockedSeat = hallBefore.seats.find((s) => s.state === 'blocked')!;
  const soldSeat = hallBefore.seats.find((s) => s.state === 'sold')!;
  const freePool = hallBefore.seats.filter((s) => s.state === 'free').map((s) => s.id);
  const seatA = freePool[0]!;
  const seatB = freePool[1]!;

  await rejects(
    () => api.staffGrantTicket({ userId: target.id, tierId: 'vip', seatId: blockedSeat.id }),
    'seat_blocked',
  );
  await rejects(
    () => api.staffGrantTicket({ userId: target.id, tierId: 'vip', seatId: soldSeat.id }),
    'seat_taken',
  );

  const granted = shapes.staffGrantTicket(
    await api.staffGrantTicket({
      userId: target.id,
      tierId: 'vip',
      seatId: seatA,
      holderName: 'Phạm Ngọc Mai',
      priceVnd: 0,
      reason: 'comp',
    }),
    'staffGrantTicket',
  );
  assert.equal(granted.ticket.seatId, seatA);
  assert.equal(granted.ticket.tierId, 'vip');
  assert.equal(granted.ticket.priceVnd, 0);
  assert.equal(granted.ticket.status, 'valid');
  assert.ok(granted.ticket.code && granted.ticket.code.length === 16);

  // Hall seat is now sold and VIP left decremented by 1
  const hallAfterGrant = await api.hall();
  assert.equal(hallAfterGrant.seats.find((s) => s.id === seatA)?.state, 'sold');
  const vipAfterGrant = (await api.tiers()).find((t) => t.id === 'vip')!;
  assert.equal(vipAfterGrant.left, (vipBefore.left ?? 0) - 1);

  // Edit ticket: rename holder, move seatA -> seatB, switch vip -> early-bird
  const edited = shapes.staffUpdateTicket(
    await api.staffUpdateTicket({
      ticketId: granted.ticket.id,
      holderName: 'Ngọc Mai (Guest)',
      seatId: seatB,
      tierId: 'early-bird',
    }),
    'staffUpdateTicket',
  );
  assert.equal(edited.ticket.holderName, 'Ngọc Mai (Guest)');
  assert.equal(edited.ticket.seatId, seatB);
  assert.equal(edited.ticket.tierId, 'early-bird');

  const hallAfterMove = await api.hall();
  assert.equal(hallAfterMove.seats.find((s) => s.id === seatA)?.state, 'free');
  assert.equal(hallAfterMove.seats.find((s) => s.id === seatB)?.state, 'sold');
  const tiersAfterMove = await api.tiers();
  assert.equal(tiersAfterMove.find((t) => t.id === 'vip')!.left, vipBefore.left);
  assert.equal(tiersAfterMove.find((t) => t.id === 'early-bird')!.left, (ebBefore.left ?? 0) - 1);

  // Checked-in ticket cannot be edited (seeded ticket 9003 is already checked in)
  await rejects(
    () => api.staffUpdateTicket({ ticketId: 9003, holderName: 'Nope' }),
    'checked_in',
  );

  // Revoke ticket frees seatB & restores early-bird cap, and second revoke rejects already_cancelled
  await rejects(() => api.staffRevokeTicket(granted.ticket.id, '   '), 'bad_request');
  const revoked = shapes.staffRevokeTicket(
    await api.staffRevokeTicket(granted.ticket.id, 'Comp cancelled by admin'),
    'staffRevokeTicket',
  );
  assert.equal(revoked.ticket.status, 'cancelled');
  assert.equal(revoked.order.status, 'cancelled');
  await rejects(() => api.staffRevokeTicket(granted.ticket.id, 'Again'), 'already_cancelled');

  const hallAfterRevoke = await api.hall();
  assert.equal(hallAfterRevoke.seats.find((s) => s.id === seatB)?.state, 'free');
  assert.equal((await api.tiers()).find((t) => t.id === 'early-bird')!.left, ebBefore.left);
});

await check('admin coupon management: grant, update, and revoke', async () => {
  setStandInRole('admin');
  const target = (await api.staffListAccounts('hoang.nam')).accounts[0]!;

  const granted = shapes.staffManageCoupon(
    await api.staffManageCoupon({
      action: 'grant',
      userId: target.id,
      couponCode: 'VIP-FRIEND-15',
      discountPct: 15,
      discountVnd: null,
      maxUses: 3,
      reason: 'community_partner',
    }),
    'staffManageCoupon(grant)',
  );
  assert.equal(granted.coupon.code, 'VIP-FRIEND-15');
  assert.equal(granted.coupon.discountPct, 15);
  assert.equal(granted.coupon.maxUses, 3);
  assert.equal(granted.coupon.status, 'active');

  const updated = shapes.staffManageCoupon(
    await api.staffManageCoupon({
      action: 'update',
      couponCode: 'VIP-FRIEND-15',
      discountPct: 20,
      maxUses: 5,
    }),
    'staffManageCoupon(update)',
  );
  assert.equal(updated.coupon.discountPct, 20);
  assert.equal(updated.coupon.maxUses, 5);

  const revoked = shapes.staffManageCoupon(
    await api.staffManageCoupon({
      action: 'revoke',
      couponCode: 'VIP-FRIEND-15',
      reason: 'Ended',
    }),
    'staffManageCoupon(revoke)',
  );
  assert.equal(revoked.coupon.status, 'revoked');
});

await check('viral referral rewards: 10% base -> 15% -> 20% -> 25% cap, anonymous rescue credit, self-referral & duplicate blocks', async () => {
  await api.logout();
  await api.register({ email: 'ref.owner@example.vn', password: 'password123' });

  // Before survey: completed=false, 0%
  const before = shapes.surveyReward(await api.mySurveyReward(), 'mySurveyReward(before)');
  assert.equal(before.completed, false);
  assert.equal(before.discountPct, 0);
  assert.equal(before.referralCount, 0);

  // Owner completes survey -> 10% + referralCode assigned
  const ownSub = shapes.submitSurvey(
    await api.submitSurvey({ answers: { coming: 'yes', city: 'hanoi' }, visitorId: 'vid-ref-owner' }),
    'submitSurvey(owner)',
  );
  assert.ok(ownSub.reward);
  assert.equal(ownSub.reward!.completed, true);
  assert.equal(ownSub.reward!.discountPct, 10);
  assert.equal(ownSub.reward!.referralCount, 0);
  const refCode = ownSub.reward!.referralCode!;
  assert.match(refCode, /^[a-z0-9]{4,16}$/);

  // Self-referral attempt is silently ignored
  await api.submitSurvey({
    answers: { coming: 'yes' },
    visitorId: 'vid-ref-owner-2',
    referrerCode: refCode,
  });
  const afterSelf = shapes.surveyReward(await api.mySurveyReward(), 'mySurveyReward(self)');
  assert.equal(afterSelf.referralCount, 0);
  assert.equal(afterSelf.discountPct, 10);

  // Friend 1: anonymous submit with referrerCode -> does NOT credit until signed in & claimed
  await api.logout();
  const anonF1 = shapes.submitSurvey(
    await api.submitSurvey({
      answers: { coming: 'yes', city: 'hanoi' },
      visitorId: 'vid-ref-friend-1',
      referrerCode: refCode,
    }),
    'submitSurvey(friend1 anon)',
  );
  assert.equal(anonF1.coupon, null);
  assert.equal(anonF1.reward, null);

  await api.register({ email: 'ref.friend1@example.vn', password: 'password123' });
  const f1Claim = shapes.claimCoupon(
    await api.claimSurveyCoupon(anonF1.responseId, 'vid-ref-friend-1'),
    'claimSurveyCoupon(friend1)',
  );
  assert.equal(f1Claim.reward?.discountPct, 10);

  // Duplicate submit by Friend 1 with same referrerCode must NOT double-credit owner
  await api.submitSurvey({
    answers: { coming: 'yes' },
    visitorId: 'vid-ref-friend-1-dup',
    referrerCode: refCode,
  });

  await api.logout();
  await api.login({ email: 'ref.owner@example.vn', password: 'password123' });
  const afterF1 = shapes.surveyReward(await api.mySurveyReward(), 'mySurveyReward(after f1)');
  assert.equal(afterF1.referralCount, 1);
  assert.equal(afterF1.discountPct, 15);

  // Friend 2 -> 20%
  await api.logout();
  await api.register({ email: 'ref.friend2@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { coming: 'yes' },
    visitorId: 'vid-ref-friend-2',
    referrerCode: refCode,
  });
  await api.logout();
  await api.login({ email: 'ref.owner@example.vn', password: 'password123' });
  const afterF2 = shapes.surveyReward(await api.mySurveyReward(), 'mySurveyReward(after f2)');
  assert.equal(afterF2.referralCount, 2);
  assert.equal(afterF2.discountPct, 20);

  // Friend 3 -> 25% MAX
  await api.logout();
  await api.register({ email: 'ref.friend3@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { coming: 'yes' },
    visitorId: 'vid-ref-friend-3',
    referrerCode: refCode,
  });

  // Friend 4 -> stays capped at 3 referrals / 25% MAX
  await api.logout();
  await api.register({ email: 'ref.friend4@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { coming: 'yes' },
    visitorId: 'vid-ref-friend-4',
    referrerCode: refCode,
  });

  await api.logout();
  await api.login({ email: 'ref.owner@example.vn', password: 'password123' });
  const afterF4 = shapes.surveyReward(await api.mySurveyReward(), 'mySurveyReward(after f4 cap)');
  assert.equal(afterF4.referralCount, 3);
  assert.equal(afterF4.discountPct, 25);
  assert.equal(afterF4.maxPct, 25);
  const ownerCoupons = await api.myCoupons();
  assert.equal(ownerCoupons[0]?.discountPct, 25);
});

await check('admin staffResetSurvey: clears survey & unused coupon, rolls back incoming referral (15% -> 10%), and allows clean redo', async () => {
  // Fresh referrer + friend pair
  await api.logout();
  const host = await api.register({ email: 'reset.host@example.vn', password: 'password123' });
  const hostSub = await api.submitSurvey({ answers: { coming: 'yes' }, visitorId: 'vid-reset-host' });
  const hostCode = hostSub.reward!.referralCode!;

  await api.logout();
  const friend = await api.register({ email: 'reset.friend@example.vn', password: 'password123' });
  await api.submitSurvey({ answers: { coming: 'yes' }, visitorId: 'vid-reset-friend', referrerCode: hostCode });

  // Non-admin refused
  await rejects(() => api.staffResetSurvey({ userId: friend.id }), 'not_allowed');

  // Verify host bumped to 15% (1/3)
  await api.logout();
  await api.login({ email: 'reset.host@example.vn', password: 'password123' });
  const hostBefore = await api.mySurveyReward();
  assert.equal(hostBefore.discountPct, 15);
  assert.equal(hostBefore.referralCount, 1);

  // Admin resets friend's Wave 2 survey + unused coupon
  await api.logout();
  setStandInRole('admin');
  const resetRes = shapes.staffResetSurvey(
    await api.staffResetSurvey({
      userId: friend.id,
      reason: 'QA redo test',
      revokeCoupon: true,
      clearEarnedReferrals: false,
    }),
    'staffResetSurvey(friend)',
  );
  assert.equal(resetRes.ok, true);
  assert.equal(resetRes.responsesDeleted, 1);
  assert.equal(resetRes.couponCleared, true);
  assert.equal(resetRes.incomingReferralCleared, true);
  assert.equal(resetRes.earnedReferralsCleared, 0);
  assert.equal(resetRes.account.surveyCompleted, false);

  // Host automatically rolled back from 15% -> 10% (0/3)
  await api.logout();
  await api.login({ email: 'reset.host@example.vn', password: 'password123' });
  const hostAfter = await api.mySurveyReward();
  assert.equal(hostAfter.discountPct, 10);
  assert.equal(hostAfter.referralCount, 0);

  // Friend now sees completed=false and can redo Wave 2 cleanly (re-crediting host back to 15%!)
  await api.logout();
  await api.login({ email: 'reset.friend@example.vn', password: 'password123' });
  const friendResetState = await api.mySurveyReward();
  assert.equal(friendResetState.completed, false);
  assert.equal(friendResetState.discountPct, 0);

  const redo = await api.submitSurvey({
    answers: { coming: 'yes', staff_note: 'Second test pass!' },
    visitorId: 'vid-reset-friend-2',
    referrerCode: hostCode,
  });
  assert.equal(redo.reward?.completed, true);
  assert.equal(redo.reward?.discountPct, 10);

  await api.logout();
  await api.login({ email: 'reset.host@example.vn', password: 'password123' });
  const hostReCredited = await api.mySurveyReward();
  assert.equal(hostReCredited.discountPct, 15);
  assert.equal(hostReCredited.referralCount, 1);

  // Also test clearEarnedReferrals=true on host
  await api.logout();
  setStandInRole('admin');
  const hostReset = shapes.staffResetSurvey(
    await api.staffResetSurvey({
      userId: host.id,
      revokeCoupon: false,
      clearEarnedReferrals: true,
    }),
    'staffResetSurvey(host clearEarned)',
  );
  assert.equal(hostReset.earnedReferralsCleared, 1);
  assert.equal(hostReset.couponCleared, false);
});

await check('/r/ referral funnel tracking: dedup, self-click guard, survey submit/rescue, reset cleanup, and ticket attribution', async () => {
  await api.logout();
  const sharer = await api.register({ email: 'funnel.sharer@example.vn', password: 'password123' });
  const sharerSub = await api.submitSurvey({ answers: { coming: 'yes' }, visitorId: 'vid-funnel-sharer' });
  const code = sharerSub.reward!.referralCode!;

  // Self-click while logged in as sharer must NOT record
  const selfClick = shapes.recordReferralEvent(
    await api.recordReferralEvent(code, 'vid-funnel-self', 'visit'),
    'recordReferralEvent(self)',
  );
  assert.equal(selfClick.recorded, false);

  // Unknown code returns recorded: false cleanly
  const unknownClick = shapes.recordReferralEvent(
    await api.recordReferralEvent('nope9999', 'vid-funnel-unknown', 'visit'),
    'recordReferralEvent(unknown)',
  );
  assert.equal(unknownClick.recorded, false);

  // Visitor A: visits + starts + submits anonymously, then registers & rescues coupon, then buys a paid ticket
  await api.logout();
  const vAVisit = shapes.recordReferralEvent(
    await api.recordReferralEvent(code, 'vid-funnel-a', 'visit'),
    'recordReferralEvent(a visit)',
  );
  assert.equal(vAVisit.recorded, true);
  // Duplicate visit from same visitor is deduped
  const vADup = shapes.recordReferralEvent(
    await api.recordReferralEvent(code, 'vid-funnel-a', 'visit'),
    'recordReferralEvent(a visit dup)',
  );
  assert.equal(vADup.recorded, false);

  const vAStart = shapes.recordReferralEvent(
    await api.recordReferralEvent(code, 'vid-funnel-a', 'survey_start'),
    'recordReferralEvent(a start)',
  );
  assert.equal(vAStart.recorded, true);

  const vAAnon = await api.submitSurvey({
    answers: { coming: 'yes', city: 'hanoi' },
    visitorId: 'vid-funnel-a',
    referrerCode: code,
  });

  // Visitor B: anonymous visit + start + complete (never signs up)
  await api.recordReferralEvent(code, 'vid-funnel-b', 'visit');
  await api.recordReferralEvent(code, 'vid-funnel-b', 'survey_start');
  await api.submitSurvey({
    answers: { coming: 'yes', city: 'hanoi' },
    visitorId: 'vid-funnel-b',
    referrerCode: code,
  });

  // Visitor C: visits only (bounces)
  await api.recordReferralEvent(code, 'vid-funnel-c', 'visit');

  // Visitor A signs up, claims anonymous survey (rescues -> auth), and pays for 1 Early Bird ticket
  const buyerA = await api.register({ email: 'funnel.buyera@example.vn', password: 'password123' });
  await api.claimSurveyCoupon(vAAnon.responseId, 'vid-funnel-a');
  const hall = await api.hall();
  const freeSeat = hall.seats.find((s) => s.state === 'free')!;
  const ord = await api.createOrder({
    buyer: { name: 'Buyer A', phone: '0912345678', email: 'funnel.buyera@example.vn' },
    items: [{ tierId: 'early-bird', seatId: freeSeat.id }],
  });
  await api.testPay(ord.code);

  // Verify sharer's funnel row as admin
  await api.logout();
  setStandInRole('admin');
  const stats = shapes.staffReferralStats(await api.staffReferralStats(100), 'staffReferralStats(funnel)');
  const row = stats.referrers.find((r) => r.userId === sharer.id);
  assert.ok(row, 'sharer appears in staffReferralStats');
  assert.equal(row!.referralCode, code);
  assert.equal(row!.metrics.visits, 3);
  assert.equal(row!.metrics.surveyStarts, 2);
  assert.equal(row!.metrics.signups, 1);
  assert.equal(row!.metrics.surveyCompletedAuth, 1);
  assert.equal(row!.metrics.surveyCompletedAnon, 1);
  assert.equal(row!.creditedReferrals, 1);
  assert.equal(row!.discountPct, 15);
  assert.equal(row!.metrics.conversionPct, 66.7);
  assert.equal(row!.metrics.ticketsSold, 1);
  assert.equal(row!.metrics.revenueVnd, 150000);
  assert.ok(row!.lastActivityAt);

  // Resetting buyerA's survey clears their survey_complete & credited boost cleanly
  await api.staffResetSurvey({ userId: buyerA.id, revokeCoupon: true });
  const afterReset = shapes.staffReferralStats(await api.staffReferralStats(100), 'staffReferralStats(after reset)');
  const rowAfter = afterReset.referrers.find((r) => r.userId === sharer.id)!;
  assert.equal(rowAfter.metrics.surveyCompletedAuth, 0);
  assert.equal(rowAfter.creditedReferrals, 0);
});

await check('staffReferralStats role gates (buyer/door 403, marketing/admin 200) & accountSummary.referralMetrics', async () => {
  await api.logout();
  await rejects(() => api.staffReferralStats(), 'login_needed');

  await asLan();
  await rejects(() => api.staffReferralStats(), 'not_allowed');

  await api.logout();
  setStandInRole('door');
  await rejects(() => api.staffReferralStats(), 'not_allowed');

  await api.logout();
  setStandInRole('marketing');
  const mktgStats = shapes.staffReferralStats(await api.staffReferralStats(50), 'staffReferralStats(marketing)');
  assert.ok(mktgStats.totals.activeReferrers >= 4, 'seeded referrers present');
  assert.ok(mktgStats.totals.sharersWithClicks >= 4, 'seeded sharers with clicks present');
  assert.ok(mktgStats.totals.visits >= 30, 'seeded referral visits counted');
  const minhRow = mktgStats.referrers.find((r) => r.referralCode === 'minh27');
  assert.ok(minhRow && minhRow.metrics.visits >= 14 && minhRow.creditedReferrals >= 2);
  assert.ok(minhRow!.metrics.ticketsSold >= 2 && minhRow!.metrics.revenueVnd >= 550000);

  await api.logout();
  setStandInRole('admin');
  const adminStats = shapes.staffReferralStats(await api.staffReferralStats(50), 'staffReferralStats(admin)');
  assert.equal(adminStats.totals.visits, mktgStats.totals.visits);

  const minhList = shapes.accountList(await api.staffListAccounts('minh.anh'), 'staffListAccounts(minh.anh)');
  const minhAcc = minhList.accounts[0]!;
  assert.ok(minhAcc.referralMetrics, 'accountSummary includes referralMetrics');
  assert.equal(minhAcc.referralMetrics!.visits, minhRow!.metrics.visits);

  const minhDetail = shapes.accountDetail(await api.staffAccountDetail(minhAcc.id), 'staffAccountDetail(minh)');
  assert.ok(minhDetail.account.referralMetrics);
  assert.equal(minhDetail.account.referralMetrics!.visits, minhRow!.metrics.visits);
});

await check('survey quality flagging (fast/straight-line/budget/gibberish/dupe-device), filter modes, and staffSetSurveyQuality overrides & role gates', async () => {
  await api.logout();
  // 1. Seeded noise responses appear in flagged/all but are hidden from default clean summary
  setStandInRole('marketing');
  const cleanBefore = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'clean'), 'staffSurveySummary(clean)');
  const flaggedBefore = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'flagged'), 'staffSurveySummary(flagged)');
  const allBefore = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'all'), 'staffSurveySummary(all)');
  assert.ok(cleanBefore.qualityCounts);
  assert.equal(cleanBefore.qualityFilter, 'clean');
  assert.equal(flaggedBefore.qualityFilter, 'flagged');
  assert.equal(allBefore.qualityFilter, 'all');
  assert.ok(flaggedBefore.totalResponses >= 2, '2 seeded noise responses start flagged');
  assert.equal(allBefore.totalResponses, cleanBefore.totalResponses + flaggedBefore.totalResponses);

  // 2. Submit a clean original on device vid-q-dev-1, then a spam/duplicate + budget mismatch + gibberish + all-options mash + too_fast + straight-line set
  await api.logout();
  const legit1 = await api.submitSurvey({
    answers: {
      location: 'hanoi',
      hanoi_area: ['central', 'tay_ho'],
      venue_vibe: 'seated_theater',
      date_fit: ['2027-04-11'],
      time_slot: 'evening',
      group_size: 'pair',
      price_comfort: '250k',
      purchase_intent: 'first_week',
      gift_bundle_budget: '400k_600k',
      staff_note: 'Rất mong chờ đêm nhạc ở Hà Nội!',
    },
    visitorId: 'vid-q-dev-1',
    telemetry: { durationMs: 28_500, questionMs: { location: 3500, hanoi_area: 4000, purchase_intent: 2200 }, fastCount: 0, nudgeShownCount: 0 },
  });

  const dupeSpam = await api.submitSurvey({
    answers: {
      location: 'hanoi',
      hanoi_area: ['tay_ho'],
      venue_vibe: 'seated_theater',
      date_fit: ['2027-04-03', '2027-04-04', '2027-04-10', '2027-04-11'],
      time_slot: 'afternoon',
      group_size: 'solo',
      price_comfort: '150k',
      purchase_intent: 'first_week',
      gift_bundle_budget: '1200k_1500k',
      merch_interest: ['tshirt', 'lightstick', 'charm', 'postcard', 'tote'],
      staff_note: 'asdfghjkl',
    },
    visitorId: 'vid-q-dev-1',
    telemetry: { durationMs: 3900, questionMs: { location: 400 }, fastCount: 5, nudgeShownCount: 1 },
  });

  const straightLineSpam = await api.submitSurvey({
    answers: {
      location: 'hanoi',
      hanoi_area: ['tay_ho'],
      venue_vibe: 'seated_theater',
      date_fit: ['2027-04-03'],
      time_slot: 'afternoon',
      group_size: 'solo',
      price_comfort: '150k',
      purchase_intent: 'first_week',
      gift_bundle_budget: 'standard_only',
    },
    visitorId: 'vid-q-straight-1',
    telemetry: { durationMs: 4100, questionMs: { location: 500 }, fastCount: 5, nudgeShownCount: 1 },
  });

  // Role gates on staffSetSurveyQuality: anon 401, buyer 403, door 403
  await rejects(() => api.staffSetSurveyQuality(dupeSpam.responseId, 'clean'), 'login_needed');
  await asLan();
  await rejects(() => api.staffSetSurveyQuality(dupeSpam.responseId, 'clean'), 'not_allowed');
  await api.logout();
  setStandInRole('door');
  await rejects(() => api.staffSetSurveyQuality(dupeSpam.responseId, 'clean'), 'not_allowed');

  // Marketing inspects flagged rows and verifies exact flags
  await api.logout();
  setStandInRole('marketing');
  const cleanMid = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'clean'), 'staffSurveySummary(clean mid)');
  const flaggedMid = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'flagged'), 'staffSurveySummary(flagged mid)');
  assert.ok(cleanMid.recent.some((r) => r.id === legit1.responseId), 'first response on device stays clean');
  assert.ok(!cleanMid.recent.some((r) => r.id === dupeSpam.responseId), 'flagged spam hidden from clean view');

  const spamRow = flaggedMid.recent.find((r) => r.id === dupeSpam.responseId);
  assert.ok(spamRow, 'dupeSpam visible in flagged view');
  assert.ok(spamRow!.qualityFlags?.includes('duplicate_device'));
  assert.ok(spamRow!.qualityFlags?.includes('too_fast'));
  assert.ok(spamRow!.qualityFlags?.includes('all_options_mash'));
  assert.ok(spamRow!.qualityFlags?.includes('budget_mismatch'));
  assert.ok(spamRow!.qualityFlags?.includes('gibberish_text'));
  assert.equal(spamRow!.deviceResponseCount, 2);

  const straightRow = flaggedMid.recent.find((r) => r.id === straightLineSpam.responseId);
  assert.ok(straightRow?.qualityFlags?.includes('straight_line'));
  assert.ok(straightRow?.qualityFlags?.includes('too_fast'));

  // Marketing overrides dupeSpam -> clean, then admin resets override -> null (auto)
  const kept = shapes.staffSetSurveyQuality(
    await api.staffSetSurveyQuality(dupeSpam.responseId, 'clean'),
    'staffSetSurveyQuality(clean)',
  );
  assert.equal(kept.qualityStatus, 'clean');
  assert.equal(kept.qualityAutoStatus, 'flagged');
  assert.equal(kept.qualityOverride, 'clean');

  const cleanAfterKeep = await api.staffSurveySummary('wave2', 'clean');
  assert.ok(cleanAfterKeep.recent.some((r) => r.id === dupeSpam.responseId));

  setStandInRole('admin');
  const autoRestored = shapes.staffSetSurveyQuality(
    await api.staffSetSurveyQuality(dupeSpam.responseId, null),
    'staffSetSurveyQuality(auto)',
  );
  assert.equal(autoRestored.qualityStatus, 'flagged');
  assert.equal(autoRestored.qualityOverride, null);
});

await check('same-device referral anti-farming blocks alt accounts on referrer/used device while allowing fresh-device friend & anon rescue', async () => {
  await api.logout();
  await api.register({ email: 'farm.host@example.vn', password: 'password123' });
  const hostSub = await api.submitSurvey({
    answers: { location: 'hanoi', price_comfort: '250k_350k' },
    visitorId: 'vid-farm-host-device',
  });
  const refCode = hostSub.reward!.referralCode!;

  // 1. Alt account on the referrer's exact same device (vid-farm-host-device) -> 0 referral boost!
  await api.logout();
  await api.register({ email: 'farm.alt1@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { location: 'hanoi', price_comfort: '250k_350k' },
    visitorId: 'vid-farm-host-device',
    referrerCode: refCode,
  });

  await api.logout();
  await api.login({ email: 'farm.host@example.vn', password: 'password123' });
  const afterSameAsHost = await api.mySurveyReward();
  assert.equal(afterSameAsHost.referralCount, 0, 'alt on host device must NOT credit referrer');
  assert.equal(afterSameAsHost.discountPct, 10);

  // 2. Real friend #1 submits anonymously on their own fresh device, then registers & rescues -> +5% (15%)!
  await api.logout();
  const friendAnon = await api.submitSurvey({
    answers: { location: 'travel', price_comfort: '200k_250k' },
    visitorId: 'vid-farm-friend-device',
    referrerCode: refCode,
  });
  await api.register({ email: 'farm.friend1@example.vn', password: 'password123' });
  await api.claimSurveyCoupon(friendAnon.responseId, 'vid-farm-friend-device');

  await api.logout();
  await api.login({ email: 'farm.host@example.vn', password: 'password123' });
  const afterFriend1 = await api.mySurveyReward();
  assert.equal(afterFriend1.referralCount, 1, 'anon-to-login rescue on fresh device grants +5%');
  assert.equal(afterFriend1.discountPct, 15);

  // 3. 2nd alt account on friend #1's already-used device (vid-farm-friend-device) -> blocked (stays 1 / 15%)!
  await api.logout();
  await api.register({ email: 'farm.alt2@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { location: 'hanoi', price_comfort: '250k_350k' },
    visitorId: 'vid-farm-friend-device',
    referrerCode: refCode,
  });

  await api.logout();
  await api.login({ email: 'farm.host@example.vn', password: 'password123' });
  const afterSharedDeviceAlt = await api.mySurveyReward();
  assert.equal(afterSharedDeviceAlt.referralCount, 1, '2nd account on already-used device must NOT farm referral');
  assert.equal(afterSharedDeviceAlt.discountPct, 15);

  // 4. Legit friend #2 on another fresh device -> grants +5% (2 / 20%)!
  await api.logout();
  await api.register({ email: 'farm.friend2@example.vn', password: 'password123' });
  await api.submitSurvey({
    answers: { location: 'hanoi', price_comfort: '350k_450k' },
    visitorId: 'vid-farm-friend2-device',
    referrerCode: refCode,
  });

  await api.logout();
  await api.login({ email: 'farm.host@example.vn', password: 'password123' });
  const afterFriend2 = await api.mySurveyReward();
  assert.equal(afterFriend2.referralCount, 2, 'fresh-device friend grants +5%');
  assert.equal(afterFriend2.discountPct, 20);
});

await check('coupon mix uses issued counts and rounds each deduction before averaging', async () => {
  const { couponMix } = await import('../src/staff/projection/model/couponMix.ts');
  const { defaultDraftConfig } = await import('../src/staff/projection/model/priors.ts');
  const prices = { ...defaultDraftConfig().prices, ebK: 190, standardK: 800 };
  const distribution = {
    total: 4,
    avgDiscountPct: 13.75,
    byPct: [{ pct: 10, count: 3, redeemedCount: 1 }, { pct: 25, count: 1, redeemedCount: 0 }],
  };
  const mix = couponMix(distribution, prices);
  assert.equal(mix?.early, (171_000 * 3 + 142_000) / 4);
  assert.equal(mix?.standard, (720_000 * 3 + 650_000) / 4);
  assert.equal(couponMix({ ...distribution, total: 5 }, prices), null);
  assert.equal(couponMix({ ...distribution, total: 0, byPct: [] }, prices), null);
});

await check('daily receipts are admin-only, keep bank dates and never replace missing money with face value', async () => {
  const { matchedHistory } = await import('../src/staff/projection/calib/receipts.ts');
  for (const role of ['door', 'marketing'] as const) {
    setStandInRole(role);
    await rejects(() => api.staffProjectionReceipts(), 'not_allowed');
  }
  setStandInRole('admin');
  const preview = shapes.projectionReceipts(await api.staffProjectionReceipts(), 'staffProjectionReceipts');
  assert.deepEqual(preview, { preview: true, byDay: [] });
  const start = '2027-01-16';
  const cutoff = '2027-01-20';
  const unavailable = { salesOpen: false, actual: [] };
  assert.deepEqual(matchedHistory(null, start, cutoff, 10), unavailable);
  assert.deepEqual(matchedHistory(preview, start, cutoff, 10), unavailable);
  assert.deepEqual(matchedHistory({ preview: false, byDay: [] }, start, cutoff, 10), unavailable);
  const receipt = { day: '2027-01-17', matchedVnd: 332_000, paidTickets: 0 };
  const feed = shapes.projectionReceipts({
    preview: false,
    byDay: [{ day: cutoff, matchedVnd: 123_000, paidTickets: 1 }, receipt, { day: '2027-01-18', matchedVnd: 0, paidTickets: 2 }],
  }, 'staffProjectionReceipts');
  const snapshot = matchedHistory(feed, start, cutoff, 10);
  assert.deepEqual(snapshot.actual, [
    { day: 0, cumTickets: 0, cumCashVnd: 0 },
    { day: 1, cumTickets: 0, cumCashVnd: 332_000 },
    { day: 2, cumTickets: 2, cumCashVnd: 332_000 },
    { day: 3, cumTickets: 2, cumCashVnd: 332_000 },
  ]);
  assert.deepEqual(matchedHistory(feed, '2027-01-18', cutoff, 1), unavailable);
  assert.deepEqual(matchedHistory(feed, start, cutoff, 10), snapshot);
  assert.equal(matchedHistory({ preview: false, byDay: [receipt] }, start, cutoff, 10).actual.at(-1)?.cumCashVnd, 332_000);
  assert.deepEqual(matchedHistory({ preview: false, byDay: [receipt, receipt] }, start, cutoff, 10), unavailable);
  assert.throws(() => shapes.projectionReceipts({ preview: false, byDay: [{ day: start }] }, 'staffProjectionReceipts'));
});

await check('projection simulator RPCs enforce admin/marketing RBAC, shape checks, and snapshot lifecycle', async () => {
  setStandInRole('door');
  await rejects(() => api.staffProjectionInputs(), 'not_allowed');
  await rejects(() => api.staffGetProjectionConfig(), 'not_allowed');

  setStandInRole('marketing');
  const inputs = shapes.projectionInputs(await api.staffProjectionInputs(), 'staffProjectionInputs');
  assert.equal(inputs.referrals.cleanDistinctIpCredits, 26);
  assert.equal(inputs.pinnedSurveys.length, 210);
  await rejects(() => api.staffSaveProjectionConfig('default', { version: 1 }), 'not_allowed');

  const snap = shapes.projectionSnapshot(
    await api.staffSaveProjectionSnapshot({
      label: 'Baseline test',
      scenario: 'likely',
      priorPreset: 'blended',
      seed: 42,
      payload: { launchDate: '2027-01-09', p10: [10], p50: [20], p90: [30] },
    }),
    'staffSaveProjectionSnapshot',
  );
  assert.equal(snap.label, 'Baseline test');
  await rejects(() => api.staffDeleteProjectionSnapshot(snap.id), 'not_allowed');

  setStandInRole('admin');
  const savedCfg = shapes.projectionConfigRow(
    await api.staffSaveProjectionConfig('default', { version: 1, venue: 'hub' }),
    'staffSaveProjectionConfig',
  );
  assert.equal(savedCfg.key, 'default');
  assert.ok(!savedCfg.updatedByLabel?.includes('@'));
  const loadedCfg = shapes.projectionConfig(await api.staffGetProjectionConfig('default'), 'staffGetProjectionConfig');
  assert.equal(loadedCfg?.config.venue, 'hub');
  const del = shapes.deleteProjectionSnapshot(await api.staffDeleteProjectionSnapshot(snap.id), 'staffDeleteProjectionSnapshot');
  assert.equal(del.deleted, true);
});

await check('staffSurveySummary exposes referrerCode, inviter email, and credit/block reasons', async () => {
  setStandInRole('marketing');
  const all = shapes.staffSurveySummary(await api.staffSurveySummary('wave2', 'all'), 'staffSurveySummary(all)');
  assert.ok(all.recent.some((r) => r.referrerCode && r.referralCreditStatus === 'credited' && r.referrerEmail));
  assert.ok(all.recent.some((r) => r.referrerCode && r.referralCreditStatus === 'same_device'));
});

await check('Phase 2 standing checkout: quantity items without seatId, 1-ticket Wave 2 coupon on highest ticket, rollback on cancel', async () => {
  await api.register({ email: 'standing-fan@example.vn', password: 'longenough' });
  const sub = await api.submitSurvey({
    answers: { location: 'hanoi', price_comfort: '250k' },
    visitorId: 'vis-standing-check-1',
  });
  assert.ok(sub.coupon);

  const held = shapes.order(
    {
      order: await api.createOrder({
        buyer: { name: 'Standing Fan', phone: '0912345678', email: 'standing-fan@example.vn' },
        items: [{ tierId: 'early-bird', quantity: 2 }, { tierId: 'vip', quantity: 1 }],
      }),
    },
    'createOrder(standing)',
  ).order;
  assert.equal(held.standing, true);
  assert.equal(held.tickets.length, 3);
  assert.equal(held.subtotalVnd, 700000);
  // 10% on single highest-priced ticket (VIP 400k = 40k), NOT all 3 tickets!
  assert.equal(held.couponCode, sub.coupon.code);
  assert.equal(held.couponDiscountVnd, 40000);
  assert.equal(held.totalVnd, 660000);

  // Cancel restores the Wave 2 coupon to active
  await api.cancelOrder(held.code);
  const restored = (await api.myCoupons()).find((c) => c.code === sub.coupon!.code);
  assert.equal(restored?.status, 'active');
  assert.equal(restored?.eligibleNow, true);
});

console.log(`All ${step} checks passed.`);
