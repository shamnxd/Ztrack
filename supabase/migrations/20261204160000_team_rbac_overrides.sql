-- =============================================================================
-- 20261204160000_team_rbac_overrides.sql
--
-- Per-member & per-invitation RBAC permission overrides on top of base roles.
--
-- When adding or updating a team member, an owner or administrator chooses a
-- base role (admin, manager, staff) and can optionally customize individual
-- permissions (View / Create / Edit / Delete per module). Only overrides that
-- differ from the base role are stored in `permission_overrides` (jsonb).
--
-- Security invariants preserved:
--   1. `owner` always holds every permission.
--   2. Owner-only operations (`billing.manage`, `team.transferOwnership`,
--      `financing.delete`) cannot be granted via overrides.
--   3. An actor cannot grant a permission via override that their own role
--      does not hold, nor elevate past `may_grant_role` / `may_act_on_member`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Columns on organization_members and organization_invitations
-- -----------------------------------------------------------------------------

alter table public.organization_members
  add column if not exists permission_overrides jsonb not null default '{}'::jsonb;

alter table public.organization_invitations
  add column if not exists permission_overrides jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organization_members_permission_overrides_object'
  ) then
    alter table public.organization_members
      add constraint organization_members_permission_overrides_object
      check (jsonb_typeof(permission_overrides) = 'object');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'organization_invitations_permission_overrides_object'
  ) then
    alter table public.organization_invitations
      add constraint organization_invitations_permission_overrides_object
      check (jsonb_typeof(permission_overrides) = 'object');
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 2. Canonical permission lookup & enforcement helpers in `app`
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

