import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  CardBody,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { useVehicleOptions } from '@/features/expenses/queries'
import { MOVEMENT_TYPE_OPTIONS } from '@/features/movements/domain'
import {
  useCreateVehicleMovement,
  useUpdateVehicleMovement,
  useVehicleMovement,
} from '@/features/movements/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { VehicleMovement, VehicleMovementStatus, VehicleMovementType } from '@/types/database'

interface MovementFormState {
  vehicleId: string
  movementType: VehicleMovementType
  driverId: string
  operatorName: string
  operatorPhone: string
  status: VehicleMovementStatus
  startedAtLocal: string
  endedAtLocal: string
  odometerOut: string
  odometerIn: string
  fuelOut: string
  fuelIn: string
  purpose: string
  notes: string
}

function emptyMovementForm(defaultVehicleId: string, timeZone: string): MovementFormState {
  return {
    vehicleId: defaultVehicleId,
    movementType: 'personal',
    driverId: '',
    operatorName: '',
    operatorPhone: '',
    status: 'out',
    startedAtLocal: toDateTimeLocalValue(new Date(), timeZone),
    endedAtLocal: '',
    odometerOut: '',
    odometerIn: '',
    fuelOut: '',
    fuelIn: '',
    purpose: '',
    notes: '',
  }
}

function movementToForm(
  m: VehicleMovement,
  timeZone: string,
  prefillReturn: boolean,
): MovementFormState {
  const defaultEnded =
    m.ended_at !== null
      ? toDateTimeLocalValue(new Date(m.ended_at), timeZone)
      : prefillReturn
        ? toDateTimeLocalValue(new Date(), timeZone)
        : ''

  return {
    vehicleId: m.vehicle_id,
    movementType: m.movement_type,
    driverId: m.driver_id ?? '',
    operatorName: m.operator_name,
    operatorPhone: m.operator_phone ?? '',
    status: prefillReturn ? 'returned' : m.status,
    startedAtLocal: toDateTimeLocalValue(new Date(m.started_at), timeZone),
    endedAtLocal: defaultEnded,
    odometerOut: m.odometer_out !== null ? String(m.odometer_out) : '',
    odometerIn:
      m.odometer_in !== null
        ? String(m.odometer_in)
        : prefillReturn && m.odometer_out !== null
          ? String(m.odometer_out)
          : '',
    fuelOut: m.fuel_out !== null ? String(m.fuel_out) : '',
    fuelIn:
      m.fuel_in !== null
        ? String(m.fuel_in)
        : prefillReturn && m.fuel_out !== null
          ? String(m.fuel_out)
          : '',
    purpose: m.purpose ?? '',
    notes: m.notes ?? '',
  }
}

