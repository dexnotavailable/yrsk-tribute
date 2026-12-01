-- The seat map and a buyer's own order update live through Supabase Realtime (row-level security
-- still decides who sees which rows). Expired holds are swept every minute where pg_cron exists;
-- every booking call also sweeps, so the schedule only keeps the live seat map fresh.

alter publication supabase_realtime add table public.seats, public.orders;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $cron$select cron.schedule('yrsk-release-expired-holds', '* * * * *', 'select public.release_expired_holds()')$cron$;
  end if;
end $$;
