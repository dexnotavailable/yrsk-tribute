# SePay

Can we detect ticket payments through SePay, and what is left to do? Checked in the event's SePay account and in SePay's docs on 1 Dec 2026.

## The short answer

**Yes, and it works today.** The API token is stored, and our check script read the payment list from SePay. It found the one 2,000đ test transfer that arrived this morning, which proves a bank account is already linked and SePay is watching it. Asking SePay for that list every few seconds while an order waits is enough to detect payments, with no domain needed.

What is left is mostly Dex's:

1. **The plan is Free: 50 transactions a month.** Ticket sales need a paid plan.
2. **The linked bank account is in one person's name**, not a project account. The spec says we need the project's own account. Dex to confirm which account tickets are paid into.
3. **SePay calling us the moment money lands (the webhook)** needs an address that does not change. That comes with the domain.

## What the account has today

> **Update 26 Dec 2026 (switched to MBBank):** VPBank personal Open Banking API on SePay only syncs incoming transfers (`Tiền vào`) and omits outflows (`Tiền ra`) and running balance (`accumulated`), which left show expenses missing from `/staff/finance` and the `#finance` ledger. On 26 Dec 2026, `dwmaanx` linked a dedicated personal **MBBank** account inside this **same SePay account** and confirmed 2-way (`+IN` and `-OUT`) sync works live. Because `sepay-pull` uses the existing account-wide `SEPAY_API_TOKEN`, no new API token is needed; disconnect the old VPBank `...2003` link in SePay after moving the fund balance so personal VPBank transfers stop entering `kodomare.com`. Real MBBank account digits are shared privately with Dex (never committed here). See `REQ-024`.

| Thing | What is there |
|---|---|
| Plan | **Free.** 50 transactions a month, 1 used. Started 1 Dec 2026, no end date, active |
| Bank account | One. **VPBank, ending 2003**, connected through the bank's own API ("Đã kết nối API"). Held in an individual's name (initials L.T.D., the same name as the SePay login), labelled "dwmaanx". Not a company or project name |
| Transactions | One: +2,000đ in, 1 Dec 2026 09:58 |
| API access | Available on the Free plan |
| API tokens | One: `yrsk-tribute-server`, made today by this job |
| Webhooks | None |
| Payment code detection | **On.** One pattern, the default: `DH` then 3 to 10 digits, for example `DH1234` |
| Sub-accounts (virtual accounts) | Switched on, none in use |
| Data kept for | 6 months (the default) |
| Test Mode | Available (switch in the left menu), **off** |

## What is set up now

- **API token** `yrsk-tribute-server`, active, stored as `wincred://yrsk-tribute-sepay-api`. It went from SePay's own copy button to the clipboard to Credential Manager. Nobody read it, it never entered an agent's context, and the clipboard was wiped afterwards. Windows clipboard history is off on this PC.
- **`deploy/secrets/store-secret-from-clipboard.ps1`** stores whatever a website's copy button put on the clipboard, then clears it.
- **`server/tools/sepay-check.ps1`** proves the token works. It prints the number of transactions and the newest one's date and amount, and nothing else.

```powershell
powershell.exe -NoProfile -File server\tools\sepay-check.ps1
```

Result on 1 Dec 2026: 1 transaction, newest `2026-12-01 09:58:00`, 2,000đ in. A wrong token gives `httpStatus 401`; a missing one says so. Both exit with code 1.

Nothing else in the account was changed. No webhook was registered.

## Live check through Supabase, 2 Dec 2026

After Dex stored the token in the project's Edge Function secrets, the hosted `sepay-pull` was checked against the real account. Read-only throughout; no money moved and nothing in SePay was changed.

