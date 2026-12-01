# Backend API (Supabase)

How the site, the staff screens and the bot talk to the backend. Owned by the Server lane; kept true as the code lands. Need something that is not here? One line in `docs/inbox.md`.

The backend is a Supabase project (decided 1 Dec 2026, `docs/spec.md` section 7). The rules live in the database as functions; who may read what is enforced there too. The code is in `server/supabase/`; the tests that prove every rule are in `server/test/pg/`.

Status of each call: **built** (in the migrations and passing its tests), **planned** (shape agreed, not built yet).

## Connecting

| What | Value |
|---|---|
| Project address | `https://mcrpmomjdmwayjolelni.supabase.co` |
| Public key (safe in the site) | in `deploy/settings.md` as `SUPABASE_PUBLISHABLE_KEY` |

Use Supabase's own library, `@supabase/supabase-js`, with those two values from the site's config (never written into code):

```ts
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
```

There are three kinds of call:

1. **Database functions**: `supabase.rpc('place_order', { p_buyer, p_items })`. Almost everything. Each runs all-or-nothing and checks the caller itself.
2. **Plain reads** of three things, for live updates: the seat map (`seats`), the tier list (`tiers`, `tier_prices`), and your own `orders` and `tickets`. Row-level security decides what each person sees. Nobody writes to any table directly; every change goes through a function.
3. **Hosted functions**: `sepay-webhook` (SePay only) and `sepay-pull` (the database only). The site calls neither.

### The basics

- **Money** is whole đồng: `200000` means 200.000đ.
- **Times** are ISO 8601 with an offset, for example `"2027-02-08T13:05:00.123+00:00"`. Show them in Vietnam time (`Asia/Ho_Chi_Minh`).
- **Text shown to buyers** comes as `{ "vi": "...", "en": "..." }`. `[copy needed]` means a person has not written it yet; show it as it is.
- **The clock.** In preview the database runs on a pretend clock, set just after the VIP drop (8 Feb 2027, 20:05 Vietnam time), so the drops can be tried now. For countdowns, use `server_time()`, not the phone's clock.
- **Preview mode.** While it is on, test payments work and everything made is tagged as preview data, to be wiped at go-live.

### Errors

A refused call comes back as `{ data: null, error }` from supabase-js, with the HTTP status to match:

| Field | Holds |
|---|---|
| `error.message` | A stable code from the table below, for example `seat_taken`. The site shows its own words for each code |
| `error.details` | Plain English, for developers and logs |
| `error.hint` | JSON text with details, for example `{"seats":["A12"]}`. `JSON.parse` it |
| `error.code` | `PT` and the HTTP status, for example `PT409`. `42501` means this role may not call it at all |

| Status | Code | When |
|---|---|---|
| 400 | `bad_request` | Something missing or the wrong shape. `field` names it |
| 401 | `login_needed` | The call needs a login |
| 403 | `not_allowed` | Logged in, but this role may not do this, or it is someone else's |
| 404 | `not_found` | No such thing, or a preview-only call while not in preview |
| 409 | `seat_taken` | One or more seats are held or sold. `seats` lists them |
| 409 | `seat_blocked` | Staff have blocked a seat. `seats` lists them |
| 409 | `tier_not_on_sale` | Not open yet, ended, or sold out. `tierId`, `status` |
| 409 | `tier_sold_out` | Not enough tickets left in a tier. `tierId`, `left` |
| 409 | `too_many_seats` | More seats than allowed in one order. `max` |
| 409 | `order_not_held` | Cancelling or test-paying an order that is not waiting for payment |
| 409 | `checked_in` | Renaming a ticket that has already been scanned |
| 409 | `not_queued` | Resolving a payment that is not in the queue any more |

## Logging in

Supabase's own login. **built** (the "Confirm email" switch is Dex's, see below).

