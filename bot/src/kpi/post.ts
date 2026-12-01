// One KPI post: the chart picture, the headline (tickets still to sell today), one summary line,
// and one line from the team's file.
import { fmtVnd, pickLine, STATUS_SECTION, WORDS } from '../copy.ts';
import type { Plan } from '../plan.ts';
import type { Lang } from '../settings.ts';
import type { Snapshot } from '../sources/types.ts';
import { buildChartSvg } from './chart.ts';
import { computeKpi, type Kpi } from './compute.ts';
import { renderPng } from './render.ts';

export interface KpiPost {
  kpi: Kpi;
  text: string;
  svg: string;
  png: Buffer;
}

/** `forPreview` keeps "[copy needed]" visible; a real post leaves the joke line out until one is written. */
export function buildKpiPost(plan: Plan, snap: Snapshot, lang: Lang, forPreview: boolean): KpiPost {
  const kpi = computeKpi(plan, snap);
  const w = WORDS[lang];
  const summary = w.postLine({
    sold: kpi.sold,
    capacity: kpi.capacity,
    left: kpi.left,
    daysLeft: kpi.daysLeft,
    perDayNeeded: kpi.perDayNeeded,
    vsTarget: kpi.vsTarget,
    status: kpi.status,
    profit: fmtVnd(kpi.profitVnd, lang, true),
    profitPositive: kpi.profitVnd >= 0,
  });
  const joke = pickLine(
    STATUS_SECTION[kpi.status],
    {
      sold: kpi.sold,
      left: kpi.left,
      days: kpi.daysLeft,
      perDay: kpi.perDayNeeded,
      short: Math.max(0, -kpi.vsTarget),
      ahead: Math.max(0, kpi.vsTarget),
    },
    forPreview,
  );
  const headline = kpi.status === 'notOpen' || kpi.status === 'over' ? null : w.postHeadline(kpi.today.leftToday);
  const text = [headline, summary, joke].filter(Boolean).join('\n');
  const svg = buildChartSvg(plan, kpi, lang);
  return { kpi, text, svg, png: renderPng(svg) };
}
