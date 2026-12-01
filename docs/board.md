# Board

Who is doing what right now. Each lane keeps its own three lines up to date. Last updated 1 Dec 2026.

## Coordinator

- **Done:** Read the Drive. Spec agreed. Repo created. Bot token stored. Project registered. Site look proposed in `docs/design.md`. Bot invite link in `bot/README.md`.
- **Next:** Settle the site look with Dex and the artists. Start the lanes when Dex says go.
- **Blocked:** Nothing.

## Web

- **Done:** Nothing yet. Lane started 1 Dec 2026.
- **Next:** Assets, the opening, the poster top. See `docs/lanes/web.md`.
- **Blocked:** Nothing.

## Bot

- **Done:** Jobs 1 to 3. `npm start` in `bot/` runs it. The KPI post is dark and built to stress the team, as Dex asked: "VÉ CÒN PHẢI BÁN HÔM NAY" (tickets still to sell today) huge and red, today's quota as ticket boxes, then the chart of sold against the plan with break-even and profit or loss. A one-line ping on each sale (`SALE_PING=off` switches it off). Timer every 5 hours, quiet 00:00–07:00, switched off. Reads the server's `GET /stats`; until there are sales it draws from three made-up cases. Look at `bot/samples/`. Logs in and is in the TRIBUTE YRSK server. Nothing has been sent to Discord. The empty token at 13:26 on 1 Dec was the Bot lane's doing: the keyring library it read with wrote a blank while reading. It now reads through a read-only script; details in `bot/README.md` under Token.
- **Next:** Post for real once a channel is named. Then job 4, the money heads-up.
- **Blocked:** Dex: name the channel to post in. Server: the bot's key for `GET /stats` is not made yet (`npm run make-bot-key` in `server/`).

## Server

- **Done:** The Supabase port. Five migrations (tables, the one-live-ticket-per-seat index, row-level security on every table, every rule as a database function, the stand-in hall and tiers, live seat map, schedules) and two hosted functions for SePay, in `server/supabase/`. 40 tests pass on a local Postgres 17, including two buyers racing for one seat, the same payment twice at once, and four phones scanning one ticket. `docs/api.md` is the Supabase contract. The Node reference server is removed (in history at `f118896`).
- **Next:** Check the migrations once applied to the project (advisors, a smoke test), then job 9: codes, invites, "sit next to me".
- **Blocked:** Applying to the project: the Supabase connector does not load in the Server session, so the coordinator applies. Dex: "Confirm email" off, the SePay token into the project's Edge Function secrets, the bot's account. Real payments still need a paid SePay plan; the webhook needs Dex's yes to register it in SePay.

## Logistics

- **Done:** First read of every sheet and doc. Findings in `docs/logistics/drive-findings.md`. Budget and audience first pass. Web research on both venues in `docs/logistics/venues.md`.
- **Next:** Rebuild the Tasklist (layout and content) with Dex. Merge the two people tabs. Rewrite the three leftover tabs.
- **Blocked:** Nothing hard. Reading works through the Drive connector. Cell edits still go through Brave because the Sheets connector is refused.

## Waiting on Dex or the team

- Pick the venue and the Sunday.
- Buy `kodomare.com` (chosen 1 Dec 2026; it was unregistered when checked).
- SePay paid plan before sales open. The account is on Free: 50 transactions a month.
- Reference sites for the look of buttons and edges.
- The mascot, from the artist.
- Which songs are named up front, VIP price and contents, how many Early Bird tickets.
- Google and Facebook login apps.
- Owners and deadlines for the tasks.
