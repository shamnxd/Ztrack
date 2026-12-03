-- =============================================================================
-- Expand public.gps_provider enum to support all integrated GPS platforms.
-- =============================================================================

alter type public.gps_provider add value if not exists 'traccar';
alter type public.gps_provider add value if not exists 'flespi';
alter type public.gps_provider add value if not exists 'gpswox';
alter type public.gps_provider add value if not exists 'navixy';
alter type public.gps_provider add value if not exists 'tracksolid';
alter type public.gps_provider add value if not exists 'samsara';
alter type public.gps_provider add value if not exists 'geotab';
alter type public.gps_provider add value if not exists 'onestepgps';
alter type public.gps_provider add value if not exists 'loconav';
alter type public.gps_provider add value if not exists 'fleetx';
alter type public.gps_provider add value if not exists 'wheelseye';
