-- 20261217180000_platform_accounting_complete.sql
--
-- Completes the Admin Accounting module for SaaS financial operations & CA audits:
--   1. Accounts Receivable (1190), Fixed Assets (1510), Accumulated Depreciation (1590),
--      Payment Gateway & Bank Charges (5080), and Depreciation Expense (5085).
--   2. Accounts Payable: Vendor Bills (`platform_finance_bills`) & Bill Payments
--      (`platform_finance_bill_payments`) with automatic accrual + settlement journals.
--   3. Accounts Receivable: Agency B2B Invoices (`platform_finance_receivables`) &
--      Collections (`platform_finance_receivable_payments`).
--   4. Fixed Asset purchases (`entry_type = 'asset_purchase'`) capitalized on Balance Sheet.
--   5. Books Lock Date (`platform_settings.finance_lock_date`) protecting closed periods.
--   6. Cash Flow Statement & GST/VAT Tax Summary RPCs + expanded `platform_finance_summary()`.

-- -----------------------------------------------------------------------------
-- 1. Extend Chart of Accounts subtypes & seed missing CA accounts
-- -----------------------------------------------------------------------------

alter table public.platform_finance_accounts
  drop constraint if exists platform_finance_accounts_sub_type_check;

alter table public.platform_finance_accounts
  add constraint platform_finance_accounts_sub_type_check check (sub_type in (
    'cash', 'bank', 'gateway', 'partner_wallet', 'receivable', 'tax_input', 'fixed_asset', 'accumulated_depreciation', 'other_asset',
    'tax_payable', 'payable', 'other_liability',
    'capital', 'drawings',
    'subscription_revenue', 'other_income', 'sales_refund',
    'operating_expense', 'other'
  ));

insert into public.platform_finance_accounts (code, name, account_type, sub_type, normal_balance, is_system, notes)
values
  ('1190', 'Accounts Receivable (Unpaid Invoices)', 'asset', 'receivable',               'debit',  true, 'Open B2B / agency invoices awaiting payment.'),
  ('1510', 'Computer, Equipment & Fixed Assets',    'asset', 'fixed_asset',              'debit',  true, 'Laptops, servers, phones and office hardware capitalized as assets.'),
  ('1590', 'Accumulated Depreciation',              'asset', 'accumulated_depreciation', 'credit', true, 'Contra-asset accumulating depreciation on equipment.'),
  ('5080', 'Payment Gateway & Bank Charges',        'expense','operating_expense',       'debit',  true, 'Razorpay MDR fees, FX markups, NEFT/IMPS and bank charges.'),
  ('5085', 'Depreciation Expense',                  'expense','operating_expense',       'debit',  true, 'Periodic depreciation on fixed assets.')
on conflict do nothing;

