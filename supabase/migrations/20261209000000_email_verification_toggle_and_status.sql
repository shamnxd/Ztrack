-- =============================================================================
-- Platform-controlled signup email verification toggle + per-user verification
-- tracking for notifications.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Platform setting: require_email_verification
-- -----------------------------------------------------------------------------

alter table public.platform_settings
  add column if not exists require_email_verification boolean not null default true;

comment on column public.platform_settings.require_email_verification is
  'When true (default), sign-ups must verify email before signing in. When false, accounts activate immediately and see an in-app verify-email notification.';

drop function if exists public.platform_get_settings();
create or replace function public.platform_get_settings()
returns table (
  company_name               text,
  support_email              text,
  last_webhook_at            timestamptz,
  last_webhook_event         text,
  require_email_verification boolean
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
    s.require_email_verification
  from public.platform_settings s
  where s.id;
end;
$$;

revoke all on function public.platform_get_settings() from public, anon, authenticated;
grant execute on function public.platform_get_settings() to authenticated, service_role;

drop function if exists public.platform_update_settings(text, text);
drop function if exists public.platform_update_settings(text, text, boolean);
create or replace function public.platform_update_settings(
  p_company_name               text,
  p_support_email              text,
  p_require_email_verification boolean default null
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

  insert into public.platform_settings (
    id,
    company_name,
    support_email,
    require_email_verification
  )
  values (
    true,
    v_name,
    v_email,
    coalesce(p_require_email_verification, true)
  )
  on conflict (id) do update
    set company_name = excluded.company_name,
        support_email = excluded.support_email,
        require_email_verification = coalesce(
          p_require_email_verification,
          public.platform_settings.require_email_verification
        );

  perform app.record_platform_admin_event('settings_updated');
end;
$$;

revoke all on function public.platform_update_settings(text, text, boolean) from public, anon, authenticated;
grant execute on function public.platform_update_settings(text, text, boolean) to authenticated, service_role;

/**
 * Public read-only signup policy for the sign-up screen.
 * Exposes only whether email verification is required at sign-up, never company
 * billing metadata or webhook status.
 */
create or replace function public.auth_signup_policy()
returns table (require_email_verification boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.require_email_verification from public.platform_settings s where s.id),
    true
  );
$$;

revoke all on function public.auth_signup_policy() from public, anon, authenticated;
grant execute on function public.auth_signup_policy() to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Track real email verification separately from GoTrue sign-in confirmation
-- -----------------------------------------------------------------------------

alter table public.profiles
  add column if not exists email_verified_at timestamptz;

comment on column public.profiles.email_verified_at is
  'When the user actually verified inbox ownership. NULL when signed up with verification disabled until completed in-app.';

create or replace function app.guard_profile_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('app.allow_profile_verification_write', true) is distinct from 'on' then
    if tg_op = 'INSERT' then
      new.email_verified_at := null;
    else
      new.email_verified_at := old.email_verified_at;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function app.guard_profile_verification() from public;

drop trigger if exists profiles_guard_verification on public.profiles;
create trigger profiles_guard_verification
  before insert or update on public.profiles
  for each row execute function app.guard_profile_verification();

-- Backfill existing profiles to reflect auth.users.email_confirmed_at.
do $$
begin
  perform set_config('app.allow_profile_verification_write', 'on', true);
  update public.profiles p
     set email_verified_at = u.email_confirmed_at
    from auth.users u
   where u.id = p.id
     and p.email_verified_at is distinct from u.email_confirmed_at;
  perform set_config('app.allow_profile_verification_write', 'off', true);
end
$$;

-- Keep profiles.email_verified_at synced on user signup & confirmation.
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_org_name text;
  v_invited  boolean;
begin
  perform set_config('app.allow_profile_verification_write', 'on', true);
  insert into public.profiles (id, full_name, email, email_verified_at)
  values (
    new.id,
    left(btrim(coalesce(v_meta ->> 'full_name', '')), 120),
    new.email,
    new.email_confirmed_at
  )
  on conflict (id) do nothing;
  perform set_config('app.allow_profile_verification_write', 'off', true);

  v_org_name := btrim(coalesce(v_meta ->> 'organization_name', ''));

  v_invited := exists (
    select 1
    from public.organization_invitations i
    where i.email_normalized = app.normalize_email(new.email)
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
  );

  if v_invited then
    -- Nothing is provisioned and nothing is accepted. The invitation is still a
    -- pending offer; the person accepts it themselves, from the link, once their
    -- address is confirmed.
    return new;
  end if;

  if char_length(v_org_name) >= 2 then
    begin
      perform app.provision_organization(
        new.id,
        v_org_name,
        v_meta ->> 'country_code',
        v_meta ->> 'default_currency',
        v_meta ->> 'time_zone',
        v_meta ->> 'locale'
      );
    exception
      when others then
        -- Never let agency provisioning block account creation. The application
        -- detects "authenticated but no membership" and offers onboarding, which
        -- calls public.create_organization() directly.
        raise warning 'Agency provisioning failed for user %: %', new.id, sqlerrm;
    end;
  end if;

  return new;
end;
$$;

create or replace function app.handle_user_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.allow_profile_verification_write', 'on', true);
  update public.profiles
     set email_verified_at = new.email_confirmed_at
   where id = new.id;
  perform set_config('app.allow_profile_verification_write', 'off', true);
  return new;
end;
$$;

revoke all on function app.handle_user_email_confirmed() from public;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function app.handle_user_email_confirmed();

-- Service-only helper invoked by auth-signup when admin has disabled
-- verification on signup so GoTrue allows immediate sign-in while our app
-- knows the inbox has not actually been verified yet.
create or replace function public.auth_service_mark_email_unverified(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'User is required.' using errcode = '22004';
  end if;

  perform set_config('app.allow_profile_verification_write', 'on', true);
  update public.profiles
     set email_verified_at = null
   where id = p_user_id;
  perform set_config('app.allow_profile_verification_write', 'off', true);
end;
$$;

revoke all on function public.auth_service_mark_email_unverified(uuid) from public, anon, authenticated;
grant execute on function public.auth_service_mark_email_unverified(uuid) to service_role;

-- Called by the signed-in user immediately after verifying an email OTP / link.
create or replace function public.complete_my_email_verification()
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := (select auth.uid());
  v_existing    timestamptz;
  v_confirmed   timestamptz;
  v_claims_raw  text := nullif(current_setting('request.jwt.claims', true), '');
  v_claims      jsonb;
  v_has_otp_amr boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select p.email_verified_at into v_existing
  from public.profiles p
  where p.id = v_actor;

  if v_existing is not null then
    return v_existing;
  end if;

  select u.email_confirmed_at into v_confirmed
  from auth.users u
  where u.id = v_actor;

  if v_confirmed is null then
    raise exception 'Confirm your email address first.' using errcode = '42501';
  end if;

  if v_claims_raw is not null then
    v_claims := v_claims_raw::jsonb;
    if v_claims ? 'amr' then
      select exists (
        select 1
        from jsonb_array_elements(coalesce(v_claims -> 'amr', '[]'::jsonb)) as entry
        where entry ->> 'method' in ('otp', 'magiclink', 'email')
      ) into v_has_otp_amr;

      if not v_has_otp_amr then
        raise exception 'Verify your email with the confirmation code or link first.' using errcode = '42501';
      end if;
    end if;
  end if;

  perform set_config('app.allow_profile_verification_write', 'on', true);
  update public.profiles
     set email_verified_at = now()
   where id = v_actor
  returning email_verified_at into v_existing;
  perform set_config('app.allow_profile_verification_write', 'off', true);

  return v_existing;
end;
$$;

revoke all on function public.complete_my_email_verification() from public, anon;
grant execute on function public.complete_my_email_verification() to authenticated, service_role;
