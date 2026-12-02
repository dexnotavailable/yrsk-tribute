# Handoff: helping plan the Yorushika tribute

For an AI assistant working with **maanx** (dwmaanx), the team's treasurer, head of comms and artist. It says what the show is, what is decided, where everything lives, and how to help without tripping over the build. Written 2 Dec 2026 by the coordinator. If anything here disagrees with `docs/decisions.md`, the decisions file wins.

## The show in brief

- **What:** a Yorushika tribute concert by **Kodomare band**, with 2 guest bands. 12 Yorushika songs in 3 sets by Kodomare, plus 2 guest sets, about 3 hours.
- **When and where:** **Sunday 11 April 2027**, doors 18:00, ends 21:00, at **Rạp Đại Nam**, 89 Phố Huế, Hanoi. About 400 numbered seats on two levels. Locked by Dex on 2 Dec 2026.
- **Who runs it:** Dex and Kylain are event coordinators. Dex drives this repo and the AI build lanes.
- **Audience:** mostly 18 to 25 — anime fans, osu! players, J-pop fans. Most of the 163 survey answers came from people who have never been to a show.
- **Goal:** sell every seat. Honest range: about 200 at the low end, 250 to 350 likely, 400 if most things go right. Break-even is around 250 tickets at a 50M cost.
- **Tickets:** sold on the team's own website. Buyers pay by bank transfer with a QR code into the treasurer's VPBank account; SePay spots the payment and the site issues the tickets.

## Money

From `docs/logistics/budget-draft.md` and `docs/selling.md`.

| | |
|---|---|
| Known cost at Đại Nam | 34M: hall 10M (one 3-hour block), screen 15M, venue rehearsal 5M, drum hire 4M |
| Not priced yet | Lighting, in-ear monitors, backdrop, merch, printing, transport, food, emergency money |
| Total | 40M is the floor; 50–60M is likelier |
| Cash on hand | About 10M, 5M at worst |
| Venue payment, last time | A deposit, then the rest by bank transfer after the show. No contract |

The danger is cash timing, not the total. Ticket money starts on 9 January; anything due before then comes out of the 5–10M.

## How tickets are sold

| Step | Price | When | How many |
|---|---|---|---|
| Early Bird | 150k | Opens Sat 9 Jan 2027, 20:00 | 60–100 (proposed) |
| Standard | 200k | When Early Bird runs out | Until 28 March |
| VIP | 400k | Opens Mon 8 Feb, 20:00 (third day of Tết) | 40 packs (proposed) |
| Standard, last weeks | 250k | From Mon 29 March | Until the show |
| Door | 250k | Show day | Standard only |

- Tiers are a list in settings, so prices and counts can change without a rebuild.
- VIP is a perk pack on any seat, not a section: keychain, VIP pass on a lanyard, sticker sheet, signed print, badge (about 67k to make), plus early entry, a nickname in the thank-you roll, a group photo.
- No refunds. Money goes back only if the show itself is cancelled or moved.
- The site also has: discount and access codes (one per community, so we see who sold what), an invite code after every order with merch rewards, "sit next to me" links, merch added at checkout, and a seats-sold bar that unlocks hidden songs.

## Where things live

**The repo:** `github.com/dexnotavailable/yrsk-tribute`.

| File | What it holds |
|---|---|
| `README.md`, `CLAUDE.md` | What the project is; rules for any agent working in it |
| `docs/board.md` | Who is doing what, what is blocked, what waits on the team |
| `docs/decisions.md` | Every decision, newest first, with the reason |
| `docs/spec.md` | What the website, staff tools and bot do |
| `docs/selling.md` | Prices, the drop calendar, VIP, merch, codes and invites, ticket estimates |
| `docs/design.md` | How the site looks, and **what the artists need to deliver** |
| `docs/logistics/` | Budget, audience estimate, venues, what is wrong in the planning sheets |
| `deploy/sepay.md` | How payment detection works, and the SePay plan prices |
| `bot/samples/` | What the Discord bot's sales chart looks like |

**The planning sheets:** Google Drive folder "2704_YRSK Tribute". The main sheet is "TỔNG"; "DATA" holds sponsors, guest bands and venue checklists. What is stale or missing in them, and the order to fix it, is in `docs/logistics/drive-findings.md`. The Tasklist's deadlines exist only as coloured bars; the owner and deadline columns are empty.

## Where maanx's work meets the repo

**Treasurer**
- The budget draft and cash timeline: `docs/logistics/budget-draft.md`. Proposed: give every Budget line a "paid?" and a "due date" column, so the bot can warn before a bill lands.
- The ticket account is hers. Every transaction on it counts against the SePay plan, personal ones too. The plan is Free (50 a month) and needs upgrading before 9 January; 180 a month is 120,000đ (`deploy/sepay.md`).
- The bot's sales chart assumes a 50M total cost. Real quotes should replace that number.

**Comms**
- The calendar is in `docs/selling.md`: announce in late December with "remind me" sign-ups; Early Bird on 9 Jan, the night before Color Fiesta #18 (10 Jan, VEC Đông Anh); guest band reveals; song reveals; pair offers on 14 Feb and 14 Mar; VIP at Tết; the price step on 29 March.
- What moves the number most, biggest first: guest bands with a Hanoi following, group admins pinning posts, turning lone buyers into pairs, a weekly cover clip from the band, being at Color Fiesta and university clubs, a small paid-ad test with a tracked link.
- Every post or partner gets its own tracked link, so sales per community are measured, not guessed.
- The site's look is calm, flat and premium (design version 3). Posts should sit in the same family.

**Art**
- What the site needs is listed in `docs/design.md` under "What the artists deliver": the show title as drawn lettering (letters must not touch, because they get split into layers), the mascot in about five poses, a 1200×630 link-preview picture, a 1200×400 ticket strip, a 512×512 icon, 800×800 guest band cards.
- Everything released must be the team's own art. No official Yorushika artwork. Placeholder pictures on the preview are other people's work and get replaced before launch.
- Merch costs from Vietnamese printers are in `docs/selling.md`. Acrylic keychains have the best margin (about 10k to make, sells near 30k). A printed plastic card for every ticket holder costs about 1.4–3M for 400.

## Waiting on the team

- Confirm 11 April with Đại Nam, pay the deposit, get the real seating chart row by row.
- SePay paid plan before 9 January.
- Buy the domain `kodomare.com`.
- VIP price and pack contents; how many Early Bird tickets; how many VIP packs.
- Which songs are named up front and which stay hidden.
- Guest bands, and the mascot design.
- The opening screen's loading line: "Đang lên dây đàn…" or "Chờ xíu, mây đang bay tới…".
- Put the survey results in the Drive folder.

## How to help without stepping on the build

- Read `README.md`, `CLAUDE.md`, `docs/board.md` and the top of `docs/decisions.md` first.
- Do not edit `web/`, `server/` or `bot/`. AI lanes own those folders.
- Suggestions for the build go to Dex, or as one line in `docs/inbox.md` with the date and who said it.
- Never put a password, key or bank number into the repo or a chat.
- Never invent a number. Prices, capacities and dates come from Dex, the sheets, or a cited source.
- No scraping of Facebook, TikTok or any other platform.
- No fake scarcity. A promotion decided by luck generally has to be registered in Vietnam, so check before planning a giveaway draw.
- The website is a private preview. Nothing is sold until Dex says "go live".

## Contacts

- Buyers' support address: kodomareband@gmail.com.
- Anything about the build, the repo or these plans: Dex.
