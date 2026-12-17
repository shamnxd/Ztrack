import { useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  createPlatformFinanceEntry,
  PLATFORM_EXPENSE_CATEGORIES,
  recordPlatformFinancePayment,
  refundPlatformFinancePayment,
  upsertPlatformFinancePartner,
} from '@/features/platform/api'
import {
  formatMoney,
  getCurrencySymbol,
  isValidCurrencyCode,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PlatformAgencyRow,
  PlatformFinanceEntryType,
  PlatformFinancePartnerRow,
  PlatformFinancePaymentRow,
  PlatformPlanRow,
} from '@/types/database'

const COMMON_CURRENCIES = ['INR', 'OMR', 'USD', 'AED', 'SAR', 'EUR', 'GBP'] as const

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function CurrencyDatalist({ id }: { id: string }) {
  return (
    <datalist id={id}>
      {COMMON_CURRENCIES.map((code) => (
        <option key={code} value={code} />
      ))}
    </datalist>
  )
}

export function PartnerUpsertDialog({
  open,
  partner,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly partner?: PlatformFinancePartnerRow | null
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <PartnerUpsertDialogBody
        key={partner?.id ?? 'new-partner'}
        partner={partner ?? null}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function PartnerUpsertDialogBody({
  partner,
  onOpenChange,
  onSaved,
}: {
  readonly partner: PlatformFinancePartnerRow | null
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const [name, setName] = useState(partner?.name ?? '')
  const [roleTitle, setRoleTitle] = useState(partner?.role_title ?? '')
  const [email, setEmail] = useState(partner?.email ?? '')
  const [notes, setNotes] = useState(partner?.notes ?? '')
  const [isActive, setIsActive] = useState(partner?.is_active ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (name.trim().length < 1) {
      setError('Enter the partner name.')
      return
    }
    setSaving(true)
    try {
      await upsertPlatformFinancePartner({
        id: partner?.id ?? null,
        name: name.trim(),
        roleTitle: roleTitle.trim() || null,
        email: email.trim() || null,
        notes: notes.trim() || null,
        isActive,
      })
      await onSaved()
      toast.success(partner ? 'Partner updated' : 'Partner added')
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title={partner ? 'Edit partner' : 'Add partner'}
      description="Add founders or partners so you can track who spent what and each person's account balance."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="partner-upsert-form" isLoading={saving}>
            {partner ? 'Save partner' : 'Add partner'}
          </Button>
        </>
      }
    >
      <form id="partner-upsert-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <Field label="Partner name" required>
          <Input
            value={name}
            maxLength={120}
            placeholder="e.g. Shamnad or Co-founder"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role / title">
            <Input
              value={roleTitle}
              maxLength={80}
              placeholder="e.g. Co-founder"
              onChange={(e) => setRoleTitle(e.target.value)}
            />
          </Field>
          <Field label="Email (optional)">
            <Input
              type="email"
              value={email}
              maxLength={254}
              placeholder="partner@company.com"
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Notes (optional)" hint="Bank / UPI account label or internal note.">
          <Textarea
            rows={2}
            value={notes}
            maxLength={500}
            placeholder="e.g. HDFC Personal / UPI"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>

        {partner ? (
          <label className="border-line flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <div>
              <p className="text-ink text-[0.8125rem] font-medium">Active partner</p>
              <p className="text-ink-subtle text-[0.75rem]">
                Inactive partners stay in history without appearing as default spenders.
              </p>
            </div>
            <Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
        ) : null}
      </form>
    </DialogContent>
  )
}

export function FinanceEntryDialog({
  open,
  partners,
  initialType = 'expense',
  initialPartnerId = '',
  defaultCurrency = 'INR',
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly initialType?: PlatformFinanceEntryType
  readonly initialPartnerId?: string
  readonly defaultCurrency?: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <FinanceEntryDialogBody
        key={`${initialType}-${initialPartnerId}-${defaultCurrency}`}
        partners={partners}
        initialType={initialType}
        initialPartnerId={initialPartnerId}
        defaultCurrency={defaultCurrency}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

const ENTRY_TYPE_META: Record<
  PlatformFinanceEntryType,
  { readonly title: string; readonly subtitle: string; readonly partnerLabel: string }
> = {
  expense: {
    title: 'Record expense',
    subtitle:
      'Track a cost paid by a partner — reduces their account balance and counts toward spent.',
    partnerLabel: 'Paid by partner',
  },
  deposit: {
    title: 'Add funds to partner',
    subtitle: 'Credit money added or reimbursed into a partner account.',
    partnerLabel: 'Partner account',
  },
  withdrawal: {
    title: 'Record withdrawal / payout',
    subtitle:
      'Record money taken out from a partner account (does not count as a business expense).',
    partnerLabel: 'Partner account',
  },
  transfer: {
    title: 'Transfer between partners',
    subtitle: 'Move balance from one partner account to the other (e.g. settling shared costs).',
    partnerLabel: 'From partner',
  },
}

function FinanceEntryDialogBody({
  partners,
  initialType,
  initialPartnerId,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly initialType: PlatformFinanceEntryType
  readonly initialPartnerId: string
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const activePartners = partners.filter((p) => p.is_active)
  const partnerPool = activePartners.length > 0 ? activePartners : partners

  const defaultFrom =
    initialPartnerId && partnerPool.some((p) => p.id === initialPartnerId)
      ? initialPartnerId
      : (partnerPool[0]?.id ?? '')

  const [entryType, setEntryType] = useState<PlatformFinanceEntryType>(initialType)
  const [partnerId, setPartnerId] = useState(defaultFrom)
  const [toPartnerId, setToPartnerId] = useState(
    () => partnerPool.find((p) => p.id !== defaultFrom)?.id ?? '',
  )
  const [currency, setCurrency] = useState(defaultCurrency || 'INR')
  const [amountInput, setAmountInput] = useState('')
  const [category, setCategory] = useState<string>('hosting_cloud')
  const [description, setDescription] = useState('')
  const [reference, setReference] = useState('')
  const [entryDate, setEntryDate] = useState(todayIsoDate)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const meta = ENTRY_TYPE_META[entryType]

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!partnerId) {
      setError('Select a partner first.')
      return
    }
    if (entryType === 'transfer' && (!toPartnerId || toPartnerId === partnerId)) {
      setError('Select a different receiving partner for a transfer.')
      return
    }
    const cleanCurrency = currency.trim().toUpperCase()
    if (!isValidCurrencyCode(cleanCurrency)) {
      setError('Enter a valid 3-letter currency code (e.g. INR, OMR, USD).')
      return
    }
    const minor = parseMoneyToMinor(amountInput.trim(), cleanCurrency)
    if (minor === null || minor <= 0) {
      setError('Enter a valid amount above zero.')
      return
    }
    if (description.trim().length < 1) {
      setError('Enter a short description.')
      return
    }

    setSaving(true)
    try {
      await createPlatformFinanceEntry({
        entryType,
        partnerId,
        toPartnerId: entryType === 'transfer' ? toPartnerId : null,
        amountMinor: minor,
        currency: cleanCurrency,
        category: entryType === 'expense' ? category : null,
        description: description.trim(),
        reference: reference.trim() || null,
        entryDate,
      })
      await onSaved()
      toast.success(
        entryType === 'expense'
          ? 'Expense recorded'
          : entryType === 'deposit'
            ? 'Funds added to partner account'
            : entryType === 'transfer'
              ? 'Partner transfer recorded'
              : 'Withdrawal recorded',
      )
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title={meta.title}
      description={meta.subtitle}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="finance-entry-form"
            isLoading={saving}
            disabled={partnerPool.length === 0}
          >
            Save entry
          </Button>
        </>
      }
    >
      <form id="finance-entry-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {(
            [
              ['expense', 'Expense'],
              ['deposit', 'Add funds'],
              ['transfer', 'Transfer'],
              ['withdrawal', 'Withdrawal'],
            ] as const
          ).map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => setEntryType(type)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                entryType === type
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={meta.partnerLabel} required>
            <Select
              value={partnerId}
              options={partnerPool.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>

          {entryType === 'transfer' ? (
            <Field label="To partner" required>
              <Select
                value={toPartnerId}
                options={partnerPool
                  .filter((p) => p.id !== partnerId)
                  .map((p) => ({ value: p.id, label: p.name }))}
                onChange={(e) => setToPartnerId(e.target.value)}
              />
            </Field>
          ) : (
            <Field label="Date" required>
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </Field>
          )}
        </div>

        {entryType === 'transfer' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" required>
              <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </Field>
            <Field label="Reference (optional)">
              <Input
                value={reference}
                maxLength={120}
                placeholder="UPI / bank transfer ID"
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency || 'INR', 'en')}
              placeholder={currency === 'OMR' ? '15.000' : '1500'}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field label="Currency" required hint="ISO code (e.g. INR, OMR, USD)">
            <Input
              maxLength={3}
              list="finance-entry-currencies"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
            <CurrencyDatalist id="finance-entry-currencies" />
          </Field>
        </div>

        {entryType === 'expense' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <Select
                value={category}
                options={PLATFORM_EXPENSE_CATEGORIES.map((item) => ({
                  value: item.value,
                  label: item.label,
                }))}
                onChange={(e) => setCategory(e.target.value)}
              />
            </Field>
            <Field label="Receipt / reference (optional)">
              <Input
                value={reference}
                maxLength={120}
                placeholder="Invoice # / UPI ref"
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
          </div>
        ) : entryType !== 'transfer' ? (
          <Field label="Reference (optional)">
            <Input
              value={reference}
              maxLength={120}
              placeholder="Bank transfer / UPI reference"
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        ) : null}

        <Field label="Description" required>
          <Input
            value={description}
            maxLength={240}
            placeholder={
              entryType === 'expense'
                ? 'e.g. Supabase Pro + domain renewal'
                : entryType === 'deposit'
                  ? 'e.g. Initial capital added by partner'
                  : entryType === 'transfer'
                    ? 'e.g. Monthly expense settlement'
                    : 'e.g. Partner profit draw'
            }
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}

export function RecordSubscriptionPaymentDialog({
  open,
  agencies,
  plans,
  partners,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly agencies: readonly PlatformAgencyRow[]
  readonly plans: readonly PlatformPlanRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <RecordSubscriptionPaymentDialogBody
        agencies={agencies}
        plans={plans}
        partners={partners}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function RecordSubscriptionPaymentDialogBody({
  agencies,
  plans,
  partners,
  onOpenChange,
  onSaved,
}: {
  readonly agencies: readonly PlatformAgencyRow[]
  readonly plans: readonly PlatformPlanRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const activePartners = partners.filter((p) => p.is_active)
  const partnerPool = activePartners.length > 0 ? activePartners : partners

  const paidPlans = plans.filter((p) => p.amount_minor > 0)
  const firstPlan = paidPlans[0] ?? plans[0]

  const [organizationId, setOrganizationId] = useState(agencies[0]?.organization_id ?? '')
  const [planId, setPlanId] = useState(firstPlan?.id ?? '')
  const [currency, setCurrency] = useState(firstPlan?.currency ?? 'INR')
  const [amountInput, setAmountInput] = useState(
    firstPlan && firstPlan.amount_minor > 0
      ? minorToDecimalString(firstPlan.amount_minor, firstPlan.currency)
      : '',
  )
  const [partnerId, setPartnerId] = useState('')
  const [paidDate, setPaidDate] = useState(todayIsoDate)
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handlePlanChange = (nextPlanId: string) => {
    setPlanId(nextPlanId)
    const matched = plans.find((p) => p.id === nextPlanId)
    if (matched) {
      setCurrency(matched.currency)
      if (matched.amount_minor > 0) {
        setAmountInput(minorToDecimalString(matched.amount_minor, matched.currency))
      }
    }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!organizationId) {
      setError('Select an agency.')
      return
    }
    const cleanCurrency = currency.trim().toUpperCase()
    if (!isValidCurrencyCode(cleanCurrency)) {
      setError('Enter a valid 3-letter currency code.')
      return
    }
    const minor = parseMoneyToMinor(amountInput.trim(), cleanCurrency)
    if (minor === null || minor <= 0) {
      setError('Enter a valid payment amount above zero.')
      return
    }

    setSaving(true)
    try {
      await recordPlatformFinancePayment({
        organizationId,
        planId: planId || null,
        amountMinor: minor,
        currency: cleanCurrency,
        paidAt: paidDate ? `${paidDate}T12:00:00Z` : null,
        partnerId: partnerId || null,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      })
      await onSaved()
      toast.success('Subscription payment recorded')
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title="Record manual subscription payment"
      description="Log a direct bank transfer, UPI, or cash subscription payment and optionally credit a partner's account."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="manual-sub-payment-form"
            isLoading={saving}
            disabled={agencies.length === 0}
          >
            Record payment
          </Button>
        </>
      }
    >
      <form id="manual-sub-payment-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Agency" required>
            <Select
              value={organizationId}
              options={agencies.map((a) => ({ value: a.organization_id, label: a.name }))}
              onChange={(e) => setOrganizationId(e.target.value)}
            />
          </Field>
          <Field label="Plan">
            <Select
              value={planId}
              options={[
                { value: '', label: 'Custom / no plan' },
                ...plans.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${formatMoney(p.amount_minor, p.currency, { locale: 'en' })})`,
                })),
              ]}
              onChange={(e) => handlePlanChange(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Amount" required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency || 'INR', 'en')}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field label="Currency" required>
            <Input
              maxLength={3}
              list="manual-payment-currencies"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
            <CurrencyDatalist id="manual-payment-currencies" />
          </Field>
          <Field label="Payment date" required>
            <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Credited to partner account"
            hint="If selected, adds this collection to that partner's balance."
          >
            <Select
              value={partnerId}
              options={[
                { value: '', label: 'Company / Razorpay account (no partner)' },
                ...partnerPool.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>
          <Field label="Reference (optional)">
            <Input
              value={reference}
              maxLength={120}
              placeholder="UTR / bank ref / invoice #"
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Notes (optional)">
          <Textarea
            rows={2}
            value={notes}
            maxLength={500}
            placeholder="Optional payment note"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}

export function RefundSubscriptionDialog({
  payment,
  partners,
  onClose,
  onSaved,
}: {
  readonly payment: PlatformFinancePaymentRow | null
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!payment) return null
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <RefundSubscriptionDialogBody
        key={payment.id}
        payment={payment}
        partners={partners}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function RefundSubscriptionDialogBody({
  payment,
  partners,
  onClose,
  onSaved,
}: {
  readonly payment: PlatformFinancePaymentRow
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const initialMinor =
    payment.refunded_amount_minor > 0 ? payment.refunded_amount_minor : payment.amount_minor

  const [refundInput, setRefundInput] = useState(
    minorToDecimalString(initialMinor, payment.currency),
  )
  const [refundPartnerId, setRefundPartnerId] = useState(
    payment.refund_partner_id ?? payment.partner_id ?? '',
  )
  const [reason, setReason] = useState(payment.refund_reason ?? '')
  const [cancelSubscription, setCancelSubscription] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    const minor = parseMoneyToMinor(refundInput.trim(), payment.currency)
    if (minor === null || minor < 0 || minor > payment.amount_minor) {
      setError(
        `Enter an amount between 0 and ${formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}.`,
      )
      return
    }
    setSaving(true)
    try {
      await refundPlatformFinancePayment({
        paymentId: payment.id,
        refundAmountMinor: minor,
        refundReason: reason.trim() || null,
        refundPartnerId: refundPartnerId || null,
        cancelSubscription,
      })
      await onSaved()
      toast.success(minor > 0 ? 'Subscription refund marked' : 'Refund cleared')
      onClose()
    } catch (refundError) {
      setError(toErrorMessage(refundError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title="Mark subscription refund"
      description={`${payment.organization_name} · Paid ${formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="refund-subscription-form" isLoading={saving}>
            Save refund
          </Button>
        </>
      }
    >
      <form id="refund-subscription-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={`Refund amount (${payment.currency})`}
            hint="Use 0 to clear refund status, or less than paid for a partial refund."
            required
          >
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(payment.currency, 'en')}
              value={refundInput}
              onChange={(e) => setRefundInput(e.target.value)}
            />
          </Field>

          <Field
            label="Paid from partner account"
            hint="Deducts this refund from the selected partner's balance."
          >
            <Select
              value={refundPartnerId}
              options={[
                { value: '', label: 'Razorpay / company account (no partner deduction)' },
                ...partners.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setRefundPartnerId(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Refund reason (optional)">
          <Textarea
            rows={2}
            value={reason}
            maxLength={500}
            placeholder="e.g. Customer requested cancellation within trial / duplicate charge"
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>

        <label className="border-line flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-[0.8125rem]">
          <input
            type="checkbox"
            checked={cancelSubscription}
            onChange={(e) => setCancelSubscription(e.target.checked)}
            className="accent-brand-600 mt-0.5 size-4 rounded"
          />
          <span>
            <span className="text-ink block font-medium">Also cancel agency subscription</span>
            <span className="text-ink-subtle block text-[0.75rem]">
              Marks the agency&apos;s current subscription as canceled in addition to recording this
              refund.
            </span>
          </span>
        </label>
      </form>
    </DialogContent>
  )
}
