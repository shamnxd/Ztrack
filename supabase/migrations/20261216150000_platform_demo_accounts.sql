-- =============================================================================
-- Platform Admin: Temporary Demo IDs (1-hour auto-expiring sandbox accounts)
--
-- Lets a verified platform operator mint a temporary login (email + password)
-- provisioned with an isolated agency, customized feature flags and fleet/team
-- quotas (numeric or unlimited), valid for 1 hour.
--
-- Once `expires_at <= now()`:
--   1. `app.is_subscription_expired()` blocks all writes immediately.
--   2. `public.platform_cleanup_expired_demos()` + `pg_cron` (when available) +
--      the `platform-demos` Edge Function sweep delete all records, storage files,
--      the demo agency, profile, and auth user completely.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Demo tracking table
-- -----------------------------------------------------------------------------

create table if not exists public.platform_demo_accounts (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid references public.organizations (id) on delete set null,
  user_id           uuid not null,
  demo_email        text not null,
  demo_label        text not null,
  features_snapshot jsonb not null default '{}'::jsonb,
  limits_snapshot   jsonb not null default '{}'::jsonb,
  expires_at        timestamptz not null default (now() + interval '1 hour'),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);

create index if not exists platform_demo_accounts_expires_idx
  on public.platform_demo_accounts (expires_at);

create index if not exists platform_demo_accounts_org_idx
  on public.platform_demo_accounts (organization_id)
  where organization_id is not null;

alter table public.platform_demo_accounts enable row level security;
revoke all on table public.platform_demo_accounts from public, anon, authenticated;

drop policy if exists platform_demo_accounts_no_client on public.platform_demo_accounts;
create policy platform_demo_accounts_no_client on public.platform_demo_accounts
  for all to authenticated
  using (false)
  with check (false);

-- -----------------------------------------------------------------------------
-- 2. Enforce immediate expiry at `expires_at <= now()`
-- -----------------------------------------------------------------------------

