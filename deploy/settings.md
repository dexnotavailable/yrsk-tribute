# Settings

Every non-secret setting and public identifier shared across the site, backend, and bot. Real secrets are never written here — see [secrets/README.md](secrets/README.md).

Backend runtime settings (preview mode, pretend clock, hold minutes, seats per order, order prefix, fund label, venue layout) live in Postgres `public.settings`; see [`server/README.md`](../server/README.md#changing-the-database).

| Setting | Value (4 Dec 2026) | What it is |
|---|---|---|
| `SITE_URL` | `https://kodomare.com` | Live public site on Cloudflare Workers Static Assets (Phase 1 teaser, Wave 2 survey, `/p/<code>`, `/staff`) |
| `PREVIEW_URL` | `https://dev.kodomare.com` | Full-site preview on Cloudflare Workers Static Assets (PIN stored in Cloudflare env only, never in git) |
| `SUPABASE_PROJECT_REF` | `mcrpmomjdmwayjolelni` | Supabase project `yrsk-tribute` (Singapore, free plan, org `dexCode`) |
| `SUPABASE_URL` | `https://mcrpmomjdmwayjolelni.supabase.co` | Backend API & Auth URL |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_dIKZxOxr4mEv9rDk4Pwy-Q_glLXDclR` | Public client key (safe in frontend; row-level security enforces access) |
| `SUPABASE_FUNCTIONS_URL` | `https://mcrpmomjdmwayjolelni.supabase.co/functions/v1` | Hosted Edge Functions (`sepay-pull`, `sepay-webhook`) |
| `PREVIEW_MODE` | `true` | In `public.settings`. Keeps test payments enabled and tags preview data until go-live |
| OAuth providers | **Google, Discord, Facebook, Email** enabled | Live on Supabase (`Confirm email` OFF, min password length 8; Meta app pending Live toggle once `/privacy` is deployed) |
| `DISCORD_OAUTH_APP_ID` | `1578352161383780362` | Dedicated `Kodomare` Discord OAuth app for website sign-in |
| `DISCORD_APP_ID` | `1577141918461198467` | Team Discord bot (`máy chạy thận`) public application ID |
| `DISCORD_GUILD_ID` | `1576604008196342004` | `TRIBUTE YRSK` Discord server ID |
| Discord channels | `#backend` `1578351775168335882`, `#finance` `1577195668127227904`, `#general` `1576959648534106182`, `#thông-báo` `1576939624599658617` | `#backend` receives lowkey plain-text milestone notes; automated KPI/sale/fund posting stays OFF |
| `DISCORD_TOKEN_REF` | `wincred://yrsk-tribute-discord-bot` | Bot token reference in Windows Credential Manager |
| `BOT_LOGIN_REF` | `wincred://yrsk-tribute-bot-login` *(pending account creation)* | Bot's `stats`-role Supabase login reference |
| `SEPAY_API_TOKEN_REF` | `wincred://yrsk-tribute-sepay-api` | SePay read token (`SEPAY_API_TOKEN` already set in Supabase Edge Function secrets) |
| `SEPAY_WEBHOOK_KEY` | not set | HMAC secret for `sepay-webhook` once registered in SePay ([sepay.md](sepay.md)) |
| `PLANNING_SHEET_ID` | `1a35Z-VG3rnAGD88vvj0kNYFTrx3KbqLeoLCLgkOjvAk` | Main Google Drive planning sheet (`TỔNG`) |
| `DATA_SHEET_ID` | `1taOT_mxxn203_iNs-v5OEw_gYZ4zUIhakVAt4V6BU34` | `DATA` sheet (venues, sponsors, guest bands) |
