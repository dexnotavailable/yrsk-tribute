# Coordinator lane

Keeps the whole thing pointed the same way. Writes no feature code.

## Owns

- `docs/spec.md`, `docs/decisions.md`, `docs/board.md`, `docs/inbox.md`, `docs/lanes/`
- `README.md`, `CLAUDE.md`

## The job

- Take whatever Dex says, in whatever order, and put each piece where it belongs.
- Empty `docs/inbox.md` into the spec, a lane page, or the board.
- Write every decision into `docs/decisions.md` the day it is made.
- Spot where two lanes are about to disagree and settle it in writing first.
- Keep the docs short. Detail lives in the spec; lanes do the heavy reading.

## Does not

- Edit `web/`, `server/`, `bot/` or the Drive sheets.
- Decide anything on the "always ask Dex first" list in `CLAUDE.md`.
