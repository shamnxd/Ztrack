import {
  CheckCircle2,
  ExternalLink,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  Route,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import {
  paths,
  rentalDetailPath,
  vehicleDetailPath,
  vehicleMovementEditPath,
} from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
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
  Field,
  Input,
  ListPagination,
  ListToolbar,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { useVehicleOptions } from '@/features/expenses/queries'
import {
  MOVEMENT_STATUS_LABELS,
  MOVEMENT_STATUS_TONES,
  MOVEMENT_TYPE_LABELS,
} from '@/features/movements/domain'
import { CloseNrmDialog } from '@/features/movements/components/CloseNrmDialog'
import { useDeleteVehicleMovement } from '@/features/movements/queries'
import {
  type UnifiedMovementKind,
  type UnifiedVehicleMovement,
  type VehicleSummaryRef,
  useUnifiedVehicleMovements,
} from '@/features/movements/unified'
import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  RentalStatus,
  VehicleMovement,
  VehicleMovementStatus,
  VehicleMovementType,
} from '@/types/database'

const PAGE_SIZE = 25

function parseKindParam(raw: string | null): UnifiedMovementKind | 'all' {
  if (raw === 'rental' || raw === 'non_revenue') return raw
  return 'all'
}

export function VehicleMovementsPage() {
  const { t, locale } = useAppTranslation()
  const organization = useOrganization()
  const distanceUnit = useDistanceUnit()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const canViewRentals = usePermission('rentals.view')
  const canViewMovements = usePermission('movements.view')
  const canCreateMovement = usePermission('movements.create')
  const canUpdateMovement = usePermission('movements.update')
  const canDeleteMovement = usePermission('movements.delete')
  const canCreateTollPerm = usePermission('tolls.create')
  const hasMovementsFeature = usePlanFeature('non_revenue_movements')
  const hasTollsFeature = usePlanFeature('tolls_and_fines')
  const canViewNonRevenue = hasMovementsFeature && canViewMovements
  const canCreateNonRevenue = canCreateMovement && canViewNonRevenue
  const canUpdateNonRevenue = canUpdateMovement && canViewNonRevenue
  const canDeleteNonRevenue = canDeleteMovement && canViewNonRevenue
  const canCreateToll = canCreateTollPerm && hasTollsFeature

  const toast = useToast()
  const deleteMovement = useDeleteVehicleMovement()
  const [deleteTarget, setDeleteTarget] = useState<VehicleMovement | null>(null)
  const [isCloseNrmOpen, setIsCloseNrmOpen] = useState(false)

  const vehicleFilter = searchParams.get('vehicleId') ?? ''
  const fromDate = searchParams.get('from') ?? ''
  const toDate = searchParams.get('to') ?? ''
  const rawKind = parseKindParam(searchParams.get('kind'))
  const kindFilter: UnifiedMovementKind | 'all' =
    rawKind === 'non_revenue' && !canViewNonRevenue
      ? 'all'
      : rawKind === 'rental' && !canViewRentals
        ? 'all'
        : rawKind
  const search = searchParams.get('q') ?? ''
  const [page, setPage] = useState(1)

  const vehiclesQuery = useVehicleOptions(true)
  const vehicles = useMemo(() => vehiclesQuery.data ?? [], [vehiclesQuery.data])

  const vehicleLookup = useMemo(() => {
    const map = new Map<string, VehicleSummaryRef>()
    for (const v of vehicles) {
      map.set(v.id, {
        label: [v.make, v.model].filter(Boolean).join(' '),
        plate: v.registration_plate,
      })
    }
    return map
  }, [vehicles])

  const selectedVehicle = useMemo(
    () => (vehicleFilter ? vehicles.find((v) => v.id === vehicleFilter) : undefined),
    [vehicleFilter, vehicles],
  )

  const movementsQuery = useUnifiedVehicleMovements(
    {
      vehicleId: vehicleFilter || undefined,
      kind: kindFilter,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      search,
      includeRentals: canViewRentals,
      includeNonRevenue: canViewNonRevenue,
    },
    vehicleLookup,
  )

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) {
      next.set(key, value)
    } else {
      next.delete(key)
    }
    setSearchParams(next, { replace: true })
    setPage(1)
  }

  const clearAllFilters = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('vehicleId')
    next.delete('kind')
    next.delete('from')
    next.delete('to')
    next.delete('q')
    setSearchParams(next, { replace: true })
    setPage(1)
  }

  const allRows = useMemo(() => movementsQuery.data ?? [], [movementsQuery.data])
  const total = allRows.length
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pagedRows = useMemo(
    () => allRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [allRows, safePage],
  )

  const activeFilterCount =
    (vehicleFilter ? 1 : 0) + (kindFilter !== 'all' ? 1 : 0) + (fromDate ? 1 : 0) + (toDate ? 1 : 0)

  const formatTimestamp = (iso: string) =>
    formatDateTime(new Date(iso), {
      locale,
      timeZone: organization.time_zone,
    })

  const renderOdometer = (row: UnifiedVehicleMovement) => {
    if (row.odometerOut === null && row.odometerIn === null) return '—'
    const outPart = row.odometerOut !== null ? row.odometerOut.toLocaleString(locale) : '—'
    if (row.odometerIn !== null) {
      return `${outPart} → ${row.odometerIn.toLocaleString(locale)} ${distanceUnit}`
    }
    return row.odometerOut !== null ? `${outPart} ${distanceUnit}` : '—'
  }

  const renderStatus = (row: UnifiedVehicleMovement) => {
    if (row.kind === 'rental') {
      return <RentalStatusBadge status={row.status as RentalStatus} returnedAt={row.endedAt} />
    }
    const movStatus = row.status as VehicleMovementStatus
    return (
      <Badge tone={MOVEMENT_STATUS_TONES[movStatus]}>{MOVEMENT_STATUS_LABELS[movStatus]}</Badge>
    )
  }

  const renderTypeBadge = (row: UnifiedVehicleMovement) => {
    if (row.kind === 'rental') {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="brand">{t('workspace.extra.fleetOpsUi.kindRentalBadge')}</Badge>
          {row.movementSubType === 'replacement' ? (
            <Badge tone="caution">{t('workspace.extra.fleetOpsUi.replacementLegBadge')}</Badge>
          ) : null}
        </div>
      )
    }
    const typeLabel =
      MOVEMENT_TYPE_LABELS[row.movementSubType as VehicleMovementType] ?? row.movementSubType
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="neutral">{t('workspace.extra.fleetOpsUi.kindNonRevenueBadge')}</Badge>
        <span className="text-ink-subtle text-xs">{typeLabel}</span>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.extra.fleetOpsUi.vehicleMovementsTitle')}
        description={t('workspace.extra.fleetOpsUi.vehicleMovementsDesc')}
        actions={
          canCreateNonRevenue || canUpdateNonRevenue ? (
            <div className="flex flex-wrap items-center gap-2">
              {canCreateNonRevenue ? (
                <ButtonLink
                  variant="primary"
                  to={
                    vehicleFilter
                      ? `${paths.vehicleMovementNew}?vehicleId=${encodeURIComponent(vehicleFilter)}`
                      : paths.vehicleMovementNew
                  }
                  leadingIcon={<Plus />}
                >
                  {t('workspace.extra.opsFinancingDeep.openNrmBtn')}
                </ButtonLink>
              ) : null}
              {canUpdateNonRevenue ? (
                <Button
                  type="button"
                  variant="secondary"
                  leadingIcon={<CheckCircle2 />}
                  onClick={() => setIsCloseNrmOpen(true)}
                >
                  {t('workspace.extra.opsFinancingDeep.closeNrmBtn')}
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      />

      {selectedVehicle ? (
        <div className="border-line bg-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm">
          <span>
            {t('workspace.extra.fleetOpsUi.showingMovementsFor')}{' '}
            <strong>
              {selectedVehicle.make} {selectedVehicle.model} ({selectedVehicle.registration_plate})
            </strong>
          </span>
          <Button size="sm" variant="ghost" onClick={() => updateParam('vehicleId', '')}>
            {t('workspace.extra.fleetOpsUi.showAllVehicles')}
          </Button>
        </div>
      ) : null}

      <ListToolbar
        search={search}
        onSearchChange={(value) => updateParam('q', value)}
        searchPlaceholder={t('workspace.extra.fleetOpsUi.searchUnifiedMovementsPlaceholder')}
        searchAriaLabel={t('workspace.extra.fleetOpsUi.searchUnifiedMovementsPlaceholder')}
        activeFilterCount={activeFilterCount}
        onClearAll={clearAllFilters}
      >
        <Field label={t('workspace.extra.opsFinancingDeep.vehicleLabel')}>
          <Select
            aria-label={t('workspace.extra.opsFinancingDeep.vehicleLabel')}
            value={vehicleFilter}
            onChange={(e) => updateParam('vehicleId', e.target.value)}
            options={[
              { value: '', label: t('workspace.extra.fleetOpsUi.allVehiclesOption') },
              ...vehicles.map((v) => ({
                value: v.id,
                label: `${v.registration_plate} — ${v.make} ${v.model}`,
              })),
            ]}
          />
        </Field>

        {canViewRentals && canViewNonRevenue ? (
          <Field label={t('workspace.extra.fleetOpsUi.movementSourceLabel')}>
            <Select
              aria-label={t('workspace.extra.fleetOpsUi.movementSourceLabel')}
              value={kindFilter}
              onChange={(e) => updateParam('kind', e.target.value === 'all' ? '' : e.target.value)}
              options={[
                { value: 'all', label: t('workspace.extra.fleetOpsUi.allMovementSources') },
                { value: 'rental', label: t('workspace.extra.fleetOpsUi.kindRentalsOption') },
                {
                  value: 'non_revenue',
                  label: t('workspace.extra.fleetOpsUi.kindNonRevenueOption'),
                },
              ]}
            />
          </Field>
        ) : null}

        <Field label={t('workspace.extra.fleetOpsUi.fromDateLabel')}>
          <Input
            type="date"
            aria-label={t('workspace.extra.fleetOpsUi.fromDateLabel')}
            value={fromDate}
            onChange={(e) => updateParam('from', e.target.value)}
          />
        </Field>

        <Field label={t('workspace.extra.fleetOpsUi.toDateLabel')}>
          <Input
            type="date"
            aria-label={t('workspace.extra.fleetOpsUi.toDateLabel')}
            value={toDate}
            onChange={(e) => updateParam('to', e.target.value)}
          />
        </Field>
      </ListToolbar>

      {movementsQuery.isError ? (
        <ErrorState error={movementsQuery.error} onRetry={() => void movementsQuery.refetch()} />
      ) : movementsQuery.isLoading ? (
        <Card>
          <CardBody>
            <SkeletonTable rows={6} columns={7} />
          </CardBody>
        </Card>
      ) : pagedRows.length === 0 ? (
        <EmptyState
          icon={Route}
          title={t('workspace.extra.fleetOpsUi.noUnifiedMovementsTitle')}
          description={t('workspace.extra.fleetOpsUi.noUnifiedMovementsDesc')}
          action={
            activeFilterCount > 0 || search ? (
              <Button variant="secondary" onClick={clearAllFilters}>
                {t('workspace.ui.clearFilters')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Card className="hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[54rem] text-start text-[0.8125rem]">
                <thead className="bg-surface-inset text-ink-subtle border-line border-b text-[0.75rem]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.vehicleLabel')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.colType')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.fleetOpsUi.holderOperatorCol')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.colOut')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.colReturned')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.colOdometer')}
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      {t('workspace.extra.opsFinancingDeep.statusLabel')}
                    </th>
                    <th className="px-4 py-2.5 text-end font-medium">
                      {t('workspace.extra.opsFinancingDeep.actionsSrOnly')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {pagedRows.map((row) => (
                    <tr key={row.id} className="hover:bg-surface-muted/40">
                      <td className="px-4 py-3">
                        <Link
                          to={vehicleDetailPath(row.vehicleId)}
                          className="text-ink font-medium hover:underline"
                        >
                          {row.vehiclePlate || '—'}
                          <span className="text-ink-subtle block text-xs font-normal">
                            {row.vehicleLabel}
                          </span>
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {renderTypeBadge(row)}
                        {row.kind === 'rental' ? (
                          <Link
                            to={rentalDetailPath(row.sourceId)}
                            className="text-accent mt-1 block font-mono text-xs hover:underline"
                          >
                            {row.reference}
                          </Link>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-ink font-medium">
                          {row.personName}
                          {row.personNameAr ? (
                            <span className="text-ink-muted block text-xs font-normal">
                              {row.personNameAr}
                            </span>
                          ) : null}
                        </p>
                        {row.secondaryPersonName ? (
                          <p className="text-ink-subtle text-xs">{row.secondaryPersonName}</p>
                        ) : null}
                        {row.purpose ? (
                          <p className="text-ink-muted text-xs">{row.purpose}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatTimestamp(row.startedAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.endedAt ? (
                          formatTimestamp(row.endedAt)
                        ) : row.scheduledEndsAt ? (
                          <span className="text-ink-subtle text-xs">
                            {t('workspace.extra.fleetOpsUi.dueSuffix', {
                              date: formatTimestamp(row.scheduledEndsAt),
                            })}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="numeric px-4 py-3 whitespace-nowrap">{renderOdometer(row)}</td>
                      <td className="px-4 py-3">{renderStatus(row)}</td>
                      <td className="px-4 py-3 text-end whitespace-nowrap">
                        {row.kind === 'rental' ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <ButtonLink
                              size="sm"
                              variant="ghost"
                              to={row.detailHref}
                              leadingIcon={<ExternalLink className="size-3.5" aria-hidden="true" />}
                            >
                              {t('workspace.extra.fleetOpsUi.openRentalBtn')}
                            </ButtonLink>
                            {canCreateToll ? (
                              <ButtonLink
                                size="sm"
                                variant="ghost"
                                to={row.logFineHref}
                                leadingIcon={
                                  <ReceiptText className="size-3.5" aria-hidden="true" />
                                }
                                title={t('workspace.extra.fleetOpsUi.logTollOrFine')}
                              >
                                {t('workspace.extra.fleetOpsUi.logTollOrFine')}
                              </ButtonLink>
                            ) : null}
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            {canUpdateNonRevenue && row.status === 'out' ? (
                              <ButtonLink
                                size="sm"
                                variant="secondary"
                                leadingIcon={
                                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                                }
                                to={`${vehicleMovementEditPath(row.sourceId)}?action=return${
                                  vehicleFilter
                                    ? `&vehicleId=${encodeURIComponent(vehicleFilter)}`
                                    : ''
                                }`}
                              >
                                {t('workspace.extra.opsFinancingDeep.returnBtn')}
                              </ButtonLink>
                            ) : null}
                            {canCreateToll ? (
                              <ButtonLink
                                size="sm"
                                variant="ghost"
                                to={row.logFineHref}
                                leadingIcon={
                                  <ReceiptText className="size-3.5" aria-hidden="true" />
                                }
                                title={t('workspace.extra.fleetOpsUi.logTollOrFine')}
                              >
                                {t('workspace.extra.fleetOpsUi.logTollOrFine')}
                              </ButtonLink>
                            ) : null}
                            {(canUpdateNonRevenue || canDeleteNonRevenue) && row.rawMovement ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    aria-label={t(
                                      'workspace.extra.opsFinancingDeep.actionsForMovementAria',
                                      { name: row.personName },
                                    )}
                                    className="size-8 p-0"
                                  >
                                    <MoreHorizontal className="size-4" aria-hidden="true" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {canUpdateNonRevenue ? (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        void navigate(
                                          `${vehicleMovementEditPath(row.sourceId)}${
                                            vehicleFilter
                                              ? `?vehicleId=${encodeURIComponent(vehicleFilter)}`
                                              : ''
                                          }`,
                                        )
                                      }
                                    >
                                      <Pencil aria-hidden="true" />
                                      {t('workspace.extra.opsFinancingDeep.editBtn')}
                                    </DropdownMenuItem>
                                  ) : null}
                                  {canDeleteNonRevenue ? (
                                    <>
                                      {canUpdateNonRevenue ? <DropdownMenuSeparator /> : null}
                                      <DropdownMenuItem
                                        tone="critical"
                                        onSelect={() => setDeleteTarget(row.rawMovement ?? null)}
                                      >
                                        <Trash2 aria-hidden="true" />
                                        {t('workspace.extra.opsFinancingDeep.deleteBtn')}
                                      </DropdownMenuItem>
                                    </>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : null}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pageCount > 1 ? (
              <div className="border-line border-t px-4 py-3">
                <ListPagination
                  page={safePage}
                  pageCount={pageCount}
                  total={total}
                  noun="movement"
                  onPageChange={setPage}
                />
              </div>
            ) : null}
          </Card>

          <div className="space-y-3 md:hidden">
            {pagedRows.map((row) => (
              <Card key={row.id}>
                <CardBody className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={vehicleDetailPath(row.vehicleId)}
                        className="text-ink font-medium hover:underline"
                      >
                        {row.vehiclePlate || row.vehicleLabel}
                      </Link>
                      {row.vehiclePlate ? (
                        <p className="text-ink-subtle text-xs">{row.vehicleLabel}</p>
                      ) : null}
                    </div>
                    {renderStatus(row)}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {renderTypeBadge(row)}
                    {row.kind === 'rental' ? (
                      <Link
                        to={rentalDetailPath(row.sourceId)}
                        className="text-accent font-mono text-xs hover:underline"
                      >
                        {row.reference}
                      </Link>
                    ) : null}
                  </div>

                  <div className="text-sm">
                    <p className="text-ink font-medium">
                      {row.personName}
                      {row.personNameAr ? ` · ${row.personNameAr}` : ''}
                    </p>
                    {row.secondaryPersonName ? (
                      <p className="text-ink-subtle text-xs">{row.secondaryPersonName}</p>
                    ) : null}
                    {row.purpose ? <p className="text-ink-muted text-xs">{row.purpose}</p> : null}
                  </div>

                  <dl className="text-ink-muted grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div>
                      <dt className="text-ink-subtle">
                        {t('workspace.extra.opsFinancingDeep.colOut')}
                      </dt>
                      <dd className="text-ink">{formatTimestamp(row.startedAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-subtle">
                        {t('workspace.extra.opsFinancingDeep.colReturned')}
                      </dt>
                      <dd className="text-ink">
                        {row.endedAt
                          ? formatTimestamp(row.endedAt)
                          : row.scheduledEndsAt
                            ? formatTimestamp(row.scheduledEndsAt)
                            : '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-ink-subtle">
                        {t('workspace.extra.opsFinancingDeep.colOdometer')}
                      </dt>
                      <dd className="numeric text-ink">{renderOdometer(row)}</dd>
                    </div>
                  </dl>

                  <div className="border-line flex flex-wrap gap-2 border-t pt-2.5">
                    {row.kind === 'rental' ? (
                      <ButtonLink size="sm" variant="secondary" to={row.detailHref}>
                        {t('workspace.extra.fleetOpsUi.openRentalBtn')}
                      </ButtonLink>
                    ) : (
                      <>
                        {canUpdateNonRevenue && row.status === 'out' ? (
                          <ButtonLink
                            size="sm"
                            variant="secondary"
                            to={`${vehicleMovementEditPath(row.sourceId)}?action=return${
                              vehicleFilter ? `&vehicleId=${encodeURIComponent(vehicleFilter)}` : ''
                            }`}
                          >
                            {t('workspace.extra.opsFinancingDeep.returnBtn')}
                          </ButtonLink>
                        ) : null}
                        {canUpdateNonRevenue ? (
                          <ButtonLink
                            size="sm"
                            variant="secondary"
                            to={`${vehicleMovementEditPath(row.sourceId)}${
                              vehicleFilter ? `?vehicleId=${encodeURIComponent(vehicleFilter)}` : ''
                            }`}
                          >
                            {t('workspace.extra.opsFinancingDeep.editBtn')}
                          </ButtonLink>
                        ) : null}
                        {canDeleteNonRevenue && row.rawMovement ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(row.rawMovement ?? null)}
                          >
                            {t('workspace.extra.opsFinancingDeep.deleteBtn')}
                          </Button>
                        ) : null}
                      </>
                    )}
                    {canCreateToll ? (
                      <ButtonLink size="sm" variant="ghost" to={row.logFineHref}>
                        {t('workspace.extra.fleetOpsUi.logTollOrFine')}
                      </ButtonLink>
                    ) : null}
                  </div>
                </CardBody>
              </Card>
            ))}

            {pageCount > 1 ? (
              <ListPagination
                page={safePage}
                pageCount={pageCount}
                total={total}
                noun="movement"
                onPageChange={setPage}
              />
            ) : null}
          </div>
        </>
      )}

      <CloseNrmDialog
        open={isCloseNrmOpen}
        onOpenChange={setIsCloseNrmOpen}
        vehicleId={vehicleFilter || undefined}
        vehicleLookup={vehicleLookup}
        canCreateNonRevenue={canCreateNonRevenue}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t('workspace.extra.opsFinancingDeep.deleteMovementTitle')}
        description={t('workspace.extra.opsFinancingDeep.deleteMovementDesc')}
        confirmLabel={t('workspace.extra.opsFinancingDeep.deleteBtn')}
        tone="danger"
        isPending={deleteMovement.isPending}
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await deleteMovement.mutateAsync(deleteTarget.id)
            toast.success(t('workspace.extra.opsFinancingDeep.movementDeletedToast'))
            setDeleteTarget(null)
          } catch (error) {
            toast.error(
              t('workspace.extra.opsFinancingDeep.couldNotDeleteMovementToast'),
              toErrorMessage(error),
            )
          }
        }}
      />
    </div>
  )
}
