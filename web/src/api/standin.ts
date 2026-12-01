/*
  The stand-in back: a pretend server that runs entirely in the browser.

  It answers the same calls in exactly the same shapes as the Supabase
  backend (docs/api.md), so the booking screens can be built and checked
  without touching the hosted project. It follows the backend's rules in the
  cases the screens depend on: accounts and logins, honest tier status and
  counts, a 15-minute seat hold, one waiting order per account, prices fixed
  when the order is made, holds running out, test payments, the payment-check
  nudge, a live seat feed, and every error those calls can send.

  Nothing here is real: no money, no real venue, no real sales. Everything
  made is kept in memory and copied to this tab's sessionStorage, so a reload
  keeps your pretend account and tickets and closing the tab forgets them.

  Preview tools can steer it: setStandInClock, setStandInDelay,
  setStandInFailure, setStandInHoldSeconds, resetStandIn.

  This file must run under plain Node too (web/scripts/check-standin.ts), so it
  imports no CSS and never reads import.meta.env.
*/
import { createAuthFlag, type ApiClient, type SeatChange } from './client';
import { ApiError } from './errors';
import type {
  ApiErrorCode,
  Buyer,
  Hall,
  HallLayout,
  Order,
  OrderStatus,
  OrderTicket,
  Payment,
  PaymentCheck,
  Seat,
  SeatState,
  Ticket,
  TicketStatus,
  Tier,
  TierStatus,
  User,
} from './types';

// ---------------------------------------------------------------------------
// Fixed facts
// ---------------------------------------------------------------------------

/**
 * The pretend "now" the stand-in starts at: Monday 8 Feb 2027, 20:05 Vietnam
 * time, five minutes after the VIP drop opens. Early Bird (open since 9 Jan) is
 * still on sale with some left, Standard waits for it, VIP has just opened.
 * Sales are not open in real life; this is the same pretend moment the
 * server's preview uses (PREVIEW_CLOCK in server/settings.json). The pretend
 * clock runs on in real time from here.
 */
const DEFAULT_CLOCK = '2027-02-08T13:05:00.000Z';

const DEFAULT_HOLD_SECONDS = 15 * 60; // docs/api.md, POST /orders: "Holds the seats for 15 minutes"
const MAX_SEATS_PER_ORDER = 10; // docs/api.md, POST /orders: "maxSeatsPerOrder (10 today)"
const ORDER_PREFIX = 'YT'; // docs/api.md: "The transfer note is the order code alone: YT and 6 digits"
const STATE_KEY = 'yrsk.standin.v2';
/** "request_payment_check()": at most one real check every 5 seconds across everyone. */
const PAYMENT_CHECK_GAP_MS = 5000;
/** Other people's pretend unpaid orders stay held; their holds end far in the future, so they never come free. */
const SEEDED_HOLD_UNTIL = '2028-02-08T13:05:00.000Z';

/** Payment details exactly as the real server sends them today: the ticket account is not filled in yet. */
const BANK = { bankName: 'VPBank', bankCode: 'VPB', accountNumber: null, accountName: null } as const;

const COPY_NEEDED = { vi: ['[copy needed]'], en: ['[copy needed]'] };

type TierDef = {
  id: string;
  name: { vi: string; en: string };
  vip: boolean;
  quantity: number | null;
  saleStartsAt: string;
  saleEndsAt: string | null;
  opensAfter: string | null;
  priceSteps: { from: string; priceVnd: number }[];
};

/*
  Tiers, prices and counts from docs/selling.md on main (1 Dec 2026), "Proposed:
  the price ladder":
  - line 33: Early Bird 150k, opens Saturday 9 Jan, 20:00; line 43 and 47: 100 tickets.
  - line 34: Standard 200k, from the moment Early Bird runs out.
  - line 36: Standard 250k from Monday 29 March (taken as 00:00 Vietnam time,
    as docs/api.md's nextPrice example and server/config/tiers.json do).
  - line 35 and 132: VIP 400k, opens Monday 8 Feb, 20:00, 40 packs.
  - line 37: the door price is sold at the door only, so it is not a tier here.
  Vietnam is UTC+7, so 20:00 there is 13:00Z.
  Perks are not written by anyone yet: "[copy needed]".
*/
const EARLY_BIRD_OPENS = '2027-01-09T13:00:00.000Z';
const TIER_DEFS: TierDef[] = [
  {
    id: 'early-bird',
    name: { vi: 'Early Bird', en: 'Early Bird' },
    vip: false,
    quantity: 100,
    saleStartsAt: EARLY_BIRD_OPENS,
    saleEndsAt: null,
    opensAfter: null,
    priceSteps: [{ from: EARLY_BIRD_OPENS, priceVnd: 150000 }],
  },
  {
    id: 'standard',
    name: { vi: 'Standard', en: 'Standard' },
    vip: false,
    quantity: null,
    saleStartsAt: EARLY_BIRD_OPENS,
    saleEndsAt: null,
    opensAfter: 'early-bird',
    priceSteps: [
      { from: EARLY_BIRD_OPENS, priceVnd: 200000 },
      { from: '2027-03-28T17:00:00.000Z', priceVnd: 250000 },
    ],
  },
  {
    id: 'vip',
    name: { vi: 'VIP', en: 'VIP' },
    vip: true,
    quantity: 40,
    saleStartsAt: '2027-02-08T13:00:00.000Z',
    saleEndsAt: null,
    opensAfter: null,
    priceSteps: [{ from: '2027-02-08T13:00:00.000Z', priceVnd: 400000 }],
  },
];

