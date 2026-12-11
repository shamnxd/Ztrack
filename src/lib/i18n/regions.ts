/**
 * Country, currency and locale reference data.
 *
 * Codes are static data; display names come from Intl, so the agency sees them
 * in its own language without this project shipping a translation table.
 *
 * No country is privileged here. The product is configured per agency, and a
 * fleet in Casablanca, Mumbai, Lisbon or Nairobi is equally a first-class case.
 */

/** ISO 3166-1 alpha-2. */
export const COUNTRY_CODES = [
  'AD',
  'AE',
  'AF',
  'AG',
  'AI',
  'AL',
  'AM',
  'AO',
  'AQ',
  'AR',
  'AS',
  'AT',
  'AU',
  'AW',
  'AX',
  'AZ',
  'BA',
  'BB',
  'BD',
  'BE',
  'BF',
  'BG',
  'BH',
  'BI',
  'BJ',
  'BL',
  'BM',
  'BN',
  'BO',
  'BQ',
  'BR',
  'BS',
  'BT',
  'BV',
  'BW',
  'BY',
  'BZ',
  'CA',
  'CC',
  'CD',
  'CF',
  'CG',
  'CH',
  'CI',
  'CK',
  'CL',
  'CM',
  'CN',
  'CO',
  'CR',
  'CU',
  'CV',
  'CW',
  'CX',
  'CY',
  'CZ',
  'DE',
  'DJ',
  'DK',
  'DM',
  'DO',
  'DZ',
  'EC',
  'EE',
  'EG',
  'EH',
  'ER',
  'ES',
  'ET',
  'FI',
  'FJ',
  'FK',
  'FM',
  'FO',
  'FR',
  'GA',
  'GB',
  'GD',
  'GE',
  'GF',
  'GG',
  'GH',
  'GI',
  'GL',
  'GM',
  'GN',
  'GP',
  'GQ',
  'GR',
  'GS',
  'GT',
  'GU',
  'GW',
  'GY',
  'HK',
  'HM',
  'HN',
  'HR',
  'HT',
  'HU',
  'ID',
  'IE',
  'IL',
  'IM',
  'IN',
  'IO',
  'IQ',
  'IR',
  'IS',
  'IT',
  'JE',
  'JM',
  'JO',
  'JP',
  'KE',
  'KG',
  'KH',
  'KI',
  'KM',
  'KN',
  'KP',
  'KR',
  'KW',
  'KY',
  'KZ',
  'LA',
  'LB',
  'LC',
  'LI',
  'LK',
  'LR',
  'LS',
  'LT',
  'LU',
  'LV',
  'LY',
  'MA',
  'MC',
  'MD',
  'ME',
  'MF',
  'MG',
  'MH',
  'MK',
  'ML',
  'MM',
  'MN',
  'MO',
  'MP',
  'MQ',
  'MR',
  'MS',
  'MT',
  'MU',
  'MV',
  'MW',
  'MX',
  'MY',
  'MZ',
  'NA',
  'NC',
  'NE',
  'NF',
  'NG',
  'NI',
  'NL',
  'NO',
  'NP',
  'NR',
  'NU',
  'NZ',
  'OM',
  'PA',
  'PE',
  'PF',
  'PG',
  'PH',
  'PK',
  'PL',
  'PM',
  'PN',
  'PR',
  'PS',
  'PT',
  'PW',
  'PY',
  'QA',
  'RE',
  'RO',
  'RS',
  'RU',
  'RW',
  'SA',
  'SB',
  'SC',
  'SD',
  'SE',
  'SG',
  'SH',
  'SI',
  'SJ',
  'SK',
  'SL',
  'SM',
  'SN',
  'SO',
  'SR',
  'SS',
  'ST',
  'SV',
  'SX',
  'SY',
  'SZ',
  'TC',
  'TD',
  'TF',
  'TG',
  'TH',
  'TJ',
  'TK',
  'TL',
  'TM',
  'TN',
  'TO',
  'TR',
  'TT',
  'TV',
  'TW',
  'TZ',
  'UA',
  'UG',
  'UM',
  'US',
  'UY',
  'UZ',
  'VA',
  'VC',
  'VE',
  'VG',
  'VI',
  'VN',
  'VU',
  'WF',
  'WS',
  'YE',
  'YT',
  'ZA',
  'ZM',
  'ZW',
] as const

