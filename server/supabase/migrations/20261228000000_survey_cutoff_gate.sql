-- Wave 2 survey closing gate (`survey_ends_at`, default 2027-01-07 23:59:59+07).
-- Blocks new `wave2` submissions and post-cutoff anonymous coupon claims once real wall-clock `now()`
-- passes `public.settings.survey_ends_at` (independent of ticketing `preview_mode` clock), while keeping
-- existing coupons readable via `my_survey_reward()` and exposing `surveyEndsAt` / `surveyClosed` on `public.server_time()`.

alter table public.settings
  add column if not exists survey_ends_at timestamptz default timestamptz '2027-01-07T23:59:59+07:00';

update public.settings
set survey_ends_at = timestamptz '2027-01-07T23:59:59+07:00'
where id = (select id from public.settings limit 1)
  and survey_ends_at is null;

create or replace function public.server_time() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamptz := private.app_now();
  v_st public.settings;
begin
  select * into v_st from public.settings limit 1;
  return jsonb_build_object(
    'now', v_now,
    'preview', coalesce(v_st.preview_mode, false),
    'surveyEndsAt', v_st.survey_ends_at,
    'surveyClosed', (v_st.survey_ends_at is not null and now() > v_st.survey_ends_at)
  );
end $$;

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
  v_ends_at timestamptz;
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

  if v_version = 'wave2' then
    select survey_ends_at into v_ends_at from public.settings limit 1;
    if v_ends_at is not null and now() > v_ends_at then
      perform private.fail(410, 'survey_closed', 'Wave 2 survey has closed', jsonb_build_object('surveyEndsAt', v_ends_at));
    end if;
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

create or replace function public.claim_survey_coupon(p_response_id bigint, p_visitor_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_ends_at timestamptz;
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

  if v_resp.survey_version = 'wave2' then
    select survey_ends_at into v_ends_at from public.settings limit 1;
    if v_ends_at is not null and now() > v_ends_at then
      if not exists (
        select 1 from public.coupons
        where user_id = v_uid and source = 'wave2_survey'
      ) then
        perform private.fail(410, 'survey_closed', 'Wave 2 survey has closed', jsonb_build_object('surveyEndsAt', v_ends_at));
      end if;
    end if;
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

revoke all on function public.server_time(),
  public.submit_survey(jsonb, text, text, text, text, jsonb),
  public.claim_survey_coupon(bigint, text) from public, anon, authenticated;

grant execute on function public.server_time(),
  public.submit_survey(jsonb, text, text, text, text, jsonb) to anon, authenticated, service_role;

grant execute on function public.claim_survey_coupon(bigint, text) to authenticated, service_role;
