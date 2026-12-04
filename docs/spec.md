# What we are building

The working spec for the Yorushika tribute show's website, ticketing, staff tools and Discord bot.
Agreed with Dex on 1 Dec 2026. Anything marked **(assumed)** is a guess we work from until someone says otherwise.
When something here changes, add a line to [decisions.md](decisions.md) saying what and why.

---

## 1. What we know

| Thing | Current answer |
|---|---|
| Event | Yorushika tribute concert, Hanoi |
| Date | **Sunday 11 April 2027** *(target; unconfirmed until venue deposit)*. Why that day is in [selling.md](selling.md) |
| Venue | **3-way Plan A / Plan B scout** (Rạp Đại Nam price-hike check Mon 7 Dec vs Hub Cổng Nối vs Polygon; decision after Sat 5 Dec meeting & Wave 2 survey). See [logistics/venues.md](logistics/venues.md) and [logistics/meeting-2026-12-05.md](logistics/meeting-2026-12-05.md) |
| Seating | Numbered seats (stand-in 400-seat hall until the final venue chart arrives) |
| Sales goal | Full hall (depends on final Plan A / Plan B venue) |
| Programme | 12 songs in 3 sets by the host band, plus 2 guest sets, about 3 hours |
| Times | Doors 18:00, ends 21:00 |
| Prices | Early Bird 150k, Standard 200k, door 250k (Standard only at the door). VIP, survey `%`-off coupons, and selling ladder are in [selling.md](selling.md) |
| Launch & sales | **Next week:** dark teaser + Wave 2 survey live on `kodomare.com`. **28 Dec:** full announce. **9 Jan or 16 Jan 2027:** ticket sales open |
| Support contact | kodomareband@gmail.com |
| Who runs it | Dex and Kylain are event coordinators. Dex drives this repo |

---

## 2. How we work

### Lanes

A lane is one stream of work with its own folder and its own agent session. Dex can open any lane and drive it directly.

| Lane | Owns | Leaves alone |
|---|---|---|
| **Coordinator** | `docs/`, the decisions list, the board, lane pages, joining work together | Feature code |
| **Web** | `web/` — the public site and the staff screens | `server/`, `bot/` |
| **Server** | `server/`, `deploy/`, `venue/` — API, database, payments | `web/`, `bot/` |
| **Bot** | `bot/` — the Discord bot | `server/`, `web/` |
| **Logistics** | The Drive sheets and `docs/logistics/` | Code |

Two lanes never edit the same folder. When Web and Server need to agree on something (what the API sends back, for example), it gets written in `docs/api.md` first. Server writes that file; Web asks for changes through the coordinator.

Each lane has a page in [lanes/](lanes/) saying what it owns and what its next job is.

### Where loose thoughts go

Say anything in any lane. The lane you are in handles what belongs to it and writes everything else as one line in [inbox.md](inbox.md). The coordinator empties the inbox into the right place.

### Starting and ending a session

Start: read `README.md`, [board.md](board.md), and your lane page.
End: update your part of the board with three lines — done, next, blocked.

### Writing rules

- Plain words and short sentences. If a line only makes sense to someone who already knows the system, rewrite it.
- Every doc opens with one line saying what it is for.
- Anything staff or the audience reads is in Vietnamese.
- No passwords, keys or tokens in the repo. See [deploy/secrets/README.md](../deploy/secrets/README.md).

### Pushing and "live"

- Lanes commit and push to `main` without asking each time. Dex agreed to this on 1 Dec 2026 for this project.
- `main` deploys to the live address automatically once hosting is set up.
- Until Dex says "go live", the site runs in **preview mode**: search engines are told to stay away, and a staff-only test button marks an order as paid so the whole flow can be run without moving money.
- The preview sits behind one shared password, because it has a test-pay button and shows placeholder art that is not ours.
- The preview has a small art panel for flipping the placeholder picture in each spot and switching between looks. See [design.md](design.md).
- Everything created in preview mode is tagged as test data and wiped at go-live.
- Going live is a checklist run together with Dex: wipe test data, switch off the test button, remove the art panel and the password, confirm no placeholder art is left, check backups, send one real small payment end to end.

---

## 3. Public website

