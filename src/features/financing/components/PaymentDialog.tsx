import { Info, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'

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
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { FinancingAgreementOverview, FinancingInstallmentStatus } from '@/types/database'

import { PAYMENT_PURPOSE_LABELS } from '../domain'
import { type FinancingExcessMode } from '../api'
import { useDuplicatePayments, useRecordPayment } from '../queries'
import {
  PAYMENT_PURPOSE_VALUES,
  buildFinancingPaymentSchema,
  emptyPaymentForm,
  type FinancingPaymentFormInput,
} from '../schemas'

export interface PaymentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  agreement: FinancingAgreementOverview
  installments: readonly FinancingInstallmentStatus[]
  /** Pre-selected when the dialog was opened from a schedule row. */
  installment?: FinancingInstallmentStatus | null
  locale: string
  todayIso: string
}

const METHODS = [
  { value: '', label: 'Not recorded' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'online', label: 'Online' },
  { value: 'other', label: 'Other' },
]

/**
 * Recording what actually went to the lender.
 *
 * The split is optional, and that is the point. Somebody who only knows that
 * 4,300 left the account can save that in four keystrokes; whatever the
 * components do not explain becomes unallocated, which every total downstream
 * reports honestly rather than counting as interest.
 *
 * Where the schedule knows the split, it is offered as a suggestion and labelled
 * as one. It is what the contract said would happen, not what the lender
 * confirmed happened, and the difference is left to the person who has the
 * statement in front of them.
 */
export function PaymentDialog(props: PaymentDialogProps) {
  if (!props.open) return null
  return <PaymentDialogContent {...props} />
}

function computeScheduledSplit(
  row: FinancingInstallmentStatus,
  paymentMinor: number,
  currency: string,
): { principal: string; interest: string } | null {
  if (row.expected_principal_minor === null || row.expected_interest_minor === null) return null
  const capMinor = Math.min(Math.max(paymentMinor, 0), row.outstanding_minor)
  const expectedTotal = Math.max(row.expected_principal_minor + row.expected_interest_minor, 1)
  const interestMinor = Math.min(
    capMinor,
    Math.round((capMinor * row.expected_interest_minor) / expectedTotal),
  )
  const principalMinor = Math.max(0, capMinor - interestMinor)
  return {
    principal: minorToDecimalString(principalMinor, currency),
    interest: minorToDecimalString(interestMinor, currency),
  }
}

