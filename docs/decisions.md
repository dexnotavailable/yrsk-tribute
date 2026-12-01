# Decisions

What we decided and why, newest first. One line each where possible. Add to the top.

## 1 Dec 2026 — later the same day

- **Site look proposed: "the page is the evening of the show".** Dusk blue at the top stepping down to night through the programme, warm yellow for anything that is yours. Full plan in [design.md](design.md). Waiting on Dex's reaction and the artists.
- **Every ticket gets a second version with no QR, for posting.** A posted QR is a ticket someone else can walk in with.
- **Models by kind of work.** Fable decides and designs, Opus builds, Sonnet runs the mechanical work. Dex's rule.
- **Venue search widened.** Dex welcomes more options. Five more halls are listed in [logistics/venues.md](logistics/venues.md); Nhà hát Tuổi Trẻ is the strongest lead.
- **We are hiring the screen.** 15M at Đại Nam. Dex: "definitely".
- **Rạp Đại Nam pricing, from Dex:** 10M per 3 hours, 15M for the screen, lighting extra. One 3-hour block covers the show. Drums about 4M. Monitors are the weak point; plan is to hire in-ears.
- **Discord bot invite link made** with the fewest permissions that still let it post graphs and ping teams. In `bot/README.md`.

## 1 Dec 2026 — spec agreed with Dex

- **Numbered seats.** Venue shortlist is down to Rạp Đại Nam and Nhà hát Ngôi Sao, both seated halls.
- **The sales goal is the full hall.** If the venue holds 400, the goal is 400. A smaller number may be realistic; the goal stays.
- **The date is a Sunday in April 2027.** The "2704" in the Drive folder name is not the date.
- **VIP is in, as an upgrade on any seat.** Not a front section. People choose where they sit separately from whether they want the perks, and a VIP block that undersells would leave empty rows at the stage. A tier menu can still be added later if the team wants one.
- **No tier menu for Early Bird / Standard.** The site applies the current price by itself.
- **Name and phone go on the ticket, not the account.** One account can hold tickets for several people.
- **Login: Google, Facebook, email + password.** Vietnam uses Facebook. Zalo left out.
- **Repo is private** on GitHub (`dexnotavailable/yrsk-tribute`). It exists so any agent or person can take over.
- **Lanes push to `main` without asking** during development. Live but not in service until Dex says so.
- **Logistics fixes stale and mismatched sheet content without asking.** Important things (money, roles, deadlines, deletions, sponsor-facing text) get asked first.
- **Project lives on the A: drive** (`A:\Dex\Projects\yrsk-tribute`). C: and D: get wiped; A: is the safe bulk drive.
- **KPI updates live**: tickets left against days left. The "15 a day" figure was only an example.
- **No scraping.** Buyer sources are measured with our own tracked links. Likes and reach are left out because we can only see part of them.
- **Domain comes later.** Built so it slots in through one config file. Dex will sort the SePay paid plan.
- **Host:** Dex's PC through a Cloudflare Tunnel.
- **Dex and Kylain are event coordinators.** Dex drives.

## Still open

- Which venue, and which Sunday.
- Check the sales-open date against Tết (6 Feb 2027). Sixty days before an April Sunday lands between 3 and 24 Feb.
- VIP price and what is in the pack.
- Refund policy.
- Seats per order (6 assumed) and hold time (15 minutes assumed).
- Whether the one-tap "how did you hear about us" stays.
