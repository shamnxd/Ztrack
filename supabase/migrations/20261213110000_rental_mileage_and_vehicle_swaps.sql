-- =============================================================================
-- 20261213110000_rental_mileage_and_vehicle_swaps.sql
--
-- Workstream 8: Rental Type (Daily / Weekly / Monthly), Agency Mileage
--               Defaults, Editable Allowed KM, and Excess KM Charge Kind.
-- Workstream 9: Mid-Rental Replacement Vehicle (`rental_vehicle_assignments`)
--               under the same rental agreement with combined KM calculation.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Charge kind & rate plan enums
-- -----------------------------------------------------------------------------

alter type public.rental_charge_kind add value if not exists 'excess_mileage';

do $$
begin
  if not exists (
    select 1 from pg_type where typname = 'rental_rate_plan' and typnamespace = 'public'::regnamespace
  ) then
    create type public.rental_rate_plan as enum ('daily', 'weekly', 'monthly');
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 2. Agency mileage defaults & rental rate plan
-- -----------------------------------------------------------------------------

alter table public.organization_settings
  add column if not exists default_daily_km_limit integer not null default 200
    check (default_daily_km_limit between 0 and 100000),
  add column if not exists default_monthly_km_limit integer not null default 4000
    check (default_monthly_km_limit between 0 and 1000000),
  add column if not exists default_monthly_km_days integer not null default 30
    check (default_monthly_km_days between 1 and 31),
  add column if not exists default_excess_km_rate_minor bigint not null default 0
    check (default_excess_km_rate_minor >= 0);

alter table public.rentals
  add column if not exists rate_plan public.rental_rate_plan not null default 'daily';

-- Replace the single-car odometer check constraint with a swap-aware trigger:
-- when a rental has multiple vehicles, each leg enforces `odometer_in >= odometer_out`
-- on `rental_vehicle_assignments`, while the final car may have a lower odometer
-- than the initial car.
alter table public.rentals
  drop constraint if exists rentals_odometer_progression;

create or replace function app.guard_rental_odometer_progression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.return_odometer is not null
     and new.pickup_odometer is not null
     and new.return_odometer < new.pickup_odometer
     and not exists (
       select 1
       from public.rental_vehicle_assignments a
       where a.rental_id = new.id
         and a.sequence_no > 1
     ) then
    raise exception
      'The return reading (%) is below the reading at hand-over (%).',
      new.return_odometer, new.pickup_odometer
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function app.guard_rental_odometer_progression() from public, anon;

drop trigger if exists rentals_guard_odometer_progression on public.rentals;
create trigger rentals_guard_odometer_progression
  before insert or update of pickup_odometer, return_odometer
  on public.rentals
  for each row execute function app.guard_rental_odometer_progression();

-- -----------------------------------------------------------------------------
-- 3. Mid-rental vehicle assignments (same agreement across vehicle swaps)
-- -----------------------------------------------------------------------------

create table if not exists public.rental_vehicle_assignments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rental_id       uuid not null,
  vehicle_id      uuid not null,
  sequence_no     integer not null check (sequence_no >= 1),
  started_at      timestamptz not null,
  ended_at        timestamptz,
  odometer_out    integer not null check (odometer_out >= 0),
  odometer_in     integer check (odometer_in is null or odometer_in >= odometer_out),
  fuel_out        smallint check (fuel_out is null or (fuel_out >= 0 and fuel_out <= 100)),
  fuel_in         smallint check (fuel_in is null or (fuel_in >= 0 and fuel_in <= 100)),
  swap_reason     text not null default 'initial'
    check (swap_reason in ('initial', 'maintenance', 'accident', 'customer_request', 'other')),
  notes           text check (notes is null or char_length(notes) <= 1000),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),

  constraint rental_vehicle_assignments_rental_fkey
    foreign key (rental_id, organization_id)
    references public.rentals (id, organization_id)
    on delete cascade,
  constraint rental_vehicle_assignments_vehicle_fkey
    foreign key (vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete restrict,
  constraint rental_vehicle_assignments_dates_valid
    check (ended_at is null or ended_at >= started_at)
);

comment on table public.rental_vehicle_assignments is
  'Ordered vehicle segments on a rental contract so mid-rental replacement vehicles preserve full handover odometers and combined driven KM.';

create unique index if not exists rental_vehicle_assignments_seq_idx
  on public.rental_vehicle_assignments (rental_id, sequence_no);

create unique index if not exists rental_vehicle_assignments_open_idx
  on public.rental_vehicle_assignments (rental_id)
  where ended_at is null;

