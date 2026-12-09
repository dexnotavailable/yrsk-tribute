# Yorushika Tribute — Hanoi, April 2027 (`kodomare.com`)

The team's codebase and planning hub for **Kodomare's Yorushika tribute concert** in Hanoi: public website, Wave 2 survey & coupons, marketing link tracker, ticketing & SePay payment matching, dark-grey pixel `/staff` ops console, and Discord bot.

> **Status (4 Dec 2026):** **`kodomare.com`** is acquired on Cloudflare (**`kodomare.com`** for live web, **`dev.kodomare.com`** for preview). **Google, Discord, Facebook, and Email** auth are live on Supabase along with all 9 database migrations (ticketing, SePay fund ledger, Wave 2 survey + coupons, opaque link tracking). Venue is in a 3-way Plan A / Plan B scout ahead of the **Sat 5 Dec 21:00** team meeting (target show day **Sun 11 Apr 2027**). **Preview mode stays on** — no real tickets are sold until Dex says go live.

---

## Architecture at a Glance

| Folder | What lives here | Stack |
|---|---|---|
| [`web/`](web/) | Live dark teaser & 1-by-1 branching survey, full v3.1 show site & 5-step seat booking, invisible `/p/<code>` link tracking, and the English dark-grey pixel `/staff` ops console | React 19, Vite 8, TypeScript, Motion 14, Lenis, Supabase JS |
| [`server/`](server/) | Postgres database migrations, row-level security, transactional RPCs, SePay webhook & catch-up pull Edge Functions, and embedded Postgres 17 tests | Supabase (Singapore), PostgreSQL 17, Deno Edge Functions |
| [`bot/`](bot/) | Discord bot (`máy chạy thận` in `TRIBUTE YRSK`): KPI stress charts, SePay event-fund ("sao kê") widget, lowkey `#backend` progress updates, and read-only Discord sync bridge | Node 24, TypeScript, `discord.js`, `@resvg/resvg-js`, Supabase JS |
| [`docs/`](docs/) | Plain-English spec, API contract, design brief, selling plan, decision log, live lane board, and venue/budget/meeting research | Markdown |
| [`venue/`](venue/) | Seat layouts as data files (stand-in 400-seat hall until the final venue chart arrives) | JSON |
| [`deploy/`](deploy/) | Non-secret environment reference, SePay integration notes, and Windows Credential Manager secret helpers | Markdown, PowerShell |

---

## Quick Start (Local Development)

Requires **Node.js 24+**. Everything runs locally without needing production secrets or touching live data.

### 1. Website & Staff Console (`web/`)
Runs against an in-browser stand-in backend by default (add `?backend=supabase` to talk to the real Supabase project, or `?mode=teaser` / `?mode=full` to switch views):

```bash
npm --prefix web install
npm --prefix web run dev
# Open http://localhost:5173  (staff console: http://localhost:5173/staff)
```

Verify build and stand-in contract checks:
```bash
npm --prefix web run build
node web/scripts/check-standin.ts
```

### 2. Backend Tests (`server/`)
Starts an isolated local embedded Postgres 17 database (no Docker required), applies all migrations, and runs the full test suite (currently 56/56 tests):

```bash
npm --prefix server install
npm --prefix server run typecheck
npm --prefix server test
```

### 3. Discord Bot (`bot/`)
All automatic Discord posting, timers, and sale pings default to **OFF** (`POSTING=off`):

```bash
npm --prefix bot install
npm --prefix bot run typecheck
npm --prefix bot test
npm --prefix bot run samples   # redraw KPI & SePay fund preview PNGs in bot/samples/
```

---

## Documentation Map

| Read | What you'll find |
|---|---|
| [CONTRIBUTING.md](CONTRIBUTING.md) | **"Want to change X? Edit file Y"** guide for teammates & AI assistants, PR workflow, auto-deploy, and subdomains |
| [docs/handoff.md](docs/handoff.md) | One-page project overview for new teammates (treasurer, comms, dev, art) |
| [docs/board.md](docs/board.md) | Current status across all lanes and what's waiting on the team |
| [docs/decisions.md](docs/decisions.md) | Chronological log of every settled decision and why |
| [docs/api.md](docs/api.md) | Complete Supabase RPC & Realtime API contract for site, staff tools, and bot |
| [docs/spec.md](docs/spec.md) | Full product specification (public site, booking, tickets, staff site, hosting, bot) |
| [docs/design.md](docs/design.md) | Visual direction (v3.1) and the exact art deliverables checklist |
| [docs/selling.md](docs/selling.md) | Pricing ladder, drop calendar, VIP, merch, and demand math |
| [docs/logistics/meeting-2026-12-05.md](docs/logistics/meeting-2026-12-05.md) | Sat 5 Dec meeting pack: 3-venue comparison, break-even math, field-visit checklist |
| [deploy/settings.md](deploy/settings.md) | Live Supabase/Cloudflare/Discord public IDs and settings reference |

---

## Team & Ground Rules

* **Coordinators:** **Dex** & **Kylain** (Dex leads the repo, backend, and technical lanes alongside **Mel**; **dwmaanx** leads band management, treasury, and comms, and credits Art / Design & Visual LED as **hiwaeri**). Wider roles live in Google Drive (`2704_YRSK Tribute` → `TỔNG`).
* **Public repository:** Everything committed here — including git history — is readable by anyone. **Never commit passwords, API tokens, preview PINs, personal contact info, or borrowed placeholder artwork.** Secrets stay in Windows Credential Manager (`wincred://`) or Cloudflare/Supabase dashboard secrets (see [deploy/secrets/README.md](deploy/secrets/README.md)).
* **No silent live flips:** `PREVIEW_MODE` stays `true` and Discord auto-posting stays `off` until Dex explicitly authorizes going live.
* **Plain English docs:** Keep docs short, honest, and easy to read. Never invent prices, seat counts, or dates.