-- Re-sync `platform_finance_upsert_account` to permit fixed_asset / accumulated_depreciation
create or replace function public.platform_finance_upsert_account(
  p_id                   uuid default null,
  p_code                 text default '',
  p_name                 text default '',
  p_account_type         text default 'asset',
  p_sub_type             text default 'bank',
  p_bank_name            text default null,
  p_account_number_last4 text default null,
  p_default_currency     public.currency_code default 'INR',
  p_notes                text default null,
  p_is_active            boolean default true
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code       text := upper(btrim(coalesce(p_code, '')));
  v_name       text := btrim(coalesce(p_name, ''));
  v_type       text := lower(btrim(coalesce(p_account_type, '')));
  v_sub        text := lower(btrim(coalesce(p_sub_type, '')));
  v_norm       text;
  v_bank       text := nullif(btrim(coalesce(p_bank_name, '')), '');
  v_last4      text := nullif(btrim(coalesce(p_account_number_last4, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_existing   public.platform_finance_accounts%rowtype;
  v_id         uuid;
begin
  perform app.assert_platform_operator();

  if char_length(v_code) < 2 or char_length(v_code) > 24 then
    raise exception 'Account code must be 2 to 24 characters.' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'Account name must be 1 to 120 characters.' using errcode = '22023';
  end if;
  if v_type not in ('asset', 'liability', 'equity', 'income', 'expense') then
    raise exception 'Choose a valid account type.' using errcode = '22023';
  end if;
  if v_sub not in (
    'cash', 'bank', 'gateway', 'partner_wallet', 'receivable', 'tax_input', 'fixed_asset', 'accumulated_depreciation', 'other_asset',
    'tax_payable', 'payable', 'other_liability',
    'capital', 'drawings',
    'subscription_revenue', 'other_income', 'sales_refund',
    'operating_expense', 'other'
  ) then
    raise exception 'Choose a valid account subtype.' using errcode = '22023';
  end if;

  v_norm := case
    when v_sub in ('drawings', 'sales_refund') then 'debit'
    when v_sub = 'accumulated_depreciation' then 'credit'
    when v_type in ('asset', 'expense') then 'debit'
    else 'credit'
  end;

  if p_id is null then
    if exists (select 1 from public.platform_finance_accounts a where upper(a.code) = v_code) then
      raise exception 'An account with code % already exists.', v_code using errcode = '23505';
    end if;

    insert into public.platform_finance_accounts (
      code, name, account_type, sub_type, normal_balance,
      bank_name, account_number_last4, default_currency,
      is_system, is_active, notes, created_by
    )
    values (
      v_code, v_name, v_type, v_sub, v_norm,
      v_bank, v_last4, coalesce(p_default_currency, 'INR'),
      false, coalesce(p_is_active, true), v_notes, (select auth.uid())
    )
    returning id into v_id;
    return v_id;
  end if;

  select * into v_existing from public.platform_finance_accounts a where a.id = p_id;
  if v_existing.id is null then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.platform_finance_accounts a where upper(a.code) = v_code and a.id <> p_id) then
    raise exception 'Another account already uses code %.', v_code using errcode = '23505';
  end if;

  update public.platform_finance_accounts
     set code                 = case when v_existing.is_system then v_existing.code else v_code end,
         name                 = v_name,
         account_type         = case when v_existing.is_system then v_existing.account_type else v_type end,
         sub_type             = case when v_existing.is_system then v_existing.sub_type else v_sub end,
         normal_balance       = case when v_existing.is_system then v_existing.normal_balance else v_norm end,
         bank_name            = v_bank,
         account_number_last4 = v_last4,
         default_currency     = coalesce(p_default_currency, v_existing.default_currency),
         is_active            = coalesce(p_is_active, true),
         notes                = v_notes
   where id = p_id
   returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.platform_finance_upsert_account(
  uuid, text, text, text, text, text, text, public.currency_code, text, boolean
) from public, anon;
grant execute on function public.platform_finance_upsert_account(
  uuid, text, text, text, text, text, text, public.currency_code, text, boolean
) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Books Lock Date (CA period close protection)
-- -----------------------------------------------------------------------------

alter table public.platform_settings
  add column if not exists finance_lock_date date;

create or replace function app.assert_platform_period_open(p_date date)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_lock date;
begin
  if p_date is null then
    return;
  end if;
  select ps.finance_lock_date into v_lock from public.platform_settings ps where ps.id = true;
  if v_lock is not null and p_date <= v_lock then
    raise exception 'Accounting books are locked through %. Choose a later date or clear the lock date.', v_lock
      using errcode = '23514';
  end if;
end;
$$;

revoke all on function app.assert_platform_period_open(date) from public, anon, authenticated;

create or replace function app.guard_platform_journal_lock_trigger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    perform app.assert_platform_period_open(old.entry_date);
    return old;
  end if;
  if tg_op = 'UPDATE' then
    perform app.assert_platform_period_open(old.entry_date);
  end if;
  perform app.assert_platform_period_open(new.entry_date);
  return new;
end;
$$;

revoke all on function app.guard_platform_journal_lock_trigger() from public, anon, authenticated;

drop trigger if exists platform_finance_journals_lock_guard on public.platform_finance_journals;
create trigger platform_finance_journals_lock_guard
  before insert or update or delete on public.platform_finance_journals
  for each row execute function app.guard_platform_journal_lock_trigger();

create or replace function public.platform_finance_get_lock_date()
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lock date;
begin
  perform app.assert_platform_operator();
  select ps.finance_lock_date into v_lock from public.platform_settings ps where ps.id = true;
  return v_lock;
end;
$$;

revoke all on function public.platform_finance_get_lock_date() from public, anon;
grant execute on function public.platform_finance_get_lock_date() to authenticated;

create or replace function public.platform_finance_set_lock_date(p_lock_date date default null)
returns date
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();
  update public.platform_settings
     set finance_lock_date = p_lock_date,
         updated_at        = now()
   where id = true;
  return p_lock_date;
end;
$$;

revoke all on function public.platform_finance_set_lock_date(date) from public, anon;
grant execute on function public.platform_finance_set_lock_date(date) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Fixed Asset Purchases (`asset_purchase`) on `platform_finance_entries`
-- -----------------------------------------------------------------------------

alter table public.platform_finance_entries
  drop constraint if exists platform_finance_entries_entry_type_check;

alter table public.platform_finance_entries
  add constraint platform_finance_entries_entry_type_check
  check (entry_type in ('expense', 'asset_purchase', 'income', 'deposit', 'withdrawal', 'transfer'));

alter table public.platform_finance_journals
  drop constraint if exists platform_finance_journals_voucher_type_check;

alter table public.platform_finance_journals
  add constraint platform_finance_journals_voucher_type_check check (voucher_type in (
    'expense', 'asset_purchase', 'income', 'transfer', 'capital', 'drawing',
    'subscription_payment', 'subscription_refund',
    'vendor_bill', 'vendor_payment', 'receivable_invoice', 'receivable_payment',
    'journal'
  ));

create or replace function app.sync_platform_entry_journal(p_entry_id uuid)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_e            public.platform_finance_entries%rowtype;
  v_journal_id   uuid;
  v_voucher_type text;
  v_prefix       text;
  v_account_id   uuid;
  v_to_acct_id   uuid;
  v_counter_id   uuid;
  v_tax_input_id uuid := app.platform_account_id_by_code('1210');
  v_tax_out_id   uuid := app.platform_account_id_by_code('2110');
  v_net_minor    bigint;
begin
  select * into v_e from public.platform_finance_entries e where e.id = p_entry_id;
  if v_e.id is null then
    return null;
  end if;

  v_account_id := coalesce(
    v_e.account_id,
    app.ensure_partner_wallet_account(v_e.partner_id),
    app.platform_account_id_by_code('1020')
  );

  v_voucher_type := case v_e.entry_type
    when 'expense'        then 'expense'
    when 'asset_purchase' then 'asset_purchase'
    when 'income'         then 'income'
    when 'deposit'        then 'capital'
    when 'withdrawal'     then 'drawing'
    when 'transfer'       then 'transfer'
  end;

  v_prefix := case v_e.entry_type
    when 'expense'        then 'EXP'
    when 'asset_purchase' then 'FA'
    when 'income'         then 'INC'
    when 'deposit'        then 'CAP'
    when 'withdrawal'     then 'DRW'
    when 'transfer'       then 'TRF'
  end;

  select j.id into v_journal_id
    from public.platform_finance_journals j
   where j.source_entry_id = v_e.id
   limit 1;

  if v_journal_id is null then
    insert into public.platform_finance_journals (
      voucher_no, voucher_type, entry_date, currency, partner_id,
      source_entry_id, reference, narration, created_by
    )
    values (
      app.next_platform_voucher_no(v_prefix),
      v_voucher_type,
      v_e.entry_date,
      v_e.currency,
      v_e.partner_id,
      v_e.id,
      v_e.reference,
      v_e.description,
      v_e.created_by
    )
    returning id into v_journal_id;
  else
    delete from public.platform_finance_journal_lines where journal_id = v_journal_id;
    update public.platform_finance_journals
       set voucher_type = v_voucher_type,
           entry_date   = v_e.entry_date,
           currency     = v_e.currency,
           partner_id   = v_e.partner_id,
           reference    = v_e.reference,
           narration    = v_e.description
     where id = v_journal_id;
  end if;

  v_net_minor := v_e.amount_minor - coalesce(v_e.tax_minor, 0);

  if v_e.entry_type in ('expense', 'asset_purchase') then
    v_counter_id := coalesce(
      v_e.counter_account_id,
      case
        when v_e.entry_type = 'asset_purchase' then app.platform_account_id_by_code('1510')
        else app.platform_expense_account_for_category(v_e.category)
      end
    );
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_journal_id, v_counter_id, v_e.partner_id, v_net_minor, 0, v_e.description),
      (v_journal_id, v_account_id, v_e.partner_id, 0, v_e.amount_minor, 'Paid from account');
    if coalesce(v_e.tax_minor, 0) > 0 and v_tax_input_id is not null then
      insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
      values (v_journal_id, v_tax_input_id, v_e.partner_id, v_e.tax_minor, 0, coalesce(v_e.tax_label, 'Input tax'));
    end if;

  elsif v_e.entry_type = 'income' then
    v_counter_id := coalesce(v_e.counter_account_id, app.platform_account_id_by_code('4020'));
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_journal_id, v_account_id, v_e.partner_id, v_e.amount_minor, 0, 'Received into account'),
      (v_journal_id, v_counter_id, v_e.partner_id, 0, v_net_minor, v_e.description);
    if coalesce(v_e.tax_minor, 0) > 0 and v_tax_out_id is not null then
      insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
      values (v_journal_id, v_tax_out_id, v_e.partner_id, 0, v_e.tax_minor, coalesce(v_e.tax_label, 'Output tax'));
    end if;

  elsif v_e.entry_type = 'deposit' then
    v_counter_id := coalesce(v_e.counter_account_id, app.platform_account_id_by_code('3010'));
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_journal_id, v_account_id, v_e.partner_id, v_e.amount_minor, 0, 'Funds added'),
      (v_journal_id, v_counter_id, v_e.partner_id, 0, v_e.amount_minor, v_e.description);

  elsif v_e.entry_type = 'withdrawal' then
    v_counter_id := coalesce(v_e.counter_account_id, app.platform_account_id_by_code('3020'));
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_journal_id, v_counter_id, v_e.partner_id, v_e.amount_minor, 0, v_e.description),
      (v_journal_id, v_account_id, v_e.partner_id, 0, v_e.amount_minor, 'Withdrawn / payout');

  elsif v_e.entry_type = 'transfer' then
    v_to_acct_id := coalesce(v_e.to_account_id, app.ensure_partner_wallet_account(v_e.to_partner_id));
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_journal_id, v_to_acct_id, v_e.to_partner_id, v_e.amount_minor, 0, 'Transfer in: ' || v_e.description),
      (v_journal_id, v_account_id, v_e.partner_id,    0, v_e.amount_minor, 'Transfer out: ' || v_e.description);
  end if;

  return v_journal_id;
