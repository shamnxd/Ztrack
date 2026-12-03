-- =============================================================================
-- Security hardening (production readiness)
--
-- 1. Revoke self-registration of platform operators from authenticated users;
--    bootstrap goes through service_role (`platform_service_grant_operator`).
-- 2. Serialize operator grant/revoke with pg_advisory_xact_lock so concurrent
--    removals cannot leave zero admins.
-- 3. Add `platform_admin_events` append-only audit log and record admin actions.
-- 4. Fire `organization_members_refuse_platform_operator` on UPDATE as well as
--    INSERT, and check inviter authority before reinstating a suspended member.
-- 5. Track `last_event_at` on `platform_subscriptions` so out-of-order webhooks
--    cannot overwrite or downgrade newer state.
-- 6. Provide SECURITY INVOKER distinct RPCs for customer countries and vehicle
--    makes so filter menus are never truncated by the 1,000-row API cap.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Platform admin audit table
-- -----------------------------------------------------------------------------

create table if not exists public.platform_admin_events (
  id                     uuid primary key default gen_random_uuid(),
  actor_id               uuid references auth.users (id) on delete set null,
  event_type             text not null check (char_length(btrim(event_type)) between 2 and 80),
  target_user_id         uuid references auth.users (id) on delete set null,
  target_organization_id uuid references public.organizations (id) on delete set null,
  target_plan_id         uuid references public.platform_plans (id) on delete set null,
  details                jsonb not null default '{}'::jsonb,
  created_at             timestamptz not null default now()
);

create index if not exists platform_admin_events_created_idx
  on public.platform_admin_events (created_at desc);

comment on table public.platform_admin_events is
  'Append-only audit trail of platform administrator actions. Never writable by agency clients.';

alter table public.platform_admin_events enable row level security;

revoke all on table public.platform_admin_events from public, anon, authenticated;
grant select, insert on table public.platform_admin_events to service_role;

drop policy if exists platform_admin_events_no_client on public.platform_admin_events;
create policy platform_admin_events_no_client on public.platform_admin_events
  for select to authenticated using (false);

