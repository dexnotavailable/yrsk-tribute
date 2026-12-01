/*
  Checks that an answer from the backend has the shape types.ts says, before
  any screen sees it. Used by supabase.ts on every answer (a wrong shape
  becomes 'bad_response') and by web/scripts/check-supabase.ts. Extra fields
  are allowed; missing or wrongly typed ones are not.

  Keep it in step with types.ts: each checker names the type it checks.
*/
import type {
  Hall,
  Order,
  PaymentCheck,
  Progress,
  ServerTime,
  Ticket,
  Tier,
  User,
} from './types';

export class ShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShapeError';
  }
}

type Check = (value: unknown, at: string) => void;

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'string') return `"${value.length > 40 ? `${value.slice(0, 40)}…` : value}"`;
  return typeof value === 'object' ? 'an object' : `${typeof value} ${String(value)}`;
}

const bad = (at: string, want: string, value: unknown): never => {
  throw new ShapeError(`${at}: expected ${want}, got ${describe(value)}`);
};

const str: Check = (v, at) => void (typeof v === 'string' || bad(at, 'text', v));
const num: Check = (v, at) => void ((typeof v === 'number' && Number.isFinite(v)) || bad(at, 'a number', v));
const int: Check = (v, at) => void (Number.isInteger(v) || bad(at, 'a whole number', v));
const bool: Check = (v, at) => void (typeof v === 'boolean' || bad(at, 'true or false', v));
const time: Check = (v, at) => void ((typeof v === 'string' && !Number.isNaN(Date.parse(v))) || bad(at, 'an ISO time', v));
const oneOf = (...allowed: readonly unknown[]): Check => (v, at) =>
  void (allowed.includes(v) || bad(at, allowed.map((a) => JSON.stringify(a)).join(' | '), v));
const nullable = (inner: Check): Check => (v, at) => {
  if (v !== null) inner(v, at);
};
const list = (inner: Check): Check => (v, at) => {
  if (!Array.isArray(v)) bad(at, 'a list', v);
  (v as unknown[]).forEach((item, i) => inner(item, `${at}[${i}]`));
};
const obj = (fields: Record<string, Check>): Check => (v, at) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(at, 'an object', v);
  const record = v as Record<string, unknown>;
  for (const [key, check] of Object.entries(fields)) {
    if (!(key in record)) throw new ShapeError(`${at}.${key}: missing`);
    check(record[key], `${at}.${key}`);
  }
};

const localText = obj({ vi: str, en: str });

/** ServerTime */
const serverTime = obj({ now: time, preview: bool });

/** Tier */
const tier = obj({
  id: str,
  name: localText,
  perks: obj({ vi: list(str), en: list(str) }),
  vip: bool,
  status: oneOf('not_yet', 'on_sale', 'sold_out', 'ended'),
  priceVnd: int,
  nextPrice: nullable(obj({ priceVnd: int, from: time })),
  quantity: nullable(int),
  left: nullable(int),
  saleStartsAt: time,
  saleEndsAt: nullable(time),
  opensAfter: nullable(str),
});

/** Seat */
const seat = obj({
  id: str,
  level: str,
  block: str,
  row: str,
  number: int,
  x: num,
  y: num,
  zone: nullable(str),
  state: oneOf('free', 'held', 'sold', 'blocked', 'mine'),
  holdExpiresAt: nullable(time),
});

/** Hall */
const hall = obj({
  layout: obj({
    id: str,
    name: str,
    standIn: bool,
    width: num,
    height: num,
    levels: list(obj({ id: str, rows: list(str) })),
  }),
  seats: list(seat),
});

/** Progress */
const progress = obj({ seatsTotal: int, ticketsSold: int, preview: bool });

/** User */
const user = obj({
  id: str,
  email: str,
  role: oneOf('buyer', 'door', 'admin', 'stats'),
  name: nullable(str),
  phone: nullable(str),
  createdAt: time,
});

/** Ticket */
const ticket = obj({
  id: int,
  orderCode: str,
  seat: obj({ id: str, level: str, row: str, number: int }),
  tier: obj({ id: str, name: localText, vip: bool }),
  priceVnd: int,
  holderName: str,
  status: oneOf('held', 'valid', 'released', 'cancelled'),
  code: nullable(str),
  checkedInAt: nullable(time),
});

/** Payment */
const payment = obj({
  bankName: str,
  bankCode: str,
  accountNumber: nullable(str),
  accountName: nullable(str),
  amountVnd: int,
  note: str,
  qrImageUrl: nullable(str),
  testPay: bool,
});

/** Order */
const order = obj({
  code: str,
  status: oneOf('held', 'paid', 'expired', 'cancelled'),
  buyer: obj({ name: str, phone: str, email: str }),
  totalVnd: int,
  createdAt: time,
  holdExpiresAt: time,
  paidAt: nullable(time),
  tickets: list(ticket),
  payment: nullable(payment),
});

/** PaymentCheck */
const paymentCheck: Check = (v, at) => {
  obj({ requested: bool })(v, at);
  if ((v as { requested: boolean }).requested === false) obj({ reason: oneOf('no_waiting_order', 'too_soon') })(v, at);
};

function checker<T>(check: Check): (value: unknown, at: string) => T {
  return (value, at) => {
    check(value, at);
    return value as T;
  };
}

/** Each returns the value typed, or throws a ShapeError saying which field is wrong. */
export const shapes = {
  serverTime: checker<ServerTime>(serverTime),
  tiers: checker<{ tiers: Tier[] }>(obj({ tiers: list(tier) })),
  hall: checker<Hall>(hall),
  progress: checker<Progress>(progress),
  user: checker<{ user: User }>(obj({ user })),
  order: checker<{ order: Order }>(obj({ order })),
  orders: checker<{ orders: Order[] }>(obj({ orders: list(order) })),
  tickets: checker<{ tickets: Ticket[] }>(obj({ tickets: list(ticket) })),
  ticket: checker<{ ticket: Ticket }>(obj({ ticket })),
  paymentCheck: checker<PaymentCheck>(paymentCheck),
};