create or replace function app.has_permission(p_organization_id uuid, p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role      public.org_role;
  v_overrides jsonb;
  v_min       public.org_role;
  v_raw       jsonb;
begin
  if p_organization_id is null or p_permission is null then
    return false;
  end if;

  select m.role, m.permission_overrides
    into v_role, v_overrides
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
  limit 1;

  if v_role is null then
    return false;
  end if;

  if v_role = 'owner' then
    return true;
  end if;

  v_min := app.permission_min_role(p_permission);
  if v_min is null then
    return false;
  end if;

  -- Owner-only controls remain strictly bound to the owner role.
  if v_min = 'owner' then
    return false;
  end if;

  if v_overrides is not null and jsonb_typeof(v_overrides) = 'object' and (v_overrides ? p_permission) then
    v_raw := v_overrides -> p_permission;
    if jsonb_typeof(v_raw) = 'boolean' then
      return (v_raw #>> '{}')::boolean;
    end if;
  end if;

  return app.role_rank(v_role) >= app.role_rank(v_min);
end;
$$;

create or replace function app.sanitize_permission_overrides(
  p_actor_role  public.org_role,
  p_target_role public.org_role,
  p_raw         jsonb
)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_key     text;
  v_val     jsonb;
  v_bool    boolean;
  v_min     public.org_role;
  v_default boolean;
  v_result  jsonb := '{}'::jsonb;
begin
  if p_raw is null then
    return '{}'::jsonb;
  end if;

  if jsonb_typeof(p_raw) <> 'object' then
    raise exception 'Permission overrides must be a JSON object.' using errcode = '22023';
  end if;

  for v_key, v_val in select key, value from jsonb_each(p_raw) loop
    v_min := app.permission_min_role(v_key);
    if v_min is null then
      raise exception 'Unknown permission key: %.', v_key using errcode = '22023';
    end if;

    if jsonb_typeof(v_val) <> 'boolean' then
      raise exception 'Permission value for % must be true or false.', v_key using errcode = '22023';
    end if;

    v_bool := (v_val #>> '{}')::boolean;

    -- Owner-only capabilities cannot be delegated via role overrides.
    if v_min = 'owner' and v_bool then
      raise exception 'Only the owner role can hold %.', v_key using errcode = '42501';
    end if;

    -- Team invite/update/remove still enforce may_grant_role / may_act_on_member,
    -- which requires administrator rank in Postgres.
    if v_key in ('team.invite', 'team.update', 'team.remove', 'team.history')
       and p_target_role in ('manager', 'staff')
       and v_bool then
      raise exception 'Only an administrator can hold %.', v_key using errcode = '42501';
    end if;

    -- Prevent escalating a member above what the actor's own role allows.
    if v_bool and p_actor_role is distinct from 'owner' and app.role_rank(p_actor_role) < app.role_rank(v_min) then
      raise exception 'Your role cannot grant %.', v_key using errcode = '42501';
    end if;

    v_default := app.role_rank(p_target_role) >= app.role_rank(v_min);
    if v_bool <> v_default then
      v_result := v_result || jsonb_build_object(v_key, v_bool);
    end if;
  end loop;

  return v_result;
end;
$$;

revoke all on function app.permission_min_role(text) from public, anon;
grant execute on function app.permission_min_role(text) to authenticated, service_role;

revoke all on function app.has_permission(uuid, text) from public, anon;
grant execute on function app.has_permission(uuid, text) to authenticated, service_role;

revoke all on function app.sanitize_permission_overrides(public.org_role, public.org_role, jsonb) from public, anon;
grant execute on function app.sanitize_permission_overrides(public.org_role, public.org_role, jsonb) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Reports & GPS RPC authorization updates
-- -----------------------------------------------------------------------------

create or replace function app.assert_report_access(p_organization_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null then
    raise exception 'An organization is required.' using errcode = '22004';
  end if;

  if not app.has_permission(p_organization_id, 'reports.view') then
    raise exception 'Not permitted to view reports for this organization.'
      using errcode = '42501';
  end if;
end;
$$;

create or replace function public.gps_attention_signals(p_organization_id uuid)
returns table (
  signal        text,
  severity      text,
  vehicle_id    uuid,
  vehicle_plate text,
  unit_id       uuid,
  connection_id uuid,
  detail        text,
  since         timestamptz
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if not app.has_permission(p_organization_id, 'gps.view') then
    raise exception 'Not permitted to view tracking for this organization.' using errcode = '42501';
  end if;

  return query
  select
    'connection_unhealthy'::text,
    case when c.status = 'auth_error' then 'critical' else 'warning' end,
    null::uuid, null::text, null::uuid, c.id,
    coalesce(c.last_error_message, 'The provider connection is not healthy.'),
    c.last_error_at
  from public.gps_provider_connections c
  where c.organization_id = p_organization_id
    and c.status not in ('healthy', 'never_connected', 'disabled')

  union all

  select
    case when f.position_freshness = 'unknown' then 'no_position' else 'position_stale' end,
    case when f.position_freshness = 'very_stale' then 'warning' else 'info' end,
    f.vehicle_id, f.vehicle_plate, f.unit_id, f.connection_id,
    case
      when f.position_freshness = 'unknown' then 'No position has ever been reported for this device.'
      else 'The last position is older than this agency''s threshold.'
    end,
    f.observed_at
  from public.gps_fleet f
  where f.organization_id = p_organization_id
    and f.connection_status <> 'disabled'
    and f.position_freshness in ('unknown', 'very_stale')

  union all

  select
    'unit_missing'::text,
    'warning'::text,
    a.vehicle_id, v.registration_plate, u.id, u.connection_id,
    'This device was not returned on the last sync with the provider.',
    u.disappeared_at
  from public.gps_units u
  join public.gps_provider_connections c on c.id = u.connection_id
  left join public.gps_unit_assignments a on a.unit_id = u.id and a.unassigned_at is null
  left join public.vehicles v on v.id = a.vehicle_id
  where u.organization_id = p_organization_id
    and c.status <> 'disabled'
    and u.disappeared_at is not null

  union all

  select
    'unassigned_unit'::text,
    'info'::text,
    null::uuid, null::text, u.id, u.connection_id,
    'Tracked at the provider but not assigned to a fleet vehicle.',
    u.last_seen_at
  from public.gps_units u
  join public.gps_provider_connections c on c.id = u.connection_id
  where u.organization_id = p_organization_id
    and c.status <> 'disabled'
    and u.disappeared_at is null
    and not exists (
      select 1 from public.gps_unit_assignments a
      where a.unit_id = u.id and a.unassigned_at is null
    )

  order by 2, 8 desc nulls last;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Update domain RLS policies to check `app.has_permission(...)`
-- -----------------------------------------------------------------------------

-- Organizations & Settings
drop policy if exists organizations_update on public.organizations;
create policy organizations_update on public.organizations
  for update to authenticated
  using (app.has_permission(id, 'organization.update'))
  with check (app.has_permission(id, 'organization.update'));

drop policy if exists organization_settings_update on public.organization_settings;
create policy organization_settings_update on public.organization_settings
  for update to authenticated
  using (app.has_permission(organization_id, 'organization.update'))
  with check (app.has_permission(organization_id, 'organization.update'));

-- Vehicles & Vehicle Documents & Storage
drop policy if exists vehicles_select on public.vehicles;
create policy vehicles_select on public.vehicles
  for select to authenticated
  using (app.has_permission(organization_id, 'vehicles.view'));

drop policy if exists vehicles_insert on public.vehicles;
create policy vehicles_insert on public.vehicles
  for insert to authenticated
  with check (app.has_permission(organization_id, 'vehicles.create'));

drop policy if exists vehicles_update on public.vehicles;
create policy vehicles_update on public.vehicles
  for update to authenticated
  using (app.has_permission(organization_id, 'vehicles.update'))
  with check (app.has_permission(organization_id, 'vehicles.update'));

drop policy if exists vehicles_delete on public.vehicles;
create policy vehicles_delete on public.vehicles
  for delete to authenticated
  using (app.has_permission(organization_id, 'vehicles.delete'));

drop policy if exists vehicle_documents_select on public.vehicle_documents;
create policy vehicle_documents_select on public.vehicle_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'vehicles.view'));

drop policy if exists vehicle_documents_insert on public.vehicle_documents;
create policy vehicle_documents_insert on public.vehicle_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'vehicles.create'));

drop policy if exists vehicle_documents_update on public.vehicle_documents;
create policy vehicle_documents_update on public.vehicle_documents
  for update to authenticated
  using (app.has_permission(organization_id, 'vehicles.update'))
  with check (app.has_permission(organization_id, 'vehicles.update'));

drop policy if exists vehicle_documents_delete on public.vehicle_documents;
create policy vehicle_documents_delete on public.vehicle_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'vehicles.delete'));

