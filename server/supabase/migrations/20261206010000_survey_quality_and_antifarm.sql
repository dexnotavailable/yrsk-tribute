-- REQ-015: Survey Wave 2 timing telemetry, noise/quality filtering, staff override,
-- and same-device referral self-farming prevention.
-- Additive migration; idempotent and pg-safeupdate compliant. See docs/api.md.

-- ---------------------------------------------------------------------------------------------
-- 1. Additive columns & indexes on public.survey_responses

alter table public.survey_responses
  add column if not exists duration_ms integer check (duration_ms is null or duration_ms between 0 and 7200000),
  add column if not exists question_timings jsonb check (question_timings is null or (jsonb_typeof(question_timings) = 'object' and length(question_timings::text) <= 4096)),
  add column if not exists fast_question_count smallint not null default 0 check (fast_question_count between 0 and 100),
  add column if not exists nudge_shown_count smallint not null default 0 check (nudge_shown_count between 0 and 100),
  add column if not exists ip_hash text,
  add column if not exists quality_flags text[] not null default '{}',
  add column if not exists quality_status text not null default 'clean' check (quality_status in ('clean', 'flagged')),
  add column if not exists quality_override text check (quality_override is null or quality_override in ('clean', 'flagged')),
  add column if not exists quality_override_by uuid references auth.users (id) on delete set null,
  add column if not exists quality_override_at timestamptz;

create index if not exists survey_responses_visitor_version
  on public.survey_responses (survey_version, visitor_id, created_at asc, id asc);
create index if not exists survey_responses_ip_hash_version
  on public.survey_responses (survey_version, ip_hash, created_at asc, id asc)
  where ip_hash is not null;
create index if not exists survey_responses_quality_version
  on public.survey_responses (survey_version, quality_status, created_at desc, id desc);

-- ---------------------------------------------------------------------------------------------
-- 2. Private helpers (not callable by clients)

/** Salted SHA-256 hash of the caller's IP from PostgREST request.headers; never stores raw IPs. */
create or replace function private.client_ip_hash() returns text
language plpgsql stable set search_path = '' as $$
declare
  v_raw text;
  v_hdrs jsonb;
  v_ip text;
begin
  v_raw := nullif(btrim(coalesce(current_setting('request.headers', true), '')), '');
  if v_raw is null then
    return null;
  end if;

  select jsonb_object_agg(lower(k), v)
  into v_hdrs
  from jsonb_each_text(v_raw::jsonb) as e(k, v);

  if v_hdrs is null then
    return null;
  end if;

  v_ip := coalesce(
    nullif(btrim(coalesce(v_hdrs ->> 'cf-connecting-ip', '')), ''),
    nullif(btrim(coalesce(v_hdrs ->> 'x-real-ip', '')), ''),
    nullif(btrim(split_part(coalesce(v_hdrs ->> 'x-forwarded-for', ''), ',', 1)), '')
  );

  if v_ip is null then
    return null;
  end if;

  return encode(extensions.digest(lower(v_ip) || ':yrsk-w2-ip-v1', 'sha256'), 'hex');
exception when others then
  return null;
end $$;

/** Evaluate deterministic survey quality flags in canonical order. */
create or replace function private.evaluate_survey_quality(
  p_version text,
  p_response_id bigint,
  p_created_at timestamptz,
  p_visitor_id text,
  p_user_id uuid,
  p_ip_hash text,
  p_answers jsonb,
  p_duration_ms integer,
  p_question_timings jsonb,
  p_fast_count int
) returns text[] language plpgsql stable set search_path = '' as $$
declare
  v_flags text[] := '{}'::text[];
  v_ans jsonb := coalesce(p_answers, '{}'::jsonb);
  v_is_remote boolean := (coalesce(v_ans ->> 'location', '') = 'remote');
  v_min_total_ms int;
  v_timed_choice int := 0;
  v_fast_choice int := 0;
  v_qkey text;
  v_qfloor int;
  v_qval jsonb;
  v_qms numeric;
  v_date_len int := 0;
  v_merch_len int := 0;
  v_acts_len int := 0;
  v_tkey text;
  v_txt text;
  v_gibberish boolean := false;
  v_earlier_ip int := 0;
