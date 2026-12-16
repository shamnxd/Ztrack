import { Download, Printer, Share2 } from 'lucide-react'

import { Button, Dialog, DialogContent } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type { Organization, Quotation } from '@/types/database'

import {
  formatQuotationDate,
  formatQuotationPrice,
  parseQuotationItems,
  splitQuotationTermsLines,
} from '../schemas'

export interface QuotationPreviewDialogProps {
  readonly quotation: Quotation | null
  readonly organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>
  readonly logoUrl?: string | null
  readonly sealUrl?: string | null
  readonly signatureUrl?: string | null
  readonly isGeneratingPdf?: boolean
  readonly onClose: () => void
  readonly onDownloadPdf: (quotation: Quotation) => void
  readonly onPrintPdf: (quotation: Quotation) => void
  readonly onSharePdf: (quotation: Quotation) => void
}

/**
 * In-app quotation viewer rendering the exact `QUOTATION` layout from
 * `Quotation_Al yusr 2.pdf` so staff can review, print, download, or share
 * immediately without needing a browser download first.
 */
export function QuotationPreviewDialog({
  quotation,
  organization,
  logoUrl,
  sealUrl,
  signatureUrl,
  isGeneratingPdf = false,
  onClose,
  onDownloadPdf,
  onPrintPdf,
  onSharePdf,
}: QuotationPreviewDialogProps) {
  const { t } = useAppTranslation()

  if (!quotation) return null

  const items = parseQuotationItems(quotation.items)
  const termsLines = splitQuotationTermsLines(quotation.terms)
  const orgEnglishName = (organization.legal_name || organization.name || '').trim().toUpperCase()
  const contactLine = [organization.phone, organization.email].filter(Boolean).join(' · ')

  return (
    <Dialog open={Boolean(quotation)} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        title={t('workspace.extra.quotations.previewTitle', { number: quotation.quotation_number })}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                isLoading={isGeneratingPdf}
                onClick={() => onPrintPdf(quotation)}
              >
                <Printer className="size-4" />
                {t('common.print')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                isLoading={isGeneratingPdf}
                onClick={() => onDownloadPdf(quotation)}
              >
                <Download className="size-4" />
                {t('workspace.extra.quotations.downloadPdf')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isGeneratingPdf}
                onClick={() => onSharePdf(quotation)}
              >
                <Share2 className="size-4" />
                {t('workspace.extra.quotations.share')}
              </Button>
            </div>
          </div>
        }
      >
        <div className="bg-surface-muted/40 rounded-md p-2 sm:p-4">
          <div className="mx-auto max-w-[680px] rounded border border-slate-200 bg-white px-6 py-7 text-slate-900 shadow-sm sm:px-9 sm:py-8">
            {/* Header */}
            <div className="mb-5 flex items-center justify-between gap-4">
              <div className="flex min-h-[44px] w-2/5 items-center">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={orgEnglishName}
                    className="max-h-14 max-w-[140px] object-contain"
                  />
                ) : null}
              </div>
              <div className="w-3/5 text-end">
                {organization.name_ar ? (
                  <p dir="rtl" className="text-base font-bold text-blue-900 sm:text-lg">
                    {organization.name_ar}
                  </p>
                ) : null}
                <p className="text-sm font-bold tracking-wide text-blue-900 sm:text-base">
                  {orgEnglishName}
                </p>
                {contactLine ? (
                  <p className="mt-0.5 text-xs text-slate-500">{contactLine}</p>
                ) : null}
              </div>
            </div>

            {/* Centered title */}
            <h2 className="mb-4 text-center text-base font-bold tracking-widest underline underline-offset-4 sm:text-lg">
              QUOTATION
            </h2>

            {/* Metadata strip */}
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-y border-slate-300 py-3 text-sm">
              <div className="space-y-1.5">
                <p>
                  <span className="font-bold">DATE:</span>{' '}
                  <span className="font-semibold">{formatQuotationDate(quotation.quote_date)}</span>
                </p>
                <p>
                  <span className="font-bold">QUOTATION NO.</span>{' '}
                  <span className="font-semibold">{quotation.quotation_number}</span>
                </p>
              </div>
              <div className="text-end">
                <p>
                  <span className="font-bold">To :</span>{' '}
                  <span className="font-semibold">{quotation.recipient_name}</span>
                </p>
                {quotation.recipient_name_ar ? (
                  <p dir="rtl" className="mt-0.5 text-sm font-semibold">
                    {quotation.recipient_name_ar}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Pricing table */}
            <div className="mb-5 overflow-x-auto">
              <table className="w-full border-collapse border border-slate-700 text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="w-16 border border-slate-700 px-2 py-2 text-center text-xs font-bold uppercase">
                      SL NO.
                    </th>
                    <th className="border border-slate-700 px-3 py-2 text-center text-xs font-bold uppercase">
                      VEHICLE MODEL
                    </th>
                    <th className="w-28 border border-slate-700 px-2 py-2 text-center text-xs font-bold uppercase">
                      UNIT
                    </th>
                    <th className="w-32 border border-slate-700 px-2 py-2 text-center text-xs font-bold uppercase">
                      {`PRICE (${quotation.currency})`}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, idx) => (
                    <tr key={`${idx}-${item.vehicle_model}`}>
                      <td className="border border-slate-700 px-2 py-2 text-center">{idx + 1}</td>
                      <td className="border border-slate-700 px-3 py-2">{item.vehicle_model}</td>
                      <td className="border border-slate-700 px-2 py-2 text-center">{item.unit}</td>
                      <td className="border border-slate-700 px-2 py-2 text-center font-semibold tabular-nums">
                        {formatQuotationPrice(item.price_minor, quotation.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Terms and conditions */}
            {termsLines.length > 0 ? (
              <div className="mb-5 space-y-1 text-sm">
                <h3 className="mb-1.5 font-bold underline underline-offset-4">
                  Terms and conditions
                </h3>
                {termsLines.map((line, index) => (
                  <p key={index} className="leading-relaxed">
                    {line}
                  </p>
                ))}
              </div>
            ) : null}

            {/* Optional notes */}
            {quotation.notes ? (
              <div className="mb-5 border-t border-slate-200 pt-2.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-700">Notes: </span>
                <span>{quotation.notes}</span>
              </div>
            ) : null}

            {/* Stamp & signature */}
            {sealUrl || signatureUrl ? (
              <div className="mt-6 flex flex-wrap items-end gap-5">
                {sealUrl ? (
                  <img
                    src={sealUrl}
                    alt="Agency stamp"
                    className="max-h-[7.5rem] max-w-[180px] object-contain"
                  />
                ) : null}
                {signatureUrl ? (
                  <img
                    src={signatureUrl}
                    alt="Agency signature"
                    className="max-h-[5.25rem] max-w-[180px] object-contain"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
