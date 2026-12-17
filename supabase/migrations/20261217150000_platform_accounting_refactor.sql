-- 20261217150000_platform_accounting_refactor.sql
--
-- Refactors Admin Platform Finance into a proper double-entry accounting &
-- treasury system suitable for founders and Chartered Accountants (CA):
--   1. Chart of Accounts (`platform_finance_accounts`) covering Cash in Hand,
--      Company Bank Accounts, Payment Gateway, Partner Wallets, Tax Input/Output,
--      Partner Capital & Drawings, Income, Refunds, and Categorized Expenses.
--   2. Double-entry Journals (`platform_finance_journals` +
--      `platform_finance_journal_lines`) with deferred balance validation
--      (`SUM(debit_minor) = SUM(credit_minor)`).
--   3. Upgrades `platform_finance_entries` and `platform_payments` to support
--      treasury account transfers (Bank <-> Cash <-> Partner <-> Gateway),
--      other operating income, optional GST/VAT tax split, and automatic
--      journal posting via triggers and RPCs, plus full backfill of existing data.
--   4. CA reporting RPCs: Account Ledger / Bank Statement, Trial Balance,
--      Profit & Loss, Balance Sheet, Cash Flow, and Manual Journal Vouchers.

-- -----------------------------------------------------------------------------
-- 1. Voucher sequence & Chart of Accounts table
-- -----------------------------------------------------------------------------

create sequence if not exists public.platform_finance_voucher_seq start 1;