| Action | supabase-js |
|---|---|
| Register | `supabase.auth.signUp({ email, password })`. No confirmation email: you are logged in at once, once Dex turns "Confirm email" off |
| Log in | `supabase.auth.signInWithPassword({ email, password })` |
| Google, Facebook | `supabase.auth.signInWithOAuth({ provider: 'google' })`. **Waits** for Dex to make the Google and Facebook apps |
| Log out | `supabase.auth.signOut()` |
| Who am I | `supabase.rpc('me')` |

Supabase keeps the session in the browser and sends it with every call. Failed-login limits are Supabase's.

### `me()` — built — logged in

```json
{ "user": { "id": "uuid", "email": "a@b.vn", "role": "buyer", "name": "Dex", "phone": "0912345678", "createdAt": "..." } }
```

`role` is `buyer`, `door`, `admin` or `stats` (the bot). `name` and `phone` are `null` until the first booking fills them in, so the details step can be skipped next time.

### `update_me(p_name, p_phone)` — built — logged in

Either or both. Answers `{ "user": User }`.

## For everyone, no login

### `list_tiers()` — built

The tier cards, in order.

```json
{ "tiers": [ {
    "id": "early-bird", "name": { "vi": "Early Bird", "en": "Early Bird" }, "perks": { "vi": ["[copy needed]"], "en": ["..."] },
    "vip": false, "status": "on_sale", "priceVnd": 150000, "nextPrice": null,
    "quantity": 100, "left": 87, "saleStartsAt": "2027-01-09T13:00:00+00:00", "saleEndsAt": null, "opensAfter": null
} ] }
```

- `status`: `not_yet` (see `saleStartsAt` or `opensAfter`), `on_sale`, `sold_out`, `ended`. A `sold_out` or `ended` card stays in the list.
- `left`: the honest number still free in this tier, or `null` when the tier has no cap of its own.
- `nextPrice`: the next price step for the price clock, `{ "priceVnd": 250000, "from": "..." }`, or `null`.
- `opensAfter`: a tier this one waits for. Standard opens when Early Bird is sold out or ended.
- Held seats count as taken; when a hold runs out the ticket comes back.
- **In preview, `status` follows the pretend clock**, which started at 8 Feb 2027, 20:05 Vietnam time and runs on from there. That is why Early Bird and VIP show `on_sale` in December: on purpose, so booking can be tried. With preview off, the real clock applies and both show `not_yet` until 9 Jan and 8 Feb. `server_time()` says which clock is in use.

### `hall()` — built

The seat map with each seat's state now. Logged-in callers see their own seats as `mine`.

```json
{ "layout": { "id": "stand-in-hall", "name": "Stand-in hall (not the real venue)", "standIn": true, "width": 240, "height": 256,
              "levels": [ { "id": "downstairs", "rows": ["A", "...", "O"] }, { "id": "upstairs", "rows": ["P", "Q", "R", "S"] } ] },
  "seats": [ { "id": "A1", "level": "downstairs", "block": "left", "row": "A", "number": 1, "x": 5, "y": 5, "zone": null,
               "state": "free", "holdExpiresAt": null } ] }
```

