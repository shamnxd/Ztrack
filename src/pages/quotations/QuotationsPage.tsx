import {
  ArrowRight,
  Download,
  Eye,
  FilePlus2,
  MoreHorizontal,
  Pencil,
  Settings,
  Share2,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { paths, quotationEditPath, rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Button,
  ButtonLink,
  Card,
  CardBody,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ListToolbar,
  PageHeader,
  PdfShareDialog,
  type PdfShareTarget,
  Skeleton,
  useToast,
} from '@/components/ui'
import { QuotationPreviewDialog } from '@/features/quotations/components/QuotationPreviewDialog'
import { QuotationSettingsDialog } from '@/features/quotations/components/QuotationSettingsDialog'
import { useDeleteQuotation, useQuotations } from '@/features/quotations/queries'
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
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Quotation } from '@/types/database'

export default function QuotationsPage() {
  const { t } = useAppTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const organization = useOrganization()
  const { data: settings } = useOrganizationSettings()
  const branding = useOrganizationBrandingMedia(organization)

  const canCreate = usePermission('rentals.create')
  const canUpdate = usePermission('rentals.update')
  const canDelete = usePermission('rentals.delete')

  const [search, setSearch] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [previewQuotation, setPreviewQuotation] = useState<Quotation | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Quotation | null>(null)
  const [busyQuotationId, setBusyQuotationId] = useState<string | null>(null)

  const quotationsQuery = useQuotations(search)
  const deleteQuotation = useDeleteQuotation()

  const quotations = useMemo(() => quotationsQuery.data ?? [], [quotationsQuery.data])

  const handleDownloadPdf = async (quotation: Quotation) => {
    setBusyQuotationId(quotation.id)
    try {
      await downloadQuotationPdf(quotation, organization, branding)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyQuotationId(null)
    }
  }

  const handlePrintPdf = async (quotation: Quotation) => {
    setBusyQuotationId(quotation.id)
    try {
      await openQuotationPdfForPrint(quotation, organization, branding)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyQuotationId(null)
    }
  }

  const handleSharePdf = async (quotation: Quotation) => {
    setBusyQuotationId(quotation.id)
    try {
      const target = await shareQuotationPdf(quotation, organization, branding, {
        onView: () => void viewQuotationPdfInTab(quotation, organization, branding),
      })
      if (target) {
        setShareTarget(target)
      }
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    } finally {
      setBusyQuotationId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteQuotation.mutateAsync(deleteTarget.id)
      toast.success(
        t('workspace.extra.quotations.deletedToast', { number: deleteTarget.quotation_number }),
      )
      setDeleteTarget(null)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('nav.groups.dispatch')}
        title={t('workspace.extra.quotations.title')}
        description={t('workspace.extra.quotations.subtitle')}
        actions={
          <div className="flex items-center gap-2">
            {canUpdate ? (
              <Button
                variant="secondary"
                size="sm"
                aria-label={t('workspace.extra.quotations.settingsTitle')}
                title={t('workspace.extra.quotations.settingsTitle')}
                onClick={() => setSettingsOpen(true)}
              >
                <Settings className="size-4" />
              </Button>
            ) : null}
            {canCreate ? (
              <ButtonLink to={paths.quotationNew} variant="primary">
                <FilePlus2 className="size-4" />
                {t('workspace.extra.quotations.newQuotation')}
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      <ListToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('workspace.extra.quotations.searchPlaceholder')}
      />

      {quotationsQuery.isError ? (
        <ErrorState error={quotationsQuery.error} onRetry={() => void quotationsQuery.refetch()} />
      ) : quotationsQuery.isLoading ? (
        <Card>
          <CardBody className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </CardBody>
        </Card>
      ) : quotations.length === 0 ? (
        <EmptyState
          title={
            search.trim()
              ? t('workspace.extra.quotations.noMatchesTitle')
              : t('workspace.extra.quotations.emptyTitle')
          }
          description={
            search.trim()
              ? t('workspace.extra.quotations.noMatchesDesc')
              : t('workspace.extra.quotations.emptyDesc')
          }
          action={
            !search.trim() && canCreate ? (
              <ButtonLink to={paths.quotationNew} variant="primary">
                <FilePlus2 className="size-4" />
                {t('workspace.extra.quotations.newQuotation')}
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <Card>
          <div className="divide-line divide-y">
            {quotations.map((quotation) => {
              const items = parseQuotationItems(quotation.items)
              const primaryItem = items[0]
              const totalMinor = items.reduce((sum, item) => sum + item.price_minor, 0)
              const isBusy = busyQuotationId === quotation.id

              return (
                <div
                  key={quotation.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2 lg:justify-start lg:gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <button
                          type="button"
                          onClick={() => setPreviewQuotation(quotation)}
                          className="text-brand hover:underline text-sm font-semibold tracking-tight"
                        >
                          {quotation.quotation_number}
                        </button>
                        <span className="text-ink-subtle text-xs">
                          {formatQuotationDate(quotation.quote_date)}
                        </span>
                        {quotation.converted_rental_id ? (
                          <Link
                            to={rentalDetailPath(quotation.converted_rental_id)}
                            className="text-brand hover:underline inline-flex items-center gap-1 text-xs font-medium"
                          >
                            {t('workspace.extra.quotations.viewRental')}
                            <ArrowRight className="size-3" />
                          </Link>
                        ) : null}
                      </div>
                      <span className="text-ink shrink-0 text-sm font-semibold tabular-nums lg:hidden">
                        {`${quotation.currency} ${formatQuotationPrice(totalMinor, quotation.currency)}`}
                      </span>
                    </div>

                    <p className="text-ink truncate text-sm font-medium">
                      {quotation.recipient_name}
                      {quotation.recipient_name_ar ? (
                        <span dir="rtl" className="text-ink-muted ms-2 text-xs font-normal">
                          {quotation.recipient_name_ar}
                        </span>
                      ) : null}
                    </p>

                    <div className="text-ink-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                      {primaryItem ? (
                        <span className="truncate">
                          {items.map((item) => `${item.vehicle_model} (${item.unit})`).join(' · ')}
                        </span>
                      ) : null}
                      <span className="text-ink hidden font-semibold tabular-nums lg:inline">
                        {`${quotation.currency} ${formatQuotationPrice(totalMinor, quotation.currency)}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pt-0.5 lg:pt-0">
                    {canCreate ? (
                      <ButtonLink
                        to={`${paths.rentalNew}?quotationId=${quotation.id}`}
                        variant="secondary"
                        size="sm"
                        className="flex-1 lg:flex-initial"
                      >
                        {t('workspace.extra.quotations.createRental')}
                        <ArrowRight className="size-3.5" />
                      </ButtonLink>
                    ) : null}

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPreviewQuotation(quotation)}
                      aria-label={t('workspace.extra.quotations.viewAction')}
                      title={t('workspace.extra.quotations.viewAction')}
                    >
                      <Eye className="size-4" />
                      <span className="hidden sm:inline">
                        {t('workspace.extra.quotations.viewAction')}
                      </span>
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleSharePdf(quotation)}
                      aria-label={t('workspace.extra.quotations.share')}
                      title={t('workspace.extra.quotations.share')}
                    >
                      <Share2 className="size-4" />
                      <span className="hidden sm:inline">
                        {t('workspace.extra.quotations.share')}
                      </span>
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDownloadPdf(quotation)}
                      aria-label={t('workspace.extra.quotations.downloadPdf')}
                      title={t('workspace.extra.quotations.downloadPdf')}
                      className="hidden sm:inline-flex"
                    >
                      <Download className="size-4" />
                      <span>PDF</span>
                    </Button>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" aria-label={t('common.actions')}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => void handleDownloadPdf(quotation)}>
                          <Download className="size-4" />
                          {t('workspace.extra.quotations.downloadPdf')}
                        </DropdownMenuItem>
                        {canUpdate ? (
                          <DropdownMenuItem
                            onSelect={() => navigate(quotationEditPath(quotation.id))}
                          >
                            <Pencil className="size-4" />
                            {t('common.edit')}
                          </DropdownMenuItem>
                        ) : null}
                        {canUpdate && canDelete ? <DropdownMenuSeparator /> : null}
                        {canDelete ? (
                          <DropdownMenuItem
                            onSelect={() => setDeleteTarget(quotation)}
                            className="text-danger focus:text-danger"
                          >
                            <Trash2 className="size-4" />
                            {t('common.delete')}
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <QuotationPreviewDialog
        quotation={previewQuotation}
        organization={organization}
        logoUrl={branding.logoUrl}
        sealUrl={branding.sealUrl}
        signatureUrl={branding.signatureUrl}
        isGeneratingPdf={Boolean(previewQuotation && busyQuotationId === previewQuotation.id)}
        onClose={() => setPreviewQuotation(null)}
        onDownloadPdf={(q) => void handleDownloadPdf(q)}
        onPrintPdf={(q) => void handlePrintPdf(q)}
        onSharePdf={(q) => void handleSharePdf(q)}
      />

      <QuotationSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialPrefix={settings?.quotation_prefix}
        initialNextNumber={settings?.quotation_next_number}
        initialTerms={settings?.quotation_terms}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => (!open ? setDeleteTarget(null) : undefined)}
        title={t('workspace.extra.quotations.deleteTitle')}
        description={
          deleteTarget
            ? t('workspace.extra.quotations.deleteDesc', { number: deleteTarget.quotation_number })
            : undefined
        }
        confirmLabel={t('workspace.extra.quotations.deleteConfirm')}
        isPending={deleteQuotation.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
