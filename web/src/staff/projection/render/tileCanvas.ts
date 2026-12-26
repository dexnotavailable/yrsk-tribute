/*
  High-speed pixel-tile Canvas 2D renderer using a viewport-sized ImageData
  (Uint32Array ABGR) layer for crisp integer squares up to 50,000+ agents,
  topped with vector crisp-edge bay labels, directional arrows, flying stage
  transition particles, stock meters, and partner-link focus crosshairs.
*/
import type { StaffLang } from '../../i18n';
import type { Population } from '../model/agents';
import type { WorldState } from '../model/step';
import { F_BOUGHT, INTENT_REMOTE, type ShowDateId } from '../model/types';
import { S1_BOUGHT, S1_WORLD, S2_WORLD, type BayLayout, type ShowDayLayout, type StageSnapshot } from './layout';

export type LegendMode = 'segment_intent' | 'tier_headroom' | 'source_origin' | 'date_fit';

export type Camera = {
  /** World X / Y at the top-left corner of the viewport. */
  x: number;
  y: number;
  /** CSS pixels per world unit. */
  zoom: number;
};

export type FlyingTile = {
  agent: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  arc: number;
  delay: number;
};

/** Pack hex RGB "#rrggbb" into little-endian Canvas ImageData Uint32 (0xAABBGGRR). */
function abgr(hex: string, alpha = 255): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return ((alpha & 255) << 24) | (b << 16) | (g << 8) | r;
}

const BG_CANVAS = abgr('#111318');
const BG_BAY = abgr('#171a22');
const BG_BAY_OFF = abgr('#14161c');
const TILE_EMPTY = abgr('#1e232f');
const BORDER_BAY = abgr('#303646');
const BORDER_STOCK_LEFT = abgr('#3f475b');
const COL_WHITE = abgr('#ffffff');
const COL_COMP_OUT = abgr('#ffd166');
const COL_COMP_IN = abgr('#322713');
const COL_STOCKOUT = abgr('#ff5c77');
const COL_STOCKOUT_DARK = abgr('#4c1521');

const SEG_ABGR = [abgr('#5cc8ff'), abgr('#34e89e'), abgr('#b388ff'), abgr('#ffd166'), abgr('#6e788d')] as const;
const SEG_HEX = ['#5cc8ff', '#34e89e', '#b388ff', '#ffd166', '#8490a6'] as const;
const INTENT_ABGR = [abgr('#34e89e'), abgr('#5cc8ff'), abgr('#ffd166'), abgr('#ff8a5b'), abgr('#3e4960'), abgr('#5c3947')] as const;
const TIER_ABGR = [abgr('#3a4254'), abgr('#34e89e'), abgr('#5cc8ff'), abgr('#b388ff'), abgr('#ff8a5b'), abgr('#ffd166')] as const;

const SRC_PINNED = abgr('#5cc8ff');
const SRC_W1 = abgr('#b388ff');
const SRC_PARTNER = abgr('#ffd166');
const SRC_REF = abgr('#34e89e');
const SRC_DOOR = abgr('#ff8a5b');
const SRC_COLD = abgr('#3f485c');

const FIT_YES = abgr('#34e89e');
const FIT_NO = abgr('#b88933');
const FIT_REMOTE = abgr('#5c3340');

const DATE_BIT: Record<ShowDateId, number> = { '2027-04-03': 0, '2027-04-04': 1, '2027-04-10': 2, '2027-04-11': 3 };

function fillRectU32(buf: Uint32Array, bw: number, bh: number, x0: number, y0: number, x1: number, y1: number, col: number): void {
  const cx0 = x0 < 0 ? 0 : x0;
  const cy0 = y0 < 0 ? 0 : y0;
  const cx1 = x1 > bw ? bw : x1;
  const cy1 = y1 > bh ? bh : y1;
  if (cx0 >= cx1 || cy0 >= cy1) return;
  for (let y = cy0; y < cy1; y++) {
    buf.fill(col, y * bw + cx0, y * bw + cx1);
  }
}

