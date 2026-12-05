-- =============================================================================
-- Mandatory plan selection after sign-up
--
-- New agencies still receive the fallback default row in platform_subscriptions
-- when inserted (so server invariants and admin views always have a plan row),
-- but `plan_selected_at` stays NULL until the owner explicitly picks a plan.
--
-- The frontend gates workspace entry on `my_plan_selected_organizations()`.
-- Existing agencies are backfilled so they are never locked out.
-- =============================================================================

set search_path = public, extensions, pg_temp;

alter table public.platform_subscriptions
  add column if not exists plan_selected_at timestamptz;

comment on column public.platform_subscriptions.plan_selected_at is
  'Set when the agency owner confirms a plan (free selection, confirmed paid checkout, or admin assignment). Null means onboarding plan selection is still pending.';

-- Existing organizations already completed onboarding prior to this gate.
update public.platform_subscriptions
   set plan_selected_at = coalesce(updated_at, now())
 where plan_selected_at is null;

-- -----------------------------------------------------------------------------
-- 1. Member-scoped read helper (returns org IDs whose plan is selected)
-- -----------------------------------------------------------------------------

create or replace function public.my_plan_selected_organizations()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.organization_members m
  join public.platform_subscriptions s on s.organization_id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and s.plan_selected_at is not null;
$$;

comment on function public.my_plan_selected_organizations() is
  'Returns organization IDs the caller actively belongs to that have completed subscription plan selection.';

revoke all on function public.my_plan_selected_organizations() from public, anon;
grant execute on function public.my_plan_selected_organizations() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Owner-only free plan selection (completes onboarding without Razorpay)
-- -----------------------------------------------------------------------------

