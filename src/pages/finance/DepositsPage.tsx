import { Clock, RotateCcw, ShieldCheck, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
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
  DEPOSIT_ESCROW_LABELS,
  DEPOSIT_ESCROW_TONES,
  type DepositEscrowState,
  depositEscrowState,
  sumByCurrency,
} from '@/features/finance/domain'
import { useDepositLedger, useDepositsPage } from '@/features/finance/queries'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import type { RentalBoardEntry } from '@/types/database'

export function DepositsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const [searchParams, setSearchParams] = useSearchParams()
  const canRecord = usePermission('payments.create')

  const [search, setSearch] = useState('')
  const [stateFilter, setStateFilter] = useState<'' | DepositEscrowState | 'active_escrow'>(
    'active_escrow',
  )
  const [action, setAction] = useState<{
    rental: RentalBoardEntry
    intent: 'deposit' | 'refund-deposit' | 'retain-deposit'
  } | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const depositsQuery = useDepositLedger()
  const pagedQuery = useDepositsPage({
    search,
    escrowState: stateFilter,
    page,
  })
  const rows = useMemo(() => depositsQuery.data ?? [], [depositsQuery.data])
  const pagedRows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1

  const activeFilterCount = stateFilter !== 'active_escrow' ? 1 : 0
  const clearAllFilters = () => {
    setStateFilter('active_escrow')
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
    const heldRows = rows.filter((r) => r.deposit_held_minor > 0)
    const refundRows = rows.filter((r) => depositEscrowState(r) === 'needs_refund')
    const awaitingRows = rows.filter((r) => depositEscrowState(r) === 'awaiting_collection')

    return {
      totalHeld: sumByCurrency(heldRows, (r) => r.deposit_held_minor),
      pendingRefund: sumByCurrency(refundRows, (r) => r.deposit_held_minor),
      awaitingCollection: sumByCurrency(awaitingRows, (r) =>
        Math.max(r.deposit_minor - r.deposit_held_minor, 0),
      ),
      heldCount: heldRows.length,
      refundCount: refundRows.length,
    }
  }, [rows])

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.depositsTitle')}
        description={t('workspace.pages.depositsDesc')}
      />

      <KpiStrip
        isLoading={depositsQuery.isLoading}
        items={[
          {
            label: t('workspace.extra.financePagesDeep.totalHeldEscrowLabel'),
            value: formatMultiCurrency(kpis.totalHeld),
            hint: t('workspace.extra.financePagesDeep.activeEscrowsHint', {
              count: kpis.heldCount,
              unit:
                kpis.heldCount === 1
                  ? t('workspace.extra.financePagesDeep.escrowSingle')
                  : t('workspace.extra.financePagesDeep.escrowPlural'),
            }),
            icon: ShieldCheck,
            tone: 'brand',
          },
          {
            label: t('workspace.extra.financeUi.pendingRefund'),
            value: formatMultiCurrency(kpis.pendingRefund),
            hint: `${kpis.refundCount}`,
            tone: kpis.refundCount > 0 ? 'caution' : 'default',
            icon: RotateCcw,
          },
          {
            label: t('workspace.extra.financeUi.awaitingCollection'),
            value: formatMultiCurrency(kpis.awaitingCollection),
            tone: kpis.awaitingCollection.size > 0 ? 'default' : 'positive',
            icon: Clock,
          },
          {
            label: t('workspace.extra.financeUi.depositsTracked'),
            value: String(rows.length),
            icon: Wallet,
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder={t('common.searchPlaceholder')}
        searchAriaLabel={t('common.search')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="sm:grid-cols-1 lg:grid-cols-1"
      >
        <Field label={t('workspace.extra.financeUi.escrowState')}>
          <Select
            aria-label={t('workspace.extra.financeUi.escrowState')}
            value={stateFilter}
            options={[
              {
                value: 'active_escrow',
                label: t('workspace.extra.financeUi.openEscrowAndRefunds'),
              },
              { value: 'needs_refund', label: t('workspace.extra.financeUi.pendingRefund') },
              { value: 'held', label: t('workspace.extra.financeUi.currentlyHeld') },
              { value: 'awaiting_collection', label: t('workspace.extra.financeUi.depositDue') },
              { value: '', label: t('workspace.extra.financeUi.allContractsWithDeposits') },
            ]}
            onChange={(e) => {
              setStateFilter(e.target.value as '' | DepositEscrowState | 'active_escrow')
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
              title={t('workspace.extra.financeUi.depositsLoadError')}
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : pagedRows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={ShieldCheck}
              title={
                rows.length === 0
                  ? t('workspace.extra.financeUi.noDepositsTitle')
                  : t('workspace.extra.financeUi.noMatchingDepositsTitle')
              }
              description={
                rows.length === 0
                  ? t('workspace.extra.financeUi.noDepositsDesc')
                  : t('workspace.extra.financeUi.noMatchingDepositsDesc')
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
                    {t('workspace.extra.financeUi.escrowStatusCol')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-end font-medium whitespace-nowrap xl:table-cell"
                  >
                    {t('workspace.extra.financeUi.agreedCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.financeUi.heldInEscrowCol')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">{t('workspace.extra.financeUi.actionsSrOnly')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {pagedRows.map((row, index) => {
                  const state = depositEscrowState(row)
                  const shortfall = Math.max(row.deposit_minor - row.deposit_held_minor, 0)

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
                        <Badge tone={DEPOSIT_ESCROW_TONES[state]}>
                          {DEPOSIT_ESCROW_LABELS[state]}
                        </Badge>
                        {row.balance_due_minor > 0 ? (
                          <p className="text-caution-700 mt-0.5 text-xs">
                            {t('workspace.extra.financeUi.rentDuePrefix')}{' '}
                            {formatMoney(row.balance_due_minor, row.currency, {
                              locale,
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric hidden px-3 py-2.5 text-end whitespace-nowrap xl:table-cell">
                        {formatMoney(row.deposit_minor, row.currency, {
                          locale,
                        })}
                      </td>
                      <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                        <span className="text-ink font-semibold">
                          {formatMoney(row.deposit_held_minor, row.currency, {
                            locale,
                          })}
                        </span>
                        <p className="text-ink-subtle text-xs xl:hidden">
                          {t('workspace.extra.financeUi.agreedPrefix')}{' '}
                          {formatMoney(row.deposit_minor, row.currency, {
                            locale,
                          })}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        {canRecord ? (
                          <div className="inline-flex items-center gap-1.5">
                            {shortfall > 0 &&
                            row.status !== 'completed' &&
                            row.status !== 'cancelled' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setAction({ rental: row, intent: 'deposit' })}
                              >
                                {t('workspace.extra.financeUi.collect')}
                              </Button>
                            ) : null}
                            {row.deposit_held_minor > 0 && row.balance_due_minor > 0 ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setAction({ rental: row, intent: 'retain-deposit' })}
                              >
                                {t('workspace.extra.financeUi.applyToBalance')}
                              </Button>
                            ) : null}
                            {row.deposit_held_minor > 0 ? (
                              <Button
                                size="sm"
                                variant={state === 'needs_refund' ? 'primary' : 'ghost'}
                                onClick={() => setAction({ rental: row, intent: 'refund-deposit' })}
                              >
                                {t('workspace.extra.financePagesDeep.refundBtn')}
                              </Button>
                            ) : null}
                          </div>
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
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {pagedRows.map((row) => {
              const state = depositEscrowState(row)
              const shortfall = Math.max(row.deposit_minor - row.deposit_held_minor, 0)
              const canCollectShortfall =
                canRecord &&
                shortfall > 0 &&
                row.status !== 'completed' &&
                row.status !== 'cancelled'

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
                        className="text-ink text-[0.9375rem] font-semibold whitespace-nowrap"
                      >
                        {t('workspace.extra.financePagesDeep.heldPrefix')}{' '}
                        {formatMoney(row.deposit_held_minor, row.currency, {
                          locale,
                        })}
                      </span>
                      <Badge tone={DEPOSIT_ESCROW_TONES[state]}>
                        {DEPOSIT_ESCROW_LABELS[state]}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <RentalStatusBadge status={row.status} />
                    <span className="text-ink-subtle">
                      {t('workspace.extra.financeUi.agreedPrefix')}{' '}
                      {formatMoney(row.deposit_minor, row.currency, {
                        locale,
                      })}
                    </span>
                    {row.balance_due_minor > 0 ? (
                      <span className="text-caution-700">
                        · {t('workspace.extra.financeUi.rentDuePrefix').replace(/:$/, '')}{' '}
                        {formatMoney(row.balance_due_minor, row.currency, {
                          locale,
                        })}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    {canRecord ? (
                      <>
                        {canCollectShortfall ? (
                          <Button
                            size="sm"
                            variant={state === 'needs_refund' ? 'secondary' : 'primary'}
                            onClick={() => setAction({ rental: row, intent: 'deposit' })}
                          >
                            {t('workspace.extra.financeUi.collect')}
                          </Button>
                        ) : null}
                        {row.deposit_held_minor > 0 && row.balance_due_minor > 0 ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setAction({ rental: row, intent: 'retain-deposit' })}
                          >
                            {t('workspace.extra.financeUi.applyToBalance')}
                          </Button>
                        ) : null}
                        {row.deposit_held_minor > 0 ? (
                          <Button
                            size="sm"
                            variant={state === 'needs_refund' ? 'primary' : 'secondary'}
                            onClick={() => setAction({ rental: row, intent: 'refund-deposit' })}
                          >
                            {t('workspace.extra.financePagesDeep.refundBtn')}
                          </Button>
                        ) : null}
                      </>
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
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="deposit"
            onPageChange={setPage}
          />
        </Card>
      )}

      {action ? (
        <PaymentDialog
          key={`${action.rental.id}-${action.intent}`}
          open
          onOpenChange={(open) => !open && setAction(null)}
          rentalId={action.rental.id}
          currency={action.rental.currency}
          locale={locale}
          timeZone={organization.time_zone}
          balanceDueMinor={action.rental.balance_due_minor}
          depositHeldMinor={action.rental.deposit_held_minor}
          depositAgreedMinor={action.rental.deposit_minor}
          intent={action.intent}
        />
      ) : null}
    </div>
  )
}
