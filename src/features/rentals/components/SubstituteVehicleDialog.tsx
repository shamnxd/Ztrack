import { useState } from 'react'

import { Alert, Button, Dialog, DialogContent, useToast } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { VehicleFleetEntry } from '@/types/database'

import { useSubstituteVehicle } from '../queries'
import { VehiclePicker } from './VehiclePicker'

export interface SubstituteVehicleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  currentVehicleLabel: string
  startsAt: string
  endsAt: string
  locale: string
}

/**
 * Putting the customer in a different car.
 *
 * Only offered before collection: once somebody has driven away, the vehicle on
 * the contract is a fact rather than a plan, and swapping it would make the
 * hand-over record describe a car that was never handed over.
 *
 * The replacement's own availability is checked the same way a new booking's
 * is, so a substitution cannot create the double booking a fresh contract could
 * not.
 */
export function SubstituteVehicleDialog({
  open,
  onOpenChange,
  rentalId,
  currentVehicleLabel,
  startsAt,
  endsAt,
  locale,
}: SubstituteVehicleDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const substitute = useSubstituteVehicle(rentalId)
  const [chosen, setChosen] = useState<VehicleFleetEntry | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const submit = async () => {
    if (!chosen) return
    setSubmitError(null)

    try {
      await substitute.mutateAsync(chosen.vehicle_id)
      toast.success(
        t('workspace.extra.rentalOps.vehicleChangedToast'),
        t('workspace.extra.rentalOps.vehicleChangedBody', { plate: chosen.registration_plate }),
      )
      onOpenChange(false)
      setChosen(null)
    } catch (error) {
      const message = toErrorMessage(error)
      setSubmitError(message)
      toast.error(t('workspace.extra.rentalOps.couldNotChangeVehicle'), message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.changeVehicleTitle')}
        description={t('workspace.extra.rentalOps.currentlyOnContract', {
          vehicle: currentVehicleLabel,
        })}
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={substitute.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={substitute.isPending}
              disabled={!chosen}
            >
              {t('workspace.extra.rentalOps.moveToThisVehicle')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Alert tone="info" title={t('workspace.extra.rentalOps.pricingNoChangeTitle')}>
            {t('workspace.extra.rentalOps.pricingNoChangeBody')}
          </Alert>

          <VehiclePicker
            from={startsAt}
            to={endsAt}
            selectedId={chosen?.vehicle_id ?? null}
            onSelect={setChosen}
            locale={locale}
            excludeRentalId={rentalId}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
