# venue

Seat layouts as data files: one row per seat, with its block, row, number and position on the map. Owned by the Server lane. A migration made by `server/tools/make-seed-sql.ts` loads them into the database.

## The stand-in hall (not the real venue)

`stand-in-hall.json` and `stand-in-hall.csv` are **made up to build against**. The site must say so while `standIn` is `true`.

- 400 seats on two levels: rows A to O downstairs (22 seats each, 330 in all) and P to S upstairs (16, 18, 18, 18: 70 in all).
- The rows follow reports that Rạp Đại Nam has A to O downstairs and P to S upstairs. The seats per row are guesses chosen to add up to about 400.
- One centre aisle splits every row into a `left` and a `right` block. Seats are numbered 1 upward from left to right, as the audience faces the stage.
- Made by `server/tools/make-stand-in-hall.ts` (`npm run make-hall` in `server/`), so it can be remade.

When the venue's real chart arrives, replace both files and make a new seed migration from them (`npm run make-seed` in `server/`).

## The format

`stand-in-hall.json` names the layout and its seat list:

| Field | What |
|---|---|
| `id`, `name` | The layout's id and display name |
| `standIn` | `true` while this is not the real hall |
| `seatsFile` | The CSV beside it |
| `levels` | Each level's id and its rows, front to back |

The CSV has one row per seat, with this header:

| Column | What |
|---|---|
| `seat_id` | Unique, for example `A12`. Tickets point at it, so never reuse an id for a different seat |
| `level` | `downstairs` or `upstairs` |
| `block` | `left` or `right` of the aisle |
| `row`, `number` | Printed on the ticket |
| `x`, `y` | Centre of the seat in layout units. One seat is 10 units wide; the stage is above `y = 0`; bigger `y` is further back |
| `zone` | Empty today. Fill it to price blocks differently later |

Seats dropped from the file are kept in the database (marked out of the layout), never deleted, because tickets may point at them.
