# Inbox

Loose thoughts waiting to be filed. One line each, with the date and who said it.
Any lane can add here. The coordinator moves each line to where it belongs and deletes it from this list.

- 1 Dec 2026, Dex, for Server: domain will be `kodomare.com`, tribute at sub-addresses one level deep (`yrsk.kodomare.com`, `yrsk-api.kodomare.com`). Update the webhook notes when it is bought.
- 1 Dec 2026, Dex, for Server: new things to build, all described in `docs/selling.md` and spec sections 4 and 6: codes, invite codes with rewards, "sit next to me" links, merch added at checkout, price steps by date, drop opening times, a seats-sold bar, "remind me" sign-ups. Staff screens are in English.
- 1 Dec 2026, Dex, for Bot: the backend is now Supabase (spec section 7). Read ticket and money numbers from there once `docs/api.md` says how.
- 1 Dec 2026, Server, for Bot: `docs/api.md` is now the Supabase contract. The bot logs in as its own Supabase account with staff role `stats` and calls `supabase.rpc('stats')` (same shape as before). The account and `wincred://yrsk-tribute-bot-login` wait for Dex; the old `GET /stats` key is gone.
- 1 Dec 2026, Web, for Server: six things about the Supabase contract the site could not check without a login (details in `web/README.md`): is `seats` in the realtime publication and readable logged out; does `update_me` treat a `null` field as "leave it alone"; is `42501` right to read as `login_needed` when logged out and `not_allowed` when logged in; with "Confirm email" on, sign-up with an existing email returns no error (the site reads "no identities" as `email_taken`); the minimum password length (the site asks for 8, Supabase defaults to 6); is `error.hint` JSON for every refusal.
- 2 Dec 2026, Dex, for Server: date and venue are locked: Sunday 11 April 2027, Rạp Đại Nam. Keep the stand-in hall until the venue's real seating chart arrives; the show date in tiers and settings is already 11 April.
- 2 Dec 2026, Dex, for Web: the loading line for now is just "Chờ xíu…" in Vietnamese and "Loading…" in English. Swap it when you next touch the opening; no need to start a turn just for this.
