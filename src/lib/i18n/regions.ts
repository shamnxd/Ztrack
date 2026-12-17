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
  'Asia/Baghdad': 'IQ',
  'Asia/Aden': 'YE',
  'Asia/Damascus': 'SY',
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
  'Africa/Tripoli': 'LY',
  'Africa/Khartoum': 'SD',
  'Indian/Mauritius': 'MU',
}

/**
 * Primary interface language per country for regional auto-detection.
 * GCC & MENA regions resolve to Arabic (`ar`) automatically; India resolves to
 * English (`en`) as standard B2B SaaS default while Hindi (`hi`) remains available
 * in the language switcher.
 */
const LOCALE_BY_COUNTRY: Partial<Record<CountryCode, SupportedLocale>> = {
  AE: 'ar',
  BH: 'ar',
  DZ: 'ar',
  EG: 'ar',
  IQ: 'ar',
  JO: 'ar',
  KW: 'ar',
  LB: 'ar',
  LY: 'ar',
  MA: 'ar',
  OM: 'ar',
  PS: 'ar',
  QA: 'ar',
  SA: 'ar',
  SY: 'ar',
  TN: 'ar',
  YE: 'ar',
  FR: 'fr',
  BE: 'fr',
  MC: 'fr',
  CI: 'fr',
  CM: 'fr',
  SN: 'fr',
  ES: 'es',
  MX: 'es',
  AR: 'es',
  CO: 'es',
  CL: 'es',
  PE: 'es',
  EC: 'es',
  BO: 'es',
  UY: 'es',
  PY: 'es',
  VE: 'es',
  CR: 'es',
  PA: 'es',
  DO: 'es',
  GT: 'es',
  HN: 'es',
  SV: 'es',
  NI: 'es',
  PT: 'pt',
  BR: 'pt',
  AO: 'pt',
  MZ: 'pt',
  DE: 'de',
  AT: 'de',
  CH: 'de',
  IN: 'en',
  US: 'en',
  GB: 'en',
  CA: 'en',
  AU: 'en',
  NZ: 'en',
  IE: 'en',
  SG: 'en',
  ZA: 'en',
  KE: 'en',
  NG: 'en',
  GH: 'en',
  PH: 'en',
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

/**
 * Active ISO 4217 alphabetic currency codes. Used alongside `Intl.supportedValuesOf`
 * so browsers or mobile WebViews with incomplete ICU data never reject valid
 * currencies such as OMR, BHD, KWD, QAR, SAR, or AED.
 */
const ISO_4217_CURRENCY_CODES: ReadonlySet<string> = new Set([
  'AED',
  'AFN',
  'ALL',
  'AMD',
  'ANG',
  'AOA',
  'ARS',
  'AUD',
  'AWG',
  'AZN',
  'BAM',
  'BBD',
  'BDT',
  'BGN',
  'BHD',
  'BIF',
  'BMD',
  'BND',
  'BOB',
  'BRL',
  'BSD',
  'BTN',
  'BWP',
  'BYN',
  'BZD',
  'CAD',
  'CDF',
  'CHF',
  'CLP',
  'CNY',
  'COP',
  'CRC',
  'CUP',
  'CVE',
  'CZK',
  'DJF',
  'DKK',
  'DOP',
  'DZD',
  'EGP',
  'ERN',
  'ETB',
  'EUR',
  'FJD',
  'FKP',
  'GBP',
  'GEL',
  'GHS',
  'GIP',
  'GMD',
  'GNF',
  'GTQ',
  'GYD',
  'HKD',
  'HNL',
  'HTG',
  'HUF',
  'IDR',
  'ILS',
  'INR',
  'IQD',
  'IRR',
  'ISK',
  'JMD',
  'JOD',
  'JPY',
  'KES',
  'KGS',
  'KHR',
  'KMF',
  'KPW',
  'KRW',
  'KWD',
  'KYD',
  'KZT',
  'LAK',
  'LBP',
  'LKR',
  'LRD',
  'LSL',
  'LYD',
  'MAD',
  'MDL',
  'MGA',
  'MKD',
  'MMK',
  'MNT',
  'MOP',
  'MRU',
  'MUR',
  'MVR',
  'MWK',
  'MXN',
  'MYR',
  'MZN',
  'NAD',
  'NGN',
  'NIO',
  'NOK',
  'NPR',
  'NZD',
  'OMR',
  'PAB',
  'PEN',
  'PGK',
  'PHP',
  'PKR',
  'PLN',
  'PYG',
  'QAR',
  'RON',
  'RSD',
  'RUB',
  'RWF',
  'SAR',
  'SBD',
  'SCR',
  'SDG',
  'SEK',
  'SGD',
  'SHP',
  'SLE',
  'SOS',
  'SRD',
  'SSP',
  'STN',
  'SYP',
  'SZL',
  'THB',
  'TJS',
  'TMT',
  'TND',
  'TOP',
  'TRY',
  'TTD',
  'TWD',
  'TZS',
  'UAH',
  'UGX',
  'USD',
  'UYU',
  'UZS',
  'VES',
  'VND',
  'VUV',
  'WST',
  'XAF',
  'XCD',
  'XOF',
  'XPF',
  'YER',
  'ZAR',
  'ZMW',
  'ZWL',
])

export function getCurrencyName(code: string, locale = 'en'): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'currency' }).of(code) ?? code
  } catch {
    return code
  }
}