begin
  -- 1. duplicate_device: another earlier response on the same visitor_id (excluding self-upgrade)
  if p_visitor_id is not null and exists (
    select 1 from public.survey_responses sr
    where sr.survey_version = p_version
      and sr.visitor_id = p_visitor_id
      and sr.id <> p_response_id
      and (sr.created_at < p_created_at or (sr.created_at = p_created_at and sr.id < p_response_id))
      and (p_user_id is null or sr.user_id is null or sr.user_id <> p_user_id)
  ) then
    v_flags := array_append(v_flags, 'duplicate_device');
  end if;

  -- 2. too_fast: total duration below floor, >=60% of >=4 timed choice questions below floor, or >=4 client fastCount
  if p_duration_ms is not null then
    v_min_total_ms := case when v_is_remote then 6000 else 10000 end;

    if p_question_timings is not null and jsonb_typeof(p_question_timings) = 'object' then
      for v_qkey, v_qfloor in
        select k, f from (values
          ('location', 1200),
          ('hanoi_area', 1200),
          ('remote_note', 1200),
          ('group_size', 1200),
          ('price_comfort', 1200),
          ('venue_vibe', 1600),
          ('date_fit', 1600),
          ('gift_bundle_budget', 1600),
          ('merch_interest', 1600),
          ('other_acts', 1600)
        ) as floors(k, f)
      loop
        v_qval := p_question_timings -> v_qkey;
        if v_qval is not null and jsonb_typeof(v_qval) = 'number' then
          v_qms := (v_qval::text)::numeric;
          if v_qms >= 0 then
            v_timed_choice := v_timed_choice + 1;
            if v_qms < v_qfloor then
              v_fast_choice := v_fast_choice + 1;
            end if;
          end if;
        end if;
      end loop;
    end if;

    if p_duration_ms < v_min_total_ms
       or (v_timed_choice >= 4 and v_fast_choice * 100 >= v_timed_choice * 60)
       or (v_timed_choice = 0 and coalesce(p_fast_count, 0) >= 4)
    then
      v_flags := array_append(v_flags, 'too_fast');
    end if;
  end if;

  -- 3. all_options_mash: every multi-select option checked
  if jsonb_typeof(v_ans -> 'date_fit') = 'array' then
    v_date_len := jsonb_array_length(v_ans -> 'date_fit');
  end if;
  if jsonb_typeof(v_ans -> 'merch_interest') = 'array' then
    v_merch_len := jsonb_array_length(v_ans -> 'merch_interest');
  end if;
  if jsonb_typeof(v_ans -> 'other_acts') = 'array' then
    v_acts_len := jsonb_array_length(v_ans -> 'other_acts');
  end if;

  if (not v_is_remote and v_date_len >= 4 and v_merch_len >= 5 and v_acts_len >= 4)
     or (v_is_remote and v_merch_len >= 5 and v_acts_len >= 4 and p_duration_ms is not null and p_duration_ms < 15000)
  then
    v_flags := array_append(v_flags, 'all_options_mash');
  end if;

  -- 4. straight_line: all first-slot or all last-slot picks only when completed quickly (<22s)
  if p_duration_ms is not null and p_duration_ms < 22000 then
    if (
      -- Hanoi all first-slot
      v_ans ->> 'location' = 'hanoi'
      and v_ans ->> 'hanoi_area' = 'tay_ho'
      and v_ans ->> 'venue_vibe' = 'seated_theater'
      and v_ans ->> 'group_size' = 'solo'
      and v_ans ->> 'price_comfort' = '150k_200k'
      and v_ans ->> 'gift_bundle_budget' = 'standard_only'
    ) or (
      -- Hanoi all last-slot
      v_ans ->> 'location' in ('unsure', 'remote')
      and v_ans ->> 'hanoi_area' = 'other'
      and v_ans ->> 'venue_vibe' = 'either'
      and v_ans ->> 'group_size' = 'big_group'
      and v_ans ->> 'price_comfort' = 'any_price'
      and v_ans ->> 'gift_bundle_budget' = 'depends'
    ) or (
      -- Remote all first-slot
      v_ans ->> 'location' = 'remote'
      and v_ans ->> 'remote_note' = 'recording'
      and v_ans ->> 'venue_vibe' = 'seated_theater'
      and v_ans ->> 'price_comfort' = '150k_200k'
      and v_ans ->> 'gift_bundle_budget' = 'standard_only'
    ) or (
      -- Remote all last-slot
      v_ans ->> 'location' = 'remote'
      and v_ans ->> 'remote_note' = 'cheering'
      and v_ans ->> 'venue_vibe' = 'either'
      and v_ans ->> 'price_comfort' = 'any_price'
      and v_ans ->> 'gift_bundle_budget' = 'depends'
    ) then
      v_flags := array_append(v_flags, 'straight_line');
    end if;
  end if;

  -- 5. budget_mismatch: lowest ticket tier paired with highest gift bundle tier
  if v_ans ->> 'price_comfort' = '150k_200k'
     and v_ans ->> 'gift_bundle_budget' = '1200k_1500k'
  then
    v_flags := array_append(v_flags, 'budget_mismatch');
  end if;

  -- 6. gibberish_text: keyboard mash / repeated char / pure ASCII digits-symbols (safe for Vietnamese & Japanese UTF-8)
  foreach v_tkey in array array['staff_note', 'hanoi_area_other', 'other_acts_other'] loop
    if jsonb_typeof(v_ans -> v_tkey) = 'string' then
      v_txt := btrim(v_ans ->> v_tkey);
      if length(v_txt) >= 4 then
        if v_txt ~ '^(.)\1{3,}$'
           or v_txt ~ '^[0-9\s!-/:-@\[-`{-~]{6,}$'
           or v_txt ~* '(asdf|qwer|zxcv|hjkl|jklm|uiop){2,}'
           or v_txt ~ '[bcdfghjklmnpqrstvwxzBCDFGHJKLMNPQRSTVWXZ]{8,}'
        then
          v_gibberish := true;
          exit;
        end if;
      end if;
    end if;
  end loop;

  if v_gibberish then
    v_flags := array_append(v_flags, 'gibberish_text');
  end if;

  -- 7. ip_burst: evaluated last so 2nd-from-same-IP also checks any earlier flags
  if p_ip_hash is not null then
    select count(*)::int into v_earlier_ip
    from public.survey_responses sr
    where sr.survey_version = p_version
      and sr.ip_hash = p_ip_hash
      and sr.id <> p_response_id
      and (sr.created_at < p_created_at or (sr.created_at = p_created_at and sr.id < p_response_id));

    if v_earlier_ip >= 2
       or (v_earlier_ip = 1 and (cardinality(v_flags) > 0 or (p_duration_ms is not null and p_duration_ms < 18000)))
    then
      v_flags := array_append(v_flags, 'ip_burst');
    end if;
  end if;

  return v_flags;
