-- =============================================================================
-- Corporate customer identification support (GCC & India)
--
-- 1. Adds optional `holder_name` to `public.customer_documents` so corporate
--    accounts can record the name of the authorized individual / signatory on
--    each ID document.
-- 2. Exposes `c.tax_identifier` (VAT / TRN / GSTIN) on `public.customer_directory`.
-- 3. Updates `public.find_customer_duplicates` messages for `company_registration`
--    and `tax_id`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

alter table public.customer_documents
  add column if not exists holder_name text
    check (holder_name is null or char_length(btrim(holder_name)) between 1 and 160);

comment on column public.customer_documents.holder_name is
  'Optional name of the individual holding the document (used for authorized signatories on corporate accounts).';

-- Preserve all existing columns in exact order; append `tax_identifier` at the end.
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
  c.name_search_normalized,
  c.tax_identifier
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

create or replace function public.find_customer_duplicates(
  p_organization_id    uuid,
  p_email              text default null,
  p_phone              text default null,
  p_documents          jsonb default '[]'::jsonb,
  p_exclude_customer_id uuid default null
)
returns table (
  customer_id   uuid,
  display_name  text,
  archived_at   timestamptz,
  match_reason  text,
  match_strength text
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  return query
  with candidates as (
    select
      c.id,
      c.display_name,
      c.archived_at,
      case d.document_type
        when 'passport'                     then 'Same passport number'
        when 'national_id'                  then 'Same national ID number'
        when 'residence_permit'             then 'Same residence permit number'
        when 'driver_license'               then 'Same driving licence number'
        when 'international_driving_permit' then 'Same international driving permit number'
        when 'visa'                         then 'Same visa number'
        when 'company_registration'         then 'Same registration number'
        when 'tax_id'                       then 'Same tax ID number'
        when 'authorization_letter'         then 'Same authorization letter number'
        else 'Same document number'
      end as reason,
      'strong' as strength
    from jsonb_to_recordset(coalesce(p_documents, '[]'::jsonb))
      as incoming(document_type text, document_number text, issuing_country text)
    join public.customer_documents d
      on d.organization_id = p_organization_id
     and d.document_type = incoming.document_type::public.customer_document_type
     and d.document_number_normalized =
         upper(regexp_replace(coalesce(incoming.document_number, ''), '[^A-Za-z0-9]', '', 'g'))
     and coalesce(d.issuing_country, '~~') =
         coalesce(nullif(upper(btrim(coalesce(incoming.issuing_country, ''))), '')::public.country_code, '~~')
    join public.customers c on c.id = d.customer_id
    where coalesce(incoming.document_number, '') <> ''

    union all

    select c.id, c.display_name, c.archived_at, 'Same email address', 'weak'
    from public.customers c
    where c.organization_id = p_organization_id
      and v_email <> ''
      and c.email_normalized = v_email

    union all

    select c.id, c.display_name, c.archived_at, 'Same phone number', 'weak'
    from public.customers c
    where c.organization_id = p_organization_id
      and length(v_phone) >= 6
      and c.phone_normalized = v_phone
  )
  select
    candidates.id,
    candidates.display_name,
    candidates.archived_at,
    string_agg(distinct candidates.reason, ', '),
    case when bool_or(candidates.strength = 'strong') then 'strong' else 'weak' end
  from candidates
  where p_exclude_customer_id is null or candidates.id <> p_exclude_customer_id
  group by candidates.id, candidates.display_name, candidates.archived_at
  order by 5 desc, 2;
end;
$$;

revoke all on function public.find_customer_duplicates(uuid, text, text, jsonb, uuid) from public, anon;
grant execute on function public.find_customer_duplicates(uuid, text, text, jsonb, uuid) to authenticated;
