-- =============================================================================
-- 20261213100000_client_customizations_arabic_movements_receipts.sql
--
-- 1. Per-agency external customization overrides (`organization_feature_overrides`)
--    plus Admin RPCs to enable custom add-ons per agency (`commission_pricing`,
--    `bilingual_arabic_agreement`, `non_revenue_movements`, `finance_receipts`).
-- 2. Rental commission split (`rentals` commission columns + `commission` expense
--    category + `ap_bills.rental_id` auto-sync for agent commission payables).
-- 3. Bilingual Arabic support (`name_ar`, `address_ar`, `commercial_registration_no`,
--    editable `contract_terms_ar`, `agreement_template`, accident excess, and
--    Oman agreement handover fields snapshotted in `rental_issue_contract`).
-- 4. Dispatch -> Non-revenue movements (`public.vehicle_movements`) with RBAC & RLS.
-- 5. Finance -> Payment receipt numbering (`payments.receipt_number` + auto sequence).
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Per-agency feature overrides & custom feature keys
-- -----------------------------------------------------------------------------

create table if not exists public.organization_feature_overrides (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  overrides       jsonb not null default '{}'::jsonb,
  updated_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);

comment on table public.organization_feature_overrides is
  'Platform-operator controlled per-agency feature toggles and external customizations.';

revoke all on table public.organization_feature_overrides from public, anon, authenticated;
alter table public.organization_feature_overrides enable row level security;

drop policy if exists organization_feature_overrides_operator_select on public.organization_feature_overrides;
create policy organization_feature_overrides_operator_select on public.organization_feature_overrides
  for select to authenticated
  using (exists (
    select 1 from public.platform_operators op where op.user_id = (select auth.uid())
  ));

drop trigger if exists organization_feature_overrides_set_updated_at on public.organization_feature_overrides;
create trigger organization_feature_overrides_set_updated_at
  before update on public.organization_feature_overrides
  for each row execute function app.set_updated_at();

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
    'finance_receipts'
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
  v_out       jsonb := '{}'::jsonb;
  v_key       text;
  v_keys      text[] := array[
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
    'finance_receipts'
  ];
begin
  if p_overrides is null or p_overrides = '{}'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Feature overrides must be a JSON object.' using errcode = '22023';
  end if;

  foreach v_key in array v_keys loop
    if p_overrides ? v_key and jsonb_typeof(p_overrides->v_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_key, (p_overrides->>v_key)::boolean);
    end if;
  end loop;

  return v_out;
end;
$$;

revoke all on function app.normalize_feature_overrides(jsonb) from public, anon;

