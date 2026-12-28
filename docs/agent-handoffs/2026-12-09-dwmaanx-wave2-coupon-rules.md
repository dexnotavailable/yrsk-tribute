# Wave 2 Survey Coupon Redemption Rules (Phase 2 Checkout)

- **Board Ref:** `REQ-018`
- **Requested By:** `dwmaanx`
- **Written By:** `eiraine` (Antigravity)
- **Date (VN):** 2026-12-09 16:46 (timeline, split 50/15/5 EB pools & exact VietQR synced 2026-12-28)
- **Status:** `ON DEV` (Phase 2 standing checkout live on `dev.kodomare.com` + live Supabase migration applied; real `2.000đ` test deadline `09/01`; launch `10/01/2027 20:00`)

## Context
Wave 2 survey accounts already earn an account-bound, single-use discount (`public.coupons`: `source = 'wave2_survey'`, `shareable = false`, `max_uses = 1`, `discount_pct` starting at `10%` and climbing `+5%` per referred signed-in finisher up to `25%` max — live via migration `20261205010000_survey_referrals_and_account_discount.sql`). Because `public.place_order()` (`20261201100100_rules.sql`) and `web/src/booking/` do not redeem coupons yet, this handoff locks the approved redemption & revenue-protection rules so `25%` can stay live without eroding high-tier or multi-ticket margins.

> **Public-repo guardrail:** Unreleased ticket final prices and detailed venue address are intentionally omitted here until ticket launch (**Sun `10/01/2027 20:00`**; official Show Announcement is `05/01/2027 20:00` with full KV + `04/04/2027` `18:00-21:00` Hanoi, no prices and no venue details before `10/01 20:00`). Refer to the private BTC pricing sheet for concrete `P_std` and fixed Early Bird `P_EB` values.

## Approved Redemption Rules (`source = 'wave2_survey'`)
1. **1 ticket per account (`max_tickets = 1`, `max_uses = 1`, `shareable = false`):**
   - Applies to **exactly 1 ticket** inside the order — never multiplied across the whole multi-ticket order.
   - Releasing/cancelling an unpaid `held` order must keep/return the coupon as `active` (`uses_count = 0`); mark `used` (`used_order_id`) only once consumed in checkout with safe rollback on expiry/cancel.
2. **Stacks with Early Bird (EB):**
   - When purchasing during the Early Bird window, apply the fixed Early Bird discount first to arrive at the tier's fixed Early Bird price `P_EB`, and display the EB markdown as its own explicit negative line item in the checkout breakdown (`−(P_std − P_EB)`).
   - Then compute the Wave 2 survey coupon on top of `P_EB` (not `P_std`).
3. **Scope & monetary cap (`max_discount_vnd = 150_000`):**
   - **Ticket tiers only (including gifts bundled inside VIP / top-tier ticket packages).** Standalone merch / add-ons ordered separately are excluded from the Wave 2 survey coupon (they may carry separate promotions if BTC defines any).
   - **Per-ticket coupon cap:** applies uniformly on **both Early Bird (`P_EB`) and Standard (`P_std`)** pricing — the extra survey-coupon deduction is always capped at **150,000 VND**:
     ```text
     base_price          = P_EB during Early Bird window, else P_std
     coupon_discount_vnd = min(round(base_price * discount_pct / 100), 150_000)
     ```
     *(No 1,000 VND rounding per Dex 28/12: `vietqr.app/img?...&amount=<total_vnd>&des=<order_code>` embeds the exact đồng total — including 500đ values — so banking apps auto-fill the exact amount on scan and SePay matches exact integer VND.)*
   - **Multi-tier single order:** when one order contains multiple tickets of different tiers, auto-apply the 1-ticket survey coupon to the **highest-priced eligible ticket** (still capped at `150,000 VND`).
   - **Pre-launch teaser display:** keep the `150,000 VND` cap **hidden** from the live Wave 2 teaser UI (`survey.done.terms`) for now so visitors cannot infer upper-tier pricing before `10/01/2027 20:00`.
4. **Pre-launch pricing check (ops - done 28/12/2026; final re-check after 07/01):**
   - Audited live Wave 2 survey on `28/12/2026` (`251` clean / `287` raw; `241` signed-in coupons: `89%` at `10%`, only `3.3%` at `25%`, ~`11.0%` actual average discount). Final ticket prices are locked in the private BTC sheet (sent privately to Dex; omitted from git until `10/01/2027 20:00`). Re-check after Wave 2 closes (`07/01/2027 23:59` - needs `survey_ends_at` server + UI cutoff gate) and finish the real `2.000đ` live transfer test by `09/01`.
