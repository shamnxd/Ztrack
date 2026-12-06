-- =============================================================================
-- 20261205030000_finance_interconnection.sql
--
-- Closed-loop finance interconnections across modules:
--   1. Composite tenant key on `ap_bill_payments` + nullable source FKs on
--      `expenses` (`ap_bill_payment_id`, `maintenance_record_id`, `toll_fine_id`)
--      with partial unique indexes preventing duplicate recorded expenses.
--   2. Nullable `maintenance_record_id` on `ap_bills` so workshop bills trace
--      back to Maintenance without duplicating unvoided bills.
--   3. Nullable `rental_line_item_id` on `invoices` so credit notes can apply a
--      verifiable discount adjustment to a linked rental without inventing cash.
--   4. Expose new source links on `public.expense_ledger`.
--   5. Align `public.customer_financial_summary` when a draft carries an
--      advance payment or held deposit, matching Overview & Deposit Escrow.
--   6. Extend `public.report_position_summary` with Open Payables (AP),
--      Unbilled Tolls & Fines, and Customer Overpayments so Business/Position
--      reports show complete agency receivables and obligations.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Cross-module traceability & duplicate guards
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'ap_bill_payments_tenant_key'
      and conrelid = 'public.ap_bill_payments'::regclass
  ) then
    alter table public.ap_bill_payments
      add constraint ap_bill_payments_tenant_key unique (id, organization_id);
  end if;
end
$$;

alter table public.expenses
  add column if not exists ap_bill_payment_id uuid,
  add column if not exists maintenance_record_id uuid,
  add column if not exists toll_fine_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_ap_bill_payment_fkey'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_ap_bill_payment_fkey
      foreign key (ap_bill_payment_id, organization_id)
      references public.ap_bill_payments (id, organization_id)
      on delete set null (ap_bill_payment_id);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_maintenance_record_fkey'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_maintenance_record_fkey
      foreign key (maintenance_record_id, organization_id)
      references public.maintenance_records (id, organization_id)
      on delete set null (maintenance_record_id);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'expenses_toll_fine_fkey'
      and conrelid = 'public.expenses'::regclass
  ) then
    alter table public.expenses
      add constraint expenses_toll_fine_fkey
      foreign key (toll_fine_id, organization_id)
      references public.tolls_and_fines (id, organization_id)
      on delete set null (toll_fine_id);
  end if;
end
$$;

create unique index if not exists expenses_ap_bill_payment_unique_idx
  on public.expenses (ap_bill_payment_id)
  where ap_bill_payment_id is not null and status = 'recorded';

create unique index if not exists expenses_maintenance_record_unique_idx
  on public.expenses (maintenance_record_id)
  where maintenance_record_id is not null and status = 'recorded';

create unique index if not exists expenses_toll_fine_unique_idx
  on public.expenses (toll_fine_id)
  where toll_fine_id is not null and status = 'recorded';

alter table public.ap_bills
  add column if not exists maintenance_record_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'ap_bills_maintenance_record_fkey'
      and conrelid = 'public.ap_bills'::regclass
  ) then
    alter table public.ap_bills
      add constraint ap_bills_maintenance_record_fkey
      foreign key (maintenance_record_id, organization_id)
      references public.maintenance_records (id, organization_id)
      on delete set null (maintenance_record_id);
  end if;
end
$$;

create unique index if not exists ap_bills_maintenance_record_unique_idx
  on public.ap_bills (maintenance_record_id)
  where maintenance_record_id is not null and status <> 'voided';

alter table public.invoices
  add column if not exists rental_line_item_id uuid references public.rental_line_items (id) on delete set null;

create index if not exists invoices_rental_idx
  on public.invoices (organization_id, rental_id)
  where rental_id is not null;

-- -----------------------------------------------------------------------------
-- 2. Expose cross-module provenance on expense_ledger
-- -----------------------------------------------------------------------------

