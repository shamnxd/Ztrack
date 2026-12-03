-- =============================================================================
-- Platform admin is its own account
--
-- The first version let an agency owner claim the admin seat. That is the
-- wrong person: an agency signs in to run its fleet, and the admin signs in
-- somewhere else to sell the software. This migration removes any agency
-- member from the operator table, refuses the old claim, and lets one account
-- with no agency register instead.
--
-- Plans created here are what that admin assigns. They are not Stripe prices
-- and they do not write billing_subscriptions. An agency still cannot see
-- another agency.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- Anyone who already claimed the seat from an agency account loses it.
delete from public.platform_operators o
where exists (
  select 1
  from public.organization_members m
  where m.user_id = o.user_id
);

comment on table public.platform_operators is
  'The admin account. It has no agency membership, and an agency membership cannot be added to it.';

-- -----------------------------------------------------------------------------
-- An admin account cannot also be an agency member
-- -----------------------------------------------------------------------------

create or replace function app.refuse_agency_membership_for_platform_operator()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.platform_operators o where o.user_id = new.user_id
  ) then
    raise exception 'The admin account cannot join an agency.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists organization_members_refuse_platform_operator on public.organization_members;
create trigger organization_members_refuse_platform_operator
  before insert on public.organization_members
  for each row execute function app.refuse_agency_membership_for_platform_operator();

revoke all on function app.refuse_agency_membership_for_platform_operator() from public, anon;

-- -----------------------------------------------------------------------------
-- Plans the admin sells, and which agency is on which plan
-- -----------------------------------------------------------------------------

create table if not exists public.platform_plans (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(btrim(name)) between 2 and 80),
  description     text check (description is null or char_length(description) <= 280),
  amount_minor    bigint not null check (amount_minor >= 0),
  currency        public.currency_code not null,
  billing_interval public.billing_interval not null,
  interval_count  integer not null default 1 check (interval_count = 1),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint platform_plans_name_unique unique (name),
  constraint platform_plans_month_or_year check (billing_interval in ('month', 'year'))
);

comment on table public.platform_plans is
  'Subscription plans the platform admin created. Not a Stripe price and not an agency setting.';

create table if not exists public.platform_subscriptions (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  plan_id         uuid not null references public.platform_plans (id),
  status          public.stripe_subscription_status not null,
  updated_at      timestamptz not null default now(),
  constraint platform_subscriptions_status_check check (
    status in ('trialing', 'active', 'past_due', 'canceled')
  )
);

comment on table public.platform_subscriptions is
  'The plan an admin assigned to one agency. One row per agency.';

alter table public.platform_plans enable row level security;
alter table public.platform_subscriptions enable row level security;

revoke all on table public.platform_plans from public, anon, authenticated;
revoke all on table public.platform_subscriptions from public, anon, authenticated;

drop policy if exists platform_plans_no_client on public.platform_plans;
create policy platform_plans_no_client on public.platform_plans
  for select to authenticated
  using (false);

drop policy if exists platform_subscriptions_no_client on public.platform_subscriptions;
create policy platform_subscriptions_no_client on public.platform_subscriptions
  for select to authenticated
  using (false);

drop trigger if exists platform_plans_set_updated_at on public.platform_plans;
create trigger platform_plans_set_updated_at
  before update on public.platform_plans
  for each row execute function app.set_updated_at();

drop trigger if exists platform_subscriptions_set_updated_at on public.platform_subscriptions;
create trigger platform_subscriptions_set_updated_at
  before update on public.platform_subscriptions
  for each row execute function app.set_updated_at();

-- -----------------------------------------------------------------------------
-- Who may call
-- -----------------------------------------------------------------------------

create or replace function app.assert_platform_operator()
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

  if exists (
    select 1
    from public.organization_members m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
  ) then
    raise exception 'An agency account cannot open the admin area.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.platform_operators o
    where o.user_id = (select auth.uid())
  ) then
    raise exception 'Only the admin account can do this.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function app.assert_platform_operator() from public, anon;

-- The old claim made an agency owner the admin. It does not do that anymore.
drop function if exists public.claim_platform_operator();

/**
 * Registers the signed-in account as the admin.
 *
 * The account must not belong to an agency, and the seat must be empty. Agency
 * sign-up never calls this. The admin login does, and only for its own account.
 */
create or replace function public.register_platform_operator()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.organization_members m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
  ) then
    raise exception 'An agency account cannot become the admin.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(81421001);

  if exists (
    select 1 from public.platform_operators o
    where o.user_id = (select auth.uid())
  ) then
    return;
  end if;

  if exists (select 1 from public.platform_operators) then
    raise exception 'An admin account already exists.' using errcode = '42501';
  end if;

  insert into public.platform_operators (user_id)
  values ((select auth.uid()));
