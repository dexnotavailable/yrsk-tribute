# web

The public site for the Yorushika tribute show: what is built, how to look at it, and why each tool was chosen. Owned by the Web lane. The brief is [docs/design.md](../docs/design.md); the lane's standing orders are in [docs/lanes/web.md](../docs/lanes/web.md).

**Status (1 Dec 2026):** the opening, the poster top, the page below it and the five booking steps are built, with placeholder art and sample content. Booking runs against a pretend server inside the browser that answers in the same shapes as the Supabase contract in [docs/api.md](../docs/api.md); the real Supabase back is built and switched off by default. "My tickets", the art panel and the staff screens are not built. Nothing is in service.

**The look is theme 3** (see "The look: theme 3" below): Dex turned down the first, sticker-style build on 1 Dec 2026.

## Look at it

```powershell
npm --prefix "A:\Dex\Projects\yrsk-tribute\web" run dev
```

Then open **http://localhost:5173**. First time on a fresh copy, run these two once before it:

```powershell
npm --prefix "A:\Dex\Projects\yrsk-tribute\web" install
```

```powershell
npm --prefix "A:\Dex\Projects\yrsk-tribute\web" run placeholders
```

The second one makes web-sized copies of the placeholder pictures and copies the traced mascot and the music cut into `web/public/placeholders/`. Git ignores that folder. Without it the site still runs: the mascot slot shows a dashed outline and there is no music.

To see it on a phone on the same Wi-Fi, use `run dev:lan` instead of `run dev` and open the "Network" address it prints.

### Shortcuts for looking at states

| Address | What you get |
|---|---|
| `/` | A first-time visitor gets the full opening. After that, the short one |
| `/?opening=first` | The full opening, every time |
| `/?opening=returning` | The short logo flash a returning visitor gets |
| `/?opening=none` | Straight to the finished page |
| `/?arrive=full` | The page assembling in layers, without the white screen in front |
| `/?bars=demo` | Every music bar held up, to see where each one sits |
| `/?bars=pulse` | The bars jumping one after another, with no sound needed |
| `/dat-ve` | Booking. A direct link, so it skips the opening |
| `/dat-ve?demo=tier` | Jumps straight to a booking step with a throwaway account and a filled basket. Also `details`, `seats`, `pay`, `expired`, `done` |
| `/dang-nhap` | Log in or create an account |
| `/ve-cua-toi` | A direct link that skips the opening (the page itself is not built) |

The small **preview** tab at the bottom left replays the opening, pretends to be logged in with tickets, flips the guest cards and fills the seats bar. It is for the team and is removed at go-live.

## What is where

```
index.html            the white screen and its loading line, inlined so it paints at once
src/styles/tokens.css every colour, typeface, size and timing. Change the look here
src/motion/           the springs everything moves with; smooth scrolling
src/i18n/vi.ts, en.ts every line of text, one file per language
src/data/event.ts     the facts about the show, each with where it came from
src/data/standin.ts   sample programme, guests and seats. Not real. Marked on screen
src/state/            remembered choices (language, music, seen the opening); stand-in login
src/audio/music.ts    the music and the list of moments where notes land
src/opening/          the opening sequence
src/poster/           the poster top, the header strip, the music bars
src/sections/         programme, guest bands, good to know, seats sold, the last screen
src/api/              the one door to the server: real (http.ts) or pretend (standin.ts), same shapes
src/booking/          the booking strip. store.ts holds everything the five steps know and do
src/components/       button, switch, tag, flip card, fill bar, placeholder label
src/preview/          the team's preview tab
scripts/              how the assets were made, and the screenshot tool
```

### Talking to the real backend (Supabase)

By default a pretend server inside the browser answers, so the site can be looked at with nothing else running. Screens that show its answers carry a "máy chủ giả lập" label.

The real backend is the Server lane's Supabase project. Its address and public key live in one file, `web/site.config.json` (`"backend": "standin"` or `"supabase"`); no address is written into the code. To try the real one in a tab without editing anything, add `?backend=supabase` to the address (`?backend=standin` goes back). Supabase's "Confirm email" switch has been off since 2 Dec 2026; the real backend stays off by default only until Dex approves creating preview test accounts on the hosted project.

