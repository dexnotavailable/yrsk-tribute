-- SePay fund ledger ("sao kê") for the #finance Discord widget and staff reconciliation.
-- Captures every incoming and outgoing SePay transfer (plus SePay's reported accumulated balance)
-- once by sepay_id, while keeping personal transfers private by default on a shared account.
-- Drafted and tested locally; do not apply to the hosted project until Dex confirms the account
-- and personal-transfer filtering rules. See docs/api.md.

alter table public.settings
  add column fund_account_label text not null default 'Quỹ BTC · VPBank …2003',
  add column fund_target_vnd int not null default 34000000 check (fund_target_vnd > 0),
  add column fund_dedicated_account boolean not null default false;

-- Every raw SePay bank movement (in and out), stored once by SePay's transaction id.
-- accumulated_vnd is kept for admin reconciliation only and is never exposed by fund_status().
-- category 'personal_ignored' is excluded from fund_status() so personal transfers never leak.
create table public.bank_transactions (
  id bigint generated always as identity primary key,
  sepay_id text not null unique,
  source text not null check (source in ('poll', 'webhook', 'test')),
  direction text not null check (direction in ('in', 'out')),
  amount_vnd int not null check (amount_vnd > 0),
  accumulated_vnd bigint check (accumulated_vnd is null or accumulated_vnd >= 0),
  content text not null default '',
  code text,
  bank_time timestamptz,
  reference text,
  received_at timestamptz not null,
  category text not null check (category in ('fund', 'ticket', 'expense', 'other', 'personal_ignored')),
  payment_id bigint references public.payments (id),
  display_note text,
  classified_at timestamptz,
  classified_by uuid references auth.users (id),
  classification_note text,
  preview boolean not null default true
);

create index bank_transactions_fund
  on public.bank_transactions (coalesce(bank_time, received_at) desc, id desc)
  where category <> 'personal_ignored';
create index bank_transactions_payment on public.bank_transactions (payment_id);
create index bank_transactions_classified_by on public.bank_transactions (classified_by);

alter table public.bank_transactions enable row level security;
revoke all on table public.bank_transactions from anon, authenticated;
revoke all on sequence public.bank_transactions_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Helpers (private schema: not callable by clients)

/**
 * Default category for a new SePay movement.
 * Safe default when fund_dedicated_account is false (shared personal account):
 *   - matched ticket payment -> 'ticket'
 *   - explicit BTC/project marker in note (YRSK, KODOMARE, QUY BTC, CHI BTC) -> 'fund' or 'expense'
 *   - everything else -> 'personal_ignored' (stays private until an admin promotes it)
 * When fund_dedicated_account is true (project-only account):
 *   - matched ticket payment -> 'ticket', any other 'in' -> 'fund', any other 'out' -> 'expense'.
 */
create function private.classify_bank_tx_default(p_direction text, p_content text, p_is_ticket boolean, p_dedicated boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_note text := coalesce(p_content, '');
begin
  if p_is_ticket then
    return 'ticket';
  end if;
  if p_direction = 'in' and v_note ~* '(yrsk|kodomare|qu[yYýÝỳỲỷỶỹỸỵỴ]\s*btc)' then
    return 'fund';
  end if;
  if p_direction = 'out' and v_note ~* '(yrsk|kodomare|chi\s*btc|qu[yYýÝỳỲỷỶỹỸỵỴ]\s*btc)' then
    return 'expense';
  end if;
  if p_dedicated then
    return case when p_direction = 'in' then 'fund' else 'expense' end;
  end if;
  return 'personal_ignored';
end $$;

/** Public-to-team fund widget row (never includes personal_ignored rows or accumulated_vnd). */
create function private.fund_tx_json(t public.bank_transactions) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.sepay_id,
    'direction', t.direction,
    'amountVnd', t.amount_vnd,
    'note', case
      when t.display_note is not null then t.display_note
      when t.category = 'ticket' and t.code is not null then 'Ticket ' || t.code
      else t.content
    end,
    'category', t.category,
    'bankTime', coalesce(t.bank_time, t.received_at)
  )
$$;

/** Admin view of a bank transaction, including raw note, bank balance, and review metadata. */
create function private.bank_tx_json(t public.bank_transactions) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id,
    'sepayId', t.sepay_id,
    'source', t.source,
    'direction', t.direction,
    'amountVnd', t.amount_vnd,
    'accumulatedVnd', t.accumulated_vnd,
    'note', t.content,
    'displayNote', t.display_note,
    'code', t.code,
    'bankTime', t.bank_time,
    'receivedAt', t.received_at,
    'category', t.category,
    'paymentId', t.payment_id,
    'classifiedAt', t.classified_at,
    'classifiedBy', private.staff_name(t.classified_by),
    'classificationNote', t.classification_note
  )
