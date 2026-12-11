/*
  Zoomable, draggable Canvas 2D viewport shared by Section 1 (Campaign Funnel)
  and Section 2 (Show Day & Merch Shelves).
  - Drag to pan at any time.
  - Hold Ctrl + scroll (or click once to focus the viewport, then scroll) to zoom
    smoothly around the cursor without hijacking normal page scrolling.
  - Double-click zooms in at the pointer; pinch-zoom works on touchscreens.
  - Clicking a tile picks that exact individual (or comp / leftover slot).
*/
import { useEffect, useImperativeHandle, useRef, useState, type ForwardedRef } from 'react';
import type { StaffLang } from '../../i18n';
import { INTENT_META, MERCH_META, pickBi, SEGMENT_META, TIER_META } from '../i18n';
import type { Population } from '../model/agents';
import { personaFor, realAlias } from '../model/personas';
import type { WorldState } from '../model/step';
import { AREAS, type ShowDateId } from '../model/types';
import {
  hitTestBays,
  S1_BOUGHT,
  S1_WORLD,
  S2_WORLD,
  type HitResult,
  type ShowDayLayout,
  type StageSnapshot,
} from '../render/layout';
import {
  clampCamera,
  fitCamera,
  focusOnWorldRect,
  makeTransitions,
  renderFunnelCanvas,
  renderShowDayCanvas,
  type Camera,
  type FlyingTile,
  type LegendMode,
} from '../render/tileCanvas';

export type TileViewportHandle = {
  focusAgent: (wx: number, wy: number, targetZoom?: number) => void;
  resetFit: () => void;
};

type Props = {
  ref?: ForwardedRef<TileViewportHandle>;
  variant: 'funnel' | 'showday';
  title: string;
  subtitle?: string;
  pop: Population;
  world: WorldState;
  funnel?: StageSnapshot;
  showday?: ShowDayLayout;
  legendMode: LegendMode;
  onLegendMode?: (m: LegendMode) => void;
  showDate: ShowDateId;
  lang: StaffLang;
  selectedAgent: number;
  onSelectAgent: (agent: number, hit: HitResult) => void;
};

const LEGEND_MODES: readonly { id: LegendMode; en: string; vi: string }[] = [
  { id: 'segment_intent', en: 'Group + Intent', vi: 'Nhóm + Ý định' },
  { id: 'tier_headroom', en: 'Tier / Budget', vi: 'Hạng vé / Ví' },
  { id: 'source_origin', en: 'Source', vi: 'Nguồn mua' },
  { id: 'date_fit', en: 'Date Fit', vi: 'Hợp ngày' },
];

