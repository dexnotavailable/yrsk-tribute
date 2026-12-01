# What we are building

The working spec for the Yorushika tribute show's website, ticketing, staff tools and Discord bot.
Agreed with Dex on 1 Dec 2026. Anything marked **(assumed)** is a guess we work from until someone says otherwise.
When something here changes, add a line to [decisions.md](decisions.md) saying what and why.

---

## 1. What we know

| Thing | Current answer |
|---|---|
| Event | Yorushika tribute concert, Hanoi |
| Date | A Sunday in April 2027, not picked yet (4, 11, 18 or 25 April) |
| Venue | Down to two: Rạp Đại Nam or Nhà hát Ngôi Sao. See [logistics/venues.md](logistics/venues.md) |
| Seating | Numbered seats |
| Sales goal | Every seat in the venue. If the hall holds 400, the goal is 400 |
| Programme | 12 songs in 3 sets by the host band, plus 2 guest sets, about 3 hours |
| Prices | Early Bird 150k, Standard 200k, VIP 300–450k, Door 250k — placeholders from the Budget tab |
| Sales open | 60 days before the show **(assumed, from the Budget tab)** |
| Who runs it | Dex and Kylain are event coordinators. Dex drives this repo |

---

## 2. How we work

### Lanes

A lane is one stream of work with its own folder and its own agent session. Dex can open any lane and drive it directly.

| Lane | Owns | Leaves alone |
|---|---|---|
| **Coordinator** | `docs/`, the decisions list, the board, lane pages, joining work together | Feature code |
| **Web** | `web/` — the public site and the staff screens | `server/`, `bot/` |
| **Server** | `server/`, `bot/`, `deploy/`, `venue/` — API, database, payments, Discord bot | `web/` |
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
- Everything created in preview mode is tagged as test data and wiped at go-live.
- Going live is a checklist run together with Dex: wipe test data, switch off the test button, check backups, send one real small payment end to end.

---

## 3. Public website

How it looks is in [design.md](design.md). This section is what it does.

### Pages

1. **Landing.** Backdrop art, show title, date and place, one main button: book a seat. Under it, "my tickets" once you are logged in and own any. Scroll for the programme timeline, then a second booking button and support contacts. Top right: log in, or your name and log out.
2. **Log in / register.** One screen. Skipped completely if you are already logged in.
3. **Booking.** Seat map → names → bank QR → done.
4. **My tickets.** Every ticket on the account, each with its QR.

### Rules

- **No filler text.** Every line on the page is a fact or an action. No taglines under headings. Copy is written or approved by a person on the team. An agent with nothing real to say leaves `[copy needed]`.
- **Phone first.** Most people arrive from a Facebook or Discord link on their phone.
- **Room for the artists.** Fixed slots for the backdrop (wide and tall crops), the title lockup and section art. The site has to look finished with plain placeholders in those slots.
- **No official Yorushika artwork or logos.** Team-made art only.
- Vietnamese first. All text lives in one file so English can be added later.

### Log in

At launch: **Google**, **Facebook**, and **email + password** (no email verification).

Zalo is left out: it returns only a name and a picture, so it saves the visitor nothing.

An account is only a login. No phone number, no address, no profile form.

---

## 4. Booking and payment

### Flow

1. Pick seats on the map. Free, held, sold and blocked seats look different.
2. For each seat: name, phone, and a Standard / VIP switch. One tap fills in your own details.
3. See the bank QR with the exact amount and a short order code in the transfer note.
4. Pay in your banking app. The page notices the payment by itself and shows your tickets.

### Prices and tiers

- **Early Bird and Standard** are the same seats at different times. The site applies whichever is current. Early Bird ends on a date or after a set number sold, whichever comes first.
- **VIP is an upgrade on any seat, not a section.** You pick the seat you want, then switch that ticket to VIP for the extra perks (merch pack, signed postcard, whatever the team settles on).
  - Why: some people want the front and some want the back, and that has nothing to do with wanting the perks.
  - A VIP-only front block that does not sell out leaves empty rows right in front of the stage.
  - Front seats going to whoever books first gives people a reason to buy early, and early money is what the budget needs.
- The number of VIP upgrades is capped at the number of packs the team can make.
- Later, if wanted: an "upgrade to VIP" button on a ticket you already own.
- The seat layout file can carry different prices for different blocks, so priced zones can be switched on later without rebuilding anything.
- **Door tickets** are sold by staff from the staff site.

### Who is on the ticket

