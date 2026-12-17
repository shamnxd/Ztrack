-- 20261217200000_auto_scale_allowed_km_on_extension.sql
--
-- Automatically scales `rentals.kms_allowed` proportionally whenever
-- `billable_days` changes via extensions, reschedules, or date edits —
-- unless the caller explicitly provides a custom `kms_allowed` value, or the
-- booking is unlimited (`kms_allowed is null`).

create or replace function app.recalc_allowed_km_on_billable_days()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old_days      integer;
  v_new_days      integer;
  v_monthly_km    integer;
  v_monthly_days  integer;
  v_expected_old  integer;
begin
  if new.billable_days is distinct from old.billable_days
     and new.kms_allowed is not distinct from old.kms_allowed
     and old.kms_allowed is not null
     and old.kms_allowed > 0 then
    v_old_days := greatest(
      coalesce(
        old.billable_days,
        public.rental_billable_days(
          old.starts_at,
          old.ends_at,
          coalesce(old.return_grace_minutes, 0)
        )
      ),
      1
    );
    v_new_days := greatest(coalesce(new.billable_days, 1), 1);

    -- On monthly bookings using the agency's monthly KM rate, compute directly
    -- from default_monthly_km_limit / default_monthly_km_days to avoid 1-km rounding drift
    -- across repeated extensions.
    if new.rate_plan = 'monthly' then
      select s.default_monthly_km_limit, greatest(coalesce(s.default_monthly_km_days, 30), 1)
        into v_monthly_km, v_monthly_days
      from public.organization_settings s
      where s.organization_id = new.organization_id;

      if v_monthly_km is not null and v_monthly_days is not null then
        v_expected_old := round((v_monthly_km::numeric / v_monthly_days) * v_old_days)::integer;
        if old.kms_allowed = v_expected_old then
          new.kms_allowed := round((v_monthly_km::numeric / v_monthly_days) * v_new_days)::integer;
          return new;
        end if;
      end if;
    end if;

    new.kms_allowed := round((old.kms_allowed::numeric * v_new_days) / v_old_days)::integer;
  end if;

  return new;
end;
$$;

revoke all on function app.recalc_allowed_km_on_billable_days() from public, anon;

drop trigger if exists rentals_recalc_allowed_km on public.rentals;
create trigger rentals_recalc_allowed_km
  before update of billable_days on public.rentals
  for each row execute function app.recalc_allowed_km_on_billable_days();

-- Extend `rental_extend` with an optional `p_kms_allowed` override.
-- When omitted (`null`), `rentals_recalc_allowed_km` automatically scales the
-- rental's existing allowance by the new `billable_days` (keeping unlimited bookings `null`).
drop function if exists public.rental_extend(uuid, timestamptz, bigint, text, integer);
create or replace function public.rental_extend(
  p_rental_id          uuid,
  p_new_ends_at        timestamptz,
  p_charge_minor       bigint default 0,
  p_charge_description text default null,
  p_additional_days    integer default null,
  p_kms_allowed        integer default null
)
returns public.rentals
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rental        public.rentals;
  v_base_days     integer;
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
  if p_kms_allowed is not null and p_kms_allowed < 0 then
    raise exception 'Allowed distance cannot be negative.' using errcode = '22023';
  end if;

  v_base_days := greatest(
    coalesce(
      v_rental.billable_days,
      public.rental_billable_days(
        v_rental.starts_at,
        v_rental.ends_at,
        coalesce(v_rental.return_grace_minutes, 0)
      )
    ),
    1
  );

  if p_additional_days is null then
    v_computed_days := greatest(
      v_base_days,
      public.rental_billable_days(
        v_rental.starts_at,
        p_new_ends_at,
        coalesce(v_rental.return_grace_minutes, 0)
      )
    );
  else
    v_computed_days := v_base_days + greatest(p_additional_days, 0);
  end if;

  update public.rentals
     set ends_at = p_new_ends_at,
         original_ends_at = coalesce(original_ends_at, v_rental.ends_at),
         extension_count = extension_count + 1,
         billable_days = v_computed_days,
         kms_allowed = coalesce(p_kms_allowed, kms_allowed)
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

revoke all on function public.rental_extend(uuid, timestamptz, bigint, text, integer, integer)
  from public, anon;
grant execute on function public.rental_extend(uuid, timestamptz, bigint, text, integer, integer)
  to authenticated;