create or replace view public.expense_ledger
with (security_invoker = true) as
select
  e.id,
  e.organization_id,
  e.incurred_on,
  e.description,
  e.amount_minor,
  e.tax_amount_minor,
  (e.amount_minor - e.tax_amount_minor) as net_amount_minor,
  e.tax_rate_bps,
  e.tax_label,
  e.currency,
  e.status,
  e.source,
  e.allocation,
  e.payment_method,
  e.reference,
  e.notes,
  e.odometer,

  e.category_id,
  c.name        as category_name,
  c.system_key  as category_system_key,
  (c.archived_at is not null) as category_archived,

  e.vendor_id,
  v.name as vendor_name,
  (v.archived_at is not null) as vendor_archived,

  coalesce(e.vehicle_id, r.vehicle_id) as effective_vehicle_id,
  coalesce(direct_vehicle.registration_plate, rental_vehicle.registration_plate) as vehicle_plate,
  coalesce(direct_vehicle.make, rental_vehicle.make) as vehicle_make,
  coalesce(direct_vehicle.model, rental_vehicle.model) as vehicle_model,
  (coalesce(direct_vehicle.archived_at, rental_vehicle.archived_at) is not null) as vehicle_archived,

  e.rental_id,
  r.reference as rental_reference,

  attachments.total as attachment_count,

  e.voided_at,
  e.void_reason,
  e.created_by,
  e.created_at,
  e.updated_by,
  e.updated_at,

  e.ap_bill_payment_id,
  e.maintenance_record_id,
  e.toll_fine_id
from public.expenses e
join public.expense_categories c on c.id = e.category_id
left join public.expense_vendors v on v.id = e.vendor_id
left join public.rentals r on r.id = e.rental_id
left join public.vehicles direct_vehicle on direct_vehicle.id = e.vehicle_id
left join public.vehicles rental_vehicle on rental_vehicle.id = r.vehicle_id
left join lateral (
  select count(*) as total
  from public.expense_attachments a
  where a.expense_id = e.id
) attachments on true;

revoke all on public.expense_ledger from anon, authenticated;
grant select on public.expense_ledger to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Customer financial summary — reflect draft advances / deposits consistently
-- -----------------------------------------------------------------------------

