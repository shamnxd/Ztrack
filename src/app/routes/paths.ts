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
  agreements: '/agreements',
  quotations: '/quotations',
  quotationNew: '/quotations/new',
  /** Edit route; build with `quotationEditPath(id)`. */
  quotationEdit: '/quotations/:quotationId/edit',
  rentalNew: '/rentals/new',
  /** Detail route; build with `rentalDetailPath(id)`. */
  rentalDetail: '/rentals/:rentalId',
  calendar: '/calendar',
  customers: '/customers',
  customerNew: '/customers/new',
  /** Detail route; build with `customerDetailPath(id)`. */
  customerDetail: '/customers/:customerId',
  /** Edit route; build with `customerEditPath(id)`. */
  customerEdit: '/customers/:customerId/edit',
  drivers: '/drivers',
  driverNew: '/drivers/new',
  /** Edit route; build with `driverEditPath(id)`. */
  driverEdit: '/drivers/:driverId/edit',
  tollsFines: '/tolls-fines',
  tollsFinesNew: '/tolls-fines/new',
  /** Edit route; build with `tollFineEditPath(id)`. */
  tollsFinesEdit: '/tolls-fines/:recordId/edit',
  vehicleMovements: '/vehicle-movements',
  vehicleMovementNew: '/vehicle-movements/new',
  /** Edit route; build with `vehicleMovementEditPath(id)`. */
  vehicleMovementEdit: '/vehicle-movements/:movementId/edit',
  movements: '/movements',

  vehicles: '/vehicles',
  vehicleNew: '/vehicles/new',
  /** Detail route; build with `vehicleDetailPath(id)`. */
  vehicleDetail: '/vehicles/:vehicleId',
  /** Edit route; build with `vehicleEditPath(id)`. */
  vehicleEdit: '/vehicles/:vehicleId/edit',
  maintenance: '/maintenance',
  maintenanceNew: '/maintenance/new',
  /** Edit route; build with `maintenanceEditPath(id)`. */
  maintenanceEdit: '/maintenance/:recordId/edit',
  compliance: '/compliance',
  gpsTracking: '/gps-tracking',

  expenses: '/expenses',
  expenseNew: '/expenses/new',
  /** Detail route; build with `expenseDetailPath(id)`. */
  expenseDetail: '/expenses/:expenseId',
  receivables: '/receivables',
  payables: '/payables',
  payableNew: '/payables/new',
  /** Edit route; build with `payableEditPath(id)`. */
  payableEdit: '/payables/:billId/edit',
  invoices: '/invoices',
  invoiceNew: '/invoices/new',
  /** Edit route; build with `invoiceEditPath(id)`. */
  invoiceEdit: '/invoices/:invoiceId/edit',
  receipts: '/receipts',
  receiptNew: '/receipts/new',
  deposits: '/deposits',
  financing: '/financing',
  financingNew: '/financing/new',
  /** Detail route; build with `financingDetailPath(id)`. */
  financingDetail: '/financing/:financingId',
  reports: '/reports',

  notifications: '/notifications',
  more: '/more',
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
  adminFinance: '/admin/finance',
  adminFinanceTransactions: '/admin/finance/transactions',
  adminFinancePayables: '/admin/finance/payables',
  adminFinanceReports: '/admin/finance/reports',
  adminFinanceAccounts: '/admin/finance/accounts',
  adminIntegrations: '/admin/integrations',
  adminDemos: '/admin/demos',
  adminTempDemos: '/admin/temp-demos',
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
  /** Public customer agreement signing page; carries a single-use token in `#token=`. */
  signContract: '/sign-contract',
  createAgency: '/welcome',
  selectPlan: '/select-plan',
} as const

export type AppPath = (typeof paths)[keyof typeof paths]

export function vehicleDetailPath(vehicleId: string): string {
  return `/vehicles/${vehicleId}`
}

export function vehicleEditPath(vehicleId: string): string {
  return `/vehicles/${vehicleId}/edit`
}

export function quotationEditPath(quotationId: string): string {
  return `/quotations/${quotationId}/edit`
}

export function customerDetailPath(customerId: string): string {
  return `/customers/${customerId}`
}

export function customerEditPath(customerId: string): string {
  return `/customers/${customerId}/edit`
}

export function driverEditPath(driverId: string): string {
  return `/drivers/${driverId}/edit`
}

export function maintenanceEditPath(recordId: string): string {
  return `/maintenance/${recordId}/edit`
}

export function tollFineEditPath(recordId: string): string {
  return `/tolls-fines/${recordId}/edit`
}

export function invoiceEditPath(invoiceId: string): string {
  return `/invoices/${invoiceId}/edit`
}

export function payableEditPath(billId: string): string {
  return `/payables/${billId}/edit`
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

export function vehicleMovementEditPath(movementId: string): string {
  return `/vehicle-movements/${movementId}/edit`
}
