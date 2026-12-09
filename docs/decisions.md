# Decisions

What we decided and why, newest first. One line each where possible. Add to the top.

## 6 Dec 2026 — The phone's Back button steps back a screen (REQ-011)

A reviewer found during REQ-009 that the phone's own Back button left the site from every teaser screen, mid-survey included, and the answers went with it. Dex said to build the fix.

- **Back steps back one screen.** Question, the question before it, the sign-in gate (only for someone not signed in), the homepage, and only from the homepage out of the site. Forward retraces the same steps. The in-page "Quay lại" and the phone's Back are the same move, so they cannot drift apart.
- **Answers so far are kept for the tab.** They sit in the browser's session storage (this tab only, sent nowhere) until the survey is sent, so Back, Forward and a reload keep them, and a reload stays on the same question. Sending the survey clears them, and so does an admin reset.
- **After sending, Back from the finish screen is the homepage.** The questions of a sent survey never come back: Back or Forward onto one goes on to the homepage.
- **How.** Every step forward adds a browser history entry at the same address, with the position kept in the entry. Entries are only ever added after a tap, because Chrome's Back button skips entries a page adds on its own. All of it lives in `web/src/survey/flowHistory.ts`.
- **`/survey` opened directly** steps the same way. Back from its first screen leaves to wherever the visitor came from.
- **Not changed:** what the survey asks, what is sent, any server code, any visible text.

## 6 Dec 2026 — Light on any device (REQ-009)

Dex saw buttons twitch for a few frames on the teaser while his graphics memory was nearly full, and asked for the site to run light on any device.

- **Nothing reacts to the mouse while its screen is moving.** The twitch was hover: a card or button passing under a resting cursor flipped to its hover look (lighter fill, border, 2px lift) for a few frames and back. A moving screen now takes no pointer. A tap during the arrival is passed on to the control under it, so early taps still work.
- **A page at rest holds no extra graphics memory.** The homepage used to keep seven pieces on graphics layers of their own all the time. They are now set up when the pointer reaches a control and let go 1.6 seconds later or when the move ends. Moving screens use fewer and smaller layers, and pieces grow less as they pass (at most 1.3× for big ones, 1.55× for small ones). The builder's estimate from layer sizes, on a phone: 15.6 → 11.3 MB at rest, about 31 → 20 MB at the peak of a screen change.
- **The teaser's first download carries only the teaser and the survey.** The full concert site (home poster, opening, log-in page, preview panel) and the pretend backend used in development are separate downloads now. Compressed script 197 → 165 kB, styles 16.3 → 11.7 kB. A direct link to a full-site page fetches it before the first screen, behind the loading line.
- **No top-level `await` in the site's code.** Every Safari before 27 mishandles a waiting file that several other files import (WebKit bug 242740), and iPhones are a large part of the audience. The pretend backend loads behind a plain promise instead: `apiReady` in `web/src/api/index.ts`, which says what may use `api` early.
- **Not changed:** how anything looks at rest, and the timing and direction of every move. Big pieces rise a little smaller as they pass.

## 6 Dec 2026 — Admin reset on the teaser (REQ-010)

- **An admin can reset their own survey from the homepage** (Dex). A small "Reset khảo sát" link beside "Đăng xuất", shown only to an admin who has done the survey. Two presses, so a slip does not wipe a survey. It calls the same admin-only server function as `RESET SURVEY` in `/staff/accounts`: the admin's own answer and unused discount are deleted, the friends they referred are kept, and the ticket's first-sight moment plays again on the next run. For walking the flow; nobody else sees it.

## 5 Dec 2026 (evening) — Second polish pass (REQ-009)

Dex went through the live teaser after REQ-006 and gave five notes, then one more on the ticket.

