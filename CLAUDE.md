# Rules for any agent working in this repo

This is the Yorushika tribute show project (Hanoi, April 2027). Dex is the event coordinator and drives.

## Before you do anything

1. Read `README.md`, `docs/board.md`, and your lane page in `docs/lanes/`.
2. Read the part of `docs/spec.md` your job touches. Check `docs/decisions.md` before reopening a settled question.
3. Building anything people see? Read `docs/design.md`.

## Lanes

| Lane | Owns | Leaves alone |
|---|---|---|
| Coordinator | `docs/` (except `docs/logistics/`, `docs/api.md`) | Feature code |
| Web | `web/`, finished assets in `art/brand/` | `server/`, `bot/` |
| Server | `server/`, `deploy/`, `venue/`, `docs/api.md` | `web/`, `bot/` |
| Bot | `bot/` | `server/`, `web/` |
| Logistics | The Drive sheets, `docs/logistics/` | Code |

Stay in your folders. If Dex tells you something that belongs to another lane, write it as one line in `docs/inbox.md` and carry on.

When you stop, update your three lines on `docs/board.md`: done, next, blocked.

## Which model does which work

Dex's rule (1 Dec 2026): the strongest model makes the decisions and hands the rest down.

| Work | Model |
|---|---|
| Decisions, coordination, design | Fable |
| Building: writing the site, server and bot | Opus |
| Running: searches, lookups, checks, bulk edits, anything mechanical | Sonnet |

When you start a helper agent or a lane session, set its model by this table. Do not spend the top model on work a cheaper one does as well.

Two standing arrangements from Dex:

- **The Web lane's head runs on Fable** and hands building to Opus helpers and mechanical work to Sonnet helpers. Dex asked for helpers there so every part is fleshed out.
- **The coordinator runs on Opus while it is only tracking the lanes,** and goes back to Fable for planning and decisions. Dex switches it.

Each lane has its own worktree. Commit as you go, rebase on `origin/main`, and push with `git push origin HEAD:main`. Touch only your own folders, your lines on `docs/board.md`, and `docs/inbox.md`.

## What Dex has already said yes to (1 Dec 2026)

- Commit and push to `main` without asking each time. Keep asking to a minimum.
- Logistics: fix stale content, leftovers from other events, formatting and mismatches in the sheets without asking.

## Always ask Dex first

- Spending money, signing up for anything paid, buying a domain.
- Going live, or anything that makes real customers or real payments possible.
- In the sheets: money figures, who holds which role, deadlines other people rely on, deleting something with real content, anything sponsors will see.
- Sending anything to people outside the team.
- Moving or deleting this folder, or deleting the database.

## Hard rules

- **Not in service.** The site runs in preview mode until Dex says "go live".
- **Secrets never enter the repo or the chat.** They live in Windows Credential Manager and are referred to as `wincred://name`. See `deploy/secrets/README.md`. Never print a secret, and never pass one as a command argument.
- **No scraping** of Facebook, TikTok or any other platform.
- **Nothing released uses official Yorushika artwork or logos, or anyone else's art.** The pictures in `art/placeholders/` are for building only: never committed, always labelled "placeholder" on screen, shown only on the private preview, and all replaced before go-live.
- **No filler copy.** Every line on the site is a fact or an action. If you have nothing real to write, leave `[copy needed]`.
- The public site is in Vietnamese and English, Vietnamese first. Staff screens are Vietnamese. Docs are plain English.
- Never invent numbers. Prices, capacities and dates come from Dex, the sheets or a cited source.

## Useful facts

- The planning files are in the Google Drive folder "2704_YRSK Tribute". Sheet IDs are in `deploy/settings.md`.
- The main planning sheet is now titled "TỔNG" (it was "TRIBUTE: YRSK").
- Reading the Drive files works through the Google Drive connector. The Google Sheets connector is still refused on them, so cell edits go through the Claude browser extension, which lives in **Brave**, not Chrome. Step by step: `docs/logistics/reading-the-drive.md`.
- Dex's project ledger: slug `yrsk-tribute`, ID `bc79c3ab-7119-43f6-be88-5ae8e1223a77`.
- GitHub: `dexnotavailable/yrsk-tribute`, **public** since 2 Dec 2026. Anyone can read every file and the whole history, so nothing secret, personal or borrowed goes in.
- Discord bot token: `wincred://yrsk-tribute-discord-bot`.
- Dex's machine-wide agent rules still apply: `D:\Dex\Automation\Instructions\SHARED.md`.
