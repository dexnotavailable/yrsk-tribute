-- The rules, as database functions that run all-or-nothing. Ported from the Node reference server
-- (server/src). Errors use SQLSTATE 'PT' + an HTTP status, so the Data API answers with that status;
-- the message is a stable code (seat_taken, tier_sold_out, ...), the detail is plain English, and the
-- hint carries JSON details. See docs/api.md.
--
-- Every function that changes seats, orders or payments first takes one transaction-wide lock, so
-- these changes happen one at a time. Each takes milliseconds; at 400 seats that is plenty, and it
-- leaves no room for two buyers to slip past each other. The unique index on tickets is still the
-- final guard.

-- ---------------------------------------------------------------------------------------------
-- Helpers (private schema: not callable by clients)

create function private.fail(p_status int, p_code text, p_message text, p_details jsonb default null)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'PT' || p_status::text, message = p_code, detail = p_message,
    hint = coalesce(p_details, '{}'::jsonb)::text;
end $$;

create function private.lock_booking() returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(727001)
$$;

create function private.app_now() returns timestamptz language sql stable set search_path = '' as $$
  select now() + case when s.preview_mode then s.clock_offset else interval '0' end from public.settings s
$$;

create function private.is_preview() returns boolean language sql stable set search_path = '' as $$
  select preview_mode from public.settings
$$;

create function private.staff_role(p_uid uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select role from public.staff where user_id = p_uid), 'buyer')
$$;

/** The caller, who must be logged in. */
create function private.require_user() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then perform private.fail(401, 'login_needed', 'Log in first'); end if;
  return v;
end $$;

/** The caller, who must hold one of these staff roles. */
create function private.require_role(p_roles text[]) returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := private.require_user();
begin
  if not (private.staff_role(v) = any (p_roles)) then
    perform private.fail(403, 'not_allowed', 'Needs role ' || array_to_string(p_roles, ' or '));
  end if;
  return v;
end $$;

create function private.require_preview() returns void language plpgsql stable set search_path = '' as $$
begin
  if not private.is_preview() then perform private.fail(404, 'not_found', 'No such call'); end if;
end $$;

