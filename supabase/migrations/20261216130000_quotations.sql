-- =============================================================================
-- Sales Quotations Module (Feature-Gated Add-on: `quotations`, default false)
--
-- Adds:
--   1. `'quotations'` feature toggle (default false) in plan/override normalizers
--      and `app.agency_has_feature`.
--   2. Quotation settings columns on `public.organization_settings`
--      (`quotation_prefix`, `quotation_next_number`, `quotation_terms`).
--   3. `public.quotations` table, atomic numbering trigger, RLS policies,
--      and `public.quotation_update_settings` RPC.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Feature Gating Helpers (`quotations`, default false)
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
    'versioned_contracts',
    'quotations'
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
    'versioned_contracts',
    'quotations'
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
      when p_feature in (
        'commission_pricing',
        'bilingual_arabic_agreement',
        'versioned_contracts',
        'quotations'
      ) then false
      else true
    end
  );
$$;

revoke all on function app.agency_has_feature(uuid, text) from public, anon;
grant execute on function app.agency_has_feature(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Organization Settings: Quotation Prefix, Next Number & Default Terms
-- -----------------------------------------------------------------------------

alter table public.organization_settings
  add column if not exists quotation_prefix text not null default 'QTN',
  add column if not exists quotation_next_number integer not null default 1,
  add column if not exists quotation_terms text;

alter table public.organization_settings
  drop constraint if exists organization_settings_quotation_prefix_len_chk,
  add constraint organization_settings_quotation_prefix_len_chk
    check (char_length(btrim(quotation_prefix)) between 1 and 20);

alter table public.organization_settings
  drop constraint if exists organization_settings_quotation_next_number_chk,
  add constraint organization_settings_quotation_next_number_chk
    check (quotation_next_number >= 1);

-- -----------------------------------------------------------------------------
-- 3. Quotations Table
-- -----------------------------------------------------------------------------

create table if not exists public.quotations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  quotation_number text not null,
  quote_date date not null default current_date,
  customer_id uuid references public.customers(id) on delete set null,
  recipient_name text not null,
  recipient_name_ar text,
  currency char(3) not null default 'OMR',
  items jsonb not null default '[]'::jsonb,
  terms text,
  notes text,
  converted_rental_id uuid references public.rentals(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quotations_number_not_blank_chk
    check (btrim(quotation_number) <> ''),
  constraint quotations_recipient_not_blank_chk
    check (btrim(recipient_name) <> ''),
  constraint quotations_items_nonempty_array_chk
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) >= 1)
);

create unique index if not exists quotations_org_number_uidx
  on public.quotations (organization_id, quotation_number);

create index if not exists quotations_org_date_idx
  on public.quotations (organization_id, quote_date desc, created_at desc);

create index if not exists quotations_org_customer_idx
  on public.quotations (organization_id, customer_id)
  where customer_id is not null;

create index if not exists quotations_org_rental_idx
  on public.quotations (organization_id, converted_rental_id)
  where converted_rental_id is not null;

-- -----------------------------------------------------------------------------
-- 4. Triggers (Auto-Numbering, Updated-At, Subscription Guard)
-- -----------------------------------------------------------------------------

create or replace function app.assign_quotation_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix       text;
  v_next         bigint;
  v_clean_prefix text;
begin
  new.recipient_name := btrim(coalesce(new.recipient_name, ''));
  new.recipient_name_ar := nullif(btrim(coalesce(new.recipient_name_ar, '')), '');
  new.quotation_number := btrim(coalesce(new.quotation_number, ''));

  if new.quotation_number <> '' then
    return new;
  end if;

  update public.organization_settings
     set quotation_next_number = quotation_next_number + 1
   where organization_id = new.organization_id
  returning quotation_prefix, quotation_next_number - 1
    into v_prefix, v_next;

  if v_next is null then
    v_prefix := 'QTN';
    v_next := (
      select count(*) + 1
      from public.quotations q
      where q.organization_id = new.organization_id
    );
  end if;

  v_clean_prefix := coalesce(nullif(btrim(v_prefix), ''), 'QTN');
  new.quotation_number := case
    when right(v_clean_prefix, 1) in ('-', '/') then v_clean_prefix || lpad(v_next::text, 4, '0')
    else v_clean_prefix || '-' || lpad(v_next::text, 4, '0')
  end;

  return new;
