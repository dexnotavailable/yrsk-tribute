/*
  Turns calendar dates into sales-day numbers. Day 0 is the day sales open
  (not the price-free announcement). The show day is
  the last day; sales online run to the day before, the door sells on the day.
*/
import { REF_LAUNCH } from './priors';
import { COUPON_DAYS } from './pricing';
import type { Beat, DraftConfig } from './types';

const DAY_MS = 86_400_000;

export function dateToUtcDay(iso: string): number {
  const [y, m, d] = iso.split('-').map((x) => Number.parseInt(x, 10));
  return Math.floor(Date.UTC(y ?? 2027, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

export function dayIndex(iso: string, launchIso: string): number {
  return dateToUtcDay(iso) - dateToUtcDay(launchIso);
}

export function isoFromIndex(day: number, launchIso: string): string {
  const ms = (dateToUtcDay(launchIso) + day) * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

/** "dd/mm" label for a sales day. */
export function shortDate(day: number, launchIso: string): string {
  const iso = isoFromIndex(day, launchIso);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export type ResolvedBeat = Beat & { day: number };

/**
 * A due date or post date as a sales-day number. Accepts an ISO day or a
 * relative form: 'launch+N', 'launch-N', 'show-N', 'show+N'.
 */
export function resolveDay(spec: string, cfg: DraftConfig): number {
  const m = /^(launch|show)([+-])(\d{1,3})$/.exec(spec.trim());
  if (m) {
    const base = m[1] === 'show' ? dayIndex(cfg.showDate, cfg.launchDate) : 0;
    const n = Number.parseInt(m[3] ?? '0', 10) || 0;
    return base + (m[2] === '-' ? -n : n);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(spec.trim())) return dayIndex(spec.trim(), cfg.launchDate);
  return 0;
}

/** Days the launch has moved from the sales target (negative = earlier). */
export function launchShiftDays(cfg: DraftConfig): number {
  return dayIndex(cfg.launchDate, REF_LAUNCH);
}

/** The show's sales-day number. A campaign is at least a week long. */
export function showDayOf(cfg: DraftConfig): number {
  return Math.max(7, dayIndex(cfg.showDate, cfg.launchDate));
}

/** The day the print order is locked: pre-orders close and the print run is paid. */
export function lockDayOf(cfg: DraftConfig): number {
  return showDayOf(cfg) - Math.max(0, cfg.merchLockDays);
}

export type Calendar = {
  showDay: number;
  lateDay: number;
  vipDay: number;
  lockDay: number;
  couponEndDay: number;
  beats: ResolvedBeat[];
  /** Enabled posts that fall before sales open or on/after show day, so they sell nothing here. */
  droppedBeats: { id: string; day: number }[];
  /** Per-day multipliers. */
  reachMult: Float32Array;
  studentReachMult: Float32Array;
  walletMult: Float32Array;
  pairWindow: Uint8Array;
  /** Bit index of the show date in the survey's date mask. */
  showDateBit: number;
  thanhMinh: boolean;
  aprilExam: boolean;
};

const DATE_BITS: Record<string, number> = { '2027-04-03': 0, '2027-04-04': 1, '2027-04-10': 2, '2027-04-11': 3 };

export function resolveBeatDay(beat: Beat, cfg: DraftConfig): number {
  return resolveDay(beat.date, cfg);
}

export function buildCalendar(
  cfg: DraftConfig,
  knobs: { tetReach: number; tetWallet: number; examDampener: number },
): Calendar {
  const showDay = showDayOf(cfg);
  const len = showDay + 1;
  const reachMult = new Float32Array(len).fill(1);
  const studentReachMult = new Float32Array(len).fill(1);
  const walletMult = new Float32Array(len).fill(1);
  const pairWindow = new Uint8Array(len);

  const range = (fromIso: string, toIso: string, fn: (d: number) => void) => {
    const a = Math.max(0, dayIndex(fromIso, cfg.launchDate));
    const b = Math.min(showDay, dayIndex(toIso, cfg.launchDate));
    for (let d = a; d <= b; d++) fn(d);
  };

  if (cfg.toggles.tetDip) range('2027-01-30', '2027-02-14', (d) => (reachMult[d] = knobs.tetReach));
  // Lucky money: first six days of Tết (Tết day 1 = Sat 6 Feb 2027).
  range('2027-02-06', '2027-02-11', (d) => (walletMult[d] = knobs.tetWallet));
  if (cfg.toggles.janExams) range('2027-01-11', '2027-01-30', (d) => (studentReachMult[d] = knobs.examDampener));

  const beats: ResolvedBeat[] = [];
  const droppedBeats: { id: string; day: number }[] = [];
  for (const b of cfg.beats) {
    if (!b.enabled) continue;
    const day = resolveBeatDay(b, cfg);
    if (day < 0 || day >= showDay) {
      droppedBeats.push({ id: b.id, day });
      continue;
    }
    beats.push({ ...b, day });
    if (b.effect === 'pair_promo') {
      for (let d = Math.max(0, day - 2); d <= Math.min(showDay - 1, day + 2); d++) pairWindow[d] = 1;
    }
  }
  beats.sort((a, b) => a.day - b.day);

  const showIso = cfg.showDate;
  return {
    showDay,
    lateDay: Math.min(showDay, Math.max(0, dayIndex(cfg.lateStepDate, cfg.launchDate))),
    vipDay: Math.min(showDay, Math.max(0, dayIndex(cfg.vipOpenDate, cfg.launchDate))),
    lockDay: lockDayOf(cfg),
    couponEndDay: COUPON_DAYS,
    beats,
    droppedBeats,
    reachMult,
    studentReachMult,
    walletMult,
    pairWindow,
    showDateBit: DATE_BITS[showIso] ?? 3,
    thanhMinh: cfg.toggles.thanhMinhRisk && (showIso === '2027-04-03' || showIso === '2027-04-04'),
    aprilExam: cfg.toggles.aprilExamRisk && (showIso === '2027-04-10' || showIso === '2027-04-11'),
  };
}
