import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  CalendarClock,
  CheckCircle2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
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
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { useDrivers } from '@/features/drivers/queries'
import { VendorPicker } from '@/features/expenses/components/VendorPicker'
import {
  useExpenseCategories,
  useExpenseVendors,
  useVehicleOptions,
} from '@/features/expenses/queries'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_VALUES } from '@/features/expenses/schemas'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  AP_STATUS_LABELS,
  AP_STATUS_TONES,
  apBillDueTiming,
  sumByCurrency,
} from '@/features/finance/domain'
import {
  useApBillPayments,
  useApBills,
  useCreateApBill,
  useDeleteApBill,
  useRecordApBillPayment,
  useUpdateApBill,
  useVoidApBill,
  useVoidApBillPayment,
} from '@/features/finance/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type { ApBill, ApBillStatus, PaymentMethod } from '@/types/database'

interface BillFormValues {
  vendorId: string
  payeeName: string
  billNumber: string
  description: string
  categoryId: string
  vehicleId: string
  driverId: string
  issuedOn: string
  dueOn: string
  total: string
  notes: string
}

function emptyBillForm(today: string): BillFormValues {
  return {
    vendorId: '',
    payeeName: '',
    billNumber: '',
    description: '',
    categoryId: '',
    vehicleId: '',
    driverId: '',
    issuedOn: today,
    dueOn: today,
    total: '',
    notes: '',
  }
}

function billToForm(bill: ApBill, currency: string): BillFormValues {
  return {
    vendorId: bill.vendor_id ?? '',
    payeeName: bill.payee_name,
    billNumber: bill.bill_number ?? '',
    description: bill.description,
    categoryId: bill.category_id ?? '',
    vehicleId: bill.vehicle_id ?? '',
    driverId: bill.driver_id ?? '',
    issuedOn: bill.issued_on,
    dueOn: bill.due_on,
    total: minorToDecimalString(bill.total_minor, currency),
    notes: bill.notes ?? '',
  }
}

