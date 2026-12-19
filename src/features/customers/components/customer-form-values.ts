import type { CustomerFormInput, CustomerFormValues } from '../schemas'
import { emptyCustomerForm } from '../schemas'

/**
 * Merges legacy split first/last names into the single English name field when
 * editing under a Bilingual Arabic & English workspace.
 */
export function prepareCustomerFormDefaults(
  defaultValues: CustomerFormInput | undefined,
  bilingualNames: boolean,
): CustomerFormInput {
  const base = defaultValues ?? emptyCustomerForm()
  if (!bilingualNames) return base

  const combinedEnglish = [base.firstName, base.lastName]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ')

  return {
    ...base,
    firstName: combinedEnglish,
    lastName: '',
  }
}

export function normalizeCustomerFormSubmission(
  values: CustomerFormValues,
  bilingualNames: boolean,
): CustomerFormValues {
  const taxIdentifier = values.customerType === 'company' ? (values.taxIdentifier ?? null) : null
  if (!bilingualNames) {
    return { ...values, nameAr: null, taxIdentifier }
  }
  return {
    ...values,
    lastName: values.customerType === 'individual' ? null : values.lastName,
    nameAr: values.nameAr ?? null,
    taxIdentifier,
  }
}

/** Turns a stored customer back into form values. */
export function customerToFormInput(customer: {
  customer_type: 'individual' | 'company'
  first_name: string | null
  last_name: string | null
  company_name: string | null
  name_ar?: string | null
  tax_identifier?: string | null
  email: string | null
  phone: string | null
  secondary_phone: string | null
  date_of_birth: string | null
  nationality_country_code: string | null
  preferred_locale: string | null
  address_line1?: string | null
  address_line2?: string | null
  city: string | null
  region?: string | null
  postal_code?: string | null
  country_code: string | null
  notes?: string | null
}): CustomerFormInput {
  return {
    customerType: customer.customer_type,
    firstName: customer.first_name ?? '',
    lastName: customer.last_name ?? '',
    companyName: customer.company_name ?? '',
    nameAr: customer.name_ar ?? '',
    taxIdentifier: customer.tax_identifier ?? '',
    email: customer.email ?? '',
    phone: customer.phone ?? '',
    secondaryPhone: customer.secondary_phone ?? '',
    dateOfBirth: customer.date_of_birth ?? '',
    nationalityCountryCode: customer.nationality_country_code ?? '',
    preferredLocale: customer.preferred_locale ?? '',
    addressLine1: customer.address_line1 ?? '',
    addressLine2: customer.address_line2 ?? '',
    city: customer.city ?? '',
    region: customer.region ?? '',
    postalCode: customer.postal_code ?? '',
    countryCode: customer.country_code ?? '',
    notes: customer.notes ?? '',
  }
}
