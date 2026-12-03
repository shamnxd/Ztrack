import type { GpsProvider } from '@/types/database'

export interface ProviderHostOption {
  readonly value: string
  readonly label: string
}

export type ProviderCredentialMode = 'token' | 'token_or_basic' | 'geotab'

export interface GpsProviderMeta {
  readonly id: GpsProvider
  readonly label: string
  readonly summary: string
  readonly hosts: readonly ProviderHostOption[]
  readonly allowCustomHost: boolean
  readonly customHostPlaceholder?: string
  readonly credentialMode: ProviderCredentialMode
  readonly tokenLabel: string
  readonly tokenHint: string
}

export const GPS_PROVIDERS: readonly GpsProviderMeta[] = [
  {
    id: 'wialon',
    label: 'Wialon',
    summary: 'Hosting & Wialon Local telematics servers',
    hosts: [
      { value: 'https://hst-api.wialon.com', label: 'Wialon Hosting (hst-api.wialon.com)' },
      { value: 'https://hst-api.wialon.us', label: 'Wialon Hosting — North America (.us)' },
      { value: 'https://hst-api.wialon.eu', label: 'Wialon Hosting — Europe (.eu)' },
      { value: 'https://hst-api.wialon.org', label: 'Wialon Hosting — Alternative (.org)' },
    ],
    allowCustomHost: true,
    customHostPlaceholder: 'https://gps.example.com',
    credentialMode: 'token',
    tokenLabel: 'Access token',
    tokenHint: 'Created in Wialon under your user account.',
  },
  {
    id: 'traccar',
    label: 'Traccar',
    summary: 'Open-source self-hosted or cloud Traccar server (200+ protocols)',
    hosts: [
      { value: 'https://demo.traccar.org', label: 'Traccar Cloud / Demo (demo.traccar.org)' },
    ],
    allowCustomHost: true,
    customHostPlaceholder: 'https://traccar.yourfleet.com',
    credentialMode: 'token_or_basic',
    tokenLabel: 'User API token (or email:password)',
    tokenHint:
      'Generate a Session/User Token inside Traccar Account settings, or enter your account credentials below.',
  },
  {
    id: 'flespi',
    label: 'Flespi',
    summary: 'Telematics hub supporting Teltonika, Concox, Queclink & Ruptela',
    hosts: [
      { value: 'https://flespi.io', label: 'Flespi Global (flespi.io)' },
      { value: 'https://ru.flespi.io', label: 'Flespi Regional (ru.flespi.io)' },
    ],
    allowCustomHost: false,
    credentialMode: 'token',
    tokenLabel: 'Flespi token',
    tokenHint: 'Create a read-only ACL token under Tokens in the Flespi panel.',
  },
  {
    id: 'gpswox',
    label: 'GPSWOX',
    summary: 'Hosted & white-label GPS tracking servers',
    hosts: [{ value: 'https://www.gpswox.com', label: 'GPSWOX Cloud (gpswox.com)' }],
    allowCustomHost: true,
    customHostPlaceholder: 'https://track.yourprovider.com',
    credentialMode: 'token',
    tokenLabel: 'API hash (user_api_hash)',
    tokenHint: 'Found in your GPSWOX account API settings or white-label portal.',
  },
  {
    id: 'navixy',
    label: 'Navixy',
    summary: 'Global & MENA cloud telematics platform',
    hosts: [
      { value: 'https://api.navixy.com/v2', label: 'Navixy Global (api.navixy.com)' },
      { value: 'https://api.eu.navixy.com/v2', label: 'Navixy Europe (api.eu.navixy.com)' },
    ],
    allowCustomHost: true,
    customHostPlaceholder: 'https://api.yournavixy.com/v2',
    credentialMode: 'token',
    tokenLabel: 'Session hash / API key',
    tokenHint: 'Your Navixy user API session hash.',
  },
  {
    id: 'tracksolid',
    label: 'Tracksolid Pro (Jimi / Concox)',
    summary: 'Default cloud for Concox & Jimi IoT hardware across India & global',
    hosts: [
      { value: 'https://open.tracksolidpro.com', label: 'Tracksolid Pro Open API (Global)' },
      { value: 'https://hk-open.tracksolidpro.com', label: 'Tracksolid Pro (Asia / HK)' },
      { value: 'https://eu-open.tracksolidpro.com', label: 'Tracksolid Pro (Europe)' },
      { value: 'https://us-open.tracksolidpro.com', label: 'Tracksolid Pro (US)' },
    ],
    allowCustomHost: true,
    customHostPlaceholder: 'https://open.yourtracksolid.com',
    credentialMode: 'token',
    tokenLabel: 'Access token',
    tokenHint: 'Generate an Open API access token inside Tracksolid Pro developer settings.',
  },
  {
    id: 'loconav',
    label: 'LocoNav',
    summary: 'Indian & global commercial fleet telematics suite',
    hosts: [
      { value: 'https://api.loconav.com', label: 'LocoNav API (api.loconav.com)' },
      { value: 'https://api.a.loconav.com', label: 'LocoNav Enterprise (api.a.loconav.com)' },
    ],
    allowCustomHost: true,
    credentialMode: 'token',
    tokenLabel: 'User-Authentication token',
    tokenHint: 'Provided by your LocoNav account manager for User-Authentication header.',
  },
  {
    id: 'fleetx',
    label: 'Fleetx',
    summary: 'India fleet & logistics telematics platform',
    hosts: [
      { value: 'https://api.fleetx.io', label: 'Fleetx API (api.fleetx.io)' },
      { value: 'https://analytics.fleetx.io', label: 'Fleetx Analytics (analytics.fleetx.io)' },
    ],
    allowCustomHost: true,
    credentialMode: 'token',
    tokenLabel: 'Bearer access token',
    tokenHint: 'Issued from your Fleetx integrations / partner console.',
  },
  {
    id: 'wheelseye',
    label: 'Wheelseye',
    summary: 'India commercial & AIS-140 GPS fleet tracking',
    hosts: [{ value: 'https://api.wheelseye.com', label: 'Wheelseye API (api.wheelseye.com)' }],
    allowCustomHost: true,
    credentialMode: 'token',
    tokenLabel: 'Access token',
    tokenHint: 'Your Wheelseye Pull API access token.',
  },
  {
    id: 'samsara',
    label: 'Samsara',
    summary: 'North America & Europe connected fleet cloud',
    hosts: [
      { value: 'https://api.samsara.com', label: 'Samsara US (api.samsara.com)' },
      { value: 'https://api.eu.samsara.com', label: 'Samsara Europe (api.eu.samsara.com)' },
    ],
    allowCustomHost: false,
    credentialMode: 'token',
    tokenLabel: 'API Bearer token',
    tokenHint: 'Create a read-only Vehicles API token in Samsara Settings -> API Tokens.',
  },
  {
    id: 'geotab',
    label: 'Geotab (MyGeotab)',
    summary: 'Enterprise fleet hardware & diagnostics platform',
    hosts: [{ value: 'https://my.geotab.com', label: 'MyGeotab (my.geotab.com)' }],
    allowCustomHost: true,
    customHostPlaceholder: 'https://my123.geotab.com',
    credentialMode: 'geotab',
    tokenLabel: 'MyGeotab credentials',
    tokenHint: 'Sign in with a dedicated read-only Geotab database user.',
  },
  {
    id: 'onestepgps',
    label: 'OneStepGPS',
    summary: 'Plug-and-play US & Canada rental fleet trackers',
    hosts: [{ value: 'https://track.onestepgps.com', label: 'OneStepGPS (track.onestepgps.com)' }],
    allowCustomHost: false,
    credentialMode: 'token',
    tokenLabel: 'API key',
    tokenHint: 'Found in OneStepGPS Settings -> API Keys.',
  },
] as const

export function getGpsProviderMeta(provider: GpsProvider): GpsProviderMeta {
  return GPS_PROVIDERS.find((entry) => entry.id === provider) ?? GPS_PROVIDERS[0]!
}
