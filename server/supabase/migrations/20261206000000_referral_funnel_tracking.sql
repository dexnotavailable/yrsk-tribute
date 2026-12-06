-- REQ-013: Staff-only /r/<code> personal referral funnel tracking, kept 100% separate from
-- /p/<code> marketing tracking_events so marketing channel numbers are never polluted.
-- Additive migration; idempotent and pg-safeupdate compliant. See docs/api.md.

-- ---------------------------------------------------------------------------------------------
-- 1. Schema & RLS

create table if not exists public.referral_events (
  id bigserial primary key,
  referrer_user_id uuid not null references auth.users (id) on delete cascade,
  referral_code text not null,
  visitor_id text not null check (length(visitor_id) between 8 and 128),
  user_id uuid references auth.users (id) on delete set null,
  event_type text not null check (event_type in ('visit', 'survey_start', 'survey_complete', 'signup')),
  created_at timestamptz not null default now()
);

create unique index if not exists referral_events_unique_visitor
  on public.referral_events (referral_code, visitor_id, event_type);
create index if not exists referral_events_referrer_type
  on public.referral_events (referrer_user_id, event_type);
create index if not exists referral_events_code_created
  on public.referral_events (referral_code, created_at desc);
create index if not exists referral_events_user
  on public.referral_events (user_id)
  where user_id is not null;

alter table public.referral_events enable row level security;
revoke all on table public.referral_events from public, anon, authenticated;
revoke all on sequence public.referral_events_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Private helpers (not callable by clients)

/** Record one unique /r/<code> funnel event per visitor (blocks self-clicks and multi-device milestone dupes). */
create or replace function private.upsert_referral_event(
  p_referral_code text,
  p_visitor_id text,
  p_uid uuid,
  p_event_type text
) returns boolean language plpgsql set search_path = '' as $$
declare
  v_code text := nullif(lower(btrim(coalesce(p_referral_code, ''))), '');
  v_referrer_uid uuid;
begin
  if v_code is null then
    return false;
  end if;

  select user_id into v_referrer_uid
  from public.profiles
  where referral_code = v_code;

  if v_referrer_uid is null or (p_uid is not null and p_uid = v_referrer_uid) then
    return false;
  end if;

  if p_uid is not null and p_event_type in ('survey_complete', 'signup') then
    if exists (
      select 1 from public.referral_events
      where referral_code = v_code and user_id = p_uid and event_type = p_event_type
    ) then
      return true;
    end if;
  end if;

  insert into public.referral_events (referrer_user_id, referral_code, visitor_id, user_id, event_type)
  values (v_referrer_uid, v_code, p_visitor_id, p_uid, p_event_type)
  on conflict (referral_code, visitor_id, event_type) do update set
    user_id = coalesce(public.referral_events.user_id, excluded.user_id);

  return true;
end $$;

/** 8-field funnel & ticket revenue metrics for one fan's /r/<code> referral link. */
create or replace function private.referral_metrics_json(p_referrer_uid uuid, p_referral_code text) returns jsonb
language sql stable set search_path = '' as $$
  with ev as (
    select
      count(*) filter (where event_type = 'visit')::int as visits,
      count(*) filter (where event_type = 'survey_start')::int as survey_starts,
      count(*) filter (where event_type = 'survey_complete' and user_id is not null)::int as survey_auth,
      count(*) filter (where event_type = 'survey_complete' and user_id is null)::int as survey_anon,
      count(*) filter (where event_type = 'signup')::int as signups
    from public.referral_events
    where referrer_user_id = p_referrer_uid
      and referral_code = p_referral_code
  ),
  sales as (
    select
      count(t.id)::int as tickets_sold,
      coalesce(sum(t.price_vnd), 0)::bigint as revenue_vnd
    from public.tickets t
    join public.orders o on o.id = t.order_id
    where t.status = 'valid'
      and o.user_id <> p_referrer_uid
      and (
        exists (
          select 1 from public.survey_referrals sr
          where sr.referrer_user_id = p_referrer_uid and sr.referred_user_id = o.user_id
        )
        or exists (
          select 1 from public.referral_events re
          where re.referrer_user_id = p_referrer_uid and re.user_id = o.user_id
        )
      )
  )
  select jsonb_build_object(
    'visits', ev.visits,
    'surveyStarts', ev.survey_starts,
    'surveyCompletedAuth', ev.survey_auth,
    'surveyCompletedAnon', ev.survey_anon,
    'signups', ev.signups,
    'conversionPct', case when ev.visits > 0
      then round(((ev.survey_auth + ev.survey_anon)::numeric * 100) / ev.visits, 1)
      else 0 end,
    'ticketsSold', sales.tickets_sold,
    'revenueVnd', sales.revenue_vnd
  )
  from ev, sales
