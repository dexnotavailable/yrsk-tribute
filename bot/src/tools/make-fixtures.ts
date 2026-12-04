// Writes the three made-up KPI data files in bot/fixtures/: ahead, on-track and behind.
// Each is a pretend answer from Supabase rpc('stats') (docs/api.md) plus the pretend "now".
// Same "today" for all three so the charts compare like for like. Deterministic: run it
// twice and you get the same files. These numbers are invented to judge the chart's look.
//
//   npm run fixtures
import { writeFileSync } from 'node:fs';
import { loadPlan, targetAt, type Plan } from '../plan.ts';
import { fixturePath } from '../sources/fixture.ts';
import type { DayStat, SourceStat, Stats, TierStat } from '../sources/types.ts';
import { vnDateKey } from '../kpi/compute.ts';
import { DAY_MS, vnStartOfDay } from '../time.ts';

interface Sale { at: number; tier: string; priceVnd: number; source: string | null }

const NOW = '2027-03-10T12:00:00+07:00';

const CASES = [
  { name: 'ahead', share: 1.15, seed: 11 },
  { name: 'on-track', share: 0.985, seed: 22 },
  { name: 'behind', share: 0.55, seed: 33 },
] as const;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCase(plan: Plan, share: number, seed: number): Sale[] {
  const rand = mulberry32(seed);
  const srcRand = mulberry32(seed + 1000);
  const open = Date.parse(plan.salesOpenAt);
  const now = Date.parse(NOW);
  const total = Math.round(targetAt(plan, now) * share);

  // Each day's sales follow the target curve's slope for that day, with noise.
  const days: { start: number; end: number; weight: number }[] = [];
  for (let start = open; start < now; ) {
    const end = Math.min(vnStartOfDay(new Date(start)).getTime() + DAY_MS, now);
    const slope = targetAt(plan, end) - targetAt(plan, start);
    days.push({ start, end, weight: Math.max(0.2, slope) * (0.55 + rand() * 0.9) });
    start = end;
  }
  const sumW = days.reduce((s, d) => s + d.weight, 0);
  const exact = days.map((d) => (d.weight / sumW) * total);
  const counts = exact.map(Math.floor);
  let rest = total - counts.reduce((s, c) => s + c, 0);
  exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac)
    .slice(0, rest)
    .forEach(({ i }) => counts[i]!++);
  rest = 0;

  const sales: Sale[] = [];
  let early = 0;
  let vip = 0;
  const earlyCap = plan.priceSteps[0]!.firstTickets ?? 0;
  days.forEach((d, di) => {
    const times = Array.from({ length: counts[di]! }, () => {
      // Waking hours only: 08:00 to 23:30, or from opening time on the first evening.
      const dayStart = vnStartOfDay(new Date(d.start)).getTime();
      const from = Math.max(d.start, dayStart + 8 * 3600_000);
      const to = Math.min(d.end, dayStart + 23.5 * 3600_000);
      return Math.round(from + rand() * Math.max(to - from, 60_000));
    }).sort((a, b) => a - b);
    for (const t of times) {
      let tier: string;
      let price: number;
      if (vip < plan.vip.packs && (!plan.vip.from || t >= Date.parse(plan.vip.from)) && rand() < 0.15) {
        tier = plan.vip.tierId;
        price = plan.vip.priceVnd;
        vip++;
      } else if (early < earlyCap) {
        tier = plan.priceSteps[0]!.tierId;
        price = plan.priceSteps[0]!.priceVnd;
        early++;
      } else {
        tier = plan.priceSteps[1]!.tierId;
        const late = plan.priceSteps.find((p) => p.from && t >= Date.parse(p.from));
        price = late ? late.priceVnd : plan.priceSteps[1]!.priceVnd;
      }
      const srcRoll = srcRand();
      const source = srcRoll < 0.35 ? 'facebook' : srcRoll < 0.55 ? 'discord' : srcRoll < 0.7 ? 'vnrock' : null;
      sales.push({ at: t, tier, priceVnd: price, source });
    }
  });
  return sales;
}

function toStats(plan: Plan, sales: Sale[]): Stats {
  const byDay = new Map<string, DayStat>();
  const byTier = new Map<string, TierStat>();
  const bySource = new Map<string | null, number>();
  for (const x of sales) {
    const key = vnDateKey(x.at);
    const d = byDay.get(key) ?? { date: key, sold: 0, valueVnd: 0 };
    d.sold++;
    d.valueVnd += x.priceVnd;
    byDay.set(key, d);
    const t = byTier.get(x.tier) ?? { id: x.tier, sold: 0, valueVnd: 0 };
    t.sold++;
    t.valueVnd += x.priceVnd;
    byTier.set(x.tier, t);
    bySource.set(x.source, (bySource.get(x.source) ?? 0) + 1);
  }
  const sources: SourceStat[] = [...bySource.entries()]
    .map(([source, sold]) => ({ source, sold }))
    .sort((a, b) => b.sold - a.sold || String(a.source ?? '').localeCompare(String(b.source ?? '')));
  return {
    preview: true,
    showDate: plan.show.doorsAt.slice(0, 10),
    salesOpen: plan.salesOpenAt,
    seatsTotal: plan.capacity,
    targetTickets: plan.capacity,
    ticketsSold: sales.length,
    ticketsHeld: 2,
    moneyInVnd: sales.reduce((s, x) => s + x.priceVnd, 0),
    byTier: [...byTier.values()],
    byDay: [...byDay.values()],
    bySource: sources,
    queuedPayments: 0,
  };
}

const plan = loadPlan();
for (const c of CASES) {
  const stats = toStats(plan, makeCase(plan, c.share, c.seed));
  const file = {
    _read_me: "MADE-UP NUMBERS for judging the KPI chart, shaped like Supabase rpc('stats'). Not real sales. Regenerate with: npm run fixtures",
    case: c.name,
    now: NOW,
    ...stats,
  };
  writeFileSync(fixturePath(c.name), `${JSON.stringify(file, null, 2)}\n`);
  console.log(`${c.name}: ${stats.ticketsSold} tickets, ${stats.moneyInVnd.toLocaleString('vi-VN')}đ`);
}
