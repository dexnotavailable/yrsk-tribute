# How the site looks

The look and feel of the public site: mood, colours, type, layout, motion, and what the artists deliver. The Web lane builds from this page.

**Version 3, 1 Dec 2026.** Dex saw the first build and called it far too templated and too wonky to sell at a premium or to feel right for a tribute. His direction, given to the Web lane in his own words:

1. "keep it clean and straight, no shadow for buttons, keep stuff aligned and nice looking, right now this is wayyyy too ai templated"
2. "make the font less playful where it matters, something clean and trustable, especially for the opening, switch it over to the font in the ref, and that creative placement too"
3. "again the theme right now is wayy too wonky, does not make for something that would sell for a premium and definitely does not feel tranquil enough for a tribute"

So version 2's paper objects with hard shadows, hand-cut edges, small tilts, swinging tags, thumping stamps, bounces and the "cute" mood are gone. What stays from version 2: the summer-sky palette family, the layered poster top, the cinema bars, the opening sequence, the music bars, the mascot, and the rule of deliberate empty space.

## The look in one line

**A quiet summer-sky poster: flat, straight and calm.**

Pale sky and paper, very large type set like the "One Planet" poster, everything else on one strict grid. Controls are flat shapes with square corners and thin lines. Nothing tilts, nothing casts a shadow, nothing bounces. It should feel tranquil, careful and worth paying for.

## What Dex asked for

- Clean, straight and aligned. Not machine-made looking.
- Tranquil, as a tribute should be. Premium enough to sell.
- Fluid motion, calm rather than playful.
- A clean, trustworthy typeface where it matters, especially in the opening.
- The creative type placement of the "One Planet" poster at the top.
- Illustrated pictures and a mascot. A wide-screen version with cinema bars.

## The rule above the others

**Deliberate empty space.** The page is not short of detail; the detail is placed, and the emptiness around it is what makes the eye go where it should. Every screen has one thing to look at. If a screen feels busy, take something away before making anything smaller.

**One grid.** Every edge lines up with something. If an element sits off the grid, it needs a reason.

## The references and what each one gives us

