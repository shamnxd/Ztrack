-- =============================================================================
-- Agency subscriptions through Razorpay
--
-- The platform admin creates plans. Every agency starts on the default plan,
-- which is free. An agency owner may buy a paid plan; Razorpay charges it, and
-- the two Edge Functions (agency-subscription and razorpay-webhook) record what
-- Razorpay reports through the service-only functions at the end of this file.
--
-- Nothing here locks an agency out. A failed payment changes a status the
-- owner and the admin can see; every module keeps working.
--
-- Clients still hold no privilege on any platform table. Agencies read their
-- own plan through owner-only functions; the admin reads through functions that
-- call app.assert_platform_operator(); Razorpay writes go through functions only
-- service_role can execute.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Plans: Razorpay plan id, one default plan, display order, fixed price
-- -----------------------------------------------------------------------------

alter table public.platform_plans
  add column if not exists razorpay_plan_id text,
  add column if not exists is_default boolean not null default false,
  add column if not exists sort_order integer not null default 0;

alter table public.platform_plans
  drop constraint if exists platform_plans_razorpay_plan_unique;
alter table public.platform_plans
  add constraint platform_plans_razorpay_plan_unique unique (razorpay_plan_id);

alter table public.platform_plans
  drop constraint if exists platform_plans_default_is_free;
alter table public.platform_plans
  add constraint platform_plans_default_is_free
  check (not is_default or (amount_minor = 0 and is_active));

create unique index if not exists platform_plans_one_default
  on public.platform_plans (is_default) where is_default;

comment on column public.platform_plans.razorpay_plan_id is
  'The Razorpay plan created the first time an agency buys this plan. Null for free plans and for plans nobody has bought.';
comment on column public.platform_plans.is_default is
  'The plan every new agency starts on. Exactly one plan is the default, and it is free.';

/*
 * A plan's price never changes once it exists. Razorpay plans are immutable,
 * and an agency that bought a plan must never be repriced by an edit: a new
 * price is a new plan.
 */
create or replace function app.freeze_platform_plan_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.amount_minor is distinct from old.amount_minor
     or new.currency is distinct from old.currency
     or new.billing_interval is distinct from old.billing_interval
     or new.interval_count is distinct from old.interval_count then
    raise exception 'A plan''s price and billing interval cannot change. Create a new plan instead.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function app.freeze_platform_plan_price() from public, anon, authenticated;

drop trigger if exists platform_plans_freeze_price on public.platform_plans;
create trigger platform_plans_freeze_price
  before update on public.platform_plans
  for each row execute function app.freeze_platform_plan_price();

-- The Free plan. An existing active free plan becomes the default if there is one.
do $$
declare
  v_plan uuid;
begin
  if exists (select 1 from public.platform_plans where is_default) then
    return;
  end if;

  select p.id into v_plan
  from public.platform_plans p
  where p.amount_minor = 0 and p.is_active
  order by p.created_at
  limit 1;

  if v_plan is null then
    insert into public.platform_plans (
      name, description, amount_minor, currency, billing_interval, interval_count, sort_order
    ) values (
      case when exists (select 1 from public.platform_plans where name = 'Free')
           then 'Free plan' else 'Free' end,
      'Every module, for getting started.',
      0, 'INR', 'month', 1, 0
    )
    returning id into v_plan;
  end if;

  update public.platform_plans set is_default = true where id = v_plan;
end
$$;

create or replace function app.default_platform_plan()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.platform_plans p where p.is_default limit 1;
$$;

revoke all on function app.default_platform_plan() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Subscriptions: who pays how, the Razorpay subscription, and a pending one
-- -----------------------------------------------------------------------------

alter table public.platform_subscriptions
  add column if not exists provider text not null default 'manual',
  add column if not exists razorpay_subscription_id text,
  add column if not exists current_period_end timestamptz,
  add column if not exists pending_plan_id uuid references public.platform_plans (id),
  add column if not exists pending_razorpay_subscription_id text,
  add column if not exists updated_by uuid references auth.users (id) on delete set null;

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_provider_check;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_provider_check
  check (provider in ('free', 'razorpay', 'manual'));

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_status_check;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_status_check
  check (status in ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'canceled'));

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_razorpay_unique;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_razorpay_unique unique (razorpay_subscription_id);

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_pending_unique;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_pending_unique unique (pending_razorpay_subscription_id);

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_razorpay_has_id;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_razorpay_has_id
  check ((provider = 'razorpay') = (razorpay_subscription_id is not null));

