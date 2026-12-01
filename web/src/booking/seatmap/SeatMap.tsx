/*
  The hall as a flat chart that moves like a map.

  - One flat Cloud sheet with a hairline frame on the Paper table. The stage, the seats, row
    letters and level names are all drawn on it; the zoom library moves the
    one wrapper around it, so a pan or a pinch never re-renders React.
  - Drag, glide, pinch, wheel and double tap come from react-zoom-pan-pinch.
    Taps are ours: a tap on seats too small for a finger (or a mouse) zooms
    into that block; once seats are big enough, a tap picks the seat. A drag
    or a pinch is never taken for a tap.
  - Labels and seat numbers change size in a few steps as the zoom changes
    (`data-detail` on the sheet), set straight on the element, so text stays
    readable without per-frame React state.
  - One tab stop for the whole map; arrows move by position; the map follows
    the focused seat.
*/
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { TransformComponent, TransformWrapper, type ReactZoomPanPinchContentRef, type ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import type { Hall, SeatState } from '../../api';
import { useT, type Translate } from '../../i18n';
import { spring } from '../../motion/springs';
import { toggleSeat } from '../store';
import { SeatButton, type SeatLook } from './SeatButton';
import { MapControls } from './MapControls';
import { buildGeometry, layoutKey, nearestSeat, PITCH, SQUARE, seatInDirection, type Box, type Direction, type Geometry } from './geometry';

/** Seat pitch on screen, px. A finger needs this much before a tap picks a seat. */
const TOUCH_PICK = 28;
/** A mouse can pick from this pitch. */
const MOUSE_PICK = 12;
/** Tapping a block zooms until a seat is this big. */
const BLOCK_PITCH = 40;
/** Seat numbers show once the drawn square is this big (the 16 px number is then 11 px). */
const NUMBERS_FROM = 21;
/** Screen room kept above and below the whole-hall view. */
const FIT_ROOM_Y = 12;
const MAX_SCALE = 2;
/** Plus and minus multiply the zoom by this. */
const STEP = 1.6;
/** Pointer travel that turns a tap into a drag, px. */
const DRAG_SLOP = 8;
/** Room kept clear of the controls and the legend when the map follows the focus. */
const FOCUS_MARGIN = 64;

type Size = { w: number; h: number };
type View = { scale: number; x: number; y: number };

type Props = {
  hall: Hall;
  seatIds: string[];
  /** False when no tickets are chosen: the map is to look at only. */
  canPick: boolean;
};

function lookOf(state: SeatState, chosen: boolean): SeatLook {
  if (chosen) return 'yours';
  if (state === 'free') return 'free';
  if (state === 'mine') return 'mine';
  return 'taken';
}

function levelName(t: Translate, id: string): string {
  if (id === 'downstairs') return t('seats.level.downstairs');
  if (id === 'upstairs') return t('seats.level.upstairs');
  return id;
}

function detailOf(scale: number): string {
  const pitch = PITCH * scale;
  return pitch < 16 ? 'tiny' : pitch < 28 ? 'small' : pitch < 52 ? 'comfy' : 'big';
}

export function SeatMap({ hall, seatIds, canPick }: Props) {
  const t = useT();
  const lessMotion = useReducedMotion() ?? false;
  const key = useMemo(() => layoutKey(hall), [hall]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geo = useMemo(() => buildGeometry(hall), [key]);

  // The viewport's size decides the opening view and how far out the map zooms.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((old) => (old && old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="seatmap" ref={box} role="group" aria-label={t('seats.map')}>
      {size && size.w > 0 && size.h > 0 ? (
        <Chart key={key} geo={geo} hall={hall} seatIds={seatIds} canPick={canPick} size={size} lessMotion={lessMotion} />
      ) : null}
    </div>
  );
}

// --- Views ---------------------------------------------------------------------------

/** The scale that shows the whole sheet with a little table around it. */
function fitScale(geo: Geometry, size: Size): number {
  return Math.min((size.w - 16) / geo.width, (size.h - 2 * FIT_ROOM_Y) / geo.height);
}

/** Keep the sheet within bounds, the way the library does with centerZoomedOut. */
function clampView(geo: Geometry, size: Size, view: View): View {
  const cw = geo.width * view.scale;
  const ch = geo.height * view.scale;
  const x = size.w >= cw ? (size.w - cw) / 2 : Math.min(0, Math.max(size.w - cw, view.x));
  const y = size.h >= ch ? (size.h - ch) / 2 : Math.min(0, Math.max(size.h - ch, view.y));
  return { scale: view.scale, x, y };
}

/** A view with the sheet point (cx, cy) in the middle of the viewport. */
function centredOn(geo: Geometry, size: Size, scale: number, cx: number, cy: number): View {
  return clampView(geo, size, { scale, x: size.w / 2 - cx * scale, y: size.h / 2 - cy * scale });
}

function wholeHall(geo: Geometry, size: Size): View {
  return centredOn(geo, size, fitScale(geo, size), geo.width / 2, geo.height / 2);
}

/**
 * Where the map opens. Wide screens see the whole hall. On a phone (seats in
 * the whole view too small for a finger) it opens on the front-centre block,
 * fitted to its width, stage at the top.
 */
function openingView(geo: Geometry, size: Size): View {
  const fit = fitScale(geo, size);
  const touchy = size.w < 700 || window.matchMedia('(pointer: coarse)').matches;
  if (!touchy || PITCH * fit >= TOUCH_PICK) return wholeHall(geo, size);
  const block = geo.front;
  const scale = Math.min(MAX_SCALE, Math.max(fit, (size.w - 16) / (block.right - block.left), TOUCH_PICK / PITCH + 0.02));
  const top = geo.sheet.top - 10; // the sheet's top edge just in view, then the stage
  return clampView(geo, size, { scale, x: size.w / 2 - ((block.left + block.right) / 2) * scale, y: -top * scale });
}

/** Zoomed into one block so its seats are about BLOCK_PITCH, around the point tapped when the block is bigger than the view. */
function blockView(geo: Geometry, size: Size, group: Box, at: { x: number; y: number }, current: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(current, BLOCK_PITCH / PITCH));
  const halfW = size.w / 2 / scale;
  const halfH = size.h / 2 / scale;
  const pick = (lo: number, hi: number, half: number, p: number) =>
    hi - lo <= half * 2 - 32 / scale ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, p));
  return centredOn(geo, size, scale, pick(group.left, group.right, halfW, at.x), pick(group.top, group.bottom, halfH, at.y));
}