Copies are in `art/refs/` on this PC (not in git; they are other people's work).

| Reference | What we take from it |
|---|---|
| "One Planet" concert poster | The top of our page, and the typeface direction. Huge capitals set at 45 degrees, woven through the picture, the word pair repeated upside down, small lines of text running both ways |
| "LOVE" tulip poster | The same layering, done softly: one big word sitting behind the picture. Cream and pale blue |
| "Mặt trời" banner | Proof the calm mood works in Vietnamese: pale sky, a graceful serif with accents, tiny wide-spaced sans beside it |
| Japanese summer page ("六畳半の夏") | Thin line frames and corner marks, a band of sky, vertical Japanese |
| Grid of page layouts | How the lower sections are composed: big blocks and plenty of empty space |
| The guitar mascot drawing | The character's line style |

Version 2 also leaned on a game interface kit and a cat brand for cute, hand-cut controls. Those two no longer apply.

## Mood: tranquil, with a little ache

Yorushika's songs are summer skies, walks home and missing someone. The site should feel like that: quiet, light and careful, never loud, never wonky. The mascot keeps a little warmth, but the page around it is calm.

## Colours

Working values, set by the Web lane inside Dex's direction.

| Name | Hex | Used for |
|---|---|---|
| Sky | `#8EAFD2` | The poster's ground at the top of the page |
| Haze | `#DBE6F1` | Soft bands and quiet panels |
| Paper | `#F6F5F1` | The page below the poster. Cards and tickets |
| Cloud | `#FFFFFF` | The giant letters on Sky. The mascot's fill |
| Ink | `#14224A` | All text, thin lines, and the main button |
| Marker | `#F0DC82` | Only for what is yours: chosen seats, your tier, your tickets |
| Black | `#000000` | The cinema bars on wide screens |
| Night | `#0B1437` | The last section of the page |

Used rarely: **Leaf** `#1F8F4E` for "paid", **Coral** `#E5533F` for errors, **Alarm red** `#D8342B` for the staff money graph only.

Contrast, checked by calculation. 4.5 passes for normal text, 3 for very large text.

| Pair | Ratio |
|---|---|
| Ink on Paper | 14.2 |
| Ink on Haze | 12.2 |
| Ink on Marker | 11.2 |
| Ink on Sky | 6.8 |
| Paper on Ink (the main button) | 14.2 |
| Paper on Night | 16.5 |
| Paper on Black | 19.2 |
| Cloud on Sky | 2.3, under the 3.0 mark even for huge text |

The giant white letters on Sky are too faint to count as readable text. The show's name and date must also appear as real Ink text on the first screen, and the giant letters are treated as decoration. Small text on Sky is always Ink.

## Type

| Typeface | Used for |
|---|---|
| **Inter** | Everything: the giant poster letters until the drawn title exists, buttons, forms, numbers, small print. The closest free match to the "One Planet" lettering, with full Vietnamese |
| **Newsreader** | Quiet lines only: song titles, a line on the ticket |
| **Shippori Mincho B1** | Japanese song titles, set vertically where there is room. It has no Vietnamese and never sets Vietnamese |

Dropped in version 3: Bricolage Grotesque, Be Vietnam Pro and Shantell Sans.

Rules:

- No all-capitals in Vietnamese. Accents stack on capital letters and collide with the line above. The giant poster letters are English and may be capitals.
- Line spacing of at least 1.6 for Vietnamese body text.
- Weights stay few and steady. Size and space make hierarchy, not decoration.
- Body text 17px on a phone, nothing below 14px.

## The band's mark

The Kodomare logo is hand-cut letters in plum `#483650` with two brick-red Os `#A14A51`. Copies are in `art/brand/`: a wide version and a stacked one.

It gets traced into a vector file with **each letter as its own piece**, so the letters can pop in one at a time.

Plum and brick belong to the logo and the opening screen. The rest of the site keeps Ink for text, because plum is too weak on Sky blue.

## The opening

What a first-time visitor sees, in order. Dex's sequence, 1 Dec 2026.

1. **A white screen** with one small loading line.
2. **The Kodomare logo arrives,** letter by letter, each easing gently into place. Dex first asked for the letters to pop in cutely; after his version-3 note on the opening, the motion stays gentle and the logo carries the warmth by itself.
3. **Two controls appear under it:**
   - **Language.** A boxed switch whose knob is the flag: the British flag for English, the red flag with the yellow star for Vietnamese. Flipping it changes the words on this screen at once. (Dex, 2 Dec 2026; it replaces the first iPhone-style switch.)
   - **Sound.** A plain speaker button: sound lines when on, an X when off.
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
| The dark green words bottom right | The Kodomare logo, moved here from the header (Dex, 2 Dec 2026) |
| The small white lines at angles | Small lines of text running both ways |
| The flowers | The mascot. For now the guitar drawing; later the team's own art |

Under the poster title sits one subtitle and nothing else: "Chủ nhật, 11 tháng 4 · Rạp Đại Nam", in English "Sunday 11 April · Rạp Đại Nam".

Under the poster, in this order:

1. The booking button. Dex wants it to be "the button that sells": the one thing on the screen the eye goes to.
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
│                                              [Kodomare logo]   │
│                                              (turned)          │
│                       [ Đặt vé ]                               │
│                    Xem chương trình                            │
│                                                                │
████████████████████████████████████████████████████████████████
█  Chủ nhật, 11 tháng 4, 18:00                    Rạp Đại Nam   █
████████████████████████████████████████████████████████████████
```

- Pure black bars across the top and bottom, like a wide film frame. Not navy: Dex, 2 Dec 2026, "switch to black, again its supposed to be cinematic".
- The top bar holds the mark, the language switch and login. The bottom bar holds the date on the left and the venue on the right.
- The frame between them is mostly empty Sky. The poster sits in the middle with room around it.
- Scrolling slides the bottom bar away and the page continues on Paper.

### Phones: closer

```
┌──────────────────────┐
│ [mark]     VI/EN  ☰  │
│                      │
│  Yorushika Tribute   │
│   W O R K            │
│     I N G    (mascot │
│   T I T L E   large) │
│                      │
│  [Kodomare logo]     │
│                      │
│  Chủ nhật, 11/4      │
│  Rạp Đại Nam         │
│ ┌──────────────────┐ │
│ │      Đặt vé      │ │
│ └──────────────────┘ │
│   Xem chương trình   │
└──────────────────────┘
```

- No bars. The Sky fills the screen.
- The mascot is bigger, standing straight.
- The diagonal is gentler so the letters stay readable on a narrow screen.
- The button sits where a thumb reaches.

## Down the page

Below the poster the page turns to Paper, with wide margins and one idea per screen.

- **Programme.** A dotted path with a stop for each set, taken from the game kit's map. Each stop lists its songs as small tags. A hidden song is a tag with a question mark. Japanese titles can run vertically beside the path.
- **Guest bands.** One card each. Until its reveal date a card is face down with "sắp công bố". On the day it flips.
- **Good to know.** Three plain facts: all ages, parking, no refunds.
- **The last screen** turns to Night, with the booking button in Marker yellow and the support address.

The page starts in daylight and ends at night. The show itself runs from 18:00, around sunset in April, to 21:00. This is the one idea kept from version 1. If it feels forced once built, the last screen can simply stay Paper.

## Controls: flat and straight

- **Flat fills, thin lines.** One-pixel Ink lines where a line is needed. No shadows anywhere.
- **Square corners.**
- **Everything aligned** to the grid. Nothing tilted, nothing placed at an angle except the poster type.
- **The main button is solid Ink** with Paper text. Other buttons are outlined.
- **Pressing is shown calmly:** a change of fill, not movement.
- **No glass, no glow, no gradients, no hand-cut edges.**

| Piece | Looks like | Used for |
|---|---|---|
| Button | A flat rectangle | Every action. The main one is solid Ink |
| Tier card | A flat card with a thin line, perks in rows | The tier step. The one you pick fills with Marker |
| Tag | A small outlined label | Song names, seat labels, discount codes |
| Path | A thin line with stops | The programme. The five booking steps |
| Bar | A thin fill bar | Time left on a seat hold. Early Bird tickets remaining |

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

A line-drawn character. For now the guitar drawing Dex supplied stands in. The team's artist draws the real one. It is the one place warmth and a little playfulness are allowed.

Where it appears: inside the poster, beside empty states ("no tickets yet"), waiting with you during payment, on the "paid" screen, and on the staff check-in screen when a ticket is good.

It needs a handful of poses: standing, waiting, cheering, pointing, sleeping.

## Motion

Fluid and calm. Nothing snaps, nothing bounces, nothing wobbles.

- **The poster has depth.** Tilt the phone or move the mouse and the layers shift slightly by different amounts.
- **Arrival.** When the page opens, the layers come together with slow, even easing. Once.
- **Booking is one strip.** Each step slides into the next. What you chose travels with you: the tier shrinks into the header, picked seats settle into the total bar.
- **The seat chart moves like a map.** It glides to a stop and zooms under your fingers.
- **Easing is soft and slow at the end.** No overshoot, no spring.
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
