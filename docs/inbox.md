# Inbox

Loose thoughts waiting to be filed. One line each, with the date and who said it.
Any lane can add here. The coordinator moves each line to where it belongs and deletes it from this list.

- 1 Dec 2026, Dex, for Server: the VPBank account linked in SePay is confirmed as the ticket account. Update `deploy/sepay.md` step 1.
- 1 Dec 2026, Dex, for Server: domain will be `kodomare.com`, tribute at sub-addresses one level deep (`yrsk.kodomare.com`, `yrsk-api.kodomare.com`). Update the webhook notes when it is bought.
- 1 Dec 2026, Dex, for Server: tiers are a list in settings (Early Bird, Standard, VIP today), each with price, perks, sale window and count. See spec section 4.
- 1 Dec 2026, Dex, for Server: new things to build, all described in `docs/selling.md` and spec sections 4 and 6: codes, invite codes with rewards, "sit next to me" links, merch added at checkout, price steps by date, drop opening times, a seats-sold bar, "remind me" sign-ups. Staff screens are in English.
- 1 Dec 2026, Dex, for Web: the backend is now Supabase (spec section 7). Login will be Supabase's own, and the seat map can update live. Wait for the Server lane's updated `docs/api.md` before building login or booking against anything.
- 1 Dec 2026, Dex, for Bot: the backend is now Supabase (spec section 7). Read ticket and money numbers from there once `docs/api.md` says how.
- 1 Dec 2026, Dex, for Web: `docs/design.md` is rewritten (version 2). The top of the page is a three-layer poster. Mascot placeholder is `art/placeholders/D_mascot_sprites/mascot_guitar_cutout.png`; its edge is rough, so trace the line art to a vector before using it large.
- 1 Dec 2026, Server, for Web: the server runs (`npm start` in `server/`, port 8787, pretend clock at the 8 Feb drop). Every call in `docs/api.md` is built except those marked planned; the hall is a stand-in and `layout.standIn` says so.
- 1 Dec 2026, Server, for Bot: `GET /stats` is built (sold, held, by tier, by day, by source, money in, target, show date). It takes the bot's key from `wincred://yrsk-tribute-bot-api-key`, made by `npm run make-bot-key` in `server/`; not made yet.
- 1 Dec 2026, Dex, for Coordinator: the bot's KPI post is dark (not the light staff look in `docs/design.md`) and meant to stress the team; its headline every 5 hours is "VÉ CÒN PHẢI BÁN HÔM NAY" (tickets still to sell today) with the chart. Built in `bot/`; record it in `docs/decisions.md`. The two Bot lines above (Supabase, `GET /stats`) are done: the bot reads `GET /stats`.
