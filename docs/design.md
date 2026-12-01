# How the site looks

The look and feel of the public site and the staff screens: colours, type, layout, motion, and what the artists need to deliver. Proposed 1 Dec 2026. The Web lane builds from this page.

If the team's brand kit lands on different colours, they change in one file and everything else here still holds.

## The idea

**The page is the evening of the show.**

"Yorushika" means "only at night". So the site opens in the blue of dusk, the few minutes after sunset when the sky turns deep blue and the first lamps come on. As you scroll down through the programme, the sky behind each set gets darker, the way it will outside the hall while the band plays. By the last set it is full night, and the second booking button sits there like a lit window.

Everything else stays quiet so that two things carry the page: the artists' drawing at the top, and that slow change from dusk to night.

Warm yellow means one thing everywhere: **this is lit, this is yours.** The booking button, the seats you picked, your ticket.

## What Dex asked for (1 Dec 2026)

- A clean interface that does not look machine-made.
- Motion that feels fluid. This matters most.
- Something cute. The people who love Yorushika in Vietnam are anime fans, osu! players, J-pop fans and the wider weeb crowd, and cute goes a long way with them.

## Mood: cute, with a little ache

Yorushika's songs are summer evenings, night walks and missing someone. The crowd coming is young, online and fond of small charming things. Put together: **a warm night with small living details.** Not dark and edgy, not corporate and tidy. Like walking home after a good show.

## Where the look stands (1 Dec 2026, evening)

Dex's call after seeing the two options below:

- **Pictures are illustrated,** in the painted anime style of the placeholders. Not pixel art.
- **Buttons and controls lean pixel:** hard edges, real weight, nothing soft or floaty. It has to be done well, not as a gimmick.
- **A mascot is in.** What it looks like is up to the artist.
- **Dex is gathering reference sites.** The exact treatment of buttons and edges waits for those.

So the working rule for the interface: square or near-square corners, solid borders, hard-edged shadows that look like a physical step, buttons that visibly press down. No blur, no glow, no glassy panels.

## Two ways to draw it

The options as first laid out. Kept for the reasoning; the choice is above.

Both keep the dusk-to-night idea, the colours and the type. They differ in how the pictures are made.

### A. Pixel art (recommended)

A small pixel-art town at dusk across the top of the page: rooftops, power lines, a vending machine, a lamp post, a cat. Tiny loops keep it alive: a lamp flickers, a moth circles, a tail swishes.

- **Why it suits the crowd.** Pixel night scenes of Japanese streets are already loved by exactly these people. It reads as made by a fan, by hand.
- **Why it suits us.** Pixel art is data: a grid of squares and a short list of colours. Agents can place it, recolour it, animate it and scale it exactly. Files are tiny, so it is fast on a phone.
- **Dusk to night becomes a colour swap.** Pixel art uses a fixed list of colours. Swap the list as you scroll and the same scene goes from dusk to night, windows lighting one by one.
- **The seat map joins in.** Seats are little windows. Yours light up.
- **Risk.** Weak pixel art looks amateur fast. It needs either someone on the team who draws it, or a deliberately simple set of pieces.

**Pixel pictures, clean words.** The pictures are pixel art; the text is not. Most pixel fonts have no Vietnamese accents (checked 1 Dec 2026: Press Start 2P, Pixelify Sans, Silkscreen, DotGothic16 and Jersey 10 do not; VT323, Handjet and Tiny5 do). A pixel font is used only for numbers and tiny accents such as seat numbers, prices and the countdown. Everything people read is in Be Vietnam Pro and Newsreader.

The interface matches the pictures by being crisp: square corners, solid one-pixel lines, hard-edged shadows, no blur.

### B. Flat and solid

The artists draw in their usual anime style. The interface is built from big flat shapes, thick outlines and hard-edged shadows, like stickers or cut paper. It has weight without pixels.

- **Good:** closer to how Yorushika's own covers feel. No pixel skill needed.
- **Less good:** everything depends on the artists' drawings arriving. A finished drawing is one flat picture, so there is much less to animate unless the artists deliver it in layers.

