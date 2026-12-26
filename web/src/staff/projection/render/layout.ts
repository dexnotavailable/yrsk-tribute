/*
  Deterministic spatial packing for both interactive pixel-tile canvases:
    1. Campaign Funnel (Section 1): Pool -> Did Survey -> Saw Post -> Visited -> Shared -> Bought (+ Waitlist)
    2. Show Day & Merch (Section 2): Ticket Holders -> Checked In / No-Show -> Ticket Tiers -> Pre-order -> Venue Booth

  Positions live in logical world coordinates so the renderer can zoom/pan at
  native device pixels and perform O(1) cell lookup for hover and click.
*/
import type { Population } from '../model/agents';
import type { WorldState } from '../model/step';
import {
  F_BOUGHT,
  F_CHECKED_IN,
  MERCH_ITEMS,
  TIER_DOOR,
  TIER_EB,
  TIER_LATE,
  TIER_STD,
  TIER_VIP,
  type DraftConfig,
  type MerchItem,
} from '../model/types';

export type Rect = { x: number; y: number; w: number; h: number };

export type BayLayout = {
  id: string;
  rect: Rect;
  inner: Rect;
  cols: number;
  rows: number;
  pitch: number;
  gap: number;
  /** Agent indices packed in row-major order. Negative values encode non-agent slots: -1 = comp, -2 = leftover, -3 = stockout(ref in aux). */
  items: Int32Array;
  /** Optional parallel agent index when items[k] < -1 (e.g. stockout buyer). */
  auxAgent?: Int32Array;
  count: number;
  accent: string;
  labelEn: string;
  labelVi: string;
  subLabel?: string;
  cap?: number;
  kind?: 'stage' | 'waitlist' | 'checkin' | 'noshow' | 'tier' | 'preorder' | 'booth';
  merchItem?: MerchItem;
  tierCode?: number;
  stock?: number;
  stockouts?: number;
  leftover?: number;
  modeOff?: boolean;
};

export const S1_WORLD = { w: 1400, h: 520 } as const;
export const S2_WORLD = { w: 1400, h: 496 } as const;

export const S1_POOL = 0;
export const S1_SURVEY = 1;
export const S1_SAW = 2;
export const S1_VISITED = 3;
export const S1_SHARED = 4;
export const S1_BOUGHT = 5;
export const S1_WAITLIST = 6;
/**
 * Not drawn: a roster member this world leaves out. The roster always holds
 * the largest crowd any scenario allows, and each world switches part of it
 * on. Someone switched off who is later brought in by a friend leaves the pool
 * stage and shows from then on.
 */
export const S1_HIDDEN = 255;

export type StageSnapshot = {
  day: number;
  bays: BayLayout[];
  /** Per-agent logical center position (world coords) and current bay index (0..6, or S1_HIDDEN with size 0). */
  agentX: Float32Array;
  agentY: Float32Array;
  agentBay: Uint8Array;
  agentSize: Float32Array;
  counts: number[];
};

export type ShowDayLayout = {
  bays: BayLayout[];
  /** Primary world coordinates per agent (their slot inside Ticket Holders, or -1 if no ticket). */
  holderX: Float32Array;
  holderY: Float32Array;
  paidCount: number;
  compCount: number;
  checkedIn: number;
  noShows: number;
};

/** Largest integer pitch >= minPitch so cols * rows >= count inside (w, h). */
export function fitGrid(w: number, h: number, count: number, maxPitch: number, minPitch = 2): { cols: number; rows: number; pitch: number; gap: number } {
  const n = Math.max(1, count);
  for (let p = maxPitch; p >= minPitch; p--) {
    const cols = Math.max(1, Math.floor(w / p));
    const rows = Math.max(1, Math.floor(h / p));
    if (cols * rows >= n) {
      const gap = p >= 10 ? 2 : p >= 3 ? 1 : 0;
      return { cols, rows, pitch: p, gap };
    }
  }
  const cols = Math.max(1, Math.floor(w / minPitch));
  const rows = Math.max(1, Math.ceil(n / cols));
  return { cols, rows, pitch: minPitch, gap: 0 };
}

function inset(r: Rect, padX = 7, padTop = 34, padBottom = 8): Rect {
  return { x: r.x + padX, y: r.y + padTop, w: Math.max(8, r.w - padX * 2), h: Math.max(8, r.h - padTop - padBottom) };
}