function strokeRectU32(buf: Uint32Array, bw: number, bh: number, x0: number, y0: number, x1: number, y1: number, t: number, col: number): void {
  fillRectU32(buf, bw, bh, x0, y0, x1, y0 + t, col);
  fillRectU32(buf, bw, bh, x0, y1 - t, x1, y1, col);
  fillRectU32(buf, bw, bh, x0, y0 + t, x0 + t, y1 - t, col);
  fillRectU32(buf, bw, bh, x1 - t, y0 + t, x1, y1 - t, col);
}

function tileColors(
  pop: Population,
  st: WorldState,
  a: number,
  boughtNow: boolean,
  mode: LegendMode,
  showBitMask: number,
  showDayView: boolean,
): { outline: number; fill: number; ratio: number } {
  const seg = pop.seg[a] ?? 4;
  const segCol = SEG_ABGR[seg] ?? SEG_ABGR[4];
  if (mode === 'tier_headroom') {
    const t = boughtNow ? st.tier[a]! : 0;
    const wtpCol = pop.wtpK[a]! >= 350 ? TIER_ABGR[5] : pop.wtpK[a]! >= 250 ? TIER_ABGR[3] : pop.wtpK[a]! >= 200 ? TIER_ABGR[2] : pop.wtpK[a]! >= 150 ? TIER_ABGR[1] : TIER_ABGR[0];
    const ratio = showDayView ? Math.min(1, 0.25 + st.show.merchSpendK[a]! / 320) : Math.max(0.12, Math.min(1, pop.wtpK[a]! / 420));
    return { outline: segCol, fill: boughtNow ? (TIER_ABGR[t] ?? TIER_ABGR[2]) : wtpCol, ratio };
  }
  if (mode === 'source_origin') {
    const via = boughtNow ? st.via[a]! : 0;
    let c = SRC_COLD;
    let ratio = 0.22;
    if (via === 2) {
      c = SRC_PARTNER;
      ratio = 1;
    } else if (via === 3) {
      c = SRC_REF;
      ratio = 1;
    } else if (via === 4) {
      c = SRC_DOOR;
      ratio = 1;
    } else if (pop.pinnedOrd[a]! >= 0) {
      c = SRC_PINNED;
      ratio = boughtNow ? 1 : 0.78;
    } else if (pop.wave1[a]! > 0) {
      c = SRC_W1;
      ratio = boughtNow ? 1 : 0.58;
    } else if (boughtNow) {
      c = segCol;
      ratio = 0.9;
    }
    return { outline: c, fill: c, ratio };
  }
  if (mode === 'date_fit') {
    if (pop.loc[a] === 3 || pop.intent[a] === INTENT_REMOTE) return { outline: FIT_REMOTE, fill: FIT_REMOTE, ratio: 0.2 };
    const ok = pop.dates[a]! === 0 || (pop.dates[a]! & showBitMask) !== 0;
    return { outline: segCol, fill: ok ? FIT_YES : FIT_NO, ratio: ok ? (boughtNow ? 1 : 0.75) : 0.3 };
  }
  // Default: segment_intent — outline encodes community segment, fill tint encodes intent (or tier once bought), fill height is propensity meter (or merch spend on show day).
  const intent = pop.intent[a] ?? 4;
  const fill = boughtNow ? (TIER_ABGR[st.tier[a]!] ?? TIER_ABGR[1]) : (INTENT_ABGR[intent] ?? INTENT_ABGR[4]);
  const ratio = showDayView
    ? Math.max(0.28, Math.min(1, 0.28 + st.show.merchSpendK[a]! / 300))
    : boughtNow
      ? 1
      : Math.max(intent < 4 ? 0.2 : 0.14, Math.min(1, st.meter[a]! > 0 ? st.meter[a]! : pop.fandom[a]! * 0.45));
  return { outline: segCol, fill, ratio };
}

