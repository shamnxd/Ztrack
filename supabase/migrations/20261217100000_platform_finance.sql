-- 20261217100000_platform_finance.sql
--
-- Internal SaaS finance management for platform operators:
--   1. Partners (`platform_finance_partners`) with individual account tracking.
--   2. Partner ledger (`platform_finance_entries`): expenses spent by each partner,
--      capital deposits, withdrawals, and partner-to-partner settlements.
--   3. Manual subscription payment recording & subscription refund tracking
--      on `platform_payments`, optionally linked to a partner account.
--   4. Strictly gated with `app.assert_platform_operator()`, RLS enabled with no
--      tenant/public policies, and added to security whitelists.

-- -----------------------------------------------------------------------------
-- 1. Partners table
-- -----------------------------------------------------------------------------

create table if not exists public.platform_finance_partners (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  role_title  text check (role_title is null or char_length(btrim(role_title)) <= 80),
  email       text check (email is null or char_length(btrim(email)) <= 254),
  notes       text check (notes is null or char_length(notes) <= 500),
  is_active   boolean not null default true,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.platform_finance_partners is
  'Co-founders / business partners who hold capital accounts or pay platform expenses.';

alter table public.platform_finance_partners enable row level security;

revoke all on table public.platform_finance_partners from public, anon, authenticated;

drop policy if exists platform_finance_partners_no_client on public.platform_finance_partners;
create policy platform_finance_partners_no_client on public.platform_finance_partners
  for all to authenticated
  using (false)
  with check (false);

create trigger platform_finance_partners_updated_at
  before update on public.platform_finance_partners
  for each row execute function app.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Partner ledger (expenses, deposits, withdrawals, transfers)
-- -----------------------------------------------------------------------------

create table if not exists public.platform_finance_entries (
  id            uuid primary key default gen_random_uuid(),
  entry_type    text not null check (entry_type in ('expense', 'deposit', 'withdrawal', 'transfer')),
  partner_id    uuid not null references public.platform_finance_partners (id) on delete restrict,
  to_partner_id uuid references public.platform_finance_partners (id) on delete restrict,
  amount_minor  bigint not null check (amount_minor > 0),
  currency      public.currency_code not null default 'INR',
  category      text check (category is null or char_length(btrim(category)) <= 60),
  description   text not null check (char_length(btrim(description)) between 1 and 240),
  reference     text check (reference is null or char_length(btrim(reference)) <= 120),
  entry_date    date not null default (now() at time zone 'utc')::date,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint platform_finance_entries_transfer_check check (
    (entry_type = 'transfer' and to_partner_id is not null and to_partner_id <> partner_id)
    or (entry_type <> 'transfer' and to_partner_id is null)
  )
);

create index if not exists platform_finance_entries_partner_idx
  on public.platform_finance_entries (partner_id, entry_date desc, created_at desc);
create index if not exists platform_finance_entries_to_partner_idx
  on public.platform_finance_entries (to_partner_id, entry_date desc, created_at desc)
  where to_partner_id is not null;
create index if not exists platform_finance_entries_date_idx
  on public.platform_finance_entries (entry_date desc, created_at desc);

comment on table public.platform_finance_entries is
  'Internal expenses, partner fund deposits, withdrawals, and partner-to-partner transfers.';

alter table public.platform_finance_entries enable row level security;

revoke all on table public.platform_finance_entries from public, anon, authenticated;

drop policy if exists platform_finance_entries_no_client on public.platform_finance_entries;
create policy platform_finance_entries_no_client on public.platform_finance_entries
  for all to authenticated
  using (false)
  with check (false);

-- -----------------------------------------------------------------------------
-- 3. Extend `platform_payments` for manual entries, partner credit & refunds
-- -----------------------------------------------------------------------------

alter table public.platform_payments
  add column if not exists source text not null default 'razorpay'
    check (source in ('razorpay', 'manual')),
  add column if not exists partner_id uuid references public.platform_finance_partners (id) on delete set null,
  add column if not exists refunded_amount_minor bigint not null default 0
    check (refunded_amount_minor >= 0),
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_reason text
    check (refund_reason is null or char_length(refund_reason) <= 500),
  add column if not exists refund_partner_id uuid references public.platform_finance_partners (id) on delete set null,
  add column if not exists notes text
    check (notes is null or char_length(notes) <= 500);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.platform_payments'::regclass
      and conname = 'platform_payments_refunded_lte_amount'
  ) then
    alter table public.platform_payments
      add constraint platform_payments_refunded_lte_amount
      check (refunded_amount_minor <= amount_minor);
  end if;
