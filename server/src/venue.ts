// The hall: read the venue file into the seats table on start, and answer GET /hall.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { tx, type Db } from './db.ts';
import type { Core } from './core.ts';

export interface Layout {
  id: string;
  name: string;
  standIn: boolean;
  /** Frames every seat, in layout units. */
  width: number;
  height: number;
  levels: { id: string; rows: string[] }[];
}

interface SeatRow {
  id: string; level: string; block: string; row: string; number: number; x: number; y: number; zone: string | null;
}

export function loadVenue(file: string): { layout: Layout; seats: SeatRow[] } {
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const csv = readFileSync(resolve(dirname(file), manifest.seatsFile), 'utf8');
  const [header, ...rows] = csv.split(/\r?\n/).filter((l) => l.trim());
  const cols = header.split(',');
  const want = ['seat_id', 'level', 'block', 'row', 'number', 'x', 'y', 'zone'];
  if (want.some((c, i) => cols[i] !== c)) throw new Error(`Venue file header must be: ${want.join(',')}`);
  const seen = new Set<string>();
  const seats = rows.map((line, i) => {
    const [id, level, block, row, number, x, y, zone] = line.split(',');
    if (!id || seen.has(id)) throw new Error(`Venue file line ${i + 2}: missing or repeated seat id "${id}"`);
    seen.add(id);
    const seat = { id, level, block, row, number: Number(number), x: Number(x), y: Number(y), zone: zone?.trim() || null };
    if (![seat.number, seat.x, seat.y].every(Number.isFinite)) throw new Error(`Venue file line ${i + 2}: bad number`);
    return seat;
  });
  const half = 5; // half a seat
  const width = Math.max(manifest.width ?? 0, ...seats.map((x) => x.x + half));
  const height = Math.max(...seats.map((x) => x.y + half));
  const layout: Layout = { id: manifest.id, name: manifest.name, standIn: manifest.standIn === true, width, height, levels: manifest.levels };
  return { layout, seats };
}

/** Copies the venue file into the seats table. Seats are never deleted, only marked out of the layout. */
export function syncSeats(db: Db, seats: SeatRow[]): void {
  tx(db, () => {
    db.exec('UPDATE seats SET in_layout = 0');
    const upsert = db.prepare(`
      INSERT INTO seats (id, level, block, row, number, x, y, zone, sort, in_layout) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(id) DO UPDATE SET level = excluded.level, block = excluded.block, row = excluded.row,
        number = excluded.number, x = excluded.x, y = excluded.y, zone = excluded.zone, sort = excluded.sort, in_layout = 1`);
    seats.forEach((s, i) => upsert.run(s.id, s.level, s.block, s.row, s.number, s.x, s.y, s.zone, i));
  });
}

export function seatsTotal(db: Db): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM seats WHERE in_layout = 1').get() as { n: number }).n;
}

export function seatView(s: { id: string; level: string; row: string; number: number }) {
  return { id: s.id, level: s.level, row: s.row, number: s.number };
}

export function hall(core: Core, layout: Layout, userId: number | null) {
  const seats = core.db.prepare(`
    SELECT s.*, t.status AS ticket_status, o.user_id AS owner
    FROM seats s
    LEFT JOIN tickets t ON t.seat_id = s.id AND t.status IN ('held', 'valid')
    LEFT JOIN orders o ON o.id = t.order_id
    WHERE s.in_layout = 1 ORDER BY s.sort`).all() as unknown as (SeatRow & { blocked: number; ticket_status: string | null; owner: number | null })[];
  return {
    layout,
    seats: seats.map((s) => ({
      id: s.id, level: s.level, block: s.block, row: s.row, number: s.number, x: s.x, y: s.y, zone: s.zone,
      state: s.ticket_status && userId !== null && s.owner === userId ? 'mine'
        : s.ticket_status === 'valid' ? 'sold'
        : s.ticket_status === 'held' ? 'held'
        : s.blocked ? 'blocked'
        : 'free',
    })),
  };
}
