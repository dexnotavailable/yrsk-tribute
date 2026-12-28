-- Phase 2 Standing-Show Checkout & Wave 2 Coupon Redemption (REQ-018).
--
-- Supports standing-show ticketing (no seat map, global standing capacity cap e.g. 300),
-- shared Early Bird pool (e.g. 70 slots across tiers) with per-tier EB sub-caps (e.g. VIP <= 15,
-- TRIBUTE <= 5) and hard EB close date (23:59 07/02/2027 VN), numbered limited editions
-- (e.g. TRIBUTE 01/20 - 20/20 assigned monotonically at payment settlement so cancelled/expired
-- holds never leave gaps), and Wave 2 survey coupon redemption:
--   - 1 ticket per account (highest-priced eligible ticket in the order)
--   - stacks on fixed EB price (explicit ebDiscountVnd breakdown line)
--   - capped at 150,000 VND uniformly on both EB and base prices
--   - exact integer đồng total (NO 1,000 VND rounding; VietQR embeds exact amount & des)
--   - valid only during the 21-day launch window (sales_open_at -> coupon_ends_at)
--   - excludes standalone merch (tier_kind = 'merch')
--   - safe hold reservation & automatic rollback on cancel / replace / expiry sweep
--
-- Public-repo guardrail: zero unreleased ticket prices, bank digits, detailed venue address,
-- or unannounced guest band names appear in this migration. All tier prices & caps are data-driven
-- rows in public.tiers / public.tier_prices / public.settings.
-- Additive & pg-safeupdate compliant (every UPDATE/DELETE carries an explicit WHERE).

-- ---------------------------------------------------------------------------------------------
-- 1. Schema extensions (settings, tiers, orders, tickets, coupons, payments)

alter table public.settings
  add column if not exists standing_mode boolean not null default false,
  add column if not exists standing_capacity int not null default 300 check (standing_capacity > 0),
  add column if not exists eb_pool_cap int check (eb_pool_cap is null or eb_pool_cap >= 0),
  add column if not exists eb_ends_at timestamptz default timestamptz '2027-02-07T23:59:59+07:00',
  add column if not exists sales_open_at timestamptz default timestamptz '2027-01-10T20:00:00+07:00',
  add column if not exists coupon_ends_at timestamptz default timestamptz '2027-01-31T23:59:59+07:00',
  add column if not exists coupon_max_discount_vnd int not null default 150000 check (coupon_max_discount_vnd >= 0);

update public.settings
set eb_ends_at = coalesce(eb_ends_at, timestamptz '2027-02-07T23:59:59+07:00'),
    sales_open_at = coalesce(sales_open_at, timestamptz '2027-01-10T20:00:00+07:00'),
    coupon_ends_at = coalesce(coupon_ends_at, timestamptz '2027-01-31T23:59:59+07:00')
where id = (select id from public.settings limit 1);

alter table public.tiers
  add column if not exists eb_price_vnd int check (eb_price_vnd is null or eb_price_vnd >= 0),
  add column if not exists eb_cap int check (eb_cap is null or eb_cap >= 0),
  add column if not exists numbered_cap int check (numbered_cap is null or numbered_cap > 0),
  add column if not exists tier_kind text not null default 'ticket' check (tier_kind in ('ticket', 'merch'));

alter table public.orders
  add column if not exists subtotal_vnd int check (subtotal_vnd is null or subtotal_vnd >= 0),
  add column if not exists eb_discount_vnd int not null default 0 check (eb_discount_vnd >= 0),
  add column if not exists coupon_code text references public.coupons (code) on delete set null,
  add column if not exists coupon_discount_vnd int not null default 0 check (coupon_discount_vnd >= 0),
  add column if not exists coupon_ticket_id bigint;

create index if not exists orders_coupon_code
  on public.orders (coupon_code)
  where coupon_code is not null;

alter table public.tickets
  alter column seat_id drop not null,
  add column if not exists base_price_vnd int check (base_price_vnd is null or base_price_vnd >= 0),
  add column if not exists is_early_bird boolean not null default false,
  add column if not exists edition_number int check (edition_number is null or edition_number > 0);

create unique index if not exists one_valid_edition_per_tier
  on public.tickets (tier_id, edition_number)
  where status = 'valid' and edition_number is not null;

alter table public.coupons
  add column if not exists max_tickets int not null default 1 check (max_tickets >= 1),
  add column if not exists max_discount_vnd int check (max_discount_vnd is null or max_discount_vnd >= 0),
  add column if not exists expires_at timestamptz;

alter table public.payments drop constraint if exists payments_reason_check;
alter table public.payments
  add constraint payments_reason_check
  check (reason in ('no_code', 'unknown_code', 'wrong_amount', 'already_paid', 'seats_taken', 'tier_sold_out', 'coupon_unavailable'));

-- ---------------------------------------------------------------------------------------------
-- 2. Seat-sync triggers: safely ignore standing tickets (seat_id is null)

create or replace function private.tickets_touch_seat() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.seat_id is not null then
    perform private.refresh_seat(new.seat_id);
  end if;
  return null;
end $$;

create or replace function private.tickets_seat_moved() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.seat_id is not null then
    perform private.refresh_seat(old.seat_id);
  end if;
  if new.seat_id is not null then
    perform private.refresh_seat(new.seat_id);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Standing capacity, shared Early Bird pool, edition numbering & coupon rollback helpers

/** Total live standing tickets (tier_kind = 'ticket') across all tiers. */
create or replace function private.live_standing_count(p_now timestamptz) returns int
language sql stable set search_path = '' as $$
  select count(*)::int
  from public.tickets t
  join public.orders o on o.id = t.order_id
  join public.tiers tr on tr.id = t.tier_id
  where tr.tier_kind = 'ticket'
    and (t.status = 'valid' or (t.status = 'held' and o.hold_expires_at > p_now))
$$;

/** Total live Early Bird tickets, either across the whole shared pool (p_tier is null) or one tier. */
create or replace function private.live_eb_count(p_tier text, p_now timestamptz) returns int
language sql stable set search_path = '' as $$
  select count(*)::int
  from public.tickets t
  join public.orders o on o.id = t.order_id
  where t.is_early_bird
    and (p_tier is null or t.tier_id = p_tier)
    and (t.status = 'valid' or (t.status = 'held' and o.hold_expires_at > p_now))
$$;

/** Next monotonic serial edition number (1..p_cap) for numbered tiers like TRIBUTE 01/20 - 20/20. */
create or replace function private.next_edition_number(p_tier text, p_cap int) returns int
language plpgsql volatile set search_path = '' as $$
declare
  v_next int;
begin
  if p_cap is null or p_cap <= 0 then
    return null;
  end if;
  select coalesce(max(edition_number), 0) + 1 into v_next
  from public.tickets
  where tier_id = p_tier and status = 'valid' and edition_number is not null;

  if v_next <= p_cap then
    return v_next;
  end if;

  -- If an earlier serial was revoked by staff and max reached cap, fill the lowest free slot.
  select g into v_next
  from generate_series(1, p_cap) as g
  where not exists (
    select 1 from public.tickets t
    where t.tier_id = p_tier and t.status = 'valid' and t.edition_number = g
  )
  order by g asc
  limit 1;

  return v_next;
end $$;

