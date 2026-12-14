import { useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalSwapReason, VehicleFleetEntry } from '@/types/database'

import { useIssueContract, useSwapVehicle } from '../queries'
import { VehiclePicker } from './VehiclePicker'

export interface ReplaceVehicleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  currentVehicleLabel: string
  currentLegOdometerOut: number
  endsAt: string
  timeZone: string
  distanceUnit: 'km' | 'mi'
  locale: string
}

const SWAP_REASON_OPTIONS: ReadonlyArray<{
  value: Exclude<RentalSwapReason, 'initial'>
  label: string
}> = [
  { value: 'maintenance', label: 'Maintenance / service' },
  { value: 'accident', label: 'Accident / breakdown' },
  { value: 'customer_request', label: 'Customer request' },
  { value: 'other', label: 'Other' },
]

/**
 * Assigns a replacement vehicle mid-rental under the same agreement.
 *
 * Closes the current vehicle segment (odometer in, fuel in, optional maintenance
 * status), opens a new segment on the replacement vehicle (odometer out, fuel
 * out), and keeps all driven KM combined against the contract's allowed limit.
 */
export function ReplaceVehicleDialog({
  open,
  onOpenChange,
  rentalId,
  currentVehicleLabel,
  currentLegOdometerOut,
  endsAt,
  timeZone,
  distanceUnit,
  locale,
}: ReplaceVehicleDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const swapVehicle = useSwapVehicle(rentalId)
  const issueContract = useIssueContract(rentalId)

  const [swappedAtLocal, setSwappedAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(), timeZone),
  )
  const [reason, setReason] = useState<Exclude<RentalSwapReason, 'initial'>>('maintenance')
  const [oldOdometerIn, setOldOdometerIn] = useState(String(currentLegOdometerOut))
  const [oldFuelIn, setOldFuelIn] = useState('')
  const [markMaintenance, setMarkMaintenance] = useState(true)
  const [chosen, setChosen] = useState<VehicleFleetEntry | null>(null)
  const [newOdometerOut, setNewOdometerOut] = useState('')
  const [newFuelOut, setNewFuelOut] = useState('')
  const [notes, setNotes] = useState('')
  const [reissueContract, setReissueContract] = useState(true)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const swappedAtInstant = fromDateTimeLocalValue(swappedAtLocal, timeZone)
  const pickerFromIso = swappedAtInstant ? swappedAtInstant.toISOString() : null
  const pickerToIso = (() => {
    if (!swappedAtInstant) return null
    const endMs = Math.max(new Date(endsAt).getTime(), swappedAtInstant.getTime() + 60_000)
    return new Date(endMs).toISOString()
  })()

  const handleSelectReplacement = (vehicle: VehicleFleetEntry) => {
    setChosen(vehicle)
    setNewOdometerOut(String(vehicle.odometer))
    setSubmitError(null)
  }

  const parseOptionalFuel = (raw: string): number | null | 'invalid' => {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    const val = Number(trimmed)
    if (!Number.isInteger(val) || val < 0 || val > 100) return 'invalid'
    return val
  }

  const submit = async () => {
    setSubmitError(null)
    if (!swappedAtInstant) {
      setSubmitError('Choose a valid swap date and time.')
      return
    }
    if (swappedAtInstant.getTime() > Date.now() + 5 * 60_000) {
      setSubmitError('Swap date and time cannot be in the future.')
      return
    }
    if (!chosen) {
      setSubmitError('Choose a replacement vehicle.')
      return
    }

    const oldOdo = Number.parseInt(oldOdometerIn.trim(), 10)
    if (!Number.isFinite(oldOdo) || oldOdo < currentLegOdometerOut) {
      setSubmitError(
        `Returning odometer must be at least ${currentLegOdometerOut.toLocaleString(locale)} ${distanceUnit}.`,
      )
      return
    }

    const newOdo = Number.parseInt(newOdometerOut.trim(), 10)
    if (!Number.isFinite(newOdo) || newOdo < chosen.odometer) {
      setSubmitError(
        `Replacement outgoing odometer must be at least ${chosen.odometer.toLocaleString(locale)} ${distanceUnit}.`,
      )
      return
    }

    const parsedOldFuel = parseOptionalFuel(oldFuelIn)
    if (parsedOldFuel === 'invalid') {
      setSubmitError('Returning fuel percentage must be between 0 and 100.')
      return
    }
    const parsedNewFuel = parseOptionalFuel(newFuelOut)
    if (parsedNewFuel === 'invalid') {
      setSubmitError('Replacement fuel percentage must be between 0 and 100.')
      return
    }

    try {
      await swapVehicle.mutateAsync({
        replacementVehicleId: chosen.vehicle_id,
        oldOdometerIn: oldOdo,
        newOdometerOut: newOdo,
        oldFuelIn: parsedOldFuel,
        newFuelOut: parsedNewFuel,
        reason,
        notes: notes.trim() || null,
        swappedAt: swappedAtInstant.toISOString(),
        markOldMaintenance: markMaintenance,
      })

      if (reissueContract) {
        try {
          await issueContract.mutateAsync(
            `Replacement vehicle assigned (${chosen.registration_plate})`,
          )
        } catch {
          // Non-blocking: user can still reissue from the Contract card.
        }
      }

      toast.success(
        t('workspace.extra.rentalOps.replacementAssignedToast'),
        t('workspace.extra.rentalOps.replacementActiveBody', {
          plate: chosen.registration_plate,
          unit: distanceUnit,
        }),
      )
      onOpenChange(false)
      setChosen(null)
    } catch (error) {
      const message = toErrorMessage(error)
      setSubmitError(message)
      toast.error(t('workspace.extra.rentalOps.couldNotAssignReplacement'), message)
    }
  }

  const busy = swapVehicle.isPending || issueContract.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.assignReplacementTitle')}
        description={t('workspace.extra.rentalOps.assignReplacementDesc', {
          vehicle: currentVehicleLabel,
        })}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={busy}
              disabled={!chosen}
            >
              {t('workspace.extra.rentalOps.confirmReplacementBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Alert tone="info" title={t('workspace.extra.rentalOps.sameAgreementTitle')}>
            {t('workspace.extra.rentalOps.sameAgreementBody', { unit: distanceUnit })}
          </Alert>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.rentalOps.swapDateTime')} required>
              <Input
                type="datetime-local"
                value={swappedAtLocal}
                onChange={(event) => setSwappedAtLocal(event.target.value)}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.reasonLabel')}>
              <Select
                value={reason}
                onChange={(event) => {
                  const nextReason = event.target.value as Exclude<RentalSwapReason, 'initial'>
                  setReason(nextReason)
                  if (nextReason === 'maintenance' || nextReason === 'accident') {
                    setMarkMaintenance(true)
                  }
                }}
                options={SWAP_REASON_OPTIONS}
              />
            </Field>
          </div>

          <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
            <p className="text-ink text-[0.8125rem] font-semibold">
              {t('workspace.extra.rentalOps.returningVehicleLabel', {
                vehicle: currentVehicleLabel,
              })}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={t('workspace.extra.rentalOps.odometerInLabel', { unit: distanceUnit })}
                required
                hint={t('workspace.extra.rentalOps.outAtHint', {
                  value: currentLegOdometerOut.toLocaleString(locale),
                  unit: distanceUnit,
                })}
              >
                <Input
                  inputMode="numeric"
                  value={oldOdometerIn}
                  onChange={(event) => setOldOdometerIn(event.target.value)}
                />
              </Field>
              <Field label={t('workspace.extra.rentalOps.fuelInLabel')}>
                <Input
                  inputMode="numeric"
                  placeholder={t('workspace.extra.rentalOps.optionalPlaceholder')}
                  value={oldFuelIn}
                  onChange={(event) => setOldFuelIn(event.target.value)}
                />
              </Field>
            </div>
            <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
              <input
                type="checkbox"
                checked={markMaintenance}
                onChange={(event) => setMarkMaintenance(event.target.checked)}
                className="accent-brand-600 size-4 rounded"
              />
              <span>{t('workspace.extra.rentalOps.markPreviousMaintenance')}</span>
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-ink text-[0.8125rem] font-semibold">
              {t('workspace.extra.rentalOps.chooseReplacementVehicle')}
            </p>
            <VehiclePicker
              from={pickerFromIso}
              to={pickerToIso}
              selectedId={chosen?.vehicle_id ?? null}
              onSelect={handleSelectReplacement}
              locale={locale}
              excludeRentalId={rentalId}
            />
          </div>

          {chosen ? (
            <div className="border-line bg-surface-muted grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <Field
                label={t('workspace.extra.rentalOps.replacementOdometerOut', {
                  unit: distanceUnit,
                })}
                required
                hint={t('workspace.extra.rentalOps.recordedHint', {
                  value: chosen.odometer.toLocaleString(locale),
                  unit: distanceUnit,
                })}
              >
                <Input
                  inputMode="numeric"
                  value={newOdometerOut}
                  onChange={(event) => setNewOdometerOut(event.target.value)}
                />
              </Field>
              <Field label={t('workspace.extra.rentalOps.replacementFuelOut')}>
                <Input
                  inputMode="numeric"
                  placeholder="100"
                  value={newFuelOut}
                  onChange={(event) => setNewFuelOut(event.target.value)}
                />
              </Field>
            </div>
          ) : null}

          <Field label={t('workspace.extra.rentalOps.notesOptional')}>
            <Textarea
              value={notes}
              rows={2}
              maxLength={1000}
              placeholder="e.g. Scheduled 20,000 km service / AC repair"
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
            <input
              type="checkbox"
              checked={reissueContract}
              onChange={(event) => setReissueContract(event.target.checked)}
              className="accent-brand-600 size-4 rounded"
            />
            <span>{t('workspace.extra.rentalOps.reissueContractLabel')}</span>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  )
}
