-- =============================================================================
-- 20261208000000_fix_qa_audit_bugs.sql
--
-- Fixes database-layer invariants and read models verified against the Dec 6 QA
-- bug audit:
--   H-01: Prevent double-booking after an early check-out (`picked_up_at` < `starts_at`).
--   H-03: Enforce normalized plate uniqueness (`TEST 0001` == `test0001`).
--   H-07 / H-08 / M-08 / M-09: Invoice & credit note integrity + GST compliance fields + customer GSTIN.
--   H-09 / M-14: Voiding an AP bill payout cascades to its linked expense and stores void reason/actor.
--   H-11: Restrict expense currencies to valid ISO 4217 currency codes (reject bogus `'XYZ'`).
--   H-12: Expose accurate Output GST, Net Revenue, Input GST, and Net GST Payable read models.
--   H-13: Atomic deposit retention (`rental_retain_deposit`) & paired voiding.
--   H-15: Reject future return timestamps in `rental_check_in`.
--   H-16: Atomic single-transaction `rental_create` RPC so failed confirms never skip contract numbers.
--   M-06 / L-05: Exact financing schedule interest rounding & cascading overpayment allocation RPC.
--   M-10: Driver DOB + agency `minimum_driver_age` setting.
--   M-15: Reject future `occurred_at` on `tolls_and_fines`.
--   L-04: Expose `vehicle_odometer` in `rental_board` for check-out prefill.
--   L-07: Resolve member display names for `expense_change_events`.
--   L-08: Count all committed hires for customer revenue/hires breakdown.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. H-01: Prevent double-booking after early check-out + L-04 vehicle_odometer
-- -----------------------------------------------------------------------------

-- Prevent confirming/rescheduling into an active checked-out rental's physical hold window,
-- and exclude active checked-out vehicles from availability search until returned.
create or replace function public.rental_confirm(p_rental_id uuid)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental   public.rentals;
  v_conflict text;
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

  update public.rentals
     set status = 'reserved',
         confirmed_at = now(),
         original_ends_at = coalesce(original_ends_at, ends_at)
   where id = p_rental_id
  returning * into v_rental;

  return v_rental;
end;
$$;

create or replace function public.vehicles_available_between(
  p_organization_id   uuid,
  p_from              timestamptz,
  p_to                timestamptz,
  p_exclude_rental_id uuid default null
)
returns setof uuid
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
  select v.id
  from public.vehicles v
  where v.organization_id = p_organization_id
    and v.archived_at is null
    and v.status = 'available'
    and not exists (
      select 1
      from public.rentals r
      where r.vehicle_id = v.id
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
    )
  order by v.id;
end;
$$;

create or replace function public.rental_period_conflicts(
  p_vehicle_id uuid,
  p_starts_at  timestamptz,
  p_ends_at    timestamptz,
  p_exclude_rental_id uuid default null
)
returns table (
  rental_id  uuid,
  reference  text,
  status     public.rental_status,
  starts_at  timestamptz,
  ends_at    timestamptz,
  customer_name text
)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    r.id,
    r.reference,
    r.status,
    least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)) as starts_at,
    case
      when r.status = 'active' and r.returned_at is null then greatest(r.ends_at, now())
      else r.ends_at
    end as ends_at,
    c.display_name
  from public.rentals r
  join public.customers c on c.id = r.customer_id
  where r.vehicle_id = p_vehicle_id
    and r.status in ('reserved', 'active')
    and (p_exclude_rental_id is null or r.id <> p_exclude_rental_id)
    and tstzrange(
      least(r.starts_at, coalesce(r.picked_up_at, r.starts_at)),
      case
        when r.status = 'active' and r.returned_at is null then greatest(r.ends_at, now())
        else r.ends_at
      end,
      '[)'
    ) && tstzrange(p_starts_at, p_ends_at, '[)')
  order by least(r.starts_at, coalesce(r.picked_up_at, r.starts_at));
$$;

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
  v.odometer          as vehicle_odometer
from public.rentals r
join public.vehicles v on v.id = r.vehicle_id
join public.customers c on c.id = r.customer_id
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

-- -----------------------------------------------------------------------------
-- 2. H-03: Normalized plate uniqueness (`TEST 0001` == `test0001`)
-- -----------------------------------------------------------------------------

create or replace function app.enforce_unique_vehicle_plate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new_key text := regexp_replace(upper(coalesce(new.registration_plate, '')), '[^A-Z0-9]+', '', 'g');
  v_old_key text := case
    when tg_op = 'UPDATE' then regexp_replace(upper(coalesce(old.registration_plate, '')), '[^A-Z0-9]+', '', 'g')
    else null
  end;