5. **Validity window - first 21 days of ticket sales (`10/01/2027 20:00 -> 31/01/2027`):**
   - Survey coupon redemption is valid only during the **first 21 days after official ticket sales open** (`sales_open_at` + 21 days in `Asia/Ho_Chi_Minh`, checked server-side via `private.app_now()` - `10/01/2027 -> 31/01/2027` under the locked schedule).
   - Reject expired usage cleanly server-side and display the expiry date in checkout/account views once sales open.
   - *(Related Phase 2 cutoffs & tier caps synced 28/12/2026: target show date Sun `04/04/2027` `18:00-21:00`; Wave 2 survey closes `07/01/2027 23:59` via `survey_ends_at` server + UI gate; **Early Bird locked at `70` total slots split strictly per tier (chia bể riêng): `50` Standard EB / `15` VIP EB / `5` TRIBUTE EB** with **no rollover** across tiers (displayed as `x/50`, `x/15`, `x/5` on checkout cards), hard close `07/02/2027 23:59`; **VIP has NO total cap** within the 300 standing capacity (only the `15` EB VIP slots are capped; VIP gift merch runs in 2 production waves); **TRIBUTE is hard-capped at `20` total slots** (numbered `01/20 - 20/20`, `5` EB TRIBUTE + `15` base, hard close `16/03/2027 23:59`); tier display names will be renamed later to match the show aesthetic while keeping stable internal tier IDs (`standard` / `vip` / `tribute`); Pre-order Merch `18/02/2027 -> 16/03/2027 23:59`; **Phase 2 post-purchase "Mã mời bạn" / invite parcel is permanently dropped** - do not build post-checkout referral codes.)*
6. **Pre-launch noise review (ops — tooling already exists):**
   - Review `FLAGGED` responses in `/staff/survey` (7 automated flags from `REQ-015` + same-device referral anti-farming) before launch and use existing admin RPCs `staff_manage_coupon` (`update` / `revoke`) or `staff_reset_survey` on clear abuse.

## Resolved Clarifications (Confirmed by `dwmaanx`, 2026-12-09 16:52 VN)
- [x] **Standard-wave cap & rounding:** Keep the **150,000 VND** cap on both EB and Standard; **no 1,000 VND rounding** per Dex (`2026-12-28`) — VietQR embeds the exact `amount` and `des` so bank apps pre-fill exact đồng on scan.
- [x] **Multi-tier single order:** Auto-apply the 1-ticket coupon to the **highest-priced** eligible ticket in the order (still capped at `150,000 VND`).
- [x] **Pre-launch teaser disclosure of `150,000 VND` cap:** Keep hidden from `survey.done.terms` on the teaser finish screen for now.

## Files / Scope (When Building Phase 2 Checkout)
- `server/supabase/migrations/` — additive migration updating `public.coupons` metadata (e.g. `max_tickets`, `max_discount_vnd`, `expires_at` / settings-driven `sales_open_at + interval '21 days'`), `public.orders` breakdown columns (`eb_discount_vnd`, `coupon_code`, `coupon_discount_vnd`, `coupon_ticket_id`), and redemption/rollback inside `public.place_order()` + `private.release_order()` (**`NEEDS DEX`** to apply live).
- `server/test/pg/` — PG17 tests covering 1-ticket cap on multi-ticket orders, EB stacking + `150,000 VND` cap, standalone merch exclusion, 21-day expiry boundary (before vs after), and release/cancel restoration.
- `web/src/api/` (`types.ts`, `standin.ts`, Supabase adapter) + `web/scripts/check-standin.ts` — keep 1:1 with RPC contract.
- `web/src/booking/` + `web/src/i18n/{vi,en}.ts` — itemized checkout breakdown (base tier price, fixed EB markdown, Wave 2 coupon deduction capped at `150,000 VND`, separate un-discounted standalone merch lines, expiry state).
- `docs/api.md` — document updated `place_order` / `Order` / `Coupon` fields.

## Acceptance / Next Action
- [x] Record approved Wave 2 coupon policy in handoff doc and link from `docs/agent-board.md` (`REQ-018`).
- [x] Show concise non-price terms line (`survey.done.terms`) on the Wave 2 completion screen (`RewardSummary.tsx`, VI & EN).
- [x] Resolve the 3 open clarifications above with `dwmaanx`.
- [x] Implement backend migration + tests + booking checkout breakdown for standing-show flow and final Phase 2 tiers (deployed on `dev.kodomare.com` + Supabase live; remaining: real `2.000đ` test on `09/01`, launch `10/01/2027 20:00`).
