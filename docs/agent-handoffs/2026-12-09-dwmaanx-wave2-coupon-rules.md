# Wave 2 Survey Coupon Redemption Rules (Phase 2 Checkout)

- **Board Ref:** `REQ-018`
- **Requested By:** `dwmaanx`
- **Written By:** `eiraine` (Antigravity)
- **Date (VN):** 2026-12-09 16:46 (timeline synced 2026-12-21)
- **Status:** `OPEN` (implement with Phase 2 checkout before `09/01/2027 20:00`; live Supabase migration will be `NEEDS DEX`)

## Context
Wave 2 survey accounts already earn an account-bound, single-use discount (`public.coupons`: `source = 'wave2_survey'`, `shareable = false`, `max_uses = 1`, `discount_pct` starting at `10%` and climbing `+5%` per referred signed-in finisher up to `25%` max — live via migration `20261205010000_survey_referrals_and_account_discount.sql`). Because `public.place_order()` (`20261201100100_rules.sql`) and `web/src/booking/` do not redeem coupons yet, this handoff locks the approved redemption & revenue-protection rules so `25%` can stay live without eroding high-tier or multi-ticket margins.

> **Public-repo guardrail:** Unreleased ticket final prices are intentionally omitted here until ticket launch (`09/01/2027 20:00`; combined Show + Concept announcement is `05/01/2027 20:00` with no prices and no venue/lobby reveal in January). Refer to the private BTC pricing sheet for concrete `P_std` and fixed Early Bird `P_EB` values.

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
     coupon_discount_vnd = min(round_to_1000(base_price * discount_pct / 100), 150_000)
     ```
     *(Round to a clean 1,000 VND step for SePay bank-transfer clarity unless Dex locks another rounding rule.)*
   - **Multi-tier single order:** when one order contains multiple tickets of different tiers, auto-apply the 1-ticket survey coupon to the **highest-priced eligible ticket** (still capped at `150,000 VND`).
   - **Pre-launch teaser display:** keep the `150,000 VND` cap **hidden** from the live Wave 2 teaser UI (`survey.done.terms`) for now so visitors cannot infer upper-tier pricing before `09/01/2027 20:00`.
4. **Pre-launch pricing check (ops - no code change):**
   - After Wave 2 survey closes (`07/01/2027 23:59`) and before publishing prices on `09/01/2027 20:00`, simulate expected average discount across the actual `10% / 15% / 20% / 25%` account distribution in `/staff` and confirm net revenue clears breakeven.
5. **Validity window - first 21 days of ticket sales (`09/01/2027 20:00 -> 30/01/2027`):**
   - Survey coupon redemption is valid only during the **first 21 days after official ticket sales open** (`sales_open_at` + 21 days in `Asia/Ho_Chi_Minh`, checked server-side via `private.app_now()` - `09/01/2027 -> 30/01/2027` under the locked schedule).
   - Reject expired usage cleanly server-side and display the expiry date in checkout/account views once sales open.
   - *(Related Phase 2 cutoffs synced 21/12/2026: target show date Sun `04/04/2027` / backup `11/04/2027`; Pre-order Merch `18/02/2027 20:00 - 16/03/2027 23:59`; hard close for Pre-order Merch & top-tier TRIBUTE package `16/03/2027 23:59`.)*
6. **Pre-launch noise review (ops — tooling already exists):**
   - Review `FLAGGED` responses in `/staff/survey` (7 automated flags from `REQ-015` + same-device referral anti-farming) before launch and use existing admin RPCs `staff_manage_coupon` (`update` / `revoke`) or `staff_reset_survey` on clear abuse.

## Resolved Clarifications (Confirmed by `dwmaanx`, 2026-12-09 16:52 VN)
- [x] **Standard-wave cap:** Yes — keep the **150,000 VND** cap on Standard prices as well (`min(round_to_1000(base_price * pct / 100), 150_000)` on both EB and Standard).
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
- [ ] Implement backend migration + tests + booking checkout breakdown for standing-show flow and final Phase 2 tiers (before `09/01/2027 20:00`).
