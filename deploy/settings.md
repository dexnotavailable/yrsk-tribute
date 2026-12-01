# Settings

Every setting the server and the bot read, with what it is for. Names and references only — real secrets are never written here. See [secrets/README.md](secrets/README.md).

The Server lane turns this list into the real settings file when it builds the skeleton.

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
| `GOOGLE_CLIENT_ID` | not set | Google login |
| `GOOGLE_CLIENT_SECRET_REF` | not set | Google login |
| `FACEBOOK_APP_ID` | not set | Facebook login |
| `FACEBOOK_APP_SECRET_REF` | not set | Facebook login |
| `PLANNING_SHEET_ID` | `1a35Z-VG3rnAGD88vvj0kNYFTrx3KbqLeoLCLgkOjvAk` | The main planning sheet, titled "TỔNG" |
| `DATA_SHEET_ID` | `1taOT_mxxn203_iNs-v5OEw_gYZ4zUIhakVAt4V6BU34` | The "DATA" sheet (sponsors, guests, venues) |