end $$;

/** Credit a referral once per referred account; blocks self/unknown/ineligible/duplicate AND same-device farming. */
create or replace function private.credit_survey_referral(
  p_referred_uid uuid,
  p_referrer_code text,
  p_response_id bigint
) returns boolean language plpgsql volatile set search_path = '' as $$
declare
  v_code text := nullif(lower(btrim(coalesce(p_referrer_code, ''))), '');
  v_referrer_uid uuid;
  v_visitor_id text;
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

  if p_response_id is not null then
    select visitor_id into v_visitor_id
    from public.survey_responses
    where id = p_response_id;
  end if;

  if v_visitor_id is not null then
    -- Block self-farming from any device/browser used by the referrer
    if exists (
      select 1 from public.survey_responses
      where user_id = v_referrer_uid and visitor_id = v_visitor_id
    ) or exists (
      select 1 from public.tracking_events
      where user_id = v_referrer_uid and visitor_id = v_visitor_id
    ) or exists (
      select 1 from public.referral_events
      where user_id = v_referrer_uid and visitor_id = v_visitor_id
    ) then
      return false;
    end if;

    -- Block a 2nd signed-in account farming referrals from the same device
    -- (preserves anonymous-to-login rescue on the same p_response_id via sr.id <> p_response_id)
    if exists (
      select 1 from public.survey_responses sr
      where sr.survey_version = 'wave2'
        and sr.visitor_id = v_visitor_id
        and sr.id <> p_response_id
        and sr.user_id is not null
        and sr.user_id <> p_referred_uid
    ) then
      return false;
    end if;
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