/** Roll back reserved coupons when held orders are cancelled, replaced, or swept on expiry. */
create or replace function private.release_coupons_for_orders(p_order_ids bigint[]) returns void
language plpgsql set search_path = '' as $$
begin
  if p_order_ids is null or cardinality(p_order_ids) = 0 then
    return;
  end if;

  update public.coupons c
  set uses_count = greatest(0, c.uses_count - 1),
      status = case
        when c.status = 'used' and greatest(0, c.uses_count - 1) < c.max_uses then 'active'
        else c.status
      end,
      used_order_id = null
  where c.used_order_id = any (p_order_ids);
end $$;

create or replace function private.sweep(p_now timestamptz) returns int
language plpgsql set search_path = '' as $$
declare
  v_ids bigint[];
  n int;
begin
  if not exists (select 1 from public.orders where status = 'held' and hold_expires_at <= p_now) then
    return 0;
  end if;
  perform private.lock_booking();

  select array_agg(id) into v_ids
  from public.orders
  where status = 'held' and hold_expires_at <= p_now;

  if v_ids is null or cardinality(v_ids) = 0 then
    return 0;
  end if;

  update public.tickets set status = 'released'
  where status = 'held' and order_id = any (v_ids);

  update public.orders set status = 'expired', closed_at = p_now
  where id = any (v_ids) and status = 'held';
  get diagnostics n = row_count;

  perform private.release_coupons_for_orders(v_ids);
  return n;
end $$;

create or replace function private.release_order(p_order_id bigint, p_status text, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  update public.tickets set status = 'released'
  where order_id = p_order_id and status = 'held';

  update public.orders set status = p_status, closed_at = p_now
  where id = p_order_id and status = 'held';

  perform private.release_coupons_for_orders(array[p_order_id]);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Tier states (shared Early Bird pool + per-tier EB sub-cap + standing capacity)

create or replace function private.tier_states(p_now timestamptz) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  st public.settings;
  r record;
  v_out jsonb := '{}'::jsonb;
  v_status text;
  v_tier_left int;
  v_left int;
  v_standing_left int;
  v_eb_open boolean;
  v_eb_pool_left int;
  v_eb_left int;
  v_eb_active boolean;
  v_base_price int;
  v_eff_price int;
  v_before text;
begin
  select * into st from public.settings limit 1;
  v_standing_left := case
    when st.standing_mode then greatest(0, st.standing_capacity - private.live_standing_count(p_now))
    else null
  end;
  v_eb_open := st.eb_pool_cap is not null and (st.eb_ends_at is null or p_now <= st.eb_ends_at);
  v_eb_pool_left := case
    when v_eb_open then greatest(0, st.eb_pool_cap - private.live_eb_count(null, p_now))
    else 0
  end;

  for r in select t.* from public.tiers t where t.active order by t.sort loop
    v_tier_left := case when r.quantity is null then null else greatest(0, r.quantity - private.live_count(r.id, p_now)) end;
    if st.standing_mode and r.tier_kind = 'ticket' then
      v_left := case when v_tier_left is null then v_standing_left else least(v_tier_left, v_standing_left) end;
    else
      v_left := v_tier_left;
    end if;

    v_status := case
      when r.sale_ends_at is not null and p_now >= r.sale_ends_at then 'ended'
      when v_left = 0 then 'sold_out'
      when p_now < r.sale_starts_at then 'not_yet'
      else 'on_sale' end;

    if v_status = 'on_sale' and r.opens_after is not null then
      v_before := v_out -> r.opens_after ->> 'status';
      if v_before is null then
        select case
          when b.sale_ends_at is not null and p_now >= b.sale_ends_at then 'ended'
          when b.quantity is not null and b.quantity - private.live_count(b.id, p_now) <= 0 then 'sold_out'
          when p_now < b.sale_starts_at then 'not_yet' else 'on_sale' end
        into v_before from public.tiers b where b.id = r.opens_after and b.active;
      end if;
      if v_before in ('on_sale', 'not_yet') then v_status := 'not_yet'; end if;
    end if;

    v_base_price := coalesce(
      (select p.price_vnd from public.tier_prices p where p.tier_id = r.id and p.starts_at <= p_now order by p.starts_at desc limit 1),
      (select p.price_vnd from public.tier_prices p where p.tier_id = r.id order by p.starts_at limit 1),
      0
    );

    if r.eb_price_vnd is not null and v_eb_open and v_status = 'on_sale' then
      if r.eb_cap is not null then
        v_eb_left := least(v_eb_pool_left, greatest(0, r.eb_cap - private.live_eb_count(r.id, p_now)));
      else
        v_eb_left := v_eb_pool_left;
      end if;
      if v_left is not null then
        v_eb_left := least(v_eb_left, v_left);
      end if;
    else
      v_eb_left := 0;
    end if;

    v_eb_active := (r.eb_price_vnd is not null and v_eb_left > 0);
    v_eff_price := case when v_eb_active then r.eb_price_vnd else v_base_price end;

    v_out := v_out || jsonb_build_object(r.id, jsonb_build_object(
      'status', v_status,
      'basePriceVnd', v_base_price,
      'priceVnd', v_eff_price,
      'ebPriceVnd', r.eb_price_vnd,
      'ebActive', v_eb_active,
      'ebCap', r.eb_cap,
      'ebLeft', v_eb_left,
      'nextPrice', (select jsonb_build_object('priceVnd', p.price_vnd, 'from', p.starts_at)
                    from public.tier_prices p where p.tier_id = r.id and p.starts_at > p_now order by p.starts_at limit 1),
      'left', v_left));
  end loop;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5. JSON serializers (standing-compatible seat fallback + itemized order & coupon breakdown)

create or replace function private.coupon_json(c public.coupons) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  st public.settings;
  v_now timestamptz := private.app_now();
  v_is_w2 boolean := (c.source = 'wave2_survey');
  v_valid_from timestamptz;
  v_valid_until timestamptz;
  v_max_disc int;
  v_eligible boolean;
  v_reason text := null;
begin
  select * into st from public.settings limit 1;
  v_valid_from := case when v_is_w2 then st.sales_open_at else null end;
  v_valid_until := case when v_is_w2 then coalesce(c.expires_at, st.coupon_ends_at) else c.expires_at end;
  v_max_disc := case when v_is_w2 then coalesce(c.max_discount_vnd, st.coupon_max_discount_vnd, 150000) else c.max_discount_vnd end;

  if c.status = 'revoked' then
    v_eligible := false;
    v_reason := 'revoked';
  elsif c.status <> 'active' or c.uses_count >= c.max_uses then
    v_eligible := false;
    v_reason := 'used';
  elsif v_valid_from is not null and v_now < v_valid_from then
    v_eligible := false;
    v_reason := 'not_yet';
  elsif v_valid_until is not null and v_now > v_valid_until then
    v_eligible := false;
    v_reason := 'expired';
  else
    v_eligible := true;
  end if;

  return jsonb_build_object(
    'code', c.code,
    'source', c.source,
    'discountVnd', c.discount_vnd,
    'discountPct', c.discount_pct,
    'shareable', c.shareable,
    'maxUses', c.max_uses,
    'usesCount', c.uses_count,
    'maxTickets', c.max_tickets,
    'maxDiscountVnd', v_max_disc,
    'validFrom', v_valid_from,
    'validUntil', v_valid_until,
    'eligibleNow', v_eligible,
    'ineligibleReason', v_reason,
    'status', c.status,
    'createdAt', c.created_at
  );
end $$;

create or replace function private.ticket_json(t public.tickets) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id,
    'orderCode', o.code,
    'seat', case
      when s.id is not null then jsonb_build_object('id', s.id, 'level', s.level, 'row', s.row, 'number', s.number)
      else jsonb_build_object(
        'id', case
          when t.edition_number is not null and tr.numbered_cap is not null
            then lpad(t.edition_number::text, 2, '0') || '/' || lpad(tr.numbered_cap::text, 2, '0')
          else 'GA'
        end,
        'level', 'standing',
        'row', case when tr.numbered_cap is not null then upper(tr.id) else 'GA' end,
        'number', coalesce(t.edition_number, 0)
      )
    end,
    'tier', jsonb_build_object('id', tr.id, 'name', tr.name, 'vip', tr.vip),
    'priceVnd', t.price_vnd,
    'basePriceVnd', coalesce(t.base_price_vnd, t.price_vnd),
    'isEarlyBird', t.is_early_bird,
    'standing', (t.seat_id is null),
    'editionNumber', t.edition_number,
    'editionTotal', tr.numbered_cap,
    'holderName', t.holder_name,
    'status', t.status,
    'code', case when t.status = 'valid' then t.code end,
    'checkedInAt', t.checked_in_at)
  from public.orders o
  join public.tiers tr on tr.id = t.tier_id
  left join public.seats s on s.id = t.seat_id
  where o.id = t.order_id
