import { Download, Eye, FileSignature, FileText, Share2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  ListPagination,
  PdfShareDialog,
  type PdfShareTarget,
  Skeleton,
  useToast,
} from '@/components/ui'
import {
  deriveAgreementStatus,
  type AgreementContractRow,
  type AgreementLifecycleStatus,
  type AgreementStatusFilter,
} from '@/features/rentals/api'
import { ContractPreviewDialog } from '@/features/rentals/components/ContractPreviewDialog'
import { ShareSigningLinkDialog } from '@/features/rentals/components/ShareSigningLinkDialog'
import { contractFileName, shareContractPdfBlob } from '@/features/rentals/contract-pdf'
import { useAgreementsPage } from '@/features/rentals/queries'
import { resolveAndRenderContractPdf } from '@/features/rentals/storage'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { downloadPdfBlob } from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { ContractStatus, RentalContract } from '@/types/database'

const AGREEMENT_STATUS_BADGES: Record<
  AgreementLifecycleStatus,
  { key: 'statusOpen' | 'statusClosed' | 'statusCancelled'; tone: 'info' | 'positive' | 'critical' }
> = {
  open: { key: 'statusOpen', tone: 'info' },
  closed: { key: 'statusClosed', tone: 'positive' },
  cancelled: { key: 'statusCancelled', tone: 'critical' },
}

const VERSIONED_STATUS_BADGES: Record<
  ContractStatus,
  {
    key: 'statusSigned' | 'statusIssued' | 'statusSuperseded' | 'statusVoided'
    tone: 'positive' | 'info' | 'neutral' | 'critical'
  }
> = {
  signed: { key: 'statusSigned', tone: 'positive' },
  issued: { key: 'statusIssued', tone: 'info' },
  superseded: { key: 'statusSuperseded', tone: 'neutral' },
  voided: { key: 'statusVoided', tone: 'critical' },
}

export interface MobileAgreementsPanelProps {
  search: string
  locale: string
  timeZone: string
}

