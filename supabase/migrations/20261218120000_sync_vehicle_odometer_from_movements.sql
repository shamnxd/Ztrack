-- =============================================================================
-- Sync vehicles.odometer from non-revenue movements (`public.vehicle_movements`)
-- =============================================================================
-- When a non-revenue movement is logged (`odometer_out`) or closed/returned
-- (`odometer_in`), advance the vehicle's recorded `odometer` so subsequent
-- rental check-outs (and `rental_board.vehicle_odometer`) reflect the latest KM.

create or replace function app.trg_sync_vehicle_odometer_from_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reported_odometer integer;
begin
  if new.status = 'cancelled' then
    return new;
  end if;

  v_reported_odometer := coalesce(new.odometer_in, new.odometer_out);
  if v_reported_odometer is null then
    return new;
  end if;

  update public.vehicles
     set odometer = greatest(odometer, v_reported_odometer),
         odometer_updated_at = now()
   where id = new.vehicle_id
     and organization_id = new.organization_id
     and odometer < v_reported_odometer;

  return new;
end;
$$;

drop trigger if exists vehicle_movements_sync_vehicle_odometer on public.vehicle_movements;
create trigger vehicle_movements_sync_vehicle_odometer
  after insert or update of status, odometer_out, odometer_in, vehicle_id
  on public.vehicle_movements
  for each row execute function app.trg_sync_vehicle_odometer_from_movement();

-- Backfill any existing vehicles whose recorded odometer lags behind a
-- non-cancelled non-revenue movement already stored in `public.vehicle_movements`.
with latest_movement_odometer as (
  select
    m.vehicle_id,
    m.organization_id,
    max(coalesce(m.odometer_in, m.odometer_out)) as max_odometer
  from public.vehicle_movements m
  where m.status <> 'cancelled'
    and coalesce(m.odometer_in, m.odometer_out) is not null
  group by m.vehicle_id, m.organization_id
)
update public.vehicles v
   set odometer = greatest(v.odometer, l.max_odometer),
       odometer_updated_at = now()
  from latest_movement_odometer l
 where v.id = l.vehicle_id
   and v.organization_id = l.organization_id
   and v.odometer < l.max_odometer;