- **Screens change by travelling, not by fading** (Dex: "stuff moves past the screen as you basically zoom into the next layer"). Going forward, the pieces of the current screen fly out past the edges, growing as they pass, while the next screen comes up from depth: small and dim at first, full size and bright by half-way. Going back is the same in reverse: the screen shrinks away and the previous screen's pieces come back in from beyond the edges. A whole-screen change takes about 0.84 seconds, question to question about half a second. People who asked their phone for less motion keep short plain fades. The engine is `web/src/motion/depth.ts`.
- **The Kodomare logo swings off and back in** (Dex). Leaving the homepage, the signature at the bottom whips off the left edge with a stretch, and the small mark comes in from the same side at the top-left corner, overshoots a little and settles. Coming back runs the mirror.
- **The discount is a ticket** (Dex: "make it pop more... maybe put it on a ticket with the dotted cut line"). Bone paper with a notch at each end of a dotted cut line. The main part carries the percentage as the big number and the invite link printed along the bottom. The stub is a progress track (Dex: "more like a progress node than just individual checkboxes"): the base discount at the top, one node per friend down to the cap. When a friend's survey counts, the line inks down to the next node, the node is punched, its paper dot falls away, and the number steps up. At the cap a "TỐI ĐA" / "MAX" stamp lands. The first time it is seen, the ticket feeds out of a slot. The same ticket is on the finish screen and on the homepage of someone who already did the survey. Still ink on bone only; no new colour.
- **The ticket is carried from the finish screen to the homepage.** It is the same ticket in both places, so it does not fly away and come back: the ticket and the buttons under it glide from where they sit on the finish screen to where they sit on the homepage, and every line around them leaves and arrives like the rest of the screen. It does not feed out, count up or shine a second time on arrival; those belong to the first sight and to a real change in the numbers.
- **Signing in on the finish screen keeps its place.** Someone who did the survey without an account and signs in afterwards sees the sign-in buttons give way to one line, "Đang gắn ưu đãi vào tài khoản…", in the same space, and the ticket feeds out as that line clears. Coming back from Google lands straight on that line.
- **"Continue with email" opens on Register** (Dex). Most people who pick email on this page are new. Registering with an email that already has an account moves to Log in with what was typed still in place.
- **The boxed flag language switch is back** (Dex: "use the one from before... i feel its not bad"). This reverses the plain "VN / EN" text from the REQ-006 block below.
- **"HÀ NỘI · 2027" sits in the title's lower left.** Centred under the artwork it pointed at the imbalance Dex noticed ("Tribute" hangs to the right). It now stands on the script's baseline, flush with the wordmark's left edge, so the title reads as one block: wordmark on top, city left, script right.
- **Not changed:** what the survey asks, its answers, what is stored, and all server code.

## 5 Dec 2026 — Teaser and survey polish (REQ-006)

Dex asked for improvement rounds on the live teaser, gate and survey: slower and more deliberate motion, a simpler survey, small confident details. hiwaeri delivered the title artwork the same afternoon.

- **The title is hiwaeri's drawing, and it draws itself in** (Dex). A girl's line drawing, YORUSHIKA in hand-cut capitals, "Tribute" in script. It replaces the typeset title on the teaser. The page shows her real pixels and only decides when each one appears: 44 pen strokes in the order a hand would make them, about 3.5 seconds. Sources are in `art/brand/title/`; `web/scripts/trace-title.py` rebuilds the timing.
- **The Kodomare logo signs the page** at the bottom, letter by letter with a small bounce, once the pen has finished. It is the band's signature now, not the first thing on the page.
- **Nobody waits for the drawing.** The button can be tapped from the first frame and is fully on screen at about 1.5 seconds. A tap, key or scroll settles the opening in a quarter of a second. It plays once per browser session; after that the page arrives in one short fade.
- **Pace: a little slow, deliberate** (Dex: "not too snappy"). Things arrive in about half a second and leave in a quarter; presses answer at once. One set of timings for the whole public site, in `web/src/styles/tokens.css` and `web/src/motion/springs.ts`.
- **Wording rule: no line that answers a question nobody asked** (Dex, on "Không cần nhớ mã"). Every line is a fact the visitor needs or an action. Cut under it: the reassurances on the gate and the finish screen, and the survey hints that repeated what the checkboxes and the Skip button already show.
- **The survey screen is stripped down.** No numbers on the answer cards, no question counter, no key tips, no title strip. Single-choice answers move on by themselves; multi-choice and text use one main button. One back control. One 560px column on computers, shared by the gate, the questions and the finish screen.
- **One reward block** for the finish screen and for the homepage of someone who already did the survey: the percentage as the big number, a 10 to 25% meter, the friend count, a labelled copy-link button. When a friend's survey has raised the discount since the last visit, the number counts up and the next step fills.
- **The language switch is plain "VN / EN" text.** The boxed flag had become the loudest thing on the page. *(Reversed the same evening: see REQ-009 above.)*
- **Google sign-in is hidden inside in-app browsers** (Facebook, Messenger, Instagram, Zalo, LINE, TikTok), where Google refuses to work. The gate offers a "copy page link" button instead.
- **Not changed:** what the survey asks, its answers, what is stored, and all server code.
- **How it was run:** separate builders on separate files (motion and teaser, survey, icons, title), two critics and one cold read, four rounds, until the critics had nothing to add.

