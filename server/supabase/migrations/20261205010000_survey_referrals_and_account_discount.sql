-- Phase 1 launch: account-bound Wave 2 survey discounts (no shareable coupon codes for fans) plus
-- viral survey referral boost (+5% per referred friend who completes Wave 2, up to 25% max).
-- Additive migration; idempotent and pg-safeupdate compliant. See docs/api.md.

-- ---------------------------------------------------------------------------------------------
-- 1. Schema & RLS

alter table public.profiles
  add column if not exists referral_code text;

create unique index if not exists profiles_referral_code_unique
  on public.profiles (referral_code)
  where referral_code is not null;

alter table public.survey_responses
  add column if not exists referrer_code text;

create table if not exists public.survey_referrals (
  id bigint generated always as identity primary key,
  referrer_user_id uuid not null references auth.users (id) on delete cascade,
  referred_user_id uuid not null references auth.users (id) on delete cascade unique,
  survey_response_id bigint references public.survey_responses (id) on delete set null,
  created_at timestamptz not null default now(),
  check (referrer_user_id <> referred_user_id)
);

create index if not exists survey_referrals_referrer
  on public.survey_referrals (referrer_user_id, created_at desc);
create index if not exists survey_referrals_response
  on public.survey_referrals (survey_response_id);

alter table public.survey_referrals enable row level security;
revoke all on table public.survey_referrals from public, anon, authenticated;
revoke all on sequence public.survey_referrals_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Account-bound Wave 2 coupons + referral helpers (private schema)

create or replace function private.issue_coupon(p_uid uuid, p_source text, p_prefix text) returns public.coupons
language plpgsql volatile set search_path = '' as $$
declare
  v_existing public.coupons;
  v_code text;
  v_is_w2 boolean := (p_source = 'wave2_survey');
  v_discount_pct smallint := case when v_is_w2 then 10 else null end;
  v_shareable boolean := not v_is_w2;
  v_max_uses int := case when v_is_w2 then 1 else 2 end;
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
      values (v_code, p_uid, p_source, v_discount_pct, null, v_shareable, v_max_uses)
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
      select * into v_existing from public.coupons where user_id = p_uid and source = p_source;
      if v_existing.code is not null then
        return v_existing;
      end if;
    end;
  end loop;
  raise exception 'Could not generate a free coupon code';
end $$;

-- Idempotently normalize existing unused active Wave 2 coupons to account-bound (explicit WHERE for pg-safeupdate).
update public.coupons
set shareable = false,
    max_uses = 1,
    discount_pct = greatest(coalesce(discount_pct, 10), 10)
where source = 'wave2_survey'
  and status = 'active'
  and uses_count = 0;