export type CountryCode = (typeof COUNTRY_CODES)[number]

export interface ReferenceOption {
  readonly value: string
  readonly label: string
}

const TIMEZONE_CANONICAL_ALIASES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
}

const COUNTRY_BY_TIMEZONE: Record<string, CountryCode> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Colombo': 'LK',
  'Asia/Dhaka': 'BD',
  'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP',
  'Asia/Katmandu': 'NP',
  'Asia/Dubai': 'AE',
  'Asia/Muscat': 'OM',
  'Asia/Qatar': 'QA',
  'Asia/Riyadh': 'SA',
  'Asia/Kuwait': 'KW',
  'Asia/Bahrain': 'BH',
  'Asia/Amman': 'JO',
  'Asia/Beirut': 'LB',
  'Asia/Jerusalem': 'IL',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Bangkok': 'TH',
  'Asia/Jakarta': 'ID',
  'Asia/Makassar': 'ID',
  'Asia/Jayapura': 'ID',
  'Asia/Manila': 'PH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Lisbon': 'PT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Zurich': 'CH',
  'Europe/Vienna': 'AT',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Warsaw': 'PL',
  'Europe/Athens': 'GR',
  'Europe/Prague': 'CZ',
  'Europe/Budapest': 'HU',
  'Europe/Bucharest': 'RO',
  'Europe/Istanbul': 'TR',
  'Europe/Kyiv': 'UA',
  'Europe/Kiev': 'UA',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA',
  'America/Halifax': 'CA',
  'America/Mexico_City': 'MX',
  'America/Sao_Paulo': 'BR',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Santiago': 'CL',
  'America/Lima': 'PE',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU',
  'Pacific/Auckland': 'NZ',
  'Africa/Casablanca': 'MA',
  'Africa/Nairobi': 'KE',
  'Africa/Johannesburg': 'ZA',
  'Africa/Cairo': 'EG',
  'Africa/Lagos': 'NG',
  'Africa/Accra': 'GH',
  'Africa/Tunis': 'TN',
  'Africa/Algiers': 'DZ',
  'Indian/Mauritius': 'MU',
}

const CURRENCY_BY_COUNTRY: Partial<Record<CountryCode, string>> = {
  AE: 'AED',
  AR: 'ARS',
  AT: 'EUR',
  AU: 'AUD',
  BD: 'BDT',
  BE: 'EUR',
  BH: 'BHD',
  BR: 'BRL',
  CA: 'CAD',
  CH: 'CHF',
  CL: 'CLP',
  CN: 'CNY',
  CO: 'COP',
  CZ: 'CZK',
  DE: 'EUR',
  DK: 'DKK',
  DZ: 'DZD',
  EG: 'EGP',
  ES: 'EUR',
  FI: 'EUR',
  FR: 'EUR',
  GB: 'GBP',
  GH: 'GHS',
  GR: 'EUR',
  HK: 'HKD',
  HU: 'HUF',
  ID: 'IDR',
  IE: 'EUR',
  IL: 'ILS',
  IN: 'INR',
  IT: 'EUR',
  JO: 'JOD',
  JP: 'JPY',
  KE: 'KES',
  KR: 'KRW',
  KW: 'KWD',
  LB: 'LBP',
  LK: 'LKR',
  MA: 'MAD',
  MU: 'MUR',
  MX: 'MXN',
  MY: 'MYR',
  NG: 'NGN',
  NL: 'EUR',
  NO: 'NOK',
  NP: 'NPR',
  NZ: 'NZD',
  OM: 'OMR',
  PE: 'PEN',
  PH: 'PHP',
  PK: 'PKR',
  PL: 'PLN',
  PT: 'EUR',
  QA: 'QAR',
  RO: 'RON',
  SA: 'SAR',
  SE: 'SEK',
  SG: 'SGD',
  TH: 'THB',
  TN: 'TND',
  TR: 'TRY',
  TW: 'TWD',
  UA: 'UAH',
  US: 'USD',
  VN: 'VND',
  ZA: 'ZAR',
}

export function isCountryCode(value: string): value is CountryCode {
  return (COUNTRY_CODES as readonly string[]).includes(value)
}

export function getCountryName(code: string, locale = 'en'): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

export function listCountries(locale = 'en'): ReferenceOption[] {
  const collator = new Intl.Collator(locale)
  return COUNTRY_CODES.map((value) => ({ value, label: getCountryName(value, locale) })).sort(
    (a, b) => collator.compare(a.label, b.label),
  )
}

