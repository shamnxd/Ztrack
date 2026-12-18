-- =============================================================================
-- Custom maintenance service components (e.g. Brake pads, Timing belt, Oil)
-- with optional KM replacement intervals and per-component notifications.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create table if not exists public.maintenance_service_components (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  name              text not null check (char_length(btrim(name)) between 1 and 80),
  base_service_type public.maintenance_service_type not null default 'preventive',
  interval_km       integer check (interval_km is null or interval_km > 0),

  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint maintenance_service_components_tenant_key unique (id, organization_id)
);

create unique index if not exists maintenance_service_components_name_idx
  on public.maintenance_service_components (organization_id, lower(btrim(name)));

drop trigger if exists maintenance_service_components_set_updated_at on public.maintenance_service_components;
create trigger maintenance_service_components_set_updated_at
  before update on public.maintenance_service_components
  for each row execute function app.set_updated_at();

drop trigger if exists maintenance_service_components_freeze_columns on public.maintenance_service_components;
create trigger maintenance_service_components_freeze_columns
  before update on public.maintenance_service_components
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

alter table public.maintenance_service_components enable row level security;

drop policy if exists maintenance_service_components_select on public.maintenance_service_components;
create policy maintenance_service_components_select on public.maintenance_service_components
  for select to authenticated
  using (app.has_permission(organization_id, 'maintenance.view'));

drop policy if exists maintenance_service_components_insert on public.maintenance_service_components;
create policy maintenance_service_components_insert on public.maintenance_service_components
  for insert to authenticated
  with check (app.has_permission(organization_id, 'maintenance.create'));

drop policy if exists maintenance_service_components_update on public.maintenance_service_components;
create policy maintenance_service_components_update on public.maintenance_service_components
  for update to authenticated
  using (app.has_permission(organization_id, 'maintenance.update'))
  with check (app.has_permission(organization_id, 'maintenance.update'));

drop policy if exists maintenance_service_components_delete on public.maintenance_service_components;
create policy maintenance_service_components_delete on public.maintenance_service_components
  for delete to authenticated
  using (app.has_permission(organization_id, 'maintenance.delete'));

revoke all on public.maintenance_service_components from public, anon;
grant select, insert, update, delete on public.maintenance_service_components to authenticated;
grant all on public.maintenance_service_components to service_role;

alter table public.maintenance_records
  add column if not exists component_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'maintenance_records_component_fkey'
      and conrelid = 'public.maintenance_records'::regclass
  ) then
    alter table public.maintenance_records
      add constraint maintenance_records_component_fkey
      foreign key (component_id, organization_id)
      references public.maintenance_service_components (id, organization_id)
      on delete set null (component_id);
  end if;
end
$$;

create index if not exists maintenance_records_component_idx
  on public.maintenance_records (organization_id, component_id)
  where component_id is not null;

-- Only sync general (non-component) maintenance onto vehicles.next_service_*
-- so component-specific replacements never overwrite the vehicle's general service interval.
create or replace function app.sync_vehicle_next_service_from_maintenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed'
     and new.component_id is null
     and (new.next_service_on is not null or new.next_service_odometer_km is not null) then
    update public.vehicles
    set
      next_service_on = coalesce(new.next_service_on, next_service_on),
      next_service_odometer = coalesce(new.next_service_odometer_km, next_service_odometer)
    where id = new.vehicle_id
      and organization_id = new.organization_id;
  end if;
  return new;
end;
$$;

create or replace function app.notification_candidates_compliance(p_organization_id uuid)
returns setof app.notification_candidate
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today                 date;
  v_lead                  integer;
  v_distance_unit         text;
  v_service_lead_days     integer := 7;
  v_service_lead_distance integer;
