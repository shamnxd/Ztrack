-- =============================================================================
-- Public demo requests captured from the marketing site and triaged in Admin.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create table if not exists public.demo_requests (
  id           uuid primary key default gen_random_uuid(),
  full_name    text not null check (char_length(btrim(full_name)) between 2 and 120),
  email        text not null check (char_length(btrim(email)) between 3 and 320),
  phone        text not null check (char_length(btrim(phone)) between 5 and 40),
  company_name text not null check (char_length(btrim(company_name)) between 2 and 160),
  fleet_size   text not null default '1-10' check (fleet_size in ('1-10', '11-30', '31-100', '100+')),
  notes        text check (notes is null or char_length(notes) <= 1000),
  status       text not null default 'new' check (status in ('new', 'contacted', 'scheduled', 'archived')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists demo_requests_created_idx
  on public.demo_requests (created_at desc);

create index if not exists demo_requests_status_created_idx
  on public.demo_requests (status, created_at desc);

comment on table public.demo_requests is
  'Inbound demo requests submitted from the public homepage. Readable and editable only by platform operators.';

alter table public.demo_requests enable row level security;

revoke all on table public.demo_requests from public, anon, authenticated;
grant select, insert, update on table public.demo_requests to service_role;

drop policy if exists demo_requests_no_client on public.demo_requests;
create policy demo_requests_no_client on public.demo_requests
  for select to authenticated using (false);

create or replace function public.submit_demo_request(
  p_full_name    text,
  p_email        text,
  p_phone        text,
  p_company_name text,
  p_fleet_size   text default '1-10',
  p_notes        text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_full_name    text := left(btrim(coalesce(p_full_name, '')), 120);
  v_email        text := lower(left(btrim(coalesce(p_email, '')), 320));
  v_phone        text := left(btrim(coalesce(p_phone, '')), 40);
  v_company_name text := left(btrim(coalesce(p_company_name, '')), 160);
  v_fleet_size   text := btrim(coalesce(p_fleet_size, '1-10'));
  v_notes        text := nullif(left(btrim(coalesce(p_notes, '')), 1000), '');
begin
  if char_length(v_full_name) < 2 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;

  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid work email address.' using errcode = '22023';
  end if;

  if char_length(v_phone) < 5 then
    raise exception 'Enter a valid phone number.' using errcode = '22023';
  end if;

  if char_length(v_company_name) < 2 then
    raise exception 'Enter your agency or company name.' using errcode = '22023';
  end if;

  if v_fleet_size not in ('1-10', '11-30', '31-100', '100+') then
    v_fleet_size := '1-10';
  end if;

  insert into public.demo_requests (
    full_name,
    email,
    phone,
    company_name,
    fleet_size,
    notes
  ) values (
    v_full_name,
    v_email,
    v_phone,
    v_company_name,
    v_fleet_size,
    v_notes
  );
end;
$$;

revoke all on function public.submit_demo_request(text, text, text, text, text, text) from public;
grant execute on function public.submit_demo_request(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.platform_list_demo_requests(
  p_status text default null,
  p_limit  integer default 200
)
returns table (
  id           uuid,
  full_name    text,
  email        text,
  phone        text,
  company_name text,
  fleet_size   text,
  notes        text,
  status       text,
  created_at   timestamptz,
  updated_at   timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
begin
  perform app.assert_platform_operator();

  return query
  select
    d.id,
    d.full_name,
    d.email,
    d.phone,
    d.company_name,
    d.fleet_size,
    d.notes,
    d.status,
    d.created_at,
    d.updated_at
  from public.demo_requests d
  where (p_status is null or d.status = p_status)
  order by d.created_at desc, d.id desc
  limit v_limit;
end;
$$;

revoke all on function public.platform_list_demo_requests(text, integer) from public, anon;
grant execute on function public.platform_list_demo_requests(text, integer) to authenticated;

create or replace function public.platform_update_demo_request_status(
  p_request_id uuid,
  p_status     text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_operator();

  if p_status not in ('new', 'contacted', 'scheduled', 'archived') then
    raise exception 'Invalid demo request status.' using errcode = '22023';
  end if;

  update public.demo_requests
  set status = p_status,
      updated_at = now()
  where id = p_request_id;

  if not found then
    raise exception 'Demo request not found.' using errcode = 'P0002';
  end if;

  perform app.record_platform_admin_event(
    'demo_request_status_updated',
    null,
    null,
    null,
    jsonb_build_object('request_id', p_request_id, 'status', p_status)
  );
end;
$$;

revoke all on function public.platform_update_demo_request_status(uuid, text) from public, anon;
grant execute on function public.platform_update_demo_request_status(uuid, text) to authenticated;
