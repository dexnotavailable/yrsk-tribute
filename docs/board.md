# Board

Who is doing what right now. Each lane keeps its own three lines up to date. Last updated 2 Dec 2026.

## Coordinator

- **Done:** Spec, selling plan and design brief written; all four build lanes started. Date and venue locked in the docs. Đại Nam prices corrected (hall 15M, screen 10M); Ngôi Sao's 60M quote recorded. Handoff for maanx in `docs/handoff.md`. Repo made public. Design brief updated to version 3.1 from the Web lane's review with Dex.
- **Next:** Check the Server lane's live payment test and the Bot lane's channel setup when they report. Start the Logistics lane when Dex wants the sheets worked.
- **Blocked:** Nothing.

## Web

- **Done:** Dex's direction from the 2 Dec review is built and written in `web/README.md` ("The direction"): the opening (logo pop, flag switch, speaker button), the letterboxed poster with the masthead and the bare black "Đặt vé", a vertical programme, a black end screen, and booking polished to match. Booking talks to an in-browser stand-in by default; `?backend=supabase` uses the real project. To look: `npm --prefix web run dev`, then http://localhost:5173.
- **Next:** Review with Dex section by section from the guest bands down, then booking. Then "My tickets" and the art panel.
- **Blocked:** Supabase test accounts wait for Dex ("Confirm email" off, and a yes to preview accounts). Dex to approve the loading line and read the Vietnamese copy. The poster needs the team's own sky art (a wide band with no people in it).

## Bot

- **Done:** Jobs 1 to 3. `npm start` in `bot/` runs it. The KPI post is dark and built to stress the team, as Dex asked: "VÉ CÒN PHẢI BÁN HÔM NAY" (tickets still to sell today) huge and red, today's quota as ticket boxes, then the chart of sold against the plan with break-even and profit or loss. A one-line ping on each sale. Timer every 5 hours, quiet 00:00–07:00. Reads the server's `GET /stats`; until there are sales it draws from three made-up cases. Look at `bot/samples/`. Logs in and is in the TRIBUTE YRSK server. Since 2 Dec it may post only in #general and #thông-báo (`bot/config/channels.json`, checked in code on every send). Posting, the timer and the sale ping are all off, so it sends nothing on its own. Nothing has been sent to Discord. The empty token at 13:26 on 1 Dec was the Bot lane's doing: the keyring library it read with wrote a blank while reading. It now reads through a read-only script; details in `bot/README.md` under Token.
- **Next:** Wait for Dex to say what runs on the clock and when, then switch on exactly that. Job 4, the money heads-up, meanwhile.
- **Blocked:** Server: the bot's key for `GET /stats` is not made yet (`npm run make-bot-key` in `server/`).

## Server

- **Done:** The Supabase port is live on the project: six migrations (tables, the one-live-ticket-per-seat index, row-level security on every table, every rule as a database function, the stand-in hall and tiers, live seat map, schedules, the pull secret) and the two SePay hosted functions, in `server/supabase/`. 42 tests pass on a local Postgres 17; staff calls refusing a buyer and test-pay refusing with preview off are also checked on the hosted project. `docs/api.md` is the Supabase contract. The Node reference server is removed (history `f118896`).
- **Next:** With Dex's yes, one real 2.000đ test transfer to prove a coded payment matches an order automatically. Then job 9: codes, invites, "sit next to me".
- **Blocked:** Live pull proven 2 Dec (schedule every 5 minutes, a real transfer read and queued, strangers refused). The automatic match of a real coded transfer waits for Dex's yes to a test transfer. Still Dex's: the bot's account, a paid SePay plan, and registering the webhook in SePay.

## Logistics

- **Done:** First read of every sheet and doc. Findings in `docs/logistics/drive-findings.md`. Budget and audience first pass. Web research on both venues in `docs/logistics/venues.md`.
- **Next:** Rebuild the Tasklist (layout and content) with Dex. Merge the two people tabs. Rewrite the three leftover tabs.
- **Blocked:** Nothing hard. Reading works through the Drive connector. Cell edits still go through Brave because the Sheets connector is refused.

## Waiting on Dex or the team

Grouped by what it unblocks, soonest first. Sales open Sat 9 Jan 2027; the announcement is planned for late December.

**Now: unblocks the build**
- Say what the bot posts on the clock, and when. It may speak in #general and #announcements (Dex, 2 Dec); nothing runs on a timer until then.
- Make the bot's Supabase login.
- Review the rest of the site with the Web lane when Dex is ready: guest bands down, then booking.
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

**Later: early March**
- Project the merch table's print run from sales so far and checkout orders. Cheap undated items on projections, dear and dated ones made to order only. Ask the printers' lead time first. Method in `docs/selling.md`, "What is sold where".

**Planning**
- Owners and deadlines in the Tasklist.
- Survey results into the Drive folder.
