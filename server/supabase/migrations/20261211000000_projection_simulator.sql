-- Projection simulator backend (/staff/projection):
--   * public.projection_configs  (shared staff-only draft pricing/budget/merch/campaign baseline; admin writes)
--   * public.projection_snapshots (shared forecast checkpoints for predicted-vs-actual accuracy tracking)
--   * public.staff_projection_inputs() (uncapped zero-PII aggregates, speed-weighted survey distributions,
--     exact referral clean_distinct_ip inclusion-exclusion, and k >= 5 primary + secondary small-cell suppression
--     on survey-to-order cross-tabs)
-- Strictly additive migration; zero edits to existing live tables. pg-safeupdate compliant.

-- ---------------------------------------------------------------------------------------------
-- 1. Tables & RLS (direct client access completely revoked; all access via guarded RPCs)

create table if not exists public.projection_configs (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  config jsonb not null check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 65536),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_by_label text check (updated_by_label is null or length(updated_by_label) <= 40)
);

create index if not exists projection_configs_updated_by
  on public.projection_configs (updated_by)
  where updated_by is not null;

create table if not exists public.projection_snapshots (
  id bigserial primary key,
  label text not null check (length(btrim(label)) between 1 and 80),
  scenario text not null check (scenario in ('worst', 'likely', 'hyper')),
  prior_preset text not null check (prior_preset in ('blended', 'opus_conservative', 'gemini_active')),
  seed bigint not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 65536),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_by_label text check (created_by_label is null or length(created_by_label) <= 40)
);

create index if not exists projection_snapshots_created
  on public.projection_snapshots (created_at desc, id desc);
create index if not exists projection_snapshots_creator_created
  on public.projection_snapshots (created_by, created_at desc)
  where created_by is not null;

alter table public.projection_configs enable row level security;
alter table public.projection_snapshots enable row level security;
revoke all on table public.projection_configs from public, anon, authenticated;
revoke all on table public.projection_snapshots from public, anon, authenticated;
revoke all on sequence public.projection_snapshots_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Private helpers (zero PII, deterministic speed weighting & k >= 5 suppression)