- `node scripts/check-standin.ts` runs the pretend server through a whole booking: 24 checks against the contract.
- `node scripts/check-supabase.ts` asks the hosted project four read-only questions (clock, tiers, hall, seats sold) and checks the shapes. It writes nothing. On 1 Dec 2026 it answered: preview clock on, Early Bird and VIP on sale, 400 free seats, none sold.

supabase-js (57 kB gzipped) is fetched only when the real back is chosen.

#### Verified Supabase contract points (from Server)

- **Realtime & column grants:** `seats` and `orders` are in `supabase_realtime` with safe column-level grants (`blocked` and `blocked_reason` excluded).
- **`update_me` null handling:** `null` / omitted fields are left untouched; an empty string (`""`) returns `400 bad_request`.
- **`42501` vs `PT403`:** `42501` maps to `login_needed` when logged out and `not_allowed` when logged in on service-only RPCs (`PT403` is used for staff RPCs).
- **Existing-email sign-up:** with `Confirm email` off, `signUp` with an existing email returns `422 user_already_exists` directly.
- **Password minimum length:** Supabase Auth defaults to 6 characters; Web's 8-character UI floor is compatible (bumping the Dashboard minimum to 8 is recommended).
- **`error.hint` shape:** always JSON on `PTxxx` contract refusals (`'{}'` minimum); raw Postgres errors have `null` or non-JSON `hint`.

## Tools, and why these

Checked on 1 Dec 2026 against each project's own docs and npm page. Sizes are minified and gzipped.

| Job | Chosen | Size | Licence | Why |
|---|---|---|---|---|
| Fluid animation, sequencing | **Motion** 14 (`motion/react`) | about 29 kB the way we load it | MIT | Real springs that can be interrupted mid-flight and carry on from where they are, which is what "fluid" means in practice. Moves and fades run off the main thread, so the opening stays smooth while fonts and music load behind it. One engine for pops, sequences (`animate([...])` with offsets), scroll-linked movement and, later, the booking strip where a chosen card travels with you (`layoutId`) |
| Smooth scrolling | **Lenis** 1.3 | 6 kB | MIT | Smooths the mouse wheel on computers and leaves phones on their own native scrolling. Keeps the real scroll position, so sticky things and anchors still work. Switches itself off for "less motion" |
| Drag, pinch, zoom (the seat map) | **react-zoom-pan-pinch** 4.4 | 18 kB | MIT | Has everything the seat chart needs in one piece: pinch, wheel, glide to a stop, plus and minus, and zoom-to-an-element for "sit next to me". Still released monthly. It loads only on the booking page |
| Hand-drawn line wobble | **No library.** Three pre-drawn frames | 0 | ours | The mascot's line is traced three times with tiny differences, and the page flips between them about 7 times a second. That is how hand-drawn animation really works, and it costs nothing while running. A live filter would redraw the picture every frame on a cheap phone |
| Layered tilt | **No library.** About 60 lines on Motion's springs | 0 | ours | We need three layers moving by different amounts, not one card tilting. The tilt libraries tilt a single box, and two of the three have had no release since 2023 |
| Sound in step with animation | **No library.** The browser's own `<audio>` plus a note list | 0 | ours | The track streams like any audio file. The moments where notes land are worked out ahead of time, and the page only walks down that list in step with the clock. Nothing is analysed live. A Web Audio volume node does the fades, because iPhones ignore the normal volume setting |
| Pages and links | **wouter** 3 | 3 kB | Unlicense | Four addresses do not need a big router |
| Fonts | **Fontsource**: Inter, Newsreader, Shippori Mincho B1 | per font | OFL | Served from our own files. No request goes to Google, and each font is split so a visitor only downloads Latin and Vietnamese. The Japanese face is fetched only when the programme is on the page |
| Talking to the backend | **@supabase/supabase-js** 2 | 57 kB, only when used | MIT | The Server lane's backend is Supabase; its own library handles login, the database calls and the live seat map |
| Styling | Plain CSS with variables | 0 | — | The brief asks that colours and fonts "change in one file". That file is `tokens.css` |
| QR pictures | **qrcode-generator** 2 | 7 kB | MIT | The site draws each ticket's QR from its code (`src/api/qr.ts`), as the contract asks. It never loads on the front page |
| Stack | React 19, Vite 8, TypeScript 7 | — | MIT / Apache | The default in the spec. No reason found to change it |

