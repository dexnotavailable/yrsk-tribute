// Tickets: a random code and QR per ticket, renaming until check-in, and the door scan where the
// first scan wins.
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { ApiError, badRequest, iso, type Core } from './core.ts';
import { cleanName } from './accounts.ts';
import type { AuthUser } from './http.ts';
import { allTiersById, loadTickets, ticketView, type TicketRow } from './orders.ts';

// Crockford base32: no I, L, O or U, so a code read aloud or typed by hand is hard to get wrong.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 16 characters, 80 random bits. Holds no personal data. */
export function newTicketCode(): string {
  const bytes = randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i++) out += ALPHABET[bytes[i] & 31];
  return out;
}

/** Marks a ticket paid and gives it its code. */
export function issueCode(core: Core, ticketId: number, now: Date): void {
  core.db.prepare(`UPDATE tickets SET status = 'valid', code = ?, issued_at = ? WHERE id = ?`).run(newTicketCode(), iso(now), ticketId);
}

export function qrSvg(code: string): Promise<string> {
  return QRCode.toString(code, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
}

export async function myTickets(core: Core, userId: number) {
  const tiers = allTiersById(core);
  const rows = loadTickets(core, `o.user_id = ? AND o.status = 'paid' AND t.status IN ('valid', 'cancelled')`, [userId]);
  return Promise.all(rows.map(async (t) => ({ ...ticketView(t, tiers), qrSvg: t.status === 'valid' && t.code ? await qrSvg(t.code) : null })));
}

export async function renameTicket(core: Core, user: AuthUser, ticketId: number, body: any) {
  const holder = cleanName(body?.holderName, 'holderName');
  const [t] = loadTickets(core, 't.id = ?', [ticketId]);
  if (!t) throw new ApiError(404, 'not_found', 'No such ticket');
  const owner = core.db.prepare('SELECT user_id FROM orders WHERE id = ?').get(t.order_id) as { user_id: number };
  if (owner.user_id !== user.id) throw new ApiError(403, 'not_allowed', 'Not your ticket');
  if (t.status !== 'valid') throw new ApiError(409, 'bad_request', `Ticket is ${t.status}`);
  // The WHERE makes the check and the change one step, so a scan landing at the same moment wins.
  const r = core.db.prepare('UPDATE tickets SET holder_name = ? WHERE id = ? AND checked_in_at IS NULL').run(holder, ticketId);
  if (r.changes === 0) throw new ApiError(409, 'checked_in', 'This ticket has already been scanned at the door');
  const [after] = loadTickets(core, 't.id = ?', [ticketId]);
  return { ...ticketView(after, allTiersById(core)), qrSvg: after.code ? await qrSvg(after.code) : null };
}

function doorTicket(core: Core, t: TicketRow) {
  const v = ticketView(t, allTiersById(core));
  return { id: v.id, orderCode: v.orderCode, holderName: v.holderName, seat: v.seat, tier: v.tier };
}

function staffName(core: Core, id: number | null) {
  if (id === null) return null;
  const u = core.db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(id) as { id: number; name: string | null; email: string } | undefined;
  return u ? { id: u.id, name: u.name ?? u.email } : null;
}

/** The scan. Answers ok (200), already_used (409) with the first scan's time and staff, or invalid (404). */
export function checkIn(core: Core, staff: AuthUser, body: any): { status: number; body: unknown } {
  const now = core.clock.now();
  let rows: TicketRow[];
  if (typeof body?.code === 'string' && body.code.trim()) rows = loadTickets(core, 't.code = ?', [body.code.trim().toUpperCase()]);
  else if (Number.isInteger(body?.ticketId)) rows = loadTickets(core, 't.id = ?', [body.ticketId]);
  else throw badRequest('Send code or ticketId', 'code');

  const t = rows[0];
  const logScan = (ticketId: number | null, result: string) =>
    core.db.prepare('INSERT INTO scans (ticket_id, by_user, at, result) VALUES (?, ?, ?, ?)').run(ticketId, staff.id, iso(now), result);

  if (!t || t.status !== 'valid') {
    logScan(t?.id ?? null, 'invalid');
    return { status: 404, body: { result: 'invalid' } };
  }
  // First scan wins: only one UPDATE can find checked_in_at still empty.
  const r = core.db.prepare('UPDATE tickets SET checked_in_at = ?, checked_in_by = ? WHERE id = ? AND checked_in_at IS NULL')
    .run(iso(now), staff.id, t.id);
  const [after] = loadTickets(core, 't.id = ?', [t.id]);
  if (r.changes === 1) {
    logScan(t.id, 'ok');
    return { status: 200, body: { result: 'ok', ticket: doorTicket(core, after), checkedInAt: after.checked_in_at, checkedInBy: staffName(core, after.checked_in_by) } };
  }
  logScan(t.id, 'already_used');
  return { status: 409, body: { result: 'already_used', ticket: doorTicket(core, after), checkedInAt: after.checked_in_at, checkedInBy: staffName(core, after.checked_in_by) } };
}

/** For people with dead phones: part of a name, a phone number or an order code. */
export function searchTickets(core: Core, q: string | null) {
  const term = (q ?? '').trim();
  if (term.length < 2) throw badRequest('Type at least 2 characters', 'q');
  const like = `%${term.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
  const digits = term.replace(/\D/g, '');
  const rows = loadTickets(core,
    `t.status = 'valid' AND (t.holder_name LIKE ? ESCAPE '\\' OR o.buyer_name LIKE ? ESCAPE '\\' OR o.code LIKE ? ESCAPE '\\'
      ${digits.length >= 3 ? `OR o.buyer_phone LIKE ?` : ''})`,
    digits.length >= 3 ? [like, like, like, `%${digits}%`] : [like, like, like]);
  return rows.slice(0, 50).map((t) => {
    const phone = core.db.prepare('SELECT buyer_phone FROM orders WHERE id = ?').get(t.order_id) as { buyer_phone: string };
    return { ...doorTicket(core, t), status: t.status, checkedInAt: t.checked_in_at, buyerPhone: phone.buyer_phone };
  });
}