// ---------------------------------------------------------------------------
// The hall: same kind and size as venue/stand-in-hall.csv on main
// ---------------------------------------------------------------------------

/*
  Downstairs rows A to O: 22 seats each, numbers 1-11 in the left block
  (x 5..105) and 12-22 in the right block (x 135..235), rows 12 units apart
  from y = 5. Upstairs P has 8 + 8 seats (x 35..105, 135..205), Q, R and S have
  9 + 9 (x 25..105, 135..215), from y = 215. 400 seats. One seat is 10 units
  wide; the stage is above y = 0.
*/
type BaseSeat = Omit<Seat, 'state' | 'holdExpiresAt'>;

const LAYOUT: HallLayout = {
  id: 'stand-in-hall',
  name: 'Stand-in hall (not the real venue)',
  standIn: true,
  width: 240,
  height: 256,
  levels: [
    { id: 'downstairs', rows: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O'] },
    { id: 'upstairs', rows: ['P', 'Q', 'R', 'S'] },
  ],
};

function buildSeats(): BaseSeat[] {
  const seats: BaseSeat[] = [];
  const add = (level: string, row: string, y: number, perSide: number, leftStartX: number) => {
    for (let i = 0; i < perSide; i++) {
      const n = i + 1;
      seats.push({ id: `${row}${n}`, level, block: 'left', row, number: n, x: leftStartX + i * 10, y, zone: null });
    }
    for (let i = 0; i < perSide; i++) {
      const n = perSide + i + 1;
      seats.push({ id: `${row}${n}`, level, block: 'right', row, number: n, x: 135 + i * 10, y, zone: null });
    }
  };
  const down = LAYOUT.levels[0]?.rows ?? [];
  down.forEach((row, i) => add('downstairs', row, 5 + i * 12, 11, 5));
  const up = LAYOUT.levels[1]?.rows ?? [];
  up.forEach((row, i) => {
    const perSide = i === 0 ? 8 : 9;
    add('upstairs', row, 215 + i * 12, perSide, 105 - (perSide - 1) * 10);
  });
  return seats;
}

const SEATS: BaseSeat[] = buildSeats();
const SEAT_BY_ID = new Map(SEATS.map((s) => [s.id, s]));
const SEAT_SORT = new Map(SEATS.map((s, i) => [s.id, i]));

// ---------------------------------------------------------------------------
// The lived-in look: the same pretend sales on every load
// ---------------------------------------------------------------------------

/** A small seeded random number maker (mulberry32), so the pretend sales are the same every load. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Seeded = {
  /** seat id -> tier id, for pretend paid tickets. */
  sold: Map<string, string>;
  /** seat id -> tier id, for pretend unpaid orders by other people. They stay held. */
  held: Map<string, string>;
  blocked: Set<string>;
};

/*
  About 18% sold (72 of 400), weighted toward the front rows and the middle,
  as real sales go; 5 held by other people; 4 blocked by "staff". The sold
  seats are 64 Early Bird and 8 VIP: at the pretend clock, Early Bird has been
  on sale a month and VIP for five minutes. None of these numbers are real.
*/
function seedSales(): Seeded {
  const random = seeded(2704);
  const weight = (s: BaseSeat) => {
    const back = s.level === 'upstairs' ? 14 + (s.y - 215) / 12 : (s.y - 5) / 12;
    const offCentre = Math.abs(s.x - 120) / 120;
    return Math.exp(-back / 5) * Math.exp(-2.2 * offCentre * offCentre) + 0.02;
  };
  // Weighted picking without putting back: each seat gets random^(1/weight), the biggest win.
  const keyed = SEATS.map((s) => ({ id: s.id, key: Math.pow(random(), 1 / weight(s)) }));
  keyed.sort((a, b) => b.key - a.key);
  const order = keyed.map((k) => k.id);

  const sold = new Map<string, string>();
  order.slice(0, 72).forEach((id, i) => sold.set(id, i % 9 === 4 ? 'vip' : 'early-bird'));
  const rest = order.slice(72);
  const held = new Map<string, string>();
  for (let i = 0; i < 5; i++) {
    const at = Math.floor(random() * Math.min(rest.length, 120));
    const [id] = rest.splice(at, 1);
    if (id) held.set(id, i < 3 ? 'early-bird' : 'vip');
  }
  const blocked = new Set<string>();
  while (blocked.size < 4 && rest.length) {
    const [id] = rest.splice(Math.floor(random() * rest.length), 1);
    if (id) blocked.add(id);
  }
  return { sold, held, blocked };
}