### Looked at and turned down

- **GSAP** (27 kB). The best timeline tool there is, and free since 2025. Turned down for two reasons: its licence is Webflow's own, not open source, and can change for future versions; and it animates on the main thread, where a busy page makes it stutter. Motion's sequences cover what the opening needs.
- **anime.js** 4 (MIT, 40 kB). Good timelines, but no React bindings and no interruptible springs.
- **rough.js** for wobble. It makes everything look sketched with a pen, twice over. Our controls are cut paper, not pen sketches. No release since 2023.
- **Howler** and **Tone.js** for sound. Howler has had no release since 2023 and solves problems we do not have (sound sprites, old browsers). Tone is 77 kB of synthesiser.
- **@use-gesture**, **d3-zoom**, **@panzoom/panzoom** for the seat map. The first two leave the glide and zoom-to-seat for us to write; the third has no glide. `@use-gesture` has been quiet since March 2024.
- **atropos**, **vanilla-tilt**, **react-parallax-tilt** for tilt. See the table.
- **Asking iPhones for tilt permission.** iOS shows a system pop-up before a page may read the phone's tilt. A permission pop-up on the first screen is the opposite of cute, so we never ask. Android tilts without asking. iPhones get a gentle shift as the poster scrolls away instead.

### What the front page weighs

Measured from a production build on 1 Dec 2026 (theme 3): the script is 169 kB gzipped (React about 58, Motion about 55, the site itself about 40, Lenis and the router about 9) and the styles 8 kB. Booking is a separate 29 kB file, loaded only on `/dat-ve`. The white screen does not wait for any of it. Fonts and the music load after it. The Japanese typeface is cut into about 120 slices of at most 100 kB, and a browser fetches only the slices holding the characters on screen.

Motion came out heavier than its own docs suggest (55 kB, not 29), because the poster and the tags use its `animate()` and scroll tools as well as the basic components. That is the first place to look if the page needs to get lighter.

## What good motion feels like

Studied before building, from the people known for it. The full notes with links are summarised here; the numbers live in `src/motion/springs.ts`.

| Rule we adopted | From |
|---|---|
| Things can be interrupted at any moment and carry on from where they are, keeping their speed. Nothing has to finish before the page listens again | Apple, "Designing Fluid Interfaces" (WWDC 2018) |
| Springs, not fixed curves, for anything that travels. Since theme 3 they barely overshoot: things glide in and settle | Material 3 spring tokens, tuned calmer for a tribute |
| Things arrive with a short rise and a fade, never from nothing. Leaving is quicker than arriving and never eases in | Emil Kowalski, "7 Practical Animation Tips" |
| A pressed button gives a little at once (about 110 ms) and comes back. Frequent actions stay under 300 ms; only rare moments, like the opening, take longer | Emil Kowalski, "Great Animations" |
| One thing is the star at a time. The rest of the screen holds still | Disney's "staging", as applied by the Family app |
| Things come from where they were. The sky pours in from the exact point you clicked | Benji Taylor, "Family Values" |
| Tied to music: small, fast up (about 70 ms), slow soft fall, fired slightly early so the picture lands with the sound. Never the same size twice | osu!'s menu logo (`OsuLogo.cs` in the open source) |
| Only position, size and fade are animated, so a mid-range phone keeps up | Everyone |

Kept from the first round: the osu! timing for the bars, the iPhone switch's knob that stretches while held, the "continue" line that breathes while it waits, and the sky growing from the point you tapped.

What makes motion feel cheap, and is avoided here: everything fading in as you scroll, things popping out of nothing, hover effects on everything, the same pulse on every beat, animations you have to sit through.

## The direction (2 Dec 2026)

Worked out with Dex screen by screen, after he turned down the first, sticker-style build ("way too AI templated", "too wonky", "not tranquil enough for a tribute"). Every screen follows these. When a choice is unclear, these decide it.

**A quiet, cinematic tribute that sells with confidence.**

