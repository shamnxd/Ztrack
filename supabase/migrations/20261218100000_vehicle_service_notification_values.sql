-- =============================================================================
-- Notification vocabulary for vehicle service reminders
--
-- PostgreSQL requires new enum values added via ALTER TYPE ... ADD VALUE to be
-- committed in their own transaction before functions reference them.
-- =============================================================================

set search_path = public, extensions, pg_temp;

alter type public.notification_kind add value if not exists 'vehicle_service_due';
alter type public.notification_kind add value if not exists 'vehicle_service_overdue';
