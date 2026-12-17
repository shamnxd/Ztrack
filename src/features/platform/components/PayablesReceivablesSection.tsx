import { ArrowDownLeft, ArrowUpRight, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  ACCOUNT_SUB_TYPE_LABELS,
  formatAccountLabel,
  isTreasuryAccount,
} from '@/features/platform/accounting-utils'
import {
  collectPlatformFinanceReceivable,
  createPlatformFinanceBill,
  createPlatformFinanceReceivable,
  deletePlatformFinanceBill,
  deletePlatformFinanceReceivable,
  payPlatformFinanceBill,
} from '@/features/platform/api'
import {
  usePlatformDirectory,
  usePlatformFinanceBills,
  usePlatformFinanceReceivables,
} from '@/features/platform/queries'
import { formatDate } from '@/lib/datetime/format'
import {
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
  formatMoney,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PlatformBillStatus,
  PlatformFinanceAccountRow,
  PlatformFinanceBillRow,
  PlatformFinancePartnerRow,
  PlatformFinanceReceivableRow,
} from '@/types/database'

const CURRENCY_OPTIONS = ['INR', 'OMR', 'USD', 'AED', 'SAR', 'EUR', 'GBP'] as const

const STATUS_BADGE: Readonly<
  Record<
    PlatformBillStatus,
    { readonly label: string; readonly tone: 'caution' | 'info' | 'positive' | 'neutral' }
  >