drop policy if exists vehicle_images_select on public.vehicle_images;
create policy vehicle_images_select on public.vehicle_images
  for select to authenticated
  using (app.has_permission(organization_id, 'vehicles.view'));

drop policy if exists vehicle_images_insert on public.vehicle_images;
create policy vehicle_images_insert on public.vehicle_images
  for insert to authenticated
  with check (app.has_permission(organization_id, 'vehicles.create'));

drop policy if exists vehicle_images_update on public.vehicle_images;
create policy vehicle_images_update on public.vehicle_images
  for update to authenticated
  using (app.has_permission(organization_id, 'vehicles.update'))
  with check (app.has_permission(organization_id, 'vehicles.update'));

drop policy if exists vehicle_images_delete on public.vehicle_images;
create policy vehicle_images_delete on public.vehicle_images
  for delete to authenticated
  using (app.has_permission(organization_id, 'vehicles.delete'));

drop policy if exists "vehicle media readable by members" on storage.objects;
create policy "vehicle media readable by members" on storage.objects
  for select to authenticated
  using (bucket_id = 'vehicle-media' and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.view'));

drop policy if exists "vehicle media writable by managers" on storage.objects;
create policy "vehicle media writable by managers" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'vehicle-media' and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.create'));

drop policy if exists "vehicle media replaceable by managers" on storage.objects;
create policy "vehicle media replaceable by managers" on storage.objects
  for update to authenticated
  using (bucket_id = 'vehicle-media' and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update'))
  with check (bucket_id = 'vehicle-media' and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update'));

drop policy if exists "vehicle media removable by managers" on storage.objects;
create policy "vehicle media removable by managers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'vehicle-media' and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.delete'));

-- Customers & Customer Documents & Storage
drop policy if exists customers_select on public.customers;
create policy customers_select on public.customers
  for select to authenticated
  using (app.has_permission(organization_id, 'customers.view'));

drop policy if exists customers_insert on public.customers;
create policy customers_insert on public.customers
  for insert to authenticated
  with check (app.has_permission(organization_id, 'customers.create'));

drop policy if exists customers_update on public.customers;
create policy customers_update on public.customers
  for update to authenticated
  using (app.has_permission(organization_id, 'customers.update'))
  with check (app.has_permission(organization_id, 'customers.update'));

drop policy if exists customers_delete on public.customers;
create policy customers_delete on public.customers
  for delete to authenticated
  using (app.has_permission(organization_id, 'customers.delete'));

drop policy if exists customer_documents_select on public.customer_documents;
create policy customer_documents_select on public.customer_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'customers.view'));

drop policy if exists customer_documents_insert on public.customer_documents;
create policy customer_documents_insert on public.customer_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'customers.create'));

drop policy if exists customer_documents_update on public.customer_documents;
create policy customer_documents_update on public.customer_documents
  for update to authenticated
  using (app.has_permission(organization_id, 'customers.update'))
  with check (app.has_permission(organization_id, 'customers.update'));

drop policy if exists customer_documents_delete on public.customer_documents;
create policy customer_documents_delete on public.customer_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'customers.delete'));

