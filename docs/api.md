# Backend API (Supabase)

How the site, the staff screens and the bot talk to the backend. Owned by the Server lane; kept true as the code lands. Need something that is not here? One line in `docs/inbox.md`.

The backend is a Supabase project (decided 1 Dec 2026, `docs/spec.md` section 7). The rules live in the database as functions; who may read what is enforced there too. The code is in `server/supabase/`; the tests that prove every rule are in `server/test/pg/`.

Status of each call: **built** (live on the Supabase project and passing its tests), **drafted** (migration and local PG17 tests ready, not yet deployed to the hosted project), **planned** (shape agreed, not built yet).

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
| `error.hint` | JSON object text on **every** contract `PTxxx` refusal (from `private.fail`, at minimum `"{}"`), for example `{"seats":["A12"]}`. Guard `JSON.parse`: raw Postgres errors (`42501`, unexpected 500s) carry `null` or non-JSON text |
| `error.code` | `PT` and the HTTP status, for example `PT409`. `42501` means this role may not call it at all: map `42501` to `login_needed` (401) when logged out (because `anon` only has `EXECUTE` on the public calls) and to `not_allowed` (403) when logged in (`service_role`-only calls or disallowed table/column reads). A logged-in buyer calling a staff RPC passes the grant check and receives `PT403` `not_allowed` |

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
| 409 | `code_taken` | Custom tracking link code is already in use. `code` names it |
| 409 | `already_claimed` | Tracking link is already claimed by another staff member. `claimedBy` names them |
| 409 | `cannot_demote_self` | Admin attempted to change their own role away from `admin` |
| 409 | `already_cancelled` | Revoking a ticket that is already `cancelled` or `released` |

## Logging in

Supabase's own login. **built** ("Confirm email" is **OFF** since 2 Dec 2026).

| Action | supabase-js |
|---|---|
| Register | `supabase.auth.signUp({ email, password })`. No confirmation email: a new email returns a session immediately. An already-registered email returns HTTP `422` with auth error code `user_already_exists` (clients may also keep the empty-`identities` fallback in case Confirm email is ever toggled back on) |
| Log in | `supabase.auth.signInWithPassword({ email, password })` |
| Google, Facebook | `supabase.auth.signInWithOAuth({ provider: 'google' })`. **Waits** for Dex to make the Google and Facebook apps |
| Log out | `supabase.auth.signOut()` |
| Who am I | `supabase.rpc('me')` |

Supabase keeps the session in the browser and sends it with every call. Failed-login limits are Supabase's. **Password minimum length:** Supabase Auth defaults to **6** characters (no DB migration override); the site enforces **8** characters, which is compatible (recommended: raise the Auth Dashboard minimum to **8** so direct API callers match the UI).

### `me()` — built — logged in

```json
{ "user": { "id": "uuid", "email": "a@b.vn", "role": "buyer", "name": "Dex", "phone": "0912345678", "createdAt": "..." } }
```

`role` is `buyer`, `door`, `marketing`, `admin` or `stats` (the bot). `name` and `phone` are `null` until the first booking fills them in, so the details step can be skipped next time.

### `update_me(p_name, p_phone)` — built — logged in

Either or both. Passing `null` or omitting a parameter leaves that column untouched; passing a non-null empty string `""` fails with `400 bad_request` (`field: "name"` or `"phone"`). Answers `{ "user": User }`.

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

Both `public.seats` and `public.orders` are in the `supabase_realtime` publication. Both `anon` (logged out) and `authenticated` have RLS `select` policy `using (in_layout)` plus column-level `SELECT` grants on `id, level, block, row, number, x, y, zone, sort, in_layout, state, hold_expires_at` (`blocked` and `blocked_reason` are withheld so nothing internal or personal is readable on `seats`). Treat a `held` seat whose `hold_expires_at` has passed as free; the database frees it within a minute. **Fallback:** if the live connection drops (or if Realtime `postgres_changes` ever skips column-only grants in a browser check), call `hall()` every 15 seconds. The free plan allows 200 live connections at once.

### `progress()` — built