Each ticket carries the name and phone of the person who will sit there. The buyer's own ticket is pre-filled. Name and phone can be edited from "my tickets" until check-in, which covers "my friend can't come, someone else is taking the seat".

### Details

- **Seat hold.** Seats are held for 15 minutes once you reach the payment step, then released **(assumed)**.
- **Seats per order.** Up to 6 **(assumed)**.
- **Paying on the same phone.** You cannot scan a QR that is on your own screen, so the payment step also has "save QR image" and copy buttons for account number, amount and transfer note.
- **Late or wrong payments.** Wrong amount, missing note, or money arriving after the hold ran out: if the seats are still free the order completes on its own. Otherwise it lands in a staff queue to re-seat or refund by hand.
- **Refunds** are bank transfers made by the treasurer. The site only records them. The refund policy text is a team decision.
- **Seat layout is a data file** in `venue/`, one row per seat (block, row, number, position), so the real hall slots in once the venue is signed. Until then we build against a stand-in hall.

### How SePay fits

SePay watches the project bank account and calls our server each time money arrives. We match the order code in the transfer note and the amount, then issue the tickets.

- SePay's free plan covers 50 payments a month. We will need a paid plan while tickets are on sale. Dex is handling this.
- If Dex's PC is off, SePay retries for about 33 minutes and then gives up. So the server also pulls the payment list from SePay every few minutes and on every start, and catches anything it missed.
- It needs the project's own bank account.

---

## 5. Tickets and check-in

- Each ticket has a QR holding a random code. No personal data in the QR.
- Each ticket also has a second version with no QR, saved as a picture with a "Khoe vé" button. People post their tickets, and a posted QR is a ticket someone else can walk in with.
- **Staff check-in page**, built for a phone: point the camera, get a full-screen answer.
  - Green: name, seat, checked in. A VIP ticket also says "VIP — hand over the pack".
  - Red: already used (shows when and by whom), or not a valid ticket.
- Search by name, phone or order code for people with dead phones.
- Several staff can scan at once. The server decides; first scan wins.
- **Live copy in a Google Sheet.** Every check-in writes a row (ticket, name, seat, time, who scanned). The database is the truth and the sheet is a copy for the treasurer to watch. Editing the sheet changes nothing in the system.
- **If the venue signal is bad**, the scan page loads the ticket list when it opens, keeps working without signal, and sends its check-ins when signal returns.
- **If Dex's PC or the power dies on show day**, the fallback is the sheet exported the night before.

---

## 6. Staff site

Behind staff login. Two roles: **admin** (everything) and **door** (check-in only, for volunteers).

- **Seat panel.** The same seat map. Click a seat to see who holds it, the order and the payment. Actions: clear the seat and cancel its ticket, block or unblock a seat, move a ticket to another seat.
- **Grant a ticket.** Pick an account, a seat and a reason (guest, sponsor, door sale, comp). Free, or marked as paid in cash.
- **Orders and payments.** All orders, plus the queue of payments that did not match.
- **Log.** Every staff action is recorded: who, what, when.
- **The graph of death.** Money in minus total cost, over time. One huge number. Solid red while negative, with the tickets still needed to break even beside it: "−40.000.000đ · 200 vé nữa".
  - Costs are read from the Budget sheet so the treasurer keeps one source.
  - A second line shows cash: money in the bank now against bills still to pay, with their due dates. Upfront money is thin, so running out of cash before a bill is the thing to see coming.

---

## 7. Backend and hosting

- One server program on Dex's PC: API, database and scheduled jobs. The Discord bot runs beside it and reads the same data.
- The database is a single SQLite file kept on the A: drive. Copies are made every hour to a second drive and every night to cloud storage.
- It starts by itself after a reboot.
- A Cloudflare Tunnel connects the PC to the internet without opening any ports on the home router.
- The public site's files are served from Cloudflare, so the landing page stays up even when the PC is off. Booking needs the PC.
- **The domain slots in later** through one config file. No address is written into the code.
- Until the domain exists, we preview on a temporary tunnel address with the test-pay button. Real Google and Facebook login and real SePay payments get wired the day the domain is live, because all three need an address that does not change.
- Staff permissions are checked on the server for every request. Passwords are stored hashed. Login attempts are rate-limited.
- Names and phone numbers are personal data under Vietnamese rules (Decree 13/2023). The site needs a short plain privacy note, and we delete the data a set time after the show.

### Tools (default; the lanes confirm on day one)

TypeScript everywhere, so one person can read all of it. Web: React + Vite. Server: Node with SQLite. Bot: discord.js.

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