drop policy if exists "customer documents readable by members" on storage.objects;
create policy "customer documents readable by members" on storage.objects
  for select to authenticated
  using (bucket_id = 'customer-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'customers.view'));

drop policy if exists "customer documents writable by staff" on storage.objects;
create policy "customer documents writable by staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'customer-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'customers.create'));

drop policy if exists "customer documents replaceable by staff" on storage.objects;
create policy "customer documents replaceable by staff" on storage.objects
  for update to authenticated
  using (bucket_id = 'customer-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'customers.update'))
  with check (bucket_id = 'customer-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'customers.update'));

drop policy if exists "customer documents removable by managers" on storage.objects;
create policy "customer documents removable by managers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'customer-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'customers.delete'));

-- Rentals, Line Items, Drivers, Contracts, Condition Photos & Storage
drop policy if exists rentals_select on public.rentals;
create policy rentals_select on public.rentals
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rentals_insert on public.rentals;
create policy rentals_insert on public.rentals
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.create'));

drop policy if exists rentals_update on public.rentals;
create policy rentals_update on public.rentals
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rentals_delete on public.rentals;
create policy rentals_delete on public.rentals
  for delete to authenticated
  using (app.has_permission(organization_id, 'rentals.delete'));

drop policy if exists rental_drivers_select on public.rental_drivers;
create policy rental_drivers_select on public.rental_drivers
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rental_drivers_insert on public.rental_drivers;
create policy rental_drivers_insert on public.rental_drivers
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.create'));

drop policy if exists rental_drivers_update on public.rental_drivers;
create policy rental_drivers_update on public.rental_drivers
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_drivers_delete on public.rental_drivers;
create policy rental_drivers_delete on public.rental_drivers
  for delete to authenticated
  using (app.has_permission(organization_id, 'rentals.delete'));

drop policy if exists rental_line_items_select on public.rental_line_items;
create policy rental_line_items_select on public.rental_line_items
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rental_line_items_insert on public.rental_line_items;
create policy rental_line_items_insert on public.rental_line_items
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_line_items_update on public.rental_line_items;
create policy rental_line_items_update on public.rental_line_items
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_line_items_delete on public.rental_line_items;
create policy rental_line_items_delete on public.rental_line_items
  for delete to authenticated
  using (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_contracts_select on public.rental_contracts;
create policy rental_contracts_select on public.rental_contracts
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rental_contracts_insert on public.rental_contracts;
create policy rental_contracts_insert on public.rental_contracts
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_contracts_update on public.rental_contracts;
create policy rental_contracts_update on public.rental_contracts
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_condition_photos_select on public.rental_condition_photos;
create policy rental_condition_photos_select on public.rental_condition_photos
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rental_condition_photos_insert on public.rental_condition_photos;
create policy rental_condition_photos_insert on public.rental_condition_photos
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_condition_photos_delete on public.rental_condition_photos;
create policy rental_condition_photos_delete on public.rental_condition_photos
  for delete to authenticated
  using (app.has_permission(organization_id, 'rentals.delete'));

drop policy if exists "rental documents readable by members" on storage.objects;
create policy "rental documents readable by members" on storage.objects
  for select to authenticated
  using (bucket_id = 'rental-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'rentals.view'));

drop policy if exists "rental documents writable by staff" on storage.objects;
create policy "rental documents writable by staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'rental-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'rentals.update'));

drop policy if exists "rental documents replaceable by staff" on storage.objects;
create policy "rental documents replaceable by staff" on storage.objects
  for update to authenticated
  using (bucket_id = 'rental-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'rentals.update'))
  with check (bucket_id = 'rental-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'rentals.update'));

drop policy if exists "rental documents removable by managers" on storage.objects;
create policy "rental documents removable by managers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'rental-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'rentals.delete'));

-- Payments
drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments
  for select to authenticated
  using (app.has_permission(organization_id, 'payments.view'));

drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'payments.create'));

drop policy if exists payments_update on public.payments;
create policy payments_update on public.payments
  for update to authenticated
  using (app.has_permission(organization_id, 'payments.update'))
  with check (app.has_permission(organization_id, 'payments.update'));

drop policy if exists payments_delete on public.payments;
create policy payments_delete on public.payments
  for delete to authenticated
  using (app.has_permission(organization_id, 'payments.delete'));

-- Expenses, Categories, Vendors, Attachments & Storage
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses
  for select to authenticated
  using (app.has_permission(organization_id, 'expenses.view'));

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses
  for insert to authenticated
  with check (app.has_permission(organization_id, 'expenses.create'));

drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses
  for update to authenticated
  using (app.has_permission(organization_id, 'expenses.update'))
  with check (app.has_permission(organization_id, 'expenses.update'));

drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses
  for delete to authenticated
  using (app.has_permission(organization_id, 'expenses.delete'));

drop policy if exists expense_categories_select on public.expense_categories;
create policy expense_categories_select on public.expense_categories
  for select to authenticated
  using (app.has_permission(organization_id, 'expenses.view'));

drop policy if exists expense_categories_insert on public.expense_categories;
create policy expense_categories_insert on public.expense_categories
  for insert to authenticated
  with check (app.has_permission(organization_id, 'expenseCategories.manage'));

drop policy if exists expense_categories_update on public.expense_categories;
create policy expense_categories_update on public.expense_categories
  for update to authenticated
  using (app.has_permission(organization_id, 'expenseCategories.manage'))
  with check (app.has_permission(organization_id, 'expenseCategories.manage'));

drop policy if exists expense_categories_delete on public.expense_categories;
create policy expense_categories_delete on public.expense_categories
  for delete to authenticated
  using (app.has_permission(organization_id, 'expenseCategories.manage'));

drop policy if exists expense_vendors_select on public.expense_vendors;
create policy expense_vendors_select on public.expense_vendors
  for select to authenticated
  using (app.has_permission(organization_id, 'expenses.view'));

drop policy if exists expense_vendors_insert on public.expense_vendors;
create policy expense_vendors_insert on public.expense_vendors
  for insert to authenticated
  with check (app.has_permission(organization_id, 'expenses.create'));

drop policy if exists expense_vendors_update on public.expense_vendors;
create policy expense_vendors_update on public.expense_vendors
  for update to authenticated
  using (app.has_permission(organization_id, 'expenses.update'))
  with check (app.has_permission(organization_id, 'expenses.update'));

drop policy if exists expense_vendors_delete on public.expense_vendors;
create policy expense_vendors_delete on public.expense_vendors
  for delete to authenticated
  using (app.has_permission(organization_id, 'expenses.delete'));

drop policy if exists expense_attachments_select on public.expense_attachments;
create policy expense_attachments_select on public.expense_attachments
  for select to authenticated
  using (app.has_permission(organization_id, 'expenses.view'));

drop policy if exists expense_attachments_insert on public.expense_attachments;
create policy expense_attachments_insert on public.expense_attachments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'expenses.create'));

drop policy if exists expense_attachments_delete on public.expense_attachments;
create policy expense_attachments_delete on public.expense_attachments
  for delete to authenticated
  using (app.has_permission(organization_id, 'expenses.update'));

drop policy if exists "expense receipts readable by members" on storage.objects;
create policy "expense receipts readable by members" on storage.objects
  for select to authenticated
  using (bucket_id = 'expense-receipts' and app.has_permission(app.organization_id_from_storage_path(name), 'expenses.view'));

drop policy if exists "expense receipts writable by managers" on storage.objects;
create policy "expense receipts writable by managers" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'expense-receipts' and app.has_permission(app.organization_id_from_storage_path(name), 'expenses.create'));

drop policy if exists "expense receipts replaceable by managers" on storage.objects;
create policy "expense receipts replaceable by managers" on storage.objects
  for update to authenticated
  using (bucket_id = 'expense-receipts' and app.has_permission(app.organization_id_from_storage_path(name), 'expenses.update'))
  with check (bucket_id = 'expense-receipts' and app.has_permission(app.organization_id_from_storage_path(name), 'expenses.update'));

drop policy if exists "expense receipts removable by managers" on storage.objects;
create policy "expense receipts removable by managers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'expense-receipts' and app.has_permission(app.organization_id_from_storage_path(name), 'expenses.delete'));

-- Financing, Lenders, Installments, Payments, Documents & Storage
drop policy if exists lenders_select on public.lenders;
create policy lenders_select on public.lenders
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists lenders_insert on public.lenders;
create policy lenders_insert on public.lenders
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financing.create'));

drop policy if exists lenders_update on public.lenders;
create policy lenders_update on public.lenders
  for update to authenticated
  using (app.has_permission(organization_id, 'financing.update'))
  with check (app.has_permission(organization_id, 'financing.update'));

drop policy if exists lenders_delete on public.lenders;
create policy lenders_delete on public.lenders
  for delete to authenticated
  using (app.has_permission(organization_id, 'financing.update'));

drop policy if exists financing_agreements_select on public.financing_agreements;
create policy financing_agreements_select on public.financing_agreements
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists financing_agreements_insert on public.financing_agreements;
create policy financing_agreements_insert on public.financing_agreements
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financing.create'));

drop policy if exists financing_agreements_update on public.financing_agreements;
create policy financing_agreements_update on public.financing_agreements
  for update to authenticated
  using (app.has_permission(organization_id, 'financing.update'))
  with check (app.has_permission(organization_id, 'financing.update'));

drop policy if exists financing_agreements_delete on public.financing_agreements;
create policy financing_agreements_delete on public.financing_agreements
  for delete to authenticated
  using (app.has_permission(organization_id, 'financing.delete'));

drop policy if exists financing_installments_select on public.financing_installments;
create policy financing_installments_select on public.financing_installments
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists financing_payments_select on public.financing_payments;
create policy financing_payments_select on public.financing_payments
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists financing_payments_insert on public.financing_payments;
create policy financing_payments_insert on public.financing_payments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financing.create'));

drop policy if exists financing_payments_update on public.financing_payments;
create policy financing_payments_update on public.financing_payments
  for update to authenticated
  using (app.has_permission(organization_id, 'financing.update'))
  with check (app.has_permission(organization_id, 'financing.update'));

drop policy if exists financing_documents_select on public.financing_documents;
create policy financing_documents_select on public.financing_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists financing_documents_insert on public.financing_documents;
create policy financing_documents_insert on public.financing_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financing.create'));

drop policy if exists financing_documents_delete on public.financing_documents;
create policy financing_documents_delete on public.financing_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'financing.update'));

