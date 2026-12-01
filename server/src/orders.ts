// Orders: holding seats for 15 minutes, letting holds run out, cancelling, and how orders and
// tickets are shown to callers.
import { randomInt } from 'node:crypto';
import { tx, isUniqueViolation } from './db.ts';
import { ApiError, badRequest, iso, type Core } from './core.ts';
import { cleanEmail, cleanName, cleanPhone } from './accounts.ts';
import type { AuthUser } from './http.ts';
import { activeTiers, liveCounts, tierStates, type Tier } from './tiers.ts';
import { seatView } from './venue.ts';

export interface OrderRow {
  id: number; code: string; user_id: number; status: 'held' | 'paid' | 'expired' | 'cancelled';
  buyer_name: string; buyer_phone: string; buyer_email: string; total_vnd: number; source: string | null;
  preview: number; created_at: string; hold_expires_at: string; paid_at: string | null; closed_at: string | null;
}

export interface TicketRow {
  id: number; order_id: number; seat_id: string; tier_id: string; price_vnd: number;
  status: 'held' | 'valid' | 'released' | 'cancelled'; holder_name: string; code: string | null;
  issued_at: string | null; checked_in_at: string | null; checked_in_by: number | null; created_at: string;
  // joined
  order_code: string; level: string; row: string; number: number;
}

const placeholders = (n: number) => Array(n).fill('?').join(', ');

/** Holds whose 15 minutes are up become expired, and their seats come free. */
export function sweepExpired(core: Core, now = core.clock.now()): number {
  return tx(core.db, () => {
    const t = iso(now);
    core.db.prepare(`UPDATE tickets SET status = 'released'
      WHERE status = 'held' AND order_id IN (SELECT id FROM orders WHERE status = 'held' AND hold_expires_at <= ?)`).run(t);
    const r = core.db.prepare(`UPDATE orders SET status = 'expired', closed_at = ? WHERE status = 'held' AND hold_expires_at <= ?`).run(t, t);
    return Number(r.changes);
  });
}

function releaseOrder(core: Core, orderId: number, status: 'expired' | 'cancelled', now: Date): void {
  core.db.prepare(`UPDATE tickets SET status = 'released' WHERE order_id = ? AND status = 'held'`).run(orderId);
  core.db.prepare(`UPDATE orders SET status = ?, closed_at = ? WHERE id = ? AND status = 'held'`).run(status, iso(now), orderId);
}

function newOrderCode(core: Core): string {
  for (let i = 0; i < 50; i++) {
    const code = core.settings.ORDER_CODE_PREFIX + String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (!core.db.prepare('SELECT 1 FROM orders WHERE code = ?').get(code)) return code;
  }
  throw new Error('Could not find a free order code');
}

export function cleanSource(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return s || null;
}