function ApBillDialog({
  bill,
  today,
  onClose,
}: {
  bill: ApBill | 'new' | null
  today: string
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const canCreateVendor = usePermission('expenseVendors.manage')
  const createBill = useCreateApBill()
  const updateBill = useUpdateApBill()

  const vendorsQuery = useExpenseVendors()
  const categoriesQuery = useExpenseCategories()
  const vehiclesQuery = useVehicleOptions(bill !== null)
  const driversQuery = useDrivers()

  const existing = bill !== 'new' && bill !== null ? bill : null
  const currency = existing?.currency ?? organization.default_currency
  const [form, setForm] = useState<BillFormValues>(() =>
    existing ? billToForm(existing, currency) : emptyBillForm(today),
  )
  const [error, setError] = useState<string | null>(null)

  const vendors = vendorsQuery.data ?? []
  const categories = categoriesQuery.data ?? []
  const vehicles = vehiclesQuery.data ?? []
  const drivers = driversQuery.data ?? []
  const currentVendor = existing?.vendor_id
    ? (vendors.find((v) => v.id === existing.vendor_id) ?? null)
    : null
  const isSaving = createBill.isPending || updateBill.isPending

  const onVendorChange = (vendorId: string) => {
    const matched = vendors.find((v) => v.id === vendorId)
    setForm((prev) => ({
      ...prev,
      vendorId,
      payeeName: matched ? matched.name : prev.payeeName,
    }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const payeeName = form.payeeName.trim()
    const description = form.description.trim()
    if (!payeeName) {
      setError('Enter the payee or supplier name.')
      return
    }
    if (!description) {
      setError('Describe what this payable bill is for.')
      return
    }
    if (!form.issuedOn || !form.dueOn || form.dueOn < form.issuedOn) {
      setError('Due date must be on or after the bill issue date.')
      return
    }
    const totalMinor = parseMoneyToMinor(form.total, currency)
    if (totalMinor === null || totalMinor <= 0) {
      setError('Enter a bill total greater than zero.')
      return
    }
    if (existing && totalMinor < existing.amount_paid_minor) {
      setError('Bill total cannot be lower than payments already recorded.')
      return
    }

    const input = {
      vendorId: form.vendorId || null,
      driverId: form.driverId || null,
      vehicleId: form.vehicleId || null,
      categoryId: form.categoryId || null,
      payeeName,
      billNumber: form.billNumber.trim() || null,
      description,
      currency,
      issuedOn: form.issuedOn,
      dueOn: form.dueOn,
      totalMinor,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateBill.mutateAsync({ billId: existing.id, input })
        toast.success('Bill updated', `${payeeName} bill saved.`)
      } else {
        await createBill.mutateAsync(input)
        toast.success('Payable bill added', `${payeeName} added to Accounts Payable.`)
      }
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={bill !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing ? 'Edit payable bill' : 'New payable bill'}
        description="Track unpaid workshop, supplier, insurance, or chauffeur bills and their due dates."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="ap-bill-form" variant="primary" isLoading={isSaving}>
              {existing ? 'Save bill' : 'Add bill'}
            </Button>
          </>
        }
      >
        <form id="ap-bill-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vendor (optional)">
              <VendorPicker
                value={form.vendorId}
                onChange={onVendorChange}
                canCreate={canCreateVendor}
                currentVendor={currentVendor}
              />
            </Field>
            <Field label="Payee name" required>
              <Input
                maxLength={160}
                value={form.payeeName}
                onChange={(e) => setForm((f) => ({ ...f, payeeName: e.target.value }))}
                placeholder="Workshop, insurer, or driver name"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Bill / Invoice #">
              <Input
                maxLength={80}
                value={form.billNumber}
                onChange={(e) => setForm((f) => ({ ...f, billNumber: e.target.value }))}
                placeholder="INV-2026-041"
              />
            </Field>
            <Field label="Bill date" required>
              <Input
                type="date"
                value={form.issuedOn}
                onChange={(e) => setForm((f) => ({ ...f, issuedOn: e.target.value }))}
              />
            </Field>
            <Field label="Due date" required>
              <Input
                type="date"
                value={form.dueOn}
                onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Bill total (${currency})`} required>
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={form.total}
                onChange={(e) => setForm((f) => ({ ...f, total: e.target.value }))}
              />
            </Field>
            <Field label="Category">
              <Select
                value={form.categoryId}
                options={[
                  { value: '', label: 'Uncategorized' },
                  ...categories.map((c) => ({ value: c.id, label: c.name })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
              />
            </Field>
          </div>

          <Field label="Description" required>
            <Input
              maxLength={500}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="e.g. Brake replacement & periodic servicing"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Linked vehicle (optional)">
              <Select
                value={form.vehicleId}
                options={[
                  { value: '', label: 'None' },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: `${v.registration_plate} · ${v.make} ${v.model}`,
                  })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, vehicleId: e.target.value }))}
              />
            </Field>
            <Field label="Linked driver (optional)">
              <Select
                value={form.driverId}
                options={[
                  { value: '', label: 'None' },
                  ...drivers.map((d) => ({ value: d.id, label: d.full_name })),
                ]}
                onChange={(e) =>
                  setForm((f) => {
                    const matched = drivers.find((d) => d.id === e.target.value)
                    return {
                      ...f,
                      driverId: e.target.value,
                      payeeName: !f.payeeName && matched ? matched.full_name : f.payeeName,
                    }
                  })
                }
              />
            </Field>
          </div>

          <Field label="Notes">
            <Textarea
              rows={2}
              maxLength={2000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ApBillPaymentsDialog({
  bill,
  today,
  canUpdate,
  onClose,
}: {
  bill: ApBill
  today: string
  canUpdate: boolean
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const paymentsQuery = useApBillPayments(bill.id)
  const recordPayment = useRecordApBillPayment()
  const voidPayment = useVoidApBillPayment(bill.id)

  const [amount, setAmount] = useState(() =>
    bill.balance_due_minor > 0 ? minorToDecimalString(bill.balance_due_minor, bill.currency) : '',
  )
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const payments = paymentsQuery.data ?? []
  const canPay = canUpdate && bill.status !== 'voided' && bill.balance_due_minor > 0

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const minor = parseMoneyToMinor(amount, bill.currency)
    if (minor === null || minor <= 0) {
      setError('Enter a payment amount above zero.')
      return
    }
    if (minor > bill.balance_due_minor) {
      setError(
        `Amount exceeds remaining balance (${formatMoney(bill.balance_due_minor, bill.currency, {
          locale: organization.locale,
        })}).`,
      )
      return
    }

    try {
      await recordPayment.mutateAsync({
        billId: bill.id,
        amountMinor: minor,
        currency: bill.currency,
        paidOn,
        method,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      })
      toast.success('Payment recorded', `Paid ${bill.payee_name}.`)
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={`Payable · ${bill.payee_name}`}
        description={`${bill.bill_number ? `${bill.bill_number} · ` : ''}${bill.description}`}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {canPay ? (
              <Button
                type="submit"
                form="ap-payment-form"
                variant="primary"
                isLoading={recordPayment.isPending}
              >
                Record payout
              </Button>
            ) : null}
          </>
        }
      >
        <div className="space-y-4">
          <div className="bg-surface-muted border-line grid grid-cols-3 gap-3 rounded-md border px-3.5 py-2.5 text-[0.8125rem]">
            <div>
              <p className="text-ink-subtle text-[0.75rem]">Total bill</p>
              <p className="numeric font-semibold">
                {formatMoney(bill.total_minor, bill.currency, { locale: organization.locale })}
              </p>
            </div>
            <div>
              <p className="text-ink-subtle text-[0.75rem]">Paid</p>
              <p className="numeric text-positive-700 font-semibold">
                {formatMoney(bill.amount_paid_minor, bill.currency, {
                  locale: organization.locale,
                })}
              </p>
            </div>
            <div>
              <p className="text-ink-subtle text-[0.75rem]">Remaining balance</p>
              <p className="numeric text-critical-600 font-semibold">
                {formatMoney(bill.balance_due_minor, bill.currency, {
                  locale: organization.locale,
                })}
              </p>
            </div>
          </div>

          {canPay ? (
            <form id="ap-payment-form" onSubmit={(e) => void submit(e)} className="space-y-3">
              {error ? <Alert tone="critical">{error}</Alert> : null}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={`Amount (${bill.currency})`} required>
                  <Input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
                <Field label="Paid on" required>
                  <Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
                <Field label="Method" required>
                  <Select
                    value={method}
                    options={PAYMENT_METHOD_VALUES.map((m) => ({
                      value: m,
                      label: PAYMENT_METHOD_LABELS[m],
                    }))}
                    onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Reference / UTR">
                  <Input
                    maxLength={96}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </Field>
                <Field label="Notes">
                  <Input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
              </div>
            </form>
          ) : null}

          <div className="space-y-2">
            <p className="text-ink text-[0.75rem] font-semibold">Payment history</p>
            {paymentsQuery.isLoading ? (
              <SkeletonTable rows={2} columns={4} />
            ) : payments.length === 0 ? (
              <p className="text-ink-subtle text-[0.75rem]">
                No payouts recorded on this bill yet.
              </p>
            ) : (
              <ul className="divide-line border-line divide-y rounded-md border">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[0.75rem]"
                  >
                    <div>
                      <span className="numeric font-medium">
                        {formatMoney(payment.amount_minor, payment.currency, {
                          locale: organization.locale,
                        })}
                      </span>{' '}
                      · {PAYMENT_METHOD_LABELS[payment.method]}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                      <p className="text-ink-subtle">
                        {formatDate(new Date(`${payment.paid_on}T00:00:00Z`), {
                          locale: organization.locale,
                          timeZone: 'UTC',
                        })}
                      </p>
                    </div>
                    {payment.voided_at ? (
                      <Badge tone="neutral">Voided</Badge>
                    ) : canUpdate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void voidPayment
                            .mutateAsync(payment.id)
                            .then(() => toast.success('Payment voided'))
                        }
                      >
                        Void
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function PayablesPage() {
  const organization = useOrganization()
  const toast = useToast()
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const today = useMemo(
    () => toIsoDateInTimeZone(now, organization.time_zone),
    [now, organization.time_zone],
  )

  const canCreate = usePermission('payables.create')
  const canUpdate = usePermission('payables.update')
  const canDelete = usePermission('payables.delete')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'open' | 'overdue' | 'all' | ApBillStatus>(
    'open',
  )
  const [editing, setEditing] = useState<ApBill | 'new' | null>(null)
  const [payingBill, setPayingBill] = useState<ApBill | null>(null)
  const [voidTarget, setVoidTarget] = useState<ApBill | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ApBill | null>(null)

  const billsQuery = useApBills()
  const voidBill = useVoidApBill()
  const deleteBill = useDeleteApBill()

  const bills = useMemo(() => billsQuery.data ?? [], [billsQuery.data])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const open = bills.filter((b) => b.status === 'unpaid' || b.status === 'partially_paid')
    const overdue = open.filter((b) => apBillDueTiming(b, organization.time_zone, now).isOverdue)
    const dueSoon = open.filter((b) => apBillDueTiming(b, organization.time_zone, now).isDueSoon)
    const settled = bills.filter((b) => b.status === 'paid')

    return {
      openTotal: sumByCurrency(open, (b) => b.balance_due_minor),
      overdueTotal: sumByCurrency(overdue, (b) => b.balance_due_minor),
      dueSoonTotal: sumByCurrency(dueSoon, (b) => b.balance_due_minor),
      paidTotal: sumByCurrency(settled, (b) => b.amount_paid_minor),
      openCount: open.length,
      overdueCount: overdue.length,
    }
  }, [bills, organization.time_zone, now])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return bills.filter((bill) => {
      const timing = apBillDueTiming(bill, organization.time_zone, now)
      if (statusFilter === 'open') {
        if (bill.status !== 'unpaid' && bill.status !== 'partially_paid') return false
      } else if (statusFilter === 'overdue') {
        if (!timing.isOverdue) return false
      } else if (statusFilter !== 'all' && bill.status !== statusFilter) {
        return false
      }
      if (!needle) return true
      return (
        bill.payee_name.toLowerCase().includes(needle) ||
        (bill.bill_number ?? '').toLowerCase().includes(needle) ||
        bill.description.toLowerCase().includes(needle)
      )
    })
  }, [bills, search, statusFilter, organization.time_zone, now])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts payable"
        description={`Unpaid workshop, vendor, and driver bills with due dates for ${organization.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={paths.financing}
              className="border-line bg-surface hover:bg-surface-muted inline-flex items-center rounded-md border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors"
            >
              Lender installments
            </Link>
            {canCreate ? (
              <Button variant="primary" leadingIcon={<Plus />} onClick={() => setEditing('new')}>
                New payable bill
              </Button>
            ) : null}
          </div>
        }
      />

      <KpiStrip
        isLoading={billsQuery.isLoading}
        items={[
          {
            label: 'Open payables',
            value: formatMultiCurrency(kpis.openTotal),
            hint: `${kpis.openCount} unpaid or partial ${kpis.openCount === 1 ? 'bill' : 'bills'}`,
            icon: ArrowUpRight,
          },
          {
            label: 'Overdue bills',
            value: formatMultiCurrency(kpis.overdueTotal),
            hint: `${kpis.overdueCount} past due date`,
            tone: kpis.overdueCount > 0 ? 'critical' : 'default',
            icon: AlertTriangle,
          },
          {
            label: 'Due within 7 days',
            value: formatMultiCurrency(kpis.dueSoonTotal),
            tone: kpis.dueSoonTotal.size > 0 ? 'caution' : 'default',
            icon: CalendarClock,
          },
          {
            label: 'Paid bills total',
            value: formatMultiCurrency(kpis.paidTotal),
            tone: 'positive',
            icon: CheckCircle2,
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search payables"
            placeholder="Payee, bill #, or description…"
            className="ps-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-52">
          <Select
            aria-label="Filter payable bills"
            value={statusFilter}
            options={[
              { value: 'open', label: 'Open (Unpaid & partial)' },
              { value: 'overdue', label: 'Overdue only' },
              { value: 'paid', label: 'Paid' },
              { value: 'voided', label: 'Voided' },
              { value: 'all', label: 'All bills' },
            ]}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'open' | 'overdue' | 'all' | ApBillStatus)
            }
          />
        </div>
      </div>

      {billsQuery.isLoading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : billsQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={billsQuery.error}
              title="Accounts payable could not be loaded"
              onRetry={() => void billsQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Wallet}
              title={
                bills.length === 0 ? 'No payable bills recorded' : 'No bills match this filter'
              }
              description={
                bills.length === 0
                  ? 'Add workshop, parts, insurance, or driver payout bills to track due dates and partial payments.'
                  : 'Switch the filter above to see paid or other bills.'
              }
              action={
                bills.length === 0 && canCreate ? (
                  <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                    Add first payable bill
                  </Button>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[54rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Payee & bill
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Description
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Due date
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Total / Paid
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Balance due
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {filtered.map((bill) => {
                  const timing = apBillDueTiming(bill, organization.time_zone, now)

                  return (
                    <tr key={bill.id} className="hover:bg-surface-muted/50">
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{bill.payee_name}</p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          {bill.bill_number ? (
                            <span className="identifier">{bill.bill_number} · </span>
                          ) : null}
                          Issued{' '}
                          {formatDate(new Date(`${bill.issued_on}T00:00:00Z`), {
                            locale: organization.locale,
                            timeZone: 'UTC',
                          })}
                        </p>
                      </td>
                      <td className="text-ink-muted max-w-[18rem] px-4 py-2.5">
                        <span className="line-clamp-2">{bill.description}</span>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <p className="text-ink">
                          {formatDate(new Date(`${bill.due_on}T00:00:00Z`), {
                            locale: organization.locale,
                            timeZone: 'UTC',
                          })}
                        </p>
                        <Badge tone={timing.tone}>{timing.label}</Badge>
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p>
                          {formatMoney(bill.total_minor, bill.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          Paid{' '}
                          {formatMoney(bill.amount_paid_minor, bill.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                      </td>
                      <td className="numeric px-4 py-2.5 text-end font-semibold">
                        <span
                          className={
                            bill.balance_due_minor > 0 && bill.status !== 'voided'
                              ? 'text-critical-600'
                              : 'text-ink-subtle'
                          }
                        >
                          {formatMoney(
                            bill.status === 'voided' ? 0 : bill.balance_due_minor,
                            bill.currency,
                            { locale: organization.locale },
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={AP_STATUS_TONES[bill.status]}>
                          {AP_STATUS_LABELS[bill.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant={
                              bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                                ? 'secondary'
                                : 'ghost'
                            }
                            onClick={() => setPayingBill(bill)}
                          >
                            {bill.status !== 'paid' && bill.status !== 'voided' && canUpdate
                              ? 'Pay'
                              : 'History'}
                          </Button>
                          {canUpdate && bill.status !== 'voided' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${bill.payee_name} bill`}
                              onClick={() => setEditing(bill)}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canUpdate && bill.status !== 'voided' && bill.amount_paid_minor === 0 ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Void ${bill.payee_name} bill`}
                              onClick={() => setVoidTarget(bill)}
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${bill.payee_name} bill`}
                              onClick={() => setDeleteTarget(bill)}
                            >
                              <Trash2 className="text-critical-600 size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ApBillDialog
        key={editing === null ? 'closed' : editing === 'new' ? 'new' : editing.id}
        bill={editing}
        today={today}
        onClose={() => setEditing(null)}
      />

      {payingBill ? (
        <ApBillPaymentsDialog
          key={payingBill.id}
          bill={bills.find((b) => b.id === payingBill.id) ?? payingBill}
          today={today}
          canUpdate={canUpdate}
          onClose={() => setPayingBill(null)}
        />
      ) : null}

      <ConfirmDialog
        open={voidTarget !== null}
        onOpenChange={(open) => !open && setVoidTarget(null)}
        title="Void this payable bill?"
        description="Voided bills stop counting toward Accounts Payable totals while staying in history."
        confirmLabel="Void bill"
        tone="danger"
        isPending={voidBill.isPending}
        onConfirm={() => {
          if (!voidTarget) return
          void voidBill
            .mutateAsync({ billId: voidTarget.id, reason: 'Voided from Accounts Payable.' })
            .then(() => {
              toast.success('Bill voided')
              setVoidTarget(null)
            })
            .catch((cause) => toast.error('Could not void bill', toErrorMessage(cause)))
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this payable bill?"
        description="Permanently deletes this bill and any payment records on it."
        confirmLabel="Delete bill"
        tone="danger"
        isPending={deleteBill.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          void deleteBill
            .mutateAsync(deleteTarget.id)
            .then(() => {
              toast.success('Bill deleted')
              setDeleteTarget(null)
            })
            .catch((cause) => toast.error('Could not delete bill', toErrorMessage(cause)))
        }}
      />
    </div>
  )
}