/** Ensure a profile row exists and holds a unique 7-char unambiguous lowercase referral code. */
create or replace function private.ensure_referral_code(p_uid uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_code text;
  v_cand text;
  i int;
begin
  insert into public.profiles (user_id, preview)
  values (p_uid, private.is_preview())
  on conflict (user_id) do nothing;

  select referral_code into v_code from public.profiles where user_id = p_uid;
  if v_code is not null then
    return v_code;
  end if;

  for i in 1..50 loop
    v_cand := private.random_chars('abcdefghjkmnpqrstuvwxyz23456789', 7);
    begin
      update public.profiles
      set referral_code = v_cand
      where user_id = p_uid and referral_code is null
      returning referral_code into v_code;
      if v_code is not null then
        return v_code;
      end if;
      select referral_code into v_code from public.profiles where user_id = p_uid;
      if v_code is not null then
        return v_code;
      end if;
    exception when unique_violation then
      continue;
    end;
  end loop;
  raise exception 'Could not generate a free referral code';
end $$;

/** Recompute a referrer's live Wave 2 discount (10% base + 5% per referred friend, capped at 25%). */
create or replace function private.recompute_survey_discount(p_referrer_uid uuid) returns int
language plpgsql volatile set search_path = '' as $$
declare
  v_count int;
  v_pct int;
begin
  select count(*)::int into v_count
  from public.survey_referrals
  where referrer_user_id = p_referrer_uid;

  v_pct := least(25, 10 + 5 * v_count);

  update public.coupons
  set discount_pct = greatest(coalesce(discount_pct, 10), v_pct)
  where user_id = p_referrer_uid
    and source = 'wave2_survey'
    and status = 'active';

  return v_pct;
end $$;

/** Credit a referral once per referred account (silently ignores self/unknown/ineligible/duplicate). */
create or replace function private.credit_survey_referral(
  p_referred_uid uuid,
  p_referrer_code text,
  p_response_id bigint
) returns boolean language plpgsql volatile set search_path = '' as $$
declare
  v_code text := nullif(lower(btrim(coalesce(p_referrer_code, ''))), '');
  v_referrer_uid uuid;
  v_ref_id bigint;
begin
  if v_code is null or p_referred_uid is null then
    return false;
  end if;

  select user_id into v_referrer_uid
  from public.profiles
  where referral_code = v_code;

  if v_referrer_uid is null or v_referrer_uid = p_referred_uid then
    return false;
  end if;

  if not exists (
    select 1 from public.coupons
    where user_id = v_referrer_uid and source = 'wave2_survey'
  ) then
    return false;
  end if;

  insert into public.survey_referrals (referrer_user_id, referred_user_id, survey_response_id)
  values (v_referrer_uid, p_referred_uid, p_response_id)
  on conflict (referred_user_id) do nothing
  returning id into v_ref_id;

  if v_ref_id is not null then
    perform private.recompute_survey_discount(v_referrer_uid);
    return true;
  end if;
  return false;
end $$;

/** Canonical Wave 2 account-bound reward & referral boost snapshot for the caller. */
create or replace function private.survey_reward_json(p_uid uuid) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  v_coupon public.coupons;
  v_ref_code text;
  v_ref_count int;
begin
  select * into v_coupon
  from public.coupons
  where user_id = p_uid and source = 'wave2_survey';

  if v_coupon.code is null then
    return jsonb_build_object(
      'completed', false,
      'discountPct', 0,
      'basePct', 10,
      'bonusPerReferralPct', 5,
      'maxPct', 25,
      'referralCount', 0,
      'maxReferrals', 3,
      'referralCode', null,
      'couponStatus', null
    );
  end if;

  v_ref_code := private.ensure_referral_code(p_uid);
  select count(*)::int into v_ref_count
  from public.survey_referrals
  where referrer_user_id = p_uid;

  return jsonb_build_object(
    'completed', true,
    'discountPct', coalesce(v_coupon.discount_pct, 10),
    'basePct', 10,
    'bonusPerReferralPct', 5,
    'maxPct', 25,
    'referralCount', v_ref_count,
    'maxReferrals', 3,
    'referralCode', v_ref_code,
    'couponStatus', v_coupon.status
  );
end $$;

/** Include referralCode and referralCount in /staff/accounts summaries. */
create or replace function private.account_summary_json(p_uid uuid) returns jsonb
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
    'referralCode', p.referral_code,
    'referralCount', (
      select count(*)::int from public.survey_referrals sr
      where sr.referrer_user_id = u.id
    ),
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

revoke all on function
  private.issue_coupon(uuid, text, text),
  private.ensure_referral_code(uuid),
  private.recompute_survey_discount(uuid),
  private.credit_survey_referral(uuid, text, bigint),
  private.survey_reward_json(uuid),
  private.account_summary_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Public & authenticated RPCs (drop old 4-arg submit_survey so PostgREST has zero ambiguity)

drop function if exists public.submit_survey(jsonb, text, text, text);

create or replace function public.submit_survey(
  p_answers jsonb,
  p_visitor_id text,
  p_link_code text default null,
  p_survey_version text default 'wave2',
  p_referrer_code text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_raw_link text := nullif(lower(btrim(coalesce(p_link_code, ''))), '');
  v_ref_code text := nullif(left(lower(btrim(coalesce(p_referrer_code, ''))), 32), '');
  v_link_code text;
  v_effective_link text;
  v_effective_ref text;
  v_response_id bigint;
  v_coupon public.coupons;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or p_answers = '{}'::jsonb or length(p_answers::text) > 32768 then
    perform private.fail(400, 'bad_request', 'answers must be a non-empty JSON object', '{"field": "answers"}');
  end if;
  if length(v_visitor) < 8 or length(v_visitor) > 128 then
    perform private.fail(400, 'bad_request', 'visitorId must be 8 to 128 characters', '{"field": "visitorId"}');
  end if;
  if v_version !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid surveyVersion', '{"field": "surveyVersion"}');
  end if;

  if v_raw_link is not null then
    select code into v_link_code from public.tracking_links where code = v_raw_link;
  end if;

  if v_uid is not null then
    insert into public.survey_responses (survey_version, user_id, visitor_id, link_code, referrer_code, answers)
    values (v_version, v_uid, v_visitor, v_link_code, v_ref_code, p_answers)
    on conflict (survey_version, user_id) where user_id is not null
    do update set
      answers = excluded.answers,
      visitor_id = excluded.visitor_id,
      link_code = coalesce(public.survey_responses.link_code, excluded.link_code),
      referrer_code = coalesce(public.survey_responses.referrer_code, excluded.referrer_code),
      updated_at = now()
    returning id, link_code, referrer_code into v_response_id, v_effective_link, v_effective_ref;

    if v_effective_link is not null then
      perform private.upsert_tracking_event(v_effective_link, v_visitor, v_uid, 'survey_complete');
      perform private.upsert_tracking_event(v_effective_link, v_visitor, v_uid, 'signup');
      perform private.touch_profile_source(v_uid, v_effective_link);
    end if;

    v_coupon := private.issue_coupon(v_uid, v_version || '_survey', private.coupon_prefix(v_version));
    if v_version = 'wave2' then
      perform private.ensure_referral_code(v_uid);
      perform private.credit_survey_referral(v_uid, v_effective_ref, v_response_id);
    end if;

    return jsonb_build_object(
      'responseId', v_response_id,
      'coupon', private.coupon_json(v_coupon),
      'reward', private.survey_reward_json(v_uid)
    );
  end if;

  insert into public.survey_responses (survey_version, user_id, visitor_id, link_code, referrer_code, answers)
  values (v_version, null, v_visitor, v_link_code, v_ref_code, p_answers)
  returning id into v_response_id;

  if v_link_code is not null then
    perform private.upsert_tracking_event(v_link_code, v_visitor, null, 'survey_complete');
  end if;

  return jsonb_build_object('responseId', v_response_id, 'coupon', null, 'reward', null);
end $$;

create or replace function public.claim_survey_coupon(p_response_id bigint, p_visitor_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_resp public.survey_responses;
  v_coupon public.coupons;
begin
  if p_response_id is null then
    perform private.fail(400, 'bad_request', 'responseId is required', '{"field": "responseId"}');
  end if;
  if length(v_visitor) < 8 or length(v_visitor) > 128 then
    perform private.fail(400, 'bad_request', 'visitorId must be 8 to 128 characters', '{"field": "visitorId"}');
  end if;

  select * into v_resp from public.survey_responses where id = p_response_id and visitor_id = v_visitor;
  if v_resp.id is null then
    perform private.fail(404, 'not_found', 'No matching survey response');
  end if;
  if v_resp.user_id is not null and v_resp.user_id <> v_uid then
    perform private.fail(403, 'not_allowed', 'That survey response belongs to another account');
  end if;

  if v_resp.user_id is null then
    begin
      update public.survey_responses
      set user_id = v_uid, updated_at = now()
      where id = v_resp.id and user_id is null;
    exception when unique_violation then
      null;
    end;
  end if;

  if v_resp.link_code is not null then
    update public.tracking_events
    set user_id = v_uid
    where link_code = v_resp.link_code and visitor_id = v_visitor and user_id is null;
    perform private.upsert_tracking_event(v_resp.link_code, v_visitor, v_uid, 'signup');
    perform private.touch_profile_source(v_uid, v_resp.link_code);
  end if;

  v_coupon := private.issue_coupon(v_uid, v_resp.survey_version || '_survey', private.coupon_prefix(v_resp.survey_version));
  if v_resp.survey_version = 'wave2' then
    perform private.ensure_referral_code(v_uid);
    perform private.credit_survey_referral(v_uid, v_resp.referrer_code, p_response_id);
  end if;

  return jsonb_build_object(
    'responseId', p_response_id,
    'coupon', private.coupon_json(v_coupon),
    'reward', private.survey_reward_json(v_uid)
  );
end $$;

/** Read the logged-in user's account-bound Wave 2 discount & viral referral progress. */
create or replace function public.my_survey_reward() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  return private.survey_reward_json(v_uid);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants (revoke Supabase defaults first, then grant least privilege)

revoke all on function
  public.submit_survey(jsonb, text, text, text, text),
  public.claim_survey_coupon(bigint, text),
  public.my_survey_reward() from public, anon, authenticated;

grant execute on function
  public.submit_survey(jsonb, text, text, text, text) to anon, authenticated, service_role;

grant execute on function
  public.claim_survey_coupon(bigint, text),
  public.my_survey_reward() to authenticated, service_role;
