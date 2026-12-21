-- =============================================================================
-- Track per-vehicle damage/check reports across mid-rental replacements
-- (`public.rental_vehicle_assignments.vehicle_check_report`), keeping each
-- returning and replacement vehicle inspection separate while updating the active
-- rental and bilingual contract snapshot.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- 1. Store per-leg inspection report on rental_vehicle_assignments
alter table public.rental_vehicle_assignments
  add column if not exists vehicle_check_report jsonb
    check (vehicle_check_report is null or jsonb_typeof(vehicle_check_report) = 'object');

-- Backfill existing open vehicle legs from rentals.vehicle_check_report
update public.rental_vehicle_assignments a
   set vehicle_check_report = r.vehicle_check_report
  from public.rentals r
 where a.rental_id = r.id
   and a.organization_id = r.organization_id
   and a.ended_at is null
   and a.vehicle_check_report is null
   and r.vehicle_check_report is not null;

-- 2. Include each leg's vehicle_check_report inside app.build_rental_contract_snapshot
create or replace function app.build_rental_contract_snapshot(
  p_rental_id uuid,
  p_version   integer default 1,
  p_reason    text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rental          public.rentals;
  v_organization    public.organizations;
  v_settings        public.organization_settings;
  v_vehicle         public.vehicles;
  v_customer        public.customers;
  v_last_payment    record;
  v_refunded        bigint;
  v_assignments     jsonb;
  v_total_driven_km integer;
  v_template        text;
begin
  select * into v_rental from public.rentals where id = p_rental_id;
  if v_rental.id is null then
    return null;
  end if;

  select * into v_organization from public.organizations where id = v_rental.organization_id;
  select * into v_settings from public.organization_settings where organization_id = v_rental.organization_id;
  select * into v_vehicle from public.vehicles where id = v_rental.vehicle_id;
  select * into v_customer from public.customers where id = v_rental.customer_id;

  v_template := app.agency_contract_template(v_rental.organization_id);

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
        'notes', a.notes,
        'vehicle_check_report', a.vehicle_check_report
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

  return jsonb_build_object(
    'issued_at', now(),
    'version', p_version,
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
      'signature_path', v_organization.signature_path,
      'seal_path', v_organization.seal_path,
      'time_zone', v_organization.time_zone,
      'locale', v_organization.locale,
      'agreement_template', v_template,
      'bilingual_agreement_enabled', (v_template = 'bilingual_om')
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
      'total_driven_km', v_total_driven_km,
      'vehicle_check_report', v_rental.vehicle_check_report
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
end;
$$;

revoke all on function app.build_rental_contract_snapshot(uuid, integer, text) from public, anon;

-- 3. Keep the active/open vehicle assignment's check report synced when
--    `rentals.vehicle_check_report` is edited via HandoverDialog / RentalDetailPage.
create or replace function app.trg_sync_open_assignment_check_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.rental_vehicle_assignments
     set vehicle_check_report = new.vehicle_check_report
   where rental_id = new.id
     and organization_id = new.organization_id
     and ended_at is null
     and vehicle_check_report is distinct from new.vehicle_check_report;
  return new;
end;
$$;

revoke all on function app.trg_sync_open_assignment_check_report() from public, anon;

drop trigger if exists rentals_sync_open_assignment_check_report on public.rentals;
create trigger rentals_sync_open_assignment_check_report
  after update of vehicle_check_report
  on public.rentals
  for each row execute function app.trg_sync_open_assignment_check_report();

-- 4. Carry vehicle_check_report onto initial leg on rental_check_out and into
--    the closed leg on rental_check_in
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
    odometer_out, fuel_out, swap_reason, notes, vehicle_check_report, created_by
  )
  values (
    v_rental.organization_id, v_rental.id, v_rental.vehicle_id, 1, v_picked_up_at,
    p_odometer, p_fuel_percent, 'initial', p_notes, v_rental.vehicle_check_report, (select auth.uid())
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
           fuel_in = p_fuel_percent,
           vehicle_check_report = coalesce(v_rental.vehicle_check_report, vehicle_check_report)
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

-- 5. Extend rental_swap_vehicle to record returning & replacement vehicle check reports
drop function if exists public.rental_swap_vehicle(
  uuid, uuid, integer, integer, smallint, smallint, text, text, timestamptz, boolean
);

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
  p_mark_old_maintenance   boolean default true,
  p_old_check_report       jsonb default null,
  p_new_check_report       jsonb default null,
  p_update_check_report    boolean default false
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
  if p_old_check_report is not null and jsonb_typeof(p_old_check_report) <> 'object' then
    raise exception 'Returning vehicle check report must be a JSON object.' using errcode = '22023';
  end if;
  if p_new_check_report is not null and jsonb_typeof(p_new_check_report) <> 'object' then
    raise exception 'Replacement vehicle check report must be a JSON object.' using errcode = '22023';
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
      odometer_out, fuel_out, swap_reason, vehicle_check_report, created_by
    )
    values (
      v_rental.organization_id, v_rental.id, v_rental.vehicle_id, 1,
      coalesce(v_rental.picked_up_at, v_rental.starts_at),
      coalesce(v_rental.pickup_odometer, 0), v_rental.pickup_fuel_percent, 'initial',
      v_rental.vehicle_check_report, v_rental.pickup_recorded_by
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

  -- Close previous vehicle leg & store its returning inspection report.
  update public.rental_vehicle_assignments
     set ended_at = v_swapped_at,
         odometer_in = p_old_odometer_in,
         fuel_in = p_old_fuel_in,
         vehicle_check_report = case
           when coalesce(p_update_check_report, false)
             then coalesce(p_old_check_report, vehicle_check_report, v_rental.vehicle_check_report)
           else coalesce(p_old_check_report, vehicle_check_report)
         end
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
    odometer_out, fuel_out, swap_reason, notes, vehicle_check_report, created_by
  )
  values (
    v_rental.organization_id, v_rental.id, p_replacement_vehicle_id, v_next_seq, v_swapped_at,
    p_new_odometer_out, p_new_fuel_out, p_reason, nullif(btrim(p_notes), ''),
    p_new_check_report, (select auth.uid())
  );

  -- Point the active rental to the replacement vehicle under the same contract
  -- and update rentals.vehicle_check_report when check reports are managed (bilingual contracts).
  update public.rentals
     set vehicle_id = p_replacement_vehicle_id,
         vehicle_check_report = case
           when coalesce(p_update_check_report, false) then p_new_check_report
           else vehicle_check_report
         end
   where id = p_rental_id
  returning * into v_rental;

  return v_rental;
end;
$$;

revoke all on function public.rental_swap_vehicle(
  uuid, uuid, integer, integer, smallint, smallint, text, text, timestamptz, boolean, jsonb, jsonb, boolean
) from public, anon;
grant execute on function public.rental_swap_vehicle(
  uuid, uuid, integer, integer, smallint, smallint, text, text, timestamptz, boolean, jsonb, jsonb, boolean
) to authenticated;
