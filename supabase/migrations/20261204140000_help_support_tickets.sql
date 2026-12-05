-- =============================================================================
-- Help & Support ticket system + `support` plan feature toggle
--
-- Agencies can submit support tickets and exchange threaded comments with
-- platform admins. Platform admins view tickets across all agencies, reply,
-- and update ticket statuses.
--
-- Also adds `'support'` to the toggleable plan features in `platform_plans.limits`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Add `'support'` to app.normalize_plan_limits
-- -----------------------------------------------------------------------------

create or replace function app.normalize_plan_limits(p_limits jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out           jsonb := '{}'::jsonb;
  v_vehicles_raw  text;
  v_members_raw   text;
  v_vehicles      integer;
  v_members       integer;
  v_flag_key      text;
  v_flag_keys     text[] := array[
    'calendar',
    'expenses',
    'financing',
    'gps_tracking',
    'reports',
    'pdf_contracts',
    'csv_exports',
    'custom_branding',
    'support'
  ];
begin
  if p_limits is null or p_limits = '{}'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_limits) <> 'object' then
    raise exception 'Limits must be a JSON object.' using errcode = '22023';
  end if;

  v_vehicles_raw := nullif(btrim(coalesce(p_limits->>'max_vehicles', '')), '');
  if v_vehicles_raw is not null then
    if v_vehicles_raw !~ '^\d+$' then
      raise exception 'Vehicle limit must be a whole number.' using errcode = '22023';
    end if;
    v_vehicles := v_vehicles_raw::integer;
    if v_vehicles < 1 or v_vehicles > 100000 then
      raise exception 'Vehicle limit must be between 1 and 100000.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('max_vehicles', v_vehicles);
  end if;

  v_members_raw := nullif(btrim(coalesce(p_limits->>'max_team_members', '')), '');
  if v_members_raw is not null then
    if v_members_raw !~ '^\d+$' then
      raise exception 'Team member limit must be a whole number.' using errcode = '22023';
    end if;
    v_members := v_members_raw::integer;
    if v_members < 1 or v_members > 10000 then
      raise exception 'Team member limit must be between 1 and 10000.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('max_team_members', v_members);
  end if;

  foreach v_flag_key in array v_flag_keys loop
    if p_limits ? v_flag_key and jsonb_typeof(p_limits->v_flag_key) = 'boolean' then
      v_out := v_out || jsonb_build_object(v_flag_key, (p_limits->>v_flag_key)::boolean);
    end if;
  end loop;

  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Support tickets and threaded comments
-- -----------------------------------------------------------------------------

create sequence if not exists public.support_ticket_number_seq start 1 increment 1;

