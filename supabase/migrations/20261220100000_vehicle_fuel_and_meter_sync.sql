-- =============================================================================
-- Track & sync vehicle fuel_percent alongside odometer across movements,
-- rental handovers, vehicle swaps, and maintenance records.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- 1. Add fuel_percent column to vehicles (0-100)
alter table public.vehicles
  add column if not exists fuel_percent smallint
  check (fuel_percent is null or fuel_percent between 0 and 100);

-- 2. Expose fuel_percent on public.vehicle_fleet and public.rental_board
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
  v.next_service_odometer,
  v.fuel_percent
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

create or replace view public.rental_board
with (security_invoker = true) as
select
  r.id,
  r.organization_id,
  r.reference,
  r.status,
  r.starts_at,
  r.ends_at,
  r.pickup_location,
  r.return_location,
  r.currency,
  r.total_minor,
  r.amount_paid_minor,
  r.balance_due_minor,
  r.deposit_minor,
  r.deposit_held_minor,
  r.payment_status,
  r.picked_up_at,
  r.returned_at,
  r.extension_count,
  r.created_at,
  r.vehicle_id,
  v.make          as vehicle_make,
  v.model         as vehicle_model,
  v.model_year    as vehicle_model_year,
  v.registration_plate as vehicle_plate,
  r.customer_id,
  c.display_name  as customer_name,
  c.customer_type as customer_type,
  primary_driver.customer_id   as primary_driver_id,
  primary_driver.display_name  as primary_driver_name,
  (primary_driver.customer_id is not null and primary_driver.customer_id <> r.customer_id)
    as renter_is_not_driver,
  driver_count.total as driver_count,
  public.rental_is_overdue(r.status, r.ends_at, r.returned_at) as is_overdue,
  contract.version    as contract_version,
  contract.status     as contract_status,
  contract.pdf_path   as contract_pdf_path,
  contract.signed_at  as contract_signed_at,
  v.odometer          as vehicle_odometer,
  r.assigned_driver_id,
  ad.full_name        as assigned_driver_name,
  r.assigned_driver_daily_minor,
  c.name_ar           as customer_name_ar,
  r.commission_mode,
  r.commission_rate_minor,
  r.commission_amount_minor,
  r.commission_payee_name,
  r.commission_vendor_id,
  r.commission_driver_id,
  r.rate_plan,
  r.kms_allowed,
  r.excess_km_rate_minor,
  coalesce(
    km_totals.driven_km,
    case
      when r.pickup_odometer is not null and r.return_odometer is not null
        then greatest(0, r.return_odometer - r.pickup_odometer)
      else null
    end
  )::integer as total_driven_km,
  coalesce(km_totals.leg_count, 0)::integer as vehicle_leg_count,
  c.name_search_normalized as customer_name_search_normalized,
  ad.name_ar               as assigned_driver_name_ar,
  ad.name_search_normalized as assigned_driver_name_search_normalized,
  v.fuel_percent           as vehicle_fuel_percent
from public.rentals r
join public.vehicles v on v.id = r.vehicle_id
join public.customers c on c.id = r.customer_id
left join public.drivers ad on ad.id = r.assigned_driver_id
left join lateral (
  select rd.customer_id, dc.display_name
  from public.rental_drivers rd
  join public.customers dc on dc.id = rd.customer_id
  where rd.rental_id = r.id and rd.driver_role = 'primary'
  limit 1
) primary_driver on true
left join lateral (
  select count(*) as total from public.rental_drivers rd where rd.rental_id = r.id
) driver_count on true
left join lateral (
  select rc.version, rc.status, rc.pdf_path, rc.signed_at
  from public.rental_contracts rc
  where rc.rental_id = r.id
  order by rc.version desc
  limit 1
) contract on true
left join lateral (
  select
    count(*) as leg_count,
    case
      when bool_or(a.odometer_in is not null)
        then sum(greatest(0, coalesce(a.odometer_in, a.odometer_out) - a.odometer_out))
      else null
    end as driven_km
  from public.rental_vehicle_assignments a
  where a.rental_id = r.id
) km_totals on true;

-- 3. Sync vehicles.odometer AND vehicles.fuel_percent from vehicle_movements
create or replace function app.trg_sync_vehicle_odometer_from_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reported_odometer integer;
  v_reported_fuel     smallint;
