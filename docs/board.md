# Board

Who is doing what right now. Last updated **4 Dec 2026**.

## Coordinator

- **Done:** Synced the live `TRIBUTE YRSK` Discord; fixed root `.gitignore` (`/data/`); verified Google, Discord, Facebook, and Email OAuth live on Supabase; applied all 3 new additive SQL migrations live (9/9 in `schema_migrations`); verified `kodomare.com` active on Cloudflare; opened lowkey updates in `#backend`; cleaned up repo docs & READMEs for human teammates.
- **Next:** Deploy **`kodomare.com`** (live teaser + Wave 2 survey + Pixel `/staff`) and **`dev.kodomare.com`** (PIN-gated preview) to Cloudflare Workers Static Assets once Web lands, then post & pin the repo in `#backend`.
- **Blocked:** Waiting on Web Lane's current PR to finish before deploying.

## Web

- **Done:** Design v3.1 full site & 5-step booking built (`web/src/data/*` tracked on `main`, loading copy swapped to `"Chờ xíu…"` / `"Loading…"`). Currently wrapping up the Phase 1 dark teaser, split login/anon gate, live OAuth wiring, 1-by-1 branching survey engine, invisible `/p/<code>` link redirect, `/privacy`, env-var preview PIN gate, and the dark-grey pixel `/staff/*` console.
- **Next:** Push to `main` after real-browser visual check on the dark-grey `/staff` palette, verify live on `kodomare.com` & `dev.kodomare.com`, then slot final Wave 2 survey questions after the 5 Dec meeting.
- **Blocked:** Final Wave 2 survey questions (5 Dec meeting); final venue copy & seat map (post-7 Dec); final artist assets for v3.1 launch.

## Server

- **Done:** All 9 migrations live on Supabase (`mcrpmomjdmwayjolelni`, Singapore, `PREVIEW_MODE=true`) and passing **56/56** local Postgres 17 tests: core ticketing, live seat map, 5-min `sepay-pull`, dedicated-account SePay fund ledger (`Quỹ sự kiện`), `marketing` role, opaque link tracker + atomic claim + unique-visitor attribution, and Wave 2 survey + account-bound shareable `%`-off coupons.
- **Next:** Deploy updated `sepay-pull`/`sepay-webhook` Edge Functions (with `amount_out` & `accumulated` balance capture), grant `admin`/`marketing` rows in `public.staff` after Dex & team sign in, set `bank_account`/`bank_account_name` + 2.000đ test transfer, and create the bot's `stats`-role account.
- **Blocked:** Hosting Edge Function redeploy & `SEPAY_WEBHOOK_KEY` / SePay paid plan (>50 tx/mo) wait for Dex's timing; bank details wait for ticket sales prep.

## Bot

- **Done:** Ported off old Node server to Supabase `rpc('stats')` (`valueVnd`), fixed PowerShell `TEMP` handling, built & polished clean dark-slate **`Quỹ sự kiện`** SePay fund widget (`bot/samples/fund-*.png`), and built reusable read-only `npm run sync-discord` coordinator bridge (`bot/outbox/` gitignored; **15/15** tests + live smoke test green). Message Content Intent enabled. Lowkey plain-text milestone notes active in `#backend`; all automatic posting/timers/sale pings remain **OFF**.
- **Next:** Wire live Supabase `stats`-role login (`wincred://yrsk-tribute-bot-login`), add `#backend`/`#finance` channel allowlist updates once Dex approves flipping `#finance` on, and build Jobs 4–6.
- **Blocked:** Live stats/fund reads wait for `wincred://yrsk-tribute-bot-login`; automatic Discord posting waits for Dex's schedule & go-ahead.

## Logistics

- **Done:** Full Drive read (`2704_YRSK Tribute`: `TỔNG`, `DATA`, `Notes`), updated `docs/logistics/venues.md` with all 4 Dec scout reports, recovered extra `#tài-liệu` Drive & Wave 1 Google Form links in `reading-the-drive.md`, and created the 1-page Sat 5 Dec meeting pack ([meeting-2026-12-05.md](logistics/meeting-2026-12-05.md)).
- **Next:** Ready to log 5 Dec meeting & Mon 7 Dec Đại Nam / Cổng Nối / Polygon visit outcomes; Drive sheet rebuild (`TỔNG` 93-row Tasklist, people merge, budget) stays parked until Dex unparks it.
- **Blocked:** Drive sheet edits parked by Dex (Google Sheets MCP refused; Brave holds Google login for future edits).

## Waiting on Dex or the team

**This weekend — Sat 5 Dec (21:00 meeting) & Mon 7 Dec (venue visits)**
- Lock Plan A / Plan B venue choice after Mon 7 Dec Rạp Đại Nam new quote vs Hub Cổng Nối (~15–20M, 200+ seated) vs Polygon (18–20M, 120 seated max).
- Lock show name, concept, theme (`maanx` & `Kylain`), and final **Wave 2 survey questions** + `%`-off coupon percentage.
- Test live `kodomare.com` login (Google / Discord / Email) so Dex & `maanx` get `admin` / `marketing` staff roles, and flip Meta Facebook Login app from Development → Live once `kodomare.com/privacy` is reachable.

**Before ticket sales open (9 or 16 Jan 2027)**
- Create bot's `stats`-role Supabase login (`wincred://yrsk-tribute-bot-login`) & choose `#finance` / `#general` / `#thông-báo` posting schedule.
- Set `bank_account` / `bank_account_name` in `public.settings` + run 1 real 2.000đ coded transfer test (`YT`+6 digits).
- Upgrade SePay from Free (50 tx/mo) to paid plan & register `sepay-webhook` (`SEPAY_WEBHOOK_KEY`).
- Finalize venue seating chart (row by row), Early Bird / VIP / merch rules in `docs/selling.md`, guest bands & setlist reveals, team lines for `bot/copy/insults.txt`, and final artwork (`docs/design.md`).
