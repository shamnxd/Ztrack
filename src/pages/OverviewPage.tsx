import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  FileSignature,
  Info,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { useMobileShellActions } from '@/components/layout/mobile-shell-context'
import {
  Alert,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  Select,
  Skeleton,
} from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import { FinancingObligationsCard } from '@/features/financing/components/FinancingObligationsCard'
import {
  fetchFinancialSeries,
  fetchOverview,
  fetchOverviewTaxSummary,
} from '@/features/overview/api'
import { FleetStrip } from '@/features/overview/components/FleetStrip'
import { MetricTile } from '@/features/overview/components/MetricTile'
import { RevenueExpensesChart } from '@/features/overview/components/RevenueExpensesChart'
import { SetupChecklist } from '@/features/overview/components/SetupChecklist'
import { TodayOperations } from '@/features/overview/components/TodayOperations'
import {
  PERIOD_OPTIONS,
  type PeriodKey,
  isPeriodKey,
  periodToDateRange,
  resolvePeriod,
} from '@/features/overview/period'
import { deskViewFilter } from '@/features/rentals/api'
import { useRentalList, useRentalSummary } from '@/features/rentals/queries'
import { useAllVehicleDocuments } from '@/features/fleet-ops/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { DEFAULT_COMPLIANCE_LEAD_DAYS, evaluateCompliance } from '@/lib/compliance/expiry'
import { formatTime } from '@/lib/datetime/format'
import { addDaysInTimeZone, startOfDayInTimeZone } from '@/lib/datetime/timezone'
import { getCurrencyIconComponent } from '@/lib/money/currency-icon'
import { formatMoney } from '@/lib/money/money'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { queryKeys } from '@/lib/query/keys'
import { cn } from '@/lib/utils/cn'

/**
 * The agency dashboard.
 *
 * Every figure on this page comes from `organization_overview`, which runs under
 * the caller's own privileges. A new agency sees zeros because it has zero — no
 * sample fleet, no illustrative revenue.
 *
 * It is read top to bottom as two questions in order: what has to be dealt with
 * today, and how the period is going. The operational half is first because it
 * is the one with a deadline.
 */
function getTimeGreeting(hour: number, firstName: string | null) {
  const base = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return firstName ? `${base}, ${firstName}` : base
}

function extractFirstName(
  user: {
    email?: string | null
    user_metadata?: Record<string, unknown>
  } | null,
) {
  if (!user) return null
  const fullName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : typeof user.user_metadata?.name === 'string'
        ? user.user_metadata.name
        : ''
  const trimmed = fullName.trim()
  if (trimmed) {
    return trimmed.split(/\s+/)[0] ?? null
  }
  return null
}

