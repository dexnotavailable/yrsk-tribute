create function public.staff_projection_receipts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days jsonb;
begin
  perform private.require_role(array['admin']);
  if private.is_preview() is not false then
    return jsonb_build_object('preview', true, 'byDay', '[]'::jsonb);
  end if;

  with matched as (
    select p.order_id, p.amount_vnd, coalesce(p.bank_time, p.received_at) as received_at
    from public.payments p
    join public.orders o on o.id = p.order_id
    where p.status = 'matched' and p.source in ('poll', 'webhook')
      and not p.preview and not o.preview
  ), cash as (
    select (received_at at time zone 'Asia/Ho_Chi_Minh')::date as day, sum(amount_vnd) as amount
    from matched
    group by 1
  ), sales as (
    select (o.paid_at at time zone 'Asia/Ho_Chi_Minh')::date as day, count(*) as tickets
    from public.orders o
    join public.tickets t on t.order_id = o.id and t.status = 'valid'
    where o.status = 'paid' and o.paid_at is not null
      and exists (select 1 from matched where matched.order_id = o.id)
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', day, 'matchedVnd', coalesce(amount, 0), 'paidTickets', coalesce(tickets, 0)
  ) order by day), '[]'::jsonb)
  into v_days
  from cash full join sales using (day);

  return jsonb_build_object('preview', false, 'byDay', v_days);
end;
$$;

revoke all on function public.staff_projection_receipts() from public, anon, authenticated;
grant execute on function public.staff_projection_receipts() to authenticated, service_role;
