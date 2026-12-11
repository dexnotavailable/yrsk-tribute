-- Expose personal friend referral codes (`/r/<code>`), inviter email label,
-- exact referral credit/block reason, and same-network flag inside
-- `public.staff_survey_summary` so clean rows, flagged noise, and CSV exports
-- stop showing referral submissions as "direct" (or hiding `/r/` behind `/p/`).
-- Retroactive across all existing `survey_responses` rows; zero table edits.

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
  ref_ranked as (
    select
      id,
      referrer_user_id,
      referred_user_id,
      survey_response_id,
      row_number() over (partition by referrer_user_id order by created_at asc, id asc)::int as rnk
    from public.survey_referrals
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
    'referrerCode', nullif(lower(btrim(coalesce(r.referrer_code, ''))), ''),
    'referrerEmail', ref_u.email,
    'referralCreditStatus', case
      when nullif(lower(btrim(coalesce(r.referrer_code, ''))), '') is null then null
      when rr_hit.id is not null and rr_hit.rnk <= 3 then 'credited'
      when rr_hit.id is not null and rr_hit.rnk > 3 then 'cap_reached'
      when r.user_id is null then 'anonymous'
      when ref_p.user_id is null then 'invalid_code'
      when ref_p.user_id = r.user_id then 'self_referral'
      when exists (
        select 1 from public.survey_referrals x
        where x.referred_user_id = r.user_id
          and x.referrer_user_id <> ref_p.user_id
      ) then 'already_referred'
      when not exists (
        select 1 from public.coupons c
        where c.user_id = ref_p.user_id
          and c.source = v_version || '_survey'
      ) then 'no_referrer_coupon'
      when r.visitor_id is not null and (
        exists (
          select 1 from public.survey_responses s
          where s.user_id = ref_p.user_id and s.visitor_id = r.visitor_id
        )
        or exists (
          select 1 from public.tracking_events te
          where te.user_id = ref_p.user_id and te.visitor_id = r.visitor_id
        )
        or exists (
          select 1 from public.referral_events re
          where re.user_id = ref_p.user_id and re.visitor_id = r.visitor_id
        )
        or exists (
          select 1 from public.survey_responses s
          where s.survey_version = r.survey_version
            and s.visitor_id = r.visitor_id
            and s.id <> r.id
            and s.user_id is not null
            and s.user_id <> r.user_id
            and (s.created_at < r.created_at or (s.created_at = r.created_at and s.id < r.id))
        )
      ) then 'same_device'
      else 'not_credited'
    end,
    'referralSameIp', (
      nullif(lower(btrim(coalesce(r.referrer_code, ''))), '') is not null
      and ref_p.user_id is not null
      and r.ip_hash is not null
      and exists (
        select 1 from public.survey_responses rs
        where rs.user_id = ref_p.user_id
          and rs.survey_version = r.survey_version
          and rs.ip_hash = r.ip_hash
      )
    ),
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
  left join dev_counts dc on dc.visitor_id = r.visitor_id
  left join public.profiles ref_p on ref_p.referral_code = nullif(lower(btrim(coalesce(r.referrer_code, ''))), '')
  left join auth.users ref_u on ref_u.id = ref_p.user_id
  left join lateral (
    select rr.id, rr.rnk
    from ref_ranked rr
    where rr.survey_response_id = r.id
       or (
         r.user_id is not null
         and ref_p.user_id is not null
         and rr.referred_user_id = r.user_id
         and rr.referrer_user_id = ref_p.user_id
       )
    order by (rr.survey_response_id = r.id) desc
    limit 1
  ) rr_hit on true;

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

revoke all on function public.staff_survey_summary(text, text) from public, anon, authenticated;
grant execute on function public.staff_survey_summary(text, text) to authenticated, service_role;