## 4 Dec 2026 (afternoon) — `kodomare.com` acquired, OAuth & migrations live, Phase 1 Teaser + Pixel `/staff`

- **`kodomare.com` acquired on Cloudflare** (Dex). Host split: **`kodomare.com`** = live site (starting next week as the dark coming-soon teaser + Wave 2 survey + `/p/<code>` links + `/staff`); **`dev.kodomare.com`** = live full-site preview behind a staff PIN stored only in Cloudflare env vars (never in the public repo). Hosted on **Cloudflare Workers Static Assets**.
- **All 4 Auth providers live on Supabase** (`mcrpmomjdmwayjolelni`): **Google** (`kodomare-web` in production), **Discord** (fresh `Kodomare` OAuth app `1578352161383780362`, separate from `máy chạy thận`), **Facebook** (`Kodomare` app `2264104474988335`, pending Live switch once `kodomare.com/privacy` is deployed), and **Email** (`Confirm email` OFF, minimum password length raised from 6 to 8).
- **Phase 1 Live Teaser + 1-by-1 Branching Wave 2 Survey:** Live next week on `kodomare.com` with a dark coming-soon landing (`YORUSHIKA TRIBUTE · HA NOI, VIETNAM · COMING SOON`) → split gate (Left: 1-tap OAuth / Email login for ticket discount coupon; Right: continue as anonymous) → 1-question-at-a-time branching survey (final questions locked at the 5 Dec meeting).
- **Account-bound `%`-off + shareable coupon (Dex):** Wave 2 sign-up discount is percentage-off and bound directly to the user's account **in addition to** a lenient shareable code (`W2-XXXXXX`, default `max_uses = 2`) they can keep or give to a friend.
- **Whole Staff Backend Website (`/staff/*`) in a dark-grey pixel aesthetic** (Dex): English ops console (`marketing`, `door`, `admin` roles) covering HQ stats, **Link Tracker** (`/staff/links`, Grab & Claim board with opaque 6-char random paths `/p/<code>` stripped from the address bar on arrival + inline post-URL input + flyer QR download + full-funnel conversion metrics), **Survey Pulse** (`/staff/survey`), **Payments & Fund Queue** (`/staff/payments`), **Orders**, and **Door Check-In**.
- **`dwmaanx`'s VPBank `…2003` confirmed Kodomare-only** (Dex): `fund_dedicated_account = true` and `fund_account_label = 'Quỹ sự kiện'` — no bank name/digits shown on the `#finance` widget.
- **All 3 new additive SQL migrations applied live on Supabase** (`20261204100000_fund_ledger`, `20261204120000_teaser_survey_links`, `20261204130000_coupon_pct_and_dedicated_fund`; 9/9 in `schema_migrations`, live smoke-tested).
- **Discord `#backend` (`1578351775168335882`)** opened for short, lowkey plain-text progress updates (no widgets). Bot also gained a reusable read-only `npm run sync-discord` bridge (`bot/outbox/`, gitignored) so any coordinator agent can pull team updates without posting.