alter table public.platform_subscriptions
  drop constraint if exists platform_subscriptions_pending_pair;
alter table public.platform_subscriptions
  add constraint platform_subscriptions_pending_pair
  check ((pending_plan_id is null) = (pending_razorpay_subscription_id is null));

comment on column public.platform_subscriptions.provider is
  'free: a zero-price plan. razorpay: Razorpay charges it. manual: the admin assigned it and collects outside Ztrack.';
comment on column public.platform_subscriptions.pending_razorpay_subscription_id is
  'A Razorpay subscription the owner started but has not paid yet. It replaces the current plan only once Razorpay confirms it.';

-- Every new agency starts on the default plan.
create or replace function app.assign_default_platform_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid := app.default_platform_plan();
begin
  if v_plan is not null then
    insert into public.platform_subscriptions (organization_id, plan_id, status, provider)
    values (new.id, v_plan, 'active', 'free')
    on conflict (organization_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function app.assign_default_platform_plan() from public, anon, authenticated;

drop trigger if exists organizations_assign_default_plan on public.organizations;
create trigger organizations_assign_default_plan
  after insert on public.organizations
  for each row execute function app.assign_default_platform_plan();

-- Agencies that have no plan yet move to Free.
insert into public.platform_subscriptions (organization_id, plan_id, status, provider)
select o.id, app.default_platform_plan(), 'active', 'free'
from public.organizations o
where not exists (
  select 1 from public.platform_subscriptions s where s.organization_id = o.id
);

-- An existing assignment to a zero-price plan is a free plan.
update public.platform_subscriptions s
   set provider = 'free'
  from public.platform_plans p
 where p.id = s.plan_id and p.amount_minor = 0 and s.provider = 'manual';

-- -----------------------------------------------------------------------------
-- 3. Payments, webhook de-duplication, platform settings
-- -----------------------------------------------------------------------------

create table if not exists public.platform_payments (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid not null references public.organizations (id) on delete cascade,
  plan_id                  uuid references public.platform_plans (id),
  amount_minor             bigint not null check (amount_minor >= 0),
  currency                 public.currency_code not null,
  status                   text not null
    check (status in ('created', 'authorized', 'captured', 'failed', 'refunded')),
  razorpay_payment_id      text not null unique,
  razorpay_subscription_id text,
  failure_reason           text check (failure_reason is null or char_length(failure_reason) <= 500),
  paid_at                  timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index if not exists platform_payments_organization_idx
  on public.platform_payments (organization_id, created_at desc);
create index if not exists platform_payments_created_idx
  on public.platform_payments (created_at desc);

comment on table public.platform_payments is
  'Razorpay charges for agency subscriptions. Written only by the Razorpay Edge Functions.';

create table if not exists public.platform_webhook_events (
  event_id    text primary key check (char_length(event_id) between 1 and 200),
  event_type  text not null,
  received_at timestamptz not null default now()
);

comment on table public.platform_webhook_events is
  'Razorpay webhook event ids already processed, so a redelivered event is applied once.';

create table if not exists public.platform_settings (
  id                 boolean primary key default true check (id),
  company_name       text check (company_name is null or char_length(company_name) between 1 and 120),
  support_email      text check (support_email is null or char_length(support_email) <= 254),
  last_webhook_at    timestamptz,
  last_webhook_event text,
  updated_at         timestamptz not null default now()
);

insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

comment on table public.platform_settings is
  'One row. What agencies see about who sells Ztrack, and when Razorpay last called.';

alter table public.platform_payments enable row level security;
alter table public.platform_webhook_events enable row level security;
alter table public.platform_settings enable row level security;

revoke all on table public.platform_payments from public, anon, authenticated;
revoke all on table public.platform_webhook_events from public, anon, authenticated;
revoke all on table public.platform_settings from public, anon, authenticated;

drop policy if exists platform_payments_no_client on public.platform_payments;
create policy platform_payments_no_client on public.platform_payments
  for select to authenticated using (false);

drop policy if exists platform_webhook_events_no_client on public.platform_webhook_events;
create policy platform_webhook_events_no_client on public.platform_webhook_events
  for select to authenticated using (false);

drop policy if exists platform_settings_no_client on public.platform_settings;
create policy platform_settings_no_client on public.platform_settings
  for select to authenticated using (false);

drop trigger if exists platform_payments_set_updated_at on public.platform_payments;
create trigger platform_payments_set_updated_at
  before update on public.platform_payments
  for each row execute function app.set_updated_at();

drop trigger if exists platform_settings_set_updated_at on public.platform_settings;
create trigger platform_settings_set_updated_at
  before update on public.platform_settings
  for each row execute function app.set_updated_at();

-- The Edge Functions read plans and subscriptions with the service role.
grant select, update on table public.platform_plans to service_role;
grant select on table public.platform_subscriptions to service_role;
grant select on table public.platform_settings to service_role;
-- A webhook whose processing failed releases its claim, so Razorpay's retry is applied.
grant delete on table public.platform_webhook_events to service_role;

-- -----------------------------------------------------------------------------
-- 4. Agency side (owner only, the same rule as billing.manage)
-- -----------------------------------------------------------------------------

create or replace function app.assert_agency_owner(p_organization_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;
  if not app.has_min_role(p_organization_id, 'owner') then
    raise exception 'Only the agency owner can manage the subscription.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function app.assert_agency_owner(uuid) from public, anon;

create or replace function public.agency_plan_overview(p_organization_id uuid)
returns table (
  plan_id                          uuid,
  plan_name                        text,
  plan_description                 text,
  amount_minor                     bigint,
  currency                         public.currency_code,
  billing_interval                 public.billing_interval,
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

create or replace function public.agency_available_plans(p_organization_id uuid)
returns table (
  id               uuid,
  name             text,
  description      text,
  amount_minor     bigint,
  currency         public.currency_code,
  billing_interval public.billing_interval,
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

create or replace function public.agency_payment_history(
  p_organization_id uuid,
  p_limit           integer default 24
)
returns table (
  id                  uuid,
  plan_name           text,
  amount_minor        bigint,
  currency            public.currency_code,
  status              text,
  razorpay_payment_id text,
  failure_reason      text,
  paid_at             timestamptz,
  created_at          timestamptz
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
    pay.id,
    plan.name,
    pay.amount_minor,
    pay.currency,
    pay.status,
    pay.razorpay_payment_id,
    pay.failure_reason,
    pay.paid_at,
    pay.created_at
  from public.platform_payments pay
  left join public.platform_plans plan on plan.id = pay.plan_id
  where pay.organization_id = p_organization_id
  order by pay.created_at desc, pay.id
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin side
-- -----------------------------------------------------------------------------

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
    p.is_active,
    p.is_default,
    p.sort_order,
    (select count(*)::integer from public.platform_subscriptions s where s.plan_id = p.id)
  from public.platform_plans p
  order by p.is_active desc, p.sort_order, p.amount_minor, p.name;
end;
$$;

create or replace function public.platform_create_plan(
  p_name             text,
  p_description      text,
  p_amount_minor     bigint,
  p_currency         text,
  p_billing_interval public.billing_interval
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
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

  insert into public.platform_plans (
    name, description, amount_minor, currency, billing_interval, interval_count, sort_order
  ) values (
    v_name,
    nullif(btrim(coalesce(p_description, '')), ''),
    p_amount_minor,
    upper(btrim(coalesce(p_currency, '')))::public.currency_code,
    p_billing_interval,
    1,
    (select coalesce(max(p.sort_order), 0) + 1 from public.platform_plans p)
  )
  returning id into v_id;

  return v_id;
exception
  when unique_violation then
    raise exception 'A plan with that name already exists.' using errcode = '23505';
  when check_violation then
    raise exception 'Enter a three-letter currency and a monthly or yearly price.' using errcode = '22023';
end;
$$;

/** Edits what a plan is called and where it is listed. Never its price. */
create or replace function public.platform_update_plan(
  p_plan_id     uuid,
  p_name        text,
  p_description text,
  p_sort_order  integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  perform app.assert_platform_operator();

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a plan name between 2 and 80 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_description, '')) > 280 then
    raise exception 'Keep the description under 280 characters.' using errcode = '22023';
  end if;

  update public.platform_plans
     set name = v_name,
         description = nullif(btrim(coalesce(p_description, '')), ''),
         sort_order = coalesce(p_sort_order, sort_order)
   where id = p_plan_id;

  if not found then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;
exception
  when unique_violation then
    raise exception 'A plan with that name already exists.' using errcode = '23505';
end;
$$;

create or replace function public.platform_set_plan_active(p_plan_id uuid, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if not coalesce(p_active, false) and exists (
    select 1 from public.platform_plans p where p.id = p_plan_id and p.is_default
  ) then
    raise exception 'The default plan cannot be hidden. Choose another default first.'
      using errcode = '22023';
  end if;

  update public.platform_plans
     set is_active = coalesce(p_active, false)
   where id = p_plan_id;

  if not found then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;
end;
$$;

/** The plan new agencies start on. It must be active and free. */
create or replace function public.platform_set_default_plan(p_plan_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.platform_plans p where p.id = p_plan_id) then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.platform_plans p
    where p.id = p_plan_id and p.is_active and p.amount_minor = 0
  ) then
    raise exception 'The default plan must be visible and free.' using errcode = '22023';
  end if;

  update public.platform_plans set is_default = false where is_default and id <> p_plan_id;
  update public.platform_plans set is_default = true where id = p_plan_id;
end;
$$;

/**
 * Assigns a plan to an agency. A null plan means the default plan.
 *
 * Any Razorpay subscription the agency had is forgotten here, so the caller
 * cancels it at Razorpay first: the agency-subscription function does that
 * before it calls this.
 */
create or replace function public.platform_set_agency_plan(
  p_organization_id uuid,
  p_plan_id         uuid,
  p_status          public.subscription_status
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_plan   uuid := coalesce(p_plan_id, app.default_platform_plan());
  v_amount bigint;
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'Choose a subscription status.' using errcode = '22023';
  end if;

  select p.amount_minor into v_amount
  from public.platform_plans p
  where p.id = v_plan and p.is_active;

  if v_amount is null then
    raise exception 'Choose an active plan.' using errcode = '22023';
  end if;

  insert into public.platform_subscriptions (
    organization_id, plan_id, status, provider, updated_by
  ) values (
    p_organization_id, v_plan, p_status,
    case when v_amount = 0 then 'free' else 'manual' end,
    (select auth.uid())
  )
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = excluded.status,
        provider = excluded.provider,
        razorpay_subscription_id = null,
        current_period_end = null,
        pending_plan_id = null,
        pending_razorpay_subscription_id = null,
        updated_by = excluded.updated_by;
end;
$$;

drop function if exists public.platform_agency_directory();

create function public.platform_agency_directory()
returns table (
  organization_id   uuid,
  name              text,
  owner_email       text,
  signed_up_at      timestamptz,
  plan_id           uuid,
  plan_name         text,
  amount_minor      bigint,
  currency          public.currency_code,
  billing_interval  public.billing_interval,
  interval_count    integer,
  status            public.subscription_status,
  provider          text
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
    org.id,
    org.name,
    (
      select p.email
      from public.organization_members m
      join public.profiles p on p.id = m.user_id
      where m.organization_id = org.id
        and m.role = 'owner'
        and m.status = 'active'
      order by m.joined_at, m.user_id
      limit 1
    ),
    org.created_at,
    sub.plan_id,
    plans.name,
    plans.amount_minor,
    plans.currency,
    plans.billing_interval,
    plans.interval_count,
    sub.status,
    sub.provider
  from public.organizations org
  left join public.platform_subscriptions sub on sub.organization_id = org.id
  left join public.platform_plans plans on plans.id = sub.plan_id
  order by org.created_at desc, org.id;
end;
$$;

drop function if exists public.platform_revenue_summary();

/** Monthly recurring value of paid plans, and what Razorpay collected this month. */
create function public.platform_revenue_summary()
returns table (
  currency                   public.currency_code,
  monthly_recurring_minor    bigint,
  subscription_count         integer,
  collected_this_month_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with recurring as (
    select
      plans.currency as currency,
      sum(
        round(
          case plans.billing_interval
            when 'month' then plans.amount_minor::numeric / plans.interval_count
            when 'year'  then plans.amount_minor::numeric / (12 * plans.interval_count)
          end
        )
      )::bigint as monthly,
      count(*)::integer as subscriptions
    from public.platform_subscriptions sub
    join public.platform_plans plans on plans.id = sub.plan_id
    where sub.status in ('active', 'trialing', 'past_due')
      and plans.amount_minor > 0
    group by plans.currency
  ),
  collected as (
    select pay.currency as currency, sum(pay.amount_minor)::bigint as total
    from public.platform_payments pay
    where pay.status = 'captured'
      and pay.paid_at >= date_trunc('month', now())
    group by pay.currency
  )
  select
    coalesce(r.currency, c.currency),
    coalesce(r.monthly, 0),
    coalesce(r.subscriptions, 0),
    coalesce(c.total, 0)
  from recurring r
  full join collected c on c.currency = r.currency
  order by 1;
end;
$$;

create or replace function public.platform_dashboard_summary()
returns table (
  total_agencies       integer,
  new_agencies_30d     integer,
  paying_agencies      integer,
  free_agencies        integer,
  attention_agencies   integer,
  failed_payments_30d  integer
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
    (select count(*)::integer from public.organizations),
    (select count(*)::integer from public.organizations o
      where o.created_at >= now() - interval '30 days'),
    (select count(*)::integer
       from public.platform_subscriptions s
       join public.platform_plans p on p.id = s.plan_id
      where p.amount_minor > 0 and s.status in ('active', 'trialing', 'past_due')),
    (select count(*)::integer
       from public.platform_subscriptions s
       join public.platform_plans p on p.id = s.plan_id
      where p.amount_minor = 0),
    (select count(*)::integer from public.platform_subscriptions s
      where s.status in ('past_due', 'unpaid')),
    (select count(*)::integer from public.platform_payments pay
      where pay.status = 'failed' and pay.created_at >= now() - interval '30 days');
end;
$$;

/** One agency's account: who owns it, how big it is, and its subscription. */
create or replace function public.platform_agency_detail(p_organization_id uuid)
returns table (
  organization_id          uuid,
  name                     text,
  owner_name               text,
  owner_email              text,
  signed_up_at             timestamptz,
  member_count             integer,
  vehicle_count            integer,
  plan_id                  uuid,
  plan_name                text,
  amount_minor             bigint,
  currency                 public.currency_code,
  billing_interval         public.billing_interval,
  status                   public.subscription_status,
  provider                 text,
  razorpay_subscription_id text,
  current_period_end       timestamptz,
  pending_plan_name        text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  return query
  select
    org.id,
    org.name,
    owner_profile.full_name,
    owner_profile.email,
    org.created_at,
    (select count(*)::integer from public.organization_members m
      where m.organization_id = org.id and m.status = 'active'),
    (select count(*)::integer from public.vehicles v where v.organization_id = org.id),
    sub.plan_id,
    plans.name,
    plans.amount_minor,
    plans.currency,
    plans.billing_interval,
    sub.status,
    sub.provider,
    sub.razorpay_subscription_id,
    sub.current_period_end,
    pending.name
  from public.organizations org
  left join lateral (
    select p.full_name, p.email
    from public.organization_members m
    join public.profiles p on p.id = m.user_id
    where m.organization_id = org.id and m.role = 'owner' and m.status = 'active'
    order by m.joined_at, m.user_id
    limit 1
  ) owner_profile on true
  left join public.platform_subscriptions sub on sub.organization_id = org.id
  left join public.platform_plans plans on plans.id = sub.plan_id
  left join public.platform_plans pending on pending.id = sub.pending_plan_id
  where org.id = p_organization_id;
end;
$$;

create or replace function public.platform_list_payments(
  p_status          text default null,
  p_limit           integer default 100,
  p_organization_id uuid default null
)
returns table (
  id                       uuid,
  organization_id          uuid,
  organization_name        text,
  plan_name                text,
  amount_minor             bigint,
  currency                 public.currency_code,
  status                   text,
  razorpay_payment_id      text,
  razorpay_subscription_id text,
  failure_reason           text,
  paid_at                  timestamptz,
  created_at               timestamptz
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
    pay.id,
    pay.organization_id,
    org.name,
    plan.name,
    pay.amount_minor,
    pay.currency,
    pay.status,
    pay.razorpay_payment_id,
    pay.razorpay_subscription_id,
    pay.failure_reason,
    pay.paid_at,
    pay.created_at
  from public.platform_payments pay
  join public.organizations org on org.id = pay.organization_id
  left join public.platform_plans plan on plan.id = pay.plan_id
  where (p_status is null or pay.status = p_status)
    and (p_organization_id is null or pay.organization_id = p_organization_id)
  order by pay.created_at desc, pay.id
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

create or replace function public.platform_get_settings()
returns table (
  company_name       text,
  support_email      text,
  last_webhook_at    timestamptz,
  last_webhook_event text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  select s.company_name, s.support_email, s.last_webhook_at, s.last_webhook_event
  from public.platform_settings s
  where s.id;
end;
$$;

create or replace function public.platform_update_settings(
  p_company_name  text,
  p_support_email text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name  text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_support_email, ''))), '');
begin
  perform app.assert_platform_operator();

  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Keep the company name under 120 characters.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid support email.' using errcode = '22023';
  end if;

  insert into public.platform_settings (id, company_name, support_email)
  values (true, v_name, v_email)
  on conflict (id) do update
    set company_name = excluded.company_name,
        support_email = excluded.support_email;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Service-only writes (the Razorpay Edge Functions)
--
-- In `public` because the API exposes no other schema, and executable by
-- service_role alone.
-- -----------------------------------------------------------------------------

/**
 * Records what is known about an agency's subscription.
 *
 * With no Razorpay id: moves the agency to a free plan (the default when no
 * plan is given).
 *
 * With a Razorpay id the agency does not have yet: it becomes the agency's
 * pending subscription. It replaces the current plan only when Razorpay
 * reports it active.
 *
 * With the agency's current Razorpay id: updates its status; a canceled
 * subscription moves the agency back to the default plan.
 *
 * Returns the agency, and any older Razorpay subscription this one replaced so
 * the caller can cancel it at Razorpay.
 */
create or replace function public.platform_service_record_subscription(
  p_organization_id          uuid,
  p_plan_id                  uuid,
  p_razorpay_subscription_id text,
  p_status                   public.subscription_status,
  p_current_period_end       timestamptz default null
)
returns table (
  organization_id            uuid,
  superseded_subscription_id text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row        public.platform_subscriptions%rowtype;
  v_plan       uuid;
  v_superseded text;
  v_default    uuid := app.default_platform_plan();
begin
  if p_status is null then
    raise exception 'A status is required.' using errcode = '22023';
  end if;

  -- A free plan.
  if p_razorpay_subscription_id is null then
    if p_organization_id is null then
      raise exception 'An agency is required.' using errcode = '22023';
    end if;
    v_plan := coalesce(p_plan_id, v_default);
    if not exists (
      select 1 from public.platform_plans p
      where p.id = v_plan and p.is_active and p.amount_minor = 0
    ) then
      raise exception 'Only a free plan can be chosen without a payment.' using errcode = '22023';
    end if;

    select * into v_row from public.platform_subscriptions s
    where s.organization_id = p_organization_id
    for update;

    v_superseded := v_row.razorpay_subscription_id;

    insert into public.platform_subscriptions (organization_id, plan_id, status, provider)
    values (p_organization_id, v_plan, 'active', 'free')
    on conflict on constraint platform_subscriptions_pkey do update
      set plan_id = excluded.plan_id,
          status = 'active',
          provider = 'free',
          razorpay_subscription_id = null,
          current_period_end = null,
          pending_plan_id = null,
          pending_razorpay_subscription_id = null,
          updated_by = null;

    return query select p_organization_id, v_superseded;
    return;
  end if;

  select * into v_row from public.platform_subscriptions s
  where s.razorpay_subscription_id = p_razorpay_subscription_id
     or s.pending_razorpay_subscription_id = p_razorpay_subscription_id
  for update;

  -- Not known yet: it becomes the agency's pending subscription.
  if v_row.organization_id is null then
    if p_organization_id is null or p_plan_id is null or p_status in ('canceled', 'unpaid') then
      return;
    end if;
    if not exists (
      select 1 from public.platform_plans p
      where p.id = p_plan_id and p.amount_minor > 0
    ) then
      raise exception 'A Razorpay subscription is for a paid plan.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
      raise exception 'That agency does not exist.' using errcode = 'P0002';
    end if;

    insert into public.platform_subscriptions (organization_id, plan_id, status, provider)
    values (p_organization_id, coalesce(v_default, p_plan_id), 'active', 'free')
    on conflict on constraint platform_subscriptions_pkey do nothing;

    select * into v_row from public.platform_subscriptions s
    where s.organization_id = p_organization_id
    for update;

    v_superseded := v_row.pending_razorpay_subscription_id;

    update public.platform_subscriptions s
       set pending_plan_id = p_plan_id,
           pending_razorpay_subscription_id = p_razorpay_subscription_id
     where s.organization_id = p_organization_id
    returning * into v_row;
  end if;

  if v_row.pending_razorpay_subscription_id = p_razorpay_subscription_id then
    if p_status in ('active', 'trialing', 'past_due') then
      v_superseded := coalesce(v_superseded, v_row.razorpay_subscription_id);
      update public.platform_subscriptions s
         set plan_id = v_row.pending_plan_id,
             status = p_status,
             provider = 'razorpay',
             razorpay_subscription_id = p_razorpay_subscription_id,
             current_period_end = p_current_period_end,
             pending_plan_id = null,
             pending_razorpay_subscription_id = null,
             updated_by = null
       where s.organization_id = v_row.organization_id;
    elsif p_status in ('canceled', 'unpaid') then
      update public.platform_subscriptions s
         set pending_plan_id = null,
             pending_razorpay_subscription_id = null
       where s.organization_id = v_row.organization_id;
    end if;
  elsif p_status = 'canceled' then
    update public.platform_subscriptions s
       set plan_id = coalesce(v_default, s.plan_id),
           status = case when v_default is null then 'canceled'::public.subscription_status
                         else 'active'::public.subscription_status end,
           provider = case when v_default is null then 'manual' else 'free' end,
           razorpay_subscription_id = null,
           current_period_end = null,
           updated_by = null
     where s.organization_id = v_row.organization_id;
  else
    update public.platform_subscriptions s
       set status = p_status,
           current_period_end = coalesce(p_current_period_end, s.current_period_end)
     where s.organization_id = v_row.organization_id;
  end if;

  if v_superseded = p_razorpay_subscription_id then
    v_superseded := null;
  end if;

  return query select v_row.organization_id, v_superseded;
end;
$$;

/**
 * Records one Razorpay payment against the agency that owns its subscription.
 * Returns false when the subscription belongs to no agency.
 */
create or replace function public.platform_service_record_payment(
  p_razorpay_payment_id      text,
  p_razorpay_subscription_id text,
  p_amount_minor             bigint,
  p_currency                 text,
  p_status                   text,
  p_paid_at                  timestamptz default null,
  p_failure_reason           text default null,
  p_organization_id          uuid default null
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org  uuid;
  v_plan uuid;
begin
  if coalesce(btrim(p_razorpay_payment_id), '') = '' then
    raise exception 'A payment id is required.' using errcode = '22023';
  end if;

  select s.organization_id,
         case when s.pending_razorpay_subscription_id = p_razorpay_subscription_id
              then s.pending_plan_id else s.plan_id end
    into v_org, v_plan
  from public.platform_subscriptions s
  where p_razorpay_subscription_id is not null
    and (s.razorpay_subscription_id = p_razorpay_subscription_id
         or s.pending_razorpay_subscription_id = p_razorpay_subscription_id);

  if v_org is null and p_organization_id is not null
     and exists (select 1 from public.organizations o where o.id = p_organization_id) then
    v_org := p_organization_id;
  end if;

  if v_org is null then
    return false;
  end if;

  insert into public.platform_payments (
    organization_id, plan_id, amount_minor, currency, status,
    razorpay_payment_id, razorpay_subscription_id, failure_reason, paid_at
  ) values (
    v_org, v_plan, greatest(coalesce(p_amount_minor, 0), 0),
    upper(btrim(p_currency))::public.currency_code, p_status,
    p_razorpay_payment_id, p_razorpay_subscription_id,
    left(p_failure_reason, 500),
    case when p_status = 'captured' then coalesce(p_paid_at, now()) end
  )
  on conflict (razorpay_payment_id) do update
    set status = case
          when public.platform_payments.status in ('captured', 'refunded')
               and excluded.status in ('created', 'authorized', 'failed')
            then public.platform_payments.status
          else excluded.status
        end,
        failure_reason = coalesce(excluded.failure_reason, public.platform_payments.failure_reason),
        paid_at = coalesce(public.platform_payments.paid_at, excluded.paid_at),
        plan_id = coalesce(public.platform_payments.plan_id, excluded.plan_id);

  return true;
end;
$$;

/**
 * Claims a webhook event id. True the first time, false for a redelivery.
 * Also notes when Razorpay last called, for the admin Settings page.
 */
create or replace function public.platform_service_claim_webhook(
  p_event_id   text,
  p_event_type text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_claimed integer;
begin
  update public.platform_settings
     set last_webhook_at = now(),
         last_webhook_event = left(p_event_type, 80)
   where id;

  insert into public.platform_webhook_events (event_id, event_type)
  values (p_event_id, coalesce(p_event_type, 'unknown'))
  on conflict (event_id) do nothing;

  get diagnostics v_claimed = row_count;
  return v_claimed = 1;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Grants
-- -----------------------------------------------------------------------------

revoke all on function public.agency_plan_overview(uuid) from public, anon;
revoke all on function public.agency_available_plans(uuid) from public, anon;
revoke all on function public.agency_payment_history(uuid, integer) from public, anon;
revoke all on function public.platform_list_plans() from public, anon;
revoke all on function public.platform_create_plan(text, text, bigint, text, public.billing_interval) from public, anon;
revoke all on function public.platform_update_plan(uuid, text, text, integer) from public, anon;
revoke all on function public.platform_set_plan_active(uuid, boolean) from public, anon;
revoke all on function public.platform_set_default_plan(uuid) from public, anon;
revoke all on function public.platform_set_agency_plan(uuid, uuid, public.subscription_status) from public, anon;
revoke all on function public.platform_agency_directory() from public, anon;
revoke all on function public.platform_revenue_summary() from public, anon;
revoke all on function public.platform_dashboard_summary() from public, anon;
revoke all on function public.platform_agency_detail(uuid) from public, anon;
revoke all on function public.platform_list_payments(text, integer, uuid) from public, anon;
revoke all on function public.platform_get_settings() from public, anon;
revoke all on function public.platform_update_settings(text, text) from public, anon;

grant execute on function public.agency_plan_overview(uuid) to authenticated;
grant execute on function public.agency_available_plans(uuid) to authenticated;
grant execute on function public.agency_payment_history(uuid, integer) to authenticated;
grant execute on function public.platform_list_plans() to authenticated;
grant execute on function public.platform_create_plan(text, text, bigint, text, public.billing_interval) to authenticated;
grant execute on function public.platform_update_plan(uuid, text, text, integer) to authenticated;
grant execute on function public.platform_set_plan_active(uuid, boolean) to authenticated;
grant execute on function public.platform_set_default_plan(uuid) to authenticated;
grant execute on function public.platform_set_agency_plan(uuid, uuid, public.subscription_status) to authenticated;
grant execute on function public.platform_agency_directory() to authenticated;
grant execute on function public.platform_revenue_summary() to authenticated;
grant execute on function public.platform_dashboard_summary() to authenticated;
grant execute on function public.platform_agency_detail(uuid) to authenticated;
grant execute on function public.platform_list_payments(text, integer, uuid) to authenticated;
grant execute on function public.platform_get_settings() to authenticated;
grant execute on function public.platform_update_settings(text, text) to authenticated;

revoke all on function public.platform_service_record_subscription(uuid, uuid, text, public.subscription_status, timestamptz) from public, anon, authenticated;
revoke all on function public.platform_service_record_payment(text, text, bigint, text, text, timestamptz, text, uuid) from public, anon, authenticated;
revoke all on function public.platform_service_claim_webhook(text, text) from public, anon, authenticated;

grant execute on function public.platform_service_record_subscription(uuid, uuid, text, public.subscription_status, timestamptz) to service_role;
grant execute on function public.platform_service_record_payment(text, text, bigint, text, text, timestamptz, text, uuid) to service_role;
grant execute on function public.platform_service_claim_webhook(text, text) to service_role;

-- -----------------------------------------------------------------------------
-- 8. Self-checks
-- -----------------------------------------------------------------------------

do $$
declare
  v_offenders text;
begin
  select string_agg(p.proname, ', ' order by p.proname)
    into v_offenders
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (p.proname like 'platform\_%' or p.proname like 'agency\_%')
    and has_function_privilege('anon', p.oid, 'EXECUTE');
  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;

  select string_agg(p.proname, ', ' order by p.proname)
    into v_offenders
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname like 'platform\_service\_%'
    and has_function_privilege('authenticated', p.oid, 'EXECUTE');
  if v_offenders is not null then
    raise exception 'A signed-in user can execute: %.', v_offenders;
  end if;

  if (select count(*) from public.platform_plans where is_default) <> 1 then
    raise exception 'Exactly one plan must be the default.';
  end if;

  if exists (
    select 1 from public.organizations o
    where not exists (select 1 from public.platform_subscriptions s where s.organization_id = o.id)
  ) then
    raise exception 'An agency has no plan.';
  end if;
end
$$;