> = {
  open: { label: 'Unpaid', tone: 'caution' },
  partial: { label: 'Partial', tone: 'info' },
  paid: { label: 'Paid', tone: 'positive' },
  void: { label: 'Void', tone: 'neutral' },
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export function PayablesReceivablesSection({
  accounts,
  partners,
  defaultCurrency = 'INR',
  onChanged,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly defaultCurrency?: string
  readonly onChanged: () => Promise<void> | void
}) {
  const toast = useToast()
  const [mode, setMode] = useState<'payables' | 'receivables'>('payables')
  const [statusFilter, setStatusFilter] = useState<'' | PlatformBillStatus>('')

  const billsQuery = usePlatformFinanceBills({
    status: statusFilter === '' ? null : statusFilter,
    limit: 200,
  })
  const receivablesQuery = usePlatformFinanceReceivables({
    status: statusFilter === '' ? null : statusFilter,
    limit: 200,
  })

  const [newBillOpen, setNewBillOpen] = useState(false)
  const [payingBill, setPayingBill] = useState<PlatformFinanceBillRow | null>(null)
  const [deletingBill, setDeletingBill] = useState<PlatformFinanceBillRow | null>(null)

  const [newReceivableOpen, setNewReceivableOpen] = useState(false)
  const [collectingRec, setCollectingRec] = useState<PlatformFinanceReceivableRow | null>(null)
  const [deletingRec, setDeletingRec] = useState<PlatformFinanceReceivableRow | null>(null)

  const [busyDelete, setBusyDelete] = useState(false)

  const bills = billsQuery.data ?? []
  const receivables = receivablesQuery.data ?? []
  const todayStr = todayIsoDate()

  const handleDeleteBill = async () => {
    if (!deletingBill) return
    setBusyDelete(true)
    try {
      await deletePlatformFinanceBill(deletingBill.id)
      await onChanged()
      toast.success('Vendor bill deleted')
      setDeletingBill(null)
    } catch (err) {
      toast.error('Could not delete bill', toErrorMessage(err))
    } finally {
      setBusyDelete(false)
    }
  }

  const handleDeleteReceivable = async () => {
    if (!deletingRec) return
    setBusyDelete(true)
    try {
      await deletePlatformFinanceReceivable(deletingRec.id)
      await onChanged()
      toast.success('Receivable invoice deleted')
      setDeletingRec(null)
    } catch (err) {
      toast.error('Could not delete invoice', toErrorMessage(err))
    } finally {
      setBusyDelete(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setMode('payables')}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'payables'
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              Accounts Payable ({bills.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('receivables')}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === 'receivables'
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              Accounts Receivable ({receivables.length})
            </button>
          </div>
          <div className="w-40">
            <Select
              aria-label="Filter by bill status"
              value={statusFilter}
              options={[
                { value: '', label: 'All statuses' },
                { value: 'open', label: 'Unpaid' },
                { value: 'partial', label: 'Partially settled' },
                { value: 'paid', label: 'Paid' },
              ]}
              onChange={(e) => setStatusFilter(e.target.value as '' | PlatformBillStatus)}
            />
          </div>
        </div>

        <Button
          size="sm"
          leadingIcon={<Plus className="size-4" aria-hidden="true" />}
          onClick={() => (mode === 'payables' ? setNewBillOpen(true) : setNewReceivableOpen(true))}
        >
          {mode === 'payables' ? 'Add vendor bill' : 'New receivable invoice'}
        </Button>
      </div>

      {mode === 'payables' ? (
        <Card>
          {billsQuery.isLoading ? (
            <SkeletonTable rows={4} columns={6} />
          ) : billsQuery.isError ? (
            <CardBody>
              <ErrorState error={billsQuery.error} onRetry={() => void billsQuery.refetch()} />
            </CardBody>
          ) : bills.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                title="No vendor bills recorded"
                description="Log unpaid supplier, hosting, contractor, or CA retainer bills to track Accounts Payable and settle them later from Cash or Bank."
              />
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-start text-[0.8125rem]">
                <thead className="text-ink-subtle text-[0.75rem]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Bill # &amp; Date</th>
                    <th className="px-4 py-3 font-medium">Vendor &amp; Ledger</th>
                    <th className="px-4 py-3 font-medium">Due date</th>
                    <th className="px-4 py-3 text-end font-medium">Total</th>
                    <th className="px-4 py-3 text-end font-medium">Balance due</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-end font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {bills.map((bill) => {
                    const badge = STATUS_BADGE[bill.status]
                    const overdue =
                      Boolean(bill.due_date) && bill.balance_minor > 0 && bill.due_date! < todayStr
                    return (
                      <tr key={bill.id} className="border-line border-t align-top">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold">{bill.bill_no}</div>
                          <div className="text-ink-subtle text-xs">
                            {formatDate(new Date(`${bill.bill_date}T00:00:00Z`), {
                              locale: 'en',
                              timeZone: 'UTC',
                            })}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{bill.vendor_name}</div>
                          <div className="text-ink-subtle text-xs">
                            {bill.expense_account_name} · {bill.description}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {bill.due_date ? (
                            <span
                              className={
                                overdue
                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                  : 'text-ink-muted'
                              }
                            >
                              {formatDate(new Date(`${bill.due_date}T00:00:00Z`), {
                                locale: 'en',
                                timeZone: 'UTC',
                              })}
                              {overdue ? ' (Overdue)' : ''}
                            </span>
                          ) : (
                            <span className="text-ink-subtle">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                          {formatMoney(bill.total_minor, bill.currency, { locale: 'en' })}
                          {bill.tax_minor > 0 ? (
                            <div className="text-ink-subtle text-[0.7rem]">
                              incl. tax{' '}
                              {formatMoney(bill.tax_minor, bill.currency, { locale: 'en' })}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className="px-4 py-3 text-end font-semibold tabular-nums"
                          data-numeric=""
                        >
                          {formatMoney(bill.balance_minor, bill.currency, { locale: 'en' })}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-end whitespace-nowrap">
                          {bill.balance_minor > 0 && bill.status !== 'void' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              leadingIcon={<ArrowUpRight className="size-3.5" aria-hidden="true" />}
                              onClick={() => setPayingBill(bill)}
                            >
                              Pay bill
                            </Button>
                          ) : null}
                          {bill.paid_minor === 0 ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete bill ${bill.bill_no}`}
                              onClick={() => setDeletingBill(bill)}
                            >
                              <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          {receivablesQuery.isLoading ? (
            <SkeletonTable rows={4} columns={6} />
          ) : receivablesQuery.isError ? (
            <CardBody>
              <ErrorState
                error={receivablesQuery.error}
                onRetry={() => void receivablesQuery.refetch()}
              />
            </CardBody>
          ) : receivables.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                title="No receivable invoices yet"
                description="Issue B2B or annual agency invoices when payment is due later, then record collections straight into Bank or Cash."
              />
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-start text-[0.8125rem]">
                <thead className="text-ink-subtle text-[0.75rem]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Invoice # &amp; Date</th>
                    <th className="px-4 py-3 font-medium">Customer / Agency</th>
                    <th className="px-4 py-3 font-medium">Due date</th>
                    <th className="px-4 py-3 text-end font-medium">Total</th>
                    <th className="px-4 py-3 text-end font-medium">Balance due</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-end font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {receivables.map((rec) => {
                    const badge = STATUS_BADGE[rec.status]
                    const overdue =
                      Boolean(rec.due_date) && rec.balance_minor > 0 && rec.due_date! < todayStr
                    return (
                      <tr key={rec.id} className="border-line border-t align-top">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold">{rec.invoice_no}</div>
                          <div className="text-ink-subtle text-xs">
                            {formatDate(new Date(`${rec.issue_date}T00:00:00Z`), {
                              locale: 'en',
                              timeZone: 'UTC',
                            })}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{rec.customer_name}</div>
                          <div className="text-ink-subtle text-xs">
                            {rec.income_account_name} · {rec.description}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {rec.due_date ? (
                            <span
                              className={
                                overdue
                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                  : 'text-ink-muted'
                              }
                            >
                              {formatDate(new Date(`${rec.due_date}T00:00:00Z`), {
                                locale: 'en',
                                timeZone: 'UTC',
                              })}
                              {overdue ? ' (Overdue)' : ''}
                            </span>
                          ) : (
                            <span className="text-ink-subtle">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                          {formatMoney(rec.total_minor, rec.currency, { locale: 'en' })}
                          {rec.tax_minor > 0 ? (
                            <div className="text-ink-subtle text-[0.7rem]">
                              incl. tax {formatMoney(rec.tax_minor, rec.currency, { locale: 'en' })}
                            </div>
                          ) : null}
                        </td>
                        <td
                          className="px-4 py-3 text-end font-semibold tabular-nums"
                          data-numeric=""
                        >
                          {formatMoney(rec.balance_minor, rec.currency, { locale: 'en' })}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-end whitespace-nowrap">
                          {rec.balance_minor > 0 && rec.status !== 'void' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              leadingIcon={
                                <ArrowDownLeft className="size-3.5" aria-hidden="true" />
                              }
                              onClick={() => setCollectingRec(rec)}
                            >
                              Collect
                            </Button>
                          ) : null}
                          {rec.collected_minor === 0 ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete invoice ${rec.invoice_no}`}
                              onClick={() => setDeletingRec(rec)}
                            >
                              <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Dialogs */}
      <VendorBillDialog
        open={newBillOpen}
        accounts={accounts}
        partners={partners}
        defaultCurrency={defaultCurrency}
        onOpenChange={setNewBillOpen}
        onSaved={onChanged}
      />

      <ReceivableInvoiceDialog
        open={newReceivableOpen}
        accounts={accounts}
        defaultCurrency={defaultCurrency}
        onOpenChange={setNewReceivableOpen}
        onSaved={onChanged}
      />

      <SettleBillDialog
        bill={payingBill}
        accounts={accounts}
        partners={partners}
        onClose={() => setPayingBill(null)}
        onSaved={onChanged}
      />

      <CollectReceivableDialog
        receivable={collectingRec}
        accounts={accounts}
        partners={partners}
        onClose={() => setCollectingRec(null)}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={Boolean(deletingBill)}
        onOpenChange={(open) => (open ? undefined : setDeletingBill(null))}
        title="Delete vendor bill"
        description={
          deletingBill
            ? `Delete bill ${deletingBill.bill_no} (${deletingBill.vendor_name}) and reverse its payable journal?`
            : ''
        }
        confirmLabel="Delete bill"
        tone="danger"
        isPending={busyDelete}
        onConfirm={() => void handleDeleteBill()}
      />

      <ConfirmDialog
        open={Boolean(deletingRec)}
        onOpenChange={(open) => (open ? undefined : setDeletingRec(null))}
        title="Delete receivable invoice"
        description={
          deletingRec
            ? `Delete invoice ${deletingRec.invoice_no} (${deletingRec.customer_name}) and reverse its receivable journal?`
            : ''
        }
        confirmLabel="Delete invoice"
        tone="danger"
        isPending={busyDelete}
        onConfirm={() => void handleDeleteReceivable()}
      />
    </div>
  )
}

function VendorBillDialog({
  open,
  accounts,
  partners,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <VendorBillDialogBody
        accounts={accounts}
        partners={partners}
        defaultCurrency={defaultCurrency}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function VendorBillDialogBody({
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
  const ledgerChoices = accounts.filter(
    (a) => a.is_active && (a.account_type === 'expense' || a.sub_type === 'fixed_asset'),
  )

  const [vendorName, setVendorName] = useState('')
  const [billNo, setBillNo] = useState('')
  const [billDate, setBillDate] = useState(todayIsoDate)
  const [dueDate, setDueDate] = useState('')
  const [currency, setCurrency] = useState(
    CURRENCY_OPTIONS.includes(defaultCurrency as (typeof CURRENCY_OPTIONS)[number])
      ? defaultCurrency
      : 'INR',
  )
  const [expenseAccountId, setExpenseAccountId] = useState(ledgerChoices[0]?.id ?? '')
  const [subtotalInput, setSubtotalInput] = useState('')
  const [taxInput, setTaxInput] = useState('')
  const [taxLabel, setTaxLabel] = useState('')
  const [partnerId, setPartnerId] = useState('')
  const [description, setDescription] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!vendorName.trim()) {
      setError('Enter the vendor or supplier name.')
      return
    }
    const subMinor = parseMoneyToMinor(subtotalInput.trim(), currency)
    if (subMinor === null || subMinor <= 0) {
      setError('Enter a valid net amount above zero.')
      return
    }
    const taxMinor = taxInput.trim() ? parseMoneyToMinor(taxInput.trim(), currency) : 0
    if (taxMinor === null || taxMinor < 0) {
      setError('Enter a valid tax amount (0 or above).')
      return
    }
    if (!description.trim()) {
      setError('Enter a short description.')
      return
    }

    setSaving(true)
    try {
      await createPlatformFinanceBill({
        vendorName: vendorName.trim(),
        billNo: billNo.trim() || null,
        billDate,
        dueDate: dueDate || null,
        currency,
        expenseAccountId: expenseAccountId || null,
        subtotalMinor: subMinor,
        taxMinor,
        taxLabel: taxMinor > 0 ? taxLabel.trim() || null : null,
        description: description.trim(),
        partnerId: partnerId || null,
        notes: notes.trim() || null,
      })
      await onSaved()
      toast.success('Vendor bill posted to Accounts Payable')
      onOpenChange(false)
    } catch (err) {
      setError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title="New vendor bill (Accounts Payable)"
      description="Accrues the expense (or fixed asset) + input tax today and adds the balance to Accounts Payable (2210) until paid."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="vendor-bill-form" isLoading={saving}>
            Post payable bill
          </Button>
        </>
      }
    >
      <form id="vendor-bill-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vendor / supplier" required>
            <Input
              value={vendorName}
              maxLength={140}
              placeholder="e.g. AWS / CA Firm / Freelancer"
              onChange={(e) => setVendorName(e.target.value)}
            />
          </Field>
          <Field label="Vendor bill # (optional)">
            <Input
              value={billNo}
              maxLength={60}
              placeholder="Auto-numbered if blank"
              onChange={(e) => setBillNo(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Bill date" required>
            <Input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </Field>
          <Field label="Due date (optional)">
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Currency" required>
            <Select
              value={currency}
              options={CURRENCY_OPTIONS.map((c) => ({ value: c, label: c }))}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Expense / Asset ledger" required>
            <Select
              value={expenseAccountId}
              options={ledgerChoices.map((a) => ({
                value: a.id,
                label: formatAccountLabel(a),
              }))}
              onChange={(e) => setExpenseAccountId(e.target.value)}
            />
          </Field>
          <Field label="Approved / managed by partner (optional)">
            <Select
              value={partnerId}
              options={[
                { value: '', label: 'Company' },
                ...partners.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Net amount (before tax)" required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, 'en')}
              value={subtotalInput}
              onChange={(e) => setSubtotalInput(e.target.value)}
            />
          </Field>
          <Field label="Input tax (GST/VAT)">
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, 'en')}
              placeholder="0"
              value={taxInput}
              onChange={(e) => setTaxInput(e.target.value)}
            />
          </Field>
          <Field label="Tax label">
            <Input
              value={taxLabel}
              maxLength={40}
              placeholder="GST 18%"
              onChange={(e) => setTaxLabel(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Description" required>
          <Input
            value={description}
            maxLength={240}
            placeholder="e.g. Monthly server infrastructure / Q3 audit fee"
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label="Notes (optional)">
          <Textarea
            rows={2}
            value={notes}
            maxLength={500}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}

function ReceivableInvoiceDialog({
  open,
  accounts,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly open: boolean
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const directory = usePlatformDirectory(open)
  if (!open) return null
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <ReceivableInvoiceDialogBody
        accounts={accounts}
        agencies={directory.data ?? []}
        defaultCurrency={defaultCurrency}
        onOpenChange={onOpenChange}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function ReceivableInvoiceDialogBody({
  accounts,
  agencies,
  defaultCurrency,
  onOpenChange,
  onSaved,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly agencies: readonly { readonly organization_id: string; readonly name: string }[]
  readonly defaultCurrency: string
  readonly onOpenChange: (open: boolean) => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const incomeChoices = accounts.filter(
    (a) => a.is_active && a.account_type === 'income' && a.sub_type !== 'sales_refund',
  )

  const [organizationId, setOrganizationId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [issueDate, setIssueDate] = useState(todayIsoDate)
  const [dueDate, setDueDate] = useState('')
  const [currency, setCurrency] = useState(
    CURRENCY_OPTIONS.includes(defaultCurrency as (typeof CURRENCY_OPTIONS)[number])
      ? defaultCurrency
      : 'INR',
  )
  const [incomeAccountId, setIncomeAccountId] = useState(
    incomeChoices.find((a) => a.code === '4010')?.id ?? incomeChoices[0]?.id ?? '',
  )
  const [subtotalInput, setSubtotalInput] = useState('')
  const [taxInput, setTaxInput] = useState('')
  const [taxLabel, setTaxLabel] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleAgencyChange = (orgId: string) => {
    setOrganizationId(orgId)
    const matched = agencies.find((a) => a.organization_id === orgId)
    if (matched) setCustomerName(matched.name)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!customerName.trim()) {
      setError('Select an agency or enter a customer name.')
      return
    }
    const subMinor = parseMoneyToMinor(subtotalInput.trim(), currency)
    if (subMinor === null || subMinor <= 0) {
      setError('Enter a valid amount above zero.')
      return
    }
    const taxMinor = taxInput.trim() ? parseMoneyToMinor(taxInput.trim(), currency) : 0
    if (taxMinor === null || taxMinor < 0) {
      setError('Enter a valid tax amount (0 or above).')
      return
    }
    if (!description.trim()) {
      setError('Enter a short description.')
      return
    }

    setSaving(true)
    try {
      await createPlatformFinanceReceivable({
        customerName: customerName.trim(),
        organizationId: organizationId || null,
        invoiceNo: invoiceNo.trim() || null,
        issueDate,
        dueDate: dueDate || null,
        currency,
        incomeAccountId: incomeAccountId || null,
        subtotalMinor: subMinor,
        taxMinor,
        taxLabel: taxMinor > 0 ? taxLabel.trim() || null : null,
        description: description.trim(),
      })
      await onSaved()
      toast.success('Receivable invoice posted')
      onOpenChange(false)
    } catch (err) {
      setError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title="New receivable invoice (Accounts Receivable)"
      description="Recognizes revenue & output tax now and creates an open Accounts Receivable balance (1190) until collected into Cash or Bank."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="receivable-invoice-form" isLoading={saving}>
            Issue receivable
          </Button>
        </>
      }
    >
      <form id="receivable-invoice-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Agency (optional)">
            <Select
              value={organizationId}
              options={[
                { value: '', label: 'Custom / external B2B client' },
                ...agencies.map((a) => ({ value: a.organization_id, label: a.name })),
              ]}
              onChange={(e) => handleAgencyChange(e.target.value)}
            />
          </Field>
          <Field label="Billed-to customer name" required>
            <Input
              value={customerName}
              maxLength={140}
              placeholder="Agency or corporate name"
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Invoice #">
            <Input
              value={invoiceNo}
              maxLength={60}
              placeholder="Auto"
              onChange={(e) => setInvoiceNo(e.target.value)}
            />
          </Field>
          <Field label="Issue date" required>
            <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </Field>
          <Field label="Due date">
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Currency" required>
            <Select
              value={currency}
              options={CURRENCY_OPTIONS.map((c) => ({ value: c, label: c }))}
              onChange={(e) => setCurrency(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Income ledger account" required>
          <Select
            value={incomeAccountId}
            options={incomeChoices.map((a) => ({ value: a.id, label: formatAccountLabel(a) }))}
            onChange={(e) => setIncomeAccountId(e.target.value)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Net amount (before tax)" required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, 'en')}
              value={subtotalInput}
              onChange={(e) => setSubtotalInput(e.target.value)}
            />
          </Field>
          <Field label="Output tax (GST/VAT)">
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(currency, 'en')}
              placeholder="0"
              value={taxInput}
              onChange={(e) => setTaxInput(e.target.value)}
            />
          </Field>
          <Field label="Tax label">
            <Input
              value={taxLabel}
              maxLength={40}
              placeholder="GST 18%"
              onChange={(e) => setTaxLabel(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Description" required>
          <Input
            value={description}
            maxLength={240}
            placeholder="e.g. Annual SaaS enterprise plan + onboarding"
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}

function SettleBillDialog({
  bill,
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly bill: PlatformFinanceBillRow | null
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!bill) return null
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SettleBillDialogBody
        key={bill.id}
        bill={bill}
        accounts={accounts}
        partners={partners}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function SettleBillDialogBody({
  bill,
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly bill: PlatformFinanceBillRow
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const treasury = accounts.filter((a) => a.is_active && isTreasuryAccount(a))
  const [amountInput, setAmountInput] = useState(
    minorToDecimalString(bill.balance_minor, bill.currency),
  )
  const [accountId, setAccountId] = useState(
    treasury.find((a) => a.sub_type === 'bank')?.id ?? treasury[0]?.id ?? '',
  )
  const [partnerId, setPartnerId] = useState(bill.partner_id ?? '')
  const [paymentDate, setPaymentDate] = useState(todayIsoDate)
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const minor = parseMoneyToMinor(amountInput.trim(), bill.currency)
    if (minor === null || minor <= 0 || minor > bill.balance_minor) {
      setError('Enter an amount up to the unpaid balance.')
      return
    }
    if (!accountId) {
      setError('Select a payment account.')
      return
    }
    setSaving(true)
    try {
      await payPlatformFinanceBill({
        billId: bill.id,
        amountMinor: minor,
        accountId,
        paymentDate,
        partnerId: partnerId || null,
        reference: reference.trim() || null,
      })
      await onSaved()
      toast.success('Bill payment recorded')
      onClose()
    } catch (err) {
      setError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title={`Pay bill ${bill.bill_no}`}
      description={`${bill.vendor_name} · Remaining ${formatMoney(bill.balance_minor, bill.currency, { locale: 'en' })}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="pay-bill-form" isLoading={saving}>
            Record payment
          </Button>
        </>
      }
    >
      <form id="pay-bill-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Amount (${bill.currency})`} required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(bill.currency, 'en')}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field label="Payment date" required>
            <Input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid from account" required>
            <Select
              value={accountId}
              options={treasury.map((a) => ({
                value: a.id,
                label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
              }))}
              onChange={(e) => setAccountId(e.target.value)}
            />
          </Field>
          <Field label="Partner attribution">
            <Select
              value={partnerId}
              options={[
                { value: '', label: 'Company' },
                ...partners.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Reference (optional)">
          <Input
            value={reference}
            maxLength={120}
            placeholder="UTR / bank ref"
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}

function CollectReceivableDialog({
  receivable,
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly receivable: PlatformFinanceReceivableRow | null
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  if (!receivable) return null
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <CollectReceivableDialogBody
        key={receivable.id}
        receivable={receivable}
        accounts={accounts}
        partners={partners}
        onClose={onClose}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function CollectReceivableDialogBody({
  receivable,
  accounts,
  partners,
  onClose,
  onSaved,
}: {
  readonly receivable: PlatformFinanceReceivableRow
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly onClose: () => void
  readonly onSaved: () => Promise<void> | void
}) {
  const toast = useToast()
  const treasury = accounts.filter((a) => a.is_active && isTreasuryAccount(a))
  const [amountInput, setAmountInput] = useState(
    minorToDecimalString(receivable.balance_minor, receivable.currency),
  )
  const [accountId, setAccountId] = useState(
    treasury.find((a) => a.sub_type === 'bank')?.id ?? treasury[0]?.id ?? '',
  )
  const [partnerId, setPartnerId] = useState('')
  const [paymentDate, setPaymentDate] = useState(todayIsoDate)
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const minor = parseMoneyToMinor(amountInput.trim(), receivable.currency)
    if (minor === null || minor <= 0 || minor > receivable.balance_minor) {
      setError('Enter an amount up to the unpaid receivable balance.')
      return
    }
    if (!accountId) {
      setError('Select a receiving account.')
      return
    }
    setSaving(true)
    try {
      await collectPlatformFinanceReceivable({
        receivableId: receivable.id,
        amountMinor: minor,
        accountId,
        paymentDate,
        partnerId: partnerId || null,
        reference: reference.trim() || null,
      })
      await onSaved()
      toast.success('Receivable collection recorded')
      onClose()
    } catch (err) {
      setError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogContent
      title={`Collect ${receivable.invoice_no}`}
      description={`${receivable.customer_name} · Remaining ${formatMoney(receivable.balance_minor, receivable.currency, { locale: 'en' })}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="collect-rec-form" isLoading={saving}>
            Record collection
          </Button>
        </>
      }
    >
      <form id="collect-rec-form" className="space-y-4" onSubmit={(e) => void submit(e)}>
        {error ? <Alert tone="critical">{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Amount (${receivable.currency})`} required>
            <Input
              inputMode="decimal"
              prefix={getCurrencySymbol(receivable.currency, 'en')}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </Field>
          <Field label="Collection date" required>
            <Input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Received into account" required>
            <Select
              value={accountId}
              options={treasury.map((a) => ({
                value: a.id,
                label: `[${ACCOUNT_SUB_TYPE_LABELS[a.sub_type]}] ${a.name}`,
              }))}
              onChange={(e) => setAccountId(e.target.value)}
            />
          </Field>
          <Field label="Handled by partner">
            <Select
              value={partnerId}
              options={[
                { value: '', label: 'Company' },
                ...partners.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(e) => setPartnerId(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Reference (optional)">
          <Input
            value={reference}
            maxLength={120}
            placeholder="UTR / bank ref"
            onChange={(e) => setReference(e.target.value)}
          />
        </Field>
      </form>
    </DialogContent>
  )
}