const SEEDED = seedSales();

// ---------------------------------------------------------------------------
// What the stand-in remembers
// ---------------------------------------------------------------------------

type StoredUser = User & { passwordHash: string };

type StoredTicket = {
  id: number;
  seatId: string;
  tierId: string;
  priceVnd: number;
  holderName: string;
  status: TicketStatus;
  code: string | null;
};

type StoredOrder = {
  code: string;
  userId: string;
  status: OrderStatus;
  buyer: Buyer;
  totalVnd: number;
  source: string | null;
  createdAt: string;
  holdExpiresAt: string;
  paidAt: string | null;
  tickets: StoredTicket[];
};

type State = {
  v: 2;
  /** Pretend now = real now + this. */
  clockOffsetMs: number;
  holdSeconds: number;
  nextTicketId: number;
  users: StoredUser[];
  /** Who is logged in in this tab, like Supabase's saved session. */
  currentUserId: string | null;
  /** Oldest first. */
  orders: StoredOrder[];
};

function freshState(): State {
  return {
    v: 2,
    clockOffsetMs: Date.parse(DEFAULT_CLOCK) - Date.now(),
    holdSeconds: DEFAULT_HOLD_SECONDS,
    nextTicketId: 1,
    users: [],
    currentUserId: null,
    orders: [],
  };
}

function session(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function load(): State {
  try {
    const raw = session()?.getItem(STATE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as State;
      if (saved && saved.v === 2 && Array.isArray(saved.users) && Array.isArray(saved.orders)) return saved;
    }
  } catch {
    // Unreadable or refused: start fresh.
  }
  return freshState();
}

let state: State = load();
const auth = createAuthFlag(state.currentUserId !== null);

function save(): void {
  try {
    session()?.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // No sessionStorage (Node, private mode): it lives in memory until the page goes.
  }
}

// Preview controls that are not worth keeping across a reload.
let delayMs: number | null = null;
const failures = new Map<keyof ApiClient, { code: ApiErrorCode; details?: Record<string, unknown> }>();
const failedLogins = new Map<string, number[]>();
let lastPaymentCheckAt = -Infinity;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const nowMs = () => Date.now() + state.clockOffsetMs;
const nowIso = () => new Date(nowMs()).toISOString();

/** "Errors" statuses; the login codes use the statuses Supabase's auth answers with. */
const STATUS_OF: Record<ApiErrorCode, number> = {
  bad_request: 400,
  login_needed: 401,
  not_allowed: 403,
  not_found: 404,
  seat_taken: 409,
  seat_blocked: 409,
  tier_not_on_sale: 409,
  tier_sold_out: 409,
  too_many_seats: 409,
  order_not_held: 409,
  checked_in: 409,
  not_queued: 409,
  wrong_login: 400,
  email_taken: 422,
  too_many_attempts: 429,
  confirm_email: 400,
  network: 0,
  bad_response: 502,
};

const fail = (code: ApiErrorCode, message: string, details: Record<string, unknown> = {}) =>
  new ApiError(STATUS_OF[code], code, message, details);

const badRequest = (message: string, field: string) => fail('bad_request', message, { field });

/** Not cryptography: only so a typed password is not kept as plain text in the tab's storage. */
function hashPassword(email: string, password: string): string {
  let h = 0x811c9dc5;
  const text = `${email}\u0000${password}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fnv1a:${h.toString(16)}:${password.length}`;
}

function randomInt(below: number): number {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1);
    c.getRandomValues(buf);
    return (buf[0] ?? 0) % below;
  }
  return Math.floor(Math.random() * below);
}

// Crockford base32, as the server uses: no I, L, O or U.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newTicketCode(): string {
  let out = '';
  for (let i = 0; i < 16; i++) out += CODE_ALPHABET[randomInt(32)];
  return out;
}

function newOrderCode(): string {
  for (let i = 0; i < 50; i++) {
    const code = ORDER_PREFIX + String(randomInt(1_000_000)).padStart(6, '0');
    if (!state.orders.some((o) => o.code === code)) return code;
  }
  throw new Error('Could not find a free order code');
}