begin
  if new.status = 'cancelled' then
    return new;
  end if;

  v_reported_odometer := coalesce(new.odometer_in, new.odometer_out);
  v_reported_fuel := coalesce(new.fuel_in, new.fuel_out);

  if v_reported_odometer is null and v_reported_fuel is null then
    return new;
  end if;

  update public.vehicles
     set odometer = case
           when v_reported_odometer is not null then greatest(odometer, v_reported_odometer)
           else odometer
         end,
         odometer_updated_at = case
           when v_reported_odometer is not null and odometer < v_reported_odometer then now()
           else odometer_updated_at
         end,
         fuel_percent = case
           when v_reported_fuel is not null
            and (v_reported_odometer is null or v_reported_odometer >= odometer)
             then v_reported_fuel
           else fuel_percent
         end
   where id = new.vehicle_id
     and organization_id = new.organization_id
     and (
       (v_reported_odometer is not null and odometer < v_reported_odometer)
       or (
         v_reported_fuel is not null
         and (v_reported_odometer is null or v_reported_odometer >= odometer)
         and fuel_percent is distinct from v_reported_fuel
       )
     );

  return new;
end;
$$;

revoke all on function app.trg_sync_vehicle_odometer_from_movement() from public, anon;

drop trigger if exists vehicle_movements_sync_vehicle_odometer on public.vehicle_movements;
create trigger vehicle_movements_sync_vehicle_odometer
  after insert or update of status, odometer_out, odometer_in, fuel_out, fuel_in, vehicle_id
  on public.vehicle_movements
  for each row execute function app.trg_sync_vehicle_odometer_from_movement();

-- 4. Update app.sync_vehicle_from_rental to accept p_fuel_percent
drop function if exists app.sync_vehicle_from_rental(uuid, uuid, integer, boolean);

