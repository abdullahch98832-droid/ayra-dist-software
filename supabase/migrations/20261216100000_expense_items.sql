-- Several things bought on one expense voucher: each with its name, quantity and price, adding up to
-- the voucher's amount. The voucher is still one entry in the accounts, in its one category.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261216100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

alter table public.expenses add column items jsonb not null default '[]'::jsonb;
alter table public.expenses add constraint expenses_items_array check (jsonb_typeof(items) = 'array');

-- The items of a voucher, cleaned: a name, a quantity above zero (two decimals at most), a price, and the
-- line amount = quantity x price to the paisa. Together they must make the voucher's amount.
create function private.clean_expense_items(p_items jsonb, p_total numeric) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb := coalesce(p_items, '[]'::jsonb);
  v_out jsonb;
begin
  if jsonb_typeof(v) <> 'array' then raise exception 'Invalid list of items' using errcode = '22023'; end if;
  if jsonb_array_length(v) = 0 then return '[]'::jsonb; end if;
  if jsonb_array_length(v) > 100 then raise exception 'A voucher can have up to 100 items' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(v) c
              where coalesce(trim(c ->> 'name'), '') = '' or length(trim(c ->> 'name')) > 120
                 or coalesce(c ->> 'quantity', '') !~ '^\d{1,9}(\.\d{1,2})?$' or (c ->> 'quantity')::numeric <= 0
                 or coalesce(c ->> 'price', '') !~ '^\d{1,13}(\.\d{1,2})?$') then
    raise exception 'Each item needs a name, a quantity above zero and a price' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('name', trim(c ->> 'name'), 'quantity', (c ->> 'quantity')::numeric(11,2), 'price', (c ->> 'price')::numeric(18,2),
                                      'amount', round((c ->> 'quantity')::numeric * (c ->> 'price')::numeric, 2)) order by o)
    into v_out from jsonb_array_elements(v) with ordinality as x(c, o);
  if (select sum((i ->> 'amount')::numeric) from jsonb_array_elements(v_out) i) <> p_total then
    raise exception 'The items must add up to the amount' using errcode = '22023';
  end if;
  return v_out;
end;
$$;

-- For the printed voucher: amounts as exact text.
create function private.doc_expense_items(p_items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', i ->> 'name', 'quantity', (i ->> 'quantity')::numeric(11,2)::text,
                                               'price', (i ->> 'price')::numeric(18,2)::text, 'amount', (i ->> 'amount')::numeric(18,2)::text) order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as x(i, o);
$$;

revoke execute on function private.clean_expense_items(jsonb, numeric), private.doc_expense_items(jsonb) from public, anon;
grant execute on function private.clean_expense_items(jsonb, numeric), private.doc_expense_items(jsonb) to authenticated;

