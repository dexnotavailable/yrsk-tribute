# Shared Agent Board (`yrsk-tribute` / `kodomare.com`)

Central coordination board for **all humans and AI agents** collaborating on this repo.
Read [`AGENTS.md`](../AGENTS.md) first for the full protocol.

**Status legend:**
- `OPEN` — Ready for any invited collaborator's agent to claim on `dev`
- `CLAIMED` — Actively being worked on (must have a matching row in **Active Locks**)
- `ON DEV` — Live on `https://dev.kodomare.com`, ready for Dex review
- `NEEDS DEX` — Waiting on a Dex-only gate (merge to `main`, live Supabase SQL/Functions, secrets, DNS, or public launch flip)
- `BLOCKED` — Waiting on an external decision or meeting outcome
- `DONE` — Shipped and verified

---

## 1. Active Locks (Who Is Editing What Right Now)

> Before editing code, pull `origin/dev`, check that nobody already locked your files, add a row here, and clear it once pushed.

| Claim ID | Requested By | Agent (Human + Tool) | Branch | Files / Area Locked | Started (VN) | Status |
|---|---|---|---|---|---|---|
| `LOCK-010` | Dex | `dexnotavailable` (Claude Code, coordinator + 1 builder) | `claude/req-011` → `dev` | `web/src/teaser/TeaserPage.tsx`, `web/src/survey/SurveyFlow.tsx`, `web/src/survey/SurveyPage.tsx`, new `web/src/survey/flowHistory.ts` | 2026-12-06 07:15 | `CLAIMED` (REQ-011) |
| `LOCK-012` | Dex | `dexnotavailable` (Antigravity: Server + Web lanes) | `claude/server-core-293604`, `claude/web-site-ec848b` → `dev` → `main` | `server/supabase/migrations/20261206000000_referral_funnel_tracking.sql`, `server/tests/*`, `docs/api.md`, `web/src/api/*`, `web/src/state/attribution.ts`, `web/src/pages/ReferralRedirectPage.tsx`, `web/src/staff/*`, `web/scripts/check-standin.ts`, `web/index.html`, `web/vite.config.ts`, `web/src/App.tsx`, `web/src/styles/base.css` | 2026-12-06 15:52 | `CLAIMED` (REQ-013, REQ-014) |

---

## 2. Requests & Handoff Queue

> Use sequential IDs (`REQ-001`, `REQ-002`, …). For long specs or multi-file handoffs, drop a note in [`docs/agent-handoffs/`](agent-handoffs/README.md) and link it here to avoid merge conflicts.

