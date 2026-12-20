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
  useServiceComponents,
  useUpdateMaintenanceRecord,
} from '@/features/fleet-ops/queries'
import { ServiceComponentsDialog } from '@/features/fleet-ops/components/ServiceComponentsDialog'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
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
  componentId: string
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
    componentId: '',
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
    componentId: record.component_id ?? '',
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
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const distanceUnit = useDistanceUnit()
  const canCreateVendor = usePermission('expenses.create')
  const canCreateComponent = usePermission('maintenance.create')
  const canDeleteComponent = usePermission('maintenance.delete')
  const vehiclesQuery = useVehicleOptions(true)
  const vendorsQuery = useExpenseVendors()
  const componentsQuery = useServiceComponents()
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
  const [isComponentsOpen, setIsComponentsOpen] = useState(false)
  const [nextKmTouched, setNextKmTouched] = useState(() =>
    Boolean(
      existing?.next_service_odometer_km !== null &&
      existing?.next_service_odometer_km !== undefined,
    ),
  )

  const vehicles = vehiclesQuery.data ?? []
  const vendors = vendorsQuery.data ?? []
  const components = componentsQuery.data ?? []
  const selectedVehicle = vehicles.find((v) => v.id === form.vehicleId) ?? null
  const [odoDirty, setOdoDirty] = useState(false)
  const vehicleOdoKey =
    !existing && selectedVehicle ? `${selectedVehicle.id}:${selectedVehicle.odometer ?? ''}` : null
  const [syncedVehicleOdoKey, setSyncedVehicleOdoKey] = useState<string | null>(null)
  if (vehicleOdoKey && vehicleOdoKey !== syncedVehicleOdoKey) {
    setSyncedVehicleOdoKey(vehicleOdoKey)
    if (!odoDirty) {
      const nextOdoRaw =
        selectedVehicle?.odometer !== null && selectedVehicle?.odometer !== undefined
          ? String(selectedVehicle.odometer)
          : ''
      const odo = parseOptionalInt(nextOdoRaw)
      setForm((f) => ({
        ...f,
        odometerKm: nextOdoRaw,
        nextServiceOdometerKm:
          selectedComponent?.interval_km && typeof odo === 'number' && !nextKmTouched
            ? String(odo + selectedComponent.interval_km)
            : f.nextServiceOdometerKm,
      }))
    }
  }
  const selectedComponent = components.find((c) => c.id === form.componentId) ?? null
  const currentVendor = existing?.vendor_id
    ? (vendors.find((v) => v.id === existing.vendor_id) ?? null)
    : null
  const isSaving = createRecord.isPending || updateRecord.isPending

  const vehicleOptions = [
    { value: '', label: t('workspace.extra.opsFinancingDeep.selectVehicleOption') },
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
      setError(t('workspace.extra.opsFinancingDeep.selectVehicleForJobError'))
      return
    }
    const title = form.title.trim()
    if (!title) {
      setError(t('workspace.extra.opsFinancingDeep.enterJobTitleError'))
      return
    }

    const odometerKm = parseOptionalInt(form.odometerKm)
    if (odometerKm === 'invalid') {
      setError(t('workspace.extra.opsFinancingDeep.odometerNonNegativeError'))
      return
    }
    const nextServiceOdometerKm = parseOptionalInt(form.nextServiceOdometerKm)
    if (nextServiceOdometerKm === 'invalid') {
      setError(t('workspace.extra.opsFinancingDeep.nextServiceOdometerNonNegativeError'))
      return
    }

    const estimatedMinor = form.estimatedCost.trim()
      ? parseMoneyToMinor(form.estimatedCost, currency)
      : 0
    if (estimatedMinor === null || estimatedMinor < 0) {
      setError(t('workspace.extra.opsFinancingDeep.estimatedCostPositiveError'))
      return
    }

    const actualMinor = form.actualCost.trim() ? parseMoneyToMinor(form.actualCost, currency) : 0
    if (actualMinor === null || actualMinor < 0) {
      setError(t('workspace.extra.opsFinancingDeep.actualCostPositiveError'))
      return
    }

    const completedOn =
      form.status === 'completed'
        ? form.completedOn || toIsoDateInTimeZone(new Date(), organization.time_zone)
        : form.completedOn || null

    const input = {
      vehicleId: form.vehicleId,
      vendorId: form.vendorId || null,
      componentId: form.componentId || null,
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
        toast.success(t('workspace.extra.opsFinancingDeep.maintenanceJobUpdatedToast'), title)
      } else {
        await createRecord.mutateAsync(input)
        toast.success(t('workspace.extra.opsFinancingDeep.maintenanceJobLoggedToast'), title)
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
          title={t('workspace.extra.opsFinancingDeep.serviceDetailsTitle')}
          description={t('workspace.extra.opsFinancingDeep.serviceDetailsDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.opsFinancingDeep.vehicleLabel')}
              required
              className="sm:col-span-2"
            >
              <Select
                value={form.vehicleId}
                options={vehicleOptions}
                onChange={(e) => {
                  const nextVehicleId = e.target.value
                  setOdoDirty(false)
                  if (!existing && !nextVehicleId) {
                    setSyncedVehicleOdoKey(null)
                  }
                  setForm((f) => ({
                    ...f,
                    vehicleId: nextVehicleId,
                    ...(!existing && !nextVehicleId ? { odometerKm: '' } : {}),
                  }))
                }}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.statusLabel')} required>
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
            <Field
              label={t('workspace.extra.opsFinancingDeep.jobTitleLabel')}
              required
              className="sm:col-span-2"
            >
              <Input
                autoFocus
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={t('workspace.extra.opsFinancingDeep.jobTitlePlaceholder')}
              />
            </Field>
            <Field
              label={t('workspace.extra.opsFinancingDeep.serviceTypeLabel')}
              required
              hint={
                selectedComponent?.interval_km
                  ? t('workspace.extra.opsFinancingDeep.componentEverySummary', {
                      value: selectedComponent.interval_km.toLocaleString(locale),
                      unit: distanceUnit,
                    })
                  : undefined
              }
            >
              <div className="space-y-1.5">
                <Select
                  aria-label={t('workspace.extra.opsFinancingDeep.serviceTypeLabel')}
                  value={form.componentId ? `component:${form.componentId}` : form.serviceType}
                  options={[
                    ...MAINTENANCE_SERVICE_TYPE_OPTIONS.map((o) => ({
                      value: o.value,
                      label: o.label,
                    })),
                    ...components.map((c) => ({
                      value: `component:${c.id}`,
                      label: c.interval_km
                        ? `${c.name} (${t(
                            'workspace.extra.opsFinancingDeep.componentEverySummary',
                            {
                              value: c.interval_km.toLocaleString(locale),
                              unit: distanceUnit,
                            },
                          )})`
                        : c.name,
                    })),
                    ...(canCreateComponent
                      ? [
                          {
                            value: '__add_component__',
                            label: t('workspace.extra.opsFinancingDeep.addComponentOption'),
                          },
                        ]
                      : []),
                  ]}
                  onChange={(e) => {
                    const value = e.target.value
                    if (value === '__add_component__') {
                      setIsComponentsOpen(true)
                      return
                    }
                    if (value.startsWith('component:')) {
                      const componentId = value.slice('component:'.length)
                      const comp = components.find((c) => c.id === componentId)
                      if (comp) {
                        const odo = parseOptionalInt(form.odometerKm)
                        const suggestedNext =
                          comp.interval_km && typeof odo === 'number' && !nextKmTouched
                            ? String(odo + comp.interval_km)
                            : undefined
                        setForm((f) => ({
                          ...f,
                          componentId: comp.id,
                          serviceType: comp.base_service_type,
                          nextServiceOdometerKm: suggestedNext ?? f.nextServiceOdometerKm,
                        }))
                      }
                      return
                    }
                    setForm((f) => ({
                      ...f,
                      componentId: '',
                      serviceType: value as MaintenanceServiceType,
                    }))
                  }}
                />
                {canCreateComponent ? (
                  <button
                    type="button"
                    onClick={() => setIsComponentsOpen(true)}
                    className="text-brand-700 text-xs font-medium hover:underline"
                  >
                    {t('workspace.extra.opsFinancingDeep.addComponentOption')}
                  </button>
                ) : null}
              </div>
            </Field>
          </div>

          <Field label={t('workspace.extra.opsFinancingDeep.workScopeLabel')}>
            <Textarea
              rows={3}
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder={t('workspace.extra.opsFinancingDeep.workScopePlaceholder')}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.opsFinancingDeep.workshopScheduleTitle')}
          description={t('workspace.extra.opsFinancingDeep.workshopScheduleDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <VendorPicker
              value={form.vendorId}
              onChange={onVendorChange}
              canCreate={canCreateVendor}
              currentVendor={currentVendor}
            />
            <Field label={t('workspace.extra.opsFinancingDeep.workshopNameLabel')}>
              <Input
                maxLength={160}
                value={form.workshopName}
                onChange={(e) => setForm((f) => ({ ...f, workshopName: e.target.value }))}
                placeholder={t('workspace.extra.opsFinancingDeep.workshopNamePlaceholder')}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('workspace.extra.opsFinancingDeep.scheduledDateLabel')}>
              <Input
                type="date"
                value={form.scheduledOn}
                onChange={(e) => setForm((f) => ({ ...f, scheduledOn: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.completedDateLabel')}>
              <Input
                type="date"
                value={form.completedOn}
                onChange={(e) => setForm((f) => ({ ...f, completedOn: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.odometerKmLabel')}>
              <Input
                inputMode="numeric"
                value={form.odometerKm}
                onChange={(e) => {
                  setOdoDirty(true)
                  const nextOdoRaw = e.target.value
                  const odo = parseOptionalInt(nextOdoRaw)
                  setForm((f) => ({
                    ...f,
                    odometerKm: nextOdoRaw,
                    nextServiceOdometerKm:
                      selectedComponent?.interval_km && typeof odo === 'number' && !nextKmTouched
                        ? String(odo + selectedComponent.interval_km)
                        : f.nextServiceOdometerKm,
                  }))
                }}
                placeholder="42500"
              />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={t('workspace.extra.opsFinancingDeep.costsNextIntervalTitle')}
          description={t('workspace.extra.opsFinancingDeep.costsNextIntervalDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t('workspace.extra.opsFinancingDeep.estCostCurrencyLabel', { currency })}>
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                value={form.estimatedCost}
                onChange={(e) => setForm((f) => ({ ...f, estimatedCost: e.target.value }))}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
              />
            </Field>
            <Field
              label={t('workspace.extra.opsFinancingDeep.actualCostCurrencyLabel', { currency })}
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                value={form.actualCost}
                onChange={(e) => setForm((f) => ({ ...f, actualCost: e.target.value }))}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.nextServiceDateLabel')}>
              <Input
                type="date"
                value={form.nextServiceOn}
                onChange={(e) => setForm((f) => ({ ...f, nextServiceOn: e.target.value }))}
              />
            </Field>
            <Field label={t('workspace.extra.opsFinancingDeep.nextServiceKmLabel')}>
              <Input
                inputMode="numeric"
                value={form.nextServiceOdometerKm}
                onChange={(e) => {
                  setNextKmTouched(e.target.value.trim().length > 0)
                  setForm((f) => ({ ...f, nextServiceOdometerKm: e.target.value }))
                }}
                placeholder="52500"
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={t('workspace.extra.opsFinancingDeep.maintenanceNotesPlaceholder')}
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
          {t('workspace.extra.opsFinancingDeep.cancelBtn')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing
            ? t('workspace.extra.opsFinancingDeep.saveChangesBtn')
            : t('workspace.extra.opsFinancingDeep.saveJobBtn')}
        </Button>
      </div>

      <ServiceComponentsDialog
        open={isComponentsOpen}
        onOpenChange={setIsComponentsOpen}
        canCreate={canCreateComponent}
        canDelete={canDeleteComponent}
        onCreated={(created) => {
          const odo = parseOptionalInt(form.odometerKm)
          const suggestedNext =
            created.interval_km && typeof odo === 'number' && !nextKmTouched
              ? String(odo + created.interval_km)
              : undefined
          setForm((f) => ({
            ...f,
            componentId: created.id,
            serviceType: created.base_service_type,
            nextServiceOdometerKm: suggestedNext ?? f.nextServiceOdometerKm,
          }))
          setIsComponentsOpen(false)
        }}
      />
    </form>
  )
}

export function MaintenanceFormPage() {
  const { t } = useAppTranslation()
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
          {t('workspace.extra.opsFinancingDeep.maintenanceBackLink')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={recordQuery.error}
              title={t('workspace.extra.opsFinancingDeep.maintenanceLoadError')}
              onRetry={() => void recordQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.maintenance)}>
                {t('workspace.extra.opsFinancingDeep.backToMaintenanceBtn')}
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
          {t('workspace.extra.opsFinancingDeep.maintenanceBackLink')}
        </Link>
      </div>

      <PageHeader
        title={
          existing
            ? t('workspace.extra.opsFinancingDeep.editMaintenanceJobTitle')
            : t('workspace.extra.opsFinancingDeep.logServiceOrRepairTitle')
        }
        description={t('workspace.extra.opsFinancingDeep.maintenanceFormDesc')}
      />

      <MaintenanceFormBody
        key={existing?.id ?? `new-${initialVehicleId ?? ''}`}
        existing={existing}
        initialVehicleId={initialVehicleId}
      />
    </div>
  )
}
