# Board (Internal Lane Rollup)

High-level status of Dex's internal lanes. Last updated **5 Dec 2026**.

> **For live cross-team & multi-agent coordination** (Active Locks, Requests Queue, `Requested-by` / `Built-by` trail across Dex, `hiwaeri`, `Mel`, and all agents), use **[`docs/agent-board.md`](agent-board.md)** and **[`AGENTS.md`](../AGENTS.md)**.

## Coordinator

- **Done:** Live **`https://kodomare.com`** (Phase 1 Gallery Poster teaser + Wave 2 survey + viral referrals + bilingual `/staff/*`) and **`https://dev.kodomare.com`** (PIN-gated preview + dev-only `kodomare-dev-placeholders` Worker route) running on Cloudflare Workers with GitHub Actions auto-deploy + 1-click rollback (`rollback.yml`). Live Supabase at **15/15 migrations** + **`sepay-pull` & `sepay-webhook` v4** deployed; Google (`"Kodomare"` verified branding), Discord (`Kodomare`), and Email OAuth live (`Facebook` paused until Business Verification). Collaborator `eiraine` (`hiwaeri`) onboarded on `dev` and multiple `dev` updates audited & merged live. Shared multi-agent protocol (`AGENTS.md`, `docs/agent-board.md`, `docs/agent-handoffs/`) established.
- **Next:** Support Sat 5 Dec 21:00 meeting outcomes (show name lock, final copy tweaks, pre-drop `/p/<code>` links + staff role grants) and Mon 7 Dec venue visits.
- **Blocked:** None.

## Web

- **Done:** Shipped Gallery Poster Phase 1 teaser (`#191B20` matte ground, `hiwaeri`'s official 2027 Kodomare logo & mascot favicons, `Be Vietnam Pro` Vietnamese typography, `HÀ NỘI · 2027`, tactile `motion/react` choreography, pixel-locked `44×360` auth stack, `notranslate` guard, FB/Zalo in-app browser hint, bottom contact footer), Wave 2 branching survey (`other_acts` + `staff_note` + `gift_bundle_budget`), account-bound viral referrals (`/r/:code`, `10%` base → `+5%`/friend up to `25%`), strict 1-time `/survey` guard, and bilingual EN/VI dark-grey `/staff/*` console (`HQ` + Emergency Banner, `Links`, `Survey`, auto-sync `Finance`, `Orders & Door`, `Accounts` ledger + live-tier ticket/coupon controls + `RESET SURVEY`). Teaser and survey polish (`REQ-006`) is live: `hiwaeri`'s title artwork drawn in by pen, slower pacing, the Kodomare logo as a bottom signature, a simpler survey, and one shared discount block on the finish screen and the returning homepage. **38/38** stand-in checks passing.
- **Next:** Dex / `hiwaeri` to decide the survey content questions in `REQ-007` (date order, overlapping and missing price ranges). Slot locked show name after Sat 5 Dec meeting; final venue copy, seat map, and team art ahead of Phase 2 (`SITE_MODE=full`).
- **Blocked:** Show name lock (5 Dec meeting); final venue & seat chart (post-7 Dec); final artist assets for Phase 2 launch.

## Server

- **Done:** All **15/15** additive migrations applied live on Supabase (`mcrpmomjdmwayjolelni`, Singapore, `PREVIEW_MODE=true`) and passing **69/69** local PG17 tests (including global `pg-safeupdate` regression guard): core ticketing, live seat map, dedicated-account auto-filing SePay fund ledger (`858k` synced, `0` unmatched) + deployed `sepay-pull` & `sepay-webhook` v4, opaque link tracker, Wave 2 survey + account-bound 10%–25% viral referral engine (`my_survey_reward`, `survey_referrals`), admin account ledger & live-tier ticket/coupon RPCs, `staff_set_banner`, and `staff_reset_survey`.
- **Next:** Create bot's `stats`-role login (`wincred://yrsk-tribute-bot-login`), set `bank_account`/`bank_account_name` + 2.000đ test transfer, upgrade SePay paid plan & register `SEPAY_WEBHOOK_KEY` before Jan ticket sales open.
- **Blocked:** Ticket-sales go-live steps wait for Jan launch timing.

## Bot

- **Done:** Ported off old Node server to Supabase `rpc('stats')` (`valueVnd`), hardened PowerShell `TEMP` handling, built clean dark-slate **`Quỹ sự kiện`** SePay fund widget (`bot/samples/fund-*.png`), and built reusable read-only `npm run sync-discord` coordinator bridge (**15/15** tests + live smoke test green). Lowkey plain-text milestone notes active in `#backend`; all automatic posting/timers/sale pings remain **OFF**.
- **Next:** Wire live `stats`-role login (`wincred://yrsk-tribute-bot-login`), add `#finance` posting once Dex flips it on, and build Jobs 4–6.
- **Blocked:** Live stats/fund reads wait for `wincred://yrsk-tribute-bot-login`; automatic Discord posting waits for Dex's go-ahead.

## Logistics

- **Done:** Full Drive read (`2704_YRSK Tribute`), updated [`docs/logistics/venues.md`](logistics/venues.md) and [`docs/logistics/meeting-2026-12-05.md`](logistics/meeting-2026-12-05.md) with Hub Cổng Nối's 4 Dec **20M all-in offer** + ATAS gear sheet + Mon 7 Dec back-to-back checklist (Option A: Hub Cổng Nối vs Rạp Đại Nam; Option B: Polygon Musik).
- **Next:** Log Sat 5 Dec meeting & Mon 7 Dec site-visit outcomes; Drive sheet rebuild remains parked until Dex unparks it.
- **Blocked:** Drive sheet edits parked by Dex.

## Waiting on Dex or the team

**This weekend — Sat 5 Dec (21:00 meeting) & Mon 7 Dec (venue visits)**
- Lock Plan A / Plan B venue choice after Mon 7 Dec Rạp Đại Nam noon quote → Hub Cổng Nối inspection.
- Lock official show name/concept and drop Wave 2 tracked `/p/<code>` links across FB Group / Fanpage / Discord / TikTok.
- Have `hiwaeri`, `Mel`, `Kylain` sign in once on `kodomare.com` so Dex can grant `marketing`/`admin` roles in `/staff/accounts`.

**Before Phase 2 ticket sales open (Jan 2027)**
- Create bot `stats`-role login (`wincred://yrsk-tribute-bot-login`) & decide `#finance`/`#general`/`#thông-báo` cadence.
- Set `bank_account`/`bank_account_name` + 2.000đ coded transfer test; upgrade SePay paid plan & set `SEPAY_WEBHOOK_KEY`.
- Load final venue seating chart, tiers/merch rules (`docs/selling.md`), and team artwork (`docs/design.md`), then clear ONLY test orders/tickets (never real Phase 1 fan profiles/surveys/coupons!) when flipping `PREVIEW_MODE=false` & `SITE_MODE=full`.