/** Determine each agent's exclusive visual column on sales day `t`. */
export function stageOfAgent(st: WorldState, i: number, t: number): number {
  if (st.dayBought[i]! <= t) return S1_BOUGHT;
  if (st.dayWaitlist[i]! <= t) return S1_WAITLIST;
  if (st.dayShared[i]! <= t) return S1_SHARED;
  if (st.dayVisited[i]! <= t) return S1_VISITED;
  if (st.daySaw[i]! <= t) return S1_SAW;
  if (st.daySurveyed[i]! <= t) return S1_SURVEY;
  return S1_POOL;
}

const S1_SPECS: readonly {
  id: string;
  rect: Rect;
  maxPitch: number;
  accent: string;
  labelEn: string;
  labelVi: string;
  kind: 'stage' | 'waitlist';
}[] = [
  { id: 'pool', rect: { x: 14, y: 14, w: 516, h: 492 }, maxPitch: 6, accent: '#848b9b', labelEn: 'POOL', labelVi: 'NGUỒN', kind: 'stage' },
  { id: 'survey', rect: { x: 554, y: 14, w: 112, h: 492 }, maxPitch: 10, accent: '#c4a7ff', labelEn: 'SURVEY', labelVi: 'KHẢO SÁT', kind: 'stage' },
  { id: 'saw', rect: { x: 690, y: 14, w: 204, h: 492 }, maxPitch: 7, accent: '#7dd3fc', labelEn: 'SAW POST', labelVi: 'THẤY BÀI', kind: 'stage' },
  { id: 'visited', rect: { x: 918, y: 14, w: 126, h: 492 }, maxPitch: 10, accent: '#60a5fa', labelEn: 'VISITED', labelVi: 'VÀO WEB', kind: 'stage' },
  { id: 'shared', rect: { x: 1068, y: 14, w: 86, h: 492 }, maxPitch: 12, accent: '#ffd166', labelEn: 'SHARED', labelVi: 'CHIA SẺ', kind: 'stage' },
  { id: 'bought', rect: { x: 1178, y: 14, w: 208, h: 392 }, maxPitch: 14, accent: '#34e89e', labelEn: 'BOUGHT', labelVi: 'MUA VÉ', kind: 'stage' },
  { id: 'waitlist', rect: { x: 1178, y: 420, w: 208, h: 86 }, maxPitch: 10, accent: '#ff5c77', labelEn: 'WAITLIST', labelVi: 'CHỜ VÉ', kind: 'waitlist' },
];

export function buildFunnelLayout(pop: Population, st: WorldState, day: number, sellableCap: number): StageSnapshot {
  const n = pop.n;
  const buckets: number[][] = [[], [], [], [], [], [], []];
  const agentBay = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const b = stageOfAgent(st, i, day);
    if (b === S1_POOL && st.inWorld[i] === 0) {
      agentBay[i] = S1_HIDDEN;
      continue;
    }
    agentBay[i] = b;
    buckets[b]!.push(i);
  }
  // Order Bought column chronologically (with VIP pinned slightly glowy via color, chronological makes growth flow downward naturally).
  buckets[S1_BOUGHT]!.sort((a, b) => st.dayBought[a]! - st.dayBought[b]! || a - b);
  buckets[S1_WAITLIST]!.sort((a, b) => st.dayWaitlist[a]! - st.dayWaitlist[b]! || a - b);

  const agentX = new Float32Array(n);
  const agentY = new Float32Array(n);
  const agentSize = new Float32Array(n);
  const counts = buckets.map((b) => b.length);

  const bays: BayLayout[] = S1_SPECS.map((spec, idx) => {
    const list = buckets[idx]!;
    const inner = inset(spec.rect, 7, 36, 8);
    // Keep pitch stable enough in Pool for dense city texture (46k drops to 2px, 25k sits at 3px).
    const grid = fitGrid(inner.w, inner.h, list.length, spec.maxPitch, 2);
    const items = Int32Array.from(list);
    const size = Math.max(1, grid.pitch - grid.gap);
    for (let k = 0; k < items.length; k++) {
      const a = items[k]!;
      const col = k % grid.cols;
      const row = Math.floor(k / grid.cols);
      agentX[a] = inner.x + col * grid.pitch + size * 0.5;
      agentY[a] = inner.y + row * grid.pitch + size * 0.5;
      agentSize[a] = size;
    }
    return {
      id: spec.id,
      rect: spec.rect,
      inner,
      cols: grid.cols,
      rows: grid.rows,
      pitch: grid.pitch,
      gap: grid.gap,
      items,
      count: list.length,
      accent: spec.accent,
      labelEn: spec.labelEn,
      labelVi: spec.labelVi,
      cap: idx === S1_BOUGHT ? sellableCap : undefined,
      kind: spec.kind,
    };
  });

  return { day, bays, agentX, agentY, agentBay, agentSize, counts };
}