create or replace function app.agency_plan_limits(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(p.limits, '{}'::jsonb) || coalesce(fo.overrides, '{}'::jsonb)
  from public.organizations o
  left join public.platform_subscriptions s on s.organization_id = o.id
  left join public.platform_plans p on p.id = s.plan_id
  left join public.organization_feature_overrides fo on fo.organization_id = o.id
  where o.id = p_organization_id
  limit 1;
$$;

create or replace function public.my_agency_plan_limits()
returns table (
  organization_id uuid,
  limits          jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.organization_id,
    coalesce(p.limits, '{}'::jsonb) || coalesce(fo.overrides, '{}'::jsonb) as limits
  from public.organization_members m
  left join public.platform_subscriptions s on s.organization_id = m.organization_id
  left join public.platform_plans p on p.id = s.plan_id
  left join public.organization_feature_overrides fo on fo.organization_id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

revoke all on function public.my_agency_plan_limits() from public, anon;
grant execute on function public.my_agency_plan_limits() to authenticated;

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
      when p_feature in ('commission_pricing', 'bilingual_arabic_agreement') then false
      else true
    end
  );
$$;

create or replace function public.platform_get_agency_feature_overrides(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_overrides jsonb;
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  select fo.overrides into v_overrides
  from public.organization_feature_overrides fo
  where fo.organization_id = p_organization_id;

  return coalesce(v_overrides, '{}'::jsonb);
end;
$$;

create or replace function public.platform_set_agency_feature_overrides(
  p_organization_id uuid,
  p_overrides       jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_normalized jsonb := app.normalize_feature_overrides(p_overrides);
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  insert into public.organization_feature_overrides (organization_id, overrides, updated_by)
  values (p_organization_id, v_normalized, (select auth.uid()))
  on conflict (organization_id) do update
    set overrides  = excluded.overrides,
        updated_by = excluded.updated_by,
        updated_at = now();

  return v_normalized;
end;
$$;

revoke all on function public.platform_get_agency_feature_overrides(uuid) from public, anon;
grant execute on function public.platform_get_agency_feature_overrides(uuid) to authenticated;

revoke all on function public.platform_set_agency_feature_overrides(uuid, jsonb) from public, anon;
grant execute on function public.platform_set_agency_feature_overrides(uuid, jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Commission system expense category & Rental/Payable interconnection
-- -----------------------------------------------------------------------------

create or replace function app.seed_expense_categories(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.expense_categories
    (organization_id, name, system_key, is_system, default_allocation, sort_order)
  values
    (p_organization_id, 'Fuel',                       'fuel',                  true, 'vehicle',  10),
    (p_organization_id, 'Maintenance',                'maintenance',           true, 'vehicle',  20),
    (p_organization_id, 'Repairs',                    'repair',                true, 'vehicle',  30),
    (p_organization_id, 'Tyres',                      'tyres',                 true, 'vehicle',  40),
    (p_organization_id, 'Cleaning',                   'cleaning',              true, null,       50),
    (p_organization_id, 'Insurance',                  'insurance',             true, 'vehicle',  60),
    (p_organization_id, 'Registration and road fees', 'registration',          true, 'vehicle',  70),
    (p_organization_id, 'Parking',                    'parking',               true, null,       80),
    (p_organization_id, 'Tolls',                      'tolls',                 true, null,       90),
    (p_organization_id, 'Delivery and collection',    'delivery',              true, 'rental',  100),
    (p_organization_id, 'Agent commission',           'commission',            true, 'rental',  105),
    (p_organization_id, 'Fines',                      'fines',                 true, 'vehicle', 110),
    (p_organization_id, 'Office',                     'office',                true, 'overhead',120),
    (p_organization_id, 'Utilities',                  'utilities',             true, 'overhead',130),
    (p_organization_id, 'Software',                   'software',              true, 'overhead',140),
    (p_organization_id, 'Marketing',                  'marketing',             true, 'overhead',150),
    (p_organization_id, 'Professional services',      'professional_services', true, 'overhead',160),
    (p_organization_id, 'Payroll',                    'payroll',               true, 'overhead',170),
    (p_organization_id, 'Other',                      'other',                 true, null,      900)
  on conflict (organization_id, system_key) do nothing;
end;
$$;

do $$
declare
  v_org record;
begin
  for v_org in select id from public.organizations loop
    perform app.seed_expense_categories(v_org.id);
  end loop;
end
$$;

alter table public.rentals
  add column if not exists commission_mode text
    check (commission_mode is null or commission_mode in ('per_day', 'flat')),
  add column if not exists commission_rate_minor bigint not null default 0
    check (commission_rate_minor >= 0),
  add column if not exists commission_amount_minor bigint not null default 0
    check (commission_amount_minor >= 0),
  add column if not exists commission_payee_name text
    check (commission_payee_name is null or char_length(commission_payee_name) <= 160),
  add column if not exists commission_vendor_id uuid,
  add column if not exists commission_driver_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'rentals_commission_vendor_fkey'
      and conrelid = 'public.rentals'::regclass
  ) then
    alter table public.rentals
      add constraint rentals_commission_vendor_fkey
      foreign key (commission_vendor_id, organization_id)
      references public.expense_vendors (id, organization_id)
      on delete set null (commission_vendor_id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'rentals_commission_driver_fkey'
      and conrelid = 'public.rentals'::regclass
  ) then
    alter table public.rentals
      add constraint rentals_commission_driver_fkey
      foreign key (commission_driver_id, organization_id)
      references public.drivers (id, organization_id)
      on delete set null (commission_driver_id);
  end if;
end
$$;

alter table public.ap_bills
  add column if not exists rental_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'ap_bills_rental_fkey'
      and conrelid = 'public.ap_bills'::regclass
  ) then
    alter table public.ap_bills
      add constraint ap_bills_rental_fkey
      foreign key (rental_id, organization_id)
      references public.rentals (id, organization_id)
      on delete set null (rental_id);
  end if;
end
$$;

create unique index if not exists ap_bills_rental_commission_unique_idx
  on public.ap_bills (rental_id)
  where rental_id is not null and status <> 'voided';

create or replace function app.sync_rental_commission_ap_bill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill        public.ap_bills;
  v_cat_id      uuid;
  v_time_zone   text;
  v_issued_on   date;
  v_due_on      date;
  v_payee       text;
begin
  if new.commission_amount_minor <= 0 or new.status = 'cancelled' then
    update public.ap_bills
       set status = 'voided',
           voided_at = coalesce(voided_at, now()),
           void_reason = coalesce(void_reason, 'Rental cancelled or commission removed')
     where rental_id = new.id
       and organization_id = new.organization_id
       and status <> 'voided'
       and amount_paid_minor = 0;
    return new;
  end if;

  if new.status not in ('reserved', 'active', 'completed') then
    return new;
  end if;

  if not app.agency_has_feature(new.organization_id, 'accounts_payable') then
    return new;
  end if;

  select c.id into v_cat_id
  from public.expense_categories c
  where c.organization_id = new.organization_id
    and c.system_key = 'commission'
  limit 1;

  select coalesce(o.time_zone, 'UTC') into v_time_zone
  from public.organizations o
  where o.id = new.organization_id;

  v_issued_on := (new.starts_at at time zone coalesce(v_time_zone, 'UTC'))::date;
  v_due_on    := greatest((new.ends_at at time zone coalesce(v_time_zone, 'UTC'))::date, v_issued_on);
  v_payee     := coalesce(nullif(btrim(new.commission_payee_name), ''), 'Booking Agent');

  select * into v_bill
  from public.ap_bills b
  where b.rental_id = new.id
    and b.organization_id = new.organization_id
    and b.status <> 'voided'
  limit 1;

  if v_bill.id is null then
    insert into public.ap_bills (
      organization_id, rental_id, vendor_id, driver_id, vehicle_id, category_id,
      payee_name, bill_number, description, currency, issued_on, due_on, total_minor,
      created_by
    )
    values (
      new.organization_id,
      new.id,
      new.commission_vendor_id,
      new.commission_driver_id,
      new.vehicle_id,
      v_cat_id,
      v_payee,
      new.reference || '-COM',
      'Agent commission · ' || new.reference,
      new.currency,
      v_issued_on,
      v_due_on,
      new.commission_amount_minor,
      new.created_by
    );
  elsif v_bill.amount_paid_minor = 0 then
    update public.ap_bills
       set vendor_id   = new.commission_vendor_id,
           driver_id   = new.commission_driver_id,
           vehicle_id  = new.vehicle_id,
           category_id = coalesce(v_cat_id, category_id),
           payee_name  = v_payee,
           total_minor = new.commission_amount_minor,
           due_on      = v_due_on
     where id = v_bill.id;
  end if;

  return new;
end;
$$;

revoke all on function app.sync_rental_commission_ap_bill() from public, anon;

drop trigger if exists rentals_sync_commission_ap_bill on public.rentals;
create trigger rentals_sync_commission_ap_bill
  after insert or update of status, commission_amount_minor, commission_payee_name, commission_vendor_id, commission_driver_id, ends_at
  on public.rentals
  for each row execute function app.sync_rental_commission_ap_bill();

create or replace function public.rental_set_commission(
  p_rental_id    uuid,
  p_mode         text,
  p_rate_minor   bigint,
  p_amount_minor bigint,
  p_payee_name   text default null,
  p_vendor_id    uuid default null,
  p_driver_id    uuid default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental public.rentals;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;
  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if not app.has_permission(v_rental.organization_id, 'rentals.update') then
    raise exception 'Not permitted to update rentals.' using errcode = '42501';
  end if;

  if coalesce(p_amount_minor, 0) > 0 and not app.agency_has_feature(v_rental.organization_id, 'commission_pricing') then
    raise exception 'Commission pricing is not enabled for this agency.' using errcode = '42501';
  end if;

  if p_mode is not null and p_mode not in ('per_day', 'flat') then
    raise exception 'Invalid commission mode.' using errcode = '22023';
  end if;

  if coalesce(p_amount_minor, 0) < 0 or coalesce(p_rate_minor, 0) < 0 then
    raise exception 'Commission cannot be negative.' using errcode = '22023';
  end if;

  update public.rentals
     set commission_mode         = case when coalesce(p_amount_minor, 0) > 0 then coalesce(p_mode, 'flat') else null end,
         commission_rate_minor   = case when coalesce(p_amount_minor, 0) > 0 then coalesce(p_rate_minor, 0) else 0 end,
         commission_amount_minor = coalesce(p_amount_minor, 0),
         commission_payee_name   = case when coalesce(p_amount_minor, 0) > 0 then nullif(btrim(p_payee_name), '') else null end,
         commission_vendor_id    = case when coalesce(p_amount_minor, 0) > 0 then p_vendor_id else null end,
         commission_driver_id    = case when coalesce(p_amount_minor, 0) > 0 then p_driver_id else null end
   where id = p_rental_id
   returning * into v_rental;

  return v_rental;
end;
$$;

revoke all on function public.rental_set_commission(uuid, text, bigint, bigint, text, uuid, uuid) from public, anon;
grant execute on function public.rental_set_commission(uuid, text, bigint, bigint, text, uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Bilingual Arabic columns, editable Arabic T&Cs & Agreement handover fields
-- -----------------------------------------------------------------------------

alter table public.customers
  add column if not exists name_ar text
    check (name_ar is null or char_length(name_ar) <= 160);

alter table public.drivers
  add column if not exists name_ar text
    check (name_ar is null or char_length(name_ar) <= 160);

alter table public.organizations
  add column if not exists name_ar text
    check (name_ar is null or char_length(name_ar) <= 160),
  add column if not exists address_ar text
    check (address_ar is null or char_length(address_ar) <= 400),
  add column if not exists commercial_registration_no text
    check (commercial_registration_no is null or char_length(commercial_registration_no) <= 64);

alter table public.organization_settings
  add column if not exists agreement_template text not null default 'standard'
    check (agreement_template in ('standard', 'bilingual_om')),
  add column if not exists contract_terms_ar text
    check (contract_terms_ar is null or char_length(contract_terms_ar) <= 12000),
  add column if not exists contract_accident_excess_minor bigint not null default 150000
    check (contract_accident_excess_minor >= 0),
  add column if not exists receipt_prefix text not null default 'RCP'
    check (receipt_prefix ~ '^[A-Z0-9-]{1,12}$'),
  add column if not exists receipt_include_year boolean not null default false,
  add column if not exists receipt_number_next integer not null default 1
    check (receipt_number_next >= 1);

alter table public.rentals
  add column if not exists kms_allowed integer check (kms_allowed is null or kms_allowed >= 0),
  add column if not exists excess_km_rate_minor bigint not null default 0 check (excess_km_rate_minor >= 0),
  add column if not exists cdw_accepted boolean,
  add column if not exists pai_accepted boolean,
  add column if not exists documents_deposited text check (documents_deposited is null or char_length(documents_deposited) <= 160),
  add column if not exists documents_deposited_expiry date,
  add column if not exists delivered_by text check (delivered_by is null or char_length(delivered_by) <= 120),
  add column if not exists collected_by text check (collected_by is null or char_length(collected_by) <= 120);

-- Append `name_ar` to `customer_directory` (preserving all existing columns & order).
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
  c.name_ar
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

-- Append commission & `name_ar` columns to `rental_board`.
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
  r.commission_driver_id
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

-- -----------------------------------------------------------------------------
-- 4. Payment receipt numbers (`payments.receipt_number`)
-- -----------------------------------------------------------------------------

alter table public.payments
  add column if not exists receipt_number text
    check (receipt_number is null or char_length(receipt_number) <= 48);

create unique index if not exists payments_receipt_number_unique_idx
  on public.payments (organization_id, receipt_number)
  where receipt_number is not null;

create or replace function app.assign_payment_receipt_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix       text;
  v_include_year boolean;
  v_seq          integer;
  v_time_zone    text;
  v_year         text;
begin
  if new.direction <> 'inbound' then
    return new;
  end if;

  if new.receipt_number is not null and btrim(new.receipt_number) <> '' then
    new.receipt_number := btrim(new.receipt_number);
    return new;
  end if;

  select coalesce(s.receipt_prefix, 'RCP'),
         coalesce(s.receipt_include_year, false),
         coalesce(s.receipt_number_next, 1)
    into v_prefix, v_include_year, v_seq
  from public.organization_settings s
  where s.organization_id = new.organization_id
  for update;

  if v_prefix is null then
    v_prefix := 'RCP';
    v_include_year := false;
    v_seq := 1;
  end if;

  update public.organization_settings s
     set receipt_number_next = v_seq + 1
   where s.organization_id = new.organization_id;

  select coalesce(o.time_zone, 'UTC') into v_time_zone
  from public.organizations o
  where o.id = new.organization_id;

  v_year := to_char(coalesce(new.paid_at, now()) at time zone coalesce(v_time_zone, 'UTC'), 'YYYY');

  new.receipt_number := case
    when v_include_year then v_prefix || '-' || v_year || '-' || lpad(v_seq::text, 4, '0')
    else v_prefix || '-' || lpad(v_seq::text, 4, '0')
  end;

  return new;
end;
$$;

revoke all on function app.assign_payment_receipt_number() from public, anon;

drop trigger if exists payments_assign_receipt_number on public.payments;
create trigger payments_assign_receipt_number
  before insert on public.payments
  for each row execute function app.assign_payment_receipt_number();

-- Extend `rental_issue_contract` to snapshot bilingual Arabic names, CR No,
-- Arabic terms, accident excess, payment summary, and agreement handover fields.
create or replace function public.rental_issue_contract(
  p_rental_id uuid,
  p_reason text default null
)
returns public.rental_contracts
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental       public.rentals;
  v_organization public.organizations;
  v_settings     public.organization_settings;
  v_vehicle      public.vehicles;
  v_customer     public.customers;
  v_version      integer;
  v_contract     public.rental_contracts;
  v_snapshot     jsonb;
  v_last_payment record;
  v_refunded     bigint;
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
      'return_condition_notes', v_rental.return_condition_notes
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

-- -----------------------------------------------------------------------------
-- 5. Dispatch -> Non-revenue movements (`public.vehicle_movements`)
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_type where typname = 'vehicle_movement_type' and typnamespace = 'public'::regnamespace
  ) then
    create type public.vehicle_movement_type as enum (
      'personal', 'staff', 'workshop', 'delivery', 'fuel_wash', 'other'
    );
  end if;

  if not exists (
    select 1 from pg_type where typname = 'vehicle_movement_status' and typnamespace = 'public'::regnamespace
  ) then
    create type public.vehicle_movement_status as enum ('out', 'returned', 'cancelled');
  end if;
end
$$;

create or replace function app.permission_min_role(p_permission text)
returns public.org_role
language sql
immutable
parallel safe
as $$
  select case p_permission
    when 'organization.view'         then 'staff'::public.org_role
    when 'organization.update'       then 'admin'::public.org_role
    when 'team.view'                 then 'staff'::public.org_role
    when 'team.invite'               then 'admin'::public.org_role
    when 'team.update'               then 'admin'::public.org_role
    when 'team.remove'               then 'admin'::public.org_role
    when 'team.history'              then 'admin'::public.org_role
    when 'team.transferOwnership'    then 'owner'::public.org_role
    when 'vehicles.view'             then 'staff'::public.org_role
    when 'vehicles.create'           then 'manager'::public.org_role
    when 'vehicles.update'           then 'manager'::public.org_role
    when 'vehicles.delete'           then 'admin'::public.org_role
    when 'vehicleDocuments.view'     then 'staff'::public.org_role
    when 'vehicleDocuments.create'   then 'manager'::public.org_role
    when 'vehicleDocuments.update'   then 'manager'::public.org_role
    when 'vehicleDocuments.delete'   then 'admin'::public.org_role
    when 'maintenance.view'          then 'staff'::public.org_role
    when 'maintenance.create'        then 'manager'::public.org_role
    when 'maintenance.update'        then 'manager'::public.org_role
    when 'maintenance.delete'        then 'admin'::public.org_role
    when 'drivers.view'              then 'staff'::public.org_role
    when 'drivers.create'            then 'manager'::public.org_role
    when 'drivers.update'            then 'manager'::public.org_role
    when 'drivers.delete'            then 'admin'::public.org_role
    when 'movements.view'            then 'staff'::public.org_role
    when 'movements.create'          then 'staff'::public.org_role
    when 'movements.update'          then 'staff'::public.org_role
    when 'movements.delete'          then 'manager'::public.org_role
    when 'customers.view'            then 'staff'::public.org_role
    when 'customers.create'          then 'staff'::public.org_role
    when 'customers.update'          then 'staff'::public.org_role
    when 'customers.archive'         then 'staff'::public.org_role
    when 'customers.delete'          then 'admin'::public.org_role
    when 'customerDocuments.view'    then 'staff'::public.org_role
    when 'customerDocuments.create'  then 'staff'::public.org_role
    when 'customerDocuments.update'  then 'staff'::public.org_role
    when 'customerDocuments.delete'  then 'manager'::public.org_role
    when 'rentals.view'              then 'staff'::public.org_role
    when 'rentals.create'            then 'staff'::public.org_role
    when 'rentals.update'            then 'staff'::public.org_role
    when 'rentals.delete'            then 'manager'::public.org_role
    when 'tolls.view'                then 'staff'::public.org_role
    when 'tolls.create'              then 'staff'::public.org_role
    when 'tolls.update'              then 'staff'::public.org_role
    when 'tolls.delete'              then 'manager'::public.org_role
    when 'payments.view'             then 'staff'::public.org_role
    when 'payments.create'           then 'staff'::public.org_role
    when 'payments.update'           then 'manager'::public.org_role
    when 'payments.delete'           then 'admin'::public.org_role
    when 'invoices.view'             then 'staff'::public.org_role
    when 'invoices.create'           then 'manager'::public.org_role
    when 'invoices.update'           then 'manager'::public.org_role
    when 'invoices.delete'           then 'admin'::public.org_role
    when 'expenses.view'             then 'staff'::public.org_role
    when 'expenses.create'           then 'manager'::public.org_role
    when 'expenses.update'           then 'manager'::public.org_role
    when 'expenses.void'             then 'manager'::public.org_role
    when 'expenses.delete'           then 'admin'::public.org_role
    when 'expenseVendors.manage'     then 'manager'::public.org_role
    when 'expenseCategories.manage'  then 'admin'::public.org_role
    when 'payables.view'             then 'manager'::public.org_role
    when 'payables.create'           then 'manager'::public.org_role
    when 'payables.update'           then 'manager'::public.org_role
    when 'payables.delete'           then 'admin'::public.org_role
    when 'financing.view'            then 'manager'::public.org_role
    when 'financing.create'          then 'admin'::public.org_role
    when 'financing.update'          then 'admin'::public.org_role
    when 'financing.delete'          then 'owner'::public.org_role
    when 'financingPayments.view'    then 'manager'::public.org_role
    when 'financingPayments.create'  then 'admin'::public.org_role
    when 'financingPayments.void'    then 'admin'::public.org_role
    when 'financingDocuments.view'   then 'manager'::public.org_role
    when 'financingDocuments.create' then 'admin'::public.org_role
    when 'financingDocuments.delete' then 'admin'::public.org_role
    when 'lenders.view'              then 'manager'::public.org_role
    when 'lenders.manage'            then 'admin'::public.org_role
    when 'gps.view'                  then 'manager'::public.org_role
    when 'gps.connect'               then 'admin'::public.org_role
    when 'gps.assign'                then 'admin'::public.org_role
    when 'gps.sync'                  then 'admin'::public.org_role
    when 'reports.view'              then 'manager'::public.org_role
    when 'billing.manage'            then 'owner'::public.org_role
    else null
  end;
$$;

create table if not exists public.vehicle_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vehicle_id      uuid not null,
  driver_id       uuid,
  operator_name   text not null check (char_length(btrim(operator_name)) between 1 and 160),
  operator_phone  text check (operator_phone is null or char_length(operator_phone) <= 40),
  movement_type   public.vehicle_movement_type not null default 'personal',
  status          public.vehicle_movement_status not null default 'out',
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  odometer_out    integer check (odometer_out is null or odometer_out >= 0),
  odometer_in     integer check (odometer_in is null or odometer_in >= 0),
  fuel_out        smallint check (fuel_out is null or (fuel_out >= 0 and fuel_out <= 100)),
  fuel_in         smallint check (fuel_in is null or (fuel_in >= 0 and fuel_in <= 100)),
  purpose         text check (purpose is null or char_length(purpose) <= 300),
  notes           text check (notes is null or char_length(notes) <= 2000),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint vehicle_movements_vehicle_fkey
    foreign key (vehicle_id, organization_id)
    references public.vehicles (id, organization_id)
    on delete cascade,
  constraint vehicle_movements_driver_fkey
    foreign key (driver_id, organization_id)
    references public.drivers (id, organization_id)
    on delete set null (driver_id),
  constraint vehicle_movements_dates_valid
    check (ended_at is null or ended_at >= started_at),
  constraint vehicle_movements_odometer_valid
    check (odometer_in is null or odometer_out is null or odometer_in >= odometer_out)
);

comment on table public.vehicle_movements is
  'Non-revenue internal/personal/staff/workshop vehicle movement history for tracking usage and matching fines outside rental periods.';

create index if not exists vehicle_movements_org_started_idx
  on public.vehicle_movements (organization_id, started_at desc);

create index if not exists vehicle_movements_vehicle_started_idx
  on public.vehicle_movements (vehicle_id, started_at desc);

drop trigger if exists vehicle_movements_set_updated_at on public.vehicle_movements;
create trigger vehicle_movements_set_updated_at
  before update on public.vehicle_movements
  for each row execute function app.set_updated_at();

drop trigger if exists vehicle_movements_freeze_columns on public.vehicle_movements;
create trigger vehicle_movements_freeze_columns
  before update on public.vehicle_movements
  for each row execute function app.freeze_columns('id', 'organization_id', 'created_by', 'created_at');

drop trigger if exists vehicle_movements_require_feature on public.vehicle_movements;
create trigger vehicle_movements_require_feature
  before insert or update on public.vehicle_movements
  for each row execute function app.enforce_plan_feature_trigger('non_revenue_movements');

alter table public.vehicle_movements enable row level security;

drop policy if exists vehicle_movements_select on public.vehicle_movements;
create policy vehicle_movements_select on public.vehicle_movements
  for select to authenticated
  using (app.has_permission(organization_id, 'movements.view'));

drop policy if exists vehicle_movements_insert on public.vehicle_movements;
create policy vehicle_movements_insert on public.vehicle_movements
  for insert to authenticated
  with check (app.has_permission(organization_id, 'movements.create'));

drop policy if exists vehicle_movements_update on public.vehicle_movements;
create policy vehicle_movements_update on public.vehicle_movements
  for update to authenticated
  using (app.has_permission(organization_id, 'movements.update'))
  with check (app.has_permission(organization_id, 'movements.update'));

drop policy if exists vehicle_movements_delete on public.vehicle_movements;
create policy vehicle_movements_delete on public.vehicle_movements
  for delete to authenticated
  using (app.has_permission(organization_id, 'movements.delete'));

revoke all on table public.vehicle_movements from public, anon;
grant select, insert, update, delete on table public.vehicle_movements to authenticated;