/** A uuid, as Supabase gives every account. */
function newUserId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const hex = () => randomInt(16).toString(16);
  const part = (n: number) => Array.from({ length: n }, hex).join('');
  return `${part(8)}-${part(4)}-4${part(3)}-${(8 + randomInt(4)).toString(16)}${part(3)}-${part(12)}`;
}

function logInAs(user: StoredUser | null): void {
  state.currentUserId = user?.id ?? null;
  auth.set(user !== null);
}

// What people type, checked the way server/src/accounts.ts checks it.
function cleanEmail(v: unknown, field = 'email'): string {
  if (typeof v !== 'string') throw badRequest('Email is required', field);
  const email = v.trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email does not look right', field);
  return email;
}

function cleanName(v: unknown, field = 'name'): string {
  if (typeof v !== 'string' || !v.trim()) throw badRequest('Name is required', field);
  const name = v.trim().replace(/\s+/g, ' ');
  if (name.length > 60) throw badRequest('Name is at most 60 characters', field);
  return name;
}

function cleanPhone(v: unknown, field = 'phone'): string {
  if (typeof v !== 'string') throw badRequest('Phone is required', field);
  const phone = v.replace(/[\s.()-]/g, '');
  if (!/^\+?\d{9,12}$/.test(phone)) throw badRequest('Phone does not look right', field);
  return phone;
}

function cleanSource(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return s || null;
}

const publicUser = ({ passwordHash: _hidden, ...user }: StoredUser): User => user;

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

/** Holds whose time is up become expired, and their seats come free. */
function sweepExpired(): void {
  const now = nowMs();
  for (const order of state.orders) {
    if (order.status === 'held' && Date.parse(order.holdExpiresAt) <= now) {
      order.status = 'expired';
      for (const t of order.tickets) if (t.status === 'held') t.status = 'released';
    }
  }
}

function currentUser(): StoredUser | null {
  const id = state.currentUserId;
  return id === null ? null : (state.users.find((u) => u.id === id) ?? null);
}

function requireUser(): StoredUser {
  const user = currentUser();
  if (user) return user;
  // A session this stand-in does not know (after a reset) is a logged-out visitor.
  if (state.currentUserId !== null) logInAs(null);
  throw fail('login_needed', 'Log in first');
}

/** Live tickets (held or paid) by seat, with their order's owner. Optionally leaving some orders out. */
function liveTickets(skipOrder?: (o: StoredOrder) => boolean) {
  const bySeat = new Map<string, { tierId: string; userId: string | null; paid: boolean; holdExpiresAt: string | null }>();
  for (const [seatId, tierId] of SEEDED.sold) bySeat.set(seatId, { tierId, userId: null, paid: true, holdExpiresAt: null });
  for (const [seatId, tierId] of SEEDED.held) bySeat.set(seatId, { tierId, userId: null, paid: false, holdExpiresAt: SEEDED_HOLD_UNTIL });
  for (const order of state.orders) {
    if (skipOrder?.(order)) continue;
    for (const t of order.tickets) {
      if (t.status === 'held' || t.status === 'valid') {
        const paid = t.status === 'valid';
        bySeat.set(t.seatId, { tierId: t.tierId, userId: order.userId, paid, holdExpiresAt: paid ? null : order.holdExpiresAt });
      }
    }
  }
  return bySeat;
}

type TierState = { status: TierStatus; priceVnd: number; nextPrice: Tier['nextPrice']; left: number | null };

/** Status, price today, next price and tickets left, worked out as server/src/tiers.ts does. */
function tierStates(live = liveTickets()): Map<string, TierState> {
  const counts = new Map<string, number>();
  for (const t of live.values()) counts.set(t.tierId, (counts.get(t.tierId) ?? 0) + 1);
  const byId = new Map(TIER_DEFS.map((t) => [t.id, t]));
  const now = nowMs();
  const leftOf = (t: TierDef) => (t.quantity === null ? null : Math.max(0, t.quantity - (counts.get(t.id) ?? 0)));

  const statusOf = (t: TierDef, seen: Set<string>): TierStatus => {
    if (t.saleEndsAt && now >= Date.parse(t.saleEndsAt)) return 'ended';
    if (leftOf(t) === 0) return 'sold_out';
    if (now < Date.parse(t.saleStartsAt)) return 'not_yet';
    if (t.opensAfter && !seen.has(t.opensAfter)) {
      const before = byId.get(t.opensAfter);
      if (before) {
        const s = statusOf(before, new Set([...seen, t.id]));
        if (s === 'on_sale' || s === 'not_yet') return 'not_yet';
      }
    }
    return 'on_sale';
  };

  const out = new Map<string, TierState>();
  for (const t of TIER_DEFS) {
    const steps = [...t.priceSteps].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
    const current = [...steps].reverse().find((s) => Date.parse(s.from) <= now) ?? steps[0];
    const next = steps.find((s) => Date.parse(s.from) > now);
    out.set(t.id, {
      status: statusOf(t, new Set([t.id])),
      priceVnd: current?.priceVnd ?? 0,
      nextPrice: next ? { priceVnd: next.priceVnd, from: new Date(next.from).toISOString() } : null,
      left: leftOf(t),
    });
  }
  return out;
}