revoke all on function
  private.client_ip_hash(),
  private.evaluate_survey_quality(text, bigint, timestamptz, text, uuid, text, jsonb, integer, jsonb, int),
  private.credit_survey_referral(uuid, text, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Public RPCs: submit_survey (with optional p_telemetry) & claim_survey_coupon

drop function if exists public.submit_survey(jsonb, text, text, text, text);

/** Submit Survey Wave 2 with optional client timing telemetry, quality flagging, and anti-farming referral credit. */
create or replace function public.submit_survey(
  p_answers jsonb,
  p_visitor_id text,
  p_link_code text default null,
  p_survey_version text default 'wave2',
  p_referrer_code text default null,
  p_telemetry jsonb default null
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
  v_created_at timestamptz;
  v_duration_ms integer := null;
  v_question_timings jsonb := null;
  v_fast_count smallint := 0;
  v_nudge_count smallint := 0;
  v_ip_hash text := private.client_ip_hash();
  v_stored_duration integer;
  v_stored_timings jsonb;
  v_stored_fast smallint;
  v_stored_ip_hash text;
  v_flags text[];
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

  if p_telemetry is not null then
    if jsonb_typeof(p_telemetry) <> 'object' then
      perform private.fail(400, 'bad_request', 'telemetry must be a JSON object', '{"field": "telemetry"}');
    end if;

    if jsonb_typeof(p_telemetry -> 'durationMs') = 'number' then
      v_duration_ms := least(7200000::numeric, greatest(0::numeric, round((p_telemetry ->> 'durationMs')::numeric)))::integer;
    end if;

    if jsonb_typeof(p_telemetry -> 'questionMs') = 'object' then
      select jsonb_object_agg(
        k,
        to_jsonb(least(7200000::numeric, greatest(0::numeric, round((val::text)::numeric)))::integer)
      )
      into v_question_timings
      from jsonb_each(p_telemetry -> 'questionMs') as e(k, val)
      where length(k) between 1 and 64
        and jsonb_typeof(val) = 'number';

      if v_question_timings is not null and length(v_question_timings::text) > 4096 then
        v_question_timings := null;
      end if;
    end if;

    if jsonb_typeof(p_telemetry -> 'fastCount') = 'number' then
      v_fast_count := least(100::numeric, greatest(0::numeric, round((p_telemetry ->> 'fastCount')::numeric)))::smallint;
    end if;

    if jsonb_typeof(p_telemetry -> 'nudgeShownCount') = 'number' then
      v_nudge_count := least(100::numeric, greatest(0::numeric, round((p_telemetry ->> 'nudgeShownCount')::numeric)))::smallint;
    end if;
  end if;

  if v_raw_link is not null then
    select code into v_link_code from public.tracking_links where code = v_raw_link;
  end if;

  if v_uid is not null then
    insert into public.survey_responses (
      survey_version, user_id, visitor_id, link_code, referrer_code, answers,
      duration_ms, question_timings, fast_question_count, nudge_shown_count, ip_hash
    )
    values (
      v_version, v_uid, v_visitor, v_link_code, v_ref_code, p_answers,
      v_duration_ms, v_question_timings, v_fast_count, v_nudge_count, v_ip_hash
    )
    on conflict (survey_version, user_id) where user_id is not null
    do update set
      answers = excluded.answers,
      visitor_id = excluded.visitor_id,
      link_code = coalesce(public.survey_responses.link_code, excluded.link_code),
      referrer_code = coalesce(public.survey_responses.referrer_code, excluded.referrer_code),
      duration_ms = coalesce(excluded.duration_ms, public.survey_responses.duration_ms),
      question_timings = coalesce(excluded.question_timings, public.survey_responses.question_timings),
      fast_question_count = case when p_telemetry is not null then excluded.fast_question_count else public.survey_responses.fast_question_count end,
      nudge_shown_count = case when p_telemetry is not null then excluded.nudge_shown_count else public.survey_responses.nudge_shown_count end,
      ip_hash = coalesce(excluded.ip_hash, public.survey_responses.ip_hash),
      updated_at = now()
    returning id, created_at, link_code, referrer_code, duration_ms, question_timings, fast_question_count, ip_hash
    into v_response_id, v_created_at, v_effective_link, v_effective_ref, v_stored_duration, v_stored_timings, v_stored_fast, v_stored_ip_hash;

    v_flags := private.evaluate_survey_quality(
      v_version, v_response_id, v_created_at, v_visitor, v_uid,
      v_stored_ip_hash, p_answers, v_stored_duration, v_stored_timings, v_stored_fast
    );

    update public.survey_responses
    set quality_flags = v_flags,
        quality_status = case when cardinality(v_flags) > 0 then 'flagged' else 'clean' end
    where id = v_response_id;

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

  insert into public.survey_responses (
    survey_version, user_id, visitor_id, link_code, referrer_code, answers,
    duration_ms, question_timings, fast_question_count, nudge_shown_count, ip_hash
  )
  values (
    v_version, null, v_visitor, v_link_code, v_ref_code, p_answers,
    v_duration_ms, v_question_timings, v_fast_count, v_nudge_count, v_ip_hash
  )
  returning id, created_at into v_response_id, v_created_at;

  v_flags := private.evaluate_survey_quality(
    v_version, v_response_id, v_created_at, v_visitor, null,
    v_ip_hash, p_answers, v_duration_ms, v_question_timings, v_fast_count
  );

  update public.survey_responses
  set quality_flags = v_flags,
      quality_status = case when cardinality(v_flags) > 0 then 'flagged' else 'clean' end
  where id = v_response_id;

  if v_link_code is not null then
    perform private.upsert_tracking_event(v_link_code, v_visitor, null, 'survey_complete');
  end if;
  if v_ref_code is not null then
    perform private.upsert_referral_event(v_ref_code, v_visitor, null, 'survey_complete');
  end if;

  return jsonb_build_object('responseId', v_response_id, 'coupon', null, 'reward', null);
end $$;

/** Post-signup survey rescue: re-evaluates quality (preserving staff override) and runs anti-farming referral check. */
create or replace function public.claim_survey_coupon(p_response_id bigint, p_visitor_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_resp public.survey_responses;
  v_flags text[];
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

  select * into v_resp from public.survey_responses where id = p_response_id;

  v_flags := private.evaluate_survey_quality(
    v_resp.survey_version, v_resp.id, v_resp.created_at, v_resp.visitor_id, v_resp.user_id,
    v_resp.ip_hash, v_resp.answers, v_resp.duration_ms, v_resp.question_timings, v_resp.fast_question_count
  );

  update public.survey_responses
  set quality_flags = v_flags,
      quality_status = case when cardinality(v_flags) > 0 then 'flagged' else 'clean' end
  where id = v_resp.id;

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

-- ---------------------------------------------------------------------------------------------
-- 4. Staff RPCs: staff_survey_summary (quality filter) & staff_set_survey_quality

drop function if exists public.staff_survey_summary(text);

/** Survey Wave 2 roll-up for marketing and admin staff with clean/all/flagged quality filtering. */
create or replace function public.staff_survey_summary(
  p_survey_version text default 'wave2',
  p_quality text default 'clean'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_quality text := coalesce(nullif(lower(btrim(coalesce(p_quality, ''))), ''), 'clean');
  v_total int;
  v_auth int;
  v_anon int;
  v_coupons int;
  v_quality_counts jsonb;
  v_by_day jsonb;
  v_recent jsonb;
begin
  if v_version !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid surveyVersion', '{"field": "surveyVersion"}');
  end if;
  if v_quality not in ('clean', 'all', 'flagged') then
    perform private.fail(400, 'bad_request', 'quality must be clean, all, or flagged', '{"field": "quality"}');
  end if;

  select jsonb_build_object(
    'total', count(*)::int,
    'clean', count(*) filter (where coalesce(quality_override, quality_status) = 'clean')::int,
    'flagged', count(*) filter (where coalesce(quality_override, quality_status) = 'flagged')::int,
    'byFlag', jsonb_build_object(
      'duplicate_device', count(*) filter (where 'duplicate_device' = any(quality_flags))::int,
      'ip_burst', count(*) filter (where 'ip_burst' = any(quality_flags))::int,
      'too_fast', count(*) filter (where 'too_fast' = any(quality_flags))::int,
      'all_options_mash', count(*) filter (where 'all_options_mash' = any(quality_flags))::int,
      'straight_line', count(*) filter (where 'straight_line' = any(quality_flags))::int,
      'budget_mismatch', count(*) filter (where 'budget_mismatch' = any(quality_flags))::int,
      'gibberish_text', count(*) filter (where 'gibberish_text' = any(quality_flags))::int
    )
  )
  into v_quality_counts
  from public.survey_responses
  where survey_version = v_version;

  select
    count(*)::int,
    count(*) filter (where user_id is not null)::int,
    count(*) filter (where user_id is null)::int
  into v_total, v_auth, v_anon
  from public.survey_responses
  where survey_version = v_version
    and (v_quality = 'all' or coalesce(quality_override, quality_status) = v_quality);

  select count(*)::int into v_coupons
  from public.coupons
  where source = v_version || '_survey';

  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'auth', auth_n, 'anon', anon_n) order by d), '[]'::jsonb)
  into v_by_day
  from (
    select
      to_char(created_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as d,
      count(*) filter (where user_id is not null)::int as auth_n,
      count(*) filter (where user_id is null)::int as anon_n
    from public.survey_responses
    where survey_version = v_version
      and (v_quality = 'all' or coalesce(quality_override, quality_status) = v_quality)
    group by 1
  ) x;

  with all_v as (
    select *
    from public.survey_responses
    where survey_version = v_version
  ),
  ip_counts as (
    select ip_hash, count(*)::int as cnt
    from all_v
    where ip_hash is not null
    group by ip_hash
  ),
  dev_counts as (
    select visitor_id, count(*)::int as cnt
    from all_v
    group by visitor_id
  ),
  filtered as (
    select *
    from all_v
    where v_quality = 'all' or coalesce(quality_override, quality_status) = v_quality
    order by created_at desc, id desc
    limit 500
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'signedUp', (r.user_id is not null),
    'linkCode', r.link_code,
    'answers', r.answers,
    'createdAt', r.created_at,
    'durationMs', r.duration_ms,
    'fastQuestionCount', r.fast_question_count,
    'nudgeShownCount', r.nudge_shown_count,
    'qualityStatus', coalesce(r.quality_override, r.quality_status),
    'qualityAutoStatus', r.quality_status,
    'qualityOverride', r.quality_override,
    'qualityFlags', to_jsonb(coalesce(r.quality_flags, '{}'::text[])),
    'ipClusterCount', coalesce(ic.cnt, 0),
    'deviceResponseCount', coalesce(dc.cnt, 0)
  ) order by r.created_at desc, r.id desc), '[]'::jsonb)
  into v_recent
  from filtered r
  left join ip_counts ic on ic.ip_hash = r.ip_hash
  left join dev_counts dc on dc.visitor_id = r.visitor_id;

  return jsonb_build_object(
    'version', v_version,
    'qualityFilter', v_quality,
    'qualityCounts', v_quality_counts,
    'totalResponses', v_total,
    'signedUpResponses', v_auth,
    'anonymousResponses', v_anon,
    'couponsIssued', v_coupons,
    'byDay', v_by_day,
    'recent', v_recent
  );
