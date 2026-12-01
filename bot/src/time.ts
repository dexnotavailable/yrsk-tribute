// Vietnam time. Hanoi is UTC+7 all year (no daylight saving), so a fixed offset is exact.
export const VN_OFFSET_MS = 7 * 3600_000;
export const DAY_MS = 86_400_000;

/** Wall-clock parts of an instant, in Vietnam time. */
export function vnParts(d: Date) {
  const t = new Date(d.getTime() + VN_OFFSET_MS);
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
    weekday: t.getUTCDay(), // 0 = Sunday
  };
}

/** Midnight (Vietnam) at the start of the Vietnam day containing `d`. */
export function vnStartOfDay(d: Date): Date {
  const p = vnParts(d);
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - VN_OFFSET_MS);
}

/** Minutes since Vietnam midnight. */
export function vnMinuteOfDay(d: Date): number {
  const p = vnParts(d);
  return p.hour * 60 + p.minute;
}

/** "07:00" -> 420 */
export function parseClock(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) throw new Error(`Bad clock time "${s}", expected HH:MM`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) throw new Error(`Bad clock time "${s}"`);
  return h * 60 + min;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');
