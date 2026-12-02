// npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeKpi } from './kpi/compute.ts';
import { loadPlan, nextTicketPrice, targetAt } from './plan.ts';
import { isQuiet, nextSlot, type ScheduleRule } from './schedule.ts';
import { pickLine } from './copy.ts';
import { newTicketNumbers, SalePinger } from './salePing.ts';
import { WORDS } from './copy.ts';
import type { Stats } from './sources/types.ts';

const rule: ScheduleRule = { everyHours: 5, quietStart: 0, quietEnd: 7 * 60 };
const vn = (s: string) => new Date(`${s}+07:00`);

test('timer posts at 07, 12, 17, 22 Vietnam time and never in quiet hours', () => {
  assert.equal(nextSlot(vn('2027-03-10T06:59:00'), rule).toISOString(), vn('2027-03-10T07:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-10T07:00:00'), rule).toISOString(), vn('2027-03-10T12:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-10T17:30:00'), rule).toISOString(), vn('2027-03-10T22:00:00').toISOString());
  // 22:00 + 5h = 03:00, which is quiet, so the next one is 07:00 the next day.
  assert.equal(nextSlot(vn('2027-03-10T22:00:00'), rule).toISOString(), vn('2027-03-11T07:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-11T01:00:00'), rule).toISOString(), vn('2027-03-11T07:00:00').toISOString());
});

test('quiet hours are 00:00 up to 07:00, and can wrap past midnight', () => {
  assert.equal(isQuiet(vn('2027-03-10T00:00:00'), rule), true);
  assert.equal(isQuiet(vn('2027-03-10T06:59:00'), rule), true);
  assert.equal(isQuiet(vn('2027-03-10T07:00:00'), rule), false);
  assert.equal(isQuiet(vn('2027-03-10T23:59:00'), rule), false);
  const late: ScheduleRule = { everyHours: 5, quietStart: 23 * 60, quietEnd: 8 * 60 };
  assert.equal(isQuiet(vn('2027-03-10T23:30:00'), late), true);
  assert.equal(isQuiet(vn('2027-03-10T07:30:00'), late), true);
  assert.equal(isQuiet(vn('2027-03-10T12:00:00'), late), false);
});

test('price ladder: 100 Early Bird, then 200k, then 250k from 29 March', () => {
  const plan = loadPlan();
  const feb = Date.parse('2027-02-20T12:00:00+07:00');
  const apr = Date.parse('2027-04-02T12:00:00+07:00');
  assert.equal(nextTicketPrice(plan, 0, feb), 150000);
  assert.equal(nextTicketPrice(plan, 99, feb), 150000);
  assert.equal(nextTicketPrice(plan, 100, feb), 200000);
  assert.equal(nextTicketPrice(plan, 100, apr), 250000);
  assert.equal(targetAt(plan, Date.parse(plan.show.doorsAt)), plan.capacity);
});

function stats(byDay: { date: string; sold: number; moneyVnd: number }[], earlyBird: number): Stats {
  return {
    seatsTotal: 400,
    targetTickets: 400,
    ticketsSold: byDay.reduce((s, d) => s + d.sold, 0),
    moneyInVnd: byDay.reduce((s, d) => s + d.moneyVnd, 0),
    byTier: [{ id: 'early-bird', sold: earlyBird, moneyVnd: earlyBird * 150000 }],
    byDay,
  };
}

test('KPI numbers: left, days, a day needed, today, break-even, profit', () => {
  const plan = loadPlan();
  const byDay = [
    { date: '2027-02-09', sold: 100, moneyVnd: 15_000_000 },
    { date: '2027-03-09', sold: 18, moneyVnd: 3_600_000 },
    { date: '2027-03-10', sold: 2, moneyVnd: 400_000 },
  ];
  const k = computeKpi(plan, { now: vn('2027-03-10T12:00:00'), stats: stats(byDay, 100), kind: 'fixture' });
  assert.equal(k.sold, 120);
  assert.equal(k.left, 280);
  assert.equal(k.daysLeft, 32); // 32.25 days to doors at 18:00 on 11 April
  assert.equal(k.perDayNeeded, Math.ceil(280 / 32.25));
  // Today's quota is set at midnight: 282 left over 32.75 days = 9. Two sold since, so 7 to go.
  assert.deepEqual(k.today, { quota: 9, soldToday: 2, leftToday: 7, hoursLeft: 12 });
  // The last 7 full days are 3 to 9 March: 18 tickets.
  assert.equal(k.perDayRecent, 18 / 7);
  assert.equal(k.moneyInVnd, 19_000_000);
  assert.equal(k.profitVnd, -31_000_000);
  // 31M left to cover at 200k a ticket = 155 more tickets.
  assert.deepEqual(k.breakEven, { tickets: 275, reached: false, reachedOn: null, stillNeeded: 155 });
  assert.equal(k.status, 'badlyBehind');
});

test('break-even reached: placed on the day the money passed the cost', () => {
  const plan = loadPlan();
  const byDay = [
    { date: '2027-02-09', sold: 200, moneyVnd: 34_000_000 },
    { date: '2027-03-01', sold: 100, moneyVnd: 20_000_000 },
  ];
  const k = computeKpi(plan, { now: vn('2027-03-10T12:00:00'), stats: stats(byDay, 100), kind: 'fixture' });
  // 16M short after day one; at 200k a ticket that is the 80th ticket of 1 March: ticket 280.
  assert.deepEqual(k.breakEven, { tickets: 280, reached: true, reachedOn: '2027-03-01', stillNeeded: 0 });
  assert.equal(k.profitVnd, 4_000_000);
});

test('"[copy needed]" shows in previews and is never posted for real', () => {
  assert.equal(pickLine('behind', {}, true), '[copy needed]');
  assert.equal(pickLine('behind', {}, false), null);
});

test('sale ping: one line per ticket, quiet-hour tickets rolled into one line', () => {
  const lines: string[] = [];
  const p = new SalePinger(400, WORDS.vi, (l) => lines.push(l));
  p.handle(newTicketNumbers(123, 124), false);
  p.handle(newTicketNumbers(124, 127), true);
  assert.deepEqual(lines, ['vé #124 — còn 276']);
  p.flushHeld();
  assert.deepEqual(lines, ['vé #124 — còn 276', 'đêm qua: 3 vé (#125–#127) — còn 273']);
});

test('the bot may post only in the two channels Dex named', async () => {
  const { loadChannelRules, isAllowed, assertAllowed } = await import('./channels.ts');
  const rules = loadChannelRules();
  assert.deepEqual(rules.allowed.map((c) => c.name).sort(), ['general', 'thông-báo']);
  assert.equal(isAllowed(rules, '1576959648534106182'), true); // #general
  assert.equal(isAllowed(rules, '1576939624599658617'), true); // #thông-báo
  assert.equal(isAllowed(rules, '1576939846365085838'), false); // #bot
  assert.equal(isAllowed(rules, null), false);
  assert.throws(() => assertAllowed(rules, '1577195668127227904', 'KPI post'), /not one the bot may post in/); // #finance
});

test('nothing runs on its own by default: posting, timer and sale ping are off', async () => {
  const { loadSettings } = await import('./settings.ts');
  for (const k of ['POSTING', 'KPI_TIMER', 'SALE_PING']) delete process.env[k];
  const s = loadSettings();
  assert.equal(s.posting, false);
  assert.equal(s.kpiTimer, false);
  assert.equal(s.salePing, false);
});
