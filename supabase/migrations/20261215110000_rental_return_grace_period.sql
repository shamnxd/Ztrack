-- =============================================================================
-- 20261215110000_rental_return_grace_period.sql
--
-- Return grace period for rental billing and late-return detection:
--   * `organization_settings.return_grace_minutes` stores the agency default
--     grace window (0..1440 minutes, default 0 = immediate next day).
--   * `rentals.return_grace_minutes` captures the grace period on each rental
--     (inheriting the agency default when omitted, and editable per rental).
--   * `public.rental_billable_days(starts_at, ends_at, grace_minutes)` subtracts
--     the grace window before rounding up started 24-hour days (minimum 1).
--   * `public.rental_create` & `public.rental_reschedule` apply the grace period
--     consistently with the frontend quote and check-in screens.
-- =============================================================================

set search_path = public, extensions, pg_temp;

alter table public.organization_settings
  add column if not exists return_grace_minutes integer not null default 0
    check (return_grace_minutes between 0 and 1440);

alter table public.rentals
  add column if not exists return_grace_minutes integer not null default 0
    check (return_grace_minutes between 0 and 1440);

create or replace function public.rental_billable_days(
  p_starts_at     timestamptz,
  p_ends_at       timestamptz,
  p_grace_minutes integer
)
returns integer
language sql
immutable
parallel safe
as $$
  select greatest(
    1,
    ceil(
      greatest(
        0.0,
        extract(epoch from (p_ends_at - p_starts_at)) - (greatest(0, coalesce(p_grace_minutes, 0)) * 60.0)
      ) / 86400.0
    )::integer
  );
$$;

comment on function public.rental_billable_days(timestamptz, timestamptz, integer) is
  'Chargeable days for a period with return grace period applied: elapsed seconds minus grace seconds divided into 24-hour days, rounded up, minimum one.';

revoke all on function public.rental_billable_days(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.rental_billable_days(timestamptz, timestamptz, integer) to authenticated;

drop function if exists public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint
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
  p_excess_km_rate_minor        bigint default 0,
  p_return_grace_minutes        integer default null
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
  v_grace_minutes   integer;
begin
  if p_kms_allowed is not null and p_kms_allowed < 0 then
    raise exception 'Allowed distance cannot be negative.' using errcode = '22023';
  end if;
  if coalesce(p_excess_km_rate_minor, 0) < 0 then
    raise exception 'Excess km rate cannot be negative.' using errcode = '22023';
  end if;

  if p_return_grace_minutes is null then
    select coalesce(s.return_grace_minutes, 0)
      into v_grace_minutes
    from public.organization_settings s
    where s.organization_id = p_organization_id;
    v_grace_minutes := coalesce(v_grace_minutes, 0);
  else
    if p_return_grace_minutes < 0 or p_return_grace_minutes > 1440 then
      raise exception 'Return grace period must be between 0 and 1440 minutes.' using errcode = '22023';
    end if;
    v_grace_minutes := p_return_grace_minutes;
  end if;

  insert into public.rentals (
    organization_id, vehicle_id, customer_id, starts_at, ends_at,
    pickup_location, return_location, currency, daily_rate_minor,
    billable_days, deposit_minor, tax_rate_bps, tax_label, notes, status,
    assigned_driver_id, assigned_driver_daily_minor,
    rate_plan, kms_allowed, excess_km_rate_minor, return_grace_minutes
  )
  values (
    p_organization_id, p_vehicle_id, p_customer_id, p_starts_at, p_ends_at,
    p_pickup_location, p_return_location, p_currency, p_daily_rate_minor,
    p_billable_days, p_deposit_minor, p_tax_rate_bps, p_tax_label, p_notes, 'draft',
    p_assigned_driver_id, coalesce(p_assigned_driver_daily_minor, 0),
    coalesce(p_rate_plan, 'daily'), p_kms_allowed, coalesce(p_excess_km_rate_minor, 0),
    v_grace_minutes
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
  public.rental_rate_plan, integer, bigint, integer
) from public, anon;
grant execute on function public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint, integer
) to authenticated;

create or replace function public.rental_reschedule(
  p_rental_id      uuid,
  p_starts_at      timestamptz,
  p_ends_at        timestamptz,
  p_vehicle_id     uuid default null,
  p_amend_contract boolean default false
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental   public.rentals;
  v_vehicle  public.vehicles;
  v_target   uuid;
  v_contract public.rental_contracts;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if v_rental.status not in ('draft', 'reserved') then
    raise exception
      'Only a draft or a confirmed reservation can be rescheduled. Extend or return this rental instead.'
      using errcode = '23514';
  end if;

  if p_starts_at is null or p_ends_at is null then
    raise exception 'A rental needs both a collection and a return time.' using errcode = '22004';
  end if;

  if p_ends_at <= p_starts_at then
    raise exception 'The return must be after the collection.' using errcode = '23514';
  end if;

  v_target := coalesce(p_vehicle_id, v_rental.vehicle_id);

  if v_target <> v_rental.vehicle_id then
    select * into v_vehicle from public.vehicles where id = v_target;

    if v_vehicle.id is null or v_vehicle.organization_id <> v_rental.organization_id then
      raise exception 'Vehicle not found.' using errcode = 'P0002';
    end if;
    if v_vehicle.archived_at is not null then
      raise exception 'That vehicle has been retired from the fleet.' using errcode = '23514';
    end if;
    if v_vehicle.status <> 'available' then
      raise exception 'That vehicle is not in service.' using errcode = '23514';
    end if;
  end if;

  select * into v_contract
  from public.rental_contracts
  where rental_id = p_rental_id and status in ('issued', 'signed')
  order by version desc
  limit 1;

  if v_contract.id is not null and not p_amend_contract then
    raise exception
      'Contract % states this booking. Rescheduling it requires issuing a new version.',
      v_contract.contract_number
      using errcode = '23514';
  end if;

  update public.rentals
     set starts_at = p_starts_at,
         ends_at = p_ends_at,
         vehicle_id = v_target,
         original_ends_at = p_ends_at,
         billable_days = public.rental_billable_days(
           p_starts_at,
           p_ends_at,
           coalesce(v_rental.return_grace_minutes, 0)
         )
   where id = p_rental_id
  returning * into v_rental;

  if v_contract.id is not null then
    perform public.rental_issue_contract(p_rental_id, 'Rescheduled');
  end if;

  return v_rental;
end;
$$;

revoke all on function public.rental_reschedule(uuid, timestamptz, timestamptz, uuid, boolean)
  from public, anon;
grant execute on function public.rental_reschedule(uuid, timestamptz, timestamptz, uuid, boolean)
  to authenticated;
