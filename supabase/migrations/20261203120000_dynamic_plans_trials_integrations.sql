-- =============================================================================
-- Dynamic SaaS plans (trials, feature bullets, limits), public pricing catalog,
-- plan limit enforcement, and server-side Razorpay integration credentials.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Server-only payment integration credentials (Razorpay connect/disconnect)
-- -----------------------------------------------------------------------------

create table if not exists public.platform_integrations (
  provider        text primary key check (provider in ('razorpay')),
  is_enabled      boolean not null default false,
  key_id          text,
  key_secret      text,
  webhook_secret  text,
  mode            text check (mode is null or mode in ('test', 'live')),
  connected_at    timestamptz,
  disconnected_at timestamptz,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references auth.users (id) on delete set null
);

comment on table public.platform_integrations is
  'Server-side payment gateway credentials managed by platform admins via Edge Functions. Never readable by browser roles.';

alter table public.platform_integrations enable row level security;

revoke all on table public.platform_integrations from public, anon, authenticated;
grant select, insert, update, delete on table public.platform_integrations to service_role;

drop policy if exists platform_integrations_no_client on public.platform_integrations;
create policy platform_integrations_no_client on public.platform_integrations
  for select to authenticated using (false);

-- -----------------------------------------------------------------------------
-- 2. Dynamic plan attributes: trials, badges, feature list, and resource limits
-- -----------------------------------------------------------------------------

alter table public.platform_plans
  add column if not exists trial_days integer not null default 0,
  add column if not exists badge_text text,
  add column if not exists is_highlighted boolean not null default false,
  add column if not exists features jsonb not null default '[]'::jsonb,
  add column if not exists limits jsonb not null default '{}'::jsonb;

alter table public.platform_plans
  drop constraint if exists platform_plans_trial_days_check;
alter table public.platform_plans
  add constraint platform_plans_trial_days_check
  check (trial_days >= 0 and trial_days <= 365);

alter table public.platform_plans
  drop constraint if exists platform_plans_badge_length_check;
alter table public.platform_plans
  add constraint platform_plans_badge_length_check
  check (badge_text is null or char_length(btrim(badge_text)) <= 40);

alter table public.platform_plans
  drop constraint if exists platform_plans_features_array_check;
alter table public.platform_plans
  add constraint platform_plans_features_array_check
  check (jsonb_typeof(features) = 'array' and jsonb_array_length(features) <= 20);

alter table public.platform_plans
  drop constraint if exists platform_plans_limits_object_check;
alter table public.platform_plans
  add constraint platform_plans_limits_object_check
  check (jsonb_typeof(limits) = 'object');

-- Backfill non-empty starter bullets on existing default free plan if empty
update public.platform_plans
set features = jsonb_build_array(
      'Rentals, PDF contracts & handover logs',
      'Customer and driver records',
      'Payments, deposits & fleet expenses'
    )
where is_default
  and jsonb_array_length(features) = 0;

-- -----------------------------------------------------------------------------
-- 3. Normalization helpers & operational plan limit enforcement
-- -----------------------------------------------------------------------------

create or replace function app.normalize_plan_features(p_features jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_result jsonb := '[]'::jsonb;
  v_item   text;
begin
  if p_features is null then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p_features) <> 'array' then
    raise exception 'Features must be a list of lines.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_features) > 20 then
    raise exception 'Keep each plan to 20 features or fewer.' using errcode = '22023';
  end if;

  for v_item in
    select btrim(value)
    from jsonb_array_elements_text(p_features) as value
    where btrim(value) <> ''
  loop
    if char_length(v_item) > 120 then
      raise exception 'Keep each feature line under 120 characters.' using errcode = '22023';
    end if;
    v_result := v_result || to_jsonb(v_item);
  end loop;

  return v_result;
end;
$$;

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

  if p_limits ? 'gps_tracking' and jsonb_typeof(p_limits->'gps_tracking') = 'boolean' then
    v_out := v_out || jsonb_build_object('gps_tracking', (p_limits->>'gps_tracking')::boolean);
  end if;
  if p_limits ? 'financing' and jsonb_typeof(p_limits->'financing') = 'boolean' then
    v_out := v_out || jsonb_build_object('financing', (p_limits->>'financing')::boolean);
  end if;
  if p_limits ? 'reports' and jsonb_typeof(p_limits->'reports') = 'boolean' then
    v_out := v_out || jsonb_build_object('reports', (p_limits->>'reports')::boolean);
  end if;

  return v_out;
