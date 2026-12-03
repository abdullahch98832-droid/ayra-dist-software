-- Whose account it is: the person a cash or bank account belongs to, so that one person's cash and bank
-- accounts are shown and chosen together. Empty means the account stands for itself.
insert into public.app_settings (key, value, description) values
  ('schema_version', '"20261215100000"', 'Newest database migration applied')
on conflict (key) do update set value = excluded.value;

alter table public.financial_accounts add column holder text check (holder is null or length(trim(holder)) between 1 and 120);
grant insert (holder), update (holder) on public.financial_accounts to authenticated;

create or replace function public.save_financial_account(p_id uuid, p_doc jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_type public.financial_account_type := (p_doc ->> 'account_type')::public.financial_account_type;
begin
  if p_id is null then
    insert into public.financial_accounts (id, name, holder, account_type, notes) values (v_id, trim(p_doc ->> 'name'), nullif(trim(p_doc ->> 'holder'), ''), v_type, p_doc ->> 'notes');
  else
    update public.financial_accounts set name = trim(p_doc ->> 'name'), holder = nullif(trim(p_doc ->> 'holder'), ''), notes = p_doc ->> 'notes', is_active = coalesce((p_doc ->> 'is_active')::boolean, true)
     where id = v_id returning account_type into v_type;
    if not found then raise exception 'Account not found' using errcode = 'P0002'; end if;
  end if;
  if v_type = 'bank' then
    insert into public.financial_account_bank_details (financial_account_id, bank_name, account_title, account_number, iban, branch)
    values (v_id, coalesce(nullif(trim(p_doc ->> 'bank_name'), ''), trim(p_doc ->> 'name')), p_doc ->> 'account_title', p_doc ->> 'account_number', p_doc ->> 'iban', p_doc ->> 'branch')
    on conflict (financial_account_id) do update
      set bank_name = excluded.bank_name, account_title = excluded.account_title, account_number = excluded.account_number, iban = excluded.iban, branch = excluded.branch;
  end if;
  return v_id;
end;
$$;

drop function public.list_payment_accounts();
create function public.list_payment_accounts()
returns table (account_id uuid, name text, account_type public.financial_account_type, masked text, is_active boolean, holder text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not (private.has_permission('receivables.collect') or private.has_permission('receivables.post') or private.has_permission('payables.pay')
          or private.has_permission('company.pay') or private.has_permission('expenses.create') or private.has_permission('expenses.view')) then
    perform private.require_permission('cash_bank.view');
  end if;
  return query
  select fa.id, fa.name, fa.account_type, private.mask_account(coalesce(b.account_number, b.iban)), fa.is_active, fa.holder
    from public.financial_accounts fa left join public.financial_account_bank_details b on b.financial_account_id = fa.id
   -- One person's accounts together: cash first, then bank.
   order by coalesce(fa.holder, fa.name), fa.account_type, fa.name;
end;
$$;

revoke execute on function public.list_payment_accounts() from public, anon;
grant execute on function public.list_payment_accounts() to authenticated;

create or replace function private.clean_contributors(p_contrib jsonb, p_total numeric) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v jsonb := coalesce(p_contrib, '[]'::jsonb);
begin
  if jsonb_typeof(v) <> 'array' then raise exception 'Invalid list of people' using errcode = '22023'; end if;
  if jsonb_array_length(v) = 0 then return '[]'::jsonb; end if;
  if jsonb_array_length(v) = 1 then raise exception 'List two people or more, or choose the one account' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(v) c
              where not exists (select 1 from public.financial_accounts f where f.id::text = c ->> 'account_id')
                 or coalesce((c ->> 'amount')::numeric, 0) <= 0) then
    raise exception 'Choose the account of each person and an amount above zero' using errcode = '22023';
  end if;
  if (select count(distinct c ->> 'account_id') from jsonb_array_elements(v) c) <> jsonb_array_length(v) then
    raise exception 'Each person can be listed once' using errcode = '22023';
  end if;
  if (select sum((c ->> 'amount')::numeric) from jsonb_array_elements(v) c) <> p_total then
    raise exception 'The people''s amounts must add up to the total' using errcode = '22023';
  end if;
  -- Each share named by its person, and the account when the person has more than one: "Aftab Chattha · UBL".
  return (select jsonb_agg(jsonb_build_object('account_id', f.id,
                             'name', case when f.holder is not null and f.holder <> f.name then f.holder || ' · ' || f.name else f.name end,
                             'amount', round((c ->> 'amount')::numeric, 2)) order by o)
            from jsonb_array_elements(v) with ordinality as x(c, o) join public.financial_accounts f on f.id = (c ->> 'account_id')::uuid);
end;
$$;