const TIER_ROWS: readonly { code: number; id: string; accent: string; en: string; vi: string }[] = [
  { code: TIER_EB, id: 'tier_eb', accent: '#34e89e', en: 'EARLY BIRD', vi: 'EARLY BIRD' },
  { code: TIER_STD, id: 'tier_std', accent: '#5cc8ff', en: 'STANDARD', vi: 'STANDARD' },
  { code: TIER_LATE, id: 'tier_late', accent: '#b388ff', en: 'LATE', vi: 'GIÁ CUỐI' },
  { code: TIER_DOOR, id: 'tier_door', accent: '#ff8a5b', en: 'DOOR', vi: 'TẠI CỔNG' },
  { code: TIER_VIP, id: 'tier_vip', accent: '#ffd166', en: 'VIP PACK', vi: 'VIP PACK' },
];

const MERCH_ROWS: readonly { item: MerchItem; bit: number; accent: string; en: string; vi: string }[] = [
  { item: 'charm', bit: 0, accent: '#5cc8ff', en: 'CHARM', vi: 'MÓC KHÓA' },
  { item: 'tshirt', bit: 1, accent: '#b388ff', en: 'T-SHIRT', vi: 'ÁO THUN' },
  { item: 'wristband', bit: 2, accent: '#34e89e', en: 'WRISTBAND', vi: 'VÒNG TAY' },
  { item: 'postcard', bit: 3, accent: '#ffd166', en: 'POSTCARD', vi: 'POSTCARD' },
  { item: 'tote', bit: 4, accent: '#ff8a5b', en: 'TOTE BAG', vi: 'TÚI TOTE' },
];

