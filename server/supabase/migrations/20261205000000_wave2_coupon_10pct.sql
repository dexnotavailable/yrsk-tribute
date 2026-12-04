-- Lock Wave 2 survey coupons at 10% off (20k off a 200k Standard ticket, 40k off a 400k VIP ticket),
-- bound to the account and shareable via code (max_uses = 2). Idempotent and pg-safeupdate compliant.
-- See docs/api.md.

create or replace function private.issue_coupon(p_uid uuid, p_source text, p_prefix text) returns public.coupons
language plpgsql volatile set search_path = '' as $$
declare
  v_existing public.coupons;
  v_code text;
  v_discount_pct smallint := case when p_source = 'wave2_survey' then 10 else null end;
  i int;
begin
  select * into v_existing from public.coupons where user_id = p_uid and source = p_source;
  if v_existing.code is not null then
    return v_existing;
  end if;

  for i in 1..50 loop
    v_code := p_prefix || private.random_chars('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 6);
    begin
      insert into public.coupons (code, user_id, source, discount_pct, discount_vnd, shareable, max_uses)
      values (v_code, p_uid, p_source, v_discount_pct, null, true, 2)
      on conflict (user_id, source) do nothing
      returning * into v_existing;
      if v_existing.code is not null then
        return v_existing;
      end if;
      select * into v_existing from public.coupons where user_id = p_uid and source = p_source;
      if v_existing.code is not null then
        return v_existing;
      end if;
    exception when unique_violation then
      -- Rare random code collision on coupons_pkey: retry with a new code.
      select * into v_existing from public.coupons where user_id = p_uid and source = p_source;
      if v_existing.code is not null then
        return v_existing;
      end if;
    end;
  end loop;
  raise exception 'Could not generate a free coupon code';
end $$;

revoke all on function private.issue_coupon(uuid, text, text) from public, anon, authenticated;

-- Idempotent backfill for any existing Wave 2 survey coupons minted before the 10% lock.
update public.coupons
set discount_pct = 10
where source = 'wave2_survey'
  and discount_pct is null
  and discount_vnd is null;
