-- =============================================================================
-- Automatically recalculate per-day agent commissions on rental extensions and
-- reschedules, and keep synced AP commission bills up to date.
-- =============================================================================

create or replace function app.recalc_per_day_commission_on_billable_days()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.billable_days is distinct from old.billable_days
     and new.commission_mode = 'per_day'
     and coalesce(new.commission_rate_minor, 0) > 0 then
    new.commission_amount_minor :=
      new.commission_rate_minor * greatest(coalesce(new.billable_days, 1), 1);
  end if;
  return new;
end;
$$;

revoke all on function app.recalc_per_day_commission_on_billable_days() from public, anon;

drop trigger if exists rentals_recalc_per_day_commission on public.rentals;
create trigger rentals_recalc_per_day_commission
  before update of billable_days on public.rentals
  for each row execute function app.recalc_per_day_commission_on_billable_days();

-- Ensure rental_extend keeps billable_days accurate even when p_additional_days
-- is omitted, and handles zero-extra-day grace extensions safely on line items.
create or replace function public.rental_extend(
  p_rental_id uuid,
  p_new_ends_at timestamptz,
  p_charge_minor bigint default 0,
  p_charge_description text default null,
  p_additional_days integer default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental public.rentals;
  v_computed_days integer;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;

  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;
  if v_rental.status not in ('reserved', 'active') then
    raise exception 'Only a reservation or an active rental can be extended.' using errcode = '23514';
  end if;
  if p_new_ends_at <= v_rental.ends_at then
    raise exception 'An extension must end after the current return date.' using errcode = '23514';
  end if;

  if p_additional_days is null then
    v_computed_days := greatest(
      coalesce(v_rental.billable_days, 1),
      public.rental_billable_days(
        v_rental.starts_at,
        p_new_ends_at,
        coalesce(v_rental.return_grace_minutes, 0)
      )
    );
  else
    v_computed_days := greatest(
      coalesce(v_rental.billable_days, 1),
      coalesce(v_rental.billable_days, 0) + greatest(p_additional_days, 0)
    );
  end if;

  update public.rentals
     set ends_at = p_new_ends_at,
         original_ends_at = coalesce(original_ends_at, v_rental.ends_at),
         extension_count = extension_count + 1,
         billable_days = v_computed_days
   where id = p_rental_id
  returning * into v_rental;

  if coalesce(p_charge_minor, 0) > 0 then
    insert into public.rental_line_items (
      organization_id, rental_id, kind, description, quantity,
      unit_amount_minor, amount_minor, currency, sort_order, created_by
    )
    values (
      v_rental.organization_id, p_rental_id, 'base_rental',
      coalesce(nullif(btrim(p_charge_description), ''), 'Extension'),
      greatest(coalesce(p_additional_days, 1), 1),
      case
        when coalesce(p_additional_days, 0) > 0 then p_charge_minor / p_additional_days
        else p_charge_minor
      end,
      p_charge_minor, v_rental.currency,
      (select coalesce(max(sort_order), 0) + 1 from public.rental_line_items where rental_id = p_rental_id),
      (select auth.uid())
    );

    select * into v_rental from public.rentals where id = p_rental_id;
  end if;

  return v_rental;
end;
$$;

revoke all on function public.rental_extend(uuid, timestamptz, bigint, text, integer) from public, anon;
grant execute on function public.rental_extend(uuid, timestamptz, bigint, text, integer) to authenticated;

-- Also update AP commission bill total if an earlier commission bill already
-- had payments recorded before the rental was extended.
create or replace function app.sync_rental_commission_ap_bill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bill        public.ap_bills;
  v_cat_id      uuid;
  v_time_zone   text;
  v_issued_on   date;
  v_due_on      date;
  v_payee       text;
  v_new_total   bigint;
begin
  if new.commission_amount_minor <= 0 or new.status = 'cancelled' then
    update public.ap_bills
       set status = 'voided',
           voided_at = coalesce(voided_at, now()),
           void_reason = coalesce(void_reason, 'Rental cancelled or commission removed')
     where rental_id = new.id
       and organization_id = new.organization_id
       and status <> 'voided'
       and amount_paid_minor = 0;
    return new;
  end if;

  if new.status not in ('reserved', 'active', 'completed') then
    return new;
  end if;

  if not app.agency_has_feature(new.organization_id, 'accounts_payable') then
    return new;
  end if;

  select c.id into v_cat_id
  from public.expense_categories c
  where c.organization_id = new.organization_id
    and c.system_key = 'commission'
  limit 1;

  select coalesce(o.time_zone, 'UTC') into v_time_zone
  from public.organizations o
  where o.id = new.organization_id;

  v_issued_on := (new.starts_at at time zone coalesce(v_time_zone, 'UTC'))::date;
  v_due_on    := greatest((new.ends_at at time zone coalesce(v_time_zone, 'UTC'))::date, v_issued_on);
  v_payee     := coalesce(nullif(btrim(new.commission_payee_name), ''), 'Booking Agent');

  select * into v_bill
  from public.ap_bills b
  where b.rental_id = new.id
    and b.organization_id = new.organization_id
    and b.status <> 'voided'
  limit 1;

  if v_bill.id is null then
    insert into public.ap_bills (
      organization_id, rental_id, vendor_id, driver_id, vehicle_id, category_id,
      payee_name, bill_number, description, currency, issued_on, due_on, total_minor,
      created_by
    )
    values (
      new.organization_id,
      new.id,
      new.commission_vendor_id,
      new.commission_driver_id,
      new.vehicle_id,
      v_cat_id,
      v_payee,
      new.reference || '-COM',
      'Agent commission · ' || new.reference,
      new.currency,
      v_issued_on,
      v_due_on,
      new.commission_amount_minor,
      new.created_by
    );
  elsif v_bill.amount_paid_minor = 0 then
    update public.ap_bills
       set vendor_id   = new.commission_vendor_id,
           driver_id   = new.commission_driver_id,
           vehicle_id  = new.vehicle_id,
           category_id = coalesce(v_cat_id, category_id),
           payee_name  = v_payee,
           total_minor = new.commission_amount_minor,
           due_on      = v_due_on
     where id = v_bill.id;
  elsif new.commission_amount_minor <> v_bill.total_minor then
    v_new_total := greatest(new.commission_amount_minor, v_bill.amount_paid_minor);
    update public.ap_bills
       set vendor_id   = new.commission_vendor_id,
           driver_id   = new.commission_driver_id,
           vehicle_id  = new.vehicle_id,
           category_id = coalesce(v_cat_id, category_id),
           payee_name  = v_payee,
           total_minor = v_new_total,
           due_on      = v_due_on,
           status      = case
             when v_bill.amount_paid_minor < v_new_total then 'partially_paid'::public.ap_bill_status
             else 'paid'::public.ap_bill_status
           end
     where id = v_bill.id;
  end if;

  return new;
end;
$$;
