-- =============================================================================
-- 20261209010000_rental_assigned_drivers.sql
--
-- Supports assigning agency staff/chauffeur drivers (`public.drivers`) directly
-- on rental contracts with database-level double-booking prevention and daily
-- driver charge line-item billing.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Charge kind vocabulary for agency driver daily fees
-- -----------------------------------------------------------------------------

alter type public.rental_charge_kind add value if not exists 'driver_charge';

-- -----------------------------------------------------------------------------
-- 2. Assigned agency driver columns & exclusion constraint on rentals
-- -----------------------------------------------------------------------------

alter table public.rentals
  add column if not exists assigned_driver_id uuid,
  add column if not exists assigned_driver_daily_minor bigint not null default 0;

alter table public.rentals
  drop constraint if exists rentals_assigned_driver_daily_nonneg;
alter table public.rentals
  add constraint rentals_assigned_driver_daily_nonneg
  check (assigned_driver_daily_minor >= 0);

alter table public.rentals
  drop constraint if exists rentals_assigned_driver_fkey;
alter table public.rentals
  add constraint rentals_assigned_driver_fkey
  foreign key (assigned_driver_id, organization_id)
  references public.drivers (id, organization_id)
  on delete set null (assigned_driver_id);

create index if not exists rentals_assigned_driver_idx
  on public.rentals (assigned_driver_id, starts_at, ends_at)
  where assigned_driver_id is not null;

-- Prevent assigning the same agency driver to two overlapping reserved/active contracts.
alter table public.rentals
  drop constraint if exists rentals_no_driver_overlap;
alter table public.rentals
  add constraint rentals_no_driver_overlap exclude using gist (
    assigned_driver_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (assigned_driver_id is not null and status in ('reserved', 'active'));

comment on constraint rentals_no_driver_overlap on public.rentals is
  'Prevents double-booking an agency driver across reserved/active contracts.';

-- -----------------------------------------------------------------------------
-- 3. Update rental_confirm to enforce driver active-trip overlap & status
-- -----------------------------------------------------------------------------

create or replace function public.rental_confirm(p_rental_id uuid)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental        public.rentals;
  v_conflict      text;
  v_driver_status public.driver_status;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status <> 'draft' then
    raise exception 'Only a draft can be confirmed.' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.rental_drivers d
    where d.rental_id = p_rental_id and d.driver_role = 'primary'
  ) then
    raise exception 'Name the primary driver before confirming this reservation.'
      using errcode = '23514';
  end if;

  select r.reference into v_conflict
  from public.rentals r
  where r.vehicle_id = v_rental.vehicle_id
    and r.id <> v_rental.id
    and r.status = 'active'
    and r.returned_at is null
    and tstzrange(
      least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)),
      greatest(r.ends_at, now()),
      '[)'
    ) && tstzrange(v_rental.starts_at, v_rental.ends_at, '[)')
  order by r.starts_at
  limit 1;

  if v_conflict is not null then
    raise exception
      'This vehicle is currently checked out on % and cannot be booked during that period.',
      v_conflict
      using errcode = '23P01';
  end if;

  if v_rental.assigned_driver_id is not null then
    select d.status into v_driver_status
    from public.drivers d
    where d.id = v_rental.assigned_driver_id;

    if v_driver_status = 'suspended' then
      raise exception 'This driver is currently suspended and cannot be assigned.'
        using errcode = '23514';
    end if;

    select r.reference into v_conflict
    from public.rentals r
    where r.assigned_driver_id = v_rental.assigned_driver_id
      and r.id <> v_rental.id
      and r.status = 'active'
      and r.returned_at is null
      and tstzrange(
        least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)),
        greatest(r.ends_at, now()),
        '[)'
      ) && tstzrange(v_rental.starts_at, v_rental.ends_at, '[)')
    order by r.starts_at
    limit 1;

    if v_conflict is not null then
      raise exception
        'This driver is currently on active trip % and cannot be booked during that period.',
        v_conflict
        using errcode = '23P01';
    end if;
  end if;

  update public.rentals
     set status = 'reserved',
         confirmed_at = now(),
         original_ends_at = coalesce(original_ends_at, ends_at)
   where id = p_rental_id
  returning * into v_rental;

  return v_rental;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Update rental_create to persist assigned_driver_id & daily rate
-- -----------------------------------------------------------------------------

drop function if exists public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean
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
  p_assigned_driver_daily_minor bigint default 0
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
  insert into public.rentals (
    organization_id, vehicle_id, customer_id, starts_at, ends_at,
    pickup_location, return_location, currency, daily_rate_minor,
    billable_days, deposit_minor, tax_rate_bps, tax_label, notes, status,
    assigned_driver_id, assigned_driver_daily_minor
  )
  values (
    p_organization_id, p_vehicle_id, p_customer_id, p_starts_at, p_ends_at,
    p_pickup_location, p_return_location, p_currency, p_daily_rate_minor,
    p_billable_days, p_deposit_minor, p_tax_rate_bps, p_tax_label, p_notes, 'draft',
    p_assigned_driver_id, coalesce(p_assigned_driver_daily_minor, 0)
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
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint
) from public, anon;
grant execute on function public.rental_create(
  uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text,
  public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean, uuid, bigint
) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Driver conflicts query for booking picker
-- -----------------------------------------------------------------------------

create or replace function public.driver_conflicts_between(
  p_organization_id   uuid,
  p_from              timestamptz,
  p_to                timestamptz,
  p_exclude_rental_id uuid default null
)
returns table (
  driver_id              uuid,
  rental_id              uuid,
  reference              text,
  vehicle_plate          text,
  starts_at              timestamptz,
  ends_at                timestamptz
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  if p_to <= p_from then
    raise exception 'The period must end after it starts.' using errcode = '22023';
  end if;

  return query
  select
    r.assigned_driver_id as driver_id,
    r.id as rental_id,
    r.reference,
    v.registration_plate as vehicle_plate,
    least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)) as starts_at,
    case
      when r.status = 'active' and r.returned_at is null then greatest(r.ends_at, now())
      else r.ends_at
    end as ends_at
  from public.rentals r
  left join public.vehicles v on v.id = r.vehicle_id
  where r.organization_id = p_organization_id
    and r.assigned_driver_id is not null
    and r.status in ('reserved', 'active')
    and (p_exclude_rental_id is null or r.id <> p_exclude_rental_id)
    and tstzrange(
      least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)),
      case
        when r.status = 'active' and r.returned_at is null then greatest(r.ends_at, now())
        else r.ends_at
      end,
      '[)'
    ) && tstzrange(p_from, p_to, '[)')
  order by least(r.starts_at, coalesce(r.picked_up_at, r.starts_at));
end;
$$;

revoke all on function public.driver_conflicts_between(uuid, timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.driver_conflicts_between(uuid, timestamptz, timestamptz, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Expose assigned driver fields on rental_board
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
  r.assigned_driver_daily_minor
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
) contract on true;
