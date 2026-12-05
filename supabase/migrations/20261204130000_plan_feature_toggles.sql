-- =============================================================================
-- Plan feature toggles (modules & capabilities per subscription plan)
--
-- Extends `platform_plans.limits` with explicit boolean toggles for:
--   - calendar
--   - expenses
--   - financing
--   - gps_tracking
--   - reports
--   - pdf_contracts
--   - csv_exports
--   - custom_branding
--
-- Missing keys default to true so existing plans remain unaffected unless an
-- admin explicitly turns a feature off.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Extend app.normalize_plan_limits with all 8 feature toggles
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
  v_vehicles      integer;
  v_members       integer;
  v_flag_key      text;
  v_flag_keys     text[] := array[
    'calendar',
    'expenses',
    'financing',
    'gps_tracking',
    'reports',
    'pdf_contracts',
    'csv_exports',
    'custom_branding'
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

  foreach v_flag_key in array v_flag_keys loop
    if p_limits ? v_flag_key and jsonb_typeof(p_limits->v_flag_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_flag_key, (p_limits->>v_flag_key)::boolean);
    end if;
  end loop;

  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Member-scoped read helper so any active member receives active plan limits
-- -----------------------------------------------------------------------------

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
    coalesce(p.limits, '{}'::jsonb) as limits
  from public.organization_members m
  left join public.platform_subscriptions s on s.organization_id = m.organization_id
  left join public.platform_plans p on p.id = s.plan_id
  where m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

comment on function public.my_agency_plan_limits() is
  'Returns active plan limits and feature flags for every organization the caller actively belongs to.';

revoke all on function public.my_agency_plan_limits() from public, anon;
grant execute on function public.my_agency_plan_limits() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Database-level enforcement for disabled modules
-- -----------------------------------------------------------------------------

create or replace function app.agency_has_feature(p_organization_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (app.agency_plan_limits(p_organization_id)->>p_feature)::boolean,
    true
  );
$$;

create or replace function app.enforce_plan_feature_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feature text := tg_argv[0];
  v_label   text := tg_argv[1];
begin
  if not app.agency_has_feature(new.organization_id, v_feature) then
    raise exception '% is not included in your current plan. Upgrade your plan on Billing to use it.', v_label
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function app.agency_has_feature(uuid, text) from public, anon, authenticated;
revoke all on function app.enforce_plan_feature_trigger() from public, anon, authenticated;

drop trigger if exists gps_provider_connections_enforce_plan_feature on public.gps_provider_connections;
create trigger gps_provider_connections_enforce_plan_feature
  before insert or update on public.gps_provider_connections
  for each row execute function app.enforce_plan_feature_trigger('gps_tracking', 'GPS tracking');

drop trigger if exists financing_agreements_enforce_plan_feature on public.financing_agreements;
create trigger financing_agreements_enforce_plan_feature
  before insert on public.financing_agreements
  for each row execute function app.enforce_plan_feature_trigger('financing', 'Vehicle financing');

drop trigger if exists expenses_enforce_plan_feature on public.expenses;
create trigger expenses_enforce_plan_feature
  before insert on public.expenses
  for each row execute function app.enforce_plan_feature_trigger('expenses', 'Fleet expenses');

-- Confirm anon cannot execute the new function.
do $$
declare
  v_offenders text;
begin
  select string_agg(p.proname, ', ' order by p.proname)
    into v_offenders
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('my_agency_plan_limits')
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
