-- An expense category typed in on the voucher itself, for an expense the list does not have yet.
-- It is booked like "Other expenses" and can be renamed or given its own account later under Categories.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261213100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

create function public.add_expense_category(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_found public.expense_categories%rowtype;
  v_gl uuid;
  v_base text;
  v_code text;
  v_n int := 1;
  v_id uuid;
begin
  perform private.require_permission('expenses.post');
  if v_name = '' or length(v_name) > 80 then
    raise exception 'Write the name of the expense, up to 80 letters' using errcode = '22023';
  end if;
  -- The same name again is the same category.
  select * into v_found from public.expense_categories
   where lower(name_en) = lower(v_name) or lower(name_ur) = lower(v_name)
   order by is_active desc limit 1;
  if v_found.id is not null then
    if v_found.is_payroll then raise exception 'Salaries are recorded in Payroll, so that they are counted once' using errcode = '23514'; end if;
    if not v_found.is_active then update public.expense_categories set is_active = true where id = v_found.id; end if;
    return v_found.id;
  end if;
  select gl_account_id into v_gl from public.expense_categories where code = 'MISC';
  if v_gl is null then raise exception 'The "Other expenses" category is missing' using errcode = 'P0002'; end if;
  v_base := trim(both '_' from left(regexp_replace(upper(v_name), '[^A-Z0-9]+', '_', 'g'), 24));
  if v_base !~ '^[A-Z]' then v_base := trim(both '_' from 'EXP_' || v_base); end if;
  v_code := v_base;
  while exists (select 1 from public.expense_categories where code = v_code) loop
    v_n := v_n + 1;
    v_code := v_base || '_' || v_n;
  end loop;
  insert into public.expense_categories (code, name_en, name_ur, gl_account_id) values (v_code, v_name, v_name, v_gl) returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.add_expense_category(text) from public, anon;
grant execute on function public.add_expense_category(text) to authenticated;
