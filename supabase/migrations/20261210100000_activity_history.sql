-- Access history: who signed in and out and when, and who added, changed or removed an entry.
-- Supabase keeps no sign-in log for this project, so the app records each sign-in, sign-out and
-- automatic sign-out itself. Entries come from audit_logs, which every business table already writes.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261210100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

-- ===========================================================================
-- 1. Sign-ins
-- ===========================================================================
create table public.sign_in_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  -- No foreign key: the history stays when an account is deleted.
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('sign_in', 'sign_out', 'timed_out')),
  ip text check (length(ip) <= 64),
  user_agent text check (length(user_agent) <= 400)
);
create index sign_in_events_occurred_idx on public.sign_in_events (occurred_at desc);
create index sign_in_events_user_idx on public.sign_in_events (user_id, occurred_at desc);

-- Each user writes only their own events and cannot choose the time; nobody changes or removes one.
alter table public.sign_in_events enable row level security;
create policy sign_in_events_own_insert on public.sign_in_events for insert to authenticated with check (user_id = auth.uid());
create policy sign_in_events_audit_select on public.sign_in_events for select to authenticated using (private.has_permission('audit.view'));
revoke all on public.sign_in_events from public, anon, authenticated;
grant select on public.sign_in_events to authenticated;
grant insert (kind, ip, user_agent) on public.sign_in_events to authenticated;

create function public.sign_in_history(p_from date, p_to date, p_user_id uuid default null)
returns table (id bigint, occurred_at timestamptz, user_id uuid, full_name text, email text, kind text, ip text, user_agent text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_permission('audit.view');
  return query
  select e.id, e.occurred_at, e.user_id, p.full_name, u.email::text, e.kind, e.ip, e.user_agent
    from public.sign_in_events e
    left join public.profiles p on p.id = e.user_id
    left join auth.users u on u.id = e.user_id
   where (e.occurred_at at time zone 'Asia/Karachi')::date between p_from and p_to
     and (p_user_id is null or e.user_id = p_user_id)
   order by e.occurred_at desc
   limit 1000;
end;
$$;

-- ===========================================================================
-- 2. Entries: added, changed, posted, voided or removed, and by whom
-- ===========================================================================
-- The documents and records people work with. Lines of a document, allocations, salaries,
-- bank details and access tables are left out (access has its own history).
create function private.entry_tables() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'customers', 'products', 'product_categories', 'brands', 'units', 'warehouses', 'suppliers', 'employees', 'order_takers', 'drivers', 'vehicles',
    'financial_accounts', 'expense_categories', 'chart_of_accounts',
    'sales_orders', 'sales_invoices', 'deliveries', 'customer_payments', 'customer_returns', 'customer_notes', 'cash_deposits',
    'purchase_orders', 'goods_receipts', 'supplier_invoices', 'supplier_returns', 'supplier_payments', 'company_extra_payments',
    'stock_adjustments', 'stock_transfers', 'stock_counts',
    'expenses', 'cash_vouchers', 'fund_transfers', 'cash_closings', 'bank_reconciliations', 'account_openings', 'journal_entries',
    'payroll_runs', 'salary_payments', 'employee_advances',
    'sol_jobs', 'sol_deliveries', 'sol_returns', 'sol_trips'
  ]::text[];
$$;

-- Columns the system fills in itself; a change in these alone is not a change someone made.
create function private.entry_bookkeeping() returns text[]
language sql immutable set search_path = '' as $$
  select array['updated_at', 'updated_by', 'created_at', 'created_by', 'journal_entry_id', 'posted_at', 'posted_by', 'requested_allocations',
               'cost_total', 'cost_amount', 'total_amount', 'subtotal', 'tax_total', 'discount_total', 'reversed_by', 'status_changed_at']::text[];
$$;

create function public.entry_history(p_from date, p_to date, p_user_id uuid default null, p_table text default null)
returns table (id bigint, occurred_at timestamptz, user_id uuid, full_name text, table_name text, record_id text, action text,
               label text, amount numeric, status_from text, status_to text, reason text, changed text[])
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_permission('audit.view');
  return query
  select a.id, a.occurred_at, a.user_id, p.full_name, a.table_name, a.record_id,
         case a.action when 'INSERT' then 'added' when 'DELETE' then 'removed'
              else case when (a.new_data ->> 'status') is distinct from (a.old_data ->> 'status') then 'status' else 'changed' end end,
         coalesce(d ->> 'doc_no', d ->> 'invoice_number', d ->> 'name', d ->> 'name_en', d ->> 'full_name', d ->> 'registration_no', d ->> 'employee_code', d ->> 'code'),
         -- Amounts only of money documents; never costs, purchase prices or salaries.
         case when a.table_name in ('expenses', 'customer_payments', 'supplier_payments', 'cash_deposits', 'cash_vouchers', 'company_extra_payments', 'fund_transfers',
                                    'sales_invoices', 'sales_orders', 'customer_notes', 'employee_advances')
              then coalesce(d ->> 'amount', d ->> 'total_amount')::numeric end,
         a.old_data ->> 'status', a.new_data ->> 'status', nullif(a.new_data ->> 'void_reason', ''),
         x.changed
    from public.audit_logs a
    cross join lateral (select coalesce(a.new_data, a.old_data) as d) r
    cross join lateral (select coalesce(array_agg(k order by k), '{}') as changed
                          from jsonb_object_keys(coalesce(a.new_data, '{}'::jsonb)) k
                         where a.action = 'UPDATE' and (a.new_data -> k) is distinct from (a.old_data -> k) and k <> all (private.entry_bookkeeping())) x
    left join public.profiles p on p.id = a.user_id
   where a.table_name = any (private.entry_tables())
     and (a.occurred_at at time zone 'Asia/Karachi')::date between p_from and p_to
     and (p_user_id is null or a.user_id = p_user_id)
     and (p_table is null or a.table_name = p_table)
     -- Postings make their own journal entries; only the ones typed in by hand are entries.
     and not (a.table_name = 'journal_entries' and coalesce(d ->> 'source_type', '') <> 'manual')
     -- An update the system made after saving (a posting reference, a total) is not shown on its own.
     and not (a.action = 'UPDATE' and cardinality(x.changed) = 0)
   order by a.occurred_at desc, a.id desc
   limit 1000;
end;
$$;

revoke execute on function public.sign_in_history(date, date, uuid), public.entry_history(date, date, uuid, text),
  private.entry_tables(), private.entry_bookkeeping() from public, anon;
grant execute on function public.sign_in_history(date, date, uuid), public.entry_history(date, date, uuid, text) to authenticated;
