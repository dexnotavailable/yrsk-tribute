// Turns a Supabase rpc('stats') snapshot into the numbers the KPI post shows.
// Everything is recalculated at every post, so the pressure climbs by itself when sales stall.
import { nextTicketPrice, targetAt, type Plan } from '../plan.ts';
import type { DataKind, DayStat, Snapshot } from '../sources/types.ts';
import { DAY_MS, pad2, vnParts, vnStartOfDay } from '../time.ts';

export type Status = 'notOpen' | 'ahead' | 'onTrack' | 'behind' | 'badlyBehind' | 'over';

export interface BreakEven {
  /** Ticket count at which money in covers the total cost, or null if a full hall does not cover it. */
  tickets: number | null;
  /** True once money in has passed the total cost. */
  reached: boolean;
  /** Vietnam date it was reached, YYYY-MM-DD, when reached. */
  reachedOn: string | null;
  /** Tickets still to sell before break-even (0 once reached). */
  stillNeeded: number;
}

export interface Today {
  /** Today's quota, fixed at midnight: tickets left then, spread over the days left then. */
  quota: number;
  soldToday: number;
  /** The headline: tickets still to sell today to make today's quota. */
  leftToday: number;
  /** Whole hours until midnight, Vietnam time. */
  hoursLeft: number;
}

export interface Kpi {
  now: Date;
  kind: DataKind;
  capacity: number;
  sold: number;
  left: number;
  daysLeftExact: number;
  daysLeft: number;
  /** Tickets a day needed from right now to fill the hall. */
  perDayNeeded: number;
  /** Average a day over the last 7 full days (fewer if sales opened more recently). */
  perDayRecent: number;
  today: Today;
  targetNow: number;
  /** sold minus target. Negative when behind. */
  vsTarget: number;
  status: Status;
  moneyInVnd: number;
  totalCostVnd: number;
  profitVnd: number;
  breakEven: BreakEven;
  /** Cumulative sold at the end of each Vietnam day from opening, then the now point. */
  soldSeries: { t: number; sold: number }[];
  openAt: number;
  doorsAt: number;
}

