import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Textarea,
  useToast,
} from '@/components/ui'
import { fetchCustomerTaxIdentifier } from '@/features/customers/api'
import { useResolvedInvoiceTemplatePrefs } from '@/features/finance/invoice-presets'
import { computeInvoiceTaxAndTotal, suggestNextInvoiceNumber } from '@/features/finance/invoices'
import { useCreateInvoice, useInvoices } from '@/features/finance/queries'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  getCurrencySymbol,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { formatTaxRate } from '../pricing'
import { resolveDefaultTaxLabel } from '@/lib/money/tax'
import { toErrorMessage } from '@/lib/supabase/errors'

import { removeCharge } from '../api'
import { invalidateRentals, useAddCharge } from '../queries'

export interface PassCreditNoteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  rentalReference: string
  customerId: string
  vehiclePlate?: string
  customerName?: string
  currency: string
  locale: string
  timeZone: string
  totalMinor: number
  amountPaidMinor: number
  preTaxNetMinor: number
  taxRateBps: number
  taxLabel: string | null
  lineCount: number
  /** When false, posts a discount adjustment line directly without creating a formal CN invoice row. */
  createFormalCreditNote: boolean
}

/**
 * Pass an end-of-contract credit note / discount directly from a rental.
 *
 * When Invoicing is enabled (`createFormalCreditNote`), issues a numbered
 * `credit_note` (`CN-...`) AND posts a linked negative `discount` line item
 * on `rental_line_items`, updating `total_minor` and `balance_due_minor` (or
 * leaving an overpaid balance ready for customer refund).
 */