1. **Space and focus first.** One thing to look at per screen, with room around it. Layouts change shape between computer, upright phone and sideways phone instead of only shrinking. Nothing is squished or clipped at any size.
2. **Reading order is the hierarchy.** Title, then band, then date and place, then the action, top to bottom on one centred line. The brand is read, never tucked in a corner. Utility controls (language, sound, log in) live in corners, never the middle.
3. **Neutral, with colour that means something.** Black, white and navy carry the page. Colour appears where it says something: the flags, the logo's plum and brick, the artwork. Black (`--black`) is the cinema bars, the main button and the dark end screen, like end credits.
4. **Solid, minimal objects.** Flat, no shadows, no tilts. A control gets a confident outline only when it needs to feel contained (the language switch). The thing itself is the control: the flag is the switch's knob, the speaker is the sound button. Labels sit inside controls, not around them.
5. **Type.** Inter for everything functional, with real weight where it sells: action buttons at 800. One italic serif accent (Newsreader) where emotion belongs, such as *Tribute* in the title; used rarely. Brand marks always come from the original files, never a font.
6. **Motion is cute but quiet.** Small squishes and pops on things you touch; arrivals slow enough to be seen. Nothing follows the mouse. Ambient motion is slow and automatic. The title and the main subject stay still.
7. **Less on screen.** One subtitle, a bare button, no stacked labels, no outline tricks tinted to match a background. Placeholder marks only where the rules require them.

### What was decided on each screen

- **Opening.** White screen; the original logo letters pop up one by one with a small bounce, slowly enough to be seen; then the language switch with "Ngôn ngữ / Language" above it; then "Bấm để tiếp tục". The sound button sits top-right from the start and starts on.
- **The language switch.** One box, 80 × 34, square corners, 2 px navy frame on white (solid white with no frame on dark or colour). The knob is the flag of the chosen language; on a click it slides across with a small squish, turns into the other flag on the way, and the code (VN or EN) appears where it left: Vietnamese reads "VN" then the flag, English reads the flag then "EN". A rounded version and the solid and outlined versions live in the preview's art panel.
- **The sound button.** The speaker itself, no box, in a 44 px tap area. On: two sound waves that pulse gently with the music. Off: the waves fold away and a small × appears.
- **Poster.** Computers and sideways phones: a letterbox; the frame keeps a 2:1 shape and black fills the rest top and bottom. Upright phones: full screen, no bars. "Đăng nhập" top-left, language and sound top-right. The masthead: **YORUSHIKA** in heavy Inter capitals with *Tribute* in italic Newsreader tucked under its right end, navy letters; the character stands in front of the name with only its U passing in front of it, and behind *Tribute*. The Kodomare logo, readable, right under the title. "Chủ nhật, 11 tháng 4 — Rạp Đại Nam" right above a bare, heavy black "Đặt vé" that never shrinks. The background sways slowly by itself.
- **Not now:** the music bars on the title letters (Dex wants to find their place first), anything following the mouse, a white fade over the background. The background pictures tried (wheat and moon toned to the site, flower field, water plane) are references; the toned wheat and moon stands in until the team's own art.

## Design calls made in this lane

Ordinary calls, made without asking, so they are easy to find and overrule.

