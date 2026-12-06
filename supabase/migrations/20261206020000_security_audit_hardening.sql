-- =============================================================================
-- 20261206020000_security_audit_hardening.sql
--
-- Security audit remediation migration:
--   1. Enforce composite `(id, organization_id)` foreign keys on
--      `tolls_and_fines.rental_line_item_id` and `invoices.rental_line_item_id`,
--      plus rental/line-item consistency on `public.invoices`.
--   2. Enforce `BEFORE INSERT` derived-column guards on `public.rentals` and
--      `public.ap_bills` for authenticated client requests, lock voided
--      `ap_bills` and `invoices` against tampering, and reject payments against
--      voided AP bills.
--   3. Enforce arithmetic integrity (`total_minor = subtotal_minor + tax_minor`)
--      on client-written `public.invoices`.
--   4. Add abuse/flood throttling to `public.demo_requests` via trigger.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Tenant-scoped composite FKs for rental_line_item_id
-- -----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    where c.conrelid = 'public.rental_line_items'::regclass
      and c.contype in ('p', 'u')
      and (
        select array_agg(a.attname::text order by k.ord)
        from unnest(c.conkey) with ordinality as k(attnum, ord)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
      ) = array['id', 'organization_id']
  ) then
    alter table public.rental_line_items
      add constraint rental_line_items_id_org_unique unique (id, organization_id);
  end if;
end
$$;

-- Nullify any hypothetical cross-tenant line-item links before tightening FKs.
update public.tolls_and_fines t
   set rental_line_item_id = null
 where t.rental_line_item_id is not null
   and not exists (
     select 1
     from public.rental_line_items li
     where li.id = t.rental_line_item_id
       and li.organization_id = t.organization_id
   );

update public.invoices i
   set rental_line_item_id = null
 where i.rental_line_item_id is not null
   and not exists (
     select 1
     from public.rental_line_items li
     where li.id = i.rental_line_item_id
       and li.organization_id = i.organization_id
   );

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.tolls_and_fines'::regclass
      and c.confrelid = 'public.rental_line_items'::regclass
      and c.contype = 'f'
      and array_length(c.conkey, 1) = 1
  loop
    execute format('alter table public.tolls_and_fines drop constraint %I', v_con.conname);
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.tolls_and_fines'::regclass
      and conname = 'tolls_and_fines_rental_line_item_org_fkey'
  ) then
    alter table public.tolls_and_fines
      add constraint tolls_and_fines_rental_line_item_org_fkey
      foreign key (rental_line_item_id, organization_id)
      references public.rental_line_items (id, organization_id)
      on delete set null (rental_line_item_id);
  end if;

  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.invoices'::regclass
      and c.confrelid = 'public.rental_line_items'::regclass
      and c.contype = 'f'
      and array_length(c.conkey, 1) = 1
  loop
    execute format('alter table public.invoices drop constraint %I', v_con.conname);
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.invoices'::regclass
      and conname = 'invoices_rental_line_item_org_fkey'
  ) then
    alter table public.invoices
      add constraint invoices_rental_line_item_org_fkey
      foreign key (rental_line_item_id, organization_id)
      references public.rental_line_items (id, organization_id)
      on delete set null (rental_line_item_id);
  end if;
end
$$;

create or replace function app.assert_invoice_line_item_rental()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line_rental_id uuid;
begin
  if new.rental_line_item_id is null then
    return new;
  end if;

  select li.rental_id
    into v_line_rental_id
  from public.rental_line_items li
  where li.id = new.rental_line_item_id
    and li.organization_id = new.organization_id;

  if v_line_rental_id is null then
    raise exception 'The referenced rental charge does not belong to this organization.'
      using errcode = '23514';
  end if;

  if new.rental_id is not null and new.rental_id <> v_line_rental_id then
    raise exception 'The selected rental charge belongs to a different rental contract.'
      using errcode = '23514';
  end if;

  if new.rental_id is null then
    new.rental_id := v_line_rental_id;
  end if;

  return new;
end;
$$;

revoke all on function app.assert_invoice_line_item_rental() from public, anon;

drop trigger if exists invoices_assert_line_item_rental on public.invoices;
create trigger invoices_assert_line_item_rental
  before insert or update of rental_id, rental_line_item_id, organization_id on public.invoices
  for each row execute function app.assert_invoice_line_item_rental();

-- -----------------------------------------------------------------------------
-- 2. Rentals & AP Bills derived-amount INSERT guards + voided immutability
-- -----------------------------------------------------------------------------

create or replace function app.guard_rental_derived_amounts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.payment_sync', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      -- Superuser seeds / migrations (auth.uid() is null) may seed fixtures;
      -- authenticated API writes always start unsettled until payments arrive.
      if (select auth.uid()) is not null then
        new.amount_paid_minor := 0;
        new.deposit_held_minor := 0;
      end if;
    else
      new.amount_paid_minor := old.amount_paid_minor;
      new.deposit_held_minor := old.deposit_held_minor;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rentals_guard_derived_amounts on public.rentals;
