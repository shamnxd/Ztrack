import { Download, ExternalLink, FileText, RotateCcw, Share2, Trash2 } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  ListPagination,
  ListToolbar,
  PageHeader,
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
import { ShareSigningLinkDialog } from '@/features/rentals/components/ShareSigningLinkDialog'
import { contractFileName } from '@/features/rentals/contract-pdf'
import {
  useAgreementsPage,
  useDeleteRentalContract,
  useReopenRental,
} from '@/features/rentals/queries'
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

export function AgreementsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const { timeZone } = useComplianceOptions()
  const showArabicFields = useShowArabicFields()
  const hasVersionedContracts = usePlanFeature('versioned_contracts')
  const canUpdateRental = usePermission('rentals.update')
  const canDeleteRental = usePermission('rentals.delete')
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [sharingContract, setSharingContract] = useState<RentalContract | null>(null)
  const [reopeningContract, setReopeningContract] = useState<AgreementContractRow | null>(null)
  const [deletingContract, setDeletingContract] = useState<AgreementContractRow | null>(null)
  const reopenRental = useReopenRental()
  const deleteContract = useDeleteRentalContract()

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

  const confirmDelete = async () => {
    if (!deletingContract) return
    const targetNumber = deletingContract.contract_number
    try {
      await deleteContract.mutateAsync(deletingContract.id)
      toast.success(
        t('workspace.extra.rentalOps.agreementDeletedToast'),
        t('workspace.extra.rentalOps.agreementDeletedDesc', { number: targetNumber }),
      )
      setDeletingContract(null)
    } catch (error) {
      toast.error(t('workspace.extra.rentalOps.couldNotDeleteAgreement'), toErrorMessage(error))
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
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[780px] border-collapse text-start">
                <thead>
                  <tr className="border-line border-b">
                    <th
                      scope="col"
                      className="eyebrow w-12 py-2.5 ps-5 pe-2 text-start font-semibold"
                    >
                      #
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      {t('workspace.ui.agreement')}
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      {t('workspace.ui.customer')}
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      {t('workspace.ui.vehicle')}
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      {t('workspace.ui.period')}
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-end font-semibold">
                      {t('workspace.ui.total')}
                    </th>
                    <th scope="col" className="eyebrow px-4 py-2.5 text-end font-semibold">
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
                    return (
                      <tr key={contract.id} className="hover:bg-surface-muted transition-colors">
                        <td
                          data-numeric=""
                          className="text-ink-subtle py-3 ps-5 pe-2 text-[0.8125rem] tabular-nums"
                        >
                          {serialStart + index}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={rentalDetailPath(contract.rental_id)}
                              className="identifier text-ink hover:underline"
                            >
                              {contract.contract_number}
                            </Link>
                            {hasVersionedContracts ? (
                              <Badge tone="neutral">v{contract.version}</Badge>
                            ) : null}
                            <Badge tone={badge.tone}>{t(`workspace.ui.${badge.key}`)}</Badge>
                          </div>
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            {t('workspace.ui.statusIssued')}{' '}
                            {formatDateTime(new Date(contract.issued_at), {
                              locale: activeLocale,
                              timeZone,
                            })}
                          </p>
                        </td>
                        <td className="max-w-[13rem] px-3 py-3">
                          <p className="text-ink truncate text-[0.8125rem] font-medium">
                            {snap.renter.display_name}
                          </p>
                          {snap.renter.name_ar &&
                          snap.renter.name_ar !== snap.renter.display_name ? (
                            <p dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
                              {snap.renter.name_ar}
                            </p>
                          ) : null}
                        </td>
                        <td className="max-w-[13rem] px-3 py-3">
                          <Link
                            to={vehicleDetailPath(snap.vehicle.id)}
                            className="text-ink block truncate text-[0.8125rem] hover:underline"
                          >
                            {snap.vehicle.make} {snap.vehicle.model}
                          </Link>
                          <p className="identifier text-ink-subtle text-xs">
                            {snap.vehicle.registration_plate}
                          </p>
                        </td>
                        <td className="text-ink-muted px-3 py-3 text-[0.75rem] whitespace-nowrap">
                          {formatDate(new Date(snap.rental.starts_at), {
                            locale: activeLocale,
                            timeZone,
                          })}{' '}
                          →{' '}
                          {formatDate(new Date(snap.rental.ends_at), {
                            locale: activeLocale,
                            timeZone,
                          })}
                        </td>
                        <td
                          data-numeric=""
                          className="text-ink px-3 py-3 text-end text-[0.8125rem] font-medium whitespace-nowrap"
                        >
                          {formatMoney(snap.pricing.total_minor, snap.pricing.currency, {
                            locale: activeLocale,
                          })}
                        </td>
                        <td className="px-4 py-3 text-end whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canUpdateRental &&
                            agreementStatus !== 'cancelled' &&
                            contract.status === 'issued' ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                leadingIcon={<Share2 className="size-3.5" aria-hidden="true" />}
                                onClick={() => setSharingContract(contract)}
                              >
                                {t('workspace.extra.rentalOps.sendLinkBtn')}
                              </Button>
                            ) : null}
                            {!hasVersionedContracts &&
                            canUpdateRental &&
                            agreementStatus === 'closed' ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                                onClick={() => setReopeningContract(contract)}
                              >
                                {t('workspace.extra.rentalOps.reopenAgreementBtn')}
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="ghost"
                              leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                              isLoading={downloadingId === contract.id}
                              onClick={() => void handleDownloadPdf(contract)}
                            >
                              PDF
                            </Button>
                            <ButtonLink
                              size="sm"
                              variant="ghost"
                              to={rentalDetailPath(contract.rental_id)}
                              leadingIcon={<ExternalLink className="size-3.5" aria-hidden="true" />}
                            >
                              {t('common.open')}
                            </ButtonLink>
                            {canDeleteRental ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                leadingIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                                onClick={() => setDeletingContract(contract)}
                              >
                                {t('workspace.extra.rentalOps.deleteAgreementBtn')}
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-line divide-y lg:hidden">
              {rows.map((contract) => {
                const snap = contract.snapshot
                const agreementStatus = deriveAgreementStatus(
                  contract.status,
                  contract.rental_status,
                )
                const badge = hasVersionedContracts
                  ? VERSIONED_STATUS_BADGES[contract.status]
                  : AGREEMENT_STATUS_BADGES[agreementStatus]
                return (
                  <li key={contract.id}>
                    <div className="space-y-3 px-4 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={rentalDetailPath(contract.rental_id)}
                              className="identifier text-ink text-[0.875rem] font-semibold hover:underline"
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
                            <p dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
                              {snap.renter.name_ar}
                            </p>
                          ) : null}
                        </div>
                        <span
                          data-numeric=""
                          className="text-ink shrink-0 text-[0.875rem] font-semibold tabular-nums"
                        >
                          {formatMoney(snap.pricing.total_minor, snap.pricing.currency, {
                            locale: activeLocale,
                          })}
                        </span>
                      </div>

                      <div className="text-ink-subtle space-y-1 text-xs">
                        <p className="truncate">
                          <Link
                            to={vehicleDetailPath(snap.vehicle.id)}
                            className="text-ink-muted hover:text-ink font-medium hover:underline"
                          >
                            {snap.vehicle.make} {snap.vehicle.model}
                          </Link>{' '}
                          · <span className="identifier">{snap.vehicle.registration_plate}</span>
                        </p>
                        <p>
                          {formatDate(new Date(snap.rental.starts_at), {
                            locale: activeLocale,
                            timeZone,
                          })}{' '}
                          →{' '}
                          {formatDate(new Date(snap.rental.ends_at), {
                            locale: activeLocale,
                            timeZone,
                          })}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        {canUpdateRental &&
                        agreementStatus !== 'cancelled' &&
                        contract.status === 'issued' ? (
                          <Button
                            size="sm"
                            variant="primary"
                            className="col-span-2 min-h-10 w-full justify-center"
                            leadingIcon={<Share2 className="size-3.5" aria-hidden="true" />}
                            onClick={() => setSharingContract(contract)}
                          >
                            {t('workspace.extra.rentalOps.sendLinkBtn')}
                          </Button>
                        ) : null}
                        {!hasVersionedContracts &&
                        canUpdateRental &&
                        agreementStatus === 'closed' ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="col-span-2 min-h-10 w-full justify-center"
                            leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                            onClick={() => setReopeningContract(contract)}
                          >
                            {t('workspace.extra.rentalOps.reopenAgreementBtn')}
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="secondary"
                          className="min-h-10 w-full justify-center"
                          leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                          isLoading={downloadingId === contract.id}
                          onClick={() => void handleDownloadPdf(contract)}
                        >
                          {t('common.downloadPdf')}
                        </Button>
                        <ButtonLink
                          size="sm"
                          variant="ghost"
                          className="border-line min-h-10 w-full justify-center border"
                          to={rentalDetailPath(contract.rental_id)}
                          leadingIcon={<ExternalLink className="size-3.5" aria-hidden="true" />}
                        >
                          {t('workspace.ui.openRental')}
                        </ButtonLink>
                        {canDeleteRental ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="border-line text-critical-600 col-span-2 min-h-10 w-full justify-center border"
                            leadingIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                            onClick={() => setDeletingContract(contract)}
                          >
                            {t('workspace.extra.rentalOps.deleteAgreementBtn')}
                          </Button>
                        ) : null}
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

      <ConfirmDialog
        open={Boolean(deletingContract)}
        onOpenChange={(open) => {
          if (!open) setDeletingContract(null)
        }}
        title={t('workspace.extra.rentalOps.deleteAgreementTitle', {
          number: deletingContract?.contract_number ?? '',
        })}
        description={t('workspace.extra.rentalOps.deleteAgreementDesc')}
        confirmLabel={t('workspace.extra.rentalOps.deleteAgreementBtn')}
        tone="danger"
        isPending={deleteContract.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