function MovementFormBody({
  existing,
  initialVehicleId,
  prefillReturn,
  backHref,
}: {
  existing: VehicleMovement | null
  initialVehicleId: string
  prefillReturn: boolean
  backHref: string
}) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const toast = useToast()
  const navigate = useNavigate()
  const timeZone = organization.time_zone || 'UTC'

  const vehiclesQuery = useVehicleOptions(true)
  const driversQuery = useDrivers()
  const createMovement = useCreateVehicleMovement()
  const updateMovement = useUpdateVehicleMovement()

  const vehicles = vehiclesQuery.data ?? []
  const drivers = driversQuery.data ?? []

  const [form, setForm] = useState<MovementFormState>(() =>
    existing
      ? movementToForm(existing, timeZone, prefillReturn)
      : emptyMovementForm(initialVehicleId, timeZone),
  )
  const [error, setError] = useState<string | null>(null)

  const selectedVehicleId = form.vehicleId || (!existing ? (vehicles[0]?.id ?? '') : '')
  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId) ?? null
  const [meterDirty, setMeterDirty] = useState({ odoOut: false, fuelOut: false })
  const vehicleMeterKey =
    !existing && selectedVehicle
      ? `${selectedVehicle.id}:${selectedVehicle.odometer ?? ''}:${selectedVehicle.fuel_percent ?? ''}`
      : null
  const [syncedVehicleMeterKey, setSyncedVehicleMeterKey] = useState<string | null>(null)
  if (vehicleMeterKey && vehicleMeterKey !== syncedVehicleMeterKey) {
    setSyncedVehicleMeterKey(vehicleMeterKey)
    setForm((prev) => ({
      ...prev,
      ...(meterDirty.odoOut
        ? {}
        : {
            odometerOut:
              selectedVehicle?.odometer !== null && selectedVehicle?.odometer !== undefined
                ? String(selectedVehicle.odometer)
                : '',
          }),
      ...(meterDirty.fuelOut
        ? {}
        : {
            fuelOut:
              selectedVehicle?.fuel_percent !== null && selectedVehicle?.fuel_percent !== undefined
                ? String(selectedVehicle.fuel_percent)
                : '',
          }),
    }))
  }
  const isPending = createMovement.isPending || updateMovement.isPending

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!selectedVehicleId) {
      setError(t('workspace.extra.opsFinancingDeep.selectVehicleErrorShort'))
      return
    }
    if (!form.operatorName.trim()) {
      setError(t('workspace.extra.opsFinancingDeep.enterOperatorNameError'))
      return
    }

    const startedAt = fromDateTimeLocalValue(form.startedAtLocal, timeZone)
    if (!startedAt) {
      setError(t('workspace.extra.opsFinancingDeep.enterValidStartError'))
      return
    }
    const endedAt = form.endedAtLocal ? fromDateTimeLocalValue(form.endedAtLocal, timeZone) : null
    if (form.endedAtLocal && !endedAt) {
      setError(t('workspace.extra.opsFinancingDeep.enterValidReturnError'))
      return
    }

    const odoOut = form.odometerOut.trim() ? Number.parseInt(form.odometerOut.trim(), 10) : null
    const odoIn = form.odometerIn.trim() ? Number.parseInt(form.odometerIn.trim(), 10) : null
    const fuelOut = form.fuelOut.trim() ? Number.parseInt(form.fuelOut.trim(), 10) : null
    const fuelIn = form.fuelIn.trim() ? Number.parseInt(form.fuelIn.trim(), 10) : null

    try {
      if (existing) {
        await updateMovement.mutateAsync({
          movementId: existing.id,
          vehicleId: selectedVehicleId,
          driverId: form.driverId || null,
          operatorName: form.operatorName.trim(),
          operatorPhone: form.operatorPhone.trim() || null,
          movementType: form.movementType,
          status: endedAt && form.status === 'out' ? 'returned' : form.status,
          startedAt: startedAt.toISOString(),
          endedAt: endedAt ? endedAt.toISOString() : null,
          odometerOut: odoOut !== null && Number.isFinite(odoOut) ? odoOut : null,
          odometerIn: odoIn !== null && Number.isFinite(odoIn) ? odoIn : null,
          fuelOut: fuelOut !== null && Number.isFinite(fuelOut) ? fuelOut : null,
          fuelIn: fuelIn !== null && Number.isFinite(fuelIn) ? fuelIn : null,
          purpose: form.purpose.trim() || null,
          notes: form.notes.trim() || null,
        })
        toast.success(
          prefillReturn
            ? t('workspace.extra.opsFinancingDeep.movementReturnedToast')
            : t('workspace.extra.opsFinancingDeep.movementUpdatedToast'),
        )
      } else {
        await createMovement.mutateAsync({
          vehicleId: selectedVehicleId,
          driverId: form.driverId || null,
          operatorName: form.operatorName.trim(),
          operatorPhone: form.operatorPhone.trim() || null,
          movementType: form.movementType,
          status: endedAt ? 'returned' : form.status,
          startedAt: startedAt.toISOString(),
          endedAt: endedAt ? endedAt.toISOString() : null,
          odometerOut: odoOut !== null && Number.isFinite(odoOut) ? odoOut : null,
          odometerIn: odoIn !== null && Number.isFinite(odoIn) ? odoIn : null,
          fuelOut: fuelOut !== null && Number.isFinite(fuelOut) ? fuelOut : null,
          fuelIn: fuelIn !== null && Number.isFinite(fuelIn) ? fuelIn : null,
          purpose: form.purpose.trim() || null,
          notes: form.notes.trim() || null,
        })
        toast.success(t('workspace.extra.opsFinancingDeep.movementLoggedToast'))
      }
      void navigate(backHref)
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <Card>
      <CardBody className="p-6">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.vehicleLabel')} required>
              <Select
                value={selectedVehicleId}
                onChange={(e) => {
                  const nextId = e.target.value
                  setMeterDirty({ odoOut: false, fuelOut: false })
                  if (!existing && !nextId) {
                    setSyncedVehicleMeterKey(null)
                  }
                  setForm((prev) => ({
                    ...prev,
                    vehicleId: nextId,
                    ...(!existing && !nextId ? { odometerOut: '', fuelOut: '' } : {}),
                  }))
                }}
                options={[
                  { value: '', label: t('workspace.extra.opsFinancingDeep.selectVehicleOption') },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.registration_plate} · ${v.make} ${v.model}`,
                  })),
                ]}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.movementTypeLabel')} required>
              <Select
                value={form.movementType}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    movementType: e.target.value as VehicleMovementType,
                  }))
                }
                options={MOVEMENT_TYPE_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('workspace.extra.opsFinancingDeep.staffDriverOptionalLabel')}>
              <Select
                value={form.driverId}
                onChange={(e) => {
                  const driver = drivers.find((d) => d.id === e.target.value)
                  setForm((prev) => ({
                    ...prev,
                    driverId: e.target.value,
                    operatorName: driver ? driver.full_name : prev.operatorName,
                    operatorPhone: driver?.phone ? driver.phone : prev.operatorPhone,
                  }))
                }}
                options={[
                  {
                    value: '',
                    label: t('workspace.extra.opsFinancingDeep.customOtherPersonOption'),
                  },
                  ...drivers.map((d) => ({ value: d.id, label: d.full_name })),
                ]}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.operatorNameLabel')} required>
              <Input
                maxLength={160}
                value={form.operatorName}
                placeholder={t('workspace.extra.opsFinancingDeep.operatorNamePlaceholder')}
                onChange={(e) => setForm((prev) => ({ ...prev, operatorName: e.target.value }))}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.phoneLabel')}>
              <Input
                maxLength={40}
                value={form.operatorPhone}
                placeholder="+968 9..."
                onChange={(e) => setForm((prev) => ({ ...prev, operatorPhone: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.outDateTimeLabel')} required>
              <Input
                type="datetime-local"
                value={form.startedAtLocal}
                onChange={(e) => setForm((prev) => ({ ...prev, startedAtLocal: e.target.value }))}
              />
            </Field>

            <Field
              label={t('workspace.extra.opsFinancingDeep.returnedDateTimeLabel')}
              hint={t('workspace.extra.opsFinancingDeep.leaveEmptyIfOutHint')}
            >
              <Input
                type="datetime-local"
                value={form.endedAtLocal}
                onChange={(e) => setForm((prev) => ({ ...prev, endedAtLocal: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <Field label={t('workspace.extra.opsFinancingDeep.odometerOutLabel')}>
              <Input
                type="number"
                min={0}
                value={form.odometerOut}
                onChange={(e) => {
                  setMeterDirty((prev) => ({ ...prev, odoOut: true }))
                  setForm((prev) => ({ ...prev, odometerOut: e.target.value }))
                }}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.fuelOutPercentLabel')}>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.fuelOut}
                onChange={(e) => {
                  setMeterDirty((prev) => ({ ...prev, fuelOut: true }))
                  setForm((prev) => ({ ...prev, fuelOut: e.target.value }))
                }}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.odometerInLabel')}>
              <Input
                type="number"
                min={0}
                value={form.odometerIn}
                onChange={(e) => setForm((prev) => ({ ...prev, odometerIn: e.target.value }))}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.fuelInPercentLabel')}>
              <Input
                type="number"
                min={0}
                max={100}
                value={form.fuelIn}
                onChange={(e) => setForm((prev) => ({ ...prev, fuelIn: e.target.value }))}
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.opsFinancingDeep.purposeLabel')}>
            <Input
              maxLength={300}
              value={form.purpose}
              placeholder={t('workspace.extra.opsFinancingDeep.purposePlaceholder')}
              onChange={(e) => setForm((prev) => ({ ...prev, purpose: e.target.value }))}
            />
          </Field>

          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={3}
              maxLength={2000}
              value={form.notes}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
            />
          </Field>

          <div className="border-line flex flex-wrap justify-end gap-2 border-t pt-4">
            <ButtonLink variant="ghost" to={backHref}>
              {t('workspace.extra.opsFinancingDeep.cancelBtn')}
            </ButtonLink>
            <Button type="submit" variant="primary" isLoading={isPending}>
              {prefillReturn
                ? t('workspace.extra.opsFinancingDeep.confirmReturnBtn')
                : existing
                  ? t('workspace.extra.opsFinancingDeep.updateMovementBtn')
                  : t('workspace.extra.opsFinancingDeep.saveMovementBtn')}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}

export function NonRevenueMovementFormPage() {
  const { t } = useAppTranslation()
  const { movementId } = useParams<{ movementId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const initialVehicleId = searchParams.get('vehicleId') ?? ''
  const prefillReturn = searchParams.get('action') === 'return'
  const rawReturnTo = searchParams.get('returnTo') ?? ''
  const safeReturnTo =
    rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : ''
  const isEdit = Boolean(movementId)
  const movementQuery = useVehicleMovement(movementId)

  const backHref =
    safeReturnTo ||
    (initialVehicleId
      ? `${paths.vehicleMovements}?vehicleId=${encodeURIComponent(initialVehicleId)}`
      : paths.vehicleMovements)

  if (isEdit && movementQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }

  if (isEdit && (movementQuery.isError || !movementQuery.data)) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={backHref}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('workspace.extra.fleetOpsUi.backToVehicleMovements')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState error={movementQuery.error} onRetry={() => void movementQuery.refetch()} />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(backHref)}>
                {t('workspace.extra.fleetOpsUi.backToVehicleMovements')}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = movementQuery.data ?? null
  const pageTitle = prefillReturn
    ? t('workspace.extra.opsFinancingDeep.markMovementReturnedTitle')
    : existing
      ? t('workspace.extra.opsFinancingDeep.editMovementTitle')
      : t('workspace.extra.opsFinancingDeep.logMovementTitle')

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={backHref}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {t('workspace.extra.fleetOpsUi.backToVehicleMovements')}
        </Link>
      </div>

      <PageHeader
        title={pageTitle}
        description={t('workspace.extra.opsFinancingDeep.movementDialogDesc')}
      />

      <MovementFormBody
        key={existing?.id ?? `new-${initialVehicleId}-${String(prefillReturn)}`}
        existing={existing}
        initialVehicleId={initialVehicleId}
        prefillReturn={prefillReturn}
        backHref={backHref}
      />
    </div>
  )
}
