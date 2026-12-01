# How the site looks

The look and feel of the public site: mood, colours, type, layout, motion, and what the artists deliver. The Web lane builds from this page.

**Version 2, 1 Dec 2026.** Rewritten around the eight reference pictures Dex sent. It replaces the first version, which was a dark page going from dusk to night. Colours and fonts here are a starting set: they change in one file if the team's art points somewhere else.

## The look in one line

**A summer-sky poster, with paper things on it.**

The page is light and airy: sky blue, cream, clouds, a lot of empty space, and very large type woven through the picture. Everything you touch (buttons, tier cards, tickets, the seat chart) is a solid little object with hard edges and weight, like stickers, tags and stamps laid on the poster.

## What Dex asked for

- Clean, and not machine-made looking.
- Fluid motion above everything else.
- Cute. The crowd is anime fans, osu! players, J-pop fans and the wider weeb crowd, mostly 18 to 25.
- Illustrated pictures. Controls with hard edges and weight.
- A wide-screen version that feels like cinema, with black bars. A phone version that feels cuter.

## The rule above the others

**Deliberate empty space.** The page is not short of detail; the detail is placed, and the emptiness around it is what makes the eye go where it should. Every screen has one thing to look at. If a screen feels busy, take something away before making anything smaller.

## The references and what each one gives us

