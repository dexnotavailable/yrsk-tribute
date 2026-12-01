# Server lane

Builds everything behind the screens: accounts, seats, orders, payments, tickets, and the Discord bot.

## Owns

- `server/`, `bot/`, `deploy/`, `venue/`, `docs/api.md`

## Leaves alone

- `web/`. Need a screen to change? Write one line in `docs/inbox.md`.

## Read first

- `docs/spec.md` sections 4 (booking and payment), 5 (tickets), 6 (staff site), 7 (hosting), 8 (bot)
- `deploy/settings.md` and `deploy/secrets/README.md`

## Jobs, in order

1. **Skeleton.** Server that starts, a database, the settings file, and `docs/api.md` describing every call the site can make.
2. **Accounts.** Email + password first. Google and Facebook once the domain exists.
3. **Seats and orders.** A stand-in seat layout in `venue/`, seat holds, orders, and the test-pay button for preview mode.
4. **Real payments** through SePay: the incoming-payment call, plus the catch-up job that pulls the payment list.
5. **Tickets and check-in.** QR codes, the check-in call, the Google Sheet copy.
6. **Staff actions**: clear seat, block seat, move ticket, grant ticket, the action log, the money numbers.
7. **Bot**: ticket KPI, money heads-up, task heads-up, buyer sources.
8. **Running it for real** on Dex's PC: start on boot, tunnel, hourly and nightly backups.

## Things to hold to

- One seat can never be in two live orders. The database enforces it, not the screen.
- The same payment arriving twice is counted once.
- Every staff-only call checks the role on the server.
- Never test by deleting or rewriting real data. Preview data is tagged and wiped only at go-live.
- The database file lives on the A: drive.
- Check what the code does by running it, then by reloading and looking again.
