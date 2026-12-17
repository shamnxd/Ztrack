import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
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
import { fetchCustomerTaxIdentifier } from '@/features/customers/api'
import { useCustomerList } from '@/features/customers/queries'
import { useResolvedInvoiceTemplatePrefs } from '@/features/finance/invoice-presets'
import {
  INVOICE_TYPE_LABELS,
  type InvoiceNumberOptions,
  type InvoiceStructuredLineItem,
  computeInvoiceTaxAndTotal,
  suggestNextInvoiceNumber,
} from '@/features/finance/invoices'
import {
  useCreateInvoice,
  useInvoice,
  useInvoices,
  useUpdateInvoice,
} from '@/features/finance/queries'
import { addCharge, fetchRental, fetchRentalLineItems, removeCharge } from '@/features/rentals/api'
import { QuickCustomerDialog } from '@/features/rentals/components/QuickCustomerDialog'
import {
  invalidateRentals,
  useRental,
  useRentalLineItems,
  useRentalList,
} from '@/features/rentals/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { addDaysInTimeZone, toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import {
  type InvoiceGstMode,
  computeLineItemsTaxSummary,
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
  RentalLineItem,
} from '@/types/database'

interface FormLineItem {
  id: string
  description: string
  sacCode: string
  quantity: string
  unitAmount: string
  taxable: boolean
}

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
  sacCode: string
  placeOfSupply: string
  gstMode: InvoiceGstMode
  sellerGstin: string
  customerGstin: string
  lineSummary: string
  notes: string
}

function rentalLinesToFormLines(
  lines: readonly RentalLineItem[],
  currency: string,
  defaultSacCode: string,
): FormLineItem[] {
  return lines
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((item, idx) => ({
      id: item.id || `line-${idx}`,
      description: item.description,
      sacCode: defaultSacCode,
      quantity: String(item.quantity > 0 ? item.quantity : 1),
      unitAmount: minorToDecimalString(item.unit_amount_minor, currency),
      taxable: item.is_taxable !== false,
    }))
}

function emptyInvoiceForm(
  today: string,
  defaultDue: string,
  suggestedNumber: string,
  settings: OrganizationSettings | null,
  countryCode: string | null,
  sellerGstinDefault: string | null,
): InvoiceFormValues {
  const taxEnabled = isAgencyTaxEnabled(settings)
  const isIndia = countryCode?.trim().toUpperCase() === 'IN'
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
    sacCode: isIndia ? '996601' : '',
    placeOfSupply: '',
    gstMode: 'auto',
    sellerGstin: sellerGstinDefault?.trim() ?? '',
    customerGstin: '',
    lineSummary: '',
    notes: '',
  }
}

function invoiceToForm(
  record: InvoiceRecord,
  sellerGstinFallback: string | null,
  defaultTaxLabelFallback: string,
): InvoiceFormValues {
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
    taxLabel: record.tax_label ?? defaultTaxLabelFallback,
    sacCode: record.sac_code ?? '',
    placeOfSupply: record.place_of_supply ?? '',
    gstMode: record.gst_mode ?? 'auto',
    sellerGstin: record.seller_gstin ?? sellerGstinFallback ?? '',
    customerGstin: record.customer_gstin ?? '',
    lineSummary: record.line_summary,
    notes: record.notes ?? '',
  }
}

function recordLineItemsToFormLines(record: InvoiceRecord | null): FormLineItem[] {
  if (!record || !Array.isArray(record.line_items)) return []
  const result: FormLineItem[] = []
  record.line_items.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return
    const item = raw as Record<string, unknown>
    const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1
    const unitMinor =
      typeof item.unitAmountMinor === 'number'
        ? item.unitAmountMinor
        : typeof item.amountMinor === 'number'
          ? Math.round(item.amountMinor / qty)
          : 0
    result.push({
      id: `saved-${idx}`,
      description: typeof item.description === 'string' ? item.description : '',
      sacCode: typeof item.sacCode === 'string' ? item.sacCode : (record.sac_code ?? ''),
      quantity: String(qty),
      unitAmount: minorToDecimalString(unitMinor, record.currency),
      taxable: item.taxable !== false && item.isTaxable !== false,
    })
  })
  return result
}

