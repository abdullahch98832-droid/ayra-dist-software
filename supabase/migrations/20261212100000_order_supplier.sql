-- Which supplier (one of our own staff who takes goods to the shops) will supply a sales order.
-- Chosen on the order; dispatch starts from it and can still change it on the delivery.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261212100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

alter table public.sales_orders add column supplied_by uuid references public.order_takers (employee_id);
create index sales_orders_supplied_by_idx on public.sales_orders (supplied_by) where supplied_by is not null;
-- Only an active supplier, as on deliveries.
create trigger guard_supplied_by before insert or update of supplied_by on public.sales_orders for each row execute function private.guard_supplied_by();
grant insert (supplied_by), update (supplied_by) on public.sales_orders to authenticated;

create or replace function public.save_sales_order(p_id uuid, p_doc jsonb, p_lines jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_request uuid := (p_doc ->> 'client_request_id')::uuid;
begin
  perform private.require_lines(p_lines);
  if v_id is null then
    select id into v_id from public.sales_orders where client_request_id = v_request;
    if v_id is not null then return v_id; end if;
    insert into public.sales_orders (customer_id, order_taker_id, supplied_by, warehouse_id, order_date, required_date, notes, client_request_id)
    values ((p_doc ->> 'customer_id')::uuid, (p_doc ->> 'order_taker_id')::uuid, (p_doc ->> 'supplied_by')::uuid, (p_doc ->> 'warehouse_id')::uuid, (p_doc ->> 'date')::date,
            (p_doc ->> 'required_date')::date, p_doc ->> 'notes', v_request)
    returning id into v_id;
  else
    update public.sales_orders
       set customer_id = (p_doc ->> 'customer_id')::uuid, order_taker_id = (p_doc ->> 'order_taker_id')::uuid, supplied_by = (p_doc ->> 'supplied_by')::uuid,
           warehouse_id = (p_doc ->> 'warehouse_id')::uuid, order_date = (p_doc ->> 'date')::date,
           required_date = (p_doc ->> 'required_date')::date, notes = p_doc ->> 'notes'
     where id = v_id and status in ('draft', 'submitted');
    perform private.require_draft(found);
    delete from public.sales_order_items where sales_order_id = v_id;
  end if;
  insert into public.sales_order_items (sales_order_id, product_id, unit_id, quantity, unit_price, discount_amount)
  select v_id, l.product_id, l.unit_id, l.quantity, l.unit_price, coalesce(l.discount_amount, 0)
    from jsonb_to_recordset(p_lines) as l(product_id uuid, unit_id uuid, quantity bigint, unit_price numeric, discount_amount numeric);
  return v_id;
end;
$$;
