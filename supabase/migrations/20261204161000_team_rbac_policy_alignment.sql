-- =============================================================================
-- 20261204161000_team_rbac_policy_alignment.sql
--
-- Aligns secondary table RLS policies with the exact `PERMISSIONS` keys
-- (`vehicleDocuments.*`, `customerDocuments.*`, `expenseVendors.manage`,
-- `financingPayments.*`, `financingDocuments.*`, `lenders.*`) so per-permission
-- checks match `PERMISSION_TARGETS` 1:1.
-- =============================================================================

set search_path = public, extensions, pg_temp;

drop policy if exists vehicle_documents_select on public.vehicle_documents;
create policy vehicle_documents_select on public.vehicle_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'vehicleDocuments.view'));

drop policy if exists vehicle_documents_insert on public.vehicle_documents;
create policy vehicle_documents_insert on public.vehicle_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'vehicleDocuments.create'));

drop policy if exists vehicle_documents_update on public.vehicle_documents;
create policy vehicle_documents_update on public.vehicle_documents
  for update to authenticated
  using (app.has_permission(organization_id, 'vehicleDocuments.update'))
  with check (app.has_permission(organization_id, 'vehicleDocuments.update'));

drop policy if exists vehicle_documents_delete on public.vehicle_documents;
create policy vehicle_documents_delete on public.vehicle_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'vehicleDocuments.delete'));

drop policy if exists customer_documents_select on public.customer_documents;
create policy customer_documents_select on public.customer_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'customerDocuments.view'));

drop policy if exists customer_documents_insert on public.customer_documents;
create policy customer_documents_insert on public.customer_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'customerDocuments.create'));

drop policy if exists customer_documents_update on public.customer_documents;
create policy customer_documents_update on public.customer_documents
  for update to authenticated
  using (app.has_permission(organization_id, 'customerDocuments.update'))
  with check (app.has_permission(organization_id, 'customerDocuments.update'));

drop policy if exists customer_documents_delete on public.customer_documents;
create policy customer_documents_delete on public.customer_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'customerDocuments.delete'));

drop policy if exists expense_vendors_insert on public.expense_vendors;
create policy expense_vendors_insert on public.expense_vendors
  for insert to authenticated
  with check (app.has_permission(organization_id, 'expenseVendors.manage'));

drop policy if exists expense_vendors_update on public.expense_vendors;
create policy expense_vendors_update on public.expense_vendors
  for update to authenticated
  using (app.has_permission(organization_id, 'expenseVendors.manage'))
  with check (app.has_permission(organization_id, 'expenseVendors.manage'));

drop policy if exists expense_vendors_delete on public.expense_vendors;
create policy expense_vendors_delete on public.expense_vendors
  for delete to authenticated
  using (app.has_permission(organization_id, 'expenseVendors.manage'));

drop policy if exists financing_payments_select on public.financing_payments;
create policy financing_payments_select on public.financing_payments
  for select to authenticated
  using (app.has_permission(organization_id, 'financingPayments.view'));

drop policy if exists financing_payments_insert on public.financing_payments;
create policy financing_payments_insert on public.financing_payments
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financingPayments.create'));

drop policy if exists financing_payments_update on public.financing_payments;
create policy financing_payments_update on public.financing_payments
  for update to authenticated
  using (app.has_permission(organization_id, 'financingPayments.void'))
  with check (app.has_permission(organization_id, 'financingPayments.void'));

drop policy if exists financing_documents_select on public.financing_documents;
create policy financing_documents_select on public.financing_documents
  for select to authenticated
  using (app.has_permission(organization_id, 'financingDocuments.view'));

drop policy if exists financing_documents_insert on public.financing_documents;
create policy financing_documents_insert on public.financing_documents
  for insert to authenticated
  with check (app.has_permission(organization_id, 'financingDocuments.create'));

drop policy if exists financing_documents_delete on public.financing_documents;
create policy financing_documents_delete on public.financing_documents
  for delete to authenticated
  using (app.has_permission(organization_id, 'financingDocuments.delete'));

drop policy if exists lenders_select on public.lenders;
create policy lenders_select on public.lenders
  for select to authenticated
  using (app.has_permission(organization_id, 'lenders.view'));

drop policy if exists lenders_insert on public.lenders;
create policy lenders_insert on public.lenders
  for insert to authenticated
  with check (app.has_permission(organization_id, 'lenders.manage'));

drop policy if exists lenders_update on public.lenders;
create policy lenders_update on public.lenders
  for update to authenticated
  using (app.has_permission(organization_id, 'lenders.manage'))
  with check (app.has_permission(organization_id, 'lenders.manage'));

drop policy if exists lenders_delete on public.lenders;
create policy lenders_delete on public.lenders
  for delete to authenticated
  using (app.has_permission(organization_id, 'lenders.manage'));
