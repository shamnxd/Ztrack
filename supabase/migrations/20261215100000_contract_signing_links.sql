-- =============================================================================
-- 20261215100000_contract_signing_links.sql
--
-- Single-use tokenized remote signing links for issued rental contracts:
--   * Stores only the SHA-256 digest of a 256-bit CSPRNG token; the raw token
--     is returned once at creation time for WhatsApp / email / manual delivery.
--   * Strictly scoped to a single `issued` contract version and expires after
--     7 days, or immediately when signed, revoked, or reissued.
--   * Verified by the `contract-signing` Edge Function using `service_role`
--     without exposing internal IDs or direct anonymous table access.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create table if not exists public.rental_contract_signing_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rental_id       uuid not null,
  contract_id     uuid not null,
  token_digest    bytea not null,
  created_by      uuid references auth.users (id) on delete set null,
  expires_at      timestamptz not null,
  used_at         timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now(),

  constraint rental_contract_signing_links_token_unique unique (token_digest),
  constraint rental_contract_signing_links_contract_fkey
    foreign key (contract_id, organization_id)
    references public.rental_contracts (id, organization_id)
    on delete cascade,
  constraint rental_contract_signing_links_rental_fkey
    foreign key (rental_id, organization_id)
    references public.rentals (id, organization_id)
    on delete cascade
);

comment on table public.rental_contract_signing_links is
  'Single-use customer signing links for issued rental agreements. Holds SHA-256 token digests, never raw tokens.';

create index if not exists rental_contract_signing_links_contract_idx
  on public.rental_contract_signing_links (contract_id, created_at desc);

create index if not exists rental_contract_signing_links_org_idx
  on public.rental_contract_signing_links (organization_id, created_at desc);

revoke all on table public.rental_contract_signing_links from anon, authenticated;
grant select, insert, update on table public.rental_contract_signing_links to authenticated;

alter table public.rental_contract_signing_links enable row level security;

drop policy if exists rental_contract_signing_links_select on public.rental_contract_signing_links;
create policy rental_contract_signing_links_select on public.rental_contract_signing_links
  for select to authenticated
  using (app.is_org_member(organization_id));

drop policy if exists rental_contract_signing_links_insert on public.rental_contract_signing_links;
create policy rental_contract_signing_links_insert on public.rental_contract_signing_links
  for insert to authenticated
  with check (app.has_permission(organization_id, 'rentals.update'));

drop policy if exists rental_contract_signing_links_update on public.rental_contract_signing_links;
create policy rental_contract_signing_links_update on public.rental_contract_signing_links
  for update to authenticated
  using (app.has_permission(organization_id, 'rentals.update'))
  with check (app.has_permission(organization_id, 'rentals.update'));

drop trigger if exists rental_contract_signing_links_enforce_active_subscription
  on public.rental_contract_signing_links;
create trigger rental_contract_signing_links_enforce_active_subscription
  before insert or update or delete on public.rental_contract_signing_links
  for each row execute function app.enforce_active_subscription_trigger('organization_id');

create or replace function public.create_contract_signing_link(p_contract_id uuid)
returns table (
  link_id    uuid,
  token      text,
  expires_at timestamptz
)
language plpgsql
set search_path = public, extensions, pg_temp
as $$
declare
  v_contract   public.rental_contracts;
  v_token      text;
  v_digest     bytea;
  v_expires_at timestamptz;
  v_link_id    uuid;
begin
  select *
    into v_contract
  from public.rental_contracts
  where id = p_contract_id
  for update;

  if v_contract.id is null or not app.is_org_member(v_contract.organization_id) then
    raise exception 'Contract not found.' using errcode = 'P0002';
  end if;

  if not app.has_permission(v_contract.organization_id, 'rentals.update') then
    raise exception 'You do not have permission to send signing links.' using errcode = '42501';
  end if;

  if v_contract.status <> 'issued' then
    raise exception 'Only an unsigned issued contract can have a signing link.' using errcode = '23514';
  end if;

  update public.rental_contract_signing_links
     set revoked_at = now()
   where contract_id = v_contract.id
     and used_at is null
     and revoked_at is null;

  v_token := translate(
    encode(extensions.gen_random_bytes(32), 'base64'),
    '+/=' || chr(10) || chr(13),
    '-_'
  );
  v_digest := sha256(convert_to(v_token, 'utf8'));
  v_expires_at := now() + interval '7 days';

  insert into public.rental_contract_signing_links (
    organization_id,
    rental_id,
    contract_id,
    token_digest,
    created_by,
    expires_at
  )
  values (
    v_contract.organization_id,
    v_contract.rental_id,
    v_contract.id,
    v_digest,
    (select auth.uid()),
    v_expires_at
  )
  returning id into v_link_id;

  return query select v_link_id, v_token, v_expires_at;
end;
$$;

revoke all on function public.create_contract_signing_link(uuid) from public, anon;
grant execute on function public.create_contract_signing_link(uuid) to authenticated;
