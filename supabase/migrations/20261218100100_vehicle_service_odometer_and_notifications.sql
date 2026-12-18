-- =============================================================================
-- 1. Expose `next_service_odometer` on `public.vehicle_fleet`
-- 2. Emit 1-week / distance-ahead & overdue service notifications from
--    `app.notification_candidates_compliance(uuid)`
-- 3. Sync `vehicles.next_service_on` / `vehicles.next_service_odometer` when a
--    maintenance record is completed with next-service values
-- =============================================================================

set search_path = public, extensions, pg_temp;

create or replace view public.vehicle_fleet
with (security_invoker = true)
as
select
  v.id                       as vehicle_id,
  v.organization_id,
  v.make,
  v.model,
  v.model_year,
  v.registration_plate,
  v.vin,
  v.color,
  v.category,
  v.fuel_type,
  v.transmission,
  v.seats,
  v.odometer,
  v.daily_rate_minor,
  v.currency,
  v.insurance_expires_on,
  v.inspection_expires_on,
  v.registration_expires_on,
  v.next_service_on,
  v.notes,
  v.created_at,
  v.updated_at,
  v.archived_at,
  v.status                   as operational_status,

  current_rental.id          as current_rental_id,
  current_rental.reference   as current_rental_reference,
  current_rental.customer_id as current_customer_id,
  current_rental.ends_at     as current_rental_ends_at,

  next_rental.id             as next_rental_id,
  next_rental.reference      as next_rental_reference,
  next_rental.customer_id    as next_customer_id,
  next_rental.starts_at      as next_rental_starts_at,

  case
    when v.archived_at is not null      then 'unavailable'::public.vehicle_status
    when v.status <> 'available'        then v.status
    when current_rental.id is not null  then 'rented'::public.vehicle_status
    when next_rental.id is not null
     and next_rental.starts_at <= now() then 'reserved'::public.vehicle_status
    else 'available'::public.vehicle_status
  end                        as effective_status,

  (
    v.archived_at is null
    and v.status = 'available'
    and current_rental.id is null
    and (next_rental.id is null or next_rental.starts_at > now())
  )                          as is_available_now,

  v.acquisition_method,
  v.acquired_on,
  v.acquisition_price_minor,
  v.acquisition_currency,
  v.acquisition_supplier,
  v.acquisition_notes,
  v.monthly_rate_minor,
  v.next_service_odometer
from public.vehicles v

left join lateral (
  select r.id, r.reference, r.customer_id, r.ends_at
  from public.rentals r
  where r.vehicle_id = v.id
    and r.status = 'active'
  order by (r.returned_at is not null), r.starts_at
  limit 1
) current_rental on true

left join lateral (
  select r.id, r.reference, r.customer_id, r.starts_at
  from public.rentals r
  where r.vehicle_id = v.id
    and r.status = 'reserved'
    and r.ends_at > now()
  order by r.starts_at
  limit 1
) next_rental on true;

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

  -- The agency's own threshold for documents, plus distance unit for service alerts.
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
    and s.is_due_soon;
end;
$$;

create or replace function app.sync_vehicle_next_service_from_maintenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed'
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

revoke all on function app.sync_vehicle_next_service_from_maintenance() from public, anon;

drop trigger if exists maintenance_records_sync_next_service on public.maintenance_records;
create trigger maintenance_records_sync_next_service
  after insert or update on public.maintenance_records
  for each row execute function app.sync_vehicle_next_service_from_maintenance();

select app.assert_views_are_security_invoker();