export function listCurrencies(locale = 'en'): ReferenceOption[] {
  const intlCodes = Intl.supportedValuesOf?.('currency') ?? []
  const codes = Array.from(new Set([...ISO_4217_CURRENCY_CODES, ...intlCodes]))
  const collator = new Intl.Collator(locale)
  return codes
    .map((value) => ({ value, label: `${value} — ${getCurrencyName(value, locale)}` }))
    .sort((a, b) => collator.compare(a.value, b.value))
}

export function isValidCurrencyCode(code: string): boolean {
  const normalized = code.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(normalized)) return false
  if (ISO_4217_CURRENCY_CODES.has(normalized)) return true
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
  return isValidCurrencyCode(currency) ? currency : null
}

export interface LocaleOption extends ReferenceOption {
  readonly value: string
  readonly label: string
  readonly englishLabel: string
  readonly dir: 'ltr' | 'rtl'
}

/**
 * Interface languages the product ships. Changing language updates all UI copy,
 * Intl number/date formatting, and automatically flips document direction to RTL
 * for Arabic (`ar`).
 */
export const SUPPORTED_LOCALES = [
  { value: 'en', label: 'English', englishLabel: 'English', dir: 'ltr' },
  { value: 'ar', label: 'العربية', englishLabel: 'Arabic', dir: 'rtl' },
  { value: 'fr', label: 'Français', englishLabel: 'French', dir: 'ltr' },
  { value: 'es', label: 'Español', englishLabel: 'Spanish', dir: 'ltr' },
  { value: 'pt', label: 'Português', englishLabel: 'Portuguese', dir: 'ltr' },
  { value: 'de', label: 'Deutsch', englishLabel: 'German', dir: 'ltr' },
  { value: 'hi', label: 'हिन्दी', englishLabel: 'Hindi', dir: 'ltr' },
] as const satisfies readonly LocaleOption[]

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]['value']

const RTL_LOCALE_CODES = new Set(['ar', 'he', 'fa', 'ur'])
const WINANSI_LOCALE_CODES = new Set([
  'en',
  'fr',
  'es',
  'pt',
  'de',
  'it',
  'nl',
  'sv',
  'no',
  'da',
  'fi',
])

export function isSupportedLocale(value: string): value is SupportedLocale {
  return SUPPORTED_LOCALES.some((locale) => locale.value === value)
}

