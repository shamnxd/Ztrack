-- =============================================================================
-- Add optional monthly_rate_minor on vehicles and rentals so monthly rentals
-- can be priced directly at the vehicle's monthly rate without daily rounding.
-- =============================================================================

alter table public.vehicles
  add column if not exists monthly_rate_minor bigint null
    check (monthly_rate_minor is null or monthly_rate_minor >= 0);

alter table public.rentals
  add column if not exists monthly_rate_minor bigint null
    check (monthly_rate_minor is null or monthly_rate_minor >= 0);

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
  v.monthly_rate_minor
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

drop function if exists public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint, integer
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
  p_return_grace_minutes        integer default null,
  p_monthly_rate_minor          bigint default null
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
  if p_monthly_rate_minor is not null and p_monthly_rate_minor < 0 then
    raise exception 'Monthly rate cannot be negative.' using errcode = '22023';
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
    monthly_rate_minor,
    billable_days, deposit_minor, tax_rate_bps, tax_label, notes, status,
    assigned_driver_id, assigned_driver_daily_minor,
    rate_plan, kms_allowed, excess_km_rate_minor, return_grace_minutes
  )
  values (
    p_organization_id, p_vehicle_id, p_customer_id, p_starts_at, p_ends_at,
    p_pickup_location, p_return_location, p_currency, p_daily_rate_minor,
    p_monthly_rate_minor,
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
  public.rental_rate_plan, integer, bigint, integer, bigint
) from public, anon;
grant execute on function public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint,
  public.rental_rate_plan, integer, bigint, integer, bigint
) to authenticated;