$$;

create or replace function private.admin_ticket_json(t public.tickets) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id,
    'code', t.code,
    'orderCode', o.code,
    'orderStatus', o.status,
    'seatId', coalesce(
      s.id,
      case
        when t.edition_number is not null and tr.numbered_cap is not null
          then lpad(t.edition_number::text, 2, '0') || '/' || lpad(tr.numbered_cap::text, 2, '0')
        else 'GA'
      end
    ),
    'level', coalesce(s.level, 'standing'),
    'row', coalesce(s.row, case when tr.numbered_cap is not null then upper(tr.id) else 'GA' end),
    'number', coalesce(s.number, coalesce(t.edition_number, 0)),
    'tierId', tr.id,
    'tierName', tr.name,
    'vip', tr.vip,
    'priceVnd', t.price_vnd,
    'basePriceVnd', coalesce(t.base_price_vnd, t.price_vnd),
    'isEarlyBird', t.is_early_bird,
    'standing', (t.seat_id is null),
    'editionNumber', t.edition_number,
    'editionTotal', tr.numbered_cap,
    'holderName', t.holder_name,
    'status', t.status,
    'checkedInAt', t.checked_in_at
  )
  from public.orders o
  join public.tiers tr on tr.id = t.tier_id
  left join public.seats s on s.id = t.seat_id
  where o.id = t.order_id
$$;

create or replace function private.order_json(p_order_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', o.code,
    'status', o.status,
    'buyer', jsonb_build_object('name', o.buyer_name, 'phone', o.buyer_phone, 'email', o.buyer_email),
    'subtotalVnd', coalesce(o.subtotal_vnd, o.total_vnd + o.eb_discount_vnd + o.coupon_discount_vnd),
    'ebDiscountVnd', o.eb_discount_vnd,
    'couponCode', o.coupon_code,
    'couponDiscountVnd', o.coupon_discount_vnd,
    'couponTicketId', o.coupon_ticket_id,
    'totalVnd', o.total_vnd,
    'standing', exists (select 1 from public.tickets t0 where t0.order_id = o.id and t0.seat_id is null),
    'createdAt', o.created_at,
    'holdExpiresAt', o.hold_expires_at,
    'paidAt', o.paid_at,
    'tickets', coalesce((
      select jsonb_agg(private.ticket_json(t) order by coalesce(s.sort, 0), t.id)
      from public.tickets t
      left join public.seats s on s.id = t.seat_id
      where t.order_id = o.id
    ), '[]'::jsonb),
    'payment', case when o.status in ('held', 'expired') then jsonb_build_object(
      'bankName', st.bank_name, 'bankCode', st.bank_code,
      'accountNumber', st.bank_account, 'accountName', st.bank_account_name,
      'amountVnd', o.total_vnd, 'note', o.code,
      'qrImageUrl', case when st.bank_account is not null then
        'https://vietqr.app/img?acc=' || st.bank_account || '&bank=' || st.bank_code || '&amount=' || o.total_vnd
        || '&des=' || o.code || '&template=compact' end,
      'testPay', st.preview_mode) end)
  from public.orders o, public.settings st
  where o.id = p_order_id
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Settling orders (supports standing holds, late-payment EB/cap/coupon checks & serial editions)