function PaymentDialogContent({
  open,
  onOpenChange,
  agreement,
  installments,
  installment,
  locale,
  todayIso,
}: PaymentDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const record = useRecordPayment(agreement.id)

  const initialSplit = useMemo(
    () =>
      installment
        ? computeScheduledSplit(installment, installment.outstanding_minor, agreement.currency)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const [values, setValues] = useState<FinancingPaymentFormInput>(() => {
    const base = emptyPaymentForm(todayIso)
    if (!installment) return base
    return {
      ...base,
      installmentId: installment.id,
      amount: minorToDecimalString(installment.outstanding_minor, agreement.currency),
      ...(initialSplit ?? {}),
    }
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [splitOpen, setSplitOpen] = useState(() => initialSplit !== null)
  const [suggested, setSuggested] = useState(() => initialSplit !== null)
  const [excessMode, setExcessMode] = useState<FinancingExcessMode>('cascade')

  const currency = agreement.currency
  const amountMinor = parseMoneyToMinor(values.amount || '0', currency) ?? 0
  const principalMinor = parseMoneyToMinor(values.principal || '0', currency) ?? 0
  const interestMinor = parseMoneyToMinor(values.interest || '0', currency) ?? 0
  const feesMinor = parseMoneyToMinor(values.fees || '0', currency) ?? 0
  const allocated = principalMinor + interestMinor + feesMinor
  const unallocated = amountMinor - allocated

  const selected = installments.find((row) => row.id === values.installmentId) ?? null

  const open_ = installments.filter((row) => row.outstanding_minor > 0)

  const duplicateProbe = useMemo(
    () =>
      amountMinor > 0 && values.paidOn
        ? {
            agreementId: agreement.id,
            paidOn: values.paidOn,
            amountMinor,
            reference: values.reference === '' ? null : (values.reference ?? null),
          }
        : null,
    [agreement.id, values.paidOn, values.reference, amountMinor],
  )
  const duplicates = useDuplicatePayments(duplicateProbe, duplicateProbe !== null)
  const warnings = duplicates.data ?? []

  const applySuggestion = () => {
    if (!selected || selected.expected_principal_minor === null) return
    setSplitOpen(true)
    setSuggested(true)
    setValues((current) => ({
      ...current,
      principal: minorToDecimalString(selected.expected_principal_minor ?? 0, currency),
      interest: minorToDecimalString(selected.expected_interest_minor ?? 0, currency),
    }))
  }

  const submit = async () => {
    const schema = buildFinancingPaymentSchema(currency)
    const parsed = schema.safeParse(values)

    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form')
        next[key] ??= issue.message
      }
      setErrors(next)
      return
    }

    setErrors({})

    const excessMinor =
      selected && amountMinor > selected.outstanding_minor
        ? amountMinor - selected.outstanding_minor
        : 0
    const activeExcessMode: FinancingExcessMode = excessMinor > 0 ? excessMode : 'none'

    try {
      await record.mutateAsync({ ...parsed.data, excessMode: activeExcessMode })
      const excessDetail =
        excessMinor > 0 && activeExcessMode === 'cascade'
          ? t('workspace.extra.opsFinancingDeep.excessAppliedCascadeDesc', {
              amount: formatMoney(excessMinor, currency, { locale }),
            })
          : excessMinor > 0 && activeExcessMode === 'principal'
            ? t('workspace.extra.opsFinancingDeep.excessAppliedPrincipalDesc', {
                amount: formatMoney(excessMinor, currency, { locale }),
              })
            : unallocated > 0
              ? t('workspace.extra.opsFinancingDeep.unallocatedPaymentDesc', {
                  amount: formatMoney(unallocated, currency, { locale }),
                })
              : undefined
      toast.success(t('workspace.extra.opsFinancingDeep.paymentRecordedToast'), excessDetail)
      onOpenChange(false)
    } catch (failure) {
      setErrors({ form: toErrorMessage(failure) })
    }
  }

  const methods = [
    { value: '', label: t('workspace.extra.opsFinancingDeep.notRecordedOption') },
    { value: 'bank_transfer', label: t('workspace.extra.opsFinancingDeep.methodBankTransfer') },
    { value: 'card', label: t('workspace.extra.opsFinancingDeep.methodCard') },
    { value: 'cash', label: t('workspace.extra.opsFinancingDeep.methodCash') },
    { value: 'cheque', label: t('workspace.extra.opsFinancingDeep.methodCheque') },
    { value: 'online', label: t('workspace.extra.opsFinancingDeep.methodOnline') },
    { value: 'other', label: t('workspace.extra.opsFinancingDeep.methodOther') },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.opsFinancingDeep.recordLenderPaymentTitle')}
        description={`${agreement.lender_name} · ${agreement.vehicle_make} ${agreement.vehicle_model}`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('workspace.extra.opsFinancingDeep.cancelBtn')}
            </Button>
            <Button variant="primary" onClick={() => void submit()} isLoading={record.isPending}>
              {t('workspace.extra.opsFinancingDeep.recordPaymentBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={t('workspace.extra.opsFinancingDeep.datePaidLabel')}
              required
              {...(errors.paidOn ? { error: errors.paidOn } : {})}
            >
              <Input
                type="date"
                value={values.paidOn}
                onChange={(event) => setValues({ ...values, paidOn: event.target.value })}
              />
            </Field>

            <Field
              label={t('workspace.extra.opsFinancingDeep.amountCurrencyLabel', { currency })}
              required
              hint={t('workspace.extra.opsFinancingDeep.whatLeftAccountHint')}
              {...(errors.amount ? { error: errors.amount } : {})}
            >
              <Input
                value={values.amount}
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                onChange={(event) => {
                  const nextAmount = event.target.value
                  const nextMinor = parseMoneyToMinor(nextAmount || '0', currency) ?? 0
                  const autoSplit =
                    suggested && selected
                      ? computeScheduledSplit(selected, nextMinor, currency)
                      : null
                  setValues({
                    ...values,
                    amount: nextAmount,
                    ...(autoSplit ?? {}),
                  })
                }}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={t('workspace.extra.opsFinancingDeep.settlesLabel')}
              hint={t('workspace.extra.opsFinancingDeep.settlesBlankHint')}
            >
              <Select
                value={values.installmentId ?? ''}
                onChange={(event) => {
                  const next = installments.find((row) => row.id === event.target.value)
                  const nextAmountStr =
                    next && values.amount === ''
                      ? minorToDecimalString(next.outstanding_minor, currency)
                      : values.amount
                  const nextAmountMinor = parseMoneyToMinor(nextAmountStr || '0', currency) ?? 0
                  const nextSplit = next
                    ? computeScheduledSplit(next, nextAmountMinor, currency)
                    : null
                  setSuggested(nextSplit !== null)
                  if (nextSplit) setSplitOpen(true)
                  setValues({
                    ...values,
                    installmentId: event.target.value,
                    amount: nextAmountStr,
                    principal: nextSplit?.principal ?? '',
                    interest: nextSplit?.interest ?? '',
                  })
                }}
                options={[
                  {
                    value: '',
                    label: t('workspace.extra.opsFinancingDeep.noParticularPaymentOption'),
                  },
                  ...open_.map((row) => ({
                    value: row.id,
                    label: `#${row.sequence} · ${formatDate(new Date(`${row.due_on}T00:00:00Z`), {
                      locale,
                      timeZone: 'UTC',
                    })} · ${formatMoney(row.outstanding_minor, currency, { locale })}${t('workspace.extra.opsFinancingDeep.scheduleRowLeftSuffix')}`,
                  })),
                ]}
              />
            </Field>

            <Field label={t('workspace.extra.opsFinancingDeep.purposePaymentLabel')}>
              <Select
                value={values.purpose}
                onChange={(event) =>
                  setValues({
                    ...values,
                    purpose: event.target.value as FinancingPaymentFormInput['purpose'],
                  })
                }
                options={PAYMENT_PURPOSE_VALUES.map((purpose) => ({
                  value: purpose,
                  label: PAYMENT_PURPOSE_LABELS[purpose],
                }))}
              />
            </Field>
          </div>

          {selected && amountMinor > selected.outstanding_minor ? (
            <Field
              label={t('workspace.extra.opsFinancingDeep.excessPaymentLabel', {
                amount: formatMoney(amountMinor - selected.outstanding_minor, currency, { locale }),
              })}
              hint={t('workspace.extra.opsFinancingDeep.excessPaymentHint')}
            >
              <Select
                value={excessMode}
                onChange={(event) => setExcessMode(event.target.value as FinancingExcessMode)}
                options={[
                  {
                    value: 'cascade',
                    label: t('workspace.extra.opsFinancingDeep.excessCascadeOption'),
                  },
                  {
                    value: 'principal',
                    label: t('workspace.extra.opsFinancingDeep.excessPrincipalOption'),
                  },
                  {
                    value: 'none',
                    label: t('workspace.extra.opsFinancingDeep.excessKeepUnallocatedOption'),
                  },
                ]}
              />
            </Field>
          ) : null}

          {/* ------------------------------------------------------- the split */}
          <div className="border-line bg-surface-muted rounded-md border p-3">
            {splitOpen ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field
                    label={t('workspace.extra.opsFinancingDeep.principalLabel')}
                    {...(errors.principal ? { error: errors.principal } : {})}
                  >
                    <Input
                      value={values.principal ?? ''}
                      inputMode="decimal"
                      prefix={getCurrencySymbol(currency, locale)}
                      placeholder={formatCurrencyZeroPlaceholder(currency)}
                      onChange={(event) => {
                        setSuggested(false)
                        setValues({ ...values, principal: event.target.value })
                      }}
                    />
                  </Field>
                  <Field label={t('workspace.extra.opsFinancingDeep.interestLabel')}>
                    <Input
                      value={values.interest ?? ''}
                      inputMode="decimal"
                      prefix={getCurrencySymbol(currency, locale)}
                      placeholder={formatCurrencyZeroPlaceholder(currency)}
                      onChange={(event) => {
                        setSuggested(false)
                        setValues({ ...values, interest: event.target.value })
                      }}
                    />
                  </Field>
                  <Field label={t('workspace.extra.opsFinancingDeep.feesLabel')}>
                    <Input
                      value={values.fees ?? ''}
                      inputMode="decimal"
                      prefix={getCurrencySymbol(currency, locale)}
                      placeholder={formatCurrencyZeroPlaceholder(currency)}
                      onChange={(event) => setValues({ ...values, fees: event.target.value })}
                    />
                  </Field>
                </div>

                {/* The arithmetic, always visible. */}
                <div className={cnReconcile(unallocated)} aria-live="polite">
                  {t('workspace.extra.opsFinancingDeep.reconcileEquation', {
                    total: formatMoney(amountMinor, currency, { locale }),
                    principal: formatMoney(principalMinor, currency, { locale }),
                    interest: formatMoney(interestMinor, currency, { locale }),
                    fees: formatMoney(feesMinor, currency, { locale }),
                  })}
                  {unallocated !== 0 ? (
                    <>
                      {' '}
                      +{' '}
                      <span className="font-semibold">
                        {formatMoney(Math.abs(unallocated), currency, { locale })}
                      </span>{' '}
                      {unallocated > 0
                        ? t('workspace.extra.opsFinancingDeep.reconcileUnallocated')
                        : t('workspace.extra.opsFinancingDeep.reconcileOverAllocated')}
                    </>
                  ) : null}
                </div>

                {unallocated > 0 ? (
                  <p className="text-ink-subtle text-[0.75rem]">
                    {t('workspace.extra.opsFinancingDeep.unallocatedStaysNote')}
                  </p>
                ) : null}

                {suggested ? (
                  <Alert
                    tone="info"
                    title={t('workspace.extra.opsFinancingDeep.scheduledSplitAlertTitle')}
                  >
                    {t('workspace.extra.opsFinancingDeep.scheduledSplitAlertDesc')}
                  </Alert>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-ink-muted flex items-start gap-2 text-[0.8125rem]">
                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  {t('workspace.extra.opsFinancingDeep.knowInterestPrompt')}
                </p>
                <div className="flex items-center gap-2">
                  {selected?.expected_principal_minor !== null && selected !== null ? (
                    <Button variant="ghost" size="sm" onClick={applySuggestion}>
                      {t('workspace.extra.opsFinancingDeep.useScheduledSplitBtn')}
                    </Button>
                  ) : null}
                  <Button variant="secondary" size="sm" onClick={() => setSplitOpen(true)}>
                    {t('workspace.extra.opsFinancingDeep.enterSplitBtn')}
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.opsFinancingDeep.paidByLabel')}>
              <Select
                value={values.method ?? ''}
                onChange={(event) => setValues({ ...values, method: event.target.value })}
                options={methods.length > 0 ? methods : METHODS}
              />
            </Field>

            <Field
              label={t('workspace.extra.opsFinancingDeep.lenderReferenceLabel')}
              hint={t('workspace.extra.opsFinancingDeep.lenderReferenceHint')}
            >
              <Input
                value={values.reference ?? ''}
                maxLength={96}
                onChange={(event) => setValues({ ...values, reference: event.target.value })}
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.opsFinancingDeep.notesLabel')}>
            <Textarea
              rows={2}
              maxLength={2000}
              value={values.notes ?? ''}
              onChange={(event) => setValues({ ...values, notes: event.target.value })}
            />
          </Field>

          {warnings.length > 0 ? (
            <Alert
              tone={warnings[0]?.match_strength === 'strong' ? 'caution' : 'info'}
              title={
                warnings[0]?.match_strength === 'strong'
                  ? t('workspace.extra.opsFinancingDeep.refAlreadyRecordedTitle')
                  : t('workspace.extra.opsFinancingDeep.similarPaymentRecordedTitle')
              }
            >
              <ul className="mt-1 space-y-1">
                {warnings.map((warning) => (
                  <li key={warning.payment_id} className="text-[0.8125rem]">
                    {formatMoney(warning.amount_minor, currency, { locale })}{' '}
                    {t('workspace.extra.opsFinancingDeep.onDateWord')}{' '}
                    {formatDate(new Date(`${warning.paid_on}T00:00:00Z`), {
                      locale,
                      timeZone: 'UTC',
                    })}{' '}
                    <span className="opacity-80">({warning.match_reason})</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[0.75rem] opacity-90">
                {t('workspace.extra.opsFinancingDeep.duplicatePaymentNotBlockedNote')}
              </p>
            </Alert>
          ) : null}

          {errors.form ? (
            <Alert
              tone="critical"
              title={t('workspace.extra.opsFinancingDeep.paymentNotRecordedTitle')}
            >
              <span className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {errors.form}
              </span>
            </Alert>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function cnReconcile(unallocated: number): string {
  const base = 'rounded border px-2.5 py-2 text-[0.75rem] leading-5'
  if (unallocated < 0) return `${base} border-critical-200 bg-critical-50 text-critical-700`
  if (unallocated > 0) return `${base} border-line bg-surface text-ink-muted`
  return `${base} border-positive-200 bg-positive-50 text-positive-700`
}