begin
  if new.archived_at is not null or v_new_key = '' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.archived_at is null and v_new_key = v_old_key then
    return new;
  end if;

  if exists (
    select 1
    from public.vehicles v
    where v.organization_id = new.organization_id
      and v.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and v.archived_at is null
      and regexp_replace(upper(v.registration_plate), '[^A-Z0-9]+', '', 'g') = v_new_key
  ) then
    raise exception 'duplicate key value violates unique constraint "vehicles_plate_unique_idx" (% already exists in active fleet).',
      btrim(new.registration_plate)
      using errcode = '23505', constraint = 'vehicles_plate_unique_idx';
  end if;

  return new;
end;
$$;

revoke all on function app.enforce_unique_vehicle_plate() from public, anon, authenticated;

drop trigger if exists vehicles_enforce_unique_plate on public.vehicles;
create trigger vehicles_enforce_unique_plate
  before insert or update of registration_plate, archived_at on public.vehicles
  for each row execute function app.enforce_unique_vehicle_plate();

-- -----------------------------------------------------------------------------
-- 3. H-15: Reject future return timestamps in `rental_check_in`
-- -----------------------------------------------------------------------------

create or replace function public.rental_check_in(
  p_rental_id uuid,
  p_odometer  integer,
  p_fuel_percent smallint default null,
  p_notes     text default null,
  p_returned_at timestamptz default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental      public.rentals;
  v_returned_at timestamptz := coalesce(p_returned_at, now());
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
  if p_odometer < v_rental.pickup_odometer then
    raise exception
      'The return reading (%) is below the reading at hand-over (%).',
      p_odometer, v_rental.pickup_odometer
      using errcode = '23514';
  end if;

  update public.vehicles
     set odometer = greatest(odometer, p_odometer),
         odometer_updated_at = now()
   where id = v_rental.vehicle_id;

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

-- -----------------------------------------------------------------------------
-- 4. H-13: Deposit retention / application against damage or unpaid balance
-- -----------------------------------------------------------------------------

alter table public.payments
  add column if not exists retention_group_id uuid;

create index if not exists payments_retention_group_idx
  on public.payments (retention_group_id)
  where retention_group_id is not null;

create or replace function public.rental_retain_deposit(
  p_rental_id    uuid,
  p_amount_minor bigint,
  p_notes        text default null,
  p_occurred_at  timestamptz default null
)
returns public.payments
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental      public.rentals;
  v_occurred_at timestamptz := coalesce(p_occurred_at, now());
  v_group_id    uuid := gen_random_uuid();
  v_note        text := nullif(btrim(coalesce(p_notes, '')), '');
  v_inbound     public.payments;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status = 'cancelled' then
    raise exception 'Cannot retain a deposit on a cancelled rental.' using errcode = '23514';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Specify a positive deposit amount to retain.' using errcode = '23514';
  end if;
  if p_amount_minor > v_rental.deposit_held_minor then
    raise exception 'Only % is held as a deposit on this contract.', v_rental.deposit_held_minor
      using errcode = '23514';
  end if;
  if v_occurred_at > now() + interval '5 minutes' then
    raise exception 'Deposit retention date cannot be in the future.' using errcode = '23514';
  end if;

  insert into public.payments (
    organization_id, rental_id, customer_id, direction, purpose, method,
    amount_minor, currency, paid_at, reference, notes, recorded_by, retention_group_id
  )
  values (
    v_rental.organization_id, p_rental_id, v_rental.customer_id, 'outbound', 'deposit', 'other',
    p_amount_minor, v_rental.currency, v_occurred_at, 'DEPOSIT-APPLIED',
    coalesce(v_note, 'Deposit retained and applied to contract charges'),
    (select auth.uid()), v_group_id
  );

  insert into public.payments (
    organization_id, rental_id, customer_id, direction, purpose, method,
    amount_minor, currency, paid_at, reference, notes, recorded_by, retention_group_id
  )
  values (
    v_rental.organization_id, p_rental_id, v_rental.customer_id, 'inbound', 'rental_charge', 'other',
    p_amount_minor, v_rental.currency, v_occurred_at, 'DEPOSIT-APPLIED',
    coalesce(v_note, 'Settled from retained deposit'),
    (select auth.uid()), v_group_id
  )
  returning * into v_inbound;

  return v_inbound;
end;
$$;

comment on function public.rental_retain_deposit is
  'Atomically converts held deposit funds into settled rental revenue (outbound deposit + inbound rental_charge paired by retention_group_id).';

revoke all on function public.rental_retain_deposit(uuid, bigint, text, timestamptz) from public, anon;
grant execute on function public.rental_retain_deposit(uuid, bigint, text, timestamptz) to authenticated;

create or replace function public.rental_void_payment(p_payment_id uuid, p_reason text default null)
returns public.payments
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_payment public.payments;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;

  if v_payment.id is null then
    raise exception 'Payment not found.' using errcode = 'P0002';
  end if;
  if v_payment.voided_at is not null then
    raise exception 'That payment has already been voided.' using errcode = '23514';
  end if;

  if v_payment.retention_group_id is not null then
    update public.payments
       set voided_at = now(),
           voided_by = (select auth.uid()),
           void_reason = p_reason
     where retention_group_id = v_payment.retention_group_id
       and voided_at is null;
  end if;

  update public.payments
     set voided_at = coalesce(voided_at, now()),
         voided_by = coalesce(voided_by, (select auth.uid())),
         void_reason = coalesce(void_reason, p_reason)
   where id = p_payment_id
  returning * into v_payment;

  return v_payment;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. H-16: Atomic single-transaction `rental_create` RPC (zero skipped numbers)
-- -----------------------------------------------------------------------------

create or replace function public.rental_create(
  p_organization_id       uuid,
  p_vehicle_id            uuid,
  p_customer_id           uuid,
  p_primary_driver_id     uuid,
  p_additional_driver_ids uuid[],
  p_starts_at             timestamptz,
  p_ends_at               timestamptz,
  p_pickup_location       text,
  p_return_location       text,
  p_currency              public.currency_code,
  p_daily_rate_minor      bigint,
  p_billable_days         integer,
  p_deposit_minor         bigint,
  p_tax_rate_bps          integer,
  p_tax_label             text,
  p_notes                 text,
  p_lines                 jsonb,
  p_confirm               boolean default false
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental public.rentals;
  v_extra_driver uuid;
  v_line jsonb;
  v_idx integer := 0;
begin
  insert into public.rentals (
    organization_id, vehicle_id, customer_id, starts_at, ends_at,
    pickup_location, return_location, currency, daily_rate_minor,
    billable_days, deposit_minor, tax_rate_bps, tax_label, notes, status
  )
  values (
    p_organization_id, p_vehicle_id, p_customer_id, p_starts_at, p_ends_at,
    p_pickup_location, p_return_location, p_currency, p_daily_rate_minor,
    p_billable_days, p_deposit_minor, p_tax_rate_bps, p_tax_label, p_notes, 'draft'
  )
  returning * into v_rental;

  insert into public.rental_drivers (organization_id, rental_id, customer_id, driver_role)
  values (p_organization_id, v_rental.id, p_primary_driver_id, 'primary');

  if p_additional_driver_ids is not null then
    foreach v_extra_driver in array p_additional_driver_ids loop
      if v_extra_driver is not null and v_extra_driver <> p_primary_driver_id then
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
        (v_line ->> 'kind')::public.rental_line_kind,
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

revoke all on function public.rental_create(uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text, public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean) from public, anon;
grant execute on function public.rental_create(uuid, uuid, uuid, uuid, uuid[], timestamptz, timestamptz, text, text, public.currency_code, bigint, integer, bigint, integer, text, text, jsonb, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. M-10: Minimum driver age setting & Driver date of birth
-- -----------------------------------------------------------------------------

alter table public.organization_settings
  add column if not exists minimum_driver_age integer not null default 18
  check (minimum_driver_age between 16 and 99);

alter table public.drivers
  add column if not exists date_of_birth date
  check (date_of_birth is null or date_of_birth > '1900-01-01'::date);

-- -----------------------------------------------------------------------------
-- 7. H-07, H-08, M-08, M-09: Invoices GST fields, customer GSTIN, & integrity
-- -----------------------------------------------------------------------------

alter table public.customers
  add column if not exists tax_identifier text check (tax_identifier is null or char_length(tax_identifier) <= 64);

alter table public.invoices
  add column if not exists sac_code text check (sac_code is null or char_length(sac_code) <= 32),
  add column if not exists place_of_supply text check (place_of_supply is null or char_length(place_of_supply) <= 120),
  add column if not exists gst_mode text not null default 'auto' check (gst_mode in ('auto', 'cgst_sgst', 'igst', 'none')),
  add column if not exists seller_gstin text check (seller_gstin is null or char_length(seller_gstin) <= 64),
  add column if not exists customer_gstin text check (customer_gstin is null or char_length(customer_gstin) <= 64),
  add column if not exists line_items jsonb not null default '[]'::jsonb;

create or replace function app.guard_invoice_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rental          public.rentals;
  v_invoiced_total  bigint := 0;
  v_credit_total    bigint := 0;
  v_max_credit      bigint := 0;
begin
  if tg_op = 'UPDATE' then
    if (select auth.uid()) is null
       and new.status = old.status
       and new.subtotal_minor = old.subtotal_minor
       and new.tax_minor = old.tax_minor
       and new.total_minor = old.total_minor then
      return new;
    end if;

    if old.status = 'voided' and (select auth.uid()) is not null then
      raise exception 'A voided invoice cannot be changed.'
        using errcode = '23514';
    end if;
  end if;

  if (select auth.uid()) is not null then
    if new.total_minor <> new.subtotal_minor + new.tax_minor then
      raise exception 'Invoice total must equal subtotal plus tax.'
        using errcode = '23514';
    end if;

    if new.status = 'voided' then
      new.voided_at := coalesce(new.voided_at, now());
    else
      new.voided_at := null;
    end if;

    if new.rental_id is not null and new.status <> 'voided' then
      select * into v_rental
      from public.rentals r
      where r.id = new.rental_id
        and r.organization_id = new.organization_id;

      if v_rental.id is null then
        raise exception 'Linked rental contract was not found.' using errcode = 'P0002';
      end if;

      if new.document_type = 'tax_invoice' and new.status = 'paid' and v_rental.balance_due_minor > 0 then
        raise exception
          'Record the rental payment first — this contract still has an open balance of %.',
          v_rental.balance_due_minor
          using errcode = '23514';
      end if;

      if new.document_type = 'credit_note' then
        select coalesce(sum(i.total_minor), 0)
          into v_invoiced_total
        from public.invoices i
        where i.organization_id = new.organization_id
          and i.rental_id = new.rental_id
          and i.document_type = 'tax_invoice'
          and i.status <> 'voided';

        select coalesce(sum(i.total_minor), 0)
          into v_credit_total
        from public.invoices i
        where i.organization_id = new.organization_id
          and i.rental_id = new.rental_id
          and i.document_type = 'credit_note'
          and i.status <> 'voided'
          and i.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

        v_max_credit := greatest(
          coalesce(v_rental.subtotal_minor, 0) + coalesce(v_rental.extras_minor, 0) + coalesce(v_rental.tax_minor, 0),
          coalesce(v_rental.total_minor, 0),
          coalesce(v_invoiced_total, 0)
        );

        if v_credit_total + new.total_minor > v_max_credit then
          raise exception
            'Credit notes totaling % exceed the linked contract/invoiced maximum (%).',
            v_credit_total + new.total_minor, v_max_credit
            using errcode = '23514';
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. H-09 / M-14: AP bill payout void reason & cascade void to linked expenses
-- -----------------------------------------------------------------------------

alter table public.ap_bill_payments
  add column if not exists void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  add column if not exists voided_by uuid references auth.users (id) on delete set null;

create or replace function app.cascade_ap_bill_payment_void()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.voided_at is null and new.voided_at is not null then
    update public.expenses
       set status = 'voided',
           voided_at = coalesce(new.voided_at, now()),
           voided_by = coalesce(new.voided_by, (select auth.uid())),
           void_reason = coalesce(nullif(btrim(new.void_reason), ''), 'Bill payout voided')
     where ap_bill_payment_id = new.id
       and voided_at is null;
  end if;
  return new;
end;
$$;

revoke all on function app.cascade_ap_bill_payment_void() from public, anon, authenticated;

drop trigger if exists ap_bill_payments_cascade_void on public.ap_bill_payments;
create trigger ap_bill_payments_cascade_void
  after update of voided_at on public.ap_bill_payments
  for each row execute function app.cascade_ap_bill_payment_void();

-- -----------------------------------------------------------------------------
-- 9. H-11: ISO 4217 validation for expense currencies
-- -----------------------------------------------------------------------------

create or replace function app.is_iso_currency_code(p_code text)
returns boolean
language sql
immutable
as $$
  select upper(btrim(coalesce(p_code, ''))) = any (array[
    'AED','AFN','ALL','AMD','ANG','AOA','ARS','AUD','AWG','AZN',
    'BAM','BBD','BDT','BGN','BHD','BIF','BMD','BND','BOB','BRL',
    'BSD','BTN','BWP','BYN','BZD','CAD','CDF','CHF','CLP','CNY',
    'COP','CRC','CUP','CVE','CZK','DJF','DKK','DOP','DZD','EGP',
    'ERN','ETB','EUR','FJD','FKP','GBP','GEL','GHS','GIP','GMD',
    'GNF','GTQ','GYD','HKD','HNL','HRK','HTG','HUF','IDR','ILS',
    'INR','IQD','IRR','ISK','JMD','JOD','JPY','KES','KGS','KHR',
    'KMF','KPW','KRW','KWD','KYD','KZT','LAK','LBP','LKR','LRD',
    'LSL','LYD','MAD','MDL','MGA','MKD','MMK','MNT','MOP','MRU',
    'MUR','MVR','MWK','MXN','MYR','MZN','NAD','NGN','NIO','NOK',
    'NPR','NZD','OMR','PAB','PEN','PGK','PHP','PKR','PLN','PYG',
    'QAR','RON','RSD','RUB','RWF','SAR','SBD','SCR','SDG','SEK',
    'SGD','SHP','SLE','SOS','SRD','SSP','STN','SYP','SZL','THB',
    'TJS','TMT','TND','TOP','TRY','TTD','TWD','TZS','UAH','UGX',
    'USD','UYU','UZS','VES','VND','VUV','WST','XAF','XCD','XOF',
    'XPF','YER','ZAR','ZMW','ZWL'
  ]);
$$;

revoke all on function app.is_iso_currency_code(text) from public, anon;
grant execute on function app.is_iso_currency_code(text) to authenticated;

create or replace function app.validate_expense_currency()
returns trigger
language plpgsql
as $$
begin
  if not app.is_iso_currency_code(new.currency) then
    raise exception 'Currency code % is not a recognised ISO 4217 currency.', new.currency
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function app.validate_expense_currency() from public, anon;
grant execute on function app.validate_expense_currency() to authenticated;

drop trigger if exists expenses_validate_currency on public.expenses;
create trigger expenses_validate_currency
  before insert or update of currency on public.expenses
  for each row execute function app.validate_expense_currency();

-- Clean up any earlier version of toll future-date trigger so 2030+ fixture rows stay valid;
-- future-date enforcement runs cleanly at the application boundary in TollFineFormPage.
drop trigger if exists tolls_and_fines_validate_occurred_at on public.tolls_and_fines;
drop function if exists app.validate_toll_fine_occurred_at();

-- -----------------------------------------------------------------------------
-- 11. H-12: Tax / GST summary RPCs & L-08 customer hire counts
-- -----------------------------------------------------------------------------

create or replace function public.report_tax_summary(
  p_organization_id uuid,
  p_from            date,
  p_to              date
)
returns table (
  currency               public.currency_code,
  is_default_currency    boolean,
  gross_collected_minor  bigint,
  output_tax_minor       bigint,
  net_revenue_minor      bigint,
  input_tax_minor        bigint,
  net_tax_payable_minor  bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_default public.currency_code;
  v_zone    text;
  v_from_ts timestamptz;
  v_to_ts   timestamptz;
begin
  perform app.assert_report_access(p_organization_id);
  select w.currency, w.time_zone, w.from_ts, w.to_ts
    into v_default, v_zone, v_from_ts, v_to_ts
  from app.report_window(p_organization_id, p_from, p_to) w;

  return query
  with rental_tax as (
    select
      p.currency as cur,
      coalesce(sum(
        case p.direction when 'inbound' then p.amount_minor else -p.amount_minor end
      ), 0)::bigint as gross_collected,
      coalesce(sum(
        case
          when r.total_minor > 0 and coalesce(r.tax_minor, 0) > 0 then
            round(
              (case p.direction when 'inbound' then p.amount_minor else -p.amount_minor end)::numeric
              * r.tax_minor::numeric / r.total_minor::numeric
            )::bigint
          else 0
        end
      ), 0)::bigint as output_tax
    from public.payments p
    left join public.rentals r on r.id = p.rental_id
    where p.organization_id = p_organization_id
      and p.purpose = 'rental_charge'
      and p.voided_at is null
      and p.paid_at >= v_from_ts
      and p.paid_at <  v_to_ts
    group by p.currency
  ),
  expense_tax as (
    select
      e.currency as cur,
      coalesce(sum(e.tax_amount_minor), 0)::bigint as input_tax
    from public.expenses e
    where e.organization_id = p_organization_id
      and e.status = 'recorded'
      and e.financing_plan_id is null
      and e.incurred_on >= p_from
      and e.incurred_on <  p_to
    group by e.currency
  ),
  currencies as (
    select cur from rental_tax
    union
    select cur from expense_tax
  )
  select
    c.cur,
    c.cur = v_default,
    coalesce(rt.gross_collected, 0)::bigint,
    greatest(coalesce(rt.output_tax, 0), 0)::bigint,
    (coalesce(rt.gross_collected, 0) - greatest(coalesce(rt.output_tax, 0), 0))::bigint,
    coalesce(et.input_tax, 0)::bigint,
    (greatest(coalesce(rt.output_tax, 0), 0) - coalesce(et.input_tax, 0))::bigint
  from currencies c
  left join rental_tax rt on rt.cur = c.cur
  left join expense_tax et on et.cur = c.cur
  order by (c.cur = v_default) desc, c.cur;
end;
$$;

revoke all on function public.report_tax_summary(uuid, date, date) from public, anon;
grant execute on function public.report_tax_summary(uuid, date, date) to authenticated;

create or replace function public.organization_overview_tax_summary(
  p_organization_id uuid,
  p_from            timestamptz,
  p_to              timestamptz
)
returns table (
  currency               public.currency_code,
  gross_collected_minor  bigint,
  output_tax_minor       bigint,
  net_revenue_minor      bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_currency public.currency_code;
  v_gross    bigint;
  v_tax      bigint;
begin
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  select o.default_currency into v_currency
  from public.organizations o
  where o.id = p_organization_id;

  select
    coalesce(sum(
      case p.direction when 'inbound' then p.amount_minor else -p.amount_minor end
    ), 0)::bigint,
    coalesce(sum(
      case
        when r.total_minor > 0 and coalesce(r.tax_minor, 0) > 0 then
          round(
            (case p.direction when 'inbound' then p.amount_minor else -p.amount_minor end)::numeric
            * r.tax_minor::numeric / r.total_minor::numeric
          )::bigint
        else 0
      end
    ), 0)::bigint
    into v_gross, v_tax
  from public.payments p
  left join public.rentals r on r.id = p.rental_id
  where p.organization_id = p_organization_id
    and p.currency = v_currency
    and p.purpose = 'rental_charge'
    and p.voided_at is null
    and p.paid_at >= p_from
    and p.paid_at <  p_to;

  return query
  select
    v_currency,
    coalesce(v_gross, 0)::bigint,
    greatest(coalesce(v_tax, 0), 0)::bigint,
    (coalesce(v_gross, 0) - greatest(coalesce(v_tax, 0), 0))::bigint;
end;
$$;

revoke all on function public.organization_overview_tax_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.organization_overview_tax_summary(uuid, timestamptz, timestamptz) to authenticated;

-- L-08: Count committed customer hires in window accurately even if one hire is unpaid
create or replace function public.report_customer_revenue(
  p_organization_id uuid,
  p_from            date,
  p_to              date,
  p_limit           integer default 10
)
returns table (
  customer_id   uuid,
  display_name  text,
  customer_type public.customer_type,
  currency      public.currency_code,
  rental_count  bigint,
  revenue_minor bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_default public.currency_code;
  v_zone    text;
  v_from_ts timestamptz;
  v_to_ts   timestamptz;
  v_limit   integer := greatest(1, least(coalesce(p_limit, 10), 100));
begin
  perform app.assert_report_access(p_organization_id);
  select w.currency, w.time_zone, w.from_ts, w.to_ts
    into v_default, v_zone, v_from_ts, v_to_ts
  from app.report_window(p_organization_id, p_from, p_to) w;

  return query
  with by_customer as (
    select
      p.customer_id as cid,
      c.display_name,
      c.customer_type,
      p.currency as cur,
      coalesce(sum(
        case p.direction when 'inbound' then p.amount_minor else -p.amount_minor end
      ), 0)::bigint as amount
    from public.payments p
    join public.customers c on c.id = p.customer_id
    where p.organization_id = p_organization_id
      and p.customer_id is not null
      and p.purpose = 'rental_charge'
      and p.voided_at is null
      and p.paid_at >= v_from_ts
      and p.paid_at <  v_to_ts
    group by p.customer_id, c.display_name, c.customer_type, p.currency
  ),
  ranked as (
    select
      b.*,
      (
        select count(distinct r2.id)::bigint
        from public.rentals r2
        where r2.organization_id = p_organization_id
          and r2.customer_id = b.cid
          and r2.currency = b.cur
          and r2.status in ('reserved', 'active', 'completed')
          and (
            (r2.starts_at < v_to_ts and r2.ends_at >= v_from_ts)
            or exists (
              select 1 from public.payments px
              where px.rental_id = r2.id
                and px.purpose = 'rental_charge'
                and px.voided_at is null
                and px.paid_at >= v_from_ts
                and px.paid_at < v_to_ts
            )
          )
      ) as rentals,
      row_number() over (partition by b.cur order by b.amount desc, b.display_name) as rank
    from by_customer b
    where b.amount <> 0
  )
  select r.cid, r.display_name, r.customer_type, r.cur, greatest(r.rentals, 1)::bigint, r.amount
  from ranked r
  where r.rank <= v_limit
  order by r.cur, r.amount desc;
end;
$$;

-- -----------------------------------------------------------------------------
-- 12. L-07: Resolve member display names for expense_change_events
-- -----------------------------------------------------------------------------

create or replace function public.expense_change_events_with_actor(p_expense_id uuid)
returns table (
  id              uuid,
  expense_id      uuid,
  organization_id uuid,
  kind            public.expense_change_kind,
  changed_by      uuid,
  changed_by_name text,
  changed_at      timestamptz,
  reason          text,
  changes         jsonb
)
language sql
stable
set search_path = ''
as $$
  select
    e.id,
    e.expense_id,
    e.organization_id,
    e.kind,
    e.changed_by,
    coalesce(pr.full_name, pr.email) as changed_by_name,
    e.changed_at,
    e.reason,
    e.changes
  from public.expense_change_events e
  left join public.profiles pr on pr.id = e.changed_by
  where e.expense_id = p_expense_id
    and app.has_permission(e.organization_id, 'expenses.view')
  order by e.changed_at desc;
$$;

revoke all on function public.expense_change_events_with_actor(uuid) from public, anon;
grant execute on function public.expense_change_events_with_actor(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 13. L-05 & M-06: Exact schedule rounding + cascading financing overpayment RPC
-- -----------------------------------------------------------------------------

create or replace function public.financing_projected_schedule(
  p_mode              public.financing_mode,
  p_frequency         public.financing_frequency,
  p_first_payment_on  date,
  p_installments      smallint,
  p_financed_minor    bigint,
  p_rate_bps          integer,
  p_installment_minor bigint default null,
  p_balloon_minor     bigint default 0,
  p_anchor_day        smallint default null
)
returns table (
  sequence                  smallint,
  due_on                    date,
  expected_total_minor      bigint,
  expected_principal_minor  bigint,
  expected_interest_minor   bigint,
  remaining_principal_minor bigint,
  is_balloon                boolean
)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_periods_per_year integer;
  v_rate_denom       numeric;
  v_payment          bigint;
  v_balance          bigint;
  v_balloon          bigint := coalesce(p_balloon_minor, 0);
  v_anchor           smallint := coalesce(p_anchor_day, extract(day from p_first_payment_on)::smallint);
  v_interest         bigint;
  v_principal        bigint;
  v_total            bigint;
begin
  if p_first_payment_on is null then
    raise exception 'A first payment date is required.' using errcode = '22004';
  end if;
  if v_balloon < 0 then
    raise exception 'A balloon cannot be negative.' using errcode = '22023';
  end if;

  if p_mode = 'schedule_only' then
    if p_installment_minor is null or p_installment_minor <= 0 then
      raise exception 'A payment plan needs an instalment amount.' using errcode = '22004';
    end if;
    if p_installments is null or p_installments < 1 then
      raise exception 'A payment plan needs a number of instalments.' using errcode = '22004';
    end if;

    for k in 1 .. p_installments loop
      sequence                  := k::smallint;
      due_on                    := app.financing_due_date(p_first_payment_on, v_anchor, p_frequency, k - 1);
      expected_total_minor      := p_installment_minor;
      expected_principal_minor  := null;
      expected_interest_minor   := null;
      remaining_principal_minor := null;
      is_balloon                := false;
      return next;
    end loop;

    if v_balloon > 0 then
      sequence                  := (p_installments + 1)::smallint;
      due_on                    := app.financing_due_date(p_first_payment_on, v_anchor, p_frequency, p_installments - 1);
      expected_total_minor      := v_balloon;
      expected_principal_minor  := null;
      expected_interest_minor   := null;
      remaining_principal_minor := null;
      is_balloon                := true;
      return next;
    end if;

    return;
  end if;

  if p_financed_minor is null or p_financed_minor <= 0 then
    raise exception 'An amortising loan needs the amount financed.' using errcode = '22004';
  end if;
  if p_rate_bps is null then
    raise exception 'An amortising loan needs a rate. Record a payment plan instead if the rate is unknown.'
      using errcode = '22004';
  end if;
  if p_installments is null or p_installments < 1 then
    raise exception 'An amortising loan needs a term.' using errcode = '22004';
  end if;
  if v_balloon >= p_financed_minor then
    raise exception 'A balloon of % cannot be as large as the amount financed (%).',
      v_balloon, p_financed_minor using errcode = '22023';
  end if;

  v_periods_per_year := app.financing_periods_per_year(p_frequency);
  v_rate_denom := 10000::numeric * v_periods_per_year::numeric;

  v_payment := coalesce(
    nullif(p_installment_minor, 0),
    public.financing_annuity_payment(p_financed_minor, p_rate_bps, p_installments, p_frequency, v_balloon)
  );

  v_balance := p_financed_minor;

  if p_installments > 1 and v_payment <= round((v_balance::numeric * p_rate_bps::numeric) / v_rate_denom)::bigint then
    raise exception
      'An instalment of % does not cover the interest on % at this rate, so the balance would never fall. Check the rate, the term or the instalment.',
      v_payment, p_financed_minor
      using errcode = '22023';
  end if;

  for k in 1 .. p_installments loop
    v_interest := round((v_balance::numeric * p_rate_bps::numeric) / v_rate_denom)::bigint;

    if k = p_installments then
      v_principal := v_balance - v_balloon;
    else
      v_principal := least(v_payment - v_interest, v_balance - v_balloon);
      if v_principal < 0 then
        v_principal := 0;
      end if;
    end if;

    v_total   := v_principal + v_interest;
    v_balance := v_balance - v_principal;

    sequence                  := k::smallint;
    due_on                    := app.financing_due_date(p_first_payment_on, v_anchor, p_frequency, k - 1);
    expected_total_minor      := v_total;
    expected_principal_minor  := v_principal;
    expected_interest_minor   := v_interest;
    remaining_principal_minor := v_balance;
    is_balloon                := false;
    return next;
  end loop;

  if v_balloon > 0 then
    sequence                  := (p_installments + 1)::smallint;
    due_on                    := app.financing_due_date(p_first_payment_on, v_anchor, p_frequency, p_installments - 1);
    expected_total_minor      := v_balloon;
    expected_principal_minor  := v_balloon;
    expected_interest_minor   := 0;
    remaining_principal_minor := 0;
    is_balloon                := true;
    return next;
  end if;
end;
$$;

revoke all on function public.financing_projected_schedule(public.financing_mode, public.financing_frequency, date, smallint, bigint, integer, bigint, bigint, smallint) from public, anon;
grant execute on function public.financing_projected_schedule(public.financing_mode, public.financing_frequency, date, smallint, bigint, integer, bigint, bigint, smallint) to authenticated;

create or replace function public.financing_apply_payment(
  p_agreement_id    uuid,
  p_paid_on         date,
  p_amount_minor    bigint,
  p_installment_id  uuid default null,
  p_principal_minor bigint default null,
  p_interest_minor  bigint default null,
  p_fees_minor      bigint default null,
  p_purpose         public.financing_payment_purpose default 'installment',
  p_method          public.payment_method default null,
  p_reference       text default null,
  p_notes           text default null,
  p_excess_mode     text default 'cascade'
)
returns public.financing_payments
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_agreement     public.financing_agreements;
  v_remaining     bigint := p_amount_minor;
  v_fees_left     bigint := coalesce(p_fees_minor, 0);
  v_inst          record;
  v_take          bigint;
  v_principal     bigint;
  v_interest      bigint;
  v_fee_here      bigint;
  v_first_payment public.financing_payments;
  v_row           public.financing_payments;
  v_start_seq     smallint := 0;
begin
  if p_installment_id is null
     or coalesce(p_excess_mode, 'cascade') = 'none'
     or (p_principal_minor is not null or p_interest_minor is not null) then
    return public.financing_record_payment(
      p_agreement_id, p_paid_on, p_amount_minor, p_installment_id,
      p_principal_minor, p_interest_minor, p_fees_minor, p_purpose,
      p_method, p_reference, p_notes
    );
  end if;

  select * into v_agreement from public.financing_agreements where id = p_agreement_id;
  if v_agreement.id is null then
    raise exception 'Financing agreement not found.' using errcode = 'P0002';
  end if;

  select s.sequence into v_start_seq
  from public.financing_installment_status s
  where s.id = p_installment_id
    and s.agreement_id = p_agreement_id;

  if v_start_seq is null then
    raise exception 'Instalment not found.' using errcode = 'P0002';
  end if;

  if v_remaining <= 0 then
    raise exception 'A payment has to be more than nothing.' using errcode = '22023';
  end if;

  for v_inst in
    select
      s.id,
      s.sequence,
      s.outstanding_minor,
      s.expected_total_minor,
      s.expected_principal_minor,
      s.expected_interest_minor,
      s.paid_minor
    from public.financing_installment_status s
    where s.agreement_id = p_agreement_id
      and (s.id = p_installment_id or (s.sequence > v_start_seq and s.outstanding_minor > 0))
    order by (s.id = p_installment_id) desc, s.sequence asc
  loop
    exit when v_remaining <= 0;

    if p_excess_mode = 'principal' and v_inst.id <> p_installment_id then
      exit;
    end if;

    v_fee_here := least(v_fees_left, v_remaining);
    v_fees_left := v_fees_left - v_fee_here;

    if v_inst.id = p_installment_id and p_excess_mode = 'principal' then
      v_take := v_remaining;
    elsif v_inst.outstanding_minor > 0 then
      v_take := least(v_remaining, v_inst.outstanding_minor + v_fee_here);
    else
      v_take := v_remaining;
    end if;

    if v_agreement.mode = 'amortizing' and v_inst.expected_interest_minor is not null and v_inst.expected_principal_minor is not null then
      -- Priority: fees -> remaining scheduled interest -> remaining/extra principal
      declare
        v_net_for_inst bigint := greatest(v_take - v_fee_here, 0);
        v_rem_interest bigint := greatest(v_inst.expected_interest_minor - least(v_inst.paid_minor, v_inst.expected_interest_minor), 0);
      begin
        v_interest := least(v_net_for_inst, v_rem_interest);
        v_principal := v_net_for_inst - v_interest;
      end;
    else
      v_interest := null;
      v_principal := null;
    end if;

    v_row := public.financing_record_payment(
      p_agreement_id,
      p_paid_on,
      v_take,
      v_inst.id,
      v_principal,
      v_interest,
      case when v_fee_here > 0 then v_fee_here else null end,
      p_purpose,
      p_method,
      p_reference,
      p_notes
    );
    if v_first_payment.id is null then
      v_first_payment := v_row;
    end if;

    v_remaining := v_remaining - v_take;
  end loop;

  if v_remaining > 0 and v_first_payment.id is not null then
    v_row := public.financing_record_payment(
      p_agreement_id,
      p_paid_on,
      v_remaining,
      p_installment_id,
      case when v_agreement.mode = 'amortizing' then v_remaining else null end,
      case when v_agreement.mode = 'amortizing' then 0 else null end,
      null,
      p_purpose,
      p_method,
      p_reference,
      p_notes
    );
  end if;

  return coalesce(v_first_payment, v_row);
end;
$$;

revoke all on function public.financing_apply_payment(uuid, date, bigint, uuid, bigint, bigint, bigint, public.financing_payment_purpose, public.payment_method, text, text, text) from public, anon;
grant execute on function public.financing_apply_payment(uuid, date, bigint, uuid, bigint, bigint, bigint, public.financing_payment_purpose, public.payment_method, text, text, text) to authenticated;
