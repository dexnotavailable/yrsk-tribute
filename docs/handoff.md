# Project Overview & Team Handoff

One-page guide to the Yorushika tribute project for teammates (**dwmaanx**, **Mel**, **Kylain**, BTC) and any assistant helping them. Updated **4 Dec 2026**. If anything here disagrees with [docs/decisions.md](decisions.md), the decisions file wins.

---

## 1. The Show at a Glance

- **What:** Yorushika tribute concert by **Kodomare** (12 songs / 3 sets) + **2 guest bands** (~3 hours, doors 18:00, end 21:00).
- **Target Date:** **Sunday 11 April 2027** (avoids the Hùng Kings weekend 16–18 Apr and late-April exams; unconfirmed until venue deposit).
- **Venue (active 3-way Plan A / Plan B scout ahead of Sat 5 Dec 21:00 meeting):**
  - **Plan A contenders (200–400 seated):** **Rạp Đại Nam** (89 Phố Huế, ~400 seated — raised prices since Sep 2026; in-person quote meeting **Mon 7 Dec noon**) and **Hub Cổng Nối** (Số 2 Trịnh Công Sơn, 200+ seated / up to 400 standing, ~20M list / rumored ~15M negotiable with LED).
  - **Plan B fallback (smaller):** **Polygon Musik Complex 01** (Tây Sơn, 18–20M for 8h incl. rehearsal, max 120 seated / ~250 standing, projector only).
  - *Dropped:* Nhà hát Ngôi Sao / Star Galaxy (60M + 30M rehearsal).
  - Full comparison & break-even math: [docs/logistics/meeting-2026-12-05.md](logistics/meeting-2026-12-05.md) and [docs/logistics/venues.md](logistics/venues.md).
- **Audience:** Mostly 18–25 (anime fans, osu! players, J-pop/Yorushika fans). Most Wave 1 survey respondents (163 replies) have never attended a live show before.

---

## 2. Launch Strategy & Live Web (`kodomare.com`)

`kodomare.com` is now owned on Cloudflare and splits into two hosts:

- **`kodomare.com` (live next week — Phase 1 Teaser & Demand Test):**
  - Minimal dark coming-soon landing (`YORUSHIKA TRIBUTE · HA NOI, VIETNAM · COMING SOON`) with a 1-by-1 branching **Wave 2 survey** (questions finalized at the **Sat 5 Dec** meeting).
  - Split entry gate: **Log in** (1-tap **Google, Discord, Facebook**, or **Email** — all live on Supabase!) to bind a **percentage-off ticket discount** directly to their account **plus** a lenient shareable coupon code (`W2-XXXXXX`) they can save or share with a friend — or **Continue as anonymous**.
  - **Purpose:** "Selling tickets without selling tickets" — real Hanoi demand & venue-format data *before* locking a big venue deposit.
- **`kodomare.com/staff` (Staff Ops Console — dark-grey pixel UI, English):**
  - Role-gated (`marketing`, `door`, `admin`):
    - **Link Tracker (`/staff/links`):** Marketing grabs opaque short links (`kodomare.com/p/k7m9x2`, auto-stripped from the URL bar on arrival so they don't look like tracking links), pastes the FB/TikTok post URL inline, downloads flyer QRs, and tracks **unique visits → survey starts → completions → sign-up conversion % → paid tickets & VND**.
    - **Survey Pulse (`/staff/survey`):** Live answer charts + CSV export.
    - **Payments, Orders & Door (`/staff/payments`, `/staff/orders`, `/staff/door`):** Unmatched SePay queue, fund ledger, order search, and mobile QR check-in.
- **`dev.kodomare.com` (Preview):** Full v3.1 show site & upcoming booking features, gated behind a staff preview PIN (stored in Cloudflare env vars, never in git).
- **Target Timeline:** Teaser + Wave 2 survey live next week → full show announce **28 Dec** → ticket sales open **9 Jan or 16 Jan 2027**.

---

## 3. Money, SePay & `#finance`

- **Event Bank Account:** Treasurer's VPBank account (`…2003`, linked in SePay) is used **exclusively** for Kodomare funds (`fund_dedicated_account = true`).
- **SePay Status:** Live 5-minute `sepay-pull` cron is proven on Supabase. Free plan covers 50 transactions/month — upgrade to paid (180 tx/mo = 120,000đ) before ticket sales open in January.
- **`#finance` Discord Updates:** Bot renders a clean dark-slate **"Quỹ sự kiện"** (Event Funds) ledger widget with no bank account details displayed (sample previews in [`bot/samples/`](../bot/samples/)); auto-posting stays off until Dex approves the flip.
- **Cash Timing:** Venue deposit & upfront costs before January come from BTC seed contributions; ticket revenue arrives once sales open in Jan (see [docs/logistics/budget-draft.md](logistics/budget-draft.md)).

---

## 4. Where Everything Lives

- **GitHub repo (public):** `https://github.com/dexnotavailable/yrsk-tribute`
- **Google Drive (`2704_YRSK Tribute`):** Main sheet `TỔNG`, `DATA` (venues/sponsors/guests), `Notes`, `Ref tài liệu`, `Truyền thông`, and Wave 1 Survey Form (all IDs & links in [docs/logistics/reading-the-drive.md](logistics/reading-the-drive.md)).
- **Key Repo Docs:**
  - [README.md](../README.md) — Quick start & architecture
  - [docs/board.md](board.md) — Live lane status & open team checklist
  - [docs/api.md](api.md) — Live Supabase RPC & Realtime contract
  - [docs/design.md](design.md) — Visual brief (v3.1) & **artist deliverables list**
  - [docs/selling.md](selling.md) — Price ladder, VIP, merch, and sales calendar

---

## 5. Waiting on the Team

- **Sat 5 Dec 21:00 Meeting:** Lock Plan A / Plan B venue criteria, show name + concept/theme (`dwmaanx` & `Kylain`), Wave 2 survey questions, and comms timeline.
- **Mon 7 Dec Noon & Venue Visits:** Get Rạp Đại Nam's new post-Sep-2026 quote, plus in-person checks for Hub Cổng Nối & Polygon (deposit %, payment timing, real seating chart, sound/monitors/drums/lighting, load-in/curfew).
- **Before Ticket Sales (9 or 16 Jan):** Upgrade SePay plan, register `sepay-webhook` (`SEPAY_WEBHOOK_KEY`), create bot's `stats` Supabase login, finalize Early Bird / VIP / merch pricing, confirm guest bands & reveal dates, and replace placeholder site art with the team's own artwork ([docs/design.md](design.md)).

---

## 6. Contributing Safely

- Read [README.md](../README.md), [docs/board.md](board.md), and the top of [docs/decisions.md](decisions.md) before making changes.
- **Public repo rule:** Never commit passwords, API keys, preview PINs, real personal contact details, or borrowed placeholder art.
- No scraping of Facebook, TikTok, or any other platform — attribution comes from our own `/p/<code>` links.
- Support address for buyers: `kodomareband@gmail.com`. Questions on tech/repo: **Dex** (or `#backend` on Discord).
