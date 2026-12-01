// SePay: pulling the payment list (works today), and checking SePay's calls to us (waits for the domain).
// Read-only towards SePay. See deploy/sepay.md.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getMeta, setMeta } from './db.ts';
import { iso, isoToVnTime, vnTimeToIso, type Core } from './core.ts';
import { ingestPayment } from './payments.ts';

export type FetchFn = typeof fetch;

interface SepayTx {
  id: string | number;
  transaction_date: string;
  amount_in: string | number;
  amount_out: string | number;
  transaction_content: string | null;
  reference_number: string | null;
  code: string | null;
}

export interface PollerStatus {
  polling: boolean;
  lastPollAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
}

const CURSOR_KEY = 'sepay_last_id';

export class SepayPoller {
  status: PollerStatus;
  private core: Core;
  private fetchFn: FetchFn;
  private token: () => Promise<string | null>;
  private timer: NodeJS.Timeout | null = null;
  private nextAt = 0;
  private running = false;
  private busy: Promise<void> | null = null;

  constructor(core: Core, fetchFn: FetchFn, token: () => Promise<string | null>) {
    this.core = core;
    this.fetchFn = fetchFn;
    this.token = token;
    this.status = { polling: false, lastPollAt: null, lastOkAt: null, lastError: null };
  }

  start(): void {
    this.running = true;
    this.status.polling = true;
    this.schedule(0);
  }

  stop(): void {
    this.running = false;
    this.status.polling = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** An order has just started waiting: poll soon rather than at the idle pace. */
  nudge(): void {
    if (!this.running) return;
    const soon = Date.now() + this.core.settings.SEPAY_POLL_SECONDS_WAITING * 1000;
    if (this.nextAt > soon) this.schedule(this.core.settings.SEPAY_POLL_SECONDS_WAITING * 1000);
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.nextAt = Date.now() + ms;
    this.timer = setTimeout(() => void this.tick(), ms);
    this.timer.unref?.();
  }

  private ordersWaiting(): boolean {
    return !!this.core.db.prepare(`SELECT 1 FROM orders WHERE status = 'held' AND hold_expires_at > ? LIMIT 1`).get(iso(this.core.clock.now()));
  }

  private async tick(): Promise<void> {
    let waitMs: number | null = null;
    try {
      waitMs = await this.pollOnce();
    } catch (err) {
      this.core.log.error('SePay poll failed', err);
    }
    if (!this.running) return;
    const s = this.core.settings;
    const pace = (this.ordersWaiting() ? s.SEPAY_POLL_SECONDS_WAITING : s.SEPAY_POLL_SECONDS_IDLE) * 1000;
    this.schedule(Math.max(pace, waitMs ?? 0));
  }

  /** One pull of the payment list. Answers how long SePay asked us to wait, if it did. */
  pollOnce(): Promise<number | null> {
    if (this.busy) return this.busy.then(() => null);
    const run = this.doPoll();
    this.busy = run.then(() => {}, () => {});
    return run.finally(() => { this.busy = null; });
  }

  private async doPoll(): Promise<number | null> {
    const s = this.core.settings;
    this.status.lastPollAt = new Date().toISOString();
    const token = await this.token();
    if (!token) {
      this.status.lastError = 'No SePay token in Credential Manager';
      return null;
    }
    const url = new URL(`${s.SEPAY_API_BASE}/transactions/list`);
    const cursor = getMeta(this.core.db, CURSOR_KEY);
    if (cursor) url.searchParams.set('since_id', cursor);
    // First pull on a fresh database: look back a little, not through the whole history.
    else url.searchParams.set('transaction_date_min', isoToVnTime(new Date(Date.now() - s.SEPAY_LOOKBACK_MINUTES * 60_000)));

    const res = await this.fetchFn(url, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get('x-sepay-userapi-retry-after') ?? '5');
      this.status.lastError = `SePay asked us to slow down (429), waiting ${wait}s`;
      return wait * 1000;
    }
    if (!res.ok) {
      this.status.lastError = res.status === 401 ? 'SePay refused the token (401)' : `SePay answered ${res.status}`;
      return null;
    }
    const data = await res.json() as { status?: number; transactions?: SepayTx[] };
    const list = (data.transactions ?? []).slice().sort((a, b) => Number(a.id) - Number(b.id));
    let maxId = cursor ? Number(cursor) : 0;
    let fresh = 0;
    for (const t of list) {
      const id = Number(t.id);
      if (id > maxId) maxId = id;
      const amountIn = Math.round(Number(t.amount_in));
      if (!(amountIn > 0)) continue; // money going out is not ours to look at
      const r = ingestPayment(this.core, {
        sepayId: String(t.id), source: 'poll', amountVnd: amountIn,
        content: t.transaction_content ?? '', code: t.code ?? null,
        bankTime: vnTimeToIso(t.transaction_date), reference: t.reference_number ?? null,
      });
      if (!r.duplicate) fresh++;
    }
    if (maxId > 0) setMeta(this.core.db, CURSOR_KEY, String(maxId));
    if (fresh) this.core.log.info(`SePay: ${fresh} new incoming payment(s)`);
    this.status.lastOkAt = new Date().toISOString();
    this.status.lastError = null;
    return null;
  }
}

/**
 * Checks a call from SePay: the timestamp is within 5 minutes and the signature is the HMAC-SHA256 of
 * "{timestamp}.{raw body}" with our key. Uses the raw bytes, never re-encoded JSON.
 */
export function verifySepaySignature(key: string, timestamp: string | undefined, signature: string | undefined, rawBody: Buffer, nowMs = Date.now()): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;
  const expected = 'sha256=' + createHmac('sha256', key).update(`${timestamp}.`).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Saves and matches the transfer SePay sent. Money going out is acknowledged and ignored. */
export function ingestWebhook(core: Core, body: any): void {
  if (body?.transferType !== 'in') return;
  const amount = Math.round(Number(body.transferAmount));
  if (!(amount > 0) || body.id === undefined || body.id === null) return;
  ingestPayment(core, {
    sepayId: String(body.id), source: 'webhook', amountVnd: amount,
    content: typeof body.content === 'string' ? body.content : '', code: typeof body.code === 'string' ? body.code : null,
    bankTime: vnTimeToIso(body.transactionDate), reference: typeof body.referenceCode === 'string' ? body.referenceCode : null,
  });
}
