# Server API

Every call the site, the staff screens and the bot can make. Owned by the Server lane; kept true as the code lands. If you need a call that is not here, add one line to `docs/inbox.md`.

> **Read this first (1 Dec 2026).** The backend moves to Supabase (`docs/spec.md` section 7). This page describes the **Node reference server** in `server/`, which works and is tested, and which the Supabase port must match rule for rule. The calls below will be rewritten as Supabase calls (database functions and tables guarded per user) before the site builds login or booking against them. The shapes of orders, tickets, tiers, the hall and the stats are expected to carry over.

Status of each call: **built** (works and is tested in the Node reference server), **planned** (shape agreed, not built yet).

## The basics

- **Address.** Preview: `http://localhost:8787`. Later `https://yrsk-api.kodomare.com`. The site reads it from its own config; never write it into code.
- **Format.** JSON in, JSON out, UTF-8.
- **Money** is whole đồng as a number: `200000` means 200.000đ.
- **Times** are ISO 8601 in UTC, for example `"2027-02-08T13:00:00.000Z"`. Show them in Vietnam time (`Asia/Ho_Chi_Minh`).
- **Text shown to buyers** comes as `{ "vi": "...", "en": "..." }`. `[copy needed]` means a person has not written it yet; show it as it is.
- **Logging in** gives a token. Send it on every call that needs a login: `Authorization: Bearer <token>`. Tokens last 30 days. Keep it in the browser's local storage.
- **Roles:** `buyer` (everyone who registers), `door` (check-in only), `admin` (everything). The server checks the role on every call; hiding a button is not a check.
- **Preview mode.** While `PREVIEW_MODE` is on, every call answers `"preview": true` in `GET /health`, test payments work, and everything made is tagged as preview data, to be wiped at go-live.

### Errors

Every error has the same shape, with an HTTP status to match:

```json
{ "error": { "code": "seat_taken", "message": "Seat A12 is no longer free.", "details": { "seats": ["A12"] } } }
```

`message` is plain English for developers and logs; the site shows its own words for each `code`.

| Status | `code` | When |
|---|---|---|
| 400 | `bad_request` | Something missing or the wrong shape. `details.field` names it |
| 401 | `login_needed` | No token, or the token ran out |
| 401 | `wrong_login` | Email or password wrong (one message for both, on purpose) |
| 401 | `bad_signature` | A call to `/webhooks/sepay` whose signature or timestamp does not check out |
| 403 | `not_allowed` | Logged in, but this role may not do this, or it is someone else's |
| 404 | `not_found` | No such thing, or a preview-only call while not in preview |
| 409 | `email_taken` | Registering an email that already has an account |
| 409 | `seat_taken` | One or more seats are held or sold. `details.seats` lists them |
| 409 | `seat_blocked` | Staff have blocked a seat. `details.seats` lists them |
| 409 | `tier_not_on_sale` | Not open yet, ended, or sold out. `details.tierId`, `details.status` |
| 409 | `tier_sold_out` | Not enough tickets left in a tier. `details.tierId`, `details.left` |
| 409 | `too_many_seats` | More seats than `maxSeatsPerOrder`. `details.max` |
| 409 | `order_not_held` | Cancelling or test-paying an order that is not waiting for payment |
| 409 | `checked_in` | Renaming a ticket that has already been scanned |
| 409 | `not_queued` | Resolving a payment that is not in the queue any more |
| 429 | `too_many_attempts` | Too many failed logins. `details.retryAfterSeconds` |
| 501 | `not_yet` | A call whose seam exists but which waits for something (Google login waits for the domain) |
| 500 | `server_error` | A bug on our side. The server log has the details |
| 503 | `not_configured` | A setting the call needs is not filled in |

## For everyone, no login

### `GET /health` — built

Is the server up, and is it in preview.

```json
{ "ok": true, "preview": true, "now": "2027-02-08T13:05:00.000Z", "version": "0.1.0",
  "sepay": { "polling": true, "lastPollAt": "...", "lastOkAt": "...", "lastError": null } }
```

`now` is the server's clock. In preview it can be set to a pretend date (`PREVIEW_CLOCK`) so tiers that open in February can be tested now. Use `now`, not the phone's clock, for countdowns.

