-- Handles six subscription lifecycle edge cases safely:
-- 1. Unique active plan names (allowing repriced plans to reuse retired/hidden plan names).
-- 2. Scheduled cancel_at_period_end for Razorpay Autopay cancellations.
-- 3. One free trial per agency (trial_used_at tracked across upgrades/downgrades).
-- 4. Enforcement when manual period_end or scheduled cancel_at_period_end elapses.
-- 5. Manual admin expiry dates, grandfathered plan edits, and clearing stuck pending checkouts.
-- 6. DB-layer onboarding block when default Free plan is hidden, plus Razorpay test/live mode tracking.

alter table public.platform_subscriptions
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists trial_used_at timestamptz;

update public.platform_subscriptions
   set trial_used_at = coalesce(trial_used_at, updated_at, now())
 where status = 'trialing'
   and trial_used_at is null;

alter table public.platform_plans
  add column if not exists razorpay_mode text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'platform_plans_razorpay_mode_check'
  ) then
    alter table public.platform_plans
      add constraint platform_plans_razorpay_mode_check
      check (razorpay_mode is null or razorpay_mode in ('test', 'live'));
  end if;
end $$;

alter table public.platform_plans
  drop constraint if exists platform_plans_name_unique;

drop index if exists public.platform_plans_name_unique;

create unique index if not exists platform_plans_active_name_unique
  on public.platform_plans (lower(btrim(name)))
  where is_active;

create or replace function public.platform_set_plan_active(p_plan_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  begin
    update public.platform_plans
       set is_active = coalesce(p_active, false)
     where id = p_plan_id;
  exception
    when unique_violation then
      raise exception 'An active plan with that name already exists. Rename one of the plans first.'
        using errcode = '22023';
  end;

  if not found then
    raise exception 'That plan does not exist.' using errcode = 'P0002';
  end if;

  perform app.record_platform_admin_event(
    'plan_active_changed',
    null,
    null,
    p_plan_id,
    jsonb_build_object('is_active', coalesce(p_active, false))
  );
end;
$$;

create or replace function app.is_subscription_expired(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select (
        s.status in ('unpaid', 'canceled', 'incomplete_expired')
        or (s.status = 'incomplete' and s.plan_selected_at is not null and s.pending_plan_id is null)
        or (
          s.cancel_at_period_end
          and s.current_period_end is not null
          and s.current_period_end < now()
        )
        or (
          s.provider = 'manual'
          and s.current_period_end is not null
          and s.current_period_end < now()
        )
        or (
          s.plan_selected_at is null
          and exists (
            select 1
            from public.platform_plans p
            where p.id = s.plan_id
              and not p.is_active
          )
        )
      )
      from public.platform_subscriptions s
      where s.organization_id = p_organization_id
      limit 1
    ),
    false
  );
$$;

