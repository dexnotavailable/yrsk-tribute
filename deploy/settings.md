# Settings

Every setting the server and the bot read, with what it is for. Names and references only — real secrets are never written here. See [secrets/README.md](secrets/README.md).

The server's real settings file is [`server/settings.json`](../server/settings.json), with every server setting explained in [`server/README.md`](../server/README.md#settings). Values for this PC only (the bank account number) go in `server/settings.local.json`, which is never committed. This page keeps the short list across the whole project, the bot's settings included.

| Setting | Value today | What it is |
|---|---|---|
| `SITE_URL` | `http://localhost:5173` | Where the public site lives. Change when the domain arrives |
| `API_URL` | `http://localhost:8787` | Where the server lives. Change when the domain arrives |
| `PREVIEW_MODE` | `true` | On: test-pay button works, search engines told to stay away |
| `DISCORD_APP_ID` | `1577141918461198467` | The bot's public ID |
| `DISCORD_TOKEN_REF` | `wincred://yrsk-tribute-discord-bot` | Where the bot token is stored |
| `DISCORD_GUILD_ID` | not set | The team's Discord server |
| `SEPAY_WEBHOOK_KEY_REF` | not set | Proves a payment message really came from SePay |
| `SEPAY_API_TOKEN_REF` | `wincred://yrsk-tribute-sepay-api` | Lets the server pull the payment list from SePay. See [sepay.md](sepay.md) |
| `BOT_API_KEY_REF` | `wincred://yrsk-tribute-bot-api-key` | The bot's key for the server's `GET /stats`. Not made yet: `npm run make-bot-key` in `server/` |
| `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME` | not set | The ticket account (VPBank) for the pay page and QR. Goes in `server/settings.local.json` |
| `ORDER_CODE_PREFIX` | `YT` | Order codes are `YT` and 6 digits; the buyer puts it in the transfer note |
| `PREVIEW_CLOCK` | `2027-02-08T20:05:00+07:00` | Preview only: a pretend date so the February drop can be tried now |
| `GOOGLE_CLIENT_ID` | not set | Google login |
| `GOOGLE_CLIENT_SECRET_REF` | not set | Google login |
| `FACEBOOK_APP_ID` | not set | Facebook login |
| `FACEBOOK_APP_SECRET_REF` | not set | Facebook login |
| `PLANNING_SHEET_ID` | `1a35Z-VG3rnAGD88vvj0kNYFTrx3KbqLeoLCLgkOjvAk` | The main planning sheet, titled "TỔNG" |
| `DATA_SHEET_ID` | `1taOT_mxxn203_iNs-v5OEw_gYZ4zUIhakVAt4V6BU34` | The "DATA" sheet (sponsors, guests, venues) |
