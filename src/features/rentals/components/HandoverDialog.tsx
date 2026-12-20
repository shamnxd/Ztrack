import { useState } from 'react'

import {
  Alert,
  Button,
  ButtonLink,
  Dialog,
  DialogContent,
  Field,
  Input,
  Textarea,
  useToast,
} from '@/components/ui'
import type { VehicleMovement } from '@/types/database'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { normalizeUnicodeNumerals } from '@/lib/i18n/numerals'
import {
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'

import {
  calculateExcessMileage,
  formatGracePeriod,
  lateReturnBillableDays,
  normalizeGraceMinutes,
  type QuoteLine,
} from '../pricing'
import { useCheckInRental, useCheckOutRental, useUpdateVehicleCheckReport } from '../queries'
import { handoverSchema } from '../schemas'
import {
  type VehicleCheckReport,
  hasVehicleCheckReportData,
  normalizeVehicleCheckReport,
} from '../vehicle-check-report'
import { VehicleCheckReportEditor } from './VehicleCheckReportEditor'

function isFutureReturnTimestamp(instant: Date): boolean {
  return instant.getTime() > Date.now() + 5 * 60_000
}

export interface HandoverDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  phase: 'pickup' | 'return'
  timeZone: string
  distanceUnit: 'km' | 'mi'
  /** The last known reading, so the desk can see what it is starting from. */
  currentOdometer: number | null
  currentFuelPercent?: number | null
  endsAt?: string | null
  dailyRateMinor?: number | null
  currency?: string | null
  locale?: string | null
  pickupFuelPercent?: number | null
  kmsAllowed?: number | null
  excessKmRateMinor?: number
  /** Distance already covered on earlier vehicle legs (mid-rental replacement swaps). */
  priorSegmentsKm?: number
  /** Extra minutes allowed past agreed return before next day's rental is charged. */
  returnGraceMinutes?: number
  /** Only enabled for bilingual agreement agencies. */
  showVehicleCheckReport?: boolean
  initialVehicleCheckReport?: VehicleCheckReport | null
  openMovement?: Pick<VehicleMovement, 'id' | 'operator_name' | 'started_at'> | null
  movementCloseHref?: string | null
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
  currentFuelPercent = null,
  endsAt = null,
  dailyRateMinor = null,
  currency = null,
  locale = 'en',
  pickupFuelPercent = null,
  kmsAllowed = null,
  excessKmRateMinor = 0,
  priorSegmentsKm = 0,
  returnGraceMinutes = 0,
  showVehicleCheckReport = false,
  initialVehicleCheckReport = null,
  openMovement = null,
  movementCloseHref = null,
  onAddReturnLines,
}: HandoverDialogProps) {
  const isCheckOutBlockedByMovement = phase === 'pickup' && Boolean(openMovement)
  const { t } = useAppTranslation()
  const toast = useToast()
  const checkOut = useCheckOutRental(rentalId)
  const checkIn = useCheckInRental(rentalId)
  const saveCheckReport = useUpdateVehicleCheckReport(rentalId)
  const mutation = phase === 'pickup' ? checkOut : checkIn

  const [odometer, setOdometer] = useState(currentOdometer === null ? '' : String(currentOdometer))
  const [syncedOdometer, setSyncedOdometer] = useState(currentOdometer)
  const [isOdometerDirty, setIsOdometerDirty] = useState(false)
  if (currentOdometer !== syncedOdometer) {
    setSyncedOdometer(currentOdometer)
    if (!isOdometerDirty) {
      setOdometer(currentOdometer === null ? '' : String(currentOdometer))
    }
  }
  const [fuelPercent, setFuelPercent] = useState(
    currentFuelPercent === null || currentFuelPercent === undefined
      ? ''
      : String(currentFuelPercent),
  )
  const [syncedFuel, setSyncedFuel] = useState(currentFuelPercent)
  const [isFuelDirty, setIsFuelDirty] = useState(false)
  if (currentFuelPercent !== syncedFuel) {
    setSyncedFuel(currentFuelPercent)
    if (!isFuelDirty) {
      setFuelPercent(
        currentFuelPercent === null || currentFuelPercent === undefined
          ? ''
          : String(currentFuelPercent),
      )
    }
  }
  const [notes, setNotes] = useState('')
  const [at, setAt] = useState(() => toDateTimeLocalValue(new Date(), timeZone))
  const [addLateFee, setAddLateFee] = useState(true)
  const [addExcessKmFee, setAddExcessKmFee] = useState(true)
  const [fuelFeeInput, setFuelFeeInput] = useState('')
  const [checkReport, setCheckReport] = useState<VehicleCheckReport>(() =>
    normalizeVehicleCheckReport(initialVehicleCheckReport),
  )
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

  const safeGraceMinutes = normalizeGraceMinutes(returnGraceMinutes)
  const instantPreview = fromDateTimeLocalValue(at, timeZone)
  const scheduledEnd = endsAt ? new Date(endsAt) : null
  const isPastScheduledEnd = Boolean(
    phase === 'return' &&
    instantPreview &&
    scheduledEnd &&
    !Number.isNaN(scheduledEnd.getTime()) &&
    instantPreview.getTime() > scheduledEnd.getTime(),
  )
  const lateExtraDays =
    phase === 'return' && instantPreview && scheduledEnd && !Number.isNaN(scheduledEnd.getTime())
      ? lateReturnBillableDays(scheduledEnd, instantPreview, safeGraceMinutes)
      : 0
  const isWithinGraceWindow = isPastScheduledEnd && lateExtraDays === 0 && safeGraceMinutes > 0
  const graceDeadline =
    scheduledEnd && safeGraceMinutes > 0
      ? new Date(scheduledEnd.getTime() + safeGraceMinutes * 60_000)
      : null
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
    if (isCheckOutBlockedByMovement && openMovement) {
      setSubmitError(
        t('workspace.extra.rentalOps.openMovementBlockingDesc', {
          operator: openMovement.operator_name,
        }),
      )
      return
    }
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
    if (phase === 'return' && isFutureReturnTimestamp(instant)) {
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
      if (
        showVehicleCheckReport &&
        (hasVehicleCheckReportData(checkReport) || initialVehicleCheckReport !== null)
      ) {
        await saveCheckReport.mutateAsync(
          hasVehicleCheckReportData(checkReport) ? checkReport : null,
        )
      }
      if (extraReturnLines.length > 0 && onAddReturnLines) {
        await onAddReturnLines(extraReturnLines)
      }
      toast.success(
        phase === 'pickup'
          ? t('workspace.extra.rentalOps.vehicleHandedOver')
          : t('workspace.extra.rentalOps.returnRecorded'),
        phase === 'pickup'
          ? t('workspace.extra.rentalOps.contractNowWithCustomer')
          : extraReturnLines.length > 0
            ? t('workspace.extra.rentalOps.returnChargesAdded')
            : t('workspace.extra.rentalOps.addFinalChargesHint'),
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
      toast.error(t('workspace.extra.rentalOps.couldNotSave'), message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={
          phase === 'pickup'
            ? t('workspace.extra.rentalOps.checkOutTitle')
            : t('workspace.extra.rentalOps.recordReturnTitle')
        }
        description={
          phase === 'pickup'
            ? t('workspace.extra.rentalOps.checkOutDesc')
            : t('workspace.extra.rentalOps.recordReturnDesc')
        }
        size={showVehicleCheckReport ? 'lg' : 'md'}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending || saveCheckReport.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              disabled={isCheckOutBlockedByMovement}
              isLoading={mutation.isPending || saveCheckReport.isPending}
            >
              {phase === 'pickup'
                ? t('workspace.extra.rentalOps.handOverBtn')
                : t('workspace.extra.rentalOps.recordReturnBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {isCheckOutBlockedByMovement && openMovement ? (
            <Alert tone="caution" title={t('workspace.extra.rentalOps.openMovementBlockingTitle')}>
              <div className="space-y-2">
                <p>
                  {t('workspace.extra.rentalOps.openMovementBlockingDesc', {
                    operator: openMovement.operator_name,
                  })}
                </p>
                {movementCloseHref ? (
                  <div>
                    <ButtonLink to={movementCloseHref} size="sm" variant="secondary">
                      {t('workspace.extra.rentalOps.closeMovementBtn')}
                    </ButtonLink>
                  </div>
                ) : null}
              </div>
            </Alert>
          ) : null}
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Field
            label={
              phase === 'pickup'
                ? t('workspace.extra.rentalOps.handedOverAt')
                : t('workspace.extra.rentalOps.returnedAt')
            }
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
              label={t('workspace.extra.rentalOps.odometerLabel', { unit: distanceUnit })}
              required
              {...(errors.odometer ? { error: errors.odometer } : {})}
              {...(currentOdometer !== null
                ? {
                    hint: t('workspace.extra.rentalOps.lastRecordedHint', {
                      value: currentOdometer.toLocaleString(locale || 'en'),
                      unit: distanceUnit,
                    }),
                  }
                : {})}
            >
              <Input
                value={odometer}
                inputMode="numeric"
                onChange={(event) => {
                  clearError('odometer')
                  setIsOdometerDirty(true)
                  setOdometer(event.target.value)
                }}
              />
            </Field>

            <Field
              label={t('workspace.extra.rentalOps.fuelLabel')}
              {...(errors.fuelPercent ? { error: errors.fuelPercent } : {})}
            >
              <Input
                value={fuelPercent}
                inputMode="numeric"
                placeholder="100"
                onChange={(event) => {
                  clearError('fuelPercent')
                  setIsFuelDirty(true)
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
                <span className="text-ink font-medium">
                  {t('workspace.extra.rentalOps.distanceSummary')}
                </span>
                <span className="numeric text-ink font-semibold">
                  {totalDrivenKm.toLocaleString(locale ?? 'en')} {distanceUnit}{' '}
                  {t('workspace.extra.rentalOps.drivenSuffix')}
                </span>
              </div>
              {priorSegmentsKm > 0 && currentLegKm !== null ? (
                <p className="text-ink-subtle text-[0.75rem]">
                  {t('workspace.extra.rentalOps.combinedAcrossVehicles', {
                    prior: priorSegmentsKm.toLocaleString(locale ?? 'en'),
                    current: currentLegKm.toLocaleString(locale ?? 'en'),
                    unit: distanceUnit,
                  })}
                </p>
              ) : null}
              {excessMileage ? (
                <p className="text-ink-muted text-[0.75rem]">
                  {t('workspace.extra.rentalOps.allowedLabel', {
                    allowed: excessMileage.allowedKm.toLocaleString(locale ?? 'en'),
                    unit: distanceUnit,
                  })}{' '}
                  ·{' '}
                  {excessMileage.excessKm > 0 ? (
                    <span className="text-caution-700 font-medium">
                      {t('workspace.extra.rentalOps.excessLabel', {
                        excess: excessMileage.excessKm.toLocaleString(locale ?? 'en'),
                        unit: distanceUnit,
                      })}
                    </span>
                  ) : (
                    <span>{t('workspace.extra.rentalOps.withinAllowance')}</span>
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          {isWithinGraceWindow && graceDeadline ? (
            <Alert tone="info">
              {t('workspace.extra.rentalOps.withinGracePeriodNotice', {
                grace: formatGracePeriod(safeGraceMinutes),
                deadline: formatDateTime(graceDeadline, { locale: locale ?? 'en', timeZone }),
              })}
            </Alert>
          ) : null}

          {phase === 'return' &&
          onAddReturnLines &&
          (suggestedLateMinor > 0 ||
            fuelShortfall > 0 ||
            (excessMileage !== null && excessMileage.chargeMinor > 0)) ? (
            <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
              <p className="text-ink text-[0.8125rem] font-medium">
                {t('workspace.extra.rentalOps.suggestedReturnCharges')}
              </p>
              {excessMileage && excessMileage.chargeMinor > 0 && currency ? (
                <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
                  <input
                    type="checkbox"
                    checked={addExcessKmFee}
                    onChange={(event) => setAddExcessKmFee(event.target.checked)}
                    className="accent-brand-600 size-4 rounded"
                  />
                  <span>
                    {t('workspace.extra.rentalOps.addExcessMileage', {
                      excess: excessMileage.excessKm.toLocaleString(locale ?? 'en'),
                      unit: distanceUnit,
                      rate: formatMoney(excessKmRateMinor, currency, { locale: locale ?? 'en' }),
                      total: formatMoney(excessMileage.chargeMinor, currency, {
                        locale: locale ?? 'en',
                      }),
                    })}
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
                    {t('workspace.extra.rentalOps.addLateReturnFee', {
                      days: lateExtraDays,
                      dayUnit:
                        lateExtraDays === 1
                          ? t('workspace.extra.rentalOps.daySingle')
                          : t('workspace.extra.rentalOps.dayPlural'),
                      rate: formatMoney(dailyRateMinor ?? 0, currency, { locale: locale ?? 'en' }),
                      total: formatMoney(suggestedLateMinor, currency, { locale: locale ?? 'en' }),
                    })}
                  </span>
                </label>
              ) : null}
              {fuelShortfall > 0 && currency ? (
                <Field
                  label={t('workspace.extra.rentalOps.refuellingChargeLabel', { currency })}
                  hint={t('workspace.extra.rentalOps.fuelDroppedHint', {
                    from: pickupFuelPercent ?? 0,
                    to: parsedFuelNow ?? 0,
                    diff: fuelShortfall,
                  })}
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
            label={t('workspace.extra.rentalOps.conditionLabel')}
            hint={t('workspace.extra.rentalOps.conditionHint')}
          >
            <Textarea
              value={notes}
              rows={4}
              maxLength={4000}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          {showVehicleCheckReport ? (
            <div className="border-line space-y-2 rounded-lg border p-3">
              <div>
                <p className="text-ink text-[0.8125rem] font-semibold">
                  {t('workspace.extra.rentalOps.vehicleCheckReportTitle')}
                </p>
                <p className="text-ink-subtle text-[0.75rem]">
                  {t('workspace.extra.rentalOps.vehicleCheckReportDesc')}
                </p>
              </div>
              <VehicleCheckReportEditor
                value={checkReport}
                onChange={setCheckReport}
                mode={phase}
              />
            </div>
          ) : null}

          {phase === 'pickup' ? (
            <Alert tone="info" title={t('workspace.extra.rentalOps.mileageMovesTitle')}>
              {t('workspace.extra.rentalOps.mileageMovesBody')}
            </Alert>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