end;
$$;

create or replace function app.agency_plan_limits(p_organization_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.limits, '{}'::jsonb)
  from public.platform_subscriptions s
  join public.platform_plans p on p.id = s.plan_id
  where s.organization_id = p_organization_id
  limit 1;
$$;

create or replace function app.enforce_vehicle_plan_limit()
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

  v_limits := app.agency_plan_limits(new.organization_id);
  v_max := nullif(btrim(coalesce(v_limits->>'max_vehicles', '')), '')::integer;
  if v_max is null then
    return new;
  end if;

  select count(*)::integer into v_count
  from public.vehicles v
  where v.organization_id = new.organization_id
    and v.archived_at is null;

  if v_count >= v_max then
    raise exception 'Your current plan allows up to % active vehicles. Upgrade your plan on Billing to add more.', v_max
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create or replace function app.enforce_team_member_plan_limit()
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
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;

  v_limits := app.agency_plan_limits(new.organization_id);
  v_max := nullif(btrim(coalesce(v_limits->>'max_team_members', '')), '')::integer;
  if v_max is null then
    return new;
  end if;

  select count(*)::integer into v_count
  from public.organization_members m
  where m.organization_id = new.organization_id
    and m.status = 'active';

  if v_count >= v_max then
    raise exception 'Your current plan allows up to % team members. Upgrade your plan on Billing to add more.', v_max
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create or replace function app.enforce_team_invitation_plan_limit()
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
  if new.accepted_at is not null or new.revoked_at is not null then
    return new;
  end if;

  v_limits := app.agency_plan_limits(new.organization_id);
  v_max := nullif(btrim(coalesce(v_limits->>'max_team_members', '')), '')::integer;
  if v_max is null then
    return new;
  end if;

  select (
    (select count(*)::integer from public.organization_members m
      where m.organization_id = new.organization_id and m.status = 'active') +
    (select count(*)::integer from public.organization_invitations i
      where i.organization_id = new.organization_id
        and i.accepted_at is null
        and i.revoked_at is null
        and i.expires_at > now())
  ) into v_count;

  if v_count >= v_max then
    raise exception 'Your current plan allows up to % team seats including pending invitations. Upgrade your plan on Billing to invite more members.', v_max
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function app.normalize_plan_features(jsonb) from public, anon, authenticated;
revoke all on function app.normalize_plan_limits(jsonb) from public, anon, authenticated;
revoke all on function app.agency_plan_limits(uuid) from public, anon, authenticated;
revoke all on function app.enforce_vehicle_plan_limit() from public, anon, authenticated;
revoke all on function app.enforce_team_member_plan_limit() from public, anon, authenticated;
revoke all on function app.enforce_team_invitation_plan_limit() from public, anon, authenticated;

drop trigger if exists vehicles_enforce_plan_limit on public.vehicles;
create trigger vehicles_enforce_plan_limit
  before insert on public.vehicles
  for each row execute function app.enforce_vehicle_plan_limit();

drop trigger if exists organization_members_enforce_plan_limit on public.organization_members;
create trigger organization_members_enforce_plan_limit
  before insert or update on public.organization_members
  for each row execute function app.enforce_team_member_plan_limit();

drop trigger if exists organization_invitations_enforce_plan_limit on public.organization_invitations;
create trigger organization_invitations_enforce_plan_limit
  before insert on public.organization_invitations
  for each row execute function app.enforce_team_invitation_plan_limit();

-- -----------------------------------------------------------------------------
-- 4. Public pricing catalog RPC + updated admin & agency plan RPCs
-- -----------------------------------------------------------------------------

