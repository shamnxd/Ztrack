import type { CustomerFormInput } from '../schemas'

/** Turns a stored customer back into form values. */
export function customerToFormInput(customer: {
  customer_type: 'individual' | 'company'
  first_name: string | null
  last_name: string | null
  company_name: string | null
  name_ar?: string | null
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
