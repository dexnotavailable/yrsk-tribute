// The two hosted functions' request handling, with what they need passed in, so the Node tests can
// run them against the local database exactly as Supabase runs them. index.ts in each function only
// wires in Deno's environment and the service-role database call.
import { verifySepaySignature, fromWebhook, fromListItem, bankTxFromWebhook, bankTxFromListItem, listUrl, maxId } from './sepay.ts';

export interface Deps {
  env(name: string): string | undefined;
  rpc<T = any>(fn: string, args: Record<string, unknown>): Promise<T>;
  fetch: typeof fetch;
  log?(msg: string): void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * sepay-webhook: SePay calls this the moment money lands. Checks the HMAC signature (secret
 * SEPAY_WEBHOOK_KEY), records the payment once, and answers {"success": true}, which is what SePay
 * needs to stop retrying. Any other answer makes SePay retry for about 33 minutes.
 */
export function webhookHandler(deps: Deps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json(405, { success: false, error: 'POST only' });
    const key = deps.env('SEPAY_WEBHOOK_KEY');
    if (!key) return json(503, { success: false, error: 'not_configured' });
    const raw = new Uint8Array(await req.arrayBuffer());
    const ok = await verifySepaySignature(key, req.headers.get('x-sepay-timestamp'), req.headers.get('x-sepay-signature'), raw);
    if (!ok) return json(401, { success: false, error: 'bad_signature' });
    let body: unknown;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return json(400, { success: false, error: 'bad_request' }); }
    const args = fromWebhook(body);
    if (args) {
      try {
        await deps.rpc('record_payment', { ...args });
      } catch (err) {
        deps.log?.(`record_payment failed: ${String(err).slice(0, 300)}`);
        return json(500, { success: false });
      }
    }
    const txArgs = bankTxFromWebhook(body);
    if (txArgs) {
      try {
        await deps.rpc('record_bank_tx', { ...txArgs });
      } catch (err) {
        deps.log?.(`record_bank_tx failed: ${String(err).slice(0, 300)}`);
        return json(500, { success: false });
      }
    }
    return json(200, { success: true });
  };
}

/**
 * sepay-pull: reads SePay's payment list (secret SEPAY_API_TOKEN) and records every incoming
 * transfer once. Only the database calls it: the request must carry the x-pull-secret header,
 * which sepay_pull_begin checks against the secret kept inside the database. At most one pull every
 * 5 seconds overall; read-only towards SePay; a payment already recorded changes nothing.
 * Optional SEPAY_API_BASE and SEPAY_LOOKBACK_MINUTES.
 */
export function pullHandler(deps: Deps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json(405, { ok: false, error: 'POST only' });
    const token = deps.env('SEPAY_API_TOKEN');
    if (!token) return json(503, { ok: false, error: 'not_configured' });
    const begin = await deps.rpc<{ go: boolean; refused?: boolean; cursor: string | null }>('sepay_pull_begin',
      { p_secret: req.headers.get('x-pull-secret') });
    if (begin.refused) return json(401, { ok: false, error: 'not_allowed' });
    if (!begin.go) return json(200, { ok: true, skipped: true });

    const apiBase = deps.env('SEPAY_API_BASE') ?? 'https://my.sepay.vn/userapi';
    const lookback = Number(deps.env('SEPAY_LOOKBACK_MINUTES') ?? '60');
    let cursor = begin.cursor;
    let fresh = 0;
    let freshBankTx = 0;
    let error: string | null = null;
    try {
      const res = await deps.fetch(listUrl(apiBase, cursor, lookback), {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429) error = `SePay asked us to slow down (429), retry after ${res.headers.get('x-sepay-userapi-retry-after') ?? '?'}s`;
      else if (res.status === 401) error = 'SePay refused the token (401)';
      else if (!res.ok) error = `SePay answered ${res.status}`;
      else {
        const data = await res.json() as { transactions?: any[] };
        const list = (data.transactions ?? []).slice().sort((a, b) => Number(a.id) - Number(b.id));
        for (const t of list) {
          const args = fromListItem(t);
          if (args) {
            const r = await deps.rpc<{ duplicate: boolean }>('record_payment', { ...args });
            if (!r.duplicate) fresh++;
          }
          const txArgs = bankTxFromListItem(t);
          if (txArgs) {
            const r = await deps.rpc<{ duplicate: boolean }>('record_bank_tx', { ...txArgs });
            if (!r.duplicate) freshBankTx++;
          }
        }
        cursor = maxId(list, cursor);
      }
    } catch (err) {
      error = String(err).slice(0, 300);
    }
    await deps.rpc('sepay_pull_done', { p_cursor: cursor, p_error: error });
    return json(error ? 502 : 200, { ok: !error, fresh, freshBankTx, error });
  };
}