// --- The chart -----------------------------------------------------------------------

type ChartProps = Props & { geo: Geometry; size: Size; lessMotion: boolean };

type Gesture = { id: number; type: string; x: number; y: number; moved: boolean; multi: boolean; stopped: boolean };

function Chart({ geo, hall, seatIds, canPick, size, lessMotion }: ChartProps) {
  const t = useT();
  const zoom = useRef<ReactZoomPanPinchContentRef>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const fit = fitScale(geo, size);
  const minScale = Math.min(fit, MAX_SCALE);
  const [opening] = useState(() => openingView(geo, size));
  const view = useRef<View>(opening);

  // Size changed (a phone turned, a window resized): stay within the new limits.
  const touched = useRef(false);
  useEffect(() => {
    const api = zoom.current;
    if (!api) return;
    const next = touched.current ? clampView(geo, size, { ...view.current, scale: Math.max(minScale, view.current.scale) }) : openingView(geo, size);
    api.setTransform(next.x, next.y, next.scale, 0);
  }, [geo, size, minScale]);

  const goTo = useCallback(
    (next: View, ms = 420) => {
      zoom.current?.setTransform(next.x, next.y, next.scale, lessMotion ? 0 : ms, 'easeInOutCubic');
    },
    [lessMotion],
  );

  // --- Seats and their looks ---
  const chosen = useMemo(() => new Set(seatIds), [seatIds]);
  const looks = useMemo(() => {
    const map = new Map<string, SeatLook>();
    for (const s of hall.seats) map.set(s.id, lookOf(s.state, chosen.has(s.id)));
    return map;
  }, [hall, chosen]);

  // --- The one tab stop ---
  const [focusId, setFocusId] = useState<string | null>(null);
  const tabStopId = useMemo(() => {
    if (focusId && geo.byId.has(focusId)) return focusId;
    return seatIds.find((id) => geo.byId.has(id)) ?? hall.seats.find((s) => s.state === 'free')?.id ?? hall.seats[0]?.id ?? null;
  }, [focusId, seatIds, hall, geo]);

  // --- Following the transform without React ---
  const [hover, setHover] = useState<string | null>(null);
  const hoverRef = useRef<string | null>(null);
  hoverRef.current = hover;

  const placeTag = useCallback(() => {
    const el = tag.current;
    const id = hoverRef.current;
    if (!el || !id) return;
    const seat = geo.byId.get(id);
    if (!seat) return;
    const { scale, x, y } = view.current;
    el.style.transform = `translate(${x + seat.cx * scale}px, ${y + (seat.cy - SQUARE / 2) * scale - 6}px)`;
  }, [geo]);

  const applyDetail = useCallback((scale: number) => {
    const el = sheet.current;
    if (!el) return;
    const detail = detailOf(scale);
    if (el.dataset.detail !== detail) el.dataset.detail = detail;
    const numbers = SQUARE * scale >= NUMBERS_FROM ? 'on' : 'off';
    if (el.dataset.numbers !== numbers) el.dataset.numbers = numbers;
  }, []);

  const onTransform = useCallback(
    (_ref: ReactZoomPanPinchRef, state: { scale: number; positionX: number; positionY: number }) => {
      view.current = { scale: state.scale, x: state.positionX, y: state.positionY };
      applyDetail(state.scale);
      placeTag();
    },
    [applyDetail, placeTag],
  );

  useLayoutEffect(() => {
    applyDetail(view.current.scale);
  }, [applyDetail]);
  useLayoutEffect(placeTag, [hover, placeTag]);

  // --- Taps ---
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Set<number>());

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.add(event.pointerId);
    const instance = zoom.current?.instance;
    // A tap that stops a gliding map only stops it.
    const gliding = Boolean(instance?.isAnimating && instance.velocity);
    if (pointers.current.size > 1 && gesture.current) gesture.current.multi = true;
    else gesture.current = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, moved: false, multi: false, stopped: gliding };
    touched.current = true;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.id !== event.pointerId || g.moved) return;
    if (Math.hypot(event.clientX - g.x, event.clientY - g.y) > DRAG_SLOP) g.moved = true;
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  const pick = useCallback(
    (id: string) => {
      if (!canPick) return;
      const look = looks.get(id);
      if (look !== 'free' && look !== 'yours') return;
      toggleSeat(id);
    },
    [canPick, looks],
  );

  const zoomToBlockAt = (clientX: number, clientY: number) => {
    const api = zoom.current;
    if (!api) return;
    const at = api.clientToContent(clientX, clientY);
    const seat = nearestSeat(geo, at.x, at.y, PITCH * 3);
    const group = seat ? geo.groups.get(seat.group) : undefined;
    if (!group) return;
    goTo(blockView(geo, size, group, at, view.current.scale), 560);
  };

  const onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const seatEl = (event.target as Element).closest<HTMLElement>('[data-seat]');
    // Enter or Space on a focused seat.
    if (event.detail === 0) {
      if (seatEl?.dataset.seat) pick(seatEl.dataset.seat);
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.moved || g.multi || g.stopped) return;
    const pitch = PITCH * view.current.scale;
    const enough = g.type === 'mouse' || g.type === 'pen' ? MOUSE_PICK : TOUCH_PICK;
    if (pitch < enough) {
      zoomToBlockAt(event.clientX, event.clientY);
      return;
    }
    if (seatEl?.dataset.seat) pick(seatEl.dataset.seat);
  };

  // --- Hover tag (mouse only) ---
  const onPointerOver = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse') return;
    if (event.buttons !== 0) {
      if (hoverRef.current) setHover(null);
      return;
    }
    const id = (event.target as Element).closest<HTMLElement>('[data-seat]')?.dataset.seat ?? null;
    if (id !== hoverRef.current) setHover(id);
  };
  const onPointerLeave = () => setHover(null);

  // --- Keyboard ---
  const bringIntoView = useCallback(
    (id: string) => {
      const seat = geo.byId.get(id);
      if (!seat) return;
      const { scale, x, y } = view.current;
      if (PITCH * scale < 24) {
        goTo(centredOn(geo, size, Math.max(scale, BLOCK_PITCH / PITCH), seat.cx, seat.cy), 420);
        return;
      }
      const sx = x + seat.cx * scale;
      const sy = y + seat.cy * scale;
      const margin = Math.min(FOCUS_MARGIN, size.w / 4, size.h / 4);
      const dx = sx < margin ? margin - sx : sx > size.w - margin ? size.w - margin - sx : 0;
      const dy = sy < margin ? margin - sy : sy > size.h - margin ? size.h - margin - sy : 0;
      if (dx || dy) goTo(clampView(geo, size, { scale, x: x + dx, y: y + dy }), 260);
    },
    [geo, size, goTo],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const direction = keys[event.key];
    const from = (event.target as Element).closest<HTMLElement>('[data-seat]')?.dataset.seat;
    if (!direction || !from) return;
    event.preventDefault();
    const next = seatInDirection(geo, from, direction);
    if (!next) return;
    setFocusId(next.id);
    sheet.current?.querySelector<HTMLElement>(`[data-seat="${CSS.escape(next.id)}"]`)?.focus({ preventScroll: true });
    bringIntoView(next.id);
  };

  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const el = (event.target as Element).closest<HTMLElement>('[data-seat]');
    const id = el?.dataset.seat;
    if (!id) return;
    if (id !== focusId) setFocusId(id);
    touched.current = true;
    if (el.matches(':focus-visible')) bringIntoView(id);
  };

  // --- Buttons ---
  const zoomBy = (factor: number) => {
    const { scale, x, y } = view.current;
    const next = Math.min(MAX_SCALE, Math.max(minScale, scale * factor));
    const cx = (size.w / 2 - x) / scale;
    const cy = (size.h / 2 - y) / scale;
    touched.current = true;
    goTo(centredOn(geo, size, next, cx, cy), 380);
  };

  const hoverSeat = hover ? hall.seats.find((s) => s.id === hover) : undefined;

  return (
    <>
      <TransformWrapper
        ref={zoom}
        initialScale={opening.scale}
        initialPositionX={opening.x}
        initialPositionY={opening.y}
        minScale={minScale}
        maxScale={MAX_SCALE}
        limitToBounds
        centerZoomedOut
        wheel={{ step: 0.05 }}
        pinch={{ step: 5 }}
        panning={{ velocityDisabled: false }}
        doubleClick={{ step: 0.6, mode: 'zoomIn', animationTime: lessMotion ? 0 : 320, animationType: 'easeOutCubic', excluded: ['seat', 'seat__square', 'seat__number'] }}
        zoomAnimation={{ size: 0.3, animationTime: lessMotion ? 0 : 240, animationType: 'easeOutCubic' }}
        autoAlignment={{ sizeX: 90, sizeY: 90, animationTime: 280, velocityAlignmentTime: 520, animationType: 'easeOutCubic' }}
        velocityAnimation={{ sensitivityTouch: 1.3, sensitivityMouse: 1.1, animationTime: 520, maxAnimationTime: 1100, animationType: 'easeOutQuart' }}
        onTransform={onTransform}
      >
        <TransformComponent wrapperClass="seatmap__viewport" contentClass="seatmap__content" wrapperStyle={{ width: '100%', height: '100%' }}>
          <div
            ref={sheet}
            className="chart"
            data-pick={canPick ? 'on' : 'off'}
            style={{ width: geo.width, height: geo.height }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onPointerOver={onPointerOver}
            onPointerLeave={onPointerLeave}
            onClick={onClick}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
          >
            <Paper geo={geo} stageLabel={t('seats.stage')} levelLabels={geo.levels.map((l) => levelName(t, l.id))} />
            {geo.seats.map((s) => {
              const look = looks.get(s.id) ?? 'taken';
              return (
                <SeatButton
                  key={s.id}
                  id={s.id}
                  number={s.number}
                  cx={s.cx}
                  cy={s.cy}
                  look={look}
                  label={`${t('seats.seat', { row: s.row, number: s.number })}, ${t(look === 'yours' ? 'seats.seat.yours' : look === 'free' ? 'seats.seat.free' : 'seats.seat.taken')}`}
                  tabStop={s.id === tabStopId}
                  lessMotion={lessMotion}
                />
              );
            })}
          </div>
        </TransformComponent>
      </TransformWrapper>

      <div className="seatmap__tag" ref={tag} aria-hidden="true">
        <AnimatePresence>
          {hoverSeat ? (
            <m.div
              key="tag"
              className="seatmap__tag-body"
              initial={lessMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={spring.calm}
            >
              {t('seats.seat', { row: hoverSeat.row, number: hoverSeat.number })}
            </m.div>
          ) : null}
        </AnimatePresence>
      </div>

      <MapControls
        onZoomIn={() => zoomBy(STEP)}
        onZoomOut={() => zoomBy(1 / STEP)}
        onReset={() => {
          touched.current = true;
          goTo(wholeHall(geo, size), 520);
        }}
      />
    </>
  );
}

// --- What is printed on the sheet ---------------------------------------------------------

type PaperProps = { geo: Geometry; stageLabel: string; levelLabels: string[] };

const Paper = memo(function Paper({ geo, stageLabel, levelLabels }: PaperProps) {
  const { sheet, stage } = geo;
  return (
    <>
      <div
        className="chart__sheet"
        aria-hidden="true"
        style={{ left: sheet.left, top: sheet.top, width: sheet.right - sheet.left, height: sheet.bottom - sheet.top }}
      />
      <div
        className="chart__stage"
        style={{ left: stage.left, top: stage.top, width: stage.right - stage.left, height: stage.bottom - stage.top }}
      >
        <span>{stageLabel}</span>
      </div>
      {geo.rows.map((r) => (
        <span key={r.key} className="chart__row" aria-hidden="true" style={{ left: r.cx, top: r.cy }}>
          {r.letter}
        </span>
      ))}
      {geo.levels.map((l, i) => (
        <span key={l.id} className="chart__level" aria-hidden="true" style={{ left: l.left, top: l.cy }}>
          {levelLabels[i]}
        </span>
      ))}
    </>
  );
});
