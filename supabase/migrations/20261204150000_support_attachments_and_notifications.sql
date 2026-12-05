-- =============================================================================
-- Support ticket enhancements:
--   1. Real admin author names (instead of hardcoded 'Platform Support').
--   2. Private `support-attachments` bucket + attachment columns on comments.
--   3. Read/unread tracking & summary RPCs for instant sidebar red-dot indicators
--      and notifications on both agency and admin sides.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Storage bucket & operator check helper
-- -----------------------------------------------------------------------------

create or replace function app.is_platform_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1 from public.platform_operators o where o.user_id = (select auth.uid())
    )
    and not exists (
      select 1 from public.organization_members m
      where m.user_id = (select auth.uid()) and m.status = 'active'
    );
$$;

revoke all on function app.is_platform_operator() from public, anon;
grant execute on function app.is_platform_operator() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments',
  'support-attachments',
  false,
  10485760, -- 10 MiB
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "support attachments readable by members or admins" on storage.objects;
create policy "support attachments readable by members or admins" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'support-attachments'
    and (
      (
        app.is_org_member(app.organization_id_from_storage_path(name))
        and app.agency_has_feature(app.organization_id_from_storage_path(name), 'support')
      )
      or app.is_platform_operator()
    )
  );

drop policy if exists "support attachments writable by members or admins" on storage.objects;
create policy "support attachments writable by members or admins" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'support-attachments'
    and (
      (
        app.is_org_member(app.organization_id_from_storage_path(name))
        and app.agency_has_feature(app.organization_id_from_storage_path(name), 'support')
      )
      or app.is_platform_operator()
    )
  );

drop policy if exists "support attachments removable by members or admins" on storage.objects;
create policy "support attachments removable by members or admins" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'support-attachments'
    and (
      (
        app.is_org_member(app.organization_id_from_storage_path(name))
        and app.agency_has_feature(app.organization_id_from_storage_path(name), 'support')
      )
      or app.is_platform_operator()
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Unread tracking columns on support_tickets + attachment columns on comments
-- -----------------------------------------------------------------------------

alter table public.support_tickets
  add column if not exists agency_last_read_at timestamptz,
  add column if not exists admin_last_read_at  timestamptz;

update public.support_tickets
   set agency_last_read_at = case
         when last_reply_by_role = 'agency' then last_reply_at
         else null
       end,
       admin_last_read_at = case
         when last_reply_by_role = 'admin' then last_reply_at
         else null
       end
 where agency_last_read_at is null and admin_last_read_at is null;

alter table public.support_ticket_comments
  add column if not exists attachment_path         text,
  add column if not exists attachment_name         text,
  add column if not exists attachment_content_type text,
  add column if not exists attachment_byte_size    bigint;

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_body_check;

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_body_or_attachment_check;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_body_or_attachment_check
  check (
    (char_length(btrim(body)) between 1 and 4000)
    or (char_length(btrim(body)) = 0 and attachment_path is not null)
  );

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_attachment_pair;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_attachment_pair
  check ((attachment_path is null) = (attachment_name is null));

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_attachment_path_len;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_attachment_path_len
  check (attachment_path is null or char_length(attachment_path) between 3 and 512);

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_attachment_name_len;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_attachment_name_len
  check (attachment_name is null or char_length(btrim(attachment_name)) between 1 and 200);

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_attachment_type_check;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_attachment_type_check
  check (
    attachment_content_type is null
    or attachment_content_type in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
  );

alter table public.support_ticket_comments
  drop constraint if exists support_ticket_comments_attachment_size_check;
alter table public.support_ticket_comments
  add constraint support_ticket_comments_attachment_size_check
  check (attachment_byte_size is null or (attachment_byte_size > 0 and attachment_byte_size <= 10485760));

-- -----------------------------------------------------------------------------
-- 3. Author name resolver (real admin name from profiles or auth.users metadata)
-- -----------------------------------------------------------------------------

create or replace function app.support_author_name(p_user_id uuid, p_role text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(p.full_name), ''),
    nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(p.email), ''),
    nullif(btrim(u.email), ''),
    case when p_role = 'admin' then 'Admin' else 'Team member' end
  )::text
  from (select p_user_id as id) target
  left join public.profiles p on p.id = target.id
  left join auth.users u on u.id = target.id;
$$;