create or replace function app.sync_vehicle_from_rental(
  p_organization_id  uuid,
  p_vehicle_id       uuid,
  p_odometer         integer,
  p_mark_maintenance boolean default false,
  p_fuel_percent     smallint default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not app.has_permission(p_organization_id, 'rentals.update') then
    raise exception 'Not permitted to update rentals.' using errcode = '42501';
  end if;

  update public.vehicles
     set odometer = greatest(odometer, p_odometer),
         odometer_updated_at = now(),
         fuel_percent = coalesce(p_fuel_percent, fuel_percent),
         status = case
           when p_mark_maintenance then 'maintenance'::public.vehicle_status
           else status
         end
   where id = p_vehicle_id
     and organization_id = p_organization_id;
end;
$$;

revoke all on function app.sync_vehicle_from_rental(uuid, uuid, integer, boolean, smallint) from public, anon;
grant execute on function app.sync_vehicle_from_rental(uuid, uuid, integer, boolean, smallint) to authenticated;

-- 5. Pass fuel readings from rental_check_out, rental_check_in, rental_swap_vehicle
create or replace function public.rental_check_out(
  p_rental_id    uuid,
  p_odometer     integer,
  p_fuel_percent smallint default null,
  p_notes        text default null,
  p_picked_up_at timestamptz default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental       public.rentals;
  v_vehicle      public.vehicles;
  v_picked_up_at timestamptz := coalesce(p_picked_up_at, now());
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status <> 'reserved' then
    raise exception 'Only a confirmed reservation can be checked out.' using errcode = '23514';
  end if;
  if p_odometer is null or p_odometer < 0 then
    raise exception 'Record the odometer reading at hand-over.' using errcode = '23514';
  end if;

  select * into v_vehicle from public.vehicles where id = v_rental.vehicle_id for update;

  perform app.assert_vehicle_has_no_open_non_revenue_movement(
    v_rental.organization_id,
    v_rental.vehicle_id
  );

  if p_odometer < v_vehicle.odometer then
    raise exception
      'The odometer reading (%) is below the vehicle''s recorded mileage (%). Correct the vehicle''s odometer first if it is wrong.',
      p_odometer, v_vehicle.odometer
      using errcode = '23514';
  end if;

  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    v_rental.vehicle_id,
    p_odometer,
    false,
    p_fuel_percent
  );

  update public.rentals
     set status = 'active',
         picked_up_at = v_picked_up_at,
         pickup_odometer = p_odometer,
         pickup_fuel_percent = p_fuel_percent,
         pickup_condition_notes = p_notes,
         pickup_recorded_by = (select auth.uid())
   where id = p_rental_id
  returning * into v_rental;

  insert into public.rental_vehicle_assignments (
    organization_id, rental_id, vehicle_id, sequence_no, started_at,
    odometer_out, fuel_out, swap_reason, notes, created_by
  )
  values (
    v_rental.organization_id, v_rental.id, v_rental.vehicle_id, 1, v_picked_up_at,
    p_odometer, p_fuel_percent, 'initial', p_notes, (select auth.uid())
  )
  on conflict (rental_id, sequence_no) do nothing;

  return v_rental;
end;
$$;

revoke all on function public.rental_check_out(uuid, integer, smallint, text, timestamptz)
  from public, anon;
grant execute on function public.rental_check_out(uuid, integer, smallint, text, timestamptz)
  to authenticated;

create or replace function public.rental_check_in(
  p_rental_id    uuid,
  p_odometer     integer,
  p_fuel_percent smallint default null,
  p_notes        text default null,
  p_returned_at  timestamptz default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental      public.rentals;
  v_open_leg    public.rental_vehicle_assignments;
  v_returned_at timestamptz := coalesce(p_returned_at, now());
  v_min_odo     integer;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status <> 'active' then
    raise exception 'Only a rental that is out with a customer can be returned.' using errcode = '23514';
  end if;
  if v_returned_at > now() + interval '5 minutes' then
    raise exception 'Return date and time cannot be in the future.' using errcode = '23514';
  end if;
  if p_odometer is null or p_odometer < 0 then
    raise exception 'Record the odometer reading at return.' using errcode = '23514';
  end if;

  select * into v_open_leg
  from public.rental_vehicle_assignments
  where rental_id = p_rental_id
    and ended_at is null
  order by sequence_no desc
  limit 1
  for update;

  v_min_odo := coalesce(v_open_leg.odometer_out, v_rental.pickup_odometer);

  if p_odometer < v_min_odo then
    raise exception
      'The return reading (%) is below the reading at hand-over (%).',
      p_odometer, v_min_odo
      using errcode = '23514';
  end if;

  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    v_rental.vehicle_id,
    p_odometer,
    false,
    p_fuel_percent
  );

  if v_open_leg.id is not null then
    update public.rental_vehicle_assignments
       set ended_at = greatest(v_returned_at, started_at),
           odometer_in = p_odometer,
           fuel_in = p_fuel_percent
     where id = v_open_leg.id;
  end if;

  update public.rentals
     set returned_at = v_returned_at,
         return_odometer = p_odometer,
         return_fuel_percent = p_fuel_percent,
         return_condition_notes = p_notes,
         return_recorded_by = (select auth.uid())
   where id = p_rental_id
  returning * into v_rental;

  return v_rental;
end;
$$;

revoke all on function public.rental_check_in(uuid, integer, smallint, text, timestamptz)
  from public, anon;
grant execute on function public.rental_check_in(uuid, integer, smallint, text, timestamptz)
  to authenticated;

create or replace function public.rental_swap_vehicle(
  p_rental_id              uuid,
  p_replacement_vehicle_id uuid,
  p_old_odometer_in        integer,
  p_new_odometer_out       integer,
  p_old_fuel_in            smallint default null,
  p_new_fuel_out           smallint default null,
  p_reason                 text default 'maintenance',
  p_notes                  text default null,
  p_swapped_at             timestamptz default null,
  p_mark_old_maintenance   boolean default true
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental      public.rentals;
  v_replacement public.vehicles;
  v_current_leg public.rental_vehicle_assignments;
  v_swapped_at  timestamptz := coalesce(p_swapped_at, now());
  v_conflict    text;
  v_next_seq    integer;
  v_old_vid     uuid;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status <> 'active' or v_rental.returned_at is not null then
    raise exception 'Replacement vehicles can only be assigned while the rental is active and out with the customer.'
      using errcode = '23514';
  end if;
  if v_swapped_at > now() + interval '5 minutes' then
    raise exception 'Swap date and time cannot be in the future.' using errcode = '23514';
  end if;
  if p_replacement_vehicle_id = v_rental.vehicle_id then
    raise exception 'Choose a different replacement vehicle.' using errcode = '23514';
  end if;
  if p_reason not in ('maintenance', 'accident', 'customer_request', 'other') then
    raise exception 'Choose a valid replacement reason.' using errcode = '22023';
  end if;

  select * into v_replacement from public.vehicles where id = p_replacement_vehicle_id for update;

  if v_replacement.id is null or v_replacement.organization_id <> v_rental.organization_id then
    raise exception 'Replacement vehicle not found.' using errcode = 'P0002';
  end if;
  if v_replacement.archived_at is not null then
    raise exception 'That vehicle has been retired from the fleet.' using errcode = '23514';
  end if;
  if v_replacement.status <> 'available' then
    raise exception 'The replacement vehicle must be available in service.' using errcode = '23514';
  end if;

  perform app.assert_vehicle_has_no_open_non_revenue_movement(
    v_rental.organization_id,
    p_replacement_vehicle_id
  );

  -- Ensure the replacement vehicle has no overlapping reservation/active contract.
  select r.reference into v_conflict
  from public.rentals r
  where r.vehicle_id = p_replacement_vehicle_id
    and r.id <> p_rental_id
    and r.status in ('reserved', 'active')
    and (
      tstzrange(r.starts_at, r.ends_at, '[)') &&
        tstzrange(v_rental.starts_at, v_rental.ends_at, '[)')
      or (
        r.status = 'active' and r.returned_at is null
        and tstzrange(
          least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)),
          greatest(r.ends_at, now()),
          '[)'
        ) && tstzrange(v_swapped_at, greatest(v_rental.ends_at, v_swapped_at + interval '1 minute'), '[)')
      )
    )
  limit 1;

  if v_conflict is not null then
    raise exception 'The replacement vehicle conflicts with booking %.', v_conflict
      using errcode = '23P01';
  end if;

  if p_old_odometer_in is null or p_old_odometer_in < 0 then
    raise exception 'Record the returning odometer reading for the previous vehicle.' using errcode = '23514';
  end if;
  if p_new_odometer_out is null or p_new_odometer_out < 0 then
    raise exception 'Record the outgoing odometer reading for the replacement vehicle.' using errcode = '23514';
  end if;
  if p_new_odometer_out < v_replacement.odometer then
    raise exception
      'The replacement odometer reading (%) is below the vehicle''s recorded mileage (%).',
      p_new_odometer_out, v_replacement.odometer
      using errcode = '23514';
  end if;

  -- Ensure initial leg exists if rental was checked out prior to this migration.
  select * into v_current_leg
  from public.rental_vehicle_assignments
  where rental_id = p_rental_id
    and ended_at is null
  order by sequence_no desc
  limit 1
  for update;

  if v_current_leg.id is null then
    insert into public.rental_vehicle_assignments (
      organization_id, rental_id, vehicle_id, sequence_no, started_at,
      odometer_out, fuel_out, swap_reason, created_by
    )
    values (
      v_rental.organization_id, v_rental.id, v_rental.vehicle_id, 1,
      coalesce(v_rental.picked_up_at, v_rental.starts_at),
      coalesce(v_rental.pickup_odometer, 0), v_rental.pickup_fuel_percent, 'initial',
      v_rental.pickup_recorded_by
    )
    returning * into v_current_leg;
  end if;

  if v_swapped_at < v_current_leg.started_at then
    raise exception 'Swap time cannot be earlier than the previous vehicle hand-over.' using errcode = '23514';
  end if;
  if p_old_odometer_in < v_current_leg.odometer_out then
    raise exception
      'The returning odometer (%) is below the previous hand-over reading (%).',
      p_old_odometer_in, v_current_leg.odometer_out
      using errcode = '23514';
  end if;

  v_old_vid := v_rental.vehicle_id;

  -- Close previous vehicle leg & update previous vehicle odometer/fuel/maintenance status.
  update public.rental_vehicle_assignments
     set ended_at = v_swapped_at,
         odometer_in = p_old_odometer_in,
         fuel_in = p_old_fuel_in
   where id = v_current_leg.id;

  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    v_old_vid,
    p_old_odometer_in,
    coalesce(p_mark_old_maintenance, true),
    p_old_fuel_in
  );

  -- Open replacement vehicle leg & advance replacement vehicle odometer/fuel.
  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    p_replacement_vehicle_id,
    p_new_odometer_out,
    false,
    p_new_fuel_out
  );

  select coalesce(max(sequence_no), 0) + 1 into v_next_seq
  from public.rental_vehicle_assignments
  where rental_id = p_rental_id;

  insert into public.rental_vehicle_assignments (
    organization_id, rental_id, vehicle_id, sequence_no, started_at,
    odometer_out, fuel_out, swap_reason, notes, created_by
  )
  values (
    v_rental.organization_id, v_rental.id, p_replacement_vehicle_id, v_next_seq, v_swapped_at,
    p_new_odometer_out, p_new_fuel_out, p_reason, nullif(btrim(p_notes), ''), (select auth.uid())
  );

  -- Point the active rental to the replacement vehicle under the same contract.
  update public.rentals
     set vehicle_id = p_replacement_vehicle_id
   where id = p_rental_id
  returning * into v_rental;

  return v_rental;