create or replace function public.public_pricing_plans()
returns table (
  id               uuid,
  name             text,
  description      text,
  amount_minor     bigint,
  currency         public.currency_code,
  billing_interval public.billing_interval,
  interval_count   integer,
  trial_days       integer,
  badge_text       text,
  is_highlighted   boolean,
  is_default       boolean,
  sort_order       integer,
  features         jsonb,
  limits           jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.name,
    p.description,
    p.amount_minor,
    p.currency,
    p.billing_interval,
    p.interval_count,
    p.trial_days,
    p.badge_text,
    p.is_highlighted,
    p.is_default,
    p.sort_order,
    p.features,
    p.limits
  from public.platform_plans p
  where p.is_active
  order by p.sort_order, p.amount_minor, p.name;
$$;

revoke all on function public.public_pricing_plans() from public;
grant execute on function public.public_pricing_plans() to anon, authenticated;

drop function if exists public.platform_list_plans();

create function public.platform_list_plans()
returns table (
  id               uuid,
  name             text,
  description      text,
  amount_minor     bigint,
  currency         public.currency_code,
  billing_interval public.billing_interval,
  interval_count   integer,
  trial_days       integer,
  badge_text       text,
  is_highlighted   boolean,
  features         jsonb,
  limits           jsonb,
  is_active        boolean,
  is_default       boolean,
  sort_order       integer,
  subscriber_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  select
    p.id,
    p.name,
    p.description,
    p.amount_minor,
    p.currency,
    p.billing_interval,
    p.interval_count,
    p.trial_days,
    p.badge_text,
    p.is_highlighted,
    p.features,
    p.limits,
    p.is_active,
    p.is_default,
    p.sort_order,
    (select count(*)::integer from public.platform_subscriptions s where s.plan_id = p.id)
  from public.platform_plans p
  order by p.is_active desc, p.sort_order, p.amount_minor, p.name;
end;
$$;

drop function if exists public.platform_create_plan(text, text, bigint, text, public.billing_interval);

create function public.platform_create_plan(
  p_name             text,
  p_description      text,
  p_amount_minor     bigint,
  p_currency         text,
  p_billing_interval public.billing_interval,
  p_trial_days       integer default 0,
  p_badge_text       text default null,
  p_is_highlighted   boolean default false,
  p_features         jsonb default '[]'::jsonb,
  p_limits           jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id         uuid;
  v_name       text := btrim(coalesce(p_name, ''));
  v_trial_days integer := coalesce(p_trial_days, 0);
  v_badge      text := nullif(btrim(coalesce(p_badge_text, '')), '');
  v_features   jsonb := app.normalize_plan_features(p_features);
  v_limits     jsonb := app.normalize_plan_limits(p_limits);
begin
  perform app.assert_platform_operator();

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a plan name between 2 and 80 characters.' using errcode = '22023';
  end if;
  if p_amount_minor is null or p_amount_minor < 0 then
    raise exception 'Enter a price of zero or more.' using errcode = '22023';
  end if;
  if p_billing_interval not in ('month', 'year') then
    raise exception 'A plan is billed monthly or yearly.' using errcode = '22023';
  end if;
  if v_trial_days < 0 or v_trial_days > 365 then
    raise exception 'Trial days must be between 0 and 365.' using errcode = '22023';
  end if;
  if p_amount_minor = 0 and v_trial_days > 0 then
    raise exception 'Free plans cannot have a trial period.' using errcode = '22023';
  end if;
  if v_badge is not null and char_length(v_badge) > 40 then
    raise exception 'Keep the badge label under 40 characters.' using errcode = '22023';
  end if;

  insert into public.platform_plans (
    name,
    description,
    amount_minor,
    currency,
    billing_interval,
    interval_count,
    trial_days,
    badge_text,
    is_highlighted,
    features,
    limits,
    sort_order
  ) values (
    v_name,
    nullif(btrim(coalesce(p_description, '')), ''),
    p_amount_minor,
    upper(btrim(coalesce(p_currency, '')))::public.currency_code,
    p_billing_interval,
    1,
    v_trial_days,
    v_badge,
    coalesce(p_is_highlighted, false),
    v_features,
    v_limits,
    (select coalesce(max(p.sort_order), 0) + 1 from public.platform_plans p)
  )
  returning id into v_id;

  perform app.record_platform_admin_event(
    'plan_created',
    null,
    null,
    v_id,
    jsonb_build_object(
      'name', v_name,
      'amount_minor', p_amount_minor,
      'interval', p_billing_interval,
      'trial_days', v_trial_days
    )
  );

  return v_id;
exception
  when unique_violation then
    raise exception 'A plan with that name already exists.' using errcode = '23505';
  when check_violation then
    raise exception 'Enter a three-letter currency and a monthly or yearly price.' using errcode = '22023';
end;
$$;

drop function if exists public.platform_update_plan(uuid, text, text, integer);

create function public.platform_update_plan(
  p_plan_id        uuid,
  p_name           text,
  p_description    text,
  p_sort_order     integer,
  p_trial_days     integer default null,
  p_badge_text     text default null,
  p_is_highlighted boolean default null,
  p_features       jsonb default null,
  p_limits         jsonb default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_name, ''));
  v_existing public.platform_plans%rowtype;
  v_trial    integer;
  v_features jsonb;
  v_limits   jsonb;
begin
  perform app.assert_platform_operator();

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a plan name between 2 and 80 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 280 then
    raise exception 'Keep the description under 280 characters.' using errcode = '22023';
  end if;

  select * into v_existing from public.platform_plans p where p.id = p_plan_id;
  if not found then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;

  v_trial := coalesce(p_trial_days, v_existing.trial_days);
  if v_trial < 0 or v_trial > 365 then
    raise exception 'Trial days must be between 0 and 365.' using errcode = '22023';
  end if;
  if v_existing.amount_minor = 0 and v_trial > 0 then
    raise exception 'Free plans cannot have a trial period.' using errcode = '22023';
  end if;

  if p_badge_text is not null and char_length(btrim(p_badge_text)) > 40 then
    raise exception 'Keep the badge label under 40 characters.' using errcode = '22023';
  end if;

  v_features := case
    when p_features is null then v_existing.features
    else app.normalize_plan_features(p_features)
  end;
  v_limits := case
    when p_limits is null then v_existing.limits
    else app.normalize_plan_limits(p_limits)
  end;

  update public.platform_plans
     set name = v_name,
         description = nullif(btrim(coalesce(p_description, '')), ''),
         sort_order = coalesce(p_sort_order, sort_order),
         trial_days = v_trial,
         badge_text = case
           when p_badge_text is null then badge_text
           else nullif(btrim(p_badge_text), '')
         end,
         is_highlighted = coalesce(p_is_highlighted, is_highlighted),
         features = v_features,
         limits = v_limits
   where id = p_plan_id;

  perform app.record_platform_admin_event(
    'plan_updated',
    null,
    null,
    p_plan_id,
    jsonb_build_object('name', v_name)
  );
exception
  when unique_violation then
    raise exception 'A plan with that name already exists.' using errcode = '23505';
end;
$$;

drop function if exists public.agency_available_plans(uuid);

create function public.agency_available_plans(p_organization_id uuid)
returns table (
  id               uuid,
  name             text,
  description      text,
  amount_minor     bigint,
  currency         public.currency_code,
  billing_interval public.billing_interval,
  trial_days       integer,
  badge_text       text,
  is_highlighted   boolean,
  features         jsonb,
  limits           jsonb,
  is_default       boolean,
  is_current       boolean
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
    p.id,
    p.name,
    p.description,
    p.amount_minor,
    p.currency,
    p.billing_interval,
    p.trial_days,
    p.badge_text,
    p.is_highlighted,
    p.features,
    p.limits,
    p.is_default,
    exists (
      select 1 from public.platform_subscriptions s
      where s.organization_id = p_organization_id and s.plan_id = p.id
    )
  from public.platform_plans p
  where p.is_active
  order by p.sort_order, p.amount_minor, p.name;
end;
$$;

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

-- -----------------------------------------------------------------------------
-- 5. Grants
-- -----------------------------------------------------------------------------

revoke all on function public.platform_list_plans() from public, anon;
revoke all on function public.platform_create_plan(text, text, bigint, text, public.billing_interval, integer, text, boolean, jsonb, jsonb) from public, anon;
revoke all on function public.platform_update_plan(uuid, text, text, integer, integer, text, boolean, jsonb, jsonb) from public, anon;
revoke all on function public.agency_available_plans(uuid) from public, anon;
revoke all on function public.agency_plan_overview(uuid) from public, anon;

grant execute on function public.platform_list_plans() to authenticated;
grant execute on function public.platform_create_plan(text, text, bigint, text, public.billing_interval, integer, text, boolean, jsonb, jsonb) to authenticated;
grant execute on function public.platform_update_plan(uuid, text, text, integer, integer, text, boolean, jsonb, jsonb) to authenticated;
grant execute on function public.agency_available_plans(uuid) to authenticated;
grant execute on function public.agency_plan_overview(uuid) to authenticated;
