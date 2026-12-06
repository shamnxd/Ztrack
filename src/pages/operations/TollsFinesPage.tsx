import { AlertTriangle, Banknote, CheckCircle2, Pencil, Plus, Receipt, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath, tollFineEditPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { resolveExpenseCategoryId } from '@/features/expenses/allocation'
import {
  useCreateLinkedExpense,
  useExpenseCategories,
  useExpenseLinks,
  useVehicleOptions,
} from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { sumByCurrency } from '@/features/finance/domain'
import { useRentalList } from '@/features/rentals/queries'
import {
  TOLL_KIND_LABELS,
  TOLL_KIND_OPTIONS,
  TOLL_STATUS_LABELS,
  TOLL_STATUS_OPTIONS,
  TOLL_STATUS_TONES,
  findMatchingRentalForTimestamp,
} from '@/features/tolls/domain'
import {
  useBillTollToRental,
  useDeleteTollOrFine,
  useTollsAndFines,
  useTollsPage,
} from '@/features/tolls/queries'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { TollAndFine, TollFineKind, TollFineStatus } from '@/types/database'

export function TollsFinesPage() {
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const canCreate = usePermission('tolls.create')
  const canUpdate = usePermission('tolls.update')
  const canUpdateRentals = usePermission('rentals.update')
  const canBill = canUpdate && canUpdateRentals
  const canDelete = usePermission('tolls.delete')
  const hasExpenses = usePlanFeature('expenses')
  const canRecordExpense = usePermission('expenses.create')

  const initialVehicleId = searchParams.get('vehicleId') ?? ''
  const initialRentalId = searchParams.get('rentalId') ?? ''
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'' | TollFineKind>('')
  const [statusFilter, setStatusFilter] = useState<'' | TollFineStatus>('')
  const [deleting, setDeleting] = useState<TollAndFine | null>(null)
  const [busyTollId, setBusyTollId] = useState<string | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const tollsQuery = useTollsAndFines()
  const pagedQuery = useTollsPage({
    search,
    kind: kindFilter,
    status: statusFilter,
    page,
  })
  const vehiclesQuery = useVehicleOptions()
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const categoriesQuery = useExpenseCategories()
  const expenseLinksQuery = useExpenseLinks(hasExpenses)
  const billToRental = useBillTollToRental()
  const deleteToll = useDeleteTollOrFine()
  const createLinkedExpense = useCreateLinkedExpense()

  const records = useMemo(() => tollsQuery.data ?? [], [tollsQuery.data])
  const rows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1

  const activeFilterCount = (kindFilter ? 1 : 0) + (statusFilter ? 1 : 0)
  const clearAllFilters = () => {
    setKindFilter('')
    setStatusFilter('')
    if (page !== 1) setPage(1)
  }

  const newTollQuery = new URLSearchParams()
  if (initialVehicleId) newTollQuery.set('vehicleId', initialVehicleId)
  if (initialRentalId) newTollQuery.set('rentalId', initialRentalId)
  const newTollHref = newTollQuery.toString()
    ? `${paths.tollsFinesNew}?${newTollQuery.toString()}`
    : paths.tollsFinesNew
  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
  const expenseLinks = expenseLinksQuery.data
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles])
  const rentalMap = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const unbilled = records.filter((r) => r.status === 'unbilled')
    const billed = records.filter((r) => r.status === 'billed_to_rental')
    const disputed = records.filter((r) => r.status === 'disputed')
    const absorbed = records.filter((r) => r.status === 'paid_by_agency')
    return {
      unbilledCount: unbilled.length,
      unbilledTotal: sumByCurrency(unbilled, (r) => r.amount_minor),
      billedTotal: sumByCurrency(billed, (r) => r.amount_minor),
      disputedCount: disputed.length,
      absorbedTotal: sumByCurrency(absorbed, (r) => r.amount_minor),
    }
  }, [records])

  const handleBill = async (record: TollAndFine) => {
    const matched =
      (record.rental_id ? rentalMap.get(record.rental_id) : null) ??
      findMatchingRentalForTimestamp(rentals, record.vehicle_id, record.occurred_at)

    if (!matched) {
      toast.toast({
        tone: 'info',
        title: 'Select a rental first',
        description:
          'No contract matched that timestamp automatically — choose one on the edit page.',
      })
      void navigate(tollFineEditPath(record.id))
      return
    }

    try {
      await billToRental.mutateAsync({ record, rentalId: matched.id })
      toast.success(
        'Billed to rental',
        `${formatMoney(record.amount_minor, record.currency, { locale: organization.locale })} added to ${matched.reference}.`,
      )
    } catch (cause) {
      toast.error('Could not bill charge to rental', toErrorMessage(cause))
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteToll.mutateAsync(deleting.id)
      toast.success('Entry deleted', deleting.description)
      setDeleting(null)
    } catch (cause) {
      toast.error('Could not delete entry', toErrorMessage(cause))
    }
  }

  const logTollExpense = async (record: TollAndFine) => {
    const preferredKeys =
      record.kind === 'toll'
        ? ['tolls', 'parking', 'other']
        : record.kind === 'parking_fine'
          ? ['fines', 'parking']
          : ['fines', 'tolls']
    const categoryId = resolveExpenseCategoryId(categories, preferredKeys)
    if (!categoryId) {
      toast.error('Missing category', 'Add an expense category before logging costs.')
      return
    }
    setBusyTollId(record.id)
    try {
      await createLinkedExpense.mutateAsync({
        values: {
          incurredOn: toIsoDateInTimeZone(new Date(record.occurred_at), organization.time_zone),
          description: record.description,
          amount: record.amount_minor,
          taxAmount: 0,
          taxRateBps: null,
          taxLabel: null,
          currency: record.currency,
          categoryId,
          allocation: 'vehicle',
          vehicleId: record.vehicle_id,
          rentalId: null,
          vendorId: null,
          paymentMethod: null,
          reference: record.reference_number,
          notes: record.authority_or_plaza ? `Authority: ${record.authority_or_plaza}` : null,
          odometer: null,
        },
        links: { tollFineId: record.id },
      })
      toast.success(
        'Expense recorded',
        `${formatMoney(record.amount_minor, record.currency, { locale: organization.locale })} logged to Fleet Expenses.`,
      )
    } catch (cause) {
      toast.error('Could not log expense', toErrorMessage(cause))
    } finally {
      setBusyTollId(null)
    }
  }

  if (searchParams.get('new') === '1' && canCreate) {
    return <Navigate to={newTollHref} replace />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tolls & traffic fines"
        description="Log highway tolls and traffic citations, auto-match them by timestamp, and pass them through to rental contracts."
        actions={
          canCreate ? (
            <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newTollHref}>
              Log toll or fine
            </ButtonLink>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={tollsQuery.isLoading}
        items={[
          {
            label: 'Unbilled recovery',
            value: formatMultiCurrency(kpis.unbilledTotal),
            hint: `${kpis.unbilledCount} entries awaiting pass-through`,
            icon: Receipt,
            tone: kpis.unbilledCount > 0 ? 'caution' : 'default',
          },
          {
            label: 'Billed to rentals',
            value: formatMultiCurrency(kpis.billedTotal),
            hint: 'Posted onto rental contract line items',
            icon: CheckCircle2,
            tone: 'positive',
          },
          {
            label: 'Disputed',
            value: String(kpis.disputedCount),
            hint: 'Under review with authority or customer',
            icon: AlertTriangle,
            tone: kpis.disputedCount > 0 ? 'critical' : 'default',
          },
          {
            label: 'Absorbed by agency',
            value: formatMultiCurrency(kpis.absorbedTotal),
            hint: 'Written off or non-recoverable fines',
            icon: Receipt,
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder="Search plate, contract #, citation #, plaza, or customer..."
        searchAriaLabel="Search tolls and fines"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label="Entry type">
          <Select
            aria-label="Filter by entry type"
            value={kindFilter}
            options={[
              { value: '', label: 'All types' },
              ...TOLL_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => {
              setKindFilter(e.target.value as '' | TollFineKind)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label="Status">
          <Select
            aria-label="Filter by toll status"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...TOLL_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | TollFineStatus)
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
              title="Tolls & fines could not be loaded"
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Receipt}
              title={
                records.length === 0 ? 'No tolls or fines logged' : 'No entries match these filters'
              }
              description={
                records.length === 0
                  ? 'Record FASTag tolls, parking tickets, or speeding notices and bill them straight to the active renter.'
                  : 'Clear the search or adjust status filters to view other records.'
              }
              action={
                records.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newTollHref}>
                    Log first toll or fine
                  </ButtonLink>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="w-12 py-2.5 ps-4 pe-2 text-start font-medium">
                    #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Vehicle & date
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Details
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Matched rental
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Amount
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {rows.map((record, index) => {
                  const vehicle = vehicleMap.get(record.vehicle_id)
                  const rental = record.rental_id ? rentalMap.get(record.rental_id) : undefined
                  const suggested =
                    !rental && record.status === 'unbilled'
                      ? findMatchingRentalForTimestamp(
                          rentals,
                          record.vehicle_id,
                          record.occurred_at,
                        )
                      : null

                  return (
                    <tr key={record.id} className="hover:bg-surface-muted/50">
                      <td data-numeric="" className="text-ink-subtle py-2.5 ps-4 pe-2 tabular-nums">
                        {serialStart + index}
                      </td>
                      <td className="px-4 py-2.5">
                        {vehicle ? (
                          <Link
                            to={vehicleDetailPath(vehicle.id)}
                            className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                          >
                            {vehicle.registration_plate}
                          </Link>
                        ) : (
                          <span className="text-ink-subtle">Unknown</span>
                        )}
                        <p className="text-ink-subtle text-xs">
                          {formatDate(new Date(record.occurred_at), {
                            locale: organization.locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{record.description}</p>
                        <p className="text-ink-subtle text-xs">
                          {TOLL_KIND_LABELS[record.kind]}
                          {record.authority_or_plaza ? ` · ${record.authority_or_plaza}` : ''}
                          {record.reference_number ? ` · #${record.reference_number}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {rental ? (
                          <>
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                            >
                              {rental.reference}
                            </Link>
                            <p className="text-ink-subtle">{rental.customer_name}</p>
                          </>
                        ) : suggested ? (
                          <div>
                            <span className="text-brand-700 font-medium">
                              Suggested: {suggested.reference}
                            </span>
                            <p className="text-ink-subtle">{suggested.customer_name}</p>
                          </div>
                        ) : (
                          <span className="text-ink-subtle">Unlinked</span>
                        )}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end font-medium">
                        {formatMoney(record.amount_minor, record.currency, {
                          locale: organization.locale,
                        })}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={TOLL_STATUS_TONES[record.status]}>
                            {TOLL_STATUS_LABELS[record.status]}
                          </Badge>
                          {expenseLinks?.tollFineIds.has(record.id) ? (
                            <Badge tone="info">In Expenses</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canBill &&
                          record.status === 'unbilled' &&
                          !record.rental_line_item_id ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={billToRental.isPending}
                              onClick={() => void handleBill(record)}
                            >
                              Bill to rental
                            </Button>
                          ) : null}
                          {hasExpenses &&
                          canRecordExpense &&
                          record.status === 'paid_by_agency' &&
                          !expenseLinks?.tollFineIds.has(record.id) ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyTollId === record.id}
                              onClick={() => void logTollExpense(record)}
                            >
                              <Banknote className="size-3.5" aria-hidden="true" />
                              Log expense
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${record.description}`}
                              onClick={() => void navigate(tollFineEditPath(record.id))}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${record.description}`}
                              onClick={() => setDeleting(record)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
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
            noun="entry"
            pluralNoun="entries"
            onPageChange={setPage}
          />
        </Card>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete toll or fine"
        description={
          deleting
            ? `Remove "${deleting.description}"? Any line item already posted to a contract remains on the contract.`
            : ''
        }
        confirmLabel="Delete entry"
        tone="danger"
        isPending={deleteToll.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