create index if not exists rental_vehicle_assignments_org_vehicle_idx
  on public.rental_vehicle_assignments (organization_id, vehicle_id, started_at desc);

alter table public.rental_vehicle_assignments enable row level security;

drop policy if exists rental_vehicle_assignments_select on public.rental_vehicle_assignments;
create policy rental_vehicle_assignments_select on public.rental_vehicle_assignments
  for select to authenticated
  using (app.has_permission(organization_id, 'rentals.view'));

drop policy if exists rental_vehicle_assignments_insert on public.rental_vehicle_assignments;
create policy rental_vehicle_assignments_insert on public.rental_vehicle_assignments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_vehicle_assignments_update on public.rental_vehicle_assignments;
create policy rental_vehicle_assignments_update on public.rental_vehicle_assignments
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

revoke all on table public.rental_vehicle_assignments from public, anon;
grant select, insert, update on table public.rental_vehicle_assignments to authenticated;

-- Backfill initial segments for any existing active/completed rentals already picked up.
insert into public.rental_vehicle_assignments (
  organization_id, rental_id, vehicle_id, sequence_no, started_at, ended_at,
  odometer_out, odometer_in, fuel_out, fuel_in, swap_reason, created_by
)
select
  r.organization_id,
  r.id,
  r.vehicle_id,
  1,
  r.picked_up_at,
  r.returned_at,
  coalesce(r.pickup_odometer, 0),
  r.return_odometer,
  r.pickup_fuel_percent,
  r.return_fuel_percent,
  'initial',
  r.pickup_recorded_by
from public.rentals r
where r.picked_up_at is not null
  and r.pickup_odometer is not null
  and not exists (
    select 1 from public.rental_vehicle_assignments a where a.rental_id = r.id
  );

-- -----------------------------------------------------------------------------
-- 4. Helper for updating vehicle odometer/maintenance status from rental RPCs
-- -----------------------------------------------------------------------------

create or replace function app.sync_vehicle_from_rental(
  p_organization_id  uuid,
  p_vehicle_id       uuid,
  p_odometer         integer,
  p_mark_maintenance boolean default false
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
         status = case
           when p_mark_maintenance then 'maintenance'::public.vehicle_status
           else status
         end
   where id = p_vehicle_id
     and organization_id = p_organization_id;
end;
$$;

revoke all on function app.sync_vehicle_from_rental(uuid, uuid, integer, boolean) from public, anon;
grant execute on function app.sync_vehicle_from_rental(uuid, uuid, integer, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Update `rental_create` to persist rate_plan, kms_allowed, excess_km_rate_minor
-- -----------------------------------------------------------------------------

drop function if exists public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint
);

create or replace function public.rental_create(
  p_organization_id             uuid,
  p_vehicle_id                  uuid,
  p_customer_id                 uuid,
  p_primary_driver_id           uuid,
  p_additional_driver_ids       uuid[],
  p_starts_at                   timestamptz,
  p_ends_at                     timestamptz,
  p_pickup_location             text,
  p_return_location             text,
  p_currency                    public.currency_code,
  p_daily_rate_minor            bigint,
  p_billable_days               integer,
  p_deposit_minor               bigint,
  p_tax_rate_bps                integer,
  p_tax_label                   text,
  p_notes                       text,
  p_lines                       jsonb,
  p_confirm                     boolean default false,
  p_assigned_driver_id          uuid default null,
  p_assigned_driver_daily_minor bigint default 0,
  p_rate_plan                   public.rental_rate_plan default 'daily',
  p_kms_allowed                 integer default null,
  p_excess_km_rate_minor        bigint default 0
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental          public.rentals;
  v_extra_driver    uuid;
  v_line            jsonb;
  v_idx             integer := 0;
  v_primary_driver  uuid := coalesce(p_primary_driver_id, p_customer_id);
begin
  if p_kms_allowed is not null and p_kms_allowed < 0 then
    raise exception 'Allowed distance cannot be negative.' using errcode = '22023';
  end if;
  if coalesce(p_excess_km_rate_minor, 0) < 0 then
    raise exception 'Excess km rate cannot be negative.' using errcode = '22023';
  end if;

  insert into public.rentals (
    organization_id, vehicle_id, customer_id, starts_at, ends_at,
    pickup_location, return_location, currency, daily_rate_minor,
    billable_days, deposit_minor, tax_rate_bps, tax_label, notes, status,
    assigned_driver_id, assigned_driver_daily_minor,
    rate_plan, kms_allowed, excess_km_rate_minor
  )
  values (
    p_organization_id, p_vehicle_id, p_customer_id, p_starts_at, p_ends_at,
    p_pickup_location, p_return_location, p_currency, p_daily_rate_minor,
    p_billable_days, p_deposit_minor, p_tax_rate_bps, p_tax_label, p_notes, 'draft',
    p_assigned_driver_id, coalesce(p_assigned_driver_daily_minor, 0),
    coalesce(p_rate_plan, 'daily'), p_kms_allowed, coalesce(p_excess_km_rate_minor, 0)
  )
  returning * into v_rental;

  insert into public.rental_drivers (organization_id, rental_id, customer_id, driver_role)
  values (p_organization_id, v_rental.id, v_primary_driver, 'primary');

  if p_additional_driver_ids is not null then
    foreach v_extra_driver in array p_additional_driver_ids loop
      if v_extra_driver is not null and v_extra_driver <> v_primary_driver then
        insert into public.rental_drivers (organization_id, rental_id, customer_id, driver_role)
        values (p_organization_id, v_rental.id, v_extra_driver, 'additional');
      end if;
    end loop;
  end if;

  if p_lines is not null and jsonb_typeof(p_lines) = 'array' then
    for v_line in select value from jsonb_array_elements(p_lines) loop
      insert into public.rental_line_items (
        organization_id, rental_id, kind, description, quantity,
        unit_amount_minor, amount_minor, is_taxable, sort_order
      )
      values (
        p_organization_id,
        v_rental.id,
        (v_line ->> 'kind')::public.rental_charge_kind,
        v_line ->> 'description',
        (v_line ->> 'quantity')::numeric,
        (v_line ->> 'unit_amount_minor')::bigint,
        (v_line ->> 'amount_minor')::bigint,
        coalesce((v_line ->> 'is_taxable')::boolean, true),
        coalesce((v_line ->> 'sort_order')::integer, v_idx)
      );
      v_idx := v_idx + 1;
    end loop;
  end if;

  if coalesce(p_confirm, false) then
    return public.rental_confirm(v_rental.id);
  end if;

  select * into v_rental from public.rentals where id = v_rental.id;
  return v_rental;
end;
$$;

revoke all on function public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint
) from public, anon;
grant execute on function public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint
) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Update `rental_check_out`, `rental_check_in`, and add `rental_swap_vehicle`
-- -----------------------------------------------------------------------------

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

  perform app.sync_vehicle_from_rental(v_rental.organization_id, v_rental.vehicle_id, p_odometer, false);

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