### `GET /tiers` — built

The tier cards, in order.

```json
{ "tiers": [ {
    "id": "early-bird",
    "name": { "vi": "Early Bird", "en": "Early Bird" },
    "perks": { "vi": ["[copy needed]"], "en": ["..."] },
    "vip": false,
    "status": "on_sale",
    "priceVnd": 150000,
    "nextPrice": null,
    "quantity": 100,
    "left": 87,
    "saleStartsAt": "2027-01-09T13:00:00.000Z",
    "saleEndsAt": null,
    "opensAfter": null
} ] }
```

- `status` is one of `not_yet` (not open; see `saleStartsAt` or `opensAfter`), `on_sale`, `sold_out`, `ended`. A `sold_out` or `ended` card stays in the list so latecomers see what they missed.
- `left` is the honest number of tickets still free in this tier, or `null` when the tier has no cap of its own (it is then limited by seats).
- `nextPrice` is the next price step, for the price clock: `{ "priceVnd": 250000, "from": "2027-03-28T17:00:00.000Z" }`, or `null`.
- `opensAfter` is the id of a tier this one waits for. Standard opens when Early Bird is sold out or ended.
- Held seats count as taken. If a hold runs out, the ticket comes back.

### `GET /hall` — built

The seat map, with each seat's state right now. Send the token if you have one, so your own seats show as `mine`.

```json
{ "layout": { "id": "stand-in-hall", "name": "Stand-in hall (not the real venue)", "standIn": true, "width": 240, "height": 256,
              "levels": [ { "id": "downstairs", "rows": ["A", "...", "O"] }, { "id": "upstairs", "rows": ["P", "Q", "R", "S"] } ] },
  "seats": [ { "id": "A1", "level": "downstairs", "block": "left", "row": "A", "number": 1,
               "x": 0, "y": 0, "zone": null, "state": "free" } ] }
```

