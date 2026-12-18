import { paths } from './paths'

const ROUTE_PREFETCHERS: Partial<Record<string, () => Promise<unknown>>> = {
  [paths.overview]: () => import('@/pages/OverviewPage'),
  [paths.rentals]: () => import('@/pages/rentals/RentalsPage'),
  [paths.rentalNew]: () => import('@/pages/rentals/RentalNewPage'),
  [paths.agreements]: () => import('@/pages/rentals/AgreementsPage'),
  [paths.quotations]: () => import('@/pages/quotations/QuotationsPage'),
  [paths.quotationNew]: () => import('@/pages/quotations/QuotationFormPage'),
  [paths.calendar]: () => import('@/pages/calendar/CalendarPage'),
  [paths.customers]: () => import('@/pages/customers/CustomersPage'),
  [paths.drivers]: () => import('@/pages/drivers/DriversPage'),
  [paths.tollsFines]: () => import('@/pages/operations/TollsFinesPage'),
  [paths.movements]: () => import('@/pages/operations/VehicleMovementsPage'),
  [paths.vehicles]: () => import('@/pages/vehicles/VehiclesPage'),
  [paths.maintenance]: () => import('@/pages/fleet/MaintenancePage'),
  [paths.compliance]: () => import('@/pages/fleet/CompliancePage'),
  [paths.gpsTracking]: () => import('@/pages/gps/GpsTrackingPage'),
  [paths.expenses]: () => import('@/pages/expenses/ExpensesPage'),
  [paths.receivables]: () => import('@/pages/finance/ReceivablesPage'),
  [paths.payables]: () => import('@/pages/finance/PayablesPage'),
  [paths.invoices]: () => import('@/pages/finance/InvoicesPage'),
  [paths.receipts]: () => import('@/pages/finance/ReceiptsPage'),
  [paths.deposits]: () => import('@/pages/finance/DepositsPage'),
  [paths.financing]: () => import('@/pages/financing/FinancingPage'),
  [paths.reports]: () => import('@/pages/reports/ReportsPage'),
  [paths.notifications]: () => import('@/pages/notifications/NotificationsPage'),
  [paths.more]: () => import('@/pages/MorePage'),
  [paths.team]: () => import('@/pages/team/TeamPage'),
  [paths.billing]: () => import('@/pages/billing/BillingPage'),
  [paths.support]: () => import('@/pages/support/SupportPage'),
  [paths.settings]: () => import('@/pages/SettingsPage'),
  [paths.pricing]: () => import('@/pages/marketing/PricingPage'),
  [paths.signIn]: () => import('@/pages/auth/SignInPage'),
  [paths.signUp]: () => import('@/pages/auth/SignUpPage'),
}

const prefetched = new Set<string>()

/** Warms the lazy JavaScript chunk for a route once on hover, touch, or keyboard focus. */
export function prefetchRoute(rawPath: string): void {
  const path = rawPath.split('#')[0] || rawPath
  if (prefetched.has(path)) return
  const loader = ROUTE_PREFETCHERS[path]
  if (!loader) return
  prefetched.add(path)
  void loader().catch(() => {
    prefetched.delete(path)
  })
}
