-- Dex decisions (4 Dec 2026):
-- 1. VPBank …2003 is used exclusively for Kodomare funds: default fund_dedicated_account to true
--    and set the neutral label 'Quỹ sự kiện' so no bank details appear in #finance.
-- 2. Survey coupons support percentage-off discounts plus lenient dual account-bound & shareable
--    usage (discount_pct nullable until locked, shareable = true, max_uses = 2, uses_count = 0).

update public.settings
set fund_dedicated_account = true,
    fund_account_label = 'Quỹ sự kiện';

alter table public.settings
  alter column fund_dedicated_account set default true;

alter table public.coupons
  add column discount_pct smallint check (discount_pct between 1 and 100),
  add column shareable boolean not null default true,
  add column max_uses int not null default 2 check (max_uses >= 1),
  add column uses_count int not null default 0 check (uses_count >= 0);

create or replace function private.coupon_json(c public.coupons) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', c.code,
    'source', c.source,
    'discountVnd', c.discount_vnd,
    'discountPct', c.discount_pct,
    'shareable', c.shareable,
    'maxUses', c.max_uses,
    'usesCount', c.uses_count,
    'status', c.status,
    'createdAt', c.created_at
  )
$$;

revoke all on function private.coupon_json(public.coupons) from public, anon, authenticated;
