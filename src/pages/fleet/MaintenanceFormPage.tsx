import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { VendorPicker } from '@/features/expenses/components/VendorPicker'
import { useExpenseVendors, useVehicleOptions } from '@/features/expenses/queries'
import {
  MAINTENANCE_SERVICE_TYPE_OPTIONS,
  MAINTENANCE_STATUS_OPTIONS,
} from '@/features/fleet-ops/domain'
import {
  useCreateMaintenanceRecord,
  useMaintenanceRecord,
  useUpdateMaintenanceRecord,
} from '@/features/fleet-ops/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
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

function MaintenanceFormBody({
  existing,
  initialVehicleId,
}: {
  existing: MaintenanceRecord | null
  initialVehicleId?: string
}) {
  const { locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const canCreateVendor = usePermission('expenses.create')
  const vehiclesQuery = useVehicleOptions(true)
  const vendorsQuery = useExpenseVendors()
  const createRecord = useCreateMaintenanceRecord()
  const updateRecord = useUpdateMaintenanceRecord()

  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<MaintenanceFormValues>(() =>
    existing
      ? recordToForm(existing)
      : {
          ...emptyMaintenanceForm(toIsoDateInTimeZone(new Date(), organization.time_zone)),
          vehicleId: initialVehicleId ?? '',
        },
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
      form.status === 'completed'
        ? form.completedOn || toIsoDateInTimeZone(new Date(), organization.time_zone)
        : form.completedOn || null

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
      void navigate(paths.maintenance, { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <Card>
        <CardHeader
          title="Service details"
          description="Select the vehicle, current job status, and scope of work."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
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

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Job title" required className="sm:col-span-2">
              <Input
                autoFocus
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

          <Field label="Work scope">
            <Textarea
              rows={3}
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Oil, filters, parts replaced, or warranty claim details"
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Workshop & schedule"
          description="Link a supplier for faster AP billing and record service dates & mileage."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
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

          <div className="grid gap-4 sm:grid-cols-3">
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
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Costs & next interval"
          description="Estimated vs actual workshop spend plus preventive follow-up dates."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={`Est. cost (${currency})`}>
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                value={form.estimatedCost}
                onChange={(e) => setForm((f) => ({ ...f, estimatedCost: e.target.value }))}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
              />
            </Field>
            <Field label={`Actual cost (${currency})`}>
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                value={form.actualCost}
                onChange={(e) => setForm((f) => ({ ...f, actualCost: e.target.value }))}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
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

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional internal notes or technician reference"
            />
          </Field>
        </CardBody>
      </Card>

      <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          onClick={() => void navigate(paths.maintenance)}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing ? 'Save changes' : 'Save job'}
        </Button>
      </div>
    </form>
  )
}

export function MaintenanceFormPage() {
  const { recordId } = useParams<{ recordId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const initialVehicleId = searchParams.get('vehicleId') ?? undefined
  const isEdit = Boolean(recordId)
  const recordQuery = useMaintenanceRecord(recordId)

  if (isEdit && recordQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (isEdit && (recordQuery.isError || !recordQuery.data)) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={paths.maintenance}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Maintenance &amp; service
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={recordQuery.error}
              title="Maintenance job could not be loaded"
              onRetry={() => void recordQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.maintenance)}>
                Back to maintenance
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = recordQuery.data ?? null

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.maintenance}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Maintenance &amp; service
        </Link>
      </div>

      <PageHeader
        title={existing ? 'Edit maintenance job' : 'Log service or repair'}
        description="Schedule preventive servicing, track active workshop repairs, and set next service intervals."
      />

      <MaintenanceFormBody
        key={existing?.id ?? `new-${initialVehicleId ?? ''}`}
        existing={existing}
        initialVehicleId={initialVehicleId}
      />
    </div>
  )
}
