-- Live kodomare.com teaser backend: marketing staff role, opaque short tracking links (/p/<code>),
-- unique-visitor funnel events, Survey Wave 2 (logged-in coupon or anonymous + post-signup coupon
-- rescue), and staff marketing/survey summaries.
-- Additive local migration only; do not apply to hosted Supabase until authorized. See docs/api.md.

-- ---------------------------------------------------------------------------------------------
-- 1. Staff role expansion ('marketing') and neutral default for fund_account_label

alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff
  add constraint staff_role_check check (role in ('door', 'admin', 'stats', 'marketing'));

alter table public.settings alter column fund_account_label set default 'Quỹ sự kiện';
comment on column public.settings.fund_account_label is
  'Display label for #finance fund widget; use neutral ''Quỹ sự kiện'' when avoiding bank account details.';

-- ---------------------------------------------------------------------------------------------
-- 2. Link tracking tables and profile attribution

alter table public.profiles
  add column first_source text,
  add column last_source text;

create table public.tracking_links (
  code text primary key check (code ~ '^[a-z0-9][a-z0-9_-]{2,31}$'),
  seq integer generated always as identity unique,
  post_url text,
  platform text not null default 'other'
    check (platform in ('facebook', 'tiktok', 'instagram', 'threads', 'youtube', 'discord', 'flyer', 'other')),
  label text,
  target_path text not null default '/' check (target_path ~ '^/' and target_path !~ '^//'),
  created_by uuid references auth.users (id) on delete set null,
  claimed_by uuid references auth.users (id) on delete set null,
  claimed_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create index tracking_links_created_by on public.tracking_links (created_by);
create index tracking_links_claimed_by on public.tracking_links (claimed_by);
create index orders_source on public.orders (source) where source is not null;

create table public.tracking_events (
  id bigserial primary key,
  link_code text not null references public.tracking_links (code) on delete cascade,
  visitor_id text not null check (length(visitor_id) between 8 and 128),
  user_id uuid references auth.users (id) on delete set null,
  event_type text not null check (event_type in ('visit', 'survey_start', 'survey_complete', 'signup')),
  created_at timestamptz not null default now()
);

create unique index tracking_events_unique_visitor
  on public.tracking_events (link_code, visitor_id, event_type);
create index tracking_events_user_id on public.tracking_events (user_id);

-- ---------------------------------------------------------------------------------------------
-- 3. Survey Wave 2 responses and auto-issued coupons

create table public.survey_responses (
  id bigserial primary key,
  survey_version text not null default 'wave2' check (survey_version ~ '^[a-z0-9_-]{1,32}$'),
  user_id uuid references auth.users (id) on delete set null,
  visitor_id text not null check (length(visitor_id) between 8 and 128),
  link_code text references public.tracking_links (code) on delete set null,
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index survey_responses_one_per_user
  on public.survey_responses (survey_version, user_id)
  where user_id is not null;
create index survey_responses_user_id on public.survey_responses (user_id);
create index survey_responses_link_code on public.survey_responses (link_code);
create index survey_responses_version_created on public.survey_responses (survey_version, created_at desc, id desc);

create table public.coupons (
  code text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null default 'wave2_survey',
  discount_vnd int check (discount_vnd is null or discount_vnd >= 0),
  status text not null default 'active' check (status in ('active', 'used', 'revoked')),
  created_at timestamptz not null default now(),
  used_order_id bigint references public.orders (id) on delete set null,
  unique (user_id, source)
);

create index coupons_used_order on public.coupons (used_order_id);

-- Row-level security: enabled on every new table, no direct client reads or writes.
alter table public.tracking_links enable row level security;
alter table public.tracking_events enable row level security;
alter table public.survey_responses enable row level security;
alter table public.coupons enable row level security;

revoke all on table public.tracking_links, public.tracking_events, public.survey_responses, public.coupons
  from public, anon, authenticated;
revoke all on sequence public.tracking_links_seq_seq, public.tracking_events_id_seq, public.survey_responses_id_seq
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Helpers (private schema: not callable by clients)

/** Unbiased random string from p_alphabet using pgcrypto's gen_random_bytes. */
create function private.random_chars(p_alphabet text, p_len int) returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_n int := length(p_alphabet);
  v_limit int := (256 / v_n) * v_n;
  v_out text := '';
  v_bytes bytea;
  v_byte int;
  i int;
begin
  while length(v_out) < p_len loop
    v_bytes := extensions.gen_random_bytes(p_len * 2);
    for i in 0..octet_length(v_bytes) - 1 loop
      exit when length(v_out) >= p_len;
      v_byte := get_byte(v_bytes, i);
      if v_byte < v_limit then
        v_out := v_out || substr(p_alphabet, (v_byte % v_n) + 1, 1);
      end if;
    end loop;
  end loop;
  return v_out;
end $$;

/** Opaque 6-char lowercase tracking link code (excludes 0/o/1/l/i). */
create function private.new_link_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v text;
  i int;
begin
  for i in 1..50 loop
    v := private.random_chars('abcdefghjkmnpqrstuvwxyz23456789', 6);
    if not exists (select 1 from public.tracking_links where code = v) then
      return v;
    end if;
  end loop;
  raise exception 'Could not find a free tracking link code';
end $$;

/** Auto-detect platform from a post URL when staff leave p_platform null. */
create function private.detect_platform(p_url text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text := lower(coalesce(p_url, ''));
begin
  if v ~ '^https?://([^/]+\.)?(facebook\.com|fb\.com|fb\.watch|fb\.me)(/|$|\?)' then return 'facebook'; end if;
  if v ~ '^https?://([^/]+\.)?tiktok\.com(/|$|\?)' then return 'tiktok'; end if;
  if v ~ '^https?://([^/]+\.)?(instagram\.com|instagr\.am)(/|$|\?)' then return 'instagram'; end if;
  if v ~ '^https?://([^/]+\.)?(threads\.net|threads\.com)(/|$|\?)' then return 'threads'; end if;
  if v ~ '^https?://([^/]+\.)?(youtube\.com|youtu\.be)(/|$|\?)' then return 'youtube'; end if;
  if v ~ '^https?://([^/]+\.)?(discord\.gg|discord\.com|discordapp\.com)(/|$|\?)' then return 'discord'; end if;
  return 'other';
end $$;

/** Set profile first_source (once) and last_source (always) for a logged-in visitor. */
create function private.touch_profile_source(p_uid uuid, p_code text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_uid is null or p_code is null then return; end if;
  insert into public.profiles (user_id, first_source, last_source, preview)
  values (p_uid, p_code, p_code, private.is_preview())
  on conflict (user_id) do update set
    first_source = coalesce(public.profiles.first_source, excluded.first_source),
    last_source = excluded.last_source;
end $$;

/** Record one unique tracking event per (link_code, visitor_id, event_type), avoiding multi-device double counts for logged-in milestones. */
create function private.upsert_tracking_event(p_link_code text, p_visitor_id text, p_uid uuid, p_event_type text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_link_code is null then return; end if;
  if p_uid is not null and p_event_type in ('survey_complete', 'signup') then
    if exists (
      select 1 from public.tracking_events
      where link_code = p_link_code and user_id = p_uid and event_type = p_event_type
    ) then
      return;
    end if;
  end if;
  insert into public.tracking_events (link_code, visitor_id, user_id, event_type)
  values (p_link_code, p_visitor_id, p_uid, p_event_type)
  on conflict (link_code, visitor_id, event_type) do update set
    user_id = coalesce(public.tracking_events.user_id, excluded.user_id);
end $$;

create function private.coupon_prefix(p_version text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_version = 'wave2' then 'W2-'
    else upper(left(regexp_replace(p_version, '[^a-z0-9]', '', 'gi'), 4)) || '-'
  end
$$;

create function private.coupon_json(c public.coupons) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', c.code,
    'source', c.source,
    'discountVnd', c.discount_vnd,
    'status', c.status,
    'createdAt', c.created_at
  )
$$;

/** Atomically return or create the single coupon for (p_uid, p_source). */
create function private.issue_coupon(p_uid uuid, p_source text, p_prefix text) returns public.coupons
language plpgsql volatile set search_path = '' as $$
declare
  v_existing public.coupons;
  v_code text;
  i int;
begin
  select * into v_existing from public.coupons where user_id = p_uid and source = p_source;
  if v_existing.code is not null then
    return v_existing;
  end if;

  for i in 1..50 loop
    v_code := p_prefix || private.random_chars('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 6);
    begin
      insert into public.coupons (code, user_id, source)
      values (v_code, p_uid, p_source)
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

/** Link row with funnel and paid-ticket attribution metrics. */
create function private.link_json(l public.tracking_links) returns jsonb
language sql stable set search_path = '' as $$
  with ev as (
    select
      count(*) filter (where event_type = 'visit')::int as visits,
      count(*) filter (where event_type = 'survey_start')::int as survey_starts,
      count(*) filter (where event_type = 'survey_complete' and user_id is not null)::int as survey_auth,
      count(*) filter (where event_type = 'survey_complete' and user_id is null)::int as survey_anon,
      count(*) filter (where event_type = 'signup')::int as signups
    from public.tracking_events
    where link_code = l.code
  ),
  sales as (
    select
      count(t.id)::int as tickets_sold,
      coalesce(sum(t.price_vnd), 0)::bigint as revenue_vnd
    from public.tickets t
    join public.orders o on o.id = t.order_id
    where o.source = l.code and t.status = 'valid'
  )
  select jsonb_build_object(
    'code', l.code,
    'seq', l.seq,
    'postUrl', l.post_url,
    'platform', l.platform,
    'label', l.label,
    'targetPath', l.target_path,
    'claimedBy', private.staff_name(l.claimed_by),
    'claimedAt', l.claimed_at,
    'archived', l.archived,
    'createdAt', l.created_at,
    'metrics', jsonb_build_object(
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
  )
  from ev, sales
$$;

revoke all on function private.random_chars(text, int),
  private.new_link_code(),
  private.detect_platform(text),
  private.touch_profile_source(uuid, text),
  private.upsert_tracking_event(text, text, uuid, text),
  private.coupon_prefix(text),
  private.coupon_json(public.coupons),
  private.issue_coupon(uuid, text, text),
  private.link_json(public.tracking_links) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Public & authenticated client RPCs

/** Record a unique visitor funnel event for /p/<code>. Unknown codes return { recorded: false } quietly. */
create function public.record_link_event(p_code text, p_visitor_id text, p_event_type text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_link public.tracking_links;
begin
  if p_event_type is null or p_event_type not in ('visit', 'survey_start', 'survey_complete', 'signup') then
    perform private.fail(400, 'bad_request', 'eventType is visit, survey_start, survey_complete or signup', '{"field": "eventType"}');
  end if;
  if length(v_visitor) < 8 or length(v_visitor) > 128 then
    perform private.fail(400, 'bad_request', 'visitorId must be 8 to 128 characters', '{"field": "visitorId"}');
  end if;

  select * into v_link from public.tracking_links where code = v_code;
  if v_link.code is null then
    return jsonb_build_object('recorded', false);
  end if;

  perform private.upsert_tracking_event(v_link.code, v_visitor, v_uid, p_event_type);
  if v_uid is not null then
    perform private.touch_profile_source(v_uid, v_link.code);
  end if;

  return jsonb_build_object('recorded', true, 'targetPath', v_link.target_path);
end $$;

/** Submit Survey Wave 2 (logged-in auto-issues coupon; anonymous saves response with coupon: null). */
create function public.submit_survey(
  p_answers jsonb,
  p_visitor_id text,
  p_link_code text default null,
  p_survey_version text default 'wave2'
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_visitor text := btrim(coalesce(p_visitor_id, ''));
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_raw_link text := nullif(lower(btrim(coalesce(p_link_code, ''))), '');
  v_link_code text;
  v_effective_link text;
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
    insert into public.survey_responses (survey_version, user_id, visitor_id, link_code, answers)
    values (v_version, v_uid, v_visitor, v_link_code, p_answers)
    on conflict (survey_version, user_id) where user_id is not null
    do update set
      answers = excluded.answers,
      visitor_id = excluded.visitor_id,
      link_code = coalesce(public.survey_responses.link_code, excluded.link_code),
      updated_at = now()
    returning id, link_code into v_response_id, v_effective_link;

    if v_effective_link is not null then
      perform private.upsert_tracking_event(v_effective_link, v_visitor, v_uid, 'survey_complete');
      perform private.upsert_tracking_event(v_effective_link, v_visitor, v_uid, 'signup');
      perform private.touch_profile_source(v_uid, v_effective_link);
    end if;

    v_coupon := private.issue_coupon(v_uid, v_version || '_survey', private.coupon_prefix(v_version));
    return jsonb_build_object('responseId', v_response_id, 'coupon', private.coupon_json(v_coupon));
  end if;

  insert into public.survey_responses (survey_version, user_id, visitor_id, link_code, answers)
  values (v_version, null, v_visitor, v_link_code, p_answers)
  returning id into v_response_id;

  if v_link_code is not null then
    perform private.upsert_tracking_event(v_link_code, v_visitor, null, 'survey_complete');
  end if;

  return jsonb_build_object('responseId', v_response_id, 'coupon', null);
end $$;

/** Rescue an anonymous survey submission after signing up, attaching it and issuing the account's coupon. */
create function public.claim_survey_coupon(p_response_id bigint, p_visitor_id text) returns jsonb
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
      -- Caller already has a response for this survey_version; proceed to return their existing coupon.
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
  return jsonb_build_object('coupon', private.coupon_json(v_coupon));
end $$;

/** List all coupons belonging to the logged-in account. */
create function public.my_coupons() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  return jsonb_build_object('coupons', coalesce((
    select jsonb_agg(private.coupon_json(c) order by c.created_at desc, c.code asc)
    from public.coupons c
    where c.user_id = v_uid
  ), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Staff marketing & survey RPCs ('marketing', 'admin')

/** List tracking links with live funnel & paid-order attribution metrics, newest first. */
create function public.staff_list_links(p_include_archived boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_inc boolean := coalesce(p_include_archived, false);
begin
  return jsonb_build_object('links', coalesce((
    select jsonb_agg(private.link_json(l) order by l.seq desc)
    from public.tracking_links l
    where v_inc or not l.archived
  ), '[]'::jsonb));
end $$;

/** Create an opaque 6-char tracking link (or validated custom slug). */
create function public.staff_create_link(
  p_custom_code text default null,
  p_label text default null,
  p_target_path text default '/'
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_custom text := nullif(lower(btrim(coalesce(p_custom_code, ''))), '');
  v_code text;
  v_label text := nullif(left(btrim(coalesce(p_label, '')), 120), '');
  v_target text := coalesce(nullif(btrim(coalesce(p_target_path, '')), ''), '/');
  v_link public.tracking_links;
begin
  if length(v_target) > 200 or v_target !~ '^/' or v_target ~ '^//' then
    perform private.fail(400, 'bad_request', 'targetPath must start with /', '{"field": "targetPath"}');
  end if;

  if v_custom is not null then
    if v_custom !~ '^[a-z0-9][a-z0-9_-]{2,31}$' then
      perform private.fail(400, 'bad_request', 'customCode must be 3 to 32 lowercase letters, digits, _ or -', '{"field": "customCode"}');
    end if;
    v_code := v_custom;
  else
    v_code := private.new_link_code();
  end if;

  begin
    insert into public.tracking_links (code, label, target_path, created_by)
    values (v_code, v_label, v_target, v_uid)
    returning * into v_link;
  exception when unique_violation then
    perform private.fail(409, 'code_taken', 'That link code is already in use', jsonb_build_object('code', v_code));
  end;

  return jsonb_build_object('link', private.link_json(v_link));
end $$;

/** Atomically claim an unclaimed tracking link for the calling marketing/admin user. */
create function public.staff_claim_link(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_link public.tracking_links;
begin
  update public.tracking_links
  set claimed_by = v_uid, claimed_at = now()
  where code = v_code and claimed_by is null
  returning * into v_link;

  if v_link.code is null then
    select * into v_link from public.tracking_links where code = v_code;
    if v_link.code is null then
      perform private.fail(404, 'not_found', 'No such tracking link');
    end if;
    if v_link.claimed_by <> v_uid then
      perform private.fail(409, 'already_claimed', 'This link is already claimed',
        jsonb_build_object('claimedBy', private.staff_name(v_link.claimed_by)));
    end if;
  end if;

  return jsonb_build_object('link', private.link_json(v_link));
end $$;

/** Partial update of a tracking link's post URL, label, platform (auto-detected if null), and archive flag. */
create function public.staff_update_link(
  p_code text,
  p_post_url text default null,
  p_label text default null,
  p_platform text default null,
  p_archived boolean default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_link public.tracking_links;
  v_post_url text;
  v_label text;
  v_platform text;
begin
  select * into v_link from public.tracking_links where code = v_code;
  if v_link.code is null then
    perform private.fail(404, 'not_found', 'No such tracking link');
  end if;

  if p_post_url is null then
    v_post_url := v_link.post_url;
  elsif btrim(p_post_url) = '' then
    v_post_url := null;
  else
    v_post_url := btrim(p_post_url);
    if length(v_post_url) > 500 or v_post_url !~* '^https?://' then
      perform private.fail(400, 'bad_request', 'postUrl must be an http or https URL', '{"field": "postUrl"}');
    end if;
  end if;

  if p_label is null then
    v_label := v_link.label;
  else
    v_label := nullif(left(btrim(p_label), 120), '');
  end if;

  if p_platform is not null then
    v_platform := lower(btrim(p_platform));
    if v_platform not in ('facebook', 'tiktok', 'instagram', 'threads', 'youtube', 'discord', 'flyer', 'other') then
      perform private.fail(400, 'bad_request', 'Unknown platform', '{"field": "platform"}');
    end if;
  elsif p_post_url is not null and v_post_url is not null then
    v_platform := private.detect_platform(v_post_url);
  else
    v_platform := v_link.platform;
  end if;

  update public.tracking_links set
    post_url = v_post_url,
    label = v_label,
    platform = v_platform,
    archived = coalesce(p_archived, archived)
  where code = v_link.code
  returning * into v_link;

  return jsonb_build_object('link', private.link_json(v_link));
end $$;

/** Survey Wave 2 roll-up for marketing and admin staff. */
create function public.staff_survey_summary(p_survey_version text default 'wave2') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['marketing', 'admin']);
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_total int;
  v_auth int;
  v_anon int;
  v_coupons int;
begin
  if v_version !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid surveyVersion', '{"field": "surveyVersion"}');
  end if;

  select
    count(*)::int,
    count(*) filter (where user_id is not null)::int,
    count(*) filter (where user_id is null)::int
  into v_total, v_auth, v_anon
  from public.survey_responses
  where survey_version = v_version;

  select count(*)::int into v_coupons
  from public.coupons
  where source = v_version || '_survey';

  return jsonb_build_object(
    'version', v_version,
    'totalResponses', v_total,
    'signedUpResponses', v_auth,
    'anonymousResponses', v_anon,
    'couponsIssued', v_coupons,
    'byDay', coalesce((
      select jsonb_agg(jsonb_build_object('date', d, 'auth', auth_n, 'anon', anon_n) order by d)
      from (
        select
          to_char(created_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') as d,
          count(*) filter (where user_id is not null)::int as auth_n,
          count(*) filter (where user_id is null)::int as anon_n
        from public.survey_responses
        where survey_version = v_version
        group by 1
      ) x
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'signedUp', (r.user_id is not null),
        'linkCode', r.link_code,
        'answers', r.answers,
        'createdAt', r.created_at
      ) order by r.created_at desc, r.id desc)
      from (
        select *
        from public.survey_responses
        where survey_version = v_version
        order by created_at desc, id desc
        limit 50
      ) r
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants (revoke Supabase defaults first, then grant least privilege)

revoke all on function
  public.record_link_event(text, text, text),
  public.submit_survey(jsonb, text, text, text),
  public.claim_survey_coupon(bigint, text),
  public.my_coupons(),
  public.staff_list_links(boolean),
  public.staff_create_link(text, text, text),
  public.staff_claim_link(text),
  public.staff_update_link(text, text, text, text, boolean),
  public.staff_survey_summary(text) from public, anon, authenticated;

grant execute on function
  public.record_link_event(text, text, text),
  public.submit_survey(jsonb, text, text, text) to anon, authenticated, service_role;

grant execute on function
  public.claim_survey_coupon(bigint, text),
  public.my_coupons(),
  public.staff_list_links(boolean),
  public.staff_create_link(text, text, text),
  public.staff_claim_link(text),
  public.staff_update_link(text, text, text, text, boolean),
  public.staff_survey_summary(text) to authenticated, service_role;
