-- Admin account ledger, staff role manager, live-tier ticket grant/edit/revoke, and staff coupon
-- management for /staff/accounts.
-- Strictly admin-only (private.require_role(array['admin'])), every mutation audited to
-- public.staff_log, and seat/tier invariants enforced under the booking advisory lock.
-- Additive local migration only; do not apply to hosted Supabase until authorized. See docs/api.md.

-- ---------------------------------------------------------------------------------------------
-- Trigger safeguard: keep public.seats synced whenever a live ticket moves to a different seat.

create function private.tickets_seat_moved() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.refresh_seat(old.seat_id);
  perform private.refresh_seat(new.seat_id);
  return null;
end $$;

create trigger tickets_seat_moved
  after update of seat_id on public.tickets
  for each row
  when (old.seat_id is distinct from new.seat_id)
  execute function private.tickets_seat_moved();

-- ---------------------------------------------------------------------------------------------
-- Helpers (private schema: not callable by clients)

/** Compact account summary for /staff/accounts list and detail views. */
create function private.account_summary_json(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'name', p.name,
    'phone', p.phone,
    'role', coalesce(st.role, 'buyer'),
    'providers', case
      when jsonb_typeof(u.raw_app_meta_data -> 'providers') = 'array' then u.raw_app_meta_data -> 'providers'
      when nullif(u.raw_app_meta_data ->> 'provider', '') is not null then jsonb_build_array(u.raw_app_meta_data ->> 'provider')
      else '[]'::jsonb
    end,
    'firstSource', p.first_source,
    'lastSource', p.last_source,
    'createdAt', u.created_at,
    'lastSignInAt', u.last_sign_in_at,
    'surveyCompleted', exists (
      select 1 from public.survey_responses sr
      where sr.user_id = u.id and sr.survey_version = 'wave2'
    ),
    'activeCoupons', (
      select count(*)::int from public.coupons c
      where c.user_id = u.id and c.status = 'active'
    ),
    'ticketsValid', (
      select count(*)::int from public.tickets t join public.orders o on o.id = t.order_id
      where o.user_id = u.id and t.status = 'valid'
    ),
    'ticketsHeld', (
      select count(*)::int from public.tickets t join public.orders o on o.id = t.order_id
      where o.user_id = u.id and t.status = 'held'
    ),
    'totalPaidVnd', (
      select coalesce(sum(o.total_vnd), 0)::bigint from public.orders o
      where o.user_id = u.id and o.status = 'paid'
    )
  )
  from auth.users u
  left join public.profiles p on p.user_id = u.id
  left join public.staff st on st.user_id = u.id
  where u.id = p_uid
$$;

/** Flat ticket shape for admin account & ticket management screens. */
create function private.admin_ticket_json(t public.tickets) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id,
    'code', t.code,
    'orderCode', o.code,
    'orderStatus', o.status,
    'seatId', s.id,
    'level', s.level,
    'row', s.row,
    'number', s.number,
    'tierId', tr.id,
    'tierName', tr.name,
    'vip', tr.vip,
    'priceVnd', t.price_vnd,
    'holderName', t.holder_name,
    'status', t.status,
    'checkedInAt', t.checked_in_at
  )
  from public.orders o, public.seats s, public.tiers tr
  where o.id = t.order_id and s.id = t.seat_id and tr.id = t.tier_id
$$;

revoke all on function
  private.tickets_seat_moved(),
  private.account_summary_json(uuid),
  private.admin_ticket_json(public.tickets) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin-only RPCs