The seats-sold bar: `{ "seatsTotal": 400, "ticketsSold": 124, "preview": true }`. The reward marks are **planned** (job 10).

### `server_time()` — built

`{ "now": "...", "preview": true }`. The database's clock, pretend or real.

### `site_banner()` — drafted — everyone (`anon`, `authenticated`)

Site-wide emergency announcement banner (migration `20261204151000_emergency_banner.sql`, not yet deployed).

```json
{ "enabled": false, "level": "warning", "message": { "vi": "", "en": "" }, "updatedAt": null }
```

- `level`: `"warning"` (yellow) or `"critical"` (red).
- While `enabled` is `false`, non-admin callers always receive `message: { "vi": "", "en": "" }` and `updatedAt: null` so unpublished drafts stay private; logged-in `admin` callers receive the saved draft text so `/staff` remembers the last message.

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
| `no_code` | No order code in the transfer note. On a dedicated project account (`settings.fund_dedicated_account = true`), if no ticket hold is currently `held` or expired within the last 2 hours, `no_code` transfers are auto-resolved (`status = 'dismissed'`, `resolutionNote = 'Auto-filed to project fund (no open ticket hold)'`) and recorded straight into the BTC fund ledger instead of nagging the payment queue |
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

### `staff_projection_receipts()` — additive migration, requires Dex to apply — admin

Returns `{ "preview": boolean, "byDay": [{ "day": "YYYY-MM-DD", "matchedVnd": integer, "paidTickets": integer }] }`. The simulator uses this separately from `staff_projection_inputs`: valid ticket face values are not receipts. Marketing can still simulate without the admin feed.

- In preview the array is always empty. Preview, denied access or an unavailable RPC means actual cash is **unknown**, not zero. Only a successful non-preview response establishes zero on days with no matches.
- `paidTickets` counts currently valid tickets on paid orders backed by a matched transfer, by order payment date in Vietnam. Grants without a transfer do not count. A later revocation revises the valid-ticket count, not the receipt. The bank day and order day can differ.
- Sums incoming matched, non-test transfers for non-preview orders once per payment, by bank date in Vietnam (fallback: received date). No order identifiers or bank details. Amounts reflect what was transferred, including discounts or staff-attached differences, not list prices. A grant without payment contributes nothing. Revoking a ticket does not undo a transfer. This is not a balance after fees, refunds or bills.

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
- **The bot** logs in with its own account (role `stats`) and calls `stats()` and (once deployed) `fund_status()`. Its password lives in Credential Manager. Making that account is a step for Dex; see `server/README.md`.

### `fund_status(p_limit)` — planned / drafted locally (not yet deployed) — admin, or the bot's account

Live SePay fund ("sao kê") ledger snapshot for the team's `#finance` Discord widget. Optional `p_limit` (`1` to `50`, default `10`) controls how many items appear in `recent`. Migrations (`20261204100000_fund_ledger.sql`, `20261204130000_coupon_pct_and_dedicated_fund.sql`, `20261204160000_auto_fund_and_backfill.sql`) and local PG17 tests are written. Real SePay inflows arriving through `record_payment` also sync directly into `public.bank_transactions` (belt-and-suspenders, never including preview `source = 'test'` rows), and `no_code` inflows auto-file to the fund when no ticket hold is open or expired within the last 2 hours.

```json
{
  "preview": true,
  "accountLabel": "Quỹ sự kiện",
  "currency": "VND",
  "balanceVnd": 4000000,
  "totalInVnd": 4500000,
  "totalOutVnd": 500000,
  "targetVnd": 34000000,
  "txCount": 3,
  "lastSyncedAt": "2026-12-04T08:45:00+00:00",
  "latestTx": {
    "id": "92710",
    "direction": "in",
    "amountVnd": 2000000,
    "note": "Gop quy BTC",
    "category": "fund",
    "bankTime": "2026-12-04T08:40:00+00:00"
  },
  "recent": [
    {
      "id": "92710",
      "direction": "in",
      "amountVnd": 2000000,
      "note": "Gop quy BTC",
      "category": "fund",
      "bankTime": "2026-12-04T08:40:00+00:00"
    }
  ]
}
```

