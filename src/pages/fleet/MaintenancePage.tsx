import {
  Banknote,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  Pencil,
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
  useUpdateMaintenanceRecord,
} from '@/features/fleet-ops/queries'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { MaintenanceRecord, MaintenanceServiceType, MaintenanceStatus } from '@/types/database'

export function MaintenancePage() {
  const organization = useOrganization()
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
  const [typeFilter, setTypeFilter] = useState<'' | MaintenanceServiceType>('')
  const [vehicleFilter, setVehicleFilter] = useState(initialVehicleId)
  const [deleting, setDeleting] = useState<MaintenanceRecord | null>(null)
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null)

  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '1', 10) || 1)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(searchParams)
    if (nextPage <= 1) next.delete('page')
    else next.set('page', String(nextPage))
    setSearchParams(next)
  }

  const recordsQuery = useMaintenanceRecords()
  const pagedQuery = useMaintenancePage({
    search,
    status: statusFilter,
    serviceType: typeFilter,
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
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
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
        'Status updated',
        `${record.title} marked ${MAINTENANCE_STATUS_LABELS[nextStatus].toLowerCase()}.`,
      )
    } catch (cause) {
      toast.error('Could not update job', toErrorMessage(cause))
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteRecord.mutateAsync(deleting.id)
      toast.success('Maintenance job removed', deleting.title)
      setDeleting(null)
    } catch (cause) {
      toast.error('Could not delete job', toErrorMessage(cause))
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
      toast.error('Missing category', 'Add an expense category before logging costs.')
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
          notes: record.workshop_name ? `Workshop: ${record.workshop_name}` : null,
          odometer: record.odometer_km,
        },
        links: { maintenanceRecordId: record.id },
      })
      toast.success(
        'Expense recorded',
        `${formatMoney(record.actual_cost_minor, record.currency, { locale: organization.locale })} logged for ${record.title}.`,
      )
    } catch (cause) {
      toast.error('Could not log expense', toErrorMessage(cause))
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
        payeeName: record.workshop_name || vendorName || 'Workshop',
        billNumber: null,
        description: record.title,
        currency: record.currency,
        issuedOn,
        dueOn: issuedOn,
        totalMinor: record.actual_cost_minor,
        notes: record.notes,
      })
      toast.success('Sent to Accounts Payable', `${record.title} queued as a vendor payable bill.`)
    } catch (cause) {
      toast.error('Could not create AP bill', toErrorMessage(cause))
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
        title="Maintenance & service"
        description="Schedule preventive servicing, track vehicles in the workshop, and log service costs & intervals."
        actions={
          canCreate ? (
            <ButtonLink variant="primary" size="sm" leadingIcon={<Plus />} to={newJobHref}>
              Log service
            </ButtonLink>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={recordsQuery.isLoading}
        items={[
          {
            label: 'Scheduled',
            value: String(kpis.scheduledCount),
            hint: 'Upcoming planned work orders',
            icon: CalendarClock,
            tone: kpis.scheduledCount > 0 ? 'brand' : 'default',
          },
          {
            label: 'In workshop',
            value: String(kpis.inWorkshopCount),
            hint: 'Currently undergoing service or repair',
            icon: Wrench,
            tone: kpis.inWorkshopCount > 0 ? 'caution' : 'default',
          },
          {
            label: 'Next intervals set',
            value: String(kpis.dueFollowupCount),
            hint: 'Vehicles with scheduled next service date',
            icon: CalendarClock,
          },
          {
            label: 'Completed spend',
            value: formatMultiCurrency(kpis.completedSpend),
            hint: 'Actual workshop spend across finished jobs',
            icon: CheckCircle2,
            tone: 'positive',
          },
        ]}
      />

      <ListToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          if (page !== 1) setPage(1)
        }}
        searchPlaceholder="Search vehicle, plate, job title, or workshop..."
        searchAriaLabel="Search maintenance jobs"
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
      >
        <Field label="Status">
          <Select
            aria-label="Filter by maintenance status"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...MAINTENANCE_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => {
              setStatusFilter(e.target.value as '' | MaintenanceStatus)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label="Service type">
          <Select
            aria-label="Filter by service type"
            value={typeFilter}
            options={[
              { value: '', label: 'All service types' },
              ...MAINTENANCE_SERVICE_TYPE_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              })),
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | MaintenanceServiceType)
              if (page !== 1) setPage(1)
            }}
          />
        </Field>
        <Field label="Vehicle">
          <Select
            aria-label="Filter by vehicle"
            value={vehicleFilter}
            options={[
              { value: '', label: 'All vehicles' },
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
              title="Maintenance jobs could not be loaded"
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
                  ? 'No maintenance jobs logged yet'
                  : 'No maintenance jobs match these filters'
              }
              description={
                records.length === 0
                  ? 'Log periodic services, tire changes, or repairs so the desk knows which cars are scheduled or in the workshop.'
                  : 'Adjust the search or status filter to view other service jobs.'
              }
              action={
                records.length === 0 && canCreate ? (
                  <ButtonLink variant="primary" size="sm" to={newJobHref}>
                    Log first service job
                  </ButtonLink>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[58rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="w-12 py-2.5 ps-4 pe-2 text-start font-medium">
                    #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Vehicle
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Job & workshop
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Dates & interval
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Cost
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
                  const displayCostMinor =
                    record.actual_cost_minor > 0
                      ? record.actual_cost_minor
                      : record.estimated_cost_minor
                  const hasLinkedExpense =
                    expenseLinks?.maintenanceRecordIds.has(record.id) ?? false
                  const linkedBill = billByMaintenanceId.get(record.id)
                  return (
                    <tr key={record.id} className="hover:bg-surface-muted/50">
                      <td data-numeric="" className="text-ink-subtle py-2.5 ps-4 pe-2 tabular-nums">
                        {serialStart + index}
                      </td>
                      <td className="px-4 py-2.5">
                        {vehicle ? (
                          <>
                            <Link
                              to={vehicleDetailPath(vehicle.id)}
                              className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                            >
                              {vehicle.registration_plate}
                            </Link>
                            <p className="text-ink-subtle text-xs">
                              {vehicle.make} {vehicle.model}
                            </p>
                          </>
                        ) : (
                          <span className="text-ink-subtle">Unknown vehicle</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{record.title}</p>
                        <p className="text-ink-subtle text-xs">
                          {MAINTENANCE_SERVICE_TYPE_LABELS[record.service_type]}
                          {record.workshop_name ? ` · ${record.workshop_name}` : ''}
                          {record.odometer_km !== null
                            ? ` · ${record.odometer_km.toLocaleString()} km`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {record.completed_on ? (
                          <p className="text-ink">
                            Completed{' '}
                            {formatDate(
                              parseIsoDate(record.completed_on, organization.time_zone) ??
                                new Date(record.completed_on),
                              {
                                locale: organization.locale,
                                timeZone: organization.time_zone,
                              },
                            )}
                          </p>
                        ) : record.scheduled_on ? (
                          <p className="text-ink">
                            Scheduled{' '}
                            {formatDate(
                              parseIsoDate(record.scheduled_on, organization.time_zone) ??
                                new Date(record.scheduled_on),
                              {
                                locale: organization.locale,
                                timeZone: organization.time_zone,
                              },
                            )}
                          </p>
                        ) : (
                          <p className="text-ink-subtle">Unscheduled</p>
                        )}
                        {record.next_service_on || record.next_service_odometer_km !== null ? (
                          <p className="text-ink-subtle">
                            Next:{' '}
                            {record.next_service_on
                              ? formatDate(
                                  parseIsoDate(record.next_service_on, organization.time_zone) ??
                                    new Date(record.next_service_on),
                                  {
                                    locale: organization.locale,
                                    timeZone: organization.time_zone,
                                  },
                                )
                              : ''}
                            {record.next_service_on && record.next_service_odometer_km !== null
                              ? ' or '
                              : ''}
                            {record.next_service_odometer_km !== null
                              ? `${record.next_service_odometer_km.toLocaleString()} km`
                              : ''}
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p className="text-ink font-medium">
                          {formatMoney(displayCostMinor, record.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-2xs">
                          {record.actual_cost_minor > 0 ? 'Actual' : 'Estimated'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={MAINTENANCE_STATUS_TONES[record.status]}>
                            {MAINTENANCE_STATUS_LABELS[record.status]}
                          </Badge>
                          {hasLinkedExpense ? <Badge tone="positive">In Expenses</Badge> : null}
                          {linkedBill ? (
                            <Link to={paths.payables}>
                              <Badge tone={linkedBill.status === 'paid' ? 'positive' : 'caution'}>
                                AP Bill ({linkedBill.status === 'paid' ? 'Paid' : 'Open'})
                              </Badge>
                            </Link>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canUpdate && record.status === 'scheduled' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickTransition(record, 'in_progress')}
                            >
                              Start
                            </Button>
                          ) : null}
                          {canUpdate &&
                          (record.status === 'scheduled' || record.status === 'in_progress') ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickTransition(record, 'completed')}
                            >
                              Complete
                            </Button>
                          ) : null}
                          {record.status === 'completed' &&
                          record.actual_cost_minor > 0 &&
                          !hasLinkedExpense &&
                          !linkedBill ? (
                            <>
                              {hasExpenses && canRecordExpense ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  isLoading={busyRecordId === record.id}
                                  onClick={() => void logMaintenanceExpense(record)}
                                >
                                  <Banknote className="size-3.5" aria-hidden="true" />
                                  Log expense
                                </Button>
                              ) : null}
                              {canCreatePayable ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  isLoading={busyRecordId === record.id}
                                  onClick={() => void sendMaintenanceToAp(record)}
                                >
                                  <FileSpreadsheet className="size-3.5" aria-hidden="true" />
                                  Send to AP
                                </Button>
                              ) : null}
                            </>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${record.title}`}
                              onClick={() => void navigate(maintenanceEditPath(record.id))}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${record.title}`}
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
            noun="job"
            onPageChange={setPage}
          />
        </Card>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete maintenance job"
        description={
          deleting
            ? `Permanently delete "${deleting.title}"? Recorded expenses in Finance are not removed.`
            : ''
        }
        confirmLabel="Delete job"
        tone="danger"
        isPending={deleteRecord.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