- **The schedule runs by itself.** Every 5 minutes the database calls `sepay-pull` with its own secret; every run in the 40 minutes looked at answered 200 with no error. A pull started by hand through the same route did too.
- **A real transfer went all the way into the database.** One incoming transfer of 858.000đ (1 Dec, 18:42 Vietnam time) was read from SePay's list, saved once under its SePay id, and, having no order code in its note, put in the staff queue as `no_code` without issuing anything. That is the treasurer's own money: as expected with a personal account, personal transfers reach the staff queue, where admins can read the note.
- **Strangers are refused.** A call without the database's secret, or with a wrong one, gets 401 and does not reach SePay or use up the 5-second slot.
- **Pulling does not use up the plan.** The plan counts bank transactions on the account; pulls are API calls.
- **Not yet proven live:** a real transfer carrying an order code being matched to an order automatically. That needs a real test transfer, which waits for Dex's yes. The matching itself is proven by the tests with SePay-shaped data, and on the project by `test_pay`, which goes through the same matching.

## What Dex has to do, in order

1. **Updated 26 Dec 2026 (`REQ-024`, `NEEDS DEX`): Switched fund & ticket account from VPBank `...2003` to MBBank (`bank_code = 'MB'`).** Dex to update `public.settings` on live Supabase (`bank_name = 'MBBank'`, `bank_code = 'MB'`, `bank_account`, `bank_account_name` from `dwmaanx`'s private message) so VietQR (`https://vietqr.app/img?acc=...&bank=MB...`) points to MBBank. Keeping the old VPBank disconnected on SePay prevents personal transfers from hitting `sepay-pull`, and duplicate/internal transfer rows can be marked `personal_ignored` in `/staff/finance`. *(Historical note from 1 Dec 2026: originally set up on VPBank `...2003` before hitting VPBank personal API's inflow-only limit.)*
2. **Choose a paid plan before sales open**, under *Cấu hình Công ty → Gói dịch vụ → Đổi gói*. Prices on sepay.vn/bang-gia.html on 1 Dec 2026, monthly:

   | Transactions a month | Price a month |
   |---|---|
   | 50 | Free |
   | 180 | 120,000đ |
   | 350 | 220,000đ |
   | 600 | 368,000đ |
   | 1,000 | 589,000đ |

   Paying yearly is up to 20% cheaper, per the same page. Going over the allowance does not stop anything; SePay bills the extra transactions at the plan's price per transaction at the end of the cycle. The page does not say what that price is on the Free plan. For scale: if every order were a single seat, a full 400-seat hall would be about 400 payments, spread over the months tickets are on sale.
3. **Register the webhook** below when you are ready. It no longer waits for the domain: it goes to the Supabase project's hosted function, whose address never changes. Registering it changes the SePay account, so it is yours to say yes to.

## How payment detection will work

The buyer's transfer note carries a short order code. SePay reads the code out of the note and passes it to us in a field called `code`. We match the code and the amount to the order, then issue the tickets. There are two ways the payment reaches us, and the server uses both.

### The order code

SePay finds codes by a pattern set under *Cấu hình chung → Cấu trúc mã thanh toán*: a prefix of 2 to 5 letters, then 1 to 30 characters that are either digits only or letters and digits. Today's pattern is the default, `DH` then 3 to 10 digits. If nothing in the note matches, `code` is `null`.

**Settled by the server (1 Dec 2026): `YT` then exactly 6 digits, for example `YT482913`.** The server finds the code in the transfer note itself, so it works without changing SePay. Adding the same pattern under *Cấu trúc mã thanh toán* is optional: it would only fill SePay's `code` field, which the server also reads. Not changed today.

### Way 1: SePay calls us (the webhook)

SePay sends an HTTP POST to our server for every matching transaction. Not registered yet. The address is the Supabase project's hosted function, which never changes, so it can be registered whenever Dex agrees.

**Exactly what to enter** (*Tích hợp WebHooks → Tạo webhook*, four steps):

| Step | Field | Value |
|---|---|---|
| Basic | Name | `yrsk-tribute-payments` |
| Basic | URL | `https://mcrpmomjdmwayjolelni.supabase.co/functions/v1/sepay-webhook` (the hosted function answers there already, with 503 until its key is set) |
| Basic | Transaction type | Tất cả (in & out) - `bankTxFromWebhook` logs both fund inflows and expenses realtime while `fromWebhook` safely ignores `out` for ticket matching |
| Basic | Data format | JSON |
| Basic | Retry when our server returns an error | On |
| Account and filter | Bank account | Only the new MBBank ticket/fund account |
| Account and filter | Used to confirm payments | On |
| Account and filter | Only send when there is a payment code | **Off**, so payments with a wrong or missing note still reach us and land in the staff queue |
| Security | Method | HMAC-SHA256. Press *Tạo khoá ngẫu nhiên*, then SePay's copy button, and paste it into the Supabase dashboard under Edge Functions → Secrets as `SEPAY_WEBHOOK_KEY`. SePay shows the key in full only once |
| Alerts | Alert on repeated failures | On, to the team Discord. SePay offers Telegram, Slack and Discord |