create trigger rentals_guard_derived_amounts
  before insert or update on public.rentals
  for each row execute function app.guard_rental_derived_amounts();

create or replace function app.guard_ap_bill_derived_amounts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.ap_payment_sync', true), '') = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null then
      new.amount_paid_minor := 0;
      new.status := 'unpaid'::public.ap_bill_status;
      new.voided_at := null;
      new.void_reason := null;
    end if;
    return new;
  end if;

  -- Referential actions (`ON DELETE SET NULL` on auth.users / linked records)
  -- run without auth.uid(); permit metadata nullification even on voided rows.
  if (select auth.uid()) is null
     and new.status = old.status
     and new.total_minor = old.total_minor
     and new.amount_paid_minor = old.amount_paid_minor then
    return new;
  end if;

  if old.status = 'voided' then
    raise exception 'A voided payable bill cannot be changed.'
      using errcode = '23514';
  end if;

  new.amount_paid_minor := old.amount_paid_minor;

  if (select auth.uid()) is not null then
    if new.status = 'voided' then
      new.voided_at := coalesce(new.voided_at, now());
    else
      -- Status for open bills is strictly derived from settled vs total amount.
      new.status := case
        when new.amount_paid_minor <= 0 then 'unpaid'::public.ap_bill_status
        when new.amount_paid_minor < new.total_minor then 'partially_paid'::public.ap_bill_status
        else 'paid'::public.ap_bill_status
      end;
      new.voided_at := null;
      new.void_reason := null;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app.guard_ap_bill_derived_amounts() from public, anon;

drop trigger if exists ap_bills_guard_derived_amounts on public.ap_bills;
create trigger ap_bills_guard_derived_amounts
  before insert or update on public.ap_bills
  for each row execute function app.guard_ap_bill_derived_amounts();

create or replace function app.reject_voided_ap_bill_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.ap_bill_status;
begin
  if new.voided_at is not null then
    return new;
  end if;

  select b.status
    into v_status
  from public.ap_bills b
  where b.id = new.bill_id
    and b.organization_id = new.organization_id;

  if v_status = 'voided' then
    raise exception 'Cannot record or reinstate a payment on a voided payable bill.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function app.reject_voided_ap_bill_payment() from public, anon;

drop trigger if exists ap_bill_payments_reject_voided_bill on public.ap_bill_payments;
create trigger ap_bill_payments_reject_voided_bill
  before insert or update on public.ap_bill_payments
  for each row execute function app.reject_voided_ap_bill_payment();

-- -----------------------------------------------------------------------------
-- 3. Invoice arithmetic & voided-state integrity
-- -----------------------------------------------------------------------------

create or replace function app.guard_invoice_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Permit system referential actions (`ON DELETE SET NULL`) without tripping
    -- voided immutability when no financial or status fields change.
    if (select auth.uid()) is null
       and new.status = old.status
       and new.subtotal_minor = old.subtotal_minor
       and new.tax_minor = old.tax_minor
       and new.total_minor = old.total_minor then
      return new;
    end if;

    if old.status = 'voided' and (select auth.uid()) is not null then
      raise exception 'A voided invoice cannot be changed.'
        using errcode = '23514';
    end if;
  end if;

  if (select auth.uid()) is not null then
    if new.total_minor <> new.subtotal_minor + new.tax_minor then
      raise exception 'Invoice total must equal subtotal plus tax.'
        using errcode = '23514';
    end if;

    if new.status = 'voided' then
      new.voided_at := coalesce(new.voided_at, now());
    else
      new.voided_at := null;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function app.guard_invoice_integrity() from public, anon;

drop trigger if exists invoices_guard_integrity on public.invoices;
create trigger invoices_guard_integrity
  before insert or update on public.invoices
  for each row execute function app.guard_invoice_integrity();

-- -----------------------------------------------------------------------------
-- 4. Demo request flood & duplicate throttling
-- -----------------------------------------------------------------------------

create index if not exists demo_requests_email_created_idx
  on public.demo_requests (lower(email), created_at desc);

create or replace function app.rate_limit_demo_requests()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent_email_count integer;
  v_recent_total_count integer;
begin
  select count(*)::integer
    into v_recent_email_count
  from public.demo_requests d
  where lower(d.email) = lower(new.email)
    and d.created_at > now() - interval '5 minutes';

  if v_recent_email_count >= 1 then
    raise exception 'A demo request for this email was already received. Please wait a few minutes before submitting again.'
      using errcode = '22023';
  end if;

  select count(*)::integer
    into v_recent_total_count
  from public.demo_requests d
  where d.created_at > now() - interval '1 minute';

  if v_recent_total_count >= 30 then
    raise exception 'Too many demo requests received. Please try again shortly.'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

revoke all on function app.rate_limit_demo_requests() from public, anon;

drop trigger if exists demo_requests_rate_limit on public.demo_requests;
create trigger demo_requests_rate_limit
  before insert on public.demo_requests
  for each row execute function app.rate_limit_demo_requests();
