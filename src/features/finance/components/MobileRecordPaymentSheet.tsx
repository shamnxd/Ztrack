import { ArrowRight, Banknote, Building2, Check, CreditCard, Smartphone, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'

import { rentalDetailPath } from '@/app/routes/paths'
import { Input, useToast } from '@/components/ui'
import { financeKeys } from '@/features/finance/queries'
import { receiptKeys } from '@/features/finance/receipts'
import { useRecordPayment } from '@/features/rentals/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { PaymentMethod, PaymentPurpose, RentalBoardEntry } from '@/types/database'

export interface MobileRecordPaymentSheetProps {
  rental: RentalBoardEntry
  intent?: 'charge' | 'refund-charge'
  locale: string
  onClose: () => void
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'C').toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

const METHODS: ReadonlyArray<{
  value: PaymentMethod
  label: string
  icon: typeof Banknote
}> = [
  { value: 'online', label: 'Online', icon: Smartphone },
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'card', label: 'Card', icon: CreditCard },
  { value: 'bank_transfer', label: 'Bank', icon: Building2 },
]

export function MobileRecordPaymentSheet({
  rental,
  intent = 'charge',
  locale,
  onClose,
}: MobileRecordPaymentSheetProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const queryClient = useQueryClient()
  const toast = useToast()
  const recordPayment = useRecordPayment(rental.id)

  const isRefund = intent === 'refund-charge'
  const initialAmountMinor = isRefund
    ? Math.abs(rental.balance_due_minor)
    : Math.max(rental.balance_due_minor, 0)

  const [mode, setMode] = useState<'full' | 'part' | 'deposit'>('full')
  const [purpose, setPurpose] = useState<PaymentPurpose>('rental_charge')
  const [amountInput, setAmountInput] = useState(() =>
    minorToDecimalString(initialAmountMinor, rental.currency),
  )
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [receiptResult, setReceiptResult] = useState<{
    amountMinor: number
    method: PaymentMethod
    newBalanceMinor: number
  } | null>(null)

  const currencySymbol = getCurrencySymbol(rental.currency, locale)
  const parsedAmountMinor = parseMoneyToMinor(amountInput.trim() || '0', rental.currency) ?? 0
  const money = (minor: number) => formatMoney(minor, rental.currency, { locale })

  const selectQuickMode = (next: 'full' | 'part' | 'deposit') => {
    setMode(next)
    setErrorMessage(null)
    if (next === 'full') {
      setPurpose('rental_charge')
      setAmountInput(minorToDecimalString(Math.max(rental.balance_due_minor, 0), rental.currency))
    } else if (next === 'part') {
      setPurpose('rental_charge')
      setAmountInput('')
    } else {
      setPurpose('deposit')
      const suggestedDeposit = Math.max(rental.deposit_minor - rental.deposit_held_minor, 0)
      setAmountInput(
        suggestedDeposit > 0 ? minorToDecimalString(suggestedDeposit, rental.currency) : '',
      )
    }
  }

  const handleSubmit = async () => {
    if (parsedAmountMinor <= 0) {
      setErrorMessage('Enter an amount greater than zero.')
      return
    }
    setErrorMessage(null)
    try {
      await recordPayment.mutateAsync({
        amountMinor: parsedAmountMinor,
        direction: isRefund ? 'outbound' : 'inbound',
        purpose: isRefund ? 'rental_charge' : purpose,
        method,
        paidAt: new Date(`${paidDate}T12:00:00Z`).toISOString(),
        reference: reference.trim() || null,
        notes: null,
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.receivables(organization.id) }),
        queryClient.invalidateQueries({ queryKey: financeKeys.overpayments(organization.id) }),
        queryClient.invalidateQueries({ queryKey: financeKeys.deposits(organization.id) }),
        queryClient.invalidateQueries({ queryKey: receiptKeys.all(organization.id) }),
      ])
      setReceiptResult({
        amountMinor: parsedAmountMinor,
        method,
        newBalanceMinor: isRefund
          ? Math.min(rental.balance_due_minor + parsedAmountMinor, 0)
          : purpose === 'rental_charge'
            ? Math.max(rental.balance_due_minor - parsedAmountMinor, 0)
            : rental.balance_due_minor,
      })
    } catch (error) {
      const msg = toErrorMessage(error)
      setErrorMessage(msg)
      toast.error(t('workspace.extra.rentalOps.couldNotDoThat'), msg)
    }
  }

  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <div className="fixed inset-0 bg-black/45" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isRefund ? 'Refund overpayment' : t('workspace.extra.rentalsUi.recordPayment')}
        className="mobile-v2-sheet fixed inset-x-0 bottom-0 flex max-h-[92vh] flex-col rounded-t-[28px] px-5 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto mb-3 h-[5px] w-[38px] rounded-full bg-black/15 dark:bg-white/20" />

        {receiptResult ? (
          <div className="flex flex-col items-center space-y-5 overflow-y-auto pt-4 pb-2">
            <div className="bg-positive-50 text-positive-700 flex size-[76px] items-center justify-center rounded-full">
              <Check className="size-10 stroke-[2.5]" aria-hidden="true" />
            </div>
            <div className="text-center">
              <h2 className="text-ink text-[26px] font-bold tracking-[-0.02em]">
                {money(receiptResult.amountMinor)} {isRefund ? 'refunded' : 'received'}
              </h2>
              <p className="text-ink-muted mt-1 text-[15px]">
                {isRefund ? 'to' : 'from'} {rental.customer_name} ·{' '}
                {receiptResult.method.replace('_', ' ')}
              </p>
            </div>

            <div className="bg-surface-inset/60 divide-line w-full divide-y rounded-[18px] px-4">
              <div className="flex items-center justify-between py-3 text-[14.5px]">
                <span className="text-ink-muted">Rental</span>
                <span className="identifier text-ink font-semibold">{rental.reference}</span>
              </div>
              <div className="flex items-center justify-between py-3 text-[14.5px]">
                <span className="text-ink-muted">Balance now</span>
                <span
                  data-numeric=""
                  className={cn(
                    'font-semibold',
                    receiptResult.newBalanceMinor === 0 ? 'text-positive-700' : 'text-ink',
                  )}
                >
                  {receiptResult.newBalanceMinor === 0
                    ? '0 · fully settled'
                    : money(Math.abs(receiptResult.newBalanceMinor))}
                </span>
              </div>
              {rental.deposit_held_minor > 0 ? (
                <div className="flex items-center justify-between py-3 text-[14.5px]">
                  <span className="text-ink-muted">Deposit held</span>
                  <span data-numeric="" className="text-ink font-semibold">
                    {money(rental.deposit_held_minor)}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="w-full space-y-2.5 pt-2">
              <Link
                to={rentalDetailPath(rental.id)}
                onClick={onClose}
                className="border-line bg-surface text-ink flex h-[50px] w-full items-center justify-center gap-2 rounded-[15px] border text-[16px] font-semibold"
              >
                <span>Open rental</span>
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto pb-2">
            <div className="flex items-center justify-between">
              <h2 className="text-ink text-[20px] font-bold">
                {isRefund ? 'Refund overpayment' : t('workspace.extra.rentalsUi.recordPayment')}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close', { defaultValue: 'Close' })}
                className="bg-surface-inset text-ink-muted flex size-8 items-center justify-center rounded-full"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="bg-surface-inset/70 flex items-center gap-3 rounded-[14px] px-3.5 py-2.5">
              <div className="bg-brand-50 text-brand-800 flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold">
                {getInitials(rental.customer_name)}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink truncate text-[15px] font-semibold">
                  {rental.customer_name}
                </p>
                <p className="text-ink-muted truncate text-[13px]">
                  {rental.reference} ·{' '}
                  {isRefund
                    ? `${money(Math.abs(rental.balance_due_minor))} overpaid`
                    : `${money(rental.balance_due_minor)} due`}
                </p>
              </div>
            </div>

            <div className="space-y-3 py-1 text-center">
              <div className="flex items-center justify-center gap-1.5">
                <span className="text-ink-subtle text-[26px] font-semibold">{currencySymbol}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Payment amount"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0"
                  className="text-ink w-48 bg-transparent text-center text-[38px] leading-none font-bold tracking-[-0.025em] focus:outline-none"
                />
              </div>

              {!isRefund ? (
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectQuickMode('full')}
                    className={cn(
                      'h-[34px] rounded-full border px-3.5 text-[13.5px] font-medium transition-colors',
                      mode === 'full'
                        ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                        : 'border-line bg-surface text-ink-muted',
                    )}
                  >
                    Full balance
                  </button>
                  <button
                    type="button"
                    onClick={() => selectQuickMode('part')}
                    className={cn(
                      'h-[34px] rounded-full border px-3.5 text-[13.5px] font-medium transition-colors',
                      mode === 'part'
                        ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                        : 'border-line bg-surface text-ink-muted',
                    )}
                  >
                    Part
                  </button>
                  <button
                    type="button"
                    onClick={() => selectQuickMode('deposit')}
                    className={cn(
                      'h-[34px] rounded-full border px-3.5 text-[13.5px] font-medium transition-colors',
                      mode === 'deposit'
                        ? 'border-brand-600 bg-brand-600 text-ink-on-brand'
                        : 'border-line bg-surface text-ink-muted',
                    )}
                  >
                    Deposit
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <p className="text-ink-subtle text-[13px] font-semibold">
                {isRefund ? 'Refund via' : 'Paid by'}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {METHODS.map((item) => {
                  const Icon = item.icon
                  const selected = method === item.value
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setMethod(item.value)}
                      className={cn(
                        'flex flex-col items-center justify-center gap-1 rounded-[14px] border py-2.5 text-[13px] font-medium transition-colors',
                        selected
                          ? 'border-brand-600 bg-brand-50 text-brand-800'
                          : 'border-line bg-surface text-ink-muted',
                      )}
                    >
                      <Icon className="size-5" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-2.5">
              <label className="space-y-1">
                <span className="text-ink-subtle text-[12px] font-medium">
                  Reference (optional)
                </span>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. TXN 4123"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle text-[12px] font-medium">Date</span>
                <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
              </label>
            </div>

            {errorMessage ? (
              <p className="text-critical-600 text-[13px] font-medium">{errorMessage}</p>
            ) : null}

            <button
              type="button"
              disabled={parsedAmountMinor <= 0 || recordPayment.isPending}
              onClick={() => void handleSubmit()}
              className="bg-brand-600 text-ink-on-brand flex h-[52px] w-full items-center justify-center rounded-[15px] text-[17px] font-semibold disabled:opacity-50"
            >
              {recordPayment.isPending
                ? 'Saving...'
                : isRefund
                  ? `Refund ${money(parsedAmountMinor)}`
                  : `Record ${money(parsedAmountMinor)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
