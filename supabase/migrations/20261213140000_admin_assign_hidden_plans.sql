-- =============================================================================
-- Allow Platform Admin to Assign Hidden / Archived Plans to Agencies
-- =============================================================================
-- Public signup and agency Billing self-service remain restricted to visible
-- (`is_active = true`) plans, while platform operators can assign any existing
-- plan (including hidden/archived custom or legacy plans) explicitly by ID.
-- =============================================================================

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
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    raise exception 'That agency does not exist.' using errcode = 'P0002';
  end if;

  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'canceled') then
    raise exception 'Choose a subscription status.' using errcode = '22023';
  end if;

  select p.amount_minor, p.is_active into v_amount, v_active
  from public.platform_plans p
  where p.id = v_plan;

  if v_amount is null then
    raise exception 'Choose an active plan.' using errcode = '22023';
  end if;

  -- Implicit fallback (`p_plan_id is null`, i.e. "Cancel and move to Free")
  -- still requires an active default Free plan; explicit selection of any
  -- existing hidden/archived plan (`p_plan_id is not null`) is allowed.
  if p_plan_id is null and not v_active then
    raise exception 'The default Free plan is currently hidden.' using errcode = '22023';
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
