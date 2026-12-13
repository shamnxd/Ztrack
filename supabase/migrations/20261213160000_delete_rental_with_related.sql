-- =============================================================================
-- Safe Full Rental Deletion (Draft, Reserved, Active, Completed, or Cancelled)
-- =============================================================================
-- Allows authorized agency members (`rentals.delete`) to remove an accidental or
-- demo rental record at any lifecycle stage along with all related records
-- (line items, payments/receipts/deposits, contracts, condition photos, drivers,
-- vehicle legs/swaps, linked invoices, commission/driver AP bills, tolls/fines,
-- and non-voided expenses), restoring vehicle availability on `vehicle_fleet`.
--
-- Keeps `public.rental_usage(uuid)` intact for existing contract semantics.
-- =============================================================================

create or replace function public.rental_delete_impact(p_rental_id uuid)
returns table (
  rental_status     public.rental_status,
  line_item_count   bigint,
  payment_count     bigint,
  contract_count    bigint,
  photo_count       bigint,
  driver_count      bigint,
  assignment_count  bigint,
  invoice_count     bigint,
  ap_bill_count     bigint,
  toll_fine_count   bigint,
  expense_count     bigint
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
  v_status          public.rental_status;
begin
  select r.organization_id, r.status
    into v_organization_id, v_status
  from public.rentals r
  where r.id = p_rental_id;

  if v_organization_id is null or not app.is_org_member(v_organization_id) then
    return;
  end if;

  return query
  select
    v_status,
    (select count(*) from public.rental_line_items l where l.rental_id = p_rental_id),
    (select count(*) from public.payments p where p.rental_id = p_rental_id),
    (select count(*) from public.rental_contracts rc where rc.rental_id = p_rental_id),
    (select count(*) from public.rental_condition_photos ph where ph.rental_id = p_rental_id),
    (select count(*) from public.rental_drivers rd where rd.rental_id = p_rental_id),
    (select count(*) from public.rental_vehicle_assignments rva where rva.rental_id = p_rental_id),
    (select count(*) from public.invoices inv where inv.rental_id = p_rental_id),
    (select count(*) from public.ap_bills bill where bill.rental_id = p_rental_id),
    (select count(*) from public.tolls_and_fines tf where tf.rental_id = p_rental_id),
    (select count(*) from public.expenses ex where ex.rental_id = p_rental_id and ex.status <> 'voided');
end;
$$;

revoke all on function public.rental_delete_impact(uuid) from public, anon;
grant execute on function public.rental_delete_impact(uuid) to authenticated;

create or replace function app.delete_rental_related_records(
  p_organization_id uuid,
  p_rental_id       uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.has_permission(p_organization_id, 'rentals.delete') then
    raise exception 'You do not have permission to delete rentals.' using errcode = '42501';
  end if;

  if app.is_subscription_expired(p_organization_id) then
    raise exception 'Your agency subscription has expired or payment stopped. Renew your plan on Billing to resume.'
      using errcode = '42501';
  end if;

  delete from public.invoices
   where organization_id = p_organization_id
     and rental_id = p_rental_id;

  delete from public.expenses
   where organization_id = p_organization_id
     and rental_id = p_rental_id
     and status <> 'voided';

  delete from public.ap_bills
   where organization_id = p_organization_id
     and rental_id = p_rental_id;

  delete from public.tolls_and_fines
   where organization_id = p_organization_id
     and rental_id = p_rental_id;
end;
$$;

revoke all on function app.delete_rental_related_records(uuid, uuid) from public, anon;
grant execute on function app.delete_rental_related_records(uuid, uuid) to authenticated;

create or replace function public.rental_delete_record(p_rental_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_organization_id uuid;
begin
  select r.organization_id
    into v_organization_id
  from public.rentals r
  where r.id = p_rental_id
  for update;

  if v_organization_id is null or not app.is_org_member(v_organization_id) then
    raise exception 'Rental not found.' using errcode = 'P0002';
  end if;

  if not app.has_permission(v_organization_id, 'rentals.delete') then
    raise exception 'You do not have permission to delete rentals.' using errcode = '42501';
  end if;

  perform app.delete_rental_related_records(v_organization_id, p_rental_id);

  delete from public.rentals
   where id = p_rental_id
     and organization_id = v_organization_id;
end;
$$;

revoke all on function public.rental_delete_record(uuid) from public, anon;
grant execute on function public.rental_delete_record(uuid) to authenticated;