create or replace function public.platform_service_record_subscription(
  p_organization_id uuid,
  p_plan_id uuid,
  p_razorpay_subscription_id text,
  p_status public.subscription_status,
  p_current_period_end timestamptz default null,
  p_event_at timestamptz default null
)
returns table (
  organization_id uuid,
  superseded_subscription_id text
)
language plpgsql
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

    select * into v_row from public.platform_subscriptions s
    where s.organization_id = p_organization_id
    for update;

    v_superseded := v_row.razorpay_subscription_id;

    if p_status = 'canceled' and p_plan_id is null then
      if v_row.organization_id is null then
        return;
      end if;

      update public.platform_subscriptions s
         set status = 'canceled'::public.subscription_status,
             provider = 'manual',
             razorpay_subscription_id = null,
             current_period_end = coalesce(p_current_period_end, s.current_period_end),
             cancel_at_period_end = false,
             pending_plan_id = null,
             pending_razorpay_subscription_id = null,
             last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
             updated_by = null
       where s.organization_id = p_organization_id;

      return query select p_organization_id, v_superseded;
      return;
    end if;

    v_plan := coalesce(p_plan_id, v_default);
    if not exists (
      select 1 from public.platform_plans p
      where p.id = v_plan and p.is_active and p.amount_minor = 0
    ) then
      raise exception 'Only a free plan can be chosen without a payment.' using errcode = '22023';
    end if;

    insert into public.platform_subscriptions (
      organization_id, plan_id, status, provider, cancel_at_period_end, last_event_at, plan_selected_at
    ) values (
      p_organization_id, v_plan, 'active', 'free', false, null, now()
    )
    on conflict on constraint platform_subscriptions_pkey do update
      set plan_id = excluded.plan_id,
          status = 'active',
          provider = 'free',
          razorpay_subscription_id = null,
          current_period_end = null,
          cancel_at_period_end = false,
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
    if p_event_at is not null and v_row.last_event_at is not null and p_event_at < v_row.last_event_at then
      return query select v_row.organization_id, null::text;
      return;
    end if;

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
             cancel_at_period_end = false,
             pending_plan_id = null,
             pending_razorpay_subscription_id = null,
             last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
             updated_by = null,
             plan_selected_at = coalesce(s.plan_selected_at, now()),
             trial_used_at = case
               when p_status = 'trialing' then coalesce(s.trial_used_at, now())
               else s.trial_used_at
             end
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
       set status = 'canceled'::public.subscription_status,
           provider = 'manual',
           razorpay_subscription_id = null,
           current_period_end = coalesce(p_current_period_end, s.current_period_end),
           cancel_at_period_end = false,
           last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
           updated_by = null
     where s.organization_id = v_row.organization_id;
  else
    update public.platform_subscriptions s
       set status = p_status,
           current_period_end = coalesce(p_current_period_end, s.current_period_end),
           cancel_at_period_end = case
             when p_status in ('unpaid', 'canceled') then false
             else s.cancel_at_period_end
           end,
           last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
           plan_selected_at = case
             when p_status in ('active', 'trialing', 'past_due') then coalesce(s.plan_selected_at, now())
             else s.plan_selected_at
           end,
           trial_used_at = case
             when p_status = 'trialing' then coalesce(s.trial_used_at, now())
             else s.trial_used_at
           end
     where s.organization_id = v_row.organization_id;
  end if;

  if v_superseded = p_razorpay_subscription_id then
    v_superseded := null;
  end if;

  return query select v_row.organization_id, v_superseded;
end;
$$;

