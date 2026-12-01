# server

API, database, payments and tickets. Owned by the Server lane. See [docs/lanes/server.md](../docs/lanes/server.md). Every call is described in [docs/api.md](../docs/api.md).

**Reference implementation.** On 1 Dec 2026 Dex moved the backend to Supabase (`docs/spec.md` section 7). This Node and SQLite server holds the agreed rules and the tests; it stays until the Supabase port passes the same tests, then goes.

**Preview only.** Nothing here is in service. Payments are detected by reading SePay's payment list; nothing is ever sent to SePay or the bank.

## Run it

Needs Node 24 or newer. From this folder:

```powershell
npm install
```

```powershell
npm start
```

The server listens on `http://127.0.0.1:8787`. Check it with `http://127.0.0.1:8787/health`.

```powershell
npm test
```

runs every test against its own throwaway database in the temp folder. Tests never touch `data/` or the real SePay account. `npm run typecheck` checks the types.

## Making staff

Register on the site (or with `POST /auth/register`), then give the account a role:

```powershell
npm run set-role -- someone@example.com door
```

Roles are `buyer`, `door` (check-in only) and `admin`. A staff screen for this comes with job 11.

## The bot's key

The Discord bot reads `GET /stats` with its own key. Make it once; it goes straight into Credential Manager at `wincred://yrsk-tribute-bot-api-key` and is never shown:

```powershell
npm run make-bot-key
```

Restart the server afterwards. Not made yet: making a key is left to Dex or the Bot lane.

## Settings

All settings live in [settings.json](settings.json). For values that belong to this PC only, such as the bank account number, make `settings.local.json` beside it with just the keys you change; it is never committed. An environment variable with the same name beats both. Paths are relative to this folder. Secrets are never written here, only references: `wincred://name` for Windows Credential Manager, or `env://NAME` for an environment variable on a host that has no Credential Manager.

