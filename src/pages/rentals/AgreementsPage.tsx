import { Download, ExternalLink, FileText } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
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
import { contractFileName, renderContractPdf } from '@/features/rentals/contract-pdf'
import { useAgreementsPage } from '@/features/rentals/queries'
import { createLogoSignedUrl } from '@/features/workspace/api'
import {
  useComplianceOptions,
  useShowArabicFields,
} from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { formatDate, formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { ContractStatus, RentalContract } from '@/types/database'

const STATUS_OPTIONS: ReadonlyArray<{ value: ContractStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'signed', label: 'Signed' },
  { value: 'issued', label: 'Issued' },
  { value: 'superseded', label: 'Superseded' },
  { value: 'voided', label: 'Voided' },
]

const STATUS_BADGES: Record<
  ContractStatus,
  { label: string; tone: 'positive' | 'info' | 'neutral' | 'critical' }
> = {
  signed: { label: 'Signed', tone: 'positive' },
  issued: { label: 'Issued', tone: 'info' },
  superseded: { label: 'Superseded', tone: 'neutral' },
  voided: { label: 'Voided', tone: 'critical' },
}

export function AgreementsPage() {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const { timeZone } = useComplianceOptions()
  const showArabicFields = useShowArabicFields()
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const vehicleId = searchParams.get('vehicleId') ?? ''
  const rawStatus = searchParams.get('status') ?? 'all'
  const status: ContractStatus | 'all' = [
    'all',
    'signed',
    'issued',
    'superseded',
    'voided',
  ].includes(rawStatus)
    ? (rawStatus as ContractStatus | 'all')
    : 'all'
  const search = searchParams.get('q') ?? ''
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const vehiclesQuery = useVehicleOptions()
  const agreementsQuery = useAgreementsPage({
    vehicleId: vehicleId || undefined,
    status,
    search,
    page,
  })

  const vehicleOptions = useMemo(
    () => [
      { value: '', label: 'All vehicles' },
      ...(vehiclesQuery.data ?? []).map((v) => ({
        value: v.id,
        label: `${v.make} ${v.model} (${v.registration_plate})`,
      })),
    ],
    [vehiclesQuery.data],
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
      let logoUrl: string | null = null
      if (organization.logo_path) {
        try {
          logoUrl = await createLogoSignedUrl(organization.logo_path, 600)
        } catch {
          logoUrl = null
        }
      }
      const blob = await renderContractPdf(contract.snapshot, logoUrl)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = contractFileName(contract.snapshot)
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      toast.error('Could not generate agreement PDF', toErrorMessage(error))
    } finally {
      setDownloadingId(null)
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
            ? `Showing agreements for ${selectedVehicle.make} ${selectedVehicle.model} (${selectedVehicle.registration_plate}).`
            : t('workspace.pages.agreementsDesc')
        }
        actions={
          selectedVehicle ? (
            <ButtonLink variant="secondary" size="sm" to={paths.agreements}>
              All agreements
            </ButtonLink>
          ) : undefined
        }
      />

      <ListToolbar
        search={search}
        onSearchChange={handleSearchChange}
        searchPlaceholder={
          showArabicFields
            ? 'Search contract #, customer, Arabic name, or plate…'
            : 'Search contract #, customer, or plate…'
        }
        searchAriaLabel="Search agreements"
        activeFilterCount={activeFilterCount}
        onClearAll={clearFilters}
        filterGridClassName="sm:grid-cols-2 lg:grid-cols-2"
      >
        <Field label="Vehicle">
          <Select
            aria-label="Filter by vehicle"
            value={vehicleId}
            options={vehicleOptions}
            onChange={(event) => updateParam('vehicleId', event.target.value)}
          />
        </Field>
        <Field label="Status">
          <Select
            aria-label="Filter by agreement status"
            value={status}
            options={STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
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
                ? 'No agreements issued for this vehicle yet'
                : 'No agreements match these filters'
            }
            description={
              isFiltered
                ? 'Try clearing filters or issuing an agreement from a rental contract.'
                : 'Issued and signed rental agreements will appear here automatically.'
            }
            action={
              isFiltered ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : (
                <ButtonLink variant="primary" size="sm" to={paths.rentals}>
                  Open rentals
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
                      Agreement
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      Customer
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      Vehicle
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-start font-semibold">
                      Period
                    </th>
                    <th scope="col" className="eyebrow px-3 py-2.5 text-end font-semibold">
                      Total
                    </th>
                    <th scope="col" className="eyebrow px-4 py-2.5 text-end font-semibold">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {rows.map((contract, index) => {
                    const snap = contract.snapshot
                    const badge = STATUS_BADGES[contract.status]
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
                            <Badge tone="neutral">v{contract.version}</Badge>
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                          </div>
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            Issued{' '}
                            {formatDateTime(new Date(contract.issued_at), {
                              locale: organization.locale,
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
                            locale: organization.locale,
                            timeZone,
                          })}{' '}
                          →{' '}
                          {formatDate(new Date(snap.rental.ends_at), {
                            locale: organization.locale,
                            timeZone,
                          })}
                        </td>
                        <td
                          data-numeric=""
                          className="text-ink px-3 py-3 text-end text-[0.8125rem] font-medium whitespace-nowrap"
                        >
                          {formatMoney(snap.pricing.total_minor, snap.pricing.currency, {
                            locale: organization.locale,
                          })}
                        </td>
                        <td className="px-4 py-3 text-end whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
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
                              Open
                            </ButtonLink>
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
                const badge = STATUS_BADGES[contract.status]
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
                            <Badge tone="neutral">v{contract.version}</Badge>
                            <Badge tone={badge.tone}>{badge.label}</Badge>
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
                            locale: organization.locale,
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
                            locale: organization.locale,
                            timeZone,
                          })}{' '}
                          →{' '}
                          {formatDate(new Date(snap.rental.ends_at), {
                            locale: organization.locale,
                            timeZone,
                          })}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="min-h-10 w-full justify-center"
                          leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                          isLoading={downloadingId === contract.id}
                          onClick={() => void handleDownloadPdf(contract)}
                        >
                          Download PDF
                        </Button>
                        <ButtonLink
                          size="sm"
                          variant="ghost"
                          className="border-line min-h-10 w-full justify-center border"
                          to={rentalDetailPath(contract.rental_id)}
                          leadingIcon={<ExternalLink className="size-3.5" aria-hidden="true" />}
                        >
                          Open rental
                        </ButtonLink>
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
    </div>
  )
}
