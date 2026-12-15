-- =============================================================================
-- 20261215160000_dual_agreement_modes_and_delete.sql
--
-- Dual Rental Agreement Modes (controlled solely from Platform Admin) +
-- Safe Deletion of Existing Agreements:
--
--   1. `versioned_contracts` boolean feature flag (defaults to `false`):
--      * false (DEFAULT — Live Auto-generated Agreements):
--          - Automatically creates 1 agreement when a rental is created (draft
--            or confirmed) and keeps its snapshot synchronized automatically on
--            any rental, line item, driver, vehicle swap, handover/return,
--            payment, customer, vehicle, or agency/terms edit.
--          - UI shows Open / Closed / Cancelled without manual Issue / Reissue
--            or version clutter, plus Reopen when closed.
--      * true (Enabled in Admin Panel — Versioned Contracts):
--          - Preserves manual Issue / Reissue with immutable version history
--            (Issued / Signed / Superseded / Voided).
--
--   2. Agreement deletion (`public.rental_delete_contract` + RLS DELETE):
--      * Allows authorized agency members (`rentals.delete`) to delete old or
--        unwanted agreements directly from Agreements and Rental Detail when
--        switching between agreement modes.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Register `versioned_contracts` feature toggle (default false)
-- -----------------------------------------------------------------------------

create or replace function app.normalize_plan_limits(p_limits jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out           jsonb := '{}'::jsonb;
  v_vehicles_raw  text;
  v_members_raw   text;
  v_drivers_raw   text;
  v_vehicles      integer;
  v_members       integer;
  v_drivers       integer;
  v_flag_key      text;
  v_flag_keys     text[] := array[
    'calendar',
    'drivers',
    'maintenance',
    'compliance',
    'tolls_and_fines',
    'accounts_receivable',
    'accounts_payable',
    'invoices',
    'security_deposits',
    'expenses',
    'financing',
    'gps_tracking',
    'reports',
    'pdf_contracts',
    'csv_exports',
    'custom_branding',
    'support',
    'commission_pricing',
    'bilingual_arabic_agreement',
    'non_revenue_movements',
    'finance_receipts',
    'versioned_contracts'
  ];
begin
  if p_limits is null or p_limits = '{}'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_limits) <> 'object' then
    raise exception 'Limits must be a JSON object.' using errcode = '22023';
  end if;

  v_vehicles_raw := nullif(btrim(coalesce(p_limits->>'max_vehicles', '')), '');
  if v_vehicles_raw is not null then
    if v_vehicles_raw !~ '^\d+$' then
      raise exception 'Vehicle limit must be a whole number.' using errcode = '22023';
    end if;
    v_vehicles := v_vehicles_raw::integer;
    if v_vehicles < 1 or v_vehicles > 100000 then
      raise exception 'Vehicle limit must be between 1 and 100000.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('max_vehicles', v_vehicles);
  end if;

  v_members_raw := nullif(btrim(coalesce(p_limits->>'max_team_members', '')), '');
  if v_members_raw is not null then
    if v_members_raw !~ '^\d+$' then
      raise exception 'Team member limit must be a whole number.' using errcode = '22023';
    end if;
    v_members := v_members_raw::integer;
    if v_members < 1 or v_members > 10000 then
      raise exception 'Team member limit must be between 1 and 10000.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('max_team_members', v_members);
  end if;

  v_drivers_raw := nullif(btrim(coalesce(p_limits->>'max_drivers', '')), '');
  if v_drivers_raw is not null then
    if v_drivers_raw !~ '^\d+$' then
      raise exception 'Driver limit must be a whole number.' using errcode = '22023';
    end if;
    v_drivers := v_drivers_raw::integer;
    if v_drivers < 1 or v_drivers > 10000 then
      raise exception 'Driver limit must be between 1 and 10000.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('max_drivers', v_drivers);
  end if;

  foreach v_flag_key in array v_flag_keys loop
    if p_limits ? v_flag_key and jsonb_typeof(p_limits->v_flag_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_flag_key, (p_limits->>v_flag_key)::boolean);
    end if;
  end loop;

  return v_out;