Copies are in `art/refs/` on this PC (not in git; they are other people's work).

| Reference | What we take from it |
|---|---|
| "One Planet" concert poster | The top of our page. Huge letters set on a diagonal, woven through the picture: some letters in front of it, some behind. Small lines of text set at angles around it |
| "LOVE" tulip poster | The same layering, done softly: one big word sitting behind the flowers. Cream and pale blue. Fine dotted print texture |
| "Mặt trời" banner | Proof the mood works in Vietnamese. Pale sky, a big graceful serif with accents, tiny wide-spaced sans beside it, one highlighted phrase |
| Japanese summer page ("六畳半の夏") | Our summer. A band of sky with heaped clouds, thin line frames and corner marks, a streak of highlighter yellow, a little handwriting, vertical Japanese |
| "Miaoo" cat brand | How a scribbly line-drawn mascot carries a whole identity. Flat colour, bold type, the character cut out like a sticker |
| Game interface kit | The controls. Cards, tags, ribbons, stamps and bars that look hand-cut and have thickness. A dotted path with stops |
| Grid of page layouts | How the lower sections are composed: big blocks, big characters, and plenty of empty space |
| The guitar mascot drawing | The character style: thin wobbly line, white fill, sticker border, a slight red and blue fringe on the lines |

The flat colour with a thin-line character and big type is also how Yorushika's own early videos look, so fans will read it as theirs.

## Mood: cute, with a little ache

Yorushika's songs are summer skies, walks home and missing someone. The crowd is young, online and fond of small charming things. So: bright and light on top, never corporate, never edgy. A summer afternoon that ends in the night of the show.

## Colours

| Name | Hex | Used for |
|---|---|---|
| Sky | `#4A90D9` | The poster's ground at the top of the page |
| Haze | `#BFE0F5` | Soft bands and quiet panels |
| Paper | `#F6F3EA` | The page below the poster. Cards and tickets |
| Cloud | `#FFFFFF` | The giant letters on Sky. The mascot's fill |
| Ink | `#14224A` | All text, all outlines, all hard shadows |
| Deep sky | `#2E62B0` | Headings and links on Paper |
| Marker | `#E4F54A` | The booking button, your chosen seats, highlighter strokes. Means "yours" |
| Night | `#0B1437` | The cinema bars on wide screens. The last section of the page |

Used rarely: **Leaf** `#1F8F4E` for the paid stamp, **Coral** `#E5533F` for errors, **Alarm red** `#D8342B` for the staff money graph only.

Contrast, checked by calculation. 4.5 passes for normal text, 3 for very large text.

| Pair | Ratio |
|---|---|
| Ink on Paper | 13.9 |
| Ink on Haze | 11.2 |
| Ink on Marker | 12.9 |
| Ink on Sky | 4.6 |
| Deep sky on Paper | 5.4 |
| Cloud on Sky | 3.3 — the giant letters only |
| Paper on Night | 16.2 |

Small text on Sky is always Ink, never white.

## Type

| Typeface | Voice | Used for |
|---|---|---|
| **Bricolage Grotesque**, heavy | Loud | The giant poster letters until the drawn title exists. Prices, the countdown, seat numbers |
| **Newsreader** | Soft | Section headings, song titles, the words on the ticket |
| **Be Vietnam Pro** | Plain | Everything you read or tap: buttons, forms, small print |
| **Shantell Sans** | Handwritten | Tiny notes only: a scribble beside the mascot, the message in the gift box |
| **Shippori Mincho B1** | Japanese print | Japanese song titles, set vertically where there is room |

All free on Google Fonts. The first four were checked for Vietnamese accents on 1 Dec 2026. Shippori Mincho has none and never sets Vietnamese.

Rules:

- No all-capitals in Vietnamese. Accents stack on capital letters and collide with the line above.
- Line spacing of at least 1.6 for Vietnamese body text.
- The loud and soft voices are kept apart: one of them leads each block, never both at the same size.
- Body text 17px on a phone, nothing below 14px.

## The band's mark

The Kodomare logo is hand-cut letters in plum `#483650` with two brick-red Os `#A14A51`. Copies are in `art/brand/`: a wide version and a stacked one.

It gets traced into a vector file with **each letter as its own piece**, so the letters can pop in one at a time.

Plum and brick belong to the logo and the opening screen. The rest of the site keeps Ink for text, because plum is too weak on Sky blue.

## The opening

What a first-time visitor sees, in order. Dex's sequence, 1 Dec 2026.

1. **A white screen** with one small, cute loading line.
2. **The Kodomare logo arrives,** letter by letter, each with a little bounce.
3. **Two switches appear under it,** styled like the on/off switches on an iPhone:
   - **Language.** English on one side, in blue, with a small British flag. Vietnamese on the other, in red, with the yellow star. Flipping it changes the words on this screen at once.
   - **Music.** A speaker with sound lines when on, a speaker with an X when off.
4. **"Click to continue."** A click or tap anywhere carries on.
5. **The logo fades out of frame.**
6. **The main page comes together in layers:** the Sky, the back letters, the mascot, the front letters, the small lines of text, the bars on a wide screen, and the booking button last.

Rules:

- The white screen is almost weightless, so it shows instantly. The heavy things (fonts, pictures, the music) load behind it. "Click to continue" becomes active when the page is ready.
- The click is also what lets the browser play sound. Browsers refuse to start music before a person has touched the page.
- Both choices are remembered. A returning visitor gets a short flash of the logo and goes straight in.
- A link straight to booking or to "my tickets" skips the opening.
- Small versions of both switches stay at the top of the page afterwards.
- Colours here are nearly none: white, the logo's plum and brick, the blue and red of the language switch.

```
┌──────────────────────────────┐
│                              │
│                              │
│          K O D O             │
│          M A R E             │
│                              │
│     EN  (  ●)  VN ★          │
│     🔈  (●  )                │
│                              │
│      click to continue       │
│                              │
└──────────────────────────────┘
```

## The top of the page

This is the poster. It is built in three layers: letters behind, the picture, letters in front. The same giant word is split between the back and front layers so the character stands inside it.

What goes where, following Dex's reading of the "One Planet" poster:

| On the reference | On our page |
|---|---|
| The giant white letters | The show's title. For now the words "Working title", marked as a placeholder |
| The dark green words top left | "Yorushika Tribute" |
| The dark green words bottom right | "kodomare band" |
| The small white lines at angles | Date, time and place |
| The flowers | The mascot. For now the guitar drawing; later the team's own art |

Under the poster, in this order:

1. The booking button.
2. A small text link, "Xem chương trình". Tapping it scrolls down to the programme.
3. A "Xem vé" button, only when you are logged in and own tickets.

### Wide screens: cinema

```
████████████████████████████████████████████████████████████████
█  [mark]                                    VI / EN   Đăng nhập █
████████████████████████████████████████████████████████████████
│                                                                │
│   Yorushika            W O R K I N G                           │
│   Tribute         T I T L E   (giant, on a diagonal,           │
│   (turned)          the mascot standing inside the word)       │
│                                              kodomare band     │
│                                              (turned)          │
│                       [ Đặt vé ]                               │
│                    Xem chương trình                            │
│                                                                │
████████████████████████████████████████████████████████████████
█  Chủ nhật, [ngày] tháng 4, 18:00                  [Tên rạp]   █
████████████████████████████████████████████████████████████████
```

- Black bars in Night colour across the top and bottom, like a wide film frame.
- The top bar holds the mark, the language switch and login. The bottom bar holds the date on the left and the venue on the right.
- The frame between them is mostly empty Sky. The poster sits in the middle with room around it.
- Scrolling slides the bottom bar away and the page continues on Paper.

### Phones: cuter

```
┌──────────────────────┐
│ [mark]     VI/EN  ☰  │
│                      │
│  Yorushika Tribute   │
│   W O R K            │
│     I N G    (mascot │
│   T I T L E   large, │
│               tilted)│
│  kodomare band       │
│                      │
│  Chủ nhật, [ngày]    │
│  18:00, [Tên rạp]    │
│ ┌──────────────────┐ │
│ │      Đặt vé      │ │
│ └──────────────────┘ │
│   Xem chương trình   │
└──────────────────────┘
```

- No bars. The Sky fills the screen.
- The mascot is bigger and tilted, like a sticker slapped on.
- The diagonal is gentler so the letters stay readable on a narrow screen.
- The button sits where a thumb reaches.

## Down the page

Below the poster the page turns to Paper, with wide margins and one idea per screen.

- **Programme.** A dotted path with a stop for each set, taken from the game kit's map. Each stop lists its songs as small tags. A hidden song is a tag with a question mark. Japanese titles can run vertically beside the path.
- **Guest bands.** One card each. Until its reveal date a card is face down with "sắp công bố". On the day it flips.
- **Good to know.** Three plain facts: all ages, parking, no refunds.
- **The last screen** turns to Night, with the booking button in Marker yellow and the support address.

The page starts in daylight and ends at night. The show itself runs from 18:00, around sunset in April, to 21:00. This is the one idea kept from version 1. If it feels forced once built, the last screen can simply stay Paper.

## Controls: paper things with weight

Every control is an object. The rules:

- **A solid Ink outline,** two pixels thick.
- **A hard shadow,** a flat Ink shape offset down and to the right. No blur anywhere.
- **Corners are square or barely rounded.** Edges may be very slightly uneven, as if cut by hand.
- **Pressing moves it.** A button drops onto its shadow when pressed and springs back.
- **No glass, no glow, no soft gradients.**

The pieces, each borrowed from the game kit:

| Piece | Looks like | Used for |
|---|---|---|
| Button | A thick tab that presses down | Every action. The main one is Marker yellow |
| Tier card | A hanging banner with a ribbon across the top | The tier step. Perks listed as rows with small icons |
| Tag | A luggage tag on a string | Song names, seat labels, discount codes |
| Stamp | An inked rubber stamp | "Đã thanh toán" when payment is seen |
| Receipt | A torn-edge slip of paper | The payment screen |
| Ticket | A stub with a tear line | "My tickets" |
| Path | Dots with stops | The programme. The five booking steps |
| Bar | A chunky fill bar | Time left on a seat hold. Early Bird tickets remaining |
| Parcel | A small wrapped box | The gift after an order |

## The booking steps

The five steps sit on one strip that slides sideways. A dotted path at the top shows where you are.

1. **Your details.** Three fields on a slip of paper.
2. **Tier.** Three hanging cards. The one you pick lifts; the others step back. Early Bird shows a bar of tickets left.
3. **Seats.** The hall as a paper chart. A free seat is an outlined square. Yours is filled Marker yellow. A taken seat is hatched. Pinch, drag, or use the plus and minus buttons. A bar at the bottom holds your seats and the total.
4. **Pay.** A receipt: the total, the QR, and rows for account number, amount and transfer note, each with a copy button. A bar shows the time left on your seats.
5. **Done.** The stamp comes down. The mascot celebrates. Then a parcel appears with your gift inside.

## The ticket

A paper stub: a strip of art across the top, row and seat in large Newsreader, the name, the date and place, a tear line, then the QR.

Every ticket has a second version with no QR, for posting. A "Khoe vé" button saves it as a picture.

## The mascot

A line-drawn character, cut out like a sticker with a border. For now the guitar drawing Dex supplied stands in. The team's artist draws the real one.

Where it appears: inside the poster, beside empty states ("no tickets yet"), waiting with you during payment, celebrating on the stamp, on the parcel, and on the staff check-in screen when a ticket is good.

It needs a handful of poses: standing, waiting, cheering, pointing, sleeping.

## Motion

Fluid means nothing snaps and nothing jerks.

- **The poster has depth.** Tilt the phone or move the mouse and the three layers shift by different amounts, so the character really stands inside the word.
- **Arrival.** When the page opens, the giant letters slide in along their diagonal from both ends and the mascot lands with a small bounce. Once.
- **The line is alive.** The mascot's outline shivers slightly, the way hand-drawn animation does when each frame is redrawn.
- **Booking is one strip.** Each step slides into the next. What you chose travels with you: the tier card shrinks into the header, picked seats drop into the total bar.
- **Paper behaves like paper.** Cards lift and settle. Tags swing on their strings. The stamp thumps and leaves ink. The parcel wobbles until opened.
- **The seat chart moves like a map.** It glides to a stop and zooms under your fingers.
- **Smooth on a cheap phone.** Only position, size and fade are animated.
- **For people who asked their phone for less motion,** everything is instant and the layers stay still.

Not doing: every section fading in as you scroll, things floating about for no reason, hover effects on everything.

## Music and the bars

Music plays on the site when the visitor leaves it on. For now it is a piano cover used as a placeholder (`art/placeholders/audio/`); the band's own recording replaces it.

The giant title letters react to the music. **Solid white bars grow out of the letters.**

- **At rest they are invisible.** The bars are the same white as the letters and sit flush inside them.
- **They are few, thick and solid.** No thin spikes, no gradients, no glow.
- **They only move when a note lands.** A bar jumps on a real hit, such as a struck note or a kick, and settles back. Between hits nothing twitches.
- **Up fast, down slow.** A quick jump and a soft fall.
- **They follow the letters' angle,** growing straight out from the top edge of each letter.

How to keep it light:

- Work out where the notes land **ahead of time**, from the audio file, and save that as a small list of moments. The page then only plays the list back in step with the music. That costs almost nothing while the page runs, and the tuning can be done by ear before anything ships.
- Listening to the sound live is the fallback, for a track that has no list yet.
- Nothing runs when the music is off, the tab is hidden, or the visitor has asked for less motion.

The placeholder track is nearly three hours long and 107 MB. The site uses a short cut of it, a few minutes, looped.

## Placeholder art

Dex collected 34 stand-in pictures and the guitar mascot so we can see what suits each spot before the team's own art exists. They live in `art/placeholders/`. The rules are in that folder's README: never committed, always labelled, private preview only, all replaced before go-live.

| Spot | First tries |
|---|---|
| The character inside the poster | `D_mascot_sprites/mascot_guitar_cutout`, then the four chibis |
| A band of sky behind the poster, as in the Japanese summer reference | `B_scenery_4k/blue_sky_clouds_meadow`, `A_yorushika/yorushika_wheatfield_moon` |
| Guest band cards, song tags | The square covers in `A_yorushika/` |
| Ticket strip and link preview | `B_scenery_4k/mountain_lake_sunset`, `B_scenery_4k/turquoise_bay_pier` |
| The Night screen at the end | `C_portrait_phone/cozy_room_night`, `B_scenery_4k/petal_alley_dusk` |
| Mascot moments | The chibis in `D_mascot_sprites/` |

The preview gets a small art panel, visible only in preview mode, to flip the picture in each spot and to try a few button treatments on the real page. It is removed at go-live.

## What the artists deliver

| Piece | Form | Notes |
|---|---|---|
| Show title | Drawn lettering. The coordinator traces it into a vector file | It gets split into a front and a back layer, so letters must not touch each other |
| Mascot | Line art on a see-through background, about five poses | Thin line, white fill. A sticker border is added by us |
| Poster picture, if not the mascot alone | See-through background | It stands between two layers of letters, so it needs a clear outline |
| Sky or cloud band | Wide picture, 2560 × 1000 | Optional. Flat Sky colour works without it |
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

- More reference sites from Dex, especially for buttons.
- The mascot and the drawn title, from the artist.
- The show's real name.
- Whether the page ends at Night or stays light.
