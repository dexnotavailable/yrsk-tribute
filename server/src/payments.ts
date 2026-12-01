// Payments: every incoming transfer is saved once (by SePay's id), then matched to an order by the
// code in the transfer note and the exact amount. Anything that does not match waits in the staff
// queue and issues no ticket.
import { randomUUID } from 'node:crypto';
import { tx, isUniqueViolation } from './db.ts';
import { ApiError, badRequest, iso, staffLog, type Core } from './core.ts';
import type { AuthUser } from './http.ts';
import { getOrderRow, orderForCaller, orderView, sweepExpired, type OrderRow } from './orders.ts';
import { issueCode } from './tickets.ts';

export interface IncomingPayment {
  sepayId: string;
  source: 'poll' | 'webhook' | 'test';
  amountVnd: number;
  content: string;
  /** SePay's own reading of the code. Used only if it matches our pattern. */
  code: string | null;
  bankTime: string | null;
  reference: string | null;
}

export type QueueReason = 'no_code' | 'unknown_code' | 'wrong_amount' | 'already_paid' | 'seats_taken' | 'tier_sold_out';

interface PaymentRow {
  id: number; sepay_id: string; source: string; amount_vnd: number; content: string; code: string | null;
  bank_time: string | null; reference: string | null; received_at: string; status: 'matched' | 'queued' | 'dismissed';
  reason: QueueReason | null; order_id: number | null; resolved_at: string | null; resolved_by: number | null;
  resolution_note: string | null;
}

/** Finds an order code (prefix + 6 digits) in SePay's code field or the transfer note. */
export function findOrderCode(prefix: string, sepayCode: string | null, content: string): string | null {
  const re = new RegExp(`${prefix}[\\s-]?(\\d{6})(?!\\d)`, 'i');
  for (const text of [sepayCode ?? '', content ?? '']) {
    const m = re.exec(text);
    if (m) return prefix + m[1];
  }
  return null;
}

/**
 * Takes the order's seats for good. A held order just has its tickets issued. An order whose hold ran out
 * (or that was replaced) gets its seats back if nobody else took them; otherwise answers why not.
 */
export function settleOrder(core: Core, order: OrderRow, now: Date): null | 'seats_taken' | 'tier_sold_out' {
  const db = core.db;
  if (order.status === 'paid') throw new Error('settleOrder on a paid order');
  if (order.status === 'held') {
    const held = db.prepare(`SELECT id FROM tickets WHERE order_id = ? AND status = 'held'`).all(order.id) as { id: number }[];
    for (const t of held) issueCode(core, t.id, now);
  } else {
    const tickets = db.prepare(`SELECT t.id, t.tier_id, s.blocked FROM tickets t JOIN seats s ON s.id = t.seat_id
      WHERE t.order_id = ? AND t.status = 'released'`).all(order.id) as { id: number; tier_id: string; blocked: number }[];
    if (tickets.length === 0 || tickets.some((t) => t.blocked)) return 'seats_taken';
    const need = new Map<string, number>();
    for (const t of tickets) need.set(t.tier_id, (need.get(t.tier_id) ?? 0) + 1);
    for (const [tierId, n] of need) {
      const tier = db.prepare('SELECT data FROM tiers WHERE id = ?').get(tierId) as { data: string } | undefined;
      const quantity = tier ? (JSON.parse(tier.data).quantity as number | null) : null;
      if (quantity === null) continue;
      const live = (db.prepare(`SELECT COUNT(*) AS n FROM tickets WHERE tier_id = ? AND status IN ('held', 'valid')`).get(tierId) as { n: number }).n;
      if (live + n > quantity) return 'tier_sold_out';
    }
    try {
      tx(db, () => {
        // Turning a released ticket back to valid trips the one-live-ticket-per-seat index if
        // someone else has the seat now.
        for (const t of tickets) issueCode(core, t.id, now);
      });
    } catch (err) {
      if (isUniqueViolation(err) && String((err as Error).message).includes('tickets.seat_id')) return 'seats_taken';
      throw err;
    }
  }
  db.prepare(`UPDATE orders SET status = 'paid', paid_at = ?, closed_at = NULL WHERE id = ?`).run(iso(now), order.id);
  return null;
}

function queue(core: Core, paymentId: number, reason: QueueReason, orderId: number | null): void {
  core.db.prepare(`UPDATE payments SET status = 'queued', reason = ?, order_id = ? WHERE id = ?`).run(reason, orderId, paymentId);
}

function matchPayment(core: Core, p: PaymentRow, now: Date): void {
  if (!p.code) return queue(core, p.id, 'no_code', null);
  const order = getOrderRow(core, p.code);
  if (!order) return queue(core, p.id, 'unknown_code', null);
  if (order.status === 'paid') return queue(core, p.id, 'already_paid', order.id);
  if (p.amount_vnd !== order.total_vnd) return queue(core, p.id, 'wrong_amount', order.id);
  const why = settleOrder(core, order, now);
  if (why) return queue(core, p.id, why, order.id);
  core.db.prepare(`UPDATE payments SET status = 'matched', reason = NULL, order_id = ? WHERE id = ?`).run(order.id, p.id);
}

