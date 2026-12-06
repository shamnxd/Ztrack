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
import { formatMoney } from '@/lib/money/money'
import type { RentalBoardEntry } from '@/types/database'

export function DepositsPage() {
  const organization = useOrganization()
  const [searchParams, setSearchParams] = useSearchParams()
  const canRecord = usePermission('payments.create')

  const [search, setSearch] = useState('')
  const [stateFilter, setStateFilter] = useState<'' | DepositEscrowState | 'active_escrow'>(
    'active_escrow',
  )
  const [action, setAction] = useState<{
    rental: RentalBoardEntry
    intent: 'deposit' | 'refund-deposit'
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
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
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
        title="Security deposits"
        description="Escrow ledger separating refundable customer deposits from earned agency revenue."
      />

      <KpiStrip
        isLoading={depositsQuery.isLoading}
        items={[
          {
            label: 'Total held in escrow',
            value: formatMultiCurrency(kpis.totalHeld),
            hint: `${kpis.heldCount} active ${kpis.heldCount === 1 ? 'escrow' : 'escrows'}`,
            icon: ShieldCheck,
            tone: 'brand',
          },
          {
            label: 'Pending refund (returned)',
            value: formatMultiCurrency(kpis.pendingRefund),
            hint: `${kpis.refundCount} returned or closed contracts still holding deposit`,
            tone: kpis.refundCount > 0 ? 'caution' : 'default',
            icon: RotateCcw,
          },
          {
            label: 'Awaiting collection',
            value: formatMultiCurrency(kpis.awaitingCollection),
            tone: kpis.awaitingCollection.size > 0 ? 'default' : 'positive',
            icon: Clock,
          },
          {
            label: 'Deposits tracked',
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
        searchPlaceholder="Contract #, customer, or plate…"
        searchAriaLabel="Search deposits"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="sm:grid-cols-1 lg:grid-cols-1"
      >
        <Field label="Escrow state">
          <Select
            aria-label="Filter by escrow state"
            value={stateFilter}
            options={[
              { value: 'active_escrow', label: 'Open escrow & refunds' },
              { value: 'needs_refund', label: 'Pending refund' },
              { value: 'held', label: 'Currently held' },
              { value: 'awaiting_collection', label: 'Deposit due' },
              { value: '', label: 'All contracts with deposits' },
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
              title="Security deposits could not be loaded"
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : pagedRows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={ShieldCheck}
              title="No matching deposits"
              description={
                rows.length === 0
                  ? 'Contracts with agreed or collected security deposits appear here.'
                  : 'Adjust the escrow status filter to see settled or other contracts.'
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[54rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="w-12 py-2.5 ps-4 pe-2 text-start font-medium">
                    #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Contract
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Customer & vehicle
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Escrow status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Agreed
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Held in escrow
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {pagedRows.map((row, index) => {
                  const state = depositEscrowState(row)
                  const shortfall = Math.max(row.deposit_minor - row.deposit_held_minor, 0)

                  return (
                    <tr key={row.id} className="hover:bg-surface-muted/50">
                      <td data-numeric="" className="text-ink-subtle py-2.5 ps-4 pe-2 tabular-nums">
                        {serialStart + index}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="identifier text-brand-700 font-medium hover:underline"
                          >
                            {row.reference}
                          </Link>
                          <RentalStatusBadge status={row.status} />
                        </div>
                        <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                          End{' '}
                          {formatDate(new Date(row.ends_at), {
                            locale: organization.locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{row.customer_name}</p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          <span className="identifier">{row.vehicle_plate}</span> ·{' '}
                          {row.vehicle_make} {row.vehicle_model}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={DEPOSIT_ESCROW_TONES[state]}>
                          {DEPOSIT_ESCROW_LABELS[state]}
                        </Badge>
                        {row.balance_due_minor > 0 ? (
                          <p className="text-caution-700 mt-0.5 text-[0.75rem]">
                            Rent due:{' '}
                            {formatMoney(row.balance_due_minor, row.currency, {
                              locale: organization.locale,
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        {formatMoney(row.deposit_minor, row.currency, {
                          locale: organization.locale,
                        })}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <span className="text-ink font-semibold">
                          {formatMoney(row.deposit_held_minor, row.currency, {
                            locale: organization.locale,
                          })}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-end whitespace-nowrap">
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
                                Collect
                              </Button>
                            ) : null}
                            {row.deposit_held_minor > 0 ? (
                              <Button
                                size="sm"
                                variant={state === 'needs_refund' ? 'primary' : 'ghost'}
                                onClick={() => setAction({ rental: row, intent: 'refund-deposit' })}
                              >
                                Refund
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="text-brand-600 text-[0.75rem] font-medium hover:underline"
                          >
                            View
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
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
          locale={organization.locale}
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
