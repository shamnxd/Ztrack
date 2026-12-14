import { Plus, ReceiptText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { expenseDetailPath, paths } from '@/app/routes/paths'
import {
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Select,
  Skeleton,
} from '@/components/ui'
import { formatDate } from '@/lib/datetime/format'
import {
  addMonthsInTimeZone,
  startOfMonthInTimeZone,
  toIsoDateInTimeZone,
} from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'

import { useExpenseList, useVehicleOperatingSummary } from '../queries'

export interface VehicleCostPanelProps {
  vehicleId: string
  locale: string
  timeZone: string
  canRecord: boolean
}

type RangeKey = '12m' | '3m' | 'all'

/**
 * What one car costs to run, and what it brought in.
 *
 * The figure is an operating contribution, not a profit: agency overhead, the
 * financing on the car and its depreciation are all outside it, and the panel
 * says so rather than leaving an owner to assume otherwise. Two currencies are
 * never added — each gets its own line.
 */
export function VehicleCostPanel({
  vehicleId,
  locale,
  timeZone,
  canRecord,
}: VehicleCostPanelProps) {
  const { t } = useAppTranslation()
  const [range, setRange] = useState<RangeKey>('12m')
  const [now] = useState(() => new Date())

  const ranges = useMemo<ReadonlyArray<{ value: RangeKey; label: string }>>(
    () => [
      { value: '12m', label: t('workspace.extra.expensesDeep.last12Months') },
      { value: '3m', label: t('workspace.extra.expensesDeep.last3Months') },
      { value: 'all', label: t('workspace.extra.expensesDeep.allTime') },
    ],
    [t],
  )

  const period = useMemo(() => {
    // The upper bound is the first day of next month, so the month in progress
    // is included whole.
    const to = toIsoDateInTimeZone(
      addMonthsInTimeZone(startOfMonthInTimeZone(now, timeZone), timeZone, 1),
      timeZone,
    )

    if (range === 'all') return { from: '1970-01-01', to }

    const months = range === '12m' ? 12 : 3
    const from = toIsoDateInTimeZone(
      addMonthsInTimeZone(startOfMonthInTimeZone(now, timeZone), timeZone, -(months - 1)),
      timeZone,
    )
    return { from, to }
  }, [range, now, timeZone])

  const summaryQuery = useVehicleOperatingSummary(vehicleId, period.from, period.to)
  const recentQuery = useExpenseList({
    vehicleId,
    from: period.from,
    to: period.to,
    status: 'recorded',
    sort: 'date',
    pageSize: 5,
  })

  const rows = summaryQuery.data ?? []
  const recent = recentQuery.data?.rows ?? []
  const totalRecorded = recentQuery.data?.total ?? 0

  return (
    <Card>
      <CardHeader
        title={t('workspace.extra.expensesDeep.runningCostsTitle')}
        description={t('workspace.extra.expensesDeep.runningCostsDesc')}
        actions={
          <div className="w-40">
            <Select
              aria-label={t('workspace.extra.expensesDeep.periodAria')}
              value={range}
              onChange={(event) => setRange(event.target.value as RangeKey)}
              options={ranges.map((option) => ({ value: option.value, label: option.label }))}
            />
          </div>
        }
      />

      <CardBody className="space-y-4">
        {summaryQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            size="sm"
            title={t('workspace.extra.expensesDeep.nothingRecordedPeriodTitle')}
            description={t('workspace.extra.expensesDeep.recordCarCostsPrompt')}
            action={
              canRecord ? (
                <ButtonLink
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Plus />}
                  to={`${paths.expenseNew}?vehicle=${vehicleId}`}
                >
                  {t('workspace.extra.expensesDeep.recordCostBtn')}
                </ButtonLink>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            {rows.map((row) => (
              <div key={row.currency} className="space-y-2">
                {rows.length > 1 ? <p className="eyebrow">{row.currency}</p> : null}

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                  <Figure
                    label={t('workspace.extra.expensesDeep.rentalRevenueLabel')}
                    value={formatMoney(row.rental_revenue_minor, row.currency, { locale })}
                    caption={t('workspace.extra.expensesDeep.contractsPaidCaption', {
                      count: row.rental_count,
                      unit:
                        row.rental_count === 1
                          ? t('workspace.extra.expensesDeep.contractSingle')
                          : t('workspace.extra.expensesDeep.contractPlural'),
                    })}
                  />
                  <Figure
                    label={t('workspace.extra.expensesDeep.directCostsLabel')}
                    value={formatMoney(row.direct_expense_minor, row.currency, { locale })}
                    caption={t('workspace.extra.expensesDeep.costsRecordedCaption', {
                      count: row.expense_count,
                      unit:
                        row.expense_count === 1
                          ? t('workspace.extra.expensesDeep.costSingle')
                          : t('workspace.extra.expensesDeep.costPlural'),
                    })}
                  />
                  <Figure
                    label={t('workspace.extra.expensesDeep.operatingContributionLabel')}
                    value={formatMoney(row.operating_contribution_minor, row.currency, { locale })}
                    caption={t('workspace.extra.expensesDeep.revenueLessDirectCosts')}
                    tone={row.operating_contribution_minor < 0 ? 'negative' : 'default'}
                  />
                </dl>

                {row.direct_expense_minor > 0 ? (
                  <p className="text-ink-subtle text-[0.75rem]">
                    {t('workspace.extra.expensesDeep.vehicleDirectSplitBreakdown', {
                      vehicle: formatMoney(row.vehicle_expense_minor, row.currency, { locale }),
                      rental: formatMoney(row.rental_expense_minor, row.currency, { locale }),
                    })}
                  </p>
                ) : null}
              </div>
            ))}

            <p className="text-ink-subtle border-line border-t pt-3 text-[0.75rem] leading-4">
              {t('workspace.extra.expensesDeep.contributionNotProfitNote')}
            </p>
          </div>
        )}

        {recent.length > 0 ? (
          <div className="border-line border-t pt-3">
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <p className="eyebrow">{t('workspace.extra.expensesDeep.recentCostsHeading')}</p>
              <p className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.expensesDeep.costsInPeriodCount', {
                  count: totalRecorded,
                  unit:
                    totalRecorded === 1
                      ? t('workspace.extra.expensesDeep.costSingle')
                      : t('workspace.extra.expensesDeep.costPlural'),
                })}
              </p>
            </div>

            <ul className="divide-line divide-y">
              {recent.map((expense) => (
                <li key={expense.id} className="flex items-center gap-3 py-2">
                  {/* flex + min-w-0 so the truncating lines below cannot set a
                      minimum width and push the whole page sideways. */}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <Link
                      to={expenseDetailPath(expense.id)}
                      className="text-ink block truncate text-[0.8125rem] hover:underline"
                    >
                      {expense.description ?? t('workspace.extra.expensesDeep.untitledCost')}
                    </Link>
                    <span className="text-ink-subtle block truncate text-[0.6875rem]">
                      {expense.category_name} ·{' '}
                      {formatDate(new Date(`${expense.incurred_on}T00:00:00Z`), {
                        locale,
                        timeZone: 'UTC',
                      })}
                      {expense.allocation === 'rental' && expense.rental_reference
                        ? t('workspace.extra.expensesDeep.viaRentalRef', {
                            reference: expense.rental_reference,
                          })
                        : ''}
                    </span>
                  </span>
                  <span
                    data-numeric=""
                    className="text-ink shrink-0 text-[0.8125rem] whitespace-nowrap"
                  >
                    {formatMoney(expense.amount_minor, expense.currency, { locale })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {canRecord && rows.length > 0 ? (
          <ButtonLink
            variant="secondary"
            size="sm"
            leadingIcon={<Plus />}
            to={`${paths.expenseNew}?vehicle=${vehicleId}`}
          >
            {t('workspace.extra.expensesDeep.recordCostForVehicleBtn')}
          </ButtonLink>
        ) : null}
      </CardBody>
    </Card>
  )
}

function Figure({
  label,
  value,
  caption,
  tone = 'default',
}: {
  label: string
  value: string
  caption: string
  tone?: 'default' | 'negative'
}) {
  return (
    <div>
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd
        data-numeric=""
        className={cn(
          'mt-0.5 text-[0.9375rem] font-semibold',
          tone === 'negative' ? 'text-critical-600' : 'text-ink',
        )}
      >
        {value}
      </dd>
      <p className="text-ink-subtle text-[0.6875rem]">{caption}</p>
    </div>
  )
}
