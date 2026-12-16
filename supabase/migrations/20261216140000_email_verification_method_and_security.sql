-- =============================================================================
-- 1. Storage path traversal defense-in-depth (`organization_id_from_storage_path`)
-- 2. Platform-configurable email verification method (`otp` | `link`, default `otp`)
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Harden storage path org-id extraction against path traversal segments
-- -----------------------------------------------------------------------------

create or replace function app.organization_id_from_storage_path(p_name text)
returns uuid
language plpgsql
immutable
parallel safe
as $$
begin
  if p_name is null
     or p_name = ''
     or p_name like '/%'
     or p_name like '%\%'
     or position('..' in p_name) > 0
     or position('//' in p_name) > 0 then
    return null;
  end if;

  return split_part(p_name, '/', 1)::uuid;
exception
  when others then
    return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Email verification method (`otp` or `link`) on platform_settings
-- -----------------------------------------------------------------------------

alter table public.platform_settings
  add column if not exists email_verification_method text not null default 'otp';

alter table public.platform_settings
  drop constraint if exists platform_settings_email_verification_method_chk,
  add constraint platform_settings_email_verification_method_chk
    check (email_verification_method in ('link', 'otp'));

comment on column public.platform_settings.email_verification_method is
  'How new sign-ups confirm their email when require_email_verification is true: otp (code entry) or link (confirmation URL).';

drop function if exists public.platform_get_settings();
create or replace function public.platform_get_settings()
returns table (
  company_name               text,
  support_email              text,
  last_webhook_at            timestamptz,
  last_webhook_event         text,
  require_email_verification boolean,
  email_verification_method  text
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
    s.company_name,
    s.support_email,
    s.last_webhook_at,
    s.last_webhook_event,
    s.require_email_verification,
    s.email_verification_method
  from public.platform_settings s
  where s.id;
end;
$$;

revoke all on function public.platform_get_settings() from public, anon, authenticated;
grant execute on function public.platform_get_settings() to authenticated, service_role;

drop function if exists public.platform_update_settings(text, text, boolean);
drop function if exists public.platform_update_settings(text, text, boolean, text);
create or replace function public.platform_update_settings(
  p_company_name               text,
  p_support_email              text,
  p_require_email_verification boolean default null,
  p_email_verification_method  text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name   text := nullif(btrim(coalesce(p_company_name, '')), '');
  v_email  text := nullif(lower(btrim(coalesce(p_support_email, ''))), '');
  v_method text := nullif(lower(btrim(coalesce(p_email_verification_method, ''))), '');
begin
  perform app.assert_platform_operator();

  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Keep the company name under 120 characters.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid support email.' using errcode = '22023';
  end if;
  if v_method is not null and v_method not in ('link', 'otp') then
    raise exception 'Choose either OTP code or verification link.' using errcode = '22023';
  end if;

  insert into public.platform_settings (
    id,
    company_name,
    support_email,
    require_email_verification,
    email_verification_method
  )
  values (
    true,
    v_name,
    v_email,
    coalesce(p_require_email_verification, true),
    coalesce(v_method, 'otp')
  )
  on conflict (id) do update
    set company_name = excluded.company_name,
        support_email = excluded.support_email,
        require_email_verification = coalesce(
          p_require_email_verification,
          public.platform_settings.require_email_verification
        ),
        email_verification_method = coalesce(
          v_method,
          public.platform_settings.email_verification_method
        );

  perform app.record_platform_admin_event('settings_updated');
end;
$$;

revoke all on function public.platform_update_settings(text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.platform_update_settings(text, text, boolean, text) to authenticated, service_role;

drop function if exists public.auth_signup_policy();
create or replace function public.auth_signup_policy()
returns table (
  require_email_verification boolean,
  email_verification_method  text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select s.require_email_verification from public.platform_settings s where s.id), true),
    coalesce((select s.email_verification_method from public.platform_settings s where s.id), 'otp');
$$;

revoke all on function public.auth_signup_policy() from public, anon, authenticated;
grant execute on function public.auth_signup_policy() to anon, authenticated, service_role;