- `state`: `free`, `held` (in someone's unpaid order until `holdExpiresAt`), `sold`, `blocked`, or `mine`.
- `x`, `y`: the seat's centre in layout units. One seat is 10 wide; the stage is above `y = 0`. `width` and `height` frame every seat.
- While `layout.standIn` is `true`, the site must say the map is a stand-in.

### The seat map, live — built

Read the map once with `hall()`, then follow changes:

```ts
supabase.channel('seats')
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats' }, (p) => update(p.new.id, p.new.state, p.new.hold_expires_at))
  .subscribe();
```

Each change carries `id`, `state` and `hold_expires_at` (and the layout columns). Nothing personal is readable on `seats`. Treat a `held` seat whose `hold_expires_at` has passed as free; the database frees it within a minute. **Fallback:** if the live connection drops, call `hall()` every 15 seconds. The free plan allows 200 live connections at once.

### `progress()` — built

The seats-sold bar: `{ "seatsTotal": 400, "ticketsSold": 124, "preview": true }`. The reward marks are **planned** (job 10).

### `server_time()` — built

`{ "now": "...", "preview": true }`. The database's clock, pretend or real.

## Booking

All logged in, any role.

### `place_order(p_buyer, p_items, p_source)` — built

The pay step. Holds the seats for 15 minutes and gives the payment details.

```ts
supabase.rpc('place_order', {
  p_buyer: { name: 'Dex', phone: '0912345678', email: 'a@b.vn' },
  p_items: [{ tierId: 'vip', seatId: 'A12' }, { tierId: 'early-bird', seatId: 'A13' }],
  p_source: 'vnrock',
})
```

- `p_items`: one per seat, 1 to 10. Each seat names its tier; any tier works with any seat.
- `p_buyer`: one name (a nickname is fine), phone and email for the whole order. Every ticket starts with this name.
- `p_source`: optional, the `?from=` tag the visitor arrived with.
- One account has one waiting order at a time; a new one cancels the old waiting one.
- Prices are fixed at this moment.
- Two people pressing pay for the same seat at the same instant: one gets the order, the other `seat_taken`.

Answers `{ "order": Order }`. Errors: `seat_taken`, `seat_blocked`, `tier_not_on_sale`, `tier_sold_out`, `too_many_seats`, `bad_request`.

```json
Order = {
  "code": "YT482913", "status": "held",
  "buyer": { "name": "Dex", "phone": "0912345678", "email": "a@b.vn" },
  "totalVnd": 550000, "createdAt": "...", "holdExpiresAt": "...", "paidAt": null,
  "tickets": [ Ticket ],
  "payment": { "bankName": "VPBank", "bankCode": "VPB", "accountNumber": "…", "accountName": "…",
               "amountVnd": 550000, "note": "YT482913",
               "qrImageUrl": "https://vietqr.app/img?acc=…&bank=VPB&amount=550000&des=YT482913&template=compact",
               "testPay": true }
}
```

- `status`: `held` (waiting until `holdExpiresAt`), `paid`, `expired`, `cancelled`.
- `payment` is there while `held` or `expired`, `null` otherwise. `accountNumber`, `accountName` and `qrImageUrl` are `null` until the ticket account is filled into the settings; use test-pay meanwhile. `testPay` is `true` only in preview.
- The transfer note is the order code alone. For "save QR image", add `&download=true` to `qrImageUrl`.

### Waiting for the payment — built

While the order is `held`, the pay page does two things:

1. **Watches the order.** Either follow your own order live (`postgres_changes` on `orders` with `filter: 'code=eq.YT482913'`; row-level security shows only your own), or call `get_order` every 3 seconds. When `status` becomes `paid`, show the green tick.
2. **Nudges the payment check** every 5 seconds: `supabase.rpc('request_payment_check')`. It is cheap and safe; at most one real check gets through every 5 seconds overall. Once SePay's instant message (the webhook) is switched on, this becomes the backup.

Money arriving after the hold ran out still pays the order if the seats are free; otherwise it goes to the staff queue and the order stays `expired`.

### `request_payment_check()` — built

The pay page's nudge. Asks the database to check SePay's payment list now. Only works while you have an order inside its hold, and at most once every 5 seconds across everyone. Answers `{ "requested": true }`, or `{ "requested": false, "reason": "no_waiting_order" | "too_soon" }`. Either way, keep watching the order; this only makes the green tick come sooner.

### `get_order(p_code)` — built

Your own order (an admin may read any). `{ "order": Order }`. Errors: `not_found`, `not_allowed`.

### `cancel_order(p_code)` — built

Cancels your own waiting order and frees its seats. `{ "order": Order }`. Error: `order_not_held`.

### `test_pay(p_code)` — built, preview only

Pretends the exact payment arrived for your own waiting order, through the same matching as a real one. `{ "order": Order }`, now `paid`. `not_found` when preview is off.

### `my_orders()` — built

`{ "orders": [ Order ] }`, newest first.

### `my_tickets()` — built

Every ticket from your paid orders, for "my tickets": `{ "tickets": [ Ticket ] }`.

```json
Ticket = {
  "id": 31, "orderCode": "YT482913",
  "seat": { "id": "A12", "level": "downstairs", "row": "A", "number": 12 },
  "tier": { "id": "vip", "name": { "vi": "VIP", "en": "VIP" }, "vip": true },
  "priceVnd": 400000, "holderName": "Dex", "status": "valid",
  "code": "K7Q2M9XD4HJ3PA8T", "checkedInAt": null
}
```

- `status`: `held` (unpaid), `valid`, `released` (hold ran out or order cancelled), `cancelled` (by staff).
- `code` exists only on `valid` tickets. **The site draws the QR from `code`**: the QR holds the code and nothing else. The "Khoe vé" picture leaves it out.

### `rename_ticket(p_ticket_id, p_holder_name)` — built

Rename your own ticket for a friend, 1 to 60 characters. `{ "ticket": Ticket }`. Errors: `checked_in`, `not_allowed`.

## Staff

The role is checked inside each function; a buyer gets `not_allowed`. Staff are people with a row in the `staff` table (see `server/README.md`).

### `check_in(p_code, p_ticket_id)` — built — door, admin

The scan: `{ p_code: 'K7Q2M9XD4HJ3PA8T' }` from the QR, or `{ p_ticket_id: 31 }` from a search. Several phones can scan at once; **the first scan wins**. Every scan is recorded with who and when.

```json
{ "result": "ok", "ticket": DoorTicket, "checkedInAt": "...", "checkedInBy": { "id": "uuid", "name": "Kylain" } }
{ "result": "already_used", "ticket": DoorTicket, "checkedInAt": "<the first scan>", "checkedInBy": { "id": "uuid", "name": "Kylain" } }
{ "result": "invalid" }
```

```json
DoorTicket = { "id": 31, "orderCode": "YT482913", "holderName": "Dex", "seat": { "id": "A12", "level": "downstairs", "row": "A", "number": 12 },
               "tier": { "id": "vip", "name": { "vi": "VIP", "en": "VIP" }, "vip": true } }
```

These come back as normal answers, not errors, so the scan page can show green or red. When `tier.vip` is `true`, green says "VIP — hand over the pack".

### `search_tickets(p_q)` — built — door, admin

For people with dead phones: part of a name, an order code, or 3 or more digits of the buyer's phone; at least 2 characters. Paid tickets only, at most 50: `{ "tickets": [ DoorTicket + { "status", "checkedInAt", "buyerPhone" } ] }`.

### `staff_orders(p_status, p_q)` — built — admin

All orders, newest first, at most 200. `p_status` optional; `p_q` matches code, buyer name, phone or email. `{ "orders": [ Order ] }`.

### `staff_payments(p_status)` — built — admin

`p_status`: `queued` (default), `matched`, `dismissed` or `all`. `{ "payments": [ Payment ] }`.

```json
Payment = { "id": 5, "sepayId": "92704", "source": "poll", "amountVnd": 500000, "note": "CK YT482913 dex", "code": "YT482913",
            "bankTime": "...", "receivedAt": "...", "status": "queued", "reason": "wrong_amount",
            "orderCode": "YT482913", "resolvedAt": null, "resolvedBy": null, "resolutionNote": null }
```

| `reason` | Meaning |
|---|---|
| `no_code` | No order code in the transfer note |
| `unknown_code` | A code that is not an order |
| `wrong_amount` | Not the order's total. No ticket is issued |
| `already_paid` | A second payment for a paid order: give it back |
| `seats_taken` | The hold had run out and someone took a seat meanwhile |
| `tier_sold_out` | The hold had run out and the tier sold out meanwhile |

`source`: `poll` (the catch-up pull), `webhook` (SePay's instant message) or `test`.

The ticket account is a person's own account, so their personal incoming transfers also land here as `no_code`.

### `resolve_payment(p_payment_id, p_action, p_order_code, p_note)` — built — admin

- `p_action: 'attach'` with `p_order_code` and an optional `p_note`: counts the money towards that order and issues its tickets, whatever the amount, if its seats can still be had. Errors: `seat_taken`, `tier_sold_out`, `order_not_held`, `not_queued`.
- `p_action: 'dismiss'` with `p_note` (required): out of the queue, nothing issued.

Written to the staff log. Answers `{ "payment": Payment, "order": Order | null }`.

### `fake_payment(p_amount_vnd, p_content)` — built — admin, preview only

A pretend incoming transfer for testing the queue, through the same matching as a real one. `{ "payment": Payment, "order": Order | null }`.

### `stats()` — built — admin, or the bot's account

```json
{ "preview": true, "showDate": "2027-04-11", "salesOpen": "2027-01-09T13:00:00+00:00",
  "seatsTotal": 400, "targetTickets": 400, "ticketsSold": 124, "ticketsHeld": 6, "moneyInVnd": 24800000,
  "byTier": [ { "id": "early-bird", "sold": 100, "valueVnd": 15000000 } ],
  "byDay": [ { "date": "2027-02-08", "sold": 80, "valueVnd": 12000000 } ],
  "bySource": [ { "source": "vnrock", "sold": 12 }, { "source": null, "sold": 40 } ],
  "queuedPayments": 2 }
```

- `ticketsSold`: tickets on paid orders. `ticketsHeld`: seats in unpaid orders.
- `valueVnd`: the sum of those tickets' prices. `byDay` groups by the Vietnam date paid, days with sales only. `bySource` uses each order's source; `null` is "no tracked link".
- `targetTickets`: the full hall unless set otherwise. `moneyInVnd`: money matched to orders, staff-attached included; queued money is not counted.
- **The bot** logs in with its own account (role `stats`) and calls `stats()`. Its password lives in Credential Manager. Making that account is a step for Dex; see `server/README.md`.

## SePay

### `sepay-webhook` — built, not switched on

`POST https://mcrpmomjdmwayjolelni.supabase.co/functions/v1/sepay-webhook`. For SePay only. Checks the signature, saves the payment once by SePay's id, answers `{ "success": true }`. Answers `503` until its key exists. Switching it on means registering it in SePay, which waits for Dex (steps in `deploy/sepay.md`).

### `sepay-pull` — built

`POST https://mcrpmomjdmwayjolelni.supabase.co/functions/v1/sepay-pull`. Reads SePay's payment list and records new incoming transfers. **Only the database calls it**: every 5 minutes on a schedule, and through `request_payment_check()`. Each call carries a secret the database made and keeps itself; anyone else gets `401`. At most one real check every 5 seconds overall. Answers `{ "ok": true, "fresh": 1 }`, `{ "ok": true, "skipped": true }` or `{ "ok": false, "error": "..." }`; `503` until the SePay token is stored in the project.

## Planned

| Call | Job | What |
|---|---|---|
| `place_order` gains a code | 9 | A discount, free-item or early-access code. One per order |
| `my_invite()`, invite rewards | 9 | Your own invite code and what you have earned |
| `seat_neighbours(p_ticket_id)` | 9 | "Sit next to me": a seat and the free seats beside it, by link |
| `place_order` gains merch | 10 | Items to collect at the show, on the same bill |
| `remind_me(...)` | 10 | "Nhắc tôi" sign-ups before a drop |
| `progress()` gains marks | 10 | The reward marks on the seats-sold bar |
| `track_visit(p_from)` | 10 | Visits per tracked link |
| staff seat calls | 11 | Clear, block, unblock, move a ticket |
| `grant_ticket(...)` | 11 | Guest, sponsor, door sale, comp |
| tier editing | 11 | Tiers, price steps, drop times |
| `staff_log()` | 11 | Every staff action |
| `door_ticket_list()` | 11 | The ticket list the scan page keeps for when the signal drops |