## 4 Dec 2026 — Discord sync: SePay fund updates approved; venue back to 3-way Plan A/B scout

- **Bot gets SePay fund ("sao kê") updates** (Dex). `dwmaanx` promised BTC transparent fund updates in `#finance` (`1577195668127227904`). Bot lane is building a clean visual update widget (preview samples first; all Discord posting stays OFF until Dex approves the visual, channel allowlist, and personal-transfer filter).
- **Venue reopened for a 3-way Plan A / Plan B scout** (Discord `#thông-báo` & `#planning / Venue`, 2–4 Dec):
  - **Rạp Đại Nam** raised prices since Sep 2026; the venue scheduled an in-person meeting **Mon 7 Dec noon** to give the new rate.
  - **Hub Cổng Nối** (Số 2 Trịnh Công Sơn) scouted at ~20M list (10M hall + 5M sound + 5M light/LED; backline extra), rumored negotiable to ~15M, **200+ seated** / up to 400 standing.
  - **Polygon Musik Complex 01** (Tây Sơn) scouted at 18–20M for 8h incl. rehearsal (projector only, no LED), max **120 seated** / ~250 standing.
  - **Team meeting Sat 5 Dec, 21:00 VN** to settle Plan A/B venues, show name & concept, and comms timeline. Target show date remains **Sun 11 Apr 2027** (unconfirmed to team); announce target **28 Dec**; ticket open **9 Jan or 16 Jan**.
- **Root `.gitignore` fixed (`data/` → `/data/`):** bare `data/` had been silently hiding `web/src/data/event.ts` and `standin.ts` from `main`.
- **Supabase `Confirm email` is OFF** (Dex, 2 Dec) and **Server verified all 6 Web Supabase contract questions** (4 Dec): `seats`/`orders` Realtime + safe column grants, `update_me` null-preserving, `42501` mapping, `422 user_already_exists`, `error.hint` JSON on all `PTxxx` refusals; only open polish is bumping Auth Dashboard min password length from 6 to 8.
- **Loading line set to `"Chờ xíu…"` / `"Loading…"`** (Dex, 2 Dec).

## 2 Dec 2026 — Ngôi Sao quoted; all art is the artist's

- **Nhà hát Ngôi Sao quoted 60M** (Dex). Đại Nam's hall and screen together are 25M, so Đại Nam stays the venue.
- **Every visual on the site is a placeholder** (Dex): the title lettering, the mascot, the poster background and the rest. The team's artist designs all of them.

## 2 Dec 2026 — design version 3.1, from the screen-by-screen review

- **Seven rules for every screen,** set by Dex with the Web lane: space and focus; reading order is the hierarchy; neutral with colour that means something; solid minimal objects; Inter with one rare italic serif accent, action buttons at weight 800; cute but quiet motion with nothing following the mouse; less on screen. Written into [design.md](design.md).
- **Black `#0A0A0A`** for the cinema bars, the main button and the end screen, which is now black like end credits instead of Night navy.
- **Upright phones get no bars** (full screen); computers and sideways phones get the letterbox.
- **The poster:** "YORUSHIKA" with *Tribute* in italic Newsreader (working name), navy letters; the Kodomare logo under it, out of the header; one date line "Chủ nhật, 11 tháng 4 — Rạp Đại Nam"; a bare "Đặt vé" with no price beside it.
- **Motion:** mouse and tilt depth are out; only the background sways by itself. The music bars on the title are off until Dex places them.
- **The programme is a vertical timeline.**
- **The poster background art is required,** not optional: a wide band of sky with no people in it.

## 2 Dec 2026 — Đại Nam prices corrected

- **Hall 15M for 3 hours, screen 10M** (Dex). The first figures had them the other way round. The known total at Đại Nam stays 34M: hall 15M, screen 10M, rehearsal 5M, drums 4M.

## 2 Dec 2026 — repo made public