end;
$$;

revoke all on function app.sync_platform_entry_journal(uuid) from public, anon, authenticated;

-- Update `platform_finance_create_entry` to support `'asset_purchase'` too
create or replace function public.platform_finance_create_entry(
  p_entry_type         text,
  p_partner_id         uuid default null,
  p_to_partner_id      uuid default null,
  p_amount_minor       bigint default 0,
  p_currency           public.currency_code default 'INR',
  p_category           text default null,
  p_description        text default '',
  p_reference          text default null,
  p_entry_date         date default null,
  p_account_id         uuid default null,
  p_to_account_id      uuid default null,
  p_counter_account_id uuid default null,
  p_tax_minor          bigint default 0,
  p_tax_label          text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type       text := lower(btrim(coalesce(p_entry_type, '')));
  v_category   text := nullif(btrim(coalesce(p_category, '')), '');
  v_desc       text := btrim(coalesce(p_description, ''));
  v_ref        text := nullif(btrim(coalesce(p_reference, '')), '');
  v_tax_label  text := nullif(btrim(coalesce(p_tax_label, '')), '');
  v_date       date := coalesce(p_entry_date, (now() at time zone 'utc')::date);
  v_tax_minor  bigint := coalesce(p_tax_minor, 0);
  v_account_id uuid := p_account_id;
  v_to_acct_id uuid := p_to_account_id;
  v_ctr_id     uuid := p_counter_account_id;
  v_partner_id uuid := p_partner_id;
  v_to_part_id uuid := p_to_partner_id;
  v_id         uuid;
begin
  perform app.assert_platform_operator();
  perform app.assert_platform_period_open(v_date);

  if v_type not in ('expense', 'asset_purchase', 'income', 'deposit', 'withdrawal', 'transfer') then
    raise exception 'Choose a valid finance entry type.' using errcode = '22023';
  end if;

  if v_partner_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = v_partner_id
  ) then
    raise exception 'Choose a valid partner.' using errcode = '22023';
  end if;

  if v_to_part_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = v_to_part_id
  ) then
    raise exception 'Choose a valid receiving partner.' using errcode = '22023';
  end if;

  if v_account_id is null then
    if v_partner_id is not null then
      v_account_id := app.ensure_partner_wallet_account(v_partner_id);
    else
      v_account_id := app.platform_account_id_by_code('1020');
    end if;
  end if;

  if v_account_id is null or not exists (
    select 1 from public.platform_finance_accounts a where a.id = v_account_id
  ) then
    raise exception 'Choose a valid cash, bank, or partner account.' using errcode = '22023';
  end if;

  if v_partner_id is null then
    select a.partner_id into v_partner_id from public.platform_finance_accounts a where a.id = v_account_id;
  end if;

  if v_type in ('deposit', 'withdrawal') and v_partner_id is null then
    raise exception 'Select which partner this capital contribution or withdrawal belongs to.' using errcode = '22023';
  end if;

  if v_type = 'transfer' then
    if v_to_acct_id is null and v_to_part_id is not null then
      v_to_acct_id := app.ensure_partner_wallet_account(v_to_part_id);
    end if;
    if v_to_acct_id is null or v_to_acct_id = v_account_id or not exists (
      select 1 from public.platform_finance_accounts a where a.id = v_to_acct_id
    ) then
      raise exception 'Choose a different destination cash, bank, or partner account.' using errcode = '22023';
    end if;
    if v_to_part_id is null then
      select a.partner_id into v_to_part_id from public.platform_finance_accounts a where a.id = v_to_acct_id;
    end if;
  else
    v_to_acct_id := null;
    v_to_part_id := null;
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Amount must be greater than zero.' using errcode = '22023';
  end if;
  if v_tax_minor < 0 or v_tax_minor >= p_amount_minor then
    raise exception 'Tax portion must be non-negative and less than total amount.' using errcode = '22023';
  end if;
  if v_type not in ('expense', 'asset_purchase', 'income') then
    v_tax_minor := 0;
    v_tax_label := null;
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 240 then
    raise exception 'Enter a description (up to 240 characters).' using errcode = '22023';
  end if;

  if v_ctr_id is null then
    v_ctr_id := case v_type
      when 'expense'        then app.platform_expense_account_for_category(v_category)
      when 'asset_purchase' then app.platform_account_id_by_code('1510')
      when 'income'         then app.platform_account_id_by_code('4020')
      when 'deposit'        then app.platform_account_id_by_code('3010')
      when 'withdrawal'     then app.platform_account_id_by_code('3020')
      else null
    end;
  end if;

  insert into public.platform_finance_entries (
    entry_type, partner_id, to_partner_id,
    account_id, to_account_id, counter_account_id,
    amount_minor, tax_minor, tax_label, currency,
    category, description, reference, entry_date, created_by
  )
  values (
    v_type, v_partner_id, v_to_part_id,
    v_account_id, v_to_acct_id, v_ctr_id,
    p_amount_minor, v_tax_minor, v_tax_label, coalesce(p_currency, 'INR'),
    case when v_type = 'expense' then coalesce(v_category, 'other') else v_category end,
    v_desc, v_ref, v_date, (select auth.uid())
  )
  returning id into v_id;

  perform app.sync_platform_entry_journal(v_id);
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Accounts Payable: Vendor Bills & Payments
-- -----------------------------------------------------------------------------

