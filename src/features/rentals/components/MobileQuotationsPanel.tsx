import { ArrowRight, Download, Eye, FilePlus2, Pencil, Share2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths, quotationEditPath, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Badge, PdfShareDialog, type PdfShareTarget, Skeleton, useToast } from '@/components/ui'
import { QuotationPreviewDialog } from '@/features/quotations/components/QuotationPreviewDialog'
import { useQuotations } from '@/features/quotations/queries'
import {
  downloadQuotationPdf,
  openQuotationPdfForPrint,
  shareQuotationPdf,
  viewQuotationPdfInTab,
} from '@/features/quotations/quotation-pdf'
import {
  formatQuotationDate,
  formatQuotationPrice,
  parseQuotationItems,
} from '@/features/quotations/schemas'
import { useOrganizationBrandingMedia } from '@/features/workspace/useOrganizationLogo'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { Quotation } from '@/types/database'

type QuotationFilter = 'all' | 'open' | 'converted'

export interface MobileQuotationsPanelProps {
  search: string
}

export function MobileQuotationsPanel({ search }: MobileQuotationsPanelProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const organization = useOrganization()
  const branding = useOrganizationBrandingMedia(organization)
  const canCreate = usePermission('rentals.create')
  const canUpdate = usePermission('rentals.update')

  const [filter, setFilter] = useState<QuotationFilter>('all')
  const [previewQuotation, setPreviewQuotation] = useState<Quotation | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const quotationsQuery = useQuotations(search)
  const quotations = useMemo(() => quotationsQuery.data ?? [], [quotationsQuery.data])

  const counts = useMemo(() => {
    let open = 0
    let converted = 0
    for (const q of quotations) {
      if (q.converted_rental_id) converted += 1
      else open += 1
    }
    return { all: quotations.length, open, converted }
  }, [quotations])

  const filtered = useMemo(() => {
    if (filter === 'open') return quotations.filter((q) => !q.converted_rental_id)
    if (filter === 'converted') return quotations.filter((q) => Boolean(q.converted_rental_id))
    return quotations
  }, [quotations, filter])

  const handleDownloadPdf = async (quotation: Quotation) => {
    setBusyId(quotation.id)
    try {
      await downloadQuotationPdf(quotation, organization, branding)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  const handlePrintPdf = async (quotation: Quotation) => {
    setBusyId(quotation.id)
    try {
      await openQuotationPdfForPrint(quotation, organization, branding)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  const handleSharePdf = async (quotation: Quotation) => {
    setBusyId(quotation.id)
    try {
      const target = await shareQuotationPdf(quotation, organization, branding, {
        onView: () => void viewQuotationPdfInTab(quotation, organization, branding),
      })
      if (target) setShareTarget(target)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-3">
      {/* Filter chips with counts */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'all', label: t('common.all'), count: counts.all },
            { id: 'open', label: 'Open quotes', count: counts.open },
            { id: 'converted', label: 'Converted', count: counts.converted },
          ] as const
        ).map((card) => {
          const active = filter === card.id
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setFilter(card.id)}
              className={cn(
                'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                active
                  ? 'border-brand-600 bg-brand-600 text-ink-on-brand font-semibold'
                  : 'border-line bg-surface text-ink-muted',
              )}
            >
              <span>{card.label}</span>
              <span data-numeric="" className="text-[11.5px] opacity-75">
                {card.count}
              </span>
            </button>
          )
        })}
      </div>

      {quotationsQuery.isError ? (
        <div className="mobile-v2-card rounded-[16px] p-4">
          <ErrorState
            error={quotationsQuery.error}
            onRetry={() => void quotationsQuery.refetch()}
          />
        </div>
      ) : quotationsQuery.isPending ? (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="space-y-2 p-3.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3.5 w-52" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mobile-v2-card flex flex-col items-center rounded-[16px] px-5 py-9 text-center">
          <FilePlus2 className="text-ink-subtle size-8" aria-hidden="true" />
          <p className="text-ink mt-2.5 text-[14px] font-semibold">
            {search.trim()
              ? t('workspace.extra.quotations.noMatchesTitle')
              : t('workspace.extra.quotations.emptyTitle')}
          </p>
          <p className="text-ink-muted mt-1 text-[12.5px]">
            {search.trim()
              ? t('workspace.extra.quotations.noMatchesDesc')
              : t('workspace.extra.quotations.emptyDesc')}
          </p>
          {canCreate && !search.trim() ? (
            <Link
              to={paths.quotationNew}
              className="bg-brand-600 text-ink-on-brand mt-3.5 inline-flex h-9 items-center gap-1.5 rounded-[12px] px-3.5 text-[13px] font-semibold"
            >
              <FilePlus2 className="size-3.5" aria-hidden="true" />
              <span>{t('workspace.extra.quotations.newQuotation')}</span>
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          {filtered.map((quotation) => {
            const items = parseQuotationItems(quotation.items)
            const totalMinor = items.reduce((sum, item) => sum + item.price_minor, 0)
            const isBusy = busyId === quotation.id

            return (
              <div key={quotation.id} className="space-y-2 px-3.5 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewQuotation(quotation)}
                        className="text-brand-800 text-[13.5px] font-semibold hover:underline"
                      >
                        {quotation.quotation_number}
                      </button>
                      <span className="text-ink-subtle text-[11.5px]">
                        {formatQuotationDate(quotation.quote_date)}
                      </span>
                      {quotation.converted_rental_id ? (
                        <Badge tone="positive">Converted</Badge>
                      ) : null}
                    </div>
                    <p className="text-ink mt-0.5 truncate text-[13px] font-medium">
                      {quotation.recipient_name}
                    </p>
                    {items.length > 0 ? (
                      <p className="text-ink-muted truncate text-[11.5px]">
                        {items.map((item) => `${item.vehicle_model} (${item.unit})`).join(' · ')}
                      </p>
                    ) : null}
                  </div>
                  <span data-numeric="" className="text-ink shrink-0 text-[13.5px] font-semibold">
                    {`${quotation.currency} ${formatQuotationPrice(totalMinor, quotation.currency)}`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {quotation.converted_rental_id ? (
                    <Link
                      to={rentalDetailPath(quotation.converted_rental_id)}
                      className="bg-positive-50 text-positive-700 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                    >
                      <span>{t('workspace.extra.quotations.viewRental')}</span>
                      <ArrowRight className="size-3 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  ) : canCreate ? (
                    <Link
                      to={`${paths.rentalNew}?quotationId=${quotation.id}`}
                      className="bg-brand-50 text-brand-800 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                    >
                      <span>{t('workspace.extra.quotations.createRental')}</span>
                      <ArrowRight className="size-3 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setPreviewQuotation(quotation)}
                    className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                  >
                    <Eye className="size-3" aria-hidden="true" />
                    <span>{t('common.view')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSharePdf(quotation)}
                    className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold disabled:opacity-50"
                  >
                    <Share2 className="size-3" aria-hidden="true" />
                    <span>Share</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDownloadPdf(quotation)}
                    className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold disabled:opacity-50"
                  >
                    <Download className="size-3" aria-hidden="true" />
                    <span>PDF</span>
                  </button>

                  {canUpdate ? (
                    <Link
                      to={quotationEditPath(quotation.id)}
                      className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                    >
                      <Pencil className="size-3" aria-hidden="true" />
                      <span>{t('common.edit')}</span>
                    </Link>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <QuotationPreviewDialog
        quotation={previewQuotation}
        organization={organization}
        logoUrl={branding.logoUrl}
        sealUrl={branding.sealUrl}
        signatureUrl={branding.signatureUrl}
        isGeneratingPdf={Boolean(previewQuotation && busyId === previewQuotation.id)}
        onClose={() => setPreviewQuotation(null)}
        onDownloadPdf={(q) => void handleDownloadPdf(q)}
        onPrintPdf={(q) => void handlePrintPdf(q)}
        onSharePdf={(q) => void handleSharePdf(q)}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  )
}
