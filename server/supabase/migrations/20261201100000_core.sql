-- Yorushika tribute: the tables, the rule that one seat is never in two live orders, and who may
-- read what. Clients never write to tables; every change goes through the functions in the next
-- migration. See docs/api.md.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- One row of settings. preview_mode on: test payments work and everything made is tagged preview.
-- clock_offset moves the clock in preview mode only, so the February drop can be tried now.
create table public.settings (
  id boolean primary key default true check (id),
  preview_mode boolean not null default true,
  clock_offset interval not null default interval '0',
  hold_minutes int not null default 15 check (hold_minutes > 0),
  max_seats_per_order int not null default 10 check (max_seats_per_order >= 1),
  order_code_prefix text not null default 'YT' check (order_code_prefix ~ '^[A-Z]{2,5}$'),
  show_date date not null default date '2027-04-11',
  target_tickets int check (target_tickets > 0),
  bank_name text not null default 'VPBank',
  bank_code text not null default 'VPB',
  bank_account text,
  bank_account_name text,
  venue jsonb not null default '{}'::jsonb,
  functions_url text
);
insert into public.settings default values;

-- Staff rights. Everyone not listed here is a buyer. 'stats' is for the bot: it may read stats() only.
create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('door', 'admin', 'stats')),
  created_at timestamptz not null default now()
);

-- The name and phone from someone's first booking, so they never type them twice.
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text,
  phone text,
  preview boolean not null default true,
  created_at timestamptz not null default now()
);

-- The hall. state and hold_expires_at are kept up to date by a trigger so the public seat map can
-- read them, and follow them live, without seeing anything personal.
create table public.seats (
  id text primary key,
  level text not null,
  block text not null,
  row text not null,
  number int not null,
  x numeric not null,
  y numeric not null,
  zone text,
  sort int not null,
  in_layout boolean not null default true,
  blocked boolean not null default false,
  blocked_reason text,
  state text not null default 'free' check (state in ('free', 'held', 'sold', 'blocked')),
  hold_expires_at timestamptz
);

create table public.tiers (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  sort int not null,
  name jsonb not null,
  perks jsonb not null default '{"vi": [], "en": []}'::jsonb,
  vip boolean not null default false,
  quantity int check (quantity >= 0),
  sale_starts_at timestamptz not null,
  sale_ends_at timestamptz,
  opens_after text references public.tiers (id),
  active boolean not null default true,
  source text
);

create table public.tier_prices (
  tier_id text not null references public.tiers (id) on delete cascade,
  starts_at timestamptz not null,
  price_vnd int not null check (price_vnd >= 0),
  primary key (tier_id, starts_at)
);

create table public.orders (
  id bigint generated always as identity primary key,
  code text not null unique,
  user_id uuid not null references auth.users (id),
  status text not null check (status in ('held', 'paid', 'expired', 'cancelled')),
  buyer_name text not null,
  buyer_phone text not null,
  buyer_email text not null,
  total_vnd int not null check (total_vnd >= 0),
  source text,
  preview boolean not null default true,
  created_at timestamptz not null,
  hold_expires_at timestamptz not null,
  paid_at timestamptz,
  closed_at timestamptz
);
create index orders_user on public.orders (user_id);
create index orders_held on public.orders (hold_expires_at) where status = 'held';

-- One row per seat in an order. held: waiting for payment. valid: paid. released: the hold ran out
-- or the order was cancelled. cancelled: by staff.
create table public.tickets (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders (id),
  seat_id text not null references public.seats (id),
  tier_id text not null references public.tiers (id),
  price_vnd int not null check (price_vnd >= 0),
  status text not null check (status in ('held', 'valid', 'released', 'cancelled')),
  holder_name text not null,
  code text unique,
  issued_at timestamptz,
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id),
  created_at timestamptz not null
);
create index tickets_order on public.tickets (order_id);
create index tickets_tier on public.tickets (tier_id);
-- The rule that matters most: one seat is never in two live orders. The database refuses it,
-- whatever the code above it does.
create unique index one_live_ticket_per_seat on public.tickets (seat_id) where status in ('held', 'valid');

-- Every incoming transfer we have seen, once. sepay_id is SePay's transaction id: the duplicate check.
create table public.payments (
  id bigint generated always as identity primary key,
  sepay_id text not null unique,
  source text not null check (source in ('poll', 'webhook', 'test')),
  amount_vnd int not null check (amount_vnd > 0),
  content text not null default '',
  code text,
  bank_time timestamptz,
  reference text,
  received_at timestamptz not null,
  status text not null check (status in ('matched', 'queued', 'dismissed')),
  reason text check (reason in ('no_code', 'unknown_code', 'wrong_amount', 'already_paid', 'seats_taken', 'tier_sold_out')),
  order_id bigint references public.orders (id),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id),
  resolution_note text,
  preview boolean not null default true
);
create index payments_queued on public.payments (id) where status = 'queued';
create index payments_order on public.payments (order_id);

create table public.scans (
  id bigint generated always as identity primary key,
  ticket_id bigint references public.tickets (id),
  by_user uuid not null references auth.users (id),
  at timestamptz not null,
  result text not null check (result in ('ok', 'already_used', 'invalid'))
);
create index scans_ticket on public.scans (ticket_id);

create table public.staff_log (
  id bigint generated always as identity primary key,
  at timestamptz not null,
  user_id uuid references auth.users (id),
  action text not null,
  subject text,
  details jsonb
);

create table private.meta (
  key text primary key,
  value text
);

-- Indexes for the foreign keys the advisors look for.
create index tickets_seat on public.tickets (seat_id);
create index tickets_checked_by on public.tickets (checked_in_by);
create index payments_resolved_by on public.payments (resolved_by);
create index scans_by_user on public.scans (by_user);
create index staff_log_user on public.staff_log (user_id);
create index tiers_opens_after on public.tiers (opens_after);

-- ---------------------------------------------------------------------------------------------
-- Who may read what. Row-level security is on for every table; no client may insert, update or
-- delete anything directly.

alter table public.settings enable row level security;
alter table public.staff enable row level security;
alter table public.profiles enable row level security;
alter table public.seats enable row level security;
alter table public.tiers enable row level security;
alter table public.tier_prices enable row level security;
alter table public.orders enable row level security;
alter table public.tickets enable row level security;
alter table public.payments enable row level security;
alter table public.scans enable row level security;
alter table public.staff_log enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- The seat map is public, without the reason a seat is blocked.
grant select (id, level, block, row, number, x, y, zone, sort, in_layout, state, hold_expires_at) on public.seats to anon, authenticated;
create policy "anyone reads the seat map" on public.seats for select to anon, authenticated using (in_layout);

-- Tier cards are public.
grant select on public.tiers, public.tier_prices to anon, authenticated;
create policy "anyone reads active tiers" on public.tiers for select to anon, authenticated using (active);
create policy "anyone reads prices" on public.tier_prices for select to anon, authenticated using (true);

-- A buyer reads only their own orders, tickets and profile. Staff read through functions.
grant select on public.orders, public.tickets, public.profiles, public.staff to authenticated;
create policy "buyers read their own orders" on public.orders for select to authenticated
  using (user_id = (select auth.uid()));
create policy "buyers read their own tickets" on public.tickets for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));
create policy "people read their own profile" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "people see their own staff role" on public.staff for select to authenticated
  using (user_id = (select auth.uid()));

-- settings, payments, scans and staff_log: row-level security on and no policy, so no client reads
-- them directly at all.
