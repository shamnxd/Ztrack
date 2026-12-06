-- =============================================================================
-- 20261206030000_free_plan_hide_and_subscription_expiry.sql
--
-- 1. Allow platform admins to hide/show the default Free plan (`is_default`)
--    from public pricing, onboarding, and billing while keeping internal
--    default assignment intact for new organization rows before onboarding.
-- 2. Stop silently downgrading expired/canceled Razorpay subscriptions to Free;
--    preserve `status = 'canceled'` so expired/unpaid agencies require renewal.
-- 3. Enforce subscription expiration (`unpaid`, `canceled`, `incomplete_expired`,
--    or post-onboarding `incomplete` with no pending checkout) in PostgreSQL:
--    - Expose `public.my_agency_subscription_states()` for all org members.
--    - Update `public.agency_available_plans()` so expired plans show Buy/Select.
--    - Block operational mutations when an organization's subscription is expired.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Allow hiding/showing the default Free plan
-- -----------------------------------------------------------------------------

alter table public.platform_plans
  drop constraint if exists platform_plans_default_is_free;

alter table public.platform_plans
  add constraint platform_plans_default_is_free
  check (not is_default or amount_minor = 0);

comment on column public.platform_plans.is_default is
  'Internal fallback zero-price plan assigned on organization creation. Can be hidden from public pricing and onboarding via is_active = false.';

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

  perform app.record_platform_admin_event(
    'plan_active_changed',
    null,
    null,
    p_plan_id,
    jsonb_build_object('is_active', coalesce(p_active, false))
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Subscription expiry helpers & member-scoped read RPC
-- -----------------------------------------------------------------------------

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
      )
      from public.platform_subscriptions s
      where s.organization_id = p_organization_id
      limit 1
    ),
    false
  );
$$;

revoke all on function app.is_subscription_expired(uuid) from public, anon, authenticated;

create or replace function public.my_agency_subscription_states()
returns table (
  organization_id    uuid,
  status             public.subscription_status,
  is_expired         boolean,
  current_period_end timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.organization_id,
    s.status,
    app.is_subscription_expired(m.organization_id) as is_expired,
    s.current_period_end
  from public.organization_members m
  left join public.platform_subscriptions s on s.organization_id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

comment on function public.my_agency_subscription_states() is
  'Returns subscription status and expiration lock state for every agency the caller actively belongs to.';

revoke all on function public.my_agency_subscription_states() from public, anon;
grant execute on function public.my_agency_subscription_states() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Keep canceled/expired subscriptions expired & allow renewing same plan
-- -----------------------------------------------------------------------------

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
    -- Preserve expired/canceled state instead of silently moving to Free so
    -- renewal on Billing is required (unless Free is explicitly chosen).
    update public.platform_subscriptions s
       set status = 'canceled'::public.subscription_status,
           provider = 'manual',
           razorpay_subscription_id = null,
           current_period_end = coalesce(p_current_period_end, s.current_period_end),
           last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at),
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
      where s.organization_id = p_organization_id
        and s.plan_id = p.id
        and s.status not in ('unpaid', 'canceled', 'incomplete_expired')
    )
  from public.platform_plans p
  where p.is_active
  order by p.sort_order, p.amount_minor, p.name;
end;
$$;

revoke all on function public.agency_available_plans(uuid) from public, anon;
grant execute on function public.agency_available_plans(uuid) to authenticated;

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
    last_event_at,
    plan_selected_at
  ) values (
    p_organization_id,
    p_plan_id,
    'active',
    'free',
    null,
    null,
    null,
    now()
  )
  on conflict (organization_id) do update
    set plan_id = excluded.plan_id,
        status = 'active',
        provider = 'free',
        razorpay_subscription_id = null,
        current_period_end = null,
        pending_plan_id = null,
        pending_razorpay_subscription_id = null,
        last_event_at = null,
        plan_selected_at = coalesce(public.platform_subscriptions.plan_selected_at, now());
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Block operational data mutations when subscription is expired/unpaid
-- -----------------------------------------------------------------------------

create or replace function app.enforce_active_subscription_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_col    text := coalesce(tg_argv[0], 'organization_id');
  v_row    jsonb;
  v_org_id uuid;
begin
  -- System jobs, migrations, ON DELETE SET NULL, and service_role bypass client expiry lock.
  if (select auth.uid()) is null or current_user = 'service_role' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org_id := nullif(v_row ->> v_col, '')::uuid;

  if v_org_id is not null and app.is_subscription_expired(v_org_id) then
    raise exception 'Your agency subscription has expired or payment stopped. Renew your plan on Billing to resume.'
      using errcode = '42501';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function app.enforce_active_subscription_trigger() from public, anon, authenticated;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'vehicles',
    'vehicle_documents',
    'vehicle_images',
    'customers',
    'customer_documents',
    'drivers',
    'rentals',
    'rental_line_items',
    'rental_drivers',
    'rental_contracts',
    'rental_condition_photos',
    'payments',
    'expenses',
    'expense_categories',
    'expense_vendors',
    'expense_attachments',
    'ap_bills',
    'ap_bill_payments',
    'financing_agreements',
    'financing_installments',
    'financing_payments',
    'financing_documents',
    'lenders',
    'maintenance_records',
    'tolls_and_fines',
    'invoices',
    'gps_provider_connections',
    'gps_units',
    'gps_unit_assignments',
    'organization_invitations',
    'organization_settings'
  ];
begin
  foreach v_table in array v_tables loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_enforce_active_subscription', v_table);
    execute format(
      'create trigger %I before insert or update or delete on public.%I for each row execute function app.enforce_active_subscription_trigger(''organization_id'')',
      v_table || '_enforce_active_subscription',
      v_table
    );
  end loop;

  drop trigger if exists organizations_enforce_active_subscription on public.organizations;
  create trigger organizations_enforce_active_subscription
    before insert or update or delete on public.organizations
    for each row execute function app.enforce_active_subscription_trigger('id');
end
$$;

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
      'my_agency_subscription_states',
      'agency_available_plans',
      'platform_set_plan_active',
      'platform_service_record_subscription'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