create function private.clean_name(p text, p_field text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g');
begin
  if v = '' then perform private.fail(400, 'bad_request', 'Name is required', jsonb_build_object('field', p_field)); end if;
  if length(v) > 60 then perform private.fail(400, 'bad_request', 'Name is at most 60 characters', jsonb_build_object('field', p_field)); end if;
  return v;
end $$;

create function private.clean_phone(p text, p_field text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(coalesce(p, ''), '[\s.()-]', '', 'g');
begin
  if v !~ '^\+?\d{9,12}$' then perform private.fail(400, 'bad_request', 'Phone does not look right', jsonb_build_object('field', p_field)); end if;
  return v;
end $$;

create function private.clean_email(p text, p_field text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := lower(btrim(coalesce(p, '')));
begin
  if length(v) > 200 or v !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    perform private.fail(400, 'bad_request', 'Email does not look right', jsonb_build_object('field', p_field));
  end if;
  return v;
end $$;

-- Crockford base32: no I, L, O or U, so a code read aloud or typed by hand is hard to get wrong.
-- 16 characters, 80 random bits, no personal data.
create function private.new_ticket_code() returns text language plpgsql volatile set search_path = '' as $$
declare b bytea := extensions.gen_random_bytes(16); v text := ''; i int;
begin
  for i in 0..15 loop
    v := v || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', (get_byte(b, i) & 31) + 1, 1);
  end loop;
  return v;
end $$;

create function private.new_order_code(p_prefix text) returns text language plpgsql volatile set search_path = '' as $$
declare v text; b bytea; i int;
begin
  for i in 1..50 loop
    b := extensions.gen_random_bytes(3);
    v := p_prefix || lpad(((get_byte(b, 0) * 65536 + get_byte(b, 1) * 256 + get_byte(b, 2)) % 1000000)::text, 6, '0');
    if not exists (select 1 from public.orders where code = v) then return v; end if;
  end loop;
  raise exception 'Could not find a free order code';
end $$;

/** An order code (prefix + exactly 6 digits) in SePay's code field or the transfer note. */
create function private.find_order_code(p_prefix text, p_code text, p_content text) returns text
language plpgsql immutable set search_path = '' as $$
declare m text[];
begin
  m := regexp_match(coalesce(p_code, ''), '(?i)' || p_prefix || '[\s-]?(\d{6})(?!\d)');
  if m is null then m := regexp_match(coalesce(p_content, ''), '(?i)' || p_prefix || '[\s-]?(\d{6})(?!\d)'); end if;
  return case when m is null then null else p_prefix || m[1] end;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The public seat map follows the tickets.

create function private.refresh_seat(p_seat text) returns void language plpgsql set search_path = '' as $$
declare v_status text; v_exp timestamptz;
begin
  select t.status, o.hold_expires_at into v_status, v_exp
  from public.tickets t join public.orders o on o.id = t.order_id
  where t.seat_id = p_seat and t.status in ('held', 'valid') limit 1;
  update public.seats s set
    state = case when v_status = 'valid' then 'sold' when v_status = 'held' then 'held' when s.blocked then 'blocked' else 'free' end,
    hold_expires_at = case when v_status = 'held' then v_exp end
  where s.id = p_seat
    and (s.state, s.hold_expires_at) is distinct from (
      case when v_status = 'valid' then 'sold' when v_status = 'held' then 'held' when s.blocked then 'blocked' else 'free' end,
      case when v_status = 'held' then v_exp end);
end $$;

create function private.tickets_touch_seat() returns trigger language plpgsql set search_path = '' as $$
begin
  perform private.refresh_seat(new.seat_id);
  return null;
end $$;
create trigger tickets_touch_seat after insert or update of status on public.tickets
  for each row execute function private.tickets_touch_seat();

create function private.seats_blocked_changed() returns trigger language plpgsql set search_path = '' as $$
begin
  perform private.refresh_seat(new.id);
  return null;
end $$;
create trigger seats_blocked_changed after update of blocked on public.seats
  for each row execute function private.seats_blocked_changed();

-- ---------------------------------------------------------------------------------------------
-- Holds and tiers

/** Holds whose time is up become expired, and their seats come free. */
create function private.sweep(p_now timestamptz) returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  -- Most calls find nothing to do; only take the lock when a hold has actually run out.
  if not exists (select 1 from public.orders where status = 'held' and hold_expires_at <= p_now) then return 0; end if;
  perform private.lock_booking();
  update public.tickets set status = 'released'
  where status = 'held' and order_id in (select id from public.orders where status = 'held' and hold_expires_at <= p_now);
  update public.orders set status = 'expired', closed_at = p_now where status = 'held' and hold_expires_at <= p_now;
  get diagnostics n = row_count;
  return n;
end $$;

create function private.release_order(p_order_id bigint, p_status text, p_now timestamptz) returns void
language plpgsql set search_path = '' as $$
begin
  update public.tickets set status = 'released' where order_id = p_order_id and status = 'held';
  update public.orders set status = p_status, closed_at = p_now where id = p_order_id and status = 'held';
end $$;

/** Live tickets per tier: paid, or held and still inside the hold. */
create function private.live_count(p_tier text, p_now timestamptz) returns int language sql stable set search_path = '' as $$
  select count(*)::int from public.tickets t join public.orders o on o.id = t.order_id
  where t.tier_id = p_tier and (t.status = 'valid' or (t.status = 'held' and o.hold_expires_at > p_now))
$$;

/**
 * Every active tier's state at p_now, keyed by tier id:
 * { status: not_yet | on_sale | sold_out | ended, priceVnd, nextPrice: {priceVnd, from} | null, left: int | null }.
 * A tier with opens_after waits until that tier is sold out or ended.
 */
create function private.tier_states(p_now timestamptz) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  r record;
  v_out jsonb := '{}'::jsonb;
  v_status text;
  v_left int;
  v_before text;
begin
  for r in select t.* from public.tiers t where t.active order by t.sort loop
    v_left := case when r.quantity is null then null else greatest(0, r.quantity - private.live_count(r.id, p_now)) end;
    v_status := case
      when r.sale_ends_at is not null and p_now >= r.sale_ends_at then 'ended'
      when v_left = 0 then 'sold_out'
      when p_now < r.sale_starts_at then 'not_yet'
      else 'on_sale' end;
    if v_status = 'on_sale' and r.opens_after is not null then
      v_before := v_out -> r.opens_after ->> 'status';
      if v_before is null then
        -- the tier it waits for comes later in the list: work out its own status plainly
        select case
          when b.sale_ends_at is not null and p_now >= b.sale_ends_at then 'ended'
          when b.quantity is not null and b.quantity - private.live_count(b.id, p_now) <= 0 then 'sold_out'
          when p_now < b.sale_starts_at then 'not_yet' else 'on_sale' end
        into v_before from public.tiers b where b.id = r.opens_after and b.active;
      end if;
      if v_before in ('on_sale', 'not_yet') then v_status := 'not_yet'; end if;
    end if;
    v_out := v_out || jsonb_build_object(r.id, jsonb_build_object(
      'status', v_status,
      'priceVnd', coalesce(
        (select p.price_vnd from public.tier_prices p where p.tier_id = r.id and p.starts_at <= p_now order by p.starts_at desc limit 1),
        (select p.price_vnd from public.tier_prices p where p.tier_id = r.id order by p.starts_at limit 1)),
      'nextPrice', (select jsonb_build_object('priceVnd', p.price_vnd, 'from', p.starts_at)
                    from public.tier_prices p where p.tier_id = r.id and p.starts_at > p_now order by p.starts_at limit 1),
      'left', v_left));
  end loop;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- How orders and tickets are shown

create function private.ticket_json(t public.tickets) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id,
    'orderCode', o.code,
    'seat', jsonb_build_object('id', s.id, 'level', s.level, 'row', s.row, 'number', s.number),
    'tier', jsonb_build_object('id', tr.id, 'name', tr.name, 'vip', tr.vip),
    'priceVnd', t.price_vnd,
    'holderName', t.holder_name,
    'status', t.status,
    'code', case when t.status = 'valid' then t.code end,
    'checkedInAt', t.checked_in_at)
  from public.orders o, public.seats s, public.tiers tr
  where o.id = t.order_id and s.id = t.seat_id and tr.id = t.tier_id
$$;

create function private.order_json(p_order_id bigint) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', o.code,
    'status', o.status,
    'buyer', jsonb_build_object('name', o.buyer_name, 'phone', o.buyer_phone, 'email', o.buyer_email),
    'totalVnd', o.total_vnd,
    'createdAt', o.created_at,
    'holdExpiresAt', o.hold_expires_at,
    'paidAt', o.paid_at,
    'tickets', coalesce((select jsonb_agg(private.ticket_json(t) order by s.sort)
                         from public.tickets t join public.seats s on s.id = t.seat_id where t.order_id = o.id), '[]'::jsonb),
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

create function private.user_json(p_uid uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'email', u.email, 'role', private.staff_role(u.id),
    'name', p.name, 'phone', p.phone, 'createdAt', u.created_at)
  from auth.users u left join public.profiles p on p.user_id = u.id
  where u.id = p_uid
$$;

create function private.staff_name(p_uid uuid) returns jsonb language sql stable set search_path = '' as $$
  select case when p_uid is null then null else
    (select jsonb_build_object('id', u.id, 'name', coalesce(p.name, u.email))
     from auth.users u left join public.profiles p on p.user_id = u.id where u.id = p_uid) end
$$;

-- ---------------------------------------------------------------------------------------------
-- Settling an order: the seats become paid tickets.

/**
 * A held order just has its tickets issued. An order whose hold ran out (or that was replaced) gets
 * its seats back if nobody else has taken them; otherwise answers why not: seats_taken or tier_sold_out.
 */
create function private.settle_order(p_order_id bigint, p_now timestamptz) returns text
language plpgsql set search_path = '' as $$
declare
  o public.orders;
  r record;
  v_qty int;
begin
  select * into o from public.orders where id = p_order_id;
  if o.status = 'paid' then raise exception 'settle_order on a paid order'; end if;
  if o.status = 'held' then
    update public.tickets set status = 'valid', code = private.new_ticket_code(), issued_at = p_now
    where order_id = o.id and status = 'held';
  else
    if not exists (select 1 from public.tickets where order_id = o.id and status = 'released') then return 'seats_taken'; end if;
    if exists (select 1 from public.tickets t join public.seats s on s.id = t.seat_id
               where t.order_id = o.id and t.status = 'released' and (s.blocked or not s.in_layout)) then
      return 'seats_taken';
    end if;
    for r in select tier_id, count(*)::int n from public.tickets where order_id = o.id and status = 'released' group by tier_id loop
      select quantity into v_qty from public.tiers where id = r.tier_id;
      if v_qty is not null and private.live_count(r.tier_id, p_now) + r.n > v_qty then return 'tier_sold_out'; end if;
    end loop;
    begin
      update public.tickets set status = 'valid', code = private.new_ticket_code(), issued_at = p_now
      where order_id = o.id and status = 'released';
    exception when unique_violation then
      return 'seats_taken';
    end;
  end if;
  update public.orders set status = 'paid', paid_at = p_now, closed_at = null where id = o.id;
  return null;
end $$;

/** Saves an incoming transfer once (by SePay's id) and matches it. A repeat changes nothing. */
create function private.ingest_payment(p_sepay_id text, p_source text, p_amount_vnd int, p_content text,
  p_code text, p_bank_time timestamptz, p_reference text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := private.app_now();
  v_prefix text := (select order_code_prefix from public.settings);
  v_code text := private.find_order_code(v_prefix, p_code, p_content);
  v_id bigint;
  o public.orders;
  v_why text;
begin
  if p_amount_vnd is null or p_amount_vnd <= 0 then raise exception 'Payment amount must be above 0'; end if;
  perform private.lock_booking();
  insert into public.payments (sepay_id, source, amount_vnd, content, code, bank_time, reference, received_at, status, preview)
  values (p_sepay_id, p_source, p_amount_vnd, coalesce(p_content, ''), v_code, p_bank_time, p_reference, v_now, 'queued', private.is_preview())
  on conflict (sepay_id) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('duplicate', true, 'paymentId', (select id from public.payments where sepay_id = p_sepay_id));
  end if;
  perform private.sweep(v_now);

  if v_code is null then
    update public.payments set reason = 'no_code' where id = v_id;
  else
    select * into o from public.orders where code = v_code;
    if o.id is null then
      update public.payments set reason = 'unknown_code' where id = v_id;
    elsif o.status = 'paid' then
      update public.payments set reason = 'already_paid', order_id = o.id where id = v_id;
    elsif p_amount_vnd <> o.total_vnd then
      update public.payments set reason = 'wrong_amount', order_id = o.id where id = v_id;
    else
      v_why := private.settle_order(o.id, v_now);
      if v_why is null then
        update public.payments set status = 'matched', reason = null, order_id = o.id where id = v_id;
      else
        update public.payments set reason = v_why, order_id = o.id where id = v_id;
      end if;
    end if;
  end if;
  return jsonb_build_object('duplicate', false, 'paymentId', v_id);
end $$;

create function private.payment_json(p public.payments) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'sepayId', p.sepay_id, 'source', p.source, 'amountVnd', p.amount_vnd, 'note', p.content,
    'code', p.code, 'bankTime', p.bank_time, 'receivedAt', p.received_at, 'status', p.status, 'reason', p.reason,
    'orderCode', (select code from public.orders where id = p.order_id),
    'resolvedAt', p.resolved_at, 'resolvedBy', private.staff_name(p.resolved_by), 'resolutionNote', p.resolution_note)
$$;

create function private.payment_and_order(p_payment_id bigint) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('payment', private.payment_json(p),
    'order', case when p.order_id is null then null else private.order_json(p.order_id) end)
  from public.payments p where p.id = p_payment_id
$$;

create function private.door_ticket(t public.tickets) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'orderCode', j -> 'orderCode', 'holderName', j -> 'holderName',
    'seat', j -> 'seat', 'tier', j -> 'tier')
  from (select private.ticket_json(t) as j) x
$$;

-- =============================================================================================
-- What clients call. Everything is security definer: it runs with the owner's rights and checks
-- the caller itself.

-- ---------- everyone ----------

create function public.list_tiers() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_now timestamptz := private.app_now(); v_states jsonb;
begin
  perform private.sweep(v_now);
  v_states := private.tier_states(v_now);
  return jsonb_build_object('tiers', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'perks', t.perks, 'vip', t.vip,
      'status', v_states -> t.id ->> 'status', 'priceVnd', (v_states -> t.id ->> 'priceVnd')::int,
      'nextPrice', v_states -> t.id -> 'nextPrice', 'quantity', t.quantity, 'left', (v_states -> t.id ->> 'left')::int,
      'saleStartsAt', t.sale_starts_at, 'saleEndsAt', t.sale_ends_at, 'opensAfter', t.opens_after) order by t.sort)
    from public.tiers t where t.active), '[]'::jsonb));
