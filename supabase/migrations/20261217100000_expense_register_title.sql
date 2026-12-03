-- The list of expense vouchers names each one by its own name (expenses.title), on screen and on paper.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261217100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

-- A new column changes the row type, so the function is made again.
drop function public.expense_register(date, date, uuid, text);

create function public.expense_register(p_from date, p_to date, p_category_id uuid default null, p_status text default null)
returns table (expense_id uuid, doc_no text, expense_date date, title text, category_en text, category_ur text, description text, payee text, method public.payment_method, reference text,
               account text, vehicle text, job_no text, amount numeric, has_receipt boolean, status text, recorded_by text, decided_by text, decided_at timestamptz, reason text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_permission('expenses.view');
  return query
  select e.id, e.doc_no, e.expense_date, e.title, c.name_en, c.name_ur, e.description, e.payee, e.method, e.reference, coalesce(private.people_names(e.contributors), fa.name), v.registration_no, j.doc_no, e.amount, e.receipt_path is not null,
         x.state, r.full_name, d.full_name, e.posted_at, e.void_reason
    from public.expenses e
    cross join lateral (select case when e.status = 'void' and e.journal_entry_id is null then 'rejected' else e.status::text end as state) x
    join public.expense_categories c on c.id = e.category_id
    join public.financial_accounts fa on fa.id = e.financial_account_id
    left join public.vehicles v on v.id = e.vehicle_id
    left join public.sol_jobs j on j.id = e.sol_job_id
    left join public.profiles r on r.id = e.created_by
    left join public.profiles d on d.id = e.posted_by
   where e.expense_date between p_from and p_to
     and (p_category_id is null or c.id = p_category_id) and (p_status is null or x.state = p_status)
   order by e.expense_date desc, e.doc_no desc;
end;
$$;

revoke execute on function public.expense_register(date, date, uuid, text) from public, anon;
grant execute on function public.expense_register(date, date, uuid, text) to authenticated;
