# server

The backend for the show, on Supabase. Owned by the Server lane. See [docs/lanes/server.md](../docs/lanes/server.md). Every call the site and the bot can make is in [docs/api.md](../docs/api.md).

**Preview only.** Nothing here is in service. Payments are detected by reading SePay's payment list; nothing is ever sent to SePay or the bank.

## What is where

| Folder | What |
|---|---|
| `supabase/migrations/` | The database: tables, the one-seat-one-live-order rule, row-level security, every rule as a database function, the stand-in hall and the tiers, live updates and schedules. Applied in name order |
| `supabase/functions/` | Two hosted functions: `sepay-webhook` (SePay calls it) and `sepay-pull` (the catch-up pull of SePay's payment list). Their logic is in `_shared/` |
| `test/pg/` | The tests: every rule, run against a real local Postgres 17 |
| `config/tiers.json` | The tier list the seed migration was made from |
| `tools/` | `make-stand-in-hall.ts`, `make-seed-sql.ts`, and `sepay-check.ps1` (proves the SePay token still works) |

The Supabase project: `yrsk-tribute`, reference `mcrpmomjdmwayjolelni`, Singapore, free plan. Address and public key are in [deploy/settings.md](../deploy/settings.md).

## Run the tests

Needs Node 24 or newer. From this folder:

```powershell
npm install
```

```powershell
npm test
```

The tests start their own Postgres 17 in the temp folder (the `embedded-postgres` package, about 115 MB in `node_modules`; no Docker). They load small stand-ins for the parts of Supabase the migrations use (`test/pg/supabase-stub.sql`: the anon, authenticated and service_role roles, `auth.users`, `auth.uid()`, pgcrypto, the realtime publication, and Supabase's default grants), apply every migration, and give each test file its own copy of the database. They never touch the hosted project. About 15 seconds. `npm run typecheck` checks the TypeScript.

Why embedded Postgres and not PGlite: PGlite allows one connection at a time, and the most important tests need two at once (two buyers pressing pay for the same seat, two phones scanning one ticket, the same payment arriving twice).

What the stand-ins do not cover: Supabase's login service itself, the realtime server, and the schedules (pg_cron and pg_net are not in a plain Postgres, so the migrations that set them up skip themselves locally). The hosted functions' request handling is tested in Node with the same code Supabase runs; only the few lines that read Deno's environment are untested here.

## Changing the database

Never edit a migration that has been applied to the project. Add a new file in `supabase/migrations/` named with a later timestamp, run `npm test`, then apply it to the project.

- **A new seat chart:** replace the files in `venue/` (or `npm run make-hall` for the stand-in), then `npm run make-seed -- <timestamp>_venue.sql` to write a migration that loads it.
- **Tier or price changes:** edit `config/tiers.json` and make a seed migration the same way, or write the `update public.tiers` / `insert into public.tier_prices` statements directly. A staff screen for this comes with job 11.
- **Settings** live in the one-row `public.settings` table: preview mode, the pretend clock (`clock_offset`), hold minutes (15), seats per order (10), order code prefix (`YT`), show date, sales target, the ticket account's bank details, the venue's layout, and the hosted-functions address. Change them with an `update public.settings` migration.

## Who is staff

Everyone who signs up is a buyer. Staff are listed in the `public.staff` table with one of four roles: `marketing` (link tracker & Wave 2 survey analytics), `door` (check-in only), `admin` (everything), or `stats` (the Discord bot: reads `stats()` and `fund_status()` only). To grant a role after someone signs up, run in the Supabase SQL Editor:

```sql
insert into public.staff (user_id, role)
select id, 'marketing' from auth.users where email = 'someone@example.com';
```

## The bot's account

The Discord bot reads `stats()` and `fund_status()` by logging in as its own `stats`-role account. To finish wiring it: create a dedicated account (e.g. `bot@kodomare.com`), store its password as `wincred://yrsk-tribute-bot-login` (see `deploy/secrets/README.md`), and insert its `staff` row with role `stats`.

## Supabase project settings checklist

| Where in Supabase Dashboard | Setting | Status (4 Dec 2026) |
|---|---|---|
| Authentication → Providers → Email | `Confirm email` OFF, minimum password length `8` | **Done** |
| Authentication → Providers | Google, Discord (`Kodomare` app), Facebook OAuth | **Done** *(Meta Live switch awaits `/privacy` deploy)* |
| Authentication → URL Configuration | Site URL `https://kodomare.com` + `www`, `dev`, `localhost` redirects | **Done** |
| Database Migrations | All 9 migrations (`20261201*` + `20261204*` fund ledger, teaser survey/coupons, link tracker) | **Applied live** |
| Edge Functions → Secrets | `SEPAY_API_TOKEN` | **Done** |
| Edge Functions → Secrets | `SEPAY_WEBHOOK_KEY` | Pending SePay webhook registration ([deploy/sepay.md](../deploy/sepay.md)) |

The hosted functions get the project address and service key from Supabase itself. Nobody stores or handles the service key or database password.

## How the rules are kept

- **One seat, one live order.** A unique index on `tickets(seat_id)` for held and paid tickets refuses a second one, whatever any code does. On top of that, every call that changes seats, orders or payments takes one transaction-wide lock, so those changes happen one at a time (each takes milliseconds). Tested with 25 rounds of two buyers at the same instant, with raw inserts from two connections that skip every function, and with two buyers racing for the last Early Bird ticket.
- **Holds run out.** 15 minutes. Every booking call frees expired holds first, and a schedule does it every minute so the live seat map stays true.
- **A payment counts once.** Each transfer is stored under SePay's transaction id, which is unique. A repeat from the list, from the webhook, or both at the same instant changes nothing.
- **No match, no ticket.** Wrong amount, no code, unknown code, already paid, or seats gone after a late payment: the transfer waits in the staff queue.
- **First scan wins.** Check-in is one update that only succeeds while the ticket is unscanned.
- **Who sees what is in the database.** Row-level security is on for every table. Buyers read only their own orders, tickets and profile; the public reads the seat map and tier list, without anything personal; nobody writes to a table directly. Every function checks its caller's role, and grants say exactly who may call it. A test fails if a new function is added without deciding who may call it.
- **Preview data is tagged.** Accounts, orders and payments made in preview carry `preview = true`, to be wiped at go-live. `test_pay` and `fake_payment` refuse with `not_found` whenever preview is off (tested here, and checked on the hosted project).
- **Only the database calls `sepay-pull`.** It needs a 256-bit secret the database made itself (`private.meta`); the schedule and `request_payment_check()` send it. Nobody handles it.

The Supabase security advisor warns that the public functions are `SECURITY DEFINER` and callable by anon or signed-in users. That is the design: they are the API, each one checks its caller and role inside, and clients have no other way to change anything. Its "RLS enabled, no policy" notes on `settings`, `payments`, `scans` and `staff_log` are on purpose too: no client reads those tables directly.

The first version of these rules was a Node and SQLite server; it was replaced by this once the port passed the same tests. It is in the git history at commit `f118896`.

## Not built yet

Codes and invites, "sit next to me", merch, remind-me, the seats-sold marks, staff seat actions, granting tickets, tier editing, the action log screen, the offline check-in list, the Google Sheet copy of check-ins, the nightly copy of the database to Dex's PC. See jobs 9 to 12 in [docs/lanes/server.md](../docs/lanes/server.md).