export function OverviewPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const { user } = useAuth()
  const { openSearchSheet } = useMobileShellActions()
  const organization = useOrganization()
  const canEditSettings = usePermission('organization.update')
  const canViewFinancing = usePermission('financing.view')
  const canViewRentals = usePermission('rentals.view')
  const canCreateRentals = usePermission('rentals.create')
  const canCreateVehicles = usePermission('vehicles.create')
  const canCreateExpenses = usePermission('expenses.create')
  const hasCompliance = usePlanFeature('compliance')
  const hasFinancing = usePlanFeature('financing')
  const hasExpenses = usePlanFeature('expenses')
  const { data: organizationSettings } = useOrganizationSettings()
  const [periodKey, setPeriodKey] = useState<PeriodKey>('this-month')
  const [showOperatingNote, setShowOperatingNote] = useState(false)
  const [now] = useState(() => new Date())

  const locale = activeLocale || organization.locale
  const timeZone = organization.time_zone

  const period = useMemo(() => resolvePeriod(periodKey, timeZone), [periodKey, timeZone])
  const dateRange = useMemo(() => periodToDateRange(period, timeZone), [period, timeZone])
  const dayWindow = useMemo(() => {
    const start = startOfDayInTimeZone(now, timeZone)
    return {
      start: start.toISOString(),
      end: addDaysInTimeZone(start, timeZone, 1).toISOString(),
    }
  }, [now, timeZone])

  const overviewQuery = useQuery({
    queryKey: [
      ...queryKeys.overview(organization.id, period.from.toISOString(), period.to.toISOString()),
      organization.default_currency,
    ],
    queryFn: () => fetchOverview(organization.id, period.from, period.to),
    staleTime: 30_000,
  })

  const overviewTaxQuery = useQuery({
    queryKey: [
      ...queryKeys.overview(organization.id, period.from.toISOString(), period.to.toISOString()),
      'tax-summary',
      organization.default_currency,
    ],
    queryFn: () => fetchOverviewTaxSummary(organization.id, period.from, period.to),
    staleTime: 30_000,
  })

  const seriesQuery = useQuery({
    queryKey: [
      ...queryKeys.financialSeries(
        organization.id,
        dateRange.from,
        dateRange.to,
        period.granularity,
      ),
      organization.default_currency,
    ],
    queryFn: () =>
      fetchFinancialSeries(organization.id, dateRange.from, dateRange.to, period.granularity),
    staleTime: 30_000,
  })

  const rentalSummaryQuery = useRentalSummary(dayWindow.start, dayWindow.end)
  const collectingTodayQuery = useRentalList({
    ...deskViewFilter('collecting', dayWindow),
    sort: 'starting',
    page: 1,
  })
  const returningTodayQuery = useRentalList({
    ...deskViewFilter('returning', dayWindow),
    sort: 'returning',
    page: 1,
  })
  const complianceDocsQuery = useAllVehicleDocuments()

  const overview = overviewQuery.data
  const currency = overview?.currency ?? organization.default_currency
  const RevenueCurrencyIcon = useMemo(
    () => getCurrencyIconComponent(currency, locale),
    [currency, locale],
  )
  const money = (amountMinor: number) => formatMoney(amountMinor, currency, { locale })

  const isSetupComplete =
    overview !== undefined && overview.fleet_total > 0 && overview.rentals_total > 0
  const hasFleet = (overview?.fleet_total ?? 0) > 0
  const hasContracts = (overview?.rentals_total ?? 0) > 0

  const firstName = extractFirstName(user)
  const localHour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone,
    }).format(now),
  )
  const mobileDateLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).format(now)

  const complianceAlertsCount = useMemo(() => {
    if (!hasCompliance) return 0
    const leadDays =
      organizationSettings?.compliance_reminder_lead_days ?? DEFAULT_COMPLIANCE_LEAD_DAYS
    const docs = complianceDocsQuery.data ?? []
    let count = 0
    for (const doc of docs) {
      const check = evaluateCompliance(doc.expires_on, { timeZone, leadDays })
      if (check.state === 'expired' || check.state === 'due-soon') count += 1
    }
    return count
  }, [
    complianceDocsQuery.data,
    hasCompliance,
    organizationSettings?.compliance_reminder_lead_days,
    timeZone,
  ])

  const todayPickups = collectingTodayQuery.data?.rows ?? []
  const todayReturns = returningTodayQuery.data?.rows ?? []
  const todayMovements = useMemo(() => {
    const list: Array<{
      id: string
      kind: 'pickup' | 'return'
      customerName: string
      vehicleName: string
      atIso: string
      status: string
      isOverdue: boolean
    }> = []
    for (const row of todayPickups) {
      list.push({
        id: row.id,
        kind: 'pickup',
        customerName: row.customer_name,
        vehicleName: `${row.vehicle_make} ${row.vehicle_model}`.trim(),
        atIso: row.starts_at,
        status: row.status,
        isOverdue: row.is_overdue,
      })
    }
    for (const row of todayReturns) {
      list.push({
        id: row.id,
        kind: 'return',
        customerName: row.customer_name,
        vehicleName: `${row.vehicle_make} ${row.vehicle_model}`.trim(),
        atIso: row.ends_at,
        status: row.status,
        isOverdue: row.is_overdue,
      })
    }
    return list
      .sort((a, b) => new Date(a.atIso).getTime() - new Date(b.atIso).getTime())
      .slice(0, 6)
  }, [todayPickups, todayReturns])

  const rentalSummary = rentalSummaryQuery.data
  const overdueCount = rentalSummary?.overdue ?? 0
  const outstandingContractsCount = rentalSummary?.outstanding ?? 0
  const outstandingMinor = overview?.outstanding_minor ?? 0
  const hasNeedsAttention = overdueCount > 0 || outstandingMinor > 0 || complianceAlertsCount > 0

  const fleetUtilPercent =
    overview && overview.fleet_total > 0
      ? Math.round((overview.fleet_rented / overview.fleet_total) * 100)
      : 0

  if (overviewQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('workspace.overview.title')} />
        <Card>
          <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
        </Card>
      </div>
    )
  }

  return (
    <div>
      {/* Mobile v2 Home (01 · Home & 25 · Home · dark) */}
      <div className="space-y-5 lg:hidden">
        <div className="px-1">
          <p className="text-ink-subtle text-[13px] font-medium">{mobileDateLabel}</p>
          <h1 className="text-ink mt-0.5 text-[30px] leading-[1.15] font-bold tracking-[-0.025em]">
            {getTimeGreeting(Number.isNaN(localHour) ? 9 : localHour, firstName)}
          </h1>
        </div>

        <button
          type="button"
          onClick={openSearchSheet}
          className="bg-surface-inset flex h-11 w-full items-center gap-2 rounded-[12px] px-3 text-start transition-colors active:opacity-80"
        >
          <Search className="text-ink-subtle size-[18px] shrink-0" aria-hidden="true" />
          <span className="text-ink-subtle truncate text-[16px]">
            {t('workspace.overview.mobileSearchPlaceholder', {
              defaultValue: 'Search rentals, plates, customers',
            })}
          </span>
        </button>

        {overview && !isSetupComplete ? (
          <Card className="rounded-[18px]">
            <SetupChecklist
              organization={organization}
              overview={overview}
              canEditSettings={canEditSettings}
            />
          </Card>
        ) : null}

        {hasNeedsAttention ? (
          <section className="space-y-2">
            <p className="text-ink-subtle px-1 text-[13px] font-semibold tracking-[0.52px] uppercase">
              {t('workspace.overview.needsAttention', { defaultValue: 'Needs attention' })}
            </p>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
              {overdueCount > 0 ? (
                <Link
                  to={`${paths.rentals}?view=overdue`}
                  className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors"
                >
                  <div className="bg-critical-100 text-critical-600 dark:bg-critical-500/15 dark:text-critical-300 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                    <AlertTriangle className="size-[19px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[16px] leading-5 font-semibold">
                      {t('workspace.overview.overdueReturnsCount', {
                        count: overdueCount,
                        defaultValue: `${overdueCount} overdue return${overdueCount === 1 ? '' : 's'}`,
                      })}
                    </p>
                    <p className="text-ink-muted truncate text-[14px] leading-[18px]">
                      {t('workspace.overview.pastReturnTime')}
                    </p>
                  </div>
                  <span className="bg-critical-100 text-critical-700 dark:bg-critical-500/20 dark:text-critical-200 inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold">
                    <span className="bg-critical-600 size-1.5 rounded-full" />
                    {overdueCount}
                  </span>
                  <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                </Link>
              ) : null}

              {outstandingMinor > 0 ? (
                <Link
                  to={paths.receivables}
                  className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors"
                >
                  <div className="bg-caution-100 text-caution-700 dark:bg-caution-500/15 dark:text-caution-300 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                    <Wallet className="size-[19px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[16px] leading-5 font-semibold">
                      {money(outstandingMinor)}{' '}
                      {t('workspace.overview.toCollectLabel', { defaultValue: 'to collect' })}
                    </p>
                    <p className="text-ink-muted truncate text-[14px] leading-[18px]">
                      {outstandingContractsCount > 0
                        ? t('workspace.overview.contractsOwingCount', {
                            count: outstandingContractsCount,
                            defaultValue: `${outstandingContractsCount} contract${outstandingContractsCount === 1 ? '' : 's'} due`,
                          })
                        : t('workspace.overview.owedAllContracts')}
                    </p>
                  </div>
                  <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                </Link>
              ) : null}

              {complianceAlertsCount > 0 ? (
                <Link
                  to={paths.compliance}
                  className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors"
                >
                  <div className="bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                    <ShieldAlert className="size-[19px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[16px] leading-5 font-semibold">
                      {t('workspace.overview.complianceDocsAttention', {
                        count: complianceAlertsCount,
                        defaultValue: `${complianceAlertsCount} compliance doc${complianceAlertsCount === 1 ? '' : 's'}`,
                      })}
                    </p>
                    <p className="text-ink-muted truncate text-[14px] leading-[18px]">
                      {t('workspace.overview.expiredOrExpiring', {
                        defaultValue: 'Expired or expiring soon',
                      })}
                    </p>
                  </div>
                  <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}

        {canViewRentals ? (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <p className="text-ink-subtle text-[13px] font-semibold tracking-[0.52px] uppercase">
                {t('workspace.overview.today')}
              </p>
              <Link to={paths.calendar} className="text-brand-600 text-[15px] font-medium">
                {t('nav.calendar', { defaultValue: 'Calendar' })}
              </Link>
            </div>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
              {collectingTodayQuery.isPending || returningTodayQuery.isPending ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : todayMovements.length === 0 ? (
                <div className="flex items-center justify-between gap-3 px-4 py-4">
                  <div>
                    <p className="text-ink text-[15px] font-semibold">
                      {t('workspace.overview.noMovementsToday', {
                        defaultValue: 'No pickups or returns today',
                      })}
                    </p>
                    <p className="text-ink-subtle text-[13px]">
                      {t('workspace.overview.checkCalendarOrCreate', {
                        defaultValue: 'Schedule a rental or open calendar',
                      })}
                    </p>
                  </div>
                  {canCreateRentals ? (
                    <Link
                      to={paths.rentalNew}
                      className="bg-brand-600 inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold text-white"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      {t('workspace.overview.newRental')}
                    </Link>
                  ) : null}
                </div>
              ) : (
                todayMovements.map((item) => {
                  const isPickup = item.kind === 'pickup'
                  const timeStr = formatTime(new Date(item.atIso), { locale, timeZone })
                  return (
                    <Link
                      key={`${item.kind}-${item.id}`}
                      to={rentalDetailPath(item.id)}
                      className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors"
                    >
                      <div
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-[10px]',
                          isPickup
                            ? 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300'
                            : 'bg-caution-100 text-caution-700 dark:bg-caution-500/15 dark:text-caution-300',
                        )}
                      >
                        {isPickup ? (
                          <ArrowUpRight className="size-[18px]" aria-hidden="true" />
                        ) : (
                          <ArrowDownLeft className="size-[18px]" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-ink truncate text-[16px] leading-5 font-semibold">
                          {item.customerName}
                        </p>
                        <p className="text-ink-muted truncate text-[14px] leading-[18px]">
                          {item.vehicleName} · {isPickup ? 'Pickup' : 'Return'} {timeStr}
                        </p>
                      </div>
                      {item.isOverdue ? (
                        <span className="bg-critical-100 text-critical-700 dark:bg-critical-500/20 dark:text-critical-200 inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold">
                          <span className="bg-critical-600 size-1.5 rounded-full" />
                          {t('workspace.ui.statusOverdue', { defaultValue: 'Overdue' })}
                        </span>
                      ) : isPickup ? (
                        <span className="bg-success-100 text-success-700 dark:bg-success-500/20 dark:text-success-200 inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold">
                          <span className="bg-success-600 size-1.5 rounded-full" />
                          {t('workspace.overview.readyPill', { defaultValue: 'Ready' })}
                        </span>
                      ) : (
                        <span className="bg-caution-100 text-caution-700 dark:bg-caution-500/20 dark:text-caution-200 inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold">
                          <span className="bg-caution-600 size-1.5 rounded-full" />
                          {t('workspace.overview.dueTodayPill', { defaultValue: 'Due today' })}
                        </span>
                      )}
                      <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
                    </Link>
                  )
                })
              )}
            </div>
          </section>
        ) : null}

        <section className="space-y-2 pb-2">
          <div className="flex items-center justify-between px-1">
            <p className="text-ink-subtle text-[13px] font-semibold tracking-[0.52px] uppercase">
              {t('workspace.overview.thisMonthSoFar', { defaultValue: 'This month so far' })}
            </p>
            <Link to={paths.reports} className="text-brand-600 text-[15px] font-medium">
              {t('nav.reports', { defaultValue: 'Reports' })}
            </Link>
          </div>
          <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
            <div className="divide-line grid grid-cols-3 divide-x">
              <div className="p-3.5">
                <p className="text-ink-subtle text-[12px] font-medium">
                  {t('workspace.overview.receivedLabel', { defaultValue: 'Received' })}
                </p>
                {overviewQuery.isPending ? (
                  <Skeleton className="mt-1.5 h-5 w-16" />
                ) : (
                  <p
                    data-numeric=""
                    className="text-success-700 dark:text-success-400 mt-1 truncate text-[16px] font-bold"
                  >
                    {money(overview?.revenue_minor ?? 0)}
                  </p>
                )}
              </div>
              <div className="p-3.5">
                <p className="text-ink-subtle text-[12px] font-medium">
                  {t('workspace.overview.spentLabel', { defaultValue: 'Spent' })}
                </p>
                {overviewQuery.isPending ? (
                  <Skeleton className="mt-1.5 h-5 w-16" />
                ) : (
                  <p data-numeric="" className="text-ink mt-1 truncate text-[16px] font-bold">
                    {money(overview?.expenses_minor ?? 0)}
                  </p>
                )}
              </div>
              <div className="p-3.5">
                <p className="text-ink-subtle text-[12px] font-medium">
                  {t('workspace.overview.resultLabel', { defaultValue: 'Result' })}
                </p>
                {overviewQuery.isPending ? (
                  <Skeleton className="mt-1.5 h-5 w-16" />
                ) : (
                  <p
                    data-numeric=""
                    className={cn(
                      'mt-1 truncate text-[16px] font-bold',
                      (overview?.profit_minor ?? 0) >= 0 ? 'text-brand-600' : 'text-critical-600',
                    )}
                  >
                    {money(overview?.profit_minor ?? 0)}
                  </p>
                )}
              </div>
            </div>
            <Link
              to={paths.vehicles}
              className="active:bg-surface-muted flex items-center justify-between px-4 py-3 text-[13px]"
            >
              <span className="text-ink-muted">
                {t('workspace.overview.mobileFleetStrip', {
                  active: overview?.rentals_active ?? 0,
                  free: overview?.fleet_available ?? 0,
                  util: fleetUtilPercent,
                  defaultValue: `${overview?.rentals_active ?? 0} active · ${overview?.fleet_available ?? 0} free · ${fleetUtilPercent}% out`,
                })}
              </span>
              <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
            </Link>
          </div>
        </section>
      </div>

      {/* Desktop Overview */}
      <div className="hidden space-y-6 lg:block">
        <PageHeader
          title={t('workspace.overview.title')}
          description={t('workspace.overview.subtitle')}
          actions={
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <div className="min-w-0 flex-1 sm:w-44 sm:flex-none">
                <Select
                  aria-label={t('workspace.overview.reportingPeriod')}
                  options={PERIOD_OPTIONS.map((option) => ({
                    value: option.value,
                    label:
                      option.value === 'this-month'
                        ? t('workspace.overview.periodThisMonth')
                        : option.value === 'last-month'
                          ? t('workspace.overview.periodLastMonth')
                          : option.value === 'last-3-months'
                            ? t('workspace.overview.periodLast3Months')
                            : t('workspace.overview.periodThisYear'),
                  }))}
                  value={periodKey}
                  onChange={(event) => {
                    const next = event.target.value
                    if (isPeriodKey(next)) setPeriodKey(next)
                  }}
                />
              </div>
              {canCreateRentals ? (
                <ButtonLink
                  variant="primary"
                  leadingIcon={<Plus />}
                  to={paths.rentalNew}
                  className="shrink-0"
                >
                  {t('workspace.overview.newRental')}
                </ButtonLink>
              ) : null}
            </div>
          }
        />

        {overview && overview.excluded_currency_records > 0 ? (
          <Alert tone="caution" title={t('workspace.overview.otherCurrencyTitle')}>
            {t('workspace.overview.otherCurrencyBody', {
              count: overview.excluded_currency_records,
              currency,
            })}
          </Alert>
        ) : null}

        {/* First-run guidance, above everything else while it applies: for an
          agency that has not started trading, finishing setup *is* the thing
          that needs attention today. Retired the moment it is trading. */}
        {overview && !isSetupComplete ? (
          <Card>
            <SetupChecklist
              organization={organization}
              overview={overview}
              canEditSettings={canEditSettings}
            />
          </Card>
        ) : null}

        {/* What needs attention today */}
        {canViewRentals ? (
          <TodayOperations
            locale={locale}
            timeZone={timeZone}
            hasContracts={hasContracts}
            canCreateRentals={canCreateRentals}
          />
        ) : null}

        {/* Money.
         *
         * The third tile is deliberately not called profit. It is rental money
         * received less the costs somebody recorded, which is not the same thing:
         * financing, depreciation, salaries that were never entered and the
         * agency's own tax position are all outside it. Calling that "profit"
         * would be a figure an owner could take a decision on and be wrong. */}
        {(() => {
          const periodLabel =
            periodKey === 'this-month'
              ? t('workspace.overview.periodThisMonth')
              : periodKey === 'last-month'
                ? t('workspace.overview.periodLastMonth')
                : periodKey === 'last-3-months'
                  ? t('workspace.overview.periodLast3Months')
                  : t('workspace.overview.periodThisYear')

          return (
            <>
              <section aria-label={t('workspace.overview.revenue')} className="space-y-2">
                <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                  <MetricTile
                    label={t('workspace.overview.revenue')}
                    value={money(overview?.revenue_minor ?? 0)}
                    caption={t('workspace.overview.paymentsReceived', { period: periodLabel })}
                    icon={RevenueCurrencyIcon}
                    iconColor="#16a34a"
                    isHero
                    isLoading={overviewQuery.isPending}
                    emphasis="strong"
                  />
                  <MetricTile
                    label={t('workspace.overview.expenses')}
                    value={money(overview?.expenses_minor ?? 0)}
                    caption={t('workspace.overview.costsRecorded', { period: periodLabel })}
                    icon={ReceiptText}
                    iconColor="#f97316"
                    isLoading={overviewQuery.isPending}
                    emphasis="strong"
                  />
                  <MetricTile
                    label={t('workspace.overview.operatingResult')}
                    value={money(overview?.profit_minor ?? 0)}
                    caption={t('workspace.overview.revenueLessCosts')}
                    icon={TrendingUp}
                    iconColor="#0ea5e9"
                    isLoading={overviewQuery.isPending}
                    emphasis="strong"
                  />
                  <MetricTile
                    label={t('workspace.overview.outstanding')}
                    value={money(overview?.outstanding_minor ?? 0)}
                    caption={t('workspace.overview.owedAllContracts')}
                    icon={AlertCircle}
                    iconColor="#ef4444"
                    isLoading={overviewQuery.isPending}
                    emphasis="strong"
                  />
                </div>

                <div className="sm:hidden">
                  <button
                    type="button"
                    onClick={() => setShowOperatingNote((prev) => !prev)}
                    aria-expanded={showOperatingNote}
                    className="text-ink-muted hover:text-ink inline-flex min-h-11 items-center gap-1.5 text-xs font-medium"
                  >
                    <Info className="size-4 shrink-0" aria-hidden="true" />
                    <span>{t('workspace.overview.howOperatingCalculated')}</span>
                  </button>
                  {showOperatingNote ? (
                    <p className="text-ink-subtle mt-1 text-xs leading-5">
                      {t('workspace.overview.operatingNote')}
                      {overviewTaxQuery.data?.[0] && overviewTaxQuery.data[0].output_tax_minor > 0
                        ? t('workspace.overview.operatingTaxNote', {
                            tax: money(overviewTaxQuery.data[0].output_tax_minor),
                            net: money(overviewTaxQuery.data[0].net_revenue_minor),
                          })
                        : ''}
                    </p>
                  ) : null}
                </div>

                <p className="text-ink-subtle hidden text-[0.75rem] leading-4 sm:block">
                  {t('workspace.overview.operatingNote')}
                  {overviewTaxQuery.data?.[0] && overviewTaxQuery.data[0].output_tax_minor > 0
                    ? t('workspace.overview.operatingTaxNote', {
                        tax: money(overviewTaxQuery.data[0].output_tax_minor),
                        net: money(overviewTaxQuery.data[0].net_revenue_minor),
                      })
                    : ''}
                </p>
              </section>

              {/* Fleet + operations */}
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <Card className="flex flex-col">
                  <CardHeader
                    title={t('workspace.overview.fleetStatus')}
                    description={
                      overviewQuery.isPending
                        ? undefined
                        : t('workspace.overview.vehiclesInService', {
                            count: overview?.fleet_total ?? 0,
                          })
                    }
                    actions={
                      hasFleet ? (
                        <ButtonLink variant="secondary" size="sm" to={paths.vehicles}>
                          {t('workspace.overview.openFleet')}
                        </ButtonLink>
                      ) : null
                    }
                  />
                  <CardBody className="flex flex-1 flex-col justify-center py-5">
                    {overviewQuery.isPending ? (
                      <div className="space-y-3">
                        <Skeleton className="h-2.5 w-full" />
                        <Skeleton className="h-4 w-2/3" />
                      </div>
                    ) : (
                      <FleetStrip
                        available={overview?.fleet_available ?? 0}
                        rented={overview?.fleet_rented ?? 0}
                        reserved={overview?.fleet_reserved ?? 0}
                        maintenance={overview?.fleet_maintenance ?? 0}
                        unavailable={overview?.fleet_unavailable ?? 0}
                        emptyAction={
                          canCreateVehicles ? (
                            <ButtonLink variant="primary" size="sm" to={paths.vehicleNew}>
                              {t('workspace.overview.addVehicle')}
                            </ButtonLink>
                          ) : null
                        }
                      />
                    )}
                  </CardBody>
                </Card>

                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                  <MetricTile
                    label={t('workspace.overview.activeContracts')}
                    value={overview?.rentals_active ?? 0}
                    caption={t('workspace.overview.activeContractsCaption')}
                    icon={FileSignature}
                    iconColor="#6d4aff"
                    isLoading={overviewQuery.isPending}
                  />
                  <MetricTile
                    label={t('workspace.overview.upcomingPickups')}
                    value={overview?.rentals_upcoming ?? 0}
                    caption={t('workspace.overview.upcomingPickupsCaption')}
                    icon={CalendarClock}
                    iconColor="#f59e0b"
                    isLoading={overviewQuery.isPending}
                  />
                </div>
              </div>

              {/* Trend */}
              <Card>
                <CardHeader
                  title={t('workspace.overview.revenueAndExpenses')}
                  description={`${periodLabel} · ${
                    period.granularity === 'month'
                      ? t('workspace.overview.byMonth')
                      : t('workspace.overview.byDay')
                  }`}
                  actions={
                    <span className="text-ink-subtle text-[0.75rem]">
                      {t('workspace.overview.inCurrency', { currency })}
                    </span>
                  }
                />
                {seriesQuery.isError ? (
                  <ErrorState
                    error={seriesQuery.error}
                    onRetry={() => void seriesQuery.refetch()}
                  />
                ) : (
                  <RevenueExpensesChart
                    series={seriesQuery.data ?? []}
                    currency={currency}
                    locale={locale}
                    timeZone={timeZone}
                    granularity={period.granularity}
                    isLoading={seriesQuery.isPending}
                    emptyAction={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {canCreateRentals ? (
                          <ButtonLink variant="secondary" size="sm" to={paths.rentalNew}>
                            {t('workspace.overview.newRental')}
                          </ButtonLink>
                        ) : null}
                        {canCreateExpenses && hasExpenses ? (
                          <ButtonLink variant="secondary" size="sm" to={paths.expenseNew}>
                            {t('workspace.overview.recordCost')}
                          </ButtonLink>
                        ) : null}
                      </div>
                    }
                  />
                )}
              </Card>

              <FinancingObligationsCard
                locale={locale}
                enabled={canViewFinancing && hasFinancing}
              />

              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <MetricTile
                  label={t('workspace.overview.customersLabel')}
                  value={overview?.customers_total ?? 0}
                  caption={t('workspace.overview.onFile')}
                  icon={Users}
                  iconColor="#f43f5e"
                  isLoading={overviewQuery.isPending}
                />
                <MetricTile
                  label={t('workspace.overview.contractsLabel')}
                  value={overview?.rentals_total ?? 0}
                  caption={t('workspace.overview.allTime')}
                  icon={FileSignature}
                  iconColor="#4f46e5"
                  isLoading={overviewQuery.isPending}
                />
                <MetricTile
                  label={t('workspace.overview.completedLabel')}
                  value={overview?.rentals_completed_in_period ?? 0}
                  caption={periodLabel}
                  icon={CheckCircle2}
                  iconColor="#10b981"
                  isLoading={overviewQuery.isPending}
                />
                <MetricTile
                  label={t('workspace.overview.depositsHeld')}
                  value={money(overview?.deposits_held_minor ?? 0)}
                  caption={t('workspace.overview.depositsHeldCaption')}
                  icon={ShieldCheck}
                  iconColor="#0d9488"
                  isLoading={overviewQuery.isPending}
                />
              </div>
            </>
          )
        })()}
      </div>
    </div>
  )
}