$$;

/** Keep bank_transactions aligned when a ticket payment matches now or via staff attach later. */
create function private.payments_sync_bank_tx() returns trigger language plpgsql set search_path = '' as $$
declare
  v_order_code text;
begin
  if new.status <> 'matched' then
    return null;
  end if;
  select code into v_order_code from public.orders where id = new.order_id;
  update public.bank_transactions bt set
    category = 'ticket',
    payment_id = new.id,
    code = coalesce(v_order_code, bt.code)
  where bt.sepay_id = new.sepay_id
    and bt.classified_by is null;
  return null;
end $$;

create trigger payments_sync_bank_tx
  after insert or update of status, order_id on public.payments
  for each row execute function private.payments_sync_bank_tx();

revoke all on function private.classify_bank_tx_default(text, text, boolean, boolean),
  private.fund_tx_json(public.bank_transactions),
  private.bank_tx_json(public.bank_transactions),
  private.payments_sync_bank_tx() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Hosted-function and pull sync RPCs (service_role only)

/** Track the last successful SePay pull separately so failed pulls never advance lastSyncedAt. */
create or replace function public.sepay_pull_done(p_cursor text, p_error text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_cursor is not null then
    insert into private.meta (key, value) values ('sepay_last_id', p_cursor) on conflict (key) do update set value = excluded.value;
  end if;
  insert into private.meta (key, value) values ('sepay_last_result', jsonb_build_object('at', now(), 'error', p_error)::text)
  on conflict (key) do update set value = excluded.value;
  if p_error is null then
    insert into private.meta (key, value) values ('sepay_last_ok_at', now()::text)
    on conflict (key) do update set value = excluded.value;
  end if;
end $$;

/** Record one SePay movement (in or out) once by sepay_id. Repeats change nothing. */
create function public.record_bank_tx(
  p_sepay_id text,
  p_source text,
  p_direction text,
  p_amount_vnd int,
  p_accumulated_vnd bigint default null,
  p_content text default '',
  p_code text default null,
  p_bank_time timestamptz default null,
  p_reference text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_st public.settings;
  v_payment_id bigint;
  v_order_code text;
  v_code text;
  v_category text;
  v_id bigint;
begin
  if p_sepay_id is null or btrim(p_sepay_id) = '' then raise exception 'sepay_id is required'; end if;
  if p_source not in ('poll', 'webhook') then raise exception 'source is poll or webhook'; end if;
  if p_direction not in ('in', 'out') then raise exception 'direction is in or out'; end if;
  if p_amount_vnd is null or p_amount_vnd <= 0 then raise exception 'amount_vnd must be above 0'; end if;
  if p_accumulated_vnd is not null and p_accumulated_vnd < 0 then raise exception 'accumulated_vnd cannot be negative'; end if;

  perform private.lock_booking();
  select * into v_st from public.settings;

  if p_direction = 'in' then
    select p.id, o.code into v_payment_id, v_order_code
    from public.payments p
    left join public.orders o on o.id = p.order_id
    where p.sepay_id = p_sepay_id and p.status = 'matched';
  end if;

  v_code := coalesce(v_order_code, nullif(btrim(coalesce(p_code, '')), ''));
  v_category := private.classify_bank_tx_default(p_direction, p_content, v_payment_id is not null, v_st.fund_dedicated_account);

  insert into public.bank_transactions (
    sepay_id, source, direction, amount_vnd, accumulated_vnd, content, code,
    bank_time, reference, received_at, category, payment_id, preview
  ) values (
    p_sepay_id, p_source, p_direction, p_amount_vnd, p_accumulated_vnd, left(coalesce(p_content, ''), 500), v_code,
    p_bank_time, nullif(btrim(coalesce(p_reference, '')), ''), v_now, v_category, v_payment_id, v_st.preview_mode
  )
  on conflict (sepay_id) do nothing
  returning id into v_id;

  if v_id is null then
    return jsonb_build_object(
      'duplicate', true,
      'txId', (select id from public.bank_transactions where sepay_id = p_sepay_id),
      'category', (select category from public.bank_transactions where sepay_id = p_sepay_id)
    );
  end if;

  return jsonb_build_object('duplicate', false, 'txId', v_id, 'category', v_category);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Bot and staff RPCs

/** Fund ledger snapshot for the Discord #finance widget (bot 'stats' role and admins). */
create function public.fund_status(p_limit int default 10) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin', 'stats']);
  v_limit int := coalesce(p_limit, 10);
  v_st public.settings;
  v_in bigint;
  v_out bigint;
  v_count int;
  v_pull_ok timestamptz;
  v_tx_max timestamptz;
  v_recent jsonb;
begin
  if v_limit < 1 or v_limit > 50 then
    perform private.fail(400, 'bad_request', 'limit must be between 1 and 50', '{"field": "limit"}');
  end if;
  select * into v_st from public.settings;

  select
    coalesce(sum(amount_vnd) filter (where direction = 'in'), 0)::bigint,
    coalesce(sum(amount_vnd) filter (where direction = 'out'), 0)::bigint,
    count(*)::int,
    max(received_at)
  into v_in, v_out, v_count, v_tx_max
  from public.bank_transactions
  where category <> 'personal_ignored';

  v_pull_ok := (select value::timestamptz from private.meta where key = 'sepay_last_ok_at');

  select coalesce(jsonb_agg(private.fund_tx_json(x) order by coalesce(x.bank_time, x.received_at) desc, x.id desc), '[]'::jsonb)
  into v_recent
  from (
    select *
    from public.bank_transactions
    where category <> 'personal_ignored'
    order by coalesce(bank_time, received_at) desc, id desc
    limit v_limit
  ) x;

  return jsonb_build_object(
    'preview', v_st.preview_mode,
    'accountLabel', v_st.fund_account_label,
    'currency', 'VND',
    'balanceVnd', v_in - v_out,
    'totalInVnd', v_in,
    'totalOutVnd', v_out,
    'targetVnd', v_st.fund_target_vnd,
    'txCount', v_count,
    'lastSyncedAt', greatest(v_pull_ok, v_tx_max),
    'latestTx', v_recent -> 0,
    'recent', v_recent
  );
end $$;

/** Admin view of raw SePay movements, including personal_ignored / unreviewed rows and bank balance. */
create function public.staff_bank_transactions(p_category text default 'all', p_only_unreviewed boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_cat text := coalesce(p_category, 'all');
  v_unreviewed boolean := coalesce(p_only_unreviewed, false);
begin
  if v_cat not in ('all', 'fund', 'ticket', 'expense', 'other', 'personal_ignored') then
    perform private.fail(400, 'bad_request', 'Unknown category', '{"field": "category"}');
  end if;
  return jsonb_build_object('transactions', coalesce((
    select jsonb_agg(private.bank_tx_json(x) order by coalesce(x.bank_time, x.received_at) desc, x.id desc)
    from (
      select * from public.bank_transactions t
      where (v_cat = 'all' or t.category = v_cat)
        and (not v_unreviewed or t.classified_by is null)
      order by coalesce(t.bank_time, t.received_at) desc, t.id desc
      limit 200
    ) x), '[]'::jsonb));
end $$;

/** Admin reclassification of a SePay movement (e.g. promote a missed fund transfer or hide a personal one). */
create function public.classify_bank_tx(
  p_tx_id bigint,
  p_category text,
  p_note text default null,
  p_display_note text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := now();
  v_tx public.bank_transactions;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_display text;
begin
  if p_category is null or p_category not in ('fund', 'ticket', 'expense', 'other', 'personal_ignored') then
    perform private.fail(400, 'bad_request', 'category is fund, ticket, expense, other or personal_ignored', '{"field": "category"}');
  end if;

  perform private.lock_booking();
  select * into v_tx from public.bank_transactions where id = p_tx_id;
  if v_tx.id is null then
    perform private.fail(404, 'not_found', 'No such bank transaction');
  end if;

  v_display := case
    when p_display_note is null then v_tx.display_note
    else nullif(left(btrim(p_display_note), 120), '')
  end;

  update public.bank_transactions set
    category = p_category,
    display_note = v_display,
    classified_at = v_now,
    classified_by = v_uid,
    classification_note = coalesce(v_note, classification_note)
  where id = v_tx.id
  returning * into v_tx;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'bank_tx.classify', 'bank_tx ' || v_tx.id,
    jsonb_build_object('sepayId', v_tx.sepay_id, 'category', p_category, 'note', v_note, 'displayNote', v_display)
  );

  return jsonb_build_object('transaction', private.bank_tx_json(v_tx));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants (mirror 20261201100100_rules.sql: revoke default public/anon/authenticated first)

revoke all on function public.sepay_pull_done(text, text),
  public.record_bank_tx(text, text, text, int, bigint, text, text, timestamptz, text),
  public.fund_status(int),
  public.staff_bank_transactions(text, boolean),
  public.classify_bank_tx(bigint, text, text, text) from public, anon, authenticated;

grant execute on function public.sepay_pull_done(text, text),
  public.record_bank_tx(text, text, text, int, bigint, text, text, timestamptz, text) to service_role;

grant execute on function public.fund_status(int),
  public.staff_bank_transactions(text, boolean),
  public.classify_bank_tx(bigint, text, text, text) to authenticated, service_role;
