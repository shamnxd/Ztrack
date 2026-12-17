import { Plus, Trash2 } from 'lucide-react'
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
  ACCOUNT_SUB_TYPE_LABELS,
  formatAccountLabel,
  isTreasuryAccount,
} from '@/features/platform/accounting-utils'
import {
  createPlatformFinanceEntry,
  createPlatformFinanceJournal,
  recordPlatformFinancePayment,
  refundPlatformFinancePayment,
  upsertPlatformFinanceAccount,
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
  PlatformAccountSubType,
  PlatformAccountType,
  PlatformAgencyRow,
  PlatformFinanceAccountRow,
  PlatformFinanceEntryType,
  PlatformFinancePartnerRow,
  PlatformFinancePaymentRow,
  PlatformPlanRow,
} from '@/types/database'

const COMMON_CURRENCIES = ['INR', 'OMR', 'USD', 'AED', 'SAR', 'EUR', 'GBP'] as const

const SUB_TYPES_BY_ACCOUNT_TYPE: Readonly<
  Record<PlatformAccountType, readonly PlatformAccountSubType[]>
> = {
  asset: [
    'bank',
    'cash',
    'gateway',
    'fixed_asset',
    'accumulated_depreciation',
    'tax_input',
    'receivable',
    'other_asset',
  ],
  liability: ['tax_payable', 'payable', 'other_liability'],
  equity: ['capital', 'drawings'],
  income: ['other_income', 'subscription_revenue', 'sales_refund'],
  expense: ['operating_expense', 'other'],
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

function currencySelectOptions(current: string) {
  const normalized = current.trim().toUpperCase()
  const codes: string[] = [...COMMON_CURRENCIES]
  if (normalized && !codes.includes(normalized)) codes.unshift(normalized)
  return codes.map((code) => ({ value: code, label: code }))
}

function filterTreasuryAccounts(
  accounts: readonly PlatformFinanceAccountRow[],
): PlatformFinanceAccountRow[] {
  const active = accounts.filter((a) => a.is_active && isTreasuryAccount(a))
  return active.length > 0 ? active : accounts.filter(isTreasuryAccount)
}

// =============================================================================
// 1. Account (Cash / Bank / Ledger) Upsert Dialog
// =============================================================================

export function AccountUpsertDialog({
  open,
  account,
  defaultCurrency = 'INR',
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly account?: PlatformFinanceAccountRow | null
  readonly defaultCurrency?: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <AccountUpsertDialogBody
        key={account?.id ?? 'new-account'}
        account={account ?? null}
        defaultCurrency={defaultCurrency}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function AccountUpsertDialogBody({
  account,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly account: PlatformFinanceAccountRow | null
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const [code, setCode] = useState(account?.code ?? '')
  const [name, setName] = useState(account?.name ?? '')
  const [accountType, setAccountType] = useState<PlatformAccountType>(
    account?.account_type ?? 'asset',
  )
  const [subType, setSubType] = useState<PlatformAccountSubType>(account?.sub_type ?? 'bank')
  const [bankName, setBankName] = useState(account?.bank_name ?? '')
  const [last4, setLast4] = useState(account?.account_number_last4 ?? '')
  const [currency, setCurrency] = useState(account?.default_currency ?? defaultCurrency)
  const [notes, setNotes] = useState(account?.notes ?? '')
  const [isActive, setIsActive] = useState(account?.is_active ?? true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const availableSubTypes = account?.is_system
    ? [account.sub_type]
    : SUB_TYPES_BY_ACCOUNT_TYPE[accountType]

  const handleTypeChange = (nextType: PlatformAccountType) => {
    setAccountType(nextType)
    setSubType(SUB_TYPES_BY_ACCOUNT_TYPE[nextType][0]!)
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (code.trim().length < 2) {
      setError('Enter an account code (e.g. 1025, 5085).')
      return
    }
    if (name.trim().length < 1) {
      setError('Enter an account name.')
      return
    }
    const cleanCurrency = currency.trim().toUpperCase()
    if (!isValidCurrencyCode(cleanCurrency)) {
      setError('Enter a valid 3-letter currency code.')
      return
    }

    setSaving(true)
    try {
      await upsertPlatformFinanceAccount({
        id: account?.id ?? null,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        accountType,
        subType,
        bankName: bankName.trim() || null,
        accountNumberLast4: last4.trim() || null,
        defaultCurrency: cleanCurrency,
        notes: notes.trim() || null,
        isActive,
      })
      await onSaved()
      toast.success(account ? 'Account updated' : 'Account added')
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const isBankLike = subType === 'bank' || subType === 'gateway'

  return (
    <DialogContent
      title={account ? 'Edit ledger account' : 'Add Cash, Bank or Ledger account'}
      description="Create additional bank accounts, cash drawers, expense ledgers, or income heads for your CA books."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="account-upsert-form" isLoading={saving}>
            {account ? 'Save account' : 'Create account'}
          </Button>
        </>
      }
    >
      <form id="account-upsert-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Account code" required hint="e.g. 1025 or 5085">
            <Input
              value={code}
              maxLength={24}
              disabled={Boolean(account?.is_system)}
              placeholder="1025"
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Account name" required>
              <Input
                value={name}
                maxLength={120}
                placeholder="e.g. HDFC Business Current / Office Rent"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Type" required>
            <Select
              value={accountType}
              disabled={Boolean(account?.is_system)}
              options={[
                { value: 'asset', label: 'Asset (Cash/Bank)' },
                { value: 'liability', label: 'Liability' },
                { value: 'equity', label: 'Equity' },
                { value: 'income', label: 'Income' },
                { value: 'expense', label: 'Expense' },
              ]}
              onChange={(e) => handleTypeChange(e.target.value as PlatformAccountType)}
            />
          </Field>
          <Field label="Classification" required>
            <Select
              value={subType}
              disabled={Boolean(account?.is_system)}
              options={availableSubTypes.map((st) => ({
                value: st,
                label: ACCOUNT_SUB_TYPE_LABELS[st],
              }))}
              onChange={(e) => setSubType(e.target.value as PlatformAccountSubType)}
            />
          </Field>
          <Field label="Default currency" required>
            <Select
              value={currency}
              options={currencySelectOptions(currency)}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
        </div>

        {isBankLike ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bank / Institution name">
              <Input
                value={bankName}
                maxLength={120}
                placeholder="e.g. HDFC Bank / Bank Muscat"
                onChange={(e) => setBankName(e.target.value)}
              />
            </Field>
            <Field label="Last 4 digits / ID">
              <Input
                value={last4}
                maxLength={12}
                placeholder="e.g. 4821"
                onChange={(e) => setLast4(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <Field label="Notes (optional)">
          <Textarea
            rows={2}
            value={notes}
            maxLength={500}
            placeholder="Opening notes, IFSC/IBAN reference, or CA instructions"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>

        {account ? (
          <label className="border-line flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <div>
              <p className="text-ink text-[0.8125rem] font-medium">Active account</p>
              <p className="text-ink-subtle text-[0.75rem]">
                Inactive accounts remain in reports without cluttering transaction forms.
              </p>
            </div>
            <Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          </label>
        ) : null}
      </form>
    </DialogContent>
  )
}

// =============================================================================
// 2. Partner Upsert Dialog
// =============================================================================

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
      description="Partners get a dedicated wallet ledger and can also spend directly from Company Bank or Cash."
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

        <Field label="Notes (optional)" hint="Personal bank / UPI reference for settlements.">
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

// =============================================================================
// 3. Unified Finance Entry Dialog (Expense / Income / Transfer / Capital / Draw)
// =============================================================================

export function FinanceEntryDialog({
  open,
  accounts,
  partners,
  initialType = 'expense',
  initialAccountId = '',
  initialPartnerId = '',
  defaultCurrency = 'INR',
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly initialType?: PlatformFinanceEntryType
  readonly initialAccountId?: string
  readonly initialPartnerId?: string
  readonly defaultCurrency?: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <FinanceEntryDialogBody
        key={`${initialType}-${initialAccountId}-${initialPartnerId}-${defaultCurrency}`}
        accounts={accounts}
        partners={partners}
        initialType={initialType}
        initialAccountId={initialAccountId}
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
  { readonly title: string; readonly subtitle: string; readonly accountLabel: string }
> = {
  expense: {
    title: 'Record expense',
    subtitle:
      'Pay from Cash, Company Bank, Gateway or a Partner wallet — auto-posts to P&L & Cashbook.',
    accountLabel: 'Paid from account',
  },
  asset_purchase: {
    title: 'Buy fixed asset / equipment',
    subtitle:
      'Capitalize laptops, hardware, or equipment on the Balance Sheet (Investing cash flow) instead of P&L expenses.',
    accountLabel: 'Paid from account',
  },
  income: {
    title: 'Record other income',
    subtitle:
      'Log non-subscription revenue (setup fees, consulting, interest) directly into Cash or Bank.',
    accountLabel: 'Received into account',
  },
  transfer: {
    title: 'Transfer funds (Cash / Bank / Partner)',
    subtitle: 'Move money between Bank, Cash, Gateway, or Partner wallets with zero P&L impact.',
    accountLabel: 'From account',
  },
  deposit: {
    title: 'Partner capital introduced',
    subtitle:
      'Add owner funds into Company Bank, Cash, or a Partner wallet (credited to Partner Capital).',
    accountLabel: 'Deposited into account',
  },
  withdrawal: {
    title: 'Partner withdrawal / draw',
    subtitle:
      'Withdraw owner funds from Company Bank, Cash, or a Partner wallet (Partners Drawings).',
    accountLabel: 'Withdrawn from account',
  },
}

function FinanceEntryDialogBody({
  accounts,
  partners,
  initialType,
  initialAccountId,
  initialPartnerId,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly initialType: PlatformFinanceEntryType
  readonly initialAccountId: string
  readonly initialPartnerId: string
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const treasuryAccounts = filterTreasuryAccounts(accounts)
  const expenseAccounts = accounts.filter((a) => a.is_active && a.account_type === 'expense')
  const fixedAssetAccounts = accounts.filter((a) => a.is_active && a.sub_type === 'fixed_asset')
  const incomeAccounts = accounts.filter(
    (a) => a.is_active && a.account_type === 'income' && a.sub_type !== 'sales_refund',
  )
  const activePartners = partners.filter((p) => p.is_active)
  const partnerPool = activePartners.length > 0 ? activePartners : partners

  const resolveInitialAccountId = (): string => {
    if (initialAccountId && treasuryAccounts.some((a) => a.id === initialAccountId)) {
      return initialAccountId
    }
    if (initialPartnerId) {
      const partnerWallet = treasuryAccounts.find((a) => a.partner_id === initialPartnerId)
      if (partnerWallet) return partnerWallet.id
    }
    const companyBank = treasuryAccounts.find((a) => a.sub_type === 'bank')
    return companyBank?.id ?? treasuryAccounts[0]?.id ?? ''
  }

  const startAccountId = resolveInitialAccountId()

  const [entryType, setEntryType] = useState<PlatformFinanceEntryType>(initialType)
  const [accountId, setAccountId] = useState(startAccountId)
  const [toAccountId, setToAccountId] = useState(
    () => treasuryAccounts.find((a) => a.id !== startAccountId)?.id ?? '',
  )
  const [partnerId, setPartnerId] = useState(() => {
    if (initialPartnerId) return initialPartnerId
    const matchedAcct = treasuryAccounts.find((a) => a.id === startAccountId)
    return matchedAcct?.partner_id ?? ''
  })
  const [counterAccountId, setCounterAccountId] = useState(() =>
    initialType === 'income'
      ? (incomeAccounts.find((a) => a.code === '4020')?.id ?? incomeAccounts[0]?.id ?? '')
      : initialType === 'asset_purchase'
        ? (fixedAssetAccounts[0]?.id ?? '')
        : (expenseAccounts[0]?.id ?? ''),
  )
  const [currency, setCurrency] = useState(defaultCurrency || 'INR')
  const [amountInput, setAmountInput] = useState('')
  const [taxInput, setTaxInput] = useState('')
  const [taxLabel, setTaxLabel] = useState('')
  const [description, setDescription] = useState('')
  const [reference, setReference] = useState('')
  const [entryDate, setEntryDate] = useState(todayIsoDate)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const meta = ENTRY_TYPE_META[entryType]

  const handleAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId)
    const acct = treasuryAccounts.find((a) => a.id === nextAccountId)
    if (acct?.partner_id) {
      setPartnerId(acct.partner_id)
    }
    if (nextAccountId === toAccountId) {
      setToAccountId(treasuryAccounts.find((a) => a.id !== nextAccountId)?.id ?? '')
    }
  }

  const handleTypeSwitch = (nextType: PlatformFinanceEntryType) => {
    setEntryType(nextType)
    if (nextType === 'expense') {
      setCounterAccountId(expenseAccounts[0]?.id ?? '')
    } else if (nextType === 'asset_purchase') {
      setCounterAccountId(fixedAssetAccounts[0]?.id ?? '')
    } else if (nextType === 'income') {
      setCounterAccountId(
        incomeAccounts.find((a) => a.code === '4020')?.id ?? incomeAccounts[0]?.id ?? '',
      )
    } else {
      setCounterAccountId('')
    }
    if ((nextType === 'deposit' || nextType === 'withdrawal') && !partnerId) {
      setPartnerId(partnerPool[0]?.id ?? '')
    }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)

    if (!accountId) {
      setError('Select an account.')
      return
    }
    if (entryType === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      setError('Select a different destination account for the transfer.')
      return
    }
    if ((entryType === 'deposit' || entryType === 'withdrawal') && !partnerId) {
      setError('Select which partner this capital addition or draw belongs to.')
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

    let taxMinor = 0
    if (
      (entryType === 'expense' || entryType === 'asset_purchase' || entryType === 'income') &&
      taxInput.trim() !== ''
    ) {
      const parsedTax = parseMoneyToMinor(taxInput.trim(), cleanCurrency)
      if (parsedTax === null || parsedTax < 0 || parsedTax >= minor) {
        setError('Included tax must be zero or less than the total amount.')
        return
      }
      taxMinor = parsedTax
    }

    if (description.trim().length < 1) {
      setError('Enter a short description.')
      return
    }

    setSaving(true)
    try {
      await createPlatformFinanceEntry({
        entryType,
        accountId,
        toAccountId: entryType === 'transfer' ? toAccountId : null,
        partnerId: partnerId || null,
        counterAccountId:
          entryType === 'expense' || entryType === 'asset_purchase' || entryType === 'income'
            ? counterAccountId || null
            : null,
        amountMinor: minor,
        taxMinor,
        taxLabel: taxMinor > 0 ? taxLabel.trim() || null : null,
        currency: cleanCurrency,
        description: description.trim(),
        reference: reference.trim() || null,
        entryDate,
      })
      await onSaved()
      toast.success(
        entryType === 'expense'
          ? 'Expense posted'
          : entryType === 'asset_purchase'
            ? 'Fixed asset purchase posted'
            : entryType === 'income'
              ? 'Income recorded'
              : entryType === 'deposit'
                ? 'Capital introduced recorded'
                : entryType === 'transfer'
                  ? 'Account transfer posted'
                  : 'Partner draw recorded',
      )
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const treasuryOptions = treasuryAccounts.map((a) => ({
    value: a.id,
    label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
  }))

  return (
    <DialogContent
      title={meta.title}
      description={meta.subtitle}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="finance-entry-form" isLoading={saving}>
            Post entry
          </Button>
        </>
      }
    >
      <form id="finance-entry-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-6">
          {(
            [
              ['expense', 'Expense'],
              ['transfer', 'Transfer'],
              ['asset_purchase', 'Fixed asset'],
              ['income', 'Other income'],
              ['deposit', 'Capital in'],
              ['withdrawal', 'Partner draw'],
            ] as const
          ).map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => handleTypeSwitch(type)}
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
          <Field label={meta.accountLabel} required>
            <Select
              value={accountId}
              options={treasuryOptions}
              onChange={(e) => handleAccountChange(e.target.value)}
            />
          </Field>

          {entryType === 'transfer' ? (
            <Field label="To account" required>
              <Select
                value={toAccountId}
                options={treasuryAccounts
                  .filter((a) => a.id !== accountId)
                  .map((a) => ({
                    value: a.id,
                    label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
                  }))}
                onChange={(e) => setToAccountId(e.target.value)}
              />
            </Field>
          ) : (
            <Field
              label={
                entryType === 'deposit' || entryType === 'withdrawal'
                  ? 'Partner'
                  : 'Handled / spent by partner (optional)'
              }
              required={entryType === 'deposit' || entryType === 'withdrawal'}
            >
              <Select
                value={partnerId}
                options={[
                  ...(entryType === 'deposit' || entryType === 'withdrawal'
                    ? []
                    : [{ value: '', label: 'Company / unattributed' }]),
                  ...partnerPool.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onChange={(e) => setPartnerId(e.target.value)}
              />
            </Field>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Total amount" required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency || 'INR', 'en')}
              placeholder={currency === 'OMR' ? '15.000' : '1500'}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field label="Currency" required>
            <Select
              value={currency}
              options={currencySelectOptions(currency)}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
          <Field label="Date" required>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </Field>
        </div>

        {entryType === 'expense' ? (
          <Field label="Expense ledger account" required>
            <Select
              value={counterAccountId}
              options={expenseAccounts.map((a) => ({
                value: a.id,
                label: formatAccountLabel(a),
              }))}
              onChange={(e) => setCounterAccountId(e.target.value)}
            />
          </Field>
        ) : entryType === 'asset_purchase' ? (
          <Field label="Fixed asset ledger account" required>
            <Select
              value={counterAccountId}
              options={fixedAssetAccounts.map((a) => ({
                value: a.id,
                label: formatAccountLabel(a),
              }))}
              onChange={(e) => setCounterAccountId(e.target.value)}
            />
          </Field>
        ) : entryType === 'income' ? (
          <Field label="Income ledger account" required>
            <Select
              value={counterAccountId}
              options={incomeAccounts.map((a) => ({
                value: a.id,
                label: formatAccountLabel(a),
              }))}
              onChange={(e) => setCounterAccountId(e.target.value)}
            />
          </Field>
        ) : null}

        {entryType === 'expense' || entryType === 'asset_purchase' || entryType === 'income' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={
                entryType === 'income'
                  ? 'Included GST / VAT collected (optional)'
                  : 'Included GST / VAT input credit (optional)'
              }
              hint="Splits tax automatically into Input Credit (1210) or Output Payable (2110)."
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency || 'INR', 'en')}
                placeholder="0"
                value={taxInput}
                onChange={(e) => setTaxInput(e.target.value)}
              />
            </Field>
            <Field label="Tax label (optional)">
              <Input
                value={taxLabel}
                maxLength={40}
                placeholder="e.g. GST 18% / VAT 5%"
                onChange={(e) => setTaxLabel(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Description / Narration" required>
            <Input
              value={description}
              maxLength={240}
              placeholder={
                entryType === 'expense'
                  ? 'e.g. Supabase Pro + domain renewal'
                  : entryType === 'income'
                    ? 'e.g. Custom onboarding fee'
                    : entryType === 'deposit'
                      ? 'e.g. Initial capital added by partner'
                      : entryType === 'transfer'
                        ? 'e.g. Cash withdrawn from Bank / partner settlement'
                        : 'e.g. Monthly partner profit draw'
              }
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Voucher / UTR / Invoice Ref (optional)">
            <Input
              value={reference}
              maxLength={120}
              placeholder="UTR # / Receipt # / Invoice #"
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        </div>
      </form>
    </DialogContent>
  )
}

// =============================================================================
// 4. Manual Journal Voucher (JV) Dialog for CA / Accountant
// =============================================================================

interface DraftJournalLine {
  key: string
  accountId: string
  partnerId: string
  debitInput: string
  creditInput: string
  memo: string
}

export function ManualJournalDialog({
  open,
  accounts,
  partners,
  defaultCurrency = 'INR',
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly defaultCurrency?: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <ManualJournalDialogBody
        accounts={accounts}
        partners={partners}
        defaultCurrency={defaultCurrency}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function ManualJournalDialogBody({
  accounts,
  partners,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const activeAccounts = accounts.filter((a) => a.is_active)
  const accountPool = activeAccounts.length > 0 ? activeAccounts : accounts

  const [entryDate, setEntryDate] = useState(todayIsoDate)
  const [currency, setCurrency] = useState(defaultCurrency || 'INR')
  const [reference, setReference] = useState('')
  const [narration, setNarration] = useState('')
  const [lines, setLines] = useState<DraftJournalLine[]>(() => [
    {
      key: 'line-1',
      accountId: accountPool[0]?.id ?? '',
      partnerId: '',
      debitInput: '',
      creditInput: '',
      memo: '',
    },
    {
      key: 'line-2',
      accountId: accountPool[1]?.id ?? accountPool[0]?.id ?? '',
      partnerId: '',
      debitInput: '',
      creditInput: '',
      memo: '',
    },
  ])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cleanCurrency = currency.trim().toUpperCase() || 'INR'
  const validCurrency = isValidCurrencyCode(cleanCurrency)

  const totalDebitMinor = lines.reduce((sum, l) => {
    const val =
      validCurrency && l.debitInput.trim() ? parseMoneyToMinor(l.debitInput, cleanCurrency) : 0
    return sum + (val && val > 0 ? val : 0)
  }, 0)
  const totalCreditMinor = lines.reduce((sum, l) => {
    const val =
      validCurrency && l.creditInput.trim() ? parseMoneyToMinor(l.creditInput, cleanCurrency) : 0
    return sum + (val && val > 0 ? val : 0)
  }, 0)
  const isBalanced = totalDebitMinor > 0 && totalDebitMinor === totalCreditMinor

  const updateLine = (key: string, patch: Partial<DraftJournalLine>) => {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `line-${Date.now()}-${prev.length}`,
        accountId: accountPool[0]?.id ?? '',
        partnerId: '',
        debitInput: '',
        creditInput: '',
        memo: '',
      },
    ])
  }

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length > 2 ? prev.filter((l) => l.key !== key) : prev))
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!validCurrency) {
      setError('Enter a valid 3-letter currency code.')
      return
    }
    if (narration.trim().length < 1) {
      setError('Enter a narration for this journal voucher.')
      return
    }

    const payloadLines: {
      account_id: string
      partner_id?: string | null
      debit_minor: number
      credit_minor: number
      line_memo?: string | null
    }[] = []

    for (const line of lines) {
      if (!line.accountId) {
        setError('Every journal row must have a ledger account selected.')
        return
      }
      const dr = line.debitInput.trim() ? parseMoneyToMinor(line.debitInput, cleanCurrency) : 0
      const cr = line.creditInput.trim() ? parseMoneyToMinor(line.creditInput, cleanCurrency) : 0
      if (dr === null || cr === null || dr < 0 || cr < 0) {
        setError('Enter valid numeric debit / credit amounts.')
        return
      }
      if ((dr > 0 && cr > 0) || (dr === 0 && cr === 0)) {
        setError('Each line must have either a positive Debit OR a positive Credit amount.')
        return
      }
      payloadLines.push({
        account_id: line.accountId,
        partner_id: line.partnerId || null,
        debit_minor: dr,
        credit_minor: cr,
        line_memo: line.memo.trim() || null,
      })
    }

    const sumDr = payloadLines.reduce((acc, l) => acc + l.debit_minor, 0)
    const sumCr = payloadLines.reduce((acc, l) => acc + l.credit_minor, 0)
    if (payloadLines.length < 2 || sumDr <= 0 || sumDr !== sumCr) {
      setError('Total Debits must equal Total Credits and be greater than zero.')
      return
    }

    setSaving(true)
    try {
      await createPlatformFinanceJournal({
        entryDate,
        currency: cleanCurrency,
        narration: narration.trim(),
        reference: reference.trim() || null,
        lines: payloadLines,
      })
      await onSaved()
      toast.success('Journal voucher posted')
      onOpenChange(false)
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title="New manual journal voucher (JV)"
      description="For CA / accounting adjustments, accruals, tax settlements, opening balances, or partner profit splits."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="manual-journal-form"
            isLoading={saving}
            disabled={!isBalanced}
          >
            Post journal voucher
          </Button>
        </>
      }
    >
      <form id="manual-journal-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Voucher date" required>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </Field>
          <Field label="Currency" required>
            <Select
              value={currency}
              options={currencySelectOptions(currency)}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
          <Field label="Reference (optional)">
            <Input
              value={reference}
              maxLength={120}
              placeholder="e.g. FY26-ADJ-01"
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Narration" required>
          <Input
            value={narration}
            maxLength={300}
            placeholder="e.g. Year-end GST adjustment / Opening cash balance"
            onChange={(e) => setNarration(e.target.value)}
          />
        </Field>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-ink text-xs font-semibold">Journal lines</span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
              onClick={addLine}
            >
              Add line
            </Button>
          </div>

          <div className="space-y-2">
            {lines.map((line) => (
              <div
                key={line.key}
                className="border-line bg-surface-muted grid gap-2 rounded-md border p-2.5 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-4">
                  <Field label="Account">
                    <Select
                      value={line.accountId}
                      options={accountPool.map((a) => ({
                        value: a.id,
                        label: formatAccountLabel(a),
                      }))}
                      onChange={(e) => updateLine(line.key, { accountId: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Partner">
                    <Select
                      value={line.partnerId}
                      options={[
                        { value: '', label: '—' },
                        ...partners.map((p) => ({ value: p.id, label: p.name })),
                      ]}
                      onChange={(e) => updateLine(line.key, { partnerId: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Debit">
                    <Input
                      inputMode="decimal"
                      placeholder="0"
                      value={line.debitInput}
                      onChange={(e) =>
                        updateLine(line.key, {
                          debitInput: e.target.value,
                          creditInput: e.target.value ? '' : line.creditInput,
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Credit">
                    <Input
                      inputMode="decimal"
                      placeholder="0"
                      value={line.creditInput}
                      onChange={(e) =>
                        updateLine(line.key, {
                          creditInput: e.target.value,
                          debitInput: e.target.value ? '' : line.debitInput,
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="flex items-center justify-end gap-1 sm:col-span-2">
                  <Input
                    placeholder="Memo"
                    maxLength={240}
                    value={line.memo}
                    onChange={(e) => updateLine(line.key, { memo: e.target.value })}
                  />
                  {lines.length > 2 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Remove line"
                      onClick={() => removeLine(line.key)}
                    >
                      <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="border-line bg-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs">
            <div className="flex flex-wrap gap-4 tabular-nums" data-numeric="">
              <span>
                Debits:{' '}
                <strong>
                  {validCurrency
                    ? formatMoney(totalDebitMinor, cleanCurrency, { locale: 'en' })
                    : '—'}
                </strong>
              </span>
              <span>
                Credits:{' '}
                <strong>
                  {validCurrency
                    ? formatMoney(totalCreditMinor, cleanCurrency, { locale: 'en' })
                    : '—'}
                </strong>
              </span>
            </div>
            <span
              className={`font-semibold ${
                isBalanced
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {isBalanced
                ? 'Balanced (DR = CR)'
                : validCurrency
                  ? `Diff: ${formatMoney(Math.abs(totalDebitMinor - totalCreditMinor), cleanCurrency, { locale: 'en' })}`
                  : 'Enter currency'}
            </span>
          </div>
        </div>
      </form>
    </DialogContent>
  )
}

// =============================================================================
// 5. Subscription Payment & Refund Dialogs (with Cash/Bank/Partner Account link)
// =============================================================================

export function RecordSubscriptionPaymentDialog({
  open,
  agencies,
  plans,
  accounts,
  partners,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly agencies: readonly PlatformAgencyRow[]
  readonly plans: readonly PlatformPlanRow[]
  readonly accounts: readonly PlatformFinanceAccountRow[]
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
        accounts={accounts}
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
  accounts,
  partners,
  onOpenChange,
  onSaved,
}: {
  readonly agencies: readonly PlatformAgencyRow[]
  readonly plans: readonly PlatformPlanRow[]
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const treasuryAccounts = filterTreasuryAccounts(accounts)
  const activePartners = partners.filter((p) => p.is_active)
  const partnerPool = activePartners.length > 0 ? activePartners : partners

  const paidPlans = plans.filter((p) => p.amount_minor > 0)
  const firstPlan = paidPlans[0] ?? plans[0]
  const defaultAccount = treasuryAccounts.find((a) => a.sub_type === 'bank') ?? treasuryAccounts[0]

  const [organizationId, setOrganizationId] = useState(agencies[0]?.organization_id ?? '')
  const [planId, setPlanId] = useState(firstPlan?.id ?? '')
  const [currency, setCurrency] = useState(firstPlan?.currency ?? 'INR')
  const [amountInput, setAmountInput] = useState(
    firstPlan && firstPlan.amount_minor > 0
      ? minorToDecimalString(firstPlan.amount_minor, firstPlan.currency)
      : '',
  )
  const [accountId, setAccountId] = useState(defaultAccount?.id ?? '')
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

  const handleAccountChange = (nextId: string) => {
    setAccountId(nextId)
    const matched = treasuryAccounts.find((a) => a.id === nextId)
    if (matched?.partner_id) setPartnerId(matched.partner_id)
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
        accountId: accountId || null,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      })
      await onSaved()
      toast.success('Subscription payment recorded & posted')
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
      description="Log a bank transfer, cash, or UPI subscription collection and post it directly to the receiving account."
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
            <Select
              value={currency}
              options={currencySelectOptions(currency)}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
          <Field label="Payment date" required>
            <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Received into account" required>
            <Select
              value={accountId}
              options={treasuryAccounts.map((a) => ({
                value: a.id,
                label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
              }))}
              onChange={(e) => handleAccountChange(e.target.value)}
            />
          </Field>
          <Field label="Collected / handled by partner (optional)">
            <Select
              value={partnerId}
              options={[
                { value: '', label: 'Company (unattributed)' },
                ...partnerPool.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Reference (optional)">
          <Input
            value={reference}
            maxLength={120}
            placeholder="UTR / bank ref / invoice #"
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>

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
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly payment: PlatformFinancePaymentRow | null
  readonly accounts: readonly PlatformFinanceAccountRow[]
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
        accounts={accounts}
        partners={partners}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function RefundSubscriptionDialogBody({
  payment,
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly payment: PlatformFinancePaymentRow
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const treasuryAccounts = filterTreasuryAccounts(accounts)
  const initialMinor =
    payment.refunded_amount_minor > 0 ? payment.refunded_amount_minor : payment.amount_minor

  const [refundInput, setRefundInput] = useState(
    minorToDecimalString(initialMinor, payment.currency),
  )
  const [refundAccountId, setRefundAccountId] = useState(
    payment.refund_account_id ?? payment.account_id ?? treasuryAccounts[0]?.id ?? '',
  )
  const [refundPartnerId, setRefundPartnerId] = useState(
    payment.refund_partner_id ?? payment.partner_id ?? '',
  )
  const [reason, setReason] = useState(payment.refund_reason ?? '')
  const [cancelSubscription, setCancelSubscription] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleAccountChange = (nextId: string) => {
    setRefundAccountId(nextId)
    const acct = treasuryAccounts.find((a) => a.id === nextId)
    if (acct?.partner_id) setRefundPartnerId(acct.partner_id)
  }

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
        refundAccountId: refundAccountId || null,
        cancelSubscription,
      })
      await onSaved()
      toast.success(minor > 0 ? 'Subscription refund recorded' : 'Refund cleared')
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

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Refund paid from account">
            <Select
              value={refundAccountId}
              options={treasuryAccounts.map((a) => ({
                value: a.id,
                label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
              }))}
              onChange={(e) => handleAccountChange(e.target.value)}
            />
          </Field>

          <Field label="Partner attribution (optional)">
            <Select
              value={refundPartnerId}
              options={[
                { value: '', label: 'Company (unattributed)' },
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
