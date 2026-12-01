-- sepay-pull stops accepting any caller. It now needs a shared secret, which is made here inside the
-- database and never leaves it except in the header of the database's own calls to the function
-- (the 5-minute schedule, and the pay page's nudge below). Nobody handles it by hand.
-- The pay page no longer calls sepay-pull itself: it calls request_payment_check(), which only a
-- logged-in buyer with a waiting order can use, at most once every 5 seconds overall.

insert into private.meta (key, value) values ('sepay_pull_secret', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;

drop function public.sepay_pull_begin();

/**
 * The catch-up pull asks whether to go. Refuses without the right secret; otherwise at most once
 * every 5 seconds overall. Answers { go, cursor, waiting } or { go: false, refused: true }.
 */
create function public.sepay_pull_begin(p_secret text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_secret text := (select value from private.meta where key = 'sepay_pull_secret');
  v_last timestamptz;
begin
  if p_secret is null or v_secret is null or p_secret <> v_secret then
    return jsonb_build_object('go', false, 'refused', true);
  end if;
  perform pg_advisory_xact_lock(727002);
  select value::timestamptz into v_last from private.meta where key = 'sepay_last_pull_at';
  if v_last is not null and v_last > now() - interval '5 seconds' then
    return jsonb_build_object('go', false);
  end if;
  insert into private.meta (key, value) values ('sepay_last_pull_at', now()::text)
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('go', true,
    'cursor', (select value from private.meta where key = 'sepay_last_id'),
    'waiting', exists (select 1 from public.orders where status = 'held' and hold_expires_at > private.app_now()));
end $$;
revoke all on function public.sepay_pull_begin(text) from public, anon, authenticated;
grant execute on function public.sepay_pull_begin(text) to service_role;

-- The database's own call to sepay-pull, now with the secret. Answers whether a call was queued:
-- false where pg_net is missing (a plain local Postgres) or the address is not set.
drop function private.request_sepay_pull();
create function private.request_sepay_pull() returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_url text := (select functions_url from public.settings);
  v_secret text := (select value from private.meta where key = 'sepay_pull_secret');
begin
  if v_url is null or v_secret is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return false;
  end if;
  perform net.http_post(url := v_url || '/sepay-pull', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pull-secret', v_secret));
  return true;
end $$;
revoke all on function private.request_sepay_pull() from public, anon, authenticated;

/**
 * The pay page's nudge while it waits: asks for a payment check now. Only for a logged-in buyer with an
 * order inside its hold, and at most once every 5 seconds overall; otherwise answers why not.
 */
create function public.request_payment_check() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_last timestamptz;
begin
  if not exists (select 1 from public.orders where user_id = v_uid and status = 'held' and hold_expires_at > private.app_now()) then
    return jsonb_build_object('requested', false, 'reason', 'no_waiting_order');
  end if;
  perform pg_advisory_xact_lock(727003);
  select value::timestamptz into v_last from private.meta where key = 'sepay_last_nudge_at';
  if v_last is not null and v_last > now() - interval '5 seconds' then
    return jsonb_build_object('requested', false, 'reason', 'too_soon');
  end if;
  insert into private.meta (key, value) values ('sepay_last_nudge_at', now()::text)
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('requested', private.request_sepay_pull());
end $$;
revoke all on function public.request_payment_check() from public, anon, authenticated;
grant execute on function public.request_payment_check() to authenticated;