export function PassCreditNoteDialog({
  open,
  onOpenChange,
  rentalId,
  rentalReference,
  customerId,
  vehiclePlate,
  customerName,
  currency,
  locale,
  timeZone,
  totalMinor,
  amountPaidMinor,
  preTaxNetMinor,
  taxRateBps,
  taxLabel,
  lineCount,
  createFormalCreditNote,
}: PassCreditNoteDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const organization = useOrganization()
  const settingsQuery = useOrganizationSettings()
  const invoicesQuery = useInvoices()
  const createInvoice = useCreateInvoice()
  const addCharge = useAddCharge(rentalId)

  const templatePrefs = useResolvedInvoiceTemplatePrefs(settingsQuery.data, organization.id)
  const existingInvoices = useMemo(() => invoicesQuery.data ?? [], [invoicesQuery.data])

  const suggestedNumber = useMemo(
    () =>
      suggestNextInvoiceNumber(existingInvoices, 'credit_note', {
        invoicePrefix: templatePrefs.invoicePrefix,
        creditNotePrefix: templatePrefs.creditNotePrefix,
        startingNumber: templatePrefs.invoiceStartNumber,
        includeYear: templatePrefs.invoiceIncludeYear,
      }),
    [existingInvoices, templatePrefs],
  )

  const otherCreditsMinor = useMemo(
    () =>
      existingInvoices
        .filter(
          (i) =>
            i.rental_id === rentalId && i.document_type === 'credit_note' && i.status !== 'voided',
        )
        .reduce((sum, i) => sum + i.total_minor, 0),
    [existingInvoices, rentalId],
  )

  const maxPreTaxDiscountMinor = Math.max(preTaxNetMinor, 0)
  const remainingInvoiceCapMinor = createFormalCreditNote
    ? Math.max(totalMinor - otherCreditsMinor, 0)
    : totalMinor

  const [amountInput, setAmountInput] = useState('')
  const [summary, setSummary] = useState(() =>
    t('workspace.extra.rentalOps.creditNoteDefaultSummary', {
      reference: rentalReference,
    }),
  )
  const [notes, setNotes] = useState('')
  const [applyToRental, setApplyToRental] = useState(true)
  const [amountError, setAmountError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const parsedSubtotalMinor = parseMoneyToMinor(amountInput, currency)
  const hasValidSubtotal = parsedSubtotalMinor !== null && parsedSubtotalMinor > 0
  const applyTax = taxRateBps > 0
  const { taxMinor, totalMinor: creditTotalMinor } = hasValidSubtotal
    ? computeInvoiceTaxAndTotal(parsedSubtotalMinor, applyTax ? taxRateBps : 0)
    : { taxMinor: 0, totalMinor: 0 }

  const projectedRentalTotalMinor = applyToRental
    ? Math.max(totalMinor - creditTotalMinor, 0)
    : totalMinor
  const projectedBalanceDueMinor = projectedRentalTotalMinor - amountPaidMinor

  const submit = async () => {
    if (parsedSubtotalMinor === null || parsedSubtotalMinor <= 0) {
      setAmountError(t('workspace.extra.rentalOps.creditAmountPositiveError'))
      return
    }
    if (applyToRental && parsedSubtotalMinor > maxPreTaxDiscountMinor) {
      setAmountError(
        t('workspace.extra.rentalOps.creditExceedsRemainingChargesError', {
          max: formatMoney(maxPreTaxDiscountMinor, currency, { locale }),
        }),
      )
      return
    }
    if (createFormalCreditNote && creditTotalMinor > remainingInvoiceCapMinor) {
      setAmountError(
        t('workspace.extra.financePagesDeep.creditExceedsCapError', {
          cap: formatMoney(totalMinor, currency, { locale }),
          remaining: formatMoney(remainingInvoiceCapMinor, currency, { locale }),
        }),
      )
      return
    }
    const cleanSummary = summary.trim()
    if (!cleanSummary) {
      setSubmitError(t('workspace.extra.financePagesDeep.lineSummaryRequiredError'))
      return
    }

    setAmountError(null)
    setSubmitError(null)
    setIsSubmitting(true)

    let createdLineItemId: string | undefined
    try {
      if (applyToRental || !createFormalCreditNote) {
        const line = await addCharge.mutateAsync({
          kind: 'discount',
          description: createFormalCreditNote
            ? `Credit ${suggestedNumber}: ${cleanSummary}`.slice(0, 200)
            : cleanSummary.slice(0, 200),
          quantity: 1,
          unitAmountMinor: -parsedSubtotalMinor,
          amountMinor: -parsedSubtotalMinor,
          isTaxable: applyTax,
          sortOrder: lineCount + 1,
        })
        createdLineItemId = line.id
      }

      if (createFormalCreditNote) {
        const today = toIsoDateInTimeZone(new Date(), timeZone)
        const customerGstin = await fetchCustomerTaxIdentifier(customerId).catch(() => null)
        const resolvedTaxLabel = resolveDefaultTaxLabel(
          organization.country_code,
          taxLabel ?? settingsQuery.data?.tax_label,
        )
        const defaultSacCode =
          organization.country_code?.trim().toUpperCase() === 'IN' ? '996601' : ''

        await createInvoice.mutateAsync({
          rentalId,
          customerId,
          documentType: 'credit_note',
          invoiceNumber: suggestedNumber,
          status: 'issued',
          currency,
          issuedOn: today,
          dueOn: null,
          subtotalMinor: parsedSubtotalMinor,
          taxRateBps: applyTax ? taxRateBps : 0,
          taxMinor,
          totalMinor: creditTotalMinor,
          taxLabel: applyTax ? resolvedTaxLabel : null,
          lineSummary: cleanSummary,
          notes: notes.trim() || null,
          sacCode: defaultSacCode || null,
          placeOfSupply: organization.region ?? null,
          gstMode: applyTax ? 'auto' : 'none',
          sellerGstin: organization.tax_identifier ?? null,
          customerGstin: customerGstin ?? null,
          lineItems: [
            {
              description: cleanSummary,
              sacCode: defaultSacCode || null,
              quantity: 1,
              unitAmountMinor: parsedSubtotalMinor,
              amountMinor: parsedSubtotalMinor,
              taxable: applyTax,
            },
          ],
          ...(createdLineItemId ? { rentalLineItemId: createdLineItemId } : {}),
        })
      }

      if (createdLineItemId) {
        await invalidateRentals(queryClient, organization.id)
      }

      toast.success(
        t('workspace.extra.rentalOps.creditNotePassedToast'),
        createFormalCreditNote
          ? t('workspace.extra.rentalOps.creditNotePassedDesc', {
              number: suggestedNumber,
              amount: formatMoney(creditTotalMinor, currency, { locale }),
            })
          : formatMoney(creditTotalMinor, currency, { locale }),
      )
      onOpenChange(false)
    } catch (failure) {
      if (createdLineItemId) {
        await removeCharge(createdLineItemId).catch(() => {})
      }
      const message = toErrorMessage(failure)
      setSubmitError(message)
      toast.error(t('workspace.extra.rentalOps.couldNotPassCreditNote'), message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.passCreditNoteTitle')}
        description={t('workspace.extra.rentalOps.passCreditNoteDesc', {
          reference: rentalReference,
          customer: customerName ?? '',
          plate: vehiclePlate ?? '',
        })}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={isSubmitting}
              disabled={!hasValidSubtotal}
            >
              {t('workspace.extra.rentalOps.passCreditNoteBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Field
            label={
              applyTax
                ? t('workspace.extra.rentalOps.creditPreTaxAmountLabel')
                : t('workspace.extra.rentalOps.creditAmountLabel')
            }
            required
            {...(amountError ? { error: amountError } : {})}
            hint={t('workspace.extra.rentalOps.creditMaxHint', {
              max: formatMoney(maxPreTaxDiscountMinor, currency, { locale }),
            })}
          >
            <Input
              value={amountInput}
              inputMode="decimal"
              autoFocus
              prefix={getCurrencySymbol(currency, locale)}
              placeholder={formatCurrencyZeroPlaceholder(currency)}
              onChange={(event) => {
                setAmountInput(event.target.value)
                if (amountError) setAmountError(null)
                if (submitError) setSubmitError(null)
              }}
            />
          </Field>

          <Field label={t('workspace.extra.rentalOps.creditReasonLabel')} required>
            <Input
              maxLength={200}
              value={summary}
              onChange={(event) => {
                setSummary(event.target.value)
                if (submitError) setSubmitError(null)
              }}
              placeholder={t('workspace.extra.rentalOps.creditReasonPlaceholder')}
            />
          </Field>

          <Field label={t('workspace.ui.notes')}>
            <Textarea
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={t('workspace.extra.rentalOps.creditNotesPlaceholder')}
            />
          </Field>

          {createFormalCreditNote ? (
            <label className="bg-surface-muted border-line flex items-start gap-2.5 rounded-md border p-3 text-[0.8125rem]">
              <input
                type="checkbox"
                checked={applyToRental}
                onChange={(event) => setApplyToRental(event.target.checked)}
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

          {hasValidSubtotal ? (
            <div className="border-line bg-surface-muted/60 space-y-1.5 rounded-lg border p-3.5 text-[0.8125rem]">
              {createFormalCreditNote ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t('workspace.extra.rentalOps.creditNoteNumberLabel')}
                  </span>
                  <span className="identifier text-ink font-medium">{suggestedNumber}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">
                  {t('workspace.extra.rentalOps.creditDiscountLabel')}
                </span>
                <span className="numeric text-ink font-medium">
                  −{formatMoney(parsedSubtotalMinor, currency, { locale })}
                </span>
              </div>
              {applyTax ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {t('workspace.extra.rentalOps.taxWithRateLabel', {
                      rate: formatTaxRate(taxRateBps),
                    })}
                  </span>
                  <span className="numeric text-ink">
                    −{formatMoney(taxMinor, currency, { locale })}
                  </span>
                </div>
              ) : null}
              <div className="border-line flex items-center justify-between gap-2 border-t pt-1.5">
                <span className="text-ink font-semibold">
                  {t('workspace.extra.rentalOps.updatedContractTotal')}
                </span>
                <span className="numeric text-ink font-semibold">
                  {formatMoney(projectedRentalTotalMinor, currency, { locale })}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">
                  {projectedBalanceDueMinor < 0
                    ? t('workspace.extra.rentalOps.overpaidCreditBalanceLabel')
                    : t('workspace.extra.rentalOps.updatedBalanceDueLabel')}
                </span>
                <span
                  className={
                    projectedBalanceDueMinor < 0
                      ? 'numeric text-brand-700 font-semibold'
                      : 'numeric text-ink font-semibold'
                  }
                >
                  {formatMoney(Math.abs(projectedBalanceDueMinor), currency, { locale })}
                </span>
              </div>
            </div>
          ) : null}

          {createFormalCreditNote ? (
            <p className="text-ink-subtle text-xs">
              <Link
                to={`${paths.invoiceNew}?rentalId=${rentalId}&type=credit_note`}
                className="text-brand-700 font-medium hover:underline"
              >
                {t('workspace.extra.rentalOps.openFullCreditNoteFormLink')}
              </Link>
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
