// Test harness: a fresh server on a free port with its own database in a temporary folder.
// Tests never touch data/ or the real SePay account.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, type App } from '../src/app.ts';
import { loadSettings, type Settings } from '../src/settings.ts';
import { silentLogger, type Clock } from '../src/core.ts';
import { setRole } from '../src/accounts.ts';
import type { Role } from '../src/http.ts';
import type { Tier } from '../src/tiers.ts';
import type { FetchFn } from '../src/sepay.ts';

export const SALES_OPEN = '2027-02-08T13:00:00.000Z'; // 20:00 Vietnam time

/** Small tiers so sold-out cases are quick to reach. */
export const TEST_TIERS: Tier[] = [
  { id: 'early-bird', name: { vi: 'Early Bird', en: 'Early Bird' }, perks: { vi: [], en: [] }, vip: false, quantity: 3,
    saleStartsAt: SALES_OPEN, saleEndsAt: null, opensAfter: null, priceSteps: [{ from: SALES_OPEN, priceVnd: 150000 }] },
  { id: 'standard', name: { vi: 'Standard', en: 'Standard' }, perks: { vi: [], en: [] }, vip: false, quantity: null,
    saleStartsAt: SALES_OPEN, saleEndsAt: null, opensAfter: 'early-bird',
    priceSteps: [{ from: SALES_OPEN, priceVnd: 200000 }, { from: '2027-03-28T17:00:00.000Z', priceVnd: 250000 }] },
  { id: 'vip', name: { vi: 'VIP', en: 'VIP' }, perks: { vi: [], en: [] }, vip: true, quantity: 2,
    saleStartsAt: SALES_OPEN, saleEndsAt: null, opensAfter: null, priceSteps: [{ from: SALES_OPEN, priceVnd: 400000 }] },
];

export class TestClock implements Clock {
  t: number;
  constructor(isoTime: string) { this.t = Date.parse(isoTime); }
  now() { return new Date(this.t); }
  advanceMinutes(m: number) { this.t += m * 60_000; }
  set(isoTime: string) { this.t = Date.parse(isoTime); }
}

export interface TestServer {
  app: App;
  url: string;
  clock: TestClock;
  dir: string;
  settings: Settings;
  api(method: string, path: string, opts?: { token?: string | null; body?: unknown; headers?: Record<string, string>; raw?: string }): Promise<{ status: number; body: any }>;
  user(email: string, role?: Role): Promise<{ token: string; id: number }>;
  close(): Promise<void>;
}

export const BUYER = { name: 'Test Buyer', phone: '0912345678', email: 'buyer@example.test' };

export async function startServer(opts: {
  settings?: Partial<Settings>;
  tiers?: Tier[];
  fetch?: FetchFn;
  secrets?: Record<string, string>;
  now?: string;
} = {}): Promise<TestServer> {
  const dir = mkdtempSync(join(tmpdir(), 'yrsk-test-'));
  const tiersFile = join(dir, 'tiers.json');
  writeFileSync(tiersFile, JSON.stringify(opts.tiers ?? TEST_TIERS));
  const settings = loadSettings({
    DATABASE_PATH: join(dir, 'test.sqlite'),
    TIERS_FILE: tiersFile,
    PREVIEW_MODE: true,
    PREVIEW_CLOCK: null,
    SEPAY_POLLING: false,
    BOT_API_KEY_REF: 'wincred://test-bot-key',
    SEPAY_WEBHOOK_KEY_REF: 'wincred://test-webhook-key',
    BANK_ACCOUNT: '000000000',
    BANK_ACCOUNT_NAME: 'TEST ACCOUNT',
    ...opts.settings,
  }, {});
  const clock = new TestClock(opts.now ?? '2027-02-08T14:00:00.000Z');
  const secrets = opts.secrets ?? {};
  const app = createApp({ settings, clock, log: silentLogger, fetch: opts.fetch, readSecret: async (ref) => secrets[ref] ?? null });
  await app.init();
  const port = await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${port}`;

  const api: TestServer['api'] = async (method, path, o = {}) => {
    const headers: Record<string, string> = { ...o.headers };
    if (o.token) headers.Authorization = `Bearer ${o.token}`;
    let body: string | undefined = o.raw;
    if (o.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(o.body); }
    const res = await fetch(url + path, { method, headers, body });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  const user: TestServer['user'] = async (email, role) => {
    const r = await api('POST', '/auth/register', { body: { email, password: 'password123' } });
    if (r.status !== 201) throw new Error(`register ${email}: ${JSON.stringify(r.body)}`);
    if (role && role !== 'buyer') setRole(app.core, email, role);
    return { token: r.body.token, id: r.body.user.id };
  };

  return {
    app, url, clock, dir, settings, api, user,
    async close() {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Holds seats for a buyer and answers the order. */
export async function hold(s: TestServer, token: string, items: { seatId: string; tierId: string }[], buyer = BUYER) {
  const r = await s.api('POST', '/orders', { token, body: { buyer, items } });
  return r;
}

/** A fake SePay transactions/list that answers whatever is in `list` at the time of the call. */
export function fakeSepay() {
  const calls: URL[] = [];
  const state = { list: [] as any[], status: 200, headers: {} as Record<string, string> };
  const fn: FetchFn = async (input) => {
    calls.push(new URL(String(input)));
    return new Response(JSON.stringify({ status: 200, transactions: state.list }), { status: state.status, headers: state.headers });
  };
  return { fn, calls, state };
}

export function sepayTx(id: number, amountIn: number, content: string, extra: Record<string, unknown> = {}) {
  return {
    id: String(id), bank_brand_name: 'VPBank', account_number: '000000000', transaction_date: '2027-02-08 21:10:00',
    amount_in: `${amountIn}.00`, amount_out: '0.00', accumulated: '0.00', transaction_content: content,
    reference_number: `REF${id}`, code: null, sub_account: null, bank_account_id: '1', ...extra,
  };
}