create or replace function private.staff_safe_label(p_uid uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  v_name text;
  v_role text;
begin
  select nullif(btrim(name), '') into v_name from public.profiles where user_id = p_uid;
  if v_name is not null and position('@' in v_name) = 0 then
    return left(v_name, 40);
  end if;
  select role into v_role from public.staff where user_id = p_uid;
  return coalesce(v_role, 'staff');
end $$;

/** Smooth [0, 1] reliability weight matching the Wave 2 standup telemetry rubric. */
create or replace function private.survey_trust_weight(
  p_is_remote boolean,
  p_duration_ms integer,
  p_timings jsonb,
  p_flags text[],
  p_override text
) returns numeric language plpgsql immutable set search_path = '' as $$
declare
  v_flags text[] := coalesce(p_flags, '{}'::text[]);
  v_timed int := 0;
  v_fast int := 0;
  v_raw_sum numeric := 0;
  v_cap_sum numeric := 0;
  v_k text;
  v_fl int;
  v_v jsonb;
  v_ms numeric;
  v_act_s numeric;
  v_wd numeric;
  v_wp numeric := 1.0;
  v_wq numeric := 1.0;
begin
  if 'duplicate_device' = any(v_flags)
     or 'gibberish_text' = any(v_flags)
     or p_override = 'flagged'
  then
    return 0;
  end if;

  if p_timings is not null and jsonb_typeof(p_timings) = 'object' then
    for v_k, v_v in select key, value from jsonb_each(p_timings) loop
      if jsonb_typeof(v_v) = 'number' then
        v_ms := (v_v::text)::numeric;
        if v_ms >= 0 then
          v_raw_sum := v_raw_sum + v_ms;
          v_cap_sum := v_cap_sum + least(v_ms, 60000);
          v_fl := case v_k
            when 'location' then 1200
            when 'hanoi_area' then 1200
            when 'remote_note' then 1200
            when 'time_slot' then 1200
            when 'group_size' then 1200
            when 'price_comfort' then 1200
            when 'purchase_intent' then 1200
            when 'venue_vibe' then 1600
            when 'date_fit' then 1600
            when 'gift_bundle_budget' then 1600
            when 'merch_interest' then 1600
            when 'other_acts' then 1600
            else 0
          end;
          if v_fl > 0 then
            v_timed := v_timed + 1;
            if v_ms < v_fl then
              v_fast := v_fast + 1;
            end if;
          end if;
        end if;
      end if;
    end loop;
  end if;

  if v_raw_sum > 0 then
    v_act_s := v_cap_sum / 1000.0;
  elsif p_duration_ms is not null then
    v_act_s := least(p_duration_ms, 180000) / 1000.0;
  else
    v_act_s := case when p_is_remote then 15.0 else 35.0 end;
  end if;

  if p_is_remote then
    v_wd := case
      when v_act_s <= 3 then 0.10
      when v_act_s < 8 then 0.10 + 0.40 * ((v_act_s - 3) / 5.0)
      when v_act_s < 15 then 0.50 + 0.35 * ((v_act_s - 8) / 7.0)
      when v_act_s < 22 then 0.85 + 0.15 * ((v_act_s - 15) / 7.0)
      else 1.00
    end;
  else
    v_wd := case
      when v_act_s <= 10 then 0.10
      when v_act_s < 20 then 0.10 + 0.35 * ((v_act_s - 10) / 10.0)
      when v_act_s < 35 then 0.45 + 0.40 * ((v_act_s - 20) / 15.0)
      when v_act_s < 50 then 0.85 + 0.15 * ((v_act_s - 35) / 15.0)
      else 1.00
    end;
  end if;

  if v_timed >= 3 then
    v_wp := greatest(0.25, 1.0 - 0.75 * (v_fast::numeric / v_timed::numeric));
  end if;
  if 'all_options_mash' = any(v_flags) then v_wq := v_wq * 0.60; end if;
  if 'straight_line' = any(v_flags) then v_wq := v_wq * 0.50; end if;
  if 'budget_mismatch' = any(v_flags) then v_wq := v_wq * 0.70; end if;
  if 'ip_burst' = any(v_flags) then v_wq := v_wq * 0.75; end if;

  return round(least(1.0, greatest(0.0, v_wd * v_wp * v_wq)), 4);
end $$;

/** Primary + secondary k >= 5 suppression over a jsonb array of {bucket, surveyedClean, paidBuyers}. */
create or replace function private.suppress_small_cells(p_rows jsonb, p_min int default 5) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_paid_sup_cnt int;
  v_sec_bucket text;
  v_sup_total int;
  v_out jsonb;
begin
  with base as (
    select
      (e ->> 'bucket') as bucket,
      coalesce((e ->> 'surveyedClean')::int, 0) as surveyed,
      coalesce((e ->> 'paidBuyers')::int, 0) as paid,
      ord
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as t(e, ord)
  ),
  prim as (
    select
      bucket, surveyed, paid, ord,
      (paid between 1 and p_min - 1) as p_sup,
      (surveyed between 1 and p_min - 1) as s_sup
    from base
  )
  select
    count(*) filter (where p_sup)::int,
    (select bucket from prim where not p_sup and paid > 0 order by paid asc, ord asc limit 1)
  into v_paid_sup_cnt, v_sec_bucket
  from prim;

  with base as (
    select
      (e ->> 'bucket') as bucket,
      coalesce((e ->> 'surveyedClean')::int, 0) as surveyed,
      coalesce((e ->> 'paidBuyers')::int, 0) as paid,
      ord
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as t(e, ord)
  ),
  marked as (
    select
      bucket, surveyed, paid, ord,
      ((paid between 1 and p_min - 1) or (v_paid_sup_cnt = 1 and bucket = v_sec_bucket)) as hide_paid,
      (surveyed between 1 and p_min - 1) as hide_surv
    from base
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'bucket', bucket,
      'surveyedClean', case when hide_surv then null else surveyed end,
      'paidBuyers', case when hide_paid then null else paid end,
      'suppressed', (hide_paid or hide_surv)
    ) order by ord), '[]'::jsonb),
    coalesce(sum(paid) filter (where hide_paid), 0)::int
  into v_out, v_sup_total
  from marked;

  return jsonb_build_object(
    'rows', v_out,
    'suppressedPaidTotal', case when v_sup_total between 1 and p_min - 1 then null else v_sup_total end
  );
end $$;