end;
$$;

comment on function public.register_platform_operator() is
  'Registers the current account as the admin when it has no agency and no admin exists yet. Returns quietly if this account is already the admin.';

-- -----------------------------------------------------------------------------
-- Plans
-- -----------------------------------------------------------------------------

create or replace function public.platform_list_plans()
returns table (
  id               uuid,
  name             text,
  description      text,
  amount_minor     bigint,
  currency         public.currency_code,
  billing_interval public.billing_interval,
  interval_count   integer,
  is_active        boolean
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
    p.is_active
  from public.platform_plans p
  order by p.is_active desc, p.created_at, p.name;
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
    name, description, amount_minor, currency, billing_interval, interval_count
  ) values (
    v_name,
    nullif(btrim(coalesce(p_description, '')), ''),
    p_amount_minor,
    upper(btrim(coalesce(p_currency, '')))::public.currency_code,
    p_billing_interval,
    1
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

create or replace function public.platform_set_plan_active(p_plan_id uuid, p_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  update public.platform_plans
     set is_active = coalesce(p_active, false)
   where id = p_plan_id;

  if not found then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;
end;
$$;

/**
 * Assigns a plan to an agency, or clears it when p_plan_id is null.
 * Status is one of trialing, active, past_due, canceled.
 */
create or replace function public.platform_set_agency_plan(
  p_organization_id uuid,
  p_plan_id         uuid,
  p_status          public.stripe_subscription_status
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  if p_plan_id is null then
    delete from public.platform_subscriptions s
     where s.organization_id = p_organization_id;
    return;
  end if;

  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'Choose a subscription status.' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.platform_plans p where p.id = p_plan_id and p.is_active
  ) then
    raise exception 'Choose an active plan.' using errcode = '22023';
  end if;

  insert into public.platform_subscriptions (organization_id, plan_id, status)
  values (p_organization_id, p_plan_id, p_status)
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = excluded.status;
end;
$$;

-- -----------------------------------------------------------------------------
-- Directory and revenue now follow the plan the admin assigned
-- -----------------------------------------------------------------------------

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
  status            public.stripe_subscription_status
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
    sub.status
  from public.organizations org
  left join public.platform_subscriptions sub on sub.organization_id = org.id
  left join public.platform_plans plans on plans.id = sub.plan_id
  order by org.created_at desc, org.id;
end;
$$;

create or replace function public.platform_revenue_summary()
returns table (
  currency                 public.currency_code,
  monthly_recurring_minor  bigint,
  subscription_count       integer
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
    plans.currency,
    sum(
      round(
        case plans.billing_interval
          when 'month' then plans.amount_minor::numeric / plans.interval_count
          when 'year'  then plans.amount_minor::numeric / (12 * plans.interval_count)
        end
      )
    )::bigint,
    count(*)::integer
  from public.platform_subscriptions sub
  join public.platform_plans plans on plans.id = sub.plan_id
  where sub.status in ('active', 'trialing')
    and plans.is_active
  group by plans.currency
  order by plans.currency;
end;
$$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

revoke all on function public.register_platform_operator() from public, anon;
revoke all on function public.platform_list_plans() from public, anon;
revoke all on function public.platform_create_plan(text, text, bigint, text, public.billing_interval) from public, anon;
revoke all on function public.platform_set_plan_active(uuid, boolean) from public, anon;
revoke all on function public.platform_set_agency_plan(uuid, uuid, public.stripe_subscription_status) from public, anon;
revoke all on function public.platform_agency_directory() from public, anon;
revoke all on function public.platform_revenue_summary() from public, anon;

grant execute on function public.register_platform_operator() to authenticated;
grant execute on function public.platform_list_plans() to authenticated;
grant execute on function public.platform_create_plan(text, text, bigint, text, public.billing_interval) to authenticated;
grant execute on function public.platform_set_plan_active(uuid, boolean) to authenticated;
grant execute on function public.platform_set_agency_plan(uuid, uuid, public.stripe_subscription_status) to authenticated;
grant execute on function public.platform_agency_directory() to authenticated;
grant execute on function public.platform_revenue_summary() to authenticated;

do $$
declare
  v_offenders text;
begin
  select string_agg(p.proname, ', ' order by p.proname)
    into v_offenders
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'register_platform_operator',
      'platform_list_plans',
      'platform_create_plan',
      'platform_set_plan_active',
      'platform_set_agency_plan',
      'platform_agency_directory',
      'platform_revenue_summary'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