Then press *Gửi thử* (send test) on the webhook page to send a sample.

**What SePay sends** (JSON body):

| Field | What it is |
|---|---|
| `id` | SePay's transaction ID. Never changes across retries and resends. **This is the duplicate check** |
| `gateway` | Bank name, for example `Vietcombank` |
| `transactionDate` | `YYYY-MM-DD HH:mm:ss`, Vietnam time |
| `accountNumber` | The receiving bank account |
| `subAccount` | Virtual account, or `""` |
| `code` | The payment code found in the note, or `null` |
| `content` | The transfer note exactly as the bank sent it |
| `transferType` | `in` or `out` |
| `description` | The bank's full description. Can be empty |
| `transferAmount` | Amount in đồng, whole number, always positive |
| `accumulated` | Balance after the transfer. `0` if the bank does not report it |
| `referenceCode` | The bank's reference. Can be empty |

**How our server must answer:**

- Check `X-SePay-Timestamp` (Unix seconds) is within 5 minutes of now.
- Check `X-SePay-Signature` equals `sha256=` followed by the hex HMAC-SHA256 of `{timestamp}.{raw body}`, keyed with the webhook secret. Use the raw bytes of the body, not re-encoded JSON.
- Save the payment with `id` as a unique key, so a second copy is ignored.
- Answer **HTTP 200 or 201 with the body `{"success": true}` within 30 seconds**, and do the matching afterwards. Anything else counts as failed, including 200 with a different body.

**Retries:** SePay retries only when it cannot reach us or we time out (or, with the retry option on, when we answer outside 200–299). Up to 7 retries, 1, 1, 2, 3, 5, 8 and 13 minutes apart, about 33 minutes in all. After that it gives up, and the payment has to be resent by hand from SePay's webhook log or caught by Way 2. A 200 without `{"success": true}` is marked failed and not retried.

SePay sends from these addresses, if we ever want to allow only them: 172.236.138.20, 172.233.83.68, 171.244.35.2, 151.158.108.68, 151.158.109.79, 103.255.238.139, 45.57.137.67, and IPv6 2400:8905::2000:8cff:fe98:45cd, 2600:3c15::2000:8aff:fedd:874b. Behind the Cloudflare Tunnel the caller's address arrives in the `CF-Connecting-IP` header, not as the connection's address.

### Way 2: we ask SePay (the catch-up job)

