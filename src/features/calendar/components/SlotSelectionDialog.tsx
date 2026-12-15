import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Alert, Button, Dialog, DialogContent, Field, Input } from '@/components/ui'
import { describeDayRounding } from '@/features/rentals/pricing'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type { RentalScheduleEntry, VehicleFleetEntry } from '@/types/database'

import { findOverlappingRentals } from '../schedule'

export interface SlotSelectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  vehicle: VehicleFleetEntry
  initialStartsAt: Date
  initialEndsAt: Date
  existingRentals: readonly RentalScheduleEntry[]
  locale: string
  timeZone: string
  returnGraceMinutes?: number
  onConfirm: (vehicleId: string, startsAt: Date, endsAt: Date) => void
}

/**
 * Confirming a calendar slot before entering the booking flow.
 *
 * Clicking or dragging a lane proposes a collection/return period rather than
 * silently guessing a 1-day hire and leaving the board immediately, so the
 * desk can inspect the timestamps, adjust the return time, and spot any
 * overlapping booking right here.
 */
export function SlotSelectionDialog({
  open,
  onOpenChange,
  vehicle,
  initialStartsAt,
  initialEndsAt,
  existingRentals,
  locale,
  timeZone,
  returnGraceMinutes = 0,
  onConfirm,
}: SlotSelectionDialogProps) {
  const { t } = useAppTranslation()
  const [startsAtLocal, setStartsAtLocal] = useState(() =>
    toDateTimeLocalValue(initialStartsAt, timeZone),
  )
  const [endsAtLocal, setEndsAtLocal] = useState(() =>
    toDateTimeLocalValue(initialEndsAt, timeZone),
  )

  const startsAt = useMemo(
    () => fromDateTimeLocalValue(startsAtLocal, timeZone),
    [startsAtLocal, timeZone],
  )
  const endsAt = useMemo(
    () => fromDateTimeLocalValue(endsAtLocal, timeZone),
    [endsAtLocal, timeZone],
  )

  const isValid = Boolean(startsAt && endsAt && endsAt > startsAt)
  const conflicts = useMemo(
    () =>
      isValid && startsAt && endsAt
        ? findOverlappingRentals(existingRentals, startsAt, endsAt)
        : [],
    [isValid, startsAt, endsAt, existingRentals],
  )

  const when = (instant: Date) => formatDateTime(instant, { locale, timeZone })

  const submit = () => {
    if (!startsAt || !endsAt || !isValid) return
    onConfirm(vehicle.vehicle_id, startsAt, endsAt)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.calendarOverview.bookSelectedSlot')}
        description={`${vehicle.make} ${vehicle.model} · ${vehicle.registration_plate}`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              trailingIcon={<ArrowRight />}
              disabled={!isValid}
              onClick={submit}
            >
              {t('workspace.extra.calendarOverview.continueToBooking')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.calendarOverview.collection')} required>
              <Input
                type="datetime-local"
                value={startsAtLocal}
                onChange={(event) => setStartsAtLocal(event.target.value)}
              />
            </Field>
            <Field
              label={t('workspace.extra.calendarOverview.returnLabel')}
              required
              {...(isValid
                ? {}
                : { error: t('workspace.extra.calendarOverview.returnAfterCollectionError') })}
            >
              <Input
                type="datetime-local"
                value={endsAtLocal}
                onChange={(event) => setEndsAtLocal(event.target.value)}
              />
            </Field>
          </div>

          {isValid && startsAt && endsAt ? (
            <div className="border-line bg-surface-muted space-y-1 rounded-md border px-3 py-2.5 text-[0.8125rem]">
              <p className="text-ink font-medium">
                {when(startsAt)} → {when(endsAt)}
              </p>
              <p className="text-ink-muted text-[0.75rem]">
                {describeDayRounding(startsAt, endsAt, returnGraceMinutes)}
              </p>
            </div>
          ) : null}

          {conflicts.length > 0 ? (
            <Alert
              tone="caution"
              title={t('workspace.extra.calendarOverview.overlapsExistingBooking')}
            >
              {conflicts.map((entry) => (
                <p key={entry.id}>
                  {entry.reference} ({when(new Date(entry.starts_at))} →{' '}
                  {when(new Date(entry.ends_at))})
                </p>
              ))}
            </Alert>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