create table if not exists public.platform_finance_bills (
  id                 uuid primary key default gen_random_uuid(),
  bill_no            text not null check (char_length(btrim(bill_no)) between 1 and 60),
  vendor_name        text not null check (char_length(btrim(vendor_name)) between 1 and 140),
  bill_date          date not null default (now() at time zone 'utc')::date,
  due_date           date,
  currency           public.currency_code not null default 'INR',
  expense_account_id uuid not null references public.platform_finance_accounts (id) on delete restrict,
  partner_id         uuid references public.platform_finance_partners (id) on delete set null,
  subtotal_minor     bigint not null check (subtotal_minor > 0),
  tax_minor          bigint not null default 0 check (tax_minor >= 0),
  tax_label          text check (tax_label is null or char_length(btrim(tax_label)) <= 40),
  total_minor        bigint not null check (total_minor = subtotal_minor + tax_minor),
  paid_minor         bigint not null default 0 check (paid_minor >= 0 and paid_minor <= total_minor),
  status             text not null default 'open' check (status in ('open', 'partial', 'paid', 'void')),
  description        text not null check (char_length(btrim(description)) between 1 and 240),
  notes              text check (notes is null or char_length(notes) <= 500),
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.platform_finance_bills enable row level security;
revoke all on table public.platform_finance_bills from public, anon, authenticated;
drop policy if exists platform_finance_bills_no_client on public.platform_finance_bills;
create policy platform_finance_bills_no_client on public.platform_finance_bills
  for all to authenticated using (false) with check (false);

drop trigger if exists platform_finance_bills_updated_at on public.platform_finance_bills;
create trigger platform_finance_bills_updated_at
  before update on public.platform_finance_bills
  for each row execute function app.set_updated_at();

create table if not exists public.platform_finance_bill_payments (
  id           uuid primary key default gen_random_uuid(),
  bill_id      uuid not null references public.platform_finance_bills (id) on delete cascade,
  payment_date date not null default (now() at time zone 'utc')::date,
  account_id   uuid not null references public.platform_finance_accounts (id) on delete restrict,
  partner_id   uuid references public.platform_finance_partners (id) on delete set null,
  amount_minor bigint not null check (amount_minor > 0),
  reference    text check (reference is null or char_length(btrim(reference)) <= 120),
  notes        text check (notes is null or char_length(notes) <= 300),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

alter table public.platform_finance_bill_payments enable row level security;
revoke all on table public.platform_finance_bill_payments from public, anon, authenticated;
drop policy if exists platform_finance_bill_payments_no_client on public.platform_finance_bill_payments;
create policy platform_finance_bill_payments_no_client on public.platform_finance_bill_payments
  for all to authenticated using (false) with check (false);

-- -----------------------------------------------------------------------------
-- 5. Accounts Receivable: Agency B2B Invoices & Collections
-- -----------------------------------------------------------------------------

create table if not exists public.platform_finance_receivables (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid references public.organizations (id) on delete set null,
  customer_name     text not null check (char_length(btrim(customer_name)) between 1 and 140),
  invoice_no        text not null check (char_length(btrim(invoice_no)) between 1 and 60),
  issue_date        date not null default (now() at time zone 'utc')::date,
  due_date          date,
  currency          public.currency_code not null default 'INR',
  income_account_id uuid not null references public.platform_finance_accounts (id) on delete restrict,
  subtotal_minor    bigint not null check (subtotal_minor > 0),
  tax_minor         bigint not null default 0 check (tax_minor >= 0),
  tax_label         text check (tax_label is null or char_length(btrim(tax_label)) <= 40),
  total_minor       bigint not null check (total_minor = subtotal_minor + tax_minor),
  collected_minor   bigint not null default 0 check (collected_minor >= 0 and collected_minor <= total_minor),
  status            text not null default 'open' check (status in ('open', 'partial', 'paid', 'void')),
  description       text not null check (char_length(btrim(description)) between 1 and 240),
  notes             text check (notes is null or char_length(notes) <= 500),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.platform_finance_receivables enable row level security;
revoke all on table public.platform_finance_receivables from public, anon, authenticated;
drop policy if exists platform_finance_receivables_no_client on public.platform_finance_receivables;
create policy platform_finance_receivables_no_client on public.platform_finance_receivables
  for all to authenticated using (false) with check (false);

drop trigger if exists platform_finance_receivables_updated_at on public.platform_finance_receivables;
create trigger platform_finance_receivables_updated_at
  before update on public.platform_finance_receivables
  for each row execute function app.set_updated_at();

create table if not exists public.platform_finance_receivable_payments (
  id            uuid primary key default gen_random_uuid(),
  receivable_id uuid not null references public.platform_finance_receivables (id) on delete cascade,
  payment_date  date not null default (now() at time zone 'utc')::date,
  account_id    uuid not null references public.platform_finance_accounts (id) on delete restrict,
  partner_id    uuid references public.platform_finance_partners (id) on delete set null,
  amount_minor  bigint not null check (amount_minor > 0),
  reference     text check (reference is null or char_length(btrim(reference)) <= 120),
  notes         text check (notes is null or char_length(notes) <= 300),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);

alter table public.platform_finance_receivable_payments enable row level security;
revoke all on table public.platform_finance_receivable_payments from public, anon, authenticated;
drop policy if exists platform_finance_receivable_payments_no_client on public.platform_finance_receivable_payments;
create policy platform_finance_receivable_payments_no_client on public.platform_finance_receivable_payments
  for all to authenticated using (false) with check (false);

-- Link columns on `platform_finance_journals` for AP/AR provenance
alter table public.platform_finance_journals
  add column if not exists source_bill_id uuid references public.platform_finance_bills (id) on delete cascade,
  add column if not exists source_bill_payment_id uuid references public.platform_finance_bill_payments (id) on delete cascade,
  add column if not exists source_receivable_id uuid references public.platform_finance_receivables (id) on delete cascade,
  add column if not exists source_receivable_payment_id uuid references public.platform_finance_receivable_payments (id) on delete cascade;

-- Extend `platform_finance_delete_journal` to reject direct deletion of AP/AR synced journals
create or replace function public.platform_finance_delete_journal(p_journal_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_j       public.platform_finance_journals%rowtype;
  v_deleted integer := 0;
begin
  perform app.assert_platform_operator();
  select * into v_j from public.platform_finance_journals j where j.id = p_journal_id;
  if v_j.id is null then
    return false;
  end if;
  perform app.assert_platform_period_open(v_j.entry_date);

  if v_j.source_payment_id is not null then
    raise exception 'Subscription journals are synced automatically from Subscriptions & Refunds.'
      using errcode = '23503';
  end if;
  if v_j.source_bill_id is not null or v_j.source_bill_payment_id is not null then
    raise exception 'Payable bill journals must be managed from the Accounts Payable tab.'
      using errcode = '23503';
  end if;
  if v_j.source_receivable_id is not null or v_j.source_receivable_payment_id is not null then
    raise exception 'Receivable invoice journals must be managed from the Accounts Receivable tab.'
      using errcode = '23503';
  end if;
  if v_j.source_entry_id is not null then
    delete from public.platform_finance_entries where id = v_j.source_entry_id;
  end if;
  delete from public.platform_finance_journals where id = p_journal_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0 or v_j.source_entry_id is not null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. AP (Vendor Bills) & AR (Receivables) RPCs
-- -----------------------------------------------------------------------------

create or replace function public.platform_finance_create_bill(
  p_vendor_name        text,
  p_bill_no            text default null,
  p_bill_date          date default null,
  p_due_date           date default null,
  p_currency           public.currency_code default 'INR',
  p_expense_account_id uuid default null,
  p_subtotal_minor     bigint default 0,
  p_tax_minor          bigint default 0,
  p_tax_label          text default null,
  p_description        text default '',
  p_partner_id         uuid default null,
  p_notes              text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_vendor     text := btrim(coalesce(p_vendor_name, ''));
  v_bill_date  date := coalesce(p_bill_date, (now() at time zone 'utc')::date);
  v_bill_no    text := coalesce(nullif(btrim(coalesce(p_bill_no, '')), ''), app.next_platform_voucher_no('AP'));
  v_desc       text := btrim(coalesce(p_description, ''));
  v_tax_label  text := nullif(btrim(coalesce(p_tax_label, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_tax        bigint := coalesce(p_tax_minor, 0);
  v_total      bigint;
  v_exp_acct   uuid := coalesce(p_expense_account_id, app.platform_account_id_by_code('5090'));
  v_ap_acct    uuid := app.platform_account_id_by_code('2210');
  v_tax_acct   uuid := app.platform_account_id_by_code('1210');
  v_bill_id    uuid;
  v_jid        uuid;
begin
  perform app.assert_platform_operator();
  perform app.assert_platform_period_open(v_bill_date);

  if char_length(v_vendor) < 1 or char_length(v_vendor) > 140 then
    raise exception 'Enter a vendor or supplier name.' using errcode = '22023';
  end if;
  if p_subtotal_minor is null or p_subtotal_minor <= 0 or v_tax < 0 then
    raise exception 'Enter valid bill amounts above zero.' using errcode = '22023';
  end if;
  if p_due_date is not null and p_due_date < v_bill_date then
    raise exception 'Due date cannot be earlier than bill date.' using errcode = '22023';
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 240 then
    raise exception 'Enter a short description (up to 240 characters).' using errcode = '22023';
  end if;
  if v_exp_acct is null or not exists (
    select 1 from public.platform_finance_accounts a
     where a.id = v_exp_acct and (a.account_type = 'expense' or a.sub_type = 'fixed_asset')
  ) then
    raise exception 'Select a valid expense or fixed asset ledger account.' using errcode = '22023';
  end if;

  v_total := p_subtotal_minor + v_tax;

  insert into public.platform_finance_bills (
    bill_no, vendor_name, bill_date, due_date, currency,
    expense_account_id, partner_id, subtotal_minor, tax_minor, tax_label, total_minor,
    paid_minor, status, description, notes, created_by
  )
  values (
    v_bill_no, v_vendor, v_bill_date, p_due_date, coalesce(p_currency, 'INR'),
    v_exp_acct, p_partner_id, p_subtotal_minor, v_tax, v_tax_label, v_total,
    0, 'open', v_desc, v_notes, (select auth.uid())
  )
  returning id into v_bill_id;

  insert into public.platform_finance_journals (
    voucher_no, voucher_type, entry_date, currency, partner_id,
    source_bill_id, reference, narration, created_by
  )
  values (
    app.next_platform_voucher_no('AP'),
    'vendor_bill',
    v_bill_date,
    coalesce(p_currency, 'INR'),
    p_partner_id,
    v_bill_id,
    v_bill_no,
    'Vendor bill (' || v_vendor || '): ' || v_desc,
    (select auth.uid())
  )
  returning id into v_jid;

  insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
  values
    (v_jid, v_exp_acct, p_partner_id, p_subtotal_minor, 0, v_desc),
    (v_jid, v_ap_acct,  p_partner_id, 0, v_total, 'Payable to ' || v_vendor);

  if v_tax > 0 and v_tax_acct is not null then
    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values (v_jid, v_tax_acct, p_partner_id, v_tax, 0, coalesce(v_tax_label, 'Input tax credit'));
  end if;

  return v_bill_id;
end;
$$;

revoke all on function public.platform_finance_create_bill(
  text, text, date, date, public.currency_code, uuid, bigint, bigint, text, text, uuid, text
) from public, anon;
grant execute on function public.platform_finance_create_bill(
  text, text, date, date, public.currency_code, uuid, bigint, bigint, text, text, uuid, text
) to authenticated;

create or replace function public.platform_finance_pay_bill(
  p_bill_id      uuid,
  p_amount_minor bigint,
  p_account_id   uuid,
  p_payment_date date default null,
  p_partner_id   uuid default null,
  p_reference    text default null,
  p_notes        text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bill       public.platform_finance_bills%rowtype;
  v_pay_date   date := coalesce(p_payment_date, (now() at time zone 'utc')::date);
  v_ref        text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_partner_id uuid := p_partner_id;
  v_ap_acct    uuid := app.platform_account_id_by_code('2210');
  v_pay_id     uuid;
  v_jid        uuid;
  v_new_paid   bigint;
begin
  perform app.assert_platform_operator();
  perform app.assert_platform_period_open(v_pay_date);

  select * into v_bill from public.platform_finance_bills b where b.id = p_bill_id for update;
  if v_bill.id is null or v_bill.status = 'void' then
    raise exception 'Open vendor bill not found.' using errcode = 'P0002';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or (v_bill.paid_minor + p_amount_minor) > v_bill.total_minor then
    raise exception 'Payment amount exceeds remaining unpaid balance.' using errcode = '22023';
  end if;
  if p_account_id is null or not exists (select 1 from public.platform_finance_accounts a where a.id = p_account_id) then
    raise exception 'Select a valid Cash, Bank, or Partner account.' using errcode = '22023';
  end if;
  if v_partner_id is null then
    select a.partner_id into v_partner_id from public.platform_finance_accounts a where a.id = p_account_id;
  end if;

  insert into public.platform_finance_bill_payments (
    bill_id, payment_date, account_id, partner_id, amount_minor, reference, notes, created_by
  )
  values (
    v_bill.id, v_pay_date, p_account_id, v_partner_id, p_amount_minor, v_ref, v_notes, (select auth.uid())
  )
  returning id into v_pay_id;

  v_new_paid := v_bill.paid_minor + p_amount_minor;
  update public.platform_finance_bills
     set paid_minor = v_new_paid,
         status     = case when v_new_paid >= total_minor then 'paid' else 'partial' end
   where id = v_bill.id;

  insert into public.platform_finance_journals (
    voucher_no, voucher_type, entry_date, currency, partner_id,
    source_bill_payment_id, reference, narration, created_by
  )
  values (
    app.next_platform_voucher_no('PAY'),
    'vendor_payment',
    v_pay_date,
    v_bill.currency,
    v_partner_id,
    v_pay_id,
    coalesce(v_ref, v_bill.bill_no),
    'Bill payment (' || v_bill.vendor_name || ' · ' || v_bill.bill_no || ')',
    (select auth.uid())
  )
  returning id into v_jid;

  insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
  values
    (v_jid, v_ap_acct,    v_partner_id, p_amount_minor, 0, 'Settled bill ' || v_bill.bill_no),
    (v_jid, p_account_id, v_partner_id, 0, p_amount_minor, 'Paid to ' || v_bill.vendor_name);

  return v_pay_id;
end;
$$;

revoke all on function public.platform_finance_pay_bill(uuid, bigint, uuid, date, uuid, text, text) from public, anon;
grant execute on function public.platform_finance_pay_bill(uuid, bigint, uuid, date, uuid, text, text) to authenticated;

create or replace function public.platform_finance_delete_bill(p_bill_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bill    public.platform_finance_bills%rowtype;
  v_deleted integer := 0;
begin
  perform app.assert_platform_operator();
  select * into v_bill from public.platform_finance_bills b where b.id = p_bill_id;
  if v_bill.id is null then
    return false;
  end if;
  perform app.assert_platform_period_open(v_bill.bill_date);
  if v_bill.paid_minor > 0 or exists (
    select 1 from public.platform_finance_bill_payments p where p.bill_id = p_bill_id
  ) then
    raise exception 'Bills with recorded payments cannot be deleted.' using errcode = '23503';
  end if;
  delete from public.platform_finance_bills where id = p_bill_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.platform_finance_delete_bill(uuid) from public, anon;
grant execute on function public.platform_finance_delete_bill(uuid) to authenticated;

create or replace function public.platform_finance_list_bills(
  p_status text default null,
  p_limit  integer default 200
)
returns table (
  id                   uuid,
  bill_no              text,
  vendor_name          text,
  bill_date            date,
  due_date             date,
  currency             public.currency_code,
  expense_account_id   uuid,
  expense_account_name text,
  partner_id           uuid,
  partner_name         text,
  subtotal_minor       bigint,
  tax_minor            bigint,
  tax_label            text,
  total_minor          bigint,
  paid_minor           bigint,
  balance_minor        bigint,
  status               text,
  description          text,
  notes                text,
  created_at           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  select
    b.id,
    b.bill_no,
    b.vendor_name,
    b.bill_date,
    b.due_date,
    b.currency,
    b.expense_account_id,
    a.name as expense_account_name,
    b.partner_id,
    p.name as partner_name,
    b.subtotal_minor,
    b.tax_minor,
    b.tax_label,
    b.total_minor,
    b.paid_minor,
    (b.total_minor - b.paid_minor)::bigint as balance_minor,
    b.status,
    b.description,
    b.notes,
    b.created_at
  from public.platform_finance_bills b
  join public.platform_finance_accounts a on a.id = b.expense_account_id
  left join public.platform_finance_partners p on p.id = b.partner_id
  where (p_status is null or b.status = p_status)
  order by (b.status in ('open', 'partial')) desc, b.due_date asc nulls last, b.bill_date desc, b.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_bills(text, integer) from public, anon;
grant execute on function public.platform_finance_list_bills(text, integer) to authenticated;

-- Accounts Receivable RPCs
create or replace function public.platform_finance_create_receivable(
  p_customer_name     text,
  p_organization_id   uuid default null,
  p_invoice_no        text default null,
  p_issue_date        date default null,
  p_due_date          date default null,
  p_currency          public.currency_code default 'INR',
  p_income_account_id uuid default null,
  p_subtotal_minor    bigint default 0,
  p_tax_minor         bigint default 0,
  p_tax_label         text default null,
  p_description       text default '',
  p_notes             text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_customer   text := btrim(coalesce(p_customer_name, ''));
  v_issue_date date := coalesce(p_issue_date, (now() at time zone 'utc')::date);
  v_inv_no     text := coalesce(nullif(btrim(coalesce(p_invoice_no, '')), ''), app.next_platform_voucher_no('AR'));
  v_desc       text := btrim(coalesce(p_description, ''));
  v_tax_label  text := nullif(btrim(coalesce(p_tax_label, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_tax        bigint := coalesce(p_tax_minor, 0);
  v_total      bigint;
  v_inc_acct   uuid := coalesce(p_income_account_id, app.platform_account_id_by_code('4010'));
  v_ar_acct    uuid := app.platform_account_id_by_code('1190');
  v_tax_acct   uuid := app.platform_account_id_by_code('2110');
  v_rec_id     uuid;
  v_jid        uuid;
begin
  perform app.assert_platform_operator();
  perform app.assert_platform_period_open(v_issue_date);

  if p_organization_id is not null and v_customer = '' then
    select o.name into v_customer from public.organizations o where o.id = p_organization_id;
  end if;
  if char_length(v_customer) < 1 or char_length(v_customer) > 140 then
    raise exception 'Enter a customer or agency name.' using errcode = '22023';
  end if;
  if p_subtotal_minor is null or p_subtotal_minor <= 0 or v_tax < 0 then
    raise exception 'Enter valid invoice amounts above zero.' using errcode = '22023';
  end if;
  if p_due_date is not null and p_due_date < v_issue_date then
    raise exception 'Due date cannot be earlier than issue date.' using errcode = '22023';
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 240 then
    raise exception 'Enter a short description.' using errcode = '22023';
  end if;
  if v_inc_acct is null or not exists (
    select 1 from public.platform_finance_accounts a where a.id = v_inc_acct and a.account_type = 'income'
  ) then
    raise exception 'Select a valid income ledger account.' using errcode = '22023';
  end if;

  v_total := p_subtotal_minor + v_tax;

  insert into public.platform_finance_receivables (
    organization_id, customer_name, invoice_no, issue_date, due_date, currency,
    income_account_id, subtotal_minor, tax_minor, tax_label, total_minor,
    collected_minor, status, description, notes, created_by
  )
  values (
    p_organization_id, v_customer, v_inv_no, v_issue_date, p_due_date, coalesce(p_currency, 'INR'),
    v_inc_acct, p_subtotal_minor, v_tax, v_tax_label, v_total,
    0, 'open', v_desc, v_notes, (select auth.uid())
  )
  returning id into v_rec_id;

  insert into public.platform_finance_journals (
    voucher_no, voucher_type, entry_date, currency,
    source_receivable_id, reference, narration, created_by
  )
  values (
    app.next_platform_voucher_no('INV'),
    'receivable_invoice',
    v_issue_date,
    coalesce(p_currency, 'INR'),
    v_rec_id,
    v_inv_no,
    'Invoice (' || v_customer || '): ' || v_desc,
    (select auth.uid())
  )
  returning id into v_jid;

  insert into public.platform_finance_journal_lines (journal_id, account_id, debit_minor, credit_minor, line_memo)
  values
    (v_jid, v_ar_acct,  v_total, 0, 'Receivable from ' || v_customer),
    (v_jid, v_inc_acct, 0, p_subtotal_minor, v_desc);

  if v_tax > 0 and v_tax_acct is not null then
    insert into public.platform_finance_journal_lines (journal_id, account_id, debit_minor, credit_minor, line_memo)
    values (v_jid, v_tax_acct, 0, v_tax, coalesce(v_tax_label, 'Output tax payable'));
  end if;

  return v_rec_id;
end;
$$;

revoke all on function public.platform_finance_create_receivable(
  text, uuid, text, date, date, public.currency_code, uuid, bigint, bigint, text, text, text
) from public, anon;
grant execute on function public.platform_finance_create_receivable(
  text, uuid, text, date, date, public.currency_code, uuid, bigint, bigint, text, text, text
) to authenticated;

create or replace function public.platform_finance_collect_receivable(
  p_receivable_id uuid,
  p_amount_minor  bigint,
  p_account_id    uuid,
  p_payment_date  date default null,
  p_partner_id    uuid default null,
  p_reference     text default null,
  p_notes         text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rec        public.platform_finance_receivables%rowtype;
  v_pay_date   date := coalesce(p_payment_date, (now() at time zone 'utc')::date);
  v_ref        text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_partner_id uuid := p_partner_id;
  v_ar_acct    uuid := app.platform_account_id_by_code('1190');
  v_pay_id     uuid;
  v_jid        uuid;
  v_new_col    bigint;
begin
  perform app.assert_platform_operator();
  perform app.assert_platform_period_open(v_pay_date);

  select * into v_rec from public.platform_finance_receivables r where r.id = p_receivable_id for update;
  if v_rec.id is null or v_rec.status = 'void' then
    raise exception 'Open receivable invoice not found.' using errcode = 'P0002';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or (v_rec.collected_minor + p_amount_minor) > v_rec.total_minor then
    raise exception 'Collection amount exceeds remaining unpaid receivable.' using errcode = '22023';
  end if;
  if p_account_id is null or not exists (select 1 from public.platform_finance_accounts a where a.id = p_account_id) then
    raise exception 'Select a valid Cash, Bank, Gateway or Partner account.' using errcode = '22023';
  end if;
  if v_partner_id is null then
    select a.partner_id into v_partner_id from public.platform_finance_accounts a where a.id = p_account_id;
  end if;

  insert into public.platform_finance_receivable_payments (
    receivable_id, payment_date, account_id, partner_id, amount_minor, reference, notes, created_by
  )
  values (
    v_rec.id, v_pay_date, p_account_id, v_partner_id, p_amount_minor, v_ref, v_notes, (select auth.uid())
  )
  returning id into v_pay_id;

  v_new_col := v_rec.collected_minor + p_amount_minor;
  update public.platform_finance_receivables
     set collected_minor = v_new_col,
         status          = case when v_new_col >= total_minor then 'paid' else 'partial' end
   where id = v_rec.id;

  insert into public.platform_finance_journals (
    voucher_no, voucher_type, entry_date, currency, partner_id,
    source_receivable_payment_id, reference, narration, created_by
  )
  values (
    app.next_platform_voucher_no('RCP'),
    'receivable_payment',
    v_pay_date,
    v_rec.currency,
    v_partner_id,
    v_pay_id,
    coalesce(v_ref, v_rec.invoice_no),
    'Receivable collected (' || v_rec.customer_name || ' · ' || v_rec.invoice_no || ')',
    (select auth.uid())
  )
  returning id into v_jid;

  insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
  values
    (v_jid, p_account_id, v_partner_id, p_amount_minor, 0, 'Received from ' || v_rec.customer_name),
    (v_jid, v_ar_acct,    v_partner_id, 0, p_amount_minor, 'Settled invoice ' || v_rec.invoice_no);

  return v_pay_id;
end;
$$;

revoke all on function public.platform_finance_collect_receivable(uuid, bigint, uuid, date, uuid, text, text) from public, anon;
grant execute on function public.platform_finance_collect_receivable(uuid, bigint, uuid, date, uuid, text, text) to authenticated;

create or replace function public.platform_finance_delete_receivable(p_receivable_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rec     public.platform_finance_receivables%rowtype;
  v_deleted integer := 0;
begin
  perform app.assert_platform_operator();
  select * into v_rec from public.platform_finance_receivables r where r.id = p_receivable_id;
  if v_rec.id is null then
    return false;
  end if;
  perform app.assert_platform_period_open(v_rec.issue_date);
  if v_rec.collected_minor > 0 or exists (
    select 1 from public.platform_finance_receivable_payments p where p.receivable_id = p_receivable_id
  ) then
    raise exception 'Invoices with recorded collections cannot be deleted.' using errcode = '23503';
  end if;
  delete from public.platform_finance_receivables where id = p_receivable_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.platform_finance_delete_receivable(uuid) from public, anon;
grant execute on function public.platform_finance_delete_receivable(uuid) to authenticated;

create or replace function public.platform_finance_list_receivables(
  p_status text default null,
  p_limit  integer default 200
)
returns table (
  id                  uuid,
  organization_id     uuid,
  organization_name   text,
  customer_name       text,
  invoice_no          text,
  issue_date          date,
  due_date            date,
  currency            public.currency_code,
  income_account_id   uuid,
  income_account_name text,
  subtotal_minor      bigint,
  tax_minor           bigint,
  tax_label           text,
  total_minor         bigint,
  collected_minor     bigint,
  balance_minor       bigint,
  status              text,
  description         text,
  notes               text,
  created_at          timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  select
    r.id,
    r.organization_id,
    o.name as organization_name,
    r.customer_name,
    r.invoice_no,
    r.issue_date,
    r.due_date,
    r.currency,
    r.income_account_id,
    a.name as income_account_name,
    r.subtotal_minor,
    r.tax_minor,
    r.tax_label,
    r.total_minor,
    r.collected_minor,
    (r.total_minor - r.collected_minor)::bigint as balance_minor,
    r.status,
    r.description,
    r.notes,
    r.created_at
  from public.platform_finance_receivables r
  left join public.organizations o on o.id = r.organization_id
  join public.platform_finance_accounts a on a.id = r.income_account_id
  where (p_status is null or r.status = p_status)
  order by (r.status in ('open', 'partial')) desc, r.due_date asc nulls last, r.issue_date desc, r.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_receivables(text, integer) from public, anon;
grant execute on function public.platform_finance_list_receivables(text, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Cash Flow Statement, GST/VAT Tax Summary & Extended Summary RPCs
-- -----------------------------------------------------------------------------

create or replace function public.platform_finance_cash_flow(
  p_from_date date default null,
  p_to_date   date default null,
  p_currency  text default null
)
returns table (
  currency               public.currency_code,
  opening_cash_minor     bigint,
  operating_inflow_minor bigint,
  operating_outflow_minor bigint,
  operating_net_minor    bigint,
  investing_net_minor    bigint,
  financing_inflow_minor bigint,
  financing_outflow_minor bigint,
  financing_net_minor    bigint,
  net_cash_change_minor  bigint,
  closing_cash_minor     bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
begin
  perform app.assert_platform_operator();

  return query
  with treasury_ids as (
    select a.id from public.platform_finance_accounts a
     where a.sub_type in ('cash', 'bank', 'gateway', 'partner_wallet')
  ),
  opening as (
    select
      j.currency,
      sum(l.debit_minor - l.credit_minor)::bigint as open_minor
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    where l.account_id in (select id from treasury_ids)
      and p_from_date is not null
      and j.entry_date < p_from_date
      and (v_currency is null or j.currency = v_currency)
    group by j.currency
  ),
  period_lines as (
    select
      j.currency,
      j.voucher_type,
      (l.debit_minor - l.credit_minor)::bigint as cash_delta
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    where l.account_id in (select id from treasury_ids)
      and (p_from_date is null or j.entry_date >= p_from_date)
      and (p_to_date is null or j.entry_date <= p_to_date)
      and (v_currency is null or j.currency = v_currency)
      and j.voucher_type <> 'transfer'
  ),
  agg as (
    select
      pl.currency,
      sum(case when pl.voucher_type in ('income', 'subscription_payment', 'receivable_payment') and pl.cash_delta > 0 then pl.cash_delta else 0 end)::bigint as op_in,
      sum(case when pl.voucher_type in ('expense', 'subscription_refund', 'vendor_payment') and pl.cash_delta < 0 then -pl.cash_delta else 0 end)::bigint as op_out,
      sum(case when pl.voucher_type = 'asset_purchase' then pl.cash_delta else 0 end)::bigint as inv_net,
      sum(case when pl.voucher_type = 'capital' and pl.cash_delta > 0 then pl.cash_delta else 0 end)::bigint as fin_in,
      sum(case when pl.voucher_type = 'drawing' and pl.cash_delta < 0 then -pl.cash_delta else 0 end)::bigint as fin_out,
      sum(case when pl.voucher_type = 'journal' then pl.cash_delta else 0 end)::bigint as jv_net
    from period_lines pl
    group by pl.currency
  ),
  currencies as (
    select o.currency from opening o
    union
    select a.currency from agg a
  )
  select
    c.currency,
    coalesce(o.open_minor, 0)::bigint as opening_cash_minor,
    coalesce(a.op_in, 0)::bigint as operating_inflow_minor,
    coalesce(a.op_out, 0)::bigint as operating_outflow_minor,
    ((coalesce(a.op_in, 0) - coalesce(a.op_out, 0)) + coalesce(a.jv_net, 0))::bigint as operating_net_minor,
    coalesce(a.inv_net, 0)::bigint as investing_net_minor,
    coalesce(a.fin_in, 0)::bigint as financing_inflow_minor,
    coalesce(a.fin_out, 0)::bigint as financing_outflow_minor,
    (coalesce(a.fin_in, 0) - coalesce(a.fin_out, 0))::bigint as financing_net_minor,
    (
      (coalesce(a.op_in, 0) - coalesce(a.op_out, 0) + coalesce(a.jv_net, 0))
      + coalesce(a.inv_net, 0)
      + (coalesce(a.fin_in, 0) - coalesce(a.fin_out, 0))
    )::bigint as net_cash_change_minor,
    (
      coalesce(o.open_minor, 0)
      + (coalesce(a.op_in, 0) - coalesce(a.op_out, 0) + coalesce(a.jv_net, 0))
      + coalesce(a.inv_net, 0)
      + (coalesce(a.fin_in, 0) - coalesce(a.fin_out, 0))
    )::bigint as closing_cash_minor
  from currencies c
  left join opening o on o.currency = c.currency
  left join agg a on a.currency = c.currency
  order by c.currency;
end;
$$;

revoke all on function public.platform_finance_cash_flow(date, date, text) from public, anon;
grant execute on function public.platform_finance_cash_flow(date, date, text) to authenticated;

create or replace function public.platform_finance_tax_summary(
  p_from_date date default null,
  p_to_date   date default null,
  p_currency  text default null
)
returns table (
  currency              public.currency_code,
  output_tax_minor      bigint,
  input_tax_minor       bigint,
  net_tax_payable_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
begin
  perform app.assert_platform_operator();

  return query
  select
    j.currency,
    sum(case when a.sub_type = 'tax_payable' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as output_tax_minor,
    sum(case when a.sub_type = 'tax_input'   then (l.debit_minor - l.credit_minor) else 0 end)::bigint as input_tax_minor,
    (
      sum(case when a.sub_type = 'tax_payable' then (l.credit_minor - l.debit_minor) else 0 end)
      - sum(case when a.sub_type = 'tax_input'   then (l.debit_minor - l.credit_minor) else 0 end)
    )::bigint as net_tax_payable_minor
  from public.platform_finance_journal_lines l
  join public.platform_finance_journals j on j.id = l.journal_id
  join public.platform_finance_accounts a on a.id = l.account_id
  where a.sub_type in ('tax_payable', 'tax_input')
    and (p_from_date is null or j.entry_date >= p_from_date)
    and (p_to_date is null or j.entry_date <= p_to_date)
    and (v_currency is null or j.currency = v_currency)
  group by j.currency
  order by j.currency;
end;
$$;

revoke all on function public.platform_finance_tax_summary(date, date, text) from public, anon;
grant execute on function public.platform_finance_tax_summary(date, date, text) to authenticated;

-- Upgrade summary RPC with AR, AP, Fixed Assets, and Net Tax Payable
drop function if exists public.platform_finance_summary();
create or replace function public.platform_finance_summary()
returns table (
  currency                       public.currency_code,
  collected_total_minor          bigint,
  refunded_total_minor           bigint,
  other_income_minor             bigint,
  net_revenue_minor              bigint,
  total_expenses_minor           bigint,
  total_deposits_minor           bigint,
  total_withdrawals_minor        bigint,
  net_profit_minor               bigint,
  cash_and_bank_balance_minor    bigint,
  combined_partner_balance_minor bigint,
  accounts_receivable_minor      bigint,
  accounts_payable_minor         bigint,
  fixed_assets_minor             bigint,
  net_tax_payable_minor          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with acct_totals as (
    select
      j.currency,
      sum(case when a.sub_type = 'subscription_revenue' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as sub_gross_minor,
      sum(case when a.sub_type = 'sales_refund' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as sub_refund_minor,
      sum(case when a.sub_type = 'other_income' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as other_inc_minor,
      sum(case when a.account_type = 'expense' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as expenses_minor,
      sum(case when a.sub_type = 'capital' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as capital_minor,
      sum(case when a.sub_type = 'drawings' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as drawings_minor,
      sum(case when a.sub_type in ('cash', 'bank', 'gateway') then (l.debit_minor - l.credit_minor) else 0 end)::bigint as liquid_company_minor,
      sum(case when a.sub_type = 'partner_wallet' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as partner_wallet_minor,
      sum(case when a.sub_type = 'receivable' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as ar_minor,
      sum(case when a.sub_type = 'payable' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as ap_minor,
      sum(case when a.sub_type in ('fixed_asset', 'accumulated_depreciation') then (l.debit_minor - l.credit_minor) else 0 end)::bigint as fa_minor,
      (
        sum(case when a.sub_type = 'tax_payable' then (l.credit_minor - l.debit_minor) else 0 end)
        - sum(case when a.sub_type = 'tax_input' then (l.debit_minor - l.credit_minor) else 0 end)
      )::bigint as net_tax_minor
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    join public.platform_finance_accounts a on a.id = l.account_id
    group by j.currency
  )
  select
    t.currency,
    t.sub_gross_minor as collected_total_minor,
    t.sub_refund_minor as refunded_total_minor,
    t.other_inc_minor as other_income_minor,
    ((t.sub_gross_minor - t.sub_refund_minor) + t.other_inc_minor)::bigint as net_revenue_minor,
    t.expenses_minor as total_expenses_minor,
    t.capital_minor as total_deposits_minor,
    t.drawings_minor as total_withdrawals_minor,
    (((t.sub_gross_minor - t.sub_refund_minor) + t.other_inc_minor) - t.expenses_minor)::bigint as net_profit_minor,
    (t.liquid_company_minor + t.partner_wallet_minor)::bigint as cash_and_bank_balance_minor,
    t.partner_wallet_minor as combined_partner_balance_minor,
    t.ar_minor as accounts_receivable_minor,
    t.ap_minor as accounts_payable_minor,
    t.fa_minor as fixed_assets_minor,
    t.net_tax_minor as net_tax_payable_minor
  from acct_totals t
  order by t.currency;
end;
$$;

revoke all on function public.platform_finance_summary() from public, anon;
grant execute on function public.platform_finance_summary() to authenticated;