end $$;

-- Keep `platform_revenue_summary()` aligned with partial/full refunds while preserving
-- net captured totals for Razorpay and manual subscription payments.
create or replace function public.platform_revenue_summary()
returns table (
  currency                   public.currency_code,
  monthly_recurring_minor    bigint,
  subscription_count         integer,
  collected_this_month_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with recurring as (
    select
      plans.currency as currency,
      sum(
        round(
          case plans.billing_interval
            when 'month' then plans.amount_minor::numeric / plans.interval_count
            when 'year'  then plans.amount_minor::numeric / (12 * plans.interval_count)
          end
        )
      )::bigint as monthly,
      count(*)::integer as subscriptions
    from public.platform_subscriptions sub
    join public.platform_plans plans on plans.id = sub.plan_id
    where sub.status in ('active', 'trialing', 'past_due')
      and plans.amount_minor > 0
    group by plans.currency
  ),
  collected as (
    select
      pay.currency as currency,
      greatest(0::bigint, sum(pay.amount_minor - pay.refunded_amount_minor))::bigint as total
    from public.platform_payments pay
    where pay.status in ('captured', 'refunded')
      and pay.paid_at >= date_trunc('month', now())
    group by pay.currency
  )
  select
    coalesce(r.currency, c.currency),
    coalesce(r.monthly, 0),
    coalesce(r.subscriptions, 0),
    coalesce(c.total, 0)
  from recurring r
  full join collected c on c.currency = r.currency
  order by 1;
end;
$$;

revoke all on function public.platform_revenue_summary() from public, anon;
grant execute on function public.platform_revenue_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Platform Finance RPCs (operators only)
-- -----------------------------------------------------------------------------

create or replace function public.platform_finance_list_partners()
returns table (
  id          uuid,
  name        text,
  role_title  text,
  email       text,
  notes       text,
  is_active   boolean,
  created_at  timestamptz,
  balances    jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with entry_totals as (
    select
      e.partner_id as pid,
      e.currency,
      sum(case when e.entry_type = 'deposit' then e.amount_minor else 0 end)::bigint as deposited_minor,
      sum(case when e.entry_type = 'expense' then e.amount_minor else 0 end)::bigint as spent_minor,
      sum(case when e.entry_type = 'withdrawal' then e.amount_minor else 0 end)::bigint as withdrawn_minor,
      sum(case when e.entry_type = 'transfer' then e.amount_minor else 0 end)::bigint as transfers_out_minor,
      0::bigint as transfers_in_minor,
      0::bigint as collections_minor,
      0::bigint as refunded_by_partner_minor
    from public.platform_finance_entries e
    group by e.partner_id, e.currency
    union all
    select
      e.to_partner_id as pid,
      e.currency,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      sum(e.amount_minor)::bigint as transfers_in_minor,
      0::bigint,
      0::bigint
    from public.platform_finance_entries e
    where e.entry_type = 'transfer' and e.to_partner_id is not null
    group by e.to_partner_id, e.currency
    union all
    select
      pay.partner_id as pid,
      pay.currency,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      0::bigint,
      sum(pay.amount_minor)::bigint as collections_minor,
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
      0::bigint,
      sum(pay.refunded_amount_minor)::bigint as refunded_by_partner_minor
    from public.platform_payments pay
    where pay.refund_partner_id is not null
      and pay.refunded_amount_minor > 0
    group by pay.refund_partner_id, pay.currency
  ),
  per_currency as (
    select
      t.pid,
      t.currency,
      sum(t.deposited_minor)::bigint as deposited_minor,
      sum(t.collections_minor)::bigint as collections_minor,
      sum(t.transfers_in_minor)::bigint as transfers_in_minor,
      sum(t.spent_minor)::bigint as spent_minor,
      sum(t.refunded_by_partner_minor)::bigint as refunded_by_partner_minor,
      sum(t.withdrawn_minor)::bigint as withdrawn_minor,
      sum(t.transfers_out_minor)::bigint as transfers_out_minor,
      (
        sum(t.deposited_minor)
        + sum(t.collections_minor)
        + sum(t.transfers_in_minor)
        - sum(t.spent_minor)
        - sum(t.refunded_by_partner_minor)
        - sum(t.withdrawn_minor)
        - sum(t.transfers_out_minor)
      )::bigint as balance_minor
    from entry_totals t
    group by t.pid, t.currency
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
    coalesce(pb.balances, '[]'::jsonb)
  from public.platform_finance_partners p
  left join partner_balances pb on pb.pid = p.id
  order by p.is_active desc, p.created_at asc, p.id;
end;
$$;

revoke all on function public.platform_finance_list_partners() from public, anon;
grant execute on function public.platform_finance_list_partners() to authenticated;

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
  ) then
    raise exception 'This partner has recorded transactions. Set them inactive instead of deleting.'
      using errcode = '23503';
  end if;

  delete from public.platform_finance_partners where id = p_partner_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.platform_finance_delete_partner(uuid) from public, anon;
grant execute on function public.platform_finance_delete_partner(uuid) to authenticated;

create or replace function public.platform_finance_list_entries(
  p_entry_type text default null,
  p_partner_id uuid default null,
  p_currency   text default null,
  p_limit      integer default 200
)
returns table (
  id              uuid,
  entry_type      text,
  partner_id      uuid,
  partner_name    text,
  to_partner_id   uuid,
  to_partner_name text,
  amount_minor    bigint,
  currency        public.currency_code,
  category        text,
  description     text,
  reference       text,
  entry_date      date,
  created_at      timestamptz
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
    p.name,
    e.to_partner_id,
    tp.name,
    e.amount_minor,
    e.currency,
    e.category,
    e.description,
    e.reference,
    e.entry_date,
    e.created_at
  from public.platform_finance_entries e
  join public.platform_finance_partners p on p.id = e.partner_id
  left join public.platform_finance_partners tp on tp.id = e.to_partner_id
  where (v_type is null or e.entry_type = v_type)
    and (p_partner_id is null or e.partner_id = p_partner_id or e.to_partner_id = p_partner_id)
    and (v_currency is null or e.currency = v_currency)
  order by e.entry_date desc, e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_entries(text, uuid, text, integer) from public, anon;
grant execute on function public.platform_finance_list_entries(text, uuid, text, integer) to authenticated;

create or replace function public.platform_finance_create_entry(
  p_entry_type    text,
  p_partner_id    uuid,
  p_to_partner_id uuid default null,
  p_amount_minor  bigint default 0,
  p_currency      public.currency_code default 'INR',
  p_category      text default null,
  p_description   text default '',
  p_reference     text default null,
  p_entry_date    date default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type     text := lower(btrim(coalesce(p_entry_type, '')));
  v_category text := nullif(btrim(coalesce(p_category, '')), '');
  v_desc     text := btrim(coalesce(p_description, ''));
  v_ref      text := nullif(btrim(coalesce(p_reference, '')), '');
  v_date     date := coalesce(p_entry_date, (now() at time zone 'utc')::date);
  v_id       uuid;
begin
  perform app.assert_platform_operator();

  if v_type not in ('expense', 'deposit', 'withdrawal', 'transfer') then
    raise exception 'Choose a valid finance entry type.' using errcode = '22023';
  end if;
  if p_partner_id is null or not exists (
    select 1 from public.platform_finance_partners p where p.id = p_partner_id
  ) then
    raise exception 'Choose a valid partner.' using errcode = '22023';
  end if;
  if v_type = 'transfer' then
    if p_to_partner_id is null or p_to_partner_id = p_partner_id or not exists (
      select 1 from public.platform_finance_partners p where p.id = p_to_partner_id
    ) then
      raise exception 'Choose a different partner to transfer funds to.' using errcode = '22023';
    end if;
  else
    if p_to_partner_id is not null then
      raise exception 'Receiving partner applies only to transfers.' using errcode = '22023';
    end if;
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Amount must be greater than zero.' using errcode = '22023';
  end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 240 then
    raise exception 'Enter a description (up to 240 characters).' using errcode = '22023';
  end if;
  if v_category is not null and char_length(v_category) > 60 then
    raise exception 'Keep category under 60 characters.' using errcode = '22023';
  end if;
  if v_ref is not null and char_length(v_ref) > 120 then
    raise exception 'Keep reference under 120 characters.' using errcode = '22023';
  end if;

  insert into public.platform_finance_entries (
    entry_type, partner_id, to_partner_id, amount_minor, currency,
    category, description, reference, entry_date, created_by
  )
  values (
    v_type, p_partner_id, p_to_partner_id, p_amount_minor, coalesce(p_currency, 'INR'),
    case when v_type = 'expense' then coalesce(v_category, 'other') else v_category end,
    v_desc, v_ref, v_date, (select auth.uid())
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.platform_finance_create_entry(
  text, uuid, uuid, bigint, public.currency_code, text, text, text, date
) from public, anon;
grant execute on function public.platform_finance_create_entry(
  text, uuid, uuid, bigint, public.currency_code, text, text, text, date
) to authenticated;

create or replace function public.platform_finance_delete_entry(p_entry_id uuid)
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
  delete from public.platform_finance_entries where id = p_entry_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.platform_finance_delete_entry(uuid) from public, anon;
grant execute on function public.platform_finance_delete_entry(uuid) to authenticated;

create or replace function public.platform_finance_summary()
returns table (
  currency                       public.currency_code,
  collected_total_minor          bigint,
  refunded_total_minor           bigint,
  net_revenue_minor              bigint,
  total_expenses_minor           bigint,
  total_deposits_minor           bigint,
  total_withdrawals_minor        bigint,
  net_profit_minor               bigint,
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
  with pay_totals as (
    select
      pay.currency,
      sum(case when pay.status in ('captured', 'refunded') then pay.amount_minor else 0 end)::bigint as collected_minor,
      sum(case when pay.status in ('captured', 'refunded') then pay.refunded_amount_minor else 0 end)::bigint as refunded_minor,
      sum(case when pay.partner_id is not null and pay.status in ('captured', 'refunded') then pay.amount_minor else 0 end)::bigint as partner_collections_minor,
      sum(case when pay.refund_partner_id is not null then pay.refunded_amount_minor else 0 end)::bigint as partner_refunds_minor
    from public.platform_payments pay
    group by pay.currency
  ),
  entry_totals as (
    select
      e.currency,
      sum(case when e.entry_type = 'expense' then e.amount_minor else 0 end)::bigint as expenses_minor,
      sum(case when e.entry_type = 'deposit' then e.amount_minor else 0 end)::bigint as deposits_minor,
      sum(case when e.entry_type = 'withdrawal' then e.amount_minor else 0 end)::bigint as withdrawals_minor
    from public.platform_finance_entries e
    group by e.currency
  )
  select
    coalesce(p.currency, e.currency),
    coalesce(p.collected_minor, 0)::bigint,
    coalesce(p.refunded_minor, 0)::bigint,
    (coalesce(p.collected_minor, 0) - coalesce(p.refunded_minor, 0))::bigint as net_revenue_minor,
    coalesce(e.expenses_minor, 0)::bigint,
    coalesce(e.deposits_minor, 0)::bigint,
    coalesce(e.withdrawals_minor, 0)::bigint,
    (
      (coalesce(p.collected_minor, 0) - coalesce(p.refunded_minor, 0))
      - coalesce(e.expenses_minor, 0)
    )::bigint as net_profit_minor,
    (
      coalesce(e.deposits_minor, 0)
      + coalesce(p.partner_collections_minor, 0)
      - coalesce(e.expenses_minor, 0)
      - coalesce(p.partner_refunds_minor, 0)
      - coalesce(e.withdrawals_minor, 0)
    )::bigint as combined_partner_balance_minor
  from pay_totals p
  full join entry_totals e on e.currency = p.currency
  where coalesce(p.collected_minor, 0) > 0
     or coalesce(p.refunded_minor, 0) > 0
     or coalesce(e.expenses_minor, 0) > 0
     or coalesce(e.deposits_minor, 0) > 0
     or coalesce(e.withdrawals_minor, 0) > 0
  order by 1;
end;
$$;

revoke all on function public.platform_finance_summary() from public, anon;
grant execute on function public.platform_finance_summary() to authenticated;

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
  refund_partner_id        uuid,
  refund_partner_name      text,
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
    pay.refund_partner_id,
    ref_partner.name,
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
  left join public.platform_finance_partners ref_partner on ref_partner.id = pay.refund_partner_id
  where (p_status is null or pay.status = p_status)
    and (p_organization_id is null or pay.organization_id = p_organization_id)
  order by pay.created_at desc, pay.id
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

revoke all on function public.platform_finance_list_payments(text, uuid, integer) from public, anon;
grant execute on function public.platform_finance_list_payments(text, uuid, integer) to authenticated;

create or replace function public.platform_finance_record_payment(
  p_organization_id uuid,
  p_plan_id         uuid default null,
  p_amount_minor    bigint default 0,
  p_currency        public.currency_code default 'INR',
  p_paid_at         timestamptz default null,
  p_partner_id      uuid default null,
  p_reference       text default null,
  p_notes           text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ref   text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_id    uuid;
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
  if p_partner_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = p_partner_id
  ) then
    raise exception 'Selected partner does not exist.' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be greater than zero.' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 500 then
    raise exception 'Keep notes under 500 characters.' using errcode = '22023';
  end if;

  insert into public.platform_payments (
    organization_id,
    plan_id,
    amount_minor,
    currency,
    status,
    source,
    partner_id,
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
    p_partner_id,
    v_notes,
    coalesce(v_ref, 'manual_' || replace(gen_random_uuid()::text, '-', '')),
    coalesce(p_paid_at, now())
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.platform_finance_record_payment(
  uuid, uuid, bigint, public.currency_code, timestamptz, uuid, text, text
) from public, anon;
grant execute on function public.platform_finance_record_payment(
  uuid, uuid, bigint, public.currency_code, timestamptz, uuid, text, text
) to authenticated;

create or replace function public.platform_finance_refund_payment(
  p_payment_id          uuid,
  p_refund_amount_minor bigint default null,
  p_refund_reason       text default null,
  p_refund_partner_id   uuid default null,
  p_cancel_subscription boolean default false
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

  if p_refund_partner_id is not null and not exists (
    select 1 from public.platform_finance_partners p where p.id = p_refund_partner_id
  ) then
    raise exception 'Selected partner does not exist.' using errcode = '22023';
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'Keep refund reason under 500 characters.' using errcode = '22023';
  end if;

  v_next_status := case when v_refund_minor > 0 then 'refunded' else 'captured' end;

  update public.platform_payments
     set refunded_amount_minor = v_refund_minor,
         refunded_at           = case when v_refund_minor > 0 then coalesce(refunded_at, now()) else null end,
         refund_reason         = case when v_refund_minor > 0 then v_reason else null end,
         refund_partner_id     = case when v_refund_minor > 0 then p_refund_partner_id else null end,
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
  uuid, bigint, text, uuid, boolean
) from public, anon;
grant execute on function public.platform_finance_refund_payment(
  uuid, bigint, text, uuid, boolean
) to authenticated;
