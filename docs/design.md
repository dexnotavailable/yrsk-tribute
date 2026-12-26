# How the site looks

**19 Dec 2026 · REQ-021 · full-site preview only.** The shoreline replaces the older full-site opening and letterboxed poster below. The public teaser and Wave 2 flow stay separate. See [the original shot and render notes](../art/shore/README.md).

- Start on the poster. Keep the title upper left, the boxed language switch upper right and a single ink ticket centred near 80% of the viewport height. No subtitle or loading interstitial. Account and sound controls sit just below the shot.
- The current lockup combines the existing team mark and provisional typesetting. Swap the lockup in `ShoreTitle.tsx` when hiwaeri supplies the final artwork. Keep lettering out of the motion plates and retain the accessible title.
- The old opening is still available explicitly at `/?opening=first` or `/?opening=returning`. Motion can be paused; reduced motion or data saving uses the matching still. No change to checkout or the sales switch.

The look and feel of the public site: mood, colours, type, layout, motion, and what the artists deliver. The Web lane builds from this page. Its build notes, screen by screen and with every small design call, are in `web/README.md`.

**Version 3.4, 6 Dec 2026.** "What is live now" gains "Light on any device": nothing reacts to the pointer while its screen moves, and a page at rest holds no extra graphics layers. It also gains "Back means back" (REQ-011).

**Version 3.3, 5 Dec 2026 (evening).** "What is live now" is updated for the second polish pass (REQ-009): screens change by travelling instead of fading, the discount is a ticket, the flag language switch is back, and the city line sits inside the title.