How it looks is in [design.md](design.md). This section is what it does.

### Pages

0. **The opening.** A first-time visitor gets a white screen where the Kodomare logo pops in, with a language switch, a music switch and "click to continue". Then the landing page assembles itself. Returning visitors and direct links to booking skip it. Full sequence in [design.md](design.md).
1. **Landing.** The top is a poster: the show title in giant letters woven through the picture, with date and place. Under it, in order: the booking button; a small "view the programme" link that scrolls down to it; and a "view tickets" button that appears only when you are logged in and own any. Top right: language switch, and log in or your name and log out. Wide screens get black cinema bars above and below; phones do not. Scrolling down:
   - **Programme.** The sets in order, with the songs. Some songs are named now, because people are paying and need to know what they are buying. The rest show as hidden slots that get revealed as the show gets closer.
   - **Guest bands.** One slot per guest, shown as "to be announced" until its reveal date.
   - **Good to know.** All ages welcome. Parking at the venue. Tickets are not refundable.
   - **How full the hall is.** A bar of seats sold, with rewards for everyone at each mark. See [selling.md](selling.md).
   - A second booking button and the support address, kodomareband@gmail.com.
2. **Log in / register.** One screen. Skipped completely if you are already logged in.
3. **Booking.** Your details → tier → seats → pay → done. See section 4.
4. **My tickets.** Its own tab. Every ticket on the account, each with its QR.

The show's title is drawn art, not typed text. The working name is "Yorushika Tribute". When the team's art piece exists, it is traced into a vector file so it stays sharp at any size.

### Rules

- **No filler text.** Every line on the page is a fact or an action. No taglines under headings. Copy is written or approved by a person on the team. An agent with nothing real to say leaves `[copy needed]`.
- **Phone first.** Most people arrive from a Facebook or Discord link on their phone.
- **Room for the artists.** Fixed slots for the backdrop (wide and tall crops), the title lockup and section art. The site has to look finished with plain placeholders in those slots.
- **No official Yorushika artwork or logos.** Team-made art only.
- **Music.** The site plays a track when the visitor leaves music on, and the title letters react to it. A small switch at the top turns it off at any time. The choice is remembered.
- **Vietnamese and English from day one,** with a switch at the top. Vietnamese is what opens first. Every line of text lives in one file per language. Song titles stay in Japanese. Staff screens are in English, which is easier for the team to work and debug in.

### Log in

At launch: **Google**, **Facebook**, and **email + password** (no email verification).

Zalo is left out: it returns only a name and a picture, so it saves the visitor nothing.

An account is a login, plus the name and phone you gave at your first booking so you never type them twice. There is no profile form.

---

## 4. Booking and payment

### Flow

Pressing "book a seat" starts five steps. They are the same on a phone and on a computer.

1. **Your details.** Name, phone number, email. The name can be a nickname; it is only used at check-in. Whatever your login already knows is filled in, and someone who has booked before skips this step.
2. **Tier.** One card per tier, each written to sell what you get. Each card has a counter for how many tickets of that tier you want.
3. **Seats.** The hall layout. Pick as many seats as you chose tickets. You can zoom and drag; on a phone it opens zoomed in further.
4. **Pay.** The total, the bank QR, and the account number, amount and transfer note each with a copy button, for people who have to type the transfer by hand.
5. **Done.** A green tick when the payment is seen. The page notices the payment by itself. Your tickets are now in "my tickets". Then a small parcel appears with your own invite code inside: friends who use it get a perk, and you earn rewards as they pay.

After booking, each ticket also has a "sit next to me" link. A friend who opens it lands on the seat map zoomed to your seat, with the free seats beside you lit up.

### Prices and tiers

- **Three tier cards today: Early Bird, Standard, VIP.**
- **Tiers are a list, not built in.** Each tier is one entry in a settings file: its name, price, what you get, when it is on sale and how many exist. Adding or removing a tier is editing that list.
- **Early Bird** is on sale until a date or until its tickets run out, whichever comes first. After that its card stays on screen, marked as gone, so latecomers see what they missed.
- **Standard** shows from the start but opens for sale when Early Bird ends, so nobody pays more by mistake **(assumed)**.
- **VIP is a tier you choose first, and it works with any seat.** You pick VIP on its card for the extra perks (merch pack, signed postcard, whatever the team settles on), then sit wherever you like.
  - Why: some people want the front and some want the back, and that has nothing to do with wanting the perks.
  - A VIP-only front block that does not sell out leaves empty rows right in front of the stage.
  - Front seats going to whoever books first gives people a reason to buy early, and early money is what the budget needs.
