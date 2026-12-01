-- The catch-up pull of SePay's payment list every 5 minutes, where pg_cron and pg_net exist (the
-- hosted project; skipped on a plain local Postgres). It calls the sepay-pull hosted function at
-- settings.functions_url and does nothing while that is empty. The pay page also asks for a pull
-- while an order waits, and SePay's webhook is the instant route; this is the safety net.

-- The project's hosted-function address. Public, not a secret; also recorded in deploy/settings.md.
update public.settings set functions_url = 'https://mcrpmomjdmwayjolelni.supabase.co/functions/v1' where functions_url is null;

create function private.request_sepay_pull() returns void language plpgsql security definer set search_path = '' as $$
declare v_url text := (select functions_url from public.settings);
begin
  if v_url is null then return; end if;
  perform net.http_post(url := v_url || '/sepay-pull', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;
revoke all on function private.request_sepay_pull() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
    execute $cron$select cron.schedule('yrsk-sepay-pull', '*/5 * * * *', 'select private.request_sepay_pull()')$cron$;
  end if;
end $$;
