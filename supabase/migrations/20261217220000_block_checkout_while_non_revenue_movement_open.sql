-- 20261217220000_block_checkout_while_non_revenue_movement_open.sql
--
-- Reservations are allowed while a vehicle is out on a non-revenue movement,
-- but the rental cannot be checked out (or swapped into as an active replacement)
-- until that non-revenue movement is closed (`status <> 'out'`).

create index if not exists vehicle_movements_open_vehicle_idx
  on public.vehicle_movements (vehicle_id, organization_id)
  where status = 'out';

create or replace function app.assert_vehicle_has_no_open_non_revenue_movement(
  p_organization_id uuid,
  p_vehicle_id      uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_movement record;
begin
  select m.id, m.operator_name
    into v_movement
  from public.vehicle_movements m
  where m.organization_id = p_organization_id
    and m.vehicle_id = p_vehicle_id
    and m.status = 'out'
  order by m.started_at desc
  limit 1;

  if v_movement.id is not null then
    raise exception
      'This vehicle is currently out on an open non-revenue movement (%). Close that movement before checking out a rental.',
      v_movement.operator_name
      using errcode = '23514';
  end if;
end;
$$;

revoke all on function app.assert_vehicle_has_no_open_non_revenue_movement(uuid, uuid)
  from public, anon;
grant execute on function app.assert_vehicle_has_no_open_non_revenue_movement(uuid, uuid)
  to authenticated;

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

  perform app.sync_vehicle_from_rental(v_rental.organization_id, v_rental.vehicle_id, p_odometer, false);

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

  -- Close previous vehicle leg & update previous vehicle odometer/maintenance status.
  update public.rental_vehicle_assignments
     set ended_at = v_swapped_at,
         odometer_in = p_old_odometer_in,
         fuel_in = p_old_fuel_in
   where id = v_current_leg.id;

  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    v_old_vid,
    p_old_odometer_in,
    coalesce(p_mark_old_maintenance, true)
  );

  -- Open replacement vehicle leg & advance replacement vehicle odometer.
  perform app.sync_vehicle_from_rental(
    v_rental.organization_id,
    p_replacement_vehicle_id,
    p_new_odometer_out,
    false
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
