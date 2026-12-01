# How the site looks

The look and feel of the public site and the staff screens: colours, type, layout, motion, and what the artists need to deliver. Proposed 1 Dec 2026. The Web lane builds from this page.

If the team's brand kit lands on different colours, they change in one file and everything else here still holds.

## The idea

**The page is the evening of the show.**

"Yorushika" means "only at night". So the site opens in the blue of dusk, the few minutes after sunset when the sky turns deep blue and the first lamps come on. As you scroll down through the programme, the sky behind each set gets darker, the way it will outside the hall while the band plays. By the last set it is full night, and the second booking button sits there like a lit window.

Everything else stays quiet so that two things carry the page: the artists' drawing at the top, and that slow change from dusk to night.

Warm yellow means one thing everywhere: **this is lit, this is yours.** The booking button, the seats you picked, your ticket.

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

## Motion

One moment, once: when the landing page opens, the drawing comes up out of the blue and the booking button lights. After that nothing moves by itself.

Things move only when you do something:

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

- The show's name and concept. The content team is choosing between four ideas, and the artists' drawing follows from that.
- Who the artists are and when a first sketch could exist.
- Whether the team's brand kit keeps these colours or changes them.
- Start and end times, which decide how the sky steps.
