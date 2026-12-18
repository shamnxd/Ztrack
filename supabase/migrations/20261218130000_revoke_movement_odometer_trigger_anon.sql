-- Revoke default public/anon EXECUTE grant on the movement odometer sync trigger function
-- (matches app schema security boundary enforced by `permission-matrix.test.ts`).

revoke all on function app.trg_sync_vehicle_odometer_from_movement() from public, anon;
