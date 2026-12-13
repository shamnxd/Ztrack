-- =============================================================================
-- Per-Agency Extra Limits & Full Feature Overrides (On Any Same Plan)
-- =============================================================================
-- Allows platform admins to:
--   1. Add extra vehicle, team member, or driver quota (`extra_vehicles`,
--      `extra_team_members`, `extra_drivers`) on top of an agency's existing
--      plan limit — or set a custom cap / unlimited (`max_*` = int or null)
--      without switching plans.
--   2. Enable or disable any plan module/capability OR custom add-on for an
--      individual agency via `organization_feature_overrides.overrides`.
--   3. Surface those merged effective limits consistently across
--      `app.agency_plan_limits()`, `public.my_agency_plan_limits()`,
--      `public.agency_plan_overview()`, and DB quota/feature triggers.
-- =============================================================================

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
    'finance_receipts'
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

create or replace function app.merge_agency_limits(
  p_plan_limits jsonb,
  p_overrides   jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_plan       jsonb := coalesce(p_plan_limits, '{}'::jsonb);
  v_ovr        jsonb := coalesce(p_overrides, '{}'::jsonb);
  v_out        jsonb := v_plan || v_ovr;
  v_max_keys   text[] := array['max_vehicles', 'max_team_members', 'max_drivers'];
  v_extra_keys text[] := array['extra_vehicles', 'extra_team_members', 'extra_drivers'];
  v_max_key    text;
  v_extra_key  text;
  v_base_raw   text;
  v_extra_raw  text;
  i            integer;
begin
  for i in 1..3 loop
    v_max_key := v_max_keys[i];
    v_extra_key := v_extra_keys[i];

    -- Explicit `max_*` override (numeric cap or JSON null for unlimited) takes precedence.
    if not (v_ovr ? v_max_key) then
      v_extra_raw := nullif(btrim(coalesce(v_ovr->>v_extra_key, '')), '');
      if v_extra_raw is not null and v_extra_raw ~ '^\d{1,7}$' then
        v_base_raw := nullif(btrim(coalesce(v_plan->>v_max_key, '')), '');
        if v_base_raw is not null and v_base_raw ~ '^\d{1,7}$' then
          v_out := v_out || jsonb_build_object(
            v_max_key,
            v_base_raw::integer + v_extra_raw::integer
          );
        end if;
      end if;
    end if;
  end loop;

  return v_out;
end;
$$;

revoke all on function app.merge_agency_limits(jsonb, jsonb) from public, anon;
grant execute on function app.merge_agency_limits(jsonb, jsonb) to authenticated, service_role;

create or replace function app.agency_plan_limits(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select
    app.merge_agency_limits(p.limits, fo.overrides)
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
    app.merge_agency_limits(p.limits, fo.overrides) as limits
  from public.organization_members m
  left join public.platform_subscriptions s on s.organization_id = m.organization_id
  left join public.platform_plans p on p.id = s.plan_id
  left join public.organization_feature_overrides fo on fo.organization_id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

revoke all on function public.my_agency_plan_limits() from public, anon;
grant execute on function public.my_agency_plan_limits() to authenticated;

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
  support_email                    text,
  cancel_at_period_end             boolean,
  trial_used                       boolean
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
    app.merge_agency_limits(plan.limits, fo.overrides),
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
    settings.support_email,
    coalesce(sub.cancel_at_period_end, false),
    (sub.trial_used_at is not null)
  from (select 1) one
  left join public.platform_subscriptions sub on sub.organization_id = p_organization_id
  left join public.platform_plans plan on plan.id = sub.plan_id
  left join public.platform_plans pending on pending.id = sub.pending_plan_id
  left join public.organization_feature_overrides fo on fo.organization_id = p_organization_id
  left join public.platform_settings settings on settings.id;
end;
$$;

revoke all on function public.agency_plan_overview(uuid) from public, anon;
grant execute on function public.agency_plan_overview(uuid) to authenticated;
