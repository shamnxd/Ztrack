import { useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  Banknote,
  CalendarClock,
  CarFront,
  CheckCircle2,
  FileSignature,
  Info,
  Plus,
  ReceiptText,
  ShieldCheck,
  TrendingUp,
  UserRound,
  Users,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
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
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { getCurrencyIconComponent } from '@/lib/money/currency-icon'
import { formatMoney } from '@/lib/money/money'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { queryKeys } from '@/lib/query/keys'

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
  const organization = useOrganization()
  const canEditSettings = usePermission('organization.update')
  const canViewFinancing = usePermission('financing.view')
  const canViewRentals = usePermission('rentals.view')
  const canCreateRentals = usePermission('rentals.create')
  const canCreateVehicles = usePermission('vehicles.create')
  const canCreateCustomers = usePermission('customers.create')
  const canCreateExpenses = usePermission('expenses.create')
  const hasFinancing = usePlanFeature('financing')
  const hasExpenses = usePlanFeature('expenses')
  const [periodKey, setPeriodKey] = useState<PeriodKey>('this-month')
  const [showOperatingNote, setShowOperatingNote] = useState(false)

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

            {(canCreateRentals ||
              canCreateVehicles ||
              canCreateCustomers ||
              (canCreateExpenses && hasExpenses)) &&
            isSetupComplete ? (
              <section
                aria-label={t('workspace.overview.quickActionsLabel')}
                className="flex flex-wrap items-center gap-2"
              >
                <span className="eyebrow w-full sm:me-1 sm:w-auto">
                  {t('workspace.overview.startSomething')}
                </span>
                {canCreateRentals ? (
                  <ButtonLink size="sm" leadingIcon={<Plus />} to={paths.rentalNew}>
                    {t('workspace.overview.newRental')}
                  </ButtonLink>
                ) : null}
                {canCreateCustomers ? (
                  <ButtonLink size="sm" leadingIcon={<UserRound />} to={paths.customerNew}>
                    {t('workspace.overview.addCustomer')}
                  </ButtonLink>
                ) : null}
                {canCreateVehicles ? (
                  <ButtonLink size="sm" leadingIcon={<CarFront />} to={paths.vehicleNew}>
                    {t('workspace.overview.addVehicle')}
                  </ButtonLink>
                ) : null}
                {canCreateExpenses && hasExpenses ? (
                  <ButtonLink size="sm" leadingIcon={<Banknote />} to={paths.expenseNew}>
                    {t('workspace.overview.recordCost')}
                  </ButtonLink>
                ) : null}
              </section>
            ) : null}
          </>
        )
      })()}
    </div>
  )
}