function ticketView(order: StoredOrder, t: StoredTicket): OrderTicket {
  const seat = SEAT_BY_ID.get(t.seatId);
  const tier = TIER_DEFS.find((d) => d.id === t.tierId);
  return {
    id: t.id,
    orderCode: order.code,
    seat: { id: t.seatId, level: seat?.level ?? '', row: seat?.row ?? '', number: seat?.number ?? 0 },
    tier: { id: t.tierId, name: tier?.name ?? { vi: t.tierId, en: t.tierId }, vip: tier?.vip ?? false },
    priceVnd: t.priceVnd,
    holderName: t.holderName,
    status: t.status,
    code: t.status === 'valid' ? t.code : null,
    checkedInAt: null,
  };
}

function orderView(order: StoredOrder): Order {
  const payment: Payment | null =
    order.status === 'held' || order.status === 'expired'
      ? { ...BANK, amountVnd: order.totalVnd, note: order.code, qrImageUrl: null, testPay: true }
      : null;
  const tickets = [...order.tickets].sort((a, b) => (SEAT_SORT.get(a.seatId) ?? 0) - (SEAT_SORT.get(b.seatId) ?? 0));
  return {
    code: order.code,
    status: order.status,
    buyer: { ...order.buyer },
    totalVnd: order.totalVnd,
    createdAt: order.createdAt,
    holdExpiresAt: order.holdExpiresAt,
    paidAt: order.paidAt,
    tickets: tickets.map((t) => ticketView(order, t)),
    payment,
  };
}

function ownOrder(user: StoredUser, code: unknown): StoredOrder {
  const wanted = String(code ?? '').trim().toUpperCase();
  const order = state.orders.find((o) => o.code === wanted);
  if (!order) throw fail('not_found', 'No such order');
  if (order.userId !== user.id && user.role !== 'admin') throw fail('not_allowed', 'Not your order');
  return order;
}

// ---------------------------------------------------------------------------
// Every call goes through here: wait a little, maybe fail on purpose, answer.
// ---------------------------------------------------------------------------