export function TileViewport({
  ref,
  variant,
  title,
  subtitle,
  pop,
  world,
  funnel,
  showday,
  legendMode,
  onLegendMode,
  showDate,
  lang,
  selectedAgent,
  onSelectAgent,
}: Props) {
  const worldDim = variant === 'funnel' ? S1_WORLD : S2_WORLD;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgCacheRef = useRef<{ img: ImageData | null; u32: Uint32Array | null }>({ img: null, u32: null });
  const sizeRef = useRef({ w: 960, h: variant === 'funnel' ? 500 : 468, dpr: 1 });
  const camRef = useRef<Camera>(fitCamera(worldDim.w, worldDim.h, 960, variant === 'funnel' ? 500 : 468));
  const initializedRef = useRef(false);
  const dragRef = useRef<{ id: number; sx: number; sy: number; cx: number; cy: number; moved: boolean } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number; wx: number; wy: number } | null>(null);
  const prevFunnelRef = useRef<StageSnapshot | null>(null);
  const flightsRef = useRef<FlyingTile[]>([]);
  const flightStartRef = useRef(0);
  const hoveredRef = useRef(-1);
  const [zoomPct, setZoomPct] = useState(100);
  const [dragging, setDragging] = useState(false);
  const [active, setActive] = useState(false);
  const [hoverText, setHoverText] = useState<string | null>(null);
  const [hasHoverAgent, setHasHoverAgent] = useState(false);

  const drawRef = useRef<() => void>(() => {});
  const syncZoomBadge = () => {
    const base = fitCamera(worldDim.w, worldDim.h, sizeRef.current.w, sizeRef.current.h).zoom;
    setZoomPct(Math.round((camRef.current.zoom / Math.max(0.01, base)) * 100));
  };

  drawRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const { w, h, dpr } = sizeRef.current;
    const bw = Math.max(1, Math.floor(w * dpr));
    const bh = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const flightT = flightsRef.current.length > 0 ? Math.min(1, (performance.now() - flightStartRef.current) / 380) : 1;
    if (variant === 'funnel' && funnel) {
      renderFunnelCanvas(ctx, imgCacheRef.current, w, h, dpr, camRef.current, funnel, pop, world, legendMode, showDate, lang, selectedAgent, hoveredRef.current, flightsRef.current, flightT);
    } else if (variant === 'showday' && showday) {
      renderShowDayCanvas(ctx, imgCacheRef.current, w, h, dpr, camRef.current, showday, pop, world, legendMode, showDate, lang, selectedAgent, hoveredRef.current);
    }
  };

  // Trigger brief arc animation when funnel day advances on the same population.
  useEffect(() => {
    if (variant !== 'funnel' || !funnel) return;
    const prev = prevFunnelRef.current;
    prevFunnelRef.current = funnel;
    if (!prev || prev.agentBay.length !== funnel.agentBay.length || prev.day === funnel.day) {
      flightsRef.current = [];
      drawRef.current();
      return;
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      flightsRef.current = [];
      drawRef.current();
      return;
    }
    flightsRef.current = makeTransitions(prev, funnel, pop, 240);
    flightStartRef.current = performance.now();
    if (flightsRef.current.length === 0) {
      drawRef.current();
      return;
    }
    let raf = 0;
    const tick = () => {
      drawRef.current();
      if (performance.now() - flightStartRef.current < 400) {
        raf = requestAnimationFrame(tick);
      } else {
        flightsRef.current = [];
        drawRef.current();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [variant, funnel, pop]);

  useEffect(() => {
    drawRef.current();
  }, [showday, legendMode, showDate, lang, selectedAgent, pop, world]);

  // Keep canvas matched to responsive wrapper width.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(200, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { w, h, dpr };
      if (!initializedRef.current) {
        camRef.current = fitCamera(worldDim.w, worldDim.h, w, h);
        initializedRef.current = true;
      } else {
        camRef.current = clampCamera(camRef.current, worldDim.w, worldDim.h, w, h);
      }
      syncZoomBadge();
      drawRef.current();
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [worldDim.w, worldDim.h]);

  const zoomAt = (factor: number, sx: number, sy: number) => {
    const prev = camRef.current;
    const wx = prev.x + sx / prev.zoom;
    const wy = prev.y + sy / prev.zoom;
    const nextZoom = prev.zoom * factor;
    camRef.current = clampCamera(
      { x: wx - sx / nextZoom, y: wy - sy / nextZoom, zoom: nextZoom },
      worldDim.w,
      worldDim.h,
      sizeRef.current.w,
      sizeRef.current.h,
    );
    syncZoomBadge();
    drawRef.current();
  };

  // Non-passive wheel listener active when focused or holding Ctrl/Meta.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey && document.activeElement !== el) return;
      ev.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = ev.deltaY < 0 ? 1.24 : 1 / 1.24;
      zoomAt(factor, ev.clientX - rect.left, ev.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  useImperativeHandle(ref, () => ({
    focusAgent(wx: number, wy: number, targetZoom = 4.2) {
      const { w, h } = sizeRef.current;
      const z = Math.max(camRef.current.zoom, targetZoom);
      camRef.current = clampCamera({ x: wx - w / (2 * z), y: wy - h / (2 * z), zoom: z }, worldDim.w, worldDim.h, w, h);
      syncZoomBadge();
      drawRef.current();
    },
    resetFit() {
      camRef.current = fitCamera(worldDim.w, worldDim.h, sizeRef.current.w, sizeRef.current.h);
      syncZoomBadge();
      drawRef.current();
    },
  }));

  const hitAtClient = (clientX: number, clientY: number): HitResult => {
    const el = hostRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const wx = camRef.current.x + (clientX - rect.left) / camRef.current.zoom;
    const wy = camRef.current.y + (clientY - rect.top) / camRef.current.zoom;
    const bays = variant === 'funnel' ? funnel?.bays : showday?.bays;
    return bays ? hitTestBays(bays, wx, wy) : null;
  };

  const describeHit = (hit: HitResult): string | null => {
    if (!hit) return null;
    if (hit.kind === 'comp') return lang === 'vi' ? 'Vé mời / khách BTC (0₫)' : 'Comp guest pass (0 VND)';
    if (hit.kind === 'leftover') {
      const nm = hit.merchItem ? pickBi(lang, MERCH_META[hit.merchItem].short) : 'Merch';
      return lang === 'vi' ? `Hàng tồn chưa bán · ${nm}` : `Unsold leftover slot · ${nm}`;
    }
    const a = hit.agent;
    const ord = pop.pinnedOrd[a]!;
    const areaKey = AREAS[pop.area[a] ?? 1] ?? 'central';
    const label = ord >= 0 ? realAlias(ord) : personaFor(pop.seed, a, pop.age[a] ?? 1, areaKey).name;
    const seg = SEGMENT_META[pop.seg[a] ?? 4]!.code;
    const extra = hit.status === 'stockout' ? (lang === 'vi' ? ' · HẾT HÀNG TẠI QUẦY' : ' · STOCKOUT AT BOOTH') : '';
    return `[${seg}] ${label} · WTP ~${Math.round(pop.wtpK[a]!)}k${extra}`;
  };

  const handleFocusHero = () => {
    const { w, h } = sizeRef.current;
    if (variant === 'funnel' && funnel) {
      const bought = funnel.bays[S1_BOUGHT];
      if (bought) camRef.current = clampCamera(focusOnWorldRect(bought.rect, w, h, 24), worldDim.w, worldDim.h, w, h);
    } else if (variant === 'showday') {
      camRef.current = clampCamera(focusOnWorldRect({ x: 865, y: 10, w: 525, h: 476 }, w, h, 16), worldDim.w, worldDim.h, w, h);
    }
    syncZoomBadge();
    drawRef.current();
  };

  return (
    <div className={`prj-canvas-card ${active ? 'prj-canvas-card--active' : ''}`}>
      <div className="prj-canvas-head">
        <div className="prj-canvas-title">
          <span>{title}</span>
          {subtitle && <span className="prj-tag prj-tag--muted">{subtitle}</span>}
        </div>
        <div className="prj-group">
          {onLegendMode && (
            <div className="prj-seg" role="group" aria-label={lang === 'vi' ? 'Kiểu tô màu ô' : 'Tile color encoding'}>
              {LEGEND_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`prj-seg__btn ${legendMode === m.id ? 'prj-seg__btn--active' : ''}`}
                  onClick={() => onLegendMode(m.id)}
                >
                  {lang === 'vi' ? m.vi : m.en}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="prj-btn-xs" onClick={() => zoomAt(1 / 1.35, sizeRef.current.w * 0.5, sizeRef.current.h * 0.5)} aria-label="Zoom out">
            −
          </button>
          <span className="px-mono" style={{ fontSize: 11, minWidth: 40, textAlign: 'center', color: 'var(--px-text-dim)' }}>
            {zoomPct}%
          </span>
          <button type="button" className="prj-btn-xs" onClick={() => zoomAt(1.35, sizeRef.current.w * 0.5, sizeRef.current.h * 0.5)} aria-label="Zoom in">
            +
          </button>
          <button
            type="button"
            className="prj-btn-xs"
            onClick={() => {
              camRef.current = fitCamera(worldDim.w, worldDim.h, sizeRef.current.w, sizeRef.current.h);
              syncZoomBadge();
              drawRef.current();
            }}
          >
            {lang === 'vi' ? 'Vừa khung' : 'Fit'}
          </button>
          <button type="button" className="prj-btn-xs prj-btn-xs--primary" onClick={handleFocusHero}>
            {variant === 'funnel' ? (lang === 'vi' ? 'Zoom Đã mua' : 'Focus Bought') : lang === 'vi' ? 'Zoom Quầy merch' : 'Focus Merch'}
          </button>
        </div>
      </div>

      <div
        ref={hostRef}
        tabIndex={0}
        role="img"
        aria-label={title}
        className={`prj-canvas-viewport ${variant === 'showday' ? 'prj-canvas-viewport--s2' : ''} ${dragging ? 'prj-canvas-viewport--dragging' : hasHoverAgent ? 'prj-canvas-viewport--pointer' : ''}`}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        onDoubleClick={(ev) => {
          const rect = ev.currentTarget.getBoundingClientRect();
          zoomAt(2.2, ev.clientX - rect.left, ev.clientY - rect.top);
        }}
        onPointerDown={(ev) => {
          ev.currentTarget.focus({ preventScroll: true });
          ev.currentTarget.setPointerCapture(ev.pointerId);
          pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          if (pointersRef.current.size === 2) {
            const [p1, p2] = Array.from(pointersRef.current.values());
            const rect = ev.currentTarget.getBoundingClientRect();
            const mx = (p1!.x + p2!.x) * 0.5 - rect.left;
            const my = (p1!.y + p2!.y) * 0.5 - rect.top;
            pinchRef.current = {
              dist: Math.hypot(p1!.x - p2!.x, p1!.y - p2!.y) || 1,
              zoom: camRef.current.zoom,
              wx: camRef.current.x + mx / camRef.current.zoom,
              wy: camRef.current.y + my / camRef.current.zoom,
            };
            dragRef.current = null;
            return;
          }
          dragRef.current = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, cx: camRef.current.x, cy: camRef.current.y, moved: false };
        }}
        onPointerMove={(ev) => {
          if (pointersRef.current.has(ev.pointerId)) {
            pointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
          }
          if (pointersRef.current.size === 2 && pinchRef.current) {
            const [p1, p2] = Array.from(pointersRef.current.values());
            const dist = Math.hypot(p1!.x - p2!.x, p1!.y - p2!.y) || 1;
            const rect = ev.currentTarget.getBoundingClientRect();
            const mx = (p1!.x + p2!.x) * 0.5 - rect.left;
            const my = (p1!.y + p2!.y) * 0.5 - rect.top;
            const nz = pinchRef.current.zoom * (dist / pinchRef.current.dist);
            camRef.current = clampCamera(
              { x: pinchRef.current.wx - mx / nz, y: pinchRef.current.wy - my / nz, zoom: nz },
              worldDim.w,
              worldDim.h,
              sizeRef.current.w,
              sizeRef.current.h,
            );
            syncZoomBadge();
            drawRef.current();
            return;
          }
          const d = dragRef.current;
          if (d && d.id === ev.pointerId) {
            const dx = ev.clientX - d.sx;
            const dy = ev.clientY - d.sy;
            if (!d.moved && Math.hypot(dx, dy) > 4) {
              d.moved = true;
              setDragging(true);
            }
            if (d.moved) {
              camRef.current = clampCamera(
                { x: d.cx - dx / camRef.current.zoom, y: d.cy - dy / camRef.current.zoom, zoom: camRef.current.zoom },
                worldDim.w,
                worldDim.h,
                sizeRef.current.w,
                sizeRef.current.h,
              );
              drawRef.current();
              return;
            }
          }
          const hit = hitAtClient(ev.clientX, ev.clientY);
          const nextAgent = hit?.kind === 'agent' ? hit.agent : -1;
          if (nextAgent !== hoveredRef.current) {
            hoveredRef.current = nextAgent;
            setHasHoverAgent(nextAgent >= 0);
            drawRef.current();
          }
          setHoverText(describeHit(hit));
        }}
        onPointerUp={(ev) => {
          pointersRef.current.delete(ev.pointerId);
          if (pointersRef.current.size < 2) pinchRef.current = null;
          const d = dragRef.current;
          if (d && d.id === ev.pointerId) {
            dragRef.current = null;
            setDragging(false);
            if (!d.moved) {
              const hit = hitAtClient(ev.clientX, ev.clientY);
              if (hit?.kind === 'agent') onSelectAgent(hit.agent, hit);
              else onSelectAgent(-1, hit);
            }
          }
        }}
        onPointerCancel={(ev) => {
          pointersRef.current.delete(ev.pointerId);
          pinchRef.current = null;
          dragRef.current = null;
          setDragging(false);
        }}
        onPointerLeave={() => {
          if (hoveredRef.current !== -1) {
            hoveredRef.current = -1;
            setHasHoverAgent(false);
            drawRef.current();
          }
          setHoverText(null);
        }}
      >
        <canvas ref={canvasRef} className="prj-canvas-el" />
        {hoverText && <div className="prj-canvas-tooltip">{hoverText}</div>}
        <div className="prj-canvas-hint">
          {active
            ? lang === 'vi'
              ? 'Cuộn để zoom · Kéo để di chuyển · Chạm ô để xem hồ sơ'
              : 'Scroll to zoom · Drag to pan · Click tile to inspect'
            : lang === 'vi'
              ? 'Nhấp khung hoặc Ctrl + cuộn để zoom · Kéo để di chuyển'
              : 'Click canvas or Ctrl+scroll to zoom · Drag to pan'}
        </div>
      </div>

      <div className="prj-legend-bar">
        <div className="prj-swatches">
          {legendMode === 'segment_intent' && (
            <>
              <span className="prj-group-label">{lang === 'vi' ? 'VIỀN = NHÓM:' : 'OUTLINE:'}</span>
              {SEGMENT_META.map((s) => (
                <span key={s.code} className="prj-swatch">
                  <span className="prj-swatch__box" style={{ border: `2px solid ${s.color}`, background: '#1e232f' }} />
                  {pickBi(lang, s.short)}
                </span>
              ))}
              <span className="prj-group-label" style={{ marginLeft: 4 }}>
                {variant === 'showday'
                  ? lang === 'vi'
                    ? 'MÀU = HẠNG VÉ · CAO = MERCH:'
                    : 'FILL = TIER · HEIGHT = MERCH:'
                  : lang === 'vi'
                    ? 'MÀU ĐẦY:'
                    : 'FILL:'}
              </span>
              {(variant === 'showday' ? TIER_META.slice(1) : INTENT_META.slice(0, 4)).map((it) => (
                <span key={it.key} className="prj-swatch">
                  <span className="prj-swatch__box" style={{ background: it.color }} />
                  {pickBi(lang, it.label)}
                </span>
              ))}
            </>
          )}
          {legendMode === 'tier_headroom' &&
            TIER_META.slice(1).map((t) => (
              <span key={t.key} className="prj-swatch">
                <span className="prj-swatch__box" style={{ background: t.color }} />
                {pickBi(lang, t.label)}
              </span>
            ))}
          {legendMode === 'source_origin' && (
            <>
              {[
                { c: '#5cc8ff', en: 'Wave 2 survey (pinned)', vi: 'Khảo sát Đợt 2 (thật)' },
                { c: '#b388ff', en: 'Wave 1-only fan', vi: 'Fan Đợt 1' },
                { c: '#ffd166', en: 'Partner join (pair)', vi: 'Đi kèm bạn' },
                { c: '#34e89e', en: 'Referral link', vi: 'Link giới thiệu' },
                { c: '#ff8a5b', en: 'Door walk-up', vi: 'Mua tại cổng' },
                { c: '#3f485c', en: 'Cold audience', vi: 'Khách lạnh' },
              ].map((s) => (
                <span key={s.en} className="prj-swatch">
                  <span className="prj-swatch__box" style={{ background: s.c }} />
                  {lang === 'vi' ? s.vi : s.en}
                </span>
              ))}
            </>
          )}
          {legendMode === 'date_fit' && (
            <>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ background: '#34e89e' }} />
                {lang === 'vi' ? 'Chọn ngày diễn này' : 'Picked this show date'}
              </span>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ background: '#b88933' }} />
                {lang === 'vi' ? 'Không chọn ngày này' : 'Different preferred date'}
              </span>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ background: '#5c3340' }} />
                {lang === 'vi' ? 'Ở xa' : 'Remote'}
              </span>
            </>
          )}
        </div>
        <div className="prj-swatches">
          <span className="prj-swatch">
            <span className="prj-swatch__box" style={{ border: '1px solid #5cc8ff', background: '#1e232f', display: 'inline-grid', placeItems: 'center' }}>
              <span style={{ width: 3, height: 3, background: '#fff', display: 'block' }} />
            </span>
            {lang === 'vi' ? 'Chấm trắng = bài khảo sát thật' : 'White dot = real Wave 2 answer'}
          </span>
          {variant === 'showday' && (
            <>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ border: '1px solid #ffd166', background: '#322713' }} />
                Comp
              </span>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ border: '1px solid #3f475b' }} />
                {lang === 'vi' ? 'Tồn kho' : 'Leftover'}
              </span>
              <span className="prj-swatch">
                <span className="prj-swatch__box" style={{ border: '1px solid #ff5c77', background: '#4c1521' }} />
                {lang === 'vi' ? 'Hết hàng' : 'Stockout'}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
