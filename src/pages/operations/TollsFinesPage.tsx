import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  User,
} from 'lucide-react'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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
import { AP_STATUS_LABELS, AP_STATUS_TONES, sumByCurrency } from '@/features/finance/domain'
import { useApBills, useCreateApBill } from '@/features/finance/queries'
import { useOrgRentalVehicleAssignments, useRentalList } from '@/features/rentals/queries'
import { TollCustomerMatchDialog } from '@/features/tolls/components/TollCustomerMatchDialog'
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
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  ApBill,
  RentalBoardEntry,
  TollAndFine,
  TollFineKind,
  TollFineStatus,
} from '@/types/database'

export function TollsFinesPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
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
  const hasPayables = usePlanFeature('accounts_payable')
  const canViewPayables = usePermission('payables.view') && hasPayables
  const canCreatePayable = usePermission('payables.create') && hasPayables

  const initialVehicleId = searchParams.get('vehicleId') ?? ''
  const initialRentalId = searchParams.get('rentalId') ?? ''
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<'' | TollFineKind>('')
  const [statusFilter, setStatusFilter] = useState<'' | TollFineStatus>('')
  const [deleting, setDeleting] = useState<TollAndFine | null>(null)
  const [inspectingToll, setInspectingToll] = useState<TollAndFine | null>(null)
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
  const orgAssignmentsQuery = useOrgRentalVehicleAssignments()
  const categoriesQuery = useExpenseCategories()
  const expenseLinksQuery = useExpenseLinks(hasExpenses)
  const apBillsQuery = useApBills(canViewPayables)
  const billToRental = useBillTollToRental()
  const deleteToll = useDeleteTollOrFine()
  const createLinkedExpense = useCreateLinkedExpense()
  const createApBill = useCreateApBill()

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
  const apBills = useMemo(() => apBillsQuery.data ?? [], [apBillsQuery.data])
  const billByTollId = useMemo(() => {
    const map = new Map<string, ApBill>()
    for (const bill of apBills) {
      if (bill.toll_fine_id && bill.status !== 'voided') {
        map.set(bill.toll_fine_id, bill)
      }
    }
    return map
  }, [apBills])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale }))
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

  const handleBillRental = async (record: TollAndFine, matched: RentalBoardEntry) => {
    try {
      const updated = await billToRental.mutateAsync({ record, rentalId: matched.id })
      if (inspectingToll?.id === record.id) {
        setInspectingToll(updated)
      }
      toast.success(
        'Billed to rental',
        `${formatMoney(record.amount_minor, record.currency, { locale })} added to ${matched.reference}.`,
      )
    } catch (cause) {
      toast.error('Could not bill charge to rental', toErrorMessage(cause))
    }
  }

  const handleBill = async (record: TollAndFine) => {
    const matched =
      (record.rental_id ? rentalMap.get(record.rental_id) : null) ??
      findMatchingRentalForTimestamp(
        rentals,
        record.vehicle_id,
        record.occurred_at,
        orgAssignmentsQuery.data,
      )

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

    await handleBillRental(record, matched)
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
        `${formatMoney(record.amount_minor, record.currency, { locale })} logged to Fleet Expenses.`,
      )
    } catch (cause) {
      toast.error('Could not log expense', toErrorMessage(cause))
    } finally {
      setBusyTollId(null)
    }
  }

  const sendTollToAp = async (record: TollAndFine) => {
    const preferredKeys =
      record.kind === 'toll'
        ? ['tolls', 'parking', 'other']
        : record.kind === 'parking_fine'
          ? ['fines', 'parking']
          : ['fines', 'tolls']
    const categoryId = resolveExpenseCategoryId(categories, preferredKeys)
    const issuedOn = toIsoDateInTimeZone(new Date(record.occurred_at), organization.time_zone)
    setBusyTollId(record.id)
    try {
      await createApBill.mutateAsync({
        vendorId: null,
        driverId: record.driver_id,
        vehicleId: record.vehicle_id,
        categoryId,
        tollFineId: record.id,
        payeeName: record.authority_or_plaza || 'Traffic / Toll Authority',
        billNumber: record.reference_number,
        description: record.description,
        currency: record.currency,
        issuedOn,
        dueOn: record.due_on && record.due_on >= issuedOn ? record.due_on : issuedOn,
        totalMinor: record.amount_minor,
        notes: record.notes,
      })
      toast.success(
        'Added to Accounts Payable',
        `${record.description} queued as an unpaid payable.`,
      )
    } catch (cause) {
      toast.error('Could not create AP bill', toErrorMessage(cause))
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
        title={t('workspace.pages.tollsTitle')}
        description={t('workspace.pages.tollsDesc')}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newTollHref}>
              {t('workspace.extra.fleetOpsUi.logTollOrFine')}
            </ButtonLink>
          ) : undefined
        }
      />

      {tollsQuery.isLoading || records.length > 0 ? (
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
      ) : null}

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder="Search tolls & fines"
        searchAriaLabel="Search tolls and fines"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
        filterGridClassName="lg:grid-cols-2"
      >
        <Field label={t('workspace.extra.fleetOpsUi.entryType')}>
          <Select
            aria-label={t('workspace.extra.fleetOpsUi.entryType')}
            value={kindFilter}
            options={[
              { value: '', label: t('workspace.extra.fleetOpsUi.allTripTypes') },
              ...TOLL_KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => {
              setKindFilter(e.target.value as '' | TollFineKind)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('common.status')}>
          <Select
            aria-label={t('common.status')}
            value={statusFilter}
            options={[
              { value: '', label: t('workspace.ui.allStatuses') },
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
        <Card className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle border-b text-xs tracking-wide uppercase">
                  <th
                    scope="col"
                    className="w-10 py-2.5 ps-4 pe-2 text-start font-medium whitespace-nowrap"
                  >
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Vehicle &amp; date
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Details
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium whitespace-nowrap lg:table-cell"
                  >
                    Matched rental
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    Amount
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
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
                          orgAssignmentsQuery.data,
                        )
                      : null
                  const showBill =
                    canBill &&
                    (record.status === 'unbilled' || record.status === 'billed_to_rental') &&
                    !record.rental_line_item_id
                  const showLogExpense =
                    hasExpenses &&
                    canRecordExpense &&
                    record.status === 'paid_by_agency' &&
                    !expenseLinks?.tollFineIds.has(record.id)
                  const linkedBill = billByTollId.get(record.id)
                  const showSendToAp =
                    canCreatePayable &&
                    record.status !== 'paid_by_agency' &&
                    record.status !== 'waived' &&
                    !linkedBill

                  return (
                    <tr key={record.id} className="hover:bg-surface-muted/50">
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 whitespace-nowrap tabular-nums"
                      >
                        {serialStart + index}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {vehicle ? (
                          <Link
                            to={vehicleDetailPath(vehicle.id)}
                            className="identifier text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                          >
                            {vehicle.registration_plate}
                          </Link>
                        ) : (
                          <span className="text-ink-subtle">Unknown</span>
                        )}
                        <p className="text-ink-subtle text-xs">
                          {formatDate(new Date(record.occurred_at), {
                            locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <p className="text-ink truncate font-medium">{record.description}</p>
                        <p className="text-ink-subtle truncate text-xs">
                          {TOLL_KIND_LABELS[record.kind]}
                          {record.authority_or_plaza ? ` · ${record.authority_or_plaza}` : ''}
                          {record.reference_number ? ` · #${record.reference_number}` : ''}
                        </p>
                        {rental ? (
                          <p className="text-ink-subtle flex items-center gap-1 truncate text-xs lg:hidden">
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="identifier text-brand-700 hover:underline"
                            >
                              {rental.reference}
                            </Link>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => setInspectingToll(record)}
                              className="hover:text-brand-700 truncate underline-offset-2 hover:underline"
                            >
                              {rental.customer_name}
                            </button>
                          </p>
                        ) : suggested ? (
                          <button
                            type="button"
                            onClick={() => setInspectingToll(record)}
                            className="text-brand-700 block truncate text-xs font-medium hover:underline lg:hidden"
                          >
                            Suggested: {suggested.reference} · {suggested.customer_name}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setInspectingToll(record)}
                            className="text-ink-muted hover:text-brand-700 inline-flex items-center gap-1 text-xs font-medium hover:underline lg:hidden"
                          >
                            <Search className="size-3 shrink-0" aria-hidden="true" />
                            <span>Find customer</span>
                          </button>
                        )}
                      </td>
                      <td className="hidden px-3 py-2.5 text-xs whitespace-nowrap lg:table-cell">
                        {rental ? (
                          <>
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="identifier text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                            >
                              {rental.reference}
                            </Link>
                            <button
                              type="button"
                              onClick={() => setInspectingToll(record)}
                              className="text-ink-subtle hover:text-brand-700 mt-0.5 flex items-center gap-1 text-start underline-offset-2 hover:underline"
                            >
                              <User className="size-3 shrink-0" aria-hidden="true" />
                              <span>{rental.customer_name}</span>
                            </button>
                          </>
                        ) : suggested ? (
                          <button
                            type="button"
                            onClick={() => setInspectingToll(record)}
                            className="group block text-start"
                          >
                            <span className="text-brand-700 font-medium underline-offset-2 group-hover:underline">
                              Suggested: {suggested.reference}
                            </span>
                            <span className="text-ink-subtle group-hover:text-ink mt-0.5 flex items-center gap-1">
                              <User className="size-3 shrink-0" aria-hidden="true" />
                              <span>{suggested.customer_name}</span>
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setInspectingToll(record)}
                            className="text-ink-muted hover:text-brand-700 inline-flex items-center gap-1 py-0.5 font-medium underline-offset-2 hover:underline"
                          >
                            <Search className="size-3 shrink-0" aria-hidden="true" />
                            <span>Find customer</span>
                          </button>
                        )}
                      </td>
                      <td className="numeric px-3 py-2.5 text-end font-medium whitespace-nowrap">
                        {formatMoney(record.amount_minor, record.currency, {
                          locale,
                        })}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={TOLL_STATUS_TONES[record.status]}>
                            {TOLL_STATUS_LABELS[record.status]}
                          </Badge>
                          {linkedBill ? (
                            <Link to={paths.payables}>
                              <Badge tone={AP_STATUS_TONES[linkedBill.status]}>
                                Payable · {AP_STATUS_LABELS[linkedBill.status]}
                              </Badge>
                            </Link>
                          ) : null}
                          {expenseLinks?.tollFineIds.has(record.id) ? (
                            <Badge tone="info">In Expenses</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {showBill ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={billToRental.isPending}
                              onClick={() => void handleBill(record)}
                            >
                              Bill to rental
                            </Button>
                          ) : showLogExpense ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyTollId === record.id}
                              onClick={() => void logTollExpense(record)}
                            >
                              <Banknote className="size-3.5" aria-hidden="true" />
                              Log expense
                            </Button>
                          ) : showSendToAp ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyTollId === record.id}
                              onClick={() => void sendTollToAp(record)}
                            >
                              Add to Payables
                            </Button>
                          ) : null}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Actions for ${record.description}`}
                                className="size-8 p-0"
                              >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setInspectingToll(record)}>
                                <User aria-hidden="true" />
                                Check customer match
                              </DropdownMenuItem>
                              {showSendToAp ? (
                                <DropdownMenuItem onSelect={() => void sendTollToAp(record)}>
                                  <Banknote aria-hidden="true" />
                                  Add to Payables
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate ? (
                                <DropdownMenuItem
                                  onSelect={() => void navigate(tollFineEditPath(record.id))}
                                >
                                  <Pencil aria-hidden="true" />
                                  Edit
                                </DropdownMenuItem>
                              ) : null}
                              {canDelete ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    tone="critical"
                                    onSelect={() => setDeleting(record)}
                                  >
                                    <Trash2 aria-hidden="true" />
                                    Delete
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {rows.map((record) => {
              const vehicle = vehicleMap.get(record.vehicle_id)
              const rental = record.rental_id ? rentalMap.get(record.rental_id) : undefined
              const suggested =
                !rental && record.status === 'unbilled'
                  ? findMatchingRentalForTimestamp(
                      rentals,
                      record.vehicle_id,
                      record.occurred_at,
                      orgAssignmentsQuery.data,
                    )
                  : null
              const showBill =
                canBill &&
                (record.status === 'unbilled' || record.status === 'billed_to_rental') &&
                !record.rental_line_item_id
              const showLogExpense =
                hasExpenses &&
                canRecordExpense &&
                record.status === 'paid_by_agency' &&
                !expenseLinks?.tollFineIds.has(record.id)
              const linkedBill = billByTollId.get(record.id)
              const showSendToAp =
                canCreatePayable &&
                record.status !== 'paid_by_agency' &&
                record.status !== 'waived' &&
                !linkedBill

              return (
                <li key={record.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-ink truncate text-[0.875rem] font-semibold">
                        {record.description}
                      </p>
                      <p className="text-ink-subtle text-xs">
                        {vehicle ? (
                          <Link
                            to={vehicleDetailPath(vehicle.id)}
                            className="identifier text-ink hover:underline"
                          >
                            {vehicle.registration_plate}
                          </Link>
                        ) : (
                          'Unknown'
                        )}{' '}
                        ·{' '}
                        {formatDate(new Date(record.occurred_at), {
                          locale,
                          timeZone: organization.time_zone,
                        })}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        data-numeric=""
                        className="text-ink text-[0.9375rem] font-semibold whitespace-nowrap"
                      >
                        {formatMoney(record.amount_minor, record.currency, {
                          locale,
                        })}
                      </span>
                      <Badge tone={TOLL_STATUS_TONES[record.status]}>
                        {TOLL_STATUS_LABELS[record.status]}
                      </Badge>
                      {linkedBill ? (
                        <Link to={paths.payables}>
                          <Badge tone={AP_STATUS_TONES[linkedBill.status]}>
                            Payable · {AP_STATUS_LABELS[linkedBill.status]}
                          </Badge>
                        </Link>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="text-ink-subtle">
                      {TOLL_KIND_LABELS[record.kind]}
                      {record.authority_or_plaza ? ` · ${record.authority_or_plaza}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setInspectingToll(record)}
                      className="text-brand-700 inline-flex items-center gap-1 font-medium hover:underline"
                    >
                      <User className="size-3 shrink-0" aria-hidden="true" />
                      <span>
                        {rental
                          ? `${rental.reference} · ${rental.customer_name}`
                          : suggested
                            ? `Suggested: ${suggested.customer_name}`
                            : 'Find customer'}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {showBill ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={billToRental.isPending}
                          onClick={() => void handleBill(record)}
                        >
                          Bill to rental
                        </Button>
                      ) : showLogExpense ? (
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
                      {showSendToAp ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={busyTollId === record.id}
                          onClick={() => void sendTollToAp(record)}
                        >
                          Add to Payables
                        </Button>
                      ) : null}
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Actions for ${record.description}`}
                          className="size-8 p-0"
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setInspectingToll(record)}>
                          <User aria-hidden="true" />
                          Check customer match
                        </DropdownMenuItem>
                        {canUpdate ? (
                          <DropdownMenuItem
                            onSelect={() => void navigate(tollFineEditPath(record.id))}
                          >
                            <Pencil aria-hidden="true" />
                            Edit
                          </DropdownMenuItem>
                        ) : null}
                        {canDelete ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem tone="critical" onSelect={() => setDeleting(record)}>
                              <Trash2 aria-hidden="true" />
                              Delete
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              )
            })}
          </ul>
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

      <TollCustomerMatchDialog
        record={inspectingToll}
        vehicle={inspectingToll ? vehicleMap.get(inspectingToll.vehicle_id) : undefined}
        cachedRentals={rentals}
        canUpdate={canUpdate}
        canBill={canBill}
        isBillingPending={billToRental.isPending}
        onOpenChange={(open) => !open && setInspectingToll(null)}
        onBillToRental={handleBillRental}
      />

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