-- -----------------------------------------------------------------------------
-- 7. Update `rental_board` & `rental_issue_contract` for rate_plan, legs & combined KM
-- -----------------------------------------------------------------------------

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
  coalesce(km_totals.leg_count, 0)::integer as vehicle_leg_count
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

create or replace function public.rental_issue_contract(
  p_rental_id uuid,
  p_reason text default null
)
returns public.rental_contracts
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental          public.rentals;
  v_organization    public.organizations;
  v_settings        public.organization_settings;
  v_vehicle         public.vehicles;
  v_customer        public.customers;
  v_version         integer;
  v_contract        public.rental_contracts;
  v_snapshot        jsonb;
  v_last_payment    record;
  v_refunded        bigint;
  v_assignments     jsonb;
  v_total_driven_km integer;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status = 'draft' then
    raise exception 'Confirm the reservation before issuing a contract.' using errcode = '23514';
  end if;
  if v_rental.status = 'cancelled' then
    raise exception 'A cancelled reservation has no contract to issue.' using errcode = '23514';
  end if;

  select * into v_organization from public.organizations where id = v_rental.organization_id;
  select * into v_settings from public.organization_settings where organization_id = v_rental.organization_id;
  select * into v_vehicle from public.vehicles where id = v_rental.vehicle_id;
  select * into v_customer from public.customers where id = v_rental.customer_id;

  select p.method, p.receipt_number, p.reference, p.paid_at
    into v_last_payment
  from public.payments p
  where p.rental_id = p_rental_id
    and p.voided_at is null
    and p.direction = 'inbound'
  order by p.paid_at desc, p.created_at desc
  limit 1;

  select coalesce(sum(p.amount_minor), 0)::bigint
    into v_refunded
  from public.payments p
  where p.rental_id = p_rental_id
    and p.voided_at is null
    and p.direction = 'outbound';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sequence_no', a.sequence_no,
        'vehicle_id', a.vehicle_id,
        'make', av.make,
        'model', av.model,
        'model_year', av.model_year,
        'registration_plate', av.registration_plate,
        'started_at', a.started_at,
        'ended_at', a.ended_at,
        'odometer_out', a.odometer_out,
        'odometer_in', a.odometer_in,
        'driven_km', case when a.odometer_in is not null then greatest(0, a.odometer_in - a.odometer_out) else null end,
        'swap_reason', a.swap_reason,
        'notes', a.notes
      ) order by a.sequence_no
    ),
    '[]'::jsonb
  )
    into v_assignments
  from public.rental_vehicle_assignments a
  join public.vehicles av on av.id = a.vehicle_id
  where a.rental_id = p_rental_id;

  select
    case
      when bool_or(a.odometer_in is not null)
        then sum(greatest(0, coalesce(a.odometer_in, a.odometer_out) - a.odometer_out))::integer
      else null
    end
    into v_total_driven_km
  from public.rental_vehicle_assignments a
  where a.rental_id = p_rental_id;

  if v_total_driven_km is null
     and v_rental.pickup_odometer is not null
     and v_rental.return_odometer is not null then
    v_total_driven_km := greatest(0, v_rental.return_odometer - v_rental.pickup_odometer);
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.rental_contracts where rental_id = p_rental_id;

  v_snapshot := jsonb_build_object(
    'issued_at', now(),
    'version', v_version,
    'contract_number', v_rental.reference,

    'agency', jsonb_build_object(
      'name', v_organization.name,
      'name_ar', v_organization.name_ar,
      'legal_name', v_organization.legal_name,
      'tax_identifier', v_organization.tax_identifier,
      'commercial_registration_no', v_organization.commercial_registration_no,
      'email', v_organization.email,
      'phone', v_organization.phone,
      'website', v_organization.website,
      'address_line1', v_organization.address_line1,
      'address_line2', v_organization.address_line2,
      'address_ar', v_organization.address_ar,
      'city', v_organization.city,
      'region', v_organization.region,
      'postal_code', v_organization.postal_code,
      'country_code', v_organization.country_code,
      'logo_path', v_organization.logo_path,
      'time_zone', v_organization.time_zone,
      'locale', v_organization.locale,
      'agreement_template', coalesce(v_settings.agreement_template, 'standard'),
      'bilingual_agreement_enabled', app.agency_has_feature(v_rental.organization_id, 'bilingual_arabic_agreement')
    ),

    'vehicle', jsonb_build_object(
      'id', v_vehicle.id,
      'make', v_vehicle.make,
      'model', v_vehicle.model,
      'model_year', v_vehicle.model_year,
      'registration_plate', v_vehicle.registration_plate,
      'vin', v_vehicle.vin,
      'color', v_vehicle.color,
      'fuel_type', v_vehicle.fuel_type,
      'transmission', v_vehicle.transmission,
      'seats', v_vehicle.seats
    ),

    'vehicle_assignments', v_assignments,

    'renter', jsonb_build_object(
      'id', v_customer.id,
      'display_name', v_customer.display_name,
      'name_ar', v_customer.name_ar,
      'customer_type', v_customer.customer_type,
      'email', v_customer.email,
      'phone', v_customer.phone,
      'date_of_birth', v_customer.date_of_birth,
      'nationality_country_code', v_customer.nationality_country_code,
      'address_line1', v_customer.address_line1,
      'address_line2', v_customer.address_line2,
      'city', v_customer.city,
      'region', v_customer.region,
      'postal_code', v_customer.postal_code,
      'country_code', v_customer.country_code,
      'identity_documents', coalesce((
        select jsonb_agg(jsonb_build_object(
          'document_type', d.document_type,
          'document_number', d.document_number,
          'issuing_country', d.issuing_country,
          'issued_on', d.issued_on,
          'expires_on', d.expires_on
        ) order by d.document_type)
        from public.customer_documents d
        where d.customer_id = v_customer.id
          and d.document_type <> 'driver_license'
      ), '[]'::jsonb)
    ),

    'drivers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'customer_id', c.id,
        'display_name', c.display_name,
        'name_ar', c.name_ar,
        'nationality_country_code', c.nationality_country_code,
        'role', rd.driver_role,
        'license_number', coalesce(rd.license_number, licence.document_number),
        'license_country', coalesce(rd.license_country, licence.issuing_country),
        'license_issued_on', licence.issued_on,
        'license_expires_on', coalesce(rd.license_expires_on, licence.expires_on),
        'license_classes', licence.license_classes
      ) order by rd.driver_role, c.display_name)
      from public.rental_drivers rd
      join public.customers c on c.id = rd.customer_id
      left join lateral (
        select d.document_number, d.issuing_country, d.issued_on, d.expires_on, d.license_classes
        from public.customer_documents d
        where d.customer_id = c.id and d.document_type = 'driver_license'
        order by d.expires_on desc nulls last
        limit 1
      ) licence on true
      where rd.rental_id = p_rental_id
    ), '[]'::jsonb),

    'rental', jsonb_build_object(
      'starts_at', v_rental.starts_at,
      'ends_at', v_rental.ends_at,
      'original_ends_at', v_rental.original_ends_at,
      'pickup_location', v_rental.pickup_location,
      'return_location', v_rental.return_location,
      'billable_days', v_rental.billable_days,
      'daily_rate_minor', v_rental.daily_rate_minor,
      'rate_plan', v_rental.rate_plan,
      'kms_allowed', v_rental.kms_allowed,
      'excess_km_rate_minor', v_rental.excess_km_rate_minor,
      'cdw_accepted', v_rental.cdw_accepted,
      'pai_accepted', v_rental.pai_accepted,
      'documents_deposited', v_rental.documents_deposited,
      'documents_deposited_expiry', v_rental.documents_deposited_expiry,
      'delivered_by', v_rental.delivered_by,
      'collected_by', v_rental.collected_by,
      'notes', v_rental.notes
    ),

    'pricing', jsonb_build_object(
      'currency', v_rental.currency,
      'subtotal_minor', v_rental.subtotal_minor,
      'discount_minor', v_rental.discount_minor,
      'tax_minor', v_rental.tax_minor,
      'tax_rate_bps', v_rental.tax_rate_bps,
      'tax_label', v_rental.tax_label,
      'total_minor', v_rental.total_minor,
      'deposit_minor', v_rental.deposit_minor,
      'amount_paid_minor', v_rental.amount_paid_minor,
      'balance_due_minor', v_rental.balance_due_minor,
      'refunded_minor', coalesce(v_refunded, 0),
      'last_payment_method', v_last_payment.method,
      'last_payment_receipt_number', v_last_payment.receipt_number,
      'last_payment_reference', v_last_payment.reference,
      'last_payment_paid_at', v_last_payment.paid_at,
      'line_items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'kind', l.kind,
          'description', l.description,
          'quantity', l.quantity,
          'unit_amount_minor', l.unit_amount_minor,
          'amount_minor', l.amount_minor,
          'is_taxable', l.is_taxable
        ) order by l.sort_order, l.created_at)
        from public.rental_line_items l
        where l.rental_id = p_rental_id
      ), '[]'::jsonb)
    ),

    'handover', jsonb_build_object(
      'picked_up_at', v_rental.picked_up_at,
      'pickup_odometer', v_rental.pickup_odometer,
      'pickup_fuel_percent', v_rental.pickup_fuel_percent,
      'pickup_condition_notes', v_rental.pickup_condition_notes,
      'returned_at', v_rental.returned_at,
      'return_odometer', v_rental.return_odometer,
      'return_fuel_percent', v_rental.return_fuel_percent,
      'return_condition_notes', v_rental.return_condition_notes,
      'total_driven_km', v_total_driven_km
    ),

    'terms', jsonb_build_object(
      'version', coalesce(v_settings.terms_version, 1),
      'contract_terms', v_settings.contract_terms,
      'contract_terms_ar', v_settings.contract_terms_ar,
      'accident_excess_minor', coalesce(v_settings.contract_accident_excess_minor, 150000),
      'fuel_policy', v_settings.fuel_policy,
      'mileage_policy', v_settings.mileage_policy,
      'late_return_policy', v_settings.late_return_policy,
      'damage_policy', v_settings.damage_policy,
      'deposit_policy', v_settings.deposit_policy,
      'footer', v_settings.contract_footer
    ),

    'units', jsonb_build_object(
      'distance', coalesce(v_settings.distance_unit, 'km'),
      'volume', coalesce(v_settings.volume_unit, 'litre')
    ),

    'reissue_reason', nullif(btrim(p_reason), '')
  );

  update public.rental_contracts
     set status = 'superseded',
         superseded_at = now(),
         supersede_reason = coalesce(p_reason, 'Replaced by a later version')
   where rental_id = p_rental_id
     and status in ('issued', 'signed');

  insert into public.rental_contracts (
    organization_id, rental_id, version, contract_number, snapshot, terms_version, issued_by
  )
  values (
    v_rental.organization_id, p_rental_id, v_version, v_rental.reference, v_snapshot,
    coalesce(v_settings.terms_version, 1), (select auth.uid())
  )
  returning * into v_contract;

  return v_contract;
end;
$$;
