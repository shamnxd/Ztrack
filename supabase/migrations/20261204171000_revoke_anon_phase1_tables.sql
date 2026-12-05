-- =============================================================================
-- 20261204171000_revoke_anon_phase1_tables.sql
--
-- Revokes Supabase default `anon` and `PUBLIC` table privileges on Phase 1
-- tenant tables (`drivers`, `ap_bills`, `ap_bill_payments`) and grants explicit
-- DML privileges only to `authenticated` and `service_role`.
-- =============================================================================

revoke all on public.drivers from public, anon;
grant select, insert, update, delete on public.drivers to authenticated;
grant all on public.drivers to service_role;

revoke all on public.ap_bills from public, anon;
grant select, insert, update, delete on public.ap_bills to authenticated;
grant all on public.ap_bills to service_role;

revoke all on public.ap_bill_payments from public, anon;
grant select, insert, update, delete on public.ap_bill_payments to authenticated;
grant all on public.ap_bill_payments to service_role;
