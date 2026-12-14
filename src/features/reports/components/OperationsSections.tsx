import { Banknote, FileSignature, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import { customerDetailPath } from '@/app/routes/paths'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Select,
} from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import type {
  ReportCustomerBalanceRow,
  ReportCustomerCohortRow,
  ReportCustomerRevenueRow,
  ReportExpenseDimension,
  ReportExpenseRow,
  ReportRentalOperationsRow,
  ReportRentalValueRow,
} from '@/types/database'

import { formatBps, formatCount, formatDays, formatShare, shareOfTotal } from '../domain'

import { RankedBars } from './RankedBars'
import { ReportMetric } from './ReportMetric'

// =============================================================================
// Rentals
// =============================================================================

/**
 * Rental operations.
 *
 * Every count here is filtered by ITS OWN date, and the captions say which,
 * because these numbers look comparable and are not. "Bookings created" is data
 * entry; "hires started" is operations; "completed" is settlement. A report that
 * filtered all three by `created_at` would produce three plausible figures that
 * answer the same question badly.
 */
export function RentalsSection({
  operations,
  values,
  currency,
  locale,
  isLoading,
}: {
  operations: ReportRentalOperationsRow | null
  values: readonly ReportRentalValueRow[]
  currency: string | null
  locale: string
  isLoading: boolean
}) {
  const { t } = useAppTranslation()
  const scoped = currency ? values.find((row) => row.currency === currency) : undefined

  if (!isLoading && !operations) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={FileSignature}
            title={t('workspace.extra.reportsDeep.noRentalActivityTitle')}
            description={t('workspace.extra.reportsDeep.noRentalActivityDesc')}
          />
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.reportsDeep.hiresStartedLabel')}
          value={formatCount(operations?.started, locale)}
          caption={t('workspace.extra.reportsDeep.hiresStartedCaption')}
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.hiresCompletedLabel')}
          value={formatCount(operations?.completed, locale)}
          caption={t('workspace.extra.reportsDeep.hiresCompletedCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.averageHireLengthLabel')}
          value={
            operations?.avg_billable_days === null || operations?.avg_billable_days === undefined
              ? '—'
              : t('workspace.extra.reportsDeep.daysValue', {
                  count: formatDays(Number(operations.avg_billable_days), locale),
                })
          }
          caption={t('workspace.extra.reportsDeep.avgHireLengthCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.averageHireValueLabel')}
          value={
            // A truthiness test would print an unknown for a courtesy hire that
            // was genuinely worth nothing.
            scoped?.avg_completed_value_minor != null && currency
              ? formatMoney(scoped.avg_completed_value_minor, currency, { locale })
              : '—'
          }
          caption={t('workspace.extra.reportsDeep.avgHireValueCaption')}
          isLoading={isLoading}
        />
      </div>

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.lifecycleTitle')}
            description={t('workspace.extra.reportsDeep.lifecycleDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.bookingsCreatedLabel')}
                value={formatCount(operations?.created, locale)}
                hint={t('workspace.extra.reportsDeep.bookingsCreatedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.bookingsConfirmedLabel')}
                value={formatCount(operations?.confirmed, locale)}
                hint={t('workspace.extra.reportsDeep.bookingsConfirmedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.vehiclesCollectedLabel')}
                value={formatCount(operations?.picked_up, locale)}
                hint={t('workspace.extra.reportsDeep.vehiclesCollectedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.vehiclesReturnedLabel')}
                value={formatCount(operations?.returned, locale)}
                hint={t('workspace.extra.reportsDeep.vehiclesReturnedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.returnedLateLabel')}
                value={formatCount(operations?.returned_late, locale)}
                hint={t('workspace.extra.reportsDeep.returnedLateHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.cancellationsLabel')}
                value={formatCount(operations?.cancelled, locale)}
                hint={t('workspace.extra.reportsDeep.cancellationsHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.cancellationRateLabel')}
                value={formatBps(operations?.cancellation_bps, locale)}
                hint={t('workspace.extra.reportsDeep.cancellationRateHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.extensionsRecordedLabel')}
                value={formatCount(operations?.extensions, locale)}
                hint={t('workspace.extra.reportsDeep.extensionsRecordedHint')}
              />
            </dl>
          </CardBody>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.rightNowTitle')}
            description={t('workspace.extra.reportsDeep.rightNowDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.outWithCustomersLabel')}
                value={formatCount(operations?.active_now, locale)}
                hint={t('workspace.extra.reportsDeep.outWithCustomersHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.reservedLabel')}
                value={formatCount(operations?.reserved_now, locale)}
                hint={t('workspace.extra.reportsDeep.reservedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.averageTimeOutLabel')}
                value={
                  operations?.avg_actual_hours === null ||
                  operations?.avg_actual_hours === undefined
                    ? '—'
                    : t('workspace.extra.reportsDeep.daysValue', {
                        count: formatDays(Number(operations.avg_actual_hours) / 24, locale),
                      })
                }
                hint={t('workspace.extra.reportsDeep.averageTimeOutHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.contractedValueCompletedLabel')}
                value={
                  scoped && currency
                    ? formatMoney(scoped.completed_total_minor, currency, { locale })
                    : '—'
                }
                hint={t('workspace.extra.reportsDeep.contractedValueCompletedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.rentalCashReceivedLabel')}
                value={
                  scoped && currency ? formatMoney(scoped.revenue_minor, currency, { locale }) : '—'
                }
                hint={t('workspace.extra.reportsDeep.rentalCashReceivedHint')}
              />
            </dl>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

// =============================================================================
// Customers
// =============================================================================

/**
 * Who rents, and who owes.
 *
 * A "first-time renter" is somebody whose first hire that actually happened
 * falls inside the window — not somebody whose customer record was created in
 * it. A record entered last March and first hired today is a new renter today,
 * and the two questions have different answers on any real dataset.
 *
 * Nothing here is called lifetime value. What is shown is rental cash received
 * in the selected period, in one currency, which is what was measured.
 */
export function CustomersSection({
  cohorts,
  revenue,
  balances,
  balancesPage,
  balancesPageCount,
  onBalancesPage,
  currency,
  locale,
  canOpenCustomers,
  isLoading,
}: {
  cohorts: ReportCustomerCohortRow | null
  revenue: readonly ReportCustomerRevenueRow[]
  balances: readonly ReportCustomerBalanceRow[]
  balancesPage: number
  balancesPageCount: number
  onBalancesPage: (page: number) => void
  currency: string | null
  locale: string
  canOpenCustomers: boolean
  isLoading: boolean
}) {
  const { t } = useAppTranslation()
  const scopedRevenue = currency ? revenue.filter((row) => row.currency === currency) : revenue
  const scopedBalances = currency ? balances.filter((row) => row.currency === currency) : balances

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.reportsDeep.customersRentedLabel')}
          value={formatCount(cohorts?.renters_in_period, locale)}
          caption={t('workspace.extra.reportsDeep.customersRentedCaption')}
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.firstTimeRentersLabel')}
          value={formatCount(cohorts?.first_time_renters, locale)}
          caption={t('workspace.extra.reportsDeep.firstTimeRentersCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.returningRentersLabel')}
          value={formatCount(cohorts?.returning_renters, locale)}
          caption={t('workspace.extra.reportsDeep.returningRentersCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.repeatRateLabel')}
          value={formatBps(cohorts?.repeat_rate_bps, locale)}
          caption={t('workspace.extra.reportsDeep.repeatRateCaption')}
          isLoading={isLoading}
        />
      </div>

      {cohorts && cohorts.renters_in_period > 0 && cohorts.returning_renters === 0 ? (
        <Alert tone="info">{t('workspace.extra.reportsDeep.noReturningRentersNotice')}</Alert>
      ) : null}

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.rentalCashByCustomerTitle')}
            description={
              currency
                ? t('workspace.extra.reportsDeep.receivedInCurrencyDesc', { currency })
                : t('workspace.extra.reportsDeep.receivedInPeriodDesc')
            }
          />
          <CardBody className="p-0">
            <RankedBars
              isLoading={isLoading}
              emptyLabel={t('workspace.extra.reportsDeep.noRentalPaymentsEmpty')}
              items={scopedRevenue.map((row) => ({
                id: row.customer_id,
                label: row.display_name,
                value: row.revenue_minor,
                display: formatMoney(row.revenue_minor, row.currency, { locale }),
                caption: `${row.rental_count} ${
                  row.rental_count === 1
                    ? t('workspace.extra.reportsDeep.hireWordSingle')
                    : t('workspace.extra.reportsDeep.hireWordPlural')
                }`,
                badge:
                  row.customer_type === 'company' ? (
                    <Badge tone="neutral">{t('workspace.extra.reportsDeep.companyBadge')}</Badge>
                  ) : undefined,
              }))}
            />
          </CardBody>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.outstandingBalancesTitle')}
            description={t('workspace.extra.reportsDeep.outstandingBalancesDesc')}
          />
          <CardBody className="p-0">
            {scopedBalances.length === 0 ? (
              <EmptyState
                icon={Users}
                size="sm"
                title={t('workspace.extra.reportsDeep.nothingOutstandingTitle')}
                description={t('workspace.extra.reportsDeep.nothingOutstandingDesc')}
              />
            ) : (
              <ul className="divide-line divide-y">
                {scopedBalances.map((row) => (
                  <li
                    key={`${row.customer_id}-${row.currency}`}
                    className="flex items-baseline justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      {canOpenCustomers ? (
                        <Link
                          to={customerDetailPath(row.customer_id)}
                          // `block`, because `truncate`'s overflow:hidden does
                          // not apply to an inline box — an anchor holding one
                          // long unbroken name would otherwise set the card's
                          // minimum width and push the page sideways.
                          className="text-brand-700 block truncate text-[0.8125rem] font-medium hover:underline"
                        >
                          {row.display_name}
                        </Link>
                      ) : (
                        <span className="truncate text-[0.8125rem] font-medium">
                          {row.display_name}
                        </span>
                      )}
                      <p className="text-ink-subtle truncate text-[0.75rem]">
                        {row.rental_count}{' '}
                        {row.rental_count === 1
                          ? t('workspace.extra.reportsDeep.contractWordSingle')
                          : t('workspace.extra.reportsDeep.contractWordPlural')}
                        {row.deposits_held_minor > 0
                          ? t('workspace.extra.reportsDeep.depositHeldInline', {
                              amount: formatMoney(row.deposits_held_minor, row.currency, {
                                locale,
                              }),
                            })
                          : ''}
                      </p>
                    </div>
                    <span data-numeric="" className="shrink-0 text-[0.8125rem] font-medium">
                      {formatMoney(row.outstanding_minor, row.currency, { locale })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
          {balancesPageCount > 1 ? (
            <div className="border-line text-ink-muted flex items-center justify-between gap-2 border-t px-4 py-2.5 text-[0.75rem]">
              <span>
                {t('workspace.extra.reportsDeep.pageXOfY', {
                  page: balancesPage,
                  total: balancesPageCount,
                })}
              </span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={balancesPage <= 1}
                  onClick={() => onBalancesPage(balancesPage - 1)}
                >
                  {t('workspace.extra.reportsDeep.previousBtn')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={balancesPage >= balancesPageCount}
                  onClick={() => onBalancesPage(balancesPage + 1)}
                >
                  {t('workspace.extra.reportsDeep.nextBtn')}
                </Button>
              </span>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  )
}

// =============================================================================
// Costs
// =============================================================================

/**
 * Where the money goes.
 *
 * Grouped by identity rather than by label, so a supplier renamed last week and
 * two suppliers that happen to share a name both behave correctly. Archived
 * categories and suppliers stay in: the money they account for was really spent,
 * and archiving only removes them from the pickers.
 *
 * Voided costs appear nowhere, and rows the Financing module owns are excluded —
 * counting a loan instalment as an operating cost would count the same money
 * twice against the same fleet.
 */
export function CostsSection({
  rows,
  dimension,
  onDimensionChange,
  currency,
  locale,
  isLoading,
}: {
  rows: readonly ReportExpenseRow[]
  dimension: ReportExpenseDimension
  onDimensionChange: (dimension: ReportExpenseDimension) => void
  currency: string | null
  locale: string
  isLoading: boolean
}) {
  const { t } = useAppTranslation()
  const dimensions: readonly { value: ReportExpenseDimension; label: string }[] = [
    { value: 'category', label: t('workspace.extra.reportsDeep.dimByCategory') },
    { value: 'vendor', label: t('workspace.extra.reportsDeep.dimBySupplier') },
    { value: 'allocation', label: t('workspace.extra.reportsDeep.dimByAllocation') },
  ]
  const scoped = currency ? rows.filter((row) => row.currency === currency) : rows
  const total = scoped.reduce((sum, row) => sum + Number(row.gross_minor), 0)
  const count = scoped.reduce((sum, row) => sum + Number(row.expense_count), 0)
  const tax = scoped.reduce((sum, row) => sum + Number(row.tax_minor), 0)

  if (!isLoading && rows.length === 0) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={Banknote}
            title={t('workspace.extra.reportsDeep.noCostsPeriodTitle')}
            description={t('workspace.extra.reportsDeep.noCostsPeriodDesc')}
          />
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.reportsDeep.totalRecordedLabel')}
          value={currency ? formatMoney(total, currency, { locale }) : '—'}
          caption={t('workspace.extra.reportsDeep.totalRecordedCaption')}
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.taxWithinItLabel')}
          value={currency ? formatMoney(tax, currency, { locale }) : '—'}
          caption={t('workspace.extra.reportsDeep.taxWithinItCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.costsRecordedLabel')}
          value={formatCount(count, locale)}
          caption={t('workspace.extra.reportsDeep.costsRecordedCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.averageCostLabel')}
          value={
            count > 0 && currency
              ? formatMoney(Math.round(total / count), currency, { locale })
              : '—'
          }
          caption={t('workspace.extra.reportsDeep.averageCostCaption')}
          isLoading={isLoading}
        />
      </div>

      <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title={t('workspace.extra.reportsDeep.spendingBreakdownTitle')}
          description={t('workspace.extra.reportsDeep.spendingBreakdownDesc')}
          actions={
            <Select
              aria-label={t('workspace.extra.reportsDeep.groupCostsByAria')}
              className="w-full sm:w-44"
              value={dimension}
              onChange={(event) => onDimensionChange(event.target.value as ReportExpenseDimension)}
              options={dimensions.map((option) => ({ ...option }))}
            />
          }
        />
        <CardBody className="p-0">
          <RankedBars
            isLoading={isLoading}
            total={total}
            emptyLabel={t('workspace.extra.reportsDeep.noCostsPeriodShort')}
            items={[...scoped]
              .sort((a, b) => Number(b.gross_minor) - Number(a.gross_minor))
              .map((row) => ({
                id: `${row.dimension_id ?? row.dimension_key ?? row.dimension_label}-${row.currency}`,
                label: row.dimension_label,
                value: Number(row.gross_minor),
                display: formatMoney(row.gross_minor, row.currency, { locale }),
                caption: t('workspace.extra.reportsDeep.costShareCaption', {
                  count: row.expense_count,
                  unit:
                    row.expense_count === 1
                      ? t('workspace.extra.reportsDeep.costWordSingle')
                      : t('workspace.extra.reportsDeep.costWordPlural'),
                  share: formatShare(shareOfTotal(Number(row.gross_minor), total), locale),
                }),
                badge: row.dimension_archived ? (
                  <Badge tone="neutral" title={t('workspace.extra.reportsDeep.archivedCostTitle')}>
                    {t('workspace.extra.reportsDeep.archivedBadge')}
                  </Badge>
                ) : undefined,
              }))}
          />
        </CardBody>
      </Card>
    </div>
  )
}

function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <dt className="text-[0.8125rem]">{label}</dt>
        {hint ? <p className="text-ink-subtle text-[0.75rem] leading-4">{hint}</p> : null}
      </div>
      <dd data-numeric="" className="shrink-0 text-[0.8125rem] font-medium tabular-nums">
        {value}
      </dd>
    </div>
  )
}
