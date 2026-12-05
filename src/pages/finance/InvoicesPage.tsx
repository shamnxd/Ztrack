import {
  CheckCircle2,
  Eye,
  FileText,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { customerDetailPath, rentalDetailPath } from '@/app/routes/paths'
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
import { useCustomerList } from '@/features/customers/queries'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import { sumByCurrency } from '@/features/finance/domain'
import {
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONES,
  INVOICE_TYPE_LABELS,
  computeInvoiceTaxAndTotal,
  suggestNextInvoiceNumber,
} from '@/features/finance/invoices'
import {
  useCreateInvoice,
  useDeleteInvoice,
  useInvoices,
  useUpdateInvoice,
} from '@/features/finance/queries'
import { useRentalList } from '@/features/rentals/queries'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { addDaysInTimeZone, toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useNow } from '@/lib/utils/useNow'
import type {
  CustomerDirectoryEntry,
  InvoiceDocumentType,
  InvoiceRecord,
  InvoiceStatus,
  RentalBoardEntry,
} from '@/types/database'

interface InvoiceFormValues {
  documentType: InvoiceDocumentType
  invoiceNumber: string
  status: InvoiceStatus
  rentalId: string
  customerId: string
  issuedOn: string
  dueOn: string
  subtotal: string
  taxRatePercent: string
  taxLabel: string
  lineSummary: string
  notes: string
}

function emptyInvoiceForm(
  today: string,
  defaultDue: string,
  suggestedNumber: string,
): InvoiceFormValues {
  return {
    documentType: 'tax_invoice',
    invoiceNumber: suggestedNumber,
    status: 'issued',
    rentalId: '',
    customerId: '',
    issuedOn: today,
    dueOn: defaultDue,
    subtotal: '',
    taxRatePercent: '0',
    taxLabel: 'Tax / VAT',
    lineSummary: '',
    notes: '',
  }
}

function invoiceToForm(record: InvoiceRecord): InvoiceFormValues {
  return {
    documentType: record.document_type,
    invoiceNumber: record.invoice_number,
    status: record.status,
    rentalId: record.rental_id ?? '',
    customerId: record.customer_id,
    issuedOn: record.issued_on,
    dueOn: record.due_on ?? '',
    subtotal: minorToDecimalString(record.subtotal_minor, record.currency),
    taxRatePercent: String(record.tax_rate_bps / 100),
    taxLabel: record.tax_label ?? 'Tax / VAT',
    lineSummary: record.line_summary,
    notes: record.notes ?? '',
  }
}

function InvoiceEditorDialog({
  target,
  existingInvoices,
  rentals,
  customers,
  onClose,
}: {
  target: InvoiceRecord | 'new' | null
  existingInvoices: readonly InvoiceRecord[]
  rentals: readonly RentalBoardEntry[]
  customers: readonly CustomerDirectoryEntry[]
  onClose: () => void
}) {
  const organization = useOrganization()
  const toast = useToast()
  const nowMs = useNow()
  const today = useMemo(
    () => toIsoDateInTimeZone(new Date(nowMs), organization.time_zone),
    [nowMs, organization.time_zone],
  )
  const defaultDue = useMemo(
    () =>
      toIsoDateInTimeZone(
        addDaysInTimeZone(new Date(nowMs), organization.time_zone, 14),
        organization.time_zone,
      ),
    [nowMs, organization.time_zone],
  )

  const createInvoice = useCreateInvoice()
  const updateInvoice = useUpdateInvoice()

  const existing = target && target !== 'new' ? target : null
  const currency = existing?.currency ?? organization.default_currency

  const [form, setForm] = useState<InvoiceFormValues>(() =>
    existing
      ? invoiceToForm(existing)
      : emptyInvoiceForm(
          today,
          defaultDue,
          suggestNextInvoiceNumber(existingInvoices, 'tax_invoice'),
        ),
  )
  const [error, setError] = useState<string | null>(null)
  const isSaving = createInvoice.isPending || updateInvoice.isPending

  const parsedSubtotalMinor = parseMoneyToMinor(form.subtotal, currency) ?? 0
  const parsedRateBps = Math.max(
    0,
    Math.round((Number.parseFloat(form.taxRatePercent || '0') || 0) * 100),
  )
  const totals = computeInvoiceTaxAndTotal(parsedSubtotalMinor, parsedRateBps)

  const onTypeChange = (documentType: InvoiceDocumentType) => {
    setForm((prev) => ({
      ...prev,
      documentType,
      invoiceNumber: existing
        ? prev.invoiceNumber
        : suggestNextInvoiceNumber(existingInvoices, documentType),
    }))
  }

  const onRentalChange = (rentalId: string) => {
    const rental = rentals.find((r) => r.id === rentalId)
    if (!rental) {
      setForm((prev) => ({ ...prev, rentalId: '' }))
      return
    }
    setForm((prev) => ({
      ...prev,
      rentalId,
      customerId: rental.customer_id,
      subtotal:
        rental.total_minor > 0
          ? minorToDecimalString(rental.total_minor, rental.currency)
          : prev.subtotal,
      lineSummary:
        prev.lineSummary.trim() ||
        `Rental ${rental.reference} (${rental.vehicle_plate}) — ${rental.customer_name}`,
    }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const invoiceNumber = form.invoiceNumber.trim()
    if (!invoiceNumber) {
      setError('Enter an invoice or credit note number.')
      return
    }
    if (!form.customerId) {
      setError('Select a customer.')
      return
    }
    const lineSummary = form.lineSummary.trim()
    if (!lineSummary) {
      setError('Enter the line-item summary shown on the document.')
      return
    }
    const subtotalMinor = parseMoneyToMinor(form.subtotal, currency)
    if (subtotalMinor === null || subtotalMinor <= 0) {
      setError('Enter a subtotal greater than zero.')
      return
    }
    if (!form.issuedOn) {
      setError('Select an issue date.')
      return
    }
    if (form.dueOn && form.dueOn < form.issuedOn) {
      setError('Due date must be on or after the issue date.')
      return
    }

    const { taxMinor, totalMinor } = computeInvoiceTaxAndTotal(subtotalMinor, parsedRateBps)

    const input = {
      rentalId: form.rentalId || null,
      customerId: form.customerId,
      documentType: form.documentType,
      invoiceNumber,
      status: form.status,
      currency,
      issuedOn: form.issuedOn,
      dueOn: form.dueOn || null,
      subtotalMinor,
      taxRateBps: parsedRateBps,
      taxMinor,
      totalMinor,
      taxLabel: form.taxLabel.trim() || null,
      lineSummary,
      notes: form.notes.trim() || null,
    }

    try {
      if (existing) {
        await updateInvoice.mutateAsync({ invoiceId: existing.id, input })
        toast.success('Document updated', invoiceNumber)
      } else {
        await createInvoice.mutateAsync(input)
        toast.success('Document created', invoiceNumber)
      }
      onClose()
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={existing ? `Edit ${existing.invoice_number}` : 'New invoice or credit note'}
        description="Issue a formal tax invoice or credit note, optionally prefilled from a rental contract."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" form="invoice-form" variant="primary" isLoading={isSaving}>
              {existing ? 'Save document' : 'Create document'}
            </Button>
          </>
        }
      >
        <form id="invoice-form" onSubmit={(e) => void submit(e)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Document type" required>
              <Select
                value={form.documentType}
                options={[
                  { value: 'tax_invoice', label: 'Tax invoice' },
                  { value: 'credit_note', label: 'Credit note' },
                ]}
                onChange={(e) => onTypeChange(e.target.value as InvoiceDocumentType)}
              />
            </Field>
            <Field label="Document #" required>
              <Input
                maxLength={40}
                value={form.invoiceNumber}
                onChange={(e) => setForm((f) => ({ ...f, invoiceNumber: e.target.value }))}
              />
            </Field>
            <Field label="Status" required>
              <Select
                value={form.status}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'issued', label: 'Issued' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'voided', label: 'Voided' },
                ]}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as InvoiceStatus }))
                }
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Prefill from rental (optional)">
              <Select
                value={form.rentalId}
                options={[
                  { value: '', label: 'Standalone document (no contract)' },
                  ...rentals.map((r) => ({
                    value: r.id,
                    label: `${r.reference} — ${r.customer_name} (${r.vehicle_plate})`,
                  })),
                ]}
                onChange={(e) => onRentalChange(e.target.value)}
              />
            </Field>
            <Field label="Customer" required>
              <Select
                value={form.customerId}
                options={[
                  { value: '', label: 'Select customer' },
                  ...customers.map((c) => ({
                    value: c.customer_id,
                    label: c.display_name,
                  })),
                ]}
                onChange={(e) => setForm((f) => ({ ...f, customerId: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Issued on" required>
              <Input
                type="date"
                value={form.issuedOn}
                onChange={(e) => setForm((f) => ({ ...f, issuedOn: e.target.value }))}
              />
            </Field>
            <Field label="Due on">
              <Input
                type="date"
                value={form.dueOn}
                onChange={(e) => setForm((f) => ({ ...f, dueOn: e.target.value }))}
              />
            </Field>
            <Field label={`Subtotal (${currency})`} required>
              <Input
                inputMode="decimal"
                value={form.subtotal}
                onChange={(e) => setForm((f) => ({ ...f, subtotal: e.target.value }))}
                placeholder="0.00"
              />
            </Field>
            <Field label="Tax rate (%)">
              <Input
                inputMode="decimal"
                value={form.taxRatePercent}
                onChange={(e) => setForm((f) => ({ ...f, taxRatePercent: e.target.value }))}
                placeholder="0"
              />
            </Field>
          </div>

          <div className="border-line bg-surface-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs">
            <span className="text-ink-muted">
              {form.taxLabel || 'Tax'}:{' '}
              <strong className="numeric text-ink">
                {formatMoney(totals.taxMinor, currency, { locale: organization.locale })}
              </strong>
            </span>
            <span className="text-ink-muted">
              Document total:{' '}
              <strong className="numeric text-ink text-sm">
                {formatMoney(totals.totalMinor, currency, { locale: organization.locale })}
              </strong>
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tax label">
              <Input
                maxLength={60}
                value={form.taxLabel}
                onChange={(e) => setForm((f) => ({ ...f, taxLabel: e.target.value }))}
                placeholder="GST / VAT / Sales Tax"
              />
            </Field>
            <Field label="Line summary" required className="sm:col-span-2">
              <Input
                maxLength={500}
                value={form.lineSummary}
                onChange={(e) => setForm((f) => ({ ...f, lineSummary: e.target.value }))}
                placeholder="Vehicle hire charges & ancillary items"
              />
            </Field>
          </div>

          <Field label="Payment & tax notes">
            <Textarea
              rows={2}
              maxLength={1000}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Bank transfer instructions, tax IDs, or credit reason"
            />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function InvoicePreviewDialog({
  invoice,
  customerName,
  rentalRef,
  onClose,
}: {
  invoice: InvoiceRecord | null
  customerName: string
  rentalRef: string | null
  onClose: () => void
}) {
  const organization = useOrganization()
  if (!invoice) return null

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={`${INVOICE_TYPE_LABELS[invoice.document_type]} ${invoice.invoice_number}`}
        description={organization.name}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="primary" onClick={() => window.print()}>
              <Printer className="size-4" aria-hidden="true" />
              Print / Save PDF
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="border-line flex items-start justify-between border-b pb-3">
            <div>
              <p className="text-ink-subtle text-xs">Billed to</p>
              <p className="text-ink font-semibold">{customerName}</p>
              {rentalRef ? <p className="text-ink-subtle text-xs">Contract {rentalRef}</p> : null}
            </div>
            <div className="text-end text-xs">
              <Badge tone={INVOICE_STATUS_TONES[invoice.status]}>
                {INVOICE_STATUS_LABELS[invoice.status]}
              </Badge>
              <p className="text-ink-subtle mt-1">
                Issued{' '}
                {formatDate(
                  parseIsoDate(invoice.issued_on, organization.time_zone) ??
                    new Date(invoice.issued_on),
                  {
                    locale: organization.locale,
                    timeZone: organization.time_zone,
                  },
                )}
              </p>
              {invoice.due_on ? (
                <p className="text-ink-subtle">
                  Due{' '}
                  {formatDate(
                    parseIsoDate(invoice.due_on, organization.time_zone) ??
                      new Date(invoice.due_on),
                    {
                      locale: organization.locale,
                      timeZone: organization.time_zone,
                    },
                  )}
                </p>
              ) : null}
            </div>
          </div>

          <div className="border-line rounded-lg border p-3">
            <p className="text-ink-subtle text-xs">Description</p>
            <p className="text-ink mt-1">{invoice.line_summary}</p>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-ink-subtle">Subtotal</span>
              <span className="numeric font-medium">
                {formatMoney(invoice.subtotal_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-subtle">
                {invoice.tax_label || 'Tax'} ({(invoice.tax_rate_bps / 100).toFixed(2)}%)
              </span>
              <span className="numeric font-medium">
                {formatMoney(invoice.tax_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
            <div className="border-line flex justify-between border-t pt-2 text-sm font-semibold">
              <span>Total</span>
              <span className="numeric">
                {formatMoney(invoice.total_minor, invoice.currency, {
                  locale: organization.locale,
                })}
              </span>
            </div>
          </div>

          {invoice.notes ? (
            <p className="text-ink-subtle border-line border-t pt-3 text-xs">{invoice.notes}</p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function InvoicesPage() {
  const organization = useOrganization()
  const toast = useToast()
  const canCreate = usePermission('invoices.create')
  const canUpdate = usePermission('invoices.update')
  const canDelete = usePermission('invoices.delete')

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'' | InvoiceDocumentType>('')
  const [statusFilter, setStatusFilter] = useState<'' | InvoiceStatus>('')
  const [editing, setEditing] = useState<InvoiceRecord | 'new' | null>(null)
  const [previewing, setPreviewing] = useState<InvoiceRecord | null>(null)
  const [deleting, setDeleting] = useState<InvoiceRecord | null>(null)

  const invoicesQuery = useInvoices()
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const customersQuery = useCustomerList({ pageSize: 100, sort: 'name' })
  const updateInvoice = useUpdateInvoice()
  const deleteInvoice = useDeleteInvoice()

  const invoices = useMemo(() => invoicesQuery.data ?? [], [invoicesQuery.data])
  const rentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])
  const customers = useMemo(() => customersQuery.data?.rows ?? [], [customersQuery.data])

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.customer_id, c])), [customers])
  const rentalMap = useMemo(() => new Map(rentals.map((r) => [r.id, r])), [rentals])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const activeTax = invoices.filter(
      (i) => i.document_type === 'tax_invoice' && i.status !== 'voided',
    )
    const issuedOpen = activeTax.filter((i) => i.status === 'issued')
    const paidInvoices = activeTax.filter((i) => i.status === 'paid')
    const credits = invoices.filter(
      (i) => i.document_type === 'credit_note' && i.status !== 'voided',
    )
    return {
      totalBilled: sumByCurrency(activeTax, (i) => i.total_minor),
      openReceivable: sumByCurrency(issuedOpen, (i) => i.total_minor),
      paidTotal: sumByCurrency(paidInvoices, (i) => i.total_minor),
      creditTotal: sumByCurrency(credits, (i) => i.total_minor),
      openCount: issuedOpen.length,
    }
  }, [invoices])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return invoices.filter((inv) => {
      if (typeFilter && inv.document_type !== typeFilter) return false
      if (statusFilter && inv.status !== statusFilter) return false
      if (!needle) return true
      const customer = customerMap.get(inv.customer_id)
      const rental = inv.rental_id ? rentalMap.get(inv.rental_id) : undefined
      return (
        inv.invoice_number.toLowerCase().includes(needle) ||
        inv.line_summary.toLowerCase().includes(needle) ||
        (customer?.display_name ?? '').toLowerCase().includes(needle) ||
        (rental?.reference ?? '').toLowerCase().includes(needle)
      )
    })
  }, [invoices, search, typeFilter, statusFilter, customerMap, rentalMap])

  const quickStatus = async (inv: InvoiceRecord, status: InvoiceStatus) => {
    try {
      await updateInvoice.mutateAsync({
        invoiceId: inv.id,
        input: {
          rentalId: inv.rental_id,
          customerId: inv.customer_id,
          documentType: inv.document_type,
          invoiceNumber: inv.invoice_number,
          status,
          currency: inv.currency,
          issuedOn: inv.issued_on,
          dueOn: inv.due_on,
          subtotalMinor: inv.subtotal_minor,
          taxRateBps: inv.tax_rate_bps,
          taxMinor: inv.tax_minor,
          totalMinor: inv.total_minor,
          taxLabel: inv.tax_label,
          lineSummary: inv.line_summary,
          notes: inv.notes,
        },
      })
      toast.success(
        'Document updated',
        `${inv.invoice_number} marked ${INVOICE_STATUS_LABELS[status].toLowerCase()}.`,
      )
    } catch (cause) {
      toast.error('Could not update status', toErrorMessage(cause))
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteInvoice.mutateAsync(deleting.id)
      toast.success('Document deleted', deleting.invoice_number)
      setDeleting(null)
    } catch (cause) {
      toast.error('Could not delete document', toErrorMessage(cause))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices & credit notes"
        description="Issue numbered tax invoices and credit notes with tax breakdown and printable customer summaries."
        actions={
          canCreate ? (
            <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
              <Plus className="size-4" aria-hidden="true" />
              New invoice
            </Button>
          ) : undefined
        }
      />

      <KpiStrip
        isLoading={invoicesQuery.isLoading}
        items={[
          {
            label: 'Total invoiced',
            value: formatMultiCurrency(kpis.totalBilled),
            hint: 'Active tax invoices (incl. tax)',
            icon: FileText,
            tone: 'brand',
          },
          {
            label: 'Awaiting payment',
            value: formatMultiCurrency(kpis.openReceivable),
            hint: `${kpis.openCount} issued invoices open`,
            icon: Send,
            tone: kpis.openCount > 0 ? 'caution' : 'default',
          },
          {
            label: 'Paid invoices',
            value: formatMultiCurrency(kpis.paidTotal),
            hint: 'Settled invoice volume',
            icon: CheckCircle2,
            tone: 'positive',
          },
          {
            label: 'Credit notes',
            value: formatMultiCurrency(kpis.creditTotal),
            hint: 'Refunds & adjustments issued',
            icon: FileText,
          },
        ]}
      />

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search
              className="text-ink-subtle pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <Input
              className="ps-9"
              placeholder="Search invoice #, customer, contract #, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            className="w-40"
            value={typeFilter}
            options={[
              { value: '', label: 'All types' },
              { value: 'tax_invoice', label: 'Tax invoices' },
              { value: 'credit_note', label: 'Credit notes' },
            ]}
            onChange={(e) => setTypeFilter(e.target.value as '' | InvoiceDocumentType)}
          />
          <Select
            className="w-40"
            value={statusFilter}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'issued', label: 'Issued' },
              { value: 'paid', label: 'Paid' },
              { value: 'voided', label: 'Voided' },
            ]}
            onChange={(e) => setStatusFilter(e.target.value as '' | InvoiceStatus)}
          />
        </CardBody>
      </Card>

      {invoicesQuery.isLoading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : invoicesQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={invoicesQuery.error}
              title="Invoices could not be loaded"
              onRetry={() => void invoicesQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={FileText}
              title={
                invoices.length === 0
                  ? 'No invoices or credit notes yet'
                  : 'No documents match these filters'
              }
              description={
                invoices.length === 0
                  ? 'Generate your first numbered tax invoice directly from a rental contract or customer.'
                  : 'Clear the search or status filter to view other documents.'
              }
              action={
                invoices.length === 0 && canCreate ? (
                  <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                    Create first invoice
                  </Button>
                ) : undefined
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Document #
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Customer & contract
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Summary
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Total (incl. tax)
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
                {filtered.map((inv) => {
                  const customer = customerMap.get(inv.customer_id)
                  const rental = inv.rental_id ? rentalMap.get(inv.rental_id) : undefined
                  return (
                    <tr key={inv.id} className="hover:bg-surface-muted/50">
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{inv.invoice_number}</p>
                        <p className="text-ink-subtle text-xs">
                          {INVOICE_TYPE_LABELS[inv.document_type]} ·{' '}
                          {formatDate(
                            parseIsoDate(inv.issued_on, organization.time_zone) ??
                              new Date(inv.issued_on),
                            {
                              locale: organization.locale,
                              timeZone: organization.time_zone,
                            },
                          )}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Link
                          to={customerDetailPath(inv.customer_id)}
                          className="text-ink hover:text-brand-700 font-medium underline-offset-2 hover:underline"
                        >
                          {customer?.display_name ?? 'Customer'}
                        </Link>
                        {rental ? (
                          <p className="text-xs">
                            <Link
                              to={rentalDetailPath(rental.id)}
                              className="text-ink-subtle hover:underline"
                            >
                              {rental.reference}
                            </Link>
                          </p>
                        ) : null}
                      </td>
                      <td className="text-ink-muted max-w-[18rem] truncate px-4 py-2.5">
                        {inv.line_summary}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p className="text-ink font-medium">
                          {formatMoney(inv.total_minor, inv.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        {inv.tax_minor > 0 ? (
                          <p className="text-ink-subtle text-2xs">
                            Tax{' '}
                            {formatMoney(inv.tax_minor, inv.currency, {
                              locale: organization.locale,
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={INVOICE_STATUS_TONES[inv.status]}>
                          {INVOICE_STATUS_LABELS[inv.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Preview ${inv.invoice_number}`}
                            onClick={() => setPreviewing(inv)}
                          >
                            <Eye className="size-3.5" aria-hidden="true" />
                          </Button>
                          {canUpdate && inv.status === 'draft' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickStatus(inv, 'issued')}
                            >
                              Issue
                            </Button>
                          ) : null}
                          {canUpdate && inv.status === 'issued' ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void quickStatus(inv, 'paid')}
                            >
                              Mark paid
                            </Button>
                          ) : null}
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${inv.invoice_number}`}
                              onClick={() => setEditing(inv)}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          {canDelete ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${inv.invoice_number}`}
                              onClick={() => setDeleting(inv)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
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

      {editing !== null ? (
        <InvoiceEditorDialog
          key={editing === 'new' ? 'new' : editing.id}
          target={editing}
          existingInvoices={invoices}
          rentals={rentals}
          customers={customers}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <InvoicePreviewDialog
        invoice={previewing}
        customerName={
          previewing ? (customerMap.get(previewing.customer_id)?.display_name ?? 'Customer') : ''
        }
        rentalRef={
          previewing && previewing.rental_id
            ? (rentalMap.get(previewing.rental_id)?.reference ?? null)
            : null
        }
        onClose={() => setPreviewing(null)}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete invoice or credit note"
        description={
          deleting
            ? `Permanently delete ${deleting.invoice_number}? Consider marking it Voided instead if it was already sent to a customer.`
            : ''
        }
        confirmLabel="Delete document"
        tone="danger"
        isPending={deleteInvoice.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