export function MobileAgreementsPanel({ search, locale, timeZone }: MobileAgreementsPanelProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const toast = useToast()
  const hasVersionedContracts = usePlanFeature('versioned_contracts')
  const hasPdfContracts = usePlanFeature('pdf_contracts')
  const canUpdateRental = usePermission('rentals.update')

  const [status, setStatus] = useState<AgreementStatusFilter | ContractStatus>('all')
  const [page, setPage] = useState(1)
  const [viewingContract, setViewingContract] = useState<RentalContract | null>(null)
  const [sharingContract, setSharingContract] = useState<RentalContract | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sharingPdfId, setSharingPdfId] = useState<string | null>(null)

  const agreementsQuery = useAgreementsPage({
    mode: hasVersionedContracts ? 'versioned' : 'live',
    status,
    search,
    page,
  })

  const rows = agreementsQuery.data?.rows ?? []
  const total = agreementsQuery.data?.total ?? 0
  const pageCount = agreementsQuery.data?.pageCount ?? 1

  const filterCards: ReadonlyArray<{
    id: AgreementStatusFilter | ContractStatus
    label: string
  }> = hasVersionedContracts
    ? [
        { id: 'all', label: t('common.all') },
        { id: 'signed', label: t('workspace.ui.statusSigned') },
        { id: 'issued', label: t('workspace.ui.statusIssued') },
        { id: 'voided', label: t('workspace.ui.statusVoided') },
      ]
    : [
        { id: 'all', label: t('common.all') },
        { id: 'open', label: t('workspace.ui.statusOpen') },
        { id: 'closed', label: t('workspace.ui.statusClosed') },
        { id: 'cancelled', label: t('workspace.ui.statusCancelled') },
      ]

  const handleDownloadPdf = async (contract: AgreementContractRow) => {
    setDownloadingId(contract.id)
    try {
      const blob = await resolveAndRenderContractPdf(contract, organization)
      downloadPdfBlob(blob, contractFileName(contract.snapshot))
    } catch (error) {
      toast.error('Could not generate agreement PDF', toErrorMessage(error))
    } finally {
      setDownloadingId(null)
    }
  }

  const handleSharePdf = async (contract: AgreementContractRow) => {
    setSharingPdfId(contract.id)
    try {
      const blob = await resolveAndRenderContractPdf(contract, organization)
      const fallback = await shareContractPdfBlob(contract, blob, {
        onView: () => setViewingContract(contract),
      })
      if (fallback) setShareTarget(fallback)
    } catch (error) {
      toast.error('Could not generate agreement PDF', toErrorMessage(error))
    } finally {
      setSharingPdfId(null)
    }
  }

  return (
    <div className="space-y-3">
      {/* Status filter chips */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {filterCards.map((card) => {
          const active = status === card.id
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                setStatus(card.id)
                setPage(1)
              }}
              className={cn(
                'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                active
                  ? 'border-brand-600 bg-brand-600 text-ink-on-brand font-semibold'
                  : 'border-line bg-surface text-ink-muted',
              )}
            >
              <span>{card.label}</span>
              {active ? (
                <span data-numeric="" className="text-[11.5px] opacity-75">
                  {total}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {agreementsQuery.isError ? (
        <div className="mobile-v2-card rounded-[16px] p-4">
          <ErrorState
            error={agreementsQuery.error}
            onRetry={() => void agreementsQuery.refetch()}
          />
        </div>
      ) : agreementsQuery.isPending ? (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="space-y-2 p-3.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-56" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="mobile-v2-card flex flex-col items-center rounded-[16px] px-5 py-9 text-center">
          <FileText className="text-ink-subtle size-8" aria-hidden="true" />
          <p className="text-ink mt-2.5 text-[14px] font-semibold">
            {t('workspace.ui.noAgreementsTitle')}
          </p>
          <p className="text-ink-muted mt-1 text-[12.5px]">
            {search || status !== 'all'
              ? t('workspace.ui.noAgreementsFilteredDesc')
              : t('workspace.ui.noAgreementsEmptyDesc')}
          </p>
        </div>
      ) : (
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
          {rows.map((contract) => {
            const snap = contract.snapshot
            const agreementStatus = deriveAgreementStatus(contract.status, contract.rental_status)
            const badge = hasVersionedContracts
              ? VERSIONED_STATUS_BADGES[contract.status]
              : AGREEMENT_STATUS_BADGES[agreementStatus]
            const canSendLink =
              canUpdateRental && agreementStatus !== 'cancelled' && contract.status === 'issued'
            const isMuted = hasVersionedContracts
              ? contract.status === 'voided' || contract.status === 'superseded'
              : agreementStatus === 'cancelled'

            return (
              <div
                key={contract.id}
                className={cn('space-y-2 px-3.5 py-3', isMuted && 'opacity-65')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        to={rentalDetailPath(contract.rental_id)}
                        className="identifier text-ink text-[13.5px] font-semibold hover:underline"
                      >
                        {contract.contract_number}
                      </Link>
                      {hasVersionedContracts ? (
                        <Badge tone="neutral">v{contract.version}</Badge>
                      ) : null}
                      <Badge tone={badge.tone}>{t(`workspace.ui.${badge.key}`)}</Badge>
                    </div>
                    <p className="text-ink mt-0.5 truncate text-[13px] font-medium">
                      {snap.renter.display_name}
                    </p>
                    <p className="text-ink-muted truncate text-[11.5px]">
                      {snap.vehicle.make} {snap.vehicle.model} · {snap.vehicle.registration_plate} ·{' '}
                      {formatDate(new Date(snap.rental.starts_at), { locale, timeZone })}
                    </p>
                  </div>

                  <span data-numeric="" className="text-ink shrink-0 text-[13.5px] font-semibold">
                    {formatMoney(snap.pricing.total_minor, snap.pricing.currency, { locale })}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewingContract(contract)}
                    className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                  >
                    <Eye className="size-3" aria-hidden="true" />
                    <span>{t('common.view')}</span>
                  </button>

                  {canSendLink ? (
                    <button
                      type="button"
                      onClick={() => setSharingContract(contract)}
                      className="bg-brand-50 text-brand-800 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold"
                    >
                      <FileSignature className="size-3" aria-hidden="true" />
                      <span>{t('workspace.extra.rentalOps.sendLinkBtn')}</span>
                    </button>
                  ) : null}

                  {hasPdfContracts ? (
                    <>
                      <button
                        type="button"
                        disabled={sharingPdfId === contract.id}
                        onClick={() => void handleSharePdf(contract)}
                        className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold disabled:opacity-50"
                      >
                        <Share2 className="size-3" aria-hidden="true" />
                        <span>Share</span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingId === contract.id}
                        onClick={() => void handleDownloadPdf(contract)}
                        className="bg-surface-inset text-ink inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold disabled:opacity-50"
                      >
                        <Download className="size-3" aria-hidden="true" />
                        <span>PDF</span>
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {pageCount > 1 ? (
        <div className="mobile-v2-card overflow-hidden rounded-[16px]">
          <ListPagination
            page={page}
            pageCount={pageCount}
            total={total}
            noun="agreement"
            onPageChange={setPage}
          />
        </div>
      ) : null}

      {sharingContract ? (
        <ShareSigningLinkDialog
          contract={sharingContract}
          locale={locale}
          timeZone={timeZone}
          onClose={() => setSharingContract(null)}
        />
      ) : null}

      <ContractPreviewDialog
        contract={viewingContract}
        hasPdfContracts={hasPdfContracts}
        onClose={() => setViewingContract(null)}
        onSharePdf={(contract) => void handleSharePdf(contract as AgreementContractRow)}
        isSharingPdf={viewingContract ? sharingPdfId === viewingContract.id : false}
        onDownloadPdf={(contract) => void handleDownloadPdf(contract as AgreementContractRow)}
        isDownloadingPdf={viewingContract ? downloadingId === viewingContract.id : false}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  )
}