/** The pay step: checks everything, then holds the seats. One transaction, so it all happens or none of it. */
export function createOrder(core: Core, user: AuthUser, body: any): OrderRow {
  const max = core.settings.MAX_SEATS_PER_ORDER;
  const buyer = body?.buyer ?? {};
  const name = cleanName(buyer.name, 'buyer.name');
  const phone = cleanPhone(buyer.phone, 'buyer.phone');
  let email: string;
  try { email = cleanEmail(buyer.email); } catch { throw badRequest('Email does not look right', 'buyer.email'); }
  const items = body?.items;
  if (!Array.isArray(items) || items.length === 0) throw badRequest('Pick at least one seat', 'items');
  if (items.length > max) throw new ApiError(409, 'too_many_seats', `At most ${max} seats per order`, { max });
  const seatIds: string[] = [];
  for (const it of items) {
    if (typeof it?.seatId !== 'string' || typeof it?.tierId !== 'string') throw badRequest('Each item needs seatId and tierId', 'items');
    if (seatIds.includes(it.seatId)) throw badRequest(`Seat ${it.seatId} is in the order twice`, 'items');
    seatIds.push(it.seatId);
  }
  const source = cleanSource(body?.source);
  const db = core.db;

  return tx(db, () => {
    const now = core.clock.now();
    sweepExpired(core, now);

    // One waiting order per account: a new one replaces the old.
    const old = db.prepare(`SELECT id FROM orders WHERE user_id = ? AND status = 'held'`).all(user.id) as { id: number }[];
    for (const o of old) releaseOrder(core, o.id, 'cancelled', now);

    const seats = db.prepare(`SELECT id, blocked FROM seats WHERE in_layout = 1 AND id IN (${placeholders(seatIds.length)})`)
      .all(...seatIds) as { id: string; blocked: number }[];
    const unknown = seatIds.filter((id) => !seats.some((s) => s.id === id));
    if (unknown.length) throw new ApiError(400, 'bad_request', `No such seat: ${unknown.join(', ')}`, { field: 'items', seats: unknown });
    const blocked = seats.filter((s) => s.blocked).map((s) => s.id);
    if (blocked.length) throw new ApiError(409, 'seat_blocked', `Not on sale: ${blocked.join(', ')}`, { seats: blocked });
    const taken = (db.prepare(`SELECT seat_id FROM tickets WHERE status IN ('held', 'valid') AND seat_id IN (${placeholders(seatIds.length)})`)
      .all(...seatIds) as { seat_id: string }[]).map((r) => r.seat_id);
    if (taken.length) throw new ApiError(409, 'seat_taken', `No longer free: ${taken.join(', ')}`, { seats: taken });

    const tiers = activeTiers(db);
    const states = tierStates(tiers, now, liveCounts(db));
    const wanted = new Map<string, number>();
    for (const it of items) wanted.set(it.tierId, (wanted.get(it.tierId) ?? 0) + 1);
    for (const [tierId, n] of wanted) {
      const st = states.get(tierId);
      if (!st) throw new ApiError(400, 'bad_request', `No such tier: ${tierId}`, { field: 'items', tierId });
      if (st.status !== 'on_sale') throw new ApiError(409, 'tier_not_on_sale', `${tierId} is ${st.status}`, { tierId, status: st.status });
      if (st.left !== null && st.left < n) throw new ApiError(409, 'tier_sold_out', `Only ${st.left} left in ${tierId}`, { tierId, left: st.left });
    }
    const total = items.reduce((sum: number, it: any) => sum + states.get(it.tierId)!.priceVnd, 0);

    const code = newOrderCode(core);
    const expires = new Date(now.getTime() + core.settings.HOLD_MINUTES * 60_000);
    const r = db.prepare(`INSERT INTO orders (code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd, source, preview, created_at, hold_expires_at)
      VALUES (?, ?, 'held', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(code, user.id, name, phone, email, total, source, core.settings.PREVIEW_MODE ? 1 : 0, iso(now), iso(expires));
    const orderId = Number(r.lastInsertRowid);
    const insert = db.prepare(`INSERT INTO tickets (order_id, seat_id, tier_id, price_vnd, status, holder_name, created_at)
      VALUES (?, ?, ?, ?, 'held', ?, ?)`);
    for (const it of items) {
      try {
        insert.run(orderId, it.seatId, it.tierId, states.get(it.tierId)!.priceVnd, name, iso(now));
      } catch (err) {
        // The database's own guard. The check above makes this unreachable inside one transaction,
        // but if it ever fires, the seat stays with whoever had it first.
        if (isUniqueViolation(err)) throw new ApiError(409, 'seat_taken', `No longer free: ${it.seatId}`, { seats: [it.seatId] });
        throw err;
      }
    }
    // The first booking fills in the account's name and phone, so the details step can be skipped next time.
    db.prepare('UPDATE users SET name = COALESCE(name, ?), phone = COALESCE(phone, ?) WHERE id = ?').run(name, phone, user.id);
    return getOrderRow(core, code)!;
  });
}

export function getOrderRow(core: Core, code: string): OrderRow | null {
  return (core.db.prepare('SELECT * FROM orders WHERE code = ?').get(String(code).trim().toUpperCase()) as OrderRow | undefined) ?? null;
}

/** The order if the caller may see it: its owner, or an admin. */
export function orderForCaller(core: Core, user: AuthUser, code: string): OrderRow {
  sweepExpired(core);
  const order = getOrderRow(core, code);
  if (!order) throw new ApiError(404, 'not_found', 'No such order');
  if (order.user_id !== user.id && user.role !== 'admin') throw new ApiError(403, 'not_allowed', 'Not your order');
  return order;
}

export function cancelOrder(core: Core, user: AuthUser, code: string): OrderRow {
  return tx(core.db, () => {
    const order = orderForCaller(core, user, code);
    if (order.status !== 'held') throw new ApiError(409, 'order_not_held', `Order is ${order.status}`);
    releaseOrder(core, order.id, 'cancelled', core.clock.now());
    return getOrderRow(core, order.code)!;
  });
}

// --- how orders and tickets are shown ---

export function allTiersById(core: Core): Map<string, Tier> {
  const rows = core.db.prepare('SELECT data FROM tiers').all() as { data: string }[];
  return new Map(rows.map((r) => { const t = JSON.parse(r.data) as Tier; return [t.id, t]; }));
}

export function loadTickets(core: Core, where: string, params: (string | number)[]): TicketRow[] {
  return core.db.prepare(`
    SELECT t.*, o.code AS order_code, s.level, s.row, s.number
    FROM tickets t JOIN orders o ON o.id = t.order_id JOIN seats s ON s.id = t.seat_id
    WHERE ${where} ORDER BY t.order_id DESC, s.sort`).all(...params) as unknown as TicketRow[];
}

export function ticketView(t: TicketRow, tiers: Map<string, Tier>) {
  const tier = tiers.get(t.tier_id);
  return {
    id: t.id,
    orderCode: t.order_code,
    seat: seatView({ id: t.seat_id, level: t.level, row: t.row, number: t.number }),
    tier: { id: t.tier_id, name: tier?.name ?? { vi: t.tier_id, en: t.tier_id }, vip: tier?.vip ?? false },
    priceVnd: t.price_vnd,
    holderName: t.holder_name,
    status: t.status,
    code: t.status === 'valid' ? t.code : null,
    checkedInAt: t.checked_in_at,
  };
}

function paymentInstructions(core: Core, o: OrderRow) {
  if (o.status !== 'held' && o.status !== 'expired') return null;
  const s = core.settings;
  const qr = s.BANK_ACCOUNT
    ? `https://vietqr.app/img?acc=${encodeURIComponent(s.BANK_ACCOUNT)}&bank=${encodeURIComponent(s.BANK_CODE)}&amount=${o.total_vnd}&des=${o.code}&template=compact`
    : null;
  return {
    bankName: s.BANK_NAME, bankCode: s.BANK_CODE,
    accountNumber: s.BANK_ACCOUNT, accountName: s.BANK_ACCOUNT_NAME,
    amountVnd: o.total_vnd, note: o.code, qrImageUrl: qr,
    testPay: s.PREVIEW_MODE,
  };
}

export function orderViews(core: Core, orders: OrderRow[]) {
  if (orders.length === 0) return [];
  const tiers = allTiersById(core);
  const ids = orders.map((o) => o.id);
  const tickets = loadTickets(core, `t.order_id IN (${placeholders(ids.length)})`, ids);
  return orders.map((o) => ({
    code: o.code,
    status: o.status,
    buyer: { name: o.buyer_name, phone: o.buyer_phone, email: o.buyer_email },
    totalVnd: o.total_vnd,
    createdAt: o.created_at,
    holdExpiresAt: o.hold_expires_at,
    paidAt: o.paid_at,
    tickets: tickets.filter((t) => t.order_id === o.id).map((t) => ticketView(t, tiers)),
    payment: paymentInstructions(core, o),
  }));
}

export const orderView = (core: Core, o: OrderRow) => orderViews(core, [o])[0];
