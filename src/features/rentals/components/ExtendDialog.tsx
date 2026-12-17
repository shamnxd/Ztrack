import { useMemo, useState } from 'react'

import { Alert, Button, Dialog, DialogContent, Field, Input, useToast } from '@/components/ui'
import { formatDateTime } from '@/lib/datetime/format'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { CommissionMode, RentalRatePlan } from '@/types/database'

import { computeUpdatedCommissionForDays } from '../commission'
import {
  type MileageAllowanceDefaults,
  billableDays,
  calculateExtendedAllowedKm,
  DEFAULT_MILEAGE_ALLOWANCE,
} from '../pricing'
import { useExtendRental, usePeriodConflicts } from '../queries'

export interface ExtendDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  vehicleId: string
  currentEndsAt: string
  startsAt: string
  dailyRateMinor: number
  currency: string
  locale: string
  timeZone: string
  returnGraceMinutes?: number
  currentBillableDays?: number
  monthlyDays?: number
  commissionMode?: CommissionMode | null
  commissionRateMinor?: number
  commissionAmountMinor?: number
  kmsAllowed?: number | null
  ratePlan?: RentalRatePlan
  distanceUnit?: string
  mileageDefaults?: MileageAllowanceDefaults
}

/**
 * Keeping a vehicle out longer.
 *
 * The extra days and their charge are one action, because they are one event.
 * Recording the new return date without the money, or the money without the
 * date, is how a contract ends up saying two different things.
 *
 * The suggested charge is the daily rate times the extra days — a starting
 * point the desk can overwrite, not a rule.
 */
