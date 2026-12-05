-- =============================================================================
-- 20261205000000_phase2_fleet_recovery_invoicing.sql
--
-- Phase 2 agency modules:
--   1. Maintenance & Service (`public.maintenance_records`)
--   2. Tolls & Traffic Fines (`public.tolls_and_fines`)
--   3. Invoices & Credit Notes (`public.invoices`)
--   4. Extends `app.permission_min_role()` with `maintenance.*`, `tolls.*`,
--      and `invoices.*`, sets strict RLS policies, and revokes `anon` grants.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Enums
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_type where typname = 'maintenance_service_type' and typnamespace = 'public'::regnamespace
  ) then
    create type public.maintenance_service_type as enum (
      'preventive', 'repair', 'tire', 'inspection', 'bodywork', 'other'
    );
  end if;

  if not exists (
    select 1 from pg_type where typname = 'maintenance_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.maintenance_status as enum (
      'scheduled', 'in_progress', 'completed', 'cancelled'
    );
  end if;

  if not exists (
    select 1 from pg_type where typname = 'toll_fine_kind' and typnamespace = 'public'::regnamespace
  ) then
    create type public.toll_fine_kind as enum (
      'toll', 'traffic_fine', 'parking_fine', 'late_fee', 'other'
    );
  end if;

  if not exists (
    select 1 from pg_type where typname = 'toll_fine_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.toll_fine_status as enum (
      'unbilled', 'billed_to_rental', 'paid_by_agency', 'disputed', 'waived'
    );
  end if;

  if not exists (
    select 1 from pg_type where typname = 'invoice_document_type' and typnamespace = 'public'::regnamespace
  ) then
    create type public.invoice_document_type as enum ('tax_invoice', 'credit_note');
  end if;

  if not exists (
    select 1 from pg_type where typname = 'invoice_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.invoice_status as enum ('draft', 'issued', 'paid', 'voided');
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
    when 'maintenance.view'          then 'staff'::public.org_role
    when 'maintenance.create'        then 'manager'::public.org_role
    when 'maintenance.update'        then 'manager'::public.org_role
    when 'maintenance.delete'        then 'admin'::public.org_role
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
    when 'tolls.view'                then 'staff'::public.org_role
    when 'tolls.create'              then 'staff'::public.org_role
    when 'tolls.update'              then 'staff'::public.org_role
    when 'tolls.delete'              then 'manager'::public.org_role
    when 'payments.view'             then 'staff'::public.org_role
    when 'payments.create'           then 'staff'::public.org_role
    when 'payments.update'           then 'manager'::public.org_role
    when 'payments.delete'           then 'admin'::public.org_role
    when 'invoices.view'             then 'staff'::public.org_role
    when 'invoices.create'           then 'manager'::public.org_role
    when 'invoices.update'           then 'manager'::public.org_role
    when 'invoices.delete'           then 'admin'::public.org_role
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
-- 3. Maintenance & Service
-- -----------------------------------------------------------------------------

create table if not exists public.maintenance_records (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid not null references public.organizations (id) on delete cascade,
  vehicle_id               uuid not null,
  vendor_id                uuid,

  service_type             public.maintenance_service_type not null default 'preventive',
  status                   public.maintenance_status not null default 'scheduled',
  title                    text not null check (char_length(btrim(title)) between 1 and 160),
  description              text check (description is null or char_length(description) <= 2000),
  workshop_name            text check (workshop_name is null or char_length(workshop_name) <= 160),

  scheduled_on             date,
  completed_on             date,
  odometer_km              integer check (odometer_km is null or odometer_km >= 0),
  next_service_on          date,
  next_service_odometer_km integer check (next_service_odometer_km is null or next_service_odometer_km >= 0),

  currency                 public.currency_code not null,
  estimated_cost_minor     bigint not null default 0 check (estimated_cost_minor >= 0),
  actual_cost_minor        bigint not null default 0 check (actual_cost_minor >= 0),
  notes                    text check (notes is null or char_length(notes) <= 2000),

  created_by               uuid references auth.users (id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),

  constraint maintenance_records_tenant_key unique (id, organization_id),
  constraint maintenance_records_vehicle_fkey
    foreign key (vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete cascade,
  constraint maintenance_records_vendor_fkey
    foreign key (vendor_id, organization_id)
    references public.expense_vendors (id, organization_id)
    on delete set null (vendor_id)
);

create index if not exists maintenance_records_org_status_idx
  on public.maintenance_records (organization_id, status, scheduled_on asc);

create index if not exists maintenance_records_vehicle_idx
  on public.maintenance_records (vehicle_id, created_at desc);

drop trigger if exists maintenance_records_set_updated_at on public.maintenance_records;
create trigger maintenance_records_set_updated_at
  before update on public.maintenance_records
  for each row execute function app.set_updated_at();

drop trigger if exists maintenance_records_freeze_columns on public.maintenance_records;
create trigger maintenance_records_freeze_columns
  before update on public.maintenance_records
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

alter table public.maintenance_records enable row level security;

drop policy if exists maintenance_records_select on public.maintenance_records;
create policy maintenance_records_select on public.maintenance_records
  for select to authenticated
  using (app.has_permission(organization_id, 'maintenance.view'));

drop policy if exists maintenance_records_insert on public.maintenance_records;
create policy maintenance_records_insert on public.maintenance_records
  for insert to authenticated
  with check (app.has_permission(organization_id, 'maintenance.create'));

drop policy if exists maintenance_records_update on public.maintenance_records;
create policy maintenance_records_update on public.maintenance_records
  for update to authenticated
  using (app.has_permission(organization_id, 'maintenance.update'))
  with check (app.has_permission(organization_id, 'maintenance.update'));

drop policy if exists maintenance_records_delete on public.maintenance_records;
create policy maintenance_records_delete on public.maintenance_records
  for delete to authenticated
  using (app.has_permission(organization_id, 'maintenance.delete'));

revoke all on public.maintenance_records from public, anon;
grant select, insert, update, delete on public.maintenance_records to authenticated;
grant all on public.maintenance_records to service_role;

-- -----------------------------------------------------------------------------
-- 4. Tolls & Traffic Fines
-- -----------------------------------------------------------------------------

create table if not exists public.tolls_and_fines (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  vehicle_id           uuid not null,
  rental_id            uuid,
  driver_id            uuid,
  rental_line_item_id  uuid references public.rental_line_items (id) on delete set null,

  kind                 public.toll_fine_kind not null default 'toll',
  status               public.toll_fine_status not null default 'unbilled',
  occurred_at          timestamptz not null,
  due_on               date,
  reference_number     text check (reference_number is null or char_length(reference_number) <= 80),
  authority_or_plaza   text check (authority_or_plaza is null or char_length(authority_or_plaza) <= 160),
  description          text not null check (char_length(btrim(description)) between 1 and 500),

  currency             public.currency_code not null,
  amount_minor         bigint not null check (amount_minor > 0),
  notes                text check (notes is null or char_length(notes) <= 2000),

  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  constraint tolls_and_fines_tenant_key unique (id, organization_id),
  constraint tolls_and_fines_vehicle_fkey
    foreign key (vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete cascade,
  constraint tolls_and_fines_rental_fkey
    foreign key (rental_id, organization_id)
    references public.rentals (id, organization_id)
    on delete set null (rental_id),
  constraint tolls_and_fines_driver_fkey
    foreign key (driver_id, organization_id)
    references public.drivers (id, organization_id)
    on delete set null (driver_id)
);

create index if not exists tolls_and_fines_org_occurred_idx
  on public.tolls_and_fines (organization_id, status, occurred_at desc);

drop trigger if exists tolls_and_fines_set_updated_at on public.tolls_and_fines;
create trigger tolls_and_fines_set_updated_at
  before update on public.tolls_and_fines
  for each row execute function app.set_updated_at();

drop trigger if exists tolls_and_fines_freeze_columns on public.tolls_and_fines;
create trigger tolls_and_fines_freeze_columns
  before update on public.tolls_and_fines
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

alter table public.tolls_and_fines enable row level security;

drop policy if exists tolls_and_fines_select on public.tolls_and_fines;
create policy tolls_and_fines_select on public.tolls_and_fines
  for select to authenticated
  using (app.has_permission(organization_id, 'tolls.view'));

drop policy if exists tolls_and_fines_insert on public.tolls_and_fines;
create policy tolls_and_fines_insert on public.tolls_and_fines
  for insert to authenticated
  with check (app.has_permission(organization_id, 'tolls.create'));

drop policy if exists tolls_and_fines_update on public.tolls_and_fines;
create policy tolls_and_fines_update on public.tolls_and_fines
  for update to authenticated
  using (app.has_permission(organization_id, 'tolls.update'))
  with check (app.has_permission(organization_id, 'tolls.update'));

drop policy if exists tolls_and_fines_delete on public.tolls_and_fines;
create policy tolls_and_fines_delete on public.tolls_and_fines
  for delete to authenticated
  using (app.has_permission(organization_id, 'tolls.delete'));

revoke all on public.tolls_and_fines from public, anon;
grant select, insert, update, delete on public.tolls_and_fines to authenticated;
grant all on public.tolls_and_fines to service_role;

-- -----------------------------------------------------------------------------
-- 5. Invoices & Credit Notes
-- -----------------------------------------------------------------------------

create table if not exists public.invoices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rental_id       uuid,
  customer_id     uuid not null,

  document_type   public.invoice_document_type not null default 'tax_invoice',
  invoice_number  text not null check (char_length(btrim(invoice_number)) between 2 and 60),
  status          public.invoice_status not null default 'draft',
  currency        public.currency_code not null,

  issued_on       date not null default current_date,
  due_on          date,
  subtotal_minor  bigint not null default 0 check (subtotal_minor >= 0),
  tax_rate_bps    integer not null default 0 check (tax_rate_bps between 0 and 100000),
  tax_minor       bigint not null default 0 check (tax_minor >= 0),
  total_minor     bigint not null check (total_minor >= 0),
  tax_label       text check (tax_label is null or char_length(tax_label) <= 40),
  line_summary    text not null check (char_length(btrim(line_summary)) between 1 and 500),
  notes           text check (notes is null or char_length(notes) <= 2000),
  voided_at       timestamptz,

  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint invoices_tenant_key unique (id, organization_id),
  constraint invoices_number_unique unique (organization_id, invoice_number),
  constraint invoices_dates_valid check (due_on is null or due_on >= issued_on),
  constraint invoices_customer_fkey
    foreign key (customer_id, organization_id)
    references public.customers (id, organization_id)
    on delete restrict,
  constraint invoices_rental_fkey
    foreign key (rental_id, organization_id)
    references public.rentals (id, organization_id)
    on delete set null (rental_id)
);

create index if not exists invoices_org_issued_idx
  on public.invoices (organization_id, status, issued_on desc);

drop trigger if exists invoices_set_updated_at on public.invoices;
create trigger invoices_set_updated_at
  before update on public.invoices
  for each row execute function app.set_updated_at();

drop trigger if exists invoices_freeze_columns on public.invoices;
create trigger invoices_freeze_columns
  before update on public.invoices
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

alter table public.invoices enable row level security;

drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices
  for select to authenticated
  using (app.has_permission(organization_id, 'invoices.view'));

drop policy if exists invoices_insert on public.invoices;
create policy invoices_insert on public.invoices
  for insert to authenticated
  with check (app.has_permission(organization_id, 'invoices.create'));

drop policy if exists invoices_update on public.invoices;
create policy invoices_update on public.invoices
  for update to authenticated
  using (app.has_permission(organization_id, 'invoices.update'))
  with check (app.has_permission(organization_id, 'invoices.update'));

drop policy if exists invoices_delete on public.invoices;
create policy invoices_delete on public.invoices
  for delete to authenticated
  using (app.has_permission(organization_id, 'invoices.delete'));

revoke all on public.invoices from public, anon;
grant select, insert, update, delete on public.invoices to authenticated;
grant all on public.invoices to service_role;