create or replace function private.settle_order(p_order_id bigint, p_now timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  st public.settings;
  o public.orders;
  r record;
  v_qty int;
  v_eb_cap int;
  v_need_standing int;
  v_need_eb int;
  v_coupon public.coupons;
  v_t record;
  v_ed int;
begin
  select * into st from public.settings limit 1;
  select * into o from public.orders where id = p_order_id;
  if o.status = 'paid' then
    raise exception 'settle_order on a paid order';
  end if;

  if o.status = 'held' then
    update public.tickets
    set status = 'valid', code = private.new_ticket_code(), issued_at = p_now
    where order_id = o.id and status = 'held';
  else
    if not exists (select 1 from public.tickets where order_id = o.id and status = 'released') then
      return 'seats_taken';
    end if;

    -- Seated orders: verify none of the released seats were blocked/removed.
    if exists (
      select 1 from public.tickets t join public.seats s on s.id = t.seat_id
      where t.order_id = o.id and t.status = 'released' and (s.blocked or not s.in_layout)
    ) then
      return 'seats_taken';
    end if;

    -- Global standing capacity check for late payments.
    if st.standing_mode then
      select count(*)::int into v_need_standing
      from public.tickets t join public.tiers tr on tr.id = t.tier_id
      where t.order_id = o.id and t.status = 'released' and tr.tier_kind = 'ticket';
      if private.live_standing_count(p_now) + v_need_standing > st.standing_capacity then
        return 'tier_sold_out';
      end if;
    end if;

    -- Shared Early Bird pool check for late payments.
    select count(*)::int into v_need_eb
    from public.tickets
    where order_id = o.id and status = 'released' and is_early_bird;
    if v_need_eb > 0 and st.eb_pool_cap is not null then
      if private.live_eb_count(null, p_now) + v_need_eb > st.eb_pool_cap then
        return 'tier_sold_out';
      end if;
    end if;

    -- Per-tier total cap & EB sub-cap check.
    for r in
      select tier_id, count(*)::int as n, count(*) filter (where is_early_bird)::int as n_eb
      from public.tickets
      where order_id = o.id and status = 'released'
      group by tier_id
    loop
      select quantity, eb_cap into v_qty, v_eb_cap from public.tiers where id = r.tier_id;
      if v_qty is not null and private.live_count(r.tier_id, p_now) + r.n > v_qty then
        return 'tier_sold_out';
      end if;
      if r.n_eb > 0 and v_eb_cap is not null and private.live_eb_count(r.tier_id, p_now) + r.n_eb > v_eb_cap then
        return 'tier_sold_out';
      end if;
    end loop;

    -- Re-claim coupon if this expired/cancelled order used one (block double redemption).
    if o.coupon_code is not null then
      select * into v_coupon from public.coupons where code = o.coupon_code;
      if v_coupon.code is null or v_coupon.status <> 'active' or v_coupon.uses_count >= v_coupon.max_uses then
        return 'coupon_unavailable';
      end if;
      update public.coupons
      set uses_count = uses_count + 1,
          status = case when uses_count + 1 >= max_uses then 'used' else 'active' end,
          used_order_id = o.id
      where code = v_coupon.code;
    end if;

    begin
      update public.tickets
      set status = 'valid', code = private.new_ticket_code(), issued_at = p_now
      where order_id = o.id and status = 'released';
    exception when unique_violation then
      return 'seats_taken';
    end;
  end if;

  -- Assign monotonic collector serial numbers (e.g. TRIBUTE 01/20 - 20/20) on settlement.
  for v_t in
    select t.id, t.tier_id, tr.numbered_cap
    from public.tickets t
    join public.tiers tr on tr.id = t.tier_id
    where t.order_id = o.id
      and t.status = 'valid'
      and t.edition_number is null
      and tr.numbered_cap is not null
    order by t.id asc
  loop
    v_ed := private.next_edition_number(v_t.tier_id, v_t.numbered_cap);
    if v_ed is not null then
      update public.tickets set edition_number = v_ed where id = v_t.id;
    end if;
  end loop;

  update public.orders set status = 'paid', paid_at = p_now, closed_at = null where id = o.id;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7. Public RPCs updated for standing mode, shared EB pool & REQ-018 coupon redemption

create or replace function public.server_time() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamptz := private.app_now();
  v_st public.settings;
  v_eb_open boolean;
  v_eb_pool_left int;
  v_standing_left int;
begin
  select * into v_st from public.settings limit 1;
  v_eb_open := v_st.eb_pool_cap is not null and (v_st.eb_ends_at is null or v_now <= v_st.eb_ends_at);
  v_eb_pool_left := case
    when v_eb_open then greatest(0, v_st.eb_pool_cap - private.live_eb_count(null, v_now))
    else 0
  end;
  v_standing_left := case
    when v_st.standing_mode then greatest(0, v_st.standing_capacity - private.live_standing_count(v_now))
    else null
  end;

  return jsonb_build_object(
    'now', v_now,
    'preview', coalesce(v_st.preview_mode, false),
    'surveyEndsAt', v_st.survey_ends_at,
    'surveyClosed', (v_st.survey_ends_at is not null and now() > v_st.survey_ends_at),
    'standingMode', v_st.standing_mode,
    'standingCapacity', case when v_st.standing_mode then v_st.standing_capacity else null end,
    'standingLeft', v_standing_left,
    'ebPoolCap', v_st.eb_pool_cap,
    'ebPoolLeft', case when v_st.eb_pool_cap is not null then v_eb_pool_left else null end,
    'ebEndsAt', v_st.eb_ends_at,
    'salesOpenAt', v_st.sales_open_at,
    'couponEndsAt', v_st.coupon_ends_at,
    'couponMaxDiscountVnd', v_st.coupon_max_discount_vnd
  );
end $$;

create or replace function public.list_tiers() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_now timestamptz := private.app_now();
  v_st public.settings;
  v_states jsonb;
  v_eb_open boolean;
  v_eb_pool_left int;
  v_standing_left int;
begin
  perform private.sweep(v_now);
  select * into v_st from public.settings limit 1;
  v_states := private.tier_states(v_now);
  v_eb_open := v_st.eb_pool_cap is not null and (v_st.eb_ends_at is null or v_now <= v_st.eb_ends_at);
  v_eb_pool_left := case
    when v_eb_open then greatest(0, v_st.eb_pool_cap - private.live_eb_count(null, v_now))
    else 0
  end;
  v_standing_left := case
    when v_st.standing_mode then greatest(0, v_st.standing_capacity - private.live_standing_count(v_now))
    else null
  end;

  return jsonb_build_object(
    'standingMode', v_st.standing_mode,
    'standingCapacity', case when v_st.standing_mode then v_st.standing_capacity else null end,
    'standingLeft', v_standing_left,
    'ebPoolCap', v_st.eb_pool_cap,
    'ebPoolLeft', case when v_st.eb_pool_cap is not null then v_eb_pool_left else null end,
    'ebEndsAt', v_st.eb_ends_at,
    'tiers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'perks', t.perks,
        'vip', t.vip,
        'tierKind', t.tier_kind,
        'status', v_states -> t.id ->> 'status',
        'priceVnd', (v_states -> t.id ->> 'priceVnd')::int,
        'basePriceVnd', (v_states -> t.id ->> 'basePriceVnd')::int,
        'ebPriceVnd', t.eb_price_vnd,
        'ebActive', (v_states -> t.id -> 'ebActive')::boolean,
        'ebCap', t.eb_cap,
        'ebLeft', (v_states -> t.id ->> 'ebLeft')::int,
        'ebPoolCap', v_st.eb_pool_cap,
        'ebPoolLeft', case when v_st.eb_pool_cap is not null then v_eb_pool_left else null end,
        'ebEndsAt', v_st.eb_ends_at,
        'numberedCap', t.numbered_cap,
        'nextPrice', v_states -> t.id -> 'nextPrice',
        'quantity', t.quantity,
        'left', (v_states -> t.id ->> 'left')::int,
        'saleStartsAt', t.sale_starts_at,
        'saleEndsAt', t.sale_ends_at,
        'opensAfter', t.opens_after
      ) order by t.sort)
      from public.tiers t where t.active
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.progress() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'seatsTotal', case
      when st.standing_mode then st.standing_capacity
      else (select count(*)::int from public.seats where in_layout)
    end,
    'ticketsSold', (
      select count(*)::int
      from public.tickets t join public.tiers tr on tr.id = t.tier_id
      where t.status = 'valid' and tr.tier_kind = 'ticket'
    ),
    'preview', st.preview_mode)
  from public.settings st limit 1
$$;

create or replace function public.stats() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin', 'stats']);
  st public.settings;
  v_total int;
begin
  perform private.sweep(private.app_now());
  select * into st from public.settings limit 1;
  if st.standing_mode then
    v_total := st.standing_capacity;
  else
    select count(*)::int into v_total from public.seats where in_layout;
  end if;
  return jsonb_build_object(
    'preview', st.preview_mode,
    'showDate', st.show_date,
    'salesOpen', case
      when st.standing_mode and st.sales_open_at is not null then st.sales_open_at
      else (select min(sale_starts_at) from public.tiers where active)
    end,
    'seatsTotal', v_total,
    'targetTickets', coalesce(st.target_tickets, v_total),
    'ticketsSold', (select count(*) from public.tickets t join public.tiers tr on tr.id = t.tier_id where t.status = 'valid' and tr.tier_kind = 'ticket'),
    'ticketsHeld', (select count(*) from public.tickets t join public.tiers tr on tr.id = t.tier_id where t.status = 'held' and tr.tier_kind = 'ticket'),
    'moneyInVnd', (select coalesce(sum(amount_vnd), 0) from public.payments where status = 'matched'),
    'byTier', coalesce((select jsonb_agg(jsonb_build_object('id', tier_id, 'sold', n, 'valueVnd', v) order by tier_id)
      from (select tier_id, count(*) n, sum(price_vnd) v from public.tickets where status = 'valid' group by tier_id) x), '[]'::jsonb),
    'byDay', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'sold', n, 'valueVnd', v) order by d)
      from (select to_char(o.paid_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') d, count(*) n, sum(t.price_vnd) v
            from public.tickets t join public.orders o on o.id = t.order_id where t.status = 'valid' group by 1) x), '[]'::jsonb),
    'bySource', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'sold', n) order by n desc, source)
      from (select o.source, count(*) n from public.tickets t join public.orders o on o.id = t.order_id
            where t.status = 'valid' group by o.source) x), '[]'::jsonb),
    'queuedPayments', (select count(*) from public.payments where status = 'queued'));