function drawBayTiles(
  buf: Uint32Array,
  bw: number,
  bh: number,
  bay: BayLayout,
  cam: Camera,
  dpr: number,
  pop: Population,
  st: WorldState,
  mode: LegendMode,
  showBitMask: number,
  day: number,
  showDayView: boolean,
  selected: number,
): void {
  const scale = cam.zoom * dpr;
  const bx0 = Math.floor((bay.rect.x - cam.x) * scale);
  const by0 = Math.floor((bay.rect.y - cam.y) * scale);
  const bx1 = Math.floor((bay.rect.x + bay.rect.w - cam.x) * scale);
  const by1 = Math.floor((bay.rect.y + bay.rect.h - cam.y) * scale);
  if (bx1 < 0 || by1 < 0 || bx0 >= bw || by0 >= bh) return;

  fillRectU32(buf, bw, bh, bx0, by0, bx1, by1, bay.modeOff ? BG_BAY_OFF : BG_BAY);
  const borderT = Math.max(1, Math.round(dpr));
  strokeRectU32(buf, bw, bh, bx0, by0, bx1, by1, borderT, BORDER_BAY);
  fillRectU32(buf, bw, bh, bx0, by0, bx1, by0 + Math.max(2, Math.round(2.5 * dpr)), abgr(bay.accent));

  const { inner, cols, pitch, gap, items } = bay;
  const pPx = pitch * scale;
  const sizeW = Math.max(0.75, pitch - gap);
  const sPx = Math.max(1, Math.round(sizeW * scale));

  // Visible cell bounds (fast viewport culling when zoomed way in)
  const visC0 = Math.max(0, Math.floor((cam.x - inner.x) / pitch) - 1);
  const visC1 = Math.min(cols - 1, Math.ceil((cam.x + bw / scale - inner.x) / pitch));
  const visR0 = Math.max(0, Math.floor((cam.y - inner.y) / pitch) - 1);
  const totalRows = Math.ceil(items.length / cols);
  const visR1 = Math.min(totalRows - 1, Math.ceil((cam.y + bh / scale - inner.y) / pitch));
  if (visC0 > visC1 || visR0 > visR1) return;

  const baseSX = (inner.x - cam.x) * scale;
  const baseSY = (inner.y - cam.y) * scale;
  const detailed = sPx >= 4;
  const dotReady = sPx >= 6;
  const border = sPx >= 12 ? 2 : 1;

  for (let r = visR0; r <= visR1; r++) {
    const sy = Math.floor(baseSY + r * pPx);
    const sy1 = sy + sPx;
    const rowOff = r * cols;
    const cEnd = Math.min(visC1, items.length - rowOff - 1);
    for (let c = visC0; c <= cEnd; c++) {
      const sx = Math.floor(baseSX + c * pPx);
      const sx1 = sx + sPx;
      const raw = items[rowOff + c]!;

      if (raw === -1) {
        // Comp guest tile
        if (detailed) {
          fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, COL_COMP_IN);
          strokeRectU32(buf, bw, bh, sx, sy, sx1, sy1, 1, COL_COMP_OUT);
        } else {
          fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, COL_COMP_OUT);
        }
        continue;
      }
      if (raw === -2) {
        // Unsold leftover booth slot
        if (detailed) {
          strokeRectU32(buf, bw, bh, sx, sy, sx1, sy1, 1, BORDER_STOCK_LEFT);
        } else {
          fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, BORDER_STOCK_LEFT);
        }
        continue;
      }
      if (raw === -3) {
        // Stockout buyer slot
        const aux = bay.auxAgent?.[rowOff + c] ?? -1;
        fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, detailed ? COL_STOCKOUT_DARK : COL_STOCKOUT);
        if (detailed) strokeRectU32(buf, bw, bh, sx, sy, sx1, sy1, border, aux === selected ? COL_WHITE : COL_STOCKOUT);
        continue;
      }

      const boughtNow = showDayView ? (st.flags[raw]! & F_BOUGHT) !== 0 : st.dayBought[raw]! <= day;
      const { outline, fill, ratio } = tileColors(pop, st, raw, boughtNow, mode, showBitMask, showDayView);
      const isPinned = pop.pinnedOrd[raw]! >= 0;

      if (!detailed) {
        fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, isPinned && sPx >= 2 ? COL_WHITE : boughtNow ? fill : mode === 'segment_intent' ? outline : fill);
        continue;
      }

      fillRectU32(buf, bw, bh, sx, sy, sx1, sy1, TILE_EMPTY);
      const innerH = sPx - border * 2;
      if (innerH > 0) {
        const fillH = Math.max(1, Math.round(innerH * ratio));
        fillRectU32(buf, bw, bh, sx + border, sy1 - border - fillH, sx1 - border, sy1 - border, fill);
      }
      strokeRectU32(buf, bw, bh, sx, sy, sx1, sy1, border, raw === selected ? COL_WHITE : outline);
      if (dotReady && isPinned) {
        const dot = sPx >= 12 ? 2 : 1;
        const mx = Math.floor((sx + sx1 - dot) * 0.5);
        const my = Math.floor((sy + sy1 - dot) * 0.5);
        fillRectU32(buf, bw, bh, mx, my, mx + dot, my + dot, COL_WHITE);
      }
    }
  }
}