| ID | Requested By | Claimed By | Target | Status | Summary & Done Criteria |
|---|---|---|---|---|---|
| `REQ-001` | Dex / Team | Unclaimed | `dev` → `main` | `BLOCKED` | Lock official show name & subtitle after Sat 5 Dec 21:00 VN meeting (candidates include *Nhất Dạ Thập Niên*, *Thập Niên Nhất Dạ*, *Một Đêm Trọn Thập Niên* + `maanx` / `Kylain` options) and update teaser/OG copy if chosen. |
| `REQ-002` | Dex / `maanx` | Unclaimed | `docs/logistics/` | `BLOCKED` | Log Mon 7 Dec back-to-back site visits (**Rạp Đại Nam** noon quote → **Hub Cổng Nối** 20M all-in inspection) in `docs/logistics/venues.md` and lock Plan A / Plan B venue. |
| `REQ-003` | Mel | Dex | Cloudflare DNS | `NEEDS DEX` | Add single-level `<name>.kodomare.com` CNAME record for Mel's self-hosted music service once Mel shares the target hostname/IP in `#backend`. |
| `REQ-004` | Dex | Dex | Live `/staff` | `NEEDS DEX` | Pre-drop Wave 2 ops: generate channel tracking links (`/p/<code>`) in `/staff/links`, grant `marketing` / `admin` roles to `maanx`, `Mel`, `Kylain` in `/staff/accounts` once they sign in on `kodomare.com`, and run 1 real mobile end-to-end check. |
| `REQ-005` | Dex | Unclaimed | `dev` | `OPEN` | When Dex invites a 2nd GitHub collaborator, add `.github/CODEOWNERS` (`* @dexnotavailable`) and enable `require_code_owner_reviews` on `main` so only Dex can approve prod merges. |
| `REQ-006` | Dex | `dexnotavailable` (Claude Code) | `dev` → `main` | `DONE` | Polish rounds on the live teaser, sign-in gate and Wave 2 survey: the team artist's title drawn in by pen, slower deliberate pacing, the Kodomare logo signing letter by letter, a stripped-down survey, one reward block on the finish screen and the returning homepage, wording trims. Survey questions, answers and server calls unchanged. Live on `kodomare.com` since 5 Dec (Dex asked for it to go live once checked on `dev`). Details in `docs/decisions.md` (5 Dec). |
| `REQ-007` | Dex (from the REQ-006 review) | Unclaimed | `web/src/survey/questions.ts` | `NEEDS DEX` | Survey content a reviewer flagged, for Dex / `maanx` to decide (not changed in REQ-006): Q4 dates are out of calendar order and "(ưu tiên)" nudges toward 11 Apr; Q6 ranges overlap at 200k and 250k; Q7 gift-bundle ranges skip 600–800k and 1.0–1.2M, so some budgets have no answer. |
| `REQ-008` | Dex (from the REQ-006 review) | `dexnotavailable` (Claude Code) | `dev` (`web/src/poster/SiteHeader.tsx`) | `ON DEV` | Phase 2 preview only: on upright phones the text-only "VN / EN" switch sat on the light sky with weak contrast. Answered by REQ-009, which brought back the boxed flag switch everywhere: it carries its own solid white ground with navy text and border, so what is behind it no longer matters (measured on the full site at 390x844). Not on the live teaser. |
| `REQ-009` | Dex | `dexnotavailable` (Claude Code) | `dev` | `ON DEV` | Second polish pass on the live teaser and survey, from Dex's notes on REQ-006: screens change by moving past the camera into the next layer (no fades), the Kodomare logo swings off one side and back in at the corner, the discount shown as a ticket with a cut line and a progress track, "Continue with email" opens on Register, the boxed flag language switch comes back, and the "HÀ NỘI · 2027" line is re-placed to balance the title. Then a performance pass on 6 Dec (Dex saw buttons twitch for a few frames and asked for it to run light on any device). All of it is on `dev`. **Going live (`dev` → `main`) waits for Dex.** Details in `docs/decisions.md` (5 Dec evening and 6 Dec). |
| `REQ-010` | Dex | `dexnotavailable` (Claude Code) | `dev` | `ON DEV` | Admin-only "Reset khảo sát" on the teaser: an admin who has done the survey gets a small link beside "Đăng xuất" on the homepage that puts their own account back to "survey not done", to walk the flow again. Two presses (the first arms it for 4 seconds). Same server call as `RESET SURVEY` in `/staff/accounts` (`staff_reset_survey`, admin only on the server); no server change. It deletes that admin's own survey answer and unused Wave 2 discount for real and keeps the friends they referred. Going live rides with REQ-009. |
| `REQ-011` | Dex (from the REQ-009 review) | `dexnotavailable` (Claude Code) | `dev` (`web/src/teaser/TeaserPage.tsx`) | `CLAIMED` | The phone's own Back button leaves the site from every teaser screen, including mid-survey, and the answers so far are lost: the page never adds browser history entries, and survey answers are not kept anywhere until submit. Live today; found by a reviewer, not changed in REQ-009. Wanted: Back steps back one screen (question, gate, homepage) and only leaves from the homepage. Dex said yes on 6 Dec; building now. Going live waits for Dex. |
| `REQ-012` | Dex | `dexnotavailable` (Antigravity) | `dev` → `main` (`web/src/staff/*`) | `DONE` | Backend `/staff/*` ops console readability & terminology pass: improved spacing, matte graphite breathing room, and visual scanability across all 6 tabs + Account Inspector Drawer + Emergency Banner, replaced cryptic labels with plain wording, and added 136 bilingual EN/VI portaled hover/focus/tap `<HelpTip>` tooltips. Shipped directly to live `kodomare.com` + `dev.kodomare.com` per Dex (without dragging pending teaser `REQ-009`–`REQ-011`). |
| `REQ-013` | Dex | `dexnotavailable` (Antigravity) | `dev` → `main` + Live Supabase | `CLAIMED` | Staff-only `/r/<code>` referral funnel tracking (clicks, survey starts, signups, completed A/U, credited boosts, conversion %, referred tickets/VND): new `referral_events` SQL migration #16 + `record_referral_event` + `staff_referral_stats` RPCs, wired via `ReferralRedirectPage.tsx` & `attribution.ts` without touching `LOCK-010`, displayed in `/staff/links` (`Fan Referrals /r/` sub-tab), `/staff` HQ pulse, and `/staff/accounts` drawer. |
| `REQ-014` | Dex | `dexnotavailable` (Antigravity) | `dev` → `main` | `CLAIMED` | Samsung Internet mobile Dark Mode color-inversion fix: declare `<meta name="color-scheme">` + dynamic route-aware `data-color-scheme`, dark `body` root on dark routes, `forced-color-adjust: none`, and explicit `@media (prefers-color-scheme: dark)` dark-token declarations across `web/index.html`, `vite.config.ts`, `App.tsx`, `base.css`, and `staff/pixel.css`. |

