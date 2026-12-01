# Web lane

Builds everything people see: the public site and the staff screens.

## Owns

- `web/`

## Leaves alone

- `server/`, `bot/`, `deploy/`, `venue/`. Need the API to change? Write one line in `docs/inbox.md`.

## Read first

- `docs/spec.md` sections 3 (website), 4 (booking), 5 (check-in), 6 (staff site)
- `docs/api.md` once the Server lane has written it

## Jobs, in order

1. **Landing page** with placeholder art. Title, date and place line, main booking button, timeline, second button, support contacts. Looks finished on a phone.
2. **Log in / register** screen.
3. **Booking flow**: seat map, names with the Standard / VIP switch, payment QR, confirmation.
4. **My tickets** with QR codes.
5. **Staff screens**: check-in scanner, seat panel, grant ticket, orders, graph of death.

## Things to hold to

- No filler text. If there is no real copy yet, leave `[copy needed]`.
- Phone first.
- Art slots have fixed sizes and the page looks right with placeholders in them.
- Vietnamese text, all in one file.
- A button that has been pressed cannot be pressed twice, and a failed request never looks like a success.
- Check the real page in a browser before calling anything done.