create or replace function app.record_platform_admin_event(
  p_event_type             text,
  p_target_user_id         uuid default null,
  p_target_organization_id uuid default null,
  p_target_plan_id         uuid default null,
  p_details                jsonb default '{}'::jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.platform_admin_events (
    actor_id,
    event_type,
    target_user_id,
    target_organization_id,
    target_plan_id,
    details
  ) values (
    (select auth.uid()),
    p_event_type,
    p_target_user_id,
    p_target_organization_id,
    p_target_plan_id,
    coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

revoke all on function app.record_platform_admin_event(text, uuid, uuid, uuid, jsonb)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Lock down operator registration + serialize grant/revoke + audit events
-- -----------------------------------------------------------------------------

revoke all on function public.register_platform_operator() from public, anon, authenticated;

create or replace function public.platform_service_grant_operator(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'Choose an account.' using errcode = '22023';
  end if;

  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'That account does not exist.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.organization_members m where m.user_id = p_user_id
  ) then
    raise exception 'An agency account cannot become an admin.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(81421001);

  insert into public.platform_operators (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  perform app.record_platform_admin_event('operator_bootstrapped', p_user_id);
end;
$$;

revoke all on function public.platform_service_grant_operator(uuid) from public, anon, authenticated;
grant execute on function public.platform_service_grant_operator(uuid) to service_role;

create or replace function public.platform_grant_operator(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if p_user_id is null then
    raise exception 'Choose an account.' using errcode = '22023';
  end if;

  if not exists (select 1 from auth.users users where users.id = p_user_id) then
    raise exception 'That account does not exist.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.organization_members members
    where members.user_id = p_user_id
  ) then
    raise exception 'An agency account cannot become an admin.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(81421001);

  insert into public.platform_operators (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  perform app.record_platform_admin_event('operator_granted', p_user_id);
end;
$$;

create or replace function public.platform_revoke_operator(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if p_user_id is null or p_user_id = (select auth.uid()) then
    raise exception 'You cannot remove your own admin account.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(81421001);

  if (select count(*) from public.platform_operators) <= 1 then
    raise exception 'The last admin account cannot be removed.' using errcode = '42501';
  end if;

  delete from public.platform_operators operators
  where operators.user_id = p_user_id;

  if not found then
    raise exception 'That account is not an admin.' using errcode = '22023';
  end if;

  perform app.record_platform_admin_event('operator_revoked', p_user_id);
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

  perform app.record_platform_admin_event(
    'plan_created',
    null,
    null,
    v_id,
    jsonb_build_object('name', v_name, 'amount_minor', p_amount_minor, 'interval', p_billing_interval)
  );

  return v_id;
exception
  when unique_violation then
    raise exception 'A plan with that name already exists.' using errcode = '23505';
  when check_violation then
    raise exception 'Enter a three-letter currency and a monthly or yearly price.' using errcode = '22023';
end;
$$;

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

  perform app.record_platform_admin_event(
    'plan_active_changed',
    null,
    null,
    p_plan_id,
    jsonb_build_object('is_active', coalesce(p_active, false))
  );
end;
$$;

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

  perform app.record_platform_admin_event('default_plan_changed', null, null, p_plan_id);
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

  perform app.record_platform_admin_event('settings_updated');
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Membership trigger on UPDATE + reinstatement inviter-authority check
-- -----------------------------------------------------------------------------

drop trigger if exists organization_members_refuse_platform_operator on public.organization_members;
drop trigger if exists organization_members_00_refuse_platform_operator on public.organization_members;
-- Named with leading 00 so it fires before organization_members_freeze_columns restores user_id.
create trigger organization_members_00_refuse_platform_operator
  before insert or update on public.organization_members
  for each row execute function app.refuse_agency_membership_for_platform_operator();

create or replace function public.accept_team_invitation(p_token text)
returns table (
  organization_id   uuid,
  organization_name text,
  role              public.org_role,
  outcome           text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor        uuid := (select auth.uid());
  v_email        text;
  v_confirmed_at timestamptz;
  v_invitation   public.organization_invitations;
  v_state        text;
  v_inviter_role public.org_role;
  v_existing     public.org_role;
  v_status       public.member_status;
  v_org_name     text;
  v_organization uuid;
  v_invited_email text;
begin
  if v_actor is null then
    raise exception 'Sign in to accept this invitation.' using errcode = '42501';
  end if;

  select app.normalize_email(u.email), u.email_confirmed_at
    into v_email, v_confirmed_at
  from auth.users u
  where u.id = v_actor;

  if v_email is null then
    raise exception 'Your account has no email address on file.' using errcode = '42501';
  end if;
  if v_confirmed_at is null then
    raise exception 'Confirm your email address before joining an agency.' using errcode = '42501';
  end if;

  select i.organization_id, i.email_normalized
    into v_organization, v_invited_email
  from public.organization_invitations i
  where i.token_digest = app.invitation_token_digest(p_token);

  if v_organization is null then
    raise exception 'That invitation link is not valid.' using errcode = 'P0002';
  end if;

  if v_invited_email <> v_email then
    raise exception 'This invitation was sent to a different account.' using errcode = '42501';
  end if;

  perform app.lock_organization_membership(v_organization);

  select * into v_invitation
  from public.organization_invitations i
  where i.token_digest = app.invitation_token_digest(p_token)
  for update;

  if not found then
    raise exception 'That invitation link is not valid.' using errcode = 'P0002';
  end if;

  v_state := app.invitation_state(v_invitation.accepted_at, v_invitation.revoked_at, v_invitation.expires_at);

  if v_state = 'revoked' then
    raise exception 'That invitation was withdrawn.' using errcode = '42501';
  end if;
  if v_state = 'expired' then
    raise exception 'That invitation has expired. Ask for a new one.' using errcode = '42501';
  end if;

  select o.name into v_org_name
  from public.organizations o
  where o.id = v_invitation.organization_id;

  if v_org_name is null then
    raise exception 'That agency no longer exists.' using errcode = 'P0002';
  end if;

  select m.role, m.status into v_existing, v_status
  from public.organization_members m
  where m.organization_id = v_invitation.organization_id
    and m.user_id = v_actor
  for update;

  if v_state = 'accepted' then
    if v_invitation.accepted_by = v_actor and v_existing is not null and v_status = 'active' then
      return query select v_invitation.organization_id, v_org_name, v_existing, 'already_member'::text;
      return;
    end if;

    raise exception 'That invitation has already been used.' using errcode = '42501';
  end if;

  if v_existing is not null and v_status = 'active' then
    update public.organization_invitations
       set accepted_at = now(), accepted_by = v_actor
     where id = v_invitation.id;

    perform app.record_team_event(
      v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
      null, v_existing, v_invitation.id, 'Already a member; the invitation was closed.'
    );

    return query select v_invitation.organization_id, v_org_name, v_existing, 'already_member'::text;
    return;
  end if;

  -- Check inviter authority BEFORE either reinstatement or new insertion.
  if v_invitation.invited_by is not null then
    select m.role into v_inviter_role
    from public.organization_members m
    where m.organization_id = v_invitation.organization_id
      and m.user_id = v_invitation.invited_by
      and m.status = 'active';

    if not app.may_grant_role(v_inviter_role, v_invitation.role) then
      raise exception 'That invitation is no longer valid. Ask an administrator to send a new one.'
        using errcode = '42501';
    end if;
  end if;

  if v_existing is not null then
    perform set_config('app.membership_operation', 'on', true);

    update public.organization_members m
       set status = 'active', role = v_invitation.role
     where m.organization_id = v_invitation.organization_id
       and m.user_id = v_actor;

    update public.organization_invitations
       set accepted_at = now(), accepted_by = v_actor
     where id = v_invitation.id;

    perform set_config('app.membership_operation', 'off', true);

    perform app.record_team_event(
      v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
      v_existing, v_invitation.role, v_invitation.id, 'Readmitted from a suspended membership.'
    );

    return query select v_invitation.organization_id, v_org_name, v_invitation.role, 'joined'::text;
    return;
  end if;

  perform set_config('app.membership_operation', 'on', true);

  insert into public.organization_members (organization_id, user_id, role, status, invited_by)
  values (v_invitation.organization_id, v_actor, v_invitation.role, 'active', v_invitation.invited_by);

  update public.organization_invitations
     set accepted_at = now(), accepted_by = v_actor
   where id = v_invitation.id;

  perform set_config('app.membership_operation', 'off', true);

  perform app.record_team_event(
    v_invitation.organization_id, 'invitation_accepted', v_actor, v_invitation.email,
    null, v_invitation.role, v_invitation.id, null
  );

  return query select v_invitation.organization_id, v_org_name, v_invitation.role, 'joined'::text;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Webhook event ordering + admin plan change audit
-- -----------------------------------------------------------------------------

alter table public.platform_subscriptions
  add column if not exists last_event_at timestamptz;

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
    organization_id, plan_id, status, provider, updated_by, last_event_at
  ) values (
    p_organization_id, v_plan, p_status,
    case when v_amount = 0 then 'free' else 'manual' end,
    (select auth.uid()),
    null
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
        updated_by = excluded.updated_by;

  perform app.record_platform_admin_event(
    'agency_plan_changed',
    null,
    p_organization_id,
    v_plan,
    jsonb_build_object('status', p_status)
  );
end;
$$;

drop function if exists public.platform_service_record_subscription(
  uuid, uuid, text, public.subscription_status, timestamptz
);

create function public.platform_service_record_subscription(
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

    insert into public.platform_subscriptions (organization_id, plan_id, status, provider, last_event_at)
    values (p_organization_id, v_plan, 'active', 'free', null)
    on conflict on constraint platform_subscriptions_pkey do update
      set plan_id = excluded.plan_id,
          status = 'active',
          provider = 'free',
          razorpay_subscription_id = null,
          current_period_end = null,
          pending_plan_id = null,
          pending_razorpay_subscription_id = null,
          last_event_at = null,
          updated_by = null;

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
             updated_by = null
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
           last_event_at = greatest(coalesce(s.last_event_at, '-infinity'::timestamptz), v_event_at)
     where s.organization_id = v_row.organization_id;
  end if;

  if v_superseded = p_razorpay_subscription_id then
    v_superseded := null;
  end if;

  return query select v_row.organization_id, v_superseded;
end;
$$;

revoke all on function public.platform_service_record_subscription(
  uuid, uuid, text, public.subscription_status, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.platform_service_record_subscription(
  uuid, uuid, text, public.subscription_status, timestamptz, timestamptz
) to service_role;

-- -----------------------------------------------------------------------------
-- 5. Distinct filter RPCs (SECURITY INVOKER — RLS enforces tenancy)
-- -----------------------------------------------------------------------------

create or replace function public.customer_nationality_countries(p_organization_id uuid)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct c.nationality_country_code::text
  from public.customers c
  where c.organization_id = p_organization_id
    and c.nationality_country_code is not null
  order by 1;
$$;

create or replace function public.vehicle_makes(p_organization_id uuid)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct v.make
  from public.vehicles v
  where v.organization_id = p_organization_id
    and v.archived_at is null
  order by 1;
$$;

revoke all on function public.customer_nationality_countries(uuid) from public, anon;
revoke all on function public.vehicle_makes(uuid) from public, anon;
grant execute on function public.customer_nationality_countries(uuid) to authenticated;
grant execute on function public.vehicle_makes(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Self-checks
-- -----------------------------------------------------------------------------

do $$
begin
  if has_function_privilege('authenticated', 'public.register_platform_operator()', 'EXECUTE') then
    raise exception 'authenticated can still execute register_platform_operator';
  end if;

  if has_function_privilege('anon', 'public.register_platform_operator()', 'EXECUTE') then
    raise exception 'anon can execute register_platform_operator';
  end if;

  if has_function_privilege('authenticated', 'public.platform_service_grant_operator(uuid)', 'EXECUTE') then
    raise exception 'authenticated can execute platform_service_grant_operator';
  end if;

  if has_table_privilege('authenticated', 'public.platform_admin_events', 'SELECT') then
    raise exception 'authenticated can read platform_admin_events';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'platform_admin_events' and c.relrowsecurity
  ) then
    raise exception 'platform_admin_events does not have row level security enabled';
  end if;
end
$$;
