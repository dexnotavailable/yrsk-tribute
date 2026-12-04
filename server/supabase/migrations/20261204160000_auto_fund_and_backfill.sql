-- Auto-file unmatched no-code incoming transfers to the BTC project fund when no ticket hold is
-- active (or expired within the last 2 hours) on a dedicated fund account, keep bank_transactions
-- synced directly from private.ingest_payment as a belt-and-suspenders guard, allow record_bank_tx
-- to backfill null accumulated_vnd on duplicates, and backfill existing live SePay payments.
-- Additive migration; safe to run idempotently on live Supabase. See docs/api.md.

create or replace function private.ingest_payment(
  p_sepay_id text,
  p_source text,
  p_amount_vnd int,
  p_content text,
  p_code text,
  p_bank_time timestamptz,
  p_reference text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_now timestamptz := private.app_now();
  v_st public.settings;
  v_code text;
  v_id bigint;
  o public.orders;
  v_why text;
  v_matched boolean := false;
  v_has_open_hold boolean := false;
  v_tx_category text;
begin
  if p_amount_vnd is null or p_amount_vnd <= 0 then raise exception 'Payment amount must be above 0'; end if;
  perform private.lock_booking();
  select * into v_st from public.settings;
  v_code := private.find_order_code(v_st.order_code_prefix, p_code, p_content);

  insert into public.payments (sepay_id, source, amount_vnd, content, code, bank_time, reference, received_at, status, preview)
  values (p_sepay_id, p_source, p_amount_vnd, coalesce(p_content, ''), v_code, p_bank_time, p_reference, v_now, 'queued', v_st.preview_mode)
  on conflict (sepay_id) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('duplicate', true, 'paymentId', (select id from public.payments where sepay_id = p_sepay_id));
  end if;
  perform private.sweep(v_now);

  if v_code is null then
    if v_st.fund_dedicated_account then
      v_has_open_hold := exists (
        select 1 from public.orders
        where status = 'held'
           or (status = 'expired' and hold_expires_at > v_now - interval '2 hours')
      );
    end if;
    if v_st.fund_dedicated_account and not v_has_open_hold then
      update public.payments set
        status = 'dismissed',
        reason = 'no_code',
        resolved_at = v_now,
        resolution_note = 'Auto-filed to project fund (no open ticket hold)'
      where id = v_id;
    else
      update public.payments set reason = 'no_code' where id = v_id;
    end if;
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
        v_matched := true;
        update public.payments set status = 'matched', reason = null, order_id = o.id where id = v_id;
      else
        update public.payments set reason = v_why, order_id = o.id where id = v_id;
      end if;
    end if;
  end if;

  -- Belt-and-suspenders sync into the real SePay fund ledger (poll/webhook only; never fake test_pay/fake_payment).
  if p_source in ('poll', 'webhook') then
    v_tx_category := private.classify_bank_tx_default('in', coalesce(p_content, ''), v_matched, v_st.fund_dedicated_account);
    insert into public.bank_transactions (
      sepay_id, source, direction, amount_vnd, accumulated_vnd, content, code,
      bank_time, reference, received_at, category, payment_id, preview
    ) values (
      p_sepay_id, p_source, 'in', p_amount_vnd, null, left(coalesce(p_content, ''), 500),
      case when v_matched then o.code else nullif(btrim(coalesce(v_code, p_code, '')), '') end,
      p_bank_time, nullif(btrim(coalesce(p_reference, '')), ''), now(), v_tx_category,
      case when v_matched then v_id else null end, v_st.preview_mode
    )
    on conflict (sepay_id) do nothing;
  end if;

  return jsonb_build_object('duplicate', false, 'paymentId', v_id);
end $$;

create or replace function public.record_bank_tx(
  p_sepay_id text,
  p_source text,
  p_direction text,
  p_amount_vnd int,
  p_accumulated_vnd bigint default null,
  p_content text default '',
  p_code text default null,
  p_bank_time timestamptz default null,
  p_reference text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_st public.settings;
  v_payment_id bigint;
  v_order_code text;
  v_code text;
  v_category text;
  v_id bigint;
begin
  if p_sepay_id is null or btrim(p_sepay_id) = '' then raise exception 'sepay_id is required'; end if;
  if p_source not in ('poll', 'webhook') then raise exception 'source is poll or webhook'; end if;
  if p_direction not in ('in', 'out') then raise exception 'direction is in or out'; end if;
  if p_amount_vnd is null or p_amount_vnd <= 0 then raise exception 'amount_vnd must be above 0'; end if;
  if p_accumulated_vnd is not null and p_accumulated_vnd < 0 then raise exception 'accumulated_vnd cannot be negative'; end if;

  perform private.lock_booking();
  select * into v_st from public.settings;

  if p_direction = 'in' then
    select p.id, o.code into v_payment_id, v_order_code
    from public.payments p
    left join public.orders o on o.id = p.order_id
    where p.sepay_id = p_sepay_id and p.status = 'matched';
  end if;

  v_code := coalesce(v_order_code, nullif(btrim(coalesce(p_code, '')), ''));
  v_category := private.classify_bank_tx_default(p_direction, p_content, v_payment_id is not null, v_st.fund_dedicated_account);

  insert into public.bank_transactions (
    sepay_id, source, direction, amount_vnd, accumulated_vnd, content, code,
    bank_time, reference, received_at, category, payment_id, preview
  ) values (
    p_sepay_id, p_source, p_direction, p_amount_vnd, p_accumulated_vnd, left(coalesce(p_content, ''), 500), v_code,
    p_bank_time, nullif(btrim(coalesce(p_reference, '')), ''), v_now, v_category, v_payment_id, v_st.preview_mode
  )
  on conflict (sepay_id) do nothing
  returning id into v_id;

  if v_id is null then
    -- Fill missing accumulated_vnd (e.g. when ingest_payment inserted the row first) without touching classification.
    if p_accumulated_vnd is not null then
      update public.bank_transactions
      set accumulated_vnd = p_accumulated_vnd
      where sepay_id = p_sepay_id and accumulated_vnd is null;
    end if;
    return jsonb_build_object(
      'duplicate', true,
      'txId', (select id from public.bank_transactions where sepay_id = p_sepay_id),
      'category', (select category from public.bank_transactions where sepay_id = p_sepay_id)
    );
  end if;

  return jsonb_build_object('duplicate', false, 'txId', v_id, 'category', v_category);
end $$;

revoke all on function private.ingest_payment(text, text, int, text, text, timestamptz, text)
  from public, anon, authenticated;
revoke all on function public.record_bank_tx(text, text, text, int, bigint, text, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_bank_tx(text, text, text, int, bigint, text, text, timestamptz, text)
  to service_role;

-- ---------------------------------------------------------------------------------------------
-- Hosted Supabase pg-safeupdate fix: staff_set_banner must include WHERE id = true on settings

create or replace function public.staff_set_banner(
  p_enabled boolean,
  p_level text default 'warning',
  p_message_vi text default null,
  p_message_en text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := now();
  v_st public.settings;
  v_level text;
  v_vi text;
  v_en text;
begin
  if p_enabled is null then
    perform private.fail(400, 'bad_request', 'enabled is required', '{"field": "enabled"}');
  end if;

  select * into v_st from public.settings where id = true;

  if p_level is null then
    v_level := v_st.banner_level;
  else
    v_level := lower(btrim(p_level));
    if v_level not in ('warning', 'critical') then
      perform private.fail(400, 'bad_request', 'level is warning or critical', '{"field": "level"}');
    end if;
  end if;

  v_vi := case when p_message_vi is null then v_st.banner_message_vi else left(btrim(p_message_vi), 500) end;
  v_en := case when p_message_en is null then v_st.banner_message_en else left(btrim(p_message_en), 500) end;

  if p_enabled and v_vi = '' and v_en = '' then
    perform private.fail(400, 'bad_request', 'Banner message is required when enabling', '{"field": "message"}');
  end if;

  update public.settings set
    banner_enabled = p_enabled,
    banner_level = v_level,
    banner_message_vi = v_vi,
    banner_message_en = v_en,
    banner_updated_at = v_now
  where id = true
  returning * into v_st;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'set_banner', 'site_banner',
    jsonb_build_object('enabled', v_st.banner_enabled, 'level', v_st.banner_level,
      'messageVi', v_st.banner_message_vi, 'messageEn', v_st.banner_message_en)
  );

  return jsonb_build_object(
    'enabled', v_st.banner_enabled,
    'level', v_st.banner_level,
    'message', jsonb_build_object('vi', v_st.banner_message_vi, 'en', v_st.banner_message_en),
    'updatedAt', v_st.banner_updated_at
  );
end $$;

revoke all on function public.staff_set_banner(boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.staff_set_banner(boolean, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Idempotent backfill for existing live SePay rows queued before the fund ledger existed

do $$
declare
  v_st public.settings;
  v_now timestamptz := private.app_now();
  v_has_open_hold boolean := false;
begin
  select * into v_st from public.settings;

  -- 1. Backfill real incoming SePay payments missing from public.bank_transactions.
  -- Clamp future preview-clock received_at to bank_time/now() so lastSyncedAt stays in real wall-clock time.
  insert into public.bank_transactions (
    sepay_id, source, direction, amount_vnd, accumulated_vnd, content, code,
    bank_time, reference, received_at, category, payment_id, preview
  )
  select
    p.sepay_id,
    p.source,
    'in',
    p.amount_vnd,
    null,
    left(coalesce(p.content, ''), 500),
    coalesce(o.code, p.code),
    p.bank_time,
    p.reference,
    case when p.received_at > now() then coalesce(p.bank_time, now()) else p.received_at end,
    private.classify_bank_tx_default('in', coalesce(p.content, ''), p.status = 'matched', v_st.fund_dedicated_account),
    case when p.status = 'matched' then p.id else null end,
    p.preview
  from public.payments p
  left join public.orders o on o.id = p.order_id
  where p.source in ('poll', 'webhook')
    and not exists (select 1 from public.bank_transactions bt where bt.sepay_id = p.sepay_id)
  on conflict (sepay_id) do nothing;

  -- 2. Auto-resolve existing queued no_code rows when on a dedicated account with no open/recent (<2h) ticket hold.
  if v_st.fund_dedicated_account then
    v_has_open_hold := exists (
      select 1 from public.orders
      where status = 'held'
         or (status = 'expired' and hold_expires_at > v_now - interval '2 hours')
    );
    if not v_has_open_hold then
      update public.payments set
        status = 'dismissed',
        resolved_at = now(),
        resolution_note = 'Auto-filed to project fund (no open ticket hold)'
      where status = 'queued'
        and reason = 'no_code';
    end if;
  end if;
end $$;