- `state` is `free`, `held` (in someone's unpaid order; may come free within 15 minutes), `sold`, `blocked` (staff took it off sale), or `mine` (in your own live order or tickets).
- `x` and `y` are the seat's centre in layout units. One seat is 10 units wide; the stage is above `y = 0`; bigger `y` is further back. Upstairs rows carry on below the downstairs ones with a gap. `layout.width` and `layout.height` frame every seat.
- `zone` is for priced blocks later. `null` today: any tier works with any seat.
- While `layout.standIn` is `true`, the site must say the map is a stand-in.

### `GET /progress` — built

The seats-sold bar on the front page.

```json
{ "seatsTotal": 400, "ticketsSold": 124, "preview": true }
```

The reward marks on the bar are **planned** (job 10).

## Accounts

### `POST /auth/register` — built

```json
{ "email": "a@b.vn", "password": "at least 8 characters", "name": "optional", "phone": "optional" }
```

Answers `201` with `{ "token": "...", "user": User }`. Errors: `bad_request`, `email_taken`. No email check, as the spec says.

### `POST /auth/login` — built

```json
{ "email": "a@b.vn", "password": "..." }
```

Answers `{ "token": "...", "user": User }`. Errors: `wrong_login`, `too_many_attempts` (10 failures for one email from one address in 15 minutes).

### `POST /auth/logout` — built

Login needed. Ends this token. Answers `{ "ok": true }`.

### `GET /me` — built

Login needed. Answers `{ "user": User }`.

```json
User = { "id": 7, "email": "a@b.vn", "role": "buyer", "name": "Dex", "phone": "0912345678", "createdAt": "..." }
```

`name` and `phone` are `null` until given. The first booking fills them in, so the details step can be skipped next time.

### `PATCH /me` — built

Login needed. `{ "name": "...", "phone": "..." }`, either or both. Answers `{ "user": User }`.

### `GET /auth/google/start`, `GET /auth/facebook/start` — waiting

Answer `501 not_yet` until the domain exists. The account table already has room for them: one person can later log in with Google, Facebook or a password and land in the same account.

## Booking

All of these need a login (any role).

### `POST /orders` — built

The pay step. Holds the seats for 15 minutes and gives the payment details.

```json
{ "buyer": { "name": "Dex", "phone": "0912345678", "email": "a@b.vn" },
  "items": [ { "tierId": "vip", "seatId": "A12" }, { "tierId": "early-bird", "seatId": "A13" } ],
  "source": "vnrock" }
```

- `items`: one per seat, 1 to `maxSeatsPerOrder` (10 today). Each seat names the tier it is bought at; any tier works with any seat.
- `buyer`: one name (a nickname is fine), phone and email for the whole order. Every ticket starts with this name.
- `source`: optional, the `?from=` tag the visitor arrived with, for counting where buyers come from.
- One account has one waiting order at a time. Making a new one cancels the old waiting one and frees its seats.
- Prices are fixed at this moment, so a price step during the 15 minutes does not change the bill.

Answers `201` with `{ "order": Order }`. Errors: `seat_taken`, `seat_blocked`, `tier_not_on_sale`, `tier_sold_out`, `too_many_seats`, `bad_request` (with `details.field`, for example `buyer.phone`; an unknown seat also gives `details.seats`). Two people pressing pay for the same seat at the same instant: one gets the order, the other gets `seat_taken`.

```json
Order = {
  "code": "YT482913",
  "status": "held",
  "buyer": { "name": "Dex", "phone": "0912345678", "email": "a@b.vn" },
  "totalVnd": 550000,
  "createdAt": "...", "holdExpiresAt": "...", "paidAt": null,
  "tickets": [ Ticket ],
  "payment": {
    "bankName": "VPBank", "bankCode": "VPB",
    "accountNumber": "…" , "accountName": "…",
    "amountVnd": 550000, "note": "YT482913",
    "qrImageUrl": "https://vietqr.app/img?acc=…&bank=VPB&amount=550000&des=YT482913&template=compact",
    "testPay": true
  }
}
```

- `status` is `held` (waiting for payment until `holdExpiresAt`), `paid`, `expired` (the hold ran out) or `cancelled`.
- `payment` is there while the order is `held` or `expired`, and `null` once paid or cancelled. `accountNumber`, `accountName` and `qrImageUrl` are `null` until the ticket account is filled into the settings; in preview, use the test-pay button meanwhile. `testPay` is `true` only in preview mode.
- The transfer note is the order code alone: `YT` and 6 digits. The pay page shows it with a copy button. For "save QR image", add `&download=true` to `qrImageUrl`.

### `GET /orders/{code}` — built

Your own order (an admin can read any; anyone else gets `403`). Answers `{ "order": Order }`. **The pay page asks this every 3 seconds** while the order is `held`; when `status` becomes `paid`, show the green tick. The server notices payments by itself.

If money arrives after the hold ran out and the seats are still free, the order still becomes `paid`. If the seats were taken meanwhile, the money goes to the staff queue and the order stays `expired`; staff sort it out by hand.

### `POST /orders/{code}/cancel` — built

Cancels your own waiting order and frees its seats. Answers `{ "order": Order }`. Error: `order_not_held`.

### `POST /orders/{code}/test-pay` — built, preview only

Pretends the exact payment arrived for your own waiting order (an admin may use any order), through the same matching as a real one. Answers `{ "order": Order }` (now `paid`). Answers `404 not_found` when preview mode is off.

### `GET /me/orders` — built

`{ "orders": [ Order ] }`, newest first.

### `GET /me/tickets` — built

Every ticket on the account from paid orders, for "my tickets". `{ "tickets": [ Ticket ] }`.

```json
Ticket = {
  "id": 31, "orderCode": "YT482913",
  "seat": { "id": "A12", "level": "downstairs", "row": "A", "number": 12 },
  "tier": { "id": "vip", "name": { "vi": "VIP", "en": "VIP" }, "vip": true },
  "priceVnd": 400000,
  "holderName": "Dex",
  "status": "valid",
  "code": "K7Q2M9XD4HJ3PA8T",
  "qrSvg": "<svg …>…</svg>",
  "checkedInAt": null
}
```

- `status` is `held` (order not paid yet), `valid`, `released` (the hold ran out or the order was cancelled) or `cancelled` (staff cancelled it).
- `code` and `qrSvg` exist only on `valid` tickets. The QR holds the code and nothing else. `qrSvg` is a complete SVG; draw it as it is. The "Khoe vé" picture leaves it out.
- Inside an `Order`, tickets come without `qrSvg`.

### `PATCH /tickets/{id}` — built

Rename your own ticket for a friend: `{ "holderName": "Lan" }`, 1 to 60 characters. Answers `{ "ticket": Ticket }` with its `qrSvg`. Errors: `checked_in` once the ticket has been scanned, `403` for someone else's ticket.

## Staff

The role is checked on the server for each call. A buyer gets `403 not_allowed`.

### `POST /staff/checkin` — built — door, admin

The scan. `{ "code": "K7Q2M9XD4HJ3PA8T" }` from the QR, or `{ "ticketId": 31 }` from a search. Several phones can scan at once; the server decides and **the first scan wins**.

First scan, `200`:

```json
{ "result": "ok", "ticket": DoorTicket, "checkedInAt": "...", "checkedInBy": { "id": 3, "name": "Kylain" } }
```

Second scan of the same ticket, `409`:

```json
{ "result": "already_used", "ticket": DoorTicket, "checkedInAt": "<time of the first scan>", "checkedInBy": { "id": 3, "name": "Kylain" } }
```

Not a ticket (unknown code, cancelled, or the order is unpaid), `404`: `{ "result": "invalid" }`. Sending neither `code` nor `ticketId` is `400 bad_request`. Every scan, green or red, is recorded with who scanned and when.

```json
DoorTicket = { "id": 31, "orderCode": "YT482913", "holderName": "Dex", "seat": { "id": "A12", "level": "downstairs", "row": "A", "number": 12 },
               "tier": { "id": "vip", "name": { "vi": "VIP", "en": "VIP" }, "vip": true } }
```

When `tier.vip` is `true`, the green screen says "VIP — hand over the pack".

### `GET /staff/tickets/search?q=...` — built — door, admin

For people with dead phones. `q` (at least 2 characters) matches part of the holder's name, the buyer's name, an order code, or 3 or more digits of the buyer's phone. Paid tickets only, at most 50 results: `{ "tickets": [ DoorTicket + { "status", "checkedInAt", "buyerPhone" } ] }`. Check one in with `POST /staff/checkin { "ticketId": ... }`.

### `GET /staff/orders?status=...&q=...` — built — admin

All orders, newest first, at most 200. `status` optional (`held`, `paid`, `expired`, `cancelled`); `q` matches order code, buyer name, phone or email. `{ "orders": [ Order ] }`.

### `GET /staff/payments?status=queued` — built — admin

Payments the server has seen. `status` is `queued` (default: the ones that did not match), `matched`, `dismissed` or `all`.

```json
{ "payments": [ {
    "id": 5, "sepayId": "92704", "source": "poll",
    "amountVnd": 500000, "note": "CK YT482913 dex", "code": "YT482913",
    "bankTime": "2027-02-08T13:10:00.000Z", "receivedAt": "...",
    "status": "queued", "reason": "wrong_amount",
    "orderCode": "YT482913", "resolvedAt": null, "resolvedBy": null, "resolutionNote": null
} ] }
```

`reason` says why it did not match:

| `reason` | Meaning |
|---|---|
| `no_code` | No order code in the transfer note |
| `unknown_code` | A code that is not an order |
| `wrong_amount` | The amount is not the order's total. No ticket is issued |
| `already_paid` | The order was already paid; this is a second payment to give back |
| `seats_taken` | The hold had run out and someone else took a seat meanwhile |
| `tier_sold_out` | The hold had run out and the tier sold out meanwhile |

`source` is `poll` (pulled from SePay), `webhook` (SePay called us) or `test` (preview test payment).

### `POST /staff/payments/{id}/resolve` — built — admin

Sort out a queued payment by hand. Every resolution is written to the staff log with who and when.

- `{ "action": "attach", "orderCode": "YT482913", "note": "paid 500k for 550k, rest in cash" }` — counts the money towards that order and issues its tickets, whatever the amount, if its seats can still be had. Errors: `seat_taken`, `tier_sold_out`, `order_not_held` (already paid), `not_queued`.
- `{ "action": "dismiss", "note": "refunded by hand 9 Feb" }` — takes it out of the queue without issuing anything. A note is required.

Answers `{ "payment": Payment, "order": Order | null }`.

### `POST /preview/fake-payment` — built — admin, preview only

Makes a pretend incoming transfer, for testing the queue: `{ "amountVnd": 500000, "content": "CK YT482913" }`. It goes through the same matching as a real one, so the right amount with a waiting order's code pays it. Answers `{ "payment": Payment, "order": Order | null }`. `404` when preview mode is off.

### `GET /stats` — built — admin, or the bot's key

The numbers the bot and the money screen need.

```json
{ "preview": true,
  "showDate": "2027-04-11", "salesOpen": "2027-01-09T13:00:00.000Z",
  "seatsTotal": 400, "targetTickets": 400,
  "ticketsSold": 124,
  "ticketsHeld": 6,
  "moneyInVnd": 24800000,
  "byTier": [ { "id": "early-bird", "sold": 100, "valueVnd": 15000000 } ],
  "byDay": [ { "date": "2027-02-08", "sold": 80, "valueVnd": 12000000 } ],
  "bySource": [ { "source": "vnrock", "sold": 12 }, { "source": null, "sold": 40 } ],
  "queuedPayments": 2 }
```

- `ticketsSold` counts tickets on paid orders; `ticketsHeld` counts seats in unpaid orders that are still inside their 15 minutes.
- `valueVnd` is the sum of those tickets' prices. `byDay` groups by the Vietnam date the order was paid and lists only days with sales; fill the gaps yourself. `bySource` uses the `source` sent with each order; `null` is "no tracked link".
- `targetTickets` is the full hall unless `TARGET_TICKETS` says otherwise.
- `moneyInVnd` is money matched to orders, including staff-attached payments. Queued money is not counted.
- **The bot's key:** `Authorization: Bearer <key>`, the key read from `wincred://yrsk-tribute-bot-api-key`. The key only opens `GET /stats`. Making it is in `server/README.md`.

## SePay

### `POST /webhooks/sepay` — built, waits for the domain

SePay calls this when money lands. Not registered with SePay yet; it needs the domain. Checks `X-SePay-Timestamp` (within 5 minutes) and `X-SePay-Signature` (HMAC-SHA256 of `{timestamp}.{raw body}`, key from `SEPAY_WEBHOOK_KEY_REF`), saves the payment once by SePay's `id`, answers `{ "success": true }`, then matches it. `503 not_configured` until the key is set. Everything SePay sends is described in `deploy/sepay.md`.

Until then, the server pulls SePay's payment list: every 5 seconds while any order is waiting, every 5 minutes otherwise, and once at start. Both routes carry SePay's transaction id, so one payment arriving both ways is counted once.

## Planned

Shapes to be fixed when built. Ask in `docs/inbox.md` if you need one sooner.

| Call | Job | What |
|---|---|---|
| `POST /orders` gains `code` | 9 | A discount, free-item or early-access code. One per order |
| `GET /me/invite`, invite rewards | 9 | Your own invite code and what you have earned |
| `GET /tickets/{id}/neighbours` | 9 | "Sit next to me": the seat and the free seats beside it, public by link |
| `POST /orders` gains `merch` | 10 | Items to collect at the show, on the same bill |
| `POST /remind-me` | 10 | "Nhắc tôi" sign-ups before a drop |
| `GET /progress` gains `marks` | 10 | The reward marks on the seats-sold bar |
| `GET /track?from=` | 10 | Counting visits per tracked link |
| `/staff/seats/...` | 11 | Clear, block, unblock, move a ticket |
| `POST /staff/grant` | 11 | Grant a ticket: guest, sponsor, door sale, comp |
| `/staff/tiers` | 11 | Edit tiers, price steps and drop times |
| `GET /staff/log` | 11 | Every staff action |
| `GET /staff/checkin/list` | 11 | The ticket list the scan page keeps for when the signal drops |
