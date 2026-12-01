// What the hosted functions get from Supabase's Deno: their environment, and calls to database
// functions as the service role. The key is provided to the function by Supabase itself; it is
// never stored in this repo or printed.
import type { Deps } from './handlers.ts';

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY');
  if (!key) throw new Error('No service key in the function environment');
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // legacy JWT keys also go here
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${fn} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export const denoDeps: Deps = {
  env: (name) => Deno.env.get(name),
  rpc,
  fetch: (input, init) => fetch(input, init),
  log: (msg) => console.error(msg),
};
