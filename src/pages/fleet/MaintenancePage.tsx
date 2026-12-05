import { CalendarClock, CheckCircle2, Pencil, Plus, Search, Trash2, Wrench } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { VendorPicker } from '@/features/expenses/components/VendorPicker'
import { useExpenseVendors, useVehicleOptions } from '@/features/expenses/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { sumByCurrency } from '@/features/finance/domain'
import {
  MAINTENANCE_SERVICE_TYPE_LABELS,
  MAINTENANCE_SERVICE_TYPE_OPTIONS,
  MAINTENANCE_STATUS_LABELS,
  MAINTENANCE_STATUS_OPTIONS,
  MAINTENANCE_STATUS_TONES,
} from '@/features/fleet-ops/domain'
import {
  useCreateMaintenanceRecord,
  useDeleteMaintenanceRecord,
  useMaintenanceRecords,
  useUpdateMaintenanceRecord,
} from '@/features/fleet-ops/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { MaintenanceRecord, MaintenanceServiceType, MaintenanceStatus } from '@/types/database'

interface MaintenanceFormValues {
  vehicleId: string
  vendorId: string
  serviceType: MaintenanceServiceType
  status: MaintenanceStatus
  title: string
  description: string
  workshopName: string
  scheduledOn: string
  completedOn: string
  odometerKm: string
  nextServiceOn: string
  nextServiceOdometerKm: string
  estimatedCost: string
  actualCost: string
  notes: string
}

function emptyMaintenanceForm(today: string): MaintenanceFormValues {
  return {
    vehicleId: '',
    vendorId: '',
    serviceType: 'preventive',
    status: 'scheduled',
    title: '',
    description: '',
    workshopName: '',
    scheduledOn: today,
    completedOn: '',
    odometerKm: '',
    nextServiceOn: '',
    nextServiceOdometerKm: '',
    estimatedCost: '',
    actualCost: '',
    notes: '',
  }
}

function recordToForm(record: MaintenanceRecord): MaintenanceFormValues {
  return {
    vehicleId: record.vehicle_id,
    vendorId: record.vendor_id ?? '',
    serviceType: record.service_type,
    status: record.status,
    title: record.title,
    description: record.description ?? '',
    workshopName: record.workshop_name ?? '',
    scheduledOn: record.scheduled_on ?? '',
    completedOn: record.completed_on ?? '',
    odometerKm: record.odometer_km !== null ? String(record.odometer_km) : '',
    nextServiceOn: record.next_service_on ?? '',
    nextServiceOdometerKm:
      record.next_service_odometer_km !== null ? String(record.next_service_odometer_km) : '',
    estimatedCost:
      record.estimated_cost_minor > 0
        ? minorToDecimalString(record.estimated_cost_minor, record.currency)
        : '',
    actualCost:
      record.actual_cost_minor > 0
        ? minorToDecimalString(record.actual_cost_minor, record.currency)
        : '',
    notes: record.notes ?? '',
  }
}

function parseOptionalInt(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  if (!Number.isInteger(num) || num < 0) return 'invalid'
  return num
}

