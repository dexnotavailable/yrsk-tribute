// When the KPI post goes out: every N hours, counted from the end of quiet hours, skipping any
// slot inside quiet hours. With the defaults (every 5 hours, quiet 00:00–07:00 Vietnam time)
// that is 07:00, 12:00, 17:00 and 22:00.
import { DAY_MS, vnMinuteOfDay, vnStartOfDay } from './time.ts';

export interface ScheduleRule {
  everyHours: number;
  quietStart: number; // minutes after midnight, Vietnam time
  quietEnd: number;
}

export function isQuiet(d: Date, rule: ScheduleRule): boolean {
  const m = vnMinuteOfDay(d);
  const { quietStart: s, quietEnd: e } = rule;
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e; // the second form handles quiet hours across midnight
}

/** The posting times of the Vietnam day that starts at `dayStart`, in order. */
function slotsOfDay(dayStart: number, rule: ScheduleRule): number[] {
  const step = rule.everyHours * 3600_000;
  const anchor = dayStart + rule.quietEnd * 60_000;
  const slots: number[] = [];
  for (let t = anchor; t < anchor + DAY_MS; t += step) {
    if (!isQuiet(new Date(t), rule)) slots.push(t);
  }
  return slots;
}

/** The first posting time strictly after `now`. */
export function nextSlot(now: Date, rule: ScheduleRule): Date {
  const today = vnStartOfDay(now).getTime();
  for (const day of [today - DAY_MS, today, today + DAY_MS, today + 2 * DAY_MS]) {
    const next = slotsOfDay(day, rule).find((t) => t > now.getTime());
    if (next !== undefined) return new Date(next);
  }
  throw new Error('No posting slot found: quiet hours cover the whole day?');
}

/** Calls `job` at every slot until stopped. Each wait is recomputed, so clock drift never piles up. */
export function startTimer(rule: ScheduleRule, job: (at: Date) => Promise<void>, log: (s: string) => void): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const arm = () => {
    if (stopped) return;
    const at = nextSlot(new Date(), rule);
    log(`next KPI post at ${at.toISOString()}`);
    // setTimeout caps near 24.8 days; slots are hours apart, so one wait is always enough.
    timer = setTimeout(async () => {
      try {
        await job(at);
      } catch (err) {
        log(`KPI post failed: ${(err as Error).message}`);
      }
      arm();
    }, Math.max(1000, at.getTime() - Date.now()));
  };
  arm();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
