import assert from 'node:assert/strict';
import type { StaffSurveySummary, SurveyRecentItem } from '../src/api/types.ts';
import { SURVEY_QUESTIONS } from '../src/survey/questions.ts';
import { ApiError } from '../src/api/errors.ts';
import { accessDenied, dateFit, intentSignals, percentage, salesSignal, tallyChoices } from '../src/staff/insights/wave2.ts';

assert.equal(accessDenied(new ApiError(400, 'not_allowed', 'denied')), true);
assert.equal(accessDenied(new ApiError(400, 'login_needed', 'signed out')), true);
assert.equal(accessDenied(new ApiError(401, 'bad_response', 'unauthorized')), true);
assert.equal(accessDenied(new ApiError(403, 'bad_response', 'forbidden')), true);
assert.equal(accessDenied(new ApiError(0, 'network', 'offline')), false);
assert.equal(accessDenied(new ApiError(503, 'bad_response', 'unavailable')), false);
assert.equal(accessDenied(new Error('timeout')), false);

const question = (id: string) => {
  const found = SURVEY_QUESTIONS.find((item) => item.id === id);
  assert.ok(found?.options);
  return { ...found, options: found.options };
};
const dateQuestion = question('date_fit');
const dates = dateQuestion.options.map((option) => option.value);
const [first, second, third] = dates;
assert.ok(first && second && third);

function row(location: string, picks: unknown, intent = 'first_week'): SurveyRecentItem {
  return {
    id: 'synthetic',
    createdAt: '2026-12-10T01:00:00Z',
    authenticated: false, linkCode: null, couponCode: null,
    qualityStatus: 'clean',
    answers: { location, purchase_intent: intent, date_fit: picks },
  };
}

function snapshot(recent: SurveyRecentItem[], totalResponses = recent.length): StaffSurveySummary {
  return {
    version: 'wave2', qualityFilter: 'clean', totalResponses,
    signedUpResponses: 0, anonymousResponses: totalResponses, couponsIssued: totalResponses + 2,
    byDay: [], recent,
  };
}

const summary = snapshot([
  row('hanoi', [first, first, second]),
  row('travel', first),
  row('unsure', [second, second, 'invalid']),
  row('remote', [first]),
  row('unknown', [first]),
  row('hanoi', [null, 'invalid']),
  row('travel', [third], 'depends'),
  row('hanoi', [third], 'unrecognized'),
]);
const fit = dateFit(summary, dates);
assert.equal(fit.early, 4);
assert.equal(fit.answered, 3);
assert.deepEqual(fit.options.slice(0, 3), [
  { date: first, available: 2, only: 1, unsure: 0 },
  { date: second, available: 2, only: 1, unsure: 1 },
  { date: third, available: 0, only: 0, unsure: 0 },
]);
const totals = intentSignals(summary);
assert.deepEqual(totals, {
  size: 8, hanoi: 3, travel: 2, unsure: 1, remote: 1, eligible: 6,
  firstWeek: 4, later: 0, depends: 1, browsing: 0, answered: 5,
});
assert.equal(percentage(4, 5), '80.0%');
assert.equal(percentage(0, 0), '—');
assert.equal(percentage(0, 7), '0.0%');

const choices = tallyChoices(summary.recent, dateQuestion, new Set(dates));
assert.equal(choices.answeredCount, 5);
assert.equal(choices.counts.get(first), 2);
assert.equal(choices.counts.get(second), 2);
assert.equal(choices.counts.has('invalid'), false);
const intent = question('purchase_intent');
const valid = new Set(intent.options.map((option) => option.value));
assert.equal(tallyChoices(summary.recent, intent, valid).answeredCount, 5);

const overrides = snapshot([
  { ...row('hanoi', first), qualityOverride: 'flagged' },
  { ...row('travel', second), qualityStatus: 'flagged', qualityOverride: 'clean' },
  { ...row('travel', third), qualityStatus: 'flagged' },
]);
assert.equal(dateFit(overrides, dates).answered, 1);
assert.equal(intentSignals(overrides)?.travel, 1);
for (const qualityFilter of ['all', 'flagged'] as const) {
  assert.equal(intentSignals({ ...summary, qualityFilter }), null);
  assert.equal(dateFit({ ...summary, qualityFilter }, dates).early, 0);
}

const capped = snapshot(Array.from({ length: 500 }, () => row('hanoi', first)), 900);
const rollup = {
  clean: 900,
  cleanCounts: {
    location: { hanoi: 600, travel: 100, unsure: 100, remote: 100 },
    purchase_intent: { first_week: 550, closer_to_date: 50, just_looking: 100 },
    date_fit: { [second]: 400 },
  },
};
assert.equal(intentSignals(capped, rollup)?.size, 900);
assert.equal(intentSignals(capped, rollup)?.answered, 700);
assert.equal(intentSignals(capped, rollup)?.firstWeek, 550);
assert.equal(intentSignals(capped)?.size, 500);
assert.equal(intentSignals(capped, { ...rollup, clean: 901 })?.size, 500);
assert.equal(intentSignals(capped, { ...rollup, cleanCounts: {} })?.size, 500);
assert.equal(dateFit(capped, dates).answered, 500);
assert.equal(dateFit(capped, dates).options[1]?.available, 0);
assert.equal(dateFit(snapshot([]), dates).answered, 0);

const orders = { paidCount: 5, paidTickets: 8 };
assert.deepEqual(salesSignal(true, false, orders), { mode: 'fixture' });
assert.deepEqual(salesSignal(false, true, orders), { mode: 'preview' });
assert.deepEqual(salesSignal(false, null, orders), { mode: 'unavailable' });
assert.deepEqual(salesSignal(false, false), { mode: 'unavailable' });
assert.deepEqual(salesSignal(false, false, orders), { mode: 'live', paidOrders: 5, validTickets: 8 });
assert.deepEqual(salesSignal(false, false, { paidCount: 0, paidTickets: 0 }), { mode: 'live', paidOrders: 0, validTickets: 0 });
console.log('Staff insights: passed access, branch, date overlap, quality, coverage, denominator and ticket-mode checks.');
