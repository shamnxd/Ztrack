import { Download, Printer, Settings2, Share2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import {
  Button,
  Dialog,
  DialogContent,
  PdfShareDialog,
  type PdfShareTarget,
  Select,
  useToast,
} from '@/components/ui'
import { InvoicePaperPreview } from '@/features/finance/components/InvoicePaperPreview'
import { buildInvoicePdfData, type InvoiceCustomerLike } from '@/features/finance/invoice-data'
import {
  downloadInvoicePdf,
  openInvoicePdfForPrint,
  shareInvoicePdf,
} from '@/features/finance/invoice-pdf'
import {
  getInvoicePresetMeta,
  INVOICE_PRESETS,
  isInvoicePresetId,
  useResolvedInvoiceTemplatePrefs,
} from '@/features/finance/invoice-presets'
import { INVOICE_TYPE_LABELS } from '@/features/finance/invoices'
import { useRentalLineItems } from '@/features/rentals/queries'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { InvoicePresetId, InvoiceRecord, RentalBoardEntry } from '@/types/database'

export interface InvoicePreviewDialogProps {
  invoice: InvoiceRecord | null
  customer: InvoiceCustomerLike | null
  rental: RentalBoardEntry | null
  livePaidMinor: number | null
  liveDueMinor: number | null
  onClose: () => void
  onShare?: () => void
  isSharing?: boolean
}

export function InvoicePreviewDialog({
  invoice,
  customer,
  rental,
  livePaidMinor,
  liveDueMinor,
  onClose,
  onShare,
  isSharing = false,
}: InvoicePreviewDialogProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const { data: settings } = useOrganizationSettings()
  const { logoUrl, signatureUrl, sealUrl } = useOrganizationBrandingMedia(organization)
  const resolvedPrefs = useResolvedInvoiceTemplatePrefs(settings, organization.id)
  const toast = useToast()

  const { data: rentalLineItems } = useRentalLineItems(
    invoice?.document_type === 'tax_invoice' ? (invoice.rental_id ?? undefined) : undefined,
  )

  const [override, setOverride] = useState<{
    invoiceId: string
    preset: InvoicePresetId
  } | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'print' | 'share' | null>(null)
  const [localShareTarget, setLocalShareTarget] = useState<PdfShareTarget | null>(null)

  const previewPreset =
    invoice && override && override.invoiceId === invoice.id
      ? override.preset
      : resolvedPrefs.invoicePreset

  if (!invoice) return null

  const data = buildInvoicePdfData({
    invoice,
    organization,
    customer,
    customerNameFallback: customer?.display_name ?? 'Customer',
    rental,
    rentalLineItems,
    livePaidMinor,
    liveDueMinor,
    templatePrefs: {
      ...resolvedPrefs,
      invoicePreset: previewPreset,
    },
    logoUrl: logoUrl ?? null,
    signatureUrl,
    sealUrl,
  })

  const presetMeta = getInvoicePresetMeta(data.preset)

  const anySharing = isSharing || busyAction === 'share'

  async function handlePdf(action: 'download' | 'print') {
    setBusyAction(action)
    try {
      if (action === 'download') {
        await downloadInvoicePdf(data)
      } else {
        await openInvoicePdfForPrint(data)
      }
    } catch (err) {
      toast.error('Could not generate invoice PDF', toErrorMessage(err))
    } finally {
      setBusyAction(null)
    }
  }

  async function handleShare() {
    if (onShare) {
      onShare()
      return
    }
    setBusyAction('share')
    try {
      const target = await shareInvoicePdf(data, {
        amountLabel: formatMoney(data.totalMinor, data.currency, {
          locale: activeLocale || organization.locale,
        }),
        documentLabel: INVOICE_TYPE_LABELS[data.documentType],
      })
      if (target) setLocalShareTarget(target)
    } catch (err) {
      toast.error('Could not generate invoice PDF', toErrorMessage(err))
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <>
      <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          title={`${INVOICE_TYPE_LABELS[invoice.document_type]} ${invoice.invoice_number}`}
          description={`Template: ${presetMeta.name}`}
          size="xl"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <Link
                to={`${paths.settings}#invoices`}
                onClick={onClose}
                className="text-ink-subtle hover:text-ink inline-flex items-center gap-1.5 text-xs underline-offset-2 hover:underline"
              >
                <Settings2 className="size-3.5" aria-hidden="true" />
                Customize default template in Settings
              </Link>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  onClick={onClose}
                  disabled={busyAction !== null || isSharing}
                >
                  {t('common.close')}
                </Button>
                <Button
                  variant="secondary"
                  isLoading={busyAction === 'print'}
                  disabled={busyAction === 'download' || anySharing}
                  onClick={() => void handlePdf('print')}
                >
                  <Printer className="size-4" aria-hidden="true" />
                  {t('common.print')}
                </Button>
                <Button
                  variant="secondary"
                  isLoading={anySharing}
                  disabled={busyAction !== null && busyAction !== 'share'}
                  onClick={() => void handleShare()}
                >
                  <Share2 className="size-4" aria-hidden="true" />
                  {t('common.share')}
                </Button>
                <Button
                  variant="primary"
                  isLoading={busyAction === 'download'}
                  disabled={busyAction === 'print' || anySharing}
                  onClick={() => void handlePdf('download')}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t('common.downloadPdf')}
                </Button>
              </div>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="bg-surface-muted/60 border-line flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
              <span className="text-ink-muted">
                Previewing <strong className="text-ink">{presetMeta.name}</strong>
                {previewPreset !== resolvedPrefs.invoicePreset ? ' (temporary preview)' : ''}
              </span>
              <div className="w-60">
                <Select
                  aria-label="Invoice template preset"
                  value={previewPreset}
                  options={INVOICE_PRESETS.map((preset) => ({
                    value: preset.id,
                    label: preset.name,
                  }))}
                  onChange={(e) => {
                    if (isInvoicePresetId(e.target.value)) {
                      setOverride({ invoiceId: invoice.id, preset: e.target.value })
                    }
                  }}
                />
              </div>
            </div>

            <InvoicePaperPreview data={data} />
          </div>
        </DialogContent>
      </Dialog>

      <PdfShareDialog target={localShareTarget} onClose={() => setLocalShareTarget(null)} />
    </>
  )
}