### A small character

Either way, a mascot would carry the cuteness: **a little ghost holding a flower.** One of the songs in the set is "Ghost in a Flower", so fans get it at once, and it belongs to the night. It can wait with you while payment goes through, hold up your ticket, and wave on the green tick. It also works as a keychain, a sticker and a Discord emote. It must be the team's own drawing, not anything from official art.

## Motion: what "fluid" means here

- **Nothing snaps.** Everything that changes eases into place.
- **Booking is one continuous strip.** Each step slides into the next. The thing you chose travels with you: the tier card shrinks into the header, picked seats drop into the total bar, the QR prints out.
- **The seat map moves like a map.** Drag it and it glides to a stop. Pinch and it zooms under your fingers.
- **The scene breathes.** A few small loops, never more than two or three moving at once.
- **Pixels stay sharp while they move.** Pictures scale by whole numbers only, so nothing goes blurry.
- **Smooth on a cheap phone.** Only position and fade are animated, which phones do well.

## Colours

| Name | Hex | Used for |
|---|---|---|
| Dusk | `#23408E` | Page background at the top |
| Night | `#0B1437` | Page background at the bottom. The sky steps from Dusk to Night down the programme |
| Paper | `#F2EEE3` | Text on blue. The ticket itself |
| Lamp | `#F2B84B` | The booking button, chosen seats, anything that is "yours" |
| Ink | `#0E1A40` | Text on Paper and on Lamp |
| Mist | `#A9B8E0` | Quiet text and thin lines on blue |

Two more, used rarely:

- **Leaf** `#7BD88F` — the green tick when payment is seen. Nothing else is green.
- **Coral** `#FF9484` — error messages on blue.
- **Alarm red** `#D8342B` — the staff "graph of death" only. Nothing on the public site is red.

Contrast, checked by calculation (4.5 is the pass mark for normal text):

| Pair | Ratio |
|---|---|
| Paper on Dusk | 8.3 |
| Paper on Night | 15.5 |
| Mist on Dusk | 4.8 |
| Ink on Lamp | 9.5 |
| Ink on Paper | 14.6 |
| Lamp on Dusk (seat fill) | 5.3 |
| Coral on Dusk | 4.5 — large or bold text only |

## Type

| Typeface | Used for | Why |
|---|---|---|
| **Newsreader** | The show title when there is no drawn one, headings, the programme, the words on the ticket | A calm reading serif. Yorushika's lyrics read like literature, and this sits well beside Japanese |
| **Be Vietnam Pro** | Buttons, forms, the seat map, prices, all staff screens | Drawn for Vietnamese. The accents sit right at small sizes |
| **Shippori Mincho B1** | Japanese song titles only | A Japanese printing face with a slight ink bleed, like a lyric booklet. It has no Vietnamese accents, so it never sets Vietnamese |

All three are free on Google Fonts. Newsreader and Be Vietnam Pro were checked for Vietnamese coverage on 1 Dec 2026.

Rules:

- **No all-capitals.** Vietnamese accents stack on capital letters and crash into the line above.
- Line spacing of at least 1.6 for Vietnamese body text, for the same reason.
- Text is left-aligned, like a page of a book. Nothing is centred except the seat map.
- Times, prices and seat numbers use fixed-width numerals so columns line up.
- Sizes on a phone: title 40px, section heading 28px, body 17px, small print 14px. Nothing below 14px.

## Layout

### Landing page, on a phone