- **The GitHub repo is public.** Dex asked for it so dwmaanx's assistant can read it. The coordinator first listed what would become readable — the budget and cash on hand, the sales playbook, the treasurer's bank account ending and initials in `deploy/sepay.md`, team nicknames, Dex's Windows username in paths — and recommended a collaborator invite instead. Dex chose public.
- **Checked before flipping:** no passwords, keys or tokens anywhere in the history; the only pictures ever committed are the Kodomare logo and the bot's sample charts.
- **From now on:** anything committed is readable by anyone, history included. Secrets, personal data and other people's art stay out, as before, and that now matters more.
- **A one-page handoff** for dwmaanx and her assistant is in [handoff.md](handoff.md).

## 2 Dec 2026 — date and venue locked

- **The show is on Sunday 11 April 2027 at Rạp Đại Nam.** Dex, reviewing the site with the Web lane: "lock in the following: sunday 4/11 - Rap Dai Nam". Until now the venue was down to two halls.
- **The poster carries it as its only subtitle:** "Chủ nhật, 11 tháng 4 · Rạp Đại Nam".
- **From the same review:** the cinema bars are pure black, not navy ("switch to black, again its supposed to be cinematic"); the Kodomare logo moves from the header into the poster in place of the words "kodomare band"; the booking button is to be "the button that sells"; the opening's language control becomes a boxed switch whose knob is the flag, and sound a plain speaker button.

## 1 Dec 2026 — design version 3, from Dex's look at the first build

- **Flat, straight, calm and premium.** Dex told the Web lane the first build was "wayyyy too ai templated", too wonky to sell at a premium, and not tranquil enough for a tribute. No button shadows, everything aligned, a clean trustworthy typeface, and the "One Planet" type placement at the top.
- **What it replaces:** version 2's hard-shadow paper controls, hand-cut edges, tilts, swinging tags, stamps, bounces and the "cute" mood. `docs/design.md` is updated.
- **The Web lane's calls inside that:** Inter as the one sans typeface, a quieter Sky `#8EAFD2`, Paper `#F6F5F1`, the main button in solid Ink, Marker softened to `#F0DC82` and kept only for what is yours.
- **Not yet confirmed by Dex:** that "the font in the ref" means the "One Planet" poster.
- **The bot's KPI post is dark on purpose** and meant to stress the team, as Dex asked the Bot lane: its headline every 5 hours is "VÉ CÒN PHẢI BÁN HÔM NAY" (tickets still to sell today). It is a staff tool, so it does not follow the public site's look.

## 1 Dec 2026 — backend moves to Supabase

- **The database and login move to Supabase.** Dex said yes. Ticket sales and check-in must not depend on one home PC, and there must be only one list of seats.
- **What it replaces:** a server program with its own database file on Dex's PC, reached through a Cloudflare Tunnel.
- **What carries over:** the API contract, the rules, and the tests the Server lane already wrote. Storage and login get redone on Postgres.
- **It unblocks two things:** Google and Facebook login, and SePay's instant payment message. Both get permanent addresses without waiting for the domain.
- **Free plan to start.** The $25 a month plan from the January drop until the show is recommended and is Dex's to approve then.
- **How agents reach it:** through the official Supabase connector, once Dex connects it. Dex's Brave was not signed in to Supabase when checked, and agents do not sign in for him.
- **Dex's PC** keeps the bot and a nightly copy of the database.
- **The project was created at 13:55:** named `yrsk-tribute`, reference `mcrpmomjdmwayjolelni`, Singapore, free plan ($0 a month quoted), in Dex's organisation "dexCode". His older paused project in the same organisation is left alone.

## 1 Dec 2026 — Dex's calls after the overall review

- **No government paperwork and no song licence.** Dex's decision. Shows like this run informally, the team is not a legal entity, and other fan shows do not file either. The coordinator had flagged both; Dex chose to play by the same book as comparable shows.
- **The venue is a handshake deal.** At Rạp Đại Nam last time it was a deposit, then a bank transfer after the show. No contract.
- **Marketing will not sit on one person.** The team will sort out who.
- **Sponsors are a bonus, not a plan.** If none come, the team looks elsewhere.
- **Ticket sales open in January,** not at Tết. The selling plan now has two drops: Early Bird in January, VIP at Tết.
- **Hosting is being reconsidered.** Dex is open to the database living somewhere hosted instead of on his PC. Not decided. The Server lane has been told to keep its work portable meanwhile.
- **Dex's read on demand:** VNMC LAN converted about 3% of its community with three weak reasons stitched together. A music show is one strong reason that anyone can come for, so he expects this to be easier. He uses 0.3% to 0.5% for the big groups.