revoke all on function public.platform_service_record_subscription(uuid, uuid, text, public.subscription_status, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.platform_service_record_subscription(uuid, uuid, text, public.subscription_status, timestamptz, timestamptz) to service_role;

create or replace function public.platform_service_mark_cancel_at_period_end(
  p_organization_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null then
    raise exception 'An agency is required.' using errcode = '22023';
  end if;

  update public.platform_subscriptions
     set cancel_at_period_end = true,
         updated_by = null
   where organization_id = p_organization_id;

  if not found then
    raise exception 'That subscription does not exist.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.platform_service_mark_cancel_at_period_end(uuid) from public, anon, authenticated;
grant execute on function public.platform_service_mark_cancel_at_period_end(uuid) to service_role;

create or replace function public.platform_service_clear_pending_subscription(
  p_organization_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null then
    raise exception 'An agency is required.' using errcode = '22023';
  end if;

  update public.platform_subscriptions
     set pending_plan_id = null,
         pending_razorpay_subscription_id = null,
         updated_by = null
   where organization_id = p_organization_id;
end;
$$;

revoke all on function public.platform_service_clear_pending_subscription(uuid) from public, anon, authenticated;
grant execute on function public.platform_service_clear_pending_subscription(uuid) to service_role;

drop function if exists public.platform_set_agency_plan(uuid, uuid, public.subscription_status);

create or replace function public.platform_set_agency_plan(
  p_organization_id uuid,
  p_plan_id uuid,
  p_status public.subscription_status,
  p_current_period_end timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan   uuid := coalesce(p_plan_id, app.default_platform_plan());
  v_amount bigint;
  v_active boolean;
  v_cur    uuid;
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'Choose a subscription status.' using errcode = '22023';
  end if;

  select s.plan_id into v_cur
  from public.platform_subscriptions s
  where s.organization_id = p_organization_id;

  select p.amount_minor, p.is_active into v_amount, v_active
  from public.platform_plans p
  where p.id = v_plan;

  if v_amount is null then
    raise exception 'Choose an active plan.' using errcode = '22023';
  end if;

  if p_plan_id is null and not v_active then
    raise exception 'The default Free plan is currently hidden.' using errcode = '22023';
  end if;

  if not v_active and v_cur is distinct from v_plan then
    raise exception 'Choose an active plan.' using errcode = '22023';
  end if;

  insert into public.platform_subscriptions (
    organization_id,
    plan_id,
    status,
    provider,
    current_period_end,
    cancel_at_period_end,
    updated_by,
    last_event_at,
    plan_selected_at,
    trial_used_at
  ) values (
    p_organization_id,
    v_plan,
    p_status,
    case when v_amount = 0 then 'free' else 'manual' end,
    p_current_period_end,
    false,
    (select auth.uid()),
    null,
    now(),
    case when p_status = 'trialing' then now() else null end
  )
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = excluded.status,
        provider = excluded.provider,
        razorpay_subscription_id = null,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = false,
        pending_plan_id = null,
        pending_razorpay_subscription_id = null,
        last_event_at = null,
        updated_by = excluded.updated_by,
        plan_selected_at = coalesce(public.platform_subscriptions.plan_selected_at, now()),
        trial_used_at = case
          when excluded.status = 'trialing' then coalesce(public.platform_subscriptions.trial_used_at, now())
          else public.platform_subscriptions.trial_used_at
        end;

  perform app.record_platform_admin_event(
    'agency_plan_changed',
    null,
    p_organization_id,
    v_plan,
    jsonb_build_object('status', p_status, 'current_period_end', p_current_period_end)
  );
end;
$$;

revoke all on function public.platform_set_agency_plan(uuid, uuid, public.subscription_status, timestamptz) from public, anon;
grant execute on function public.platform_set_agency_plan(uuid, uuid, public.subscription_status, timestamptz) to authenticated;

drop function if exists public.agency_plan_overview(uuid);

create or replace function public.agency_plan_overview(p_organization_id uuid)
returns table (
  plan_id uuid,
  plan_name text,
  plan_description text,
  amount_minor bigint,
  currency public.currency_code,
  billing_interval public.billing_interval,
  trial_days integer,
  features jsonb,
  limits jsonb,
  vehicle_count integer,
  member_count integer,
  driver_count integer,
  status public.subscription_status,
  provider text,
  current_period_end timestamptz,
  pending_plan_id uuid,
  pending_plan_name text,
  pending_razorpay_subscription_id text,
  company_name text,
  support_email text,
  cancel_at_period_end boolean,
  trial_used boolean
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
    settings.support_email,
    coalesce(sub.cancel_at_period_end, false),
    (sub.trial_used_at is not null)
  from (select 1) one
  left join public.platform_subscriptions sub on sub.organization_id = p_organization_id
  left join public.platform_plans plan on plan.id = sub.plan_id
  left join public.platform_plans pending on pending.id = sub.pending_plan_id
  left join public.platform_settings settings on settings.id;
end;
$$;

revoke all on function public.agency_plan_overview(uuid) from public, anon;
grant execute on function public.agency_plan_overview(uuid) to authenticated;

drop function if exists public.platform_agency_detail(uuid);

create or replace function public.platform_agency_detail(p_organization_id uuid)
returns table (
  organization_id uuid,
  name text,
  owner_name text,
  owner_email text,
  signed_up_at timestamptz,
  member_count integer,
  vehicle_count integer,
  plan_id uuid,
  plan_name text,
  amount_minor bigint,
  currency public.currency_code,
  billing_interval public.billing_interval,
  status public.subscription_status,
  provider text,
  razorpay_subscription_id text,
  current_period_end timestamptz,
  pending_plan_name text,
  cancel_at_period_end boolean,
  trial_used_at timestamptz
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
    pending.name,
    coalesce(sub.cancel_at_period_end, false),
    sub.trial_used_at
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

revoke all on function public.platform_agency_detail(uuid) from public, anon;
grant execute on function public.platform_agency_detail(uuid) to authenticated;
