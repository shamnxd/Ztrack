import { normalizeUnicodeNumerals } from '@/lib/i18n/numerals'
import type { CustomerDocumentType } from '@/types/database'

/**
 * Handling of the identifiers a rental agency collects.
 *
 * Two concerns live here and nowhere else: how a document number is normalised
 * for matching, and how much of one is shown on screen.
 *
 * The masking rule is deliberate. A passport number is not a display field — it
 * is evidence, checked once at the counter. Showing it in full on every list row
 * puts it in screenshots, over shoulders and in support tickets for no
 * operational gain, so the default is a masked tail and revealing the whole
 * value is a decision someone makes.
 */

/**
 * Comparison form: uppercase alphanumerics only.
 *
 * Mirrors `document_number_normalized` in the database exactly. A passport
 * written "AB 123 456" and "ab123456" is the same passport, and the client must
 * agree with the unique index or it will accept what the save then rejects.
 */
export function documentNumberKey(value: string): string {
  return normalizeUnicodeNumerals(value)
    .toUpperCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '')
}

/** Storage form: trimmed, internal whitespace collapsed, left as presented otherwise. */
export function normaliseDocumentNumber(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

/**
 * Digits only, for matching phone numbers typed with different spacing or
 * international prefixes.
 *
 * Deliberately not a full E.164 parse: this product is international, agencies
 * record numbers in whatever form the customer gives, and guessing a country
 * code would corrupt more numbers than it would tidy.
 */
export function phoneKey(value: string): string {
  return normalizeUnicodeNumerals(value).replace(/[^0-9]/g, '')
}

/**
 * Masks all but the last four characters.
 *
 * Four is the conventional confirmation length — enough for a person to match
 * the document in their hand, not enough to be the identifier.
 */
export function maskDocumentNumber(value: string | null | undefined, visible = 4): string {
  if (!value) return '—'

  const trimmed = value.trim()
  if (trimmed.length <= visible) return trimmed

  const tail = trimmed.slice(-visible)
  return `•••• ${tail}`
}

export type CustomerRegionPreset = 'gcc' | 'india' | 'global'

const GCC_COUNTRY_CODES = new Set(['AE', 'BH', 'KW', 'OM', 'QA', 'SA'])

export function resolveCustomerRegionPreset(
  countryCode: string | null | undefined,
): CustomerRegionPreset {
  const code = countryCode?.trim().toUpperCase() ?? ''
  if (code === 'IN') return 'india'
  if (GCC_COUNTRY_CODES.has(code)) return 'gcc'
  return 'global'
}

export const DOCUMENT_TYPE_LABELS: Record<CustomerDocumentType, string> = {
  national_id: 'National ID',
  passport: 'Passport',
  residence_permit: 'Residence permit',
  driver_license: 'Driving licence',
  international_driving_permit: 'International driving permit (IDP)',
  visa: 'Visa / Entry permit',
  company_registration: 'CR / Company registration',
  tax_id: 'Tax ID',
  authorization_letter: 'Authorization letter / NOC',
  other: 'Other document',
}

const GCC_DOCUMENT_LABELS: Partial<Record<CustomerDocumentType, string>> = {
  company_registration: 'CR / Registration',
  national_id: 'Civil ID / Emirates ID / National ID',
  residence_permit: 'Resident ID / Iqama',
  visa: 'Visit / Entry visa',
  tax_id: 'VAT / Tax certificate',
  authorization_letter: 'Authorization letter / NOC',
}

const INDIA_DOCUMENT_LABELS: Partial<Record<CustomerDocumentType, string>> = {
  company_registration: 'Company registration',
  tax_id: 'PAN Card',
  national_id: 'Aadhaar',
  residence_permit: 'OCI / Residence permit',
  visa: 'Visa',
  authorization_letter: 'Authorization letter / NOC',
}

export function getDocumentTypeLabel(
  type: CustomerDocumentType,
  countryCode?: string | null,
): string {
  const preset = resolveCustomerRegionPreset(countryCode)
  if (preset === 'gcc') return GCC_DOCUMENT_LABELS[type] ?? DOCUMENT_TYPE_LABELS[type]
  if (preset === 'india') return INDIA_DOCUMENT_LABELS[type] ?? DOCUMENT_TYPE_LABELS[type]
  return DOCUMENT_TYPE_LABELS[type]
}

export function documentHasValidityDates(
  type: CustomerDocumentType,
  countryCode?: string | null,
): boolean {
  if (
    type === 'company_registration' ||
    type === 'tax_id' ||
    type === 'authorization_letter' ||
    type === 'other'
  ) {
    return false
  }
  if (type === 'national_id' && resolveCustomerRegionPreset(countryCode) === 'india') {
    return false
  }
  return true
}

export function documentHasIssuingCountry(
  type: CustomerDocumentType,
  countryCode?: string | null,
): boolean {
  if (type === 'tax_id' || type === 'authorization_letter' || type === 'other') {
    return false
  }
  if (type === 'national_id' && resolveCustomerRegionPreset(countryCode) === 'india') {
    return false
  }
  return true
}

export function getDocumentTypeOptions(
  countryCode?: string | null,
  scope: 'all' | 'person' | 'company' = 'all',
): ReadonlyArray<{ value: CustomerDocumentType; label: string }> {
  const preset = resolveCustomerRegionPreset(countryCode)
  let order: readonly CustomerDocumentType[]

  if (scope === 'company') {
    order = ['company_registration', 'tax_id', 'authorization_letter', 'other']
  } else if (scope === 'person') {
    order =
      preset === 'india'
        ? [
            'driver_license',
            'tax_id',
            'national_id',
            'passport',
            'international_driving_permit',
            'authorization_letter',
            'residence_permit',
            'visa',
            'other',
          ]
        : preset === 'gcc'
          ? [
              'national_id',
              'residence_permit',
              'passport',
              'driver_license',
              'international_driving_permit',
              'visa',
              'authorization_letter',
              'tax_id',
              'other',
            ]
          : [
              'passport',
              'national_id',
              'residence_permit',
              'driver_license',
              'international_driving_permit',
              'visa',
              'authorization_letter',
              'tax_id',
              'other',
            ]
  } else {
    order =
      preset === 'india'
        ? [
            'driver_license',
            'tax_id',
            'national_id',
            'passport',
            'company_registration',
            'international_driving_permit',
            'authorization_letter',
            'residence_permit',
            'visa',
            'other',
          ]
        : preset === 'gcc'
          ? [
              'national_id',
              'residence_permit',
              'passport',
              'driver_license',
              'international_driving_permit',
              'visa',
              'company_registration',
              'tax_id',
              'authorization_letter',
              'other',
            ]
          : [
              'passport',
              'national_id',
              'residence_permit',
              'driver_license',
              'international_driving_permit',
              'visa',
              'company_registration',
              'tax_id',
              'authorization_letter',
              'other',
            ]
  }

  return order.map((value) => ({
    value,
    label: getDocumentTypeLabel(value, countryCode),
  }))
}

export interface CorporateCustomerLabels {
  readonly taxIdentifierLabel: string
  readonly taxIdentifierPlaceholder: string
  readonly taxIdentifierHint: string
  readonly crCardTitle: string
  readonly crCardDescription: string
  readonly crNumberLabel: string
  readonly crNumberPlaceholder: string
  readonly authorizedCardTitle: string
  readonly authorizedCardDescription: string
  readonly authorizedPersonLabel: string
  readonly authorizedPersonPlaceholder: string
}

export function getCorporateCustomerLabels(countryCode?: string | null): CorporateCustomerLabels {
  const preset = resolveCustomerRegionPreset(countryCode)
  if (preset === 'gcc') {
    return {
      taxIdentifierLabel: 'VAT / TRN number',
      taxIdentifierPlaceholder: 'e.g. OM1100000000 or 100000000000003',
      taxIdentifierHint: 'Optional. Used on tax invoices for corporate billing.',
      crCardTitle: 'CR / Registration',
      crCardDescription:
        'Optional. Enter the CR or commercial registration number and upload a copy now, or add it later on the customer profile.',
      crNumberLabel: 'CR / Registration number',
      crNumberPlaceholder: 'e.g. 1234567',
      authorizedCardTitle: 'Authorized individual ID',
      authorizedCardDescription:
        'Optional. Upload the Civil ID, Emirates ID, Resident ID / Iqama, Passport, Visa, Driving licence, or Authorization letter of the authorized signatory or driver.',
      authorizedPersonLabel: 'Authorized individual name',
      authorizedPersonPlaceholder: 'Full name of authorized signatory or driver',
    }
  }
  if (preset === 'india') {
    return {
      taxIdentifierLabel: 'GSTIN',
      taxIdentifierPlaceholder: 'e.g. 27AABCU9603R1ZM',
      taxIdentifierHint: 'Optional. Used on GST tax invoices for B2B rentals.',
      crCardTitle: 'Company registration',
      crCardDescription:
        'Optional. Enter the CIN, Udyam, or company registration number and upload a copy now, or add it later on the customer profile.',
      crNumberLabel: 'Registration number',
      crNumberPlaceholder: 'e.g. U72900MH2020PTC123456',
      authorizedCardTitle: 'Authorized individual ID',
      authorizedCardDescription:
        'Optional. Upload the PAN, Aadhaar, Driving licence, Passport, or Authorization letter of the authorized signatory or driver.',
      authorizedPersonLabel: 'Authorized individual name',
      authorizedPersonPlaceholder: 'Full name of authorized signatory or driver',
    }
  }
  return {
    taxIdentifierLabel: 'Tax / VAT ID',
    taxIdentifierPlaceholder: 'Tax, VAT, or GST registration number',
    taxIdentifierHint: 'Optional. Used on tax invoices for corporate billing.',
    crCardTitle: 'CR / Company registration',
    crCardDescription:
      'Optional. Enter the company registration number and upload a copy now, or add it later on the customer profile.',
    crNumberLabel: 'Registration number',
    crNumberPlaceholder: 'Registration or CR number',
    authorizedCardTitle: 'Authorized individual ID',
    authorizedCardDescription:
      'Optional. Upload the ID, driving licence, or authorization letter of the authorized individual signing or collecting on behalf of the company.',
    authorizedPersonLabel: 'Authorized individual name',
    authorizedPersonPlaceholder: 'Full name of authorized signatory or driver',
  }
}

/**
 * Document types offered when adding identification.
 *
 * Country-neutral default list; see `getDocumentTypeOptions` for country-aware
 * ordering and labels.
 */
export const DOCUMENT_TYPE_OPTIONS = (
  [
    'passport',
    'national_id',
    'residence_permit',
    'driver_license',
    'international_driving_permit',
    'visa',
    'company_registration',
    'tax_id',
    'authorization_letter',
    'other',
  ] as const
).map((value) => ({ value, label: DOCUMENT_TYPE_LABELS[value] }))

export function isDriverLicence(type: CustomerDocumentType): boolean {
  return type === 'driver_license'
}

/**
 * Driver eligibility, as the Rentals module will need to ask it.
 *
 * "No licence recorded" is kept distinct from "expired": the first is a records
 * gap that staff can fix at the counter, the second is a person who must not be
 * handed keys. Neither is ever treated as valid.
 */
export type DriverEligibility = 'eligible' | 'expired' | 'no-licence' | 'expiry-unknown'

export const DRIVER_ELIGIBILITY_LABELS: Record<DriverEligibility, string> = {
  eligible: 'Can drive',
  expired: 'Licence expired',
  'no-licence': 'No licence on file',
  'expiry-unknown': 'Licence expiry unknown',
}

export interface DriverLicenceFacts {
  readonly hasLicence: boolean
  readonly expiresOn: string | null
}

/**
 * Decides whether a person may be an authorised driver.
 *
 * Takes the already-computed expiry state rather than a date, so this shares the
 * one compliance rule with Vehicles instead of re-deriving "expired" a second,
 * slightly different way.
 */
export function driverEligibility(
  facts: DriverLicenceFacts,
  expiryState: 'valid' | 'due-soon' | 'expired' | 'unrecorded',
): DriverEligibility {
  if (!facts.hasLicence) return 'no-licence'
  if (expiryState === 'expired') return 'expired'
  if (expiryState === 'unrecorded') return 'expiry-unknown'
  return 'eligible'
}
