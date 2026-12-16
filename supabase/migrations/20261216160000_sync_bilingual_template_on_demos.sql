-- 20261216160000_sync_bilingual_template_on_demos.sql
--
-- Ensure `organization_settings.agreement_template` stays aligned with the
-- resolved agency contract template (e.g. when temporary demo accounts are
-- provisioned with `bilingual_arabic_agreement`).

update public.organization_settings s
   set agreement_template = app.agency_contract_template(s.organization_id)
 where s.agreement_template is distinct from app.agency_contract_template(s.organization_id);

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
  v_template   text := case
    when coalesce((v_overrides ->> 'bilingual_arabic_agreement')::boolean, false) then 'bilingual_om'
    else 'standard'
  end;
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

  update public.organization_settings
     set agreement_template = v_template
   where organization_id = v_org.id;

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

  insert into public.organization_feature_overrides (
    organization_id,
    overrides,
    contract_template,
    updated_by
  )
  values (v_org.id, v_overrides, v_template, p_created_by)
  on conflict (organization_id) do update
    set overrides         = excluded.overrides,
        contract_template = excluded.contract_template,
        updated_by        = excluded.updated_by;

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
