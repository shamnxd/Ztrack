-- =============================================================================
-- Platform admin
--
-- An agency member can see only that agency. The person who sells Ztrack needs
-- the opposite: every agency, and the subscription each one pays, without the
-- renters, vehicles, contracts or payments inside it.
--
-- That person is a platform operator, not a role inside an agency. One row in
-- platform_operators, claimed once by the first agency owner who asks. Later
-- owners cannot claim it, and the row grants nothing inside any agency: the
-- organizations policies are unchanged. The two read functions below are the
-- only way across the boundary, and each one refuses a caller who is not the
-- operator.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- The operator
-- -----------------------------------------------------------------------------

create table if not exists public.platform_operators (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now()
);

comment on table public.platform_operators is
  'The one account that may list every agency and its subscription. Not a membership and not an organization role.';

alter table public.platform_operators enable row level security;

revoke all on table public.platform_operators from public, anon, authenticated;
grant select on table public.platform_operators to authenticated;

drop policy if exists platform_operators_select_self on public.platform_operators;
create policy platform_operators_select_self on public.platform_operators
  for select to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Claim, once
-- -----------------------------------------------------------------------------

/**
 * Makes the caller the platform operator.
 *
 * Succeeds only while the table is empty, and only for an active owner of some
 * agency. A second call, from the same person or from a later agency, is
 * refused. The lock makes two first claims at the same moment pick one winner.
 */
create or replace function public.claim_platform_operator()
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

  if not exists (
    select 1
    from public.organization_members m
    where m.user_id = (select auth.uid())
      and m.role = 'owner'
      and m.status = 'active'
  ) then
    raise exception 'Only an agency owner can become the platform operator.'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(81421001);

  if exists (select 1 from public.platform_operators) then
    raise exception 'A platform operator already exists.' using errcode = '42501';
  end if;

  insert into public.platform_operators (user_id)
  values ((select auth.uid()));
end;
$$;

comment on function public.claim_platform_operator() is
  'Claims the single platform-operator seat. Refuses everyone once the seat is taken, and refuses anyone who is not an active agency owner.';

-- -----------------------------------------------------------------------------
-- What the operator may see
--
-- The subscription chosen for an agency is the same row Billing shows that
-- agency: a live status first, then the newest event. Kept in step with
-- app.billing_effective_subscription. A drift here would show the operator a
-- different plan from the one the agency is paying.
-- -----------------------------------------------------------------------------

create or replace function public.platform_agency_directory()
returns table (
  organization_id   uuid,
  name              text,
  owner_email       text,
  signed_up_at      timestamptz,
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
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.platform_operators o
    where o.user_id = (select auth.uid())
  ) then
    raise exception 'Only a platform operator can see this.' using errcode = '42501';
  end if;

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
    plans.display_name,
    sub.amount_minor,
    sub.currency,
    sub.interval,
    sub.interval_count,
    sub.status
  from public.organizations org
  left join lateral (
    select
      s.plan_key,
      s.amount_minor,
      s.currency,
      s.interval,
      s.interval_count,
      s.status
    from public.billing_subscriptions s
    where s.organization_id = org.id
    order by
      (s.status in ('trialing', 'active', 'past_due', 'unpaid', 'paused')) desc,
      s.stripe_event_at desc,
      s.created_at desc
    limit 1
  ) sub on true
  left join public.billing_plans plans on plans.plan_key = sub.plan_key
  order by org.created_at desc, org.id;
end;
$$;

comment on function public.platform_agency_directory() is
  'Every agency and its current subscription, for the platform operator. No renter, vehicle, contract or payment column.';

/**
 * Monthly value of active and trial subscriptions, in the currency Stripe
 * charges. A yearly price is divided by 12. Week and day prices are scaled to
 * a month the same way. Nothing is converted between currencies, and a failed
 * or ended subscription is not included: this is not cash received.
 */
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
  if (select auth.uid()) is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.platform_operators o
    where o.user_id = (select auth.uid())
  ) then
    raise exception 'Only a platform operator can see this.' using errcode = '42501';
  end if;

  return query
  select
    sub.currency,
    sum(
      round(
        case sub.interval
          when 'month' then sub.amount_minor::numeric / sub.interval_count
          when 'year'  then sub.amount_minor::numeric / (12 * sub.interval_count)
          when 'week'  then sub.amount_minor::numeric * 52 / (12 * sub.interval_count)
          when 'day'   then sub.amount_minor::numeric * 365 / (12 * sub.interval_count)
        end
      )
    )::bigint,
    count(*)::integer
  from public.organizations org
  join lateral (
    select s.currency, s.amount_minor, s.interval, s.interval_count, s.status
    from public.billing_subscriptions s
    where s.organization_id = org.id
    order by
      (s.status in ('trialing', 'active', 'past_due', 'unpaid', 'paused')) desc,
      s.stripe_event_at desc,
      s.created_at desc
    limit 1
  ) sub on sub.status in ('active', 'trialing')
     and sub.amount_minor is not null
     and sub.currency is not null
     and sub.interval is not null
     and sub.interval_count is not null
     and sub.interval_count > 0
  group by sub.currency
  order by sub.currency;
end;
$$;

comment on function public.platform_revenue_summary() is
  'Monthly recurring subscription value per currency, for the platform operator. Active and trial subscriptions only.';

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

revoke all on function public.claim_platform_operator() from public, anon;
revoke all on function public.platform_agency_directory() from public, anon;
revoke all on function public.platform_revenue_summary() from public, anon;

grant execute on function public.claim_platform_operator() to authenticated;
grant execute on function public.platform_agency_directory() to authenticated;
grant execute on function public.platform_revenue_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- Self-checks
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
    and p.proname in (
      'claim_platform_operator',
      'platform_agency_directory',
      'platform_revenue_summary'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;

  select string_agg(privilege_type, ', ' order by privilege_type)
    into v_offenders
  from information_schema.role_table_grants
  where table_schema = 'public'
    and table_name = 'platform_operators'
    and grantee in ('anon', 'authenticated')
    and privilege_type <> 'SELECT';

  if v_offenders is not null then
    raise exception 'platform_operators is writable by a browser role: %.', v_offenders;
  end if;

  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'platform_operators'
      and c.relrowsecurity
  ) then
    raise exception 'platform_operators does not have row level security.';
  end if;
end
$$;
