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
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PaymentMethod, PaymentPurpose } from '@/types/database'

import { PAYMENT_METHOD_OPTIONS } from '../schemas'
import { useRecordPayment } from '../queries'

export interface PaymentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  currency: string
  locale: string
  timeZone: string
  balanceDueMinor: number
  depositHeldMinor: number
  depositAgreedMinor: number
  /** Opens straight into the case the desk asked for. */
  intent: 'charge' | 'deposit' | 'refund-deposit' | 'refund-charge'
}

const METHODS = PAYMENT_METHOD_OPTIONS

/**
 * Taking or returning money on a contract.
 *
 * A deposit and a payment for the hire are different kinds of money and are
 * recorded as such: the deposit reduces nothing the customer owes and never
 * counts as revenue, and saying so on this screen is what stops the two being
 * confused at the counter.
 */
export function PaymentDialog({
  open,
  onOpenChange,
  rentalId,
  currency,
  locale,
  timeZone,
  balanceDueMinor,
  depositHeldMinor,
  depositAgreedMinor,
  intent,
}: PaymentDialogProps) {
  const toast = useToast()
  const recordPayment = useRecordPayment(rentalId)

  const isRefund = intent === 'refund-deposit' || intent === 'refund-charge'
  const purpose: PaymentPurpose =
    intent === 'charge' || intent === 'refund-charge' ? 'rental_charge' : 'deposit'
  const overpaidMinor = Math.max(-balanceDueMinor, 0)

  const suggested =
    intent === 'charge'
      ? Math.max(balanceDueMinor, 0)
      : intent === 'refund-charge'
        ? overpaidMinor
        : intent === 'deposit'
          ? Math.max(depositAgreedMinor - depositHeldMinor, 0)
          : depositHeldMinor

  const [amount, setAmount] = useState(() =>
    suggested > 0 ? minorToDecimalString(suggested, currency) : '',
  )
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [paidAt, setPaidAt] = useState(() => toDateTimeLocalValue(new Date(), timeZone))
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [chargeKind, setChargeKind] = useState<'full' | 'advance'>('full')
  const [error, setError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const selectChargeKind = (kind: 'full' | 'advance') => {
    setChargeKind(kind)
    if (kind === 'advance') {
      const fullStr = suggested > 0 ? minorToDecimalString(suggested, currency) : ''
      if (amount === fullStr) setAmount('')
      if (notes.trim() === '') setNotes('Advance payment')
    } else {
      if (suggested > 0) setAmount(minorToDecimalString(suggested, currency))
      if (notes.trim() === 'Advance payment') setNotes('')
    }
  }

  const submit = async () => {
    const minor = parseMoneyToMinor(amount, currency)
    if (minor === null || minor <= 0) {
      setError('Enter an amount above zero.')
      return
    }
    if (intent === 'refund-deposit' && minor > depositHeldMinor) {
      setError(`Only ${formatMoney(depositHeldMinor, currency, { locale })} is being held.`)
      return
    }

    const instant = fromDateTimeLocalValue(paidAt, timeZone)
    if (!instant) {
      setError('Choose a valid date and time.')
      return
    }

    setError(null)
    setSubmitError(null)

    const effectiveNotes =
      notes.trim() ||
      (intent === 'charge' && (chargeKind === 'advance' || minor < balanceDueMinor)
        ? 'Advance payment'
        : intent === 'refund-charge' && overpaidMinor > 0
          ? 'Overpayment refund'
          : null)

    try {
      await recordPayment.mutateAsync({
        amountMinor: minor,
        direction: isRefund ? 'outbound' : 'inbound',
        purpose,
        method,
        paidAt: instant.toISOString(),
        reference: reference.trim() || null,
        notes: effectiveNotes,
      })
      toast.success(
        intent === 'refund-deposit'
          ? 'Deposit returned'
          : intent === 'refund-charge'
            ? 'Refund recorded'
            : purpose === 'deposit'
              ? 'Deposit taken'
              : 'Payment recorded',
        formatMoney(minor, currency, { locale }),
      )
      onOpenChange(false)
    } catch (failure) {
      const message = toErrorMessage(failure)
      if (/amount|deposit|balance|refund|zero|exceed/i.test(message)) {
        setError(message)
      } else {
        setSubmitError(message)
      }
      toast.error('Could not record this', message)
    }
  }

  const title =
    intent === 'refund-deposit'
      ? 'Return the deposit'
      : intent === 'refund-charge'
        ? 'Refund overpayment'
        : purpose === 'deposit'
          ? 'Take a deposit'
          : 'Record a payment'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={`In ${currency}, the currency this contract was agreed in.`}
        size="md"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={recordPayment.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={recordPayment.isPending}
            >
              {title}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          {purpose === 'deposit' && !isRefund ? (
            <Alert tone="info" title="A deposit is not payment for the hire">
              It is held against damage and returned at the end. It will not reduce what the
              customer still owes, and it is never counted as revenue.
            </Alert>
          ) : null}

          {intent === 'refund-charge' && overpaidMinor > 0 ? (
            <Alert tone="info" title="Customer overpayment credit">
              This contract has been overpaid by {formatMoney(overpaidMinor, currency, { locale })}.
              Refunding returns that credit and brings the balance back toward zero.
            </Alert>
          ) : null}

          {intent === 'charge' && balanceDueMinor > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink-subtle text-[0.75rem]">Payment type:</span>
              <button
                type="button"
                aria-pressed={chargeKind === 'advance'}
                onClick={() => selectChargeKind('advance')}
                className={
                  chargeKind === 'advance'
                    ? 'border-brand-600 bg-brand-600 text-ink-on-brand rounded-full border px-3 py-1 text-[0.75rem] font-medium transition-colors'
                    : 'border-line bg-surface-inset text-ink hover:border-brand-500 rounded-full border px-3 py-1 text-[0.75rem] font-medium transition-colors'
                }
              >
                Advance
              </button>
              <button
                type="button"
                aria-pressed={chargeKind === 'full'}
                onClick={() => selectChargeKind('full')}
                className={
                  chargeKind === 'full'
                    ? 'border-brand-600 bg-brand-600 text-ink-on-brand rounded-full border px-3 py-1 text-[0.75rem] font-medium transition-colors'
                    : 'border-line bg-surface-inset text-ink hover:border-brand-500 rounded-full border px-3 py-1 text-[0.75rem] font-medium transition-colors'
                }
              >
                Full balance
              </button>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={intent === 'charge' && chargeKind === 'advance' ? 'Advance' : 'Amount'}
              required
              {...(error ? { error } : {})}
            >
              <Input
                value={amount}
                inputMode="decimal"
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>

            <Field label="Method" required>
              <Select
                value={method}
                onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                options={METHODS}
              />
            </Field>
          </div>

          <Field label={isRefund ? 'Returned at' : 'Received at'} required>
            <Input
              type="datetime-local"
              value={paidAt}
              onChange={(event) => setPaidAt(event.target.value)}
            />
          </Field>

          <Field label="Reference" hint="Receipt number, transaction id, anything you file it by.">
            <Input
              value={reference}
              maxLength={80}
              onChange={(event) => setReference(event.target.value)}
            />
          </Field>

          <Field label="Notes">
            <Textarea
              value={notes}
              rows={2}
              maxLength={500}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  )
}
