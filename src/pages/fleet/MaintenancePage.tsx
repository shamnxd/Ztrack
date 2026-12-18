import {
  Banknote,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Trash2,
  Wrench,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import { maintenanceEditPath, paths, vehicleDetailPath } from '@/app/routes/paths'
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
  useExpenseVendors,
  useVehicleOptions,
} from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { sumByCurrency } from '@/features/finance/domain'
import { useApBills, useCreateApBill } from '@/features/finance/queries'
import {
  MAINTENANCE_SERVICE_TYPE_LABELS,
  MAINTENANCE_SERVICE_TYPE_OPTIONS,
  MAINTENANCE_STATUS_LABELS,
  MAINTENANCE_STATUS_OPTIONS,
  MAINTENANCE_STATUS_TONES,
} from '@/features/fleet-ops/domain'
import {
  useDeleteMaintenanceRecord,
  useMaintenancePage,
  useMaintenanceRecords,
  useServiceComponents,
  useUpdateMaintenanceRecord,
} from '@/features/fleet-ops/queries'
import { ServiceComponentsDialog } from '@/features/fleet-ops/components/ServiceComponentsDialog'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { MaintenanceRecord, MaintenanceServiceType, MaintenanceStatus } from '@/types/database'

export function MaintenancePage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const nowMs = useNow()
  const today = useMemo(
    () => toIsoDateInTimeZone(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )

  const canCreate = usePermission('maintenance.create')
  const canUpdate = usePermission('maintenance.update')
  const canDelete = usePermission('maintenance.delete')
  const canRecordExpense = usePermission('expenses.create')
  const hasExpenses = usePlanFeature('expenses')
  const canViewPayables = usePermission('payables.view')
  const canCreatePayable = usePermission('payables.create')

  const initialVehicleId = searchParams.get('vehicleId') ?? ''
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | MaintenanceStatus>('')
  const [typeFilter, setTypeFilter] = useState<'' | MaintenanceServiceType | `component:${string}`>(
    '',
  )
  const [vehicleFilter, setVehicleFilter] = useState(initialVehicleId)
  const [deleting, setDeleting] = useState<MaintenanceRecord | null>(null)
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null)
  const [isComponentsOpen, setIsComponentsOpen] = useState(false)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const selectedComponentId = typeFilter.startsWith('component:')
    ? typeFilter.slice('component:'.length)
    : undefined
  const selectedServiceType: '' | MaintenanceServiceType =
    typeFilter && !typeFilter.startsWith('component:') ? (typeFilter as MaintenanceServiceType) : ''

  const recordsQuery = useMaintenanceRecords()
  const componentsQuery = useServiceComponents()
  const pagedQuery = useMaintenancePage({
    search,
    status: statusFilter,
    serviceType: selectedServiceType,
    componentId: selectedComponentId,
    vehicleId: vehicleFilter,
    page,
  })
  const vehiclesQuery = useVehicleOptions()
  const vendorsQuery = useExpenseVendors()
  const categoriesQuery = useExpenseCategories()
  const expenseLinksQuery = useExpenseLinks(hasExpenses)
  const apBillsQuery = useApBills(canViewPayables)
  const updateRecord = useUpdateMaintenanceRecord()
  const deleteRecord = useDeleteMaintenanceRecord()
  const createLinkedExpense = useCreateLinkedExpense()
  const createApBill = useCreateApBill()

  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])
  const rows = pagedQuery.data?.rows ?? []
  const total = pagedQuery.data?.total ?? 0
  const pageCount = pagedQuery.data?.pageCount ?? 1
  const pageSize = pagedQuery.data?.pageSize ?? 25
  const serialStart = (page - 1) * pageSize + 1

  const activeFilterCount = (statusFilter ? 1 : 0) + (typeFilter ? 1 : 0) + (vehicleFilter ? 1 : 0)
  const clearAllFilters = () => {
    setStatusFilter('')
    setTypeFilter('')
    setVehicleFilter('')
    if (page !== 1) setPage(1)
  }

  const newJobHref =
    vehicleFilter || initialVehicleId
      ? `${paths.maintenanceNew}?vehicleId=${vehicleFilter || initialVehicleId}`
      : paths.maintenanceNew
  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const vendors = useMemo(() => vendorsQuery.data ?? [], [vendorsQuery.data])
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data])
  const apBills = useMemo(() => apBillsQuery.data ?? [], [apBillsQuery.data])
  const expenseLinks = expenseLinksQuery.data
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles])
  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors])
  const components = useMemo(() => componentsQuery.data ?? [], [componentsQuery.data])
  const componentMap = useMemo(() => new Map(components.map((c) => [c.id, c])), [components])
  const formatRecordServiceType = (record: MaintenanceRecord): string =>
    (record.component_id ? componentMap.get(record.component_id)?.name : undefined) ??
    MAINTENANCE_SERVICE_TYPE_LABELS[record.service_type]
  const billByMaintenanceId = useMemo(() => {
    const map = new Map<string, (typeof apBills)[number]>()
    for (const bill of apBills) {
      if (bill.maintenance_record_id && bill.status !== 'voided') {
        map.set(bill.maintenance_record_id, bill)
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
    const scheduledCount = records.filter((r) => r.status === 'scheduled').length
    const inWorkshopCount = records.filter((r) => r.status === 'in_progress').length
    const dueFollowupCount = records.filter(
      (r) => r.status !== 'cancelled' && r.next_service_on && r.next_service_on >= today,
    ).length
    const completedSpend = sumByCurrency(
      records.filter((r) => r.status === 'completed'),
      (r) => r.actual_cost_minor,
    )
    return { scheduledCount, inWorkshopCount, dueFollowupCount, completedSpend }
  }, [records, today])

  const quickTransition = async (record: MaintenanceRecord, nextStatus: MaintenanceStatus) => {
    try {
      await updateRecord.mutateAsync({
        recordId: record.id,
        input: {
          vehicleId: record.vehicle_id,
          vendorId: record.vendor_id,
          componentId: record.component_id ?? null,
          serviceType: record.service_type,
          status: nextStatus,
          title: record.title,
          description: record.description,
          workshopName: record.workshop_name,
          scheduledOn: record.scheduled_on,
          completedOn:
            nextStatus === 'completed' ? record.completed_on || today : record.completed_on,
          odometerKm: record.odometer_km,
          nextServiceOn: record.next_service_on,
          nextServiceOdometerKm: record.next_service_odometer_km,
          currency: record.currency,
          estimatedCostMinor: record.estimated_cost_minor,
          actualCostMinor: record.actual_cost_minor,
          notes: record.notes,
        },
      })
      toast.success(
        t('workspace.extra.opsFinancingDeep.maintenanceStatusUpdatedToast'),
        t('workspace.extra.opsFinancingDeep.maintenanceMarkedStatusDesc', {
          title: record.title,
          status: MAINTENANCE_STATUS_LABELS[nextStatus].toLowerCase(),
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotUpdateJobToast'),
        toErrorMessage(cause),
      )
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteRecord.mutateAsync(deleting.id)
      toast.success(t('workspace.extra.opsFinancingDeep.maintenanceRemovedToast'), deleting.title)
      setDeleting(null)
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotDeleteJobToast'),
        toErrorMessage(cause),
      )
    }
  }

  const maintenanceCategoryKeys = (serviceType: MaintenanceServiceType): readonly string[] => {
    if (serviceType === 'tire') return ['tyres', 'maintenance']
    if (serviceType === 'repair' || serviceType === 'bodywork') return ['repair', 'maintenance']
    return ['maintenance', 'repair']
  }

  const logMaintenanceExpense = async (record: MaintenanceRecord) => {
    const categoryId = resolveExpenseCategoryId(
      categories,
      maintenanceCategoryKeys(record.service_type),
    )
    if (!categoryId) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.missingCategoryToast'),
        t('workspace.extra.opsFinancingDeep.addExpenseCategoryToastDesc'),
      )
      return
    }
    setBusyRecordId(record.id)
    try {
      await createLinkedExpense.mutateAsync({
        values: {
          incurredOn: record.completed_on || today,
          description: record.title,
          amount: record.actual_cost_minor,
          taxAmount: 0,
          taxRateBps: null,
          taxLabel: null,
          currency: record.currency,
          categoryId,
          allocation: 'vehicle',
          vehicleId: record.vehicle_id,
          rentalId: null,
          vendorId: record.vendor_id,
          paymentMethod: null,
          reference: null,
          notes: record.workshop_name
            ? t('workspace.extra.opsFinancingDeep.maintenanceWorkshopNotePrefix', {
                name: record.workshop_name,
              })
            : null,
          odometer: record.odometer_km,
        },
        links: { maintenanceRecordId: record.id },
      })
      toast.success(
        t('workspace.extra.opsFinancingDeep.expenseRecordedToast'),
        t('workspace.extra.opsFinancingDeep.maintenanceCostLoggedDesc', {
          amount: formatMoney(record.actual_cost_minor, record.currency, { locale }),
          title: record.title,
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotLogExpenseToast'),
        toErrorMessage(cause),
      )
    } finally {
      setBusyRecordId(null)
    }
  }

  const sendMaintenanceToAp = async (record: MaintenanceRecord) => {
    const categoryId = resolveExpenseCategoryId(
      categories,
      maintenanceCategoryKeys(record.service_type),
    )
    const vendorName = record.vendor_id ? vendorMap.get(record.vendor_id)?.name : undefined
    const issuedOn = record.completed_on || today
    setBusyRecordId(record.id)
    try {
      await createApBill.mutateAsync({
        vendorId: record.vendor_id,
        driverId: null,
        vehicleId: record.vehicle_id,
        categoryId,
        maintenanceRecordId: record.id,
        payeeName:
          record.workshop_name ||
          vendorName ||
          t('workspace.extra.opsFinancingDeep.defaultWorkshopPayee'),
        billNumber: null,
        description: record.title,
        currency: record.currency,
        issuedOn,
        dueOn: issuedOn,
        totalMinor: record.actual_cost_minor,
        notes: record.notes,
      })
      toast.success(
        t('workspace.extra.opsFinancingDeep.sentToApToast'),
        t('workspace.extra.opsFinancingDeep.queuedVendorPayableDesc', {
          title: record.title,
        }),
      )
    } catch (cause) {
      toast.error(
        t('workspace.extra.opsFinancingDeep.couldNotCreateApBillToast'),
        toErrorMessage(cause),
      )
    } finally {
      setBusyRecordId(null)
    }
  }

  if (searchParams.get('new') === '1' && canCreate) {
    return <Navigate to={newJobHref} replace />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.maintenanceTitle')}
        description={t('workspace.pages.maintenanceDesc')}
        actions={
          canCreate || canUpdate ? (
            <div className="flex flex-wrap items-center gap-2">
              {canCreate || canUpdate ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leadingIcon={<Wrench />}
                  onClick={() => setIsComponentsOpen(true)}
                >
                  {t('workspace.extra.opsFinancingDeep.serviceComponentsBtn')}
                </Button>
              ) : null}
              {canCreate ? (
                <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newJobHref}>
                  {t('workspace.extra.fleetOpsUi.newMaintenanceJob')}
                </ButtonLink>
              ) : null}
            </div>
          ) : undefined
        }
      />

      {recordsQuery.isLoading || records.length > 0 ? (
        <KpiStrip
          isLoading={recordsQuery.isLoading}
          items={[
            {
              label: t('workspace.extra.opsFinancingDeep.kpiScheduled'),
              value: String(kpis.scheduledCount),
              hint: t('workspace.extra.opsFinancingDeep.kpiScheduledHint'),
              icon: CalendarClock,
              tone: kpis.scheduledCount > 0 ? 'brand' : 'default',
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiInWorkshop'),
              value: String(kpis.inWorkshopCount),
              hint: t('workspace.extra.opsFinancingDeep.kpiInWorkshopHint'),
              icon: Wrench,
              tone: kpis.inWorkshopCount > 0 ? 'caution' : 'default',
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiNextIntervalsSet'),
              value: String(kpis.dueFollowupCount),
              hint: t('workspace.extra.opsFinancingDeep.kpiNextIntervalsSetHint'),
              icon: CalendarClock,
            },
            {
              label: t('workspace.extra.opsFinancingDeep.kpiCompletedSpend'),
              value: formatMultiCurrency(kpis.completedSpend),
              hint: t('workspace.extra.opsFinancingDeep.kpiCompletedSpendHint'),
              icon: CheckCircle2,
              tone: 'positive',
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
        searchPlaceholder={t('workspace.extra.opsFinancingDeep.searchMaintenancePlaceholder')}
        searchAriaLabel={t('workspace.extra.opsFinancingDeep.searchMaintenanceAria')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
      >
        <Field label={t('workspace.extra.opsFinancingDeep.statusLabel')}>
          <Select
            aria-label={t('workspace.extra.opsFinancingDeep.filterByMaintenanceStatusAria')}
            value={statusFilter}
            options={[
              { value: '', label: t('workspace.extra.opsFinancingDeep.allStatusesOption') },
              ...MAINTENANCE_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | MaintenanceStatus)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.opsFinancingDeep.serviceTypeLabel')}>
          <Select
            aria-label={t('workspace.extra.opsFinancingDeep.filterByServiceTypeAria')}
            value={typeFilter}
            options={[
              { value: '', label: t('workspace.extra.opsFinancingDeep.allServiceTypesOption') },
              ...MAINTENANCE_SERVICE_TYPE_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              })),
              ...components.map((c) => ({
                value: `component:${c.id}`,
                label: c.name,
              })),
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | MaintenanceServiceType | `component:${string}`)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label={t('workspace.extra.opsFinancingDeep.vehicleLabel')}>
          <Select
            aria-label={t('workspace.extra.opsFinancingDeep.filterByVehicleAria')}
            value={vehicleFilter}
            options={[
              { value: '', label: t('workspace.extra.opsFinancingDeep.allVehiclesOption') },
              ...vehicles.map((v) => ({
                value: v.id,
                label: `${v.registration_plate} — ${v.make} ${v.model}`,
              })),
            ]}
            onChange={(e) => {
              setVehicleFilter(e.target.value)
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
              title={t('workspace.extra.opsFinancingDeep.maintenanceLoadError')}
              onRetry={() => void pagedQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Wrench}
              title={
                records.length === 0
                  ? t('workspace.extra.opsFinancingDeep.noMaintenanceTitle')
                  : t('workspace.extra.opsFinancingDeep.noMatchingMaintenanceTitle')
              }
              description={
                records.length === 0
                  ? t('workspace.extra.opsFinancingDeep.noMaintenanceDesc')
                  : t('workspace.extra.opsFinancingDeep.noMatchingMaintenanceDesc')
              }
              action={
                records.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newJobHref}>
                    {t('workspace.extra.opsFinancingDeep.logFirstServiceJobBtn')}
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
                    {t('workspace.extra.opsFinancingDeep.vehicleLabel')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-medium whitespace-nowrap">
                    {t('workspace.extra.opsFinancingDeep.colJobAndWorkshop')}
                  </th>
                  <th
                    scope="col"
                    className="hidden px-3 py-2.5 text-start font-medium whitespace-nowrap xl:table-cell"
                  >
                    {t('workspace.extra.opsFinancingDeep.colDatesAndInterval')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-end font-medium whitespace-nowrap">
                    {t('workspace.extra.opsFinancingDeep.colCost')}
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
                  const displayCostMinor =
                    record.actual_cost_minor > 0
                      ? record.actual_cost_minor
                      : record.estimated_cost_minor
                  const hasLinkedExpense =
                    expenseLinks?.maintenanceRecordIds.has(record.id) ?? false
                  const linkedBill = billByMaintenanceId.get(record.id)
                  const canLogOrSend =
                    record.status === 'completed' &&
                    record.actual_cost_minor > 0 &&
                    !hasLinkedExpense &&
                    !linkedBill
                  const canStart = canUpdate && record.status === 'scheduled'
                  const canComplete =
                    canUpdate && (record.status === 'scheduled' || record.status === 'in_progress')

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
                          <>
                            <Link
                              to={vehicleDetailPath(vehicle.id)}
                              className="identifier text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                            >
                              {vehicle.registration_plate}
                            </Link>
                            <p className="text-ink-subtle text-xs">
                              {vehicle.make} {vehicle.model}
                            </p>
                          </>
                        ) : (
                          <span className="text-ink-subtle">
                            {t('workspace.extra.opsFinancingDeep.unknownVehicle')}
                          </span>
                        )}
                      </td>
                      <td className="max-w-[16rem] px-3 py-2.5">
                        <p className="text-ink truncate font-medium">{record.title}</p>
                        <p className="text-ink-subtle truncate text-xs">
                          {formatRecordServiceType(record)}
                          {record.workshop_name ? ` · ${record.workshop_name}` : ''}
                          {record.odometer_km !== null
                            ? ` · ${record.odometer_km.toLocaleString(locale)}${t('workspace.extra.opsFinancingDeep.kmUnitSuffix')}`
                            : ''}
                        </p>
                      </td>
                      <td className="hidden px-3 py-2.5 text-xs whitespace-nowrap xl:table-cell">
                        {record.completed_on ? (
                          <p className="text-ink">
                            {t('workspace.extra.opsFinancingDeep.completedDatePrefix', {
                              date: formatDate(
                                parseIsoDate(record.completed_on, organization.time_zone) ??
                                  new Date(record.completed_on),
                                {
                                  locale,
                                  timeZone: organization.time_zone,
                                },
                              ),
                            })}
                          </p>
                        ) : record.scheduled_on ? (
                          <p className="text-ink">
                            {t('workspace.extra.opsFinancingDeep.scheduledDatePrefix', {
                              date: formatDate(
                                parseIsoDate(record.scheduled_on, organization.time_zone) ??
                                  new Date(record.scheduled_on),
                                {
                                  locale,
                                  timeZone: organization.time_zone,
                                },
                              ),
                            })}
                          </p>
                        ) : (
                          <p className="text-ink-subtle">
                            {t('workspace.extra.opsFinancingDeep.unscheduledLabel')}
                          </p>
                        )}
                        {record.next_service_on || record.next_service_odometer_km !== null ? (
                          <p className="text-ink-subtle">
                            {t('workspace.extra.opsFinancingDeep.nextDatePrefix')}
                            {record.next_service_on
                              ? formatDate(
                                  parseIsoDate(record.next_service_on, organization.time_zone) ??
                                    new Date(record.next_service_on),
                                  {
                                    locale,
                                    timeZone: organization.time_zone,
                                  },
                                )
                              : ''}
                            {record.next_service_on && record.next_service_odometer_km !== null
                              ? t('workspace.extra.opsFinancingDeep.orConnector')
                              : ''}
                            {record.next_service_odometer_km !== null
                              ? `${record.next_service_odometer_km.toLocaleString(locale)}${t('workspace.extra.opsFinancingDeep.kmUnitSuffix')}`
                              : ''}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric px-3 py-2.5 text-end whitespace-nowrap">
                        <p className="text-ink font-medium">
                          {formatMoney(displayCostMinor, record.currency, {
                            locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-xs">
                          {record.actual_cost_minor > 0
                            ? t('workspace.extra.opsFinancingDeep.actualCostKind')
                            : t('workspace.extra.opsFinancingDeep.estimatedCostKind')}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={MAINTENANCE_STATUS_TONES[record.status]}>
                            {MAINTENANCE_STATUS_LABELS[record.status]}
                          </Badge>
                          {hasLinkedExpense ? (
                            <Badge tone="positive">
                              {t('workspace.extra.opsFinancingDeep.inExpensesBadge')}
                            </Badge>
                          ) : null}
                          {linkedBill ? (
                            <Link to={paths.payables}>
                              <Badge tone={linkedBill.status === 'paid' ? 'positive' : 'caution'}>
                                {t('workspace.extra.opsFinancingDeep.apBillBadgePrefix', {
                                  state:
                                    linkedBill.status === 'paid'
                                      ? t('workspace.extra.opsFinancingDeep.apBillPaid')
                                      : t('workspace.extra.opsFinancingDeep.apBillOpen'),
                                })}
                              </Badge>
                            </Link>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canStart ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void quickTransition(record, 'in_progress')}
                            >
                              {t('workspace.extra.opsFinancingDeep.startBtn')}
                            </Button>
                          ) : canComplete ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void quickTransition(record, 'completed')}
                            >
                              {t('workspace.extra.opsFinancingDeep.completeBtn')}
                            </Button>
                          ) : canLogOrSend && hasExpenses && canRecordExpense ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyRecordId === record.id}
                              onClick={() => void logMaintenanceExpense(record)}
                            >
                              <Banknote className="size-3.5" aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.logExpenseBtn')}
                            </Button>
                          ) : canLogOrSend && canCreatePayable ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={busyRecordId === record.id}
                              onClick={() => void sendMaintenanceToAp(record)}
                            >
                              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.sendToApBtn')}
                            </Button>
                          ) : null}

                          {canUpdate || canDelete || canLogOrSend ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t(
                                    'workspace.extra.opsFinancingDeep.actionsForNamedAria',
                                    { name: record.title },
                                  )}
                                  className="size-8 p-0"
                                >
                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canStart && canComplete ? (
                                  <DropdownMenuItem
                                    onSelect={() => void quickTransition(record, 'completed')}
                                  >
                                    <CheckCircle2 aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.completeBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canStart ? (
                                  <DropdownMenuItem
                                    onSelect={() => void quickTransition(record, 'in_progress')}
                                  >
                                    <Play aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.startBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canLogOrSend && hasExpenses && canRecordExpense ? (
                                  <DropdownMenuItem
                                    onSelect={() => void logMaintenanceExpense(record)}
                                  >
                                    <Banknote aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.logExpenseBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canLogOrSend && canCreatePayable ? (
                                  <DropdownMenuItem
                                    onSelect={() => void sendMaintenanceToAp(record)}
                                  >
                                    <FileSpreadsheet aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.sendToApBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canUpdate ? (
                                  <DropdownMenuItem
                                    onSelect={() => void navigate(maintenanceEditPath(record.id))}
                                  >
                                    <Pencil aria-hidden="true" />
                                    {t('workspace.extra.opsFinancingDeep.editBtn')}
                                  </DropdownMenuItem>
                                ) : null}
                                {canDelete ? (
                                  <>
                                    {canUpdate ? <DropdownMenuSeparator /> : null}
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
                          ) : null}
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
              const displayCostMinor =
                record.actual_cost_minor > 0
                  ? record.actual_cost_minor
                  : record.estimated_cost_minor
              const hasLinkedExpense = expenseLinks?.maintenanceRecordIds.has(record.id) ?? false
              const linkedBill = billByMaintenanceId.get(record.id)
              const canLogOrSend =
                record.status === 'completed' &&
                record.actual_cost_minor > 0 &&
                !hasLinkedExpense &&
                !linkedBill
              const canStart = canUpdate && record.status === 'scheduled'
              const canComplete =
                canUpdate && (record.status === 'scheduled' || record.status === 'in_progress')

              return (
                <li key={record.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-ink truncate text-[0.875rem] font-semibold">
                        {record.title}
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
                          t('workspace.extra.opsFinancingDeep.unknownVehicle')
                        )}{' '}
                        · {formatRecordServiceType(record)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        data-numeric=""
                        className="text-ink text-[0.9375rem] font-semibold whitespace-nowrap"
                      >
                        {formatMoney(displayCostMinor, record.currency, {
                          locale,
                        })}
                      </span>
                      <Badge tone={MAINTENANCE_STATUS_TONES[record.status]}>
                        {MAINTENANCE_STATUS_LABELS[record.status]}
                      </Badge>
                    </div>
                  </div>

                  <p className="text-ink-subtle text-xs">
                    {record.workshop_name ? `${record.workshop_name} · ` : ''}
                    {record.completed_on
                      ? t('workspace.extra.opsFinancingDeep.completedDatePrefix', {
                          date: formatDate(
                            parseIsoDate(record.completed_on, organization.time_zone) ??
                              new Date(record.completed_on),
                            { locale, timeZone: organization.time_zone },
                          ),
                        })
                      : record.scheduled_on
                        ? t('workspace.extra.opsFinancingDeep.scheduledDatePrefix', {
                            date: formatDate(
                              parseIsoDate(record.scheduled_on, organization.time_zone) ??
                                new Date(record.scheduled_on),
                              { locale, timeZone: organization.time_zone },
                            ),
                          })
                        : t('workspace.extra.opsFinancingDeep.unscheduledLabel')}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div>
                      {canStart ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void quickTransition(record, 'in_progress')}
                        >
                          {t('workspace.extra.opsFinancingDeep.startBtn')}
                        </Button>
                      ) : canComplete ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void quickTransition(record, 'completed')}
                        >
                          {t('workspace.extra.opsFinancingDeep.completeBtn')}
                        </Button>
                      ) : canLogOrSend && hasExpenses && canRecordExpense ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          isLoading={busyRecordId === record.id}
                          onClick={() => void logMaintenanceExpense(record)}
                        >
                          <Banknote className="size-3.5" aria-hidden="true" />
                          {t('workspace.extra.opsFinancingDeep.logExpenseBtn')}
                        </Button>
                      ) : null}
                    </div>

                    {canUpdate || canDelete || canLogOrSend ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('workspace.extra.opsFinancingDeep.actionsForNamedAria', {
                              name: record.title,
                            })}
                            className="size-8 p-0"
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {canStart && canComplete ? (
                            <DropdownMenuItem
                              onSelect={() => void quickTransition(record, 'completed')}
                            >
                              <CheckCircle2 aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.completeBtn')}
                            </DropdownMenuItem>
                          ) : null}
                          {canLogOrSend && canCreatePayable ? (
                            <DropdownMenuItem onSelect={() => void sendMaintenanceToAp(record)}>
                              <FileSpreadsheet aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.sendToApBtn')}
                            </DropdownMenuItem>
                          ) : null}
                          {canUpdate ? (
                            <DropdownMenuItem
                              onSelect={() => void navigate(maintenanceEditPath(record.id))}
                            >
                              <Pencil aria-hidden="true" />
                              {t('workspace.extra.opsFinancingDeep.editBtn')}
                            </DropdownMenuItem>
                          ) : null}
                          {canDelete ? (
                            <>
                              {canUpdate ? <DropdownMenuSeparator /> : null}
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
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="job"
            onPageChange={setPage}
          />
        </Card>
      )}

      <ServiceComponentsDialog
        open={isComponentsOpen}
        onOpenChange={setIsComponentsOpen}
        canCreate={canCreate}
        canDelete={canDelete}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('workspace.extra.opsFinancingDeep.deleteJobTitle')}
        description={
          deleting
            ? t('workspace.extra.opsFinancingDeep.deleteJobDesc', { title: deleting.title })
            : ''
        }
        confirmLabel={t('workspace.extra.opsFinancingDeep.deleteJobBtn')}
        tone="danger"
        isPending={deleteRecord.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
