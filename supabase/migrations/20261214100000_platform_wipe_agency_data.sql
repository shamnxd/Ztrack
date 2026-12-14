-- =============================================================================
-- Platform Admin: Wipe / Reset Agency Operational Data
--
-- Allows a verified platform operator to clear an agency's operational data
-- and logs so the agency can start fresh after testing or onboarding, while
-- preserving configuration, team membership, feature/quota overrides, custom
-- contract templates, branding/logos, expense categories, and billing history.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Platform-wipe guard helper
-- -----------------------------------------------------------------------------

create or replace function app.is_platform_wipe_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select current_setting('app.platform_wipe', true) = 'on'
     and app.is_platform_operator();
$$;

revoke all on function app.is_platform_wipe_active() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Allow platform_wipe_agency_data to clear protected history safely
-- -----------------------------------------------------------------------------

create or replace function app.enforce_active_subscription_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_col    text := coalesce(tg_argv[0], 'organization_id');
  v_row    jsonb;
  v_org_id uuid;
begin
  -- System jobs, migrations, ON DELETE SET NULL, and service_role bypass client expiry lock.
  if (select auth.uid()) is null or current_user = 'service_role' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- Platform operators wiping an agency's operational data may clear expired agencies too.
  if app.is_platform_wipe_active() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- Allow initial workspace provisioning inside app.provision_organization()
  -- even when the default Free plan is hidden (is_active = false).
  if current_setting('app.provisioning', true) = 'on'
     and tg_op = 'INSERT'
     and tg_table_name in ('organizations', 'organization_settings', 'expense_categories') then
    return new;
  end if;

  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org_id := nullif(v_row ->> v_col, '')::uuid;

  if v_org_id is not null and app.is_subscription_expired(v_org_id) then
    raise exception 'Your agency subscription has expired or payment stopped. Renew your plan on Billing to resume.'
      using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function app.enforce_active_subscription_trigger() from public, anon, authenticated;

create or replace function app.enforce_plan_feature_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feature text := tg_argv[0];
  v_label   text := tg_argv[1];
begin
  if app.is_platform_wipe_active() then
    return new;
  end if;

  if not app.agency_has_feature(new.organization_id, v_feature) then
    raise exception '% is not included in your current plan. Upgrade your plan on Billing to use it.', v_label
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function app.enforce_plan_feature_trigger() from public, anon, authenticated;

create or replace function app.guard_expense_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_platform_wipe_active() then
    return old;
  end if;

  -- Deleting the agency deletes its parent row first, so by the time the
  -- cascade reaches here the organization is already gone. That is a tenant
  -- being torn down, not somebody erasing an inconvenient correction.
  if old.status = 'voided'
     and exists (select 1 from public.organizations o where o.id = old.organization_id)
  then
    raise exception
      'A voided expense is the record of a correction and cannot be deleted.'
      using errcode = '23514';
  end if;
  return old;
end;
$$;

create or replace function app.guard_financing_payment_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_platform_wipe_active() then
    return old;
  end if;

  -- Same shape as the expense guard, including the tenant-teardown exemption:
  -- once the agency is gone the cascade may take its history with it.
  if exists (select 1 from public.organizations o where o.id = old.organization_id) then
    raise exception
      'A financing payment is financial history. Void it instead of deleting it.'
      using errcode = '23514';
  end if;
  return old;
end;
$$;

create or replace function app.guard_financing_agreement_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.is_platform_wipe_active() then
    return old;
  end if;

  if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
    return old; -- the agency itself is being torn down
  end if;

  if old.agreement_status <> 'draft' then
    raise exception
      'Only a draft agreement can be deleted. Close or cancel this one instead so its history survives.'
      using errcode = '23514';
  end if;

  if exists (select 1 from public.financing_payments p where p.agreement_id = old.id) then
    raise exception 'This agreement has payments recorded against it and cannot be deleted.'
      using errcode = '23514';
  end if;

  return old;
end;
$$;

