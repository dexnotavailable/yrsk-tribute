/*
  Money in against money out, day by day.

  The show is funded by ticket money as it lands, on top of a small float, so
  the question this answers is "is there enough in the account on the day each
  bill is due". Every bill has a deposit and a balance with their own due
  dates. Slots: -1 = before sales open, 0..showDay = sales days (show day
  last), showDay + 1 = settled after the show.
*/
import { isoFromIndex, lockDayOf, resolveDay, showDayOf } from './calendar';
import type { Bill, DraftConfig, ScheduledPayment } from './types';

export const PRINT_BILL_ID = '__print';
export const BUDGET_BILL_ID = '__budget';

export function activeBills(cfg: DraftConfig): Bill[] {
  return cfg.cash.bills.filter(bill => bill.enabled && bill.amountVnd > 0 && (bill.venue === 'any' || bill.venue === cfg.venue));
}

export function venueCostEntered(cfg: DraftConfig): boolean {
  const bills = activeBills(cfg).filter(bill => !bill.refund);
  return bills.length > 0
    ? bills.some(bill => bill.venue === cfg.venue)
    : (cfg.venues[cfg.venue].fixedBudgetVnd ?? 0) > 0;
}

export function slotOf(day: number, showDay: number): number {
  if (day < 0) return -1;
  if (day > showDay) return showDay + 1;
  return day;
}

/**
 * The bill schedule for the selected venue, in the order the money leaves.
 * The print run (merch, VIP packs, gift cards) is added on the merch lock
 * date with amount 0: its size depends on what sold, so each world fills it in.
 */
export function scheduleBills(cfg: DraftConfig, showDay: number, lockDay: number): ScheduledPayment[] {
  const out: ScheduledPayment[] = [];
  const add = (billId: string, label: string, part: ScheduledPayment['part'], amountVnd: number, rawDay: number, refund = false) => {
    out.push({ billId, label, part, amountVnd, day: slotOf(rawDay, showDay), iso: isoFromIndex(rawDay, cfg.launchDate), refund });
  };
  const bills = activeBills(cfg);
  for (const b of bills) {
    const deposit = Math.min(b.amountVnd, Math.max(0, b.depositVnd));
    if (deposit > 0) add(b.id, b.label, 'deposit', deposit, resolveDay(b.depositDue, cfg), b.refund);
    if (b.amountVnd - deposit > 0) add(b.id, b.label, 'balance', b.amountVnd - deposit, resolveDay(b.balanceDue, cfg), b.refund);
  }
  // The older single "fixed budget" figure has no dates, so it is treated as one bill settled on show day.
  const budget = cfg.venues[cfg.venue].fixedBudgetVnd;
  if (budget !== null && budget > 0 && !bills.some(bill => !bill.refund)) {
    add(BUDGET_BILL_ID, 'Fixed budget', 'balance', budget, showDay);
  }
  if (cfg.cash.autoPrintBill) add(PRINT_BILL_ID, 'Print run', 'print', 0, lockDay);
  return out.sort((left, right) => left.iso.localeCompare(right.iso));
}

/**
 * True when a comparison moves to another venue and its cash figures would not
 * be like for like: one venue carries bills of its own (or the older budget
 * figure) and the other carries none, so the move would look free or doubly
 * charged. Tickets and week-1 ticket cash stay comparable; balances do not.
 */
export function venueBillGap(base: DraftConfig, other: DraftConfig): boolean {
  if (base.venue === other.venue) return false;
  return !venueCostEntered(base) || !venueCostEntered(other);
}

/** The bill schedule for a setup, on its own calendar. */
export function scheduleFor(cfg: DraftConfig): ScheduledPayment[] {
  return scheduleBills(cfg, showDayOf(cfg), lockDayOf(cfg));
}

export type Cashflow = {
  cumInflowVnd: number[];
  cumNetCashVnd: number[];
  preLaunchNetVnd: number;
  minNetCashVnd: number;
  minNetCashDay: number;
  billCashBeforeVnd: number[];
  billsTotalVnd: number;
  refundsVnd: number;
};

/**
 * Bills are due before the day's sales. The close includes today's receipts.
 */
export function buildCashflow(
  schedule: readonly ScheduledPayment[],
  printBillVnd: number,
  showDay: number,
  cumTicketCashVnd: readonly number[],
  preorderCashByDay: readonly number[],
  boothCashVnd: number,
): Cashflow {
  const len = showDay + 2;
  const cumIn: number[] = new Array(len).fill(0);
  let acc = 0;
  for (let d = 0; d <= showDay; d++) {
    const ticket = (cumTicketCashVnd[d] ?? 0) - (d > 0 ? (cumTicketCashVnd[d - 1] ?? 0) : 0);
    acc += ticket + (preorderCashByDay[d] ?? 0) + (d === showDay ? boothCashVnd : 0);
    cumIn[d] = acc;
  }
  cumIn[showDay + 1] = acc;

  const outBySlot: number[] = new Array(len).fill(0);
  const billCashBefore: number[] = [];
  let paid = 0;
  let preLaunch = 0;
  let billsTotal = 0;
  let refundsVnd = 0;
  for (const p of schedule) {
    const amount = p.part === 'print' ? printBillVnd : p.amountVnd;
    const inSoFar = p.day <= 0 ? 0 : (cumIn[p.day - 1] ?? acc);
    billCashBefore.push(inSoFar - paid);
    paid += amount;
    if (p.refund) refundsVnd += amount;
    else if (p.part !== 'print') billsTotal += amount;
    if (p.day < 0) preLaunch -= amount;
    else outBySlot[p.day] = (outBySlot[p.day] ?? 0) + amount;
  }

  const cumNet: number[] = new Array(len).fill(0);
  let out = -preLaunch;
  let min = preLaunch;
  let minDay = -1;
  for (let d = 0; d < len; d++) {
    out += outBySlot[d] ?? 0;
    const afterBills = (cumIn[d - 1] ?? 0) - out;
    cumNet[d] = (cumIn[d] ?? 0) - out;
    if (afterBills < min) {
      min = afterBills;
      minDay = d;
    }
  }
  return {
    cumInflowVnd: cumIn,
    cumNetCashVnd: cumNet,
    preLaunchNetVnd: preLaunch,
    minNetCashVnd: min,
    minNetCashDay: minDay,
    billCashBeforeVnd: billCashBefore,
    billsTotalVnd: billsTotal,
    refundsVnd,
  };
}