| Setting | Today | What it does |
|---|---|---|
| `PORT` | `8787` | Port the server listens on |
| `HOST` | `127.0.0.1` | Address it listens on. Keep it on this PC only; the Cloudflare Tunnel reaches it here. (Tailscale Serve already uses port 8787 on this PC's Tailscale addresses, forwarding to 8788; the two do not collide while this stays `127.0.0.1`.) |
| `SITE_URL` | `http://localhost:5173` | The public site. Calls from it are allowed (CORS) |
| `API_URL` | `http://localhost:8787` | This server's public address. Changes when the domain arrives |
| `CORS_ORIGINS` | empty | More site addresses allowed to call, comma-separated, for example a temporary tunnel address |
| `PREVIEW_MODE` | `true` | Test payments work, search engines are told to stay away, everything made is tagged as preview data. Off only when Dex says "go live" |
| `PREVIEW_CLOCK` | `2027-02-08T20:05:00+07:00` | In preview, the server's clock starts at this pretend time and runs on from there, so tiers that open in February can be tried now. `null` for the real clock. Ignored outside preview |
| `DATABASE_PATH` | `../data/yrsk.sqlite` | The database file. `data/` is never committed and stays on the A: drive |
| `VENUE_FILE` | `../venue/stand-in-hall.json` | The hall: a JSON file naming the seat list. See [venue/README.md](../venue/README.md) |
| `TIERS_FILE` | `config/tiers.json` | The tier list. See below |
| `SHOW_DATE` | `2027-04-11` | The show, for the bot's days-left count |
| `TARGET_TICKETS` | `null` | The sales goal. `null` means the full hall |
| `HOLD_MINUTES` | `15` | How long seats are held at the pay step |
| `MAX_SEATS_PER_ORDER` | `10` | Most seats in one order |
| `ORDER_CODE_PREFIX` | `YT` | Order codes are this and 6 digits, for example `YT482913`. It goes in the transfer note |
| `BANK_NAME`, `BANK_CODE` | `VPBank`, `VPB` | The ticket account's bank, for the pay page and the QR |
| `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME` | `null` | The ticket account's number and holder. Put them in `settings.local.json`. Until then the pay page has no QR and preview uses the test-pay button |
| `SEPAY_POLLING` | `true` | Pull SePay's payment list: once at start, every `SEPAY_POLL_SECONDS_WAITING` while any order waits, every `SEPAY_POLL_SECONDS_IDLE` otherwise |
| `SEPAY_API_BASE` | `https://my.sepay.vn/userapi` | SePay's API |
| `SEPAY_API_TOKEN_REF` | `wincred://yrsk-tribute-sepay-api` | The SePay token, read from Credential Manager |
| `SEPAY_POLL_SECONDS_WAITING` | `5` | See `SEPAY_POLLING` |
| `SEPAY_POLL_SECONDS_IDLE` | `300` | See `SEPAY_POLLING` |
| `SEPAY_LOOKBACK_MINUTES` | `60` | On a fresh database, how far back the first pull looks |
| `SEPAY_WEBHOOK_KEY_REF` | `null` | The key that proves a call really came from SePay. Set when the webhook is registered, after the domain. See [deploy/sepay.md](../deploy/sepay.md) |
| `BOT_API_KEY_REF` | `wincred://yrsk-tribute-bot-api-key` | The bot's key for `GET /stats` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET_REF`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET_REF` | `null` | Google and Facebook login, after the domain |

## Tiers

[config/tiers.json](config/tiers.json) is the list of tiers: name, perks, VIP or not, how many (`null` for no cap of its own), when on sale, which tier it waits for, and price steps by date. It is copied into the database on every start, so changing a price is: edit the file, restart. A tier removed from the file is switched off, never deleted.

Seeded from [docs/selling.md](../docs/selling.md): Early Bird 150k opening Saturday 9 Jan 2027 at 20:00 (100 tickets; the plan says 60 to 100, so Dex picks), Standard 200k from when Early Bird is gone and 250k from 29 March, and VIP 400k (40 packs) opening Monday 8 Feb 2027 at 20:00. Early Bird 150k, Standard 200k and the January opening are Dex's calls; the rest are proposals in that file and not final. The preview's pretend clock sits just after the VIP drop, so all three can be tried. Perk text in Vietnamese is `[copy needed]` until a person writes it.

## How it is built

The default stack, unchanged: Node, TypeScript, SQLite. Choices inside it, and why:

- **Node 24's built-in SQLite (`node:sqlite`)** instead of a package such as better-sqlite3: nothing to compile on Windows, nothing to break on a Node upgrade.
- **TypeScript run directly by Node** (type stripping), no build step. `npm run typecheck` runs the compiler for checking only.
- **A small router on `node:http`** instead of a framework: about 200 lines, and the SePay webhook needs the raw request bytes anyway.
- **`node:test`** for tests. One runtime package: `qrcode`.
- **Portable.** Hosting may move off Dex's PC (decided open, 1 Dec 2026). Nothing here needs Windows except reading `wincred://` secrets; on any other host, point the `*_REF` settings at `env://NAME` and the server runs as it is, with one SQLite file.

Where things are:

| File | What |
|---|---|
| `src/main.ts` | Starts everything |
| `src/app.ts` | Every route, and who may call it |
| `src/http.ts` | The router. Role checks happen here, before any handler |
| `src/db.ts` | The schema. The one-seat-one-live-order rule is a unique index here |
| `src/accounts.ts` | Register, login, tokens, roles, the failed-login limit |
| `src/venue.ts`, `src/tiers.ts` | The hall and the tiers |
| `src/orders.ts` | Holds, expiry, cancelling |
| `src/payments.ts` | Saving each transfer once, matching, the queue |
| `src/sepay.ts` | Pulling SePay's list; checking SePay's webhook signature |
| `src/tickets.ts` | Codes, QR, renaming, check-in |
| `src/stats.ts` | Numbers for the bot and the front-page bar |
| `tools/` | `set-role`, `make-bot-key`, `make-stand-in-hall`, `sepay-check.ps1`, and the Credential Manager helpers |

Rules the code holds to:

- **One seat, one live order.** A unique index in the database refuses a second held or paid ticket for a seat, whatever the code does. Holds are taken inside one write transaction, so two buyers pressing pay at the same instant get one order and one `seat_taken`.
- **A payment counts once.** Each transfer is stored under SePay's transaction id, which is unique. A repeat from the list or the webhook changes nothing.
- **No match, no ticket.** Wrong amount, no code, unknown code, already paid, or seats gone after a late payment: the transfer waits in the staff queue.
- **First scan wins.** Check-in is one database update that only succeeds while the ticket is unscanned.
- **Secrets by reference.** The SePay token and bot key come from Credential Manager through a pipe from PowerShell, never as a command argument, and are never logged.
- **Preview data is tagged.** Accounts, orders and payments made in preview carry `preview = 1`, to be wiped at go-live.

## Not built yet

Codes and invites, "sit next to me", merch, remind-me, the seats-sold marks, staff seat actions, granting tickets, tier editing, the action log screen, the offline check-in list, the Google Sheet copy of check-ins, Google and Facebook login, and running it for real (start on boot, tunnel, backups). See jobs 9 to 12 in [docs/lanes/server.md](../docs/lanes/server.md).
