# Board

Who is doing what right now. Each lane keeps its own three lines up to date. Last updated 2 Dec 2026.

## Coordinator

- **Done:** Spec, selling plan and design brief written; all four build lanes started. Date and venue locked in the docs. Đại Nam prices corrected (hall 15M, screen 10M); Ngôi Sao's 60M quote recorded. Handoff for maanx in `docs/handoff.md`. Repo made public. Design brief updated to version 3.1 from the Web lane's review with Dex.
- **Next:** Tell the Server lane to run the live payment test once the SePay token is in. Start the Logistics lane when Dex wants the sheets worked.
- **Blocked:** Nothing.

## Web

- **Done:** Dex's direction from the 2 Dec review is built and written in `web/README.md` ("The direction"): the opening (logo pop, flag switch, speaker button), the letterboxed poster with the masthead and the bare black "Đặt vé", a vertical programme, a black end screen, and booking polished to match. Booking talks to an in-browser stand-in by default; `?backend=supabase` uses the real project. To look: `npm --prefix web run dev`, then http://localhost:5173.
- **Next:** Review with Dex section by section from the guest bands down, then booking. Then "My tickets" and the art panel.
- **Blocked:** Supabase test accounts wait for Dex ("Confirm email" off, and a yes to preview accounts). Dex to approve the loading line and read the Vietnamese copy. The poster needs the team's own sky art (a wide band with no people in it).

## Bot

- **Done:** Jobs 1 to 3. `npm start` in `bot/` runs it. The KPI post is dark and built to stress the team, as Dex asked: "VÉ CÒN PHẢI BÁN HÔM NAY" (tickets still to sell today) huge and red, today's quota as ticket boxes, then the chart of sold against the plan with break-even and profit or loss. A one-line ping on each sale (`SALE_PING=off` switches it off). Timer every 5 hours, quiet 00:00–07:00, switched off. Reads the server's `GET /stats`; until there are sales it draws from three made-up cases. Look at `bot/samples/`. Logs in and is in the TRIBUTE YRSK server. Nothing has been sent to Discord. The empty token at 13:26 on 1 Dec was the Bot lane's doing: the keyring library it read with wrote a blank while reading. It now reads through a read-only script; details in `bot/README.md` under Token.
- **Next:** Post for real once a channel is named. Then job 4, the money heads-up.
- **Blocked:** Dex: name the channel to post in. Server: the bot's key for `GET /stats` is not made yet (`npm run make-bot-key` in `server/`).

## Server

- **Done:** The Supabase port is live on the project: six migrations (tables, the one-live-ticket-per-seat index, row-level security on every table, every rule as a database function, the stand-in hall and tiers, live seat map, schedules, the pull secret) and the two SePay hosted functions, in `server/supabase/`. 42 tests pass on a local Postgres 17; staff calls refusing a buyer and test-pay refusing with preview off are also checked on the hosted project. `docs/api.md` is the Supabase contract. The Node reference server is removed (history `f118896`).
- **Next:** Job 9: codes, invites, "sit next to me". A live read of SePay's list through `sepay-pull` once the token is in the project's secrets.
- **Blocked:** Dex: the SePay token into the project's Edge Function secrets (doing it now), "Confirm email" off (doing it now), the bot's account. Real payments still need a paid SePay plan; the webhook needs Dex's yes to register it in SePay.

## Logistics

- **Done:** First read of every sheet and doc. Findings in `docs/logistics/drive-findings.md`. Budget and audience first pass. Web research on both venues in `docs/logistics/venues.md`.
- **Next:** Rebuild the Tasklist (layout and content) with Dex. Merge the two people tabs. Rewrite the three leftover tabs.
- **Blocked:** Nothing hard. Reading works through the Drive connector. Cell edits still go through Brave because the Sheets connector is refused.

## Waiting on Dex or the team

Grouped by what it unblocks, soonest first. Sales open Sat 9 Jan 2027; the announcement is planned for late December.

**Now: unblocks the build**
- Supabase: switch "Confirm email" off, and put the SePay token in the Edge Function secrets. Then the Server lane runs the live payment test.
- Name the Discord channel the bot posts in, and make the bot's Supabase login.
- Pick the loading line: "Đang lên dây đàn…" (in use) or "Chờ xíu, mây đang bay tới…".
- Review the rest of the site with the Web lane: guest bands down, then booking.
- Read the Vietnamese copy in `web/src/i18n/vi.ts`, booking errors included, and fill the `[copy needed]` gaps: the parking line and the three seats-bar rewards.

**Venue, Rạp Đại Nam**
- Confirm Sunday 11 April in writing. Deposit amount, and when the hall (15M) and screen (10M) are due.
- The real seating chart, row by row. Booking uses a stand-in hall until it arrives, and it is needed before sales open.
- Lighting price. Load-in time and the hour the hall must be empty. Sound gear list, outside engineer allowed, dressing rooms, merch and filming allowed.
- Book the 5M rehearsal for after 9 Jan, so ticket money pays for it.
- In-ear monitors: 2 sets or 4 (Kylain).

**Before sales open, 9 Jan**
- SePay paid plan. Free is 50 transactions a month.
- Buy `kodomare.com`. Google and Facebook login apps come after it.
- How many Early Bird tickets (60–100 proposed).
- VIP price, pack contents and count (400k and 40 proposed).
- Which songs are named up front and which stay hidden.
- Guest bands, and their reveal dates.

**Art: everything visual is a placeholder**
- From the artist: the show's real name as drawn lettering, the mascot in about five poses, the poster background (a wide sky, no people), the link-preview picture, ticket strip, site icon, guest band cards. List and sizes in `docs/design.md`.
- The photo backdrop at the venue.

**Money**
- Quotes for the unpriced lines: lighting, in-ears, backdrop, merch and VIP packs, printing, transport, practice rooms, photo and video, food, emergency money.
- A real total to replace the bot's 50M assumption.

**Planning**
- Owners and deadlines in the Tasklist.
- Survey results into the Drive folder.
