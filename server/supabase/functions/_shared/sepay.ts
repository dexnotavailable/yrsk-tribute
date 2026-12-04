// SePay helpers shared by the sepay-webhook and sepay-pull hosted functions. Standard web APIs only
// (Web Crypto, URL), so the same file runs on Supabase's Deno and in the Node tests.
// What SePay sends and how it signs it: deploy/sepay.md.

/** The arguments of public.record_payment. */
export interface PaymentArgs {
  p_sepay_id: string;
  p_source: 'poll' | 'webhook';
  p_amount_vnd: number;
  p_content: string;
  p_code: string | null;
  p_bank_time: string | null;
  p_reference: string | null;
}

/** The arguments of public.record_bank_tx (incoming and outgoing movements + running bank balance). */
export interface BankTxArgs {
  p_sepay_id: string;
  p_source: 'poll' | 'webhook';
  p_direction: 'in' | 'out';
  p_amount_vnd: number;
  p_accumulated_vnd: number | null;
  p_content: string;
  p_code: string | null;
  p_bank_time: string | null;
  p_reference: string | null;
}

function parseAccumulated(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Compares without stopping at the first difference, so timing says nothing about the secret. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks a call from SePay: X-SePay-Timestamp is within 5 minutes, and X-SePay-Signature is
 * "sha256=" + hex HMAC-SHA256 of "{timestamp}.{raw body}" keyed with our webhook secret.
 * Uses the raw bytes of the body, never re-encoded JSON.
 */
export async function verifySepaySignature(key: string, timestamp: string | null, signature: string | null,
  rawBody: Uint8Array, nowMs = Date.now()): Promise<boolean> {
  if (!key || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > 300) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const data = new Uint8Array(prefix.length + rawBody.length);
  data.set(prefix, 0);
  data.set(rawBody, prefix.length);
  const expected = 'sha256=' + hex(await crypto.subtle.sign('HMAC', k, data));
  return sameText(expected, signature.trim());
}

/** A Vietnam-time "YYYY-MM-DD HH:mm:ss" (how SePay writes times) as an ISO time with its offset. */
export function vnTimeToIso(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(s.trim());
  return m ? `${m[1]}T${m[2]}+07:00` : null;
}

/** "YYYY-MM-DD HH:mm:ss" in Vietnam time, for asking SePay. */
export function isoToVnTime(ms: number): string {
  return new Date(ms + 7 * 3600_000).toISOString().replace('T', ' ').slice(0, 19);
}

/** SePay's webhook body as record_payment arguments. null for money going out, or a body without an id. */
export function fromWebhook(body: any): PaymentArgs | null {
  if (!body || body.transferType !== 'in' || body.id === undefined || body.id === null) return null;
  const amount = Math.round(Number(body.transferAmount));
  if (!(amount > 0)) return null;
  return {
    p_sepay_id: String(body.id), p_source: 'webhook', p_amount_vnd: amount,
    p_content: typeof body.content === 'string' ? body.content : '',
    p_code: typeof body.code === 'string' ? body.code : null,
    p_bank_time: vnTimeToIso(body.transactionDate),
    p_reference: typeof body.referenceCode === 'string' && body.referenceCode ? body.referenceCode : null,
  };
}

/** One transaction from SePay's payment list as record_payment arguments. null for money going out. */
export function fromListItem(t: any): PaymentArgs | null {
  const amount = Math.round(Number(t?.amount_in));
  if (!(amount > 0) || t?.id === undefined || t?.id === null) return null;
  return {
    p_sepay_id: String(t.id), p_source: 'poll', p_amount_vnd: amount,
    p_content: typeof t.transaction_content === 'string' ? t.transaction_content : '',
    p_code: typeof t.code === 'string' ? t.code : null,
    p_bank_time: vnTimeToIso(t.transaction_date),
    p_reference: typeof t.reference_number === 'string' && t.reference_number ? t.reference_number : null,
  };
}

/** SePay's webhook body as record_bank_tx arguments: captures both 'in' and 'out' plus accumulated balance. */
export function bankTxFromWebhook(body: any): BankTxArgs | null {
  if (!body || (body.transferType !== 'in' && body.transferType !== 'out') || body.id === undefined || body.id === null) return null;
  const amount = Math.round(Number(body.transferAmount));
  if (!(amount > 0)) return null;
  return {
    p_sepay_id: String(body.id), p_source: 'webhook', p_direction: body.transferType, p_amount_vnd: amount,
    p_accumulated_vnd: parseAccumulated(body.accumulated),
    p_content: typeof body.content === 'string' ? body.content : '',
    p_code: typeof body.code === 'string' && body.code ? body.code : null,
    p_bank_time: vnTimeToIso(body.transactionDate),
    p_reference: typeof body.referenceCode === 'string' && body.referenceCode ? body.referenceCode : null,
  };
}

/** One transaction from SePay's payment list as record_bank_tx arguments: captures amount_in, amount_out, and accumulated. */
export function bankTxFromListItem(t: any): BankTxArgs | null {
  if (!t || t.id === undefined || t.id === null) return null;
  const amountIn = Math.round(Number(t.amount_in));
  const amountOut = Math.round(Number(t.amount_out));
  const direction = amountIn > 0 ? 'in' : amountOut > 0 ? 'out' : null;
  const amount = direction === 'in' ? amountIn : direction === 'out' ? amountOut : 0;
  if (!direction || !(amount > 0)) return null;
  return {
    p_sepay_id: String(t.id), p_source: 'poll', p_direction: direction, p_amount_vnd: amount,
    p_accumulated_vnd: parseAccumulated(t.accumulated),
    p_content: typeof t.transaction_content === 'string' ? t.transaction_content : '',
    p_code: typeof t.code === 'string' && t.code ? t.code : null,
    p_bank_time: vnTimeToIso(t.transaction_date),
    p_reference: typeof t.reference_number === 'string' && t.reference_number ? t.reference_number : null,
  };
}

/** The payment-list address: from the last id seen, or on a fresh start a short look back by date. */
export function listUrl(apiBase: string, cursor: string | null, lookbackMinutes: number, nowMs = Date.now()): string {
  const url = new URL(`${apiBase.replace(/\/$/, '')}/transactions/list`);
  if (cursor) url.searchParams.set('since_id', cursor);
  else url.searchParams.set('transaction_date_min', isoToVnTime(nowMs - lookbackMinutes * 60_000));
  return url.toString();
}

/** SePay's ids come back as text; the largest one seen, for the next pull's since_id. */
export function maxId(list: any[], cursor: string | null): string | null {
  let best = cursor ? Number(cursor) : 0;
  for (const t of list) { const id = Number(t?.id); if (Number.isFinite(id) && id > best) best = id; }
  return best > 0 ? String(best) : null;
}