export function vnDateKey(t: number): string {
  const p = vnParts(new Date(t));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Midnight at the end of a Vietnam date "YYYY-MM-DD". */
function endOfVnDate(key: string): number {
  return Date.parse(`${key}T00:00:00+07:00`) + DAY_MS;
}

export function computeKpi(plan: Plan, snap: Snapshot): Kpi {
  const { stats } = snap;
  const now = snap.now.getTime();
  const openAt = Date.parse(plan.salesOpenAt);
  const doorsAt = Date.parse(plan.show.doorsAt);
  const capacity = stats.targetTickets || plan.capacity;
  const sold = stats.ticketsSold;
  const left = Math.max(0, capacity - sold);
  const days = [...stats.byDay].sort((a, b) => a.date.localeCompare(b.date));

  const daysLeftExact = Math.max(0, (doorsAt - now) / DAY_MS);
  const daysLeft = Math.floor(daysLeftExact);
  const perDayNeeded = left === 0 ? 0 : Math.ceil(left / Math.max(daysLeftExact, 1));

  const today = todayOf(now, openAt, doorsAt, capacity, sold, days);
  const perDayRecent = recentOf(now, openAt, days);

  const targetNow = Math.round(targetAt(plan, now));
  const vsTarget = sold - targetNow;
  const status = statusOf(plan, now, openAt, doorsAt, sold, targetNow);

  const moneyInVnd = stats.moneyInVnd;
  const capped = cappedSoldOf(plan, stats.byTier);
  const breakEven = breakEvenOf(plan, capacity, sold, moneyInVnd, capped, days, now);

  return {
    now: snap.now,
    kind: snap.kind,
    capacity,
    sold,
    left,
    daysLeftExact,
    daysLeft,
    perDayNeeded,
    perDayRecent,
    today,
    targetNow,
    vsTarget,
    status,
    moneyInVnd,
    totalCostVnd: plan.totalCostVnd,
    profitVnd: moneyInVnd - plan.totalCostVnd,
    breakEven,
    soldSeries: soldSeriesOf(days, openAt, now, sold),
    openAt,
    doorsAt,
  };
}

function todayOf(now: number, openAt: number, doorsAt: number, capacity: number, sold: number, days: DayStat[]): Today {
  const dayStart = vnStartOfDay(new Date(now)).getTime();
  const hoursLeft = Math.max(0, Math.floor((dayStart + DAY_MS - now) / 3600_000));
  if (now < openAt || now >= doorsAt) return { quota: 0, soldToday: 0, leftToday: 0, hoursLeft };
  const soldToday = days.find((d) => d.date === vnDateKey(now))?.sold ?? 0;
  const leftAtMidnight = Math.max(0, capacity - (sold - soldToday));
  const daysAtMidnight = (doorsAt - dayStart) / DAY_MS;
  const quota = Math.ceil(leftAtMidnight / Math.max(daysAtMidnight, 1));
  return { quota, soldToday, leftToday: Math.max(0, quota - soldToday), hoursLeft };
}

function recentOf(now: number, openAt: number, days: DayStat[]): number {
  if (now <= openAt) return 0;
  const todayKey = vnDateKey(now);
  const firstKey = vnDateKey(Math.max(openAt, now - 7 * DAY_MS));
  const full = days.filter((d) => d.date >= firstKey && d.date < todayKey);
  const fullDays = Math.min(7, Math.round((vnStartOfDay(new Date(now)).getTime() - vnStartOfDay(new Date(openAt)).getTime()) / DAY_MS));
  if (fullDays <= 0) return days.find((d) => d.date === todayKey)?.sold ?? 0;
  return full.reduce((s, d) => s + d.sold, 0) / fullDays;
}

function statusOf(plan: Plan, now: number, openAt: number, doorsAt: number, sold: number, target: number): Status {
  if (now < openAt) return 'notOpen';
  if (now >= doorsAt) return 'over';
  const tol = Math.max(plan.status.toleranceTickets, (target * plan.status.tolerancePercent) / 100);
  const diff = sold - target;
  if (diff > tol) return 'ahead';
  if (diff >= -tol) return 'onTrack';
  if (sold < (target * plan.status.badlyBehindBelowPercentOfTarget) / 100) return 'badlyBehind';
  return 'behind';
}

/** Tickets sold so far at price steps that only have a fixed number (Early Bird). */
function cappedSoldOf(plan: Plan, byTier: { id: string; sold: number }[]): number {
  const ids = new Set(plan.priceSteps.filter((p) => p.firstTickets !== undefined).map((p) => p.tierId));
  return byTier.filter((t) => ids.has(t.id)).reduce((s, t) => s + t.sold, 0);
}

/**
 * Where break-even sits, in tickets. Once money in has passed the cost, it is the ticket on the
 * day it tipped over (placed within that day by that day's average price). Before that, the
 * remaining cost is priced at the ladder's next ordinary ticket from today on, leaving VIP out
 * to stay on the safe side.
 */
function breakEvenOf(
  plan: Plan,
  capacity: number,
  sold: number,
  moneyIn: number,
  cappedSold: number,
  days: DayStat[],
  now: number,
): BreakEven {
  const cost = plan.totalCostVnd;
  if (moneyIn >= cost) {
    let tickets = 0;
    let money = 0;
    for (const d of days) {
      if (money + d.valueVnd >= cost && d.sold > 0) {
        const avg = d.valueVnd / d.sold;
        const within = Math.min(d.sold, Math.ceil((cost - money) / avg));
        return { tickets: tickets + within, reached: true, reachedOn: d.date, stillNeeded: 0 };
      }
      tickets += d.sold;
      money += d.valueVnd;
    }
    return { tickets: sold, reached: true, reachedOn: days[days.length - 1]?.date ?? null, stillNeeded: 0 };
  }
  const firstCapped = plan.priceSteps.find((p) => p.firstTickets !== undefined);
  let capped = cappedSold;
  let count = sold;
  let money = moneyIn;
  while (money < cost) {
    if (count >= capacity) return { tickets: null, reached: false, reachedOn: null, stillNeeded: Math.max(0, capacity - sold) };
    const price = nextTicketPrice(plan, capped, now);
    if (firstCapped && price === firstCapped.priceVnd && capped < (firstCapped.firstTickets ?? 0)) capped++;
    money += price;
    count++;
  }
  return { tickets: count, reached: false, reachedOn: null, stillNeeded: count - sold };
}

function soldSeriesOf(days: DayStat[], openAt: number, now: number, sold: number): { t: number; sold: number }[] {
  const series: { t: number; sold: number }[] = [{ t: openAt, sold: 0 }];
  if (now <= openAt) return series;
  const todayKey = vnDateKey(now);
  let running = 0;
  for (const d of days) {
    if (d.date >= todayKey) break;
    running += d.sold;
    const t = endOfVnDate(d.date);
    if (t > openAt) series.push({ t, sold: running });
  }
  series.push({ t: now, sold });
  return series;
}