end $$;

-- Drop the old 3-arg place_order signature so PostgREST sees exactly one unambiguous overload.
drop function if exists public.place_order(jsonb, jsonb, text);

/**
 * Create a held order (standing mode OR legacy seated mode) with shared Early Bird pool allocation
 * and automatic/explicit Wave 2 survey coupon redemption (REQ-018).
 *
 * Standing mode accepts items as `[{ tierId, quantity? }]` (no seatId required) OR repeated `[{ tierId }]`.
 * Seated mode accepts `[{ tierId, seatId }]` as before.
 */
create or replace function public.place_order(
  p_buyer jsonb,
  p_items jsonb,
  p_source text default null,
  p_use_coupon boolean default true,
  p_coupon_code text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_now timestamptz;
  st public.settings;
  v_name text; v_phone text; v_email text; v_source text;
  v_seats text[]; v_bad text[];
  v_states jsonb;
  v_expanded jsonb := '[]'::jsonb;
  v_item jsonb;
  v_qty int;
  v_total_items int := 0;
  v_ticket_items int := 0;
  v_eb_open boolean;
  v_eb_pool_left int;
  v_tier_eb_used jsonb := '{}'::jsonb;
  v_tier_eb_cap int;
  v_tier_eb_price int;
  v_tier_base_price int;
  v_tier_eb_already int;
  v_is_eb boolean;
  v_unit_price int;
  v_subtotal int := 0;
  v_eb_discount int := 0;
  v_coupon public.coupons;
  v_explicit_code text := nullif(upper(btrim(coalesce(p_coupon_code, ''))), '');
  v_coupon_discount int := 0;
  v_coupon_ticket_id bigint := null;
  v_coupon_code text := null;
  v_max_disc int;
  v_valid_from timestamptz;
  v_valid_until timestamptz;
  v_best_ticket record;
  v_total int;
  v_code text;
  v_order_id bigint;
  r record;
  i int;
begin
  select * into st from public.settings limit 1;
  v_name := private.clean_name(p_buyer ->> 'name', 'buyer.name');
  v_phone := private.clean_phone(p_buyer ->> 'phone', 'buyer.phone');
  v_email := private.clean_email(p_buyer ->> 'email', 'buyer.email');

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail(400, 'bad_request', 'Pick at least one ticket', '{"field": "items"}');
  end if;

  -- Expand items into individual ticket slots & validate input shapes.
  if st.standing_mode then
    for v_item in select value from jsonb_array_elements(p_items) loop
      if jsonb_typeof(v_item -> 'tierId') is distinct from 'string' then
        perform private.fail(400, 'bad_request', 'Each item needs tierId', '{"field": "items"}');
      end if;
      if v_item ? 'quantity' and v_item -> 'quantity' is not null then
        if jsonb_typeof(v_item -> 'quantity') <> 'number' or (v_item ->> 'quantity')::numeric <> trunc((v_item ->> 'quantity')::numeric) then
          perform private.fail(400, 'bad_request', 'quantity must be a whole number', '{"field": "items"}');
        end if;
        v_qty := (v_item ->> 'quantity')::int;
        if v_qty < 1 or v_qty > st.max_seats_per_order then
          perform private.fail(400, 'bad_request', 'quantity must be between 1 and ' || st.max_seats_per_order, '{"field": "items"}');
        end if;
      else
        v_qty := 1;
      end if;
      for i in 1..v_qty loop
        v_expanded := v_expanded || jsonb_build_array(jsonb_build_object(
          'tierId', v_item ->> 'tierId',
          'seatId', null
        ));
      end loop;
    end loop;
  else
    if exists (
      select 1 from jsonb_array_elements(p_items) e
      where jsonb_typeof(e -> 'seatId') is distinct from 'string' or jsonb_typeof(e -> 'tierId') is distinct from 'string'
    ) then
      perform private.fail(400, 'bad_request', 'Each item needs seatId and tierId', '{"field": "items"}');
    end if;
    select array_agg(e ->> 'seatId') into v_seats from jsonb_array_elements(p_items) e;
    if (select count(distinct u.sid) from unnest(v_seats) as u (sid)) <> cardinality(v_seats) then
      perform private.fail(400, 'bad_request', 'A seat is in the order twice', '{"field": "items"}');
    end if;
    v_expanded := p_items;
  end if;

  v_total_items := jsonb_array_length(v_expanded);
  if v_total_items > st.max_seats_per_order then
    perform private.fail(409, 'too_many_seats', 'At most ' || st.max_seats_per_order || ' tickets per order',
      jsonb_build_object('max', st.max_seats_per_order));
  end if;

  v_source := nullif(left(regexp_replace(lower(coalesce(p_source, '')), '[^a-z0-9_-]', '', 'g'), 40), '');

  perform private.lock_booking();
  v_now := private.app_now();
  perform private.sweep(v_now);

  -- One waiting order per account: releasing the old one also returns its reserved coupon & EB slots.
  perform private.release_order(o.id, 'cancelled', v_now)
  from public.orders o where o.user_id = v_uid and o.status = 'held';

  -- Seated mode seat checks.
  if not st.standing_mode then
    select array_agg(u.sid order by u.sid) into v_bad from unnest(v_seats) as u (sid)
    where not exists (select 1 from public.seats s where s.id = u.sid and s.in_layout);
    if v_bad is not null then
      perform private.fail(400, 'bad_request', 'No such seat: ' || array_to_string(v_bad, ', '),
        jsonb_build_object('field', 'items', 'seats', v_bad));
    end if;
    select array_agg(id order by id) into v_bad from public.seats where id = any (v_seats) and blocked;
    if v_bad is not null then
      perform private.fail(409, 'seat_blocked', 'Not on sale: ' || array_to_string(v_bad, ', '),
        jsonb_build_object('seats', v_bad));
    end if;
    select array_agg(seat_id order by seat_id) into v_bad from public.tickets where seat_id = any (v_seats) and status in ('held', 'valid');
    if v_bad is not null then
      perform private.fail(409, 'seat_taken', 'No longer free: ' || array_to_string(v_bad, ', '),
        jsonb_build_object('seats', v_bad));
    end if;
  end if;

  v_states := private.tier_states(v_now);

  -- Per-tier availability & cap validation.
  for r in
    select e ->> 'tierId' as tier_id, count(*)::int as n
    from jsonb_array_elements(v_expanded) e
    group by 1
  loop
    if v_states -> r.tier_id is null then
      perform private.fail(400, 'bad_request', 'No such tier: ' || r.tier_id,
        jsonb_build_object('field', 'items', 'tierId', r.tier_id));
    end if;
    if v_states -> r.tier_id ->> 'status' <> 'on_sale' then
      perform private.fail(409, 'tier_not_on_sale', r.tier_id || ' is ' || (v_states -> r.tier_id ->> 'status'),
        jsonb_build_object('tierId', r.tier_id, 'status', v_states -> r.tier_id ->> 'status'));
    end if;
    if (v_states -> r.tier_id ->> 'left') is not null and (v_states -> r.tier_id ->> 'left')::int < r.n then
      perform private.fail(409, 'tier_sold_out', 'Only ' || (v_states -> r.tier_id ->> 'left') || ' left in ' || r.tier_id,
        jsonb_build_object('tierId', r.tier_id, 'left', (v_states -> r.tier_id ->> 'left')::int));
    end if;
  end loop;

  -- Global standing capacity check across all ticket-kind items in the order combined.
  if st.standing_mode then
    select count(*)::int into v_ticket_items
    from jsonb_array_elements(v_expanded) e
    join public.tiers tr on tr.id = e ->> 'tierId'
    where tr.tier_kind = 'ticket';

    if private.live_standing_count(v_now) + v_ticket_items > st.standing_capacity then
      perform private.fail(
        409, 'tier_sold_out',
        'Only ' || greatest(0, st.standing_capacity - private.live_standing_count(v_now)) || ' standing tickets left',
        jsonb_build_object('left', greatest(0, st.standing_capacity - private.live_standing_count(v_now)))
      );
    end if;
  end if;

  -- Create the order shell first (total_vnd updated after EB allocation & coupon deduction).
  v_code := private.new_order_code(st.order_code_prefix);
  insert into public.orders (
    code, user_id, status, buyer_name, buyer_phone, buyer_email,
    subtotal_vnd, eb_discount_vnd, coupon_discount_vnd, total_vnd,
    source, preview, created_at, hold_expires_at
  ) values (
    v_code, v_uid, 'held', v_name, v_phone, v_email,
    0, 0, 0, 0,
    v_source, st.preview_mode, v_now, v_now + make_interval(mins => st.hold_minutes)
  ) returning id into v_order_id;

  -- Allocate shared Early Bird pool slots (highest base-price eligible tiers first within order).
  v_eb_open := st.eb_pool_cap is not null and (st.eb_ends_at is null or v_now <= st.eb_ends_at);
  v_eb_pool_left := case
    when v_eb_open then greatest(0, st.eb_pool_cap - private.live_eb_count(null, v_now))
    else 0
  end;

  for r in
    select
      e ->> 'tierId' as tier_id,
      e ->> 'seatId' as seat_id,
      tr.eb_price_vnd,
      tr.eb_cap,
      tr.sort as tier_sort,
      (v_states -> (e ->> 'tierId') ->> 'basePriceVnd')::int as base_price_vnd
    from jsonb_array_elements(v_expanded) with ordinality as x(e, ord)
    join public.tiers tr on tr.id = e ->> 'tierId'
    order by (tr.eb_price_vnd is not null) desc, (v_states -> (e ->> 'tierId') ->> 'basePriceVnd')::int desc, tr.sort asc, ord asc
  loop
    v_tier_base_price := r.base_price_vnd;
    v_tier_eb_price := r.eb_price_vnd;
    v_tier_eb_cap := r.eb_cap;
    v_is_eb := false;

    if v_eb_open and v_tier_eb_price is not null and v_eb_pool_left > 0 then
      if v_tier_eb_cap is null then
        v_is_eb := true;
      else
        if not (v_tier_eb_used ? r.tier_id) then
          v_tier_eb_already := private.live_eb_count(r.tier_id, v_now);
        else
          v_tier_eb_already := (v_tier_eb_used ->> r.tier_id)::int;
        end if;
        if v_tier_eb_already < v_tier_eb_cap then
          v_is_eb := true;
          v_tier_eb_used := v_tier_eb_used || jsonb_build_object(r.tier_id, v_tier_eb_already + 1);
        end if;
      end if;
    end if;

    if v_is_eb then
      v_eb_pool_left := v_eb_pool_left - 1;
      v_unit_price := v_tier_eb_price;
      v_eb_discount := v_eb_discount + greatest(0, v_tier_base_price - v_tier_eb_price);
    else
      v_unit_price := v_tier_base_price;
    end if;

    v_subtotal := v_subtotal + v_tier_base_price;

    begin
      insert into public.tickets (
        order_id, seat_id, tier_id, base_price_vnd, price_vnd, is_early_bird,
        status, holder_name, created_at
      ) values (
        v_order_id, r.seat_id, r.tier_id, v_tier_base_price, v_unit_price, v_is_eb,
        'held', v_name, v_now
      );
    exception when unique_violation then
      perform private.fail(409, 'seat_taken', 'No longer free', jsonb_build_object('seats', v_seats));
    end;
  end loop;

  -- REQ-018: Coupon redemption (1 ticket/account, highest-priced eligible ticket, stacks on EB,
  -- capped at 150,000 VND, exact integer VND with NO 1,000đ rounding, 21-day window for wave2_survey).
  if coalesce(p_use_coupon, true) or v_explicit_code is not null then
    if v_explicit_code is not null then
      select * into v_coupon from public.coupons where code = v_explicit_code;
      if v_coupon.code is null then
        perform private.fail(404, 'not_found', 'No such coupon', jsonb_build_object('field', 'couponCode'));
      end if;
      if not v_coupon.shareable and v_coupon.user_id <> v_uid then
        perform private.fail(403, 'not_allowed', 'That coupon belongs to another account');
      end if;
      if v_coupon.status <> 'active' or v_coupon.uses_count >= v_coupon.max_uses then
        perform private.fail(409, 'coupon_unavailable', 'Coupon is no longer active');
      end if;
      if v_coupon.source = 'wave2_survey' then
        v_valid_from := st.sales_open_at;
        v_valid_until := coalesce(v_coupon.expires_at, st.coupon_ends_at);
      else
        v_valid_from := null;
        v_valid_until := v_coupon.expires_at;
      end if;
      if (v_valid_from is not null and v_now < v_valid_from) or (v_valid_until is not null and v_now > v_valid_until) then
        perform private.fail(409, 'coupon_expired', 'Coupon is outside its valid window',
          jsonb_build_object('validFrom', v_valid_from, 'validUntil', v_valid_until));
      end if;
    else
      -- Auto-select the account's active Wave 2 survey coupon if currently inside the 21-day window.
      select c.* into v_coupon
      from public.coupons c
      where c.user_id = v_uid
        and c.source = 'wave2_survey'
        and c.status = 'active'
        and c.uses_count < c.max_uses
        and (st.sales_open_at is null or v_now >= st.sales_open_at)
        and (coalesce(c.expires_at, st.coupon_ends_at) is null or v_now <= coalesce(c.expires_at, st.coupon_ends_at))
      order by coalesce(c.discount_pct, 0) desc, c.created_at asc
      limit 1;
    end if;

    if v_coupon.code is not null then
      -- Only eligible ticket tiers (exclude standalone merch, tier_kind = 'merch').
      select t.id, t.price_vnd into v_best_ticket
      from public.tickets t
      join public.tiers tr on tr.id = t.tier_id
      where t.order_id = v_order_id
        and tr.tier_kind = 'ticket'
      order by t.price_vnd desc, t.id asc
      limit 1;

      if v_best_ticket.id is not null then
        v_max_disc := case
          when v_coupon.source = 'wave2_survey' then coalesce(v_coupon.max_discount_vnd, st.coupon_max_discount_vnd, 150000)
          else v_coupon.max_discount_vnd
        end;

        if v_coupon.discount_pct is not null then
          v_coupon_discount := round(v_best_ticket.price_vnd::numeric * v_coupon.discount_pct / 100.0)::int;
        elsif v_coupon.discount_vnd is not null then
          v_coupon_discount := v_coupon.discount_vnd;
        else
          v_coupon_discount := 0;
        end if;

        if v_max_disc is not null then
          v_coupon_discount := least(v_coupon_discount, v_max_disc);
        end if;
        v_coupon_discount := greatest(0, least(v_coupon_discount, v_best_ticket.price_vnd));

        if v_coupon_discount > 0 then
          v_coupon_code := v_coupon.code;
          v_coupon_ticket_id := v_best_ticket.id;

          update public.coupons
          set uses_count = uses_count + 1,
              status = case when uses_count + 1 >= max_uses then 'used' else 'active' end,
              used_order_id = v_order_id
          where code = v_coupon.code;
        end if;
      end if;
    end if;
  end if;

  v_total := greatest(0, v_subtotal - v_eb_discount - v_coupon_discount);

  update public.orders
  set subtotal_vnd = v_subtotal,
      eb_discount_vnd = v_eb_discount,
      coupon_code = v_coupon_code,
      coupon_discount_vnd = v_coupon_discount,
      coupon_ticket_id = v_coupon_ticket_id,
      total_vnd = v_total
  where id = v_order_id;

  insert into public.profiles (user_id, name, phone, preview) values (v_uid, v_name, v_phone, st.preview_mode)
  on conflict (user_id) do update set
    name = coalesce(public.profiles.name, excluded.name),
    phone = coalesce(public.profiles.phone, excluded.phone);

  return jsonb_build_object('order', private.order_json(v_order_id));
end $$;

-- ---------------------------------------------------------------------------------------------
-- 8. Standing-safe ticket queries (LEFT JOIN public.seats so seat_id IS NULL never disappears)

create or replace function public.my_tickets() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  return jsonb_build_object('tickets', coalesce((
    select jsonb_agg(private.ticket_json(t) order by o.id desc, coalesce(s.sort, 0), t.id)
    from public.tickets t
    join public.orders o on o.id = t.order_id
    left join public.seats s on s.id = t.seat_id
    where o.user_id = v_uid and o.status = 'paid' and t.status in ('valid', 'cancelled')
  ), '[]'::jsonb));
end $$;

create or replace function public.search_tickets(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['door', 'admin']);
  v_q text := btrim(coalesce(p_q, ''));
  v_like text;
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if length(v_q) < 2 then
    perform private.fail(400, 'bad_request', 'Type at least 2 characters', '{"field": "q"}');
  end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object('tickets', coalesce((
    select jsonb_agg(x.j order by x.sort, x.tid) from (
      select
        private.door_ticket(t) || jsonb_build_object('status', t.status, 'checkedInAt', t.checked_in_at, 'buyerPhone', o.buyer_phone) as j,
        coalesce(s.sort, 0) as sort,
        t.id as tid
      from public.tickets t
      join public.orders o on o.id = t.order_id
      left join public.seats s on s.id = t.seat_id
      where t.status = 'valid' and (
        t.holder_name ilike v_like
        or o.buyer_name ilike v_like
        or o.code ilike v_like
        or (length(v_digits) >= 3 and o.buyer_phone like '%' || v_digits || '%')
      )
      order by coalesce(s.sort, 0), t.id
      limit 50
    ) x
  ), '[]'::jsonb));
end $$;

create or replace function public.staff_account_detail(p_user_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    perform private.fail(404, 'not_found', 'No such account');
  end if;

  perform private.sweep(private.app_now());

  return jsonb_build_object(
    'account', private.account_summary_json(p_user_id),
    'orders', coalesce((
      select jsonb_agg(private.order_json(o.id) order by o.id desc)
      from public.orders o
      where o.user_id = p_user_id
    ), '[]'::jsonb),
    'tickets', coalesce((
      select jsonb_agg(private.admin_ticket_json(t) order by o.id desc, coalesce(s.sort, 0) asc, t.id asc)
      from public.tickets t
      join public.orders o on o.id = t.order_id
      left join public.seats s on s.id = t.seat_id
      where o.user_id = p_user_id
    ), '[]'::jsonb),
    'coupons', coalesce((
      select jsonb_agg(private.coupon_json(c) order by c.created_at desc, c.code asc)
      from public.coupons c
      where c.user_id = p_user_id
    ), '[]'::jsonb),
    'survey', (
      select jsonb_build_object(
        'id', sr.id,
        'version', sr.survey_version,
        'answers', sr.answers,
        'linkCode', sr.link_code,
        'createdAt', sr.created_at
      )
      from public.survey_responses sr
      where sr.user_id = p_user_id
      order by (sr.survey_version = 'wave2') desc, sr.created_at desc, sr.id desc
      limit 1
    )
  );
end $$;

/** Allow staff_grant_ticket to issue standing tickets (p_seat_id null/empty when standing_mode = true). */
create or replace function public.staff_grant_ticket(
  p_user_id uuid,
  p_tier_id text,
  p_seat_id text,
  p_holder_name text default null,
  p_price_vnd int default null,
  p_reason text default 'grant'
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz;
  v_st public.settings;
  v_email text;
  v_prof_name text;
  v_prof_phone text;
  v_tier public.tiers;
  v_seat public.seats;
  v_seat_in text := nullif(btrim(coalesce(p_seat_id, '')), '');
  v_price int;
  v_holder text;
  v_reason text := coalesce(nullif(left(btrim(coalesce(p_reason, '')), 40), ''), 'grant');
  v_order_code text;
  v_order_id bigint;
  v_ticket public.tickets;
  v_ed int := null;
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if p_price_vnd is not null and p_price_vnd < 0 then
    perform private.fail(400, 'bad_request', 'priceVnd cannot be negative', '{"field": "priceVnd"}');
  end if;

  perform private.lock_booking();
  select * into v_st from public.settings limit 1;
  v_now := private.app_now();
  perform private.sweep(v_now);

  select u.email, p.name, p.phone into v_email, v_prof_name, v_prof_phone
  from auth.users u
  left join public.profiles p on p.user_id = u.id
  where u.id = p_user_id;
  if not found then
    perform private.fail(404, 'not_found', 'No such account');
  end if;

  select * into v_tier from public.tiers where id = btrim(coalesce(p_tier_id, '')) and active;
  if v_tier.id is null then
    perform private.fail(404, 'not_found', 'No such tier', jsonb_build_object('tierId', coalesce(p_tier_id, '')));
  end if;
  if v_tier.quantity is not null and private.live_count(v_tier.id, v_now) >= v_tier.quantity then
    perform private.fail(409, 'tier_sold_out', 'Only 0 left in ' || v_tier.id,
      jsonb_build_object('tierId', v_tier.id, 'left', 0));
  end if;
  if v_st.standing_mode and v_tier.tier_kind = 'ticket'
     and private.live_standing_count(v_now) >= v_st.standing_capacity then
    perform private.fail(409, 'tier_sold_out', 'Standing capacity full', jsonb_build_object('left', 0));
  end if;

  if not v_st.standing_mode or (v_seat_in is not null and upper(v_seat_in) <> 'GA') then
    select * into v_seat from public.seats where id = coalesce(v_seat_in, '') and in_layout;
    if v_seat.id is null then
      perform private.fail(400, 'bad_request', 'No such seat', jsonb_build_object('field', 'seatId', 'seats', array[coalesce(p_seat_id, '')]));
    end if;
    if v_seat.blocked then
      perform private.fail(409, 'seat_blocked', 'Not on sale: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
    end if;
    if exists (select 1 from public.tickets where seat_id = v_seat.id and status in ('held', 'valid')) then
      perform private.fail(409, 'seat_taken', 'No longer free: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
    end if;
  end if;

  if p_price_vnd is not null then
    v_price := p_price_vnd;
  else
    v_price := coalesce(
      (select p.price_vnd from public.tier_prices p where p.tier_id = v_tier.id and p.starts_at <= v_now order by p.starts_at desc limit 1),
      (select p.price_vnd from public.tier_prices p where p.tier_id = v_tier.id order by p.starts_at asc limit 1),
      0
    );
  end if;

  if nullif(btrim(coalesce(p_holder_name, '')), '') is not null then
    v_holder := private.clean_name(p_holder_name, 'holderName');
  else
    v_holder := left(coalesce(nullif(btrim(coalesce(v_prof_name, '')), ''), nullif(btrim(coalesce(v_email, '')), ''), 'Guest'), 60);
  end if;

  if v_tier.numbered_cap is not null then
    v_ed := private.next_edition_number(v_tier.id, v_tier.numbered_cap);
  end if;

  v_order_code := private.new_order_code(v_st.order_code_prefix);
  insert into public.orders (
    code, user_id, status, buyer_name, buyer_phone, buyer_email,
    subtotal_vnd, eb_discount_vnd, coupon_discount_vnd, total_vnd,
    source, preview, created_at, hold_expires_at, paid_at
  ) values (
    v_order_code, p_user_id, 'paid',
    coalesce(v_prof_name, v_holder), coalesce(v_prof_phone, ''), coalesce(v_email, ''),
    v_price, 0, 0, v_price,
    'staff:' || v_reason, v_st.preview_mode, v_now, v_now, v_now
  ) returning id into v_order_id;

  begin
    insert into public.tickets (
      order_id, seat_id, tier_id, base_price_vnd, price_vnd, is_early_bird,
      edition_number, status, holder_name, code, issued_at, created_at
    ) values (
      v_order_id, v_seat.id, v_tier.id, v_price, v_price, false,
      v_ed, 'valid', v_holder, private.new_ticket_code(), v_now, v_now
    ) returning * into v_ticket;
  exception when unique_violation then
    perform private.fail(409, 'seat_taken', 'No longer free: ' || coalesce(v_seat.id, 'GA'), jsonb_build_object('seats', array[coalesce(v_seat.id, 'GA')]));
  end;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'grant_ticket', 'ticket ' || v_ticket.id,
    jsonb_build_object(
      'userId', p_user_id, 'orderCode', v_order_code, 'seatId', v_seat.id,
      'tierId', v_tier.id, 'priceVnd', v_price, 'holderName', v_holder, 'reason', v_reason
    )
  );

  return jsonb_build_object('order', private.order_json(v_order_id), 'ticket', private.admin_ticket_json(v_ticket));
end $$;

/** Resolve payment now also handles coupon_unavailable on attach. */
create or replace function public.resolve_payment(
  p_payment_id bigint,
  p_action text,
  p_order_code text default null,
  p_note text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz;
  p public.payments;
  o public.orders;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_why text;
begin
  perform private.lock_booking();
  v_now := private.app_now();
  select * into p from public.payments where id = p_payment_id;
  if p.id is null then perform private.fail(404, 'not_found', 'No such payment'); end if;
  if p.status <> 'queued' then perform private.fail(409, 'not_queued', 'Payment is ' || p.status || ', not queued'); end if;
  if p_action = 'attach' then
    if p_order_code is null then perform private.fail(400, 'bad_request', 'orderCode is required', '{"field": "orderCode"}'); end if;
    perform private.sweep(v_now);
    select * into o from public.orders where code = upper(btrim(p_order_code));
    if o.id is null then perform private.fail(404, 'not_found', 'No such order'); end if;
    if o.status = 'paid' then perform private.fail(409, 'order_not_held', 'That order is already paid'); end if;
    v_why := private.settle_order(o.id, v_now);
    if v_why = 'seats_taken' then perform private.fail(409, 'seat_taken', 'A seat in that order has been taken since'); end if;
    if v_why = 'tier_sold_out' then perform private.fail(409, 'tier_sold_out', 'A tier in that order has sold out since'); end if;
    if v_why = 'coupon_unavailable' then perform private.fail(409, 'coupon_unavailable', 'The coupon on that order has already been used'); end if;
    update public.payments set status = 'matched', order_id = o.id, resolved_at = v_now, resolved_by = v_uid, resolution_note = v_note where id = p.id;
    insert into public.staff_log (at, user_id, action, subject, details) values (v_now, v_uid, 'payment.attach', 'payment ' || p.id,
      jsonb_build_object('orderCode', o.code, 'amountVnd', p.amount_vnd, 'orderTotalVnd', o.total_vnd, 'note', v_note));
  elsif p_action = 'dismiss' then
    if v_note is null then perform private.fail(400, 'bad_request', 'Say why in a note', '{"field": "note"}'); end if;
    update public.payments set status = 'dismissed', resolved_at = v_now, resolved_by = v_uid, resolution_note = v_note where id = p.id;
    insert into public.staff_log (at, user_id, action, subject, details) values (v_now, v_uid, 'payment.dismiss', 'payment ' || p.id,
      jsonb_build_object('amountVnd', p.amount_vnd, 'note', v_note));
  else
    perform private.fail(400, 'bad_request', 'action is attach or dismiss', '{"field": "action"}');
  end if;
  return private.payment_and_order(p.id);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 9. Grants (exact least-privilege matrix matching access.test.ts)

revoke all on function
  private.live_standing_count(timestamptz),
  private.live_eb_count(text, timestamptz),
  private.next_edition_number(text, int),
  private.release_coupons_for_orders(bigint[]),
  private.tickets_touch_seat(),
  private.tickets_seat_moved(),
  private.sweep(timestamptz),
  private.release_order(bigint, text, timestamptz),
  private.tier_states(timestamptz),
  private.coupon_json(public.coupons),
  private.ticket_json(public.tickets),
  private.admin_ticket_json(public.tickets),
  private.order_json(bigint),
  private.settle_order(bigint, timestamptz)
  from public, anon, authenticated;

revoke all on function
  public.server_time(),
  public.list_tiers(),
  public.progress(),
  public.stats(),
  public.place_order(jsonb, jsonb, text, boolean, text),
  public.my_tickets(),
  public.search_tickets(text),
  public.staff_account_detail(uuid),
  public.staff_grant_ticket(uuid, text, text, text, int, text),
  public.resolve_payment(bigint, text, text, text)
  from public, anon, authenticated;

grant execute on function
  public.server_time(),
  public.list_tiers(),
  public.progress()
  to anon, authenticated, service_role;

grant execute on function
  public.stats(),
  public.place_order(jsonb, jsonb, text, boolean, text),
  public.my_tickets(),
  public.search_tickets(text),
  public.staff_account_detail(uuid),
  public.staff_grant_ticket(uuid, text, text, text, int, text),
  public.resolve_payment(bigint, text, text, text)
  to authenticated, service_role;