end $$;

create function public.hall() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  perform private.sweep(private.app_now());
  return jsonb_build_object(
    'layout', (select venue from public.settings),
    'seats', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'level', s.level, 'block', s.block, 'row', s.row, 'number', s.number, 'x', s.x, 'y', s.y, 'zone', s.zone,
      'state', case when v_uid is not null and exists (
                 select 1 from public.tickets t join public.orders o on o.id = t.order_id
                 where t.seat_id = s.id and t.status in ('held', 'valid') and o.user_id = v_uid) then 'mine' else s.state end,
      'holdExpiresAt', s.hold_expires_at) order by s.sort)
      from public.seats s where s.in_layout), '[]'::jsonb));
end $$;

create function public.progress() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'seatsTotal', (select count(*) from public.seats where in_layout),
    'ticketsSold', (select count(*) from public.tickets where status = 'valid'),
    'preview', private.is_preview())
$$;

create function public.server_time() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('now', private.app_now(), 'preview', private.is_preview())
$$;

-- ---------- accounts ----------

create function public.me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object('user', private.user_json(private.require_user()));
end $$;

create function public.update_me(p_name text default null, p_phone text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  insert into public.profiles (user_id, preview) values (v_uid, private.is_preview()) on conflict (user_id) do nothing;
  if p_name is not null then update public.profiles set name = private.clean_name(p_name, 'name') where user_id = v_uid; end if;
  if p_phone is not null then update public.profiles set phone = private.clean_phone(p_phone, 'phone') where user_id = v_uid; end if;
  return jsonb_build_object('user', private.user_json(v_uid));
end $$;

-- ---------- booking ----------

/** The pay step: checks everything, then holds the seats for hold_minutes. */
create function public.place_order(p_buyer jsonb, p_items jsonb, p_source text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_now timestamptz;
  st public.settings;
  v_name text; v_phone text; v_email text; v_source text;
  v_seats text[]; v_bad text[];
  v_states jsonb; r record;
  v_total int; v_code text; v_order_id bigint;
begin
  select * into st from public.settings;
  v_name := private.clean_name(p_buyer ->> 'name', 'buyer.name');
  v_phone := private.clean_phone(p_buyer ->> 'phone', 'buyer.phone');
  v_email := private.clean_email(p_buyer ->> 'email', 'buyer.email');
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail(400, 'bad_request', 'Pick at least one seat', '{"field": "items"}');
  end if;
  if jsonb_array_length(p_items) > st.max_seats_per_order then
    perform private.fail(409, 'too_many_seats', 'At most ' || st.max_seats_per_order || ' seats per order',
      jsonb_build_object('max', st.max_seats_per_order));
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where jsonb_typeof(e -> 'seatId') is distinct from 'string' or jsonb_typeof(e -> 'tierId') is distinct from 'string') then
    perform private.fail(400, 'bad_request', 'Each item needs seatId and tierId', '{"field": "items"}');
  end if;
  select array_agg(e ->> 'seatId') into v_seats from jsonb_array_elements(p_items) e;
  if (select count(distinct u.sid) from unnest(v_seats) as u (sid)) <> cardinality(v_seats) then
    perform private.fail(400, 'bad_request', 'A seat is in the order twice', '{"field": "items"}');
  end if;
  v_source := nullif(left(regexp_replace(lower(coalesce(p_source, '')), '[^a-z0-9_-]', '', 'g'), 40), '');

  perform private.lock_booking();
  v_now := private.app_now();
  perform private.sweep(v_now);

  -- One waiting order per account: a new one replaces the old.
  perform private.release_order(o.id, 'cancelled', v_now) from public.orders o where o.user_id = v_uid and o.status = 'held';

  select array_agg(u.sid order by u.sid) into v_bad from unnest(v_seats) as u (sid)
  where not exists (select 1 from public.seats s where s.id = u.sid and s.in_layout);
  if v_bad is not null then
    perform private.fail(400, 'bad_request', 'No such seat: ' || array_to_string(v_bad, ', '), jsonb_build_object('field', 'items', 'seats', v_bad));
  end if;
  select array_agg(id order by id) into v_bad from public.seats where id = any (v_seats) and blocked;
  if v_bad is not null then
    perform private.fail(409, 'seat_blocked', 'Not on sale: ' || array_to_string(v_bad, ', '), jsonb_build_object('seats', v_bad));
  end if;
  select array_agg(seat_id order by seat_id) into v_bad from public.tickets where seat_id = any (v_seats) and status in ('held', 'valid');
  if v_bad is not null then
    perform private.fail(409, 'seat_taken', 'No longer free: ' || array_to_string(v_bad, ', '), jsonb_build_object('seats', v_bad));
  end if;

  v_states := private.tier_states(v_now);
  for r in select e ->> 'tierId' as tier_id, count(*)::int as n from jsonb_array_elements(p_items) e group by 1 loop
    if v_states -> r.tier_id is null then
      perform private.fail(400, 'bad_request', 'No such tier: ' || r.tier_id, jsonb_build_object('field', 'items', 'tierId', r.tier_id));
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
  select sum((v_states -> (e ->> 'tierId') ->> 'priceVnd')::int) into v_total from jsonb_array_elements(p_items) e;

  v_code := private.new_order_code(st.order_code_prefix);
  insert into public.orders (code, user_id, status, buyer_name, buyer_phone, buyer_email, total_vnd, source, preview, created_at, hold_expires_at)
  values (v_code, v_uid, 'held', v_name, v_phone, v_email, v_total, v_source, st.preview_mode, v_now, v_now + make_interval(mins => st.hold_minutes))
  returning id into v_order_id;
  begin
    insert into public.tickets (order_id, seat_id, tier_id, price_vnd, status, holder_name, created_at)
    select v_order_id, e ->> 'seatId', e ->> 'tierId', (v_states -> (e ->> 'tierId') ->> 'priceVnd')::int, 'held', v_name, v_now
    from jsonb_array_elements(p_items) e;
  exception when unique_violation then
    -- The database's own guard: unreachable while the lock above is taken, but if it ever fires the
    -- seat stays with whoever had it first.
    perform private.fail(409, 'seat_taken', 'No longer free', jsonb_build_object('seats', v_seats));
  end;

  -- The first booking fills in the account's name and phone, so the details step can be skipped next time.
  insert into public.profiles (user_id, name, phone, preview) values (v_uid, v_name, v_phone, st.preview_mode)
  on conflict (user_id) do update set name = coalesce(public.profiles.name, excluded.name), phone = coalesce(public.profiles.phone, excluded.phone);

  return jsonb_build_object('order', private.order_json(v_order_id));
end $$;

/** Your own order (an admin may read any). */
create function public.get_order(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); o public.orders;
begin
  perform private.sweep(private.app_now());
  select * into o from public.orders where code = upper(btrim(p_code));
  if o.id is null then perform private.fail(404, 'not_found', 'No such order'); end if;
  if o.user_id <> v_uid and private.staff_role(v_uid) <> 'admin' then perform private.fail(403, 'not_allowed', 'Not your order'); end if;
  return jsonb_build_object('order', private.order_json(o.id));
end $$;

create function public.cancel_order(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_now timestamptz; o public.orders;
begin
  perform private.lock_booking();
  v_now := private.app_now();
  perform private.sweep(v_now);
  select * into o from public.orders where code = upper(btrim(p_code));
  if o.id is null then perform private.fail(404, 'not_found', 'No such order'); end if;
  if o.user_id <> v_uid and private.staff_role(v_uid) <> 'admin' then perform private.fail(403, 'not_allowed', 'Not your order'); end if;
  if o.status <> 'held' then perform private.fail(409, 'order_not_held', 'Order is ' || o.status); end if;
  perform private.release_order(o.id, 'cancelled', v_now);
  return jsonb_build_object('order', private.order_json(o.id));
end $$;

/** Preview only: the exact payment for your own waiting order, through the same matching as a real one. */
create function public.test_pay(p_code text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); o public.orders;
begin
  perform private.require_preview();
  perform private.lock_booking();
  perform private.sweep(private.app_now());
  select * into o from public.orders where code = upper(btrim(p_code));
  if o.id is null then perform private.fail(404, 'not_found', 'No such order'); end if;
  if o.user_id <> v_uid and private.staff_role(v_uid) <> 'admin' then perform private.fail(403, 'not_allowed', 'Not your order'); end if;
  if o.status <> 'held' then perform private.fail(409, 'order_not_held', 'Order is ' || o.status); end if;
  perform private.ingest_payment('test-' || gen_random_uuid()::text, 'test', o.total_vnd, o.code, o.code, private.app_now(), null);
  return jsonb_build_object('order', private.order_json(o.id));
end $$;

create function public.my_orders() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  perform private.sweep(private.app_now());
  return jsonb_build_object('orders', coalesce((select jsonb_agg(private.order_json(o.id) order by o.id desc)
    from public.orders o where o.user_id = v_uid), '[]'::jsonb));
end $$;

/** Every ticket on the account from paid orders, for "my tickets". The site draws each QR from its code. */
create function public.my_tickets() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  return jsonb_build_object('tickets', coalesce((select jsonb_agg(private.ticket_json(t) order by o.id desc, s.sort)
    from public.tickets t join public.orders o on o.id = t.order_id join public.seats s on s.id = t.seat_id
    where o.user_id = v_uid and o.status = 'paid' and t.status in ('valid', 'cancelled')), '[]'::jsonb));
end $$;

/** Rename your own ticket for a friend, until it is scanned at the door. */
create function public.rename_ticket(p_ticket_id bigint, p_holder_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_name text := private.clean_name(p_holder_name, 'holderName'); t public.tickets; v_owner uuid;
begin
  select * into t from public.tickets where id = p_ticket_id;
  if t.id is null then perform private.fail(404, 'not_found', 'No such ticket'); end if;
  select user_id into v_owner from public.orders where id = t.order_id;
  if v_owner <> v_uid then perform private.fail(403, 'not_allowed', 'Not your ticket'); end if;
  if t.status <> 'valid' then perform private.fail(409, 'bad_request', 'Ticket is ' || t.status); end if;
  -- The WHERE makes the check and the change one step, so a scan landing at the same moment wins.
  update public.tickets set holder_name = v_name where id = t.id and checked_in_at is null returning * into t;
  if t.id is null then perform private.fail(409, 'checked_in', 'This ticket has already been scanned at the door'); end if;
  return jsonb_build_object('ticket', private.ticket_json(t));
end $$;

-- ---------- staff ----------

/** The scan. result ok, already_used (with the first scan's time and staff), or invalid. First scan wins. */
create function public.check_in(p_code text default null, p_ticket_id bigint default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_role(array['door', 'admin']); v_now timestamptz := private.app_now(); t public.tickets; v_done public.tickets;
begin
  if nullif(btrim(coalesce(p_code, '')), '') is not null then
    select * into t from public.tickets where code = upper(btrim(p_code));
  elsif p_ticket_id is not null then
    select * into t from public.tickets where id = p_ticket_id;
  else
    perform private.fail(400, 'bad_request', 'Send a code or a ticket id', '{"field": "code"}');
  end if;
  if t.id is null or t.status <> 'valid' then
    insert into public.scans (ticket_id, by_user, at, result) values (t.id, v_uid, v_now, 'invalid');
    return jsonb_build_object('result', 'invalid');
  end if;
  update public.tickets set checked_in_at = v_now, checked_in_by = v_uid
  where id = t.id and checked_in_at is null returning * into v_done;
  if v_done.id is not null then
    insert into public.scans (ticket_id, by_user, at, result) values (t.id, v_uid, v_now, 'ok');
    return jsonb_build_object('result', 'ok', 'ticket', private.door_ticket(v_done),
      'checkedInAt', v_done.checked_in_at, 'checkedInBy', private.staff_name(v_done.checked_in_by));
  end if;
  select * into t from public.tickets where id = t.id;
  insert into public.scans (ticket_id, by_user, at, result) values (t.id, v_uid, v_now, 'already_used');
  return jsonb_build_object('result', 'already_used', 'ticket', private.door_ticket(t),
    'checkedInAt', t.checked_in_at, 'checkedInBy', private.staff_name(t.checked_in_by));
end $$;

/** For people with dead phones: part of a name, an order code, or 3+ digits of the buyer's phone. */
create function public.search_tickets(p_q text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['door', 'admin']);
  v_q text := btrim(coalesce(p_q, ''));
  v_like text;
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  if length(v_q) < 2 then perform private.fail(400, 'bad_request', 'Type at least 2 characters', '{"field": "q"}'); end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object('tickets', coalesce((select jsonb_agg(x.j order by x.sort) from (
    select private.door_ticket(t) || jsonb_build_object('status', t.status, 'checkedInAt', t.checked_in_at, 'buyerPhone', o.buyer_phone) as j, s.sort
    from public.tickets t join public.orders o on o.id = t.order_id join public.seats s on s.id = t.seat_id
    where t.status = 'valid' and (t.holder_name ilike v_like or o.buyer_name ilike v_like or o.code ilike v_like
      or (length(v_digits) >= 3 and o.buyer_phone like '%' || v_digits || '%'))
    order by s.sort limit 50) x), '[]'::jsonb));
end $$;

create function public.staff_orders(p_status text default null, p_q text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_role(array['admin']); v_like text;
begin
  if p_status is not null and p_status not in ('held', 'paid', 'expired', 'cancelled') then
    perform private.fail(400, 'bad_request', 'Unknown status', '{"field": "status"}');
  end if;
  perform private.sweep(private.app_now());
  v_like := case when nullif(btrim(coalesce(p_q, '')), '') is null then null
    else '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return jsonb_build_object('orders', coalesce((select jsonb_agg(private.order_json(x.id) order by x.id desc) from (
    select o.id from public.orders o
    where (p_status is null or o.status = p_status)
      and (v_like is null or o.code ilike v_like or o.buyer_name ilike v_like or o.buyer_phone ilike v_like or o.buyer_email ilike v_like)
    order by o.id desc limit 200) x), '[]'::jsonb));
end $$;

create function public.staff_payments(p_status text default 'queued') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_role(array['admin']); v_status text := coalesce(p_status, 'queued');
begin
  if v_status not in ('queued', 'matched', 'dismissed', 'all') then
    perform private.fail(400, 'bad_request', 'status is queued, matched, dismissed or all', '{"field": "status"}');
  end if;
  return jsonb_build_object('payments', coalesce((select jsonb_agg(private.payment_json(x) order by x.id desc) from (
    select * from public.payments p where v_status = 'all' or p.status = v_status order by p.id desc limit 500) x), '[]'::jsonb));
end $$;

/** Sort out a queued payment by hand: attach it to an order (issuing its tickets) or dismiss it with a note. */
create function public.resolve_payment(p_payment_id bigint, p_action text, p_order_code text default null, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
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

/** Preview only: any pretend incoming transfer, for testing the queue. */
create function public.fake_payment(p_amount_vnd int, p_content text default '') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_role(array['admin']); v_r jsonb;
begin
  perform private.require_preview();
  if p_amount_vnd is null or p_amount_vnd <= 0 then perform private.fail(400, 'bad_request', 'amountVnd must be above 0', '{"field": "amountVnd"}'); end if;
  v_r := private.ingest_payment('test-' || gen_random_uuid()::text, 'test', p_amount_vnd, left(coalesce(p_content, ''), 300), null, private.app_now(), null);
  return private.payment_and_order((v_r ->> 'paymentId')::bigint);
end $$;

/** The numbers for the bot and the money screen. */
create function public.stats() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := private.require_role(array['admin', 'stats']); v_total int;
begin
  perform private.sweep(private.app_now());
  select count(*) into v_total from public.seats where in_layout;
  return jsonb_build_object(
    'preview', private.is_preview(),
    'showDate', (select show_date from public.settings),
    'salesOpen', (select min(sale_starts_at) from public.tiers where active),
    'seatsTotal', v_total,
    'targetTickets', coalesce((select target_tickets from public.settings), v_total),
    'ticketsSold', (select count(*) from public.tickets where status = 'valid'),
    'ticketsHeld', (select count(*) from public.tickets where status = 'held'),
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

-- ---------- for the hosted functions (service role only) ----------

/** A transfer from SePay, by webhook or by the catch-up pull. Repeats of the same SePay id change nothing. */
create function public.record_payment(p_sepay_id text, p_source text, p_amount_vnd int, p_content text,
  p_code text default null, p_bank_time timestamptz default null, p_reference text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_source not in ('poll', 'webhook') then raise exception 'source is poll or webhook'; end if;
  return private.ingest_payment(p_sepay_id, p_source, p_amount_vnd, p_content, p_code, p_bank_time, p_reference);
end $$;

/** Expired holds free their seats. Run every minute by the schedule; also run inside every booking call. */
create function public.release_expired_holds() returns int language plpgsql volatile security definer set search_path = '' as $$
begin
  return private.sweep(private.app_now());
end $$;

/**
 * The catch-up pull asks whether to go (at most once every 5 seconds overall) and where to start.
 * Answers { go, cursor, waiting } where waiting says whether any order is inside its hold.
 */
create function public.sepay_pull_begin() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_last timestamptz;
begin
  perform pg_advisory_xact_lock(727002);
  select value::timestamptz into v_last from private.meta where key = 'sepay_last_pull_at';
  if v_last is not null and v_last > now() - interval '5 seconds' then
    return jsonb_build_object('go', false);
  end if;
  insert into private.meta (key, value) values ('sepay_last_pull_at', now()::text)
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('go', true,
    'cursor', (select value from private.meta where key = 'sepay_last_id'),
    'waiting', exists (select 1 from public.orders where status = 'held' and hold_expires_at > private.app_now()));
end $$;

create function public.sepay_pull_done(p_cursor text, p_error text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_cursor is not null then
    insert into private.meta (key, value) values ('sepay_last_id', p_cursor) on conflict (key) do update set value = excluded.value;
  end if;
  insert into private.meta (key, value) values ('sepay_last_result', jsonb_build_object('at', now(), 'error', p_error)::text)
  on conflict (key) do update set value = excluded.value;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Who may call what. Supabase lets anon and authenticated call every new function by default;
-- take that back, then grant each call to exactly who needs it.

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant execute on function public.list_tiers(), public.hall(), public.progress(), public.server_time() to anon, authenticated;
grant execute on function public.me(), public.update_me(text, text), public.place_order(jsonb, jsonb, text),
  public.get_order(text), public.cancel_order(text), public.test_pay(text), public.my_orders(), public.my_tickets(),
  public.rename_ticket(bigint, text), public.check_in(text, bigint), public.search_tickets(text),
  public.staff_orders(text, text), public.staff_payments(text), public.resolve_payment(bigint, text, text, text),
  public.fake_payment(int, text), public.stats() to authenticated;
grant execute on function public.record_payment(text, text, int, text, text, timestamptz, text),
  public.release_expired_holds(), public.sepay_pull_begin(), public.sepay_pull_done(text, text) to service_role;
