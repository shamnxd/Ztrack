/**
 * Every route in the product, in one place.
 *
 * Route strings are never written inline elsewhere — a renamed section should be
 * a one-line change here, not a search across the codebase.
 */
export const paths = {
  overview: '/',
  pricing: '/pricing',

  rentals: '/rentals',
  rentalNew: '/rentals/new',
  /** Detail route; build with `rentalDetailPath(id)`. */
  rentalDetail: '/rentals/:rentalId',
  calendar: '/calendar',
  customers: '/customers',
  customerNew: '/customers/new',
  /** Detail route; build with `customerDetailPath(id)`. */
  customerDetail: '/customers/:customerId',
  drivers: '/drivers',
  tollsFines: '/tolls-fines',

  vehicles: '/vehicles',
  vehicleNew: '/vehicles/new',
  /** Detail route; build with `vehicleDetail(id)`. */
  vehicleDetail: '/vehicles/:vehicleId',
  maintenance: '/maintenance',
  compliance: '/compliance',
  gpsTracking: '/gps-tracking',

  expenses: '/expenses',
  expenseNew: '/expenses/new',
  /** Detail route; build with `expenseDetailPath(id)`. */
  expenseDetail: '/expenses/:expenseId',
  receivables: '/receivables',
  payables: '/payables',
  invoices: '/invoices',
  deposits: '/deposits',
  financing: '/financing',
  financingNew: '/financing/new',
  /** Detail route; build with `financingDetailPath(id)`. */
  financingDetail: '/financing/:financingId',
  reports: '/reports',

  notifications: '/notifications',
  team: '/team',
  billing: '/billing',
  support: '/support',
  settings: '/settings',
  adminLogin: '/admin-login',
  /** Platform operator. Outside the agency shell. */
  admin: '/admin',
  adminAgencies: '/admin/agencies',
  /** Detail route; build with `adminAgencyDetailPath(id)`. */
  adminAgencyDetail: '/admin/agencies/:organizationId',
  adminPlans: '/admin/plans',
  adminPayments: '/admin/payments',
  adminIntegrations: '/admin/integrations',
  adminDemos: '/admin/demos',
  adminSupport: '/admin/support',
  adminAccounts: '/admin/accounts',
  adminSettings: '/admin/settings',

  signIn: '/sign-in',
  signUp: '/sign-up',
  forgotPassword: '/forgot-password',
  resetPassword: '/auth/reset-password',
  authCallback: '/auth/callback',
  confirmEmail: '/confirm-email',
  /** Carries its token in the URL fragment, never the query string. */
  acceptInvite: '/accept-invite',
  createAgency: '/welcome',
  selectPlan: '/select-plan',
} as const

export type AppPath = (typeof paths)[keyof typeof paths]

export function vehicleDetailPath(vehicleId: string): string {
  return `/vehicles/${vehicleId}`
}

export function customerDetailPath(customerId: string): string {
  return `/customers/${customerId}`
}

export function rentalDetailPath(rentalId: string): string {
  return `/rentals/${rentalId}`
}

export function expenseDetailPath(expenseId: string): string {
  return `/expenses/${expenseId}`
}

export function financingDetailPath(agreementId: string): string {
  return `/financing/${agreementId}`
}

export function adminAgencyDetailPath(organizationId: string): string {
  return `/admin/agencies/${organizationId}`
}
