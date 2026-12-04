-- Emergency site-wide banner announcement (warning/critical) controlled live from /staff without
-- redeploying. Publicly readable via site_banner() (hiding unpublished draft text from non-admins)
-- and writable only by admins via staff_set_banner() with staff_log audit.
-- Additive local migration only; do not apply to hosted Supabase until authorized. See docs/api.md.

alter table public.settings
  add column banner_enabled boolean not null default false,
  add column banner_level text not null default 'warning' check (banner_level in ('warning', 'critical')),
  add column banner_message_vi text not null default '',
  add column banner_message_en text not null default '',
  add column banner_updated_at timestamptz;

/** Read the site-wide announcement banner. Non-admins receive empty message text when disabled. */
create function public.site_banner() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := (v_uid is not null and private.staff_role(v_uid) = 'admin');
  v_st public.settings;
  v_show_draft boolean;
begin
  select * into v_st from public.settings;
  v_show_draft := (v_st.banner_enabled or v_is_admin);
  return jsonb_build_object(
    'enabled', v_st.banner_enabled,
    'level', v_st.banner_level,
    'message', jsonb_build_object(
      'vi', case when v_show_draft then v_st.banner_message_vi else '' end,
      'en', case when v_show_draft then v_st.banner_message_en else '' end
    ),
    'updatedAt', case when v_show_draft then v_st.banner_updated_at else null end
  );
end $$;

/** Broadcast, update, or disable the emergency site-wide banner (admin only). */
create function public.staff_set_banner(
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

  select * into v_st from public.settings;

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

revoke all on function
  public.site_banner(),
  public.staff_set_banner(boolean, text, text, text) from public, anon, authenticated;

grant execute on function public.site_banner() to anon, authenticated, service_role;
grant execute on function public.staff_set_banner(boolean, text, text, text) to authenticated, service_role;
