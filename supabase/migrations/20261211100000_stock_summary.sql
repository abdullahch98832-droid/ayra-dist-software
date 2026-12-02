-- Received and sold: for every product, what was in stock at the start of a period, what came in
-- from Ayra (the company) or a vendor, what went back, what was sold or returned by customers,
-- other changes (opening stock, transfers, adjustments, write-offs) and what remains.
-- Read from the stock movements only, so remaining = start + all changes, and it is the stock on hand.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261211100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

create function public.stock_summary(p_from date, p_to date, p_warehouse_id uuid default null)
returns table (product_id uuid, sku text, name_en text, name_ur text, unit_en text, unit_ur text, category_en text, category_ur text,
               opening bigint, from_company bigint, from_vendors bigint, to_company bigint, to_vendors bigint,
               sold bigint, customer_returns bigint, other bigint, closing bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_permission('inventory.view');
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a period whose start is not after its end' using errcode = '22023';
  end if;
  return query
  with m as (
    select sm.product_id, sm.movement_date < p_from as before, sm.movement_type::text as kind, sm.quantity as q,
           coalesce(gs.is_principal, rs.is_principal, false) as principal
      from public.stock_movements sm
      left join public.goods_receipts g on sm.source_type = 'goods_receipt' and g.id = sm.source_id
      left join public.suppliers gs on gs.id = g.supplier_id
      left join public.supplier_returns r on sm.source_type = 'supplier_return' and r.id = sm.source_id
      left join public.suppliers rs on rs.id = r.supplier_id
     where sm.movement_date <= p_to and (p_warehouse_id is null or sm.warehouse_id = p_warehouse_id)
  ),
  totals as (
    select m.product_id,
           coalesce(sum(q) filter (where before), 0) as opening,
           coalesce(sum(q) filter (where not before and kind = 'purchase_receipt' and principal), 0) as from_company,
           coalesce(sum(q) filter (where not before and kind = 'purchase_receipt' and not principal), 0) as from_vendors,
           coalesce(-sum(q) filter (where not before and kind = 'purchase_return' and principal), 0) as to_company,
           coalesce(-sum(q) filter (where not before and kind = 'purchase_return' and not principal), 0) as to_vendors,
           coalesce(-sum(q) filter (where not before and kind in ('sale', 'sol_issue')), 0) as sold,
           coalesce(sum(q) filter (where not before and kind in ('sales_return', 'sol_return')), 0) as customer_returns,
           coalesce(sum(q) filter (where not before and kind in ('opening', 'transfer_in', 'transfer_out', 'adjustment_in', 'adjustment_out', 'write_off')), 0) as other,
           coalesce(sum(q), 0) as closing
      from m
     group by m.product_id
  )
  select p.id, p.sku, p.name_en, p.name_ur, u.name_en, u.name_ur, c.name_en, c.name_ur,
         t.opening::bigint, t.from_company::bigint, t.from_vendors::bigint, t.to_company::bigint, t.to_vendors::bigint,
         t.sold::bigint, t.customer_returns::bigint, t.other::bigint, t.closing::bigint
    from totals t
    join public.products p on p.id = t.product_id
    join public.units u on u.id = p.base_unit_id
    left join public.product_categories c on c.id = p.category_id
   order by p.name_en;
end;
$$;

revoke execute on function public.stock_summary(date, date, uuid) from public, anon;
grant execute on function public.stock_summary(date, date, uuid) to authenticated;