create or replace function public.agency_select_free_plan(
  p_organization_id uuid,
  p_plan_id         uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_amount   bigint;
  v_active   boolean;
  v_current  public.platform_subscriptions%rowtype;
begin
  perform app.assert_agency_owner(p_organization_id);

  if p_plan_id is null then
    raise exception 'Choose a plan.' using errcode = '22023';
  end if;

  select p.amount_minor, p.is_active
    into v_amount, v_active
  from public.platform_plans p
  where p.id = p_plan_id;

  if not found or not v_active then
    raise exception 'That plan is not available.' using errcode = 'P0002';
  end if;

  if v_amount <> 0 then
    raise exception 'Paid plans require payment checkout.' using errcode = '22023';
  end if;

  select * into v_current
  from public.platform_subscriptions s
  where s.organization_id = p_organization_id
  for update;

  if v_current.provider = 'razorpay' and v_current.razorpay_subscription_id is not null then
    raise exception 'Use Billing to switch away from an active paid subscription.' using errcode = '22023';
  end if;

  insert into public.platform_subscriptions (
    organization_id,
    plan_id,
    status,
    provider,
    pending_plan_id,
    pending_razorpay_subscription_id,
    plan_selected_at
  ) values (
    p_organization_id,
    p_plan_id,
    'active',
    'free',
    null,
    null,
    now()
  )
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = 'active',
        provider = 'free',
        pending_plan_id = null,
        pending_razorpay_subscription_id = null,
        plan_selected_at = coalesce(public.platform_subscriptions.plan_selected_at, now());
end;
$$;

comment on function public.agency_select_free_plan(uuid, uuid) is
  'Allows an agency owner without an active Razorpay subscription to select an active free plan and complete onboarding.';

revoke all on function public.agency_select_free_plan(uuid, uuid) from public, anon;
grant execute on function public.agency_select_free_plan(uuid, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Mark plan_selected_at on admin assignment & confirmed Razorpay/free writes
-- -----------------------------------------------------------------------------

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
    organization_id, plan_id, status, provider, updated_by, last_event_at, plan_selected_at
  ) values (
    p_organization_id, v_plan, p_status,
    case when v_amount = 0 then 'free' else 'manual' end,
    (select auth.uid()),
    null,
    now()
  )
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = excluded.status,
        provider = excluded.provider,
        razorpay_subscription_id = null,
        current_period_end = null,
        pending_plan_id = null,
        pending_razorpay_subscription_id = null,
        last_event_at = null,
        updated_by = excluded.updated_by,
        plan_selected_at = coalesce(public.platform_subscriptions.plan_selected_at, now());

  perform app.record_platform_admin_event(
    'agency_plan_changed',
    null,
    p_organization_id,
    v_plan,
    jsonb_build_object('status', p_status)
  );
end;
$$;

create or replace function public.platform_service_record_subscription(
  p_organization_id          uuid,
  p_plan_id                  uuid,
  p_razorpay_subscription_id text,
  p_status                   public.subscription_status,
  p_current_period_end       timestamptz default null,
  p_event_at                 timestamptz default null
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
  v_event_at   timestamptz := coalesce(p_event_at, now());
begin
  if p_status is null then
    raise exception 'A status is required.' using errcode = '22023';
  end if;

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

    insert into public.platform_subscriptions (
      organization_id, plan_id, status, provider, last_event_at, plan_selected_at
    ) values (
      p_organization_id, v_plan, 'active', 'free', null, now()
    )
    on conflict on constraint platform_subscriptions_pkey do update
      set plan_id = excluded.plan_id,
          status = 'active',
          provider = 'free',
          razorpay_subscription_id = null,
          current_period_end = null,
          pending_plan_id = null,
          pending_razorpay_subscription_id = null,
          last_event_at = null,
          updated_by = null,
          plan_selected_at = coalesce(public.platform_subscriptions.plan_selected_at, now());

    return query select p_organization_id, v_superseded;
    return;
  end if;

  select * into v_row from public.platform_subscriptions s
  where s.razorpay_subscription_id = p_razorpay_subscription_id
     or s.pending_razorpay_subscription_id = p_razorpay_subscription_id
  for update;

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
  else
    -- Ignore out-of-order events older than what has already been recorded for this subscription.
    if p_event_at is not null and v_row.last_event_at is not null and p_event_at < v_row.last_event_at then
      return query select v_row.organization_id, null::text;
      return;
    end if;

    -- Do not let a late or same-second authenticated/created event downgrade a progressed current subscription.
    if v_row.razorpay_subscription_id = p_razorpay_subscription_id
       and p_status = 'incomplete'
       and v_row.status in ('active', 'trialing', 'past_due', 'unpaid', 'canceled')
       and (p_event_at is null or v_row.last_event_at is null or p_event_at <= v_row.last_event_at) then
      return query select v_row.organization_id, null::text;
      return;
    end if;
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
             last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
             updated_by = null,
             plan_selected_at = coalesce(s.plan_selected_at, now())
       where s.organization_id = v_row.organization_id;
    elsif p_status in ('canceled', 'unpaid') then
      update public.platform_subscriptions s
         set pending_plan_id = null,
             pending_razorpay_subscription_id = null,
             last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at)
       where s.organization_id = v_row.organization_id;
    elsif p_status = 'incomplete' then
      update public.platform_subscriptions s
         set last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at)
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
           last_event_at = null,
           updated_by = null
     where s.organization_id = v_row.organization_id;
  else
    update public.platform_subscriptions s
       set status = p_status,
           current_period_end = coalesce(p_current_period_end, s.current_period_end),
           last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
           plan_selected_at = case
             when p_status in ('active', 'trialing', 'past_due') then coalesce(s.plan_selected_at, now())
             else s.plan_selected_at
           end
     where s.organization_id = v_row.organization_id;
  end if;

  if v_superseded = p_razorpay_subscription_id then
    v_superseded := null;
  end if;

  return query select v_row.organization_id, v_superseded;
end;
$$;

-- Confirm anon cannot call any of the new or updated functions.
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
      'my_plan_selected_organizations',
      'agency_select_free_plan',
      'platform_set_agency_plan',
      'platform_service_record_subscription'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
