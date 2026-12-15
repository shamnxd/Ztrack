import { useMemo, useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import { formatDateTime } from '@/lib/datetime/format'
import {
  addDaysInTimeZone,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
} from '@/lib/datetime/timezone'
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
  DEFAULT_MILEAGE_ALLOWANCE,
  billableDays,
  calculateMonthlyHireMinor,
  describeDayRounding,
  formatTaxRate,
} from '../pricing'
import { usePeriodConflicts, useUpdateRentalAgreement } from '../queries'

export interface EditAgreementDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  vehicleId: string
  customerId: string
  startsAt: string
  endsAt: string
  ratePlan: RentalRatePlan
  dailyRateMinor: number
  monthlyRateMinor: number | null
  extrasMinor: number
  nonBaseDiscountMinor: number
  taxRateBps: number
  taxableExtrasNetMinor: number
  amountPaidMinor: number
  currency: string
  locale: string
  timeZone: string
  returnGraceMinutes?: number
  monthlyDays?: number
  commissionMode?: CommissionMode | null
  commissionRateMinor?: number
  commissionAmountMinor?: number
}

/**
 * Edit an open agreement's customer, hire dates, and daily/monthly rate in one place.
 *
 * Only permitted while the rental is open (draft, confirmed reservation, or active).
 * The database RPC updates `rentals`, the base hire line item, `total_minor`,
 * `balance_due_minor`, commission, and live agreement snapshot atomically.
 */