create table if not exists public.support_tickets (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  ticket_number      text not null unique,
  created_by         uuid not null references auth.users (id) on delete cascade,
  subject            text not null check (char_length(btrim(subject)) between 3 and 160),
  category           text not null default 'general'
    check (category in ('general', 'billing', 'bug', 'feature_request', 'account')),
  priority           text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  status             text not null default 'open'
    check (status in ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed')),
  last_reply_at      timestamptz not null default now(),
  last_reply_by_role text not null default 'agency'
    check (last_reply_by_role in ('agency', 'admin')),
  resolved_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists support_tickets_org_idx
  on public.support_tickets (organization_id, last_reply_at desc);

create index if not exists support_tickets_status_idx
  on public.support_tickets (status, last_reply_at desc);

comment on table public.support_tickets is
  'Help & support tickets raised by agencies and handled by platform admins. Accessed exclusively via SECURITY DEFINER RPCs.';

create table if not exists public.support_ticket_comments (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.support_tickets (id) on delete cascade,
  author_id   uuid references auth.users (id) on delete set null,
  author_role text not null check (author_role in ('agency', 'admin')),
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at  timestamptz not null default now()
);

create index if not exists support_ticket_comments_ticket_idx
  on public.support_ticket_comments (ticket_id, created_at asc);

comment on table public.support_ticket_comments is
  'Threaded replies on support tickets from agency users or platform admins.';

alter table public.support_tickets enable row level security;
alter table public.support_ticket_comments enable row level security;

revoke all on table public.support_tickets from public, anon, authenticated;
revoke all on table public.support_ticket_comments from public, anon, authenticated;
revoke all on sequence public.support_ticket_number_seq from public, anon, authenticated;

grant select, insert, update, delete on table public.support_tickets to service_role;
grant select, insert, update, delete on table public.support_ticket_comments to service_role;

drop policy if exists support_tickets_no_client on public.support_tickets;
create policy support_tickets_no_client on public.support_tickets
  for select to authenticated using (false);

drop policy if exists support_ticket_comments_no_client on public.support_ticket_comments;
create policy support_ticket_comments_no_client on public.support_ticket_comments
  for select to authenticated using (false);

drop trigger if exists support_tickets_set_updated_at on public.support_tickets;
create trigger support_tickets_set_updated_at
  before update on public.support_tickets
  for each row execute function app.set_updated_at();

drop trigger if exists support_tickets_enforce_plan_feature on public.support_tickets;
create trigger support_tickets_enforce_plan_feature
  before insert on public.support_tickets
  for each row execute function app.enforce_plan_feature_trigger('support', 'Help & support');

-- -----------------------------------------------------------------------------
-- 3. Agency-side support RPCs (active org member + support plan feature)
-- -----------------------------------------------------------------------------

create or replace function app.assert_agency_support_access(p_organization_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;
  if not app.agency_has_feature(p_organization_id, 'support') then
    raise exception 'Help & support is not included in your current plan. Upgrade your plan on Billing to use it.'
      using errcode = '22023';
  end if;
  return v_user;
end;
$$;

revoke all on function app.assert_agency_support_access(uuid) from public, anon, authenticated;

create or replace function public.agency_list_support_tickets(p_organization_id uuid)
returns table (
  id                 uuid,
  ticket_number      text,
  subject            text,
  category           text,
  priority           text,
  status             text,
  created_by         uuid,
  creator_name       text,
  creator_email      text,
  comment_count      integer,
  last_reply_at      timestamptz,
  last_reply_by_role text,
  resolved_at        timestamptz,
  created_at         timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_agency_support_access(p_organization_id);

  return query
  select
    t.id,
    t.ticket_number,
    t.subject,
    t.category,
    t.priority,
    t.status,
    t.created_by,
    coalesce(nullif(btrim(p.full_name), ''), p.email, 'Team member')::text,
    p.email,
    (select count(*)::integer from public.support_ticket_comments c where c.ticket_id = t.id),
    t.last_reply_at,
    t.last_reply_by_role,
    t.resolved_at,
    t.created_at
  from public.support_tickets t
  left join public.profiles p on p.id = t.created_by
  where t.organization_id = p_organization_id
  order by t.last_reply_at desc, t.created_at desc;
end;
$$;

create or replace function public.agency_list_support_comments(
  p_organization_id uuid,
  p_ticket_id       uuid
)
returns table (
  id          uuid,
  ticket_id   uuid,
  author_id   uuid,
  author_role text,
  author_name text,
  body        text,
  created_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_agency_support_access(p_organization_id);

  if not exists (
    select 1 from public.support_tickets t
    where t.id = p_ticket_id and t.organization_id = p_organization_id
  ) then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;

  return query
  select
    c.id,
    c.ticket_id,
    c.author_id,
    c.author_role,
    case
      when c.author_role = 'admin' then 'Platform Support'
      else coalesce(nullif(btrim(p.full_name), ''), p.email, 'Team member')
    end::text,
    c.body,
    c.created_at
  from public.support_ticket_comments c
  left join public.profiles p on p.id = c.author_id
  where c.ticket_id = p_ticket_id
  order by c.created_at asc, c.id asc;
end;
$$;

create or replace function public.agency_create_support_ticket(
  p_organization_id uuid,
  p_subject         text,
  p_category        text default 'general',
  p_priority        text default 'normal',
  p_message         text default ''
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user          uuid;
  v_subject       text := btrim(coalesce(p_subject, ''));
  v_category      text := btrim(coalesce(p_category, 'general'));
  v_priority      text := btrim(coalesce(p_priority, 'normal'));
  v_message       text := btrim(coalesce(p_message, ''));
  v_ticket_id     uuid;
  v_ticket_number text;
begin
  v_user := app.assert_agency_support_access(p_organization_id);

  if char_length(v_subject) < 3 or char_length(v_subject) > 160 then
    raise exception 'Enter a subject between 3 and 160 characters.' using errcode = '22023';
  end if;
  if v_category not in ('general', 'billing', 'bug', 'feature_request', 'account') then
    raise exception 'Choose a valid ticket category.' using errcode = '22023';
  end if;
  if v_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose a valid ticket priority.' using errcode = '22023';
  end if;
  if char_length(v_message) < 1 or char_length(v_message) > 4000 then
    raise exception 'Describe your issue (up to 4,000 characters).' using errcode = '22023';
  end if;

  v_ticket_number := 'SUP-' || lpad(nextval('public.support_ticket_number_seq')::text, 5, '0');

  insert into public.support_tickets (
    organization_id,
    ticket_number,
    created_by,
    subject,
    category,
    priority,
    status,
    last_reply_at,
    last_reply_by_role
  ) values (
    p_organization_id,
    v_ticket_number,
    v_user,
    v_subject,
    v_category,
    v_priority,
    'open',
    now(),
    'agency'
  )
  returning id into v_ticket_id;

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    body
  ) values (
    v_ticket_id,
    v_user,
    'agency',
    v_message
  );

  return v_ticket_id;
end;
$$;

create or replace function public.agency_reply_support_ticket(
  p_organization_id uuid,
  p_ticket_id       uuid,
  p_body            text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user       uuid;
  v_body       text := btrim(coalesce(p_body, ''));
  v_ticket     public.support_tickets%rowtype;
  v_comment_id uuid;
begin
  v_user := app.assert_agency_support_access(p_organization_id);

  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'Enter a reply up to 4,000 characters.' using errcode = '22023';
  end if;

  select * into v_ticket
  from public.support_tickets t
  where t.id = p_ticket_id
    and t.organization_id = p_organization_id
  for update;

  if not found then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    body
  ) values (
    p_ticket_id,
    v_user,
    'agency',
    v_body
  )
  returning id into v_comment_id;

  update public.support_tickets
     set last_reply_at = now(),
         last_reply_by_role = 'agency',
         status = case
           when status in ('waiting_on_customer', 'resolved', 'closed') then 'open'
           else status
         end,
         resolved_at = case
           when status in ('resolved', 'closed') then null
           else resolved_at
         end
   where id = p_ticket_id;

  return v_comment_id;
end;
$$;

create or replace function public.agency_set_support_ticket_status(
  p_organization_id uuid,
  p_ticket_id       uuid,
  p_status          text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text := btrim(coalesce(p_status, ''));
begin
  perform app.assert_agency_support_access(p_organization_id);

  if v_status not in ('open', 'resolved') then
    raise exception 'Agencies can only reopen or resolve a ticket.' using errcode = '22023';
  end if;

  update public.support_tickets
     set status = v_status,
         resolved_at = case when v_status = 'resolved' then now() else null end
   where id = p_ticket_id
     and organization_id = p_organization_id;

  if not found then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Platform admin support RPCs
-- -----------------------------------------------------------------------------

create or replace function public.platform_list_support_tickets(
  p_status text default null,
  p_limit  integer default 100
)
returns table (
  id                 uuid,
  ticket_number      text,
  organization_id    uuid,
  organization_name  text,
  subject            text,
  category           text,
  priority           text,
  status             text,
  created_by         uuid,
  creator_name       text,
  creator_email      text,
  comment_count      integer,
  last_reply_at      timestamptz,
  last_reply_by_role text,
  resolved_at        timestamptz,
  created_at         timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
begin
  perform app.assert_platform_operator();

  return query
  select
    t.id,
    t.ticket_number,
    t.organization_id,
    o.name,
    t.subject,
    t.category,
    t.priority,
    t.status,
    t.created_by,
    coalesce(nullif(btrim(p.full_name), ''), p.email, 'Team member')::text,
    p.email,
    (select count(*)::integer from public.support_ticket_comments c where c.ticket_id = t.id),
    t.last_reply_at,
    t.last_reply_by_role,
    t.resolved_at,
    t.created_at
  from public.support_tickets t
  join public.organizations o on o.id = t.organization_id
  left join public.profiles p on p.id = t.created_by
  where (p_status is null or btrim(p_status) = '' or t.status = btrim(p_status))
  order by
    case t.status
      when 'open' then 0
      when 'in_progress' then 1
      when 'waiting_on_customer' then 2
      when 'resolved' then 3
      else 4
    end,
    t.last_reply_at desc
  limit v_limit;
end;
$$;

create or replace function public.platform_list_support_comments(p_ticket_id uuid)
returns table (
  id          uuid,
  ticket_id   uuid,
  author_id   uuid,
  author_role text,
  author_name text,
  body        text,
  created_at  timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if not exists (select 1 from public.support_tickets t where t.id = p_ticket_id) then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;

  return query
  select
    c.id,
    c.ticket_id,
    c.author_id,
    c.author_role,
    case
      when c.author_role = 'admin'
        then coalesce(nullif(btrim(p.full_name), ''), 'Platform Support')
      else coalesce(nullif(btrim(p.full_name), ''), p.email, 'Agency user')
    end::text,
    c.body,
    c.created_at
  from public.support_ticket_comments c
  left join public.profiles p on p.id = c.author_id
  where c.ticket_id = p_ticket_id
  order by c.created_at asc, c.id asc;
end;
$$;

create or replace function public.platform_reply_support_ticket(
  p_ticket_id uuid,
  p_body      text,
  p_status    text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin      uuid := (select auth.uid());
  v_body       text := btrim(coalesce(p_body, ''));
  v_status     text := nullif(btrim(coalesce(p_status, '')), '');
  v_ticket     public.support_tickets%rowtype;
  v_comment_id uuid;
  v_next_status text;
begin
  perform app.assert_platform_operator();

  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'Enter a reply up to 4,000 characters.' using errcode = '22023';
  end if;
  if v_status is not null and v_status not in ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed') then
    raise exception 'Choose a valid ticket status.' using errcode = '22023';
  end if;

  select * into v_ticket
  from public.support_tickets t
  where t.id = p_ticket_id
  for update;

  if not found then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    body
  ) values (
    p_ticket_id,
    v_admin,
    'admin',
    v_body
  )
  returning id into v_comment_id;

  v_next_status := coalesce(
    v_status,
    case
      when v_ticket.status in ('open', 'in_progress') then 'waiting_on_customer'
      else v_ticket.status
    end
  );

  update public.support_tickets
     set last_reply_at = now(),
         last_reply_by_role = 'admin',
         status = v_next_status,
         resolved_at = case
           when v_next_status in ('resolved', 'closed') then coalesce(resolved_at, now())
           else null
         end
   where id = p_ticket_id;

  perform app.record_platform_admin_event(
    'support_ticket_replied',
    v_ticket.created_by,
    v_ticket.organization_id,
    null,
    jsonb_build_object('ticket_id', p_ticket_id, 'status', v_next_status)
  );

  return v_comment_id;
end;
$$;

create or replace function public.platform_update_support_ticket_status(
  p_ticket_id uuid,
  p_status    text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text := btrim(coalesce(p_status, ''));
  v_ticket public.support_tickets%rowtype;
begin
  perform app.assert_platform_operator();

  if v_status not in ('open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed') then
    raise exception 'Choose a valid ticket status.' using errcode = '22023';
  end if;

  select * into v_ticket
  from public.support_tickets t
  where t.id = p_ticket_id
  for update;

  if not found then
    raise exception 'That support ticket does not exist.' using errcode = 'P0002';
  end if;

  update public.support_tickets
     set status = v_status,
         resolved_at = case
           when v_status in ('resolved', 'closed') then coalesce(resolved_at, now())
           else null
         end
   where id = p_ticket_id;

  perform app.record_platform_admin_event(
    'support_ticket_status_updated',
    v_ticket.created_by,
    v_ticket.organization_id,
    null,
    jsonb_build_object('ticket_id', p_ticket_id, 'status', v_status)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Grants & security verification
-- -----------------------------------------------------------------------------

revoke all on function public.agency_list_support_tickets(uuid) from public, anon;
revoke all on function public.agency_list_support_comments(uuid, uuid) from public, anon;
revoke all on function public.agency_create_support_ticket(uuid, text, text, text, text) from public, anon;
revoke all on function public.agency_reply_support_ticket(uuid, uuid, text) from public, anon;
revoke all on function public.agency_set_support_ticket_status(uuid, uuid, text) from public, anon;
revoke all on function public.platform_list_support_tickets(text, integer) from public, anon;
revoke all on function public.platform_list_support_comments(uuid) from public, anon;
revoke all on function public.platform_reply_support_ticket(uuid, text, text) from public, anon;
revoke all on function public.platform_update_support_ticket_status(uuid, text) from public, anon;

grant execute on function public.agency_list_support_tickets(uuid) to authenticated;
grant execute on function public.agency_list_support_comments(uuid, uuid) to authenticated;
grant execute on function public.agency_create_support_ticket(uuid, text, text, text, text) to authenticated;
grant execute on function public.agency_reply_support_ticket(uuid, uuid, text) to authenticated;
grant execute on function public.agency_set_support_ticket_status(uuid, uuid, text) to authenticated;
grant execute on function public.platform_list_support_tickets(text, integer) to authenticated;
grant execute on function public.platform_list_support_comments(uuid) to authenticated;
grant execute on function public.platform_reply_support_ticket(uuid, text, text) to authenticated;
grant execute on function public.platform_update_support_ticket_status(uuid, text) to authenticated;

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
      'agency_list_support_tickets',
      'agency_list_support_comments',
      'agency_create_support_ticket',
      'agency_reply_support_ticket',
      'agency_set_support_ticket_status',
      'platform_list_support_tickets',
      'platform_list_support_comments',
      'platform_reply_support_ticket',
      'platform_update_support_ticket_status'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
