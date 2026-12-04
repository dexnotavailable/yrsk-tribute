# Board

Who is doing what right now. Each lane keeps its own three lines up to date. Last updated 4 Dec 2026.

## Coordinator

- **Done:** Synced the live `TRIBUTE YRSK` Discord (all 18 channels through 4 Dec); drained the 7 old items in `docs/inbox.md`; fixed root `.gitignore` (`data/` → `/data/`) so `web/src/data/*` stops being ignored on `main`; logged Server's 6 verified Web contract answers and today's 3-way venue scout; spun up dedicated nested threads for all four worker lanes.
- **Next:** Discuss and lock the updated gameplan with Dex (Website Survey Wave 2 funnel, Plan A vs Plan B venue after 5 Dec & 7 Dec meetings, SePay `#finance` account/personal-tx rules, and selling ladder alignment).
- **Blocked:** Nothing.

## Web

- **Done:** Design v3.1 built (opening, 2:1 black-letterbox desktop / borderless mobile poster, vertical programme, guest cards, good-to-know, seats bar, black end screen, `/dang-nhap`, 5-step `/dat-ve` booking against stand-in by default, `?backend=supabase` for live). Supabase `Confirm email` is OFF (2 Dec) and all 6 Server contract questions are now verified.
- **Next:** Commit `web/src/data/{event,standin}.ts` onto `main`, swap loading line to `"Chờ xíu…"` / `"Loading…"`, clean stale `Confirm email` notes, then review guest bands → booking & `[copy needed]` gaps with Dex; await gameplan call on Survey Wave 2 vs `/ve-cua-toi` + Art panel.
- **Blocked:** Venue copy/seat map should stay venue-agnostic until after 5 Dec / 7 Dec venue lock. All art except Kodomare SVG logo is placeholder.

## Bot

- **Done:** Jobs 1–3 built (dark KPI PNG card via `@resvg/resvg-js`, 5h quiet-hours timer, sale ping, `/kpi`, fixtures/tests). In `TRIBUTE YRSK` as `máy chạy thận#9122`; hard allowlist (`#general`, `#thông-báo`); `POSTING=off`, `KPI_TIMER=off`, `SALE_PING=off`; read-only `bot/tools/read-wincred.ps1`. Message Content Intent enabled 4 Dec.
- **Next:** Port `api.ts`/`settings.ts` off removed `localhost:8787` to Supabase `rpc('stats')` (and fix `moneyVnd` → `valueVnd`), and build + render sample previews of the clean `#finance` SePay fund ("sao kê") update widget (posting stays OFF).
- **Blocked:** Live stats read waits for Dex to create the `stats`-role Supabase login (`wincred://yrsk-tribute-bot-login`). Turning on posting waits for Dex's visual sign-off on the `#finance` widget, channel/schedule confirmation, and personal-transfer filtering rule.

## Server

- **Done:** Supabase live (`mcrpmomjdmwayjolelni`, Singapore, `PREVIEW_MODE=true`): 6 migrations, `sepay-webhook`/`sepay-pull`, 42 PG17 tests; live 5-min `sepay-pull` proven 2 Dec. All 6 Web contract questions verified against migrations (4 Dec).
- **Next:** Document the 6 verified Web contract answers and planned `fund_status()` SePay ledger contract in `docs/api.md`; draft local migration + PG17 tests for full SePay fund tracking (`in`/`out`/`accumulated` + filtering) without touching live prod yet. Then bank fields + 2.000đ test transfer, bot `stats` login, and Jobs 9–11 (or Survey Wave 2 if prioritized).
- **Blocked:** `public.settings.bank_account`/`bank_account_name` still `NULL` (`qrImageUrl` returns `null`); real 2.000đ auto-match test, `wincred://yrsk-tribute-bot-login`, SePay paid plan (>50 tx/mo), and `SEPAY_WEBHOOK_KEY` wait for Dex.

## Logistics

- **Done:** Full read of Drive `2704_YRSK Tribute` (`TỔNG`, `DATA`, `Notes`), budget/audience draft, initial venue research. Extra `#tài-liệu` Drive & Google Form links recovered from Discord (4 Dec).
- **Next:** Update `docs/logistics/venues.md` & `reading-the-drive.md` with 4 Dec Discord scout reports/links and draft a 1-page Sat 5 Dec meeting pack (`docs/logistics/meeting-2026-12-05.md`). Drive sheet edits remain parked until Dex unparks them.
- **Blocked:** Google Sheets/Docs MCP refused (Drive reads fine; Brave holds Dex's Google login for edits). Drive edits parked by Dex.

## Waiting on Dex or the team

Grouped by what it unblocks, soonest first. Announce target **28 Dec**; sales open **9 Jan or 16 Jan 2027**; target show **Sun 11 Apr 2027**.

**Now: tomorrow's meeting (Sat 5 Dec 21:00) & updated gameplan**
- Lock Plan A / Plan B venue strategy (Rạp Đại Nam price-hike meeting **Mon 7 Dec noon** vs Hub Cổng Nối ~15–20M / 200+ seated vs Polygon 18–20M / 120 seated).
- Decide if Website **Survey Wave 2** (account → survey → discount coupon) becomes the #1 build priority for the 28 Dec announce.
- Lock show name, concept, theme, story (`maanx` & `Kylain` bringing 2–3 options to 5 Dec meeting).
- Confirm `#finance` SePay fund account (`…2003`?) & personal-transfer filtering rule, plus review Bot's rendered `#finance` widget preview.
- Create the bot's Supabase `stats`-role login (`wincred://yrsk-tribute-bot-login`) and decide what runs on the clock in `#general` / `#thông-báo` / `#finance`.

**Now: unblocks Web & Server next sprint**
- Populate `bank_account`/`bank_account_name` in `public.settings` + greenlight 1 real 2.000đ coded transfer test (`YT`+6 digits).
- Review Web from guest bands down through booking, plus Vietnamese copy & `[copy needed]` gaps in `web/src/i18n/vi.ts`.
- Align selling ladder in `docs/selling.md` (VIP `+200k` upgrade / 40 packs / 4-shelf merch vs `#general` 200k + friend coupon + checkout merch + venue drinks/pins).

**Before sales open (9 or 16 Jan)**
- Confirm final venue deposit, written/locked date, real row-by-row seating chart (if seated), lighting/sound/backline quotes, rehearsal booking.
- SePay paid plan (>50 tx/mo) & register `sepay-webhook` (`SEPAY_WEBHOOK_KEY`).
- Buy `kodomare.com` (unblocks Google/Facebook OAuth).
- Guest bands & reveal dates; which setlist songs stay hidden; team lines for `bot/copy/insults.txt`.

**Art: everything visual except Kodomare SVG is placeholder**
- Artist deliverables: drawn show title, mascot poses, wide sky poster background (no people), OG preview, ticket strip, favicon, guest band cards (`docs/design.md`), venue photo backdrop.

**Later: early March**
- Project merch print run from sales & checkout pre-orders (`docs/selling.md`, "What is sold where").