/** Whether a locale uses a Latin alphabet supported by PDF Type1 Helvetica (WinAnsi). */
export function isWinAnsiLocale(locale: string | null | undefined): boolean {
  if (!locale) return true
  const primary = locale.trim().toLowerCase().split(/[-_]/)[0] ?? 'en'
  return WINANSI_LOCALE_CODES.has(primary)
}

/** Normalizes tags like `ar-OM`, `fr_FR`, `hi-IN` to a supported UI locale when possible. */
export function resolveLocaleTag(rawLocale: string | null | undefined): SupportedLocale | null {
  if (!rawLocale) return null
  const primary = rawLocale.trim().toLowerCase().split(/[-_]/)[0]
  if (primary && isSupportedLocale(primary)) return primary
  return null
}

export function isRtlLocale(locale: string | null | undefined): boolean {
  if (!locale) return false
  const primary = locale.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  return RTL_LOCALE_CODES.has(primary)
}

export function getLocaleDirection(locale: string | null | undefined): 'rtl' | 'ltr' {
  return isRtlLocale(locale) ? 'rtl' : 'ltr'
}

export function getLocaleOption(locale: string | null | undefined): LocaleOption {
  const resolved = resolveLocaleTag(locale) ?? 'en'
  return SUPPORTED_LOCALES.find((entry) => entry.value === resolved) ?? SUPPORTED_LOCALES[0]
}

export function getLocaleForCountry(
  countryCode: string | null | undefined,
): SupportedLocale | null {
  if (!countryCode) return null
  const normalized = countryCode.trim().toUpperCase()
  if (!isCountryCode(normalized)) return null
  return LOCALE_BY_COUNTRY[normalized] ?? null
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
 * language. Resolves country, currency, time zone, and primary regional language
 * together so visitors in Oman/UAE/Saudi Arabia get Arabic + local defaults
 * automatically even when their OS UI language is en-US, while keeping manual
 * header overrides intact.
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
  const [, region] = navigatorLocale.split('-')

  const tzCountry = COUNTRY_BY_TIMEZONE[rawTimeZone] ?? COUNTRY_BY_TIMEZONE[timeZone] ?? null
  const regionCountry =
    region && isCountryCode(region.toUpperCase()) ? (region.toUpperCase() as CountryCode) : null

  const countryCode: CountryCode = tzCountry ?? regionCountry ?? 'US'
  const defaultCurrency = getCurrencyForCountry(countryCode) ?? 'USD'

  const browserLocale = resolveLocaleTag(navigatorLocale)
  const regionLocale = getLocaleForCountry(countryCode)

  let locale: SupportedLocale
  if (tzCountry && regionLocale && regionLocale !== 'en') {
    locale = regionLocale
  } else if (browserLocale && browserLocale !== 'en') {
    locale = browserLocale
  } else {
    locale = regionLocale ?? browserLocale ?? 'en'
  }

  return { timeZone, locale, countryCode, defaultCurrency }
}

/**
 * Resolves a default ISO 3166-1 alpha-2 country code from the organization's
 * configured country/time zone or, when unset, the browser's current time
 * zone and language.
 */
export function resolveDefaultCountryCode(options?: {
  countryCode?: string | null
  timeZone?: string | null
  locale?: string | null
}): CountryCode | '' {
  const explicit = options?.countryCode?.trim().toUpperCase()
  if (explicit && isCountryCode(explicit)) return explicit

  const tz = options?.timeZone?.trim()
  if (tz) {
    const canonical = TIMEZONE_CANONICAL_ALIASES[tz] ?? tz
    const tzCountry = COUNTRY_BY_TIMEZONE[tz] ?? COUNTRY_BY_TIMEZONE[canonical]
    if (tzCountry) return tzCountry
  }

  return guessRegionalDefaults({
    ...(tz ? { timeZone: tz } : {}),
    ...(options?.locale ? { language: options.locale } : {}),
  }).countryCode as CountryCode
}