revoke all on function app.support_author_name(uuid, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Updated ticket & comment RPCs (attachments, real admin name, unread state)
-- -----------------------------------------------------------------------------

drop function if exists public.agency_list_support_tickets(uuid);

create function public.agency_list_support_tickets(p_organization_id uuid)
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
  has_unread         boolean,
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
    app.support_author_name(t.created_by, 'agency'),
    p.email,
    (select count(*)::integer from public.support_ticket_comments c where c.ticket_id = t.id),
    t.last_reply_at,
    t.last_reply_by_role,
    (
      t.last_reply_by_role = 'admin'
      and t.status <> 'closed'
      and (t.agency_last_read_at is null or t.last_reply_at > t.agency_last_read_at)
    ),
    t.resolved_at,
    t.created_at
  from public.support_tickets t
  left join public.profiles p on p.id = t.created_by
  where t.organization_id = p_organization_id
  order by t.last_reply_at desc, t.created_at desc;
end;
$$;

drop function if exists public.agency_list_support_comments(uuid, uuid);

create function public.agency_list_support_comments(
  p_organization_id uuid,
  p_ticket_id       uuid
)
returns table (
  id                      uuid,
  ticket_id               uuid,
  author_id               uuid,
  author_role             text,
  author_name             text,
  body                    text,
  attachment_path         text,
  attachment_name         text,
  attachment_content_type text,
  attachment_byte_size    bigint,
  created_at              timestamptz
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
    app.support_author_name(c.author_id, c.author_role),
    c.body,
    c.attachment_path,
    c.attachment_name,
    c.attachment_content_type,
    c.attachment_byte_size,
    c.created_at
  from public.support_ticket_comments c
  where c.ticket_id = p_ticket_id
  order by c.created_at asc, c.id asc;
end;
$$;

drop function if exists public.agency_create_support_ticket(uuid, text, text, text, text);

create function public.agency_create_support_ticket(
  p_organization_id         uuid,
  p_subject                 text,
  p_category                text default 'general',
  p_priority                text default 'normal',
  p_message                 text default '',
  p_ticket_id               uuid default null,
  p_attachment_path         text default null,
  p_attachment_name         text default null,
  p_attachment_content_type text default null,
  p_attachment_byte_size    bigint default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user            uuid;
  v_subject         text := btrim(coalesce(p_subject, ''));
  v_category        text := btrim(coalesce(p_category, 'general'));
  v_priority        text := btrim(coalesce(p_priority, 'normal'));
  v_message         text := btrim(coalesce(p_message, ''));
  v_attachment_path text := nullif(btrim(coalesce(p_attachment_path, '')), '');
  v_attachment_name text := nullif(btrim(coalesce(p_attachment_name, '')), '');
  v_ticket_id       uuid := coalesce(p_ticket_id, gen_random_uuid());
  v_ticket_number   text;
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
  if char_length(v_message) = 0 and v_attachment_path is null then
    raise exception 'Describe your issue or attach a document.' using errcode = '22023';
  end if;
  if char_length(v_message) > 4000 then
    raise exception 'Keep your message under 4,000 characters.' using errcode = '22023';
  end if;
  if v_attachment_path is not null and split_part(v_attachment_path, '/', 1) <> p_organization_id::text then
    raise exception 'Invalid attachment path for this organization.' using errcode = '42501';
  end if;

  v_ticket_number := 'SUP-' || lpad(nextval('public.support_ticket_number_seq')::text, 5, '0');

  insert into public.support_tickets (
    id,
    organization_id,
    ticket_number,
    created_by,
    subject,
    category,
    priority,
    status,
    last_reply_at,
    last_reply_by_role,
    agency_last_read_at,
    admin_last_read_at
  ) values (
    v_ticket_id,
    p_organization_id,
    v_ticket_number,
    v_user,
    v_subject,
    v_category,
    v_priority,
    'open',
    now(),
    'agency',
    now(),
    null
  );

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    body,
    attachment_path,
    attachment_name,
    attachment_content_type,
    attachment_byte_size
  ) values (
    v_ticket_id,
    v_user,
    'agency',
    v_message,
    v_attachment_path,
    v_attachment_name,
    nullif(btrim(coalesce(p_attachment_content_type, '')), ''),
    p_attachment_byte_size
  );

  return v_ticket_id;
end;
$$;

drop function if exists public.agency_reply_support_ticket(uuid, uuid, text);

create function public.agency_reply_support_ticket(
  p_organization_id         uuid,
  p_ticket_id               uuid,
  p_body                    text default '',
  p_attachment_path         text default null,
  p_attachment_name         text default null,
  p_attachment_content_type text default null,
  p_attachment_byte_size    bigint default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user            uuid;
  v_body            text := btrim(coalesce(p_body, ''));
  v_attachment_path text := nullif(btrim(coalesce(p_attachment_path, '')), '');
  v_attachment_name text := nullif(btrim(coalesce(p_attachment_name, '')), '');
  v_ticket          public.support_tickets%rowtype;
  v_comment_id      uuid;
begin
  v_user := app.assert_agency_support_access(p_organization_id);

  if char_length(v_body) = 0 and v_attachment_path is null then
    raise exception 'Enter a reply or attach a document.' using errcode = '22023';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'Enter a reply up to 4,000 characters.' using errcode = '22023';
  end if;
  if v_attachment_path is not null and split_part(v_attachment_path, '/', 1) <> p_organization_id::text then
    raise exception 'Invalid attachment path for this organization.' using errcode = '42501';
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
    body,
    attachment_path,
    attachment_name,
    attachment_content_type,
    attachment_byte_size
  ) values (
    p_ticket_id,
    v_user,
    'agency',
    v_body,
    v_attachment_path,
    v_attachment_name,
    nullif(btrim(coalesce(p_attachment_content_type, '')), ''),
    p_attachment_byte_size
  )
  returning id into v_comment_id;

  update public.support_tickets
     set last_reply_at = now(),
         last_reply_by_role = 'agency',
         agency_last_read_at = now(),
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

create or replace function public.agency_mark_support_ticket_read(
  p_organization_id uuid,
  p_ticket_id       uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_agency_support_access(p_organization_id);

  update public.support_tickets
     set agency_last_read_at = now()
   where id = p_ticket_id
     and organization_id = p_organization_id;
end;
$$;

create or replace function public.agency_support_unread_summary(p_organization_id uuid)
returns table (
  unread_count    integer,
  latest_reply_at timestamptz,
  latest_ticket   text,
  latest_subject  text,
  latest_author   text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not app.is_org_member(p_organization_id) then
    raise exception 'Not a member of this organization.' using errcode = '42501';
  end if;

  if not app.agency_has_feature(p_organization_id, 'support') then
    return query select 0::integer, null::timestamptz, null::text, null::text, null::text;
    return;
  end if;

  return query
  with unread as (
    select t.id, t.ticket_number, t.subject, t.last_reply_at
    from public.support_tickets t
    where t.organization_id = p_organization_id
      and t.last_reply_by_role = 'admin'
      and t.status <> 'closed'
      and (t.agency_last_read_at is null or t.last_reply_at > t.agency_last_read_at)
    order by t.last_reply_at desc
  ),
  latest as (
    select u.ticket_number, u.subject, u.last_reply_at,
           (select app.support_author_name(c.author_id, c.author_role)
            from public.support_ticket_comments c
            where c.ticket_id = u.id and c.author_role = 'admin'
            order by c.created_at desc
            limit 1) as author
    from unread u
    limit 1
  )
  select
    (select count(*)::integer from unread),
    (select l.last_reply_at from latest l),
    (select l.ticket_number from latest l),
    (select l.subject from latest l),
    (select l.author from latest l);
end;
$$;

drop function if exists public.platform_list_support_tickets(text, integer);

create function public.platform_list_support_tickets(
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
  has_unread         boolean,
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
    app.support_author_name(t.created_by, 'agency'),
    p.email,
    (select count(*)::integer from public.support_ticket_comments c where c.ticket_id = t.id),
    t.last_reply_at,
    t.last_reply_by_role,
    (
      t.last_reply_by_role = 'agency'
      and t.status not in ('resolved', 'closed')
      and (t.admin_last_read_at is null or t.last_reply_at > t.admin_last_read_at)
    ),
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

drop function if exists public.platform_list_support_comments(uuid);

create function public.platform_list_support_comments(p_ticket_id uuid)
returns table (
  id                      uuid,
  ticket_id               uuid,
  author_id               uuid,
  author_role             text,
  author_name             text,
  body                    text,
  attachment_path         text,
  attachment_name         text,
  attachment_content_type text,
  attachment_byte_size    bigint,
  created_at              timestamptz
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
    app.support_author_name(c.author_id, c.author_role),
    c.body,
    c.attachment_path,
    c.attachment_name,
    c.attachment_content_type,
    c.attachment_byte_size,
    c.created_at
  from public.support_ticket_comments c
  where c.ticket_id = p_ticket_id
  order by c.created_at asc, c.id asc;
end;
$$;

drop function if exists public.platform_reply_support_ticket(uuid, text, text);

create function public.platform_reply_support_ticket(
  p_ticket_id               uuid,
  p_body                    text default '',
  p_status                  text default null,
  p_attachment_path         text default null,
  p_attachment_name         text default null,
  p_attachment_content_type text default null,
  p_attachment_byte_size    bigint default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin           uuid := (select auth.uid());
  v_body            text := btrim(coalesce(p_body, ''));
  v_status          text := nullif(btrim(coalesce(p_status, '')), '');
  v_attachment_path text := nullif(btrim(coalesce(p_attachment_path, '')), '');
  v_attachment_name text := nullif(btrim(coalesce(p_attachment_name, '')), '');
  v_ticket          public.support_tickets%rowtype;
  v_comment_id      uuid;
  v_next_status     text;
begin
  perform app.assert_platform_operator();

  if char_length(v_body) = 0 and v_attachment_path is null then
    raise exception 'Enter a reply or attach a document.' using errcode = '22023';
  end if;
  if char_length(v_body) > 4000 then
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

  if v_attachment_path is not null and split_part(v_attachment_path, '/', 1) <> v_ticket.organization_id::text then
    raise exception 'Invalid attachment path for this ticket.' using errcode = '42501';
  end if;

  insert into public.support_ticket_comments (
    ticket_id,
    author_id,
    author_role,
    body,
    attachment_path,
    attachment_name,
    attachment_content_type,
    attachment_byte_size
  ) values (
    p_ticket_id,
    v_admin,
    'admin',
    v_body,
    v_attachment_path,
    v_attachment_name,
    nullif(btrim(coalesce(p_attachment_content_type, '')), ''),
    p_attachment_byte_size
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
         admin_last_read_at = now(),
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

create or replace function public.platform_mark_support_ticket_read(p_ticket_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  update public.support_tickets
     set admin_last_read_at = now()
   where id = p_ticket_id;
end;
$$;

create or replace function public.platform_support_unread_summary()
returns table (
  unread_count      integer,
  latest_reply_at   timestamptz,
  latest_ticket     text,
  latest_subject    text,
  latest_agency     text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  return query
  with unread as (
    select t.id, t.ticket_number, t.subject, t.last_reply_at, o.name as agency_name
    from public.support_tickets t
    join public.organizations o on o.id = t.organization_id
    where t.last_reply_by_role = 'agency'
      and t.status not in ('resolved', 'closed')
      and (t.admin_last_read_at is null or t.last_reply_at > t.admin_last_read_at)
    order by t.last_reply_at desc
  ),
  latest as (
    select u.ticket_number, u.subject, u.last_reply_at, u.agency_name
    from unread u
    limit 1
  )
  select
    (select count(*)::integer from unread),
    (select l.last_reply_at from latest l),
    (select l.ticket_number from latest l),
    (select l.subject from latest l),
    (select l.agency_name from latest l);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Grants & security verification
-- -----------------------------------------------------------------------------

revoke all on function public.agency_list_support_tickets(uuid) from public, anon;
revoke all on function public.agency_list_support_comments(uuid, uuid) from public, anon;
revoke all on function public.agency_create_support_ticket(uuid, text, text, text, text, uuid, text, text, text, bigint) from public, anon;
revoke all on function public.agency_reply_support_ticket(uuid, uuid, text, text, text, text, bigint) from public, anon;
revoke all on function public.agency_mark_support_ticket_read(uuid, uuid) from public, anon;
revoke all on function public.agency_support_unread_summary(uuid) from public, anon;
revoke all on function public.platform_list_support_tickets(text, integer) from public, anon;
revoke all on function public.platform_list_support_comments(uuid) from public, anon;
revoke all on function public.platform_reply_support_ticket(uuid, text, text, text, text, text, bigint) from public, anon;
revoke all on function public.platform_mark_support_ticket_read(uuid) from public, anon;
revoke all on function public.platform_support_unread_summary() from public, anon;

grant execute on function public.agency_list_support_tickets(uuid) to authenticated;
grant execute on function public.agency_list_support_comments(uuid, uuid) to authenticated;
grant execute on function public.agency_create_support_ticket(uuid, text, text, text, text, uuid, text, text, text, bigint) to authenticated;
grant execute on function public.agency_reply_support_ticket(uuid, uuid, text, text, text, text, bigint) to authenticated;
grant execute on function public.agency_mark_support_ticket_read(uuid, uuid) to authenticated;
grant execute on function public.agency_support_unread_summary(uuid) to authenticated;
grant execute on function public.platform_list_support_tickets(text, integer) to authenticated;
grant execute on function public.platform_list_support_comments(uuid) to authenticated;
grant execute on function public.platform_reply_support_ticket(uuid, text, text, text, text, text, bigint) to authenticated;
grant execute on function public.platform_mark_support_ticket_read(uuid) to authenticated;
grant execute on function public.platform_support_unread_summary() to authenticated;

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
      'agency_mark_support_ticket_read',
      'agency_support_unread_summary',
      'platform_list_support_tickets',
      'platform_list_support_comments',
      'platform_reply_support_ticket',
      'platform_mark_support_ticket_read',
      'platform_support_unread_summary'
    )
    and has_function_privilege('anon', p.oid, 'EXECUTE');

  if v_offenders is not null then
    raise exception 'The anonymous role can execute: %.', v_offenders;
  end if;
end
$$;