/** Search and filter all accounts with role, attribution, survey, coupon, and ticket roll-ups. */
create function public.staff_list_accounts(
  p_q text default null,
  p_role text default null,
  p_limit int default 100
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_role text := nullif(lower(btrim(coalesce(p_role, ''))), '');
  v_limit int := least(500, greatest(1, coalesce(p_limit, 100)));
  v_like text;
  v_total int;
  v_accounts jsonb;
begin
  if v_role is not null and v_role not in ('buyer', 'marketing', 'door', 'admin', 'stats') then
    perform private.fail(400, 'bad_request', 'Unknown role', '{"field": "role"}');
  end if;

  perform private.sweep(private.app_now());

  v_like := case when nullif(btrim(coalesce(p_q, '')), '') is null then null
    else '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  with matched as (
    select u.id, u.created_at
    from auth.users u
    left join public.profiles p on p.user_id = u.id
    left join public.staff st on st.user_id = u.id
    where (v_role is null or coalesce(st.role, 'buyer') = v_role)
      and (
        v_like is null
        or u.email ilike v_like
        or p.name ilike v_like
        or p.phone ilike v_like
        or exists (
          select 1 from public.orders o
          where o.user_id = u.id
            and (
              o.code ilike v_like
              or exists (select 1 from public.tickets t where t.order_id = o.id and t.code ilike v_like)
            )
        )
      )
  )
  select
    (select count(*)::int from matched),
    coalesce((
      select jsonb_agg(private.account_summary_json(x.id) order by x.created_at desc, x.id desc)
      from (select id, created_at from matched order by created_at desc, id desc limit v_limit) x
    ), '[]'::jsonb)
  into v_total, v_accounts;

  return jsonb_build_object('total', v_total, 'accounts', v_accounts);
end $$;

/** Full account detail: summary, orders, flat admin tickets, coupons, and survey response. */
create function public.staff_account_detail(p_user_id uuid) returns jsonb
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
      select jsonb_agg(private.admin_ticket_json(t) order by o.id desc, s.sort asc)
      from public.tickets t
      join public.orders o on o.id = t.order_id
      join public.seats s on s.id = t.seat_id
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

/** Update an account's profile (name/phone) and/or staff role with self-demote lockout guard. */
create function public.staff_update_account(
  p_user_id uuid,
  p_name text default null,
  p_phone text default null,
  p_role text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := private.app_now();
  v_old_name text;
  v_old_phone text;
  v_old_role text;
  v_new_name text;
  v_new_phone text;
  v_new_role text := nullif(lower(btrim(coalesce(p_role, ''))), '');
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    perform private.fail(404, 'not_found', 'No such account');
  end if;
  if p_role is not null and (v_new_role is null or v_new_role not in ('buyer', 'marketing', 'door', 'admin', 'stats')) then
    perform private.fail(400, 'bad_request', 'Unknown role', '{"field": "role"}');
  end if;
  if p_user_id = v_uid and v_new_role is not null and v_new_role <> 'admin' then
    perform private.fail(409, 'cannot_demote_self', 'You cannot demote your own admin account');
  end if;

  select p.name, p.phone into v_old_name, v_old_phone from public.profiles p where p.user_id = p_user_id;
  v_old_role := private.staff_role(p_user_id);

  if p_name is null then
    v_new_name := v_old_name;
  elsif btrim(p_name) = '' then
    v_new_name := null;
  else
    v_new_name := private.clean_name(p_name, 'name');
  end if;

  if p_phone is null then
    v_new_phone := v_old_phone;
  elsif btrim(p_phone) = '' then
    v_new_phone := null;
  else
    v_new_phone := private.clean_phone(p_phone, 'phone');
  end if;

  if p_name is not null or p_phone is not null then
    insert into public.profiles (user_id, name, phone, preview)
    values (p_user_id, v_new_name, v_new_phone, private.is_preview())
    on conflict (user_id) do update set name = excluded.name, phone = excluded.phone;
  end if;

  if v_new_role is not null then
    if v_new_role = 'buyer' then
      delete from public.staff where user_id = p_user_id;
    else
      insert into public.staff (user_id, role) values (p_user_id, v_new_role)
      on conflict (user_id) do update set role = excluded.role;
    end if;
  end if;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'update_account', 'user ' || p_user_id,
    jsonb_build_object(
      'before', jsonb_build_object('name', v_old_name, 'phone', v_old_phone, 'role', v_old_role),
      'after', jsonb_build_object('name', v_new_name, 'phone', v_new_phone, 'role', coalesce(v_new_role, v_old_role))
    )
  );

  return jsonb_build_object('account', private.account_summary_json(p_user_id));
end $$;

