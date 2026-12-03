-- =============================================================================
-- More than one admin account
--
-- The first admin still registers itself, once, from an account that belongs
-- to no agency. Every admin after that is added by an admin who is already
-- signed in. An agency member still cannot be added, and an admin still
-- cannot join an agency.
-- =============================================================================

set search_path = public, extensions, pg_temp;

comment on table public.platform_operators is
  'Accounts that may manage agencies and the plans they are sold. Not a membership and not an organization role.';

/**
 * Every admin account. Email and name come from the profile mirror, which the
 * sign-up trigger keeps in step with auth.users. The caller must already be
 * an admin; an agency session is refused by app.assert_platform_operator.
 */
create or replace function public.platform_list_admins()
returns table (
  user_id    uuid,
  email      text,
  full_name  text,
  claimed_at timestamptz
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
    operators.user_id,
    coalesce(nullif(profiles.email, ''), users.email)::text,
    coalesce(profiles.full_name, '')::text,
    operators.claimed_at
  from public.platform_operators operators
  join auth.users users on users.id = operators.user_id
  left join public.profiles profiles on profiles.id = operators.user_id
  order by operators.claimed_at;
end;
$$;

comment on function public.platform_list_admins() is
  'Lists admin accounts for a caller who is already an admin. Refuses an agency session.';

/**
 * Adds an existing account that belongs to no agency.
 *
 * The account itself is created outside the database (the Auth admin API).
 * This function only grants the seat, and only to a caller who already holds
 * one. It does not turn an agency member into an admin.
 */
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
      and members.status = 'active'
  ) then
    raise exception 'An agency account cannot become an admin.' using errcode = '42501';
  end if;

  insert into public.platform_operators (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;
end;
$$;

comment on function public.platform_grant_operator(uuid) is
  'Grants the admin seat to an account with no agency. The caller must already be an admin.';

/**
 * Removes another admin. The caller cannot remove themselves, and the last
 * remaining admin cannot be removed, so the area cannot be locked with nobody
 * left who can sign in.
 */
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

  if (select count(*) from public.platform_operators) <= 1 then
    raise exception 'The last admin account cannot be removed.' using errcode = '42501';
  end if;

  delete from public.platform_operators operators
  where operators.user_id = p_user_id;

  if not found then
    raise exception 'That account is not an admin.' using errcode = '22023';
  end if;
end;
$$;

comment on function public.platform_revoke_operator(uuid) is
  'Removes another admin account. Refuses the caller''s own account and the last remaining admin.';

revoke all on function public.platform_list_admins() from public, anon;
revoke all on function public.platform_grant_operator(uuid) from public, anon;
revoke all on function public.platform_revoke_operator(uuid) from public, anon;

grant execute on function public.platform_list_admins() to authenticated;
grant execute on function public.platform_grant_operator(uuid) to authenticated;
grant execute on function public.platform_revoke_operator(uuid) to authenticated;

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
      'platform_list_admins',
      'platform_grant_operator',
      'platform_revoke_operator'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
