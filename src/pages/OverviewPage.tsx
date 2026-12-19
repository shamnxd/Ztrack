import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileSignature,
  Info,
  Landmark,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  Wrench,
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
import { FinancingObligationsCard } from '@/features/financing/components/FinancingObligationsCard'
import { describe as describeNotification } from '@/features/notifications/domain'
import { useNotifications } from '@/features/notifications/queries'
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
  type SeriesGranularity,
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
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import type {
  FinancialSeriesRow,
  Organization,
  OrganizationOverviewRow,
  OverviewTaxSummaryRow,
} from '@/types/database'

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
export function OverviewPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  const organization = useOrganization()
  const canEditSettings = usePermission('organization.update')
  const canViewFinancing = usePermission('financing.view')
  const canViewRentals = usePermission('rentals.view')
  const canCreateRentals = usePermission('rentals.create')
  const canCreateVehicles = usePermission('vehicles.create')
  const canCreateExpenses = usePermission('expenses.create')
  const hasFinancing = usePlanFeature('financing')
  const hasExpenses = usePlanFeature('expenses')

  const [periodKey, setPeriodKey] = useState<PeriodKey>('this-month')
  const [showOperatingNote, setShowOperatingNote] = useState(false)
  const [now] = useState(() => new Date())

  const locale = activeLocale || organization.locale
  const timeZone = organization.time_zone

  const period = useMemo(() => resolvePeriod(periodKey, timeZone), [periodKey, timeZone])
  const dateRange = useMemo(() => periodToDateRange(period, timeZone), [period, timeZone])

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

  const periodLabel =
    periodKey === 'this-month'
      ? t('workspace.overview.periodThisMonth')
      : periodKey === 'last-month'
        ? t('workspace.overview.periodLastMonth')
        : periodKey === 'last-3-months'
          ? t('workspace.overview.periodLast3Months')
          : t('workspace.overview.periodThisYear')

  if (isMobileV2) {
    return (
      <MobileV2Overview
        organization={organization}
        overview={overview}
        isOverviewLoading={overviewQuery.isPending}
        taxSummary={overviewTaxQuery.data}
        series={seriesQuery.data ?? []}
        isSeriesLoading={seriesQuery.isPending}
        isSeriesError={seriesQuery.isError}
        seriesError={seriesQuery.error}
        onRetrySeries={() => void seriesQuery.refetch()}
        periodKey={periodKey}
        onPeriodChange={setPeriodKey}
        periodGranularity={period.granularity}
        periodLabel={periodLabel}
        currency={currency}
        locale={locale}
        timeZone={timeZone}
        isSetupComplete={isSetupComplete}
        canEditSettings={canEditSettings}
        canViewRentals={canViewRentals}
        canCreateRentals={canCreateRentals}
        canCreateExpenses={canCreateExpenses}
        hasExpenses={hasExpenses}
        now={now}
      />
    )
  }

  return (
    <div className="space-y-6">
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
                <ErrorState error={seriesQuery.error} onRetry={() => void seriesQuery.refetch()} />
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

            <FinancingObligationsCard locale={locale} enabled={canViewFinancing && hasFinancing} />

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
  )
}

interface MobileV2OverviewProps {
  organization: Organization
  overview: OrganizationOverviewRow | undefined
  isOverviewLoading: boolean
  taxSummary: readonly OverviewTaxSummaryRow[] | undefined
  series: readonly FinancialSeriesRow[]
  isSeriesLoading: boolean
  isSeriesError: boolean
  seriesError: unknown
  onRetrySeries: () => void
  periodKey: PeriodKey
  onPeriodChange: (next: PeriodKey) => void
  periodGranularity: SeriesGranularity
  periodLabel: string
  currency: string
  locale: string
  timeZone: string
  isSetupComplete: boolean
  canEditSettings: boolean
  canViewRentals: boolean
  canCreateRentals: boolean
  canCreateExpenses: boolean
  hasExpenses: boolean
  now: Date
}

