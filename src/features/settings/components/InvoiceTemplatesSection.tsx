import { useQueryClient } from '@tanstack/react-query'
import { Check, Download, ExternalLink, Eye, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import {
  Button,
  Card,
  CardBody,
  Dialog,
  DialogContent,
  Field,
  Input,
  SaveBar,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui'
import { InvoicePaperPreview } from '@/features/finance/components/InvoicePaperPreview'
import { buildInvoicePdfData, type InvoicePdfData } from '@/features/finance/invoice-data'
import { downloadInvoicePdf, openInvoicePdfForPrint } from '@/features/finance/invoice-pdf'
import { saveInvoiceTemplatePrefs } from '@/features/finance/invoice-preset-api'
import {
  DEFAULT_CREDIT_NOTE_PREFIX,
  DEFAULT_INVOICE_PREFIX,
  DEFAULT_INVOICE_PRESET,
  INVOICE_PRESETS,
  type InvoiceTemplatePreferences,
  getInvoicePresetMeta,
  normalizeInvoicePrefix,
  sanitizeInvoiceStartNumber,
  useResolvedInvoiceTemplatePrefs,
} from '@/features/finance/invoice-presets'
import { formatInvoiceNumberSample } from '@/features/finance/invoices'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { isAgencyTaxEnabled, resolveDefaultTaxLabel } from '@/lib/money/tax'
import { queryKeys } from '@/lib/query/keys'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import { useNow } from '@/lib/utils/useNow'
import type { InvoicePresetId } from '@/types/database'

export interface InvoiceTemplatesSectionProps {
  canEdit: boolean
  onDirtyChange?: (dirty: boolean) => void
}

interface DraftEdits {
  invoicePreset?: InvoicePresetId
  invoicePaymentDetails?: string
  invoiceFooter?: string
  invoicePrefixRaw?: string
  creditNotePrefixRaw?: string
  invoiceStartNumberRaw?: string
  invoiceIncludeYear?: boolean
}

function buildSampleDataForPreset(
  baseData: Omit<InvoicePdfData, 'preset'>,
  preset: InvoicePresetId,
): InvoicePdfData {
  return {
    ...baseData,
    preset,
  }
}

export function InvoiceTemplatesSection({ canEdit, onDirtyChange }: InvoiceTemplatesSectionProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const { data: settings } = useOrganizationSettings()
  const { logoUrl, signatureUrl, sealUrl } = useOrganizationBrandingMedia(organization)
  const savedPrefs = useResolvedInvoiceTemplatePrefs(settings, organization.id)
  const queryClient = useQueryClient()
  const toast = useToast()
  const nowMs = useNow()

  const [edits, setEdits] = useState<DraftEdits>({})
  const [viewingPreset, setViewingPreset] = useState<InvoicePresetId | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [pdfAction, setPdfAction] = useState<'download' | 'open' | null>(null)

  const draft: InvoiceTemplatePreferences = useMemo(
    () => ({
      invoicePreset: edits.invoicePreset ?? savedPrefs.invoicePreset,
      invoicePaymentDetails: edits.invoicePaymentDetails ?? savedPrefs.invoicePaymentDetails,
      invoiceFooter: edits.invoiceFooter ?? savedPrefs.invoiceFooter,
      invoicePrefix: normalizeInvoicePrefix(
        edits.invoicePrefixRaw ?? savedPrefs.invoicePrefix,
        DEFAULT_INVOICE_PREFIX,
      ),
      creditNotePrefix: normalizeInvoicePrefix(
        edits.creditNotePrefixRaw ?? savedPrefs.creditNotePrefix,
        DEFAULT_CREDIT_NOTE_PREFIX,
      ),
      invoiceStartNumber: sanitizeInvoiceStartNumber(
        edits.invoiceStartNumberRaw ?? savedPrefs.invoiceStartNumber,
      ),
      invoiceIncludeYear: edits.invoiceIncludeYear ?? savedPrefs.invoiceIncludeYear,
    }),
    [edits, savedPrefs],
  )

  const invoicePrefixInput = edits.invoicePrefixRaw ?? savedPrefs.invoicePrefix
  const creditNotePrefixInput = edits.creditNotePrefixRaw ?? savedPrefs.creditNotePrefix
  const startNumberInput = edits.invoiceStartNumberRaw ?? String(savedPrefs.invoiceStartNumber)

  const isDirty =
    draft.invoicePreset !== savedPrefs.invoicePreset ||
    draft.invoicePaymentDetails.trim() !== savedPrefs.invoicePaymentDetails.trim() ||
    draft.invoiceFooter.trim() !== savedPrefs.invoiceFooter.trim() ||
    draft.invoicePrefix !== savedPrefs.invoicePrefix ||
    draft.creditNotePrefix !== savedPrefs.creditNotePrefix ||
    draft.invoiceStartNumber !== savedPrefs.invoiceStartNumber ||
    draft.invoiceIncludeYear !== savedPrefs.invoiceIncludeYear

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  const sampleInvoiceNumber = useMemo(
    () =>
      formatInvoiceNumberSample('tax_invoice', {
        invoicePrefix: draft.invoicePrefix,
        creditNotePrefix: draft.creditNotePrefix,
        startingNumber: draft.invoiceStartNumber,
        includeYear: draft.invoiceIncludeYear,
      }),
    [
      draft.invoicePrefix,
      draft.creditNotePrefix,
      draft.invoiceStartNumber,
      draft.invoiceIncludeYear,
    ],
  )

  const sampleCreditNoteNumber = useMemo(
    () =>
      formatInvoiceNumberSample('credit_note', {
        invoicePrefix: draft.invoicePrefix,
        creditNotePrefix: draft.creditNotePrefix,
        startingNumber: draft.invoiceStartNumber,
        includeYear: draft.invoiceIncludeYear,
      }),
    [
      draft.invoicePrefix,
      draft.creditNotePrefix,
      draft.invoiceStartNumber,
      draft.invoiceIncludeYear,
    ],
  )

  const sampleBaseData = useMemo(() => {
    const taxEnabled = isAgencyTaxEnabled(settings)
    const taxRateBps = taxEnabled ? (settings?.tax_rate_bps ?? 0) : 0
    const taxLabel = taxEnabled
      ? resolveDefaultTaxLabel(organization.country_code, settings?.tax_label)
      : null
    const subtotalMinor = 150_000
    const taxMinor = Math.round((subtotalMinor * taxRateBps) / 10_000)
    const today = toIsoDateInTimeZone(new Date(nowMs), organization.time_zone)
    const due = toIsoDateInTimeZone(new Date(nowMs + 7 * 86_400_000), organization.time_zone)
    const stampIso = new Date(nowMs).toISOString()

    return buildInvoicePdfData({
      invoice: {
        id: 'sample-preview',
        organization_id: organization.id,
        rental_id: null,
        rental_line_item_id: null,
        customer_id: 'sample-customer',
        document_type: 'tax_invoice',
        invoice_number: sampleInvoiceNumber,
        status: 'issued',
        currency: organization.default_currency,
        issued_on: today,
        due_on: due,
        subtotal_minor: subtotalMinor,
        tax_rate_bps: taxRateBps,
        tax_minor: taxMinor,
        total_minor: subtotalMinor + taxMinor,
        tax_label: taxLabel,
        line_summary: t('workspace.extra.workspaceOpsDeep.sampleRentalSummary'),
        notes: t('workspace.extra.workspaceOpsDeep.sampleThankYouNote'),
        voided_at: null,
        created_by: null,
        created_at: stampIso,
        updated_at: stampIso,
      },
      organization,
      customerNameFallback: t('workspace.extra.workspaceOpsDeep.sampleCustomerName'),
      rentalRefFallback: `${settings?.rental_reference_prefix ?? 'RNT'}-0001`,
      rentalLineItems: [
        {
          id: 'line-1',
          organization_id: organization.id,
          rental_id: 'sample-rental',
          kind: 'base_rental',
          description: t('workspace.extra.workspaceOpsDeep.sampleLine1Desc'),
          quantity: 4,
          unit_amount_minor: 32_500,
          amount_minor: 130_000,
          currency: organization.default_currency,
          is_taxable: true,
          sort_order: 1,
          created_by: null,
          created_at: stampIso,
          updated_at: stampIso,
        },
        {
          id: 'line-2',
          organization_id: organization.id,
          rental_id: 'sample-rental',
          kind: 'delivery',
          description: t('workspace.extra.workspaceOpsDeep.sampleLine2Desc'),
          quantity: 1,
          unit_amount_minor: 20_000,
          amount_minor: 20_000,
          currency: organization.default_currency,
          is_taxable: true,
          sort_order: 2,
          created_by: null,
          created_at: stampIso,
          updated_at: stampIso,
        },
      ],
      livePaidMinor: 50_000,
      liveDueMinor: subtotalMinor + taxMinor - 50_000,
      templatePrefs: draft,
      logoUrl: logoUrl ?? null,
      signatureUrl,
      sealUrl,
    })
  }, [organization, settings, draft, sampleInvoiceNumber, logoUrl, signatureUrl, sealUrl, nowMs, t])

  async function handleSave() {
    setIsSaving(true)
    try {
      const result = await saveInvoiceTemplatePrefs(organization.id, draft)
      setEdits({})
      if (result.savedToDatabase) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.organizationSettings(organization.id),
        })
      }
      toast.success(
        t('workspace.extra.workspaceOpsDeep.invoiceSettingsSavedToast'),
        result.savedToDatabase
          ? t('workspace.extra.workspaceOpsDeep.invoiceSettingsSavedDbDesc')
          : t('workspace.extra.workspaceOpsDeep.invoiceSettingsSavedLocalDesc'),
      )
    } catch (err) {
      toast.error(
        t('workspace.extra.workspaceOpsDeep.couldNotSaveInvoiceSettings'),
        toErrorMessage(err),
      )
    } finally {
      setIsSaving(false)
    }
  }

  function handleDiscard() {
    setEdits({})
  }

  async function handlePdfAction(preset: InvoicePresetId, action: 'download' | 'open') {
    setPdfAction(action)
    const pdfData = buildSampleDataForPreset(sampleBaseData, preset)
    try {
      if (action === 'download') {
        await downloadInvoicePdf(pdfData)
      } else {
        await openInvoicePdfForPrint(pdfData)
      }
    } catch (err) {
      toast.error(
        t('workspace.extra.workspaceOpsDeep.couldNotGenerateSamplePdf'),
        toErrorMessage(err),
      )
    } finally {
      setPdfAction(null)
    }
  }

  const modalData = viewingPreset ? buildSampleDataForPreset(sampleBaseData, viewingPreset) : null
  const modalPresetMeta = viewingPreset ? getInvoicePresetMeta(viewingPreset) : null

  return (
    <div className="space-y-6">
      <Card>
        <CardBody className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-ink text-sm font-semibold">
                {t('workspace.extra.workspaceOpsDeep.pdfLayoutPresetTitle')}
              </h3>
              <p className="text-ink-subtle text-xs">
                {t('workspace.extra.workspaceOpsDeep.pdfLayoutPresetDesc')}
              </p>
            </div>
            {canEdit && draft.invoicePreset !== DEFAULT_INVOICE_PRESET ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  setEdits((prev) => ({
                    ...prev,
                    invoicePreset: DEFAULT_INVOICE_PRESET,
                  }))
                }
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('workspace.extra.workspaceOpsDeep.defaultBtn')}
              </Button>
            ) : null}
          </div>

          <div
            role="radiogroup"
            aria-label={t('workspace.extra.workspaceOpsDeep.invoicePdfTemplateAria')}
            className="grid gap-3 sm:grid-cols-2"
          >
            {INVOICE_PRESETS.map((preset) => {
              const selected = draft.invoicePreset === preset.id
              const cardData = buildSampleDataForPreset(sampleBaseData, preset.id)

              return (
                <div
                  key={preset.id}
                  className={cn(
                    'flex flex-col gap-3 rounded-lg border p-3 transition',
                    selected
                      ? 'border-brand-600 bg-brand-50/40 shadow-2xs'
                      : 'border-line bg-surface hover:border-ink-subtle/50',
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={preset.name}
                    disabled={!canEdit}
                    onClick={() =>
                      setEdits((prev) => ({
                        ...prev,
                        invoicePreset: preset.id,
                      }))
                    }
                    className={cn(
                      'flex flex-col gap-3 text-start',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 rounded',
                      !canEdit && 'cursor-not-allowed opacity-70',
                    )}
                  >
                    {/* Scaled real miniature invoice preview */}
                    <div
                      aria-hidden="true"
                      className="relative h-52 w-full overflow-hidden rounded border border-slate-200 bg-white shadow-2xs sm:h-56"
                    >
                      <div className="pointer-events-none w-[680px] origin-top-left scale-[0.41] select-none sm:scale-[0.47]">
                        <InvoicePaperPreview data={cardData} className="border-0 shadow-none" />
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white/95 to-transparent" />
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-ink text-sm font-semibold">{preset.name}</p>
                        <p className="text-ink-muted mt-0.5 text-xs">{preset.tagline}</p>
                      </div>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                          selected
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-line bg-surface text-transparent',
                        )}
                      >
                        <Check className="size-3" />
                      </span>
                    </div>
                  </button>

                  <div className="border-line flex items-center justify-end border-t pt-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('workspace.extra.workspaceOpsDeep.viewNamedAria', {
                        name: preset.name,
                      })}
                      onClick={() => setViewingPreset(preset.id)}
                    >
                      <Eye className="size-3.5" aria-hidden="true" />
                      {t('workspace.extra.workspaceOpsDeep.viewBtn')}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-4">
          <div>
            <h3 className="text-ink text-sm font-semibold">
              {t('workspace.extra.workspaceOpsDeep.invoiceNumberingTitle')}
            </h3>
            <p className="text-ink-subtle text-xs">
              {t('workspace.extra.workspaceOpsDeep.invoiceNumberingDesc')}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.workspaceOpsDeep.invoicePrefixLabel')}
              hint={t('workspace.extra.workspaceOpsDeep.invoicePrefixHint')}
            >
              <Input
                disabled={!canEdit}
                maxLength={12}
                placeholder="INV"
                value={invoicePrefixInput}
                onChange={(e) =>
                  setEdits((prev) => ({
                    ...prev,
                    invoicePrefixRaw: e.target.value.toUpperCase(),
                  }))
                }
              />
            </Field>

            <Field
              label={t('workspace.extra.workspaceOpsDeep.creditNotePrefixLabel')}
              hint={t('workspace.extra.workspaceOpsDeep.creditNotePrefixHint')}
            >
              <Input
                disabled={!canEdit}
                maxLength={12}
                placeholder="CN"
                value={creditNotePrefixInput}
                onChange={(e) =>
                  setEdits((prev) => ({
                    ...prev,
                    creditNotePrefixRaw: e.target.value.toUpperCase(),
                  }))
                }
              />
            </Field>

            <Field
              label={t('workspace.extra.workspaceOpsDeep.startingNumberLabel')}
              hint={t('workspace.extra.workspaceOpsDeep.startingNumberHint')}
            >
              <Input
                type="number"
                min={1}
                max={999999}
                disabled={!canEdit}
                value={startNumberInput}
                onChange={(e) =>
                  setEdits((prev) => ({
                    ...prev,
                    invoiceStartNumberRaw: e.target.value,
                  }))
                }
              />
            </Field>
          </div>

          <div className="border-line bg-surface-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-ink text-xs font-medium">
                {t('workspace.extra.workspaceOpsDeep.includeYearInDocNumber')}
              </p>
              <p className="text-ink-subtle text-xs">
                {t('workspace.extra.workspaceOpsDeep.previewFormatPrefix')}{' '}
                <code className="text-ink font-semibold">{sampleInvoiceNumber}</code>{' '}
                {t('workspace.extra.workspaceOpsDeep.andConjunction')}{' '}
                <code className="text-ink font-semibold">{sampleCreditNoteNumber}</code>
              </p>
            </div>
            <Switch
              aria-label={t('workspace.extra.workspaceOpsDeep.includeYearInInvoiceNumberAria')}
              disabled={!canEdit}
              checked={draft.invoiceIncludeYear}
              onChange={(e) =>
                setEdits((prev) => ({
                  ...prev,
                  invoiceIncludeYear: e.target.checked,
                }))
              }
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-4">
          <div>
            <h3 className="text-ink text-sm font-semibold">
              {t('workspace.extra.workspaceOpsDeep.defaultRemittanceFooterTitle')}
            </h3>
            <p className="text-ink-subtle text-xs">
              {t('workspace.extra.workspaceOpsDeep.defaultRemittanceFooterDesc')}
            </p>
          </div>

          <Field
            label={t('workspace.extra.workspaceOpsDeep.paymentDetailsLabel')}
            hint={t('workspace.extra.workspaceOpsDeep.paymentDetailsHint')}
          >
            <Textarea
              rows={3}
              disabled={!canEdit}
              placeholder={t('workspace.extra.workspaceOpsDeep.paymentDetailsPlaceholder')}
              value={draft.invoicePaymentDetails}
              onChange={(e) =>
                setEdits((prev) => ({ ...prev, invoicePaymentDetails: e.target.value }))
              }
            />
          </Field>

          <Field
            label={t('workspace.extra.workspaceOpsDeep.invoiceFooterNoteLabel')}
            hint={t('workspace.extra.workspaceOpsDeep.invoiceFooterNoteHint')}
          >
            <Textarea
              rows={2}
              disabled={!canEdit}
              placeholder={t('workspace.extra.workspaceOpsDeep.invoiceFooterNotePlaceholder')}
              value={draft.invoiceFooter}
              onChange={(e) => setEdits((prev) => ({ ...prev, invoiceFooter: e.target.value }))}
            />
          </Field>

          {canEdit && isDirty ? (
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" disabled={isSaving} onClick={handleDiscard}>
                {t('workspace.extra.workspaceOpsDeep.discardBtn')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isSaving}
                onClick={() => void handleSave()}
              >
                {t('workspace.extra.workspaceOpsDeep.saveInvoiceSettingsBtn')}
              </Button>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {canEdit ? (
        <SaveBar
          isDirty={isDirty}
          isSaving={isSaving}
          message={t('workspace.extra.workspaceOpsDeep.unsavedInvoiceChangesMsg')}
          saveLabel={t('workspace.extra.workspaceOpsDeep.saveInvoiceSettingsBtn')}
          onDiscard={handleDiscard}
          onSave={() => void handleSave()}
        />
      ) : null}

      {modalData && modalPresetMeta && viewingPreset ? (
        <Dialog open={true} onOpenChange={(open) => !open && setViewingPreset(null)}>
          <DialogContent
            title={modalPresetMeta.name}
            description={modalPresetMeta.tagline}
            size="xl"
            footer={
              <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
                <Button variant="ghost" onClick={() => setViewingPreset(null)}>
                  {t('workspace.extra.workspaceOpsDeep.closeBtn')}
                </Button>
                <Button
                  variant="secondary"
                  isLoading={pdfAction === 'open'}
                  disabled={pdfAction === 'download'}
                  onClick={() => void handlePdfAction(viewingPreset, 'open')}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  {t('workspace.extra.workspaceOpsDeep.openPdfBtn')}
                </Button>
                <Button
                  variant="primary"
                  isLoading={pdfAction === 'download'}
                  disabled={pdfAction === 'open'}
                  onClick={() => void handlePdfAction(viewingPreset, 'download')}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t('workspace.extra.workspaceOpsDeep.downloadSamplePdfBtn')}
                </Button>
              </div>
            }
          >
            <div className="overflow-x-auto">
              <InvoicePaperPreview data={modalData} className="min-w-[540px]" />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