$$;

/** Include referralMetrics on /staff/accounts summaries when the user has a referral_code. */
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
    'referralMetrics', case
      when p.referral_code is not null then private.referral_metrics_json(u.id, p.referral_code)
      else null
    end,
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
  private.upsert_referral_event(text, text, uuid, text),
  private.referral_metrics_json(uuid, text),
  private.account_summary_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Public & updated RPCs (exact existing signatures preserved)

/** Record a unique visitor funnel event for a fan's /r/<code> referral link (separate from /p/ links). */
create or replace function public.record_referral_event(
  p_code text,
  p_visitor_id text,
  p_event_type text
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_recorded boolean;
begin
  if p_event_type is null or p_event_type not in ('visit', 'survey_start', 'survey_complete', 'signup') then
    perform private.fail(400, 'bad_request', 'eventType is visit, survey_start, survey_complete or signup', '{"field": "eventType"}');
  end if;
  if length(v_visitor) < 8 or length(v_visitor) > 128 then
    perform private.fail(400, 'bad_request', 'visitorId must be 8 to 128 characters', '{"field": "visitorId"}');
  end if;

  v_recorded := private.upsert_referral_event(p_code, v_visitor, auth.uid(), p_event_type);
  return jsonb_build_object('recorded', v_recorded);
end $$;

/** Submit Survey Wave 2: also records /r/<code> referral_events alongside /p/<code> tracking_events. */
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

    if v_effective_ref is not null then
      perform private.upsert_referral_event(v_effective_ref, v_visitor, v_uid, 'survey_complete');
      perform private.upsert_referral_event(v_effective_ref, v_visitor, v_uid, 'signup');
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
  if v_ref_code is not null then
    perform private.upsert_referral_event(v_ref_code, v_visitor, null, 'survey_complete');
  end if;

  return jsonb_build_object('responseId', v_response_id, 'coupon', null, 'reward', null);
end $$;

/** Post-signup survey rescue: also links anonymous referral_events rows to auth.uid(). */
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

  if v_resp.referrer_code is not null then
    update public.referral_events
    set user_id = v_uid
    where referral_code = v_resp.referrer_code
      and visitor_id = v_visitor
      and user_id is null
      and referrer_user_id <> v_uid;
    perform private.upsert_referral_event(v_resp.referrer_code, v_visitor, v_uid, 'signup');
    perform private.upsert_referral_event(v_resp.referrer_code, v_visitor, v_uid, 'survey_complete');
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

/** Admin survey reset: also clears the user's survey_complete referral event so funnel counts stay truthful. */
create or replace function public.staff_reset_survey(
  p_user_id uuid,
  p_reason text default null,
  p_revoke_coupon boolean default true,
  p_clear_earned_referrals boolean default false,
  p_survey_version text default 'wave2'
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := now();
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_source text;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_old_referrer uuid;
  v_resp_deleted int := 0;
  v_cpn_deleted int := 0;
  v_cpn_revoked int := 0;
  v_coupon_cleared boolean := false;
  v_in_ref_deleted int := 0;
  v_out_ref_deleted int := 0;
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    perform private.fail(404, 'not_found', 'No such account');
  end if;
  if v_version !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid surveyVersion', '{"field": "surveyVersion"}');
  end if;
  v_source := v_version || '_survey';

  select referrer_user_id into v_old_referrer
  from public.survey_referrals
  where referred_user_id = p_user_id;

  delete from public.survey_responses
  where user_id = p_user_id and survey_version = v_version;
  get diagnostics v_resp_deleted = row_count;

  delete from public.referral_events
  where user_id = p_user_id and event_type = 'survey_complete';

  if coalesce(p_revoke_coupon, true) then
    delete from public.coupons
    where user_id = p_user_id and source = v_source and uses_count = 0;
    get diagnostics v_cpn_deleted = row_count;

    update public.coupons
    set status = 'revoked'
    where user_id = p_user_id
      and source = v_source
      and uses_count > 0
      and status <> 'revoked';
    get diagnostics v_cpn_revoked = row_count;

    v_coupon_cleared := (v_cpn_deleted + v_cpn_revoked) > 0;
  end if;

  delete from public.survey_referrals
  where referred_user_id = p_user_id;
  get diagnostics v_in_ref_deleted = row_count;

  if v_old_referrer is not null then
    perform private.recompute_survey_discount(v_old_referrer);
  end if;

  if coalesce(p_clear_earned_referrals, false) then
    delete from public.survey_referrals
    where referrer_user_id = p_user_id;
    get diagnostics v_out_ref_deleted = row_count;

    perform private.recompute_survey_discount(p_user_id);
  end if;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'reset_survey', p_user_id::text,
    jsonb_build_object(
      'surveyVersion', v_version,
      'responsesDeleted', v_resp_deleted,
      'couponCleared', v_coupon_cleared,
      'incomingReferralCleared', (v_in_ref_deleted > 0),
      'earnedReferralsCleared', v_out_ref_deleted,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'ok', true,
    'responsesDeleted', v_resp_deleted,
    'couponCleared', v_coupon_cleared,
    'incomingReferralCleared', (v_in_ref_deleted > 0),
    'earnedReferralsCleared', v_out_ref_deleted,
    'account', private.account_summary_json(p_user_id)
  );
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Staff-only referral leaderboard & totals ('marketing', 'admin')

/** Staff-only /r/<code> referral funnel roll-up & per-referrer leaderboard. */
create or replace function public.staff_referral_stats(p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_limit int := greatest(1, least(coalesce(p_limit, 100), 500));
  v_totals jsonb;
  v_referrers jsonb;
begin
  with ev as (
    select
      count(distinct referrer_user_id) filter (where event_type = 'visit')::int as sharers_with_clicks,
      count(*) filter (where event_type = 'visit')::int as visits,
      count(*) filter (where event_type = 'survey_start')::int as survey_starts,
      count(*) filter (where event_type = 'signup')::int as signups,
      count(*) filter (where event_type = 'survey_complete' and user_id is not null)::int as survey_auth,
      count(*) filter (where event_type = 'survey_complete' and user_id is null)::int as survey_anon
    from public.referral_events
  ),
  sales as (
    select
      count(t.id)::int as tickets_sold,
      coalesce(sum(t.price_vnd), 0)::bigint as revenue_vnd
    from public.tickets t
    join public.orders o on o.id = t.order_id
    where t.status = 'valid'
      and (
        exists (
          select 1 from public.survey_referrals sr
          where sr.referred_user_id = o.user_id and sr.referrer_user_id <> o.user_id
        )
        or exists (
          select 1 from public.referral_events re
          where re.user_id = o.user_id and re.referrer_user_id <> o.user_id
        )
      )
  )
  select jsonb_build_object(
    'activeReferrers', (select count(*)::int from public.profiles where referral_code is not null),
    'sharersWithClicks', ev.sharers_with_clicks,
    'visits', ev.visits,
    'surveyStarts', ev.survey_starts,
    'signups', ev.signups,
    'surveyCompletedAuth', ev.survey_auth,
    'surveyCompletedAnon', ev.survey_anon,
    'creditedReferrals', (select count(*)::int from public.survey_referrals),
    'conversionPct', case when ev.visits > 0
      then round(((ev.survey_auth + ev.survey_anon)::numeric * 100) / ev.visits, 1)
      else 0 end,
    'ticketsSold', sales.tickets_sold,
    'revenueVnd', sales.revenue_vnd
  )
  into v_totals
  from ev, sales;

  with ranked as (
    select
      p.user_id,
      u.email,
      p.name,
      p.referral_code,
      coalesce(c.discount_pct, 0)::int as discount_pct,
      (select count(*)::int from public.survey_referrals sr where sr.referrer_user_id = p.user_id) as credited_referrals,
      private.referral_metrics_json(p.user_id, p.referral_code) as metrics,
      greatest(
        (select max(re.created_at) from public.referral_events re where re.referrer_user_id = p.user_id),
        (select max(sr.created_at) from public.survey_referrals sr where sr.referrer_user_id = p.user_id)
      ) as last_activity_at
    from public.profiles p
    join auth.users u on u.id = p.user_id
    left join public.coupons c on c.user_id = p.user_id and c.source = 'wave2_survey'
    where p.referral_code is not null
  ),
  top_n as (
    select *
    from ranked
    order by (metrics ->> 'visits')::int desc, credited_referrals desc, last_activity_at desc nulls last, referral_code asc
    limit v_limit
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'userId', r.user_id,
      'email', r.email,
      'name', r.name,
      'referralCode', r.referral_code,
      'discountPct', r.discount_pct,
      'creditedReferrals', r.credited_referrals,
      'metrics', r.metrics,
      'lastActivityAt', r.last_activity_at
    )
    order by (r.metrics ->> 'visits')::int desc, r.credited_referrals desc, r.last_activity_at desc nulls last, r.referral_code asc
  ), '[]'::jsonb)
  into v_referrers
  from top_n r;

  return jsonb_build_object('totals', v_totals, 'referrers', v_referrers);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (revoke defaults first, then grant least privilege)

revoke all on function
  public.record_referral_event(text, text, text),
  public.submit_survey(jsonb, text, text, text, text),
  public.claim_survey_coupon(bigint, text),
  public.staff_reset_survey(uuid, text, boolean, boolean, text),
  public.staff_referral_stats(int) from public, anon, authenticated;

grant execute on function
  public.record_referral_event(text, text, text),
  public.submit_survey(jsonb, text, text, text, text) to anon, authenticated, service_role;

grant execute on function
  public.claim_survey_coupon(bigint, text),
  public.staff_reset_survey(uuid, text, boolean, boolean, text),
  public.staff_referral_stats(int) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. Idempotent backfill from existing Wave 2 survey_responses carrying referrer_code

insert into public.referral_events (referrer_user_id, referral_code, visitor_id, user_id, event_type, created_at)
select
  p.user_id,
  p.referral_code,
  sr.visitor_id,
  sr.user_id,
  'survey_complete',
  sr.created_at
from public.survey_responses sr
join public.profiles p on p.referral_code = lower(btrim(sr.referrer_code))
where sr.referrer_code is not null
  and (sr.user_id is null or sr.user_id <> p.user_id)
  and length(sr.visitor_id) between 8 and 128
on conflict (referral_code, visitor_id, event_type) do nothing;

insert into public.referral_events (referrer_user_id, referral_code, visitor_id, user_id, event_type, created_at)
select
  p.user_id,
  p.referral_code,
  sr.visitor_id,
  sr.user_id,
  'signup',
  sr.created_at
from public.survey_responses sr
join public.profiles p on p.referral_code = lower(btrim(sr.referrer_code))
where sr.referrer_code is not null
  and sr.user_id is not null
  and sr.user_id <> p.user_id
  and length(sr.visitor_id) between 8 and 128
on conflict (referral_code, visitor_id, event_type) do nothing;
