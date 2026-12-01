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

- **Done:** Jobs 1 to 8, with 34 passing tests, as a Node and SQLite reference server. `docs/api.md` matches it. `npm start` in `server/` runs it on port 8787: accounts with buyer, door and admin roles; a stand-in 400-seat hall in `venue/` (not the real venue); the three tiers from the revised `docs/selling.md` (Early Bird from 9 Jan, VIP from 8 Feb) with price steps; orders holding seats for 15 minutes; payments found by pulling SePay's list (proved live, read-only), a staff queue for anything that does not match, test-pay in preview; tickets with random codes and QR; check-in where the first scan wins. Webhook code is ready for the domain. Portable: secrets can also come from `env://` references if hosting moves off the PC. Filed the inbox's VPBank, domain and tier lines into `deploy/sepay.md` and `server/config/tiers.json`.
- **Next:** The Supabase port (decided 1 Dec 2026, landed while jobs 1 to 8 were being built): rewrite `docs/api.md` as Supabase calls, move the schema and rules into Postgres functions and per-user access rules, SePay into hosted functions, then run the same tests against it. After that, job 9.
- **Blocked:** The Supabase port waits on Dex connecting the Supabase connector (agents do not sign in for him). Real payments still need a paid SePay plan. The pay-page QR needs the ticket account's number.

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