/** Grant a paid ticket strictly from live public.tiers & public.seats under the booking lock. */
create function public.staff_grant_ticket(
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
  v_price int;
  v_holder text;
  v_reason text := coalesce(nullif(left(btrim(coalesce(p_reason, '')), 40), ''), 'grant');
  v_order_code text;
  v_order_id bigint;
  v_ticket public.tickets;
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if p_price_vnd is not null and p_price_vnd < 0 then
    perform private.fail(400, 'bad_request', 'priceVnd cannot be negative', '{"field": "priceVnd"}');
  end if;

  perform private.lock_booking();
  select * into v_st from public.settings;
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

  select * into v_seat from public.seats where id = btrim(coalesce(p_seat_id, '')) and in_layout;
  if v_seat.id is null then
    perform private.fail(400, 'bad_request', 'No such seat', jsonb_build_object('field', 'seatId', 'seats', array[coalesce(p_seat_id, '')]));
  end if;
  if v_seat.blocked then
    perform private.fail(409, 'seat_blocked', 'Not on sale: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
  end if;
  if exists (select 1 from public.tickets where seat_id = v_seat.id and status in ('held', 'valid')) then
    perform private.fail(409, 'seat_taken', 'No longer free: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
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

  v_order_code := private.new_order_code(v_st.order_code_prefix);
  insert into public.orders (
    code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd,
    source, preview, created_at, hold_expires_at, paid_at
  ) values (
    v_order_code, p_user_id, 'paid',
    coalesce(v_prof_name, v_holder), coalesce(v_prof_phone, ''), coalesce(v_email, ''),
    v_price, 'staff:' || v_reason, v_st.preview_mode, v_now, v_now, v_now
  ) returning id into v_order_id;

  begin
    insert into public.tickets (
      order_id, seat_id, tier_id, price_vnd, status, holder_name, code, issued_at, created_at
    ) values (
      v_order_id, v_seat.id, v_tier.id, v_price, 'valid', v_holder, private.new_ticket_code(), v_now, v_now
    ) returning * into v_ticket;
  exception when unique_violation then
    perform private.fail(409, 'seat_taken', 'No longer free: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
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

/** Edit a live ticket's holder name, seat (syncing both seats), or live tier (checking cap). */
create function public.staff_update_ticket(
  p_ticket_id bigint,
  p_holder_name text default null,
  p_seat_id text default null,
  p_tier_id text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz;
  v_t public.tickets;
  v_old_holder text;
  v_old_seat text;
  v_old_tier text;
  v_new_holder text;
  v_new_seat text;
  v_new_tier text;
  v_seat public.seats;
  v_tier public.tiers;
begin
  if p_ticket_id is null then
    perform private.fail(400, 'bad_request', 'ticketId is required', '{"field": "ticketId"}');
  end if;

  perform private.lock_booking();
  v_now := private.app_now();
  perform private.sweep(v_now);

  select * into v_t from public.tickets where id = p_ticket_id;
  if v_t.id is null then
    perform private.fail(404, 'not_found', 'No such ticket');
  end if;
  if v_t.status in ('cancelled', 'released') then
    perform private.fail(409, 'order_not_held', 'Ticket is ' || v_t.status);
  end if;
  if v_t.checked_in_at is not null then
    perform private.fail(409, 'checked_in', 'This ticket has already been scanned at the door');
  end if;

  v_old_holder := v_t.holder_name;
  v_old_seat := v_t.seat_id;
  v_old_tier := v_t.tier_id;

  v_new_holder := case when p_holder_name is not null then private.clean_name(p_holder_name, 'holderName') else v_old_holder end;

  if p_seat_id is not null and btrim(p_seat_id) <> v_old_seat then
    select * into v_seat from public.seats where id = btrim(p_seat_id) and in_layout;
    if v_seat.id is null then
      perform private.fail(400, 'bad_request', 'No such seat', jsonb_build_object('field', 'seatId', 'seats', array[btrim(p_seat_id)]));
    end if;
    if v_seat.blocked then
      perform private.fail(409, 'seat_blocked', 'Not on sale: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
    end if;
    if exists (select 1 from public.tickets where seat_id = v_seat.id and status in ('held', 'valid') and id <> v_t.id) then
      perform private.fail(409, 'seat_taken', 'No longer free: ' || v_seat.id, jsonb_build_object('seats', array[v_seat.id]));
    end if;
    v_new_seat := v_seat.id;
  else
    v_new_seat := v_old_seat;
  end if;

  if p_tier_id is not null and btrim(p_tier_id) <> v_old_tier then
    select * into v_tier from public.tiers where id = btrim(p_tier_id) and active;
    if v_tier.id is null then
      perform private.fail(404, 'not_found', 'No such tier', jsonb_build_object('tierId', btrim(p_tier_id)));
    end if;
    if v_tier.quantity is not null and private.live_count(v_tier.id, v_now) >= v_tier.quantity then
      perform private.fail(409, 'tier_sold_out', 'Only 0 left in ' || v_tier.id,
        jsonb_build_object('tierId', v_tier.id, 'left', 0));
    end if;
    v_new_tier := v_tier.id;
  else
    v_new_tier := v_old_tier;
  end if;

  begin
    update public.tickets
    set holder_name = v_new_holder, seat_id = v_new_seat, tier_id = v_new_tier
    where id = v_t.id
    returning * into v_t;
  exception when unique_violation then
    perform private.fail(409, 'seat_taken', 'No longer free: ' || v_new_seat, jsonb_build_object('seats', array[v_new_seat]));
  end;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'update_ticket', 'ticket ' || v_t.id,
    jsonb_build_object(
      'before', jsonb_build_object('holderName', v_old_holder, 'seatId', v_old_seat, 'tierId', v_old_tier),
      'after', jsonb_build_object('holderName', v_t.holder_name, 'seatId', v_t.seat_id, 'tierId', v_t.tier_id)
    )
  );

  return jsonb_build_object('ticket', private.admin_ticket_json(v_t));
end $$;

/** Revoke a ticket, freeing its seat and cancelling the parent order if no live tickets remain. */
create function public.staff_revoke_ticket(p_ticket_id bigint, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_now timestamptz;
  v_t public.tickets;
  v_order_code text;
begin
  if p_ticket_id is null then
    perform private.fail(400, 'bad_request', 'ticketId is required', '{"field": "ticketId"}');
  end if;
  if v_reason is null then
    perform private.fail(400, 'bad_request', 'Reason is required', '{"field": "reason"}');
  end if;

  perform private.lock_booking();
  v_now := private.app_now();
  perform private.sweep(v_now);

  select * into v_t from public.tickets where id = p_ticket_id;
  if v_t.id is null then
    perform private.fail(404, 'not_found', 'No such ticket');
  end if;
  if v_t.status in ('cancelled', 'released') then
    perform private.fail(409, 'already_cancelled', 'Ticket is already ' || v_t.status);
  end if;

  update public.tickets set status = 'cancelled' where id = v_t.id returning * into v_t;

  if not exists (select 1 from public.tickets where order_id = v_t.order_id and status in ('held', 'valid')) then
    update public.orders set status = 'cancelled', closed_at = v_now
    where id = v_t.order_id and status <> 'cancelled';
  end if;

  select code into v_order_code from public.orders where id = v_t.order_id;
  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'revoke_ticket', 'ticket ' || v_t.id,
    jsonb_build_object('orderCode', v_order_code, 'seatId', v_t.seat_id, 'reason', v_reason)
  );

  return jsonb_build_object('ticket', private.admin_ticket_json(v_t), 'order', private.order_json(v_t.order_id));
end $$;

/** Grant, update, or revoke coupons from /staff/accounts. */
create function public.staff_manage_coupon(
  p_action text,
  p_user_id uuid default null,
  p_coupon_code text default null,
  p_discount_pct smallint default null,
  p_discount_vnd int default null,
  p_max_uses int default null,
  p_reason text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := private.app_now();
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_code text;
  v_coupon public.coupons;
  v_before jsonb;
  i int;
begin
  if p_discount_pct is not null and (p_discount_pct < 1 or p_discount_pct > 100) then
    perform private.fail(400, 'bad_request', 'discountPct must be 1 to 100', '{"field": "discountPct"}');
  end if;
  if p_discount_vnd is not null and p_discount_vnd < 0 then
    perform private.fail(400, 'bad_request', 'discountVnd cannot be negative', '{"field": "discountVnd"}');
  end if;
  if p_max_uses is not null and p_max_uses < 1 then
    perform private.fail(400, 'bad_request', 'maxUses must be at least 1', '{"field": "maxUses"}');
  end if;

  if v_action = 'grant' then
    if p_user_id is null then
      perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
    end if;
    if not exists (select 1 from auth.users where id = p_user_id) then
      perform private.fail(404, 'not_found', 'No such account');
    end if;

    for i in 1..50 loop
      v_code := 'ST-' || private.random_chars('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 6);
      begin
        insert into public.coupons (code, user_id, source, discount_pct, discount_vnd, max_uses, shareable)
        values (v_code, p_user_id, 'staff:' || v_code, p_discount_pct, p_discount_vnd, coalesce(p_max_uses, 2), true)
        returning * into v_coupon;
        exit;
      exception when unique_violation then
        continue;
      end;
    end loop;
    if v_coupon.code is null then
      raise exception 'Could not generate a free staff coupon code';
    end if;

    insert into public.staff_log (at, user_id, action, subject, details) values (
      v_now, v_uid, 'manage_coupon', 'coupon ' || v_coupon.code,
      jsonb_build_object(
        'action', 'grant', 'userId', p_user_id, 'discountPct', v_coupon.discount_pct,
        'discountVnd', v_coupon.discount_vnd, 'maxUses', v_coupon.max_uses, 'reason', v_reason
      )
    );
    return jsonb_build_object('coupon', private.coupon_json(v_coupon));

  elsif v_action = 'update' then
    v_code := upper(btrim(coalesce(p_coupon_code, '')));
    if v_code = '' then
      perform private.fail(400, 'bad_request', 'couponCode is required', '{"field": "couponCode"}');
    end if;
    select * into v_coupon from public.coupons where code = v_code;
    if v_coupon.code is null then
      perform private.fail(404, 'not_found', 'No such coupon');
    end if;
    v_before := private.coupon_json(v_coupon);

    update public.coupons set
      discount_pct = coalesce(p_discount_pct, discount_pct),
      discount_vnd = coalesce(p_discount_vnd, discount_vnd),
      max_uses = coalesce(p_max_uses, max_uses)
    where code = v_coupon.code
    returning * into v_coupon;

    insert into public.staff_log (at, user_id, action, subject, details) values (
      v_now, v_uid, 'manage_coupon', 'coupon ' || v_coupon.code,
      jsonb_build_object('action', 'update', 'before', v_before, 'after', private.coupon_json(v_coupon), 'reason', v_reason)
    );
    return jsonb_build_object('coupon', private.coupon_json(v_coupon));

  elsif v_action = 'revoke' then
    v_code := upper(btrim(coalesce(p_coupon_code, '')));
    if v_code = '' then
      perform private.fail(400, 'bad_request', 'couponCode is required', '{"field": "couponCode"}');
    end if;
    select * into v_coupon from public.coupons where code = v_code;
    if v_coupon.code is null then
      perform private.fail(404, 'not_found', 'No such coupon');
    end if;

    update public.coupons set status = 'revoked' where code = v_coupon.code returning * into v_coupon;

    insert into public.staff_log (at, user_id, action, subject, details) values (
      v_now, v_uid, 'manage_coupon', 'coupon ' || v_coupon.code,
      jsonb_build_object('action', 'revoke', 'reason', v_reason)
    );
    return jsonb_build_object('coupon', private.coupon_json(v_coupon));

  else
    perform private.fail(400, 'bad_request', 'action is grant, update or revoke', '{"field": "action"}');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants (revoke Supabase defaults first; admin RPCs granted to authenticated & service_role only)

revoke all on function
  public.staff_list_accounts(text, text, int),
  public.staff_account_detail(uuid),
  public.staff_update_account(uuid, text, text, text),
  public.staff_grant_ticket(uuid, text, text, text, int, text),
  public.staff_update_ticket(bigint, text, text, text),
  public.staff_revoke_ticket(bigint, text),
  public.staff_manage_coupon(text, uuid, text, smallint, int, int, text)
  from public, anon, authenticated;

grant execute on function
  public.staff_list_accounts(text, text, int),
  public.staff_account_detail(uuid),
  public.staff_update_account(uuid, text, text, text),
  public.staff_grant_ticket(uuid, text, text, text, int, text),
  public.staff_update_ticket(bigint, text, text, text),
  public.staff_revoke_ticket(bigint, text),
  public.staff_manage_coupon(text, uuid, text, smallint, int, int, text)
  to authenticated, service_role;