function wait(): Promise<void> {
  const ms = delayMs ?? 150 + Math.floor(Math.random() * 300);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Plausible details for a failure asked for on purpose, so the screen's message has something to show. */
function sampleDetails(code: ApiErrorCode): Record<string, unknown> {
  switch (code) {
    case 'bad_request': return { field: 'items' };
    case 'seat_taken': return { seats: ['A12'] };
    case 'seat_blocked': return { seats: [...SEEDED.blocked].slice(0, 1) };
    case 'tier_not_on_sale': return { tierId: 'early-bird', status: 'sold_out' };
    case 'tier_sold_out': return { tierId: 'vip', left: 1 };
    case 'too_many_seats': return { max: MAX_SEATS_PER_ORDER };
    case 'too_many_attempts': return { retryAfterSeconds: 900 };
    default: return {};
  }
}

async function run<T>(method: keyof ApiClient, answer: () => T | Promise<T>): Promise<T> {
  await wait();
  const forced = failures.get(method);
  if (forced) {
    failures.delete(method);
    throw fail(forced.code, `Stand-in: ${method} failing on purpose with ${forced.code}`, forced.details ?? sampleDetails(forced.code));
  }
  sweepExpired();
  try {
    const result = await answer();
    return structuredClone(result);
  } finally {
    save();
    notifySeatWatchers();
  }
}

// ---------------------------------------------------------------------------
// The seat map, live: like Supabase's postgres_changes on `seats`
// ---------------------------------------------------------------------------

type SeatRow = { state: Exclude<SeatState, 'mine'>; holdExpiresAt: string | null };

/** Every seat as the `seats` table holds it: no `mine` (that is only in `hall()`), like the live feed. */
function seatRows(): Map<string, SeatRow> {
  const live = liveTickets();
  const rows = new Map<string, SeatRow>();
  for (const s of SEATS) {
    const t = live.get(s.id);
    rows.set(s.id, t?.paid ? { state: 'sold', holdExpiresAt: null }
      : t ? { state: 'held', holdExpiresAt: t.holdExpiresAt }
      : SEEDED.blocked.has(s.id) ? { state: 'blocked', holdExpiresAt: null }
      : { state: 'free', holdExpiresAt: null });
  }
  return rows;
}

type SeatWatcher = { onChange: SeatChange; last: Map<string, SeatRow> };
const seatWatchers = new Set<SeatWatcher>();
let seatTimer: ReturnType<typeof setInterval> | null = null;

/** Tells every watcher which seats changed since it last heard. */
function notifySeatWatchers(): void {
  if (seatWatchers.size === 0) return;
  const now = seatRows();
  for (const watcher of seatWatchers) {
    for (const [id, row] of now) {
      const before = watcher.last.get(id);
      if (before && before.state === row.state && before.holdExpiresAt === row.holdExpiresAt) continue;
      try {
        watcher.onChange(id, row.state, row.holdExpiresAt);
      } catch (err) {
        console.error('Stand-in: a seat watcher threw', err);
      }
    }
    watcher.last = now;
  }
}

// ---------------------------------------------------------------------------
// The calls
// ---------------------------------------------------------------------------

export const standIn: ApiClient = {
  serverTime: () => run('serverTime', () => ({ now: nowIso(), preview: true })),

  tiers: () =>
    run('tiers', () => {
      const states = tierStates();
      return TIER_DEFS.map((t): Tier => {
        const s = states.get(t.id)!;
        return {
          id: t.id,
          name: t.name,
          perks: COPY_NEEDED,
          vip: t.vip,
          status: s.status,
          priceVnd: s.priceVnd,
          nextPrice: s.nextPrice,
          quantity: t.quantity,
          left: s.left,
          saleStartsAt: t.saleStartsAt,
          saleEndsAt: t.saleEndsAt,
          opensAfter: t.opensAfter,
        };
      });
    }),

  hall: () =>
    run('hall', (): Hall => {
      const me = currentUser();
      const live = liveTickets();
      return {
        layout: LAYOUT,
        seats: SEATS.map((s): Seat => {
          const t = live.get(s.id);
          const state: SeatState =
            t && me && t.userId === me.id ? 'mine'
              : t?.paid ? 'sold'
              : t ? 'held'
              : SEEDED.blocked.has(s.id) ? 'blocked'
              : 'free';
          return { ...s, state, holdExpiresAt: t && !t.paid ? t.holdExpiresAt : null };
        }),
      };
    }),

  watchSeats(onChange) {
    const watcher: SeatWatcher = { onChange, last: (sweepExpired(), seatRows()) };
    seatWatchers.add(watcher);
    // Holds run out by themselves: look every second while anyone is watching.
    seatTimer ??= setInterval(() => {
      sweepExpired();
      notifySeatWatchers();
    }, 1000);
    return () => {
      seatWatchers.delete(watcher);
      if (seatWatchers.size === 0 && seatTimer !== null) {
        clearInterval(seatTimer);
        seatTimer = null;
      }
    };
  },

  progress: () =>
    run('progress', () => {
      let sold = SEEDED.sold.size;
      for (const o of state.orders) for (const t of o.tickets) if (t.status === 'valid') sold++;
      return { seatsTotal: SEATS.length, ticketsSold: sold, preview: true };
    }),

  register: (input) =>
    run('register', () => {
      const email = cleanEmail(input?.email);
      const password = input?.password;
      if (typeof password !== 'string' || password.length < 8) throw badRequest('Password must be at least 8 characters', 'password');
      if (password.length > 200) throw badRequest('Password is too long', 'password');
      if (state.users.some((u) => u.email === email)) throw fail('email_taken', 'That email already has an account');
      const user: StoredUser = {
        id: newUserId(),
        email,
        role: 'buyer',
        name: null,
        phone: null,
        createdAt: nowIso(),
        passwordHash: hashPassword(email, password),
      };
      state.users.push(user);
      logInAs(user);
      return publicUser(user);
    }),

  login: (input) =>
    run('login', () => {
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = typeof input?.password === 'string' ? input.password : '';
      // 10 failures for one email in 15 minutes, as the server counts them.
      const cutoff = Date.now() - 15 * 60_000;
      const recent = (failedLogins.get(email) ?? []).filter((t) => t > cutoff);
      if (recent.length >= 10) {
        const retryAfterSeconds = Math.ceil(((recent[0] ?? Date.now()) + 15 * 60_000 - Date.now()) / 1000);
        throw fail('too_many_attempts', 'Too many failed logins; wait and try again', { retryAfterSeconds });
      }
      const user = state.users.find((u) => u.email === email);
      if (!user || user.passwordHash !== hashPassword(email, password)) {
        failedLogins.set(email, [...recent, Date.now()]);
        throw fail('wrong_login', 'Email or password is wrong');
      }
      failedLogins.delete(email);
      logInAs(user);
      return publicUser(user);
    }),

  logout: async () => {
    try {
      if (state.currentUserId !== null) await run('logout', () => undefined);
    } finally {
      logInAs(null);
      save();
    }
  },

  isLoggedIn: () => auth.get(),
  subscribeAuth: (listener) => auth.subscribe(listener),

  me: () => run('me', () => publicUser(requireUser())),

  updateMe: (patch) =>
    run('updateMe', () => {
      const user = requireUser();
      const name = patch?.name !== undefined ? cleanName(patch.name) : user.name;
      const phone = patch?.phone !== undefined ? cleanPhone(patch.phone) : user.phone;
      user.name = name;
      user.phone = phone;
      return publicUser(user);
    }),

  createOrder: (input) =>
    run('createOrder', () => {
      const user = requireUser();
      const buyer = input?.buyer ?? ({} as Partial<Buyer>);
      const name = cleanName(buyer.name, 'buyer.name');
      const phone = cleanPhone(buyer.phone, 'buyer.phone');
      const email = cleanEmail(buyer.email, 'buyer.email');
      const items = input?.items;
      if (!Array.isArray(items) || items.length === 0) throw badRequest('Pick at least one seat', 'items');
      if (items.length > MAX_SEATS_PER_ORDER) {
        throw fail('too_many_seats', `At most ${MAX_SEATS_PER_ORDER} seats per order`, { max: MAX_SEATS_PER_ORDER });
      }
      const seatIds: string[] = [];
      for (const it of items) {
        if (typeof it?.seatId !== 'string' || typeof it?.tierId !== 'string') throw badRequest('Each item needs seatId and tierId', 'items');
        if (seatIds.includes(it.seatId)) throw badRequest(`Seat ${it.seatId} is in the order twice`, 'items');
        seatIds.push(it.seatId);
      }

      // One waiting order per account: the old one is replaced, so its seats count as free here.
      // It is only actually cancelled if this order goes through, as in the server's transaction.
      const isOld = (o: StoredOrder) => o.userId === user.id && o.status === 'held';
      const live = liveTickets(isOld);

      const unknown = seatIds.filter((id) => !SEAT_BY_ID.has(id));
      if (unknown.length) throw fail('bad_request', `No such seat: ${unknown.join(', ')}`, { field: 'items', seats: unknown });
      const blocked = seatIds.filter((id) => SEEDED.blocked.has(id));
      if (blocked.length) throw fail('seat_blocked', `Not on sale: ${blocked.join(', ')}`, { seats: blocked });
      const taken = seatIds.filter((id) => live.has(id));
      if (taken.length) throw fail('seat_taken', `No longer free: ${taken.join(', ')}`, { seats: taken });

      const states = tierStates(live);
      const wanted = new Map<string, number>();
      for (const it of items) wanted.set(it.tierId, (wanted.get(it.tierId) ?? 0) + 1);
      for (const [tierId, n] of wanted) {
        const st = states.get(tierId);
        if (!st) throw fail('bad_request', `No such tier: ${tierId}`, { field: 'items', tierId });
        if (st.status !== 'on_sale') throw fail('tier_not_on_sale', `${tierId} is ${st.status}`, { tierId, status: st.status });
        if (st.left !== null && st.left < n) throw fail('tier_sold_out', `Only ${st.left} left in ${tierId}`, { tierId, left: st.left });
      }

      for (const old of state.orders.filter(isOld)) {
        old.status = 'cancelled';
        for (const t of old.tickets) if (t.status === 'held') t.status = 'released';
      }

      const now = nowMs();
      const tickets: StoredTicket[] = items.map((it) => ({
        id: state.nextTicketId++,
        seatId: it.seatId,
        tierId: it.tierId,
        priceVnd: states.get(it.tierId)!.priceVnd, // fixed now: a price step during the hold does not change the bill
        holderName: name,
        status: 'held',
        code: null,
      }));
      const order: StoredOrder = {
        code: newOrderCode(),
        userId: user.id,
        status: 'held',
        buyer: { name, phone, email },
        totalVnd: tickets.reduce((sum, t) => sum + t.priceVnd, 0),
        source: cleanSource(input.source),
        createdAt: new Date(now).toISOString(),
        holdExpiresAt: new Date(now + state.holdSeconds * 1000).toISOString(),
        paidAt: null,
        tickets,
      };
      state.orders.push(order);
      // The first booking fills in the account's name and phone.
      if (user.name === null) user.name = name;
      if (user.phone === null) user.phone = phone;
      return orderView(order);
    }),

  getOrder: (code) => run('getOrder', () => orderView(ownOrder(requireUser(), code))),

  requestPaymentCheck: () =>
    run('requestPaymentCheck', (): PaymentCheck => {
      const user = requireUser();
      const waiting = state.orders.some((o) => o.userId === user.id && o.status === 'held');
      if (!waiting) return { requested: false, reason: 'no_waiting_order' };
      const real = Date.now();
      if (real - lastPaymentCheckAt < PAYMENT_CHECK_GAP_MS) return { requested: false, reason: 'too_soon' };
      lastPaymentCheckAt = real;
      return { requested: true }; // nothing to find: the stand-in has no bank. Pay with test-pay.
    }),

  cancelOrder: (code) =>
    run('cancelOrder', () => {
      const order = ownOrder(requireUser(), code);
      if (order.status !== 'held') throw fail('order_not_held', `Order is ${order.status}`);
      order.status = 'cancelled';
      for (const t of order.tickets) if (t.status === 'held') t.status = 'released';
      return orderView(order);
    }),

  testPay: (code) =>
    run('testPay', () => {
      const order = ownOrder(requireUser(), code);
      if (order.status !== 'held') throw fail('order_not_held', `Order is ${order.status}`);
      order.status = 'paid';
      order.paidAt = nowIso();
      for (const t of order.tickets) {
        t.status = 'valid';
        t.code = newTicketCode();
      }
      return orderView(order);
    }),

  myOrders: () =>
    run('myOrders', () => {
      const user = requireUser();
      return state.orders.filter((o) => o.userId === user.id).reverse().map(orderView);
    }),

  myTickets: () =>
    run('myTickets', () => {
      const user = requireUser();
      const out: Ticket[] = [];
      for (const order of [...state.orders].reverse()) {
        if (order.userId !== user.id || order.status !== 'paid') continue;
        const tickets = order.tickets
          .filter((t) => t.status === 'valid' || t.status === 'cancelled')
          .sort((a, b) => (SEAT_SORT.get(a.seatId) ?? 0) - (SEAT_SORT.get(b.seatId) ?? 0));
        for (const t of tickets) out.push(ticketView(order, t));
      }
      return out;
    }),

  renameTicket: (id, holderName) =>
    run('renameTicket', () => {
      const user = requireUser();
      const holder = cleanName(holderName, 'holderName');
      const order = state.orders.find((o) => o.tickets.some((t) => t.id === id));
      const ticket = order?.tickets.find((t) => t.id === id);
      if (!order || !ticket) throw fail('not_found', 'No such ticket');
      if (order.userId !== user.id) throw fail('not_allowed', 'Not your ticket');
      // The server answers this one as 409 bad_request (server/src/tickets.ts); copied as it is.
      if (ticket.status !== 'valid') throw new ApiError(409, 'bad_request', `Ticket is ${ticket.status}`, {});
      ticket.holderName = holder;
      return ticketView(order, ticket);
    }),
};

// ---------------------------------------------------------------------------
// Preview controls
// ---------------------------------------------------------------------------

/**
 * Moves the pretend clock to `iso`; it runs on in real time from there.
 * `null` goes back to the default pretend moment (8 Feb 2027, 20:05 Vietnam time).
 */
export function setStandInClock(iso: string | null): void {
  const target = iso === null ? Date.parse(DEFAULT_CLOCK) : Date.parse(iso);
  if (Number.isNaN(target)) throw new Error(`setStandInClock: not a date: ${iso}`);
  state.clockOffsetMs = target - Date.now();
  save();
}

/** Every answer waits exactly `ms`. `null` goes back to a varied 150 to 450 ms. */
export function setStandInDelay(ms: number | null): void {
  delayMs = ms === null ? null : Math.max(0, ms);
}

/**
 * The next call to `method` rejects with this error, once. `null` clears all
 * planned failures. Details default to a plausible sample for the code.
 */
export function setStandInFailure(method: keyof ApiClient | null, code?: ApiErrorCode, details?: Record<string, unknown>): void {
  if (method === null) {
    failures.clear();
    return;
  }
  if (!code) {
    failures.delete(method);
    return;
  }
  failures.set(method, { code, details });
}

/** How long new holds last, so "time ran out" can be seen in seconds. Default 15 minutes. */
export function setStandInHoldSeconds(seconds: number | null): void {
  state.holdSeconds = seconds === null ? DEFAULT_HOLD_SECONDS : Math.max(1, seconds);
  save();
}

/** Forgets every pretend account, order and ticket, and every preview setting. Logs the visitor out. */
export function resetStandIn(): void {
  state = freshState();
  delayMs = null;
  failures.clear();
  failedLogins.clear();
  lastPaymentCheckAt = -Infinity;
  try {
    session()?.removeItem(STATE_KEY);
  } catch {
    // nothing kept to remove
  }
  auth.set(false);
  notifySeatWatchers();
}
