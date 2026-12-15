-- =============================================================================
-- Support per_month agent commission mode on rentals, including automatic
-- recalculation on rental extensions and reschedules.
-- =============================================================================

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.rentals'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%commission_mode%'
  loop
    execute format('alter table public.rentals drop constraint %I', v_constraint);
  end loop;

  alter table public.rentals
    add constraint rentals_commission_mode_check
    check (commission_mode is null or commission_mode in ('per_day', 'per_month', 'flat'));
end
$$;

create or replace function public.rental_set_commission(
  p_rental_id    uuid,
  p_mode         text,
  p_rate_minor   bigint,
  p_amount_minor bigint,
  p_payee_name   text default null,
  p_vendor_id    uuid default null,
  p_driver_id    uuid default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental public.rentals;
begin
  select * into v_rental from public.rentals where id = p_rental_id for update;
  if v_rental.id is null then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if not app.has_permission(v_rental.organization_id, 'rentals.update') then
    raise exception 'Not permitted to update rentals.' using errcode = '42501';
  end if;

  if coalesce(p_amount_minor, 0) > 0 and not app.agency_has_feature(v_rental.organization_id, 'commission_pricing') then
    raise exception 'Commission pricing is not enabled for this agency.' using errcode = '42501';
  end if;

  if p_mode is not null and p_mode not in ('per_day', 'per_month', 'flat') then
    raise exception 'Invalid commission mode.' using errcode = '22023';
  end if;

  if coalesce(p_amount_minor, 0) < 0 or coalesce(p_rate_minor, 0) < 0 then
    raise exception 'Commission cannot be negative.' using errcode = '22023';
  end if;

  update public.rentals
     set commission_mode         = case when coalesce(p_amount_minor, 0) > 0 then coalesce(p_mode, 'flat') else null end,
         commission_rate_minor   = case when coalesce(p_amount_minor, 0) > 0 then coalesce(p_rate_minor, 0) else 0 end,
         commission_amount_minor = coalesce(p_amount_minor, 0),
         commission_payee_name   = case when coalesce(p_amount_minor, 0) > 0 then nullif(btrim(p_payee_name), '') else null end,
         commission_vendor_id    = case when coalesce(p_amount_minor, 0) > 0 then p_vendor_id else null end,
         commission_driver_id    = case when coalesce(p_amount_minor, 0) > 0 then p_driver_id else null end
   where id = p_rental_id
   returning * into v_rental;

  return v_rental;
end;
$$;

revoke all on function public.rental_set_commission(uuid, text, bigint, bigint, text, uuid, uuid) from public, anon;
grant execute on function public.rental_set_commission(uuid, text, bigint, bigint, text, uuid, uuid) to authenticated;

create or replace function app.recalc_per_day_commission_on_billable_days()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_monthly_days integer;
  v_days         integer;
begin
  if new.billable_days is distinct from old.billable_days
     and coalesce(new.commission_rate_minor, 0) > 0 then
    v_days := greatest(coalesce(new.billable_days, 1), 1);
    if new.commission_mode = 'per_day' then
      new.commission_amount_minor := new.commission_rate_minor * v_days;
    elsif new.commission_mode = 'per_month' then
      select greatest(coalesce(s.default_monthly_km_days, 30), 1)
        into v_monthly_days
      from public.organization_settings s
      where s.organization_id = new.organization_id;

      v_monthly_days := coalesce(v_monthly_days, 30);
      new.commission_amount_minor :=
        round((new.commission_rate_minor::numeric * v_days) / v_monthly_days)::bigint;
    end if;
  end if;
  return new;
end;
$$;