- **The white screen is real HTML in `index.html`,** not part of the app, so it paints before any script arrives. Its loading mark is a plucked guitar string.
- **The sky arrives from the click.** After "continue", Sky blue grows as a disc from the point that was clicked or tapped.
- **Music on the opening screen is a choice, not a sound.** The switch there only records on or off. Sound starts when the page opens. The small switch in the header starts and stops it at once.
- **Music defaults to on,** as the brief says ("when the visitor leaves it on").
- **A returning visitor's music starts on their first touch.** Browsers allow nothing sooner.
- **The logo in the header is one colour** (Paper on the Night bar, Ink on Sky). Plum and brick stay on the opening screen, as the brief says.
- **Only two letters pass in front of the character,** and both cross its arms or guitar, not its white body: with no shadows allowed, white letters on a white body would lose their shape.
- **One bar per letter, twelve in all.** Low notes move the left letters, high notes the right ones, so the word plays like a keyboard.
- **Phones get no tilt pop-up.** See above.
- **Smooth scrolling is light** (a short catch-up). Part of this crowd plays rhythm games and notices lag.
- **Sections do not animate in as you scroll.** Only objects move: guest cards turn, the bar glides to its value.
- **The seats bar is Ink on Haze.** Marker means "yours"; the hall filling up is everyone's.
- **Addresses are Vietnamese without accents:** `/dat-ve`, `/ve-cua-toi`, `/dang-nhap`.
- **The loading line's fade is plain CSS,** not the animation engine, so it is certain to be gone once "continue" shows.
- **Booking asks for log-in first,** because every booking call on the server needs one (docs/api.md). Google and Facebook are drawn but switched off until the domain exists.
- **With every ticket seated, tapping another seat moves the one picked first.** No dead taps.
- **Mixed tiers take seats in the order picked,** VIP tickets first. Any tier works with any seat, so nobody has to match them by hand.
- **No invite parcel yet.** Invite codes are not in the server's contract, and a parcel with nothing real inside would be filler.
- **The seats-sold bar reads the server's count.** With the pretend server it shows the pretend numbers and says so.
- **The preview tab is in English,** like the staff screens. Per-item "placeholder" labels stay only on pictures and sample content, not on the poster or header.
- **The Japanese typeface loads with the programme,** not with the page: its stylesheet alone weighs more than all the site's other styles.

## Assets, and how to remake them

| Asset | Where | Made by |
|---|---|---|
| Kodomare logo, stacked, 8 letters as 8 pieces | `art/brand/kodomare-logo-stacked.svg` and `src/assets/kodomareLogo.ts` | `scripts/trace-logo.py`. Matches the PNG to 99.7% |
| Kodomare logo, wide | `art/brand/kodomare-logo-wide.svg` | Same script. 7 pieces, not 8: the M and R are joined in the artwork |
| Mascot line art with a white border | `art/placeholders/derived/mascot-guitar.svg` (not in git) | `scripts/trace-mascot.py`. It has three line frames for a wobble theme 3 no longer uses; the site shows one, still |
| Music cut, 3 min 20 s, 2.5 MB | `art/placeholders/derived/audio/music-placeholder.m4a` (not in git) | `scripts/cut-music.py`. Cut 18:49 to 22:09 of the original |
| The list of 489 moments where notes land | `...audio/music-placeholder.hits.json` (not in git) | `scripts/find-hits.py` |
| Web-sized placeholder pictures | `web/public/placeholders/` (not in git) | `npm run placeholders` |

The Python scripts run with `uv`; each one's first lines give the exact command.

Known rough spots: the mascot's line came out a little heavier than the original and the guitar's bridge is clumpy, because the source is a small soft JPG. It is a stand-in until the artist's own drawing arrives. The first note in the hit list (0.05 s) may be a start-of-file artefact.

To hear whether the hits sit on the notes: `D:\Dex\Temp\yrsk-web\audio\check-clicks.mp3` is the first minute with a tick on every hit. Two other cuts that scored nearly as well, if this one does not suit: 14:42 to 18:41, and 5:13 to 8:29 of the original.

## Placeholder rules

- Placeholder pictures and the placeholder track are other people's work. They are never committed, are shown only on the private preview, and each carries a visible "placeholder" label on screen.
- The sample set list, guest cards and seats bar carry a "nội dung mẫu" label.
- The Kodomare logo is the band's own and is committed.

## Waiting on Dex

- **A read-through of every line in `src/i18n/vi.ts`.** Labels and the three "good to know" facts were written from the spec. Gaps are marked `[copy needed]`: the parking sentence and the three seats-bar rewards.
- **The sample set list** in `src/data/standin.ts` uses real Yorushika titles only to test Japanese type. It is not the programme.
- **Listening to the music cut** and saying whether the bars feel in step.
- **A read-through of the booking lines** (the block marked "Booking" in `src/i18n/vi.ts`), including the words for each error.

## Not built yet

"My tickets" (the stub, saving it as a picture, the no-QR version, "sit next to me"), the art panel for flipping pictures per spot, the invite parcel, codes and merch on the pay step (all three wait for calls the server has only planned), Google and Facebook log-in (waits for the domain), and the staff screens.