end;
$$;

create or replace function app.normalize_feature_overrides(p_overrides jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out        jsonb := '{}'::jsonb;
  v_key        text;
  v_raw        text;
  v_val        integer;
  v_bool_keys  text[] := array[
    'calendar',
    'drivers',
    'maintenance',
    'compliance',
    'tolls_and_fines',
    'accounts_receivable',
    'accounts_payable',
    'invoices',
    'security_deposits',
    'expenses',
    'financing',
    'gps_tracking',
    'reports',
    'pdf_contracts',
    'csv_exports',
    'custom_branding',
    'support',
    'commission_pricing',
    'bilingual_arabic_agreement',
    'non_revenue_movements',
    'finance_receipts',
    'versioned_contracts'
  ];
  v_extra_keys text[] := array['extra_vehicles', 'extra_team_members', 'extra_drivers'];
  v_max_keys   text[] := array['max_vehicles', 'max_team_members', 'max_drivers'];
begin
  if p_overrides is null or p_overrides = '{}'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Feature overrides must be a JSON object.' using errcode = '22023';
  end if;

  foreach v_key in array v_bool_keys loop
    if p_overrides ? v_key and jsonb_typeof(p_overrides->v_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_key, (p_overrides->>v_key)::boolean);
    end if;
  end loop;

  foreach v_key in array v_extra_keys loop
    if p_overrides ? v_key and jsonb_typeof(p_overrides->v_key) = 'number' then
      v_raw := btrim(p_overrides->>v_key);
      if v_raw ~ '^\d{1,7}$' then
        v_val := v_raw::integer;
        if v_val >= 1 then
          v_out := v_out || jsonb_build_object(v_key, v_val);
        end if;
      end if;
    end if;
  end loop;

  foreach v_key in array v_max_keys loop
    if p_overrides ? v_key then
      if jsonb_typeof(p_overrides->v_key) = 'null' then
        v_out := v_out || jsonb_build_object(v_key, null::integer);
      elsif jsonb_typeof(p_overrides->v_key) = 'number' then
        v_raw := btrim(p_overrides->>v_key);
        if v_raw ~ '^\d{1,7}$' then
          v_val := v_raw::integer;
          if v_val >= 1 then
            v_out := v_out || jsonb_build_object(v_key, v_val);
          end if;
        end if;
      end if;
    end if;
  end loop;

  return v_out;
end;
$$;

revoke all on function app.normalize_feature_overrides(jsonb) from public, anon;

create or replace function app.agency_has_feature(p_organization_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (app.agency_plan_limits(p_organization_id)->>p_feature)::boolean,
    case
      when p_feature in ('commission_pricing', 'bilingual_arabic_agreement', 'versioned_contracts') then false
      else true
    end
  );
$$;

revoke all on function app.agency_has_feature(uuid, text) from public, anon;
grant execute on function app.agency_has_feature(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Shared Contract Snapshot Builder & Live Sync Helper
-- -----------------------------------------------------------------------------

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
end;
$$;

revoke all on function app.build_rental_contract_snapshot(uuid, integer, text) from public, anon;

-- Allow controlled live-sync updates on `rental_contracts.snapshot` & cached PDF
-- metadata when `app.live_contract_sync = 'on'`. Direct edits from clients stay
-- completely blocked.
create or replace function app.guard_contract_immutability()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('app.live_contract_sync', true), '') = 'on' then
    new.contract_number := old.contract_number;
    new.version         := old.version;
    new.rental_id       := old.rental_id;
    new.organization_id := old.organization_id;
    new.issued_at       := old.issued_at;
    new.issued_by       := old.issued_by;
    new.id              := old.id;
    new.created_at      := old.created_at;
    return new;
  end if;

  new.snapshot        := old.snapshot;
  new.contract_number := old.contract_number;
  new.version         := old.version;
  new.rental_id       := old.rental_id;
  new.organization_id := old.organization_id;
  new.terms_version   := old.terms_version;
  new.issued_at       := old.issued_at;
  new.issued_by       := old.issued_by;
  new.id              := old.id;
  new.created_at      := old.created_at;

  if old.status = 'signed' and new.status = 'issued' then
    raise exception 'A signed contract cannot be returned to unsigned.' using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function app.sync_live_rental_contract(
  p_rental_id         uuid,
  p_create_if_missing boolean default false
)
returns public.rental_contracts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental        public.rentals;
  v_existing      public.rental_contracts;
  v_terms_version integer;
  v_version       integer;
  v_snapshot      jsonb;
  v_contract      public.rental_contracts;
begin
  if p_rental_id is null then
    return null;
  end if;

  select * into v_rental from public.rentals where id = p_rental_id;
  if v_rental.id is null then
    return null;
  end if;

  if pg_trigger_depth() = 0
     and (select auth.uid()) is not null
     and not (
       app.has_permission(v_rental.organization_id, 'rentals.create')
       or app.has_permission(v_rental.organization_id, 'rentals.update')
     ) then
    raise exception 'Not permitted to sync rental contract.' using errcode = '42501';
  end if;

  if app.agency_has_feature(v_rental.organization_id, 'versioned_contracts') then
    return null;
  end if;

  select coalesce(s.terms_version, 1)
    into v_terms_version
  from public.organization_settings s
  where s.organization_id = v_rental.organization_id;

  select * into v_existing
  from public.rental_contracts rc
  where rc.rental_id = p_rental_id
    and rc.status <> 'superseded'
  order by rc.version desc
  limit 1;

  if v_existing.id is not null then
    v_snapshot := app.build_rental_contract_snapshot(p_rental_id, v_existing.version, null);
    perform set_config('app.live_contract_sync', 'on', true);
    update public.rental_contracts
       set snapshot = v_snapshot,
           terms_version = coalesce(v_terms_version, 1),
           pdf_path = null,
           pdf_generated_at = null,
           pdf_sha256 = null,
           pdf_byte_size = null
     where id = v_existing.id
    returning * into v_contract;
    perform set_config('app.live_contract_sync', 'off', true);
    return v_contract;
  end if;

  if not p_create_if_missing or v_rental.status = 'cancelled' then
    return null;
  end if;

  select coalesce(max(version), 0) + 1 into v_version
  from public.rental_contracts where rental_id = p_rental_id;

  v_snapshot := app.build_rental_contract_snapshot(p_rental_id, v_version, null);

  insert into public.rental_contracts (
    organization_id, rental_id, version, contract_number, snapshot, terms_version, issued_by
  )
  values (
    v_rental.organization_id, p_rental_id, v_version, v_rental.reference, v_snapshot,
    coalesce(v_terms_version, 1), coalesce((select auth.uid()), v_rental.created_by)
  )
  returning * into v_contract;

  return v_contract;
end;
$$;

revoke all on function app.sync_live_rental_contract(uuid, boolean) from public, anon;
grant execute on function app.sync_live_rental_contract(uuid, boolean) to authenticated;

create or replace function public.rental_issue_contract(
  p_rental_id uuid,
  p_reason    text default null
)
returns public.rental_contracts
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental      public.rentals;
  v_settings    public.organization_settings;
  v_version     integer;
  v_contract    public.rental_contracts;
  v_snapshot    jsonb;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if not app.agency_has_feature(v_rental.organization_id, 'versioned_contracts') then
    if v_rental.status = 'cancelled' then
      raise exception 'A cancelled reservation has no contract to issue.' using errcode = '23514';
    end if;
    return app.sync_live_rental_contract(p_rental_id, true);
  end if;

  if v_rental.status = 'draft' then
    raise exception 'Confirm the reservation before issuing a contract.' using errcode = '23514';
  end if;
  if v_rental.status = 'cancelled' then
    raise exception 'A cancelled reservation has no contract to issue.' using errcode = '23514';
  end if;

  select * into v_settings from public.organization_settings where organization_id = v_rental.organization_id;

  select coalesce(max(version), 0) + 1 into v_version
  from public.rental_contracts where rental_id = p_rental_id;

  v_snapshot := app.build_rental_contract_snapshot(p_rental_id, v_version, p_reason);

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

revoke all on function public.rental_issue_contract(uuid, text) from public, anon;
grant execute on function public.rental_issue_contract(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Auto-generate agreement on `rental_create` when live mode is active
-- -----------------------------------------------------------------------------

create or replace function public.rental_create(
  p_organization_id              uuid,
  p_vehicle_id                   uuid,
  p_customer_id                  uuid,
  p_primary_driver_id            uuid,
  p_additional_driver_ids        uuid[],
  p_starts_at                    timestamptz,
  p_ends_at                      timestamptz,
  p_pickup_location              text,
  p_return_location              text,
  p_currency                     public.currency_code,
  p_daily_rate_minor             bigint,
  p_billable_days                integer,
  p_deposit_minor                bigint,
  p_tax_rate_bps                 integer,
  p_tax_label                    text,
  p_notes                        text,
  p_lines                        jsonb,
  p_confirm                      boolean default false,
  p_assigned_driver_id           uuid default null,
  p_assigned_driver_daily_minor  bigint default 0,
  p_rate_plan                    public.rental_rate_plan default 'daily',
  p_kms_allowed                  integer default null,
  p_excess_km_rate_minor         bigint default 0,
  p_return_grace_minutes         integer default null,
  p_monthly_rate_minor           bigint default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental         public.rentals;
  v_primary_driver uuid := coalesce(p_primary_driver_id, p_customer_id);
  v_extra_driver   uuid;
  v_line           jsonb;
  v_idx            integer := 0;
  v_grace_minutes  integer := 0;
begin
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
    v_rental := public.rental_confirm(v_rental.id);
  else
    select * into v_rental from public.rentals where id = v_rental.id;
  end if;

  perform app.sync_live_rental_contract(v_rental.id, true);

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

-- -----------------------------------------------------------------------------
-- 4. Keep live agreements synchronized on edits
-- -----------------------------------------------------------------------------

create or replace function app.trg_sync_live_contract_from_rental()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.sync_live_rental_contract(new.id, false);
  return null;
end;
$$;

create or replace function app.trg_sync_live_contract_from_rental_child()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental_id uuid;
begin
  v_rental_id := case when tg_op = 'DELETE' then old.rental_id else new.rental_id end;
  perform app.sync_live_rental_contract(v_rental_id, false);
  return null;
end;
$$;

create or replace function app.sync_customer_live_contracts(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental_id uuid;
begin
  if p_customer_id is null then
    return;
  end if;

  for v_rental_id in
    select distinct r.id
    from public.rentals r
    left join public.rental_drivers rd on rd.rental_id = r.id
    where (r.customer_id = p_customer_id or rd.customer_id = p_customer_id)
      and r.status <> 'cancelled'
      and not app.agency_has_feature(r.organization_id, 'versioned_contracts')
      and exists (
        select 1 from public.rental_contracts rc
        where rc.rental_id = r.id and rc.status <> 'superseded'
      )
  loop
    perform app.sync_live_rental_contract(v_rental_id, false);
  end loop;
end;
$$;

create or replace function app.trg_sync_live_contract_from_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.sync_customer_live_contracts(new.id);
  return null;
end;
$$;

create or replace function app.trg_sync_live_contract_from_customer_doc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.sync_customer_live_contracts(
    case when tg_op = 'DELETE' then old.customer_id else new.customer_id end
  );
  return null;
end;
$$;

create or replace function app.trg_sync_live_contract_from_vehicle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental_id uuid;
begin
  if app.agency_has_feature(new.organization_id, 'versioned_contracts') then
    return null;
  end if;

  for v_rental_id in
    select distinct r.id
    from public.rentals r
    left join public.rental_vehicle_assignments rva on rva.rental_id = r.id
    where (r.vehicle_id = new.id or rva.vehicle_id = new.id)
      and r.status <> 'cancelled'
      and exists (
        select 1 from public.rental_contracts rc
        where rc.rental_id = r.id and rc.status <> 'superseded'
      )
  loop
    perform app.sync_live_rental_contract(v_rental_id, false);
  end loop;

  return null;
end;
$$;

create or replace function app.sync_org_live_rental_contracts(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental_id uuid;
begin
  if p_org_id is null or app.agency_has_feature(p_org_id, 'versioned_contracts') then
    return;
  end if;

  for v_rental_id in
    select r.id
    from public.rentals r
    where r.organization_id = p_org_id
      and r.status <> 'cancelled'
      and exists (
        select 1 from public.rental_contracts rc
        where rc.rental_id = r.id and rc.status <> 'superseded'
      )
  loop
    perform app.sync_live_rental_contract(v_rental_id, false);
  end loop;
end;
$$;

create or replace function app.trg_sync_live_contract_from_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.sync_org_live_rental_contracts(new.id);
  return null;
end;
$$;

create or replace function app.trg_sync_live_contract_from_org_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.sync_org_live_rental_contracts(new.organization_id);
  return null;
end;
$$;

revoke all on function app.trg_sync_live_contract_from_rental() from public, anon;
revoke all on function app.trg_sync_live_contract_from_rental_child() from public, anon;
revoke all on function app.sync_customer_live_contracts(uuid) from public, anon;
revoke all on function app.trg_sync_live_contract_from_customer() from public, anon;
revoke all on function app.trg_sync_live_contract_from_customer_doc() from public, anon;
revoke all on function app.trg_sync_live_contract_from_vehicle() from public, anon;
revoke all on function app.sync_org_live_rental_contracts(uuid) from public, anon;
revoke all on function app.trg_sync_live_contract_from_organization() from public, anon;
revoke all on function app.trg_sync_live_contract_from_org_settings() from public, anon;

drop trigger if exists rentals_sync_live_contract on public.rentals;
create trigger rentals_sync_live_contract
  after update of status, vehicle_id, customer_id, starts_at, ends_at, original_ends_at,
    pickup_location, return_location, billable_days, daily_rate_minor, monthly_rate_minor,
    rate_plan, subtotal_minor, extras_minor, discount_minor, tax_minor, tax_rate_bps,
    tax_label, total_minor, deposit_minor, amount_paid_minor, balance_due_minor,
    picked_up_at, pickup_odometer, pickup_fuel_percent, pickup_condition_notes,
    returned_at, return_odometer, return_fuel_percent, return_condition_notes,
    kms_allowed, excess_km_rate_minor, cdw_accepted, pai_accepted,
    documents_deposited, documents_deposited_expiry, delivered_by, collected_by, notes
  on public.rentals
  for each row execute function app.trg_sync_live_contract_from_rental();

drop trigger if exists rental_line_items_sync_live_contract on public.rental_line_items;
create trigger rental_line_items_sync_live_contract
  after insert or update or delete on public.rental_line_items
  for each row execute function app.trg_sync_live_contract_from_rental_child();

drop trigger if exists rental_drivers_sync_live_contract on public.rental_drivers;
create trigger rental_drivers_sync_live_contract
  after insert or update or delete on public.rental_drivers
  for each row execute function app.trg_sync_live_contract_from_rental_child();

drop trigger if exists rental_assignments_sync_live_contract on public.rental_vehicle_assignments;
create trigger rental_assignments_sync_live_contract
  after insert or update or delete on public.rental_vehicle_assignments
  for each row execute function app.trg_sync_live_contract_from_rental_child();

drop trigger if exists payments_sync_live_contract on public.payments;
create trigger payments_sync_live_contract
  after insert or update or delete on public.payments
  for each row execute function app.trg_sync_live_contract_from_rental_child();

drop trigger if exists customers_sync_live_contract on public.customers;
create trigger customers_sync_live_contract
  after update of first_name, last_name, company_name, display_name, name_ar, customer_type,
    email, phone, date_of_birth, nationality_country_code, address_line1, address_line2,
    city, region, postal_code, country_code
  on public.customers
  for each row execute function app.trg_sync_live_contract_from_customer();

drop trigger if exists customer_documents_sync_live_contract on public.customer_documents;
create trigger customer_documents_sync_live_contract
  after insert or update or delete on public.customer_documents
  for each row execute function app.trg_sync_live_contract_from_customer_doc();

drop trigger if exists vehicles_sync_live_contract on public.vehicles;
create trigger vehicles_sync_live_contract
  after update of make, model, model_year, registration_plate, vin, color, fuel_type,
    transmission, seats
  on public.vehicles
  for each row execute function app.trg_sync_live_contract_from_vehicle();

drop trigger if exists organizations_sync_live_contract on public.organizations;
create trigger organizations_sync_live_contract
  after update of name, name_ar, legal_name, tax_identifier, commercial_registration_no,
    email, phone, website, address_line1, address_line2, address_ar, city, region,
    postal_code, country_code, logo_path, signature_path, seal_path, time_zone, locale
  on public.organizations
  for each row execute function app.trg_sync_live_contract_from_organization();

drop trigger if exists organization_settings_sync_live_contract on public.organization_settings;
create trigger organization_settings_sync_live_contract
  after update of terms_version, contract_terms, contract_terms_ar,
    contract_accident_excess_minor, fuel_policy, mileage_policy, late_return_policy,
    damage_policy, deposit_policy, contract_footer, distance_unit, volume_unit
  on public.organization_settings
  for each row execute function app.trg_sync_live_contract_from_org_settings();

-- -----------------------------------------------------------------------------
-- 5. Agreement Deletion (for cleaning up agreements across modes)
-- -----------------------------------------------------------------------------

grant delete on table public.rental_contracts to authenticated;

drop policy if exists rental_contracts_delete on public.rental_contracts;
create policy rental_contracts_delete on public.rental_contracts
  for delete to authenticated
  using (app.has_permission(organization_id, 'rentals.delete'));

create or replace function public.rental_delete_contract(p_contract_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
begin
  select rc.organization_id
    into v_organization_id
  from public.rental_contracts rc
  where rc.id = p_contract_id
  for update;

  if v_organization_id is null or not app.is_org_member(v_organization_id) then
    raise exception 'Agreement not found.' using errcode = 'P0002';
  end if;

  if not app.has_permission(v_organization_id, 'rentals.delete') then
    raise exception 'You do not have permission to delete agreements.' using errcode = '42501';
  end if;

  delete from public.rental_contracts
   where id = p_contract_id
     and organization_id = v_organization_id;
end;
$$;

revoke all on function public.rental_delete_contract(uuid) from public, anon;
grant execute on function public.rental_delete_contract(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Rescheduling in Live Mode vs Versioned Mode
-- -----------------------------------------------------------------------------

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
  v_rental    public.rentals;
  v_vehicle   public.vehicles;
  v_target    uuid;
  v_contract  public.rental_contracts;
  v_versioned boolean;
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

  v_versioned := app.agency_has_feature(v_rental.organization_id, 'versioned_contracts');

  if v_versioned then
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

  if v_versioned and v_contract.id is not null then
    perform public.rental_issue_contract(p_rental_id, 'Rescheduled');
  end if;

  return v_rental;
end;
$$;

revoke all on function public.rental_reschedule(uuid, timestamptz, timestamptz, uuid, boolean)
  from public, anon;
grant execute on function public.rental_reschedule(uuid, timestamptz, timestamptz, uuid, boolean)
  to authenticated;