- The number of VIP upgrades is capped at the number of packs the team can make.
- Later, if wanted: an "upgrade to VIP" button on a ticket you already own.
- The seat layout file can carry different prices for different blocks, so priced zones can be switched on later without rebuilding anything.
- **Door tickets** are sold by staff from the staff site.

### Who is on the ticket

The buyer gives one name, one phone number and one email for the whole order. Every ticket in the order starts with the buyer's name. From "my tickets" each ticket's name can be changed until check-in, for a friend or for "someone else is taking this seat". Nobody has to type a name per seat while booking.

Booking stays at three fields, however many tickets are bought.

### Details

- **Seat hold.** Seats are held for 15 minutes once you reach the payment step, then released **(assumed)**.
- **Seats per order.** Up to 10 **(assumed; Dex said more is fine)**. The cap is a setting.
- **Codes.** One box on the pay step takes a code. A code can take money off, add a free item, or open sales early. Each code has a limit on total uses and uses per person, an end date, and the tiers it works on. One code per order.
- **Add merch while paying.** The pay step can offer items to collect at the show. They go on the same bill.
- **The price can change by date.** Each tier's price is a list of steps, so Standard can go from 200k to 250k on a set day without a rebuild.
- **Paying on the same phone.** You cannot scan a QR that is on your own screen, so the payment step also has "save QR image" and copy buttons for account number, amount and transfer note.
- **Late or wrong payments.** Wrong amount, missing note, or money arriving after the hold ran out: if the seats are still free the order completes on its own. Otherwise it lands in a staff queue to re-seat or refund by hand.
- **No refunds.** The payment step says so before you pay. If the show itself is cancelled or moved, money goes back by bank transfer from the treasurer and the site records it **(assumed)**.
- **Zooming the seat map.** Pinch or scroll to zoom, drag to move, and plus and minus buttons for people who prefer them. Tapping a block of seats zooms into it. Your chosen seats and the running total stay in a bar at the bottom.
- **Seat layout is a data file** in `venue/`, one row per seat (block, row, number, position), so the real hall slots in once the venue is signed. Until then we build against a stand-in hall.

### How SePay fits

SePay watches the project bank account and calls our server each time money arrives. We match the order code in the transfer note and the amount, then issue the tickets.

- SePay's free plan covers 50 payments a month. We will need a paid plan while tickets are on sale. Dex is handling this.
- If SePay cannot reach us, it retries for about 33 minutes and then gives up. So a scheduled job also pulls the payment list from SePay every few minutes and catches anything that was missed.
- **Checked on 2 Dec 2026: live `sepay-pull` cron works on Supabase.** Only registering the instant webhook (`SEPAY_WEBHOOK_KEY`) waits on Dex. Everything found is in [deploy/sepay.md](../deploy/sepay.md).
- SePay has a Test Mode that makes fake payments. The whole booking flow can be tested with it without moving money.
- Event funds and ticket money go into the treasurer's VPBank account (`…2003`) linked in SePay, which is used **exclusively for Kodomare funds** (confirmed 4 Dec 2026; `fund_dedicated_account = true`).

---

## 5. Tickets and check-in

- Each ticket has a QR holding a random code. No personal data in the QR.
- A ticket can be shown at the door straight from the site, or saved to the phone as a picture with one tap, so it works with no signal.
- Each ticket also has a second version with no QR, saved as a picture with a "Khoe vé" button. People post their tickets, and a posted QR is a ticket someone else can walk in with.
- **Staff check-in page**, built for a phone: point the camera, get a full-screen answer.
  - Green: name, seat, checked in. A VIP ticket also says "VIP — hand over the pack".
  - Red: already used (shows when and by whom), or not a valid ticket.
