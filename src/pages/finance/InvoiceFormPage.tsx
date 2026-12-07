import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import { useResolvedInvoiceTemplatePrefs } from '@/features/finance/invoice-presets'
import {
  INVOICE_TYPE_LABELS,
  type InvoiceNumberOptions,
  computeInvoiceTaxAndTotal,
  suggestNextInvoiceNumber,
} from '@/features/finance/invoices'
import {
  useCreateInvoice,
  useInvoice,
  useInvoices,
  useUpdateInvoice,
} from '@/features/finance/queries'
import { addCharge, fetchRental, removeCharge } from '@/features/rentals/api'
import { invalidateRentals, useRental, useRentalList } from '@/features/rentals/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { addDaysInTimeZone, toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { formatMoney, minorToDecimalString, parseMoneyToMinor } from '@/lib/money/money'
import {
  computeTaxBreakdown,
  isAgencyTaxEnabled,
  resolveDefaultTaxLabel,
  shouldSplitIndiaGst,
} from '@/lib/money/tax'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  CustomerDirectoryEntry,
  InvoiceDocumentType,
  InvoiceRecord,
  InvoiceStatus,
  OrganizationSettings,
  Rental,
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
  settings: OrganizationSettings | null,
  countryCode: string | null,
): InvoiceFormValues {
  const taxEnabled = isAgencyTaxEnabled(settings)
  return {
    documentType: 'tax_invoice',
    invoiceNumber: suggestedNumber,
    status: 'issued',
    rentalId: '',
    customerId: '',
    issuedOn: today,
    dueOn: defaultDue,
    subtotal: '',
    taxRatePercent: taxEnabled && settings ? String(settings.tax_rate_bps / 100) : '0',
    taxLabel: resolveDefaultTaxLabel(countryCode, settings?.tax_label),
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

function InvoiceFormBody({
  existing,
  existingInvoices,
  numberingOptions,
  rentals,
  customers,
  settings,
  initialRental,
  initialRentalId,
  initialCustomerId,
}: {
  existing: InvoiceRecord | null
  existingInvoices: readonly InvoiceRecord[]
  numberingOptions: InvoiceNumberOptions
  rentals: readonly RentalBoardEntry[]
  customers: readonly CustomerDirectoryEntry[]
  settings: OrganizationSettings | null
  initialRental: Rental | null
  initialRentalId?: string
  initialCustomerId?: string
}) {
  const organization = useOrganization()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const canUpdateRental = usePermission('rentals.update')

  const createInvoice = useCreateInvoice()
  const updateInvoice = useUpdateInvoice()

  const [form, setForm] = useState<InvoiceFormValues>(() => {
    if (existing) return invoiceToForm(existing)
    const now = new Date()
    const today = toIsoDateInTimeZone(now, organization.time_zone)
    const defaultDue = toIsoDateInTimeZone(
      addDaysInTimeZone(now, organization.time_zone, 14),
      organization.time_zone,
    )
    const base = emptyInvoiceForm(
      today,
      defaultDue,
      suggestNextInvoiceNumber(existingInvoices, 'tax_invoice', numberingOptions),
      settings,
      organization.country_code,
    )
    if (initialRentalId) {
      const matched = rentals.find((r) => r.id === initialRentalId)
      if (matched) {
        const useTax = Boolean(
          initialRental && isAgencyTaxEnabled(settings) && initialRental.tax_rate_bps > 0,
        )
        const netMinor = initialRental
          ? initialRental.subtotal_minor + initialRental.extras_minor - initialRental.discount_minor
          : matched.total_minor
        return {
          ...base,
          rentalId: matched.id,
          customerId: matched.customer_id,
          taxRatePercent:
            useTax && initialRental
              ? String(initialRental.tax_rate_bps / 100)
              : base.taxRatePercent,
          taxLabel:
            useTax && initialRental
              ? resolveDefaultTaxLabel(
                  organization.country_code,
                  initialRental.tax_label ?? settings?.tax_label,
                )
              : base.taxLabel,
          subtotal: netMinor > 0 ? minorToDecimalString(netMinor, matched.currency) : '',
          lineSummary: `Rental ${matched.reference} (${matched.vehicle_plate}) — ${matched.customer_name}`,
        }
      }
    }
    return {
      ...base,
      rentalId: initialRentalId ?? '',
      customerId: initialCustomerId ?? '',
    }
  })
  const [applyCreditToRental, setApplyCreditToRental] = useState<boolean>(() => !existing)
  const [error, setError] = useState<string | null>(null)
  const isSaving = createInvoice.isPending || updateInvoice.isPending

  const matchedRental = useMemo(
    () => (form.rentalId ? rentals.find((r) => r.id === form.rentalId) : undefined),
    [form.rentalId, rentals],
  )
  const currency = matchedRental?.currency ?? existing?.currency ?? organization.default_currency

  const agencyTaxEnabled = isAgencyTaxEnabled(settings)
  const showTaxControls =
    agencyTaxEnabled || Boolean(existing && (existing.tax_rate_bps > 0 || existing.tax_minor > 0))
  const parsedSubtotalMinor = parseMoneyToMinor(form.subtotal, currency) ?? 0
  const parsedRateBps = showTaxControls
    ? Math.max(0, Math.round((Number.parseFloat(form.taxRatePercent || '0') || 0) * 100))
    : 0
  const totals = computeInvoiceTaxAndTotal(parsedSubtotalMinor, parsedRateBps)
  const taxBreakdown =
    parsedRateBps > 0 || totals.taxMinor > 0
      ? computeTaxBreakdown({
          taxMinor: totals.taxMinor,
          taxRateBps: parsedRateBps,
          taxLabel: form.taxLabel,
          countryCode: organization.country_code,
        })
      : []

  const onTypeChange = (documentType: InvoiceDocumentType) => {
    setForm((prev) => ({
      ...prev,
      documentType,
      invoiceNumber: existing
        ? prev.invoiceNumber
        : suggestNextInvoiceNumber(existingInvoices, documentType, numberingOptions),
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
        prev.documentType === 'tax_invoice' && rental.total_minor > 0
          ? minorToDecimalString(rental.total_minor, rental.currency)
          : prev.subtotal,
      lineSummary:
        prev.lineSummary.trim() ||
        `Rental ${rental.reference} (${rental.vehicle_plate}) — ${rental.customer_name}`,
    }))

    void fetchRental(rentalId)
      .then((fullRental) => {
        const useRentalTax = isAgencyTaxEnabled(settings) && fullRental.tax_rate_bps > 0
        const netMinor =
          fullRental.subtotal_minor + fullRental.extras_minor - fullRental.discount_minor
        setForm((prev) => {
          if (prev.rentalId !== rentalId) return prev
          return {
            ...prev,
            subtotal:
              prev.documentType === 'tax_invoice' && netMinor > 0
                ? minorToDecimalString(netMinor, fullRental.currency)
                : prev.subtotal,
            ...(useRentalTax
              ? {
                  taxRatePercent: String(fullRental.tax_rate_bps / 100),
                  taxLabel: resolveDefaultTaxLabel(
                    organization.country_code,
                    fullRental.tax_label ?? settings?.tax_label,
                  ),
                }
              : {}),
          }
        })
      })
      .catch(() => {})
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

    const shouldApplyDiscount =
      canUpdateRental &&
      applyCreditToRental &&
      form.documentType === 'credit_note' &&
      Boolean(form.rentalId) &&
      form.status !== 'draft' &&
      form.status !== 'voided' &&
      !existing?.rental_line_item_id

    let createdLineItemId: string | undefined
    if (shouldApplyDiscount && form.rentalId) {
      const discountMinor = parsedRateBps > 0 ? subtotalMinor : totalMinor
      try {
        const line = await addCharge({
          organizationId: organization.id,
          rentalId: form.rentalId,
          kind: 'discount',
          description: `Credit ${invoiceNumber}: ${lineSummary}`.slice(0, 200),
          quantity: 1,
          unitAmountMinor: -discountMinor,
          amountMinor: -discountMinor,
          isTaxable: parsedRateBps > 0,
          sortOrder: 90,
        })
        createdLineItemId = line.id
      } catch (cause) {
        setError(toErrorMessage(cause))
        return
      }
    }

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
      ...(createdLineItemId ? { rentalLineItemId: createdLineItemId } : {}),
    }

    try {
      if (existing) {
        if (existing.rental_line_item_id && form.status === 'voided' && canUpdateRental) {
          await removeCharge(existing.rental_line_item_id).catch(() => {})
          await updateInvoice.mutateAsync({
            invoiceId: existing.id,
            input: { ...input, rentalLineItemId: null, voidedAt: new Date().toISOString() },
          })
        } else {
          await updateInvoice.mutateAsync({ invoiceId: existing.id, input })
        }
        toast.success('Document updated', invoiceNumber)
      } else {
        await createInvoice.mutateAsync(input)
        toast.success(
          'Document created',
          createdLineItemId
            ? `${invoiceNumber} created and applied as contract discount.`
            : invoiceNumber,
        )
      }
      if (createdLineItemId || existing?.rental_line_item_id) {
        await invalidateRentals(queryClient, organization.id)
      }
      void navigate(paths.invoices, { replace: true })
    } catch (cause) {
      if (createdLineItemId) {
        await removeCharge(createdLineItemId).catch(() => {})
      }
      setError(toErrorMessage(cause))
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      {error ? <Alert tone="critical">{error}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader
              title="Document & customer"
              description="Numbered tax invoices and credit notes can prefill directly from a contract."
            />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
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

              <div className="grid gap-4 sm:grid-cols-2">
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
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Amounts, tax & dates"
              description="Taxes calculate live based on the entered subtotal and percentage."
            />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                {showTaxControls ? (
                  <Field label="Tax rate (%)">
                    <Input
                      inputMode="decimal"
                      value={form.taxRatePercent}
                      onChange={(e) => setForm((f) => ({ ...f, taxRatePercent: e.target.value }))}
                      placeholder="0"
                    />
                  </Field>
                ) : null}
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {showTaxControls ? (
                  <Field
                    label="Tax label"
                    hint={
                      shouldSplitIndiaGst({
                        countryCode: organization.country_code,
                        taxLabel: form.taxLabel,
                      })
                        ? 'Splits dynamically into CGST + SGST.'
                        : undefined
                    }
                  >
                    <Input
                      maxLength={60}
                      value={form.taxLabel}
                      onChange={(e) => setForm((f) => ({ ...f, taxLabel: e.target.value }))}
                      placeholder={
                        organization.country_code === 'IN' ? 'GST' : 'GST / VAT / Sales Tax'
                      }
                    />
                  </Field>
                ) : null}
                <Field
                  label="Line summary"
                  required
                  className={showTaxControls ? 'sm:col-span-2' : 'sm:col-span-3'}
                >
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
                  rows={3}
                  maxLength={1000}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Bank transfer instructions, tax IDs, or credit reason"
                />
              </Field>

              {form.documentType === 'credit_note' &&
              form.rentalId &&
              form.status !== 'draft' &&
              form.status !== 'voided' &&
              !existing?.rental_line_item_id &&
              canUpdateRental ? (
                <label className="bg-surface-muted border-line flex items-start gap-2.5 rounded-md border p-3 text-[0.8125rem]">
                  <input
                    type="checkbox"
                    checked={applyCreditToRental}
                    onChange={(e) => setApplyCreditToRental(e.target.checked)}
                    className="accent-brand-600 mt-0.5 size-4 rounded"
                  />
                  <span>
                    <span className="text-ink block font-medium">
                      Apply credit as a discount on this rental contract
                    </span>
                    <span className="text-ink-subtle text-xs">
                      Reduces contract charges and receivables automatically without creating a fake
                      cash payment. Any overpayment left over will appear in Receivables for refund.
                    </span>
                  </span>
                </label>
              ) : null}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="lg:sticky lg:top-6">
            <CardHeader title="Document summary" />
            <CardBody className="space-y-3 text-[0.8125rem]">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Type</span>
                <span className="text-ink font-medium">
                  {INVOICE_TYPE_LABELS[form.documentType]}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Subtotal</span>
                <span className="numeric text-ink font-medium">
                  {formatMoney(parsedSubtotalMinor, currency, { locale: organization.locale })}
                </span>
              </div>
              {taxBreakdown.map((line) => (
                <div key={line.label} className="flex items-center justify-between">
                  <span className="text-ink-muted">
                    {line.label} ({line.rateText})
                  </span>
                  <span className="numeric text-ink font-medium">
                    {formatMoney(line.amountMinor, currency, { locale: organization.locale })}
                  </span>
                </div>
              ))}
              <div className="border-line flex items-center justify-between border-t pt-3">
                <span className="text-ink font-semibold">Document total</span>
                <span className="numeric text-ink text-base font-semibold">
                  {formatMoney(totals.totalMinor, currency, { locale: organization.locale })}
                </span>
              </div>
              {matchedRental ? (
                <div className="border-line bg-surface-muted/50 space-y-1 rounded-md border p-3 text-xs">
                  <p className="text-ink font-medium">Contract {matchedRental.reference}</p>
                  <p className="text-ink-subtle">
                    Total:{' '}
                    {formatMoney(matchedRental.total_minor, matchedRental.currency, {
                      locale: organization.locale,
                    })}{' '}
                    · Paid:{' '}
                    {formatMoney(matchedRental.amount_paid_minor, matchedRental.currency, {
                      locale: organization.locale,
                    })}
                  </p>
                </div>
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>

      <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="ghost"
          onClick={() => void navigate(paths.invoices)}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSaving}>
          {existing ? 'Save document' : 'Create document'}
        </Button>
      </div>
    </form>
  )
}

export function InvoiceFormPage() {
  const { invoiceId } = useParams<{ invoiceId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const initialRentalId = searchParams.get('rentalId') ?? undefined
  const initialCustomerId = searchParams.get('customerId') ?? undefined
  const isEdit = Boolean(invoiceId)

  const organization = useOrganization()
  const invoiceQuery = useInvoice(invoiceId)
  const invoicesQuery = useInvoices()
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const initialRentalQuery = useRental(initialRentalId)
  const customersQuery = useCustomerList({ pageSize: 100, sort: 'name' })
  const settingsQuery = useOrganizationSettings()
  const templatePrefs = useResolvedInvoiceTemplatePrefs(settingsQuery.data, organization.id)

  const loadingLookups =
    rentalsQuery.isPending ||
    customersQuery.isPending ||
    invoicesQuery.isPending ||
    settingsQuery.isPending ||
    (Boolean(initialRentalId) && initialRentalQuery.isPending)

  if ((isEdit && invoiceQuery.isPending) || loadingLookups) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (isEdit && (invoiceQuery.isError || !invoiceQuery.data)) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Link
          to={paths.invoices}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Invoices &amp; credit notes
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={invoiceQuery.error}
              title="Invoice or credit note could not be loaded"
              onRetry={() => void invoiceQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.invoices)}>
                Back to invoices
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const existing = invoiceQuery.data ?? null
  const rentals = rentalsQuery.data?.rows ?? []
  const customers = customersQuery.data?.rows ?? []
  const existingInvoices = invoicesQuery.data ?? []
  const numberingOptions: InvoiceNumberOptions = {
    invoicePrefix: templatePrefs.invoicePrefix,
    creditNotePrefix: templatePrefs.creditNotePrefix,
    startingNumber: templatePrefs.invoiceStartNumber,
    includeYear: templatePrefs.invoiceIncludeYear,
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link
          to={paths.invoices}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Invoices &amp; credit notes
        </Link>
      </div>

      <PageHeader
        title={existing ? `Edit ${existing.invoice_number}` : 'New invoice or credit note'}
        description="Issue a formal tax invoice or credit note, optionally prefilled from a rental contract."
      />

      <InvoiceFormBody
        key={existing?.id ?? `new-${initialRentalId ?? ''}-${initialCustomerId ?? ''}`}
        existing={existing}
        existingInvoices={existingInvoices}
        numberingOptions={numberingOptions}
        rentals={rentals}
        customers={customers}
        settings={settingsQuery.data ?? null}
        initialRental={initialRentalQuery.data ?? null}
        initialRentalId={initialRentalId}
        initialCustomerId={initialCustomerId}
      />
    </div>
  )
}
