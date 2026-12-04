// Shared Supabase client for the bot's `stats`-role account (docs/api.md).
// Logs in lazily with BOT_EMAIL + BOT_LOGIN_REF (wincred://yrsk-tribute-bot-login) and refreshes
// automatically; never logs credentials.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readSecretRef } from '../secrets.ts';

export interface SupabaseAuthConfig {
  url: string;
  publishableKey: string;
  email: string | null;
  loginRef: string;
}

export interface RpcCaller {
  rpc<T>(fn: string, params?: Record<string, unknown>): Promise<T>;
}

/**
 * Resolves `{ email, password }` from the credential value and optional `BOT_EMAIL`.
 * When `BOT_EMAIL` is set, the secret is treated strictly as the password (never split on `:`).
 * Otherwise accepts JSON `{"email","password"}`, two-line `email\npassword`, or `email:password`.
 */
export function parseBotLogin(secret: string, emailSetting: string | null): { email: string; password: string } {
  const email = emailSetting?.trim();
  if (email) {
    if (!secret) throw new Error('Bot login secret is empty.');
    return { email, password: secret };
  }
  const trimmed = secret.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { email?: unknown; password?: unknown };
      if (typeof parsed.email === 'string' && parsed.email.trim() && typeof parsed.password === 'string' && parsed.password) {
        return { email: parsed.email.trim(), password: parsed.password };
      }
    } catch {
      // fall through to clear error
    }
  }
  const nl = trimmed.indexOf('\n');
  if (nl > 0) {
    const first = trimmed.slice(0, nl).trim();
    const rest = trimmed.slice(nl + 1).replace(/^\r/, '');
    if (first.includes('@') && rest.length > 0) return { email: first, password: rest };
  }
  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    const left = trimmed.slice(0, colon).trim();
    const right = trimmed.slice(colon + 1);
    if (left.includes('@') && right.length > 0) return { email: left, password: right };
  }
  throw new Error('BOT_EMAIL is not set (required when BOT_LOGIN_REF stores only the password).');
}

function isAuthError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return code === 'PGRST301' || code === 'PT401' || code === '42501' || msg.includes('jwt') || msg.includes('login_needed');
}

export class BotSupabaseRpc implements RpcCaller {
  private readonly cfg: SupabaseAuthConfig;
  private readonly client: SupabaseClient;
  private signedIn = false;
  private signInFlight: Promise<void> | null = null;

  constructor(cfg: SupabaseAuthConfig) {
    this.cfg = cfg;
    this.client = createClient(cfg.url.replace(/\/+$/, ''), cfg.publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  private async ensureSignedIn(force = false): Promise<void> {
    if (this.signedIn && !force) return;
    if (this.signInFlight) return this.signInFlight;
    this.signInFlight = (async () => {
      const secret = await readSecretRef(this.cfg.loginRef);
      const { email, password } = parseBotLogin(secret, this.cfg.email);
      const { error } = await this.client.auth.signInWithPassword({ email, password });
      if (error) throw new Error(`Supabase sign-in failed: ${error.message}`);
      this.signedIn = true;
    })().finally(() => {
      this.signInFlight = null;
    });
    return this.signInFlight;
  }

  async rpc<T>(fn: string, params?: Record<string, unknown>): Promise<T> {
    await this.ensureSignedIn(false);
    let res = params ? await this.client.rpc(fn, params) : await this.client.rpc(fn);
    if (res.error && isAuthError(res.error)) {
      this.signedIn = false;
      await this.ensureSignedIn(true);
      res = params ? await this.client.rpc(fn, params) : await this.client.rpc(fn);
    }
    if (res.error) {
      const code = res.error.code ? ` (${res.error.code})` : '';
      throw new Error(`rpc('${fn}') failed${code}: ${res.error.message}`);
    }
    if (res.data === null || res.data === undefined) {
      throw new Error(`rpc('${fn}') returned empty data`);
    }
    return res.data as T;
  }
}