## 1 Dec 2026 — go

- **Build starts.** Dex gave the go for the Web, Server and Bot lanes.
- **Target date: Sunday 11 April 2027.**
- **The Web lane's head runs on Fable with helpers,** so every part is fleshed out. It is to find good libraries and study what good motion feels like before building.
- **Deliberate empty space** is the rule above the others: detail is placed, and the emptiness gives it focus.
- **The opening, from Dex:** white screen with a cute loading line, the Kodomare logo popping in letter by letter, a language switch (English blue with the British flag, Vietnamese red with the star) and a music switch in the style of iPhone switches, "click to continue", the logo fades out, the page assembles in layers.
- **Music on the site,** with solid white bars growing out of the title letters only when a note lands. A piano cover stands in until the band's own recording.
- **The Kodomare logo** is traced so each letter is its own piece. Its plum and brick stay with the logo and the opening.
- **Bot gets its own lane,** separate from the server.
- **The coordinator runs on Opus while tracking lanes** and returns to Fable for planning. A recurring check watches usage.
- **Logistics stays parked.** The Sheets connector is still refused.

## 1 Dec 2026 — references, selling plan, more answers

- **The look is rewritten** around eight references from Dex: a light summer-sky poster with giant type woven through the picture, and controls that are paper objects with weight. Replaces the dark dusk-to-night first version. See [design.md](design.md).
- **Top of the page, per Dex:** giant title letters layered with the mascot, "Yorushika Tribute" and "kodomare band" as the smaller lines, then the booking button, a small link that scrolls to the programme, and a "view tickets" button for people who own some. Black cinema bars on wide screens, none on phones.
- **Doors 18:00, ends 21:00.**
- **Support address: kodomareband@gmail.com.**
- **Staff screens are in English.**
- **Prices from Dex:** Early Bird 150k, Standard 200k, door 250k with only Standard sold at the door. He would like 250k for Standard if it does not hurt sales.
- **Seats per order: more than 6 is fine.** Set to 10 for now.
- **The site gets codes and invite-a-friend.** After paying, a parcel holds your invite code.
- **Sell around Tết** to catch lucky money.
- **Mascot placeholder:** the guitar drawing, cut out with SAM 3.1 as Dex asked.
- **The Tasklist is left alone for now.** The Sheets connector is still refused, and Dex does not want tokens burned doing it through the browser.
- **Proposed, not yet agreed** (all in [selling.md](selling.md)): show on Sunday 11 April; Early Bird opens 20:00 on Monday 8 Feb with 100 tickets; Standard rises to 250k from 29 March; VIP at 400k with 40 packs; a plastic card for every ticket; merch ordered at checkout; "sit next to me" links; a hall-fills-up bar with rewards.

## 1 Dec 2026 — Dex's answers to eight questions

