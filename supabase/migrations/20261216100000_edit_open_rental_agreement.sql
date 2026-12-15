-- =============================================================================
-- 20261216100000_edit_open_rental_agreement.sql
--
-- Allow editing an open agreement's rate (daily or monthly), collection/return
-- dates, and selected customer via `public.rental_update_agreement(...)`.
--
-- Rules enforced at the database layer:
--   1. Requires `rentals.update` permission and an active subscription.
--   2. Permitted ONLY when the rental/agreement is open
--      (`status in ('draft', 'reserved', 'active')`). Completed or cancelled
--      agreements cannot be edited here (completed must be reopened first).
--   3. Vehicle non-overlap (`rentals_no_vehicle_overlap`) continues to reject
--      double-bookings when dates change on reserved/active rentals.
--   4. Base hire line item (and assigned-driver charge line when days change)
--      are updated atomically, triggering `app.recalculate_rental_totals()`,
--      automatic `balance_due_minor = total_minor - amount_paid_minor`,
--      commission recalculation, and live-agreement snapshot synchronization.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create or replace function public.rental_update_agreement(
  p_rental_id          uuid,
  p_customer_id        uuid,
  p_starts_at          timestamptz,
  p_ends_at            timestamptz,
  p_daily_rate_minor   bigint,
  p_monthly_rate_minor bigint default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental          public.rentals;
  v_customer        public.customers;
  v_doc             public.customer_documents;
  v_primary_driver  public.rental_drivers;
  v_existing_extra  public.rental_drivers;
  v_first_base      public.rental_line_items;
  v_driver_line     public.rental_line_items;
  v_billable_days   integer;
  v_monthly_days    integer;
  v_monthly_rate    bigint;
  v_effective_daily bigint;
  v_base_qty        numeric(10, 2);
  v_base_unit       bigint;
  v_base_amount     bigint;
  v_base_desc       text;
  v_pricing_changed boolean;
  v_customer_changed boolean;
begin
  select * into v_rental
  from public.rentals
  where id = p_rental_id
  for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if (select auth.uid()) is not null
     and not app.has_permission(v_rental.organization_id, 'rentals.update') then
    raise exception 'Not permitted to update rentals.' using errcode = '42501';
  end if;

  if v_rental.status not in ('draft', 'reserved', 'active') then
    raise exception 'Only an open agreement can be edited.' using errcode = '23514';
  end if;

  if p_starts_at is null or p_ends_at is null then
    raise exception 'A rental needs both a collection and a return time.' using errcode = '22004';
  end if;

  if p_ends_at <= p_starts_at then
    raise exception 'The return must be after the collection.' using errcode = '23514';
  end if;

  if p_daily_rate_minor is null or p_daily_rate_minor < 0 then
    raise exception 'Daily rate cannot be negative.' using errcode = '22023';
  end if;

  if p_monthly_rate_minor is not null and p_monthly_rate_minor < 0 then
    raise exception 'Monthly rate cannot be negative.' using errcode = '22023';
  end if;

  select * into v_customer
  from public.customers c
  where c.id = p_customer_id
    and c.organization_id = v_rental.organization_id;

  if v_customer.id is null then
    raise exception 'Customer not found.' using errcode = 'P0002';
  end if;

  v_customer_changed := p_customer_id is distinct from v_rental.customer_id;

  if v_customer_changed and v_customer.archived_at is not null then
    raise exception 'Archived customers cannot be assigned to a rental.' using errcode = '23514';
  end if;

  v_billable_days := public.rental_billable_days(
    p_starts_at,
    p_ends_at,
    coalesce(v_rental.return_grace_minutes, 0)
  );

  if v_rental.rate_plan = 'monthly' and p_monthly_rate_minor is not null then
    select greatest(coalesce(s.default_monthly_km_days, 30), 1)
      into v_monthly_days
    from public.organization_settings s
    where s.organization_id = v_rental.organization_id;
    v_monthly_days := coalesce(v_monthly_days, 30);

    v_monthly_rate := p_monthly_rate_minor;
    v_effective_daily := case
      when p_daily_rate_minor > 0 then p_daily_rate_minor
      else round(v_monthly_rate::numeric / v_monthly_days)::bigint
    end;
    v_base_qty := greatest(round((v_billable_days::numeric / v_monthly_days) * 100) / 100, 0.01);
    v_base_unit := v_monthly_rate;
    v_base_amount := round((v_monthly_rate::numeric * v_billable_days) / v_monthly_days)::bigint;
    v_base_desc := case
      when v_billable_days = v_monthly_days then '1 month of hire'
      else v_billable_days || case when v_billable_days = 1 then ' day' else ' days' end || ' of hire (monthly rate)'
    end;
  else
    v_effective_daily := p_daily_rate_minor;
    v_monthly_rate := coalesce(p_monthly_rate_minor, v_rental.monthly_rate_minor);
    v_base_qty := v_billable_days;
    v_base_unit := v_effective_daily;
    v_base_amount := v_billable_days * v_effective_daily;
    v_base_desc := v_billable_days || case when v_billable_days = 1 then ' day' else ' days' end || ' of hire';
  end if;

  v_pricing_changed :=
    p_starts_at is distinct from v_rental.starts_at
    or p_ends_at is distinct from v_rental.ends_at
    or v_effective_daily is distinct from v_rental.daily_rate_minor
    or v_monthly_rate is distinct from v_rental.monthly_rate_minor
    or v_billable_days is distinct from v_rental.billable_days;

  update public.rentals
     set customer_id        = p_customer_id,
         starts_at          = p_starts_at,
         ends_at            = p_ends_at,
         original_ends_at   = case
           when extension_count = 0 then p_ends_at
           else original_ends_at
         end,
         daily_rate_minor   = v_effective_daily,
         monthly_rate_minor = v_monthly_rate,
         billable_days      = v_billable_days
   where id = p_rental_id;

  if v_pricing_changed then
    select * into v_first_base
    from public.rental_line_items
    where rental_id = p_rental_id
      and kind = 'base_rental'
    order by sort_order asc, created_at asc
    limit 1
    for update;

    if v_first_base.id is not null then
      delete from public.rental_line_items
      where rental_id = p_rental_id
        and kind = 'base_rental'
        and id <> v_first_base.id;

      update public.rental_line_items
         set description       = v_base_desc,
             quantity          = v_base_qty,
             unit_amount_minor = v_base_unit,
             amount_minor      = v_base_amount
       where id = v_first_base.id;
    else
      insert into public.rental_line_items (
        organization_id, rental_id, kind, description, quantity,
        unit_amount_minor, amount_minor, is_taxable, sort_order, created_by
      )
      values (
        v_rental.organization_id,
        p_rental_id,
        'base_rental',
        v_base_desc,
        v_base_qty,
        v_base_unit,
        v_base_amount,
        true,
        0,
        (select auth.uid())
      );
    end if;

    if v_rental.assigned_driver_id is not null
       and coalesce(v_rental.assigned_driver_daily_minor, 0) > 0
       and v_billable_days is distinct from v_rental.billable_days then
      select * into v_driver_line
      from public.rental_line_items
      where rental_id = p_rental_id
        and kind = 'driver_charge'
      order by sort_order asc, created_at asc
      limit 1
      for update;

      if v_driver_line.id is not null and v_driver_line.unit_amount_minor > 0 then
        update public.rental_line_items
           set quantity     = v_billable_days,
               amount_minor = v_billable_days * v_driver_line.unit_amount_minor
         where id = v_driver_line.id;
      end if;
    end if;
  end if;

  if v_customer_changed then
    select * into v_doc
    from public.customer_documents d
    where d.customer_id = p_customer_id
      and d.organization_id = v_rental.organization_id
      and d.document_type = 'driver_license'
    order by d.expires_on desc nulls last, d.created_at desc
    limit 1;

    select * into v_primary_driver
    from public.rental_drivers rd
    where rd.rental_id = p_rental_id
      and rd.driver_role = 'primary'
    for update;

    if v_primary_driver.id is not null and v_primary_driver.customer_id = v_rental.customer_id then
      select * into v_existing_extra
      from public.rental_drivers rd
      where rd.rental_id = p_rental_id
        and rd.customer_id = p_customer_id
        and rd.id <> v_primary_driver.id
      for update;

      if v_existing_extra.id is not null then
        delete from public.rental_drivers where id = v_primary_driver.id;
        update public.rental_drivers
           set driver_role        = 'primary',
               license_number     = coalesce(license_number, v_doc.document_number),
               license_country    = coalesce(license_country, v_doc.issuing_country),
               license_expires_on = coalesce(license_expires_on, v_doc.expires_on)
         where id = v_existing_extra.id;
      else
        update public.rental_drivers
           set customer_id        = p_customer_id,
               license_number     = v_doc.document_number,
               license_country    = v_doc.issuing_country,
               license_expires_on = v_doc.expires_on
         where id = v_primary_driver.id;
      end if;
    end if;
  end if;

  select * into v_rental from public.rentals where id = p_rental_id;
  return v_rental;
end;
$$;

revoke all on function public.rental_update_agreement(uuid, uuid, timestamptz, timestamptz, bigint, bigint)
  from public, anon;
grant execute on function public.rental_update_agreement(uuid, uuid, timestamptz, timestamptz, bigint, bigint)
  to authenticated;
