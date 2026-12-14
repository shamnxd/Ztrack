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
        t('workspace.extra.opsFinancingDeep.billedToRentalToast'),
        t('workspace.extra.opsFinancingDeep.addedToRentalDesc', {
          amount: formatMoney(record.amount_minor, record.currency, { locale }),
          reference: matched.reference,
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotBillRentalToast'),
        toErrorMessage(cause),
      )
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
        title: t('workspace.extra.opsFinancingDeep.selectRentalFirstToast'),
        description: t('workspace.extra.opsFinancingDeep.selectRentalFirstDesc'),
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
      toast.success(t('workspace.extra.opsFinancingDeep.entryDeletedToast'), deleting.description)
      setDeleting(null)
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotDeleteEntryToast'),
        toErrorMessage(cause),
      )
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
      toast.error(
        t('workspace.extra.opsFinancingDeep.missingCategoryToast'),
        t('workspace.extra.opsFinancingDeep.addExpenseCategoryToastDesc'),
      )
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
          notes: record.authority_or_plaza
            ? t('workspace.extra.opsFinancingDeep.authorityNotePrefix', {
                authority: record.authority_or_plaza,
              })
            : null,
          odometer: null,
        },
        links: { tollFineId: record.id },
      })
      toast.success(
        t('workspace.extra.opsFinancingDeep.expenseRecordedToast'),
        t('workspace.extra.opsFinancingDeep.loggedToFleetExpensesDesc', {
          amount: formatMoney(record.amount_minor, record.currency, { locale }),
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotLogExpenseToast'),
        toErrorMessage(cause),
      )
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
        payeeName:
          record.authority_or_plaza ||
          t('workspace.extra.opsFinancingDeep.defaultTollAuthorityPayee'),
        billNumber: record.reference_number,
        description: record.description,
        currency: record.currency,
        issuedOn,
        dueOn: record.due_on && record.due_on >= issuedOn ? record.due_on : issuedOn,
        totalMinor: record.amount_minor,
        notes: record.notes,
      })
      toast.success(
        t('workspace.extra.opsFinancingDeep.addedToApToast'),
        t('workspace.extra.opsFinancingDeep.queuedUnpaidPayableDesc', {
          description: record.description,
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotCreateApBillToast'),
        toErrorMessage(cause),
      )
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
              label: t('workspace.extra.opsFinancingDeep.kpiUnbilledRecovery'),
              value: formatMultiCurrency(kpis.unbilledTotal),
              hint: t('workspace.extra.opsFinancingDeep.kpiUnbilledRecoveryHint', {
                count: kpis.unbilledCount,
              }),
              icon: Receipt,
              tone: kpis.unbilledCount > 0 ? 'caution' : 'default',
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiBilledToRentals'),
              value: formatMultiCurrency(kpis.billedTotal),
              hint: t('workspace.extra.opsFinancingDeep.kpiBilledToRentalsHint'),
              icon: CheckCircle2,
              tone: 'positive',
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiDisputed'),
              value: String(kpis.disputedCount),
              hint: t('workspace.extra.opsFinancingDeep.kpiDisputedHint'),
              icon: AlertTriangle,
              tone: kpis.disputedCount > 0 ? 'critical' : 'default',
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiAbsorbedByAgency'),
              value: formatMultiCurrency(kpis.absorbedTotal),
              hint: t('workspace.extra.opsFinancingDeep.kpiAbsorbedByAgencyHint'),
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
        searchPlaceholder={t('workspace.extra.opsFinancingDeep.searchTollsPlaceholder')}
        searchAriaLabel={t('workspace.extra.opsFinancingDeep.searchTollsAria')}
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
              title={t('workspace.extra.opsFinancingDeep.tollsLoadError')}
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
                records.length === 0
                  ? t('workspace.extra.opsFinancingDeep.noTollsTitle')
                  : t('workspace.extra.opsFinancingDeep.noMatchingTollsTitle')
              }
              description={
                records.length === 0
                  ? t('workspace.extra.opsFinancingDeep.noTollsDesc')
                  : t('workspace.extra.opsFinancingDeep.noMatchingTollsDesc')
              }
              action={
                records.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newTollHref}>
                    {t('workspace.extra.opsFinancingDeep.logFirstTollBtn')}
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
                    {t('workspace.extra.opsFinancingDeep.colVehicleAndDate')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.opsFinancingDeep.colDetails')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium whitespace-nowrap lg:table-cell"
                  >
                    {t('workspace.extra.opsFinancingDeep.colMatchedRental')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.opsFinancingDeep.colAmount')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.opsFinancingDeep.statusLabel')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    <span className="sr-only">
                      {t('workspace.extra.opsFinancingDeep.actionsSrOnly')}
                    </span>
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
                          <span className="text-ink-subtle">
                            {t('workspace.extra.opsFinancingDeep.unknownLabel')}
                          </span>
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
                            {t('workspace.extra.opsFinancingDeep.suggestedRentalPrefix', {
                              value: `${suggested.reference} · ${suggested.customer_name}`,
                            })}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setInspectingToll(record)}
                            className="text-ink-muted hover:text-brand-700 inline-flex items-center gap-1 text-xs font-medium hover:underline lg:hidden"
                          >
                            <Search className="size-3 shrink-0" aria-hidden="true" />
                            <span>{t('workspace.extra.opsFinancingDeep.findCustomerBtn')}</span>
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
                              {t('workspace.extra.opsFinancingDeep.suggestedRentalPrefix', {
                                value: suggested.reference,
                              })}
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
                            <span>{t('workspace.extra.opsFinancingDeep.findCustomerBtn')}</span>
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
                                {t('workspace.extra.opsFinancingDeep.payableBadgePrefix', {
                                  status: AP_STATUS_LABELS[linkedBill.status],
                                })}
                              </Badge>
                            </Link>
                          ) : null}
                          {expenseLinks?.tollFineIds.has(record.id) ? (
                            <Badge tone="info">
                              {t('workspace.extra.opsFinancingDeep.inExpensesBadge')}
                            </Badge>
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
                              {t('workspace.extra.opsFinancingDeep.billToRentalBtn')}
                            </Button>
                          ) : showLogExpense ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyTollId === record.id}
                              onClick={() => void logTollExpense(record)}
                            >
                              <Banknote className="size-3.5" aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.logExpenseBtn')}
                            </Button>
                          ) : showSendToAp ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyTollId === record.id}
                              onClick={() => void sendTollToAp(record)}
                            >
                              {t('workspace.extra.opsFinancingDeep.addToPayablesBtn')}
                            </Button>
                          ) : null}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={t(
                                  'workspace.extra.opsFinancingDeep.actionsForNamedAria',
                                  {
                                    name: record.description,
                                  },
                                )}
                                className="size-8 p-0"
                              >
                                <MoreHorizontal className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setInspectingToll(record)}>
                                <User aria-hidden="true" />
                                {t('workspace.extra.opsFinancingDeep.checkCustomerMatchBtn')}
                              </DropdownMenuItem>
                              {showSendToAp ? (
                                <DropdownMenuItem onSelect={() => void sendTollToAp(record)}>
                                  <Banknote aria-hidden="true" />
                                  {t('workspace.extra.opsFinancingDeep.addToPayablesBtn')}
                                </DropdownMenuItem>
                              ) : null}
                              {canUpdate ? (
                                <DropdownMenuItem
                                  onSelect={() => void navigate(tollFineEditPath(record.id))}
                                >
                                  <Pencil aria-hidden="true" />
                                  {t('workspace.extra.opsFinancingDeep.editBtn')}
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
                                    {t('workspace.extra.opsFinancingDeep.deleteBtn')}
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
                          t('workspace.extra.opsFinancingDeep.unknownLabel')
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
                            {t('workspace.extra.opsFinancingDeep.payableBadgePrefix', {
                              status: AP_STATUS_LABELS[linkedBill.status],
                            })}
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
                            ? t('workspace.extra.opsFinancingDeep.suggestedRentalPrefix', {
                                value: suggested.customer_name,
                              })
                            : t('workspace.extra.opsFinancingDeep.findCustomerBtn')}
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
                          {t('workspace.extra.opsFinancingDeep.billToRentalBtn')}
                        </Button>
                      ) : showLogExpense ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={busyTollId === record.id}
                          onClick={() => void logTollExpense(record)}
                        >
                          <Banknote className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.opsFinancingDeep.logExpenseBtn')}
                        </Button>
                      ) : null}
                      {showSendToAp ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={busyTollId === record.id}
                          onClick={() => void sendTollToAp(record)}
                        >
                          {t('workspace.extra.opsFinancingDeep.addToPayablesBtn')}
                        </Button>
                      ) : null}
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('workspace.extra.opsFinancingDeep.actionsForNamedAria', {
                            name: record.description,
                          })}
                          className="size-8 p-0"
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setInspectingToll(record)}>
                          <User aria-hidden="true" />
                          {t('workspace.extra.opsFinancingDeep.checkCustomerMatchBtn')}
                        </DropdownMenuItem>
                        {canUpdate ? (
                          <DropdownMenuItem
                            onSelect={() => void navigate(tollFineEditPath(record.id))}
                          >
                            <Pencil aria-hidden="true" />
                            {t('workspace.extra.opsFinancingDeep.editBtn')}
                          </DropdownMenuItem>
                        ) : null}
                        {canDelete ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem tone="critical" onSelect={() => setDeleting(record)}>
                              <Trash2 aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.deleteBtn')}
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
        title={t('workspace.extra.opsFinancingDeep.deleteTollTitle')}
        description={
          deleting
            ? t('workspace.extra.opsFinancingDeep.deleteTollDesc', {
                description: deleting.description,
              })
            : ''
        }
        confirmLabel={t('workspace.extra.opsFinancingDeep.deleteEntryBtn')}
        tone="danger"
        isPending={deleteToll.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
