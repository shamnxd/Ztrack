import { AlertTriangle, ArrowDownLeft, ArrowLeft, Banknote, Clock, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
} from '@/components/ui'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  AR_BUCKET_LABELS,
  AR_BUCKET_TONES,
  type ArAgingBucket,
  arAgingBucket,
  arDaysPastDue,
  sumByCurrency,
} from '@/features/finance/domain'
import { useOverpayments, useReceivables, useReceivablesPage } from '@/features/finance/queries'
import { MobileMoneyHub } from '@/features/finance/components/MobileMoneyHub'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { useNow } from '@/lib/utils/useNow'
import type { RentalBoardEntry, RentalStatus } from '@/types/database'

export function ReceivablesPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const nowMinuteIso = useMemo(
    () => new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString(),
    [nowMs],
  )
  const [searchParams, setSearchParams] = useSearchParams()
  const canCollect = usePermission('payments.create')

  const [search, setSearch] = useState('')
  const [bucketFilter, setBucketFilter] = useState<'' | ArAgingBucket>('')
  const [statusFilter, setStatusFilter] = useState<'' | RentalStatus>('')
  const [collectTarget, setCollectTarget] = useState<RentalBoardEntry | null>(null)
  const [refundTarget, setRefundTarget] = useState<RentalBoardEntry | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const receivablesQuery = useReceivables()
  const pagedQuery = useReceivablesPage({
    search,
    bucket: bucketFilter,
    status: statusFilter,
    ...(bucketFilter ? { nowIso: nowMinuteIso } : {}),
    page,
  })
  const overpaymentsQuery = useOverpayments()
  const rows = useMemo(() => receivablesQuery.data ?? [], [receivablesQuery.data])
  const pagedRows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1
  const overpaymentRows = useMemo(() => overpaymentsQuery.data ?? [], [overpaymentsQuery.data])

  const activeFilterCount = (bucketFilter ? 1 : 0) + (statusFilter ? 1 : 0)
  const clearAllFilters = () => {
    setBucketFilter('')
    setStatusFilter('')
    if (page !== 1) setPage(1)
  }

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const total = sumByCurrency(rows, (r) => r.balance_due_minor)
    const bucket1to30 = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '1_30'),
      (r) => r.balance_due_minor,
    )
    const bucket31to60 = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '31_60'),
      (r) => r.balance_due_minor,
    )
    const bucket61Plus = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '61_plus'),
      (r) => r.balance_due_minor,
    )
    return { total, bucket1to30, bucket31to60, bucket61Plus }
  }, [rows, now])

  const isMobileV2 = useIsMobileV2()

  if (isMobileV2 && searchParams.get('view') !== 'receivables') {
    return (
      <MobileMoneyHub
        rows={rows}
        overpayments={overpaymentRows}
        isLoading={receivablesQuery.isLoading}
        canCollect={canCollect}
        locale={locale}
        now={now}
      />
    )
  }

  return (
    <div className="space-y-6">
      {isMobileV2 ? (
        <div className="pt-1">
          <Link
            to={paths.receivables}
            className="text-brand-800 inline-flex items-center gap-1.5 text-[14px] font-medium"
          >
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            <span>{t('nav.groups.finance')}</span>
          </Link>
        </div>
      ) : null}

      <PageHeader
        title={t('workspace.pages.receivablesTitle')}
        description={t('workspace.pages.receivablesDesc')}
      />

      <KpiStrip
        isLoading={receivablesQuery.isLoading}
        items={[
          {
            label: t('workspace.extra.financePagesDeep.totalReceivableLabel'),
            value: formatMultiCurrency(kpis.total),
            hint: t('workspace.extra.financePagesDeep.contractsBalanceDueHint', {
              count: rows.length,
              unit:
                rows.length === 1
                  ? t('workspace.extra.financePagesDeep.contractSingle')
                  : t('workspace.extra.financePagesDeep.contractPlural'),
            }),
            icon: ArrowDownLeft,
          },
          {
            label: t('workspace.extra.financePagesDeep.overdue1to30Label'),
            value: formatMultiCurrency(kpis.bucket1to30),
            tone: kpis.bucket1to30.size > 0 ? 'caution' : 'default',
            icon: Clock,
          },
          {
            label: t('workspace.extra.financePagesDeep.overdue31to60Label'),
            value: formatMultiCurrency(kpis.bucket31to60),
            tone: kpis.bucket31to60.size > 0 ? 'caution' : 'default',
            icon: AlertTriangle,
          },
          {
            label: t('workspace.extra.financePagesDeep.overdue60PlusLabel'),
            value: formatMultiCurrency(kpis.bucket61Plus),
            tone: kpis.bucket61Plus.size > 0 ? 'critical' : 'default',
            icon: AlertTriangle,
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder={t('workspace.extra.financeUi.receivablesSearchPlaceholder')}
        searchAriaLabel={t('workspace.extra.financeUi.receivablesSearchPlaceholder')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label={t('workspace.extra.financeUi.agingBucket')}>
          <Select
            aria-label={t('workspace.extra.financeUi.agingBucket')}
            value={bucketFilter}
            options={[
              { value: '', label: t('workspace.extra.financeUi.allAgingBuckets') },
              { value: 'current', label: t('workspace.extra.financeUi.agingCurrent') },
              { value: '1_30', label: t('workspace.extra.financeUi.aging1to30') },
              { value: '31_60', label: t('workspace.extra.financeUi.aging31to60') },
              { value: '61_plus', label: t('workspace.extra.financeUi.aging60Plus') },
            ]}
            onChange={(e) => {
              setBucketFilter(e.target.value as '' | ArAgingBucket)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.financeUi.contractStatus')}>
          <Select
            aria-label={t('workspace.extra.financeUi.contractStatus')}
            value={statusFilter}
            options={[
              { value: '', label: t('workspace.extra.financeUi.allOpenContracts') },
              { value: 'completed', label: t('workspace.extra.financeUi.completedUnpaid') },
              { value: 'active', label: t('workspace.extra.financeUi.activeLabel') },
              { value: 'reserved', label: t('workspace.extra.financeUi.reservedLabel') },
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | RentalStatus)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
      </ListToolbar>

      {pagedQuery.isPending ? (
        <SkeletonTable rows={5} columns={7} />
      ) : pagedQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={pagedQuery.error}
              title={t('workspace.extra.financeUi.receivablesLoadError')}
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : pagedRows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Banknote}
              title={
                rows.length === 0
                  ? t('workspace.extra.financeUi.noOpenBalancesTitle')
                  : t('workspace.extra.financeUi.noMatchingReceivablesTitle')
              }
              description={
                rows.length === 0
                  ? t('workspace.extra.financeUi.noOpenBalancesDesc')
                  : t('workspace.extra.financeUi.noMatchingReceivablesDesc')
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    {t('workspace.extra.financeUi.numberCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.contractCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.customerAndVehicleCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.agingCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-end font-medium whitespace-nowrap xl:table-cell"
                  >
                    {t('workspace.extra.financeUi.totalPaidCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.balanceDueCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">{t('workspace.extra.financeUi.actionsSrOnly')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {pagedRows.map((row, index) => {
                  const bucket = arAgingBucket(row, now)
                  const daysPast = arDaysPastDue(row, now)

                  return (
                    <tr key={row.id} className="hover:bg-surface-muted/50">
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                      >
                        {serialStart + index}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="identifier text-brand-700 font-medium whitespace-nowrap hover:underline"
                          >
                            {row.reference}
                          </Link>
                          <RentalStatusBadge status={row.status} />
                        </div>
                        <p className="text-ink-subtle mt-0.5 text-xs">
                          {t('workspace.extra.financeUi.endDatePrefix')}{' '}
                          {formatDate(new Date(row.ends_at), {
                            locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="max-w-[15rem] px-3 py-2.5">
                        <p className="text-ink truncate font-medium">{row.customer_name}</p>
                        <p className="text-ink-subtle truncate text-xs">
                          <span className="identifier">{row.vehicle_plate}</span> ·{' '}
                          {row.vehicle_make} {row.vehicle_model}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Badge tone={AR_BUCKET_TONES[bucket]}>{AR_BUCKET_LABELS[bucket]}</Badge>
                        {daysPast > 0 ? (
                          <p className="text-ink-subtle mt-0.5 text-xs">
                            {t('workspace.extra.financePagesDeep.daysPastEndDate', {
                              count: daysPast,
                              unit:
                                daysPast === 1
                                  ? t('workspace.extra.financePagesDeep.daySingle')
                                  : t('workspace.extra.financePagesDeep.dayPlural'),
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric hidden px-3 py-2.5 text-end whitespace-nowrap xl:table-cell">
                        <p className="text-ink">
                          {formatMoney(row.total_minor, row.currency, {
                            locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-xs">
                          {t('workspace.extra.financeUi.paidPrefix')}{' '}
                          {formatMoney(row.amount_paid_minor, row.currency, {
                            locale,
                          })}
                        </p>
                      </td>
                      <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                        <p className="text-critical-600 font-semibold">
                          {formatMoney(row.balance_due_minor, row.currency, {
                            locale,
                          })}
                        </p>
                        {row.deposit_held_minor > 0 ? (
                          <p className="text-ink-subtle text-xs">
                            {t('workspace.extra.financeUi.escrowPrefix')}{' '}
                            {formatMoney(row.deposit_held_minor, row.currency, {
                              locale,
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        {canCollect ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setCollectTarget(row)}
                          >
                            {t('workspace.extra.financeUi.collectPayment')}
                          </Button>
                        ) : (
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="text-brand-600 text-xs font-medium hover:underline"
                          >
                            {t('common.view')}
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {pagedRows.map((row) => {
              const bucket = arAgingBucket(row, now)
              const daysPast = arDaysPastDue(row, now)

              return (
                <li key={row.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to={rentalDetailPath(row.id)}
                        className="identifier text-brand-700 font-semibold whitespace-nowrap hover:underline"
                      >
                        {row.reference}
                      </Link>
                      <p className="text-ink mt-0.5 truncate text-[0.875rem] font-medium">
                        {row.customer_name}
                      </p>
                      <p className="text-ink-subtle truncate text-xs">
                        <span className="identifier">{row.vehicle_plate}</span> · {row.vehicle_make}{' '}
                        {row.vehicle_model}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        data-numeric=""
                        className="text-critical-600 text-[0.9375rem] font-semibold whitespace-nowrap"
                      >
                        {formatMoney(row.balance_due_minor, row.currency, {
                          locale,
                        })}
                      </span>
                      <Badge tone={AR_BUCKET_TONES[bucket]}>{AR_BUCKET_LABELS[bucket]}</Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <RentalStatusBadge status={row.status} />
                    <span className="text-ink-subtle">
                      {t('workspace.extra.financeUi.endDatePrefix')}{' '}
                      {formatDate(new Date(row.ends_at), {
                        locale,
                        timeZone: organization.time_zone,
                      })}
                      {daysPast > 0
                        ? t('workspace.extra.financePagesDeep.daysOverdueCompact', {
                            days: daysPast,
                          })
                        : ''}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-ink-subtle text-xs">
                      {t('workspace.extra.financeUi.paidPrefix')}{' '}
                      {formatMoney(row.amount_paid_minor, row.currency, {
                        locale,
                      })}{' '}
                      {t('workspace.extra.financePagesDeep.ofAmountWord')}{' '}
                      {formatMoney(row.total_minor, row.currency, {
                        locale,
                      })}
                    </span>
                    {canCollect ? (
                      <Button size="sm" variant="secondary" onClick={() => setCollectTarget(row)}>
                        {t('workspace.extra.financeUi.collectPayment')}
                      </Button>
                    ) : (
                      <Link
                        to={rentalDetailPath(row.id)}
                        className="text-brand-700 text-xs font-medium hover:underline"
                      >
                        {t('common.view')}
                      </Link>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="receivable"
            onPageChange={setPage}
          />
        </Card>
      )}

      {overpaymentRows.length > 0 ? (
        <Card className="overflow-hidden">
          <CardHeader
            title={t('workspace.extra.financePagesDeep.overpaymentsDueTitle')}
            description={t('workspace.extra.financePagesDeep.overpaymentsDueDesc')}
            actions={
              <Badge tone="caution">
                {t('workspace.extra.financePagesDeep.overpaidBadgeCount', {
                  count: overpaymentRows.length,
                })}
              </Badge>
            }
          />
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    {t('workspace.extra.financeUi.numberCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.contractCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.customerAndVehicleCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-end font-medium whitespace-nowrap xl:table-cell"
                  >
                    {t('workspace.extra.financePagesDeep.contractPaidCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financePagesDeep.creditDueCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">{t('workspace.extra.financeUi.actionsSrOnly')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {overpaymentRows.map((row, index) => (
                  <tr key={row.id} className="hover:bg-surface-muted/50">
                    <td
                      data-numeric=""
                      className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                    >
                      {index + 1}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <Link
                        to={rentalDetailPath(row.id)}
                        className="identifier text-ink hover:text-brand-700 font-medium whitespace-nowrap underline-offset-2 hover:underline"
                      >
                        {row.reference}
                      </Link>
                      <div className="mt-0.5">
                        <RentalStatusBadge status={row.status} />
                      </div>
                    </td>
                    <td className="max-w-[15rem] px-3 py-2.5">
                      <p className="text-ink truncate font-medium">{row.customer_name}</p>
                      <p className="text-ink-subtle truncate text-xs">
                        <span className="identifier">{row.vehicle_plate}</span> · {row.vehicle_make}{' '}
                        {row.vehicle_model}
                      </p>
                    </td>
                    <td className="numeric hidden px-3 py-2.5 text-end whitespace-nowrap xl:table-cell">
                      <p className="text-ink">
                        {formatMoney(row.total_minor, row.currency, {
                          locale,
                        })}
                      </p>
                      <p className="text-ink-subtle text-xs">
                        {t('workspace.extra.financeUi.paidPrefix')}{' '}
                        {formatMoney(row.amount_paid_minor, row.currency, {
                          locale,
                        })}
                      </p>
                    </td>
                    <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                      <p className="text-caution-700 font-semibold">
                        {formatMoney(Math.abs(row.balance_due_minor), row.currency, {
                          locale,
                        })}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap">
                      {canCollect ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<RotateCcw />}
                          onClick={() => setRefundTarget(row)}
                        >
                          {t('workspace.extra.financePagesDeep.refundOverpaymentBtn')}
                        </Button>
                      ) : (
                        <Link
                          to={rentalDetailPath(row.id)}
                          className="text-brand-600 text-xs font-medium hover:underline"
                        >
                          {t('workspace.extra.financePagesDeep.viewLink')}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {overpaymentRows.map((row) => (
              <li key={row.id} className="space-y-2.5 px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={rentalDetailPath(row.id)}
                      className="identifier text-brand-700 font-semibold whitespace-nowrap hover:underline"
                    >
                      {row.reference}
                    </Link>
                    <p className="text-ink mt-0.5 truncate text-[0.875rem] font-medium">
                      {row.customer_name}
                    </p>
                    <p className="text-ink-subtle truncate text-xs">
                      <span className="identifier">{row.vehicle_plate}</span> · {row.vehicle_make}{' '}
                      {row.vehicle_model}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      data-numeric=""
                      className="text-caution-700 text-[0.9375rem] font-semibold whitespace-nowrap"
                    >
                      {formatMoney(Math.abs(row.balance_due_minor), row.currency, {
                        locale,
                      })}
                    </span>
                    <RentalStatusBadge status={row.status} />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-ink-subtle text-xs">
                    {t('workspace.extra.financeUi.paidPrefix')}{' '}
                    {formatMoney(row.amount_paid_minor, row.currency, {
                      locale,
                    })}
                  </span>
                  {canCollect ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<RotateCcw />}
                      onClick={() => setRefundTarget(row)}
                    >
                      {t('workspace.extra.financePagesDeep.refundOverpaymentBtn')}
                    </Button>
                  ) : (
                    <Link
                      to={rentalDetailPath(row.id)}
                      className="text-brand-700 text-xs font-medium hover:underline"
                    >
                      {t('workspace.extra.financePagesDeep.viewLink')}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="receivable"
            onPageChange={setPage}
          />
        </Card>
      ) : null}

      {collectTarget ? (
        <PaymentDialog
          key={`${collectTarget.id}-charge`}
          open
          onOpenChange={(open) => !open && setCollectTarget(null)}
          rentalId={collectTarget.id}
          currency={collectTarget.currency}
          locale={locale}
          timeZone={organization.time_zone}
          balanceDueMinor={collectTarget.balance_due_minor}
          depositHeldMinor={collectTarget.deposit_held_minor}
          depositAgreedMinor={collectTarget.deposit_minor}
          intent="charge"
        />
      ) : null}

      {refundTarget ? (
        <PaymentDialog
          key={`${refundTarget.id}-refund-charge`}
          open
          onOpenChange={(open) => !open && setRefundTarget(null)}
          rentalId={refundTarget.id}
          currency={refundTarget.currency}
          locale={locale}
          timeZone={organization.time_zone}
          balanceDueMinor={refundTarget.balance_due_minor}
          depositHeldMinor={refundTarget.deposit_held_minor}
          depositAgreedMinor={refundTarget.deposit_minor}
          intent="refund-charge"
        />
      ) : null}
    </div>
  )
}