end;
$$;

revoke all on function app.assign_quotation_number() from public, anon, authenticated;

drop trigger if exists quotations_assign_number on public.quotations;
create trigger quotations_assign_number
  before insert on public.quotations
  for each row execute function app.assign_quotation_number();

drop trigger if exists quotations_set_updated_at on public.quotations;
create trigger quotations_set_updated_at
  before update on public.quotations
  for each row execute function app.set_updated_at();

drop trigger if exists quotations_enforce_active_subscription on public.quotations;
create trigger quotations_enforce_active_subscription
  before insert or update or delete on public.quotations
  for each row execute function app.enforce_active_subscription_trigger('organization_id');

-- -----------------------------------------------------------------------------
-- 5. RLS Policies & Privileges
-- -----------------------------------------------------------------------------

revoke all on table public.quotations from anon, authenticated;
grant select, insert, update, delete on table public.quotations to authenticated;

alter table public.quotations enable row level security;

drop policy if exists quotations_select on public.quotations;
create policy quotations_select on public.quotations
  for select to authenticated
  using (
    app.has_permission(organization_id, 'rentals.view')
    and app.agency_has_feature(organization_id, 'quotations')
  );

drop policy if exists quotations_insert on public.quotations;
create policy quotations_insert on public.quotations
  for insert to authenticated
  with check (
    app.has_permission(organization_id, 'rentals.create')
    and app.agency_has_feature(organization_id, 'quotations')
  );

drop policy if exists quotations_update on public.quotations;
create policy quotations_update on public.quotations
  for update to authenticated
  using (
    app.has_permission(organization_id, 'rentals.update')
    and app.agency_has_feature(organization_id, 'quotations')
  )
  with check (
    app.has_permission(organization_id, 'rentals.update')
    and app.agency_has_feature(organization_id, 'quotations')
  );

drop policy if exists quotations_delete on public.quotations;
create policy quotations_delete on public.quotations
  for delete to authenticated
  using (
    app.has_permission(organization_id, 'rentals.delete')
    and app.agency_has_feature(organization_id, 'quotations')
  );

-- -----------------------------------------------------------------------------
-- 6. Quotation Settings RPC
-- -----------------------------------------------------------------------------

create or replace function public.quotation_update_settings(
  p_organization_id uuid,
  p_prefix          text,
  p_next_number     integer,
  p_terms           text default null
)
returns public.organization_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text := btrim(coalesce(p_prefix, ''));
  v_terms  text := nullif(btrim(coalesce(p_terms, '')), '');
  v_row    public.organization_settings;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_organization_id is null then
    raise exception 'Organization is required.' using errcode = '22023';
  end if;

  if not (
    app.has_permission(p_organization_id, 'organization.update')
    or app.has_permission(p_organization_id, 'rentals.update')
  ) then
    raise exception 'You do not have permission to update quotation settings.' using errcode = '42501';
  end if;

  if not app.agency_has_feature(p_organization_id, 'quotations') then
    raise exception 'Quotations are not enabled for this organization.' using errcode = '42501';
  end if;

  if v_prefix = '' then
    raise exception 'Quotation prefix is required.' using errcode = '22023';
  end if;

  if char_length(v_prefix) > 20 then
    raise exception 'Quotation prefix must be 20 characters or less.' using errcode = '22023';
  end if;

  if p_next_number is null or p_next_number < 1 then
    raise exception 'Next quotation number must be at least 1.' using errcode = '22023';
  end if;

  update public.organization_settings
     set quotation_prefix = v_prefix,
         quotation_next_number = p_next_number,
         quotation_terms = v_terms
   where organization_id = p_organization_id
   returning * into v_row;

  if v_row.organization_id is null then
    raise exception 'Organization settings not found.' using errcode = 'P0002';
  end if;

  return v_row;
end;
$$;

revoke all on function public.quotation_update_settings(uuid, text, integer, text) from public, anon;
grant execute on function public.quotation_update_settings(uuid, text, integer, text) to authenticated;