drop policy if exists financing_change_events_select on public.financing_change_events;
create policy financing_change_events_select on public.financing_change_events
  for select to authenticated
  using (app.has_permission(organization_id, 'financing.view'));

drop policy if exists "financing documents readable by managers" on storage.objects;
create policy "financing documents readable by managers" on storage.objects
  for select to authenticated
  using (bucket_id = 'financing-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'financing.view'));

drop policy if exists "financing documents writable by admins" on storage.objects;
create policy "financing documents writable by admins" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'financing-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'financing.create'));

drop policy if exists "financing documents replaceable by admins" on storage.objects;
create policy "financing documents replaceable by admins" on storage.objects
  for update to authenticated
  using (bucket_id = 'financing-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'financing.update'))
  with check (bucket_id = 'financing-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'financing.update'));

drop policy if exists "financing documents removable by admins" on storage.objects;
create policy "financing documents removable by admins" on storage.objects
  for delete to authenticated
  using (bucket_id = 'financing-documents' and app.has_permission(app.organization_id_from_storage_path(name), 'financing.update'));

-- GPS Tracking
drop policy if exists gps_provider_connections_select on public.gps_provider_connections;
create policy gps_provider_connections_select on public.gps_provider_connections
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.view'));

drop policy if exists gps_units_select on public.gps_units;
create policy gps_units_select on public.gps_units
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.view'));

drop policy if exists gps_unit_assignments_select on public.gps_unit_assignments;
create policy gps_unit_assignments_select on public.gps_unit_assignments
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.view'));

drop policy if exists gps_positions_select on public.gps_positions;
create policy gps_positions_select on public.gps_positions
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.view'));

drop policy if exists gps_unit_assignments_insert on public.gps_unit_assignments;
create policy gps_unit_assignments_insert on public.gps_unit_assignments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'gps.assign'));

drop policy if exists gps_unit_assignments_update on public.gps_unit_assignments;
create policy gps_unit_assignments_update on public.gps_unit_assignments
  for update to authenticated
  using (app.has_permission(organization_id, 'gps.assign'))
  with check (app.has_permission(organization_id, 'gps.assign'));

drop policy if exists gps_sync_runs_select on public.gps_sync_runs;
create policy gps_sync_runs_select on public.gps_sync_runs
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.view'));

-- -----------------------------------------------------------------------------
-- 5. Team RPC updates for `permission_overrides`
-- -----------------------------------------------------------------------------

drop function if exists public.team_directory(uuid);
create or replace function public.team_directory(p_organization_id uuid)
returns table (
  user_id              uuid,
  display_name         text,
  email                text,
  role                 public.org_role,
  joined_at            timestamptz,
  job_title            text,
  is_self              boolean,
  permission_overrides jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  return query
  select m.user_id,
         coalesce(
           nullif(btrim(p.full_name), ''),
           split_part(coalesce(u.email, ''), '@', 1),
           'Member'
         ),
         u.email::text,
         m.role,
         m.joined_at,
         m.job_title,
         m.user_id = v_actor,
         coalesce(m.permission_overrides, '{}'::jsonb)
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.organization_id = p_organization_id
    and m.status = 'active'
  order by app.role_rank(m.role) desc, m.joined_at, m.user_id;
end;
$$;

revoke all on function public.team_directory(uuid) from public, anon;
grant execute on function public.team_directory(uuid) to authenticated;

drop function if exists public.team_invitations(uuid, boolean, integer, integer);
create or replace function public.team_invitations(
  p_organization_id uuid,
  p_include_history boolean default false,
  p_limit           integer default 50,
  p_offset          integer default 0
)
returns table (
  id                   uuid,
  email                text,
  role                 public.org_role,
  state                text,
  created_at           timestamptz,
  expires_at           timestamptz,
  last_sent_at         timestamptz,
  send_count           integer,
  delivery_state       public.invitation_delivery,
  delivery_detail      text,
  invited_by_name      text,
  revoke_reason        text,
  accepted_at          timestamptz,
  resend_available_at  timestamptz,
  total_count          bigint,
  permission_overrides jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not app.has_permission(p_organization_id, 'team.invite') then
    raise exception 'Not permitted to view invitations for this organization.'
      using errcode = '42501';
  end if;

  return query
  with scoped as (
    select i.*
    from public.organization_invitations i
    where i.organization_id = p_organization_id
      and (
        p_include_history
        or app.invitation_state(i.accepted_at, i.revoked_at, i.expires_at) in ('pending', 'expired')
      )
  ),
  counted as (select count(*) as total from scoped)
  select s.id,
         s.email::text,
         s.role,
         app.invitation_state(s.accepted_at, s.revoked_at, s.expires_at),
         s.created_at,
         s.expires_at,
         s.last_sent_at,
         s.send_count,
         s.delivery_state,
         s.delivery_detail,
         app.actor_display_name(s.invited_by),
         s.revoke_reason,
         s.accepted_at,
         case
           when s.last_sent_at is not null then s.last_sent_at + app.invitation_resend_cooldown()
           else null
         end,
         (select total from counted),
         coalesce(s.permission_overrides, '{}'::jsonb)
  from scoped s
  order by
    case app.invitation_state(s.accepted_at, s.revoked_at, s.expires_at)
      when 'pending' then 0
      when 'expired' then 1
      else 2
    end,
    s.created_at desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.team_invitations(uuid, boolean, integer, integer) from public, anon;
grant execute on function public.team_invitations(uuid, boolean, integer, integer) to authenticated;

drop function if exists public.create_team_invitation(uuid, text, public.org_role);
drop function if exists public.create_team_invitation(uuid, text, public.org_role, jsonb);
create or replace function public.create_team_invitation(
  p_organization_id      uuid,
  p_email                text,
  p_role                 public.org_role,
  p_permission_overrides jsonb default '{}'::jsonb
)
returns table (
  invitation_id uuid,
  token         text,
  expires_at    timestamptz,
  outcome       text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := (select auth.uid());
  v_actor_role  public.org_role;
  v_email       text;
  v_normalized  text;
  v_token       text;
  v_existing    public.organization_invitations;
  v_target_user uuid;
  v_id          uuid;
  v_expires     timestamptz;
  v_overrides   jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform app.lock_organization_membership(p_organization_id);

  v_actor_role := app.current_role_in(p_organization_id);
  if v_actor_role is null then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Ownership is transferred, not invited.' using errcode = '42501';
  end if;

  if not app.may_grant_role(v_actor_role, p_role)
     or not app.has_permission(p_organization_id, 'team.invite') then
    raise exception 'You cannot invite somebody as %.', p_role using errcode = '42501';
  end if;

  v_overrides := app.sanitize_permission_overrides(v_actor_role, p_role, p_permission_overrides);

  v_email := left(btrim(coalesce(p_email, '')), 320);
  v_normalized := app.normalize_email(v_email);

  if v_normalized is null then
    raise exception 'An email address is required.' using errcode = '22004';
  end if;
  if v_normalized !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That is not a valid email address.' using errcode = '22023';
  end if;

  if (
    select count(*) from public.organization_invitations i
    where i.organization_id = p_organization_id
      and i.last_issued_at > now() - interval '1 hour'
  ) >= app.invitation_hourly_limit() then
    raise exception 'This agency has sent a lot of invitations in the last hour. Try again shortly.'
      using errcode = '55006';
  end if;

  select m.user_id into v_target_user
  from public.organization_members m
  join auth.users u on u.id = m.user_id
  where m.organization_id = p_organization_id
    and m.status = 'active'
    and app.normalize_email(u.email) = v_normalized
  limit 1;

  if v_target_user is not null then
    return query select null::uuid, null::text, null::timestamptz, 'already_member'::text;
    return;
  end if;

  v_token := app.new_invitation_token();
  v_expires := now() + app.invitation_ttl();

  select * into v_existing
  from public.organization_invitations i
  where i.organization_id = p_organization_id
    and i.email_normalized = v_normalized
    and i.accepted_at is null
    and i.revoked_at is null
  for update;

  if found then
    if v_existing.last_issued_at + app.invitation_resend_cooldown() > now() then
      raise exception 'That invitation was issued moments ago. Try again shortly.'
        using errcode = '55006';
    end if;

    update public.organization_invitations
       set email                = v_email,
           role                 = p_role,
           permission_overrides = v_overrides,
           invited_by           = v_actor,
           token_digest         = app.invitation_token_digest(v_token),
           token_version        = token_version + 1,
           expires_at           = v_expires,
           last_issued_at       = now(),
           delivery_state       = 'pending',
           delivery_detail      = null
     where id = v_existing.id
     returning id into v_id;

    perform app.record_team_event(
      p_organization_id, 'invitation_created', null, v_email,
      case when v_existing.role <> p_role then v_existing.role end, p_role, v_id,
      'Reissued; the previous link stopped working.'
    );

    return query select v_id, v_token, v_expires, 'reissued'::text;
    return;
  end if;

  insert into public.organization_invitations (
    organization_id, email, email_normalized, role, permission_overrides,
    invited_by, expires_at, token_digest
  ) values (
    p_organization_id, v_email, v_normalized, p_role, v_overrides,
    v_actor, v_expires, app.invitation_token_digest(v_token)
  )
  returning id into v_id;

  perform app.record_team_event(
    p_organization_id, 'invitation_created', null, v_email, null, p_role, v_id, null
  );

  return query select v_id, v_token, v_expires, 'created'::text;
end;
$$;

revoke all on function public.create_team_invitation(uuid, text, public.org_role, jsonb) from public, anon;
grant execute on function public.create_team_invitation(uuid, text, public.org_role, jsonb) to authenticated;

create or replace function public.accept_team_invitation(p_token text)
returns table (
  organization_id   uuid,
  organization_name text,
  role              public.org_role,
  outcome           text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor        uuid := (select auth.uid());
  v_email        text;
  v_confirmed_at timestamptz;
  v_invitation   public.organization_invitations;
  v_state        text;
  v_inviter_role public.org_role;
  v_existing     public.org_role;
  v_status       public.member_status;
  v_org_name     text;
  v_organization uuid;
  v_invited_email text;
begin
  if v_actor is null then
    raise exception 'Sign in to accept this invitation.' using errcode = '42501';
  end if;

  select app.normalize_email(u.email), u.email_confirmed_at
    into v_email, v_confirmed_at
  from auth.users u
  where u.id = v_actor;

  if v_email is null then
    raise exception 'Your account has no email address on file.' using errcode = '42501';
  end if;
  if v_confirmed_at is null then
    raise exception 'Confirm your email address before joining an agency.' using errcode = '42501';
  end if;

  select i.organization_id, i.email_normalized
    into v_organization, v_invited_email
  from public.organization_invitations i
  where i.token_digest = app.invitation_token_digest(p_token);

  if v_organization is null then
    raise exception 'That invitation link is not valid.' using errcode = 'P0002';
  end if;

  if v_invited_email <> v_email then
    raise exception 'This invitation was sent to a different account.' using errcode = '42501';
  end if;

  perform app.lock_organization_membership(v_organization);

  select * into v_invitation
  from public.organization_invitations i
  where i.token_digest = app.invitation_token_digest(p_token)
  for update;

  if not found then
    raise exception 'That invitation link is not valid.' using errcode = 'P0002';
  end if;

  v_state := app.invitation_state(v_invitation.accepted_at, v_invitation.revoked_at, v_invitation.expires_at);

  if v_state = 'revoked' then
    raise exception 'That invitation was withdrawn.' using errcode = '42501';
  end if;
  if v_state = 'expired' then
    raise exception 'That invitation has expired. Ask for a new one.' using errcode = '42501';
  end if;

  select o.name into v_org_name
  from public.organizations o
  where o.id = v_invitation.organization_id;

  if v_org_name is null then
    raise exception 'That agency no longer exists.' using errcode = 'P0002';
  end if;

  select m.role, m.status into v_existing, v_status
  from public.organization_members m
  where m.organization_id = v_invitation.organization_id
    and m.user_id = v_actor
  for update;

  if v_state = 'accepted' then
    if v_invitation.accepted_by = v_actor and v_existing is not null and v_status = 'active' then
      return query select v_invitation.organization_id, v_org_name, v_existing, 'already_member'::text;
      return;
    end if;

    raise exception 'That invitation has already been used.' using errcode = '42501';
  end if;

  if v_existing is not null and v_status = 'active' then
    update public.organization_invitations
       set accepted_at = now(), accepted_by = v_actor
     where id = v_invitation.id;

    perform app.record_team_event(
      v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
      null, v_existing, v_invitation.id, 'Already a member; the invitation was closed.'
    );

    return query select v_invitation.organization_id, v_org_name, v_existing, 'already_member'::text;
    return;
  end if;

  if v_invitation.invited_by is not null then
    select m.role into v_inviter_role
    from public.organization_members m
    where m.organization_id = v_invitation.organization_id
      and m.user_id = v_invitation.invited_by
      and m.status = 'active';

    if not app.may_grant_role(v_inviter_role, v_invitation.role) then
      raise exception 'That invitation is no longer valid. Ask an administrator to send a new one.'
        using errcode = '42501';
    end if;
  end if;

  if v_existing is not null then
    perform set_config('app.membership_operation', 'on', true);

    update public.organization_members m
       set status = 'active',
           role = v_invitation.role,
           permission_overrides = coalesce(v_invitation.permission_overrides, '{}'::jsonb)
     where m.organization_id = v_invitation.organization_id
       and m.user_id = v_actor;

    update public.organization_invitations
       set accepted_at = now(), accepted_by = v_actor
     where id = v_invitation.id;

    perform set_config('app.membership_operation', 'off', true);

    perform app.record_team_event(
      v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
      v_existing, v_invitation.role, v_invitation.id, 'Readmitted from a suspended membership.'
    );

    return query select v_invitation.organization_id, v_org_name, v_invitation.role, 'joined'::text;
    return;
  end if;

  perform set_config('app.membership_operation', 'on', true);

  insert into public.organization_members (
    organization_id, user_id, role, permission_overrides, status, invited_by
  ) values (
    v_invitation.organization_id, v_actor, v_invitation.role,
    coalesce(v_invitation.permission_overrides, '{}'::jsonb),
    'active', v_invitation.invited_by
  );

  update public.organization_invitations
     set accepted_at = now(), accepted_by = v_actor
   where id = v_invitation.id;

  perform set_config('app.membership_operation', 'off', true);

  perform app.record_team_event(
    v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
    null, v_invitation.role, v_invitation.id, null
  );

  return query select v_invitation.organization_id, v_org_name, v_invitation.role, 'joined'::text;
end;
$$;

drop function if exists public.change_team_member_role(uuid, uuid, public.org_role);
drop function if exists public.change_team_member_role(uuid, uuid, public.org_role, jsonb);
create or replace function public.change_team_member_role(
  p_organization_id      uuid,
  p_user_id              uuid,
  p_role                 public.org_role,
  p_permission_overrides jsonb default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := (select auth.uid());
  v_actor_role  public.org_role;
  v_target      public.organization_members;
  v_owners      integer;
  v_overrides   jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_user_id = v_actor then
    raise exception 'You cannot change your own role.' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'Ownership is transferred, not assigned.' using errcode = '42501';
  end if;

  v_owners := app.lock_and_count_active_owners(p_organization_id);

  v_actor_role := app.current_role_in(p_organization_id);
  if v_actor_role is null then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  select * into v_target
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.user_id = p_user_id
    and m.status = 'active'
  for update;

  if not found then
    raise exception 'That person is not a member of this organization.' using errcode = 'P0002';
  end if;

  if not app.may_act_on_member(v_actor_role, v_target.role)
     or not app.has_permission(p_organization_id, 'team.update') then
    raise exception 'You cannot change the role of a %.', v_target.role using errcode = '42501';
  end if;
  if not app.may_grant_role(v_actor_role, p_role) then
    raise exception 'You cannot grant the % role.', p_role using errcode = '42501';
  end if;

  if p_permission_overrides is null then
    v_overrides := '{}'::jsonb;
  else
    v_overrides := app.sanitize_permission_overrides(v_actor_role, p_role, p_permission_overrides);
  end if;

  if v_target.role = p_role
     and coalesce(v_target.permission_overrides, '{}'::jsonb) = v_overrides then
    return;
  end if;

  if v_target.role = 'owner' and v_owners <= 1 then
    raise exception 'An organization must always keep at least one active owner.'
      using errcode = '23514';
  end if;

  perform set_config('app.membership_operation', 'on', true);

  update public.organization_members
     set role = p_role,
         permission_overrides = v_overrides
   where organization_id = p_organization_id
     and user_id = p_user_id;

  perform set_config('app.membership_operation', 'off', true);

  perform app.record_team_event(
    p_organization_id,
    'role_changed',
    p_user_id,
    null,
    v_target.role,
    p_role,
    null,
    case
      when v_target.role = p_role then 'Updated custom permissions.'
      else null
    end
  );

  perform app.revoke_invitations_beyond_authority(
    p_organization_id, p_user_id,
    'The person who sent it no longer has authority to grant this role.'
  );
end;
$$;

revoke all on function public.change_team_member_role(uuid, uuid, public.org_role, jsonb) from public, anon;
grant execute on function public.change_team_member_role(uuid, uuid, public.org_role, jsonb) to authenticated;
