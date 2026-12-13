import { useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Textarea,
  useToast,
} from '@/components/ui'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { normalizeUnicodeNumerals } from '@/lib/i18n/numerals'
import {
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'

import { billableDays, calculateExcessMileage, type QuoteLine } from '../pricing'
import { useCheckInRental, useCheckOutRental } from '../queries'
import { handoverSchema } from '../schemas'

export interface HandoverDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  phase: 'pickup' | 'return'
  timeZone: string
  distanceUnit: 'km' | 'mi'
  /** The last known reading, so the desk can see what it is starting from. */
  currentOdometer: number | null
  endsAt?: string | null
  dailyRateMinor?: number | null
  currency?: string | null
  locale?: string | null
  pickupFuelPercent?: number | null
  kmsAllowed?: number | null
  excessKmRateMinor?: number
  /** Distance already covered on earlier vehicle legs (mid-rental replacement swaps). */
  priorSegmentsKm?: number
  onAddReturnLines?: (lines: QuoteLine[]) => Promise<void>
}

export function HandoverDialog({
  open,
  onOpenChange,
  rentalId,
  phase,
  timeZone,
  distanceUnit,
  currentOdometer,
  endsAt = null,
  dailyRateMinor = null,
  currency = null,
  locale = 'en',
  pickupFuelPercent = null,
  kmsAllowed = null,
  excessKmRateMinor = 0,
  priorSegmentsKm = 0,
  onAddReturnLines,
}: HandoverDialogProps) {
  const toast = useToast()
  const checkOut = useCheckOutRental(rentalId)
  const checkIn = useCheckInRental(rentalId)
  const mutation = phase === 'pickup' ? checkOut : checkIn

  const [odometer, setOdometer] = useState(currentOdometer === null ? '' : String(currentOdometer))
  const [fuelPercent, setFuelPercent] = useState('')
  const [notes, setNotes] = useState('')
  const [at, setAt] = useState(() => toDateTimeLocalValue(new Date(), timeZone))
  const [addLateFee, setAddLateFee] = useState(true)
  const [addExcessKmFee, setAddExcessKmFee] = useState(true)
  const [fuelFeeInput, setFuelFeeInput] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

  const clearError = (key: string) => {
    setErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const instantPreview = fromDateTimeLocalValue(at, timeZone)
  const scheduledEnd = endsAt ? new Date(endsAt) : null
  const lateExtraDays =
    phase === 'return' &&
    instantPreview &&
    scheduledEnd &&
    !Number.isNaN(scheduledEnd.getTime()) &&
    instantPreview.getTime() > scheduledEnd.getTime()
      ? Math.max(1, billableDays(scheduledEnd, instantPreview))
      : 0
  const suggestedLateMinor =
    lateExtraDays > 0 && (dailyRateMinor ?? 0) > 0 ? lateExtraDays * (dailyRateMinor ?? 0) : 0
  const parsedFuelNow = fuelPercent.trim() === '' ? null : Number(fuelPercent.trim())
  const fuelShortfall =
    phase === 'return' &&
    pickupFuelPercent !== null &&
    parsedFuelNow !== null &&
    Number.isFinite(parsedFuelNow) &&
    parsedFuelNow >= 0 &&
    parsedFuelNow < pickupFuelPercent
      ? pickupFuelPercent - parsedFuelNow
      : 0

  const normalizedOdometer = normalizeUnicodeNumerals(odometer.trim()).replace(/[\s,]/g, '')
  const parsedOdometerNow = normalizedOdometer === '' ? null : Number(normalizedOdometer)
  const currentLegKm =
    phase === 'return' &&
    currentOdometer !== null &&
    parsedOdometerNow !== null &&
    Number.isFinite(parsedOdometerNow) &&
    parsedOdometerNow >= currentOdometer
      ? parsedOdometerNow - currentOdometer
      : null
  const totalDrivenKm = currentLegKm !== null ? priorSegmentsKm + currentLegKm : null
  const excessMileage =
    phase === 'return' ? calculateExcessMileage(totalDrivenKm, kmsAllowed, excessKmRateMinor) : null

  const submit = async () => {
    setErrors({})
    setSubmitError(null)
    const parsed = handoverSchema.safeParse({ odometer, fuelPercent, notes, at })

    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'odometer')
        next[key] ??= issue.message
      }
      setErrors(next)
      return
    }

    const instant = fromDateTimeLocalValue(parsed.data.at, timeZone)
    if (!instant) {
      setErrors({ at: 'Choose a valid date and time.' })
      return
    }
    if (phase === 'return' && instant.getTime() > Date.now() + 5 * 60_000) {
      setErrors({ at: 'Return date and time cannot be in the future.' })
      return
    }

    const extraReturnLines: QuoteLine[] = []
    if (phase === 'return' && onAddReturnLines) {
      if (addLateFee && suggestedLateMinor > 0) {
        extraReturnLines.push({
          kind: 'late_return',
          description: `Late return (${lateExtraDays} ${lateExtraDays === 1 ? 'day' : 'days'})`,
          quantity: lateExtraDays,
          unitAmountMinor: dailyRateMinor ?? suggestedLateMinor,
          amountMinor: suggestedLateMinor,
          isTaxable: true,
        })
      }
      if (addExcessKmFee && excessMileage && excessMileage.chargeMinor > 0) {
        extraReturnLines.push({
          kind: 'excess_mileage',
          description: `Excess ${distanceUnit} (${excessMileage.excessKm.toLocaleString(locale ?? 'en')} ${distanceUnit} over ${excessMileage.allowedKm.toLocaleString(locale ?? 'en')} ${distanceUnit} limit)`,
          quantity: excessMileage.excessKm,
          unitAmountMinor: excessKmRateMinor,
          amountMinor: excessMileage.chargeMinor,
          isTaxable: true,
        })
      }
      if (fuelFeeInput.trim() !== '' && currency) {
        const fuelMinor = parseMoneyToMinor(fuelFeeInput.trim(), currency)
        if (fuelMinor === null || fuelMinor <= 0) {
          setErrors({ fuelFee: 'Enter a valid refuelling charge above zero, or leave blank.' })
          return
        }
        extraReturnLines.push({
          kind: 'fuel',
          description:
            fuelShortfall > 0
              ? `Refuelling charge (${fuelShortfall}% lower than hand-over)`
              : 'Refuelling charge',
          quantity: 1,
          unitAmountMinor: fuelMinor,
          amountMinor: fuelMinor,
          isTaxable: true,
        })
      }
    }

    try {
      await mutation.mutateAsync({
        odometer: parsed.data.odometer,
        fuelPercent: parsed.data.fuelPercent,
        notes: parsed.data.notes,
        at: instant.toISOString(),
      })
      if (extraReturnLines.length > 0 && onAddReturnLines) {
        await onAddReturnLines(extraReturnLines)
      }
      toast.success(
        phase === 'pickup' ? 'Vehicle handed over' : 'Return recorded',
        phase === 'pickup'
          ? 'The contract is now out with the customer.'
          : extraReturnLines.length > 0
            ? 'Return recorded and return charges added.'
            : 'Add any final charges, then complete the rental.',
      )
      onOpenChange(false)
    } catch (error) {
      const message = toErrorMessage(error)
      if (/odometer|mileage|reading|\bkm\b|\bmi\b|below|less than/i.test(message)) {
        setErrors({ odometer: message })
      } else if (/fuel/i.test(message)) {
        setErrors({ fuelPercent: message })
      } else if (/date|time|picked|return/i.test(message)) {
        setErrors({ at: message })
      } else {
        setSubmitError(message)
      }
      toast.error('Could not save this', message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={phase === 'pickup' ? 'Check the vehicle out' : 'Record the return'}
        description={
          phase === 'pickup'
            ? 'What you record here is what the customer is measured against when they bring it back.'
            : 'Compare this against the condition at hand-over before you close the contract.'
        }
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submit()} isLoading={mutation.isPending}>
              {phase === 'pickup' ? 'Hand over' : 'Record return'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Field
            label={phase === 'pickup' ? 'Handed over at' : 'Returned at'}
            required
            {...(errors.at ? { error: errors.at } : {})}
          >
            <Input
              type="datetime-local"
              value={at}
              onChange={(event) => {
                clearError('at')
                setAt(event.target.value)
              }}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={`Odometer (${distanceUnit})`}
              required
              {...(errors.odometer ? { error: errors.odometer } : {})}
              {...(currentOdometer !== null
                ? {
                    hint: `Last recorded: ${currentOdometer.toLocaleString(locale || 'en')} ${distanceUnit}`,
                  }
                : {})}
            >
              <Input
                value={odometer}
                inputMode="numeric"
                onChange={(event) => {
                  clearError('odometer')
                  setOdometer(event.target.value)
                }}
              />
            </Field>

            <Field label="Fuel (%)" {...(errors.fuelPercent ? { error: errors.fuelPercent } : {})}>
              <Input
                value={fuelPercent}
                inputMode="numeric"
                placeholder="100"
                onChange={(event) => {
                  clearError('fuelPercent')
                  setFuelPercent(event.target.value)
                }}
              />
            </Field>
          </div>

          {phase === 'return' &&
          totalDrivenKm !== null &&
          (kmsAllowed != null || priorSegmentsKm > 0) ? (
            <div className="border-line bg-surface-muted space-y-1.5 rounded-md border p-3 text-[0.8125rem]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-ink font-medium">Distance summary</span>
                <span className="numeric text-ink font-semibold">
                  {totalDrivenKm.toLocaleString(locale ?? 'en')} {distanceUnit} driven
                </span>
              </div>
              {priorSegmentsKm > 0 && currentLegKm !== null ? (
                <p className="text-ink-subtle text-[0.75rem]">
                  Combined across vehicles: {priorSegmentsKm.toLocaleString(locale ?? 'en')}{' '}
                  {distanceUnit} (previous) + {currentLegKm.toLocaleString(locale ?? 'en')}{' '}
                  {distanceUnit} (current)
                </p>
              ) : null}
              {excessMileage ? (
                <p className="text-ink-muted text-[0.75rem]">
                  Allowed: {excessMileage.allowedKm.toLocaleString(locale ?? 'en')} {distanceUnit} ·{' '}
                  {excessMileage.excessKm > 0 ? (
                    <span className="text-caution-700 font-medium">
                      Excess: {excessMileage.excessKm.toLocaleString(locale ?? 'en')} {distanceUnit}
                    </span>
                  ) : (
                    <span>Within allowance</span>
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          {phase === 'return' &&
          onAddReturnLines &&
          (suggestedLateMinor > 0 ||
            fuelShortfall > 0 ||
            (excessMileage !== null && excessMileage.chargeMinor > 0)) ? (
            <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
              <p className="text-ink text-[0.8125rem] font-medium">Suggested return charges</p>
              {excessMileage && excessMileage.chargeMinor > 0 && currency ? (
                <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
                  <input
                    type="checkbox"
                    checked={addExcessKmFee}
                    onChange={(event) => setAddExcessKmFee(event.target.checked)}
                    className="accent-brand-600 size-4 rounded"
                  />
                  <span>
                    Add excess mileage ({excessMileage.excessKm.toLocaleString(locale ?? 'en')}{' '}
                    {distanceUnit} ×{' '}
                    {formatMoney(excessKmRateMinor, currency, { locale: locale ?? 'en' })} ={' '}
                    {formatMoney(excessMileage.chargeMinor, currency, { locale: locale ?? 'en' })})
                  </span>
                </label>
              ) : null}
              {suggestedLateMinor > 0 && currency ? (
                <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
                  <input
                    type="checkbox"
                    checked={addLateFee}
                    onChange={(event) => setAddLateFee(event.target.checked)}
                    className="accent-brand-600 size-4 rounded"
                  />
                  <span>
                    Add late-return fee ({lateExtraDays} {lateExtraDays === 1 ? 'day' : 'days'} ×{' '}
                    {formatMoney(dailyRateMinor ?? 0, currency, { locale: locale ?? 'en' })} ={' '}
                    {formatMoney(suggestedLateMinor, currency, { locale: locale ?? 'en' })})
                  </span>
                </label>
              ) : null}
              {fuelShortfall > 0 && currency ? (
                <Field
                  label={`Refuelling charge (${currency})`}
                  hint={`Fuel dropped from ${pickupFuelPercent}% at hand-over to ${parsedFuelNow}% (-${fuelShortfall}%). Leave blank to add later.`}
                  {...(errors.fuelFee ? { error: errors.fuelFee } : {})}
                >
                  <Input
                    value={fuelFeeInput}
                    inputMode="decimal"
                    prefix={getCurrencySymbol(currency, locale ?? 'en')}
                    placeholder={minorToDecimalString(0, currency)}
                    onChange={(event) => {
                      clearError('fuelFee')
                      setFuelFeeInput(event.target.value)
                    }}
                  />
                </Field>
              ) : null}
            </div>
          ) : null}

          <Field
            label="Condition"
            hint="Marks, damage, anything the customer should be shown now rather than argued about later."
          >
            <Textarea
              value={notes}
              rows={4}
              maxLength={4000}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          {phase === 'pickup' ? (
            <Alert tone="info" title="The vehicle's mileage moves with this">
              Saving updates the vehicle's own odometer, so the fleet stays accurate without a
              second step.
            </Alert>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
