-- =============================================================================
-- 20261205020000_complete_plan_limits_and_gating.sql
--
-- Closes subscription-plan limit & module gating gaps:
--   1. Extends `app.normalize_plan_limits(jsonb)` with `max_drivers` and ALL
--      17 module/capability boolean flags defined in `PLAN_FEATURES`.
--   2. Adds `app.enforce_driver_plan_limit()` trigger to cap active drivers
--      when `max_drivers` is set on the agency's subscription plan.
--   3. Attaches `app.enforce_plan_feature_trigger()` to all remaining gated
--      module tables (`drivers`, `ap_bills`, `maintenance_records`,
--      `tolls_and_fines`, `invoices`).
--   4. Updates `public.agency_plan_overview(uuid)` to also return active
--      `driver_count` alongside `vehicle_count` and `member_count`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Full plan limits & feature flag normalizer (all 17 flags + max_drivers)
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
    'support'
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

-- -----------------------------------------------------------------------------
-- 2. Driver quota trigger (`max_drivers`)
-- -----------------------------------------------------------------------------

create or replace function app.enforce_driver_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limits jsonb;
  v_max    integer;
  v_count  integer;
begin
  if new.archived_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.archived_at is null then
    return new;
  end if;

  v_limits := app.agency_plan_limits(new.organization_id);
  v_max := nullif(btrim(coalesce(v_limits->>'max_drivers', '')), '')::integer;
  if v_max is null then
    return new;
  end if;

  select count(*)::integer into v_count
  from public.drivers d
  where d.organization_id = new.organization_id
    and d.archived_at is null;

  if v_count >= v_max then
    raise exception 'Your current plan allows up to % active drivers. Upgrade your plan on Billing to add more.', v_max
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function app.enforce_driver_plan_limit() from public, anon, authenticated;

drop trigger if exists drivers_enforce_plan_limit on public.drivers;
create trigger drivers_enforce_plan_limit
  before insert or update on public.drivers
  for each row execute function app.enforce_driver_plan_limit();

-- -----------------------------------------------------------------------------
-- 3. Database-level feature gating triggers on Phase 1 & Phase 2 modules
-- -----------------------------------------------------------------------------

drop trigger if exists drivers_enforce_plan_feature on public.drivers;
create trigger drivers_enforce_plan_feature
  before insert or update on public.drivers
  for each row execute function app.enforce_plan_feature_trigger('drivers', 'Driver management');

drop trigger if exists ap_bills_enforce_plan_feature on public.ap_bills;
create trigger ap_bills_enforce_plan_feature
  before insert or update on public.ap_bills
  for each row execute function app.enforce_plan_feature_trigger('accounts_payable', 'Accounts payable');

drop trigger if exists maintenance_records_enforce_plan_feature on public.maintenance_records;
create trigger maintenance_records_enforce_plan_feature
  before insert or update on public.maintenance_records
  for each row execute function app.enforce_plan_feature_trigger('maintenance', 'Maintenance & service');

drop trigger if exists tolls_and_fines_enforce_plan_feature on public.tolls_and_fines;
create trigger tolls_and_fines_enforce_plan_feature
  before insert or update on public.tolls_and_fines
  for each row execute function app.enforce_plan_feature_trigger('tolls_and_fines', 'Tolls & traffic fines');

drop trigger if exists invoices_enforce_plan_feature on public.invoices;
create trigger invoices_enforce_plan_feature
  before insert or update on public.invoices
  for each row execute function app.enforce_plan_feature_trigger('invoices', 'Invoices & credit notes');

-- -----------------------------------------------------------------------------
-- 4. Return active `driver_count` in `public.agency_plan_overview`
-- -----------------------------------------------------------------------------

drop function if exists public.agency_plan_overview(uuid);

create function public.agency_plan_overview(p_organization_id uuid)
returns table (
  plan_id                          uuid,
  plan_name                        text,
  plan_description                 text,
  amount_minor                     bigint,
  currency                         public.currency_code,
  billing_interval                 public.billing_interval,
  trial_days                       integer,
  features                         jsonb,
  limits                           jsonb,
  vehicle_count                    integer,
  member_count                     integer,
  driver_count                     integer,
  status                           public.subscription_status,
  provider                         text,
  current_period_end               timestamptz,
  pending_plan_id                  uuid,
  pending_plan_name                text,
  pending_razorpay_subscription_id text,
  company_name                     text,
  support_email                    text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_agency_owner(p_organization_id);

  return query
  select
    sub.plan_id,
    plan.name,
    plan.description,
    plan.amount_minor,
    plan.currency,
    plan.billing_interval,
    coalesce(plan.trial_days, 0),
    coalesce(plan.features, '[]'::jsonb),
    coalesce(plan.limits, '{}'::jsonb),
    (select count(*)::integer from public.vehicles v
      where v.organization_id = p_organization_id and v.archived_at is null),
    (select count(*)::integer from public.organization_members m
      where m.organization_id = p_organization_id and m.status = 'active'),
    (select count(*)::integer from public.drivers d
      where d.organization_id = p_organization_id and d.archived_at is null),
    sub.status,
    sub.provider,
    sub.current_period_end,
    sub.pending_plan_id,
    pending.name,
    sub.pending_razorpay_subscription_id,
    settings.company_name,
    settings.support_email
  from (select 1) one
  left join public.platform_subscriptions sub on sub.organization_id = p_organization_id
  left join public.platform_plans plan on plan.id = sub.plan_id
  left join public.platform_plans pending on pending.id = sub.pending_plan_id
  left join public.platform_settings settings on settings.id;
end;
$$;

revoke all on function public.agency_plan_overview(uuid) from public, anon;
grant execute on function public.agency_plan_overview(uuid) to authenticated;
