-- =============================================================================
-- Corporate customer document types (GCC CR + India CIN/PAN/Tax ID)
--
-- PostgreSQL requires new enum values added via ALTER TYPE ... ADD VALUE to be
-- committed in their own transaction before functions or rows reference them.
-- =============================================================================

set search_path = public, extensions, pg_temp;

alter type public.customer_document_type add value if not exists 'company_registration';
alter type public.customer_document_type add value if not exists 'tax_id';
alter type public.customer_document_type add value if not exists 'visa';
alter type public.customer_document_type add value if not exists 'international_driving_permit';
alter type public.customer_document_type add value if not exists 'authorization_letter';