function MobileV2Overview({
  organization,
  overview,
  isOverviewLoading,
  taxSummary,
  series,
  isSeriesLoading,
  isSeriesError,
  seriesError,
  onRetrySeries,
  periodKey,
  onPeriodChange,
  periodGranularity,
  periodLabel,
  currency,
  locale,
  timeZone,
  isSetupComplete,
  canEditSettings,
  canViewRentals,
  canCreateRentals,
  canCreateExpenses,
  hasExpenses,
  now,
}: MobileV2OverviewProps) {
  const { t } = useAppTranslation()
  const { openSearchSheet } = useMobileShellActions()
  const hasCompliance = usePlanFeature('compliance')
  const { data: organizationSettings } = useOrganizationSettings()
  const [showAllAttention, setShowAllAttention] = useState(false)
  const [showAllToday, setShowAllToday] = useState(false)

  const dayWindow = useMemo(() => {
    const start = startOfDayInTimeZone(now, timeZone)
    return {
      start: start.toISOString(),
      end: addDaysInTimeZone(start, timeZone, 1).toISOString(),
    }
  }, [now, timeZone])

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
  const notificationsQuery = useNotifications('all', 0)

  const money = (amountMinor: number) => formatMoney(amountMinor, currency, { locale })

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

  const todayMovements = useMemo(() => {
    const todayPickups = collectingTodayQuery.data?.rows ?? []
    const todayReturns = returningTodayQuery.data?.rows ?? []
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
    return list.sort((a, b) => new Date(a.atIso).getTime() - new Date(b.atIso).getTime())
  }, [collectingTodayQuery.data?.rows, returningTodayQuery.data?.rows])

  const rentalSummary = rentalSummaryQuery.data
  const overdueCount = rentalSummary?.overdue ?? 0
  const collectingTodayCount = rentalSummary?.collectingToday ?? 0
  const returningTodayCount = rentalSummary?.returningToday ?? 0
  const outstandingContractsCount = rentalSummary?.outstanding ?? 0
  const outstandingMinor = overview?.outstanding_minor ?? 0

  const attentionItems = useMemo(() => {
    const items: Array<{
      id: string
      to: string
      title: string
      subtitle: string
      tone: 'critical' | 'caution' | 'brand'
      badge?: string
      icon:
        'alert' | 'wallet' | 'compliance' | 'service' | 'financing' | 'bell' | 'pickup' | 'return'
    }> = []

    if (overdueCount > 0) {
      items.push({
        id: 'overdue',
        to: `${paths.rentals}?view=overdue`,
        title: `${overdueCount} overdue return${overdueCount === 1 ? '' : 's'}`,
        subtitle: t('workspace.overview.pastReturnTime'),
        tone: 'critical',
        badge: String(overdueCount),
        icon: 'alert',
      })
    }
    if (outstandingMinor > 0) {
      items.push({
        id: 'outstanding',
        to: paths.receivables,
        title: `${formatMoney(outstandingMinor, currency, { locale })} to collect`,
        subtitle:
          outstandingContractsCount > 0
            ? `${outstandingContractsCount} contract${outstandingContractsCount === 1 ? '' : 's'} due`
            : t('workspace.overview.owedAllContracts'),
        tone: 'caution',
        icon: 'wallet',
      })
    }
    if (complianceAlertsCount > 0) {
      items.push({
        id: 'compliance',
        to: paths.compliance,
        title: `${complianceAlertsCount} compliance doc${complianceAlertsCount === 1 ? '' : 's'}`,
        subtitle: 'Expired or expiring soon',
        tone: 'brand',
        badge: String(complianceAlertsCount),
        icon: 'compliance',
      })
    }
    if (collectingTodayCount > 0) {
      items.push({
        id: 'collecting',
        to: `${paths.rentals}?view=collecting`,
        title: `${collectingTodayCount} pickup${collectingTodayCount === 1 ? '' : 's'} today`,
        subtitle: 'Scheduled for handover',
        tone: 'brand',
        icon: 'pickup',
      })
    }
    if (returningTodayCount > 0) {
      items.push({
        id: 'returning',
        to: `${paths.rentals}?view=returning`,
        title: `${returningTodayCount} return${returningTodayCount === 1 ? '' : 's'} due today`,
        subtitle: 'Scheduled check-in today',
        tone: 'caution',
        icon: 'return',
      })
    }

    const rawNotifs = notificationsQuery.data ?? []
    for (const row of rawNotifs) {
      if (
        row.kind === 'rental_pickup_due' ||
        row.kind === 'rental_return_due' ||
        row.kind === 'rental_return_overdue' ||
        row.kind === 'rental_balance_outstanding' ||
        row.kind === 'vehicle_compliance_due' ||
        row.kind === 'vehicle_compliance_expired'
      ) {
        continue
      }
      const copy = describeNotification(row)
      items.push({
        id: row.fingerprint,
        to: row.action_path ?? paths.notifications,
        title: copy.title,
        subtitle: copy.detail ?? 'Action required',
        tone:
          row.severity === 'urgent'
            ? 'critical'
            : row.severity === 'attention'
              ? 'caution'
              : 'brand',
        icon:
          row.kind === 'vehicle_service_due' || row.kind === 'vehicle_service_overdue'
            ? 'service'
            : row.kind === 'financing_due' || row.kind === 'financing_overdue'
              ? 'financing'
              : 'bell',
      })
    }
    return items
  }, [
    overdueCount,
    outstandingMinor,
    outstandingContractsCount,
    complianceAlertsCount,
    collectingTodayCount,
    returningTodayCount,
    notificationsQuery.data,
    currency,
    locale,
    t,
  ])

  const visibleAttentionItems = showAllAttention ? attentionItems : attentionItems.slice(0, 2)
  const hiddenAttentionCount = Math.max(0, attentionItems.length - 2)

  const visibleTodayMovements = showAllToday ? todayMovements : todayMovements.slice(0, 2)
  const hiddenTodayCount = Math.max(0, todayMovements.length - 2)

  const fleetUtilPercent =
    overview && overview.fleet_total > 0
      ? Math.round((overview.fleet_rented / overview.fleet_total) * 100)
      : 0

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={openSearchSheet}
        className="bg-surface-inset flex h-10 w-full items-center gap-2 rounded-[11px] px-3 text-start transition-colors active:opacity-80"
      >
        <Search className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
        <span className="text-ink-subtle truncate text-[13px]">
          Search rentals, plates, customers
        </span>
      </button>

      {overview && !isSetupComplete ? (
        <Card className="rounded-[16px]">
          <SetupChecklist
            organization={organization}
            overview={overview}
            canEditSettings={canEditSettings}
          />
        </Card>
      ) : null}

      {attentionItems.length > 0 ? (
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-ink-subtle text-[11px] font-semibold tracking-[0.5px] uppercase">
              Needs attention
            </p>
            <Link to={paths.notifications} className="text-brand-800 text-[12px] font-medium">
              Alerts
            </Link>
          </div>
          <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
            {visibleAttentionItems.map((item) => {
              const iconEl =
                item.icon === 'alert' ? (
                  <AlertTriangle className="size-4" aria-hidden="true" />
                ) : item.icon === 'wallet' ? (
                  <Wallet className="size-4" aria-hidden="true" />
                ) : item.icon === 'compliance' ? (
                  <ShieldAlert className="size-4" aria-hidden="true" />
                ) : item.icon === 'service' ? (
                  <Wrench className="size-4" aria-hidden="true" />
                ) : item.icon === 'financing' ? (
                  <Landmark className="size-4" aria-hidden="true" />
                ) : item.icon === 'pickup' ? (
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                ) : item.icon === 'return' ? (
                  <ArrowDownLeft className="size-4" aria-hidden="true" />
                ) : (
                  <Bell className="size-4" aria-hidden="true" />
                )

              const boxCls =
                item.tone === 'critical'
                  ? 'bg-critical-50 text-critical-600'
                  : item.tone === 'caution'
                    ? 'bg-caution-50 text-caution-700'
                    : 'bg-brand-50 text-brand-800'

              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className="active:bg-surface-muted flex min-h-[46px] items-center gap-2.5 px-3.5 py-2.5 transition-colors"
                >
                  <div
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-[9px]',
                      boxCls,
                    )}
                  >
                    {iconEl}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      data-numeric=""
                      className="text-ink truncate text-[13px] leading-snug font-semibold tabular-nums"
                    >
                      {item.title}
                    </p>
                    <p
                      data-numeric=""
                      className="text-ink-muted mt-0.5 truncate text-[11.5px] leading-snug tabular-nums"
                    >
                      {item.subtitle}
                    </p>
                  </div>
                  {item.badge ? (
                    <span
                      data-numeric=""
                      className={cn(
                        'inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold tabular-nums',
                        item.tone === 'critical'
                          ? 'bg-critical-50 text-critical-700'
                          : item.tone === 'caution'
                            ? 'bg-caution-50 text-caution-700'
                            : 'bg-brand-50 text-brand-800',
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                  <ChevronRight className="text-ink-subtle size-3.5 shrink-0 rtl:rotate-180" />
                </Link>
              )
            })}

            {hiddenAttentionCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowAllAttention((v) => !v)}
                className="text-brand-800 active:bg-surface-muted flex h-9 w-full items-center justify-center gap-1 text-[12px] font-semibold tabular-nums"
              >
                <span>{showAllAttention ? 'Show less' : `More (+${hiddenAttentionCount})`}</span>
                {showAllAttention ? (
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {canViewRentals ? (
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-ink-subtle text-[11px] font-semibold tracking-[0.5px] uppercase">
              {t('workspace.overview.today')}
            </p>
            <Link to={paths.calendar} className="text-brand-800 text-[12px] font-medium">
              {t('nav.items.calendar')}
            </Link>
          </div>
          <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
            {collectingTodayQuery.isPending || returningTodayQuery.isPending ? (
              <div className="space-y-2.5 p-3.5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : todayMovements.length === 0 ? (
              <div className="flex items-center justify-between gap-2.5 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="text-ink text-[13px] font-semibold">No pickups or returns today</p>
                  <p className="text-ink-subtle text-[11.5px]">
                    Schedule a rental or open calendar
                  </p>
                </div>
                {canCreateRentals ? (
                  <Link
                    to={paths.rentalNew}
                    className="bg-brand-600 text-ink-on-brand inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-semibold"
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    {t('workspace.overview.newRental')}
                  </Link>
                ) : null}
              </div>
            ) : (
              <>
                {visibleTodayMovements.map((item) => {
                  const isPickup = item.kind === 'pickup'
                  const timeStr = formatTime(new Date(item.atIso), { locale, timeZone })
                  return (
                    <Link
                      key={`${item.kind}-${item.id}`}
                      to={rentalDetailPath(item.id)}
                      className="active:bg-surface-muted flex min-h-[46px] items-center gap-2.5 px-3.5 py-2.5 transition-colors"
                    >
                      <div
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-[9px]',
                          isPickup
                            ? 'bg-brand-50 text-brand-800'
                            : 'bg-caution-50 text-caution-700',
                        )}
                      >
                        {isPickup ? (
                          <ArrowUpRight className="size-4" aria-hidden="true" />
                        ) : (
                          <ArrowDownLeft className="size-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-ink truncate text-[13px] leading-snug font-semibold">
                          {item.customerName}
                        </p>
                        <p
                          data-numeric=""
                          className="text-ink-muted mt-0.5 truncate text-[11.5px] leading-snug tabular-nums"
                        >
                          {item.vehicleName} · {isPickup ? 'Pickup' : 'Return'} {timeStr}
                        </p>
                      </div>
                      {item.isOverdue ? (
                        <span className="bg-critical-50 text-critical-700 inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold">
                          <span className="bg-critical-600 size-1.5 rounded-full" />
                          {t('workspace.ui.statusOverdue', { defaultValue: 'Overdue' })}
                        </span>
                      ) : isPickup ? (
                        <span className="bg-positive-50 text-positive-700 inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold">
                          <span className="bg-positive-600 size-1.5 rounded-full" />
                          Ready
                        </span>
                      ) : (
                        <span className="bg-caution-50 text-caution-700 inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold">
                          <span className="bg-caution-600 size-1.5 rounded-full" />
                          Due today
                        </span>
                      )}
                      <ChevronRight className="text-ink-subtle size-3.5 shrink-0 rtl:rotate-180" />
                    </Link>
                  )
                })}

                {hiddenTodayCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllToday((v) => !v)}
                    className="text-brand-800 active:bg-surface-muted flex h-9 w-full items-center justify-center gap-1 text-[12px] font-semibold tabular-nums"
                  >
                    <span>{showAllToday ? 'Show less' : `More (+${hiddenTodayCount})`}</span>
                    {showAllToday ? (
                      <ChevronUp className="size-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </section>
      ) : null}

      <section className="space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <p className="text-ink-subtle text-[11px] font-semibold tracking-[0.5px] uppercase">
            {periodLabel}
          </p>
          <Link to={paths.reports} className="text-brand-800 text-[12px] font-medium">
            {t('nav.items.reports')}
          </Link>
        </div>
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          <div className="divide-line grid grid-cols-3 divide-x">
            <div className="min-w-0 px-3 py-2.5">
              <p className="text-ink-subtle text-[11.5px] font-medium">Received</p>
              {isOverviewLoading ? (
                <Skeleton className="mt-1 h-4 w-14" />
              ) : (
                <p
                  data-numeric=""
                  className="text-positive-700 mt-0.5 text-[13px] leading-snug font-semibold break-words tabular-nums"
                >
                  {money(overview?.revenue_minor ?? 0)}
                </p>
              )}
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <p className="text-ink-subtle text-[11.5px] font-medium">Spent</p>
              {isOverviewLoading ? (
                <Skeleton className="mt-1 h-4 w-14" />
              ) : (
                <p
                  data-numeric=""
                  className="text-ink mt-0.5 text-[13px] leading-snug font-semibold break-words tabular-nums"
                >
                  {money(overview?.expenses_minor ?? 0)}
                </p>
              )}
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <p className="text-ink-subtle text-[11.5px] font-medium">Result</p>
              {isOverviewLoading ? (
                <Skeleton className="mt-1 h-4 w-14" />
              ) : (
                <p
                  data-numeric=""
                  className={cn(
                    'mt-0.5 text-[13px] leading-snug font-semibold break-words tabular-nums',
                    (overview?.profit_minor ?? 0) >= 0 ? 'text-brand-800' : 'text-critical-600',
                  )}
                >
                  {money(overview?.profit_minor ?? 0)}
                </p>
              )}
            </div>
          </div>
          <Link
            to={paths.vehicles}
            className="active:bg-surface-muted flex items-center justify-between px-3.5 py-2.5 text-[11.5px]"
          >
            <span data-numeric="" className="text-ink-muted tabular-nums">
              {`${overview?.rentals_active ?? 0} active · ${overview?.fleet_available ?? 0} free · ${fleetUtilPercent}% out`}
            </span>
            <ChevronRight className="text-ink-subtle size-3.5 shrink-0 rtl:rotate-180" />
          </Link>
        </div>
      </section>

      <section className="space-y-1.5 pb-2">
        <div className="flex items-center justify-between px-1">
          <p className="text-ink-subtle text-[11px] font-semibold tracking-[0.5px] uppercase">
            Analytics
          </p>
          <Link to={paths.reports} className="text-brand-800 text-[12px] font-medium">
            {t('nav.items.reports')}
          </Link>
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          {PERIOD_OPTIONS.map((option) => {
            const active = periodKey === option.value
            const label =
              option.value === 'this-month'
                ? t('workspace.overview.periodThisMonth')
                : option.value === 'last-month'
                  ? t('workspace.overview.periodLastMonth')
                  : option.value === 'last-3-months'
                    ? t('workspace.overview.periodLast3Months')
                    : t('workspace.overview.periodThisYear')
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onPeriodChange(option.value)}
                className={cn(
                  'h-7 shrink-0 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors tabular-nums',
                  active
                    ? 'bg-brand-600 text-ink-on-brand border-transparent'
                    : 'border-line bg-surface text-ink-muted',
                )}
              >
                {label}
              </button>
            )
          })}
        </div>

        {overview && overview.excluded_currency_records > 0 ? (
          <Alert tone="caution" title={t('workspace.overview.otherCurrencyTitle')}>
            {t('workspace.overview.otherCurrencyBody', {
              count: overview.excluded_currency_records,
              currency,
            })}
          </Alert>
        ) : null}

        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          <div className="flex items-baseline justify-between gap-2 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-ink text-[13px] leading-snug font-semibold">
                {t('workspace.overview.revenueAndExpenses')}
              </p>
              <p className="text-ink-subtle text-[11.5px] leading-snug tabular-nums">
                {periodLabel} ·{' '}
                {periodGranularity === 'month'
                  ? t('workspace.overview.byMonth')
                  : t('workspace.overview.byDay')}
              </p>
            </div>
            <span className="text-ink-subtle shrink-0 text-[11.5px] font-medium">
              {t('workspace.overview.inCurrency', { currency })}
            </span>
          </div>

          <div className="px-3 py-2.5">
            {isSeriesError ? (
              <ErrorState error={seriesError} onRetry={onRetrySeries} />
            ) : (
              <RevenueExpensesChart
                series={series}
                currency={currency}
                locale={locale}
                timeZone={timeZone}
                granularity={periodGranularity}
                isLoading={isSeriesLoading}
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
          </div>

          {taxSummary?.[0] && taxSummary[0].output_tax_minor > 0 ? (
            <p
              data-numeric=""
              className="text-ink-subtle px-3.5 py-2.5 text-[11.5px] leading-snug tabular-nums"
            >
              {t('workspace.overview.operatingTaxNote', {
                tax: money(taxSummary[0].output_tax_minor),
                net: money(taxSummary[0].net_revenue_minor),
              })}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  )
}