create or replace function app.team_events_are_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if app.is_platform_wipe_active() then
      return old;
    end if;

    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;

    raise exception 'Team history cannot be deleted once written.'
      using errcode = '42501';
  end if;

  if (to_jsonb(new) - 'actor_user_id' - 'target_user_id' - 'invitation_id')
       = (to_jsonb(old) - 'actor_user_id' - 'target_user_id' - 'invitation_id')
     and (new.actor_user_id  is null or new.actor_user_id  is not distinct from old.actor_user_id)
     and (new.target_user_id is null or new.target_user_id is not distinct from old.target_user_id)
     and (new.invitation_id  is null or new.invitation_id  is not distinct from old.invitation_id)
     and (new.actor_user_id, new.target_user_id, new.invitation_id)
           is distinct from (old.actor_user_id, old.target_user_id, old.invitation_id)
  then
    return new;
  end if;

  raise exception 'Team history cannot be updated once written.'
    using errcode = '42501';
end;
$$;

create or replace function app.notification_events_are_server_written()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if app.is_platform_wipe_active() then
      return old;
    end if;

    if not exists (select 1 from public.organizations o where o.id = old.organization_id) then
      return old;
    end if;

    raise exception 'Notification events are written by the domain, not by clients.'
      using errcode = '42501';
  end if;

  if (to_jsonb(new) - 'actor_user_id' - 'subject_user_id')
       = (to_jsonb(old) - 'actor_user_id' - 'subject_user_id')
     and (new.actor_user_id   is null or new.actor_user_id   is not distinct from old.actor_user_id)
     and (new.subject_user_id is null or new.subject_user_id is not distinct from old.subject_user_id)
     and (new.actor_user_id, new.subject_user_id)
           is distinct from (old.actor_user_id, old.subject_user_id)
  then
    return new;
  end if;

  raise exception 'Notification events are written by the domain, not by clients.'
    using errcode = '42501';
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Public RPC: platform_wipe_agency_data
-- -----------------------------------------------------------------------------

