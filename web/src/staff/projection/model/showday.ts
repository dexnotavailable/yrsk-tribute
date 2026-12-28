/*
  Show day: who turns up, in what order, and what they buy.

  Pre-orders are printed to the exact paid count at the lock date and handed
  over at check-in, so they leave no dead stock (no-shows still paid). Booth
  stock is a fixed box count ordered in advance; people buy in arrival order,
  so a popular item can run out, and whatever is left is a loss.
*/
import type { Population } from './agents';
import type { Calendar } from './calendar';
import { S, poisson, u01 } from './rng';
import {
  F_BOUGHT,
  F_CHECKED_IN,
  MERCH_ITEMS,
  TIER_DOOR,
  TIER_VIP,
  type DraftConfig,
  type MacroDraw,
  type MerchItem,
  type MerchItemResult,
  type Params,
} from './types';

export type ShowDayState = {
  checkedIn: number;
  noShows: number;
  /** Arrival rank among people who came, -1 for no-show / no ticket. */
  arrival: Int32Array;
  /** Bits of MERCH_ITEMS pre-ordered / bought at the booth / wanted but sold out. */
  preorderMask: Uint8Array;
  boothMask: Uint8Array;
  stockoutMask: Uint8Array;
  merchSpendK: Float32Array;
  merch: Record<MerchItem, MerchItemResult>;
  merchRevenueVnd: number;
  merchCogsVnd: number;
  /** Pre-order money by the sales day it was paid (with the ticket). */
  preorderCashByDay: number[];
  /** Money taken at the table on show day. */
  boothCashVnd: number;
};

/** Items in the VIP pack (keychain, art print): a VIP holder rarely buys them again. */
const VIP_PACK_ITEMS = (1 << 0) | (1 << 3);
const BIG_ITEMS = (1 << 1) | (1 << 4);

