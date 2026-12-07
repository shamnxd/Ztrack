-- =============================================================================
-- 20261207100000_tax_enabled_and_payables_toll_link.sql
--
-- 1. Agency-level `tax_enabled` toggle on `public.organization_settings` so
--    agencies can enable or disable GST / VAT dynamically without losing their
--    configured rate or label.
-- 2. Nullable `toll_fine_id` on `public.ap_bills` (exact twin of
--    `maintenance_record_id`) so unpaid tolls and traffic fines trace cleanly
--    to Accounts Payable without creating duplicate active payable bills.
-- =============================================================================

set search_path = public, extensions, pg_temp;

-- -----------------------------------------------------------------------------
-- 1. Organization tax enable/disable flag
-- -----------------------------------------------------------------------------

alter table public.organization_settings
  add column if not exists tax_enabled boolean not null default false;

update public.organization_settings
   set tax_enabled = true
 where tax_rate_bps > 0
   and tax_enabled = false;

comment on column public.organization_settings.tax_enabled is
  'Whether tax (e.g. GST or VAT) is currently enabled across new quotes, contracts, invoices, and expenses.';

-- -----------------------------------------------------------------------------
-- 2. Tolls & traffic fines link on Accounts Payable (`ap_bills`)
-- -----------------------------------------------------------------------------

alter table public.ap_bills
  add column if not exists toll_fine_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'ap_bills_toll_fine_fkey'
      and conrelid = 'public.ap_bills'::regclass
  ) then
    alter table public.ap_bills
      add constraint ap_bills_toll_fine_fkey
      foreign key (toll_fine_id, organization_id)
      references public.tolls_and_fines (id, organization_id)
      on delete set null (toll_fine_id);
  end if;
end
$$;

create unique index if not exists ap_bills_toll_fine_unique_idx
  on public.ap_bills (toll_fine_id)
  where toll_fine_id is not null and status <> 'voided';