export function buildShowDayLayout(pop: Population, st: WorldState, cfg: DraftConfig, isRain: boolean): ShowDayLayout {
  const n = pop.n;
  const venue = cfg.venues[cfg.venue];
  const comps = Math.max(0, Math.round(venue.comps));
  const buyers: number[] = [];
  const checkedIn: number[] = [];
  const noShows: number[] = [];
  const byTier: Map<number, number[]> = new Map(TIER_ROWS.map((r) => [r.code, []]));
  const preByMerch: number[][] = MERCH_ITEMS.map(() => []);
  const boothSoldByMerch: number[][] = MERCH_ITEMS.map(() => []);
  const boothOutByMerch: number[][] = MERCH_ITEMS.map(() => []);

  for (let i = 0; i < n; i++) {
    if (!(st.flags[i]! & F_BOUGHT)) continue;
    buyers.push(i);
    if (st.flags[i]! & F_CHECKED_IN) checkedIn.push(i);
    else noShows.push(i);
    byTier.get(st.tier[i]!)?.push(i);
    const pm = st.show.preorderMask[i]!;
    const bm = st.show.boothMask[i]!;
    const sm = st.show.stockoutMask[i]!;
    for (let k = 0; k < MERCH_ITEMS.length; k++) {
      if (pm & (1 << k)) preByMerch[k]!.push(i);
      if (bm & (1 << k)) boothSoldByMerch[k]!.push(i);
      if (sm & (1 << k)) boothOutByMerch[k]!.push(i);
    }
  }
  buyers.sort((a, b) => st.tier[b]! - st.tier[a]! || st.dayBought[a]! - st.dayBought[b]!);
  checkedIn.sort((a, b) => st.show.arrival[a]! - st.show.arrival[b]!);
  for (let k = 0; k < MERCH_ITEMS.length; k++) {
    boothSoldByMerch[k]!.sort((a, b) => st.show.arrival[a]! - st.show.arrival[b]!);
    boothOutByMerch[k]!.sort((a, b) => st.show.arrival[a]! - st.show.arrival[b]!);
  }

  const bays: BayLayout[] = [];
  const holderX = new Float32Array(n).fill(-1);
  const holderY = new Float32Array(n).fill(-1);

  // Col 1: Ticket holders (paid + comp marker tiles at the end)
  const hRect: Rect = { x: 14, y: 14, w: 256, h: 468 };
  const hInner = inset(hRect, 8, 36, 8);
  const hTotal = buyers.length + comps;
  const hItems = new Int32Array(hTotal);
  for (let k = 0; k < buyers.length; k++) hItems[k] = buyers[k]!;
  for (let k = 0; k < comps; k++) hItems[buyers.length + k] = -1;
  const hGrid = fitGrid(hInner.w, hInner.h, hTotal, 14, 4);
  const hSize = Math.max(2, hGrid.pitch - hGrid.gap);
  for (let k = 0; k < buyers.length; k++) {
    const a = buyers[k]!;
    holderX[a] = hInner.x + (k % hGrid.cols) * hGrid.pitch + hSize * 0.5;
    holderY[a] = hInner.y + Math.floor(k / hGrid.cols) * hGrid.pitch + hSize * 0.5;
  }
  bays.push({
    id: 'holders',
    rect: hRect,
    inner: hInner,
    ...hGrid,
    items: hItems,
    count: buyers.length,
    accent: '#7dd3fc',
    labelEn: 'TICKET HOLDERS',
    labelVi: 'NGƯỜI CÓ VÉ',
    subLabel: comps > 0 ? `+${comps} COMP` : undefined,
    cap: venue.capacity,
    kind: 'stage',
  });

  // Col 2 top: Checked in; bottom: No-shows
  const ciRect: Rect = { x: 304, y: 14, w: 256, h: 354 };
  const ciInner = inset(ciRect, 8, 36, 8);
  const ciGrid = fitGrid(ciInner.w, ciInner.h, checkedIn.length, 14, 4);
  bays.push({
    id: 'checked_in',
    rect: ciRect,
    inner: ciInner,
    ...ciGrid,
    items: Int32Array.from(checkedIn),
    count: checkedIn.length,
    accent: '#34e89e',
    labelEn: 'AT VENUE (CHECK-IN)',
    labelVi: 'ĐÃ CHECK-IN',
    subLabel: buyers.length > 0 ? `${Math.round((checkedIn.length / buyers.length) * 100)}%` : '0%',
    kind: 'checkin',
  });

  const nsRect: Rect = { x: 304, y: 382, w: 256, h: 100 };
  const nsInner = inset(nsRect, 8, 32, 8);
  const nsGrid = fitGrid(nsInner.w, nsInner.h, noShows.length, 12, 4);
  bays.push({
    id: 'no_show',
    rect: nsRect,
    inner: nsInner,
    ...nsGrid,
    items: Int32Array.from(noShows),
    count: noShows.length,
    accent: '#ff5c77',
    labelEn: isRain ? 'NO-SHOW (RAIN)' : 'NO-SHOW',
    labelVi: isRain ? 'VẮNG MẶT (MƯA)' : 'VẮNG MẶT',
    subLabel: buyers.length > 0 ? `${Math.round((noShows.length / buyers.length) * 100)}%` : '0%',
    kind: 'noshow',
  });

  // Shared 5-row vertical slot helper
  const rowH = 86;
  const rowGap = 9;
  const rowY = (k: number) => 14 + k * (rowH + rowGap);

  // Col 3: Ticket tiers
  TIER_ROWS.forEach((tr, k) => {
    const list = byTier.get(tr.code) ?? [];
    const rect: Rect = { x: 594, y: rowY(k), w: 242, h: rowH };
    const inner = inset(rect, 7, 26, 7);
    const grid = fitGrid(inner.w, inner.h, list.length, 12, 4);
    const priceK =
      tr.code === TIER_EB
        ? cfg.prices.ebK
        : tr.code === TIER_STD
          ? cfg.prices.standardK
          : tr.code === TIER_LATE
            ? cfg.prices.lateK
            : tr.code === TIER_DOOR
              ? cfg.prices.doorK
              : cfg.prices.vipK;
    bays.push({
      id: tr.id,
      rect,
      inner,
      ...grid,
      items: Int32Array.from(list),
      count: list.length,
      accent: tr.accent,
      labelEn: tr.en,
      labelVi: tr.vi,
      subLabel: `${priceK}k`,
      kind: 'tier',
      tierCode: tr.code,
    });
  });

  // Col 4: Pre-order merch shelves (exact print, 0 dead stock)
  MERCH_ROWS.forEach((mr, k) => {
    const draft = cfg.merch[mr.item];
    const active = draft.mode === 'preorder' || draft.mode === 'both';
    const list = preByMerch[k]!;
    const rect: Rect = { x: 870, y: rowY(k), w: 244, h: rowH };
    const inner = inset(rect, 7, 26, 7);
    const grid = fitGrid(inner.w, inner.h, list.length, 11, 4);
    bays.push({
      id: `pre_${mr.item}`,
      rect,
      inner,
      ...grid,
      items: Int32Array.from(list),
      count: list.length,
      accent: active ? mr.accent : '#4a5160',
      labelEn: `PRE · ${mr.en}`,
      labelVi: `ĐẶT · ${mr.vi}`,
      subLabel: active ? `D-${cfg.merchLockDays}` : draft.mode === 'off' ? 'OFF' : 'BOOTH',
      kind: 'preorder',
      merchItem: mr.item,
      modeOff: !active,
    });
  });

  // Col 5: Venue booth shelves (sold agents, then -2 leftover slots, then -3 stockout agents)
  MERCH_ROWS.forEach((mr, k) => {
    const draft = cfg.merch[mr.item];
    const active = draft.mode === 'booth' || draft.mode === 'both';
    const sold = boothSoldByMerch[k]!;
    const outs = boothOutByMerch[k]!;
    const stock = active ? Math.max(0, Math.round(draft.boothStock)) : 0;
    const leftover = Math.max(0, stock - sold.length);
    const totalSlots = sold.length + leftover + outs.length;
    const items = new Int32Array(totalSlots);
    const aux = new Int32Array(totalSlots).fill(-1);
    let p = 0;
    for (const a of sold) items[p++] = a;
    for (let u = 0; u < leftover; u++) items[p++] = -2;
    for (const a of outs) {
      aux[p] = a;
      items[p++] = -3;
    }
    const rect: Rect = { x: 1140, y: rowY(k), w: 246, h: rowH };
    const inner = inset(rect, 7, 26, 12);
    const grid = fitGrid(inner.w, inner.h, totalSlots, 11, 4);
    bays.push({
      id: `booth_${mr.item}`,
      rect,
      inner,
      ...grid,
      items,
      auxAgent: aux,
      count: sold.length,
      accent: active ? mr.accent : '#4a5160',
      labelEn: `BOOTH · ${mr.en}`,
      labelVi: `QUẦY · ${mr.vi}`,
      subLabel: active ? `${sold.length}/${stock}` : draft.mode === 'off' ? 'OFF' : 'PRE-ONLY',
      kind: 'booth',
      merchItem: mr.item,
      stock,
      stockouts: outs.length,
      leftover,
      modeOff: !active,
    });
  });

  return { bays, holderX, holderY, paidCount: buyers.length, compCount: comps, checkedIn: checkedIn.length, noShows: noShows.length };
}