begin
  if not app.has_min_role(p_organization_id, 'staff') then
    return;
  end if;

  v_today := app.organization_today(p_organization_id);

  select
    greatest(coalesce(s.compliance_reminder_lead_days, 30), 0),
    coalesce(s.distance_unit, 'km')
  into v_lead, v_distance_unit
  from public.organization_settings s
  where s.organization_id = p_organization_id;

  v_lead := coalesce(v_lead, 30);
  v_distance_unit := coalesce(v_distance_unit, 'km');
  v_service_lead_distance := case when v_distance_unit = 'mi' then 300 else 500 end;

  return query
  with expiries as (
    select v.id, v.registration_plate, v.make, v.model, k.kind, k.expires_on
    from public.vehicles v
    cross join lateral (values
      ('insurance',    v.insurance_expires_on),
      ('inspection',   v.inspection_expires_on),
      ('registration', v.registration_expires_on)
    ) as k(kind, expires_on)
    where v.organization_id = p_organization_id
      and v.archived_at is null
      and k.expires_on is not null
  ),
  services as (
    select
      v.id,
      v.registration_plate,
      v.make,
      v.model,
      v.odometer,
      v.next_service_on,
      v.next_service_odometer,
      (
        (v.next_service_on is not null and v.next_service_on < v_today)
        or (v.next_service_odometer is not null and v.odometer >= v.next_service_odometer)
      ) as is_overdue,
      (
        (
          v.next_service_on is not null
          and v.next_service_on >= v_today
          and v.next_service_on <= v_today + v_service_lead_days
        )
        or (
          v.next_service_odometer is not null
          and v.odometer < v.next_service_odometer
          and (v.next_service_odometer - v.odometer) <= v_service_lead_distance
        )
      ) as is_due_soon
    from public.vehicles v
    where v.organization_id = p_organization_id
      and v.archived_at is null
      and (v.next_service_on is not null or v.next_service_odometer is not null)
  ),
  latest_component_records as (
    select distinct on (m.vehicle_id, m.component_id)
      m.vehicle_id,
      m.component_id,
      c.name as component_name,
      v.registration_plate,
      v.make,
      v.model,
      v.odometer,
      m.next_service_on,
      m.next_service_odometer_km
    from public.maintenance_records m
    join public.maintenance_service_components c
      on c.id = m.component_id
     and c.organization_id = m.organization_id
    join public.vehicles v
      on v.id = m.vehicle_id
     and v.organization_id = m.organization_id
    where m.organization_id = p_organization_id
      and m.component_id is not null
      and m.status <> 'cancelled'
      and v.archived_at is null
    order by
      m.vehicle_id,
      m.component_id,
      coalesce(m.completed_on, m.scheduled_on, (m.created_at at time zone 'UTC')::date) desc,
      m.created_at desc
  ),
  component_services as (
    select
      l.*,
      (
        (l.next_service_on is not null and l.next_service_on < v_today)
        or (l.next_service_odometer_km is not null and l.odometer >= l.next_service_odometer_km)
      ) as is_overdue,
      (
        (
          l.next_service_on is not null
          and l.next_service_on >= v_today
          and l.next_service_on <= v_today + v_service_lead_days
        )
        or (
          l.next_service_odometer_km is not null
          and l.odometer < l.next_service_odometer_km
          and (l.next_service_odometer_km - l.odometer) <= v_service_lead_distance
        )
      ) as is_due_soon
    from latest_component_records l
    where l.next_service_on is not null
       or l.next_service_odometer_km is not null
  )
  select
    'vehicle_compliance_expired:' || e.id::text || ':' || e.kind || ':' || e.expires_on::text,
    'vehicle_compliance_expired'::public.notification_kind,
    'compliance'::public.notification_category,
    'urgent'::public.notification_severity,
    e.id, e.registration_plate, null::uuid, null::text,
    null::timestamptz, e.expires_on, null::bigint, null::public.currency_code,
    '/vehicles/' || e.id::text,
    jsonb_build_object('document', e.kind, 'vehicle', e.make || ' ' || e.model)
  from expiries e
  where e.expires_on < v_today

  union all

  select
    'vehicle_compliance_due:' || e.id::text || ':' || e.kind || ':' || e.expires_on::text,
    'vehicle_compliance_due'::public.notification_kind,
    'compliance'::public.notification_category,
    'attention'::public.notification_severity,
    e.id, e.registration_plate, null::uuid, null::text,
    null::timestamptz, e.expires_on, null::bigint, null::public.currency_code,
    '/vehicles/' || e.id::text,
    jsonb_build_object('document', e.kind, 'vehicle', e.make || ' ' || e.model)
  from expiries e
  where e.expires_on >= v_today
    and e.expires_on <= v_today + v_lead

  union all

  select
    'vehicle_service_overdue:' || s.id::text
      || ':' || coalesce(s.next_service_on::text, '-')
      || ':' || coalesce(s.next_service_odometer::text, '-'),
    'vehicle_service_overdue'::public.notification_kind,
    'compliance'::public.notification_category,
    'urgent'::public.notification_severity,
    s.id, s.registration_plate, null::uuid, null::text,
    null::timestamptz, s.next_service_on, null::bigint, null::public.currency_code,
    '/vehicles/' || s.id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'vehicle', s.make || ' ' || s.model,
      'next_service_on', s.next_service_on,
      'next_service_odometer', s.next_service_odometer,
      'odometer', s.odometer,
      'distance_unit', v_distance_unit
    ))
  from services s
  where s.is_overdue

  union all

  select
    'vehicle_service_due:' || s.id::text
      || ':' || coalesce(s.next_service_on::text, '-')
      || ':' || coalesce(s.next_service_odometer::text, '-'),
    'vehicle_service_due'::public.notification_kind,
    'compliance'::public.notification_category,
    'attention'::public.notification_severity,
    s.id, s.registration_plate, null::uuid, null::text,
    null::timestamptz, s.next_service_on, null::bigint, null::public.currency_code,
    '/vehicles/' || s.id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'vehicle', s.make || ' ' || s.model,
      'next_service_on', s.next_service_on,
      'next_service_odometer', s.next_service_odometer,
      'odometer', s.odometer,
      'distance_unit', v_distance_unit
    ))
  from services s
  where not s.is_overdue
    and s.is_due_soon

  union all

  select
    'vehicle_component_service_overdue:' || cs.vehicle_id::text
      || ':' || cs.component_id::text
      || ':' || coalesce(cs.next_service_on::text, '-')
      || ':' || coalesce(cs.next_service_odometer_km::text, '-'),
    'vehicle_service_overdue'::public.notification_kind,
    'compliance'::public.notification_category,
    'urgent'::public.notification_severity,
    cs.vehicle_id, cs.registration_plate, cs.component_id, cs.component_name,
    null::timestamptz, cs.next_service_on, null::bigint, null::public.currency_code,
    '/maintenance?vehicleId=' || cs.vehicle_id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'component', cs.component_name,
      'vehicle', cs.make || ' ' || cs.model,
      'next_service_on', cs.next_service_on,
      'next_service_odometer', cs.next_service_odometer_km,
      'odometer', cs.odometer,
      'distance_unit', v_distance_unit
    ))
  from component_services cs
  where cs.is_overdue

  union all

  select
    'vehicle_component_service_due:' || cs.vehicle_id::text
      || ':' || cs.component_id::text
      || ':' || coalesce(cs.next_service_on::text, '-')
      || ':' || coalesce(cs.next_service_odometer_km::text, '-'),
    'vehicle_service_due'::public.notification_kind,
    'compliance'::public.notification_category,
    'attention'::public.notification_severity,
    cs.vehicle_id, cs.registration_plate, cs.component_id, cs.component_name,
    null::timestamptz, cs.next_service_on, null::bigint, null::public.currency_code,
    '/maintenance?vehicleId=' || cs.vehicle_id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'component', cs.component_name,
      'vehicle', cs.make || ' ' || cs.model,
      'next_service_on', cs.next_service_on,
      'next_service_odometer', cs.next_service_odometer_km,
      'odometer', cs.odometer,
      'distance_unit', v_distance_unit
    ))
  from component_services cs
  where not cs.is_overdue
    and cs.is_due_soon;
end;
$$;
