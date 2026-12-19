/*
  Small helpers shared by the cash runway, the draft editor and the KPI strip.
*/
import type { DraftConfig } from '../model/types';
import { activeBills, venueCostEntered } from '../model/cashflow';

const RELATIVE = /^(launch|show)([+-])(\d{1,3})$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar day (YYYY-MM-DD) or a relative day: launch+N, launch-N, show-N, show+N. */
export function isDateSpec(raw: string): boolean {
  const s = raw.trim();
  if (RELATIVE.test(s)) return true;
  if (!ISO.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s;
}

export type CashEntered = {
  /** Bills switched on, with an amount, that count for the selected venue. */
  bills: number;
  /** The older single budget figure is set for the selected venue. */
  budget: boolean;
  scoped: boolean;
  legacyIgnored: boolean;
  refunds: number;
  float: boolean;
  /** Something to pay has been entered, so the runway carries a finding. */
  anyCost: boolean;
};

export function cashEntered(cfg: DraftConfig): CashEntered {
  const active = activeBills(cfg);
  const bills = active.filter(bill => !bill.refund).length;
  const budgetVnd = cfg.venues[cfg.venue].fixedBudgetVnd;
  const budget = budgetVnd !== null && budgetVnd > 0;
  return {
    bills,
    budget: budget && bills === 0,
    scoped: venueCostEntered(cfg),
    legacyIgnored: budget && bills > 0,
    refunds: active.length - bills,
    float: cfg.cash.floatVnd !== null,
    anyCost: bills > 0 || budget,
  };
}