```
┌──────────────────────────┐
│ [logo]          Đăng nhập│
│                          │
│                          │
│     ARTISTS' DRAWING     │   fills the screen,
│                          │   fades into Dusk blue
│                          │   at the bottom
│                          │
│  Show title              │   drawn by the artists
│  Chủ nhật, [ngày] tháng 4│
│  [Tên rạp], Hà Nội       │
│ ┌──────────────────────┐ │
│ │        Đặt vé        │ │   Lamp yellow, thumb height
│ └──────────────────────┘ │
│  Vé của tôi              │   only when you own tickets
├──────────────────────────┤
│ Chương trình             │   sky: Dusk
│ │ [giờ]  Mở cửa          │
│ │ [giờ]  Set 1           │   sky: a step darker
│ │ [giờ]  Khách mời       │   a step darker
│ │ [giờ]  Set 2           │   ...
│ │ [giờ]  Khách mời       │
│ │ [giờ]  Set 3           │   sky: Night
├──────────────────────────┤
│ ┌──────────────────────┐ │
│ │        Đặt vé        │ │   the lit window
│ └──────────────────────┘ │
│  Hỗ trợ: [liên hệ]       │
└──────────────────────────┘
```

On a wide screen the drawing fills the window and the title, date and button sit in the left third. The programme becomes a single centred column no wider than a paperback page.

### Seat map

- The hall is drawn from above on Night blue. The stage is a plain Paper-coloured shape at the top with the word "Sân khấu".
- **Free seat:** a thin Paper ring.
- **Your seat:** filled Lamp yellow. Picking a seat switches its light on.
- **Taken seat:** a small dim dot. Held and blocked seats look the same as taken to the public.
- States differ by shape as well as colour, so they read for colour-blind people.
- A VIP ticket shows a small star on your seat. VIP belongs to the ticket, not to a part of the hall.
- A bar at the bottom shows your seats and the total, with the button to continue.
- The staff seat panel is the same map with more states: held, blocked, checked in.

### The ticket

The one light object on a dark page: a Paper-coloured ticket, like a real one lying on a table at night.

```
┌──────────────────────────────┐
│ [strip of the artists' art]  │
├──────────────────────────────┤
│ Hàng F                       │
│ Ghế 12                  VIP  │   big, serif
│                              │
│ Nguyễn Văn A                 │
│ Chủ nhật, [ngày] tháng 4     │
│ [Tên rạp], Hà Nội            │
│ - - - - - - - - - - - - - - -│   tear line
│          [ QR ]              │
└──────────────────────────────┘
```

**Two versions of every ticket.** The real one with the QR is for the door. A second one with no QR is for posting: a "Khoe vé" button saves it as a picture. People will post their tickets, and a posted QR is a ticket someone else can walk in with.

### Payment screen

Plain and calm. The bank QR large on Paper, the amount and transfer note beside it with copy buttons, the time left on the seat hold counting down. No decoration. This is the screen where people need to trust us.

### Staff screens

Same colours and type, no drawings, tighter spacing. Built to be read at arm's length in a dark hall.

The check-in result fills the whole screen: Lamp yellow with the name and seat when the ticket is good, Coral with the reason when it is not.

The graph of death is the only place Alarm red appears. When the show is losing money the whole panel goes red.

## Motion, moment by moment

When the landing page opens, the picture comes up out of the blue and the booking button lights. That happens once. After it, the only things moving on their own are the scene's small loops.

Everything else moves because you did something:

- Pick a seat and its light comes on.
- Pay, and the ticket slides out like it is being printed.
- Scroll, and the sky darkens. This follows your finger; it is not an animation.

For people who have asked their phone for less motion, all of it is instant.

Not doing: sections fading in as you scroll, floating shapes, parallax on everything, hover effects on every element.

## What the artists need to deliver

| Piece | Size | Notes |
|---|---|---|
| Backdrop, phone | 1080 × 1920 | Keep the subject in the top half. The bottom third should fade toward Dusk blue `#23408E`; the title and button sit there |
| Backdrop, wide | 2560 × 1440 | Keep the subject in the right two-thirds. The left third stays calm for text |
| Show title | Vector (SVG), one colour | One wide version and one stacked. Must read at 280px wide |
| Link preview picture | 1200 × 630 | Title, date and venue readable when small. This is what people see on Facebook before they ever open the site |
| Ticket strip | 1200 × 400 | A crop or a companion piece for the top of the ticket |
| Site icon | 512 × 512 | Simple enough to read at 32px |