/** Whitelist helper stripping any free-text entries from enum multi-select arrays. */
create or replace function private.filter_enum_array(p_val jsonb, p_allowed text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb)
  from (
    select v as x
    from jsonb_array_elements_text(
      case
        when p_val is null then '[]'::jsonb
        when jsonb_typeof(p_val) = 'array' then p_val
        when jsonb_typeof(p_val) = 'string' then jsonb_build_array(p_val #>> '{}')
        else '[]'::jsonb
      end
    ) as t(v)
    where v = any(p_allowed)
  ) s;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Staff RPCs

create or replace function public.staff_get_projection_config(
  p_key text default 'default'
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_key text := coalesce(nullif(lower(btrim(coalesce(p_key, ''))), ''), 'default');
  v_row public.projection_configs;
begin
  if v_key !~ '^[a-z0-9][a-z0-9_-]{1,39}$' then
    perform private.fail(400, 'bad_request', 'Invalid config key', '{"field": "key"}');
  end if;
  select * into v_row from public.projection_configs where key = v_key;
  if v_row.key is null then
    return null;
  end if;
  return jsonb_build_object(
    'key', v_row.key,
    'config', v_row.config,
    'updatedAt', v_row.updated_at,
    'updatedByLabel', v_row.updated_by_label
  );
end $$;

create or replace function public.staff_save_projection_config(
  p_key text,
  p_config jsonb
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_key text := coalesce(nullif(lower(btrim(coalesce(p_key, ''))), ''), 'default');
  v_label text := private.staff_safe_label(v_uid);
  v_row public.projection_configs;
begin
  if v_key !~ '^[a-z0-9][a-z0-9_-]{1,39}$' then
    perform private.fail(400, 'bad_request', 'Invalid config key', '{"field": "key"}');
  end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    perform private.fail(400, 'bad_request', 'config must be a JSON object', '{"field": "config"}');
  end if;
  if octet_length(p_config::text) > 65536 then
    perform private.fail(400, 'bad_request', 'config exceeds 64 KB limit', '{"field": "config"}');
  end if;

  insert into public.projection_configs (key, config, updated_at, updated_by, updated_by_label)
  values (v_key, p_config, private.app_now(), v_uid, v_label)
  on conflict (key) do update
    set config = excluded.config,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by,
        updated_by_label = excluded.updated_by_label
  where public.projection_configs.key = excluded.key
  returning * into v_row;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    private.app_now(), v_uid, 'save_projection_config', v_key,
    jsonb_build_object('bytes', octet_length(p_config::text))
  );

  return jsonb_build_object(
    'key', v_row.key,
    'config', v_row.config,
    'updatedAt', v_row.updated_at,
    'updatedByLabel', v_row.updated_by_label
  );
end $$;

create or replace function public.staff_list_projection_snapshots(
  p_limit integer default 30
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_lim int := least(100, greatest(1, coalesce(p_limit, 30)));
  v_out jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'label', s.label,
    'scenario', s.scenario,
    'priorPreset', s.prior_preset,
    'seed', s.seed,
    'payload', s.payload,
    'createdAt', s.created_at,
    'createdByLabel', s.created_by_label
  ) order by s.created_at desc, s.id desc), '[]'::jsonb)
  into v_out
  from (
    select * from public.projection_snapshots
    order by created_at desc, id desc
    limit v_lim
  ) s;
  return v_out;
end $$;

create or replace function public.staff_save_projection_snapshot(
  p_label text,
  p_scenario text,
  p_prior_preset text,
  p_seed bigint,
  p_payload jsonb
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_now timestamptz := private.app_now();
  v_label text := btrim(coalesce(p_label, ''));
  v_scen text := lower(btrim(coalesce(p_scenario, '')));
  v_prior text := lower(btrim(coalesce(p_prior_preset, '')));
  v_author text := private.staff_safe_label(v_uid);
  v_recent_cnt int;
  v_row public.projection_snapshots;
begin
  if length(v_label) < 1 or length(v_label) > 80 then
    perform private.fail(400, 'bad_request', 'label must be 1–80 characters', '{"field": "label"}');
  end if;
  if v_scen not in ('worst', 'likely', 'hyper') then
    perform private.fail(400, 'bad_request', 'Invalid scenario', '{"field": "scenario"}');
  end if;
  if v_prior not in ('blended', 'opus_conservative', 'gemini_active') then
    perform private.fail(400, 'bad_request', 'Invalid priorPreset', '{"field": "priorPreset"}');
  end if;
  if p_seed is null then
    perform private.fail(400, 'bad_request', 'seed is required', '{"field": "seed"}');
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    perform private.fail(400, 'bad_request', 'payload must be a JSON object', '{"field": "payload"}');
  end if;
  if octet_length(p_payload::text) > 65536 then
    perform private.fail(400, 'bad_request', 'payload exceeds 64 KB limit', '{"field": "payload"}');
  end if;

  select count(*)::int into v_recent_cnt
  from public.projection_snapshots
  where created_by = v_uid
    and created_at >= v_now - interval '60 minutes';
  if v_recent_cnt >= 10 then
    perform private.fail(429, 'rate_limited', 'Snapshot limit reached (max 10 per hour)', '{"limit": 10}');
  end if;

  insert into public.projection_snapshots (label, scenario, prior_preset, seed, payload, created_at, created_by, created_by_label)
  values (v_label, v_scen, v_prior, p_seed, p_payload, v_now, v_uid, v_author)
  returning * into v_row;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'save_projection_snapshot', v_row.id::text,
    jsonb_build_object('scenario', v_scen, 'priorPreset', v_prior)
  );

  return jsonb_build_object(
    'id', v_row.id,
    'label', v_row.label,
    'scenario', v_row.scenario,
    'priorPreset', v_row.prior_preset,
    'seed', v_row.seed,
    'payload', v_row.payload,
    'createdAt', v_row.created_at,
    'createdByLabel', v_row.created_by_label
  );
end $$;

