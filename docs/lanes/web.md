# Web lane

Builds everything people see: the opening, the poster page, booking, tickets, and later the staff screens.

## Who does what

- **The head of this lane runs on Fable.** It plans, makes the design calls, and checks every piece before it is called done.
- **Building goes to Opus helpers. Mechanical work goes to Sonnet helpers** (tracing, cutting audio, looking things up, checking screens).
- Dex asked for helpers on purpose: every part fleshed out, nothing left half done. Fan out wherever pieces do not depend on each other.

## Owns

- `web/`
- Finished assets made from the art: `art/brand/` vector files, and anything generated into `web/public/`

## Leaves alone

- `server/`, `bot/`, `deploy/`, `venue/`. Need the API to change? One line in `docs/inbox.md`.

## Read first

- `docs/design.md`, all of it. It is the brief.
- `docs/spec.md` sections 2 to 5.
- `docs/selling.md`, the part on website tricks.
- `art/placeholders/README.md` and `art/refs/README.md`. Look at the pictures themselves.
- `docs/api.md`, once the Server lane has written it.
- Dex's standing rules: `D:\Dex\Automation\Instructions\frontend.md` and `design.md`.

## Before building

1. **Find good tools.** Look for the best current libraries for: fluid animation, timeline sequencing, smooth scrolling, drag and pinch and zoom, hand-drawn line wobble, layered tilt, and playing sound in step with animation. Check each one's own docs, size and licence before choosing. Write what was chosen and why in `web/README.md`.
2. **Learn what good motion feels like.** Look at sites and apps known for it. Write down what makes them feel good: timing, easing, what moves and what stays still. Bring back anything cute or interesting.
3. **Then plan the build** and split it among helpers.

## Jobs, in order

1. **Assets.**
   - Trace the Kodomare logo into a vector file with each letter as its own piece.
   - Trace the guitar mascot's line art into a vector file; add the sticker border.
   - Cut a few minutes from the placeholder track, small enough for the web, and work out the list of moments where notes land.
2. **The opening:** white screen, logo letters popping in, the language and music switches, click to continue.
3. **The poster top:** three layers, the bars that jump with the music, cinema bars on wide screens, the cuter phone version.
4. **Down the page:** programme path with song tags, guest band cards, good to know, the seats-sold bar, the last screen.
5. **Booking:** the five steps on one sliding strip. Build against `docs/api.md`. Until the server is up, use a stand-in that returns the same shapes.
6. **Tickets:** the stub, saving it as a picture, the no-QR version, "sit next to me".
7. **The art panel** for the preview.
8. **Staff screens**, in English. After the public side is solid.

## The bar to clear

- **Empty space is deliberate.** One thing to look at per screen.
- **Look at it for real.** Open every screen in a browser at phone size and at wide size, look at it, fix what is off, look again. A screen nobody has looked at is not done.
- **Smooth on a mid-range phone.** Animate only position, size and fade.
- **Respect "less motion".**
- **Works with a keyboard.** Focus is always visible.
- **Vietnamese first.** Test with real Vietnamese strings; accents break layouts.
- **A pressed button cannot be pressed twice. A failed request never looks like a success.**
- **No filler text.** `[copy needed]` where real words are missing.

## Rules that are easy to forget

- Placeholder pictures and the placeholder track are never committed. They show only on the private preview and always carry a "placeholder" label.
- The Kodomare logo is the band's own and may be committed.
- Nothing is in service. Preview mode only.
- Ask Dex only for things on the "always ask" list in `CLAUDE.md`. Make ordinary design calls yourself and note them.

## When you stop

Update the Web lines on `docs/board.md`. Say what a person can open and look at, and how.