The backdrop can be one drawing cropped two ways.

Until these exist the site shows flat Dusk blue with the title set in Newsreader. It should look finished that way.

## Placeholder art

Dex collected 34 stand-in pictures on 1 Dec 2026 so we can see which kind of picture suits which spot before the team's own art exists. They live in `art/placeholders/`. The rules for using them are in that folder's README: never committed, always labelled, gone before go-live.

They are painted anime scenery and chibi characters, which matches the look Dex chose: illustrated pictures, hard-edged controls.

### What to try where

A first guess from looking at all of them. The point of the build is to find out.

| Spot | Kind of picture that should work | First tries | Why |
|---|---|---|---|
| Top of page, wide screen | **Small figure, big sky.** The person is small and off to one side | `B_scenery_4k/blue_sky_clouds_meadow`, `A_yorushika/yorushika_wheatfield_moon` | Leaves a calm third for the title and button |
| Top of page, phone | **Figure in the middle, quiet ground below** | `C_portrait_phone/sunset_rooftop_alley`, `C_portrait_phone/cozy_room_night` | The title and button sit on the stairs or the floor without covering the person |
| Behind the second booking button | **Low street shot with reflections** | `B_scenery_4k/petal_alley_dusk`, `B_scenery_4k/sakura_canal_city` | The dark wet ground at the bottom is a natural place for a button |
| Seat picker and tier step | **Looking straight down** | `B_scenery_4k/sakura_from_above` | A seat map is also a view from above |
| Ticket strip and link preview | **Wide scenery with nobody in it** | `B_scenery_4k/mountain_lake_sunset`, `B_scenery_4k/turquoise_bay_pier` | Survives being cropped to a thin strip |
| Song rows, guest band slots, tier cards | **Square cover art** | The eight covers in `A_yorushika/` | Each song row can show its album |
| Show title | **Lettering as the picture** | `A_yorushika/yorushika_logo_iite_blue`, `yorushika_logo_retro_pink` | Shows how a drawn title sits before ours exists |
| Mascot moments: waiting for payment, the green tick, no tickets yet | **Small chibi with a see-through background** | The four in `D_mascot_sprites/` | Sits on top of any background |
| End of the page | **Figures walking away** | `B_scenery_4k/forest_light_rays` | A closing image |

Likely poor fits, worth one look to confirm:

- **A big character in the middle** (`girl_on_water_plane`, `yorushika_bicycle_headphones_moon`): the title has nowhere to go.
- **A centred group** (`dusk_field_figures`): the right mood, but the people sit where the text wants to be.
- **Neon city pieces**: the wrong mood for most of the show, and one of them is another artist's character.

### Trying them out

The preview gets a small art panel, visible only in preview mode. For each spot it steps through the placeholders, so Dex can flip pictures on the real page. It also switches between a few button and edge treatments, so they can be compared on the real page instead of argued about. The panel is removed at go-live.

## Words

- Plain Vietnamese, sentence case, short.
- Every line is a fact or an action. No slogans, no line under a heading that only decorates it.
- A button says what it does and keeps that name the whole way: "Đặt vé", then "Chọn ghế", then "Thanh toán", then "Đã thanh toán".
- An error says what happened and what to do next.
- Date and place go on two separate lines, written out in full.

## Deliberately avoided

These are the looks that make a site feel machine-made, so none of them are used:

- A cream page with a serif headline and an orange accent.
- A black page with one neon colour.
- Everything chopped into identical rounded cards.
- Small capital-letter labels above headings.
- Facts strung together with dots, and arrows on the end of buttons.
- Gradients as decoration. The one gradient here is the sky, and it tells the time.

## Still to settle

- Dex's reference sites, and from them the exact look of buttons and edges.
- The mascot's design, from the artist.
- The show's name and concept. The content team is choosing between four ideas, and the artists' drawing follows from that.
- Who the artists are and when a first sketch could exist.
- Whether the team's brand kit keeps these colours or changes them.
- Start and end times, which decide how the sky steps.
