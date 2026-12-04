# Contributing to `yrsk-tribute` (`kodomare.com`)

Anyone on the team — **human or AI assistant** — can propose edits to colors, wording, survey questions, docs, or features via a Pull Request. Automated CI checks every PR, and merging to `main` automatically deploys **`kodomare.com`** and **`dev.kodomare.com`** on Cloudflare Workers.

---

## Quick Edit Map — "I want to change X"

| What you want to change | File to edit | Notes |
|---|---|---|
| **Public site colors, fonts, spacing** | [`web/src/styles/tokens.css`](web/src/styles/tokens.css) | Design rules in [`docs/design.md`](docs/design.md) |
| **Dark-grey Pixel `/staff` theme** | [`web/src/staff/pixel.css`](web/src/staff/pixel.css) | Scoped strictly under `.px-root` |
| **Vietnamese copy / wording** | [`web/src/i18n/vi.ts`](web/src/i18n/vi.ts) | Sentence case, concise, `[copy needed]` if missing |
| **English copy / wording** | [`web/src/i18n/en.ts`](web/src/i18n/en.ts) | Keep keys 1:1 with `vi.ts` |
| **Wave 2 survey questions & branching** | [`web/src/survey/questions.ts`](web/src/survey/questions.ts) | Declarative 1-by-1 cards with `showIf(answers)` |
| **Event facts, programme, guest bands** | [`web/src/data/event.ts`](web/src/data/event.ts) | Never invent prices, capacities, or dates |
| **Final band/show artwork** | `art/brand/` & `web/public/` | Specs in [`docs/design.md`](docs/design.md) — **own art only** |
| **Backend database / RPCs** | `server/supabase/migrations/` & [`docs/api.md`](docs/api.md) | Additive timestamped migrations only; never edit applied ones |
| **Discord bot copy / insults / plan** | [`bot/copy/insults.txt`](bot/copy/insults.txt) & [`bot/config/plan.json`](bot/config/plan.json) | Keep `POSTING=off` by default |
| **Planning docs, venues, decisions** | [`docs/decisions.md`](docs/decisions.md), [`docs/board.md`](docs/board.md), `docs/logistics/` | Plain English, cite sources |

---

## How to Make a Change (Human or Agent)

1. **Pull latest `main` and create a short branch:**
   ```bash
   git checkout main && git pull
   git checkout -b edit/your-change
   ```
2. **Make your edit** (stay inside the folder your change needs).
3. **Preview & test locally** (requires Node.js 24+):
   - **Web:** `npm --prefix web install && npm --prefix web run dev` (open `http://localhost:5173/teaser`, `/survey`, `/staff`, or `/?mode=full`). Before pushing, run:
     ```bash
     npm --prefix web run build
     node web/scripts/check-standin.ts
     ```
   - **Server:** `npm --prefix server run typecheck && npm --prefix server test`
   - **Bot:** `npm --prefix bot run typecheck && npm --prefix bot test`
4. **Open a Pull Request against `main`.**
   - GitHub Actions automatically runs **Web build + 32 checks**, **Server 56 PG17 tests**, **Bot tests**, and a **secret/placeholder preflight check** on every PR.
   - Once green and merged to `main`, GitHub Actions automatically deploys:
     - **`https://kodomare.com`** (live site — controlled by GitHub repo variable `SITE_MODE`, currently `teaser`; flipping to `full` launches the full site with zero code edits)
     - **`https://dev.kodomare.com`** (full preview site behind the staff preview PIN)

---

## Requesting a Team Subdomain on `kodomare.com`

Teammates building side experiments or companion tools (e.g. `<name>.kodomare.com`) can host their app on GitHub Pages, Vercel, or their own Cloudflare Worker and ask Dex in `#backend` to add a `CNAME` record on `kodomare.com` DNS. Subdomains stay cleanly isolated from the main site, Supabase database, and SePay.

---

## Hard Rules (Public Repo!)

This repository is **public** (`github.com/dexnotavailable/yrsk-tribute`). Everything committed — including git history — is readable by anyone.

- **Never commit secrets:** No `.env`, API tokens, Supabase service keys, bot tokens, SePay keys, or preview PINs.
- **Never commit personal data:** No private phone numbers, bank account numbers, real full names of non-public team members, or buyer data.
- **Never commit borrowed/placeholder art:** `art/placeholders/`, `art/refs/`, and `web/public/placeholders/` stay local and gitignored. Only commit the team's own original artwork.
- **No live flips without Dex:** Never change `PREVIEW_MODE` in production, register paid services, or turn on automated Discord posting without Dex's explicit approval.