export function ExtendDialog({
  open,
  onOpenChange,
  rentalId,
  vehicleId,
  currentEndsAt,
  startsAt,
  dailyRateMinor,
  currency,
  locale,
  timeZone,
  returnGraceMinutes = 0,
  currentBillableDays = 1,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
  commissionMode = null,
  commissionRateMinor = 0,
  commissionAmountMinor = 0,
  kmsAllowed = null,
  ratePlan = 'daily',
  distanceUnit = 'km',
  mileageDefaults,
}: ExtendDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const extend = useExtendRental(rentalId)

  const [newEndsAtLocal, setNewEndsAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(Date.parse(currentEndsAt) + 24 * 60 * 60 * 1000), timeZone),
  )
  const [charge, setCharge] = useState('')
  const [hasTouchedCharge, setHasTouchedCharge] = useState(false)
  const [kmsInput, setKmsInput] = useState('')
  const [hasTouchedKms, setHasTouchedKms] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [chargeError, setChargeError] = useState<string | null>(null)
  const [kmsError, setKmsError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const newEndsAt = useMemo(
    () => fromDateTimeLocalValue(newEndsAtLocal, timeZone),
    [newEndsAtLocal, timeZone],
  )

  const isLater = Boolean(newEndsAt && newEndsAt.getTime() > Date.parse(currentEndsAt))

  // Extra days are the difference between the whole hire before and after, so a
  // contract extended twice never gains or loses a day to rounding.
  const additionalDays = useMemo(() => {
    if (!newEndsAt || !isLater) return 0
    const before = billableDays(new Date(startsAt), new Date(currentEndsAt), returnGraceMinutes)
    const after = billableDays(new Date(startsAt), newEndsAt, returnGraceMinutes)
    return Math.max(0, after - before)
  }, [newEndsAt, isLater, startsAt, currentEndsAt, returnGraceMinutes])

  const suggested = additionalDays * dailyRateMinor
  if (!hasTouchedCharge && suggested > 0 && charge !== minorToDecimalString(suggested, currency)) {
    setCharge(minorToDecimalString(suggested, currency))
  }

  const nextTotalDays = Math.max(currentBillableDays, 1) + additionalDays

  const projectedCommissionMinor = computeUpdatedCommissionForDays(
    commissionMode,
    commissionRateMinor,
    commissionAmountMinor,
    nextTotalDays,
    monthlyDays,
  )

  const hasMileageCap = kmsAllowed !== null && kmsAllowed !== undefined && kmsAllowed > 0
  const projectedKmsAllowed = hasMileageCap
    ? calculateExtendedAllowedKm(
        kmsAllowed,
        currentBillableDays,
        nextTotalDays,
        ratePlan,
        mileageDefaults,
      )
    : null
  const resolvedKmsInput = hasTouchedKms
    ? kmsInput
    : projectedKmsAllowed !== null
      ? String(projectedKmsAllowed)
      : ''

  const conflictsQuery = usePeriodConflicts(
    open ? vehicleId : null,
    currentEndsAt,
    isLater && newEndsAt ? newEndsAt.toISOString() : null,
    rentalId,
  )
  const conflicts = conflictsQuery.data ?? []

  const submit = async () => {
    if (!newEndsAt || !isLater) {
      setError(t('workspace.extra.rentalOps.newReturnAfterCurrentError'))
      return
    }

    const chargeMinor = parseMoneyToMinor(charge || '0', currency)
    if (chargeMinor === null || chargeMinor < 0) {
      setChargeError(t('workspace.extra.rentalOps.invalidExtensionChargeError'))
      return
    }

    let nextKmsAllowed: number | undefined
    if (hasMileageCap) {
      const trimmedKms = resolvedKmsInput.trim()
      const parsedKms = trimmedKms === '' ? null : Number(trimmedKms)
      if (parsedKms === null || !Number.isInteger(parsedKms) || parsedKms < 0) {
        setKmsError(t('workspace.extra.rentalOps.kmsAllowedWholeError'))
        return
      }
      nextKmsAllowed = parsedKms
    }

    setError(null)
    setChargeError(null)
    setKmsError(null)
    setSubmitError(null)

    try {
      await extend.mutateAsync({
        newEndsAt: newEndsAt.toISOString(),
        chargeMinor,
        description:
          additionalDays > 0
            ? `Extension — ${additionalDays} ${additionalDays === 1 ? 'day' : 'days'}`
            : 'Extension',
        additionalDays,
        ...(nextKmsAllowed !== undefined ? { kmsAllowed: nextKmsAllowed } : {}),
      })
      toast.success(
        t('workspace.extra.rentalOps.extendedToast'),
        t('workspace.extra.rentalOps.nowDueBack', {
          when: formatDateTime(newEndsAt, { locale, timeZone }),
        }),
      )
      onOpenChange(false)
    } catch (failure) {
      const message = toErrorMessage(failure)
      if (/charge|amount/i.test(message)) {
        setChargeError(message)
      } else if (/date|return|overlap|conflict/i.test(message)) {
        setError(message)
      } else {
        setSubmitError(message)
      }
      toast.error(t('workspace.extra.rentalOps.couldNotExtend'), message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.extendTitle')}
        description={t('workspace.extra.rentalOps.currentlyDueBack', {
          when: formatDateTime(new Date(currentEndsAt), { locale, timeZone }),
        })}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={extend.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={extend.isPending}
              disabled={conflicts.length > 0}
            >
              {t('workspace.extra.rentalOps.extendBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Field
            label={t('workspace.extra.rentalOps.newReturnDate')}
            required
            {...(error ? { error } : {})}
          >
            <Input
              type="datetime-local"
              value={newEndsAtLocal}
              onChange={(event) => {
                setNewEndsAtLocal(event.target.value)
                if (error) setError(null)
                if (submitError) setSubmitError(null)
              }}
            />
          </Field>

          <Field
            label={t('workspace.extra.rentalOps.extraChargeLabel')}
            {...(chargeError ? { error: chargeError } : {})}
            hint={
              suggested > 0
                ? t('workspace.extra.rentalOps.suggestedExtendHint', {
                    days: additionalDays,
                    dayUnit:
                      additionalDays === 1
                        ? t('workspace.extra.rentalOps.daySingle')
                        : t('workspace.extra.rentalOps.dayPlural'),
                    rate: formatMoney(dailyRateMinor, currency, { locale }),
                    total: formatMoney(suggested, currency, { locale }),
                  })
                : t('workspace.extra.rentalOps.leaveZeroHint')
            }
          >
            <Input
              value={charge}
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, locale)}
              placeholder={formatCurrencyZeroPlaceholder(currency)}
              onChange={(event) => {
                setHasTouchedCharge(true)
                setCharge(event.target.value)
                if (chargeError) setChargeError(null)
                if (submitError) setSubmitError(null)
              }}
            />
          </Field>

          {hasMileageCap ? (
            <Field
              label={t('workspace.extra.rentalOps.allowedKm')}
              {...(kmsError ? { error: kmsError } : {})}
              hint={
                projectedKmsAllowed !== null && projectedKmsAllowed !== kmsAllowed
                  ? `${kmsAllowed.toLocaleString(locale)} ${distanceUnit} → ${projectedKmsAllowed.toLocaleString(locale)} ${distanceUnit}`
                  : t('workspace.extra.rentalOps.allowedDistanceTip')
              }
            >
              <Input
                type="number"
                min={0}
                step={1}
                value={resolvedKmsInput}
                onChange={(event) => {
                  setHasTouchedKms(true)
                  setKmsInput(event.target.value)
                  if (kmsError) setKmsError(null)
                  if (submitError) setSubmitError(null)
                }}
              />
            </Field>
          ) : null}

          {(commissionMode === 'per_day' || commissionMode === 'per_month') &&
          commissionRateMinor > 0 &&
          projectedCommissionMinor !== commissionAmountMinor ? (
            <Alert tone="info">
              {commissionMode === 'per_month'
                ? t('workspace.extra.rentalOps.extendMonthlyCommissionNotice', {
                    rate: formatMoney(commissionRateMinor, currency, { locale }),
                    from: formatMoney(commissionAmountMinor, currency, { locale }),
                    to: formatMoney(projectedCommissionMinor, currency, { locale }),
                  })
                : t('workspace.extra.rentalOps.extendCommissionNotice', {
                    rate: formatMoney(commissionRateMinor, currency, { locale }),
                    from: formatMoney(commissionAmountMinor, currency, { locale }),
                    to: formatMoney(projectedCommissionMinor, currency, { locale }),
                  })}
            </Alert>
          ) : null}

          {conflicts.length > 0 ? (
            <Alert
              tone="critical"
              title={t('workspace.extra.rentalOps.anotherContractNeedsVehicle')}
            >
              {conflicts.map((conflict) => (
                <p key={conflict.rental_id}>
                  {t('workspace.extra.rentalOps.holdsFrom', {
                    reference: conflict.reference,
                    when: formatDateTime(new Date(conflict.starts_at), { locale, timeZone }),
                  })}
                </p>
              ))}
            </Alert>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