export type HitResult =
  | { kind: 'agent'; agent: number; bayId: string; status?: 'stockout' }
  | { kind: 'comp'; bayId: string }
  | { kind: 'leftover'; bayId: string; merchItem?: MerchItem }
  | null;

/** O(1) cell lookup from logical world coordinates into a list of packed bays. */
export function hitTestBays(bays: readonly BayLayout[], wx: number, wy: number): HitResult {
  for (let b = 0; b < bays.length; b++) {
    const bay = bays[b]!;
    const { inner, cols, pitch, items, auxAgent } = bay;
    if (wx < inner.x || wy < inner.y || wx >= inner.x + inner.w || wy >= inner.y + inner.h) continue;
    const col = Math.floor((wx - inner.x) / pitch);
    const row = Math.floor((wy - inner.y) / pitch);
    if (col < 0 || col >= cols || row < 0) continue;
    const idx = row * cols + col;
    if (idx < 0 || idx >= items.length) continue;
    const raw = items[idx]!;
    if (raw >= 0) return { kind: 'agent', agent: raw, bayId: bay.id };
    if (raw === -1) return { kind: 'comp', bayId: bay.id };
    if (raw === -2) return { kind: 'leftover', bayId: bay.id, merchItem: bay.merchItem };
    if (raw === -3 && auxAgent) {
      const a = auxAgent[idx]!;
      if (a >= 0) return { kind: 'agent', agent: a, bayId: bay.id, status: 'stockout' };
    }
  }
  return null;
}