- `accountLabel` and `targetVnd` come from `public.settings` (`fund_account_label`, `fund_target_vnd`). Default `fund_account_label` is `"Quỹ sự kiện"` so `#finance` exposes no bank account details.
- `balanceVnd` is the project fund balance (`totalInVnd - totalOutVnd`) across included project movements only — **never** SePay's raw `accumulated` bank balance. Raw `accumulated_vnd` is kept in `public.bank_transactions` for admin reconciliation only.
- `txCount`, `totalInVnd`, `totalOutVnd`, `latestTx`, and `recent` include only `category in ('fund', 'ticket', 'expense', 'other')` (`latestTx` is `null` and `recent` is `[]` when empty). `id` is SePay's transaction ID (`sepay_id`).
- `lastSyncedAt` is the latest successful SePay pull (`sepay_last_ok_at`) or newest included transaction's `received_at` (`null` before first sync). Failed pulls and `personal_ignored` transfers never advance `lastSyncedAt`.
- **Classification & privacy (`public.bank_transactions`):** Every raw SePay movement (`amount_in`, `amount_out`, `accumulated`) is recorded once by `sepay_id` via `record_bank_tx` (`service_role` only) and tagged with `category` (`fund`, `ticket`, `expense`, `other`, or `personal_ignored`). `public.bank_transactions` has RLS enabled and no direct client reads.
  - **Dedicated project account mode (`settings.fund_dedicated_account = true`, the default per Dex's 4 Dec confirmation that the linked account is Kodomare-only):**
    1. Incoming transfers matched to a ticket order (immediately or via `resolve_payment(..., 'attach', ...)`) auto-tag `ticket`; unless an admin sets `displayNote`, `fund_status()` masks the raw bank memo to `"Ticket <orderCode>"`.
    2. All other `in` movements auto-tag `fund`, and `out` movements auto-tag `expense`.
  - **Shared/personal account fallback (`settings.fund_dedicated_account = false`):** Only ticket-matched transfers and explicit project markers (`YRSK`, `KODOMARE`, `QUY BTC` / `QUỸ BTC`, `CHI BTC`) auto-include; every other movement defaults to `personal_ignored` until an admin promotes it.
  - **Admin review RPCs (drafted locally, `admin` only):** `staff_bank_transactions(p_category, p_only_unreviewed)` inspects raw movements (including `personal_ignored` and `accumulatedVnd`), and `classify_bank_tx(p_tx_id, p_category, p_note, p_display_note)` promotes, hides (e.g. accidental non-project transfer), or tidies a movement's display note with a `staff_log` audit entry; duplicate SePay polls/webhooks never overwrite a manual classification.

## Teaser, Survey Wave 2 & Tracking Links

Migration (`20261204120000_teaser_survey_links.sql`) and local PG17 tests are written; **drafted locally (not yet deployed to hosted Supabase)**. All four new tables (`tracking_links`, `tracking_events`, `survey_responses`, `coupons`) have RLS enabled with zero direct client table access; every read and write goes through the RPCs below. Staff role `marketing` (alongside `admin`) can manage links and view survey summaries, and cannot access door check-in, stats/fund, or admin order/payment calls.

### `record_link_event(p_code, p_visitor_id, p_event_type)` — drafted — everyone (`anon`, `authenticated`)

Records a unique visitor event for `/p/<code>`.

- `p_visitor_id`: opaque client-generated ID, 8 to 128 characters.
- `p_event_type`: `visit`, `survey_start`, `survey_complete`, or `signup`.
- Deduplicated on `(link_code, visitor_id, event_type)` so page refreshes never inflate unique human counts.
- Unknown `p_code` returns `{ "recorded": false }` quietly (no error or link enumeration).
- Known `p_code` returns `{ "recorded": true, "targetPath": "/" }`. If logged in, also records `profiles.first_source` (once) and `profiles.last_source` (latest).

### `submit_survey(p_answers, p_visitor_id, p_link_code, p_survey_version, p_referrer_code, p_telemetry)` — drafted — everyone (`anon`, `authenticated`)

Submits Survey Wave 2 (`p_survey_version` defaults to `'wave2'`). `p_answers` must be a non-empty JSON object; `p_link_code`, `p_referrer_code` (from `/r/<code>`), and `p_telemetry` are optional (unknown codes are ignored quietly so submission never fails; non-object `p_telemetry` returns `400 bad_request`).

- **Telemetry & quality tagging (`20261206010000_survey_quality_and_antifarm.sql`):** Optionally accepts `p_telemetry = { durationMs, questionMs, fastCount, nudgeShownCount }`, hashes the caller IP via salted SHA-256 (`cf-connecting-ip` → `x-real-ip` → first `x-forwarded-for`, never storing raw IPs), and evaluates 7 deterministic flags: `duplicate_device`, `too_fast`, `all_options_mash`, `straight_line` (fast `<22s` only), `budget_mismatch`, `gibberish_text`, and `ip_burst` (allows 2 normal-speed friends on shared Wi-Fi; flags 3rd+ or fast/flagged 2nd).
- **Logged in:** upserts the account's response for `(survey_version, user_id)`, records `survey_complete` + `signup` link events when `p_link_code` is valid (and matching `referral_events` when `p_referrer_code` is valid), issues (or returns) the account's strictly **account-bound** Wave 2 discount (`10%` base, `shareable = false`, `maxUses = 1`), ensures their 7-char `referralCode`, credits a valid referrer (`+5%`, capped at `25%`, anti-self/anti-duplicate AND same-device self-farming blocked across `survey_responses`, `tracking_events`, and `referral_events`), and answers `{ "responseId": 12, "coupon": Coupon, "reward": SurveyReward }`.
- **Anonymous (`anon`):** inserts response with `user_id = null` (storing `referrer_code` for post-signup rescue), records `survey_complete` in `tracking_events` / `referral_events` when valid, and answers `{ "responseId": 12, "coupon": null, "reward": null }`.

```json
Coupon = {
  "code": "W2-K7M9X2",
  "source": "wave2_survey",
  "discountVnd": null,
  "discountPct": 10,
  "shareable": false,
  "maxUses": 1,
  "usesCount": 0,
  "status": "active",
  "createdAt": "2026-12-04T10:00:00+00:00"
}
```

```json
SurveyReward = {
  "completed": true,
  "discountPct": 15,
  "basePct": 10,
  "bonusPerReferralPct": 5,
  "maxPct": 25,
  "referralCount": 1,
  "maxReferrals": 3,
  "referralCode": "k8m4x9a",
  "couponStatus": "active"
}
```

Wave 2 survey discounts (`source = "wave2_survey"`) are strictly **account-bound** (`shareable = false`, `maxUses = 1`, `discountPct` starting at `10%`) and climb automatically via viral referrals (`+5%` per unique referred account who completes Wave 2, up to `25%` max — migration `20261205010000_survey_referrals_and_account_discount.sql`).

### `claim_survey_coupon(p_response_id, p_visitor_id)` — drafted — logged in

Post-signup reward rescue: attaches an anonymous survey response matching `(id, visitor_id, user_id is null)` to the caller's account, re-evaluates quality flags in place (never self-flagging `duplicate_device` and preserving any manual staff `qualityOverride`), upgrades matching `tracking_events` / `referral_events` + records `signup` + updates `profiles` attribution, ensures their `referralCode`, credits any stored `referrer_code` (subject to same-device anti-farming checks while preserving legitimate anonymous-to-login rescue), and issues the account's Wave 2 discount (`unique (user_id, source)`). Answers `{ "responseId": 12, "coupon": Coupon, "reward": SurveyReward }`. Errors: `not_found` (404), `not_allowed` (403 if owned by another account).

### `my_survey_reward()` — drafted — logged in

Returns the caller's live `SurveyReward` snapshot (when not yet completed: `completed: false, discountPct: 0, referralCount: 0, referralCode: null, couponStatus: null`).

### `my_coupons()` — drafted — logged in

Lists coupons owned by the logged-in account, newest first: `{ "coupons": [ Coupon ] }`.

### `record_referral_event(p_code, p_visitor_id, p_event_type)` — drafted — everyone (`anon`, `authenticated`)

Records a unique visitor funnel event for a fan's personal `/r/<code>` referral link (migration `20261206000000_referral_funnel_tracking.sql`, kept 100% separate from `/p/<code>` marketing `tracking_events` and `profiles.{first_source, last_source}`).

- `p_visitor_id`: opaque client-generated ID, 8 to 128 characters.
- `p_event_type`: `visit`, `survey_start`, `survey_complete`, or `signup`.
- Deduplicated on `(referral_code, visitor_id, event_type)` (plus per-user dedupe for `survey_complete`/`signup` across devices).
- Unknown `p_code` or self-click (`auth.uid() = referrer_user_id`) returns `{ "recorded": false }` quietly; valid events return `{ "recorded": true }`.

### `staff_referral_stats(p_limit)` — drafted — marketing, admin

Staff-only `/r/<code>` referral funnel totals and per-referrer leaderboard (`p_limit` clamped `1..500`, default `100`). `totals.ticketsSold` and `totals.revenueVnd` deduplicate valid tickets across all referred buyers; `referrers` is ordered by `visits desc, creditedReferrals desc, lastActivityAt desc nulls last, referralCode asc`.

```json
{
  "totals": {
    "activeReferrers": 18,
    "sharersWithClicks": 9,
    "visits": 74,
    "surveyStarts": 36,
    "signups": 21,
    "surveyCompletedAuth": 21,
    "surveyCompletedAnon": 6,
    "creditedReferrals": 19,
    "conversionPct": 36.5,
    "ticketsSold": 5,
    "revenueVnd": 1150000
  },
  "referrers": [
    {
      "userId": "uuid",
      "email": "fan@example.com",
      "name": "Nguyen A",
      "referralCode": "k8m4x9a",
      "discountPct": 25,
      "creditedReferrals": 3,
      "metrics": {
        "visits": 14,
        "surveyStarts": 9,
        "surveyCompletedAuth": 4,
        "surveyCompletedAnon": 1,
        "signups": 4,
        "conversionPct": 35.7,
        "ticketsSold": 2,
        "revenueVnd": 550000
      },
      "lastActivityAt": "2026-12-06T08:40:00+00:00"
    }
  ]
}
```

### `staff_list_links(p_include_archived)` — drafted — marketing, admin

Lists tracking links ordered newest first (`seq desc`), hiding archived links unless `p_include_archived` is `true`. Joins `orders.source = link.code` for paid `ticketsSold` and `revenueVnd`.

```json
{
  "links": [
    {
      "code": "k7m9x2",
      "seq": 1,
      "postUrl": "https://www.facebook.com/...",
      "platform": "facebook",
      "label": "VNRock pinned post",
      "targetPath": "/",
      "claimedBy": { "id": "uuid", "name": "Kylain" },
      "claimedAt": "2026-12-04T10:00:00+00:00",
      "archived": false,
      "createdAt": "2026-12-04T09:50:00+00:00",
      "metrics": {
        "visits": 120,
        "surveyStarts": 48,
        "surveyCompletedAuth": 25,
        "surveyCompletedAnon": 15,
        "signups": 25,
        "conversionPct": 33.3,
        "ticketsSold": 4,
        "revenueVnd": 800000
      }
    }
  ]
}
```

### `staff_create_link(p_custom_code, p_label, p_target_path)` — drafted — marketing, admin

Creates a tracking link and answers `{ "link": LinkRow }`. When `p_custom_code` is null/blank, generates an opaque 6-char lowercase code from `abcdefghjkmnpqrstuvwxyz23456789` (excluding `0/o/1/l/i`). Custom slugs must match `^[a-z0-9][a-z0-9_-]{2,31}$` (`409 code_taken` if already used). `p_target_path` defaults to `'/'` and must start with a single `'/'`.

### `staff_claim_link(p_code)` — drafted — marketing, admin

Atomically claims an unclaimed link (`claimed_by = auth.uid(), claimed_at = now()`). Re-claiming your own link succeeds idempotently. If already claimed by someone else, fails with `409 already_claimed` and hint `{ "claimedBy": { "id", "name" } }`. Answers `{ "link": LinkRow }`.

### `staff_update_link(p_code, p_post_url, p_label, p_platform, p_archived)` — drafted — marketing, admin

Partial update: `null` leaves a field unchanged; an empty string on `p_post_url` or `p_label` clears it to `null`. When `p_post_url` is set and `p_platform` is `null`, `platform` is auto-detected from the URL (`facebook`, `tiktok`, `instagram`, `threads`, `youtube`, `discord`, or `other`; `flyer` can be set explicitly). Answers `{ "link": LinkRow }`.

### `staff_survey_summary(p_survey_version, p_quality)` — drafted — marketing, admin

Roll-up of Survey Wave 2 responses (`p_survey_version` defaults to `'wave2'`, `p_quality` defaults to `'clean'` and accepts `'clean'`, `'all'`, or `'flagged'`; invalid values fail with `400 bad_request`). Effective quality per row is `coalesce(quality_override, quality_status)`. `qualityCounts` always reflects all responses of `p_survey_version`, while `totalResponses`, `signedUpResponses`, `anonymousResponses`, `byDay`, and `recent` (up to **500** newest rows) reflect `p_quality` without exposing emails, user IDs, visitor IDs, or IP hashes (`ipClusterCount` and `deviceResponseCount` count across all responses of `p_survey_version`).

```json
{
  "version": "wave2",
  "qualityFilter": "clean",
  "qualityCounts": {
    "total": 44,
    "clean": 40,
    "flagged": 4,
    "byFlag": {
      "duplicate_device": 1,
      "ip_burst": 1,
      "too_fast": 2,
      "all_options_mash": 0,
      "straight_line": 1,
      "budget_mismatch": 0,
      "gibberish_text": 0
    }
  },
  "totalResponses": 40,
  "signedUpResponses": 25,
  "anonymousResponses": 15,
  "couponsIssued": 25,
  "byDay": [ { "date": "2026-12-04", "auth": 25, "anon": 15 } ],
  "recent": [
    {
      "id": 12,
      "signedUp": true,
      "linkCode": "k7m9x2",
      "answers": { "...": "..." },
      "createdAt": "...",
      "durationMs": 32000,
      "fastQuestionCount": 0,
      "nudgeShownCount": 0,
      "qualityStatus": "clean",
      "qualityAutoStatus": "clean",
      "qualityOverride": null,
      "qualityFlags": [],
      "ipClusterCount": 1,
      "deviceResponseCount": 1
    }
  ]
}
```

### `staff_set_survey_quality(p_response_id, p_override)` — drafted — marketing, admin

Sets or clears a manual quality override for one `survey_responses` row (`p_override` ∈ `'clean'`, `'flagged'`, or `null` to revert to `qualityAutoStatus`), writes a `set_survey_quality` audit entry to `staff_log`, and answers:

```json
{
  "id": 12,
  "qualityStatus": "clean",
  "qualityAutoStatus": "flagged",
  "qualityOverride": "clean",
  "qualityFlags": ["too_fast"]
}
```

Errors: `bad_request` (400), `not_found` (404), `not_allowed` (403).

## Admin Accounts, Ticket Controls & Emergency Banner

Migrations (`20261204150000_admin_accounts_and_tickets.sql` + `20261204151000_emergency_banner.sql`) and local PG17 tests are written; **drafted locally (not yet deployed to hosted Supabase)**. Every RPC below is strictly **`admin` only** (`authenticated` grant, `private.require_role(array['admin'])`, zero `anon` access) and logs every mutation to `public.staff_log`.

### `staff_list_accounts(p_q, p_role, p_limit)` — drafted — admin

Searches and filters all accounts (`auth.users` + `profiles` + `staff` + orders/tickets + active coupons + Wave 2 survey). `p_q` matches email, name, phone, order code, or ticket code (case-insensitive substring). `p_role` filters by `buyer`, `marketing`, `door`, `admin`, or `stats`. `p_limit` is clamped `1..500` (default `100`). Ordered newest `createdAt desc`.

```json
{
  "total": 42,
  "accounts": [
    {
      "id": "uuid",
      "email": "user@example.com",
      "name": "Nguyen A",
      "phone": "0912345678",
      "role": "buyer",
      "providers": ["google"],
      "firstSource": "k7m9x2",
      "lastSource": "k7m9x2",
      "referralCode": "k8m4x9a",
      "referralCount": 1,
      "referralMetrics": {
        "visits": 14,
        "surveyStarts": 9,
        "surveyCompletedAuth": 4,
        "surveyCompletedAnon": 1,
        "signups": 4,
        "conversionPct": 35.7,
        "ticketsSold": 2,
        "revenueVnd": 550000
      },
      "createdAt": "...",
      "lastSignInAt": "...",
      "surveyCompleted": true,
      "activeCoupons": 1,
      "ticketsValid": 2,
      "ticketsHeld": 0,
      "totalPaidVnd": 400000
    }
  ]
}
```

### `staff_account_detail(p_user_id)` — drafted — admin

Full detail for one account (`404 not_found` if absent). Answers `{ "account": AccountSummary, "orders": [ Order ], "tickets": [ AdminTicket ], "coupons": [ Coupon ], "survey": SurveySummary | null }`.

```json
AdminTicket = {
  "id": 31, "code": "K7Q2M9XD4HJ3PA8T", "orderCode": "YT482913", "orderStatus": "paid",
  "seatId": "A12", "level": "downstairs", "row": "A", "number": 12,
  "tierId": "standard", "tierName": { "vi": "Standard", "en": "Standard" }, "vip": false,
  "priceVnd": 200000, "holderName": "Nguyen A", "status": "valid", "checkedInAt": null
}
```

### `staff_update_account(p_user_id, p_name, p_phone, p_role)` — drafted — admin

Partial profile/role update. `null` leaves a field unchanged; an empty string on `p_name` or `p_phone` clears that column to `null`. `p_role = 'buyer'` removes the user from `public.staff`; `'marketing' | 'door' | 'admin' | 'stats'` upserts `public.staff`. Refuses self-demotion with `409 cannot_demote_self`. Audits `'update_account'` in `public.staff_log`. Answers `{ "account": AccountSummary }`.

### `staff_grant_ticket(p_user_id, p_tier_id, p_seat_id, p_holder_name, p_price_vnd, p_reason)` — drafted — admin

Grants one paid ticket strictly from live `public.tiers` and `public.seats` under the booking advisory lock (`409 tier_sold_out`, `409 seat_blocked`, `409 seat_taken`). `p_price_vnd` defaults to the tier's current live price (`0` allowed for comps/guests); `p_reason` defaults to `'grant'` (`orders.source = 'staff:' || reason`). Syncs `seats.state = 'sold'` and audits `'grant_ticket'` in `public.staff_log`. Answers `{ "order": Order, "ticket": AdminTicket }`.

### `staff_update_ticket(p_ticket_id, p_holder_name, p_seat_id, p_tier_id)` — drafted — admin

Edits a live ticket's holder name, seat (freeing the old seat and marking the new seat taken via trigger), or live tier (checking tier cap). Refuses cancelled/released tickets (`409 order_not_held`) and scanned tickets (`409 checked_in`). Audits `'update_ticket'` in `public.staff_log`. Answers `{ "ticket": AdminTicket }`.

### `staff_revoke_ticket(p_ticket_id, p_reason)` — drafted — admin

Revokes a live ticket (`p_reason` required, `409 already_cancelled` if already cancelled/released): sets `tickets.status = 'cancelled'` (so `check_in` returns `invalid`), frees the seat, and cancels the parent order if no live tickets remain. Audits `'revoke_ticket'` in `public.staff_log`. Answers `{ "ticket": AdminTicket, "order": Order }`.

### `staff_manage_coupon(p_action, p_user_id, p_coupon_code, p_discount_pct, p_discount_vnd, p_max_uses, p_reason)` — drafted — admin

- `p_action = 'grant'`: requires `p_user_id`; creates a unique shareable `'ST-'` + 6-char coupon (`source = 'staff:' || code`, `maxUses` default `2`).
- `p_action = 'update'`: requires `p_coupon_code`; updates non-null `discountPct` (1–100), `discountVnd`, and/or `maxUses`.
- `p_action = 'revoke'`: requires `p_coupon_code`; sets `status = 'revoked'`.

Audits `'manage_coupon'` in `public.staff_log`. Answers `{ "coupon": Coupon }`.

### `staff_set_banner(p_enabled, p_level, p_message_vi, p_message_en)` — drafted — admin

Controls the site-wide emergency banner returned by `site_banner()`. `p_level` is `'warning'` or `'critical'`. `null` on `p_message_vi` / `p_message_en` preserves existing draft text when toggling on/off. Enabling (`p_enabled = true`) requires at least one non-empty message (`400 bad_request`, `field: "message"`). Audits `'set_banner'` in `public.staff_log` and answers the updated `SiteBanner` JSON.

### `staff_reset_survey(p_user_id, p_reason, p_revoke_coupon, p_clear_earned_referrals, p_survey_version)` — drafted — admin

Resets an account's survey submission so it can cleanly re-take the survey while keeping 1-per-account enforcement by default (migration `20261205020000_staff_reset_survey.sql`, updated in `20261206000000_referral_funnel_tracking.sql`). Defaults: `p_revoke_coupon = true` (deletes unused `uses_count = 0` coupon so re-taking mints a fresh one; revokes used `uses_count > 0` coupons to preserve history), `p_clear_earned_referrals = false`, `p_survey_version = 'wave2'`. Removes any incoming referral row and that user's `survey_complete` row from `referral_events`, then recomputes the referrer's live discount (`recompute_survey_discount` steps back down accurately); when `p_clear_earned_referrals = true`, also clears the account's earned outgoing referrals and recomputes their discount. Audits `'reset_survey'` in `public.staff_log`.

```json
{
  "ok": true,
  "responsesDeleted": 1,
  "couponCleared": true,
  "incomingReferralCleared": true,
  "earnedReferralsCleared": 0,
  "account": AccountSummary
}
```

## SePay

### `sepay-webhook` — built, not switched on

`POST https://mcrpmomjdmwayjolelni.supabase.co/functions/v1/sepay-webhook`. For SePay only. Checks the signature, saves incoming ticket payments once by SePay's id (and, in the drafted fund-ledger update, also records both `in` and `out` movements + `accumulated` via `record_bank_tx`), answers `{ "success": true }`. Answers `503` until its key exists. Switching it on means registering it in SePay, which waits for Dex (steps in `deploy/sepay.md`).

### `sepay-pull` — built

`POST https://mcrpmomjdmwayjolelni.supabase.co/functions/v1/sepay-pull`. Reads SePay's payment list and records new incoming transfers (and, in the drafted fund-ledger update, also records `amount_in`, `amount_out`, and `accumulated` via `record_bank_tx`). **Only the database calls it**: every 5 minutes on a schedule, and through `request_payment_check()`. Each call carries a secret the database made and keeps itself; anyone else gets `401`. At most one real check every 5 seconds overall. Answers `{ "ok": true, "fresh": 1, "freshBankTx": 1 }`, `{ "ok": true, "skipped": true }` or `{ "ok": false, "error": "..." }`; `503` until the SePay token is stored in the project.

## Planned

| Call | Job | What |
|---|---|---|
| `place_order` gains a code | 9 | A discount, free-item or early-access code. One per order |
| `my_invite()`, invite rewards | 9 | Your own invite code and what you have earned |
| `seat_neighbours(p_ticket_id)` | 9 | "Sit next to me": a seat and the free seats beside it, by link |
| `place_order` gains merch | 10 | Items to collect at the show, on the same bill |
| `remind_me(...)` | 10 | "Nhắc tôi" sign-ups before a drop |
| `progress()` gains marks | 10 | The reward marks on the seats-sold bar |
| staff seat calls | 11 | Clear, block, unblock a seat |
| tier editing | 11 | Tiers, price steps, drop times |
| `staff_log()` | 11 | Every staff action |
| `door_ticket_list()` | 11 | The ticket list the scan page keeps for when the signal drops |