export function runShowDay(
  pop: Population,
  cfg: DraftConfig,
  p: Params,
  cal: Calendar,
  runSeed: number,
  macro: MacroDraw,
  sales: { flags: Uint8Array; dayBought: Int16Array; tier: Uint8Array },
): ShowDayState {
  const n = pop.n;
  const { flags, dayBought, tier } = sales;
  const arrival = new Int32Array(n).fill(-1);
  const preorderMask = new Uint8Array(n);
  const boothMask = new Uint8Array(n);
  const stockoutMask = new Uint8Array(n);
  const merchSpendK = new Float32Array(n);

  const extraPp = (macro.rain ? p.rainAddPp : 0) + (cal.thanhMinh ? p.thanhMinhAddPp : 0);
  const came: number[] = [];
  const keys: number[] = [];
  let noShows = 0;
  for (let i = 0; i < n; i++) {
    if (!(flags[i]! & F_BOUGHT)) continue;
    let base: number;
    // Someone who bought at the door is standing at the door.
    if (tier[i] === TIER_DOOR) base = 0;
    else if (tier[i] === TIER_VIP) base = p.noShowVip;
    else if (pop.loc[i] === 1) base = p.noShowTravel;
    else if (pop.age[i] === 0) base = p.noShowU18;
    else base = p.noShowHanoi;
    const pNo = tier[i] === TIER_DOOR ? 0 : Math.min(0.95, base + extraPp / 100);
    if (u01(runSeed, i, 0, S.noShowRoll) < pNo) {
      noShows++;
      continue;
    }
    flags[i] = flags[i]! | F_CHECKED_IN;
    came.push(i);
    // VIPs are let in 15 minutes early.
    keys.push(u01(runSeed, i, 0, S.arrival) - (tier[i] === TIER_VIP ? 0.35 : 0));
  }
  const order = came.map((_, k) => k).sort((a, b) => (keys[a] ?? 0) - (keys[b] ?? 0));
  order.forEach((k, rank) => {
    arrival[came[k]!] = rank;
  });

  const merch = {} as Record<MerchItem, MerchItemResult>;
  for (const item of MERCH_ITEMS) {
    merch[item] = { preorderUnits: 0, boothDemand: 0, boothSold: 0, stockouts: 0, leftover: 0, revenueVnd: 0, cogsVnd: 0, lostPreorderAfterLock: 0, lostNoBooth: 0 };
  }
  const preorderCashByDay: number[] = new Array(cal.showDay + 1).fill(0);
  const modes = MERCH_ITEMS.map((it) => cfg.merch[it].mode);
  const boothWanted: number[][] = MERCH_ITEMS.map(() => []);

  for (let i = 0; i < n; i++) {
    if (!(flags[i]! & F_BOUGHT)) continue;
    const wish = pop.merchWish[i]!;
    const wishF = wish ? 1 : 0.3;
    const pBuyer = Math.min(1, (p.attachRate * macro.attach * wishF) / Math.max(0.05, pop.meanWishF));
    if (u01(runSeed, i, 0, S.merchBuyer) >= pBuyer) continue;
    const want = Math.min(5, 1 + poisson(Math.max(0, p.itemsPerBuyer - 1), runSeed, i, 0, S.merchCount));
    // Weighted picks without replacement: wished items far more likely.
    const weights = MERCH_ITEMS.map((_, k) => {
      if (modes[k] === 'off') return 0;
      let w = wish & (1 << k) ? 3 : 0.4;
      if (tier[i] === TIER_VIP && VIP_PACK_ITEMS & (1 << k)) w *= p.vipPackOverlap;
      return w;
    });
    let picked = 0;
    for (let c = 0; c < want; c++) {
      const tot = weights.reduce((a, b) => a + b, 0);
      if (tot <= 0) break;
      let r = u01(runSeed, i, c, S.merchPick) * tot;
      let k = 0;
      for (; k < weights.length; k++) {
        r -= weights[k]!;
        if (r <= 0) break;
      }
      k = Math.min(k, weights.length - 1);
      weights[k] = 0;
      picked |= 1 << k;
    }
    const checkedIn = (flags[i]! & F_CHECKED_IN) !== 0;
    const beforeLock = tier[i] !== TIER_DOOR && dayBought[i]! <= cal.lockDay;
    for (let k = 0; k < MERCH_ITEMS.length; k++) {
      if (!(picked & (1 << k))) continue;
      const item = MERCH_ITEMS[k]!;
      const mode = modes[k];
      const share = BIG_ITEMS & (1 << k) ? p.preorderShareBig : p.preorderShareSmall;
      let pre = false;
      // The same roll decides "orders ahead" in both modes, so switching a shelf on moves people, it does not invent them.
      const ordersAhead = u01(runSeed, i, k, S.merchPreorder) < share;
      if (mode === 'preorder') {
        if (!beforeLock) {
          merch[item].lostPreorderAfterLock++;
          continue;
        }
        if (ordersAhead || u01(runSeed, i, k + 16, S.merchPreorder) < p.preorderOnlyKeep) pre = true;
        else {
          merch[item].lostNoBooth++;
          continue;
        }
      } else if (mode === 'both') pre = beforeLock && ordersAhead;
      if (pre) {
        preorderMask[i] = preorderMask[i]! | (1 << k);
        merch[item].preorderUnits++;
        const payDay = Math.max(0, Math.min(cal.showDay, dayBought[i]!));
        preorderCashByDay[payDay] = (preorderCashByDay[payDay] ?? 0) + cfg.merch[item].priceK * 1000;
        merchSpendK[i] = merchSpendK[i]! + cfg.merch[item].priceK;
      } else if (checkedIn && (mode === 'booth' || mode === 'both')) {
        boothWanted[k]!.push(i);
      }
    }
  }

  // Booth, in arrival order.
  let revenue = 0;
  let cogs = 0;
  let boothCashVnd = 0;
  MERCH_ITEMS.forEach((item, k) => {
    const d = cfg.merch[item];
    const r = merch[item];
    const queue = boothWanted[k]!.sort((a, b) => (arrival[a] ?? 0) - (arrival[b] ?? 0));
    r.boothDemand = queue.length;
    const stock = d.mode === 'booth' || d.mode === 'both' ? Math.max(0, Math.round(d.boothStock)) : 0;
    for (const i of queue) {
      if (r.boothSold < stock) {
        r.boothSold++;
        boothMask[i] = boothMask[i]! | (1 << k);
        merchSpendK[i] = merchSpendK[i]! + d.priceK;
      } else {
        r.stockouts++;
        stockoutMask[i] = stockoutMask[i]! | (1 << k);
      }
    }
    r.leftover = stock - r.boothSold;
    boothCashVnd += r.boothSold * d.priceK * 1000;
    r.revenueVnd = (r.preorderUnits + r.boothSold) * d.priceK * 1000;
    r.cogsVnd = (r.preorderUnits + stock) * d.costK * 1000;
    revenue += r.revenueVnd;
    cogs += r.cogsVnd;
  });

  return {
    checkedIn: came.length,
    noShows,
    arrival,
    preorderMask,
    boothMask,
    stockoutMask,
    merchSpendK,
    merch,
    merchRevenueVnd: revenue,
    merchCogsVnd: cogs,
    preorderCashByDay,
    boothCashVnd,
  };
}