create table if not exists public.platform_finance_accounts (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null check (char_length(btrim(code)) between 2 and 24),
  name                 text not null check (char_length(btrim(name)) between 1 and 120),
  account_type         text not null check (account_type in ('asset', 'liability', 'equity', 'income', 'expense')),
  sub_type             text not null check (sub_type in (
    'cash', 'bank', 'gateway', 'partner_wallet', 'receivable', 'tax_input', 'other_asset',
    'tax_payable', 'payable', 'other_liability',
    'capital', 'drawings',
    'subscription_revenue', 'other_income', 'sales_refund',
    'operating_expense', 'other'
  )),
  normal_balance       text not null check (normal_balance in ('debit', 'credit')),
  partner_id           uuid references public.platform_finance_partners (id) on delete restrict,
  bank_name            text check (bank_name is null or char_length(btrim(bank_name)) <= 120),
  account_number_last4 text check (account_number_last4 is null or char_length(btrim(account_number_last4)) <= 12),
  default_currency     public.currency_code not null default 'INR',
  is_system            boolean not null default false,
  is_active            boolean not null default true,
  notes                text check (notes is null or char_length(notes) <= 500),
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create unique index if not exists platform_finance_accounts_code_uidx
  on public.platform_finance_accounts (upper(btrim(code)));

create unique index if not exists platform_finance_accounts_partner_wallet_uidx
  on public.platform_finance_accounts (partner_id)
  where partner_id is not null and sub_type = 'partner_wallet';

comment on table public.platform_finance_accounts is
  'Platform Chart of Accounts: Cash, Bank, Gateway, Partner Wallets, Tax, Equity, Income & Expense ledgers.';

alter table public.platform_finance_accounts enable row level security;

revoke all on table public.platform_finance_accounts from public, anon, authenticated;

drop policy if exists platform_finance_accounts_no_client on public.platform_finance_accounts;
create policy platform_finance_accounts_no_client on public.platform_finance_accounts
  for all to authenticated
  using (false)
  with check (false);

drop trigger if exists platform_finance_accounts_updated_at on public.platform_finance_accounts;
create trigger platform_finance_accounts_updated_at
  before update on public.platform_finance_accounts
  for each row execute function app.set_updated_at();

-- Seed standard Chart of Accounts
insert into public.platform_finance_accounts (code, name, account_type, sub_type, normal_balance, is_system, notes)
values
  ('1010', 'Cash in Hand (Petty Cash)',       'asset',     'cash',                 'debit',  true, 'Physical petty cash held for office and day-to-day expenses.'),
  ('1020', 'Company Bank Account',            'asset',     'bank',                 'debit',  true, 'Primary business current / savings bank account.'),
  ('1030', 'Payment Gateway (Razorpay)',      'asset',     'gateway',              'debit',  true, 'Online subscription settlements awaiting or cleared through gateway.'),
  ('1210', 'Input Tax Credit (GST / VAT)',    'asset',     'tax_input',            'debit',  true, 'Recoverable GST/VAT paid on vendor bills and SaaS subscriptions.'),
  ('2110', 'Output Tax Payable (GST / VAT)',  'liability', 'tax_payable',          'credit', true, 'Tax collected on subscriptions/invoices payable to authorities.'),
  ('2210', 'Accounts & Reimbursements Payable','liability','payable',              'credit', true, 'Accrued bills or unpaid vendor/contractor balances.'),
  ('3010', 'Partners Capital Introduced',     'equity',    'capital',              'credit', true, 'Capital contributed into the business by partners.'),
  ('3020', 'Partners Drawings',               'equity',    'drawings',             'debit',  true, 'Profit draws or personal withdrawals taken by partners.'),
  ('4010', 'Subscription Revenue',            'income',    'subscription_revenue', 'credit', true, 'SaaS plan subscriptions collected from agencies.'),
  ('4020', 'Other Business Income',           'income',    'other_income',         'credit', true, 'Setup fees, custom onboarding, consulting, or bank interest.'),
  ('4090', 'Subscription Refunds',            'income',    'sales_refund',         'debit',  true, 'Contra-revenue account tracking refunded subscription charges.'),
  ('5010', 'Cloud & Hosting',                 'expense',   'operating_expense',    'debit',  true, 'Servers, Supabase, cloud hosting, CDN and infrastructure.'),
  ('5020', 'Domains & SaaS Tools',            'expense',   'operating_expense',    'debit',  true, 'Domains, productivity tools, third-party APIs and software.'),
  ('5030', 'Marketing & Ads',                 'expense',   'operating_expense',    'debit',  true, 'Paid acquisition, sponsorships, content and promotional spend.'),
  ('5040', 'Support & Operations',            'expense',   'operating_expense',    'debit',  true, 'Customer support, WhatsApp/SMS credits and daily operations.'),
  ('5050', 'Salaries & Contractor Payouts',   'expense',   'operating_expense',    'debit',  true, 'Team salaries, freelance developers and contractor retainers.'),
  ('5060', 'Taxes, Bank & Legal Fees',        'expense',   'operating_expense',    'debit',  true, 'CA/accounting retainers, filings, legal fees, gateway & bank charges.'),
  ('5070', 'Travel & Office',                 'expense',   'operating_expense',    'debit',  true, 'Travel, client meetings, coworking and office supplies.'),
  ('5090', 'Other Operating Expenses',        'expense',   'operating_expense',    'debit',  true, 'Miscellaneous business expenses.')
on conflict do nothing;

-- Helper: next sequential voucher number
create or replace function app.next_platform_voucher_no(p_prefix text default 'JV')
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_seq bigint;
begin
  v_seq := nextval('public.platform_finance_voucher_seq');
  return upper(coalesce(nullif(btrim(p_prefix), ''), 'JV')) || '-' || lpad(v_seq::text, 4, '0');
end;
$$;

revoke all on function app.next_platform_voucher_no(text) from public, anon, authenticated;

-- Helper: find or create a partner's treasury wallet account
create or replace function app.ensure_partner_wallet_account(p_partner_id uuid)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_partner    public.platform_finance_partners%rowtype;
  v_next_seq   integer;
  v_code       text;
begin
  if p_partner_id is null then
    return null;
  end if;

  select a.id
    into v_account_id
    from public.platform_finance_accounts a
   where a.partner_id = p_partner_id
     and a.sub_type = 'partner_wallet'
   limit 1;

  if v_account_id is not null then
    return v_account_id;
  end if;

  select *
    into v_partner
    from public.platform_finance_partners p
   where p.id = p_partner_id;

  if v_partner.id is null then
    return null;
  end if;

  select count(*)::integer + 1
    into v_next_seq
    from public.platform_finance_accounts a
   where a.sub_type = 'partner_wallet';

  v_code := '11' || lpad(v_next_seq::text, 2, '0');
  while exists (select 1 from public.platform_finance_accounts a where upper(a.code) = v_code) loop
    v_next_seq := v_next_seq + 1;
    v_code := '11' || lpad(v_next_seq::text, 2, '0');
  end loop;

  insert into public.platform_finance_accounts (
    code, name, account_type, sub_type, normal_balance, partner_id, is_system, is_active, notes
  )
  values (
    v_code,
    left(v_partner.name || ' (Partner Wallet)', 120),
    'asset',
    'partner_wallet',
    'debit',
    v_partner.id,
    true,
    v_partner.is_active,
    coalesce(v_partner.notes, 'Partner wallet / imprest account')
  )
  returning id into v_account_id;

  return v_account_id;
end;
$$;

revoke all on function app.ensure_partner_wallet_account(uuid) from public, anon, authenticated;

-- Helper: resolve account by system code
create or replace function app.platform_account_id_by_code(p_code text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select a.id
    from public.platform_finance_accounts a
   where upper(a.code) = upper(p_code)
   limit 1;
$$;

revoke all on function app.platform_account_id_by_code(text) from public, anon, authenticated;

-- Map expense category slug -> seeded expense account code
create or replace function app.platform_expense_account_for_category(p_category text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_code text;
  v_id   uuid;
begin
  v_code := case lower(coalesce(btrim(p_category), ''))
    when 'hosting_cloud' then '5010'
    when 'domains_tools' then '5020'
    when 'marketing_ads' then '5030'
    when 'support_ops'   then '5040'
    when 'salary_payout' then '5050'
    when 'taxes_legal'   then '5060'
    when 'travel_misc'   then '5070'
    else '5090'
  end;
  select app.platform_account_id_by_code(v_code) into v_id;
  if v_id is null then
    select a.id into v_id from public.platform_finance_accounts a where a.account_type = 'expense' order by a.code limit 1;
  end if;
  return v_id;
end;
$$;

revoke all on function app.platform_expense_account_for_category(text) from public, anon, authenticated;

-- Backfill partner wallet accounts for all existing partners
do $$
declare
  v_p record;
begin
  for v_p in select id from public.platform_finance_partners order by created_at asc, id loop
    perform app.ensure_partner_wallet_account(v_p.id);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Extend `platform_finance_entries` & `platform_payments`
-- -----------------------------------------------------------------------------

alter table public.platform_finance_entries
  alter column partner_id drop not null;

alter table public.platform_finance_entries
  add column if not exists account_id uuid references public.platform_finance_accounts (id) on delete restrict,
  add column if not exists to_account_id uuid references public.platform_finance_accounts (id) on delete restrict,
  add column if not exists counter_account_id uuid references public.platform_finance_accounts (id) on delete restrict,
  add column if not exists tax_minor bigint not null default 0 check (tax_minor >= 0),
  add column if not exists tax_label text check (tax_label is null or char_length(btrim(tax_label)) <= 40);

alter table public.platform_finance_entries
  drop constraint if exists platform_finance_entries_entry_type_check;

alter table public.platform_finance_entries
  add constraint platform_finance_entries_entry_type_check
  check (entry_type in ('expense', 'income', 'deposit', 'withdrawal', 'transfer'));

alter table public.platform_finance_entries
  drop constraint if exists platform_finance_entries_transfer_check;

alter table public.platform_finance_entries
  add constraint platform_finance_entries_transfer_check check (
    (
      entry_type = 'transfer'
      and (
        (to_account_id is not null and account_id is not null and to_account_id <> account_id)
        or (to_partner_id is not null and partner_id is not null and to_partner_id <> partner_id)
      )
    )
    or (entry_type <> 'transfer' and to_partner_id is null and to_account_id is null)
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.platform_finance_entries'::regclass
      and conname = 'platform_finance_entries_tax_lt_amount'
  ) then
    alter table public.platform_finance_entries
      add constraint platform_finance_entries_tax_lt_amount
      check (tax_minor < amount_minor);
  end if;
end $$;

create index if not exists platform_finance_entries_account_idx
  on public.platform_finance_entries (account_id, entry_date desc, created_at desc)
  where account_id is not null;

alter table public.platform_payments
  add column if not exists account_id uuid references public.platform_finance_accounts (id) on delete set null,
  add column if not exists refund_account_id uuid references public.platform_finance_accounts (id) on delete set null;

-- Backfill account_id / to_account_id / counter_account_id on existing entries
update public.platform_finance_entries e
   set account_id         = coalesce(e.account_id, app.ensure_partner_wallet_account(e.partner_id)),
       to_account_id      = coalesce(e.to_account_id, case when e.to_partner_id is not null then app.ensure_partner_wallet_account(e.to_partner_id) else null end),
       counter_account_id = coalesce(
         e.counter_account_id,
         case e.entry_type
           when 'expense'    then app.platform_expense_account_for_category(e.category)
           when 'income'     then app.platform_account_id_by_code('4020')
           when 'deposit'    then app.platform_account_id_by_code('3010')
           when 'withdrawal' then app.platform_account_id_by_code('3020')
           else null
         end
       );

-- Backfill account_id / refund_account_id on existing platform_payments
update public.platform_payments pay
   set account_id = coalesce(
         pay.account_id,
         case
           when pay.partner_id is not null then app.ensure_partner_wallet_account(pay.partner_id)
           when pay.source = 'manual' then app.platform_account_id_by_code('1020')
           else app.platform_account_id_by_code('1030')
         end
       ),
       refund_account_id = coalesce(
         pay.refund_account_id,
         case
           when pay.refunded_amount_minor <= 0 then null
           when pay.refund_partner_id is not null then app.ensure_partner_wallet_account(pay.refund_partner_id)
           when pay.partner_id is not null then app.ensure_partner_wallet_account(pay.partner_id)
           when pay.source = 'manual' then app.platform_account_id_by_code('1020')
           else app.platform_account_id_by_code('1030')
         end
       );

-- -----------------------------------------------------------------------------
-- 3. Double-Entry Journals & Lines tables + balance invariant trigger
-- -----------------------------------------------------------------------------

create table if not exists public.platform_finance_journals (
  id                uuid primary key default gen_random_uuid(),
  voucher_no        text not null check (char_length(btrim(voucher_no)) between 2 and 32),
  voucher_type      text not null check (voucher_type in (
    'expense', 'income', 'transfer', 'capital', 'drawing',
    'subscription_payment', 'subscription_refund', 'journal'
  )),
  entry_date        date not null default (now() at time zone 'utc')::date,
  currency          public.currency_code not null default 'INR',
  partner_id        uuid references public.platform_finance_partners (id) on delete set null,
  source_entry_id   uuid references public.platform_finance_entries (id) on delete cascade,
  source_payment_id uuid references public.platform_payments (id) on delete cascade,
  reference         text check (reference is null or char_length(btrim(reference)) <= 120),
  narration         text not null check (char_length(btrim(narration)) between 1 and 300),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);

create unique index if not exists platform_finance_journals_voucher_uidx
  on public.platform_finance_journals (upper(btrim(voucher_no)));

create unique index if not exists platform_finance_journals_source_entry_uidx
  on public.platform_finance_journals (source_entry_id)
  where source_entry_id is not null;

create unique index if not exists platform_finance_journals_payment_kind_uidx
  on public.platform_finance_journals (source_payment_id, voucher_type)
  where source_payment_id is not null;

create index if not exists platform_finance_journals_date_idx
  on public.platform_finance_journals (entry_date desc, created_at desc);

alter table public.platform_finance_journals enable row level security;
revoke all on table public.platform_finance_journals from public, anon, authenticated;

drop policy if exists platform_finance_journals_no_client on public.platform_finance_journals;
create policy platform_finance_journals_no_client on public.platform_finance_journals
  for all to authenticated
  using (false)
  with check (false);

create table if not exists public.platform_finance_journal_lines (
  id           uuid primary key default gen_random_uuid(),
  journal_id   uuid not null references public.platform_finance_journals (id) on delete cascade,
  account_id   uuid not null references public.platform_finance_accounts (id) on delete restrict,
  partner_id   uuid references public.platform_finance_partners (id) on delete set null,
  debit_minor  bigint not null default 0 check (debit_minor >= 0),
  credit_minor bigint not null default 0 check (credit_minor >= 0),
  line_memo    text check (line_memo is null or char_length(line_memo) <= 240),
  constraint platform_finance_journal_lines_one_side check (
    (debit_minor > 0 and credit_minor = 0)
    or (credit_minor > 0 and debit_minor = 0)
  )
);

create index if not exists platform_finance_journal_lines_journal_idx
  on public.platform_finance_journal_lines (journal_id);

create index if not exists platform_finance_journal_lines_account_idx
  on public.platform_finance_journal_lines (account_id);

create index if not exists platform_finance_journal_lines_partner_idx
  on public.platform_finance_journal_lines (partner_id)
  where partner_id is not null;

alter table public.platform_finance_journal_lines enable row level security;
revoke all on table public.platform_finance_journal_lines from public, anon, authenticated;

drop policy if exists platform_finance_journal_lines_no_client on public.platform_finance_journal_lines;
create policy platform_finance_journal_lines_no_client on public.platform_finance_journal_lines
  for all to authenticated
  using (false)
  with check (false);

-- Deferred constraint trigger enforcing Debit = Credit for every journal voucher
create or replace function app.assert_platform_journal_balanced()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_jid    uuid;
  v_debits bigint;
  v_credits bigint;
  v_count  integer;
begin
  v_jid := case when tg_op = 'DELETE' then old.journal_id else new.journal_id end;
  if not exists (select 1 from public.platform_finance_journals j where j.id = v_jid) then
    return null;
  end if;

  select
    coalesce(sum(l.debit_minor), 0)::bigint,
    coalesce(sum(l.credit_minor), 0)::bigint,
    count(*)::integer
    into v_debits, v_credits, v_count
    from public.platform_finance_journal_lines l
   where l.journal_id = v_jid;

  if v_count < 2 or v_debits <= 0 or v_debits <> v_credits then
    raise exception 'Accounting entry % is out of balance (debits %, credits %).', v_jid, v_debits, v_credits
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke all on function app.assert_platform_journal_balanced() from public, anon, authenticated;

drop trigger if exists platform_finance_journal_lines_balanced on public.platform_finance_journal_lines;
create constraint trigger platform_finance_journal_lines_balanced
  after insert or update or delete on public.platform_finance_journal_lines
  deferrable initially deferred
  for each row execute function app.assert_platform_journal_balanced();

-- -----------------------------------------------------------------------------
-- 4. Journal sync helpers for Entries & Subscription Payments / Refunds
-- -----------------------------------------------------------------------------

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
    when 'expense'    then 'expense'
    when 'income'     then 'income'
    when 'deposit'    then 'capital'
    when 'withdrawal' then 'drawing'
    when 'transfer'   then 'transfer'
  end;

  v_prefix := case v_e.entry_type
    when 'expense'    then 'EXP'
    when 'income'     then 'INC'
    when 'deposit'    then 'CAP'
    when 'withdrawal' then 'DRW'
    when 'transfer'   then 'TRF'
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

  if v_e.entry_type = 'expense' then
    v_counter_id := coalesce(v_e.counter_account_id, app.platform_expense_account_for_category(v_e.category));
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

-- Sync subscription capture & refund journals from `platform_payments`
create or replace function app.sync_platform_payment_journals(p_payment_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_pay          public.platform_payments%rowtype;
  v_org_name     text;
  v_recv_acct_id uuid;
  v_ref_acct_id  uuid;
  v_rev_acct_id  uuid := app.platform_account_id_by_code('4010');
  v_ref_contra   uuid := app.platform_account_id_by_code('4090');
  v_jid          uuid;
  v_pay_date     date;
  v_ref_date     date;
begin
  select * into v_pay from public.platform_payments p where p.id = p_payment_id;
  if v_pay.id is null then
    return;
  end if;

  select o.name into v_org_name from public.organizations o where o.id = v_pay.organization_id;

  -- If payment is not captured/refunded, remove any prior payment/refund journals
  if v_pay.status not in ('captured', 'refunded') or v_pay.amount_minor <= 0 then
    delete from public.platform_finance_journals where source_payment_id = v_pay.id;
    return;
  end if;

  v_recv_acct_id := coalesce(
    v_pay.account_id,
    case
      when v_pay.partner_id is not null then app.ensure_partner_wallet_account(v_pay.partner_id)
      when v_pay.source = 'manual' then app.platform_account_id_by_code('1020')
      else app.platform_account_id_by_code('1030')
    end
  );
  v_pay_date := coalesce(v_pay.paid_at, v_pay.created_at, now())::date;

  -- 1. Subscription capture journal
  select j.id into v_jid
    from public.platform_finance_journals j
   where j.source_payment_id = v_pay.id
     and j.voucher_type = 'subscription_payment'
   limit 1;

  if v_jid is null then
    insert into public.platform_finance_journals (
      voucher_no, voucher_type, entry_date, currency, partner_id,
      source_payment_id, reference, narration
    )
    values (
      app.next_platform_voucher_no('SUB'),
      'subscription_payment',
      v_pay_date,
      v_pay.currency,
      v_pay.partner_id,
      v_pay.id,
      v_pay.razorpay_payment_id,
      'Subscription collected: ' || coalesce(v_org_name, 'Agency')
    )
    returning id into v_jid;
  else
    delete from public.platform_finance_journal_lines where journal_id = v_jid;
    update public.platform_finance_journals
       set entry_date = v_pay_date,
           currency   = v_pay.currency,
           partner_id = v_pay.partner_id,
           reference  = v_pay.razorpay_payment_id,
           narration  = 'Subscription collected: ' || coalesce(v_org_name, 'Agency')
     where id = v_jid;
  end if;

  insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
  values
    (v_jid, v_recv_acct_id, v_pay.partner_id, v_pay.amount_minor, 0, 'Subscription receipt'),
    (v_jid, v_rev_acct_id,  v_pay.partner_id, 0, v_pay.amount_minor, 'Subscription revenue');

  -- 2. Subscription refund journal (if refunded_amount_minor > 0)
  if coalesce(v_pay.refunded_amount_minor, 0) > 0 then
    v_ref_acct_id := coalesce(
      v_pay.refund_account_id,
      case
        when v_pay.refund_partner_id is not null then app.ensure_partner_wallet_account(v_pay.refund_partner_id)
        when v_pay.partner_id is not null then app.ensure_partner_wallet_account(v_pay.partner_id)
        when v_pay.source = 'manual' then app.platform_account_id_by_code('1020')
        else app.platform_account_id_by_code('1030')
      end
    );
    v_ref_date := coalesce(v_pay.refunded_at, v_pay.paid_at, now())::date;

    select j.id into v_jid
      from public.platform_finance_journals j
     where j.source_payment_id = v_pay.id
       and j.voucher_type = 'subscription_refund'
     limit 1;

    if v_jid is null then
      insert into public.platform_finance_journals (
        voucher_no, voucher_type, entry_date, currency, partner_id,
        source_payment_id, reference, narration
      )
      values (
        app.next_platform_voucher_no('REF'),
        'subscription_refund',
        v_ref_date,
        v_pay.currency,
        coalesce(v_pay.refund_partner_id, v_pay.partner_id),
        v_pay.id,
        v_pay.razorpay_payment_id,
        'Subscription refund: ' || coalesce(v_org_name, 'Agency')
          || coalesce(' (' || nullif(btrim(v_pay.refund_reason), '') || ')', '')
      )
      returning id into v_jid;
    else
      delete from public.platform_finance_journal_lines where journal_id = v_jid;
      update public.platform_finance_journals
         set entry_date = v_ref_date,
             currency   = v_pay.currency,
             partner_id = coalesce(v_pay.refund_partner_id, v_pay.partner_id),
             reference  = v_pay.razorpay_payment_id,
             narration  = 'Subscription refund: ' || coalesce(v_org_name, 'Agency')
               || coalesce(' (' || nullif(btrim(v_pay.refund_reason), '') || ')', '')
       where id = v_jid;
    end if;

    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values
      (v_jid, coalesce(v_ref_contra, v_rev_acct_id), coalesce(v_pay.refund_partner_id, v_pay.partner_id), v_pay.refunded_amount_minor, 0, 'Subscription refund'),
      (v_jid, v_ref_acct_id, coalesce(v_pay.refund_partner_id, v_pay.partner_id), 0, v_pay.refunded_amount_minor, 'Refund paid from account');
  else
    delete from public.platform_finance_journals
     where source_payment_id = v_pay.id
       and voucher_type = 'subscription_refund';
  end if;
end;
$$;

revoke all on function app.sync_platform_payment_journals(uuid) from public, anon, authenticated;

-- Trigger on `platform_payments` so Razorpay webhooks & manual updates auto-post journals
create or replace function app.platform_payments_sync_journal_trigger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform app.sync_platform_payment_journals(new.id);
  return new;
end;
$$;

revoke all on function app.platform_payments_sync_journal_trigger() from public, anon, authenticated;

drop trigger if exists platform_payments_sync_journal on public.platform_payments;
create trigger platform_payments_sync_journal
  after insert or update of amount_minor, refunded_amount_minor, status, currency, source, partner_id, refund_partner_id, account_id, refund_account_id, paid_at, refunded_at, refund_reason
  on public.platform_payments
  for each row execute function app.platform_payments_sync_journal_trigger();

-- Backfill journals for all existing finance entries and payments
do $$
declare
  v_row record;
begin
  for v_row in select id from public.platform_finance_entries order by entry_date asc, created_at asc, id loop
    perform app.sync_platform_entry_journal(v_row.id);
  end loop;
  for v_row in select id from public.platform_payments where status in ('captured', 'refunded') order by coalesce(paid_at, created_at) asc, id loop
    perform app.sync_platform_payment_journals(v_row.id);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Upgraded Partner, Entry, Account & Subscription RPCs
-- -----------------------------------------------------------------------------

create or replace function public.platform_finance_upsert_partner(
  p_id         uuid default null,
  p_name       text default '',
  p_role_title text default null,
  p_email      text default null,
  p_notes      text default null,
  p_is_active  boolean default true
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_role  text := nullif(btrim(coalesce(p_role_title, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_id    uuid;
begin
  perform app.assert_platform_operator();

  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'Partner name must be between 1 and 120 characters.' using errcode = '22023';
  end if;
  if v_role is not null and char_length(v_role) > 80 then
    raise exception 'Keep role under 80 characters.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Keep notes under 500 characters.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.platform_finance_partners (
      name, role_title, email, notes, is_active, created_by
    )
    values (
      v_name, v_role, v_email, v_notes, coalesce(p_is_active, true), (select auth.uid())
    )
    returning id into v_id;

    perform app.ensure_partner_wallet_account(v_id);
    return v_id;
  end if;

  update public.platform_finance_partners
     set name       = v_name,
         role_title = v_role,
         email      = v_email,
         notes      = v_notes,
         is_active  = coalesce(p_is_active, true)
   where id = p_id
   returning id into v_id;

  if v_id is null then
    raise exception 'Partner does not exist.' using errcode = 'P0002';
  end if;

  perform app.ensure_partner_wallet_account(v_id);

  update public.platform_finance_accounts
     set name      = left(v_name || ' (Partner Wallet)', 120),
         is_active = coalesce(p_is_active, true)
   where partner_id = v_id
     and sub_type = 'partner_wallet';

  return v_id;
end;
$$;

revoke all on function public.platform_finance_upsert_partner(uuid, text, text, text, text, boolean) from public, anon;
grant execute on function public.platform_finance_upsert_partner(uuid, text, text, text, text, boolean) to authenticated;

create or replace function public.platform_finance_delete_partner(p_partner_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  perform app.assert_platform_operator();

  if exists (
    select 1
    from public.platform_finance_entries e
    where e.partner_id = p_partner_id or e.to_partner_id = p_partner_id
  ) or exists (
    select 1
    from public.platform_payments pay
    where pay.partner_id = p_partner_id or pay.refund_partner_id = p_partner_id
  ) or exists (
    select 1
    from public.platform_finance_journal_lines l
    where l.partner_id = p_partner_id
       or l.account_id in (select a.id from public.platform_finance_accounts a where a.partner_id = p_partner_id)
  ) then
    raise exception 'This partner has recorded transactions. Set them inactive instead of deleting.'
      using errcode = '23503';
  end if;

  delete from public.platform_finance_accounts
   where partner_id = p_partner_id
     and sub_type = 'partner_wallet';

  delete from public.platform_finance_partners where id = p_partner_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.platform_finance_delete_partner(uuid) from public, anon;
grant execute on function public.platform_finance_delete_partner(uuid) to authenticated;

-- List partners + both wallet balances and total spend attribution (including expenses spent from Company Bank/Cash!)
drop function if exists public.platform_finance_list_partners();
create or replace function public.platform_finance_list_partners()
returns table (
  id                uuid,
  name              text,
  role_title        text,
  email             text,
  notes             text,
  is_active         boolean,
  created_at        timestamptz,
  wallet_account_id uuid,
  balances          jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with wallet_map as (
    select a.id as account_id, a.partner_id
      from public.platform_finance_accounts a
     where a.partner_id is not null and a.sub_type = 'partner_wallet'
  ),
  raw_metrics as (
    -- Wallet account debit/credit balance
    select
      wm.partner_id as pid,
      j.currency,
      sum(l.debit_minor - l.credit_minor)::bigint as wallet_delta,
      0::bigint as deposited_minor,
      0::bigint as collections_minor,
      0::bigint as transfers_in_minor,
      0::bigint as spent_minor,
      0::bigint as refunded_minor,
      0::bigint as withdrawn_minor,
      0::bigint as transfers_out_minor
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    join wallet_map wm on wm.account_id = l.account_id
    group by wm.partner_id, j.currency

    union all
    -- Partner capital introduced / drawings / attributed expenses & transfers
    select
      e.partner_id as pid,
      e.currency,
      0::bigint,
      sum(case when e.entry_type = 'deposit' then e.amount_minor else 0 end)::bigint,
      0::bigint,
      0::bigint,
      sum(case when e.entry_type = 'expense' then e.amount_minor else 0 end)::bigint,
      0::bigint,
      sum(case when e.entry_type = 'withdrawal' then e.amount_minor else 0 end)::bigint,
      sum(case when e.entry_type = 'transfer' and e.account_id = wm.account_id then e.amount_minor else 0 end)::bigint
    from public.platform_finance_entries e
    left join wallet_map wm on wm.partner_id = e.partner_id
    where e.partner_id is not null
    group by e.partner_id, e.currency

    union all
    select
      coalesce(e.to_partner_id, wa.partner_id) as pid,
      e.currency,
      0::bigint,
      0::bigint,
      0::bigint,
      sum(e.amount_minor)::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint
    from public.platform_finance_entries e
    left join public.platform_finance_accounts wa on wa.id = e.to_account_id and wa.sub_type = 'partner_wallet'
    where e.entry_type = 'transfer'
      and coalesce(e.to_partner_id, wa.partner_id) is not null
    group by coalesce(e.to_partner_id, wa.partner_id), e.currency

    union all
    select
      pay.partner_id as pid,
      pay.currency,
      0::bigint,
      0::bigint,
      sum(pay.amount_minor)::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint
    from public.platform_payments pay
    where pay.partner_id is not null
      and pay.status in ('captured', 'refunded')
    group by pay.partner_id, pay.currency

    union all
    select
      pay.refund_partner_id as pid,
      pay.currency,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      sum(pay.refunded_amount_minor)::bigint,
      0::bigint,
      0::bigint
    from public.platform_payments pay
    where pay.refund_partner_id is not null
      and pay.refunded_amount_minor > 0
    group by pay.refund_partner_id, pay.currency
  ),
  per_currency as (
    select
      r.pid,
      r.currency,
      sum(r.deposited_minor)::bigint as deposited_minor,
      sum(r.collections_minor)::bigint as collections_minor,
      sum(r.transfers_in_minor)::bigint as transfers_in_minor,
      sum(r.spent_minor)::bigint as spent_minor,
      sum(r.refunded_minor)::bigint as refunded_by_partner_minor,
      sum(r.withdrawn_minor)::bigint as withdrawn_minor,
      sum(r.transfers_out_minor)::bigint as transfers_out_minor,
      sum(r.wallet_delta)::bigint as balance_minor
    from raw_metrics r
    group by r.pid, r.currency
  ),
  partner_balances as (
    select
      pc.pid,
      jsonb_agg(
        jsonb_build_object(
          'currency', pc.currency,
          'deposited_minor', pc.deposited_minor,
          'collections_minor', pc.collections_minor,
          'transfers_in_minor', pc.transfers_in_minor,
          'spent_minor', pc.spent_minor,
          'refunded_by_partner_minor', pc.refunded_by_partner_minor,
          'withdrawn_minor', pc.withdrawn_minor,
          'transfers_out_minor', pc.transfers_out_minor,
          'balance_minor', pc.balance_minor
        )
        order by pc.currency
      ) as balances
    from per_currency pc
    group by pc.pid
  )
  select
    p.id,
    p.name,
    p.role_title,
    p.email,
    p.notes,
    p.is_active,
    p.created_at,
    wm.account_id as wallet_account_id,
    coalesce(pb.balances, '[]'::jsonb)
  from public.platform_finance_partners p
  left join wallet_map wm on wm.partner_id = p.id
  left join partner_balances pb on pb.pid = p.id
  order by p.is_active desc, p.created_at asc, p.id;
end;
$$;

revoke all on function public.platform_finance_list_partners() from public, anon;
grant execute on function public.platform_finance_list_partners() to authenticated;

-- List Chart of Accounts with live balances per currency
create or replace function public.platform_finance_list_accounts(p_include_inactive boolean default true)
returns table (
  id                   uuid,
  code                 text,
  name                 text,
  account_type         text,
  sub_type             text,
  normal_balance       text,
  partner_id           uuid,
  partner_name         text,
  bank_name            text,
  account_number_last4 text,
  default_currency     public.currency_code,
  is_system            boolean,
  is_active            boolean,
  notes                text,
  created_at           timestamptz,
  balances             jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with sums as (
    select
      l.account_id,
      j.currency,
      sum(l.debit_minor)::bigint  as debit_minor,
      sum(l.credit_minor)::bigint as credit_minor
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    group by l.account_id, j.currency
  ),
  per_acct as (
    select
      a.id as acct_id,
      jsonb_agg(
        jsonb_build_object(
          'currency', s.currency,
          'debit_minor', s.debit_minor,
          'credit_minor', s.credit_minor,
          'balance_minor', case
            when a.normal_balance = 'debit' then (s.debit_minor - s.credit_minor)
            else (s.credit_minor - s.debit_minor)
          end
        )
        order by s.currency
      ) as balances
    from public.platform_finance_accounts a
    join sums s on s.account_id = a.id
    group by a.id
  )
  select
    a.id,
    a.code,
    a.name,
    a.account_type,
    a.sub_type,
    a.normal_balance,
    a.partner_id,
    p.name as partner_name,
    a.bank_name,
    a.account_number_last4,
    a.default_currency,
    a.is_system,
    a.is_active,
    a.notes,
    a.created_at,
    coalesce(pa.balances, '[]'::jsonb)
  from public.platform_finance_accounts a
  left join public.platform_finance_partners p on p.id = a.partner_id
  left join per_acct pa on pa.acct_id = a.id
  where (coalesce(p_include_inactive, true) or a.is_active = true)
  order by a.code asc, a.name asc;
end;
$$;

revoke all on function public.platform_finance_list_accounts(boolean) from public, anon;
grant execute on function public.platform_finance_list_accounts(boolean) to authenticated;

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
    'cash', 'bank', 'gateway', 'partner_wallet', 'receivable', 'tax_input', 'other_asset',
    'tax_payable', 'payable', 'other_liability',
    'capital', 'drawings',
    'subscription_revenue', 'other_income', 'sales_refund',
    'operating_expense', 'other'
  ) then
    raise exception 'Choose a valid account subtype.' using errcode = '22023';
  end if;

  v_norm := case
    when v_sub in ('drawings', 'sales_refund') then 'debit'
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

-- Upgraded list entries (exposes treasury account_id, to_account_id, counter_account_id, tax_minor, voucher_no)
drop function if exists public.platform_finance_list_entries(text, uuid, text, integer);
create or replace function public.platform_finance_list_entries(
  p_entry_type text default null,
  p_partner_id uuid default null,
  p_currency   text default null,
  p_limit      integer default 200,
  p_account_id uuid default null
)
returns table (
  id                   uuid,
  entry_type           text,
  partner_id           uuid,
  partner_name         text,
  to_partner_id        uuid,
  to_partner_name      text,
  account_id           uuid,
  account_name         text,
  to_account_id        uuid,
  to_account_name      text,
  counter_account_id   uuid,
  counter_account_name text,
  amount_minor         bigint,
  tax_minor            bigint,
  tax_label            text,
  currency             public.currency_code,
  category             text,
  description          text,
  reference            text,
  voucher_no           text,
  entry_date           date,
  created_at           timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type     text := nullif(btrim(coalesce(p_entry_type, '')), '');
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
begin
  perform app.assert_platform_operator();

  return query
  select
    e.id,
    e.entry_type,
    e.partner_id,
    p.name as partner_name,
    e.to_partner_id,
    tp.name as to_partner_name,
    e.account_id,
    acct.name as account_name,
    e.to_account_id,
    to_acct.name as to_account_name,
    e.counter_account_id,
    ctr_acct.name as counter_account_name,
    e.amount_minor,
    e.tax_minor,
    e.tax_label,
    e.currency,
    e.category,
    e.description,
    e.reference,
    j.voucher_no,
    e.entry_date,
    e.created_at
  from public.platform_finance_entries e
  left join public.platform_finance_partners p on p.id = e.partner_id
  left join public.platform_finance_partners tp on tp.id = e.to_partner_id
  left join public.platform_finance_accounts acct on acct.id = e.account_id
  left join public.platform_finance_accounts to_acct on to_acct.id = e.to_account_id
  left join public.platform_finance_accounts ctr_acct on ctr_acct.id = e.counter_account_id
  left join public.platform_finance_journals j on j.source_entry_id = e.id
  where (v_type is null or e.entry_type = v_type)
    and (p_partner_id is null or e.partner_id = p_partner_id or e.to_partner_id = p_partner_id)
    and (
      p_account_id is null
      or e.account_id = p_account_id
      or e.to_account_id = p_account_id
      or e.counter_account_id = p_account_id
    )
    and (v_currency is null or e.currency = v_currency)
  order by e.entry_date desc, e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_entries(text, uuid, text, integer, uuid) from public, anon;
grant execute on function public.platform_finance_list_entries(text, uuid, text, integer, uuid) to authenticated;

-- Upgraded create entry: supports Cash / Bank / Gateway / Partner accounts, Income, Tax split, and posts Journal
drop function if exists public.platform_finance_create_entry(
  text, uuid, uuid, bigint, public.currency_code, text, text, text, date
);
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

  if v_type not in ('expense', 'income', 'deposit', 'withdrawal', 'transfer') then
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

  -- Resolve source treasury account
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

  -- If partner wasn't explicitly set and the chosen treasury account belongs to a partner, attribute it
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
  if v_type not in ('expense', 'income') then
    v_tax_minor := 0;
    v_tax_label := null;
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 240 then
    raise exception 'Enter a description (up to 240 characters).' using errcode = '22023';
  end if;

  if v_ctr_id is null then
    v_ctr_id := case v_type
      when 'expense'    then app.platform_expense_account_for_category(v_category)
      when 'income'     then app.platform_account_id_by_code('4020')
      when 'deposit'    then app.platform_account_id_by_code('3010')
      when 'withdrawal' then app.platform_account_id_by_code('3020')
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

revoke all on function public.platform_finance_create_entry(
  text, uuid, uuid, bigint, public.currency_code, text, text, text, date, uuid, uuid, uuid, bigint, text
) from public, anon;
grant execute on function public.platform_finance_create_entry(
  text, uuid, uuid, bigint, public.currency_code, text, text, text, date, uuid, uuid, uuid, bigint, text
) to authenticated;

-- Upgrade manual subscription payment recording & refund RPCs to accept explicit Cash/Bank/Gateway/Partner `p_account_id`
drop function if exists public.platform_finance_record_payment(
  uuid, uuid, bigint, public.currency_code, timestamptz, uuid, text, text
);
create or replace function public.platform_finance_record_payment(
  p_organization_id uuid,
  p_plan_id         uuid default null,
  p_amount_minor    bigint default 0,
  p_currency        public.currency_code default 'INR',
  p_paid_at         timestamptz default null,
  p_partner_id      uuid default null,
  p_reference       text default null,
  p_notes           text default null,
  p_account_id      uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ref        text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes      text := nullif(btrim(coalesce(p_notes, '')), '');
  v_account_id uuid := p_account_id;
  v_partner_id uuid := p_partner_id;
  v_id         uuid;
begin
  perform app.assert_platform_operator();

  if p_organization_id is null or not exists (
    select 1 from public.organizations org where org.id = p_organization_id
  ) then
    raise exception 'Choose a valid agency.' using errcode = '22023';
  end if;
  if p_plan_id is not null and not exists (
    select 1 from public.platform_plans pl where pl.id = p_plan_id
  ) then
    raise exception 'Selected plan does not exist.' using errcode = '22023';
  end if;
  if v_partner_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = v_partner_id
  ) then
    raise exception 'Selected partner does not exist.' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Keep notes under 500 characters.' using errcode = '22023';
  end if;

  if v_account_id is null then
    v_account_id := case
      when v_partner_id is not null then app.ensure_partner_wallet_account(v_partner_id)
      else app.platform_account_id_by_code('1020')
    end;
  end if;
  if v_account_id is null or not exists (
    select 1 from public.platform_finance_accounts a where a.id = v_account_id
  ) then
    raise exception 'Choose a valid receiving account.' using errcode = '22023';
  end if;

  if v_partner_id is null then
    select a.partner_id into v_partner_id from public.platform_finance_accounts a where a.id = v_account_id;
  end if;

  insert into public.platform_payments (
    organization_id,
    plan_id,
    amount_minor,
    currency,
    status,
    source,
    partner_id,
    account_id,
    notes,
    razorpay_payment_id,
    paid_at
  )
  values (
    p_organization_id,
    p_plan_id,
    p_amount_minor,
    coalesce(p_currency, 'INR'),
    'captured',
    'manual',
    v_partner_id,
    v_account_id,
    v_notes,
    coalesce(v_ref, 'manual_' || replace(gen_random_uuid()::text, '-', '')),
    coalesce(p_paid_at, now())
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.platform_finance_record_payment(
  uuid, uuid, bigint, public.currency_code, timestamptz, uuid, text, text, uuid
) from public, anon;
grant execute on function public.platform_finance_record_payment(
  uuid, uuid, bigint, public.currency_code, timestamptz, uuid, text, text, uuid
) to authenticated;

drop function if exists public.platform_finance_refund_payment(uuid, bigint, text, uuid, boolean);
create or replace function public.platform_finance_refund_payment(
  p_payment_id          uuid,
  p_refund_amount_minor bigint default null,
  p_refund_reason       text default null,
  p_refund_partner_id   uuid default null,
  p_cancel_subscription boolean default false,
  p_refund_account_id   uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_pay           public.platform_payments%rowtype;
  v_refund_minor  bigint;
  v_reason        text := nullif(btrim(coalesce(p_refund_reason, '')), '');
  v_ref_acct_id   uuid := p_refund_account_id;
  v_ref_part_id   uuid := p_refund_partner_id;
  v_next_status   text;
begin
  perform app.assert_platform_operator();

  select *
    into v_pay
    from public.platform_payments pay
   where pay.id = p_payment_id
     for update;

  if v_pay.id is null then
    raise exception 'Subscription payment not found.' using errcode = 'P0002';
  end if;

  if v_pay.status not in ('captured', 'refunded') then
    raise exception 'Only paid subscription charges can be refunded.' using errcode = '22023';
  end if;

  v_refund_minor := coalesce(p_refund_amount_minor, v_pay.amount_minor);
  if v_refund_minor < 0 or v_refund_minor > v_pay.amount_minor then
    raise exception 'Refund amount must be between 0 and the paid amount.' using errcode = '22023';
  end if;

  if v_ref_part_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = v_ref_part_id
  ) then
    raise exception 'Selected partner does not exist.' using errcode = '22023';
  end if;

  if v_refund_minor > 0 then
    if v_ref_acct_id is null then
      v_ref_acct_id := case
        when v_ref_part_id is not null then app.ensure_partner_wallet_account(v_ref_part_id)
        when v_pay.account_id is not null then v_pay.account_id
        when v_pay.source = 'manual' then app.platform_account_id_by_code('1020')
        else app.platform_account_id_by_code('1030')
      end;
    end if;
    if v_ref_acct_id is null or not exists (
      select 1 from public.platform_finance_accounts a where a.id = v_ref_acct_id
    ) then
      raise exception 'Choose a valid refund payout account.' using errcode = '22023';
    end if;
    if v_ref_part_id is null then
      select a.partner_id into v_ref_part_id from public.platform_finance_accounts a where a.id = v_ref_acct_id;
    end if;
  else
    v_ref_acct_id := null;
    v_ref_part_id := null;
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'Keep refund reason under 500 characters.' using errcode = '22023';
  end if;

  v_next_status := case when v_refund_minor > 0 then 'refunded' else 'captured' end;

  update public.platform_payments
     set refunded_amount_minor = v_refund_minor,
         refunded_at           = case when v_refund_minor > 0 then coalesce(refunded_at, now()) else null end,
         refund_reason         = case when v_refund_minor > 0 then v_reason else null end,
         refund_partner_id     = v_ref_part_id,
         refund_account_id     = v_ref_acct_id,
         status                = v_next_status
   where id = v_pay.id;

  if coalesce(p_cancel_subscription, false) and v_refund_minor > 0 then
    update public.platform_subscriptions
       set status     = 'canceled',
           updated_by = (select auth.uid())
     where organization_id = v_pay.organization_id;
  end if;

  return v_pay.id;
end;
$$;

revoke all on function public.platform_finance_refund_payment(
  uuid, bigint, text, uuid, boolean, uuid
) from public, anon;
grant execute on function public.platform_finance_refund_payment(
  uuid, bigint, text, uuid, boolean, uuid
) to authenticated;

drop function if exists public.platform_finance_list_payments(text, uuid, integer);
create or replace function public.platform_finance_list_payments(
  p_status          text default null,
  p_organization_id uuid default null,
  p_limit           integer default 200
)
returns table (
  id                       uuid,
  organization_id          uuid,
  organization_name        text,
  plan_id                  uuid,
  plan_name                text,
  amount_minor             bigint,
  refunded_amount_minor    bigint,
  currency                 public.currency_code,
  status                   text,
  source                   text,
  partner_id               uuid,
  partner_name             text,
  account_id               uuid,
  account_name             text,
  refund_partner_id        uuid,
  refund_partner_name      text,
  refund_account_id        uuid,
  refund_account_name      text,
  refund_reason            text,
  refunded_at              timestamptz,
  notes                    text,
  razorpay_payment_id      text,
  razorpay_subscription_id text,
  failure_reason           text,
  paid_at                  timestamptz,
  created_at               timestamptz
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
    pay.id,
    pay.organization_id,
    org.name,
    pay.plan_id,
    plan.name,
    pay.amount_minor,
    pay.refunded_amount_minor,
    pay.currency,
    pay.status,
    pay.source,
    pay.partner_id,
    col_partner.name,
    pay.account_id,
    col_acct.name,
    pay.refund_partner_id,
    ref_partner.name,
    pay.refund_account_id,
    ref_acct.name,
    pay.refund_reason,
    pay.refunded_at,
    pay.notes,
    pay.razorpay_payment_id,
    pay.razorpay_subscription_id,
    pay.failure_reason,
    pay.paid_at,
    pay.created_at
  from public.platform_payments pay
  join public.organizations org on org.id = pay.organization_id
  left join public.platform_plans plan on plan.id = pay.plan_id
  left join public.platform_finance_partners col_partner on col_partner.id = pay.partner_id
  left join public.platform_finance_accounts col_acct on col_acct.id = pay.account_id
  left join public.platform_finance_partners ref_partner on ref_partner.id = pay.refund_partner_id
  left join public.platform_finance_accounts ref_acct on ref_acct.id = pay.refund_account_id
  where (p_status is null or pay.status = p_status)
    and (p_organization_id is null or pay.organization_id = p_organization_id)
  order by pay.created_at desc, pay.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_payments(text, uuid, integer) from public, anon;
grant execute on function public.platform_finance_list_payments(text, uuid, integer) to authenticated;

-- Upgraded summary RPC: computed from journal lines so cash/bank/gateway/partner liquidity & P&L always reconcile!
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
  combined_partner_balance_minor bigint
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
      -- Subscription revenue (credits - debits on subscription_revenue accounts)
      sum(case when a.sub_type = 'subscription_revenue' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as sub_gross_minor,
      -- Refunds (debits - credits on sales_refund)
      sum(case when a.sub_type = 'sales_refund' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as sub_refund_minor,
      -- Other business income
      sum(case when a.sub_type = 'other_income' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as other_inc_minor,
      -- Expenses (debits - credits on expense accounts)
      sum(case when a.account_type = 'expense' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as expenses_minor,
      -- Capital & drawings
      sum(case when a.sub_type = 'capital' then (l.credit_minor - l.debit_minor) else 0 end)::bigint as capital_minor,
      sum(case when a.sub_type = 'drawings' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as drawings_minor,
      -- Cash + Bank + Gateway
      sum(case when a.sub_type in ('cash', 'bank', 'gateway') then (l.debit_minor - l.credit_minor) else 0 end)::bigint as liquid_company_minor,
      -- Partner Wallets
      sum(case when a.sub_type = 'partner_wallet' then (l.debit_minor - l.credit_minor) else 0 end)::bigint as partner_wallet_minor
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
    t.partner_wallet_minor as combined_partner_balance_minor
  from acct_totals t
  order by t.currency;
end;
$$;

revoke all on function public.platform_finance_summary() from public, anon;
grant execute on function public.platform_finance_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- 6. CA / Accountant RPCs: Manual Journal Vouchers, Journal Register, Ledger,
--    Trial Balance, Profit & Loss, and Balance Sheet
-- -----------------------------------------------------------------------------

create or replace function public.platform_finance_create_journal(
  p_entry_date date,
  p_currency   public.currency_code,
  p_narration  text,
  p_reference  text default null,
  p_lines      jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_narration  text := btrim(coalesce(p_narration, ''));
  v_ref        text := nullif(btrim(coalesce(p_reference, '')), '');
  v_date       date := coalesce(p_entry_date, (now() at time zone 'utc')::date);
  v_jid        uuid;
  v_line       jsonb;
  v_acct_id    uuid;
  v_partner_id uuid;
  v_debit      bigint;
  v_credit     bigint;
  v_memo       text;
  v_sum_dr     bigint := 0;
  v_sum_cr     bigint := 0;
  v_line_count integer := 0;
begin
  perform app.assert_platform_operator();

  if char_length(v_narration) < 1 or char_length(v_narration) > 300 then
    raise exception 'Enter a journal narration (up to 300 characters).' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then
    raise exception 'Journal lines must be a valid array.' using errcode = '22023';
  end if;

  insert into public.platform_finance_journals (
    voucher_no, voucher_type, entry_date, currency, reference, narration, created_by
  )
  values (
    app.next_platform_voucher_no('JV'),
    'journal',
    v_date,
    coalesce(p_currency, 'INR'),
    v_ref,
    v_narration,
    (select auth.uid())
  )
  returning id into v_jid;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_acct_id := nullif(btrim(coalesce(v_line->>'account_id', '')), '')::uuid;
    v_partner_id := case when nullif(btrim(coalesce(v_line->>'partner_id', '')), '') is not null
      then (v_line->>'partner_id')::uuid else null end;
    v_debit := coalesce((v_line->>'debit_minor')::bigint, 0);
    v_credit := coalesce((v_line->>'credit_minor')::bigint, 0);
    v_memo := nullif(btrim(coalesce(v_line->>'line_memo', '')), '');

    if v_acct_id is null or not exists (select 1 from public.platform_finance_accounts a where a.id = v_acct_id) then
      raise exception 'Each journal line must select a valid ledger account.' using errcode = '22023';
    end if;
    if (v_debit > 0 and v_credit > 0) or (v_debit = 0 and v_credit = 0) or v_debit < 0 or v_credit < 0 then
      raise exception 'Each journal line must have either a positive debit or a positive credit.' using errcode = '22023';
    end if;

    v_sum_dr := v_sum_dr + v_debit;
    v_sum_cr := v_sum_cr + v_credit;
    v_line_count := v_line_count + 1;

    insert into public.platform_finance_journal_lines (journal_id, account_id, partner_id, debit_minor, credit_minor, line_memo)
    values (v_jid, v_acct_id, v_partner_id, v_debit, v_credit, v_memo);
  end loop;

  if v_line_count < 2 or v_sum_dr <= 0 or v_sum_dr <> v_sum_cr then
    raise exception 'Manual journal must have at least 2 lines and total debits must equal total credits.'
      using errcode = '22023';
  end if;

  return v_jid;
end;
$$;

revoke all on function public.platform_finance_create_journal(date, public.currency_code, text, text, jsonb) from public, anon;
grant execute on function public.platform_finance_create_journal(date, public.currency_code, text, text, jsonb) to authenticated;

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
  if v_j.source_payment_id is not null then
    raise exception 'Subscription payment/refund journals are synced automatically from Subscriptions & Refunds.'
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

revoke all on function public.platform_finance_delete_journal(uuid) from public, anon;
grant execute on function public.platform_finance_delete_journal(uuid) to authenticated;

create or replace function public.platform_finance_list_journals(
  p_from_date    date default null,
  p_to_date      date default null,
  p_voucher_type text default null,
  p_account_id   uuid default null,
  p_currency     text default null,
  p_limit        integer default 200
)
returns table (
  id                uuid,
  voucher_no        text,
  voucher_type      text,
  entry_date        date,
  currency          public.currency_code,
  partner_id        uuid,
  partner_name      text,
  source_entry_id   uuid,
  source_payment_id uuid,
  reference         text,
  narration         text,
  total_minor       bigint,
  lines             jsonb,
  created_at        timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type     text := nullif(btrim(coalesce(p_voucher_type, '')), '');
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
begin
  perform app.assert_platform_operator();

  return query
  with agg as (
    select
      l.journal_id,
      sum(l.debit_minor)::bigint as total_minor,
      jsonb_agg(
        jsonb_build_object(
          'id', l.id,
          'account_id', l.account_id,
          'account_code', a.code,
          'account_name', a.name,
          'account_type', a.account_type,
          'partner_id', l.partner_id,
          'partner_name', lp.name,
          'debit_minor', l.debit_minor,
          'credit_minor', l.credit_minor,
          'line_memo', l.line_memo
        )
        order by (l.debit_minor > 0) desc, a.code asc, l.id
      ) as lines
    from public.platform_finance_journal_lines l
    join public.platform_finance_accounts a on a.id = l.account_id
    left join public.platform_finance_partners lp on lp.id = l.partner_id
    group by l.journal_id
  )
  select
    j.id,
    j.voucher_no,
    j.voucher_type,
    j.entry_date,
    j.currency,
    j.partner_id,
    p.name as partner_name,
    j.source_entry_id,
    j.source_payment_id,
    j.reference,
    j.narration,
    coalesce(agg.total_minor, 0)::bigint,
    coalesce(agg.lines, '[]'::jsonb),
    j.created_at
  from public.platform_finance_journals j
  left join public.platform_finance_partners p on p.id = j.partner_id
  left join agg on agg.journal_id = j.id
  where (p_from_date is null or j.entry_date >= p_from_date)
    and (p_to_date is null or j.entry_date <= p_to_date)
    and (v_type is null or j.voucher_type = v_type)
    and (v_currency is null or j.currency = v_currency)
    and (
      p_account_id is null
      or exists (
        select 1 from public.platform_finance_journal_lines fl
         where fl.journal_id = j.id and fl.account_id = p_account_id
      )
    )
  order by j.entry_date desc, j.created_at desc, j.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_journals(date, date, text, uuid, text, integer) from public, anon;
grant execute on function public.platform_finance_list_journals(date, date, text, uuid, text, integer) to authenticated;

-- Account Statement / General Ledger with Running Balance
create or replace function public.platform_finance_account_ledger(
  p_account_id uuid,
  p_from_date  date default null,
  p_to_date    date default null,
  p_currency   text default null
)
returns table (
  line_id              uuid,
  journal_id           uuid,
  voucher_no           text,
  voucher_type         text,
  entry_date           date,
  currency             public.currency_code,
  narration            text,
  reference            text,
  counterparty_accounts text,
  partner_name         text,
  debit_minor          bigint,
  credit_minor         bigint,
  opening_balance_minor bigint,
  running_balance_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_currency text := nullif(upper(btrim(coalesce(p_currency, ''))), '');
  v_acct     public.platform_finance_accounts%rowtype;
begin
  perform app.assert_platform_operator();

  select * into v_acct from public.platform_finance_accounts a where a.id = p_account_id;
  if v_acct.id is null then
    raise exception 'Ledger account not found.' using errcode = 'P0002';
  end if;

  return query
  with opening as (
    select
      j.currency,
      sum(
        case
          when v_acct.normal_balance = 'debit' then (l.debit_minor - l.credit_minor)
          else (l.credit_minor - l.debit_minor)
        end
      )::bigint as open_minor
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    where l.account_id = p_account_id
      and p_from_date is not null
      and j.entry_date < p_from_date
      and (v_currency is null or j.currency = v_currency)
    group by j.currency
  ),
  rows_raw as (
    select
      l.id as line_id,
      j.id as journal_id,
      j.voucher_no,
      j.voucher_type,
      j.entry_date,
      j.currency,
      coalesce(nullif(btrim(l.line_memo), ''), j.narration) as narration,
      j.reference,
      (
        select string_agg(distinct oa.name, ', ')
          from public.platform_finance_journal_lines ol
          join public.platform_finance_accounts oa on oa.id = ol.account_id
         where ol.journal_id = j.id and ol.account_id <> p_account_id
      ) as counterparty_accounts,
      coalesce(lp.name, jp.name) as partner_name,
      l.debit_minor,
      l.credit_minor,
      coalesce(o.open_minor, 0)::bigint as open_minor,
      case
        when v_acct.normal_balance = 'debit' then (l.debit_minor - l.credit_minor)
        else (l.credit_minor - l.debit_minor)
      end as signed_delta,
      j.created_at
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    left join public.platform_finance_partners lp on lp.id = l.partner_id
    left join public.platform_finance_partners jp on jp.id = j.partner_id
    left join opening o on o.currency = j.currency
    where l.account_id = p_account_id
      and (p_from_date is null or j.entry_date >= p_from_date)
      and (p_to_date is null or j.entry_date <= p_to_date)
      and (v_currency is null or j.currency = v_currency)
  )
  select
    rr.line_id,
    rr.journal_id,
    rr.voucher_no,
    rr.voucher_type,
    rr.entry_date,
    rr.currency,
    rr.narration,
    rr.reference,
    rr.counterparty_accounts,
    rr.partner_name,
    rr.debit_minor,
    rr.credit_minor,
    rr.open_minor as opening_balance_minor,
    (
      rr.open_minor + sum(rr.signed_delta) over (
        partition by rr.currency
        order by rr.entry_date asc, rr.created_at asc, rr.line_id asc
        rows between unbounded preceding and current row
      )
    )::bigint as running_balance_minor
  from rows_raw rr
  order by rr.entry_date asc, rr.created_at asc, rr.line_id asc;
end;
$$;

revoke all on function public.platform_finance_account_ledger(uuid, date, date, text) from public, anon;
grant execute on function public.platform_finance_account_ledger(uuid, date, date, text) to authenticated;

-- Trial Balance RPC
create or replace function public.platform_finance_trial_balance(
  p_from_date date default null,
  p_as_of_date date default null,
  p_currency   text default null
)
returns table (
  account_id           uuid,
  code                 text,
  name                 text,
  account_type         text,
  sub_type             text,
  normal_balance       text,
  currency             public.currency_code,
  period_debit_minor   bigint,
  period_credit_minor  bigint,
  closing_debit_minor  bigint,
  closing_credit_minor bigint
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
  with sums as (
    select
      l.account_id,
      j.currency,
      sum(l.debit_minor)::bigint as dr,
      sum(l.credit_minor)::bigint as cr
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    where (p_from_date is null or j.entry_date >= p_from_date)
      and (p_as_of_date is null or j.entry_date <= p_as_of_date)
      and (v_currency is null or j.currency = v_currency)
    group by l.account_id, j.currency
  )
  select
    a.id as account_id,
    a.code,
    a.name,
    a.account_type,
    a.sub_type,
    a.normal_balance,
    s.currency,
    s.dr as period_debit_minor,
    s.cr as period_credit_minor,
    case when s.dr > s.cr then (s.dr - s.cr) else 0::bigint end as closing_debit_minor,
    case when s.cr > s.dr then (s.cr - s.dr) else 0::bigint end as closing_credit_minor
  from sums s
  join public.platform_finance_accounts a on a.id = s.account_id
  where s.dr > 0 or s.cr > 0
  order by s.currency asc, a.code asc;
end;
$$;

revoke all on function public.platform_finance_trial_balance(date, date, text) from public, anon;
grant execute on function public.platform_finance_trial_balance(date, date, text) to authenticated;

-- Profit & Loss + Balance Sheet rows in one clean report RPC
create or replace function public.platform_finance_statements(
  p_from_date  date default null,
  p_as_of_date date default null,
  p_currency   text default null
)
returns table (
  section        text,
  account_id     uuid,
  code           text,
  name           text,
  account_type   text,
  sub_type       text,
  currency       public.currency_code,
  amount_minor   bigint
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
  -- P&L rows (income & expense for the selected date range)
  with pnl_sums as (
    select
      a.id as account_id,
      a.code,
      a.name,
      a.account_type,
      a.sub_type,
      j.currency,
      case
        when a.account_type = 'income' then (sum(l.credit_minor) - sum(l.debit_minor))::bigint
        else (sum(l.debit_minor) - sum(l.credit_minor))::bigint
      end as amt
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    join public.platform_finance_accounts a on a.id = l.account_id
    where a.account_type in ('income', 'expense')
      and (p_from_date is null or j.entry_date >= p_from_date)
      and (p_as_of_date is null or j.entry_date <= p_as_of_date)
      and (v_currency is null or j.currency = v_currency)
    group by a.id, a.code, a.name, a.account_type, a.sub_type, j.currency
  ),
  -- Balance sheet rows (cumulative as of `p_as_of_date`)
  bs_sums as (
    select
      a.id as account_id,
      a.code,
      a.name,
      a.account_type,
      a.sub_type,
      j.currency,
      case
        when a.account_type = 'asset' then (sum(l.debit_minor) - sum(l.credit_minor))::bigint
        when a.account_type = 'liability' then (sum(l.credit_minor) - sum(l.debit_minor))::bigint
        else (sum(l.credit_minor) - sum(l.debit_minor))::bigint
      end as amt
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    join public.platform_finance_accounts a on a.id = l.account_id
    where a.account_type in ('asset', 'liability', 'equity')
      and (p_as_of_date is null or j.entry_date <= p_as_of_date)
      and (v_currency is null or j.currency = v_currency)
    group by a.id, a.code, a.name, a.account_type, a.sub_type, j.currency
  ),
  bs_retained as (
    select
      null::uuid as account_id,
      '3990'::text as code,
      'Retained Earnings (Net Profit / Loss)'::text as name,
      'equity'::text as account_type,
      'retained_earnings'::text as sub_type,
      j.currency,
      (
        sum(case when a.account_type = 'income' then (l.credit_minor - l.debit_minor) else 0 end)
        - sum(case when a.account_type = 'expense' then (l.debit_minor - l.credit_minor) else 0 end)
      )::bigint as amt
    from public.platform_finance_journal_lines l
    join public.platform_finance_journals j on j.id = l.journal_id
    join public.platform_finance_accounts a on a.id = l.account_id
    where a.account_type in ('income', 'expense')
      and (p_as_of_date is null or j.entry_date <= p_as_of_date)
      and (v_currency is null or j.currency = v_currency)
    group by j.currency
  )
  select 'pnl'::text, ps.account_id, ps.code, ps.name, ps.account_type, ps.sub_type, ps.currency, ps.amt
    from pnl_sums ps where ps.amt <> 0
  union all
  select 'balance_sheet'::text, bs.account_id, bs.code, bs.name, bs.account_type, bs.sub_type, bs.currency, bs.amt
    from bs_sums bs where bs.amt <> 0
  union all
  select 'balance_sheet'::text, br.account_id, br.code, br.name, br.account_type, br.sub_type, br.currency, br.amt
    from bs_retained br where br.amt <> 0
  order by 1, 7, 3;
end;
$$;

revoke all on function public.platform_finance_statements(date, date, text) from public, anon;
grant execute on function public.platform_finance_statements(date, date, text) to authenticated;
