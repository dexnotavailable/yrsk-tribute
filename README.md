# Yorushika Tribute — Hanoi, April 2027

The team's tools for the show: the public website, seat booking and payment, staff check-in and control panel, and the Discord bot.

**Status (2 Dec 2026):** the show is locked for Sunday 11 April 2027 at Rạp Đại Nam. The website, the Supabase backend and the Discord bot are being built and run as a private preview. Nothing here is in service yet: no tickets are sold until Dex says "go live".

## Start here

| Read | To find out |
|---|---|
| [docs/handoff.md](docs/handoff.md) | The whole picture in one page, for someone new or their assistant |
| [docs/spec.md](docs/spec.md) | What we are building |
| [docs/design.md](docs/design.md) | How the site looks, and what the artists need to deliver |
| [docs/selling.md](docs/selling.md) | Prices, when tickets drop, VIP, merch, invite-a-friend and codes |
| [docs/decisions.md](docs/decisions.md) | What has been decided, and why |
| [docs/board.md](docs/board.md) | Who is doing what right now and what is blocked |
| [docs/lanes/](docs/lanes/) | What each stream of work owns |
| [docs/logistics/](docs/logistics/) | Budget, audience numbers, venues, state of the planning sheets |

## Folders

```
docs/      everything written down: spec, decisions, board, research
web/       public site and staff screens
server/    API, database, payments, tickets
bot/       Discord bot
venue/     seat layouts as data files
art/       placeholder pictures for building (the pictures themselves are not in git)
deploy/    how it runs on Dex's PC, and how secrets are stored
```

## People

- **Dex** and **Kylain** — event coordinators. Dex drives this repo.
- The wider team and their roles live in the planning sheet on Google Drive (folder "2704_YRSK Tribute").

## Ground rules

- Plain language. If a doc is hard to read, fix the doc.
- No passwords, keys or tokens in this repo. See [deploy/secrets/README.md](deploy/secrets/README.md).
- The site is live but **not in service** until Dex says so.
- This folder lives on the A: drive on purpose. See [DO-NOT-DELETE.md](DO-NOT-DELETE.md).
