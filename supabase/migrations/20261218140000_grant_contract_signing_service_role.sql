-- Grant minimal table privileges required by the `contract-signing` Edge Function,
-- which runs with `service_role` outside any signed-in Supabase user session.

grant select, update on table public.rental_contract_signing_links to service_role;
grant select, update on table public.rental_contracts to service_role;
grant select, update on table public.customers to service_role;
