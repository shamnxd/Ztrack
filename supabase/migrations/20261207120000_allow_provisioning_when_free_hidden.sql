-- Allow initial agency provisioning (organizations, organization_settings,
-- expense_categories) when the default Free plan is hidden, so Step 2
-- ("Set up your agency") succeeds and leads cleanly into Step 3 ("Choose a plan").
-- Post-provisioning operational writes (vehicles, rentals, etc.) remain blocked
-- until an active plan is selected or paid.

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

  -- Allow initial workspace provisioning inside app.provision_organization()
  -- even when the default Free plan is hidden (is_active = false).
  if current_setting('app.provisioning', true) = 'on'
     and tg_op = 'INSERT'
     and tg_table_name in ('organizations', 'organization_settings', 'expense_categories') then
    return new;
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