create or replace function app.is_subscription_expired(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.platform_demo_accounts d
      where d.organization_id = p_organization_id
        and d.expires_at <= now()
    )
    or coalesce(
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

-- -----------------------------------------------------------------------------
-- 3. Internal teardown helper (deletes all records, org, profile & auth user)
-- -----------------------------------------------------------------------------

create or replace function app.delete_demo_account_internal(p_demo_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_demo public.platform_demo_accounts;
begin
  select *
    into v_demo
    from public.platform_demo_accounts d
   where d.id = p_demo_id
   for update;

  if v_demo.id is null then
    return false;
  end if;

  perform set_config('app.provisioning', 'on', true);
  perform set_config('app.platform_wipe', 'on', true);

  if v_demo.organization_id is not null then
    -- Clear every operational and configuration record belonging to the demo agency.
    delete from public.tolls_and_fines where organization_id = v_demo.organization_id;
    delete from public.ap_bill_payments where organization_id = v_demo.organization_id;
    delete from public.ap_bills where organization_id = v_demo.organization_id;
    delete from public.invoices where organization_id = v_demo.organization_id;
    delete from public.payments where organization_id = v_demo.organization_id;

    delete from public.expense_attachments where organization_id = v_demo.organization_id;
    delete from public.expense_change_events where organization_id = v_demo.organization_id;
    delete from public.expenses where organization_id = v_demo.organization_id;
    delete from public.expense_vendors where organization_id = v_demo.organization_id;

    delete from public.financing_documents where organization_id = v_demo.organization_id;
    delete from public.financing_change_events where organization_id = v_demo.organization_id;
    delete from public.financing_payments where organization_id = v_demo.organization_id;
    delete from public.financing_installments where organization_id = v_demo.organization_id;
    delete from public.financing_agreements where organization_id = v_demo.organization_id;
    delete from public.lenders where organization_id = v_demo.organization_id;

    delete from public.rental_contract_signing_links where organization_id = v_demo.organization_id;
    delete from public.rental_condition_photos where organization_id = v_demo.organization_id;
    delete from public.rental_contracts where organization_id = v_demo.organization_id;
    delete from public.rental_line_items where organization_id = v_demo.organization_id;
    delete from public.rental_drivers where organization_id = v_demo.organization_id;
    delete from public.rental_vehicle_assignments where organization_id = v_demo.organization_id;

    delete from public.vehicle_movements where organization_id = v_demo.organization_id;
    delete from public.quotations where organization_id = v_demo.organization_id;
    delete from public.rentals where organization_id = v_demo.organization_id;

    delete from public.gps_positions where organization_id = v_demo.organization_id;
    delete from public.gps_sync_runs where organization_id = v_demo.organization_id;
    delete from public.gps_unit_assignments where organization_id = v_demo.organization_id;
    delete from public.gps_units where organization_id = v_demo.organization_id;
    delete from public.gps_provider_connections where organization_id = v_demo.organization_id;

    delete from public.maintenance_records where organization_id = v_demo.organization_id;
    delete from public.vehicle_documents where organization_id = v_demo.organization_id;
    delete from public.vehicle_images where organization_id = v_demo.organization_id;
    delete from public.vehicles where organization_id = v_demo.organization_id;

    delete from public.customer_documents where organization_id = v_demo.organization_id;
    delete from public.customers where organization_id = v_demo.organization_id;
    delete from public.drivers where organization_id = v_demo.organization_id;

    delete from public.notification_event_recipients r
     using public.notification_events e
     where r.event_id = e.id
       and e.organization_id = v_demo.organization_id;
    delete from public.notification_states where organization_id = v_demo.organization_id;
    delete from public.notification_events where organization_id = v_demo.organization_id;

    delete from public.support_ticket_comments c
     using public.support_tickets t
     where c.ticket_id = t.id
       and t.organization_id = v_demo.organization_id;
    delete from public.support_tickets where organization_id = v_demo.organization_id;

    delete from public.organization_invitations where organization_id = v_demo.organization_id;
    delete from public.organization_team_events where organization_id = v_demo.organization_id;
    delete from public.expense_categories where organization_id = v_demo.organization_id;
    delete from public.organization_feature_overrides where organization_id = v_demo.organization_id;
    delete from public.platform_payments where organization_id = v_demo.organization_id;
    delete from public.platform_subscriptions where organization_id = v_demo.organization_id;
    delete from public.organization_settings where organization_id = v_demo.organization_id;
    delete from public.organization_members where organization_id = v_demo.organization_id;
    delete from public.organizations where id = v_demo.organization_id;
  end if;

  delete from public.platform_demo_accounts where id = v_demo.id;

  -- Remove demo profile & auth.users account if not linked to any real org or operator.
  if not exists (
    select 1 from public.organization_members m where m.user_id = v_demo.user_id
  ) and not exists (
    select 1 from public.platform_operators po where po.user_id = v_demo.user_id
  ) then
    delete from public.profiles where id = v_demo.user_id;
    begin
      delete from auth.users where id = v_demo.user_id;
    exception
      when others then
        -- Edge Function also invokes auth.admin.deleteUser() after clearing Storage.
        null;
    end;
  end if;

  return true;
end;
$$;

revoke all on function app.delete_demo_account_internal(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Platform Operator & Service RPCs
-- -----------------------------------------------------------------------------

create or replace function public.platform_demo_list()
returns table (
  id                uuid,
  organization_id   uuid,
  user_id           uuid,
  demo_email        text,
  demo_label        text,
  features_snapshot jsonb,
  limits_snapshot   jsonb,
  expires_at        timestamptz,
  created_at        timestamptz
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
    d.id,
    d.organization_id,
    d.user_id,
    d.demo_email,
    d.demo_label,
    d.features_snapshot,
    d.limits_snapshot,
    d.expires_at,
    d.created_at
  from public.platform_demo_accounts d
  order by d.created_at desc;
end;
$$;

revoke all on function public.platform_demo_list() from public, anon;
grant execute on function public.platform_demo_list() to authenticated, service_role;

create or replace function public.platform_service_provision_demo(
  p_user_id           uuid,
  p_email             text,
  p_label             text,
  p_overrides         jsonb,
  p_features_snapshot jsonb,
  p_limits_snapshot   jsonb,
  p_created_by        uuid default null,
  p_country           text default 'OM',
  p_currency          text default 'OMR',
  p_time_zone         text default 'Asia/Muscat',
  p_locale            text default 'en'
)
returns public.platform_demo_accounts
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label      text := left(coalesce(nullif(btrim(coalesce(p_label, '')), ''), 'Ztrack Live Demo'), 120);
  v_email      text := lower(btrim(coalesce(p_email, '')));
  v_org        public.organizations;
  v_plan_id    uuid;
  v_overrides  jsonb := app.normalize_feature_overrides(coalesce(p_overrides, '{}'::jsonb));
  v_expires_at timestamptz := now() + interval '1 hour';
  v_demo       public.platform_demo_accounts;
begin
  if (select auth.uid()) is not null and current_user <> 'service_role' then
    raise exception 'Service role is required.' using errcode = '42501';
  end if;

  if p_user_id is null or v_email = '' then
    raise exception 'Demo user id and email are required.' using errcode = '22023';
  end if;

  perform set_config('app.provisioning', 'on', true);

  v_org := app.provision_organization(
    p_user_id,
    v_label,
    p_country,
    p_currency,
    p_time_zone,
    p_locale
  );

  -- Demo logins skip verify-email banners and start active immediately.
  update public.profiles
     set email_verified_at = now()
   where id = p_user_id;

  select p.id
    into v_plan_id
    from public.platform_plans p
   order by p.is_default desc, p.amount_minor desc, p.created_at asc
   limit 1;

  if v_plan_id is not null then
    insert into public.platform_subscriptions (
      organization_id,
      plan_id,
      status,
      provider,
      current_period_end,
      plan_selected_at,
      updated_by
    )
    values (
      v_org.id,
      v_plan_id,
      'active',
      'manual',
      v_expires_at,
      now(),
      p_created_by
    )
    on conflict (organization_id) do update
      set plan_id            = excluded.plan_id,
          status             = 'active',
          provider           = 'manual',
          current_period_end = v_expires_at,
          plan_selected_at   = coalesce(public.platform_subscriptions.plan_selected_at, now()),
          updated_by         = excluded.updated_by;
  end if;

  insert into public.organization_feature_overrides (organization_id, overrides, updated_by)
  values (v_org.id, v_overrides, p_created_by)
  on conflict (organization_id) do update
    set overrides  = excluded.overrides,
        updated_by = excluded.updated_by;

  insert into public.platform_demo_accounts (
    organization_id,
    user_id,
    demo_email,
    demo_label,
    features_snapshot,
    limits_snapshot,
    expires_at,
    created_by
  )
  values (
    v_org.id,
    p_user_id,
    v_email,
    v_label,
    coalesce(p_features_snapshot, '{}'::jsonb),
    coalesce(p_limits_snapshot, '{}'::jsonb),
    v_expires_at,
    p_created_by
  )
  returning * into v_demo;

  return v_demo;
end;
$$;

revoke all on function public.platform_service_provision_demo(
  uuid, text, text, jsonb, jsonb, jsonb, uuid, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.platform_service_provision_demo(
  uuid, text, text, jsonb, jsonb, jsonb, uuid, text, text, text, text
) to service_role;

create or replace function public.platform_service_delete_demo(p_demo_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and current_user <> 'service_role' then
    raise exception 'Service role is required.' using errcode = '42501';
  end if;

  return app.delete_demo_account_internal(p_demo_id);
end;
$$;

revoke all on function public.platform_service_delete_demo(uuid) from public, anon, authenticated;
grant execute on function public.platform_service_delete_demo(uuid) to service_role;

create or replace function public.platform_cleanup_expired_demos()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row   record;
  v_count integer := 0;
begin
  if (select auth.uid()) is not null
     and current_user <> 'service_role'
     and not app.is_platform_operator() then
    raise exception 'Only platform operators can clean up expired demo accounts.' using errcode = '42501';
  end if;

  for v_row in
    select d.id
      from public.platform_demo_accounts d
     where d.expires_at <= now()
     order by d.expires_at asc
  loop
    if app.delete_demo_account_internal(v_row.id) then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.platform_cleanup_expired_demos() from public, anon;
grant execute on function public.platform_cleanup_expired_demos() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Schedule 1-minute automatic expiry sweep via pg_cron when available
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'ztrack-cleanup-expired-demos',
      '* * * * *',
      'select public.platform_cleanup_expired_demos();'
    );
  end if;
exception
  when others then
    -- Environments without pg_cron (e.g., local test harnesses) still run sweep
    -- on Edge Function list/cleanup calls and block access immediately at expires_at.
    null;
end;
$$;