**Version 3.2, 5 Dec 2026.** The Phase 1 teaser and survey that are live on `kodomare.com` now have their own section, "What is live now", below. It is the accurate description of the live pages. The rest of this page still describes the full Phase 2 site as planned on 2 Dec, and differs from the live teaser in places (the teaser uses a dark matte ground, Be Vietnam Pro, and the band's 2027 logo).

**Version 3.1, 2 Dec 2026.** Dex went through the built site screen by screen with the Web lane and set seven rules (below). Changes from version 3 that he approved there: black instead of navy for the cinema bars, the main button and the end screen; no bars on upright phones; the title is "YORUSHIKA *Tribute*" with the Kodomare logo under it; a bare booking button; a vertical programme; no motion that follows the mouse; the music bars are off until he places them.

**Version 3, 1 Dec 2026.** Dex saw the first build and called it far too templated and too wonky to sell at a premium or to feel right for a tribute. His words:

1. "keep it clean and straight, no shadow for buttons, keep stuff aligned and nice looking, right now this is wayyyy too ai templated"
2. "make the font less playful where it matters, something clean and trustable, especially for the opening, switch it over to the font in the ref, and that creative placement too"
3. "again the theme right now is wayy too wonky, does not make for something that would sell for a premium and definitely does not feel tranquil enough for a tribute"

So version 2's paper objects with hard shadows, hand-cut edges, tilts, swinging tags, thumping stamps and bounces are gone.

## The look in one line

**A quiet, cinematic tribute that sells with confidence.**

## What is live now (Phase 1 teaser and survey)

Polished on 5 Dec 2026: four rounds with critics (REQ-006), then a second pass on Dex's notes the same evening and a performance pass on 6 Dec (REQ-009). The decisions are in `docs/decisions.md` under that date.

- **Ground and ink.** Dark matte `#191B20`, bone-white type, Be Vietnam Pro. Flat, straight, square. No shadows, glows or tilts.
- **The teaser, top to bottom.** The title artwork by the team's artist with "HÀ NỘI · 2027" set into its lower left, then the one button, the discount line, open space, the Kodomare logo as the band's signature, and a one-line footer. On the teaser the band signs at the bottom; this is the one place that departs from rule 2's order.
- **The city line balances the title.** The artwork is heavy on its lower right, where the script "Tribute" hangs under the last letters. "HÀ NỘI · 2027" fills the empty lower left: flush with the wordmark's left edge, standing on the script's baseline. Wordmark on top, city left, script right.
- **The title draws itself in.** Her artwork is shown as she made it, uncovered along 44 pen strokes in a hand's order: the girl, then YORUSHIKA letter by letter, then "Tribute". About 3.5 seconds. The logo signs after the pen stops, letter by letter with a small bounce.
- **Nobody waits.** The button works from the first frame. Any tap, key or scroll settles the opening. It plays once per browser session. People who asked their phone for less motion get the finished page in one fade.
- **Pace.** A little slow, deliberate. Presses answer at once. Things you can press lift 2px on hover and sink a little when pressed.
- **Screens change by travelling.** Nothing fades out between screens. Going forward, the pieces of the current screen fly out past the edges, growing as they pass, and the next screen comes up from depth: small and dim, then full size and bright by half-way. Going back is the reverse: the screen shrinks away and the previous one's pieces return from beyond the edges. About 0.84 seconds for a whole screen, about half a second between questions. The language switch stays where it is throughout. Rule 6's "the title stays still" holds while a screen is at rest. With reduced motion, screens change with a short plain fade.
- **Back means back.** The phone's Back button steps back one screen, the same move as "Quay lại": question, the question before, gate, homepage, and only then out of the site. Answers so far stay picked, and a reload stays on the same question. After the survey is sent, Back from the finish screen is the homepage.
- **Light on any device.** A screen takes no pointer while it moves, so nothing flips to its hover look in mid-flight; a tap during the arrival still reaches the control under it. Pieces get a graphics layer only for the move and give it back after. Hover never changes opacity. New motion follows the same three rules.
- **The logo swings.** Leaving the homepage, the signature at the bottom whips off the left edge with a stretch, and the small mark comes in from the same side at the top-left corner, overshoots a little and settles. Coming back runs the mirror.
- **The language switch** is the boxed flag switch, top right, solid white on the dark ground: the same one the full site uses.
- **The gate.** One column: back, the heading, one line, four sign-in buttons built the same way, then a quiet "Tiếp tục ẩn danh". "Dùng email" opens on Register; an email that already has an account moves to Log in with the fields kept.
- **The survey.** One question per screen. No card numbers, no counter, no tips. A hairline shows progress beside the back control. A picked card turns bone-white with a tick; multi-choice cards carry a box. Single-choice answers move on by themselves.
- **The discount ticket.** The finish screen and the returning homepage share it. Bone paper, a dotted cut line with a half-circle notch at each end. Main part: the percentage as the big number, the invite link printed along the bottom. Stub: a progress track from the base discount at the top down to the cap, one node per friend, with the friend count above it. When a friend's survey counts, the line inks down to the next node, the node is punched and its paper dot falls away, and the number steps up; at the cap a "TỐI ĐA" / "MAX" stamp lands. The first time it is seen the ticket feeds out of a slot. Copy-link and share buttons sit under it. Ink on bone only.
- **The ticket travels with you.** Going from the finish screen to the homepage, the ticket and the buttons under it glide to their new place while the lines around them leave and arrive like any other screen. Nothing on the ticket plays again on arrival. Someone who signs in on the finish screen sees one line, "Đang gắn ưu đãi vào tài khoản…", hold the place of the sign-in buttons, then the ticket feeds out.
- **Icons.** One drawn set (16px grid, 1.5px line, flat ends, sharp corners) in `web/src/components/icons/`. An icon goes on a button only when it helps: an arrow on the main button, a tick on submit, copy and share on the invite link.
- **Words.** Every line is a fact the visitor needs or an action. Nothing reassures about a worry nobody raised.

## The seven rules

Set by Dex on 2 Dec 2026. Every screen follows them. When a choice is unclear, they decide it.

1. **Space and focus first.** One thing to look at per screen, with room around it. Layouts change shape between computer, upright phone and sideways phone instead of only shrinking. Nothing is squished or clipped at any size.
2. **Reading order is the hierarchy.** Title, then band, then date and place, then the action, top to bottom on one centred line. The brand is read, never tucked in a corner. Utility controls (language, sound, log in) live in the corners, never the middle.
3. **Neutral, with colour that means something.** Black, white and navy carry the page. Colour appears where it says something: the flags, the logo's plum and brick, the artwork. Black is the cinema bars, the main button and the dark end screen, like end credits.
4. **Solid, minimal objects.** Flat, no shadows, no tilts. A control gets a confident outline only when it needs to feel contained (the language switch). The thing itself is the control: the flag is the switch's knob, the speaker is the sound button. Labels sit inside controls, not around them.
5. **Type.** Inter for everything functional, with real weight where it sells: action buttons at weight 800. One italic serif accent (Newsreader) where emotion belongs, such as *Tribute* in the title, used rarely. Brand marks always come from the original files, never a font.
6. **Motion is cute but quiet.** Small squishes and pops on things you touch; arrivals slow enough to be seen. Nothing follows the mouse. Background motion is slow and runs by itself. The title and the main subject stay still.
7. **Less on screen.** One subtitle, a bare button, no stacked labels, no outline tricks tinted to match a background. Placeholder marks only where the rules require them.

Under all seven sits the rule from the start: **deliberate empty space.** The page is not short of detail; the detail is placed, and the emptiness around it sends the eye where it should go. If a screen feels busy, take something away before making anything smaller. And **one grid**: every edge lines up with something.

## The references and what each one gives us

Copies are in `art/refs/` on this PC (not in git; they are other people's work).

| Reference | What we take from it |
|---|---|
| "One Planet" concert poster | The layering at the top of the page: a huge word, the picture standing inside it, small lines of text |
| "LOVE" tulip poster | The same layering, done softly: one big word sitting behind the picture. Cream and pale blue |
| "Mặt trời" banner | Proof the calm mood works in Vietnamese: pale sky, a graceful serif with accents, tiny wide-spaced sans beside it |
| Japanese summer page ("六畳半の夏") | Thin line frames, a band of sky, vertical Japanese |
| Grid of page layouts | How the lower sections are composed: big blocks and plenty of empty space |
| The guitar mascot drawing | The character's line style |

## Mood: tranquil, with a little ache

Yorushika's songs are summer skies, walks home and missing someone. The site should feel like that: quiet, light and careful, never loud, never wonky. The mascot and the small touches keep a little warmth; the page around them is calm.

## Colours

Working values, set by the Web lane inside Dex's direction (`web/src/styles/tokens.css`).

| Name | Hex | Used for |
|---|---|---|
| Black | `#0A0A0A` | The cinema bars, the main button, the dark end screen |
| Ink (navy) | `#14224A` | All text, thin lines, the poster title |
| Paper | `#F6F5F1` | The page below the poster. Cards and tickets |
| Cloud | `#FFFFFF` | Panels on Paper. Text and the language switch on dark |
| Sky | `#8EAFD2` | The poster's ground where there is no picture |
| Haze | `#DBE6F1` | Soft bands, quiet panels, things not yet available |
| Marker | `#F0DC82` | Only for what is yours: chosen seats, your tier, your tickets |
| Night | `#0B1437` | Kept for quiet panels on dark. No longer the end screen |

Used rarely: **Leaf** `#1F8F4E` for "paid", **Coral** `#E5533F` for errors, **Alarm red** `#D8342B` for the staff money graph only. The Kodomare logo keeps its own plum `#483650` and brick `#A14A51`.

Contrast, checked by calculation. 4.5 passes for normal text, 3 for very large text.

| Pair | Ratio |
|---|---|
| Paper on Black (the main button) | 18.3 |
| Cloud on Black (text in the bars) | 19.8 |
| Ink on Paper | 14.2 |
| Ink on Haze | 12.2 |
| Ink on Marker | 11.2 |
| Ink on Sky | 6.8 |

The title is now navy, so the version-3 problem of white letters on Sky (2.3, unreadable) is gone. Where a picture sits behind the title, the picture has to stay light there; check it each time the art changes.

## Type

| Typeface | Used for |
|---|---|
| **Inter** | Everything functional: the title capitals, buttons (action buttons at 800), forms, numbers, small print. Full Vietnamese |
| **Newsreader** | The one italic accent, such as *Tribute* in the title. Song titles, a line on the ticket. Rarely |
| **Shippori Mincho B1** | Japanese song titles, set vertically where there is room. It has no Vietnamese and never sets Vietnamese |

Rules:

- No all-capitals in Vietnamese. Accents stack on capital letters and collide with the line above. "YORUSHIKA" is a name and may be capitals.
- Line spacing of at least 1.6 for Vietnamese body text.
- Weights stay few and steady. Size and space make hierarchy, not decoration.
- Body text 17px on a phone, nothing below 14px.
- Brand marks are the original artwork, never typed in a font.

## The band's mark

The Kodomare logo is hand-cut letters in plum with two brick-red Os. Copies are in `art/brand/`: a wide version and a stacked one, each traced into a vector file with every letter as its own piece, so the letters can arrive one at a time. It appears on the opening screen and under the poster title, always in its own colours and always readable. It is no longer in the header.

## The opening

What a first-time visitor sees, in order.

1. **A white screen** with one small loading line. The sound button sits top-right from the start, and starts on.
2. **The Kodomare logo arrives,** the original letters popping up one by one with a small bounce, slowly enough to be seen.
3. **The language switch,** with "Ngôn ngữ / Language" above it.
4. **"Bấm để tiếp tục"** ("Click to continue"). A click or tap anywhere carries on.
5. **The logo leaves and the main page comes together:** the sky, the title, the character, the logo, the date line, and the booking button last.

The controls:

- **Language switch.** One box, 80 × 34, square corners, a 2px navy frame on white (solid white with no frame on dark or colour). The knob is the flag of the chosen language. On a click it slides across with a small squish, turns into the other flag on the way, and the code appears where it left: "VN" then the flag for Vietnamese, the flag then "EN" for English.
- **Sound button.** The speaker itself, no box, in a 44px tap area. On: two sound waves that pulse gently with the music. Off: the waves fold away and a small × appears.

Rules:

- The white screen is almost weightless, so it shows instantly. Fonts, pictures and the music load behind it. "Continue" becomes active when the page is ready.
- The click is also what lets the browser play sound. Browsers refuse to start music before a person has touched the page.
- Both choices are remembered. A returning visitor gets a short flash of the logo and goes straight in.
- A link straight to booking or to "my tickets" skips the opening.
- Colours here are nearly none: white, the logo's plum and brick, the flags.

```
┌──────────────────────────────┐
│                          🔈  │
│                              │
│          K O D O             │
│          M A R E             │
│                              │
│      Ngôn ngữ / Language     │
│        ┌──────────────┐      │
│        │ VN      [★]  │      │
│        └──────────────┘      │
│                              │
│       Bấm để tiếp tục        │
│                              │
└──────────────────────────────┘
```

## The top of the page

This is the poster. Everything sits on one centred line, read top to bottom: title, band, date and place, the button.

- **The title:** **YORUSHIKA** in heavy Inter capitals, with *Tribute* in italic Newsreader tucked under its right end. Navy letters. This is the working name; the drawn title from the artist replaces it.
- **The character** stands in front of the name, with only its U passing in front of the character, and behind *Tribute*.
- **The Kodomare logo,** readable, right under the title.
- **One date line,** the only subtitle: "Chủ nhật, 11 tháng 4 — Rạp Đại Nam" (in English "Sunday 11 April — Rạp Đại Nam").
- **"Đặt vé",** right under it: bare (no price beside it), heavy, black, and it never shrinks. Dex wants it to be "the button that sells".
- **Corners:** "Đăng nhập" top-left; language and sound top-right.
- **The background** is a picture that sways slowly by itself. Until the team's own art exists, a toned wheat-field-and-moon picture stands in.

### Computers and sideways phones: a letterbox

```
████████████████████████████████████████████████████████████████
█  Đăng nhập                                   [VN ★]    🔈    █
████████████████████████████████████████████████████████████████
│                                                                │
│                   Y O R U S H I K A                            │
│               (character in front)   Tribute                   │
│                                                                │
│                       [Kodomare logo]                          │
│                                                                │
│              Chủ nhật, 11 tháng 4 — Rạp Đại Nam                │
│                      ████ Đặt vé ████                          │
│                                                                │
████████████████████████████████████████████████████████████████
████████████████████████████████████████████████████████████████
```

- The picture keeps a 2:1 frame; black bars fill the rest of the screen above and below, like a wide film. Dex: "switch to black, again its supposed to be cinematic".
- The top bar holds the corner controls in white.
- Once you scroll, the header becomes a solid black bar and the page continues on Paper.

### Upright phones: full screen

```
┌──────────────────────┐
│ Đăng nhập  [VN★]  🔈 │
│                      │
│   Y O R U S H I K A  │
│  (character) Tribute │
│                      │
│   [Kodomare logo]    │
│                      │
│ Chủ nhật, 11 tháng 4 │
│    — Rạp Đại Nam     │
│ ┌──────────────────┐ │
│ │      Đặt vé      │ │
│ └──────────────────┘ │
└──────────────────────┘
```

- No bars. The picture fills the screen; the corner controls sit on it.
- The button sits where a thumb reaches.

## Down the page

Below the poster the page turns to Paper, with wide margins and one idea per screen.

- **Programme.** A vertical timeline with a stop for each set. Each stop lists its songs; a hidden song shows as a question mark until it unlocks. Japanese titles can run vertically beside it.
- **Guest bands.** One card each. Until its reveal date a card is face down with "sắp công bố". On the day it turns over.
- **Good to know.** Three plain facts: all ages, parking, no refunds.
- **The end screen is black,** like end credits, with the booking button and the support address.

## Controls: flat and solid

- **Flat fills.** No shadows, no glass, no glow, no gradients, no hand-cut edges.
- **Square corners.**
- **Everything aligned** to the grid. Nothing tilted.
- **The main button is solid black** with white text at weight 800. Other buttons are outlined.
- **Touch gets a small squish or pop.** Nothing moves on its own when you hover.

| Piece | Looks like | Used for |
|---|---|---|
| Button | A flat rectangle | Every action. The main one is solid black |
| Tier card | A flat card with a thin line, perks in rows | The tier step. The one you pick fills with Marker |
| Tag | A small outlined label | Seat labels, discount codes |
| Path | A thin line with stops | The programme. The five booking steps |
| Bar | A thin fill bar | Time left on a seat hold. Early Bird tickets remaining. Seats sold |

## The booking steps

The five steps sit on one strip that slides sideways. A thin path at the top shows where you are.

1. **Your details.** Three fields.
2. **Tier.** Flat cards. The one you pick fills with Marker. Early Bird shows a bar of tickets left.
3. **Seats.** The hall drawn in thin lines. A free seat is an outlined square, yours is filled Marker, a taken seat is filled pale grey. Pinch, drag, or use the plus and minus buttons. A bar at the bottom holds your seats and the total.
4. **Pay.** The total, the QR, and rows for account number, amount and transfer note, each with a copy button. A bar shows the time left on your seats.
5. **Done.** A quiet "paid" mark in Leaf green and the mascot. Then your invite code.

## The ticket

A clean stub: a strip of art across the top, row and seat set large, the name, the date and place, a thin dashed tear line, then the QR.

Every ticket has a second version with no QR, for posting. A "Khoe vé" button saves it as a picture.

## The mascot

A line-drawn character. For now the guitar drawing Dex supplied stands in; the team's artist draws the real one. It is where warmth and a little playfulness are allowed.

Where it appears: inside the poster, beside empty states ("no tickets yet"), waiting with you during payment, on the "paid" screen, and on the staff check-in screen when a ticket is good.

It needs a handful of poses: standing, waiting, cheering, pointing, sleeping.

## Motion

Cute but quiet. Nothing snaps hard, nothing wobbles, nothing follows the mouse.

- **Only the background moves by itself,** slowly. The title and the character stay still. Mouse and phone-tilt depth are out (Dex, 2 Dec 2026).
- **Things you touch answer** with a small squish or pop.
- **Arrival.** When the page opens, the pieces come together slowly enough to be seen. Once.
- **Booking is one strip.** Each step slides into the next. What you chose travels with you: the tier shrinks into the header, picked seats settle into the total bar.
- **The seat chart moves like a map.** It glides to a stop and zooms under your fingers.
- **Smooth on a cheap phone.** Only position, size and fade are animated.
- **For people who asked their phone for less motion,** everything is instant and the background stays still.

Not doing: every section fading in as you scroll, things floating about for no reason, hover effects on everything, animations you have to sit through.

## Music and the bars

Music plays on the site and starts on; the visitor can turn it off. For now it is a piano cover used as a placeholder (`art/placeholders/audio/`); the band's own recording replaces it. The site uses a short cut of it, looped.

**The music bars are off for now.** Dex wants to find their place before they come back. When they do, they follow what was worked out in version 3:

- Few, thick, solid bars that only move when a note lands: up fast, down slow, never the same size twice.
- Where the notes land is worked out ahead of time from the audio file and saved as a small list, so the page only plays the list back. It costs almost nothing while the page runs.
- Nothing runs when the music is off, the tab is hidden, or the visitor has asked for less motion.

## Placeholder art

Dex collected 34 stand-in pictures and the guitar mascot so we can see what suits each spot before the team's own art exists. They live in `art/placeholders/`. The rules are in that folder's README: never committed, always labelled, private preview only, all replaced before go-live.

| Spot | Stand-in now |
|---|---|
| The poster background | `A_yorushika/yorushika_wheatfield_moon`, toned to the site's colours. Also tried: a flower field, a water plane |
| The character inside the poster | `D_mascot_sprites/mascot_guitar_cutout` |
| Guest band cards | The square covers in `A_yorushika/` |
| Ticket strip and link preview | `B_scenery_4k/mountain_lake_sunset`, `B_scenery_4k/turquoise_bay_pier` |
| Mascot moments | The chibis in `D_mascot_sprites/` |

The preview gets a small art panel, visible only in preview mode, to flip the picture in each spot and to try control variants on the real page. It is removed at go-live.

## What the artists deliver

**Every visual on the preview today is a stand-in** (Dex, 2 Dec 2026): the "YORUSHIKA *Tribute*" lettering, the character, the background, the pictures. The team's artist designs all of it. The Kodomare logo is the only finished piece. The layout and rules on this page are what the art is drawn to fit.

| Piece | Form | Notes |
|---|---|---|
| Show title | Drawn lettering. The coordinator traces it into a vector file | The character stands between parts of it, so letters must not touch each other |
| Mascot | Line art on a see-through background, about five poses | Thin line, white fill |
| Poster picture, if not the mascot alone | See-through background | It stands between layers of the title, so it needs a clear outline |
| Poster background | Wide picture, 2560 × 1280 (the 2:1 frame on computers), a wide band of sky with no people in it | **Required.** The title and button sit on it, so it must stay calm and light behind the middle. Upright phones crop to a narrow middle slice, so the middle must hold up on its own |
| Link preview picture | 1200 × 630 | Title, date and venue readable when small. This is what people see on Facebook first |
| Ticket strip | 1200 × 400 | A crop or a companion piece |
| Site icon | 512 × 512 | The mascot's face reads well at 32px |
| Guest band cards | Square, 800 × 800 | One per band, plus a card back |

## Words

- Plain language, sentence case, short. Vietnamese first, English behind a switch.
- Every line is a fact or an action. No slogans.
- A button says what it does and keeps that name all the way through.
- An error says what happened and what to do next.

## Staff screens

English, plain, no art, tighter spacing. Same colours and controls. The check-in result fills the screen: Marker yellow with the name and seat when the ticket is good, Coral with the reason when it is not. The money graph is the only place Alarm red appears.

## Deliberately avoided

- A cream page with a serif headline and an orange accent.
- A black page with one neon colour.
- Everything chopped into identical soft rounded cards.
- Small capital-letter labels above headings, facts strung together with dots, arrows on the end of buttons.
- Gradients and blur as decoration.

## Still to settle

- The show's real name, and the drawn title from the artist.
- The mascot, from the artist.
- Where the music bars go, if anywhere.

The opening's loading line is "Chờ xíu…" / "Loading…" for now (Dex, 2 Dec 2026).