create or replace function public.staff_delete_projection_snapshot(
  p_id bigint
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_deleted int;
begin
  if p_id is null or p_id <= 0 then
    perform private.fail(400, 'bad_request', 'Invalid snapshot id', '{"field": "id"}');
  end if;
  delete from public.projection_snapshots where id = p_id;
  get diagnostics v_deleted = row_count;
  if v_deleted > 0 then
    insert into public.staff_log (at, user_id, action, subject, details) values (
      private.app_now(), v_uid, 'delete_projection_snapshot', p_id::text, '{}'::jsonb
    );
  end if;
  return jsonb_build_object('deleted', v_deleted > 0, 'id', p_id);
end $$;

/** Uncapped zero-PII aggregate calibration inputs + k >= 5 suppressed survey-to-order tables. */
create or replace function public.staff_projection_inputs(
  p_version text default 'wave2',
  p_since timestamptz default '2026-12-09T13:00:00Z'
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_ver text := coalesce(nullif(lower(btrim(coalesce(p_version, ''))), ''), 'wave2');
  v_since timestamptz := coalesce(p_since, '2026-12-09T13:00:00Z'::timestamptz);
  v_first_ts timestamptz;
  v_survey jsonb;
  v_referrals jsonb;
  v_coupons jsonb;
  v_links jsonb;
  v_orders jsonb;
  v_intent_raw jsonb;
  v_area_raw jsonb;
  v_intent_sup jsonb;
  v_area_sup jsonb;
  v_pinned jsonb;
begin
  if v_ver !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid survey version', '{"field": "version"}');
  end if;

  select min(created_at) into v_first_ts
  from public.survey_responses
  where survey_version = v_ver and created_at >= v_since;

  with base as (
    select
      sr.id,
      sr.created_at,
      to_char(sr.created_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as day_vn,
      sr.user_id,
      sr.visitor_id,
      sr.ip_hash,
      sr.link_code,
      sr.referrer_code,
      sr.nudge_shown_count,
      coalesce(sr.quality_override, sr.quality_status) as eff_status,
      coalesce(sr.quality_flags, '{}'::text[]) as flags,
      coalesce(sr.answers, '{}'::jsonb) as ans,
      (coalesce(sr.answers ->> 'location', '') = 'remote') as is_remote,
      private.survey_trust_weight(
        coalesce(sr.answers ->> 'location', '') = 'remote',
        sr.duration_ms, sr.question_timings, sr.quality_flags, sr.quality_override
      ) as tw
    from public.survey_responses sr
    where sr.survey_version = v_ver
      and sr.created_at >= v_since
  ),
  agg as (
    select
      count(*)::int as total,
      count(*) filter (where eff_status = 'clean')::int as clean,
      count(*) filter (where eff_status = 'flagged')::int as flagged,
      count(*) filter (where user_id is not null)::int as auth,
      count(*) filter (where user_id is null)::int as anon,
      count(*) filter (where not is_remote)::int as hanoi_total,
      count(*) filter (where not is_remote and eff_status = 'clean')::int as hanoi_clean,
      count(*) filter (where is_remote and eff_status = 'clean')::int as remote_clean,
      count(distinct visitor_id)::int as unique_devices,
      count(distinct ip_hash) filter (where ip_hash is not null)::int as unique_ips,
      count(distinct ip_hash) filter (where not is_remote and ip_hash is not null)::int as hanoi_unique_ips,
      count(*) filter (where v_first_ts is not null and created_at < v_first_ts + interval '24 hours')::int as first_24h,
      count(*) filter (where v_first_ts is not null and created_at >= v_first_ts + interval '24 hours' and created_at < v_first_ts + interval '48 hours')::int as next_24h,
      count(*) filter (where coalesce(nudge_shown_count, 0) > 0)::int as nudged,
      coalesce(sum(tw) filter (where not is_remote), 0)::numeric as w_sum_h,
      coalesce(sum(tw * tw) filter (where not is_remote), 0)::numeric as w_sq_h,
      jsonb_build_object(
        'duplicate_device', count(*) filter (where 'duplicate_device' = any(flags))::int,
        'ip_burst', count(*) filter (where 'ip_burst' = any(flags))::int,
        'too_fast', count(*) filter (where 'too_fast' = any(flags))::int,
        'all_options_mash', count(*) filter (where 'all_options_mash' = any(flags))::int,
        'straight_line', count(*) filter (where 'straight_line' = any(flags))::int,
        'budget_mismatch', count(*) filter (where 'budget_mismatch' = any(flags))::int,
        'gibberish_text', count(*) filter (where 'gibberish_text' = any(flags))::int
      ) as flags_obj
    from base
  ),
  by_day as (
    select coalesce(jsonb_agg(jsonb_build_object('day', day_vn, 'total', t, 'clean', c) order by day_vn), '[]'::jsonb) as arr
    from (select day_vn, count(*)::int as t, count(*) filter (where eff_status = 'clean')::int as c from base group by day_vn) d
  ),
  s_loc as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'location')) v(k) where k in ('hanoi','travel','unsure','remote') group by k),
  s_vibe as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'venue_vibe')) v(k) where not is_remote and k in ('seated_theater','standing_livehouse','either') group by k),
  s_pi as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'purchase_intent')) v(k) where not is_remote and k in ('first_week','closer_to_date','depends','just_looking') group by k),
  s_pc as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'price_comfort')) v(k) where not is_remote and k in ('150k','200k','250k','350k','450k_plus') group by k),
  s_ts as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'time_slot')) v(k) where not is_remote and k in ('afternoon','evening','either') group by k),
  s_gs as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'group_size')) v(k) where not is_remote and k in ('solo','pair','small_group','big_group') group by k),
  s_gb as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'gift_bundle_budget')) v(k) where not is_remote and k in ('standard_only','400k_600k','800k_1000k','1200k_1500k','depends') group by k),
  s_rn as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral (values (ans->>'remote_note')) v(k) where is_remote and k in ('recording','online_merch','other_city','cheering') group by k),
  m_area as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral jsonb_array_elements_text(private.filter_enum_array(ans->'hanoi_area', array['tay_ho','central','cau_giay','other'])) t(k) where not is_remote group by k),
  m_date as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral jsonb_array_elements_text(private.filter_enum_array(ans->'date_fit', array['2027-04-03','2027-04-04','2027-04-10','2027-04-11'])) t(k) where not is_remote group by k),
  m_merch as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral jsonb_array_elements_text(private.filter_enum_array(ans->'merch_interest', array['tshirt','lightstick','charm','postcard','tote'])) t(k) group by k),
  m_acts as (select k, count(*) filter (where eff_status='clean')::int as c, round(coalesce(sum(tw),0),2) as w from base, lateral jsonb_array_elements_text(private.filter_enum_array(ans->'other_acts', array['v_rock','j_pop_rock','other_genres','other'])) t(k) group by k)
  select jsonb_build_object(
    'total', a.total,
    'clean', a.clean,
    'flagged', a.flagged,
    'auth', a.auth,
    'anon', a.anon,
    'hanoiTotal', a.hanoi_total,
    'hanoiClean', a.hanoi_clean,
    'remoteClean', a.remote_clean,
    'uniqueDevices', a.unique_devices,
    'uniqueIps', a.unique_ips,
    'hanoiUniqueIps', a.hanoi_unique_ips,
    'first24hCount', a.first_24h,
    'next24hCount', a.next_24h,
    'nudgedCount', a.nudged,
    'weightSumHanoi', round(a.w_sum_h, 2),
    'kishNeffHanoi', case when a.w_sq_h > 0 then round((a.w_sum_h * a.w_sum_h) / a.w_sq_h, 2) else 0 end,
    'byDay', bd.arr,
    'flags', a.flags_obj,
    'cleanCounts', jsonb_build_object(
      'location', coalesce((select jsonb_object_agg(k, c) from s_loc), '{}'::jsonb),
      'venue_vibe', coalesce((select jsonb_object_agg(k, c) from s_vibe), '{}'::jsonb),
      'purchase_intent', coalesce((select jsonb_object_agg(k, c) from s_pi), '{}'::jsonb),
      'price_comfort', coalesce((select jsonb_object_agg(k, c) from s_pc), '{}'::jsonb),
      'time_slot', coalesce((select jsonb_object_agg(k, c) from s_ts), '{}'::jsonb),
      'group_size', coalesce((select jsonb_object_agg(k, c) from s_gs), '{}'::jsonb),
      'gift_bundle_budget', coalesce((select jsonb_object_agg(k, c) from s_gb), '{}'::jsonb),
      'remote_note', coalesce((select jsonb_object_agg(k, c) from s_rn), '{}'::jsonb),
      'hanoi_area', coalesce((select jsonb_object_agg(k, c) from m_area), '{}'::jsonb),
      'date_fit', coalesce((select jsonb_object_agg(k, c) from m_date), '{}'::jsonb),
      'merch_interest', coalesce((select jsonb_object_agg(k, c) from m_merch), '{}'::jsonb),
      'other_acts', coalesce((select jsonb_object_agg(k, c) from m_acts), '{}'::jsonb)
    ),
    'weightedCounts', jsonb_build_object(
      'location', coalesce((select jsonb_object_agg(k, w) from s_loc), '{}'::jsonb),
      'venue_vibe', coalesce((select jsonb_object_agg(k, w) from s_vibe), '{}'::jsonb),
      'purchase_intent', coalesce((select jsonb_object_agg(k, w) from s_pi), '{}'::jsonb),
      'price_comfort', coalesce((select jsonb_object_agg(k, w) from s_pc), '{}'::jsonb),
      'time_slot', coalesce((select jsonb_object_agg(k, w) from s_ts), '{}'::jsonb),
      'group_size', coalesce((select jsonb_object_agg(k, w) from s_gs), '{}'::jsonb),
      'gift_bundle_budget', coalesce((select jsonb_object_agg(k, w) from s_gb), '{}'::jsonb),
      'remote_note', coalesce((select jsonb_object_agg(k, w) from s_rn), '{}'::jsonb),
      'hanoi_area', coalesce((select jsonb_object_agg(k, w) from m_area), '{}'::jsonb),
      'date_fit', coalesce((select jsonb_object_agg(k, w) from m_date), '{}'::jsonb),
      'merch_interest', coalesce((select jsonb_object_agg(k, w) from m_merch), '{}'::jsonb),
      'other_acts', coalesce((select jsonb_object_agg(k, w) from m_acts), '{}'::jsonb)
    )
  )
  into v_survey
  from agg a, by_day bd;

  -- Referral funnel & exact inclusion-exclusion anti-farm counters
  with ev as (
    select
      count(*) filter (where event_type = 'visit')::int as visits,
      count(*) filter (where event_type = 'survey_start')::int as starts,
      count(*) filter (where event_type = 'survey_complete')::int as completes,
      count(*) filter (where event_type = 'survey_complete' and user_id is not null)::int as auth_completes,
      count(*) filter (where event_type = 'signup')::int as signups,
      count(distinct referral_code) filter (where event_type = 'visit')::int as sharers_with_clicks
    from public.referral_events
    where created_at >= v_since
  ),
  cr as (
    select
      count(sr.id)::int as total_credits,
      count(*) filter (where coalesce(r_in.quality_override, r_in.quality_status) = 'flagged')::int as flagged_credits,
      count(*) filter (where r_in.ip_hash is not null and r_in.ip_hash = r_ref.ip_hash)::int as same_ip_credits,
      count(*) filter (
        where coalesce(r_in.quality_override, r_in.quality_status) = 'flagged'
          and r_in.ip_hash is not null and r_in.ip_hash = r_ref.ip_hash
      )::int as both_credits,
      count(*) filter (where r_in.visitor_id is not null and r_in.visitor_id = r_ref.visitor_id)::int as same_dev_credits,
      count(*) filter (
        where coalesce(r_in.quality_override, r_in.quality_status, 'clean') <> 'flagged'
          and not (r_in.ip_hash is not null and r_in.ip_hash = r_ref.ip_hash)
      )::int as clean_distinct_ip
    from public.survey_referrals sr
    left join public.survey_responses r_in on r_in.id = sr.survey_response_id
    left join public.survey_responses r_ref on r_ref.user_id = sr.referrer_user_id and r_ref.survey_version = v_ver
    where sr.created_at >= v_since
  )
  select jsonb_build_object(
    'visits', ev.visits,
    'starts', ev.starts,
    'completes', ev.completes,
    'authCompletes', ev.auth_completes,
    'signups', ev.signups,
    'sharersWithClicks', ev.sharers_with_clicks,
    'totalCredits', cr.total_credits,
    'flaggedCredits', cr.flagged_credits,
    'sameIpCredits', cr.same_ip_credits,
    'bothFlaggedAndSameIp', cr.both_credits,
    'sameDeviceCredits', cr.same_dev_credits,
    'cleanDistinctIpCredits', cr.clean_distinct_ip
  )
  into v_referrals
  from ev, cr;

  -- Active/used Wave 2 survey coupons
  with cp as (
    select
      coalesce(discount_pct, 10)::int as pct,
      count(*)::int as cnt,
      count(*) filter (where status = 'used' or used_order_id is not null)::int as redeemed
    from public.coupons
    where source = 'wave2_survey'
      and status in ('active', 'used')
    group by coalesce(discount_pct, 10)::int
  )
  select jsonb_build_object(
    'total', coalesce((select sum(cnt)::int from cp), 0),
    'avgDiscountPct', case
      when coalesce((select sum(cnt) from cp), 0) > 0
      then round((select sum(cnt * pct)::numeric / sum(cnt)::numeric from cp), 2)
      else 10.0
    end,
    'byPct', coalesce((select jsonb_agg(jsonb_build_object('pct', pct, 'count', cnt, 'redeemedCount', redeemed) order by pct) from cp), '[]'::jsonb)
  )
  into v_coupons;

  -- Per-platform /p/ tracking funnel + paid ticket attribution
  with link_ev as (
    select
      tl.platform,
      count(distinct tl.code)::int as link_count,
      count(distinct te.link_code)::int as active_link_count,
      count(te.id) filter (where te.event_type = 'visit')::int as visits,
      count(te.id) filter (where te.event_type = 'survey_start')::int as starts,
      count(te.id) filter (where te.event_type = 'survey_complete')::int as completes,
      count(te.id) filter (where te.event_type = 'signup')::int as signups
    from public.tracking_links tl
    left join public.tracking_events te on te.link_code = tl.code and te.created_at >= v_since
    group by tl.platform
  ),
  link_sales as (
    select tl.platform, count(t.id)::int as paid_tickets
    from public.tracking_links tl
    join public.orders o on o.source = tl.code and o.status = 'paid' and o.preview = private.is_preview()
    join public.tickets t on t.order_id = o.id and t.status = 'valid'
    group by tl.platform
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'platform', le.platform,
    'linkCount', le.link_count,
    'activeLinkCount', le.active_link_count,
    'visits', le.visits,
    'starts', le.starts,
    'completes', le.completes,
    'signups', le.signups,
    'paidTickets', coalesce(ls.paid_tickets, 0)
  ) order by le.visits desc, le.platform), '[]'::jsonb)
  into v_links
  from link_ev le
  left join link_sales ls on ls.platform = le.platform;

  -- Live order / hold / check-in aggregates (respecting current preview mode)
  with ord as (
    select * from public.orders where preview = private.is_preview()
  ),
  tix as (
    select t.*, o.paid_at
    from public.tickets t
    join ord o on o.id = t.order_id
  ),
  by_day as (
    select coalesce(jsonb_agg(jsonb_build_object('day', d, 'paidOrders', po, 'paidTickets', pt) order by d), '[]'::jsonb) as arr
    from (
      select
        to_char(o.paid_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as d,
        count(distinct o.id)::int as po,
        count(t.id) filter (where t.status = 'valid')::int as pt
      from ord o
      left join public.tickets t on t.order_id = o.id
      where o.status = 'paid' and o.paid_at is not null
      group by 1
    ) x
  ),
  by_tier as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'tierId', tier_id, 'paidTickets', pt, 'checkedInTickets', ci, 'grossVnd', gv
    ) order by tier_id), '[]'::jsonb) as arr
    from (
      select
        tier_id,
        count(*) filter (where status = 'valid')::int as pt,
        count(*) filter (where status = 'valid' and checked_in_at is not null)::int as ci,
        coalesce(sum(price_vnd) filter (where status = 'valid'), 0)::bigint as gv
      from tix
      group by tier_id
    ) y
  )
  select jsonb_build_object(
    'heldCount', (select count(*) filter (where status = 'held')::int from ord),
    'paidCount', (select count(*) filter (where status = 'paid')::int from ord),
    'cancelledOrExpiredCount', (select count(*) filter (where status in ('cancelled', 'expired'))::int from ord),
    'paidTickets', (select count(*) filter (where status = 'valid')::int from tix),
    'heldTickets', (select count(*) filter (where status = 'held')::int from tix),
    'checkedInTickets', (select count(*) filter (where status = 'valid' and checked_in_at is not null)::int from tix),
    'surveyCouponRedeemedOrders', (select count(distinct used_order_id)::int from public.coupons where source = 'wave2_survey' and used_order_id in (select id from ord where status = 'paid')),
    'byDay', bd.arr,
    'byTier', bt.arr
  )
  into v_orders
  from by_day bd, by_tier bt;

  -- Survey-bucket <-> actual paid buyer joins with strict k >= 5 primary + secondary suppression
  with paid_users as (
    select distinct user_id from public.orders where status = 'paid' and preview = private.is_preview()
  ),
  clean_h as (
    select sr.user_id, sr.answers
    from public.survey_responses sr
    where sr.survey_version = v_ver
      and sr.created_at >= v_since
      and coalesce(sr.quality_override, sr.quality_status) = 'clean'
      and coalesce(sr.answers ->> 'location', '') <> 'remote'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'bucket', b.bucket,
    'surveyedClean', coalesce(c.sc, 0),
    'paidBuyers', coalesce(c.pb, 0)
  ) order by b.ord), '[]'::jsonb)
  into v_intent_raw
  from (values ('first_week', 1), ('closer_to_date', 2), ('depends', 3), ('just_looking', 4)) as b(bucket, ord)
  left join (
    select
      ch.answers ->> 'purchase_intent' as bucket,
      count(*)::int as sc,
      count(*) filter (where ch.user_id is not null and pu.user_id is not null)::int as pb
    from clean_h ch
    left join paid_users pu on pu.user_id = ch.user_id
    group by 1
  ) c on c.bucket = b.bucket;

  with paid_users as (
    select distinct user_id from public.orders where status = 'paid' and preview = private.is_preview()
  ),
  clean_h as (
    select sr.user_id, sr.answers
    from public.survey_responses sr
    where sr.survey_version = v_ver
      and sr.created_at >= v_since
      and coalesce(sr.quality_override, sr.quality_status) = 'clean'
      and coalesce(sr.answers ->> 'location', '') <> 'remote'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'bucket', b.bucket,
    'surveyedClean', coalesce(c.sc, 0),
    'paidBuyers', coalesce(c.pb, 0)
  ) order by b.ord), '[]'::jsonb)
  into v_area_raw
  from (values ('tay_ho', 1), ('central', 2), ('cau_giay', 3), ('other', 4)) as b(bucket, ord)
  left join (
    select
      ak as bucket,
      count(*)::int as sc,
      count(*) filter (where ch.user_id is not null and pu.user_id is not null)::int as pb
    from clean_h ch
    cross join lateral jsonb_array_elements_text(
      private.filter_enum_array(ch.answers -> 'hanoi_area', array['tay_ho', 'central', 'cau_giay', 'other'])
    ) as t(ak)
    left join paid_users pu on pu.user_id = ch.user_id
    group by 1
  ) c on c.bucket = b.bucket;

  v_intent_sup := private.suppress_small_cells(v_intent_raw, 5);
  v_area_sup := private.suppress_small_cells(v_area_raw, 5);

  -- Anonymized pinned survey enum slices (capped at 2000; sequential ordinal only, ZERO PII / raw IDs / free text)
  with eligible as (
    select
      row_number() over (order by sr.created_at asc, sr.id asc)::int as ord,
      to_char(sr.created_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as day_vn,
      (coalesce(sr.answers ->> 'location', '') = 'remote') as is_remote,
      sr.answers,
      private.survey_trust_weight(
        coalesce(sr.answers ->> 'location', '') = 'remote',
        sr.duration_ms, sr.question_timings, sr.quality_flags, sr.quality_override
      ) as tw,
      coalesce(cp.discount_pct, 0)::int as coupon_pct,
      (sr.user_id is not null) as is_auth,
      (sr.referrer_code is not null) as has_ref,
      coalesce(tl.platform, case when sr.referrer_code is not null then 'referral' else 'direct' end) as platform
    from public.survey_responses sr
    left join public.coupons cp on cp.user_id = sr.user_id and cp.source = 'wave2_survey' and cp.status in ('active', 'used')
    left join public.tracking_links tl on tl.code = sr.link_code
    where sr.survey_version = v_ver
      and sr.created_at >= v_since
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'ord', e.ord,
    'day', e.day_vn,
    'isRemote', e.is_remote,
    'loc', case when (e.answers ->> 'location') in ('hanoi','travel','unsure','remote') then e.answers ->> 'location' else 'hanoi' end,
    'area', private.filter_enum_array(e.answers -> 'hanoi_area', array['tay_ho','central','cau_giay','other']),
    'vibe', case when (e.answers ->> 'venue_vibe') in ('seated_theater','standing_livehouse','either') then e.answers ->> 'venue_vibe' else null end,
    'dates', private.filter_enum_array(e.answers -> 'date_fit', array['2027-04-03','2027-04-04','2027-04-10','2027-04-11']),
    'slot', case when (e.answers ->> 'time_slot') in ('afternoon','evening','either') then e.answers ->> 'time_slot' else null end,
    'group', case when (e.answers ->> 'group_size') in ('solo','pair','small_group','big_group') then e.answers ->> 'group_size' else null end,
    'price', case when (e.answers ->> 'price_comfort') in ('150k','200k','250k','350k','450k_plus') then e.answers ->> 'price_comfort' else null end,
    'intent', case when (e.answers ->> 'purchase_intent') in ('first_week','closer_to_date','depends','just_looking') then e.answers ->> 'purchase_intent' else null end,
    'bundle', case when (e.answers ->> 'gift_bundle_budget') in ('standard_only','400k_600k','800k_1000k','1200k_1500k','depends') then e.answers ->> 'gift_bundle_budget' else null end,
    'merch', private.filter_enum_array(e.answers -> 'merch_interest', array['tshirt','lightstick','charm','postcard','tote']),
    'acts', private.filter_enum_array(e.answers -> 'other_acts', array['v_rock','j_pop_rock','other_genres','other']),
    'trustW', e.tw,
    'couponPct', e.coupon_pct,
    'isAuth', e.is_auth,
    'hasRef', e.has_ref,
    'platform', e.platform
  ) order by e.ord), '[]'::jsonb)
  into v_pinned
  from (select * from eligible where tw > 0 order by ord asc limit 2000) e;

  return jsonb_build_object(
    'generatedAt', private.app_now(),
    'version', v_ver,
    'since', v_since,
    'survey', v_survey,
    'referrals', v_referrals,
    'coupons', v_coupons,
    'linksByPlatform', v_links,
    'orders', v_orders,
    'surveyToOrder', jsonb_build_object(
      'minCellSize', 5,
      'byIntent', v_intent_sup -> 'rows',
      'suppressedIntentPaidTotal', v_intent_sup -> 'suppressedPaidTotal',
      'byArea', v_area_sup -> 'rows',
      'suppressedAreaPaidTotal', v_area_sup -> 'suppressedPaidTotal'
    ),
    'pinnedSurveys', v_pinned
  );
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Least-privilege grants

-- New functions are executable by PUBLIC by default; the private helpers must stay server-only.
revoke all on function
  private.staff_safe_label(uuid),
  private.survey_trust_weight(boolean, integer, jsonb, text[], text),
  private.suppress_small_cells(jsonb, int),
  private.filter_enum_array(jsonb, text[]) from public, anon, authenticated;

revoke all on function
  public.staff_get_projection_config(text),
  public.staff_save_projection_config(text, jsonb),
  public.staff_list_projection_snapshots(integer),
  public.staff_save_projection_snapshot(text, text, text, bigint, jsonb),
  public.staff_delete_projection_snapshot(bigint),
  public.staff_projection_inputs(text, timestamptz) from public, anon, authenticated;

grant execute on function
  public.staff_get_projection_config(text),
  public.staff_save_projection_config(text, jsonb),
  public.staff_list_projection_snapshots(integer),
  public.staff_save_projection_snapshot(text, text, text, bigint, jsonb),
  public.staff_delete_projection_snapshot(bigint),
  public.staff_projection_inputs(text, timestamptz) to authenticated, service_role;