end $$;

/** Staff override for a single survey response's effective quality ('clean', 'flagged', or null to revert to auto). */
create or replace function public.staff_set_survey_quality(
  p_response_id bigint,
  p_override text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_override text := nullif(lower(btrim(coalesce(p_override, ''))), '');
  v_row public.survey_responses;
begin
  if p_response_id is null then
    perform private.fail(400, 'bad_request', 'responseId is required', '{"field": "responseId"}');
  end if;
  if v_override is not null and v_override not in ('clean', 'flagged') then
    perform private.fail(400, 'bad_request', 'override must be clean, flagged, or null', '{"field": "override"}');
  end if;

  update public.survey_responses
  set quality_override = v_override,
      quality_override_by = case when v_override is null then null else v_uid end,
      quality_override_at = case when v_override is null then null else now() end
  where id = p_response_id
  returning * into v_row;

  if v_row.id is null then
    perform private.fail(404, 'not_found', 'No such survey response');
  end if;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    now(), v_uid, 'set_survey_quality', p_response_id::text,
    jsonb_build_object('override', v_override, 'autoStatus', v_row.quality_status)
  );

  return jsonb_build_object(
    'id', v_row.id,
    'qualityStatus', coalesce(v_row.quality_override, v_row.quality_status),
    'qualityAutoStatus', v_row.quality_status,
    'qualityOverride', v_row.quality_override,
    'qualityFlags', to_jsonb(coalesce(v_row.quality_flags, '{}'::text[]))
  );
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (revoke defaults first, then grant least privilege)

revoke all on function
  public.submit_survey(jsonb, text, text, text, text, jsonb),
  public.claim_survey_coupon(bigint, text),
  public.staff_survey_summary(text, text),
  public.staff_set_survey_quality(bigint, text) from public, anon, authenticated;

grant execute on function
  public.submit_survey(jsonb, text, text, text, text, jsonb) to anon, authenticated, service_role;

grant execute on function
  public.claim_survey_coupon(bigint, text),
  public.staff_survey_summary(text, text),
  public.staff_set_survey_quality(bigint, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. Idempotent retroactive quality evaluation for any pre-existing survey_responses rows

do $$
declare
  r public.survey_responses;
  v_flags text[];
begin
  for r in
    select * from public.survey_responses
    order by created_at asc, id asc
  loop
    v_flags := private.evaluate_survey_quality(
      r.survey_version, r.id, r.created_at, r.visitor_id, r.user_id,
      r.ip_hash, r.answers, r.duration_ms, r.question_timings, r.fast_question_count
    );
    update public.survey_responses
    set quality_flags = v_flags,
        quality_status = case when cardinality(v_flags) > 0 then 'flagged' else 'clean' end
    where id = r.id;
  end loop;
end $$;
