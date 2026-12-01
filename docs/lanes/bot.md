# Bot lane

Builds the Discord bot that keeps the team honest about ticket sales, money and deadlines. Runs on Opus.

## Owns

- `bot/`

## Leaves alone

- `server/`, `web/`. The bot reads ticket and money numbers through the calls in `docs/api.md`. Need a call that is not there? One line in `docs/inbox.md`.

## Read first

- `docs/spec.md` section 8
- `docs/selling.md`: the price ladder and the calendar, for the target line
- `bot/README.md`: the invite link and the token reference
- `deploy/secrets/README.md`

## Jobs, in order

1. **Skeleton.** A bot that logs in with the token from Credential Manager, answers a slash command, and runs on a timer.
2. **Ticket KPI.** A chart of tickets sold against the target line, tickets left, days left, and how many a day are needed from now. Posted every 5 hours, quiet from 00:00 to 07:00. Red when behind. Until the server exists, draw it from a made-up data file so the look can be judged.
3. **A ping on every sale.** Easy to switch off.
4. **Money heads-up.** Bills and due dates against cash on hand.
5. **Task heads-up** from the planning sheet. Waits until the sheet has owners and dates and the bot has a way to read it.
6. **Where buyers come from.** A weekly post of tickets by source, from the server's numbers.

## Things to hold to

- **Do not post in the team's Discord until Dex names a channel for it.** Before that, write charts and messages to files so they can be looked at.
- The insults live in a text file the team can edit. Leave `[copy needed]` rather than writing their jokes for them.
- The bot never edits the planning sheet.
- The token is read by reference. Never print it.
- No scraping of any platform.

## When you stop

Update the Bot lines on `docs/board.md`. Say what can be looked at and where.