function MaintenanceDialog({
  target,
  onClose,
}: {
  target: MaintenanceRecord | 'new' | null
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const nowMs = useNow()
  const today = useMemo(
    () => toIsoDateInTimeZone(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )
  const canCreateVendor = usePermission('expenses.create')
  const vehiclesQuery = useVehicleOptions(target !== null)
  const vendorsQuery = useExpenseVendors()
  const createRecord = useCreateMaintenanceRecord()
  const updateRecord = useUpdateMaintenanceRecord()

  const existing = target && target !== 'new' ? target : null
  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<MaintenanceFormValues>(() =>
    existing ? recordToForm(existing) : emptyMaintenanceForm(today),
  )
  const [error, setError] = useState<string | null>(null)

  const vehicles = vehiclesQuery.data ?? []
  const vendors = vendorsQuery.data ?? []
  const currentVendor = existing?.vendor_id
    ? (vendors.find((v) => v.id === existing.vendor_id) ?? null)
    : null
  const isSaving = createRecord.isPending || updateRecord.isPending

  const vehicleOptions = [
    { value: '', label: 'Select vehicle' },
    ...vehicles
      .filter((v) => !v.archived_at || v.id === existing?.vehicle_id)
      .map((v) => ({
        value: v.id,
        label: `${v.registration_plate} — ${v.make} ${v.model}`,
      })),
  ]

  const onVendorChange = (vendorId: string) => {
    const matched = vendors.find((v) => v.id === vendorId)
    setForm((prev) => ({
      ...prev,
      vendorId,
      workshopName: matched ? matched.name : prev.workshopName,
    }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!form.vehicleId) {
      setError('Select the vehicle for this service job.')
      return
    }
    const title = form.title.trim()
    if (!title) {
      setError('Enter a job title (for example "40,000 km periodic service").')
      return
    }

    const odometerKm = parseOptionalInt(form.odometerKm)
    if (odometerKm === 'invalid') {
      setError('Odometer reading must be a non-negative whole number.')
      return
    }
    const nextServiceOdometerKm = parseOptionalInt(form.nextServiceOdometerKm)
    if (nextServiceOdometerKm === 'invalid') {
      setError('Next service odometer must be a non-negative whole number.')
      return
    }

    const estimatedMinor = form.estimatedCost.trim()
      ? parseMoneyToMinor(form.estimatedCost, currency)
      : 0
    if (estimatedMinor === null || estimatedMinor < 0) {
      setError('Estimated cost must be zero or positive.')
      return
    }

    const actualMinor = form.actualCost.trim() ? parseMoneyToMinor(form.actualCost, currency) : 0
    if (actualMinor === null || actualMinor < 0) {
      setError('Actual cost must be zero or positive.')
      return
    }

    const completedOn =
      form.status === 'completed' ? form.completedOn || today : form.completedOn || null

    const input = {
      vehicleId: form.vehicleId,
      vendorId: form.vendorId || null,
      serviceType: form.serviceType,
      status: form.status,
      title,
      description: form.description.trim() || null,
      workshopName: form.workshopName.trim() || null,
      scheduledOn: form.scheduledOn || null,
      completedOn,
      odometerKm,
      nextServiceOn: form.nextServiceOn || null,
      nextServiceOdometerKm,
      currency,
      estimatedCostMinor: estimatedMinor,
      actualCostMinor: actualMinor,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateRecord.mutateAsync({ recordId: existing.id, input })
        toast.success('Maintenance job updated', title)
      } else {
        await createRecord.mutateAsync(input)
        toast.success('Maintenance job logged', title)
      }
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing ? 'Edit maintenance job' : 'Log service or repair'}
        description="Schedule preventive servicing, track active workshop repairs, and set next service intervals."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="maintenance-form" variant="primary" isLoading={isSaving}>
              {existing ? 'Save changes' : 'Save job'}
            </Button>
          </>
        }
      >
        <form id="maintenance-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Vehicle" required className="sm:col-span-2">
              <Select
                value={form.vehicleId}
                options={vehicleOptions}
                onChange={(e) => setForm((f) => ({ ...f, vehicleId: e.target.value }))}
              />
            </Field>
            <Field label="Status" required>
              <Select
                value={form.status}
                options={MAINTENANCE_STATUS_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as MaintenanceStatus }))
                }
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Job title" required className="sm:col-span-2">
              <Input
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. 40,000 km periodic service & brake pads"
              />
            </Field>
            <Field label="Service type" required>
              <Select
                value={form.serviceType}
                options={MAINTENANCE_SERVICE_TYPE_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
                onChange={(e) =>
                  setForm((f) => ({ ...f, serviceType: e.target.value as MaintenanceServiceType }))
                }
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <VendorPicker
              value={form.vendorId}
              onChange={onVendorChange}
              canCreate={canCreateVendor}
              currentVendor={currentVendor}
            />
            <Field label="Workshop / garage name">
              <Input
                maxLength={160}
                value={form.workshopName}
                onChange={(e) => setForm((f) => ({ ...f, workshopName: e.target.value }))}
                placeholder="Garage or dealer service desk"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Scheduled date">
              <Input
                type="date"
                value={form.scheduledOn}
                onChange={(e) => setForm((f) => ({ ...f, scheduledOn: e.target.value }))}
              />
            </Field>
            <Field label="Completed date">
              <Input
                type="date"
                value={form.completedOn}
                onChange={(e) => setForm((f) => ({ ...f, completedOn: e.target.value }))}
              />
            </Field>
            <Field label="Odometer (km)">
              <Input
                inputMode="numeric"
                value={form.odometerKm}
                onChange={(e) => setForm((f) => ({ ...f, odometerKm: e.target.value }))}
                placeholder="42500"
              />
            </Field>
            <Field label={`Est. cost (${currency})`}>
              <Input
                inputMode="decimal"
                value={form.estimatedCost}
                onChange={(e) => setForm((f) => ({ ...f, estimatedCost: e.target.value }))}
                placeholder="0.00"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`Actual cost (${currency})`}>
              <Input
                inputMode="decimal"
                value={form.actualCost}
                onChange={(e) => setForm((f) => ({ ...f, actualCost: e.target.value }))}
                placeholder="0.00"
              />
            </Field>
            <Field label="Next service date">
              <Input
                type="date"
                value={form.nextServiceOn}
                onChange={(e) => setForm((f) => ({ ...f, nextServiceOn: e.target.value }))}
              />
            </Field>
            <Field label="Next service (km)">
              <Input
                inputMode="numeric"
                value={form.nextServiceOdometerKm}
                onChange={(e) => setForm((f) => ({ ...f, nextServiceOdometerKm: e.target.value }))}
                placeholder="52500"
              />
            </Field>
          </div>

          <Field label="Work scope">
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Oil, filters, parts replaced, or warranty claim details"
            />
          </Field>

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional internal notes or technician reference"
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function MaintenancePage() {
  const organization = useOrganization()
  const toast = useToast()
  const nowMs = useNow()
  const today = useMemo(
    () => toIsoDateInTimeZone(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )

  const canCreate = usePermission('maintenance.create')
  const canUpdate = usePermission('maintenance.update')
  const canDelete = usePermission('maintenance.delete')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | MaintenanceStatus>('')
  const [typeFilter, setTypeFilter] = useState<'' | MaintenanceServiceType>('')
  const [vehicleFilter, setVehicleFilter] = useState('')
  const [editing, setEditing] = useState<MaintenanceRecord | 'new' | null>(null)
  const [deleting, setDeleting] = useState<MaintenanceRecord | null>(null)

  const recordsQuery = useMaintenanceRecords()
  const vehiclesQuery = useVehicleOptions()
  const updateRecord = useUpdateMaintenanceRecord()
  const deleteRecord = useDeleteMaintenanceRecord()

  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])
  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles])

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

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return records.filter((record) => {
      if (statusFilter && record.status !== statusFilter) return false
      if (typeFilter && record.service_type !== typeFilter) return false
      if (vehicleFilter && record.vehicle_id !== vehicleFilter) return false
      if (!needle) return true
      const vehicle = vehicleMap.get(record.vehicle_id)
      const plate = vehicle?.registration_plate.toLowerCase() ?? ''
      const model = vehicle ? `${vehicle.make} ${vehicle.model}`.toLowerCase() : ''
      return (
        record.title.toLowerCase().includes(needle) ||
        (record.workshop_name ?? '').toLowerCase().includes(needle) ||
        plate.includes(needle) ||
        model.includes(needle)
      )
    })
  }, [records, search, statusFilter, typeFilter, vehicleFilter, vehicleMap])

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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maintenance & service"
        description="Schedule preventive servicing, track vehicles in the workshop, and log service costs & intervals."
        actions={
          canCreate ? (
            <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
              <Plus className="size-4" aria-hidden="true" />
              Log service
            </Button>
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

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="text-ink-subtle pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              className="ps-9"
              placeholder="Search vehicle, plate, job title, or workshop..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-40"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              ...MAINTENANCE_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
            onChange={(e) => setStatusFilter(e.target.value as '' | MaintenanceStatus)}
          />
          <Select
            className="w-44"
            value={typeFilter}
            options={[
              { value: '', label: 'All service types' },
              ...MAINTENANCE_SERVICE_TYPE_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              })),
            ]}
            onChange={(e) => setTypeFilter(e.target.value as '' | MaintenanceServiceType)}
          />
          <Select
            className="w-48"
            value={vehicleFilter}
            options={[
              { value: '', label: 'All vehicles' },
              ...vehicles.map((v) => ({
                value: v.id,
                label: `${v.registration_plate} — ${v.make} ${v.model}`,
              })),
            ]}
            onChange={(e) => setVehicleFilter(e.target.value)}
          />
        </CardBody>
      </Card>

      {recordsQuery.isLoading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : recordsQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={recordsQuery.error}
              title="Maintenance jobs could not be loaded"
              onRetry={() => void recordsQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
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
                  <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                    Log first service job
                  </Button>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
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
                {filtered.map((record) => {
                  const vehicle = vehicleMap.get(record.vehicle_id)
                  const displayCostMinor =
                    record.actual_cost_minor > 0
                      ? record.actual_cost_minor
                      : record.estimated_cost_minor
                  return (
                    <tr key={record.id} className="hover:bg-surface-muted/50">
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
                        <Badge tone={MAINTENANCE_STATUS_TONES[record.status]}>
                          {MAINTENANCE_STATUS_LABELS[record.status]}
                        </Badge>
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
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${record.title}`}
                              onClick={() => setEditing(record)}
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
        </Card>
      )}

      {editing !== null ? (
        <MaintenanceDialog
          key={editing === 'new' ? 'new' : editing.id}
          target={editing}
          onClose={() => setEditing(null)}
        />
      ) : null}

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
