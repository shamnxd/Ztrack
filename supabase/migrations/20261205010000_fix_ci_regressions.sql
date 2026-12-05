-- =============================================================================
-- 20261205010000_fix_ci_regressions.sql
--
-- Fixes three database regressions introduced across recent migrations:
--   1. Grant EXECUTE on `app.agency_has_feature(uuid, text)` to `authenticated`
--      so `storage.objects` RLS policies (evaluated on every authenticated
--      storage write/read) can execute cleanly without throwing
--      "permission denied for function agency_has_feature".
--   2. Restore `public.gps_attention_signals(uuid)` query to match the actual
--      `gps_unit_inventory` schema (`availability = 'missing'`, `missing_since`)
--      instead of referencing the non-existent `gps_units.disappeared_at` column,
--      while preserving the `app.has_permission(..., 'gps.view')` guard.
--   3. Restrict `gps_sync_runs_select` to `app.has_permission(organization_id,
--      'gps.connect')` (admin+ by default) so managers do not read provider sync
--      diagnostic logs.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- 1. Storage RLS policies evaluate app.agency_has_feature() under authenticated.
revoke all on function app.agency_has_feature(uuid, text) from public, anon;
grant execute on function app.agency_has_feature(uuid, text) to authenticated;

-- 2. Restore original gps_attention_signals body with RBAC permission check.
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
  -- A connection that cannot reach the provider.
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

  -- A tracked vehicle whose position has gone quiet.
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

  -- A device that has disappeared from the provider.
  select
    'device_missing'::text, 'warning'::text,
    i.vehicle_id, i.vehicle_plate, i.id, i.connection_id,
    'This device is no longer listed by the provider.',
    i.missing_since
  from public.gps_unit_inventory i
  where i.organization_id = p_organization_id
    and i.availability = 'missing';
end;
$$;

-- 3. Restrict synchronization diagnostics to admins (`gps.connect`).
drop policy if exists gps_sync_runs_select on public.gps_sync_runs;
create policy gps_sync_runs_select on public.gps_sync_runs
  for select to authenticated
  using (app.has_permission(organization_id, 'gps.connect'));

-- 4. Restore vehicle storage policies against actual bucket IDs ('vehicle-photos', 'vehicle-documents').
drop policy if exists "vehicle media readable by members" on storage.objects;
create policy "vehicle media readable by members" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('vehicle-photos', 'vehicle-documents')
    and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.view')
  );

drop policy if exists "vehicle media writable by managers" on storage.objects;
create policy "vehicle media writable by managers" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('vehicle-photos', 'vehicle-documents')
    and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update')
  );

drop policy if exists "vehicle media replaceable by managers" on storage.objects;
create policy "vehicle media replaceable by managers" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('vehicle-photos', 'vehicle-documents')
    and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update')
  )
  with check (
    bucket_id in ('vehicle-photos', 'vehicle-documents')
    and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update')
  );

drop policy if exists "vehicle media removable by managers" on storage.objects;
create policy "vehicle media removable by managers" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('vehicle-photos', 'vehicle-documents')
    and app.has_permission(app.organization_id_from_storage_path(name), 'vehicles.update')
  );

-- 5. Align customer document storage delete policy with manager (`customerDocuments.delete`).
drop policy if exists "customer documents removable by managers" on storage.objects;
create policy "customer documents removable by managers" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'customer-documents'
    and app.has_permission(app.organization_id_from_storage_path(name), 'customerDocuments.delete')
  );