create or replace function public.record_expense(p_doc jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_request uuid := (p_doc ->> 'client_request_id')::uuid;
  v_id uuid;
begin
  perform private.require_permission('expenses.create');
  select id into v_id from public.expenses where client_request_id = v_request and created_by = auth.uid();
  if v_id is not null then return v_id; end if;
  perform private.check_expense_input(p_doc);
  insert into public.expenses (items, title, expense_date, category_id, amount, financial_account_id, method, reference, payee, description, vehicle_id, sol_job_id, litres, odometer,
                               receipt_path, no_receipt_reason, client_request_id, contributors)
  values (private.clean_expense_items(p_doc -> 'items', (p_doc ->> 'amount')::numeric), nullif(trim(p_doc ->> 'title'), ''), coalesce((p_doc ->> 'date')::date, private.business_today()), (p_doc ->> 'category_id')::uuid, (p_doc ->> 'amount')::numeric, (p_doc ->> 'financial_account_id')::uuid,
          (p_doc ->> 'method')::public.payment_method, nullif(trim(p_doc ->> 'reference'), ''), nullif(trim(p_doc ->> 'payee'), ''), nullif(trim(p_doc ->> 'description'), ''),
          (p_doc ->> 'vehicle_id')::uuid, (p_doc ->> 'sol_job_id')::uuid, (p_doc ->> 'litres')::numeric, (p_doc ->> 'odometer')::bigint,
          nullif(p_doc ->> 'receipt_path', ''), nullif(trim(p_doc ->> 'no_receipt_reason'), ''), v_request, private.clean_contributors(p_doc -> 'contributors', (p_doc ->> 'amount')::numeric))
  returning id into v_id;
  if private.has_permission('expenses.post') then
    perform public.post_expense(v_id);
  end if;
  return v_id;
end;
$$;

create or replace function public.update_expense(p_id uuid, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.expenses%rowtype;
  v_new public.expenses%rowtype;
  v_problem text;
  v_gl uuid;
  v_je uuid;
begin
  if not private.has_permission('expenses.post') then
    perform private.require_permission('expenses.create');
  end if;
  select * into v_old from public.expenses where id = p_id for update;
  if v_old.id is null or not (private.has_permission('expenses.post') or coalesce(v_old.created_by = auth.uid(), false)) then
    raise exception 'Expense not found' using errcode = 'P0002';
  end if;
  if v_old.status <> 'draft' and not (v_old.status = 'posted' and private.has_permission('expenses.post')) then
    raise exception 'Expense % is already %', v_old.doc_no, v_old.status using errcode = '23514';
  end if;
  perform private.check_expense_input(p_doc);
  if (p_doc ->> 'date')::date > private.business_today() then raise exception 'The date cannot be in the future' using errcode = '22023'; end if;

  update public.expenses
     set items = private.clean_expense_items(p_doc -> 'items', (p_doc ->> 'amount')::numeric), title = nullif(trim(p_doc ->> 'title'), ''), expense_date = coalesce((p_doc ->> 'date')::date, expense_date), category_id = (p_doc ->> 'category_id')::uuid, amount = (p_doc ->> 'amount')::numeric,
         financial_account_id = (p_doc ->> 'financial_account_id')::uuid, method = (p_doc ->> 'method')::public.payment_method, reference = nullif(trim(p_doc ->> 'reference'), ''),
         payee = nullif(trim(p_doc ->> 'payee'), ''), description = nullif(trim(p_doc ->> 'description'), ''), vehicle_id = (p_doc ->> 'vehicle_id')::uuid,
         sol_job_id = (p_doc ->> 'sol_job_id')::uuid, litres = (p_doc ->> 'litres')::numeric, odometer = (p_doc ->> 'odometer')::bigint,
         receipt_path = coalesce(nullif(p_doc ->> 'receipt_path', ''), receipt_path), no_receipt_reason = nullif(trim(p_doc ->> 'no_receipt_reason'), ''),
         contributors = private.clean_contributors(p_doc -> 'contributors', (p_doc ->> 'amount')::numeric)
   where id = p_id
  returning * into v_new;

  if v_old.status = 'posted' then
    v_problem := private.expense_problem(v_new);
    if v_problem is not null then raise exception '%', v_problem using errcode = '23514'; end if;
    -- Payee, notes or a receipt do not touch the accounts; the money side and the people's accounts do.
    if (v_new.amount, v_new.category_id, v_new.financial_account_id, v_new.contributors, v_new.expense_date, v_new.description)
       is distinct from (v_old.amount, v_old.category_id, v_old.financial_account_id, v_old.contributors, v_old.expense_date, v_old.description) then
      perform private.reverse_journal(v_old.journal_entry_id, v_old.expense_date, 'Corrected');
      select gl_account_id into v_gl from public.expense_categories where id = v_new.category_id;
      v_je := private.post_journal(v_new.expense_date,
        'Expense ' || v_new.doc_no || ': ' || v_new.description, 'expense', v_new.id,
        jsonb_build_array(jsonb_build_object('account_id', v_gl, 'debit', v_new.amount, 'employee_id', v_new.employee_id))
          || private.money_lines(v_new.financial_account_id, v_new.contributors, 'credit', v_new.amount));
      update public.expenses set journal_entry_id = v_je where id = p_id;
    end if;
  end if;
  return p_id;
end;
$$;

create or replace function private.doc_expense(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'people', private.doc_people(e.contributors), 'number', e.doc_no, 'date', e.expense_date, 'status', case when e.status = 'void' and e.journal_entry_id is null then 'rejected' else e.status::text end, 'method', e.method, 'reference', e.reference,
    'title', e.title, 'items', private.doc_expense_items(e.items), 'payee', e.payee, 'description', e.description, 'void_reason', e.void_reason, 'receipt', e.receipt_path is not null, 'no_receipt_reason', e.no_receipt_reason,
    'category', (select jsonb_build_object('en', c.name_en, 'ur', c.name_ur) from public.expense_categories c where c.id = e.category_id),
    'account', (select f.name from public.financial_accounts f where f.id = e.financial_account_id),
    'vehicle', (select concat_ws(' · ', v.registration_no, v.name) from public.vehicles v where v.id = e.vehicle_id), 'job', (select j.doc_no from public.sol_jobs j where j.id = e.sol_job_id),
    'recorded_by', private.user_label(e.created_by), 'approved_by', case when e.status = 'posted' then private.user_label(e.posted_by) end,
    'totals', jsonb_build_object('total', e.amount::text))
    from public.expenses e where e.id = p_id;
$$;