- **No lanes start yet.** Keep specifying in words.
- **Look:** illustrated pictures; buttons and controls pixel-ish, with hard edges and weight, done well. Dex is gathering reference sites.
- **Mascot: yes.** The artist decides what it is.
- **Ticket money goes to the VPBank account already linked in SePay** (the treasurer's).
- **Three tier cards for now: Early Bird, Standard, VIP.** Tiers are a list that can grow. This replaces "Early Bird is applied automatically with no card".
- **How many songs are named up front:** not decided. Build named and hidden slots.
- **Domain: `kodomare.com`.** The band's own address; the tribute sits at a sub-address. Dex buys it.
- **Vietnamese with an English switch** from day one. This replaces "Vietnamese only, English later".

## 1 Dec 2026 — placeholder art and SePay result

- **Placeholder art is allowed while building.** Dex supplied 34 stand-in pictures to learn which kind of picture suits which spot. They are other people's work: never committed, always labelled, private preview only, all replaced before go-live. Copies are kept in `art/placeholders/` on A:.
- **The first build uses the illustrated look,** because that is what the placeholders are. Pixel stays as a switchable experiment. Dex: experiment freely, anything can be replaced.
- **The preview gets a shared password and an art panel** for flipping pictures per spot.
- **SePay works.** Payment detection by pulling the payment list works today. Waiting on Dex: which bank account, a paid plan, the domain. See `deploy/sepay.md`.

## 1 Dec 2026 — site design session with Dex

- **What the site should feel like:** clean, not machine-made, fluid motion above all, and cute. The audience is anime fans, osu! players, J-pop fans and the wider weeb crowd.
- **Booking order changed:** your details (name or nickname, phone, email) → tier cards → seat picker → pay → green tick. Tickets live in their own tab. Same layout on a phone, with more zoom on the seat picker.
- **One name, phone and email per order,** not per seat. Each ticket's name can be changed afterwards. This replaces the earlier "name and phone on every ticket".
- **Tier comes before seats.** Each tier is a card that sells its perks. VIP still works with any seat.
- **No refunds.** All ages. Parking is covered at Đại Nam; unknown elsewhere.
- **The programme shows songs.** Some named now, some hidden and revealed later. Guest bands get reveal slots.
- **The title is drawn art.** Working name "Yorushika Tribute". The coordinator traces the art into a vector file when it exists.
- **Two art approaches on the table:** pixel art (easier for agents to control) or flat and solid. Coordinator recommends pixel art with clean, non-pixel text. Not decided.
- **The site is specified fully in words first.** When Dex says go, a new Web lane starts and may fan out to helpers to assemble it.
- **SePay lane started** to check the account and get API access in place.

## 1 Dec 2026 — later the same day

- **Site look proposed: "the page is the evening of the show".** Dusk blue at the top stepping down to night through the programme, warm yellow for anything that is yours. Full plan in [design.md](design.md). Waiting on Dex's reaction and the artists.
- **Every ticket gets a second version with no QR, for posting.** A posted QR is a ticket someone else can walk in with.
- **Models by kind of work.** Fable decides and designs, Opus builds, Sonnet runs the mechanical work. Dex's rule.
- **Venue search widened.** Dex welcomes more options. Five more halls are listed in [logistics/venues.md](logistics/venues.md); Nhà hát Tuổi Trẻ is the strongest lead.
- **We are hiring the screen.** 10M at Đại Nam (corrected 2 Dec; first given as 15M). Dex: "definitely".
- **Rạp Đại Nam pricing, from Dex:** 15M per 3 hours, 10M for the screen (corrected 2 Dec), lighting extra. One 3-hour block covers the show. Drums about 4M. Monitors are the weak point; plan is to hire in-ears.
- **Discord bot invite link made** with the fewest permissions that still let it post graphs and ping teams. In `bot/README.md`.

## 1 Dec 2026 — spec agreed with Dex

- **Numbered seats.** Venue shortlist is down to Rạp Đại Nam and Nhà hát Ngôi Sao, both seated halls.
- **The sales goal is the full hall.** If the venue holds 400, the goal is 400. A smaller number may be realistic; the goal stays.
- **The date is a Sunday in April 2027.** The "2704" in the Drive folder name is not the date.
- **VIP is in, as an upgrade on any seat.** Not a front section. People choose where they sit separately from whether they want the perks, and a VIP block that undersells would leave empty rows at the stage. A tier menu can still be added later if the team wants one.
- **No tier menu for Early Bird / Standard.** The site applies the current price by itself.
- **Name and phone go on the ticket, not the account.** One account can hold tickets for several people.
- **Login: Google, Facebook, email + password.** Vietnam uses Facebook. Zalo left out.
- **Repo is private** on GitHub (`dexnotavailable/yrsk-tribute`). It exists so any agent or person can take over. (Made public on 2 Dec 2026, see above.)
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