/** Saves an incoming transfer once and matches it. A second copy of the same SePay id changes nothing. */
export function ingestPayment(core: Core, p: IncomingPayment): { duplicate: boolean; paymentId: number } {
  if (!(Number.isInteger(p.amountVnd) && p.amountVnd > 0)) throw new Error(`Payment ${p.sepayId}: amount must be a positive whole number`);
  return tx(core.db, () => {
    const now = core.clock.now();
    const code = findOrderCode(core.settings.ORDER_CODE_PREFIX, p.code, p.content);
    const r = core.db.prepare(`INSERT INTO payments (sepay_id, source, amount_vnd, content, code, bank_time, reference, received_at, status, preview)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?) ON CONFLICT(sepay_id) DO NOTHING`)
      .run(p.sepayId, p.source, p.amountVnd, p.content ?? '', code, p.bankTime, p.reference, iso(now), core.settings.PREVIEW_MODE ? 1 : 0);
    if (r.changes === 0) {
      const existing = core.db.prepare('SELECT id FROM payments WHERE sepay_id = ?').get(p.sepayId) as { id: number };
      return { duplicate: true, paymentId: existing.id };
    }
    const id = Number(r.lastInsertRowid);
    sweepExpired(core, now);
    matchPayment(core, core.db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as unknown as PaymentRow, now);
    return { duplicate: false, paymentId: id };
  });
}

// --- views and staff calls ---

export function paymentView(core: Core, p: PaymentRow) {
  const order = p.order_id ? core.db.prepare('SELECT code FROM orders WHERE id = ?').get(p.order_id) as { code: string } : null;
  const by = p.resolved_by ? core.db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(p.resolved_by) as { id: number; name: string | null; email: string } : null;
  return {
    id: p.id, sepayId: p.sepay_id, source: p.source, amountVnd: p.amount_vnd, note: p.content, code: p.code,
    bankTime: p.bank_time, receivedAt: p.received_at, status: p.status, reason: p.reason,
    orderCode: order?.code ?? null, resolvedAt: p.resolved_at,
    resolvedBy: by ? { id: by.id, name: by.name ?? by.email } : null, resolutionNote: p.resolution_note,
  };
}

export function getPayment(core: Core, id: number) {
  const p = core.db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as unknown as PaymentRow | undefined;
  return p ? paymentView(core, p) : null;
}

export function listPayments(core: Core, status: string | null) {
  const s = status ?? 'queued';
  if (!['queued', 'matched', 'dismissed', 'all'].includes(s)) throw badRequest('status is queued, matched, dismissed or all', 'status');
  const rows = (s === 'all'
    ? core.db.prepare('SELECT * FROM payments ORDER BY id DESC LIMIT 500').all()
    : core.db.prepare('SELECT * FROM payments WHERE status = ? ORDER BY id DESC LIMIT 500').all(s)) as unknown as PaymentRow[];
  return rows.map((p) => paymentView(core, p));
}

function paymentAndOrder(core: Core, paymentId: number) {
  const p = getPayment(core, paymentId)!;
  const order = p.orderCode ? getOrderRow(core, p.orderCode) : null;
  return { payment: p, order: order ? orderView(core, order) : null };
}

export function resolvePayment(core: Core, staff: AuthUser, paymentId: number, body: any) {
  return tx(core.db, () => {
    const now = core.clock.now();
    const p = core.db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as unknown as PaymentRow | undefined;
    if (!p) throw new ApiError(404, 'not_found', 'No such payment');
    if (p.status !== 'queued') throw new ApiError(409, 'not_queued', `Payment is ${p.status}, not queued`);
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    if (body?.action === 'attach') {
      if (typeof body.orderCode !== 'string') throw badRequest('orderCode is required', 'orderCode');
      sweepExpired(core, now);
      const order = getOrderRow(core, body.orderCode);
      if (!order) throw new ApiError(404, 'not_found', 'No such order');
      if (order.status === 'paid') throw new ApiError(409, 'order_not_held', 'That order is already paid');
      const why = settleOrder(core, order, now);
      if (why === 'seats_taken') throw new ApiError(409, 'seat_taken', 'A seat in that order has been taken since');
      if (why === 'tier_sold_out') throw new ApiError(409, 'tier_sold_out', 'A tier in that order has sold out since');
      core.db.prepare(`UPDATE payments SET status = 'matched', order_id = ?, resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ?`)
        .run(order.id, iso(now), staff.id, note || null, p.id);
      staffLog(core, staff.id, 'payment.attach', `payment ${p.id}`, { orderCode: order.code, amountVnd: p.amount_vnd, orderTotalVnd: order.total_vnd, note });
    } else if (body?.action === 'dismiss') {
      if (!note) throw badRequest('Say why in a note', 'note');
      core.db.prepare(`UPDATE payments SET status = 'dismissed', resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ?`)
        .run(iso(now), staff.id, note, p.id);
      staffLog(core, staff.id, 'payment.dismiss', `payment ${p.id}`, { amountVnd: p.amount_vnd, note });
    } else {
      throw badRequest('action is attach or dismiss', 'action');
    }
    return paymentAndOrder(core, p.id);
  });
}

/** Preview only: the exact payment for your own waiting order, through the same matching as a real one. */
export function testPay(core: Core, user: AuthUser, code: string) {
  const order = orderForCaller(core, user, code);
  if (order.status !== 'held') throw new ApiError(409, 'order_not_held', `Order is ${order.status}`);
  ingestPayment(core, {
    sepayId: `test-${randomUUID()}`, source: 'test', amountVnd: order.total_vnd,
    content: order.code, code: order.code, bankTime: iso(core.clock.now()), reference: null,
  });
  return orderView(core, getOrderRow(core, order.code)!);
}

/** Preview only: any pretend transfer, for testing the queue. */
export function fakePayment(core: Core, body: any) {
  const amount = body?.amountVnd;
  if (!(Number.isInteger(amount) && amount > 0)) throw badRequest('amountVnd must be a positive whole number', 'amountVnd');
  const content = typeof body?.content === 'string' ? body.content.slice(0, 300) : '';
  const { paymentId } = ingestPayment(core, {
    sepayId: `test-${randomUUID()}`, source: 'test', amountVnd: amount, content, code: null,
    bankTime: iso(core.clock.now()), reference: null,
  });
  return paymentAndOrder(core, paymentId);
}
