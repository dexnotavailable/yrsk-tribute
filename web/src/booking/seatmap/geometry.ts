/*
  The paper chart's geometry: where every seat, row letter, level name and the
  stage sit on the sheet, in sheet pixels at zoom 1. Worked out once per
  layout (the seat positions never move; only their states change), so a
  fresh `GET /hall` every 20 seconds does not rebuild any of this.

  Units: the server's layout units (docs/api.md, GET /hall): one seat is 10
  units wide, the stage is above y = 0, bigger y is further back.
*/
import type { Hall, Seat } from '../../api';

/** Sheet pixels per layout unit at zoom 1. One seat (10 units) is 40 px. */
export const UNIT = 4;
/** One seat's cell, centre to centre across a row, in sheet pixels. Taps and thresholds measure this. */
export const PITCH = 10 * UNIT;
/** The drawn square inside the cell. */
export const SQUARE = 30;

/** Room on the sheet, in layout units. */
const MARGIN = 13; // paper around everything
const LETTER_GAP = 11; // from a row's end seat to its letter
const STAGE_H = 15;
const STAGE_GAP = 22; // stage to the first row
/** The table showing around the sheet at its edges, in sheet pixels. Bounds stop here. */
export const TABLE = 28;

export type PlacedSeat = {
  id: string;
  row: string;
  number: number;
  level: string;
  /** level + block: the group a tap zooms into. */
  group: string;
  /** Cell centre in sheet px. */
  cx: number;
  cy: number;
};

export type RowMark = { key: string; letter: string; cx: number; cy: number };
export type LevelMark = { id: string; cx: number; cy: number; /** Left edge of the first seat column, sheet px. */ left: number };
export type Box = { left: number; top: number; right: number; bottom: number };

export type Geometry = {
  /** Content size: the sheet plus the table around it. */
  width: number;
  height: number;
  sheet: Box;
  stage: Box;
  seats: PlacedSeat[];
  byId: Map<string, PlacedSeat>;
  rows: RowMark[];
  levels: LevelMark[];
  /** Each group's box around its seat cells. */
  groups: Map<string, Box>;
  /** The front block nearest the middle, with its row letters: the phone opens fitted to it. Of two that tie, the left one. */
  front: Box;
};

/** A string that changes only when seat positions change, so geometry is rebuilt only then. */
export function layoutKey(hall: Hall): string {
  return `${hall.layout.id}:${hall.seats.length}:${hall.seats.map((s) => `${s.id}@${s.x},${s.y}`).join('|')}`;
}

