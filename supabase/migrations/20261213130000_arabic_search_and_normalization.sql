-- =============================================================================
-- Arabic Search Normalization & Bilingual Name Visibility
-- =============================================================================
-- Makes Arabic search across customers, rentals, drivers, invoices, receipts,
-- receivables, deposits, and vehicle movements forgiving of Arabic script
-- variants (Alef forms أ/إ/آ/ٱ -> ا, Alef Maksura ى -> ي, Ta Marbuta ة -> ه,
-- Hamza forms ؤ/ئ -> و/ي, harakat diacritics, tatweel ـ, and Eastern Arabic
-- numerals ٠-٩ -> 0-9).
-- =============================================================================

create or replace function app.normalize_arabic_search(input_text text)
returns text
language sql
immutable
returns null on null input
as $$
  select lower(
    btrim(
      regexp_replace(
        translate(
          translate(
            coalesce(input_text, ''),
            'أإآٱؤئىة٠١٢٣٤٥٦٧٨٩',
            'ااااوييه0123456789'
          ),
          'ًٌٍَُِّْٰـ',
          ''
        ),
        '\s+',
        ' ',
        'g'
      )
    )
  );
$$;

revoke all on function app.normalize_arabic_search(text) from public, anon;
grant execute on function app.normalize_arabic_search(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. Normalized Arabic + bilingual search columns on core entities
-- -----------------------------------------------------------------------------

alter table public.customers
  add column if not exists name_search_normalized text
    generated always as (
      app.normalize_arabic_search(
        coalesce(company_name, '') || ' ' ||
        coalesce(first_name, '') || ' ' ||
        coalesce(last_name, '') || ' ' ||
        coalesce(name_ar, '')
      )
    ) stored;

alter table public.drivers
  add column if not exists name_search_normalized text
    generated always as (
      app.normalize_arabic_search(
        coalesce(full_name, '') || ' ' ||
        coalesce(name_ar, '')
      )
    ) stored;

alter table public.vehicle_movements
  add column if not exists operator_search_normalized text
    generated always as (
      app.normalize_arabic_search(
        coalesce(operator_name, '') || ' ' ||
        coalesce(purpose, '')
      )
    ) stored;

-- -----------------------------------------------------------------------------
-- 2. Append normalized search & driver Arabic fields to read-model views
--    Preserves all existing columns and column ordering at the front.
-- -----------------------------------------------------------------------------

create or replace view public.customer_directory
with (security_invoker = true)
as
select
  c.id                       as customer_id,
  c.organization_id,
  c.customer_type,
  c.display_name,
  c.first_name,
  c.last_name,
  c.company_name,
  c.email,
  c.phone,
  c.secondary_phone,
  c.date_of_birth,
  c.nationality_country_code,
  c.country_code,
  c.city,
  c.region,
  c.postal_code,
  c.address_line1,
  c.address_line2,
  c.preferred_locale,
  c.notes,
  c.created_at,
  c.updated_at,
  c.archived_at,
  coalesce(docs.identity_count, 0)        as identity_document_count,
  coalesce(docs.document_count, 0)        as document_count,
  docs.identity_expires_on,
  licence.id                              as driver_license_id,
  licence.issuing_country                 as driver_license_country,
  licence.issued_on                       as driver_license_issued_on,
  licence.expires_on                      as driver_license_expires_on,
  licence.license_classes                 as driver_license_classes,
  (licence.id is not null)                as has_driver_license,
  coalesce(hist.rental_count, 0)          as rental_count,
  hist.first_rental_at,
  hist.last_rental_ends_at,
  hist.active_rental_id,
  hist.active_rental_reference,
  hist.active_rental_ends_at,
  hist.upcoming_rental_id,
  hist.upcoming_rental_reference,
  hist.upcoming_rental_starts_at,
  coalesce(money.currency_count, 0)       as outstanding_currency_count,
  case when money.currency_count = 1 then money.outstanding_minor end as outstanding_minor,
  case when money.currency_count = 1 then money.currency end          as outstanding_currency,
  c.name_ar,
  c.name_search_normalized
from public.customers c
left join lateral (
  select
    count(*) filter (where d.document_type <> 'driver_license') as identity_count,
    count(*)                                                    as document_count,
    min(d.expires_on) filter (where d.document_type <> 'driver_license') as identity_expires_on
  from public.customer_documents d
  where d.customer_id = c.id
) docs on true
left join lateral (
  select d.id, d.issuing_country, d.issued_on, d.expires_on, d.license_classes
  from public.customer_documents d
  where d.customer_id = c.id
    and d.document_type = 'driver_license'
  order by d.expires_on desc nulls last, d.created_at desc
  limit 1
) licence on true
left join lateral (
  select
    count(*)                                as rental_count,
    min(r.starts_at)                        as first_rental_at,
    max(r.ends_at) filter (where r.status = 'completed') as last_rental_ends_at,
    (array_agg(r.id order by (r.returned_at is not null), r.starts_at)
       filter (where r.status = 'active'))[1]        as active_rental_id,
    (array_agg(r.reference order by (r.returned_at is not null), r.starts_at)
       filter (where r.status = 'active'))[1]        as active_rental_reference,
    (array_agg(r.ends_at order by (r.returned_at is not null), r.starts_at)
       filter (where r.status = 'active'))[1]        as active_rental_ends_at,
    (array_agg(r.id order by r.starts_at)
       filter (where r.status = 'reserved' and r.ends_at > now()))[1]                               as upcoming_rental_id,
    (array_agg(r.reference order by r.starts_at)
       filter (where r.status = 'reserved' and r.ends_at > now()))[1]                               as upcoming_rental_reference,
    (array_agg(r.starts_at order by r.starts_at)
       filter (where r.status = 'reserved' and r.ends_at > now()))[1]                               as upcoming_rental_starts_at
  from public.rentals r
  where r.customer_id = c.id
) hist on true
left join lateral (
  select
    count(*)                                        as currency_count,
    (array_agg(t.currency order by t.currency))[1]  as currency,
    (array_agg(t.outstanding order by t.currency))[1] as outstanding_minor
  from (
    select r.currency, sum(r.balance_due_minor)::bigint as outstanding
    from public.rentals r
    where r.customer_id = c.id
      and r.status in ('reserved', 'active', 'completed')
      and r.balance_due_minor > 0
    group by r.currency
  ) t
) money on true;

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
  coalesce(km_totals.leg_count, 0)::integer as vehicle_leg_count,
  c.name_search_normalized as customer_name_search_normalized,
  ad.name_ar               as assigned_driver_name_ar,
  ad.name_search_normalized as assigned_driver_name_search_normalized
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
