-- REQ-017: Sync Wave 2 survey quality evaluator with locked pre-launch question set:
--   * Adds `time_slot` and `purchase_intent` (1200ms reading floors)
--   * Supports multi-select `hanoi_area` arrays as well as legacy single strings
--   * Supports ceiling `price_comfort` keys (`150k`..`450k_plus`) alongside legacy range keys
--   * Lowers remote-branch `too_fast` floor to 2500ms (remote now has 5 questions / 2 required choices)
--     and skips false-positive `straight_line` on the 2-choice remote branch.
-- Additive/idempotent and pg-safeupdate compliant.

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

  -- 2. too_fast: total duration below floor (Hanoi 10s, Remote 2.5s), >=60% of >=4 timed choice questions under floor, or >=4 client fastCount
  if p_duration_ms is not null then
    v_min_total_ms := case when v_is_remote then 2500 else 10000 end;

    if p_question_timings is not null and jsonb_typeof(p_question_timings) = 'object' then
      for v_qkey, v_qfloor in
        select k, f from (values
          ('location', 1200),
          ('hanoi_area', 1200),
          ('remote_note', 1200),
          ('time_slot', 1200),
          ('group_size', 1200),
          ('price_comfort', 1200),
          ('purchase_intent', 1200),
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

  -- 4. straight_line: Hanoi branch all first-slot or all last-slot picks only when completed quickly (<22s)
  --    (Remote branch now has only 2 required choices, so straight_line is skipped for remote.)
  if not v_is_remote and p_duration_ms is not null and p_duration_ms < 22000 then
    if (
      -- Hanoi all first-slot
      v_ans ->> 'location' = 'hanoi'
      and (v_ans -> 'hanoi_area' = '"tay_ho"'::jsonb or v_ans -> 'hanoi_area' = '["tay_ho"]'::jsonb)
      and v_ans ->> 'venue_vibe' = 'seated_theater'
      and coalesce(v_ans ->> 'time_slot', 'afternoon') = 'afternoon'
      and v_ans ->> 'group_size' = 'solo'
      and v_ans ->> 'price_comfort' in ('150k', '150k_200k')
      and coalesce(v_ans ->> 'purchase_intent', 'first_week') = 'first_week'
      and v_ans ->> 'gift_bundle_budget' = 'standard_only'
    ) or (
      -- Hanoi all last-slot
      v_ans ->> 'location' = 'unsure'
      and (v_ans -> 'hanoi_area' = '"other"'::jsonb or v_ans -> 'hanoi_area' = '["other"]'::jsonb)
      and v_ans ->> 'venue_vibe' = 'either'
      and coalesce(v_ans ->> 'time_slot', 'either') = 'either'
      and v_ans ->> 'group_size' = 'big_group'
      and v_ans ->> 'price_comfort' in ('450k_plus', 'any_price')
      and coalesce(v_ans ->> 'purchase_intent', 'just_looking') = 'just_looking'
      and v_ans ->> 'gift_bundle_budget' = 'depends'
    ) then
      v_flags := array_append(v_flags, 'straight_line');
    end if;
  end if;

  -- 5. budget_mismatch: lowest ticket ceiling (150k / legacy 150k_200k) paired with highest gift bundle tier
  if v_ans ->> 'price_comfort' in ('150k', '150k_200k')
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

revoke all on function
  private.evaluate_survey_quality(text, bigint, timestamptz, text, uuid, text, jsonb, integer, jsonb, int)
  from public, anon, authenticated;

-- Idempotent retroactive re-evaluation for any existing survey_responses rows (preserves staff quality_override)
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
