# Settings

Every setting the server and the bot read, with what it is for. Names and references only — real secrets are never written here. See [secrets/README.md](secrets/README.md).

The backend is the Supabase project below. Its own settings (preview mode, the pretend clock, hold minutes, seats per order, the order code prefix, the ticket account's bank details) live in the database's one-row `public.settings` table; see [`server/README.md`](../server/README.md#changing-the-database). This page keeps the short list across the whole project, the site's and the bot's settings included.

| Setting | Value today | What it is |
|---|---|---|
| `SUPABASE_PROJECT_REF` | `mcrpmomjdmwayjolelni` | The Supabase project `yrsk-tribute` (Singapore, free plan, organisation "dexCode") |
| `SUPABASE_URL` | `https://mcrpmomjdmwayjolelni.supabase.co` | The backend's address. The site and the bot connect here |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_dIKZxOxr4mEv9rDk4Pwy-Q_glLXDclR` | The public key. Safe to ship in the site; row-level security decides what it can see |
| `SUPABASE_FUNCTIONS_URL` | `https://mcrpmomjdmwayjolelni.supabase.co/functions/v1` | The hosted functions (`sepay-pull`, `sepay-webhook`) |
| `SITE_URL` | `http://localhost:5173` | Where the public site lives. Change when the domain arrives |
| `PREVIEW_MODE` | `true` | In `public.settings`. On: test payments work, everything made is tagged preview |
| `DISCORD_APP_ID` | `1577141918461198467` | The bot's public ID |
| `DISCORD_TOKEN_REF` | `wincred://yrsk-tribute-discord-bot` | Where the bot token is stored |
| `DISCORD_GUILD_ID` | not set | The team's Discord server |
| `BOT_LOGIN_REF` | not set | The bot's own Supabase login (role `stats`), when Dex makes it: `wincred://yrsk-tribute-bot-login` |
| `SEPAY_API_TOKEN_REF` | `wincred://yrsk-tribute-sepay-api` | The SePay token. The same value goes into the project's Edge Function secrets as `SEPAY_API_TOKEN` (a step for Dex). See [sepay.md](sepay.md) |
| `SEPAY_WEBHOOK_KEY` | not set | Proves a payment message really came from SePay. Goes straight into the project's Edge Function secrets when the webhook is registered |
| Google and Facebook login | not set | Set up in the Supabase dashboard (Authentication → Providers) once Dex has made the apps |
| `PLANNING_SHEET_ID` | `1a35Z-VG3rnAGD88vvj0kNYFTrx3KbqLeoLCLgkOjvAk` | The main planning sheet, titled "TỔNG" |
| `DATA_SHEET_ID` | `1taOT_mxxn203_iNs-v5OEw_gYZ4zUIhakVAt4V6BU34` | The "DATA" sheet (sponsors, guests, venues) |