export function getCurrencyName(code: string, locale = 'en'): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code
  } catch {
    return code
  }
}

export function listCurrencies(locale = 'en'): ReferenceOption[] {
  const codes = Intl.supportedValuesOf?.('currency') ?? [
    'AED',
    'BHD',
    'EUR',
    'GBP',
    'INR',
    'KWD',
    'OMR',
    'QAR',
    'SAR',
    'USD',
  ]
  const collator = new Intl.Collator(locale)
  return codes
    .map((value) => ({ value, label: `${value} — ${getCurrencyName(value, locale)}` }))
    .sort((a, b) => collator.compare(a.value, b.value))
}

export function isValidCurrencyCode(code: string): boolean {
  const normalized = code.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(normalized)) return false
  const supported = Intl.supportedValuesOf?.('currency')
  if (supported && supported.length > 0) {
    return supported.includes(normalized)
  }
  return true
}

export function getCurrencyForCountry(countryCode: string | null | undefined): string | null {
  if (!countryCode) return null
  const normalized = countryCode.trim().toUpperCase()
  if (!isCountryCode(normalized)) return null
  const currency = CURRENCY_BY_COUNTRY[normalized]
  if (!currency) return null
  const supported = Intl.supportedValuesOf?.('currency')
  if (supported && !supported.includes(currency)) return null
  return currency
}

/**
 * Interface languages the product ships. Extended as translations are added;
 * the agency's stored locale also drives number, date and currency formatting,
 * so it is meaningful even before every string is translated.
 */
export const SUPPORTED_LOCALES = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'pt', label: 'Português' },
  { value: 'ar', label: 'العربية' },
] as const satisfies readonly ReferenceOption[]

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]['value']

export function isSupportedLocale(value: string): value is SupportedLocale {
  return SUPPORTED_LOCALES.some((locale) => locale.value === value)
}

export function formatTimeZoneLabel(zone: string): string {
  const canonical = TIMEZONE_CANONICAL_ALIASES[zone] ?? zone
  return canonical.replace(/_/g, ' ')
}

function resolveSelectableTimeZone(
  rawTimeZone: string,
  supportedTimeZones?: readonly string[],
): string {
  const available = supportedTimeZones ?? Intl.supportedValuesOf?.('timeZone') ?? ['UTC']
  const canonical = TIMEZONE_CANONICAL_ALIASES[rawTimeZone] ?? rawTimeZone

  if (available.includes(canonical)) return canonical
  if (available.includes(rawTimeZone)) return rawTimeZone

  const reverseAlias = Object.entries(TIMEZONE_CANONICAL_ALIASES).find(
    ([legacy, target]) => target === canonical && available.includes(legacy),
  )?.[0]
  if (reverseAlias) return reverseAlias

  return rawTimeZone || 'UTC'
}

/**
 * Best-effort regional defaults inferred from the browser's time zone and
 * language. Resolves country, currency, and time zone together so an agency in
 * India gets IN / INR / Asia/Kolkata even when OS UI language is en-US, and an
 * agency elsewhere receives its own local defaults.
 */
export function guessRegionalDefaults(options?: {
  timeZone?: string
  language?: string
  supportedTimeZones?: readonly string[]
}): {
  timeZone: string
  locale: SupportedLocale
  countryCode: string
  defaultCurrency: string
} {
  let rawTimeZone = options?.timeZone ?? ''
  if (!rawTimeZone) {
    try {
      rawTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
      rawTimeZone = 'UTC'
    }
  }

  const timeZone = resolveSelectableTimeZone(rawTimeZone, options?.supportedTimeZones)
  const navigatorLocale =
    options?.language ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')
  const [language, region] = navigatorLocale.split('-')

  const tzCountry = COUNTRY_BY_TIMEZONE[rawTimeZone] ?? COUNTRY_BY_TIMEZONE[timeZone] ?? null
  const regionCountry =
    region && isCountryCode(region.toUpperCase()) ? (region.toUpperCase() as CountryCode) : null

  const countryCode: CountryCode = tzCountry ?? regionCountry ?? 'US'
  const defaultCurrency = getCurrencyForCountry(countryCode) ?? 'USD'
  const locale = language && isSupportedLocale(language) ? language : 'en'

  return { timeZone, locale, countryCode, defaultCurrency }
}
