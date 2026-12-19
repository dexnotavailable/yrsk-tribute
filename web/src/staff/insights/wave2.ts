import type { ProjectionInputs, StaffSurveySummary, SurveyRecentItem } from '../../api/types';
import type { SurveyQuestion } from '../../survey/questions';

export function accessDenied(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return ('code' in error && (error.code === 'not_allowed' || error.code === 'login_needed'))
    || ('status' in error && (error.status === 401 || error.status === 403));
}

const local = (location: unknown) => location === 'hanoi' || location === 'travel';
const eligible = (location: unknown) => local(location) || location === 'unsure';

function cleanRows(summary: StaffSurveySummary) {
  if (summary.qualityFilter !== 'clean') return [];
  return summary.recent.filter((row) =>
    (row.qualityOverride ?? row.qualityStatus ?? row.qualityAutoStatus ?? 'clean') === 'clean',
  );
}

function selections(value: unknown, multiple: boolean, allowed: ReadonlySet<string>) {
  const values = multiple && Array.isArray(value) ? value : [value];
  return new Set(values.filter((entry): entry is string => typeof entry === 'string' && allowed.has(entry)));
}

export function tallyChoices(rows: SurveyRecentItem[], question: SurveyQuestion, allowed: ReadonlySet<string>) {
  const counts = new Map<string, number>();
  let answeredCount = 0;
  for (const { answers } of rows) {
    const location = answers.location;
    if (question.showIf && (typeof location !== 'string' || (!eligible(location) && location !== 'remote')
      || !question.showIf({ location }))) continue;
    const picks = selections(answers[question.id], question.kind === 'multi', allowed);
    if (!picks.size) continue;
    answeredCount++;
    for (const pick of picks) counts.set(pick, (counts.get(pick) ?? 0) + 1);
  }
  return { counts, answeredCount };
}

export function dateFit(summary: StaffSurveySummary, dates: readonly string[]) {
  const allowed = new Set(dates);
  const options = dates.map((date) => ({ date, available: 0, only: 0, unsure: 0 }));
  let early = 0;
  let answered = 0;
  for (const { answers } of cleanRows(summary)) {
    if (!eligible(answers.location) || answers.purchase_intent !== 'first_week') continue;
    early++;
    const picks = selections(answers.date_fit, true, allowed);
    if (!picks.size) continue;
    answered++;
    for (const option of options) {
      if (!picks.has(option.date)) continue;
      option.available++;
      if (picks.size === 1) option.only++;
      if (answers.location === 'unsure') option.unsure++;
    }
  }
  return { early, answered, options };
}

type Counts = Record<string, number>;

function summarize(location: Counts, intent: Counts, size: number) {
  const hanoi = location.hanoi ?? 0;
  const travel = location.travel ?? 0;
  const unsure = location.unsure ?? 0;
  const remote = location.remote ?? 0;
  const firstWeek = intent.first_week ?? 0;
  const later = intent.closer_to_date ?? 0;
  const depends = intent.depends ?? 0;
  const browsing = intent.just_looking ?? 0;
  return {
    size, hanoi, travel, unsure, remote, eligible: hanoi + travel + unsure,
    firstWeek, later, depends, browsing, answered: firstWeek + later + depends + browsing,
  };
}

type Rollup = Pick<ProjectionInputs['survey'], 'clean' | 'cleanCounts'>;

export function intentSignals(summary: StaffSurveySummary, rollup?: Rollup) {
  if (summary.qualityFilter !== 'clean') return null;
  const location = rollup?.cleanCounts.location;
  const intent = rollup?.cleanCounts.purchase_intent;
  if (rollup && rollup.clean === summary.totalResponses && location && intent) {
    const totals = summarize(location, intent, rollup.clean);
    if (totals.eligible + totals.remote === totals.size && totals.answered <= totals.eligible) return totals;
  }
  const rows = cleanRows(summary);
  const locations: Counts = {};
  const intents: Counts = {};
  for (const { answers } of rows) {
    const { location, purchase_intent: choice } = answers;
    if (typeof location !== 'string' || (!eligible(location) && location !== 'remote')) continue;
    locations[location] = (locations[location] ?? 0) + 1;
    if (eligible(location) && typeof choice === 'string' && ['first_week', 'closer_to_date', 'depends', 'just_looking'].includes(choice)) {
      intents[choice] = (intents[choice] ?? 0) + 1;
    }
  }
  return summarize(locations, intents, rows.length);
}

export function salesSignal(standIn: boolean, preview: boolean | null, orders?: Pick<ProjectionInputs['orders'], 'paidCount' | 'paidTickets'>) {
  if (standIn) return { mode: 'fixture' } as const;
  if (preview) return { mode: 'preview' } as const;
  if (preview !== false || !orders) return { mode: 'unavailable' } as const;
  return { mode: 'live', paidOrders: orders.paidCount, validTickets: orders.paidTickets } as const;
}

export function percentage(count: number, total: number) {
  return total > 0 ? `${((count / total) * 100).toFixed(1)}%` : '—';
}