- Search by name, phone or order code for people with dead phones.
- Several staff can scan at once. The server decides; first scan wins.
- **Live copy in a Google Sheet.** Every check-in writes a row (ticket, name, seat, time, who scanned). The database is the truth and the sheet is a copy for the treasurer to watch. Editing the sheet changes nothing in the system.
- **If the venue signal is bad**, the scan page loads the ticket list when it opens, keeps working without signal, and sends its check-ins when signal returns.
- **If everything fails on show day**, the fallback is the list exported the night before. Check-in no longer depends on Dex's PC, only on the phones having signal.

---

## 6. Staff site (`/staff`)

Behind staff login, in English, styled as a **dark-grey pixel / mission-control console** for staff morale. Four roles in `public.staff`: **admin** (everything), **marketing** (link tracker & survey analytics), **door** (check-in only, for volunteers), and **stats** (the Discord bot).

- **HQ overview (`/staff`).** Live visits, Wave 2 survey completions (signed-up vs anonymous), sign-up conversion %, coupons issued, event fund balance, ticket sales, and payment queue count.
- **Link Tracker (`/staff/links`, `marketing` + `admin`).** Grab-and-claim board issuing opaque short URLs (`kodomare.com/p/<code>`, stripped from the visitor's URL bar on arrival) so marketing pastes the FB/TikTok post URL inline, downloads flyer QRs, and tracks unique visits → survey starts → completions → sign-up conversion % → paid tickets & revenue.
- **Survey Pulse (`/staff/survey`, `marketing` + `admin`).** Live Wave 2 answer breakdowns + CSV export.

- **Seat panel.** The same seat map. Click a seat to see who holds it, the order and the payment. Actions: clear the seat and cancel its ticket, block or unblock a seat, move a ticket to another seat.
- **Grant a ticket.** Pick an account, a seat and a reason (guest, sponsor, door sale, comp). Free, or marked as paid in cash.
- **Orders and payments.** All orders, plus the queue of payments that did not match.
- **Codes and invites.** Make, limit and switch off codes. See who invited whom and which rewards are owed.
- **Merch orders.** What was ordered at checkout, as a list to print from and a list to hand out from at the show.
- **Tiers and prices.** Edit the tier list, the price steps and the opening times of each drop.
- **Log.** Every staff action is recorded: who, what, when.
- **The graph of death.** Money in minus total cost, over time. One huge number. Solid red while negative, with the tickets still needed to break even beside it: "−40.000.000đ · 200 vé nữa".
  - Costs are read from the Budget sheet so the treasurer keeps one source.
  - A second line shows cash: money in the bank now against bills still to pay, with their due dates. Upfront money is thin, so running out of cash before a bill is the thing to see coming.

---

## 7. Backend and hosting

Decided 1 Dec 2026: the database and login live on **Supabase**, a hosted service, and not on anyone's PC. This replaces the first plan of a server on Dex's PC behind a tunnel.

**Why.** Ticket sales and show-night check-in must not depend on one home computer staying on. There must be exactly one list of seats, because two copies is how a seat gets sold twice.

- **Database:** Postgres on Supabase, in the Singapore region. It is the single source of truth for seats, orders, payments and tickets.
- **Login:** Supabase's own — **Google, Discord, Facebook, and Email + password** (with `Confirm email` OFF and min length 8) are all enabled on Supabase (4 Dec 2026).
- **The rules live in the database.** Booking seats, holding them, paying and checking in are database functions that run all-or-nothing. A seat cannot be in two live orders because the database refuses it.
- **Who can see what is enforced in the database too.** A buyer reads only their own orders and tickets. Staff rights are checked there, not in the browser.
- **Small hosted functions** do what needs a secret: receiving SePay's payment messages, the catch-up pull of the payment list, staff actions.
- **SePay can call us now.** Its messages go to a hosted function with a permanent address, so the instant payment notice no longer waits for the domain.
- **The seat map updates live,** with a regular refresh as the fallback. The free plan allows 200 people connected live at once.
- **The site's files** are served from Cloudflare.
- **Dex's PC** runs the Discord bot and pulls a full copy of the database every night to the A: drive. Nothing a customer touches depends on it.
- **Plan.** Free to start: 500 MB and 50,000 users a month. Free projects have no backups of their own and pause after a week with no activity. From the January ticket drop until the show, the $25 a month plan is worth paying: it never pauses, keeps daily backups, and allows 500 live connections. That spend is Dex's to approve when the time comes.
- **Domain (`kodomare.com`, acquired 4 Dec 2026 on Cloudflare):** **`kodomare.com`** serves the live site (starting with the dark teaser + Wave 2 survey + `/p/<code>` links + `/staff`) and **`dev.kodomare.com`** serves the PIN-gated full preview, both on **Cloudflare Workers Static Assets**. Keep subdomains one level deep under `kodomare.com` so Cloudflare's universal SSL covers every host.
- Names and phone numbers are personal data under Vietnamese rules (Decree 13/2023). The site needs a short plain privacy note, and we delete the data a set time after the show.

### Tools (default; the lanes confirm)

TypeScript everywhere, so one person can read all of it. Web: React + Vite, talking to Supabase with its own library. Backend: Postgres, database functions and hosted functions on Supabase. Bot: discord.js.

---

## 8. Discord bot

### 8.1 Task heads-up

Reads the Tasklist tab and posts every morning: what is due in the next 7 days and what is overdue, grouped by team, pinging the owner. Monday gets the full week.

Needs before it can work:
- Every task has an owner, a deadline and a status.
- A column matching each person to their Discord name.
- The sheet shared (read-only) with the bot's Google account.

The bot never edits the sheet.

### 8.2 Ticket KPI

Every 5 hours: a chart of tickets sold against the target line, and the fight in two numbers — **tickets left to sell** and **days left**. From those it works out how many a day are needed from now. That figure is recalculated at every post, so it climbs on its own when the team falls behind.

- The goal is the full hall.
- Break-even is drawn as its own line, with the profit number from the graph of death.
- A one-line ping on every sale ("vé #124 — còn 276") **(assumed, easy to turn off)**.
- The insults live in a text file so the team can write their own.
- No pings 00:00–07:00 **(assumed)**.

### 8.3 Money heads-up

Reads bills and due dates from the Budget sheet. Warns when a bill is coming and the cash on hand does not cover it: "Venue balance 20tr due in 9 days. Cash: 14tr."

### 8.4 Where ticket buyers come from

No scraping, and no numbers we can only half see.

- Every post or partner gets its own link, like `site/?from=vnrock`. The server counts visits, started bookings and paid tickets for each link. We own every step, so the picture is complete.
- A visitor who arrives without a tracked link gets one skippable tap after paying: "Bạn biết show qua đâu?" **(assumed; drop it if it feels like one field too many)**.
- Weekly post in Discord: tickets by source, and how many visitors each source turned into buyers.
- Likes, reach and comment counts are left out on purpose. They only cover some of the places we post.

---

## 9. Logistics lane

Works on the Drive sheets. See [logistics/drive-findings.md](logistics/drive-findings.md) for what is wrong today and the clean-up order.

**How much freedom:** stale content, leftovers from other events, formatting and mismatches get fixed without asking. Ask Dex first for anything that matters: money figures, who holds which role, deadlines other people rely on, deleting something with real content, anything sponsors will see.

Before a big change to a tab, duplicate it so the original survives.

---

## 10. Build order

1. Landing page with placeholder art. It can go up early for the show announcement.
2. Accounts, seat map and orders with the test-pay button. Booking flow on the site.
3. Real payments through SePay. Needs the bank account and the domain.
4. Ticket QR, staff check-in, staff panel, graph of death.
5. Bot: ticket KPI and money heads-up, then buyer sources.

Logistics runs alongside from the start. The task heads-up bot can be built as soon as the Tasklist has owners and dates.

---

## 11. Things only people can do

These cost money or need an account in someone's name.

- Buy the domain.
- Open the project bank account and connect it to SePay, on a paid plan.
- Create the Google and Facebook login apps.
- Give the bot's Google account read access to the planning sheet.
- Invite the Discord bot to the server.

---

## Sources checked

- SePay webhooks: https://docs.sepay.vn/tich-hop-webhooks.html
- SePay pricing: https://sepay.vn/bang-gia.html
- Cloudflare quick tunnels: https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
- Zalo login endpoints: https://logto.io/oauth-providers-explorer/zalo