end;
$$;

revoke all on function public.rental_swap_vehicle(
  uuid, uuid, integer, integer, smallint, smallint, text, text, timestamptz, boolean
) from public, anon;
grant execute on function public.rental_swap_vehicle(
  uuid, uuid, integer, integer, smallint, smallint, text, text, timestamptz, boolean
) to authenticated;

-- 6. Advance vehicles.odometer from maintenance_records (while keeping general next-service sync)
create or replace function app.sync_vehicle_next_service_from_maintenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sync_odometer boolean := new.status <> 'cancelled' and new.odometer_km is not null;
  v_sync_service  boolean := new.status = 'completed'
                             and new.component_id is null
                             and (new.next_service_on is not null or new.next_service_odometer_km is not null);
begin
  if not v_sync_odometer and not v_sync_service then
    return new;
  end if;

  update public.vehicles
     set odometer = case
           when v_sync_odometer then greatest(odometer, new.odometer_km)
           else odometer
         end,
         odometer_updated_at = case
           when v_sync_odometer and odometer < new.odometer_km then now()
           else odometer_updated_at
         end,
         next_service_on = case
           when v_sync_service then coalesce(new.next_service_on, next_service_on)
           else next_service_on
         end,
         next_service_odometer = case
           when v_sync_service then coalesce(new.next_service_odometer_km, next_service_odometer)
           else next_service_odometer
         end
   where id = new.vehicle_id
     and organization_id = new.organization_id
     and (
       (v_sync_odometer and odometer < new.odometer_km)
       or v_sync_service
     );

  return new;
