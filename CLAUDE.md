# Rules for any agent working in this repo

This is the Yorushika tribute show project (Hanoi, April 2027). Dex is the event coordinator and owns live production (`main` / `kodomare.com`).

> **Start here for every agent (Claude Code, Antigravity, Codex, Cursor):**
> Read **[`AGENTS.md`](AGENTS.md)** and **[`docs/agent-board.md`](docs/agent-board.md)** first. They define the shared multi-agent protocol: **Active Locks**, **`Requested-by` / `Built-by` attribution**, the **`dev`-branch workflow**, and **`NEEDS DEX` gates**.

## Before you do anything

1. Read `AGENTS.md`, `docs/agent-board.md`, `README.md`, and (for Dex's internal lanes) `docs/board.md` + your lane page in `docs/lanes/`.
2. Read the part of `docs/spec.md` your job touches. Check `docs/decisions.md` before reopening a settled question.
3. Building anything people see? Read `docs/design.md`.

## Branching & Pushing (All Agents)

- **Collaborator agents:** Work on **`dev`** (`git checkout dev && git pull`). Pushing to `dev` auto-deploys **`https://dev.kodomare.com`**. Never push directly to `main` — mark completed `dev` work as `ON DEV` or `NEEDS DEX` on [`docs/agent-board.md`](docs/agent-board.md) (or open a PR into `main`).
- **Every commit & board entry** must record **`Requested-by: <human>`** and **`Built-by: <collaborator> (<agent tool>)`**.
- **Dex's internal lane sessions:** Only push to `main` when explicitly executing Dex-approved work; always keep `dev` cleanly merged and update `docs/agent-board.md`.

## Internal Lanes (Dex's Multi-Lane Sessions)

| Lane | Owns | Leaves alone |
|---|---|---|
| Coordinator | `docs/` (except `docs/logistics/`, `docs/api.md`), `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` | Feature code |
| Web | `web/`, finished assets in `art/brand/` | `server/`, `bot/` |
| Server | `server/`, `deploy/`, `venue/`, `docs/api.md` | `web/`, `bot/` |
| Bot | `bot/` | `server/`, `web/` |
| Logistics | The Drive sheets, `docs/logistics/` | Code |

Stay in your folders. For cross-team or cross-agent requests, add a `REQ-xxx` row in [`docs/agent-board.md`](docs/agent-board.md) (and use `docs/agent-handoffs/` for long writeups). For Dex's internal lane status, update your lines on `docs/board.md` and `docs/inbox.md`.

## Which model does which work (Dex's internal sessions)

Dex's rule (1 Dec 2026): the strongest model makes the decisions and hands the rest down.

| Work | Model |
|---|---|
| Decisions, coordination, design | Strongest available |
| Building: writing the site, server and bot | Strong builder model |
| Running: searches, lookups, checks, bulk edits, anything mechanical | Fast model |

## Always ask Dex first (`NEEDS DEX`)

- Merging `dev` → `main` (live `kodomare.com`), applying live Supabase SQL migrations or Edge Functions, changing Cloudflare DNS / OAuth / secrets.
- Spending money, signing up for anything paid, buying a domain.
- Going live (`PREVIEW_MODE=false` / `SITE_MODE=full`), or anything that makes real customers or real payments possible.
- In the Drive sheets: money figures, who holds which role, deadlines other people rely on, deleting real content, anything sponsors will see.
- Sending anything to people outside the team or posting outside `#backend`.
- Moving or deleting this folder, or deleting any database.

## Hard rules

- **Not in service (ticketing):** Ticketing stays in `PREVIEW_MODE=true` until Dex says "go live". Phase 1 public teaser + Wave 2 survey runs live on `kodomare.com` (`SITE_MODE=teaser`).
- **Secrets never enter the repo or the chat.** Refer to secrets by reference only (e.g. `wincred://name`; see `deploy/secrets/README.md`). Never print a secret or pass one as a CLI argument.
- **No scraping** of Facebook, TikTok or any other platform.
- **Nothing released uses official Yorushika artwork or logos, or anyone else's art.** `art/placeholders/`, `art/refs/`, and `web/public/placeholders/` stay local and gitignored; dev preview placeholders are served via a separate dev-only Cloudflare Worker and never enter git or prod.
- **No filler copy.** Every line on the site is a fact or an action. If you have nothing real to write, leave `[copy needed]`.
- The public site and `/staff` console are bilingual Vietnamese & English (Vietnamese first on public). Docs are plain English.
- Never invent numbers. Prices, capacities and dates come from Dex, the sheets or a cited source.

## Useful facts

- The planning files live in the Google Drive folder `"2704_YRSK Tribute"` (main sheet titled `"TỔNG"`). Sheet IDs are in `deploy/settings.md`; reading/editing notes in `docs/logistics/reading-the-drive.md`.
- GitHub: `dexnotavailable/yrsk-tribute`, **public** since 2 Dec 2026. Anyone can read every file and the whole git history — zero secrets, personal PII, preview PINs, or borrowed art.
- Discord bot token ref: `wincred://yrsk-tribute-discord-bot`. Dex's machine-wide workspace rules apply on Dex's local PC only.