function InvoiceFormBody({
  existing,
  existingInvoices,
  numberingOptions,
  rentals,
  customers,
  settings,
  initialRental,
  initialRentalLineItems,
  initialRentalId,
  initialCustomerId,
  initialDocumentType,
}: {
  existing: InvoiceRecord | null
  existingInvoices: readonly InvoiceRecord[]
  numberingOptions: InvoiceNumberOptions
  rentals: readonly RentalBoardEntry[]
  customers: readonly CustomerDirectoryEntry[]
  settings: OrganizationSettings | null
  initialRental: Rental | null
  initialRentalLineItems: readonly RentalLineItem[]
  initialRentalId?: string
  initialCustomerId?: string
  initialDocumentType?: InvoiceDocumentType
}) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const canUpdateRental = usePermission('rentals.update')
  const canCreateCustomer = usePermission('customers.create')

  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false)
  const [addedCustomers, setAddedCustomers] = useState<CustomerDirectoryEntry[]>([])

  const customerOptions = useMemo(() => {
    const merged = [...customers]
    for (const added of addedCustomers) {
      if (!merged.some((c) => c.customer_id === added.customer_id)) {
        merged.push(added)
      }
    }
    return merged
  }, [customers, addedCustomers])

  const createInvoice = useCreateInvoice()
  const updateInvoice = useUpdateInvoice()

  const defaultSacCode = organization.country_code?.trim().toUpperCase() === 'IN' ? '996601' : ''

  const [form, setForm] = useState<InvoiceFormValues>(() => {
    if (existing) {
      return invoiceToForm(
        existing,
        organization.tax_identifier,
        t('workspace.extra.financePagesDeep.defaultTaxVatLabel'),
      )
    }
    const now = new Date()
    const today = toIsoDateInTimeZone(now, organization.time_zone)
    const defaultDue = toIsoDateInTimeZone(
      addDaysInTimeZone(now, organization.time_zone, 14),
      organization.time_zone,
    )
    const docType: InvoiceDocumentType = initialDocumentType ?? 'tax_invoice'
    const base = emptyInvoiceForm(
      today,
      defaultDue,
      suggestNextInvoiceNumber(existingInvoices, docType, numberingOptions),
      settings,
      organization.country_code,
      organization.tax_identifier,
    )
    if (initialRentalId) {
      const matched = rentals.find((r) => r.id === initialRentalId)
      if (matched) {
        const useTax = Boolean(initialRental && initialRental.tax_rate_bps > 0)
        const netMinor = initialRental
          ? initialRental.subtotal_minor + initialRental.extras_minor - initialRental.discount_minor
          : matched.total_minor
        return {
          ...base,
          documentType: docType,
          rentalId: matched.id,
          customerId: matched.customer_id,
          placeOfSupply: organization.region ?? '',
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
          subtotal:
            docType === 'credit_note'
              ? ''
              : netMinor > 0
                ? minorToDecimalString(netMinor, matched.currency)
                : '',
          lineSummary: t('workspace.extra.financePagesDeep.prefilledRentalSummary', {
            reference: matched.reference,
            plate: matched.vehicle_plate,
            customer: matched.customer_name,
          }),
        }
      }
    }
    return {
      ...base,
      documentType: docType,
      rentalId: initialRentalId ?? '',
      customerId: initialCustomerId ?? '',
      placeOfSupply: organization.region ?? '',
    }
  })

  const [formLines, setFormLines] = useState<FormLineItem[]>(() => {
    if (existing) return recordLineItemsToFormLines(existing)
    if (
      initialDocumentType !== 'credit_note' &&
      initialRentalId &&
      initialRental &&
      initialRentalLineItems.length > 0
    ) {
      return rentalLinesToFormLines(initialRentalLineItems, initialRental.currency, defaultSacCode)
    }
    return []
  })

  const [applyCreditToRental, setApplyCreditToRental] = useState<boolean>(() => !existing)
  const [error, setError] = useState<string | null>(null)
  const isSaving = createInvoice.isPending || updateInvoice.isPending

  useEffect(() => {
    if (!form.customerId || existing?.customer_gstin) return
    let cancelled = false
    void fetchCustomerTaxIdentifier(form.customerId).then((taxId) => {
      if (cancelled || !taxId) return
      setForm((prev) =>
        prev.customerId === form.customerId && !prev.customerGstin.trim()
          ? { ...prev, customerGstin: taxId }
          : prev,
      )
    })
    return () => {
      cancelled = true
    }
  }, [form.customerId, existing?.customer_gstin])

  const matchedRental = useMemo(
    () => (form.rentalId ? rentals.find((r) => r.id === form.rentalId) : undefined),
    [form.rentalId, rentals],
  )
  const currency = matchedRental?.currency ?? existing?.currency ?? organization.default_currency

  const agencyTaxEnabled = isAgencyTaxEnabled(settings)
  const parsedRateInput = Math.max(
    0,
    Math.round((Number.parseFloat(form.taxRatePercent || '0') || 0) * 100),
  )
  const showTaxControls =
    agencyTaxEnabled ||
    parsedRateInput > 0 ||
    Boolean(existing && (existing.tax_rate_bps > 0 || existing.tax_minor > 0))
  const parsedRateBps = form.gstMode === 'none' ? 0 : showTaxControls ? parsedRateInput : 0

  const parsedStructuredLines: InvoiceStructuredLineItem[] = useMemo(() => {
    if (formLines.length === 0) return []
    return formLines.map((line) => {
      const qtyRaw = Number.parseFloat(line.quantity || '1')
      const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1
      const unitAmountMinor = parseMoneyToMinor(line.unitAmount, currency) ?? 0
      const amountMinor = Math.round(unitAmountMinor * quantity)
      return {
        description: line.description.trim(),
        sacCode: line.sacCode.trim() || form.sacCode.trim() || null,
        quantity,
        unitAmountMinor,
        amountMinor,
        taxable: line.taxable,
      }
    })
  }, [formLines, currency, form.sacCode])

  const hasStructuredLines = parsedStructuredLines.length > 0
  const parsedSubtotalMinor = hasStructuredLines
    ? parsedStructuredLines.reduce((sum, l) => sum + l.amountMinor, 0)
    : (parseMoneyToMinor(form.subtotal, currency) ?? 0)

  const totals = hasStructuredLines
    ? computeLineItemsTaxSummary(parsedStructuredLines, parsedRateBps, form.gstMode)
    : computeInvoiceTaxAndTotal(parsedSubtotalMinor, parsedRateBps)

  const taxBreakdown =
    totals.taxMinor > 0 || parsedRateBps > 0
      ? computeTaxBreakdown({
          taxMinor: totals.taxMinor,
          taxRateBps: parsedRateBps,
          taxLabel: form.taxLabel,
          countryCode: organization.country_code,
          gstMode: form.gstMode,
        })
      : []

  const allowPaidStatus =
    form.documentType === 'tax_invoice' &&
    (existing?.status === 'paid' ||
      (Boolean(existing) &&
        (!form.rentalId || (matchedRental && matchedRental.balance_due_minor <= 0))))

  const statusOptions: ReadonlyArray<{ value: InvoiceStatus; label: string }> = useMemo(() => {
    const opts: Array<{ value: InvoiceStatus; label: string }> = [
      { value: 'draft', label: t('workspace.extra.financePagesDeep.statusDraft') },
      { value: 'issued', label: t('workspace.extra.financePagesDeep.statusIssued') },
    ]
    if (allowPaidStatus) {
      opts.push({ value: 'paid', label: t('workspace.extra.financePagesDeep.statusPaid') })
    }
    if (existing) {
      opts.push({ value: 'voided', label: t('workspace.extra.financePagesDeep.statusVoided') })
    }
    return opts
  }, [allowPaidStatus, existing, t])

  const gstModeOptions = useMemo<ReadonlyArray<{ value: InvoiceGstMode; label: string }>>(
    () => [
      { value: 'auto', label: t('workspace.extra.financePagesDeep.gstAutoIndia') },
      { value: 'cgst_sgst', label: t('workspace.extra.financePagesDeep.gstIntraState') },
      { value: 'igst', label: t('workspace.extra.financePagesDeep.gstInterState') },
      { value: 'none', label: t('workspace.extra.financePagesDeep.gstExempt') },
    ],
    [t],
  )

  const onTypeChange = (documentType: InvoiceDocumentType) => {
    setError(null)
    setForm((prev) => ({
      ...prev,
      documentType,
      status: documentType === 'credit_note' && prev.status === 'paid' ? 'issued' : prev.status,
      invoiceNumber: existing
        ? prev.invoiceNumber
        : suggestNextInvoiceNumber(existingInvoices, documentType, numberingOptions),
    }))
    if (documentType === 'credit_note') {
      setFormLines([])
    }
  }

  const onRentalChange = (rentalId: string) => {
    setError(null)
    const rental = rentals.find((r) => r.id === rentalId)
    if (!rental) {
      setForm((prev) => ({
        ...prev,
        rentalId: '',
        subtotal: '',
        lineSummary: '',
        customerGstin: '',
        taxRatePercent: agencyTaxEnabled && settings ? String(settings.tax_rate_bps / 100) : '0',
        taxLabel: resolveDefaultTaxLabel(organization.country_code, settings?.tax_label),
      }))
      setFormLines([])
      return
    }
    const defaultLabel = resolveDefaultTaxLabel(organization.country_code, settings?.tax_label)
    setForm((prev) => ({
      ...prev,
      rentalId,
      customerId: rental.customer_id,
      subtotal:
        prev.documentType === 'tax_invoice' && rental.total_minor > 0
          ? minorToDecimalString(rental.total_minor, rental.currency)
          : '',
      lineSummary: t('workspace.extra.financePagesDeep.prefilledRentalSummary', {
        reference: rental.reference,
        plate: rental.vehicle_plate,
        customer: rental.customer_name,
      }),
      taxLabel: defaultLabel,
      status: prev.status === 'paid' && rental.balance_due_minor > 0 ? 'issued' : prev.status,
    }))
    setFormLines([])

    void Promise.all([
      fetchRental(rentalId),
      fetchRentalLineItems(rentalId).catch(() => []),
      fetchCustomerTaxIdentifier(rental.customer_id),
    ])
      .then(([fullRental, lineItems, custTaxId]) => {
        const netMinor =
          fullRental.subtotal_minor + fullRental.extras_minor - fullRental.discount_minor
        setForm((prev) => {
          if (prev.rentalId !== rentalId) return prev
          const useRentalTax = fullRental.tax_rate_bps > 0
          return {
            ...prev,
            subtotal:
              prev.documentType === 'tax_invoice' && netMinor > 0
                ? minorToDecimalString(netMinor, fullRental.currency)
                : prev.subtotal,
            customerGstin: custTaxId ?? prev.customerGstin,
            taxRatePercent: String(fullRental.tax_rate_bps / 100),
            taxLabel: useRentalTax
              ? resolveDefaultTaxLabel(
                  organization.country_code,
                  fullRental.tax_label ?? settings?.tax_label,
                )
              : resolveDefaultTaxLabel(organization.country_code, settings?.tax_label),
            gstMode: fullRental.tax_label?.toUpperCase().includes('IGST') ? 'igst' : prev.gstMode,
          }
        })
        if (lineItems.length > 0) {
          setFormLines((currentLines) => {
            void currentLines
            return form.documentType === 'tax_invoice'
              ? rentalLinesToFormLines(
                  lineItems,
                  fullRental.currency,
                  form.sacCode || defaultSacCode,
                )
              : []
          })
        }
      })
      .catch(() => {})
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const invoiceNumber = form.invoiceNumber.trim()
    if (!invoiceNumber) {
      setError(t('workspace.extra.financePagesDeep.invoiceNumberRequiredError'))
      return
    }
    if (!form.customerId) {
      setError(t('workspace.extra.financePagesDeep.selectCustomerError'))
      return
    }
    const lineSummary = form.lineSummary.trim()
    if (!lineSummary) {
      setError(t('workspace.extra.financePagesDeep.lineSummaryRequiredError'))
      return
    }

    if (hasStructuredLines) {
      const invalidLine = parsedStructuredLines.find((l) => !l.description || l.amountMinor === 0)
      if (invalidLine) {
        setError(t('workspace.extra.financePagesDeep.lineItemInvalidError'))
        return
      }
    }

    const subtotalMinor = parsedSubtotalMinor
    if (subtotalMinor <= 0) {
      setError(t('workspace.extra.financePagesDeep.subtotalPositiveError'))
      return
    }
    if (!form.issuedOn) {
      setError(t('workspace.extra.financePagesDeep.issueDateRequiredError'))
      return
    }
    if (form.dueOn && form.dueOn < form.issuedOn) {
      setError(t('workspace.extra.financePagesDeep.dueAfterIssueError'))
      return
    }

    const { taxMinor, totalMinor } = totals

    if (form.documentType === 'credit_note' && form.rentalId && form.status !== 'voided') {
      const otherCreditsMinor = existingInvoices
        .filter(
          (i) =>
            i.id !== existing?.id &&
            i.rental_id === form.rentalId &&
            i.document_type === 'credit_note' &&
            i.status !== 'voided',
        )
        .reduce((sum, i) => sum + i.total_minor, 0)
      const invoicedTotalMinor = existingInvoices
        .filter(
          (i) =>
            i.rental_id === form.rentalId &&
            i.document_type === 'tax_invoice' &&
            i.status !== 'voided',
        )
        .reduce((sum, i) => sum + i.total_minor, 0)
      const capMinor = Math.max(matchedRental?.total_minor ?? 0, invoicedTotalMinor)
      if (capMinor > 0 && otherCreditsMinor + totalMinor > capMinor) {
        const remainingMinor = Math.max(capMinor - otherCreditsMinor, 0)
        setError(
          t('workspace.extra.financePagesDeep.creditExceedsCapError', {
            cap: formatMoney(capMinor, currency, { locale }),
            remaining: formatMoney(remainingMinor, currency, { locale }),
          }),
        )
        return
      }
    }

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
      taxLabel: form.gstMode === 'none' ? null : form.taxLabel.trim() || null,
      lineSummary,
      notes: form.notes.trim() || null,
      sacCode: form.sacCode.trim() || null,
      placeOfSupply: form.placeOfSupply.trim() || null,
      gstMode: form.gstMode,
      sellerGstin: form.sellerGstin.trim() || null,
      customerGstin: form.customerGstin.trim() || null,
      lineItems: hasStructuredLines ? parsedStructuredLines : [],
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
        toast.success(t('workspace.extra.financePagesDeep.docUpdatedToast'), invoiceNumber)
      } else {
        await createInvoice.mutateAsync(input)
        toast.success(
          t('workspace.extra.financePagesDeep.docCreatedToast'),
          createdLineItemId
            ? t('workspace.extra.financePagesDeep.docCreatedDiscountDesc', {
                number: invoiceNumber,
              })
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
    <>
      <form onSubmit={(e) => void submit(e)} className="space-y-6">
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
          <div className="min-w-0 space-y-6">
            <Card>
              <CardHeader
                title={t('workspace.extra.financeUi.documentAndCustomer')}
                description={t('workspace.extra.financeUi.documentAndCustomerDesc')}
              />
              <CardBody className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label={t('workspace.extra.financeUi.documentType')} required>
                    <Select
                      value={form.documentType}
                      options={[
                        { value: 'tax_invoice', label: t('workspace.extra.financeUi.taxInvoice') },
                        { value: 'credit_note', label: t('workspace.extra.financeUi.creditNote') },
                      ]}
                      onChange={(e) => onTypeChange(e.target.value as InvoiceDocumentType)}
                    />
                  </Field>
                  <Field label={t('workspace.extra.financeUi.documentNumberCol')} required>
                    <Input
                      maxLength={40}
                      value={form.invoiceNumber}
                      onChange={(e) => {
                        setError(null)
                        setForm((f) => ({ ...f, invoiceNumber: e.target.value }))
                      }}
                    />
                  </Field>
                  <Field
                    label={t('workspace.extra.financeUi.statusCol')}
                    required
                    hint={
                      form.rentalId &&
                      matchedRental &&
                      matchedRental.balance_due_minor > 0 &&
                      !allowPaidStatus
                        ? t('workspace.extra.financeUi.collectBeforePaidHint')
                        : undefined
                    }
                  >
                    <Select
                      value={form.status}
                      options={statusOptions}
                      onChange={(e) => {
                        setError(null)
                        setForm((f) => ({ ...f, status: e.target.value as InvoiceStatus }))
                      }}
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t('workspace.extra.financeUi.prefillFromRental')}>
                    <Select
                      value={form.rentalId}
                      options={[
                        { value: '', label: t('workspace.extra.financeUi.standaloneDocument') },
                        ...rentals.map((r) => ({
                          value: r.id,
                          label: `${r.reference} — ${r.customer_name} (${r.vehicle_plate})`,
                        })),
                      ]}
                      onChange={(e) => onRentalChange(e.target.value)}
                    />
                  </Field>
                  <Field label={t('workspace.extra.receipts.customerLabel')} required>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <Select
                          value={form.customerId}
                          options={[
                            { value: '', label: t('workspace.extra.financeUi.selectCustomer') },
                            ...customerOptions.map((c) => ({
                              value: c.customer_id,
                              label: c.display_name,
                            })),
                          ]}
                          onChange={(e) => {
                            const nextId = e.target.value
                            setError(null)
                            setForm((f) => ({ ...f, customerId: nextId, customerGstin: '' }))
                          }}
                        />
                      </div>
                      {canCreateCustomer ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="shrink-0"
                          leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                          onClick={() => setQuickCustomerOpen(true)}
                        >
                          {t('workspace.extra.rentalsUi.addNewCustomer')}
                        </Button>
                      ) : null}
                    </div>
                  </Field>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title={t('workspace.extra.financeUi.amountsAndTaxTitle')}
                description={t('workspace.extra.financeUi.amountsAndTaxDesc')}
              />
              <CardBody className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={t('workspace.extra.financeUi.issuedOn')} required>
                    <Input
                      type="date"
                      value={form.issuedOn}
                      onChange={(e) => {
                        setError(null)
                        setForm((f) => ({ ...f, issuedOn: e.target.value }))
                      }}
                    />
                  </Field>
                  <Field label={t('workspace.extra.financeUi.dueOn')}>
                    <Input
                      type="date"
                      value={form.dueOn}
                      onChange={(e) => {
                        setError(null)
                        setForm((f) => ({ ...f, dueOn: e.target.value }))
                      }}
                    />
                  </Field>
                  <Field
                    label={t('workspace.extra.financeUi.subtotalLabel', { currency })}
                    required
                    hint={
                      hasStructuredLines
                        ? t('workspace.extra.financeUi.sumItemizedHint')
                        : undefined
                    }
                  >
                    <Input
                      inputMode="decimal"
                      prefix={getCurrencySymbol(currency, locale)}
                      disabled={hasStructuredLines}
                      value={
                        hasStructuredLines
                          ? minorToDecimalString(parsedSubtotalMinor, currency)
                          : form.subtotal
                      }
                      onChange={(e) => {
                        setError(null)
                        setForm((f) => ({ ...f, subtotal: e.target.value }))
                      }}
                      placeholder={formatCurrencyZeroPlaceholder(currency)}
                    />
                  </Field>
                  {showTaxControls && form.gstMode !== 'none' ? (
                    <Field label={t('workspace.extra.financeUi.taxRatePercent')}>
                      <Input
                        inputMode="decimal"
                        value={form.taxRatePercent}
                        onChange={(e) => {
                          setError(null)
                          setForm((f) => ({ ...f, taxRatePercent: e.target.value }))
                        }}
                        placeholder="0"
                      />
                    </Field>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={t('workspace.extra.financeUi.gstTaxMode')}>
                    <Select
                      value={form.gstMode}
                      options={gstModeOptions}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, gstMode: e.target.value as InvoiceGstMode }))
                      }
                    />
                  </Field>
                  <Field
                    label={t('workspace.extra.financeUi.sacHsnCode')}
                    hint={t('workspace.extra.financeUi.sacHsnHint')}
                  >
                    <Input
                      maxLength={16}
                      value={form.sacCode}
                      onChange={(e) => setForm((f) => ({ ...f, sacCode: e.target.value }))}
                      placeholder="996601"
                    />
                  </Field>
                  <Field label={t('workspace.extra.financeUi.placeOfSupply')}>
                    <Input
                      maxLength={80}
                      value={form.placeOfSupply}
                      onChange={(e) => setForm((f) => ({ ...f, placeOfSupply: e.target.value }))}
                      placeholder={t('workspace.extra.financeUi.placeOfSupplyPlaceholder')}
                    />
                  </Field>
                  {showTaxControls && form.gstMode !== 'none' ? (
                    <Field
                      label={t('workspace.extra.financeUi.taxLabel')}
                      hint={
                        form.gstMode === 'cgst_sgst' ||
                        (form.gstMode === 'auto' &&
                          shouldSplitIndiaGst({
                            countryCode: organization.country_code,
                            taxLabel: form.taxLabel,
                          }))
                          ? t('workspace.extra.financePagesDeep.splitsIntoCgstSgstHint')
                          : form.gstMode === 'igst'
                            ? t('workspace.extra.financePagesDeep.billedAsSingleIgstHint')
                            : undefined
                      }
                    >
                      <Input
                        maxLength={60}
                        value={form.taxLabel}
                        onChange={(e) => setForm((f) => ({ ...f, taxLabel: e.target.value }))}
                        placeholder={
                          organization.country_code === 'IN'
                            ? t('workspace.extra.financePagesDeep.gstPlaceholder')
                            : t('workspace.extra.financePagesDeep.gstVatSalesTaxPlaceholder')
                        }
                      />
                    </Field>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t('workspace.extra.financeUi.sellerGstin')}>
                    <Input
                      maxLength={32}
                      value={form.sellerGstin}
                      onChange={(e) => setForm((f) => ({ ...f, sellerGstin: e.target.value }))}
                      placeholder="e.g. 27AAACA1234A1Z5"
                    />
                  </Field>
                  <Field label={t('workspace.extra.financeUi.customerGstin')}>
                    <Input
                      maxLength={32}
                      value={form.customerGstin}
                      onChange={(e) => setForm((f) => ({ ...f, customerGstin: e.target.value }))}
                      placeholder={t('workspace.extra.financeUi.customerGstinPlaceholder')}
                    />
                  </Field>
                </div>

                {form.documentType === 'tax_invoice' ? (
                  <div className="border-line bg-surface-muted/40 space-y-3 rounded-md border p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-ink text-[0.8125rem] font-semibold">
                          {t('workspace.extra.financeUi.itemizedScheduleTitle', {
                            count: formLines.length,
                          })}
                        </p>
                        <p className="text-ink-subtle text-xs">
                          {t('workspace.extra.financeUi.itemizedScheduleDesc')}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setFormLines((prev) => [
                            ...prev,
                            {
                              id: `custom-${Date.now()}`,
                              description: '',
                              sacCode: form.sacCode || defaultSacCode,
                              quantity: '1',
                              unitAmount: prev.length === 0 ? form.subtotal : '',
                              taxable: true,
                            },
                          ])
                        }
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t('workspace.extra.financeUi.addLineItem')}
                      </Button>
                    </div>

                    {formLines.length > 0 ? (
                      <div className="space-y-2">
                        {formLines.map((line, index) => (
                          <div
                            key={line.id}
                            className="border-line bg-surface grid gap-2 rounded-md border p-2.5 sm:grid-cols-[minmax(0,2fr)_6rem_4.5rem_7rem_auto_auto] sm:items-end"
                          >
                            <Field
                              label={t('workspace.extra.financePagesDeep.lineDescriptionLabel')}
                              hideLabel={index > 0}
                            >
                              <Input
                                value={line.description}
                                placeholder={t(
                                  'workspace.extra.financePagesDeep.chargeDescriptionPlaceholder',
                                )}
                                onChange={(e) =>
                                  setFormLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, description: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </Field>
                            <Field
                              label={t('workspace.extra.financePagesDeep.sacLabel')}
                              hideLabel={index > 0}
                            >
                              <Input
                                value={line.sacCode}
                                placeholder={t('workspace.extra.financePagesDeep.sacLabel')}
                                maxLength={12}
                                onChange={(e) =>
                                  setFormLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, sacCode: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </Field>
                            <Field
                              label={t('workspace.extra.financePagesDeep.qtyLabel')}
                              hideLabel={index > 0}
                            >
                              <Input
                                inputMode="decimal"
                                value={line.quantity}
                                onChange={(e) =>
                                  setFormLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, quantity: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </Field>
                            <Field
                              label={t('workspace.extra.financePagesDeep.rateLabel')}
                              hideLabel={index > 0}
                            >
                              <Input
                                inputMode="decimal"
                                prefix={getCurrencySymbol(currency, locale)}
                                value={line.unitAmount}
                                placeholder={formatCurrencyZeroPlaceholder(currency)}
                                onChange={(e) =>
                                  setFormLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, unitAmount: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </Field>
                            <label className="flex items-center gap-1.5 pb-2 text-xs">
                              <input
                                type="checkbox"
                                checked={line.taxable}
                                onChange={(e) =>
                                  setFormLines((prev) =>
                                    prev.map((item) =>
                                      item.id === line.id
                                        ? { ...item, taxable: e.target.checked }
                                        : item,
                                    ),
                                  )
                                }
                                className="accent-brand-600 size-3.5 rounded"
                              />
                              {t('workspace.extra.financePagesDeep.taxableLabel')}
                            </label>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={t('workspace.extra.financePagesDeep.removeLineItemAria')}
                              onClick={() =>
                                setFormLines((prev) => prev.filter((item) => item.id !== line.id))
                              }
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <Field label={t('workspace.extra.financePagesDeep.lineSummaryLabel')} required>
                  <Input
                    maxLength={500}
                    value={form.lineSummary}
                    onChange={(e) => {
                      setError(null)
                      setForm((f) => ({ ...f, lineSummary: e.target.value }))
                    }}
                    placeholder={t('workspace.extra.financePagesDeep.lineSummaryPlaceholder')}
                  />
                </Field>

                <Field label={t('workspace.extra.financePagesDeep.paymentTaxNotesLabel')}>
                  <Textarea
                    rows={3}
                    maxLength={1000}
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder={t('workspace.extra.financePagesDeep.paymentTaxNotesPlaceholder')}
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
                        {t('workspace.extra.financePagesDeep.applyCreditAsDiscountLabel')}
                      </span>
                      <span className="text-ink-subtle text-xs">
                        {t('workspace.extra.financePagesDeep.applyCreditAsDiscountDesc')}
                      </span>
                    </span>
                  </label>
                ) : null}
              </CardBody>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="lg:sticky lg:top-6">
              <CardHeader title={t('workspace.extra.financePagesDeep.docSummaryTitle')} />
              <CardBody className="space-y-3 text-[0.8125rem]">
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">
                    {t('workspace.extra.financePagesDeep.typeLabel')}
                  </span>
                  <span className="text-ink font-medium">
                    {INVOICE_TYPE_LABELS[form.documentType]}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">
                    {t('workspace.extra.financePagesDeep.subtotalWord')}
                  </span>
                  <span className="numeric text-ink font-medium">
                    {formatMoney(parsedSubtotalMinor, currency, { locale })}
                  </span>
                </div>
                {taxBreakdown.map((line) => (
                  <div key={line.label} className="flex items-center justify-between">
                    <span className="text-ink-muted">
                      {line.label} ({line.rateText})
                    </span>
                    <span className="numeric text-ink font-medium">
                      {formatMoney(line.amountMinor, currency, { locale })}
                    </span>
                  </div>
                ))}
                <div className="border-line flex items-center justify-between border-t pt-3">
                  <span className="text-ink font-semibold">
                    {t('workspace.extra.financePagesDeep.docTotalLabel')}
                  </span>
                  <span className="numeric text-ink text-base font-semibold">
                    {formatMoney(totals.totalMinor, currency, { locale })}
                  </span>
                </div>
                {matchedRental ? (
                  <div className="border-line bg-surface-muted/50 space-y-1 rounded-md border p-3 text-xs">
                    <p className="text-ink font-medium">
                      {t('workspace.extra.financePagesDeep.contractRefHeading', {
                        reference: matchedRental.reference,
                      })}
                    </p>
                    <p className="text-ink-subtle">
                      {t('workspace.extra.financePagesDeep.totalColonPrefix')}{' '}
                      {formatMoney(matchedRental.total_minor, matchedRental.currency, {
                        locale,
                      })}{' '}
                      {t('workspace.extra.financePagesDeep.paidColonInfix')}{' '}
                      {formatMoney(matchedRental.amount_paid_minor, matchedRental.currency, {
                        locale,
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
            {t('workspace.extra.financePagesDeep.cancelBtn')}
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving}>
            {existing
              ? t('workspace.extra.financePagesDeep.saveDocBtn')
              : t('workspace.extra.financePagesDeep.createDocBtn')}
          </Button>
        </div>
      </form>

      {canCreateCustomer ? (
        <QuickCustomerDialog
          open={quickCustomerOpen}
          onOpenChange={setQuickCustomerOpen}
          defaultCustomerType="company"
          hideInitialDocument
          onCreated={(entry) => {
            setError(null)
            setAddedCustomers((prev) => [...prev, entry])
            setForm((prev) => ({
              ...prev,
              customerId: entry.customer_id,
              customerGstin: '',
            }))
          }}
        />
      ) : null}
    </>
  )
}

export function InvoiceFormPage() {
  const { t } = useAppTranslation()
  const { invoiceId } = useParams<{ invoiceId: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const initialRentalId = searchParams.get('rentalId') ?? undefined
  const initialCustomerId = searchParams.get('customerId') ?? undefined
  const typeParam = searchParams.get('type')
  const initialDocumentType: InvoiceDocumentType | undefined =
    typeParam === 'credit_note' ? 'credit_note' : undefined
  const isEdit = Boolean(invoiceId)

  const organization = useOrganization()
  const invoiceQuery = useInvoice(invoiceId)
  const invoicesQuery = useInvoices()
  const rentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const initialRentalQuery = useRental(initialRentalId)
  const initialRentalLinesQuery = useRentalLineItems(initialRentalId)
  const customersQuery = useCustomerList({ pageSize: 100, sort: 'name' })
  const settingsQuery = useOrganizationSettings()
  const templatePrefs = useResolvedInvoiceTemplatePrefs(settingsQuery.data, organization.id)

  const loadingLookups =
    rentalsQuery.isPending ||
    customersQuery.isPending ||
    invoicesQuery.isPending ||
    settingsQuery.isPending ||
    (Boolean(initialRentalId) &&
      (initialRentalQuery.isPending || initialRentalLinesQuery.isPending))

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
          {t('workspace.extra.financePagesDeep.invoicesCreditNotesBack')}
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={invoiceQuery.error}
              title={t('workspace.extra.financePagesDeep.invoiceLoadError')}
              onRetry={() => void invoiceQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.invoices)}>
                {t('workspace.extra.financePagesDeep.backToInvoicesBtn')}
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
          {t('workspace.extra.financePagesDeep.invoicesCreditNotesBack')}
        </Link>
      </div>

      <PageHeader
        title={
          existing
            ? t('workspace.extra.financePagesDeep.editInvoiceTitle', {
                number: existing.invoice_number,
              })
            : t('workspace.extra.financePagesDeep.newInvoiceTitle')
        }
        description={t('workspace.extra.financePagesDeep.invoiceFormDesc')}
      />

      <InvoiceFormBody
        key={
          existing?.id ??
          `new-${initialRentalId ?? ''}-${initialCustomerId ?? ''}-${initialDocumentType ?? 'tax_invoice'}`
        }
        existing={existing}
        existingInvoices={existingInvoices}
        numberingOptions={numberingOptions}
        rentals={rentals}
        customers={customers}
        settings={settingsQuery.data ?? null}
        initialRental={initialRentalQuery.data ?? null}
        initialRentalLineItems={initialRentalLinesQuery.data ?? []}
        initialRentalId={initialRentalId}
        initialCustomerId={initialCustomerId}
        initialDocumentType={initialDocumentType}
      />
    </div>
  )
}