end;
$$;

revoke all on function app.sync_vehicle_next_service_from_maintenance() from public, anon;

drop trigger if exists maintenance_records_sync_next_service on public.maintenance_records;
create trigger maintenance_records_sync_next_service
  after insert or update of status, odometer_km, next_service_on, next_service_odometer_km, component_id, vehicle_id
  on public.maintenance_records
  for each row execute function app.sync_vehicle_next_service_from_maintenance();

-- 7. Backfill vehicles.fuel_percent from latest recorded fuel reading across movements/assignments/rentals
with fuel_events as (
  select
    m.organization_id,
    m.vehicle_id,
    coalesce(m.fuel_in, m.fuel_out) as fuel_percent,
    coalesce(m.odometer_in, m.odometer_out) as odo,
    coalesce(m.ended_at, m.started_at, m.created_at) as event_ts
  from public.vehicle_movements m
  where m.status <> 'cancelled'
    and coalesce(m.fuel_in, m.fuel_out) between 0 and 100

  union all

  select
    a.organization_id,
    a.vehicle_id,
    coalesce(a.fuel_in, a.fuel_out) as fuel_percent,
    coalesce(a.odometer_in, a.odometer_out) as odo,
    coalesce(a.ended_at, a.started_at, a.created_at) as event_ts
  from public.rental_vehicle_assignments a
  where coalesce(a.fuel_in, a.fuel_out) between 0 and 100

  union all

  select
    r.organization_id,
    r.vehicle_id,
    coalesce(r.return_fuel_percent, r.pickup_fuel_percent) as fuel_percent,
    coalesce(r.return_odometer, r.pickup_odometer) as odo,
    coalesce(r.returned_at, r.picked_up_at, r.updated_at) as event_ts
  from public.rentals r
  where coalesce(r.return_fuel_percent, r.pickup_fuel_percent) between 0 and 100
),
latest_fuel as (
  select distinct on (organization_id, vehicle_id)
    organization_id,
    vehicle_id,
    fuel_percent
  from fuel_events
  order by organization_id, vehicle_id, event_ts desc nulls last, odo desc nulls last
)
update public.vehicles v
   set fuel_percent = lf.fuel_percent
  from latest_fuel lf
 where v.id = lf.vehicle_id
   and v.organization_id = lf.organization_id
   and v.fuel_percent is null;

-- Backfill vehicles.odometer from non-cancelled maintenance records if higher
with latest_maint_odo as (
  select
    m.organization_id,
    m.vehicle_id,
    max(m.odometer_km) as max_odo
  from public.maintenance_records m
  where m.status <> 'cancelled'
    and m.odometer_km is not null
  group by m.organization_id, m.vehicle_id
)
update public.vehicles v
   set odometer = greatest(v.odometer, lm.max_odo),
       odometer_updated_at = now()
  from latest_maint_odo lm
 where v.id = lm.vehicle_id
   and v.organization_id = lm.organization_id
   and v.odometer < lm.max_odo;

select app.assert_views_are_security_invoker();
