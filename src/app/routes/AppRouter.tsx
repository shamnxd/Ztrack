import { Suspense, useEffect } from 'react'
import {
  Navigate,
  NavigationType,
  Route,
  BrowserRouter as Router,
  Routes,
  useLocation,
  useNavigationType,
  useSearchParams,
} from 'react-router-dom'

import { FullPageLoader } from '@/components/feedback/FullPageLoader'

import {
  RequireAnonymous,
  RequireAuth,
  RequireNoOrganization,
  RequireOrganization,
  RequirePermission,
  RequirePlanFeature,
  RequirePlanPending,
  RequirePlatformAdmin,
  WithWorkspace,
} from './guards'
import { lazyWithRetry } from './lazyWithRetry'
import { paths } from './paths'

/*
 * Routes are code-split along the boundary that matters: someone arriving at the
 * sign-in screen should not download the dashboard, its charts and its settings
 * forms before they can type a password. The shell and the authenticated pages
 * load once a session exists.
 */
const AppShell = lazyWithRetry(() =>
  import('@/components/layout/AppShell').then((module) => ({ default: module.AppShell })),
)
const OverviewPage = lazyWithRetry(() =>
  import('@/pages/OverviewPage').then((module) => ({ default: module.OverviewPage })),
)
const MorePage = lazyWithRetry(() =>
  import('@/pages/MorePage').then((module) => ({ default: module.MorePage })),
)
const SettingsPage = lazyWithRetry(() =>
  import('@/pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)
const NotFoundPage = lazyWithRetry(() =>
  import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)
const AdminShell = lazyWithRetry(() =>
  import('@/components/layout/AdminShell').then((module) => ({ default: module.AdminShell })),
)
const AdminDashboardPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminDashboardPage').then((module) => ({
    default: module.AdminDashboardPage,
  })),
)
const AdminAgenciesPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminAgenciesPage').then((module) => ({
    default: module.AdminAgenciesPage,
  })),
)
const AdminAgencyDetailPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminAgencyDetailPage').then((module) => ({
    default: module.AdminAgencyDetailPage,
  })),
)
const AdminPlansPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminPlansPage').then((module) => ({ default: module.AdminPlansPage })),
)
const AdminPaymentsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminPaymentsPage').then((module) => ({
    default: module.AdminPaymentsPage,
  })),
)
const AdminFinancePage = lazyWithRetry(() =>
  import('@/pages/admin/AdminFinancePage').then((module) => ({
    default: module.AdminFinancePage,
  })),
)
const AdminFinanceTransactionsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminFinanceTransactionsPage').then((module) => ({
    default: module.AdminFinanceTransactionsPage,
  })),
)
const AdminFinancePayablesPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminFinancePayablesPage').then((module) => ({
    default: module.AdminFinancePayablesPage,
  })),
)
const AdminFinanceReportsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminFinanceReportsPage').then((module) => ({
    default: module.AdminFinanceReportsPage,
  })),
)
const AdminFinanceAccountsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminFinanceAccountsPage').then((module) => ({
    default: module.AdminFinanceAccountsPage,
  })),
)
const AdminIntegrationsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminIntegrationsPage').then((module) => ({
    default: module.AdminIntegrationsPage,
  })),
)
const AdminDemoRequestsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminDemoRequestsPage').then((module) => ({
    default: module.AdminDemoRequestsPage,
  })),
)
const AdminTemporaryDemosPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminTemporaryDemosPage').then((module) => ({
    default: module.AdminTemporaryDemosPage,
  })),
)
const AdminSupportPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminSupportPage').then((module) => ({
    default: module.AdminSupportPage,
  })),
)
const AdminSettingsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminSettingsPage').then((module) => ({
    default: module.AdminSettingsPage,
  })),
)
const AdminAccountsPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminAccountsPage').then((module) => ({
    default: module.AdminAccountsPage,
  })),
)
const AdminLoginPage = lazyWithRetry(() =>
  import('@/pages/admin/AdminLoginPage').then((module) => ({ default: module.AdminLoginPage })),
)