export function buildGeometry(hall: Hall): Geometry {
  const seats = hall.seats;
  const xs = seats.map((s) => s.x);
  const ys = seats.map((s) => s.y);
  const minX = Math.min(...xs) - 5;
  const maxX = Math.max(...xs) + 5;
  const minY = Math.min(...ys) - 6;
  const maxY = Math.max(...ys) + 6;

  // Layout unit -> sheet px. The sheet starts MARGIN + letters left of the leftmost seat edge.
  const ox = minX - LETTER_GAP - 5 - MARGIN;
  const oy = minY - STAGE_GAP - STAGE_H - MARGIN;
  const px = (x: number) => TABLE + (x - ox) * UNIT;
  const py = (y: number) => TABLE + (y - oy) * UNIT;

  const sheet: Box = {
    left: TABLE,
    top: TABLE,
    right: px(maxX + LETTER_GAP + 5 + MARGIN),
    bottom: py(maxY + MARGIN),
  };

  const placed: PlacedSeat[] = seats.map((s: Seat) => ({
    id: s.id,
    row: s.row,
    number: s.number,
    level: s.level,
    group: `${s.level}/${s.block}`,
    cx: px(s.x),
    cy: py(s.y),
  }));

  // The stage spans the downstairs seats, a little wider.
  const stage: Box = {
    left: px(minX - 2),
    right: px(maxX + 2),
    top: py(minY - STAGE_GAP - STAGE_H),
    bottom: py(minY - STAGE_GAP),
  };

  // Row letters at both ends of each row, per level (a row letter is unique per level).
  const rowSpan = new Map<string, { letter: string; min: number; max: number; y: number }>();
  for (const s of seats) {
    const key = `${s.level}/${s.row}`;
    const span = rowSpan.get(key);
    if (!span) rowSpan.set(key, { letter: s.row, min: s.x, max: s.x, y: s.y });
    else {
      span.min = Math.min(span.min, s.x);
      span.max = Math.max(span.max, s.x);
    }
  }
  const rows: RowMark[] = [];
  for (const [key, span] of rowSpan) {
    rows.push({ key: `${key}:l`, letter: span.letter, cx: px(span.min - LETTER_GAP), cy: py(span.y) });
    rows.push({ key: `${key}:r`, letter: span.letter, cx: px(span.max + LETTER_GAP), cy: py(span.y) });
  }

  // Level names: the first sits between the stage and its first row; each later one in the gap above it.
  const levelIds = [...new Set([...hall.layout.levels.map((l) => l.id), ...seats.map((s) => s.level)])];
  const levels: LevelMark[] = [];
  let previousBottom: number | null = null;
  for (const id of levelIds) {
    const own = seats.filter((s) => s.level === id);
    if (own.length === 0) continue;
    const top = Math.min(...own.map((s) => s.y)) - 6;
    const bottom = Math.max(...own.map((s) => s.y)) + 6;
    const left = Math.min(...own.map((s) => s.x));
    const right = Math.max(...own.map((s) => s.x));
    const gapTop = previousBottom ?? minY - STAGE_GAP;
    levels.push({ id, cx: px((left + right) / 2), cy: py((gapTop + top) / 2), left: px(left) - SQUARE / 2 });
    previousBottom = bottom;
  }

  const groups = new Map<string, Box>();
  for (const s of placed) {
    const box = groups.get(s.group);
    const cell: Box = { left: s.cx - PITCH / 2, right: s.cx + PITCH / 2, top: s.cy - (6 * UNIT), bottom: s.cy + 6 * UNIT };
    if (!box) groups.set(s.group, cell);
    else {
      box.left = Math.min(box.left, cell.left);
      box.right = Math.max(box.right, cell.right);
      box.top = Math.min(box.top, cell.top);
      box.bottom = Math.max(box.bottom, cell.bottom);
    }
  }

  // The front block nearest the middle of the downstairs seats.
  const middle = px((minX + maxX) / 2);
  const firstLevel = levelIds[0];
  const frontGroups = [...groups.entries()].filter(([g]) => g.startsWith(`${firstLevel}/`));
  const firstRowY = Math.min(...frontGroups.map(([, b]) => b.top));
  const front = frontGroups
    .filter(([, b]) => b.top <= firstRowY + PITCH) // blocks that start at the front
    .map(([, b]) => ({ box: b, off: Math.abs((b.left + b.right) / 2 - middle) }))
    .sort((a, b) => a.off - b.off);
  // Of two blocks the same distance from the middle (a centre aisle), the left one: it is read first.
  front.sort((a, b) => (Math.abs(a.off - b.off) < PITCH ? a.box.left - b.box.left : a.off - b.off));
  const best = front[0]?.box ?? sheet;
  const letterRoom = (LETTER_GAP - 5) * UNIT + 14;
  const frontBox: Box = { left: best.left - letterRoom, right: best.right + letterRoom, top: best.top, bottom: best.bottom };

  return {
    width: sheet.right + TABLE,
    height: sheet.bottom + TABLE,
    sheet,
    stage,
    seats: placed,
    byId: new Map(placed.map((s) => [s.id, s])),
    rows,
    levels,
    groups,
    front: frontBox,
  };
}

/** The nearest seat to a point on the sheet, within `reach` px. */
export function nearestSeat(geo: Geometry, x: number, y: number, reach: number): PlacedSeat | null {
  let best: PlacedSeat | null = null;
  let bestD = reach * reach;
  for (const s of geo.seats) {
    const d = (s.cx - x) ** 2 + (s.cy - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

export type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * The seat an arrow key moves to: the nearest one in that direction, by
 * position, across aisles and level gaps. Sideways drift costs three times
 * as much as distance ahead, so Right stays in the row and Down stays in
 * the column where it can.
 */
export function seatInDirection(geo: Geometry, fromId: string, direction: Direction): PlacedSeat | null {
  const from = geo.byId.get(fromId);
  if (!from) return null;
  let best: PlacedSeat | null = null;
  let bestScore = Infinity;
  for (const s of geo.seats) {
    if (s.id === from.id) continue;
    const dx = s.cx - from.cx;
    const dy = s.cy - from.cy;
    const ahead = direction === 'right' ? dx : direction === 'left' ? -dx : direction === 'down' ? dy : -dy;
    const side = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (ahead < 1) continue;
    const score = ahead + side * 3;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}