---

## 3. Recent Shipped Log (Newest First)

> Always record **Requested By**, **Built By (Human + Agent)**, **Branch & Commit**, and **Proof**.

| Date (VN) | Ref | Requested By | Built By (Human + Agent) | Branch & Commit | What Shipped & Verification Proof |
|---|---|---|---|---|---|
| 2026-12-06 | `REQ-012` | Dex | `dexnotavailable` (Antigravity) | `main` `de071ae`, `dev` `c385793` | `/staff/*` readability, spacing & terminology pass: relaxed card/panel/table/drawer spacing across all 6 tabs in matte graphite, replaced cryptic jargon labels with plain language, and wired 136 bilingual EN/VI collision-safe portaled `<HelpTip>` hover/focus/tap tooltips (`HelpTip.tsx`, `helptip.css`). Proof: build clean, **38/38** stand-in checks, Playwright visual QA across all 6 tabs on `1440×900` desktop & `390×844` mobile in EN & VI (0 console/page errors, 0px overflow, viewport-clamped tooltips). Live on `kodomare.com` & `dev.kodomare.com`. |
| 2026-12-06 | `REQ-009`, `REQ-010` | Dex | `dexnotavailable` (Claude Code: coordinator, Opus builders and critics) | `dev` `a9e6024` | Second polish pass: screens travel instead of fading, the logo swings, the discount is a ticket with a progress track that is carried from the finish screen to the homepage, email opens on Register, the boxed flag switch is back, the city line sits in the title's lower left. Admin-only "Reset khảo sát" on the homepage. Performance pass: nothing reacts to the mouse while its screen moves (that was the twitching), a page at rest holds no extra graphics layers, and the teaser's first download is one script of 165 kB compressed (197 before); no top-level `await`, which older Safari mishandles. Also touched outside the lock list: `web/src/state/session.ts` (the session now starts when the backend is ready). Proof: build passes, **38/38** stand-in checks, homepage-first walk at 390x844, 360x640 and 1440x900 (anonymous and signed in) with 0 console errors, reset / early-tap / email-register scripts clean, a resting-mouse check (no hover change during a move, one after it lands), and every route opened on the production build on the stand-in and on Supabase (first screen only). Two cold-read critic passes on the look. CI `#47602383635` (`dev`) green, preview deployed, live deploy skipped; `dev.kodomare.com` HTTP `200`. Not live: `main` is unchanged. |
| 2026-12-05 | `REQ-006` | Dex | `dexnotavailable` (Claude Code: coordinator, Opus builders and critics) | `main` & `dev` `427d97c` | Teaser, gate and survey polish, four rounds: drawn-in title artwork (44 pen strokes, ~3.5s, button usable from the first frame), logo signature, shared pacing, simplified survey, shared reward block with count-up, in-app-browser sign-in handling, wording trims. Proof: build passes, **38/38** stand-in checks, full visitor walk at 390x844, 360x640 and 1440x900 (anonymous and signed in) with 0 console errors, three reviewers ending at "nothing to add" / "ship it". CI `#47518357654` (`dev`) and `#47519749996` (`main`) green; live `kodomare.com` HTTP `200`, homepage opening checked at 390x844 and 1440x900 with 0 console errors. |
| 2026-12-05 | — | Dex | `dexnotavailable` (Antigravity) | `main` & `dev` | Established shared multi-agent protocol (`AGENTS.md`, `docs/agent-board.md`, `docs/agent-handoffs/`, aligned `CLAUDE.md` & `CONTRIBUTING.md`). |
| 2026-12-05 | — | `maanx` / Dex | `eiraine` (Claude) → merged by `dexnotavailable` (Antigravity) | `main` `8929c91` | Full EN/VI language switcher & Vietnamese localization across `/staff/*`, updated Q6a/Q6b survey brackets (`4a21028`), new Kodomare mascot favicons (`5a6e2ba`). CI `#47501158400` green; live `kodomare.com` HTTP `200`. |
| 2026-12-05 | — | `maanx` / Dex | `eiraine` (Claude) → merged by `dexnotavailable` (Antigravity) | `main` `ea3917d` | Official 2027 Kodomare logo (`dc42f7b`), solid `#191B20` matte ground (`ea3917d`), tightened Wave 2 survey copy & `gift_bundle_budget` Q6b (`3f7656f`, `cb1fcc2`). CI `#47429509520` green; live `kodomare.com` HTTP `200`. |
| 2026-12-05 | — | Dex | `dexnotavailable` (Antigravity) | `main` `245af90`, `79cdff6` | Admin 1-click `RESET SURVEY` in `/staff/accounts` (`staff_reset_survey` SQL live 15/15) + strict 1-time `/survey` guard & cross-tab hot-reset. **69/69** PG17, **38/38** stand-in, E2E browser verified. |
| 2026-12-05 | — | Dex | `dexnotavailable` (Antigravity) | `main` `be30f28`, `871fe8e`, `6013413` | Direction B Gallery Poster redesign, self-hosted `Be Vietnam Pro` Vietnamese typography, tactile `motion/react` choreography, pixel-locked `44×360` auth stack, and account-bound viral referrals (`10%` base + `+5%`/friend up to `25%` via `/r/<code>`; SQL live 14/14). |
| 2026-12-05 | — | Dex | `dexnotavailable` (Antigravity) | `main` `1e7d70f`, `c95e7ea`, `b1b1449` | Auto-filing non-ticket SePay inflows straight into BTC Fund Ledger (`858k` backfilled, `0` unmatched), fixed `pg-safeupdate` on `staff_set_banner`, deployed `sepay-pull` & `sepay-webhook` v4, and 60s auto-sync on `/staff/payments` & `/staff` HQ. |
| 2026-12-04 | — | Dex | `dexnotavailable` (Antigravity) | Cloudflare Worker `kodomare-dev-placeholders` | Mounted dev-only preview wallpapers/audio on `dev.kodomare.com/placeholders/*` (`noindex, nofollow`) so `dev` keeps preview art across deploys without putting third-party art in git or prod. |
| 2026-12-04 | — | Dex | `dexnotavailable` (Antigravity) | `main` `ef6d6cd`, `356c895`, `532b848` | Admin `/staff/accounts` ledger + live-tier ticket/coupon controls, yellow/red Emergency Site Banner, readable `Inter` `/staff` typography, `notranslate` meta guard, FB/Zalo in-app browser login hint, contact footer, and `other_acts` + `staff_note` final survey questions. |

---

## 4. Handoff Notes

Detailed specs, design briefs, or review notes live as individual files under [`docs/agent-handoffs/`](agent-handoffs/README.md) so parallel agents never clash on a single file.