export function fitCamera(worldW: number, worldH: number, viewW: number, viewH: number): Camera {
  const zx = viewW / worldW;
  const zy = viewH / worldH;
  const zoom = Math.max(0.25, Math.min(zx, zy));
  return {
    x: (worldW - viewW / zoom) * 0.5,
    y: (worldH - viewH / zoom) * 0.5,
    zoom,
  };
}

export function clampCamera(cam: Camera, worldW: number, worldH: number, viewW: number, viewH: number): Camera {
  const minZ = Math.min(viewW / worldW, viewH / worldH) * 0.85;
  const maxZ = 14;
  const zoom = Math.max(minZ, Math.min(maxZ, cam.zoom));
  const visW = viewW / zoom;
  const visH = viewH / zoom;
  const pad = 80;
  const x = visW >= worldW ? (worldW - visW) * 0.5 : Math.max(-pad, Math.min(worldW - visW + pad, cam.x));
  const y = visH >= worldH ? (worldH - visH) * 0.5 : Math.max(-pad, Math.min(worldH - visH + pad, cam.y));
  return { x, y, zoom };
}

export function focusOnWorldRect(r: { x: number; y: number; w: number; h: number }, viewW: number, viewH: number, pad = 28): Camera {
  const zx = viewW / (r.w + pad * 2);
  const zy = viewH / (r.h + pad * 2);
  const zoom = Math.max(0.5, Math.min(10, Math.min(zx, zy)));
  return {
    x: r.x + r.w * 0.5 - viewW / (2 * zoom),
    y: r.y + r.h * 0.5 - viewH / (2 * zoom),
    zoom,
  };
}

export function makeTransitions(prev: StageSnapshot, next: StageSnapshot, pop: Population, maxParticles = 260): FlyingTile[] {
  const moved: number[] = [];
  for (let i = 0; i < pop.n; i++) {
    // A tile with no size is not on screen (left out of this world), so it has nowhere to fly from.
    if (prev.agentBay[i] !== next.agentBay[i] && prev.agentSize[i]! > 0 && next.agentSize[i]! > 0) moved.push(i);
  }
  if (moved.length === 0) return [];
  const stride = Math.max(1, Math.ceil(moved.length / maxParticles));
  const out: FlyingTile[] = [];
  for (let k = 0; k < moved.length && out.length < maxParticles; k += stride) {
    const a = moved[k]!;
    const dx = next.agentX[a]! - prev.agentX[a]!;
    out.push({
      agent: a,
      x0: prev.agentX[a]!,
      y0: prev.agentY[a]!,
      x1: next.agentX[a]!,
      y1: next.agentY[a]!,
      color: next.agentBay[a] === S1_BOUGHT ? '#34e89e' : (SEG_HEX[pop.seg[a] ?? 0] ?? '#7dd3fc'),
      arc: Math.min(48, Math.max(10, Math.abs(dx) * 0.08)) * (out.length % 2 === 0 ? -1 : 1),
      delay: (out.length % 7) * 0.035,
    });
  }
  return out;
}