create or replace function public.customer_financial_summary(p_customer_id uuid)
returns table (
  currency            public.currency_code,
  rental_count        bigint,
  charged_minor       bigint,
  paid_minor          bigint,
  outstanding_minor   bigint,
  deposits_held_minor bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
begin
  select c.organization_id into v_organization_id
  from public.customers c
  where c.id = p_customer_id;

  if v_organization_id is null or not app.is_org_member(v_organization_id) then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;

  return query
  select
    r.currency,
    count(*) filter (where r.status <> 'draft')::bigint,
    coalesce(sum(r.total_minor) filter (where r.status <> 'draft'), 0)::bigint,
    coalesce(sum(r.amount_paid_minor), 0)::bigint,
    coalesce(sum(r.balance_due_minor) filter (
      where r.balance_due_minor > 0 and r.status in ('reserved', 'active', 'completed')
    ), 0)::bigint,
    coalesce(sum(r.deposit_held_minor), 0)::bigint
  from public.rentals r
  where r.customer_id = p_customer_id
    and (r.status <> 'draft' or r.amount_paid_minor > 0 or r.deposit_held_minor > 0)
  group by r.currency
  order by r.currency;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Report position summary — add payables, unbilled tolls, and overpayments
-- -----------------------------------------------------------------------------

drop function if exists public.report_position_summary(uuid);

create function public.report_position_summary(p_organization_id uuid)
returns table (
  currency                    public.currency_code,
  is_default_currency         boolean,
  computed_at                 timestamptz,
  outstanding_minor           bigint,
  outstanding_rental_count    bigint,
  deposits_held_minor         bigint,
  deposits_rental_count       bigint,
  remaining_principal_minor   bigint,
  principal_known_count       bigint,
  principal_unknown_count     bigint,
  financing_overdue_minor     bigint,
  financing_overdue_count     bigint,
  open_payables_minor         bigint,
  open_payables_count         bigint,
  unbilled_tolls_minor        bigint,
  unbilled_tolls_count        bigint,
  overpaid_minor              bigint,
  overpaid_rental_count       bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_default public.currency_code;
  v_today   date;
begin
  perform app.assert_report_access(p_organization_id);

  select o.default_currency, (now() at time zone coalesce(o.time_zone, 'UTC'))::date
    into v_default, v_today
  from public.organizations o
  where o.id = p_organization_id;

  if v_default is null then
    raise exception 'Organization not found.' using errcode = 'P0002';
  end if;

  return query
  with receivables as (
    select
      r.currency as cur,
      coalesce(sum(r.balance_due_minor), 0)::bigint as outstanding,
      count(*)::bigint                              as rentals
    from public.rentals r
    where r.organization_id = p_organization_id
      and r.status in ('reserved', 'active', 'completed')
      and r.balance_due_minor > 0
    group by r.currency
  ),
  overpayments as (
    select
      r.currency as cur,
      coalesce(sum(-r.balance_due_minor), 0)::bigint as overpaid,
      count(*)::bigint                               as rentals
    from public.rentals r
    where r.organization_id = p_organization_id
      and r.status <> 'draft'
      and r.balance_due_minor < 0
    group by r.currency
  ),
  deposits as (
    select
      r.currency as cur,
      coalesce(sum(r.deposit_held_minor), 0)::bigint as held,
      count(*)::bigint                               as rentals
    from public.rentals r
    where r.organization_id = p_organization_id
      and r.deposit_held_minor > 0
    group by r.currency
  ),
  payables as (
    select
      b.currency as cur,
      coalesce(sum(b.balance_due_minor), 0)::bigint as owed,
      count(*)::bigint                              as bills
    from public.ap_bills b
    where b.organization_id = p_organization_id
      and b.status in ('unpaid', 'partially_paid')
      and b.balance_due_minor > 0
    group by b.currency
  ),
  unbilled_tolls as (
    select
      t.currency as cur,
      coalesce(sum(t.amount_minor), 0)::bigint as amount,
      count(*)::bigint                         as entries
    from public.tolls_and_fines t
    where t.organization_id = p_organization_id
      and t.status = 'unbilled'
    group by t.currency
  ),
  debt as (
    select
      o.currency as cur,
      sum(o.remaining_principal_minor) filter (where o.principal_known)::bigint as principal,
      count(*) filter (where o.principal_known)::bigint      as known,
      count(*) filter (where not o.principal_known)::bigint  as unknown
    from public.financing_agreement_overview o
    where o.organization_id = p_organization_id
      and o.agreement_status = 'active'
    group by o.currency
  ),
  arrears as (
    select
      s.currency as cur,
      coalesce(sum(s.outstanding_minor), 0)::bigint as overdue,
      count(*)::bigint                              as obligations
    from public.financing_installment_status s
    where s.organization_id = p_organization_id
      and s.agreement_status = 'active'
      and s.outstanding_minor > 0
      and s.due_on < v_today
    group by s.currency
  ),
  currencies as (
    select cur from receivables
    union select cur from overpayments
    union select cur from deposits
    union select cur from payables
    union select cur from unbilled_tolls
    union select cur from debt
    union select cur from arrears
  )
  select
    c.cur,
    c.cur = v_default,
    now(),
    coalesce(rec.outstanding, 0)::bigint,
    coalesce(rec.rentals, 0),
    coalesce(dep.held, 0)::bigint,
    coalesce(dep.rentals, 0),
    case
      when coalesce(dbt.known, 0) = 0 and coalesce(dbt.unknown, 0) = 0 then 0::bigint
      else dbt.principal
    end,
    coalesce(dbt.known, 0),
    coalesce(dbt.unknown, 0),
    coalesce(arr.overdue, 0)::bigint,
    coalesce(arr.obligations, 0),
    coalesce(pay.owed, 0)::bigint,
    coalesce(pay.bills, 0),
    coalesce(tol.amount, 0)::bigint,
    coalesce(tol.entries, 0),
    coalesce(ovp.overpaid, 0)::bigint,
    coalesce(ovp.rentals, 0)
  from currencies c
  left join receivables    rec on rec.cur = c.cur
  left join overpayments   ovp on ovp.cur = c.cur
  left join deposits       dep on dep.cur = c.cur
  left join payables       pay on pay.cur = c.cur
  left join unbilled_tolls tol on tol.cur = c.cur
  left join debt           dbt on dbt.cur = c.cur
  left join arrears        arr on arr.cur = c.cur
  order by (c.cur = v_default) desc, c.cur;
end;
$$;

revoke all on function public.report_position_summary(uuid) from public, anon;
grant execute on function public.report_position_summary(uuid) to authenticated;

comment on function public.report_position_summary(uuid) is
  'Balances as at now, one row per currency: customer receivables, overpayments due, deposits held, lender debt, open payables, and unbilled tolls/fines.';
