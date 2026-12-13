-- =============================================================================
-- 20261213120000_private_contract_templates.sql
--
-- Private multi-template rental contracts assigned by Platform Admin:
--   1. Expand allowed contract templates to 4 private layouts:
--        'standard' | 'classic_corporate' | 'compact_desk' | 'bilingual_om'
--   2. Store `contract_template` privately on `organization_feature_overrides`
--      (platform-operator RLS only) with Admin RPCs to inspect & assign.
--   3. Resolve the admin-assigned template inside `rental_issue_contract()`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Expand contract template choices
-- -----------------------------------------------------------------------------

do $$
declare
  v_conname text;
begin
  select c.conname into v_conname
  from pg_constraint c
  where c.conrelid = 'public.organization_settings'::regclass
    and pg_get_constraintdef(c.oid) like '%agreement_template%';

  if v_conname is not null then
    execute format('alter table public.organization_settings drop constraint %I', v_conname);
  end if;
end
$$;

alter table public.organization_settings
  add constraint organization_settings_agreement_template_check
  check (agreement_template in ('standard', 'classic_corporate', 'compact_desk', 'bilingual_om'));

alter table public.organization_feature_overrides
  add column if not exists contract_template text
    check (contract_template is null or contract_template in ('standard', 'classic_corporate', 'compact_desk', 'bilingual_om'));

-- Backfill existing override rows that already enabled bilingual_arabic_agreement.
update public.organization_feature_overrides fo
   set contract_template = 'bilingual_om'
 where coalesce((fo.overrides->>'bilingual_arabic_agreement')::boolean, false) = true
   and fo.contract_template = 'standard';

-- -----------------------------------------------------------------------------
-- 2. Platform Admin RPCs to read & assign an agency's private contract template
-- -----------------------------------------------------------------------------

create or replace function public.platform_get_agency_contract_template(p_organization_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_template text;
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  select fo.contract_template into v_template
  from public.organization_feature_overrides fo
  where fo.organization_id = p_organization_id;

  if v_template is null then
    select coalesce(s.agreement_template, 'standard') into v_template
    from public.organization_settings s
    where s.organization_id = p_organization_id;
  end if;

  return coalesce(v_template, 'standard');
end;
$$;

create or replace function public.platform_set_agency_contract_template(
  p_organization_id uuid,
  p_template        text
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_template text := nullif(btrim(coalesce(p_template, '')), '');
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  if v_template is null
     or v_template not in ('standard', 'classic_corporate', 'compact_desk', 'bilingual_om') then
    raise exception 'Choose a valid contract template.' using errcode = '22023';
  end if;

  insert into public.organization_feature_overrides (
    organization_id, overrides, contract_template, updated_by
  )
  values (
    p_organization_id,
    jsonb_build_object('bilingual_arabic_agreement', v_template = 'bilingual_om'),
    v_template,
    (select auth.uid())
  )
  on conflict (organization_id) do update
    set contract_template = v_template,
        overrides = coalesce(public.organization_feature_overrides.overrides, '{}'::jsonb)
          || jsonb_build_object('bilingual_arabic_agreement', v_template = 'bilingual_om'),
        updated_by = (select auth.uid()),
        updated_at = now();

  update public.organization_settings
     set agreement_template = v_template
   where organization_id = p_organization_id;

  return v_template;
end;
$$;

revoke all on function public.platform_get_agency_contract_template(uuid) from public, anon;
grant execute on function public.platform_get_agency_contract_template(uuid) to authenticated;

revoke all on function public.platform_set_agency_contract_template(uuid, text) from public, anon;
grant execute on function public.platform_set_agency_contract_template(uuid, text) to authenticated;

create or replace function app.agency_contract_template(p_organization_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select fo.contract_template
       from public.organization_feature_overrides fo
      where fo.organization_id = p_organization_id),
    case
      when app.agency_has_feature(p_organization_id, 'bilingual_arabic_agreement') then 'bilingual_om'
      else (select s.agreement_template
              from public.organization_settings s
             where s.organization_id = p_organization_id)
    end,
    'standard'
  );
$$;

revoke all on function app.agency_contract_template(uuid) from public, anon;
grant execute on function app.agency_contract_template(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Resolve admin-assigned contract template in `rental_issue_contract`
-- -----------------------------------------------------------------------------

create or replace function public.rental_issue_contract(
  p_rental_id uuid,
  p_reason text default null
)
returns public.rental_contracts
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental            public.rentals;
  v_organization      public.organizations;
  v_settings          public.organization_settings;
  v_vehicle           public.vehicles;
  v_customer          public.customers;
  v_version           integer;
  v_contract          public.rental_contracts;
  v_snapshot          jsonb;
  v_last_payment      record;
  v_refunded          bigint;
  v_assignments       jsonb;
  v_total_driven_km   integer;
  v_template          text;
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
