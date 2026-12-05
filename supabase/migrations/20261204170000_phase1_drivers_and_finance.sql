-- =============================================================================
-- 20261204170000_phase1_drivers_and_finance.sql
--
-- Phase 1 agency modules:
--   1. Drivers directory (`public.drivers`) for company chauffeurs, freelance,
--      and commercial drivers with licence/permit compliance & allowances.
--   2. Accounts Payable (`public.ap_bills`, `public.ap_bill_payments`) with
--      trigger-maintained `amount_paid_minor`, `balance_due_minor`, and status.
--   3. Extends `app.permission_min_role()` with `drivers.*` and `payables.*`
--      so per-member RBAC and RLS policies align 1:1.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Enums
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_type where typname = 'driver_type' and typnamespace = 'public'::regnamespace
  ) then
    create type public.driver_type as enum ('chauffeur', 'freelance', 'commercial');
  end if;

  if not exists (
    select 1 from pg_type where typname = 'driver_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.driver_status as enum ('active', 'on_trip', 'off_duty', 'suspended');
  end if;

  if not exists (
    select 1 from pg_type where typname = 'ap_bill_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.ap_bill_status as enum ('unpaid', 'partially_paid', 'paid', 'voided');
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 2. Extend permission registry before creating RLS policies that use it
-- -----------------------------------------------------------------------------

create or replace function app.permission_min_role(p_permission text)
returns public.org_role
language sql
immutable
parallel safe
as $$
  select case p_permission
    when 'organization.view'         then 'staff'::public.org_role
    when 'organization.update'       then 'admin'::public.org_role
    when 'team.view'                 then 'staff'::public.org_role
    when 'team.invite'               then 'admin'::public.org_role
    when 'team.update'               then 'admin'::public.org_role
    when 'team.remove'               then 'admin'::public.org_role
    when 'team.history'              then 'admin'::public.org_role
    when 'team.transferOwnership'    then 'owner'::public.org_role
    when 'vehicles.view'             then 'staff'::public.org_role
    when 'vehicles.create'           then 'manager'::public.org_role
    when 'vehicles.update'           then 'manager'::public.org_role
    when 'vehicles.delete'           then 'admin'::public.org_role
    when 'vehicleDocuments.view'     then 'staff'::public.org_role
    when 'vehicleDocuments.create'   then 'manager'::public.org_role
    when 'vehicleDocuments.update'   then 'manager'::public.org_role
    when 'vehicleDocuments.delete'   then 'admin'::public.org_role
    when 'drivers.view'              then 'staff'::public.org_role
    when 'drivers.create'            then 'manager'::public.org_role
    when 'drivers.update'            then 'manager'::public.org_role
    when 'drivers.delete'            then 'admin'::public.org_role
    when 'customers.view'            then 'staff'::public.org_role
    when 'customers.create'          then 'staff'::public.org_role
    when 'customers.update'          then 'staff'::public.org_role
    when 'customers.archive'         then 'staff'::public.org_role
    when 'customers.delete'          then 'admin'::public.org_role
    when 'customerDocuments.view'    then 'staff'::public.org_role
    when 'customerDocuments.create'  then 'staff'::public.org_role
    when 'customerDocuments.update'  then 'staff'::public.org_role
    when 'customerDocuments.delete'  then 'manager'::public.org_role
    when 'rentals.view'              then 'staff'::public.org_role
    when 'rentals.create'            then 'staff'::public.org_role
    when 'rentals.update'            then 'staff'::public.org_role
    when 'rentals.delete'            then 'manager'::public.org_role
    when 'payments.view'             then 'staff'::public.org_role
    when 'payments.create'           then 'staff'::public.org_role
    when 'payments.update'           then 'manager'::public.org_role
    when 'payments.delete'           then 'admin'::public.org_role
    when 'expenses.view'             then 'staff'::public.org_role
    when 'expenses.create'           then 'manager'::public.org_role
    when 'expenses.update'           then 'manager'::public.org_role
    when 'expenses.void'             then 'manager'::public.org_role
    when 'expenses.delete'           then 'admin'::public.org_role
    when 'expenseVendors.manage'     then 'manager'::public.org_role
    when 'expenseCategories.manage'  then 'admin'::public.org_role
    when 'payables.view'             then 'manager'::public.org_role
    when 'payables.create'           then 'manager'::public.org_role
    when 'payables.update'           then 'manager'::public.org_role
    when 'payables.delete'           then 'admin'::public.org_role
    when 'financing.view'            then 'manager'::public.org_role
    when 'financing.create'          then 'admin'::public.org_role
    when 'financing.update'          then 'admin'::public.org_role
    when 'financing.delete'          then 'owner'::public.org_role
    when 'financingPayments.view'    then 'manager'::public.org_role
    when 'financingPayments.create'  then 'admin'::public.org_role
    when 'financingPayments.void'    then 'admin'::public.org_role
    when 'financingDocuments.view'   then 'manager'::public.org_role
    when 'financingDocuments.create' then 'admin'::public.org_role
    when 'financingDocuments.delete' then 'admin'::public.org_role
    when 'lenders.view'              then 'manager'::public.org_role
    when 'lenders.manage'            then 'admin'::public.org_role
    when 'gps.view'                  then 'manager'::public.org_role
    when 'gps.connect'               then 'admin'::public.org_role
    when 'gps.assign'                then 'admin'::public.org_role
    when 'gps.sync'                  then 'admin'::public.org_role
    when 'reports.view'              then 'manager'::public.org_role
    when 'billing.manage'            then 'owner'::public.org_role
    else null
  end;
$$;

revoke all on function app.permission_min_role(text) from public, anon;
grant execute on function app.permission_min_role(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Drivers Directory
-- -----------------------------------------------------------------------------

create table if not exists public.drivers (
  id                           uuid primary key default gen_random_uuid(),
  organization_id              uuid not null references public.organizations (id) on delete cascade,
  full_name                    text not null check (char_length(btrim(full_name)) between 1 and 160),
  phone                        text check (phone is null or char_length(phone) <= 40),
  email                        text check (email is null or char_length(email) <= 320),
  driver_type                  public.driver_type not null default 'chauffeur',
  status                       public.driver_status not null default 'active',
  default_vehicle_id           uuid,
  license_number               text check (license_number is null or char_length(license_number) <= 64),
  license_class                text check (license_class is null or char_length(license_class) <= 40),
  license_country              public.country_code,
  license_issued_on            date,
  license_expires_on           date,
  commercial_permit_number     text check (commercial_permit_number is null or char_length(commercial_permit_number) <= 64),
  commercial_permit_expires_on date,
  currency                     public.currency_code not null,
  daily_allowance_minor        bigint not null default 0 check (daily_allowance_minor >= 0),
  notes                        text check (notes is null or char_length(notes) <= 2000),
  archived_at                  timestamptz,
  created_by                   uuid references auth.users (id) on delete set null,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),

  constraint drivers_tenant_key unique (id, organization_id),
  constraint drivers_license_dates_valid check (
    license_expires_on is null or license_issued_on is null or license_expires_on >= license_issued_on
  ),
  constraint drivers_default_vehicle_fkey
    foreign key (default_vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete set null (default_vehicle_id)
);

comment on table public.drivers is
  'Chauffeur, freelance, and commercial driver directory per agency with licence/permit compliance.';

create index if not exists drivers_organization_status_idx
  on public.drivers (organization_id, status)
  where archived_at is null;

create index if not exists drivers_organization_expiry_idx
  on public.drivers (organization_id, license_expires_on)
  where archived_at is null and license_expires_on is not null;

drop trigger if exists drivers_set_updated_at on public.drivers;
create trigger drivers_set_updated_at
  before update on public.drivers
  for each row execute function app.set_updated_at();

drop trigger if exists drivers_freeze_columns on public.drivers;
create trigger drivers_freeze_columns
  before update on public.drivers
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

alter table public.drivers enable row level security;

drop policy if exists drivers_select on public.drivers;
create policy drivers_select on public.drivers
  for select to authenticated
  using (app.has_permission(organization_id, 'drivers.view'));

drop policy if exists drivers_insert on public.drivers;
create policy drivers_insert on public.drivers
  for insert to authenticated
  with check (app.has_permission(organization_id, 'drivers.create'));

drop policy if exists drivers_update on public.drivers;
create policy drivers_update on public.drivers
  for update to authenticated
  using (app.has_permission(organization_id, 'drivers.update'))
  with check (app.has_permission(organization_id, 'drivers.update'));

drop policy if exists drivers_delete on public.drivers;
create policy drivers_delete on public.drivers
  for delete to authenticated
  using (app.has_permission(organization_id, 'drivers.delete'));

-- -----------------------------------------------------------------------------
-- 4. Accounts Payable: Bills & Bill Payments
-- -----------------------------------------------------------------------------

create table if not exists public.ap_bills (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  vendor_id         uuid,
  driver_id         uuid,
  vehicle_id        uuid,
  category_id       uuid,

  payee_name        text not null check (char_length(btrim(payee_name)) between 1 and 160),
  bill_number       text check (bill_number is null or char_length(bill_number) <= 80),
  description       text not null check (char_length(btrim(description)) between 1 and 500),
  currency          public.currency_code not null,
  issued_on         date not null default current_date,
  due_on            date not null,

  total_minor       bigint not null check (total_minor > 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  balance_due_minor bigint generated always as (greatest(total_minor - amount_paid_minor, 0)) stored,

  status            public.ap_bill_status not null default 'unpaid',
  notes             text check (notes is null or char_length(notes) <= 2000),
  void_reason       text check (void_reason is null or char_length(void_reason) <= 500),
  voided_at         timestamptz,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint ap_bills_tenant_key unique (id, organization_id),
  constraint ap_bills_dates_valid check (due_on >= issued_on),
  constraint ap_bills_vendor_fkey
    foreign key (vendor_id, organization_id)
    references public.expense_vendors (id, organization_id)
    on delete set null (vendor_id),
  constraint ap_bills_driver_fkey
    foreign key (driver_id, organization_id)
    references public.drivers (id, organization_id)
    on delete set null (driver_id),
  constraint ap_bills_vehicle_fkey
    foreign key (vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete set null (vehicle_id),
  constraint ap_bills_category_fkey
    foreign key (category_id, organization_id)
    references public.expense_categories (id, organization_id)
    on delete set null (category_id)
);

comment on table public.ap_bills is
  'Accounts payable bills from workshops, suppliers, insurers, or drivers with due dates and payment balances.';

create index if not exists ap_bills_organization_due_idx
  on public.ap_bills (organization_id, status, due_on asc);

create table if not exists public.ap_bill_payments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  bill_id         uuid not null,
  amount_minor    bigint not null check (amount_minor > 0),
  currency        public.currency_code not null,
  paid_on         date not null default current_date,
  method          public.payment_method not null default 'bank_transfer',
  reference       text check (reference is null or char_length(reference) <= 96),
  notes           text check (notes is null or char_length(notes) <= 2000),
  voided_at       timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint ap_bill_payments_bill_fkey
    foreign key (bill_id, organization_id)
    references public.ap_bills (id, organization_id)
    on delete cascade
);

create index if not exists ap_bill_payments_bill_idx
  on public.ap_bill_payments (bill_id, paid_on desc);

create or replace function app.assert_ap_bill_payment_valid()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill public.ap_bills;
begin
  select * into v_bill
  from public.ap_bills b
  where b.id = new.bill_id
    and b.organization_id = new.organization_id;

  if v_bill.id is null then
    raise exception 'Accounts payable bill not found.' using errcode = 'P0002';
  end if;

  if v_bill.status = 'voided' and new.voided_at is null then
    raise exception 'Cannot record a payment against a voided bill.' using errcode = '22023';
  end if;

  if new.currency <> v_bill.currency then
    raise exception 'Payment currency % does not match bill currency %.', new.currency, v_bill.currency
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create or replace function app.sync_ap_bill_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill_ids uuid[];
  v_bill_id  uuid;
  v_paid     bigint;
  v_total    bigint;
  v_status   public.ap_bill_status;
begin
  v_bill_ids := array_remove(
    array[
      case when tg_op <> 'INSERT' then old.bill_id end,
      case when tg_op <> 'DELETE' then new.bill_id end
    ],
    null
  );

  foreach v_bill_id in array v_bill_ids loop
    select b.total_minor, b.status
      into v_total, v_status
    from public.ap_bills b
    where b.id = v_bill_id;

    if not found then
      continue;
    end if;

    select coalesce(sum(p.amount_minor), 0)
      into v_paid
    from public.ap_bill_payments p
    where p.bill_id = v_bill_id
      and p.voided_at is null;

    perform set_config('app.ap_payment_sync', 'on', true);
    update public.ap_bills b
       set amount_paid_minor = v_paid,
           status = case
             when b.status = 'voided' then 'voided'::public.ap_bill_status
             when v_paid <= 0 then 'unpaid'::public.ap_bill_status
             when v_paid < b.total_minor then 'partially_paid'::public.ap_bill_status
             else 'paid'::public.ap_bill_status
           end
     where b.id = v_bill_id;
    perform set_config('app.ap_payment_sync', 'off', true);
  end loop;

  return null;
end;
$$;

create or replace function app.guard_ap_bill_derived_amounts()
returns trigger
language plpgsql
as $$
begin
  if new.amount_paid_minor is distinct from old.amount_paid_minor
     and coalesce(current_setting('app.ap_payment_sync', true), '') <> 'on' then
    new.amount_paid_minor := old.amount_paid_minor;
  end if;
  return new;
end;
$$;

revoke all on function app.assert_ap_bill_payment_valid() from public, anon;
revoke all on function app.sync_ap_bill_totals() from public, anon;
revoke all on function app.guard_ap_bill_derived_amounts() from public, anon;

drop trigger if exists ap_bills_set_updated_at on public.ap_bills;
create trigger ap_bills_set_updated_at
  before update on public.ap_bills
  for each row execute function app.set_updated_at();

drop trigger if exists ap_bills_freeze_columns on public.ap_bills;
create trigger ap_bills_freeze_columns
  before update on public.ap_bills
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

drop trigger if exists ap_bills_guard_derived_amounts on public.ap_bills;
create trigger ap_bills_guard_derived_amounts
  before update on public.ap_bills
  for each row execute function app.guard_ap_bill_derived_amounts();

drop trigger if exists ap_bill_payments_set_updated_at on public.ap_bill_payments;
create trigger ap_bill_payments_set_updated_at
  before update on public.ap_bill_payments
  for each row execute function app.set_updated_at();

drop trigger if exists ap_bill_payments_freeze_columns on public.ap_bill_payments;
create trigger ap_bill_payments_freeze_columns
  before update on public.ap_bill_payments
  for each row execute function app.freeze_columns('id', 'organization_id', 'bill_id', 'created_by', 'created_at');

drop trigger if exists ap_bill_payments_assert_valid on public.ap_bill_payments;
create trigger ap_bill_payments_assert_valid
  before insert or update of currency, bill_id, amount_minor, voided_at on public.ap_bill_payments
  for each row execute function app.assert_ap_bill_payment_valid();

drop trigger if exists ap_bill_payments_sync_totals on public.ap_bill_payments;
create trigger ap_bill_payments_sync_totals
  after insert or update or delete on public.ap_bill_payments
  for each row execute function app.sync_ap_bill_totals();

alter table public.ap_bills enable row level security;
alter table public.ap_bill_payments enable row level security;

drop policy if exists ap_bills_select on public.ap_bills;
create policy ap_bills_select on public.ap_bills
  for select to authenticated
  using (app.has_permission(organization_id, 'payables.view'));

drop policy if exists ap_bills_insert on public.ap_bills;
create policy ap_bills_insert on public.ap_bills
  for insert to authenticated
  with check (app.has_permission(organization_id, 'payables.create'));

drop policy if exists ap_bills_update on public.ap_bills;
create policy ap_bills_update on public.ap_bills
  for update to authenticated
  using (app.has_permission(organization_id, 'payables.update'))
  with check (app.has_permission(organization_id, 'payables.update'));

drop policy if exists ap_bills_delete on public.ap_bills;
create policy ap_bills_delete on public.ap_bills
  for delete to authenticated
  using (app.has_permission(organization_id, 'payables.delete'));

drop policy if exists ap_bill_payments_select on public.ap_bill_payments;
create policy ap_bill_payments_select on public.ap_bill_payments
  for select to authenticated
  using (app.has_permission(organization_id, 'payables.view'));

drop policy if exists ap_bill_payments_insert on public.ap_bill_payments;
create policy ap_bill_payments_insert on public.ap_bill_payments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'payables.update'));

drop policy if exists ap_bill_payments_update on public.ap_bill_payments;
create policy ap_bill_payments_update on public.ap_bill_payments
  for update to authenticated
  using (app.has_permission(organization_id, 'payables.update'))
  with check (app.has_permission(organization_id, 'payables.update'));

drop policy if exists ap_bill_payments_delete on public.ap_bill_payments;
create policy ap_bill_payments_delete on public.ap_bill_payments
  for delete to authenticated
  using (app.has_permission(organization_id, 'payables.delete'));
