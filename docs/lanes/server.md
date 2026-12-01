# Server lane

Builds everything behind the screens: accounts, seats, orders, payments, tickets, codes and invites. Runs on Opus.

**The backend lives on Supabase** (decided 1 Dec 2026, see `docs/spec.md` section 7). Postgres is the single source of truth. Login is Supabase's own. The rules are database functions; who-sees-what is enforced in the database; small hosted functions handle anything that needs a secret, such as SePay's messages. Nothing a customer touches runs on Dex's PC. Where the jobs below say "server", read "the Supabase project". The first Node and SQLite skeleton stays as a reference for the rules and tests until the port passes the same tests, then goes.

## Owns

- `server/`, `deploy/`, `venue/`, `docs/api.md`

## Leaves alone

- `web/` and `bot/`. Need one of them to change? One line in `docs/inbox.md`.

## Read first

- `docs/spec.md` sections 4 to 7
- `docs/selling.md`: tiers, price steps, codes, invites, "sit next to me", merch at checkout, the seats-sold bar
- `deploy/sepay.md`, `deploy/settings.md`, `deploy/secrets/README.md`
- `docs/inbox.md`: lines marked "for Server"

## Jobs, in order

1. **Write `docs/api.md` first.** Every call the site and the bot can make, with what goes in and what comes back. The Web lane builds against it from day one, so get it up early and keep it true.
2. **Skeleton.** A server that starts, a database file, settings read from one place, tests that run.
3. **Accounts.** Email and password first. Google and Facebook once the domain exists. Roles: buyer, door, admin.
4. **The hall.** A stand-in seat layout in `venue/` for about 400 seats on two levels (Đại Nam has rows A to O downstairs and P to S upstairs; the exact chart comes from the venue). One row per seat.
5. **Tiers and prices.** Tiers as a list: name, perks, how many, when on sale, and price steps by date.
6. **Orders.** Seat holds, up to 10 seats, one name, phone and email per order, a name on each ticket that can be changed later.
7. **Payments.** SePay: pull the payment list while an order waits, as in `deploy/sepay.md`. A test-pay switch for preview mode. SePay's Test Mode for end-to-end tests. The queue for payments that do not match.
8. **Tickets.** A random code and QR per ticket, the check-in call, first scan wins.
9. **Codes and invites.** Codes with limits. An invite code per paid order, rewards counted when the friend pays. "Sit next to me" links.
10. **Merch at checkout, the seats-sold count, "remind me" sign-ups.**
11. **Staff calls:** clear a seat, block a seat, move a ticket, grant a ticket, edit tiers, the action log, the money numbers.
12. **Running it for real** on Dex's PC: start on boot, the tunnel, hourly and nightly backups. After the domain exists.

## Things to hold to

- One seat can never be in two live orders. The database enforces it, not the screen.
- The same payment arriving twice is counted once.
- Every staff-only call checks the role on the server.
- Never test by deleting or rewriting real data. Preview data is tagged and wiped only at go-live.
- The database file lives on the A: drive.
- Check what the code does by running it, then by reloading and looking again.
- Secrets come from Credential Manager by reference. Never print one.

## When you stop

Update the Server lines on `docs/board.md`. Say what works, how to run it, and what is waiting on Dex.
