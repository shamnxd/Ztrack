-- =============================================================================
-- Stripe billing is removed
--
-- Agencies pay for Ztrack through Razorpay, on plans the platform admin creates
-- (20261201130000). The Stripe projection from 20260823100000-100300 was never
-- configured in this deployment and is dropped here: its tables, its functions,
-- its write guards, and the two notification sources that read it.
--
-- Kept on purpose:
--   * public.billing_interval, which platform_plans uses.
--   * the subscription status enum, renamed from stripe_subscription_status to
--     subscription_status because platform_subscriptions uses it.
--   * the 'billing' notification category and the billing_* notification kinds.
--     Postgres cannot drop an enum value, and nothing produces them now.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. The feed and the existence check stop reading billing
--
-- Both are replaced first, so neither ever names a function that no longer
-- exists. They must keep reading the same five sources.
-- -----------------------------------------------------------------------------

create or replace function public.notification_feed(
  p_organization_id uuid,
  p_scope           text default 'active',
  p_limit           integer default 50,
  p_offset          integer default 0
)
returns table (
  fingerprint     text,
  kind            public.notification_kind,
  category        public.notification_category,
  severity        public.notification_severity,
  subject_id      uuid,
  subject_label   text,
  secondary_id    uuid,
  secondary_label text,
  occurred_at     timestamptz,
  due_on          date,
  amount_minor    bigint,
  currency        public.currency_code,
  action_path     text,
  context         jsonb,
  read_at         timestamptz,
  dismissed_at    timestamptz,
  snoozed_until   timestamptz,
  total_count     bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor      uuid := (select auth.uid());
  v_limit      integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset     integer := greatest(coalesce(p_offset, 0), 0);
  v_scope      text := coalesce(p_scope, 'active');
  v_categories public.notification_category[];
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;
  if v_scope not in ('active', 'unread', 'attention', 'all') then
    raise exception 'Unknown notification scope: %.', v_scope using errcode = '22023';
  end if;

  v_categories := app.notification_categories_for(p_organization_id);

  return query
  with candidates as (
    select * from app.notification_candidates_rentals(p_organization_id)
    union all select * from app.notification_candidates_compliance(p_organization_id)
    union all select * from app.notification_candidates_financing(p_organization_id)
    union all select * from app.notification_candidates_gps(p_organization_id)
    union all select * from app.notification_candidates_events(p_organization_id)
  ),
  allowed as (
    select c.*
    from candidates c
    where c.category = any(v_categories)
      and not exists (
        select 1 from public.notification_preferences p
        where p.organization_id = p_organization_id
          and p.user_id = v_actor
          and p.category = c.category
          and p.muted
      )
  ),
  joined as (
    select a.*, s.read_at as st_read, s.dismissed_at as st_dismissed,
           s.snoozed_until as st_snoozed
    from allowed a
    left join public.notification_states s
      on s.organization_id = p_organization_id
     and s.user_id = v_actor
     and s.fingerprint = a.fingerprint
  ),
  scoped as (
    select j.* from joined j
    where case v_scope
      when 'all' then true
      when 'unread' then j.st_read is null and j.st_dismissed is null
                     and (j.st_snoozed is null or j.st_snoozed <= now())
      when 'attention' then j.st_dismissed is null and j.severity <> 'info'
                     and (j.st_snoozed is null or j.st_snoozed <= now())
      else j.st_dismissed is null
           and (j.st_snoozed is null or j.st_snoozed <= now())
    end
  ),
  counted as (select count(*) as total from scoped)
  select
    s.fingerprint, s.kind, s.category, s.severity,
    s.subject_id, s.subject_label, s.secondary_id, s.secondary_label,
    s.occurred_at, s.due_on, s.amount_minor, s.currency, s.action_path, s.context,
    s.st_read, s.st_dismissed, s.st_snoozed,
    counted.total
  from scoped s
  cross join counted
  order by
    case s.severity when 'urgent' then 0 when 'attention' then 1 else 2 end,
    coalesce(s.due_on, (s.occurred_at at time zone 'UTC')::date) nulls last,
    s.occurred_at nulls last,
    s.fingerprint
  limit v_limit offset v_offset;
end;
$$;

create or replace function app.notification_exists(
  p_organization_id uuid,
  p_fingerprint     text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from (
      select * from app.notification_candidates_rentals(p_organization_id)
      union all select * from app.notification_candidates_compliance(p_organization_id)
      union all select * from app.notification_candidates_financing(p_organization_id)
      union all select * from app.notification_candidates_gps(p_organization_id)
      union all select * from app.notification_candidates_events(p_organization_id)
    ) c
    where c.fingerprint = p_fingerprint
  );
$$;

revoke all on function app.notification_exists(uuid, text) from public, anon;
revoke all on function public.notification_feed(uuid, text, integer, integer) from public, anon;
grant execute on function public.notification_feed(uuid, text, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Triggers that point at billing
-- -----------------------------------------------------------------------------

drop trigger if exists organizations_guard_billing_delete on public.organizations;

-- -----------------------------------------------------------------------------
-- 3. Tables (their triggers, indexes and policies go with them)
-- -----------------------------------------------------------------------------

drop table if exists public.billing_events cascade;
drop table if exists public.billing_webhook_events cascade;
drop table if exists public.billing_checkout_sessions cascade;
drop table if exists public.billing_subscriptions cascade;
drop table if exists public.billing_customers cascade;
drop table if exists public.billing_plans cascade;
drop table if exists public.billing_platform_state cascade;

-- -----------------------------------------------------------------------------
-- 4. Functions
-- -----------------------------------------------------------------------------

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname in ('public', 'app') and p.proname like 'billing\_%')
       or (n.nspname = 'app' and p.proname in (
            'lock_organization_billing',
            'guard_organization_billing_on_delete',
            'notification_candidates_billing',
            'notification_candidates_billing_events',
            'notification_from_billing_event'
          ))
  loop
    execute format('drop function %s', v_function);
  end loop;
end
$$;

-- -----------------------------------------------------------------------------
-- 5. Types
-- -----------------------------------------------------------------------------

drop type if exists public.billing_access_state;
drop type if exists public.billing_webhook_result;
drop type if exists public.billing_event_kind;
drop type if exists public.billing_checkout_state;
drop type if exists public.stripe_mode;

do $$
begin
  if exists (select 1 from pg_type where typname = 'stripe_subscription_status'
               and typnamespace = 'public'::regnamespace) then
    alter type public.stripe_subscription_status rename to subscription_status;
  end if;
end
$$;

comment on type public.subscription_status is
  'Status of an agency subscription. Razorpay statuses are mapped onto these values by the subscription functions.';

-- -----------------------------------------------------------------------------
-- 6. Self-checks
-- -----------------------------------------------------------------------------

do $$
declare
  v_left text;
begin
  select string_agg(n.nspname || '.' || c.relname, ', ')
    into v_left
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'billing\_%' and c.relkind = 'r';
  if v_left is not null then
    raise exception 'Billing tables remain: %.', v_left;
  end if;

  select string_agg(n.nspname || '.' || p.proname, ', ')
    into v_left
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'app')
    and (p.proname like 'billing\_%' or p.prosrc like '%billing\_subscriptions%'
         or p.prosrc like '%notification\_candidates\_billing%');
  if v_left is not null then
    raise exception 'Functions still read Stripe billing: %.', v_left;
  end if;
end
$$;