function drawArrows(ctx: CanvasRenderingContext2D, cam: Camera, pairs: readonly [number, number, number][]): void {
  ctx.save();
  ctx.fillStyle = '#50596e';
  for (const [x1, x2, y] of pairs) {
    const sx = ((x1 + x2) * 0.5 - cam.x) * cam.zoom;
    const sy = (y - cam.y) * cam.zoom;
    const sz = Math.max(3, Math.min(9, 5.5 * cam.zoom));
    ctx.beginPath();
    ctx.moveTo(sx - sz * 0.7, sy - sz);
    ctx.lineTo(sx + sz * 0.85, sy);
    ctx.lineTo(sx - sz * 0.7, sy + sz);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawBayHeaders(ctx: CanvasRenderingContext2D, cam: Camera, bays: readonly BayLayout[], lang: StaffLang, compact: boolean): void {
  ctx.save();
  ctx.textBaseline = 'middle';
  for (const bay of bays) {
    const x = (bay.rect.x - cam.x) * cam.zoom;
    const y = (bay.rect.y - cam.y) * cam.zoom;
    const w = bay.rect.w * cam.zoom;
    if (w < 38) continue;
    const titleSize = Math.max(8, Math.min(13, (compact ? 8.8 : 9.8) * cam.zoom));
    const countSize = Math.max(9, Math.min(15, (compact ? 10.5 : 12) * cam.zoom));
    const padX = 7 * cam.zoom;
    const label = lang === 'vi' ? bay.labelVi : bay.labelEn;

    ctx.font = `700 ${titleSize}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.fillStyle = bay.modeOff ? '#5c6375' : bay.accent;
    ctx.textAlign = 'left';
    ctx.fillText(label, x + padX, y + (compact ? 13 : 13.5) * cam.zoom, w - padX * 2 - (compact ? 42 : 0));

    if (compact) {
      ctx.font = `700 ${countSize}px "Cascadia Mono", ui-monospace, monospace`;
      ctx.fillStyle = bay.modeOff ? '#5c6375' : '#f4f5f7';
      ctx.textAlign = 'right';
      const rightTxt = bay.subLabel ?? String(bay.count);
      ctx.fillText(rightTxt, x + w - padX, y + 13 * cam.zoom);

      if (bay.kind === 'booth' && !bay.modeOff && bay.stock !== undefined) {
        const barX = x + padX;
        const barY = y + (bay.rect.h - 7.5) * cam.zoom;
        const barW = w - padX * 2;
        const barH = Math.max(2.5, 4 * cam.zoom);
        ctx.fillStyle = '#0e1015';
        ctx.fillRect(barX, barY, barW, barH);
        const fillW = bay.stock > 0 ? Math.min(1, bay.count / bay.stock) * barW : 0;
        ctx.fillStyle = bay.stockouts && bay.stockouts > 0 ? '#ff5c77' : bay.accent;
        ctx.fillRect(barX, barY, fillW, barH);
      }
    } else {
      ctx.font = `700 ${countSize}px "Cascadia Mono", ui-monospace, monospace`;
      ctx.fillStyle = '#f4f5f7';
      ctx.textAlign = 'left';
      const cnt = bay.cap !== undefined ? `${bay.count} / ${bay.cap}` : bay.count.toLocaleString('en-US');
      ctx.fillText(cnt, x + padX, y + 26.5 * cam.zoom);
      if (bay.subLabel) {
        ctx.font = `700 ${Math.max(8, titleSize * 0.88)}px "Cascadia Mono", ui-monospace, monospace`;
        ctx.fillStyle = '#b4b9c5';
        ctx.textAlign = 'right';
        ctx.fillText(bay.subLabel, x + w - padX, y + 26.5 * cam.zoom);
      }
    }
  }
  ctx.restore();
}

function drawCrosshair(ctx: CanvasRenderingContext2D, cam: Camera, wx: number, wy: number, size: number, color: string, label?: string): void {
  const sx = (wx - cam.x) * cam.zoom;
  const sy = (wy - cam.y) * cam.zoom;
  const r = Math.max(6, size * cam.zoom * 0.65 + 3);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(Math.round(sx - r), Math.round(sy - r), Math.round(r * 2), Math.round(r * 2));
  if (label) {
    ctx.font = '700 10px "Cascadia Mono", ui-monospace, monospace';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = '#0e1015';
    ctx.fillRect(sx - tw * 0.5 - 4, sy - r - 18, tw + 8, 15);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(sx - tw * 0.5 - 4, sy - r - 18, tw + 8, 15);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, sx, sy - r - 10.5);
  }
  ctx.restore();
}

export function renderFunnelCanvas(
  ctx: CanvasRenderingContext2D,
  imgCache: { img: ImageData | null; u32: Uint32Array | null },
  viewW: number,
  viewH: number,
  dpr: number,
  cam: Camera,
  snap: StageSnapshot,
  pop: Population,
  st: WorldState,
  mode: LegendMode,
  showDate: ShowDateId,
  lang: StaffLang,
  selected: number,
  hovered: number,
  flights: readonly FlyingTile[],
  flightT: number,
): void {
  const bw = Math.max(1, Math.floor(viewW * dpr));
  const bh = Math.max(1, Math.floor(viewH * dpr));
  if (!imgCache.img || imgCache.img.width !== bw || imgCache.img.height !== bh) {
    imgCache.img = ctx.createImageData(bw, bh);
    imgCache.u32 = new Uint32Array(imgCache.img.data.buffer);
  }
  const buf = imgCache.u32!;
  buf.fill(BG_CANVAS);

  const mask = 1 << (DATE_BIT[showDate] ?? 3);
  for (const bay of snap.bays) {
    drawBayTiles(buf, bw, bh, bay, cam, dpr, pop, st, mode, mask, snap.day, false, selected);
  }
  ctx.putImageData(imgCache.img, 0, 0);

  ctx.save();
  ctx.scale(dpr, dpr);
  drawArrows(ctx, cam, [
    [530, 554, S1_WORLD.h * 0.5],
    [666, 690, S1_WORLD.h * 0.5],
    [894, 918, S1_WORLD.h * 0.5],
    [1044, 1068, S1_WORLD.h * 0.5],
    [1154, 1178, 220],
  ]);
  drawBayHeaders(ctx, cam, snap.bays, lang, false);

  // Flying pixel transition arcs
  if (flights.length > 0 && flightT < 1) {
    for (const f of flights) {
      const local = Math.max(0, Math.min(1, (flightT - f.delay) / Math.max(0.1, 1 - f.delay)));
      if (local <= 0 || local >= 1) continue;
      const ease = 1 - (1 - local) * (1 - local);
      const wx = f.x0 + (f.x1 - f.x0) * ease;
      const wy = f.y0 + (f.y1 - f.y0) * ease + Math.sin(local * Math.PI) * f.arc;
      const sx = (wx - cam.x) * cam.zoom;
      const sy = (wy - cam.y) * cam.zoom;
      const sz = Math.max(3, 5 * cam.zoom);
      ctx.fillStyle = f.color;
      ctx.fillRect(Math.round(sx - sz * 0.5), Math.round(sy - sz * 0.5), Math.round(sz), Math.round(sz));
    }
  }

  if (hovered >= 0 && hovered < pop.n && hovered !== selected && snap.agentSize[hovered]! > 0) {
    drawCrosshair(ctx, cam, snap.agentX[hovered]!, snap.agentY[hovered]!, snap.agentSize[hovered]!, 'rgba(255,255,255,0.65)');
  }
  if (selected >= 0 && selected < pop.n && snap.agentSize[selected]! > 0) {
    const partner = pop.dyad[selected]!;
    if (partner >= 0 && partner < pop.n && snap.agentSize[partner]! > 0) {
      const x0 = (snap.agentX[selected]! - cam.x) * cam.zoom;
      const y0 = (snap.agentY[selected]! - cam.y) * cam.zoom;
      const x1 = (snap.agentX[partner]! - cam.x) * cam.zoom;
      const y1 = (snap.agentY[partner]! - cam.y) * cam.zoom;
      ctx.save();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, Math.min(y0, y1) - 34, x1, y1);
      ctx.stroke();
      ctx.restore();
      drawCrosshair(ctx, cam, snap.agentX[partner]!, snap.agentY[partner]!, snap.agentSize[partner]!, '#ffd166', lang === 'vi' ? 'BẠN ĐI CÙNG' : 'PARTNER');
    }
    drawCrosshair(ctx, cam, snap.agentX[selected]!, snap.agentY[selected]!, snap.agentSize[selected]!, '#ffffff');
  }
  ctx.restore();
}

export function renderShowDayCanvas(
  ctx: CanvasRenderingContext2D,
  imgCache: { img: ImageData | null; u32: Uint32Array | null },
  viewW: number,
  viewH: number,
  dpr: number,
  cam: Camera,
  layout: ShowDayLayout,
  pop: Population,
  st: WorldState,
  mode: LegendMode,
  showDate: ShowDateId,
  lang: StaffLang,
  selected: number,
  hovered: number,
): void {
  const bw = Math.max(1, Math.floor(viewW * dpr));
  const bh = Math.max(1, Math.floor(viewH * dpr));
  if (!imgCache.img || imgCache.img.width !== bw || imgCache.img.height !== bh) {
    imgCache.img = ctx.createImageData(bw, bh);
    imgCache.u32 = new Uint32Array(imgCache.img.data.buffer);
  }
  const buf = imgCache.u32!;
  buf.fill(BG_CANVAS);

  const mask = 1 << (DATE_BIT[showDate] ?? 3);
  for (const bay of layout.bays) {
    drawBayTiles(buf, bw, bh, bay, cam, dpr, pop, st, mode, mask, 32000, true, selected);
  }
  ctx.putImageData(imgCache.img, 0, 0);

  ctx.save();
  ctx.scale(dpr, dpr);
  drawArrows(ctx, cam, [
    [270, 304, 210],
    [560, 594, S2_WORLD.h * 0.5],
    [836, 870, S2_WORLD.h * 0.5],
    [1114, 1140, S2_WORLD.h * 0.5],
  ]);
  drawBayHeaders(ctx, cam, layout.bays.slice(0, 3), lang, false);
  drawBayHeaders(ctx, cam, layout.bays.slice(3), lang, true);

  // Highlight every copy of the selected/hovered ticket holder across bays so merch purchases pop.
  const highlight = (target: number, color: string) => {
    if (target < 0) return;
    for (const bay of layout.bays) {
      const { inner, cols, pitch, gap, items, auxAgent } = bay;
      const sz = Math.max(2, pitch - gap);
      for (let k = 0; k < items.length; k++) {
        const a = items[k] === -3 && auxAgent ? auxAgent[k]! : items[k]!;
        if (a !== target) continue;
        const wx = inner.x + (k % cols) * pitch + sz * 0.5;
        const wy = inner.y + Math.floor(k / cols) * pitch + sz * 0.5;
        drawCrosshair(ctx, cam, wx, wy, sz, color);
      }
    }
  };
  if (hovered >= 0 && hovered !== selected) highlight(hovered, 'rgba(255,255,255,0.55)');
  if (selected >= 0) highlight(selected, '#ffffff');
  ctx.restore();
}
