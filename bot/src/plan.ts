// The plan the chart measures against: bot/config/plan.json.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface PriceStep { name: string; tierId: string; priceVnd: number; firstTickets?: number; from?: string }
export interface TargetPoint { at: string; sold: number; why?: string }

export interface Plan {
  show: { name: string; doorsAt: string };
  salesOpenAt: string;
  capacity: number;
  totalCostVnd: number;
  priceSteps: PriceStep[];
  vip: { tierId: string; priceVnd: number; packs: number; from?: string };
  target: TargetPoint[];
  status: { toleranceTickets: number; tolerancePercent: number; badlyBehindBelowPercentOfTarget: number };
}

export const PLAN_PATH = fileURLToPath(new URL('../config/plan.json', import.meta.url));

export function loadPlan(path = PLAN_PATH): Plan {
  const plan = JSON.parse(readFileSync(path, 'utf8')) as Plan;
  const times = plan.target.map((p) => Date.parse(p.at));
  if (times.some((t, i) => Number.isNaN(t) || (i > 0 && t <= times[i - 1]!))) {
    throw new Error('plan.json: target points need valid dates in increasing order');
  }
  return plan;
}

/** Target tickets sold at instant t: straight lines between the plan's points. */
export function targetAt(plan: Plan, t: number): number {
  const pts = plan.target;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (t <= Date.parse(first.at)) return first.sold;
  if (t >= Date.parse(last.at)) return last.sold;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const ta = Date.parse(a.at);
    const tb = Date.parse(b.at);
    if (t <= tb) return a.sold + ((b.sold - a.sold) * (t - ta)) / (tb - ta);
  }
  return last.sold;
}

/**
 * Price of the next ordinary (non-VIP) ticket at instant t, given how many have gone at the
 * capped steps (Early Bird). Dated steps apply from their date on.
 */
export function nextTicketPrice(plan: Plan, cappedSold: number, t: number): number {
  let used = 0;
  let price = plan.priceSteps[0]!.priceVnd;
  for (const step of plan.priceSteps) {
    if (step.from && t < Date.parse(step.from)) break;
    price = step.priceVnd;
    if (step.firstTickets !== undefined) {
      used += step.firstTickets;
      if (cappedSold < used) return step.priceVnd;
    }
  }
  return price;
}
