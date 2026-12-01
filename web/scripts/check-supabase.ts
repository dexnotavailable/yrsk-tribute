/*
  READ-ONLY smoke check of the hosted Supabase project, through the site's own
  real back (web/src/api/supabase.ts) and the address and public key in
  web/site.config.json.

  Run from the repo root:   node web/scripts/check-supabase.ts

  Calls only server_time, list_tiers, hall and progress: no login, no account,
  no order, nothing written. Prints one line each, and exits non-zero if any
  call is refused or any answer's shape does not match web/src/api/types.ts
  (supabase.ts turns a wrong shape into 'bad_response').
*/
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// The site's own imports leave off ".ts"; plain Node needs the ending.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw err;
    }
  },
});

const config = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8')) as {
  supabaseUrl?: string;
  supabasePublishableKey?: string;
};
const url = config.supabaseUrl?.trim() ?? '';
const key = config.supabasePublishableKey?.trim() ?? '';
if (!url || !key) {
  console.log('FAIL  web/site.config.json has no supabaseUrl or supabasePublishableKey');
  process.exit(1);
}

const { createSupabaseClient } = await import('../src/api/supabase.ts');
const { isApiError } = await import('../src/api/errors.ts');
const api = createSupabaseClient(url, key);

let failed = 0;
async function line(name: string, body: () => Promise<string>): Promise<void> {
  try {
    console.log(`ok    ${name.padEnd(12)} ${await body()}`);
  } catch (err) {
    failed++;
    if (isApiError(err)) {
      console.log(`FAIL  ${name.padEnd(12)} ${err.code} (status ${err.status}): ${err.message} ${JSON.stringify(err.details)}`);
    } else {
      console.log(`FAIL  ${name.padEnd(12)} ${String(err)}`);
    }
  }
}

await line('server_time', async () => {
  const t = await api.serverTime();
  const vn = new Date(t.now).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' });
  return `now ${t.now} (${vn} Vietnam time), preview ${t.preview ? 'on' : 'off'}`;
});

await line('list_tiers', async () => {
  const tiers = await api.tiers();
  return tiers.map((t) => `${t.id} ${t.status} left ${t.left ?? 'no cap'} @${t.priceVnd}`).join('; ');
});

await line('hall', async () => {
  const hall = await api.hall();
  const counts: Record<string, number> = {};
  for (const seat of hall.seats) counts[seat.state] = (counts[seat.state] ?? 0) + 1;
  const states = Object.entries(counts).map(([state, n]) => `${state} ${n}`).join(', ');
  return `${hall.seats.length} seats (${states}); layout ${hall.layout.id} ${hall.layout.width}x${hall.layout.height}, standIn ${hall.layout.standIn}`;
});

await line('progress', async () => {
  const p = await api.progress();
  return `seatsTotal ${p.seatsTotal}, ticketsSold ${p.ticketsSold}, preview ${p.preview}`;
});

console.log(failed ? `${failed} of 4 calls failed.` : 'All 4 read-only calls answered in the contract\'s shape.');
process.exit(failed ? 1 : 0);
