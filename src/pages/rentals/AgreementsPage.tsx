import {
  ArrowRight,
  Download,
  ExternalLink,
  Eye,
  FileSignature,
  FileText,
  MoreHorizontal,
  RotateCcw,
  Share2,
} from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
  PdfShareDialog,
  type PdfShareTarget,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { useVehicleOptions } from '@/features/expenses/queries'
import {
  deriveAgreementStatus,
  type AgreementContractRow,
  type AgreementLifecycleStatus,
  type AgreementStatusFilter,
} from '@/features/rentals/api'
import { ContractPreviewDialog } from '@/features/rentals/components/ContractPreviewDialog'
import { ShareSigningLinkDialog } from '@/features/rentals/components/ShareSigningLinkDialog'
import { contractFileName, shareContractPdfBlob } from '@/features/rentals/contract-pdf'
import { useAgreementsPage, useReopenRental } from '@/features/rentals/queries'
import { resolveAndRenderContractPdf } from '@/features/rentals/storage'
import {
  useComplianceOptions,
  useShowArabicFields,
} from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate, formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { downloadPdfBlob } from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { ContractStatus, RentalContract } from '@/types/database'

const AGREEMENT_STATUS_BADGES: Record<
  AgreementLifecycleStatus,
  {
    key: 'statusOpen' | 'statusClosed' | 'statusCancelled'
    tone: 'info' | 'positive' | 'critical'
  }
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

interface AgreementRowActionsProps {
  contract: AgreementContractRow
  canSendLink: boolean
  canReopen: boolean
  hasPdfContracts: boolean
  isDownloading: boolean
  isSharingPdf: boolean
  compactOnMobile?: boolean
  onView: (contract: AgreementContractRow) => void
  onShare: (contract: AgreementContractRow) => void
  onSharePdf: (contract: AgreementContractRow) => void
  onReopen: (contract: AgreementContractRow) => void
  onDownloadPdf: (contract: AgreementContractRow) => void
  onOpenRental: (rentalId: string) => void
}