const VehiclesPage = lazyWithRetry(() =>
  import('@/pages/vehicles/VehiclesPage').then((module) => ({ default: module.VehiclesPage })),
)
const VehicleNewPage = lazyWithRetry(() =>
  import('@/pages/vehicles/VehicleNewPage').then((module) => ({ default: module.VehicleNewPage })),
)
const VehicleEditPage = lazyWithRetry(() =>
  import('@/pages/vehicles/VehicleEditPage').then((module) => ({
    default: module.VehicleEditPage,
  })),
)
const VehicleDetailPage = lazyWithRetry(() =>
  import('@/pages/vehicles/VehicleDetailPage').then((module) => ({
    default: module.VehicleDetailPage,
  })),
)

const RentalsPage = lazyWithRetry(() =>
  import('@/pages/rentals/RentalsPage').then((module) => ({ default: module.RentalsPage })),
)
const AgreementsPage = lazyWithRetry(() =>
  import('@/pages/rentals/AgreementsPage').then((module) => ({ default: module.AgreementsPage })),
)
const RentalNewPage = lazyWithRetry(() =>
  import('@/pages/rentals/RentalNewPage').then((module) => ({ default: module.RentalNewPage })),
)
const RentalDetailPage = lazyWithRetry(() =>
  import('@/pages/rentals/RentalDetailPage').then((module) => ({
    default: module.RentalDetailPage,
  })),
)
const QuotationsPage = lazyWithRetry(() => import('@/pages/quotations/QuotationsPage'))
const QuotationFormPage = lazyWithRetry(() => import('@/pages/quotations/QuotationFormPage'))

const CalendarPage = lazyWithRetry(() =>
  import('@/pages/calendar/CalendarPage').then((module) => ({ default: module.CalendarPage })),
)

const ExpensesPage = lazyWithRetry(() =>
  import('@/pages/expenses/ExpensesPage').then((module) => ({ default: module.ExpensesPage })),
)
const ExpenseNewPage = lazyWithRetry(() =>
  import('@/pages/expenses/ExpenseNewPage').then((module) => ({ default: module.ExpenseNewPage })),
)
const ExpenseDetailPage = lazyWithRetry(() =>
  import('@/pages/expenses/ExpenseDetailPage').then((module) => ({
    default: module.ExpenseDetailPage,
  })),
)
const ReceivablesPage = lazyWithRetry(() =>
  import('@/pages/finance/ReceivablesPage').then((module) => ({
    default: module.ReceivablesPage,
  })),
)
const PayablesPage = lazyWithRetry(() =>
  import('@/pages/finance/PayablesPage').then((module) => ({ default: module.PayablesPage })),
)
const PayableFormPage = lazyWithRetry(() =>
  import('@/pages/finance/PayableFormPage').then((module) => ({
    default: module.PayableFormPage,
  })),
)
const DepositsPage = lazyWithRetry(() =>
  import('@/pages/finance/DepositsPage').then((module) => ({ default: module.DepositsPage })),
)
const InvoicesPage = lazyWithRetry(() =>
  import('@/pages/finance/InvoicesPage').then((module) => ({ default: module.InvoicesPage })),
)
const InvoiceFormPage = lazyWithRetry(() =>
  import('@/pages/finance/InvoiceFormPage').then((module) => ({
    default: module.InvoiceFormPage,
  })),
)
const ReceiptsPage = lazyWithRetry(() =>
  import('@/pages/finance/ReceiptsPage').then((module) => ({ default: module.ReceiptsPage })),
)
const ReceiptNewPage = lazyWithRetry(() =>
  import('@/pages/finance/ReceiptNewPage').then((module) => ({ default: module.ReceiptNewPage })),
)
const MaintenancePage = lazyWithRetry(() =>
  import('@/pages/fleet/MaintenancePage').then((module) => ({ default: module.MaintenancePage })),
)
const MaintenanceFormPage = lazyWithRetry(() =>
  import('@/pages/fleet/MaintenanceFormPage').then((module) => ({
    default: module.MaintenanceFormPage,
  })),
)
const CompliancePage = lazyWithRetry(() =>
  import('@/pages/fleet/CompliancePage').then((module) => ({ default: module.CompliancePage })),
)
const TollsFinesPage = lazyWithRetry(() =>
  import('@/pages/operations/TollsFinesPage').then((module) => ({
    default: module.TollsFinesPage,
  })),
)
const TollFineFormPage = lazyWithRetry(() =>
  import('@/pages/operations/TollFineFormPage').then((module) => ({
    default: module.TollFineFormPage,
  })),
)
const VehicleMovementsPage = lazyWithRetry(() =>
  import('@/pages/operations/VehicleMovementsPage').then((module) => ({
    default: module.VehicleMovementsPage,
  })),
)
const NonRevenueMovementFormPage = lazyWithRetry(() =>
  import('@/pages/operations/NonRevenueMovementFormPage').then((module) => ({
    default: module.NonRevenueMovementFormPage,
  })),
)

