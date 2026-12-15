import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Alert, Button, Dialog, DialogContent, Field, Input, useToast } from '@/components/ui'
import { billableDays } from '@/features/rentals/pricing'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalScheduleEntry, VehicleFleetEntry } from '@/types/database'

import { useRescheduleRental } from '../queries'

export interface RescheduleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rental: RentalScheduleEntry
  /** Where a drag proposed putting it, or null when opened from a menu. */
  proposedStartsAt: Date
  proposedEndsAt: Date
  targetVehicle: VehicleFleetEntry | null
  locale: string
  timeZone: string
  returnGraceMinutes?: number
}

/**
 * Confirming a move.
 *
 * Dragging a block produces a proposal, never a write. This dialog is where the
 * proposal becomes a request: it states the old period and the new one, the
 * vehicle change if there is one, what happens to the day count, and — when a
 * contract has been issued — that a new version will be produced. Only then
 * does anything reach the database.
 *
 * It is also the keyboard path. Every move available by dragging is available
 * here, opened from the booking's own menu, because a scheduler that can only
 * be operated with a mouse is a scheduler half the staff cannot use.
 */
export function RescheduleDialog({
  open,
  onOpenChange,
  rental,
  proposedStartsAt,
  proposedEndsAt,
  targetVehicle,
  locale,
  timeZone,
  returnGraceMinutes = 0,
}: RescheduleDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const reschedule = useRescheduleRental()

  const [startsAtLocal, setStartsAtLocal] = useState(() =>
    toDateTimeLocalValue(proposedStartsAt, timeZone),
  )
  const [endsAtLocal, setEndsAtLocal] = useState(() =>
    toDateTimeLocalValue(proposedEndsAt, timeZone),
  )
  const [amendContract, setAmendContract] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const startsAt = useMemo(
    () => fromDateTimeLocalValue(startsAtLocal, timeZone),
    [startsAtLocal, timeZone],
  )
  const endsAt = useMemo(
    () => fromDateTimeLocalValue(endsAtLocal, timeZone),
    [endsAtLocal, timeZone],
  )

  const isValid = Boolean(startsAt && endsAt && endsAt > startsAt)
  const vehicleChanged = targetVehicle !== null && targetVehicle.vehicle_id !== rental.vehicle_id

  const previousDays = billableDays(
    new Date(rental.starts_at),
    new Date(rental.ends_at),
    returnGraceMinutes,
  )
  const nextDays =
    isValid && startsAt && endsAt
      ? billableDays(startsAt, endsAt, returnGraceMinutes)
      : previousDays
  const daysChanged = nextDays !== previousDays

  const when = (instant: Date) => formatDateTime(instant, { locale, timeZone })

  const submit = async () => {
    if (!startsAt || !endsAt || !isValid) {
      setError(t('workspace.extra.calendarOverview.returnAfterCollectionError'))
      return
    }
    if (rental.has_live_contract && !amendContract) {
      setError(t('workspace.extra.calendarOverview.confirmNewVersionError'))
      return
    }

    setError(null)

    try {
      await reschedule.mutateAsync({
        rentalId: rental.id,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        vehicleId: vehicleChanged ? targetVehicle.vehicle_id : null,
        amendContract,
      })

      toast.success(
        t('workspace.extra.calendarOverview.bookingMovedToast'),
        vehicleChanged
          ? t('workspace.extra.calendarOverview.movedToVehicleBody', {
              reference: rental.reference,
              plate: targetVehicle.registration_plate,
            })
          : t('workspace.extra.calendarOverview.movedToWindowBody', {
              reference: rental.reference,
              from: when(startsAt),
              to: when(endsAt),
            }),
      )
      onOpenChange(false)
    } catch (failure) {
      // The board refetches on failure, so what stays on screen is what the
      // database actually holds — never the move that was refused.
      setError(toErrorMessage(failure))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.calendarOverview.moveThisBooking')}
        description={`${rental.reference} · ${rental.customer_name}`}
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={reschedule.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={reschedule.isPending}
              disabled={!isValid}
            >
              {t('workspace.extra.calendarOverview.moveBookingBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <dl className="border-line bg-surface-muted space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <dt className="text-ink-subtle w-16 shrink-0 text-[0.75rem]">
                {t('workspace.extra.calendarOverview.nowLabel')}
              </dt>
              <dd className="text-ink-muted text-[0.8125rem]">
                {when(new Date(rental.starts_at))} → {when(new Date(rental.ends_at))}
              </dd>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <dt className="text-ink-subtle w-16 shrink-0 text-[0.75rem]">
                {t('workspace.extra.calendarOverview.afterLabel')}
              </dt>
              <dd className="text-ink flex items-center gap-1.5 text-[0.8125rem] font-medium">
                {startsAt && endsAt ? (
                  <>
                    {when(startsAt)}
                    <ArrowRight className="size-3" aria-hidden="true" />
                    {when(endsAt)}
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            {vehicleChanged ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <dt className="text-ink-subtle w-16 shrink-0 text-[0.75rem]">
                  {t('workspace.extra.calendarOverview.vehicleLabel')}
                </dt>
                <dd className="text-ink text-[0.8125rem]">
                  {rental.vehicle_plate} → {targetVehicle.registration_plate} ({targetVehicle.make}{' '}
                  {targetVehicle.model})
                </dd>
              </div>
            ) : null}
          </dl>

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

          {daysChanged ? (
            <Alert
              tone="caution"
              title={t('workspace.extra.calendarOverview.chargeableDaysChange')}
            >
              {t('workspace.extra.calendarOverview.daysChangeDesc', {
                prev: previousDays,
                next: nextDays,
                dayUnit:
                  nextDays === 1
                    ? t('workspace.extra.calendarOverview.daySingle')
                    : t('workspace.extra.calendarOverview.dayPlural'),
              })}
            </Alert>
          ) : null}

          {rental.has_live_contract ? (
            <div className="border-caution-200 bg-caution-50 space-y-2 rounded-md border p-3">
              <p className="text-caution-700 text-[0.8125rem] font-medium">
                {t('workspace.extra.calendarOverview.issuedContractNotice')}
              </p>
              <p className="text-caution-700 text-[0.75rem]">
                {t('workspace.extra.calendarOverview.issuedContractMoveBody')}
              </p>
              <label className="text-caution-700 flex items-center gap-2 text-[0.8125rem]">
                <input
                  type="checkbox"
                  checked={amendContract}
                  onChange={(event) => setAmendContract(event.target.checked)}
                  className="accent-caution-600 size-4 rounded"
                />
                {t('workspace.extra.calendarOverview.confirmNewVersionCheck')}
              </label>
            </div>
          ) : null}

          {error ? (
            <Alert
              tone="critical"
              title={t('workspace.extra.calendarOverview.moveNotAppliedTitle')}
            >
              {error}
            </Alert>
          ) : null}

          <p className="text-ink-subtle text-[0.75rem]">
            {t('workspace.extra.calendarOverview.databaseDecidesHint')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