function AgreementRowActions({
  contract,
  canSendLink,
  canReopen,
  hasPdfContracts,
  isDownloading,
  isSharingPdf,
  compactOnMobile = false,
  onView,
  onShare,
  onSharePdf,
  onReopen,
  onDownloadPdf,
  onOpenRental,
}: AgreementRowActionsProps) {
  const { t } = useAppTranslation()

  return (
    <div
      className={cn(
        'flex items-center gap-1.5',
        compactOnMobile ? 'w-full justify-between' : 'justify-end',
      )}
    >
      {canSendLink ? (
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<FileSignature className="size-3.5" aria-hidden="true" />}
          onClick={() => onShare(contract)}
        >
          {t('workspace.extra.rentalOps.sendLinkBtn')}
        </Button>
      ) : canReopen ? (
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
          onClick={() => onReopen(contract)}
        >
          {t('workspace.extra.rentalOps.reopenAgreementBtn')}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<Eye className="size-3.5" aria-hidden="true" />}
          onClick={() => onView(contract)}
        >
          {t('common.view')}
        </Button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${t('common.moreActions')} · ${contract.contract_number}`}
            className="border-line md:border-transparent size-9 border p-0 md:size-8"
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onView(contract)}>
            <Eye aria-hidden="true" />
            {t('common.view')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpenRental(contract.rental_id)}>
            <ExternalLink aria-hidden="true" />
            {t('workspace.ui.openRental')}
          </DropdownMenuItem>
          {hasPdfContracts ? (
            <>
              <DropdownMenuItem disabled={isSharingPdf} onSelect={() => onSharePdf(contract)}>
                <Share2 aria-hidden="true" />
                {t('common.sharePdf')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={isDownloading} onSelect={() => onDownloadPdf(contract)}>
                <Download aria-hidden="true" />
                {t('common.downloadPdf')}
              </DropdownMenuItem>
            </>
          ) : null}
          {canSendLink || canReopen ? <DropdownMenuSeparator /> : null}
          {canSendLink ? (
            <DropdownMenuItem onSelect={() => onShare(contract)}>
              <FileSignature aria-hidden="true" />
              {t('workspace.extra.rentalOps.sendLinkBtn')}
            </DropdownMenuItem>
          ) : null}
          {canReopen ? (
            <DropdownMenuItem onSelect={() => onReopen(contract)}>
              <RotateCcw aria-hidden="true" />
              {t('workspace.extra.rentalOps.reopenAgreementBtn')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function AgreementsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const navigate = useNavigate()
  const organization = useOrganization()
  const { timeZone } = useComplianceOptions()
  const showArabicFields = useShowArabicFields()
  const hasVersionedContracts = usePlanFeature('versioned_contracts')
  const hasPdfContracts = usePlanFeature('pdf_contracts')
  const canUpdateRental = usePermission('rentals.update')
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sharingPdfId, setSharingPdfId] = useState<string | null>(null)
  const [viewingContract, setViewingContract] = useState<RentalContract | null>(null)
  const [sharingContract, setSharingContract] = useState<RentalContract | null>(null)
  const [shareTarget, setShareTarget] = useState<PdfShareTarget | null>(null)
  const [reopeningContract, setReopeningContract] = useState<AgreementContractRow | null>(null)
  const reopenRental = useReopenRental()

  const vehicleId = searchParams.get('vehicleId') ?? ''
  const rawStatus = searchParams.get('status') ?? 'all'
  const status: AgreementStatusFilter | ContractStatus = hasVersionedContracts
    ? ['all', 'signed', 'issued', 'superseded', 'voided'].includes(rawStatus)
      ? (rawStatus as ContractStatus | 'all')
      : 'all'
    : ['all', 'open', 'closed', 'cancelled'].includes(rawStatus)
      ? (rawStatus as AgreementStatusFilter)
      : 'all'
  const search = searchParams.get('q') ?? ''
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const vehiclesQuery = useVehicleOptions()
  const agreementsQuery = useAgreementsPage({
    vehicleId: vehicleId || undefined,
    mode: hasVersionedContracts ? 'versioned' : 'live',
    status,
    search,
    page,
  })

  const vehicleOptions = useMemo(
    () => [
      { value: '', label: t('workspace.ui.allVehicles') },
      ...(vehiclesQuery.data ?? []).map((v) => ({
        value: v.id,
        label: `${v.make} ${v.model} (${v.registration_plate})`,
      })),
    ],
    [t, vehiclesQuery.data],
  )

  const statusOptions = useMemo(
    () =>
      hasVersionedContracts
        ? [
            { value: 'all', label: t('workspace.ui.allStatuses') },
            { value: 'signed', label: t('workspace.ui.statusSigned') },
            { value: 'issued', label: t('workspace.ui.statusIssued') },
            { value: 'superseded', label: t('workspace.ui.statusSuperseded') },
            { value: 'voided', label: t('workspace.ui.statusVoided') },
          ]
        : [
            { value: 'all', label: t('workspace.ui.allStatuses') },
            { value: 'open', label: t('workspace.ui.statusOpen') },
            { value: 'closed', label: t('workspace.ui.statusClosed') },
            { value: 'cancelled', label: t('workspace.ui.statusCancelled') },
          ],
    [hasVersionedContracts, t],
  )

  const selectedVehicle = useMemo(
    () => (vehiclesQuery.data ?? []).find((v) => v.id === vehicleId) ?? null,
    [vehiclesQuery.data, vehicleId],
  )

  const updateParam = useCallback(
    (key: string, value: string, resetPage = true) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          if (value === '' || value === 'all') next.delete(key)
          else next.set(key, value)
          if (resetPage) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const handleSearchChange = useCallback((value: string) => updateParam('q', value), [updateParam])

  const clearFilters = useCallback(
    () => setSearchParams(new URLSearchParams(), { replace: true }),
    [setSearchParams],
  )

  const handleDownloadPdf = async (contract: RentalContract) => {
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

  const handleSharePdf = async (contract: RentalContract) => {
    setSharingPdfId(contract.id)
    try {
      const blob = await resolveAndRenderContractPdf(contract, organization)
      const fallbackTarget = await shareContractPdfBlob(contract, blob, {
        onView: () => setViewingContract(contract),
      })
      if (fallbackTarget) {
        setShareTarget(fallbackTarget)
      }
    } catch (error) {
      toast.error('Could not generate agreement PDF', toErrorMessage(error))
    } finally {
      setSharingPdfId(null)
    }
  }

  const confirmReopen = async () => {
    if (!reopeningContract) return
    try {
      await reopenRental.mutateAsync(reopeningContract.rental_id)
      toast.success(
        t('workspace.extra.rentalOps.reopenSuccessTitle'),
        t('workspace.extra.rentalOps.reopenSuccessDesc'),
      )
      setReopeningContract(null)
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotReopenThis'), toErrorMessage(error))
    }
  }

  const rows = agreementsQuery.data?.rows ?? []
  const total = agreementsQuery.data?.total ?? 0
  const pageCount = agreementsQuery.data?.pageCount ?? 1
  const serialStart = (page - 1) * (agreementsQuery.data?.pageSize ?? 25) + 1
  const activeFilterCount = (vehicleId ? 1 : 0) + (status !== 'all' ? 1 : 0)
  const isFiltered = activeFilterCount > 0 || Boolean(search)

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title={
          selectedVehicle
            ? `${selectedVehicle.make} ${selectedVehicle.model} · ${t('workspace.pages.agreementsTitle')}`
            : t('workspace.pages.agreementsTitle')
        }
        description={
          selectedVehicle
            ? t('workspace.extra.rentalOps.forVehicleDesc', {
                make: selectedVehicle.make,
                model: selectedVehicle.model,
                plate: selectedVehicle.registration_plate,
              })
            : t('workspace.pages.agreementsDesc')
        }
        actions={
          selectedVehicle ? (
            <ButtonLink variant="secondary" size="sm" to={paths.agreements}>
              {t('workspace.ui.allAgreements')}
            </ButtonLink>
          ) : undefined
        }
      />

      <ListToolbar
        search={search}
        onSearchChange={handleSearchChange}
        searchPlaceholder={
          showArabicFields
            ? t('workspace.ui.searchAgreementsAr')
            : t('workspace.ui.searchAgreements')
        }
        searchAriaLabel={t('workspace.ui.searchAgreements')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearFilters}
        filterGridClassName="sm:grid-cols-2 lg:grid-cols-2"
      >
        <Field label={t('workspace.ui.vehicle')}>
          <Select
            aria-label={t('workspace.ui.vehicle')}
            value={vehicleId}
            options={vehicleOptions}
            onChange={(event) => updateParam('vehicleId', event.target.value)}
          />
        </Field>
        <Field label={t('common.status')}>
          <Select
            aria-label={t('common.status')}
            value={status}
            options={statusOptions}
            onChange={(event) => updateParam('status', event.target.value)}
          />
        </Field>
      </ListToolbar>

      <Card className="overflow-hidden">
        {agreementsQuery.isError ? (
          <ErrorState
            error={agreementsQuery.error}
            onRetry={() => void agreementsQuery.refetch()}
          />
        ) : agreementsQuery.isPending ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-14 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={
              selectedVehicle
                ? t('workspace.ui.noVehicleAgreementsTitle')
                : t('workspace.ui.noAgreementsTitle')
            }
            description={
              isFiltered
                ? t('workspace.ui.noAgreementsFilteredDesc')
                : t('workspace.ui.noAgreementsEmptyDesc')
            }
            action={
              isFiltered ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {t('workspace.ui.clearFilters')}
                </Button>
              ) : (
                <ButtonLink variant="primary" size="sm" to={paths.rentals}>
                  {t('workspace.ui.openRentals')}
                </ButtonLink>
              )
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-start">
                <thead>
                  <tr className="border-line border-b">
                    <th
                      scope="col"
                      className="eyebrow w-12 py-2.5 ps-5 pe-2 text-start font-semibold whitespace-nowrap"
                    >
                      #
                    </th>
                    <th
                      scope="col"
                      className="eyebrow px-3 py-2.5 text-start font-semibold whitespace-nowrap"
                    >
                      {t('workspace.ui.agreement')}
                    </th>
                    <th
                      scope="col"
                      className="eyebrow px-3 py-2.5 text-start font-semibold whitespace-nowrap"
                    >
                      {t('workspace.ui.customer')}
                    </th>
                    <th
                      scope="col"
                      className="eyebrow px-3 py-2.5 text-start font-semibold whitespace-nowrap"
                    >
                      {t('workspace.ui.vehicle')}
                    </th>
                    <th
                      scope="col"
                      className="eyebrow px-3 py-2.5 text-start font-semibold whitespace-nowrap"
                    >
                      {t('workspace.ui.period')}
                    </th>
                    <th
                      scope="col"
                      className="eyebrow px-3 py-2.5 text-end font-semibold whitespace-nowrap"
                    >
                      {t('workspace.ui.total')}
                    </th>
                    <th
                      scope="col"
                      className="eyebrow w-1 py-2.5 ps-3 pe-5 text-end font-semibold whitespace-nowrap"
                    >
                      {t('common.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {rows.map((contract, index) => {
                    const snap = contract.snapshot
                    const agreementStatus = deriveAgreementStatus(
                      contract.status,
                      contract.rental_status,
                    )
                    const badge = hasVersionedContracts
                      ? VERSIONED_STATUS_BADGES[contract.status]
                      : AGREEMENT_STATUS_BADGES[agreementStatus]
                    const isMutedRow = hasVersionedContracts
                      ? contract.status === 'voided' || contract.status === 'superseded'
                      : agreementStatus === 'cancelled'
                    const canSendLink =
                      canUpdateRental &&
                      agreementStatus !== 'cancelled' &&
                      contract.status === 'issued'
                    const canReopen =
                      !hasVersionedContracts && canUpdateRental && agreementStatus === 'closed'
                    return (
                      <tr
                        key={contract.id}
                        className={cn(
                          'hover:bg-surface-muted/70 transition-colors',
                          isMutedRow && 'opacity-65',
                        )}
                      >
                        <td
                          data-numeric=""
                          className="text-ink-subtle py-3 ps-5 pe-2 text-[0.8125rem] whitespace-nowrap tabular-nums"
                        >
                          {serialStart + index}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={rentalDetailPath(contract.rental_id)}
                              className="identifier text-ink font-semibold whitespace-nowrap hover:underline"
                            >
                              {contract.contract_number}
                            </Link>
                            {hasVersionedContracts ? (
                              <Badge tone="neutral">v{contract.version}</Badge>
                            ) : null}
                            <Badge tone={badge.tone}>{t(`workspace.ui.${badge.key}`)}</Badge>
                          </div>
                          <p className="text-ink-subtle mt-1 text-xs whitespace-nowrap">
                            {t('workspace.ui.statusIssued')}{' '}
                            {formatDateTime(new Date(contract.issued_at), {
                              locale: activeLocale,
                              timeZone,
                            })}
                          </p>
                        </td>
                        <td className="max-w-[14rem] px-3 py-3">
                          <p className="text-ink truncate text-[0.8125rem] font-medium">
                            {snap.renter.display_name}
                          </p>
                          {snap.renter.name_ar &&
                          snap.renter.name_ar !== snap.renter.display_name ? (
                            <p dir="rtl" className="text-ink-subtle truncate text-xs">
                              {snap.renter.name_ar}
                            </p>
                          ) : null}
                        </td>
                        <td className="max-w-[14rem] px-3 py-3">
                          <Link
                            to={vehicleDetailPath(snap.vehicle.id)}
                            className="text-ink block truncate text-[0.8125rem] font-medium hover:underline"
                          >
                            {snap.vehicle.make} {snap.vehicle.model}
                          </Link>
                          <p className="identifier text-ink-subtle text-xs whitespace-nowrap">
                            {snap.vehicle.registration_plate}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="text-ink-muted inline-flex items-center gap-1.5 text-xs">
                            <span>
                              {formatDate(new Date(snap.rental.starts_at), {
                                locale: activeLocale,
                                timeZone,
                              })}
                            </span>
                            <ArrowRight
                              className="text-ink-subtle size-3 shrink-0 rtl:rotate-180"
                              aria-hidden="true"
                            />
                            <span>
                              {formatDate(new Date(snap.rental.ends_at), {
                                locale: activeLocale,
                                timeZone,
                              })}
                            </span>
                          </span>
                        </td>
                        <td
                          data-numeric=""
                          className="text-ink px-3 py-3 text-end text-[0.8125rem] font-semibold whitespace-nowrap tabular-nums"
                        >
                          {formatMoney(snap.pricing.total_minor, snap.pricing.currency, {
                            locale: activeLocale,
                          })}
                        </td>
                        <td className="py-3 ps-3 pe-5 text-end whitespace-nowrap">
                          <AgreementRowActions
                            contract={contract}
                            canSendLink={canSendLink}
                            canReopen={canReopen}
                            hasPdfContracts={hasPdfContracts}
                            isDownloading={downloadingId === contract.id}
                            isSharingPdf={sharingPdfId === contract.id}
                            onView={setViewingContract}
                            onShare={setSharingContract}
                            onSharePdf={(target) => void handleSharePdf(target)}
                            onReopen={setReopeningContract}
                            onDownloadPdf={(target) => void handleDownloadPdf(target)}
                            onOpenRental={(rentalId) => void navigate(rentalDetailPath(rentalId))}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-line divide-y md:hidden">
              {rows.map((contract) => {
                const snap = contract.snapshot
                const agreementStatus = deriveAgreementStatus(
                  contract.status,
                  contract.rental_status,
                )
                const badge = hasVersionedContracts
                  ? VERSIONED_STATUS_BADGES[contract.status]
                  : AGREEMENT_STATUS_BADGES[agreementStatus]
                const isMutedRow = hasVersionedContracts
                  ? contract.status === 'voided' || contract.status === 'superseded'
                  : agreementStatus === 'cancelled'
                const canSendLink =
                  canUpdateRental && agreementStatus !== 'cancelled' && contract.status === 'issued'
                const canReopen =
                  !hasVersionedContracts && canUpdateRental && agreementStatus === 'closed'
                return (
                  <li key={contract.id} className={cn(isMutedRow && 'opacity-65')}>
                    <div className="space-y-3 px-4 py-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={rentalDetailPath(contract.rental_id)}
                              className="identifier text-ink text-[0.875rem] font-semibold whitespace-nowrap hover:underline"
                            >
                              {contract.contract_number}
                            </Link>
                            {hasVersionedContracts ? (
                              <Badge tone="neutral">v{contract.version}</Badge>
                            ) : null}
                            <Badge tone={badge.tone}>{t(`workspace.ui.${badge.key}`)}</Badge>
                          </div>
                          <p className="text-ink truncate text-[0.875rem] font-medium">
                            {snap.renter.display_name}
                          </p>
                          {snap.renter.name_ar &&
                          snap.renter.name_ar !== snap.renter.display_name ? (
                            <p dir="rtl" className="text-ink-subtle truncate text-xs">
                              {snap.renter.name_ar}
                            </p>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-end">
                          <span
                            data-numeric=""
                            className="text-ink block text-[0.9375rem] font-semibold whitespace-nowrap tabular-nums"
                          >
                            {formatMoney(snap.pricing.total_minor, snap.pricing.currency, {
                              locale: activeLocale,
                            })}
                          </span>
                          <span className="text-ink-subtle mt-0.5 block text-[0.75rem] whitespace-nowrap">
                            {formatDate(new Date(contract.issued_at), {
                              locale: activeLocale,
                              timeZone,
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="bg-surface-muted/70 border-line/60 text-ink-subtle space-y-1 rounded-lg border px-3 py-2 text-xs">
                        <p className="truncate">
                          <Link
                            to={vehicleDetailPath(snap.vehicle.id)}
                            className="text-ink-muted hover:text-ink font-medium hover:underline"
                          >
                            {snap.vehicle.make} {snap.vehicle.model}
                          </Link>{' '}
                          ·{' '}
                          <span className="identifier text-ink-subtle">
                            {snap.vehicle.registration_plate}
                          </span>
                        </p>
                        <p className="text-ink-muted flex items-center gap-1.5">
                          <span>
                            {formatDate(new Date(snap.rental.starts_at), {
                              locale: activeLocale,
                              timeZone,
                            })}
                          </span>
                          <ArrowRight
                            className="text-ink-subtle size-3 shrink-0 rtl:rotate-180"
                            aria-hidden="true"
                          />
                          <span>
                            {formatDate(new Date(snap.rental.ends_at), {
                              locale: activeLocale,
                              timeZone,
                            })}
                          </span>
                        </p>
                      </div>

                      <div className="pt-0.5">
                        <AgreementRowActions
                          contract={contract}
                          canSendLink={canSendLink}
                          canReopen={canReopen}
                          hasPdfContracts={hasPdfContracts}
                          isDownloading={downloadingId === contract.id}
                          isSharingPdf={sharingPdfId === contract.id}
                          compactOnMobile
                          onView={setViewingContract}
                          onShare={setSharingContract}
                          onSharePdf={(target) => void handleSharePdf(target)}
                          onReopen={setReopeningContract}
                          onDownloadPdf={(target) => void handleDownloadPdf(target)}
                          onOpenRental={(rentalId) => void navigate(rentalDetailPath(rentalId))}
                        />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <ListPagination
          page={page}
          pageCount={pageCount}
          total={total}
          noun="agreement"
          onPageChange={(next) => updateParam('page', String(next), false)}
        />
      </Card>

      {sharingContract ? (
        <ShareSigningLinkDialog
          contract={sharingContract}
          locale={activeLocale}
          timeZone={timeZone}
          onClose={() => setSharingContract(null)}
        />
      ) : null}

      <ContractPreviewDialog
        contract={viewingContract}
        hasPdfContracts={hasPdfContracts}
        onClose={() => setViewingContract(null)}
        onSharePdf={(contract) => void handleSharePdf(contract)}
        isSharingPdf={viewingContract ? sharingPdfId === viewingContract.id : false}
        onDownloadPdf={(contract) => void handleDownloadPdf(contract)}
        isDownloadingPdf={viewingContract ? downloadingId === viewingContract.id : false}
      />

      <PdfShareDialog target={shareTarget} onClose={() => setShareTarget(null)} />

      <ConfirmDialog
        open={Boolean(reopeningContract)}
        onOpenChange={(open) => {
          if (!open) setReopeningContract(null)
        }}
        title={t('workspace.extra.rentalOps.reopenAgreementTitle')}
        description={t('workspace.extra.rentalOps.reopenAgreementDesc')}
        confirmLabel={t('workspace.extra.rentalOps.reopenAgreementBtn')}
        isPending={reopenRental.isPending}
        onConfirm={() => void confirmReopen()}
      />
    </div>
  )
}