const FinancingPage = lazyWithRetry(() =>
  import('@/pages/financing/FinancingPage').then((module) => ({ default: module.FinancingPage })),
)
const FinancingNewPage = lazyWithRetry(() =>
  import('@/pages/financing/FinancingNewPage').then((module) => ({
    default: module.FinancingNewPage,
  })),
)
const FinancingDetailPage = lazyWithRetry(() =>
  import('@/pages/financing/FinancingDetailPage').then((module) => ({
    default: module.FinancingDetailPage,
  })),
)

const GpsTrackingPage = lazyWithRetry(() =>
  import('@/pages/gps/GpsTrackingPage').then((module) => ({ default: module.GpsTrackingPage })),
)

const ReportsPage = lazyWithRetry(() =>
  import('@/pages/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })),
)

const TeamPage = lazyWithRetry(() =>
  import('@/pages/team/TeamPage').then((module) => ({ default: module.TeamPage })),
)

const BillingPage = lazyWithRetry(() =>
  import('@/pages/billing/BillingPage').then((module) => ({ default: module.BillingPage })),
)
const SupportPage = lazyWithRetry(() =>
  import('@/pages/support/SupportPage').then((module) => ({ default: module.SupportPage })),
)
const NotificationsPage = lazyWithRetry(() =>
  import('@/pages/notifications/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
)

const CustomersPage = lazyWithRetry(() =>
  import('@/pages/customers/CustomersPage').then((module) => ({ default: module.CustomersPage })),
)
const DriversPage = lazyWithRetry(() =>
  import('@/pages/drivers/DriversPage').then((module) => ({ default: module.DriversPage })),
)
const DriverFormPage = lazyWithRetry(() =>
  import('@/pages/drivers/DriverFormPage').then((module) => ({
    default: module.DriverFormPage,
  })),
)
const CustomerNewPage = lazyWithRetry(() =>
  import('@/pages/customers/CustomerNewPage').then((module) => ({
    default: module.CustomerNewPage,
  })),
)
const CustomerEditPage = lazyWithRetry(() =>
  import('@/pages/customers/CustomerEditPage').then((module) => ({
    default: module.CustomerEditPage,
  })),
)
const CustomerDetailPage = lazyWithRetry(() =>
  import('@/pages/customers/CustomerDetailPage').then((module) => ({
    default: module.CustomerDetailPage,
  })),
)

const SignInPage = lazyWithRetry(() =>
  import('@/pages/auth/SignInPage').then((module) => ({ default: module.SignInPage })),
)
const SignUpPage = lazyWithRetry(() =>
  import('@/pages/auth/SignUpPage').then((module) => ({ default: module.SignUpPage })),
)
const ForgotPasswordPage = lazyWithRetry(() =>
  import('@/pages/auth/ForgotPasswordPage').then((module) => ({
    default: module.ForgotPasswordPage,
  })),
)
const ResetPasswordPage = lazyWithRetry(() =>
  import('@/pages/auth/ResetPasswordPage').then((module) => ({
    default: module.ResetPasswordPage,
  })),
)
const AuthCallbackPage = lazyWithRetry(() =>
  import('@/pages/auth/AuthCallbackPage').then((module) => ({ default: module.AuthCallbackPage })),
)
const ConfirmEmailPage = lazyWithRetry(() =>
  import('@/pages/auth/ConfirmEmailPage').then((module) => ({ default: module.ConfirmEmailPage })),
)
const AcceptInvitePage = lazyWithRetry(() =>
  import('@/pages/auth/AcceptInvitePage').then((module) => ({
    default: module.AcceptInvitePage,
  })),
)
const ContractSigningPage = lazyWithRetry(() =>
  import('@/pages/rentals/ContractSigningPage').then((module) => ({
    default: module.ContractSigningPage,
  })),
)
const CreateAgencyPage = lazyWithRetry(() =>
  import('@/pages/onboarding/CreateAgencyPage').then((module) => ({
    default: module.CreateAgencyPage,
  })),
)
const SelectPlanPage = lazyWithRetry(() =>
  import('@/pages/onboarding/SelectPlanPage').then((module) => ({
    default: module.SelectPlanPage,
  })),
)

/*
 * The public marketing homepage. Shown at `paths.overview` ('/') only to a
 * signed-out visitor — see the `publicHome` branch in `RequireAuth`. It is its
 * own lazy chunk so visiting `/` signed out never downloads the authenticated
 * shell, its feature modules, or anything Reports/GPS/Financing pull in.
 */
const MarketingHomePage = lazyWithRetry(() =>
  import('@/pages/marketing/MarketingHomePage').then((module) => ({
    default: module.MarketingHomePage,
  })),
)
const PricingPage = lazyWithRetry(() =>
  import('@/pages/marketing/PricingPage').then((module) => ({
    default: module.PricingPage,
  })),
)

/** Resets window scroll to top on new route transitions while preserving Back (`POP`) scroll. */
function ScrollManager() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()

  useEffect(() => {
    if (navigationType === NavigationType.Pop) return
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [pathname, navigationType])

  return null
}

export function AppRouter() {
  return (
    <Router>
      <ScrollManager />
      <Suspense fallback={<FullPageLoader />}>
        <Routes>
          {/* Unauthenticated */}
          <Route element={<RequireAnonymous />}>
            <Route path={paths.signIn} element={<SignInPage />} />
            <Route path={paths.signUp} element={<SignUpPage />} />
            <Route path={paths.forgotPassword} element={<ForgotPasswordPage />} />
          </Route>

          {/* Reachable in either state: these establish or complete a session. */}
          <Route path={paths.authCallback} element={<AuthCallbackPage />} />
          <Route path={paths.resetPassword} element={<ResetPasswordPage />} />
          <Route path={paths.confirmEmail} element={<ConfirmEmailPage />} />

          {/*
           * Invitation acceptance sits outside every guard, and has to.
           *
           * RequireAuth would bounce a signed-out invitee to the sign-in screen
           * and lose the fragment carrying their token on the way. RequireOrganization
           * would send an invited person with no membership yet to onboarding —
           * which is the exact accident this module exists to prevent: being made
           * to create an agency of your own before you are allowed to join one.
           * The page handles all three arrival states itself, and the token grants
           * nothing until the database has checked it.
           */}
          <Route path={paths.acceptInvite} element={<AcceptInvitePage />} />
          <Route path={paths.signContract} element={<ContractSigningPage />} />
          <Route path={paths.adminLogin} element={<AdminLoginPage />} />
          <Route path={paths.pricing} element={<PricingPage />} />

          {/* Authenticated — except `/`, which a signed-out visitor sees the
              public marketing page for instead of being sent to sign in. */}
          <Route element={<RequireAuth publicHome={<MarketingHomePage />} />}>
            {/* Agency sessions are redirected to their dashboard before this renders. */}
            <Route element={<RequirePlatformAdmin />}>
              <Route element={<AdminShell />}>
                <Route path={paths.admin} element={<AdminDashboardPage />} />
                <Route path={paths.adminAgencies} element={<AdminAgenciesPage />} />
                <Route path={paths.adminAgencyDetail} element={<AdminAgencyDetailPage />} />
                <Route path={paths.adminPlans} element={<AdminPlansPage />} />
                <Route path={paths.adminPayments} element={<AdminPaymentsPage />} />
                <Route path={paths.adminFinance} element={<AdminFinancePage />} />
                <Route
                  path={paths.adminFinanceTransactions}
                  element={<AdminFinanceTransactionsPage />}
                />
                <Route path={paths.adminFinancePayables} element={<AdminFinancePayablesPage />} />
                <Route path={paths.adminFinanceReports} element={<AdminFinanceReportsPage />} />
                <Route path={paths.adminFinanceAccounts} element={<AdminFinanceAccountsPage />} />
                <Route path={paths.adminIntegrations} element={<AdminIntegrationsPage />} />
                <Route path={paths.adminDemos} element={<AdminDemoRequestsPage />} />
                <Route path={paths.adminTempDemos} element={<AdminTemporaryDemosPage />} />
                <Route path={paths.adminSupport} element={<AdminSupportPage />} />
                <Route path={paths.adminAccounts} element={<AdminAccountsPage />} />
                <Route path={paths.adminSettings} element={<AdminSettingsPage />} />
              </Route>
            </Route>
            <Route element={<WithWorkspace />}>
              <Route element={<RequireNoOrganization />}>
                <Route path={paths.createAgency} element={<CreateAgencyPage />} />
              </Route>
              <Route element={<RequirePlanPending />}>
                <Route path={paths.selectPlan} element={<SelectPlanPage />} />
              </Route>

              <Route element={<RequireOrganization />}>
                <Route element={<AppShell />}>
                  <Route path={paths.overview} element={<OverviewPage />} />
                  <Route path={paths.more} element={<MorePage />} />
                  <Route path={paths.settings} element={<SettingsPage />} />

                  {/* Fleet. Creation is gated separately from viewing, so staff
                      can look up a vehicle without being offered Add. */}
                  <Route element={<RequirePermission permission="vehicles.view" />}>
                    <Route path={paths.vehicles} element={<VehiclesPage />} />
                    <Route path={paths.vehicleDetail} element={<VehicleDetailPage />} />
                    <Route path={paths.vehicleMovements} element={<VehicleMovementsPage />} />
                    <Route element={<RequirePermission permission="vehicles.create" />}>
                      <Route path={paths.vehicleNew} element={<VehicleNewPage />} />
                    </Route>
                    <Route element={<RequirePermission permission="vehicles.update" />}>
                      <Route path={paths.vehicleEdit} element={<VehicleEditPage />} />
                    </Route>
                    <Route element={<RequirePlanFeature feature="compliance" />}>
                      <Route path={paths.compliance} element={<CompliancePage />} />
                    </Route>
                  </Route>

                  <Route element={<RequirePlanFeature feature="maintenance" />}>
                    <Route element={<RequirePermission permission="maintenance.view" />}>
                      <Route path={paths.maintenance} element={<MaintenancePage />} />
                      <Route element={<RequirePermission permission="maintenance.create" />}>
                        <Route path={paths.maintenanceNew} element={<MaintenanceFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="maintenance.update" />}>
                        <Route path={paths.maintenanceEdit} element={<MaintenanceFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Tracking. Viewing sits with the manager, not the desk: a
                      vehicle's position during an active rental is a customer's
                      movements. Connecting a provider and assigning a device are
                      gated separately again, inside the page. */}
                  <Route element={<RequirePlanFeature feature="gps_tracking" />}>
                    <Route element={<RequirePermission permission="gps.view" />}>
                      <Route path={paths.gpsTracking} element={<GpsTrackingPage />} />
                    </Route>
                  </Route>

                  {/* Rentals. Viewing is gated separately from creating, so a
                      read-only role can look a contract up without being
                      offered New rental. */}
                  <Route element={<RequirePermission permission="rentals.view" />}>
                    <Route path={paths.rentals} element={<RentalsPage />} />
                    <Route path={paths.agreements} element={<AgreementsPage />} />
                    <Route path={paths.rentalDetail} element={<RentalDetailPage />} />
                    <Route element={<RequirePermission permission="rentals.create" />}>
                      <Route path={paths.rentalNew} element={<RentalNewPage />} />
                    </Route>

                    {/* The Calendar reads the same rentals under the same
                        permission: it is a view over the domain, not a second
                        way into it. */}
                    <Route element={<RequirePlanFeature feature="calendar" />}>
                      <Route path={paths.calendar} element={<CalendarPage />} />
                    </Route>
                    <Route element={<RequirePlanFeature feature="quotations" />}>
                      <Route path={paths.quotations} element={<QuotationsPage />} />
                      <Route element={<RequirePermission permission="rentals.create" />}>
                        <Route path={paths.quotationNew} element={<QuotationFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="rentals.update" />}>
                        <Route path={paths.quotationEdit} element={<QuotationFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Customers. Viewing is gated separately from creating, so
                      a read-only role can look somebody up without being
                      offered Add. */}
                  <Route element={<RequirePermission permission="customers.view" />}>
                    <Route path={paths.customers} element={<CustomersPage />} />
                    <Route path={paths.customerDetail} element={<CustomerDetailPage />} />
                    <Route element={<RequirePermission permission="customers.create" />}>
                      <Route path={paths.customerNew} element={<CustomerNewPage />} />
                    </Route>
                    <Route element={<RequirePermission permission="customers.update" />}>
                      <Route path={paths.customerEdit} element={<CustomerEditPage />} />
                    </Route>
                  </Route>

                  {/* Drivers. Company chauffeurs, freelance and fleet drivers. */}
                  <Route element={<RequirePlanFeature feature="drivers" />}>
                    <Route element={<RequirePermission permission="drivers.view" />}>
                      <Route path={paths.drivers} element={<DriversPage />} />
                      <Route element={<RequirePermission permission="drivers.create" />}>
                        <Route path={paths.driverNew} element={<DriverFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="drivers.update" />}>
                        <Route path={paths.driverEdit} element={<DriverFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Tolls & Traffic Fines. */}
                  <Route element={<RequirePlanFeature feature="tolls_and_fines" />}>
                    <Route element={<RequirePermission permission="tolls.view" />}>
                      <Route path={paths.tollsFines} element={<TollsFinesPage />} />
                      <Route element={<RequirePermission permission="tolls.create" />}>
                        <Route path={paths.tollsFinesNew} element={<TollFineFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="tolls.update" />}>
                        <Route path={paths.tollsFinesEdit} element={<TollFineFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Dispatch -> Non-revenue movements create/edit & legacy redirect. */}
                  <Route element={<RequirePlanFeature feature="non_revenue_movements" />}>
                    <Route element={<RequirePermission permission="movements.create" />}>
                      <Route
                        path={paths.vehicleMovementNew}
                        element={<NonRevenueMovementFormPage />}
                      />
                    </Route>
                    <Route element={<RequirePermission permission="movements.update" />}>
                      <Route
                        path={paths.vehicleMovementEdit}
                        element={<NonRevenueMovementFormPage />}
                      />
                    </Route>
                    <Route element={<RequirePermission permission="movements.view" />}>
                      <Route path={paths.movements} element={<LegacyMovementsRedirect />} />
                    </Route>
                  </Route>

                  {/* Finance Ledgers: AR, AP, Security Deposits, Invoices. */}
                  <Route element={<RequirePlanFeature feature="accounts_receivable" />}>
                    <Route element={<RequirePermission permission="payments.view" />}>
                      <Route path={paths.receivables} element={<ReceivablesPage />} />
                    </Route>
                  </Route>

                  <Route element={<RequirePlanFeature feature="accounts_payable" />}>
                    <Route element={<RequirePermission permission="payables.view" />}>
                      <Route path={paths.payables} element={<PayablesPage />} />
                      <Route element={<RequirePermission permission="payables.create" />}>
                        <Route path={paths.payableNew} element={<PayableFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="payables.update" />}>
                        <Route path={paths.payableEdit} element={<PayableFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  <Route element={<RequirePlanFeature feature="security_deposits" />}>
                    <Route element={<RequirePermission permission="payments.view" />}>
                      <Route path={paths.deposits} element={<DepositsPage />} />
                    </Route>
                  </Route>

                  <Route element={<RequirePlanFeature feature="invoices" />}>
                    <Route element={<RequirePermission permission="invoices.view" />}>
                      <Route path={paths.invoices} element={<InvoicesPage />} />
                      <Route element={<RequirePermission permission="invoices.create" />}>
                        <Route path={paths.invoiceNew} element={<InvoiceFormPage />} />
                      </Route>
                      <Route element={<RequirePermission permission="invoices.update" />}>
                        <Route path={paths.invoiceEdit} element={<InvoiceFormPage />} />
                      </Route>
                    </Route>
                  </Route>

                  <Route element={<RequirePlanFeature feature="finance_receipts" />}>
                    <Route element={<RequirePermission permission="payments.view" />}>
                      <Route path={paths.receipts} element={<ReceiptsPage />} />
                      <Route element={<RequirePermission permission="payments.create" />}>
                        <Route path={paths.receiptNew} element={<ReceiptNewPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Costs. Reading the ledger is what most of the desk needs;
                      recording one is a separate permission again. */}
                  <Route element={<RequirePlanFeature feature="expenses" />}>
                    <Route element={<RequirePermission permission="expenses.view" />}>
                      <Route path={paths.expenses} element={<ExpensesPage />} />
                      <Route path={paths.expenseDetail} element={<ExpenseDetailPage />} />
                      <Route element={<RequirePermission permission="expenses.create" />}>
                        <Route path={paths.expenseNew} element={<ExpenseNewPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Financing. Viewing is a manager's; recording an agreement
                      or a lender payment is an administrator's, because both
                      move a balance the agency owes. */}
                  <Route element={<RequirePlanFeature feature="financing" />}>
                    <Route element={<RequirePermission permission="financing.view" />}>
                      <Route path={paths.financing} element={<FinancingPage />} />
                      <Route path={paths.financingDetail} element={<FinancingDetailPage />} />
                      <Route element={<RequirePermission permission="financing.create" />}>
                        <Route path={paths.financingNew} element={<FinancingNewPage />} />
                      </Route>
                    </Route>
                  </Route>

                  {/* Reports. A manager's, like Financing and Tracking: it
                      combines financial, customer and location data, and the
                      front desk needs none of it. */}
                  <Route element={<RequirePlanFeature feature="reports" />}>
                    <Route element={<RequirePermission permission="reports.view" />}>
                      <Route path={paths.reports} element={<ReportsPage />} />
                    </Route>
                  </Route>

                  {/* Notifications. No permission of its own: the feed decides
                      per category what this member may be told, so the page is
                      safe for anybody with a membership and shows each person a
                      different list. */}
                  <Route path={paths.notifications} element={<NotificationsPage />} />

                  {/* Team. Every member may see who else is here; the actions
                      that change membership are gated inside the page and, far
                      more importantly, in the database. */}
                  <Route element={<RequirePermission permission="team.view" />}>
                    <Route path={paths.team} element={<TeamPage />} />
                  </Route>

                  {/* Billing. Owner-only, and the database says so too: an
                      administrator who types the URL is refused by
                      agency_plan_overview, not by a missing menu entry. */}
                  <Route element={<RequirePermission permission="billing.manage" />}>
                    <Route path={paths.billing} element={<BillingPage />} />
                  </Route>

                  {/* Help & support. Gated by the subscription plan's `support` feature toggle. */}
                  <Route element={<RequirePlanFeature feature="support" />}>
                    <Route path={paths.support} element={<SupportPage />} />
                  </Route>

                  {/*
                   * The catch-all lives inside the shell rather than at the top
                   * level, so an unknown path is still subject to RequireAuth:
                   * a signed-out visitor is sent to sign in, a signed-in one
                   * gets a not-found page with navigation still around them.
                   */}
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </Router>
  )
}

function LegacyMovementsRedirect() {
  const [searchParams] = useSearchParams()
  const next = new URLSearchParams(searchParams)
  if (!next.has('kind')) next.set('kind', 'non_revenue')
  return <Navigate to={`${paths.vehicleMovements}?${next.toString()}`} replace />
}