The `sepay-pull` hosted function pulls the payment list every 5 minutes on a schedule, and whenever a pay page nudges it while an order waits (through the database function `request_payment_check()`, at most once every 5 seconds overall). Only the database can call `sepay-pull`: each call carries a shared secret that the database made itself and keeps in its private schema; nobody copies it anywhere, and any other caller gets 401 before SePay is asked anything (added 1 Dec 2026 at the coordinator's suggestion). This catches anything the webhook missed, and it is the only way until the webhook is registered. It needs the token in the project's Edge Function secrets as `SEPAY_API_TOKEN`.

- **Address:** `GET https://my.sepay.vn/userapi/transactions/list`
- **Header:** `Authorization: Bearer <token>`, token from `wincred://yrsk-tribute-sepay-api`
- **Filters** (query string):

  | Filter | Meaning |
  |---|---|
  | `since_id` | Transactions with ID at or above this. Use the last ID we saw |
  | `transaction_date_min`, `transaction_date_max` | Created on or after / on or before |
  | `account_number` | One bank account |
  | `amount_in`, `amount_out` | Exact amount |
  | `reference_number` | The bank's reference |
  | `limit` | Up to 5000, default 5000 |

- **Each transaction has:** `id`, `bank_brand_name`, `account_number`, `transaction_date`, `amount_in`, `amount_out`, `accumulated`, `transaction_content`, `reference_number`, `code`, `sub_account`, `bank_account_id`. Amounts and `id` come back as text (`"2000.00"`), unlike the webhook's numbers.
- **Also there:** `GET .../transactions/details/{id}` for one transaction, `GET .../transactions/count` for a count.
- **Speed limit:** 2 calls a second per IP address. Over that, SePay answers 429 with a header `x-sepay-userapi-retry-after` giving the seconds to wait. One server polling every few seconds stays well inside it.

Both ways carry the same SePay transaction ID, so one payments table with a unique ID covers both. To be confirmed on the first real webhook.

### The bank QR on the pay page

SePay's image address:

```
https://vietqr.app/img?acc=<account>&bank=<bank>&amount=<đồng>&des=<order code>&template=compact
```

- `acc` and `bank` are required. `bank` takes a code, BIN, short name or alias from SePay's bank list, for example `VCB`, `970436` or `Vietcombank`.
- `des` is the transfer note: up to 94 characters, accents and special characters stripped.
- `template` is empty, `compact`, `qronly` or `standee`. `download=true` makes the browser save the image, which suits the "save QR image" button.

### Testing without moving money

- **Test Mode** (the switch in SePay's left menu, off today) is a separate copy of the account with its own tokens, bank accounts and webhooks. Under *Giao dịch* it has a *Mô phỏng giao dịch* button that makes fake transactions and fires the Test Mode webhooks. There is also an API for fake transactions, on the sandbox only: `https://userapi-sandbox.sepay.vn/v2`.
- Our live token does not work in Test Mode, and a Test Mode token does not work on the live API.
- The SePay CLI (`sepay webhook listen`) forwards webhooks to a local machine and makes fake transactions, on the sandbox only. Install guide: developer.sepay.vn/vi/agents/cli/cai-dat.

## Open risks

- **The monthly limit.** 50 on Free, and the test transfer used one. Every transaction on the linked account counts, which is another reason for a dedicated account. The docs read here do not say whether outgoing transfers count too.
- **The token can do more than read.** SePay tokens have no permission levels. Ours also works on API v2 and can create or cancel orders and virtual accounts. It lives only in Credential Manager. If it leaks: delete it under *API Access*, make a new one, and run the clipboard helper again.
- **A personal bank account.** Ticket money mixed with someone's everyday money is hard to account for, and that person sees every buyer's name and transfer.
- **No webhook until the domain.** Until then, detection relies on polling alone. That is fine for testing, but the page notices a payment a few seconds later than it would with the webhook.
- **SePay keeps transactions for 6 months.** That is plenty for the catch-up job, which looks back minutes.
- **Times have no time zone.** `transactionDate` and `transaction_date` are Vietnam time (UTC+7) written without a zone.
- **A newer API exists.** API v2 at `https://userapi.sepay.vn/v2` allows 3 calls a second. We use v1, which the check script proved. Worth a look when the server is built.

## Sources

- The SePay account at my.sepay.vn, looked at 1 Dec 2026: plan, bank, API Access, webhooks, general settings pages.
- Webhooks: https://docs.sepay.vn/tich-hop-webhooks.html
- Webhook fields and success answer: https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook
- Webhook security (HMAC, API key, OAuth): https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc
- API intro and speed limit: https://docs.sepay.vn/gioi-thieu-api.html
- API token and its permissions: https://docs.sepay.vn/tao-api-token.html
- Transactions API: https://docs.sepay.vn/api-giao-dich.html
- Payment code pattern: https://docs.sepay.vn/cau-hinh-chung.html
- QR image: https://docs.sepay.vn/tao-qr-code-vietqr-dong.html
- Fake transactions and Test Mode: https://docs.sepay.vn/gia-lap-giao-dich.html
- Plans and overage: https://sepay.vn/bang-gia.html and https://docs.sepay.vn/goi-dich-vu.html

The coordinator also checked the webhook and pricing pages on 1 Dec 2026. Everything above was re-read directly from the pages listed.