export function EditAgreementDialog({
  open,
  onOpenChange,
  rentalId,
  vehicleId,
  customerId: initialCustomerId,
  startsAt,
  endsAt,
  ratePlan,
  dailyRateMinor,
  monthlyRateMinor,
  extrasMinor,
  nonBaseDiscountMinor,
  taxRateBps,
  taxableExtrasNetMinor,
  amountPaidMinor,
  currency,
  locale,
  timeZone,
  returnGraceMinutes = 0,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
  commissionMode = null,
  commissionRateMinor = 0,
  commissionAmountMinor = 0,
}: EditAgreementDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const updateAgreement = useUpdateRentalAgreement(rentalId)
  const customersQuery = useCustomerList({ pageSize: 200, sort: 'name' })

  const isMonthly = ratePlan === 'monthly'
  const initialMonthlyMinor = monthlyRateMinor ?? dailyRateMinor * monthlyDays

  const [customerId, setCustomerId] = useState(initialCustomerId)
  const [startsAtLocal, setStartsAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(startsAt), timeZone),
  )
  const [endsAtLocal, setEndsAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(endsAt), timeZone),
  )
  const [daysDraft, setDaysDraft] = useState<string | null>(null)
  const [rateInput, setRateInput] = useState(() =>
    minorToDecimalString(isMonthly ? initialMonthlyMinor : dailyRateMinor, currency),
  )
  const [dateError, setDateError] = useState<string | null>(null)
  const [rateError, setRateError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const customerOptions = useMemo(() => {
    const rows = customersQuery.data?.rows ?? []
    return rows.map((row) => ({
      value: row.customer_id,
      label: row.display_name,
    }))
  }, [customersQuery.data])

  const parsedStartsAt = useMemo(
    () => fromDateTimeLocalValue(startsAtLocal, timeZone),
    [startsAtLocal, timeZone],
  )
  const parsedEndsAt = useMemo(
    () => fromDateTimeLocalValue(endsAtLocal, timeZone),
    [endsAtLocal, timeZone],
  )
  const periodValid = Boolean(
    parsedStartsAt && parsedEndsAt && parsedEndsAt.getTime() > parsedStartsAt.getTime(),
  )

  const days = useMemo(() => {
    if (!periodValid || !parsedStartsAt || !parsedEndsAt) return 0
    return billableDays(parsedStartsAt, parsedEndsAt, returnGraceMinutes)
  }, [periodValid, parsedStartsAt, parsedEndsAt, returnGraceMinutes])

  const parsedRateMinor = parseMoneyToMinor(rateInput, currency)
  const rateMinor = parsedRateMinor !== null && parsedRateMinor >= 0 ? parsedRateMinor : 0

  const effectiveDailyMinor = isMonthly
    ? Math.round(rateMinor / Math.max(monthlyDays, 1))
    : rateMinor

  const projectedBaseMinor =
    days > 0
      ? isMonthly
        ? calculateMonthlyHireMinor(days, rateMinor, monthlyDays)
        : days * rateMinor
      : 0

  const projectedTaxableMinor = Math.max(projectedBaseMinor + taxableExtrasNetMinor, 0)
  const projectedTaxMinor = Math.round((projectedTaxableMinor * taxRateBps) / 10_000)
  const projectedTotalMinor =
    projectedBaseMinor + extrasMinor - nonBaseDiscountMinor + projectedTaxMinor
  const projectedBalanceDueMinor = projectedTotalMinor - amountPaidMinor

  const projectedCommissionMinor =
    days > 0
      ? computeUpdatedCommissionForDays(
          commissionMode,
          commissionRateMinor,
          commissionAmountMinor,
          days,
          monthlyDays,
        )
      : commissionAmountMinor

  const conflictsQuery = usePeriodConflicts(
    open && periodValid ? vehicleId : null,
    periodValid && parsedStartsAt ? parsedStartsAt.toISOString() : null,
    periodValid && parsedEndsAt ? parsedEndsAt.toISOString() : null,
    rentalId,
  )
  const conflicts = conflictsQuery.data ?? []

  const dayUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.rentalOps.daySingle')
      : t('workspace.extra.rentalOps.dayPlural')

  const submit = async () => {
    if (!parsedStartsAt || !parsedEndsAt || parsedEndsAt.getTime() <= parsedStartsAt.getTime()) {
      setDateError(t('workspace.extra.rentalsUi.returnAfterCollection'))
      return
    }
    if (parsedRateMinor === null || parsedRateMinor < 0) {
      setRateError(t('workspace.extra.rentalOps.invalidRateError'))
      return
    }
    if (!customerId) {
      setSubmitError(t('workspace.extra.financePagesDeep.selectCustomerError'))
      return
    }
    if (projectedTotalMinor < 0) {
      setRateError(t('workspace.extra.rentalOps.discountExceedsTotalError'))
      return
    }

    setDateError(null)
    setRateError(null)
    setSubmitError(null)

    try {
      await updateAgreement.mutateAsync({
        customerId,
        startsAt: parsedStartsAt.toISOString(),
        endsAt: parsedEndsAt.toISOString(),
        dailyRateMinor: effectiveDailyMinor,
        monthlyRateMinor: isMonthly ? parsedRateMinor : monthlyRateMinor,
      })
      toast.success(
        t('workspace.extra.rentalOps.agreementUpdatedToast'),
        t('workspace.extra.rentalOps.agreementUpdatedDesc'),
      )
      onOpenChange(false)
    } catch (failure) {
      const message = toErrorMessage(failure)
      if (/date|return|collection|overlap|conflict/i.test(message)) {
        setDateError(message)
      } else if (/rate|discount|charge|amount/i.test(message)) {
        setRateError(message)
      } else {
        setSubmitError(message)
      }
      toast.error(t('workspace.extra.rentalOps.couldNotUpdateAgreement'), message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.editAgreementTitle')}
        description={t('workspace.extra.rentalOps.editAgreementDesc')}
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={updateAgreement.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={updateAgreement.isPending}
              disabled={!periodValid || conflicts.length > 0 || parsedRateMinor === null}
            >
              {t('workspace.extra.rentalOps.saveAgreementChangesBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Field label={t('workspace.ui.customer')} required>
            <Select
              value={customerId}
              onChange={(event) => {
                setCustomerId(event.target.value)
                if (submitError) setSubmitError(null)
              }}
              options={customerOptions}
              searchable
              placeholder={
                customersQuery.isPending
                  ? t('common.loading')
                  : t('workspace.extra.rentalOps.selectCustomerPlaceholder')
              }
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_minmax(0,1fr)]">
            <Field label={t('workspace.extra.rentalsUi.collection')} required>
              <Input
                type="datetime-local"
                value={startsAtLocal}
                onChange={(event) => {
                  const nextValue = event.target.value
                  setStartsAtLocal(nextValue)
                  setDateError(null)
                  setSubmitError(null)
                  const nextStartsAt = fromDateTimeLocalValue(nextValue, timeZone)
                  if (nextStartsAt && days > 0) {
                    setEndsAtLocal(
                      toDateTimeLocalValue(
                        addDaysInTimeZone(nextStartsAt, timeZone, days),
                        timeZone,
                      ),
                    )
                    setDaysDraft(null)
                  }
                }}
              />
            </Field>

            <Field label={t('workspace.extra.rentalOps.numberOfDaysLabel')}>
              <Input
                type="number"
                min={1}
                max={3650}
                numeric
                suffix={dayUnit(days > 0 ? days : 1)}
                value={daysDraft ?? (days > 0 ? String(days) : '')}
                onChange={(event) => {
                  const raw = event.target.value
                  setDaysDraft(raw)
                  const trimmed = raw.trim()
                  if (!/^\d+$/.test(trimmed)) return
                  const count = Number.parseInt(trimmed, 10)
                  if (count >= 1 && count <= 3650 && parsedStartsAt) {
                    setEndsAtLocal(
                      toDateTimeLocalValue(
                        addDaysInTimeZone(parsedStartsAt, timeZone, count),
                        timeZone,
                      ),
                    )
                    setDateError(null)
                    setSubmitError(null)
                  }
                }}
                onBlur={() => setDaysDraft(null)}
                className="border-brand-300 bg-brand-50/40 text-brand-950 font-semibold"
              />
            </Field>

            <Field
              label={t('workspace.extra.rentalsUi.returnLabel')}
              required
              {...(dateError
                ? { error: dateError }
                : !periodValid
                  ? { error: t('workspace.extra.rentalsUi.returnAfterCollection') }
                  : {})}
            >
              <Input
                type="datetime-local"
                value={endsAtLocal}
                onChange={(event) => {
                  setEndsAtLocal(event.target.value)
                  setDaysDraft(null)
                  setDateError(null)
                  setSubmitError(null)
                }}
              />
            </Field>
          </div>

          {periodValid && parsedStartsAt && parsedEndsAt ? (
            <p className="text-ink-subtle text-xs">
              {describeDayRounding(parsedStartsAt, parsedEndsAt, returnGraceMinutes)}
            </p>
          ) : null}

          <Field
            label={
              isMonthly
                ? t('workspace.extra.rentalOps.monthlyRateLabel')
                : t('workspace.extra.rentalOps.dailyRateLabel')
            }
            required
            {...(rateError ? { error: rateError } : {})}
            hint={
              isMonthly && parsedRateMinor !== null
                ? t('workspace.extra.rentalOps.monthlyRateDailyEqHint', {
                    daily: formatMoney(effectiveDailyMinor, currency, { locale }),
                    days: monthlyDays,
                  })
                : undefined
            }
          >
            <Input
              value={rateInput}
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, locale)}
              placeholder={formatCurrencyZeroPlaceholder(currency)}
              onChange={(event) => {
                setRateInput(event.target.value)
                if (rateError) setRateError(null)
                if (submitError) setSubmitError(null)
              }}
            />
          </Field>

          {conflicts.length > 0 ? (
            <Alert
              tone="critical"
              title={t('workspace.extra.rentalOps.anotherContractNeedsVehicle')}
            >
              {conflicts.map((conflict) => (
                <p key={conflict.rental_id}>
                  {conflict.reference} ·{' '}
                  {formatDateTime(new Date(conflict.starts_at), { locale, timeZone })} →{' '}
                  {formatDateTime(new Date(conflict.ends_at), { locale, timeZone })}
                </p>
              ))}
            </Alert>
          ) : null}

          {periodValid && parsedRateMinor !== null ? (
            <div className="border-line bg-surface-muted/60 space-y-1.5 rounded-lg border p-3.5 text-[0.8125rem]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">
                  {t('workspace.extra.rentalOps.updatedHireLine', {
                    days,
                    dayUnit: dayUnit(days),
                  })}
                </span>
                <span className="numeric text-ink font-medium">
                  {formatMoney(projectedBaseMinor, currency, { locale })}
                </span>
              </div>
              {taxRateBps > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t('workspace.extra.rentalOps.taxWithRateLabel', {
                      rate: formatTaxRate(taxRateBps),
                    })}
                  </span>
                  <span className="numeric text-ink">
                    {formatMoney(projectedTaxMinor, currency, { locale })}
                  </span>
                </div>
              ) : null}
              <div className="border-line flex items-center justify-between gap-2 border-t pt-1.5">
                <span className="text-ink font-semibold">
                  {t('workspace.extra.rentalOps.updatedContractTotal')}
                </span>
                <span className="numeric text-ink font-semibold">
                  {formatMoney(projectedTotalMinor, currency, { locale })}
                </span>
              </div>
              {amountPaidMinor > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t('workspace.extra.rentalOps.alreadyPaidLabel')}
                  </span>
                  <span className="numeric text-ink-muted">
                    −{formatMoney(amountPaidMinor, currency, { locale })}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">
                  {projectedBalanceDueMinor < 0
                    ? t('workspace.extra.rentalOps.overpaidCreditBalanceLabel')
                    : t('workspace.extra.rentalOps.updatedBalanceDueLabel')}
                </span>
                <span
                  className={
                    projectedBalanceDueMinor < 0
                      ? 'numeric text-brand-700 font-semibold'
                      : 'numeric text-ink font-semibold'
                  }
                >
                  {formatMoney(Math.abs(projectedBalanceDueMinor), currency, { locale })}
                </span>
              </div>
            </div>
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
        </div>
      </DialogContent>
    </Dialog>
  )
}
