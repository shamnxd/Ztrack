import { CheckCircle2, Plus } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  ButtonLink,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { MOVEMENT_TYPE_LABELS } from '@/features/movements/domain'
import { useUpdateVehicleMovement, useVehicleMovementsPage } from '@/features/movements/queries'
import type { VehicleSummaryRef } from '@/features/movements/unified'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { VehicleMovement } from '@/types/database'

export interface CloseNrmDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly vehicleId?: string
  readonly vehicleLookup: ReadonlyMap<string, VehicleSummaryRef>
  readonly canCreateNonRevenue?: boolean
}

function CloseNrmForm({
  movements,
  vehicleLookup,
  onSubmitMovement,
}: {
  movements: ReadonlyArray<VehicleMovement>
  vehicleLookup: ReadonlyMap<string, VehicleSummaryRef>
  onSubmitMovement: (input: {
    movementId: string
    endedAt: string
    odometerIn: number | null
    fuelIn: number | null
    notes: string | null
  }) => Promise<void>
}) {
  const { t, locale } = useAppTranslation()
  const organization = useOrganization()
  const distanceUnit = useDistanceUnit()
  const timeZone = organization.time_zone || 'UTC'

  const first = movements[0]!
  const [selectedId, setSelectedId] = useState(first.id)
  const selected = useMemo(
    () => movements.find((m) => m.id === selectedId) ?? first,
    [movements, selectedId, first],
  )

  const [endedAtLocal, setEndedAtLocal] = useState(() => toDateTimeLocalValue(new Date(), timeZone))
  const [odometerIn, setOdometerIn] = useState(() =>
    selected.odometer_out !== null ? String(selected.odometer_out) : '',
  )
  const [fuelIn, setFuelIn] = useState(() =>
    selected.fuel_out !== null ? String(selected.fuel_out) : '',
  )
  const [notes, setNotes] = useState(selected.notes ?? '')
  const [error, setError] = useState<string | null>(null)

  const handleSelectMovement = (nextId: string) => {
    setSelectedId(nextId)
    const next = movements.find((m) => m.id === nextId)
    if (next) {
      setOdometerIn(next.odometer_out !== null ? String(next.odometer_out) : '')
      setFuelIn(next.fuel_out !== null ? String(next.fuel_out) : '')
      setNotes(next.notes ?? '')
    }
    setError(null)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const endedAt = fromDateTimeLocalValue(endedAtLocal, timeZone)
    if (!endedAt) {
      setError(t('workspace.extra.opsFinancingDeep.enterValidReturnError'))
      return
    }

    const parsedOdoIn = odometerIn.trim() ? Number.parseInt(odometerIn.trim(), 10) : null
    const parsedFuelIn = fuelIn.trim() ? Number.parseInt(fuelIn.trim(), 10) : null

    try {
      await onSubmitMovement({
        movementId: selected.id,
        endedAt: endedAt.toISOString(),
        odometerIn: parsedOdoIn !== null && Number.isFinite(parsedOdoIn) ? parsedOdoIn : null,
        fuelIn: parsedFuelIn !== null && Number.isFinite(parsedFuelIn) ? parsedFuelIn : null,
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  const options = movements.map((m) => {
    const vehicle = vehicleLookup.get(m.vehicle_id)
    const vehicleTitle = vehicle
      ? [vehicle.plate, vehicle.label].filter(Boolean).join(' · ')
      : m.vehicle_id
    const typeLabel = MOVEMENT_TYPE_LABELS[m.movement_type] ?? m.movement_type
    const outWhen = formatDateTime(new Date(m.started_at), { locale, timeZone })
    return {
      value: m.id,
      label: `${vehicleTitle} — ${m.operator_name} (${typeLabel}, ${outWhen})`,
    }
  })

  return (
    <form id="close-nrm-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <Field label={t('workspace.extra.opsFinancingDeep.selectOpenNrmLabel')} required>
        <Select
          aria-label={t('workspace.extra.opsFinancingDeep.selectOpenNrmLabel')}
          value={selected.id}
          onChange={(e) => handleSelectMovement(e.target.value)}
          options={options}
        />
      </Field>

      <Field label={t('workspace.extra.opsFinancingDeep.returnedDateTimeLabel')} required>
        <Input
          type="datetime-local"
          aria-label={t('workspace.extra.opsFinancingDeep.returnedDateTimeLabel')}
          value={endedAtLocal}
          onChange={(e) => setEndedAtLocal(e.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('workspace.extra.opsFinancingDeep.odometerInLabel')}
          hint={
            selected.odometer_out !== null
              ? t('workspace.extra.opsFinancingDeep.odometerOutHint', {
                  value: selected.odometer_out.toLocaleString(locale),
                  unit: distanceUnit,
                })
              : undefined
          }
        >
          <Input
            type="number"
            min={0}
            aria-label={t('workspace.extra.opsFinancingDeep.odometerInLabel')}
            value={odometerIn}
            onChange={(e) => setOdometerIn(e.target.value)}
          />
        </Field>

        <Field label={t('workspace.extra.opsFinancingDeep.fuelInPercentLabel')}>
          <Input
            type="number"
            min={0}
            max={100}
            aria-label={t('workspace.extra.opsFinancingDeep.fuelInPercentLabel')}
            value={fuelIn}
            onChange={(e) => setFuelIn(e.target.value)}
          />
        </Field>
      </div>

      <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
        <Textarea
          rows={2}
          maxLength={2000}
          aria-label={t('workspace.extra.opsFinancingDeep.notesLabel')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
    </form>
  )
}

export function CloseNrmDialog({
  open,
  onOpenChange,
  vehicleId,
  vehicleLookup,
  canCreateNonRevenue = false,
}: CloseNrmDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const updateMovement = useUpdateVehicleMovement()

  const openQuery = useVehicleMovementsPage(
    {
      status: 'out',
      vehicleId: vehicleId || undefined,
      page: 1,
      pageSize: 100,
    },
    open,
  )

  const openMovements = openQuery.data?.rows ?? []
  const hasOpen = openMovements.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.opsFinancingDeep.closeNrmDialogTitle')}
        description={t('workspace.extra.opsFinancingDeep.closeNrmDialogDesc')}
        size="md"
        footer={
          hasOpen ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={updateMovement.isPending}
              >
                {t('workspace.extra.opsFinancingDeep.cancelBtn')}
              </Button>
              <Button
                type="submit"
                form="close-nrm-form"
                variant="primary"
                leadingIcon={<CheckCircle2 />}
                isLoading={updateMovement.isPending}
              >
                {t('workspace.extra.opsFinancingDeep.closeNrmBtn')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                {t('common.close')}
              </Button>
              {canCreateNonRevenue ? (
                <ButtonLink
                  variant="primary"
                  leadingIcon={<Plus />}
                  to={
                    vehicleId
                      ? `${paths.vehicleMovementNew}?vehicleId=${encodeURIComponent(vehicleId)}`
                      : paths.vehicleMovementNew
                  }
                >
                  {t('workspace.extra.opsFinancingDeep.openNrmBtn')}
                </ButtonLink>
              ) : null}
            </>
          )
        }
      >
        {openQuery.isError ? (
          <ErrorState error={openQuery.error} onRetry={() => void openQuery.refetch()} />
        ) : openQuery.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : !hasOpen ? (
          <EmptyState
            icon={CheckCircle2}
            title={t('workspace.extra.opsFinancingDeep.noOpenNrmTitle')}
            description={t('workspace.extra.opsFinancingDeep.noOpenNrmDesc')}
          />
        ) : (
          <CloseNrmForm
            key={openMovements.map((m) => m.id).join(',')}
            movements={openMovements}
            vehicleLookup={vehicleLookup}
            onSubmitMovement={async (payload) => {
              await updateMovement.mutateAsync({
                movementId: payload.movementId,
                status: 'returned',
                endedAt: payload.endedAt,
                odometerIn: payload.odometerIn,
                fuelIn: payload.fuelIn,
                notes: payload.notes,
              })
              toast.success(t('workspace.extra.opsFinancingDeep.movementReturnedToast'))
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
