-- =============================================================================
-- 20261215150000_reopen_closed_rental.sql
--
-- Allow reopening a completed (closed) rental back to active (open) via
-- `public.rental_reopen(uuid)` so staff can correct return details, adjust
-- charges/dates, and close the agreement again.
--
-- Direct table writes attempting `completed -> active` remain blocked by
-- `app.guard_rental_status_transition()` unless `app.rental_reopen` is set
-- inside `public.rental_reopen`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create or replace function app.guard_rental_status_transition()
returns trigger
language plpgsql
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if old.status = 'draft' and new.status not in ('reserved', 'cancelled') then
    raise exception 'A draft can only be confirmed or cancelled.' using errcode = '23514';
  end if;

  if old.status = 'reserved' and new.status not in ('active', 'cancelled') then
    raise exception 'A reservation can only be checked out or cancelled.' using errcode = '23514';
  end if;

  if old.status = 'active' and new.status <> 'completed' then
    raise exception
      'A rental that is out with a customer must be returned and completed, not % .', new.status
      using errcode = '23514';
  end if;

  if old.status = 'completed' then
    if new.status = 'active'
       and coalesce(current_setting('app.rental_reopen', true), '') = 'on' then
      return new;
    end if;

    raise exception 'A % rental cannot change status again.', old.status
      using errcode = '23514';
  end if;

  if old.status = 'cancelled' then
    raise exception 'A % rental cannot change status again.', old.status
      using errcode = '23514';
  end if;

  if new.status = 'active' then
    if new.picked_up_at is null or new.pickup_odometer is null then
      raise exception 'Record the pick-up time and odometer before checking a vehicle out.'
        using errcode = '23514';
    end if;
  end if;

  if new.status = 'completed' then
    if new.returned_at is null or new.return_odometer is null then
      raise exception 'Record the return before completing a rental.' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.rental_reopen(p_rental_id uuid)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental   public.rentals;
  v_vehicle  public.vehicles;
  v_last_leg public.rental_vehicle_assignments;
begin
  select * into v_rental
  from public.rentals
  where id = p_rental_id
  for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if (select auth.uid()) is not null
     and not app.has_permission(v_rental.organization_id, 'rentals.update') then
    raise exception 'Not permitted to update rentals.' using errcode = '42501';
  end if;

  if v_rental.status <> 'completed' then
    raise exception 'Only a completed rental can be reopened.' using errcode = '23514';
  end if;

  select * into v_vehicle
  from public.vehicles
  where id = v_rental.vehicle_id
  for update;

  if v_vehicle.id is null
     or v_vehicle.archived_at is not null
     or v_vehicle.status = 'unavailable' then
    raise exception 'Cannot reopen a rental for an archived or unavailable vehicle.'
      using errcode = '23514';
  end if;

  if exists (
    select 1
    from public.rentals r
    where r.vehicle_id = v_rental.vehicle_id
      and r.id <> v_rental.id
      and r.status = 'active'
  ) then
    raise exception 'This vehicle is currently out on another active rental.'
      using errcode = '23514';
  end if;

  select * into v_last_leg
  from public.rental_vehicle_assignments
  where rental_id = p_rental_id
  order by sequence_no desc
  limit 1
  for update;

  if v_last_leg.id is not null and v_last_leg.ended_at is not null then
    update public.rental_vehicle_assignments
       set ended_at = null,
           odometer_in = null,
           fuel_in = null
     where id = v_last_leg.id;
  end if;

  perform set_config('app.rental_reopen', 'on', true);
  update public.rentals
     set status = 'active',
         completed_at = null,
         returned_at = null,
         return_odometer = null,
         return_fuel_percent = null,
         return_condition_notes = null,
         return_recorded_by = null
   where id = p_rental_id
  returning * into v_rental;
  perform set_config('app.rental_reopen', 'off', true);

  return v_rental;
end;
$$;

revoke all on function public.rental_reopen(uuid) from public, anon;
grant execute on function public.rental_reopen(uuid) to authenticated;