create or replace function public.platform_wipe_agency_data(p_organization_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org_name              text;
  v_tolls_deleted         bigint := 0;
  v_ap_bills_deleted      bigint := 0;
  v_invoices_deleted      bigint := 0;
  v_payments_deleted      bigint := 0;
  v_expenses_deleted      bigint := 0;
  v_financing_deleted     bigint := 0;
  v_movements_deleted     bigint := 0;
  v_rentals_deleted       bigint := 0;
  v_gps_units_deleted     bigint := 0;
  v_maintenance_deleted   bigint := 0;
  v_vehicles_deleted      bigint := 0;
  v_customers_deleted     bigint := 0;
  v_drivers_deleted       bigint := 0;
  v_notifications_deleted bigint := 0;
  v_team_events_deleted   bigint := 0;
  v_summary               jsonb;
begin
  if (select auth.uid()) is null or not app.is_platform_operator() then
    raise exception 'Only platform operators can wipe agency data.'
      using errcode = '42501';
  end if;

  if p_organization_id is null then
    raise exception 'Choose an agency to wipe.'
      using errcode = '22023';
  end if;

  select o.name
    into v_org_name
    from public.organizations o
   where o.id = p_organization_id
   for update;

  if v_org_name is null then
    raise exception 'Agency not found.'
      using errcode = 'P0002';
  end if;

  perform set_config('app.platform_wipe', 'on', true);

  -- 1. Tolls, AP bills, invoices, and rental payments
  delete from public.tolls_and_fines where organization_id = p_organization_id;
  get diagnostics v_tolls_deleted = row_count;

  delete from public.ap_bill_payments where organization_id = p_organization_id;
  delete from public.ap_bills where organization_id = p_organization_id;
  get diagnostics v_ap_bills_deleted = row_count;

  delete from public.invoices where organization_id = p_organization_id;
  get diagnostics v_invoices_deleted = row_count;

  delete from public.payments where organization_id = p_organization_id;
  get diagnostics v_payments_deleted = row_count;

  -- 2. Expenses (including voided records) and suppliers
  delete from public.expense_attachments where organization_id = p_organization_id;
  delete from public.expense_change_events where organization_id = p_organization_id;
  delete from public.expenses where organization_id = p_organization_id;
  get diagnostics v_expenses_deleted = row_count;
  delete from public.expense_vendors where organization_id = p_organization_id;

  -- 3. Vehicle financing agreements, installments, payments, documents, and lenders
  delete from public.financing_documents where organization_id = p_organization_id;
  delete from public.financing_change_events where organization_id = p_organization_id;
  delete from public.financing_payments where organization_id = p_organization_id;
  delete from public.financing_installments where organization_id = p_organization_id;
  delete from public.financing_agreements where organization_id = p_organization_id;
  get diagnostics v_financing_deleted = row_count;
  delete from public.lenders where organization_id = p_organization_id;

  -- 4. Rentals, condition photos, contracts, line items, vehicle swaps, and movements
  delete from public.rental_condition_photos where organization_id = p_organization_id;
  delete from public.rental_contracts where organization_id = p_organization_id;
  delete from public.rental_line_items where organization_id = p_organization_id;
  delete from public.rental_drivers where organization_id = p_organization_id;
  delete from public.rental_vehicle_assignments where organization_id = p_organization_id;

  delete from public.vehicle_movements where organization_id = p_organization_id;
  get diagnostics v_movements_deleted = row_count;

  delete from public.rentals where organization_id = p_organization_id;
  get diagnostics v_rentals_deleted = row_count;

  -- 5. GPS device inventory, vehicle assignments, positions, and sync logs
  -- (Provider connections & credentials remain intact as agency integration settings.)
  delete from public.gps_positions where organization_id = p_organization_id;
  delete from public.gps_sync_runs where organization_id = p_organization_id;
  delete from public.gps_unit_assignments where organization_id = p_organization_id;
  delete from public.gps_units where organization_id = p_organization_id;
  get diagnostics v_gps_units_deleted = row_count;

  -- 6. Maintenance, vehicle documents/photos, and fleet vehicles
  delete from public.maintenance_records where organization_id = p_organization_id;
  get diagnostics v_maintenance_deleted = row_count;

  delete from public.vehicle_documents where organization_id = p_organization_id;
  delete from public.vehicle_images where organization_id = p_organization_id;
  delete from public.vehicles where organization_id = p_organization_id;
  get diagnostics v_vehicles_deleted = row_count;

  -- 7. Customers, customer documents, and drivers
  delete from public.customer_documents where organization_id = p_organization_id;
  delete from public.customers where organization_id = p_organization_id;
  get diagnostics v_customers_deleted = row_count;

  delete from public.drivers where organization_id = p_organization_id;
  get diagnostics v_drivers_deleted = row_count;

  -- 8. Operational notifications and team audit logs
  delete from public.notification_event_recipients r
   using public.notification_events e
   where r.event_id = e.id
     and e.organization_id = p_organization_id;

  delete from public.notification_states where organization_id = p_organization_id;

  delete from public.notification_events where organization_id = p_organization_id;
  get diagnostics v_notifications_deleted = row_count;

  delete from public.organization_team_events where organization_id = p_organization_id;
  get diagnostics v_team_events_deleted = row_count;

  -- 9. Reset sequential numbering counters so new rentals, receipts, and invoices start at 1
  update public.organization_settings
     set rental_reference_next = 1,
         invoice_number_next   = 1,
         receipt_number_next   = 1
   where organization_id = p_organization_id;

  v_summary := jsonb_build_object(
    'organization_id', p_organization_id,
    'vehicles_deleted', v_vehicles_deleted,
    'customers_deleted', v_customers_deleted,
    'drivers_deleted', v_drivers_deleted,
    'rentals_deleted', v_rentals_deleted,
    'movements_deleted', v_movements_deleted,
    'invoices_deleted', v_invoices_deleted,
    'payments_deleted', v_payments_deleted,
    'expenses_deleted', v_expenses_deleted,
    'ap_bills_deleted', v_ap_bills_deleted,
    'maintenance_deleted', v_maintenance_deleted,
    'tolls_deleted', v_tolls_deleted,
    'financing_deleted', v_financing_deleted,
    'gps_units_deleted', v_gps_units_deleted,
    'notifications_deleted', v_notifications_deleted,
    'team_events_deleted', v_team_events_deleted
  );

  perform app.record_platform_admin_event(
    'agency_data_wiped',
    null,
    p_organization_id,
    null,
    v_summary
  );

  return v_summary;
end;
$$;

revoke all on function public.platform_wipe_agency_data(uuid) from public, anon;
grant execute on function public.platform_wipe_agency_data(uuid) to authenticated;

comment on function public.platform_wipe_agency_data(uuid) is
  'Platform operator RPC that clears all operational data and logs for an agency while preserving agency settings, team members, overrides, and billing history.';
